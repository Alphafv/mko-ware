use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager};

const MAX_MESSAGE: usize = 32 * 1024 * 1024;
const WATCH: Duration = Duration::from_secs(5);

static RUNS: AtomicU64 = AtomicU64::new(1);

pub struct LspState {
    running: Mutex<Option<Running>>,
    born: Instant,
    seen: AtomicU64,
    limit: AtomicU64,
}

impl Default for LspState {
    fn default() -> Self {
        Self { running: Mutex::new(None), born: Instant::now(), seen: AtomicU64::new(0), limit: AtomicU64::new(180) }
    }
}

impl LspState {
    fn now(&self) -> u64 {
        self.born.elapsed().as_secs()
    }

    fn touch(&self) {
        self.seen.store(self.now(), Ordering::Relaxed);
    }
}

struct Running {
    child: Child,
    stdin: ChildStdin,
    run: u64,
    idle: Arc<AtomicBool>,
    channel: Channel,
}

fn resource(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let path = app.path().resource_dir().ok()?.join("lsp").join(name);
    path.exists().then_some(path)
}

fn workspace() -> PathBuf {
    let path = dirs::cache_dir().unwrap_or_else(std::env::temp_dir).join("opiumware-ui").join("lsp");
    let _ = std::fs::create_dir_all(&path);
    path
}

pub fn available(app: &AppHandle) -> bool {
    resource(app, "luau-lsp").is_some() && resource(app, "globalTypes.d.luau").is_some()
}

pub fn root() -> String {
    workspace().to_string_lossy().into_owned()
}

fn read_message(reader: &mut impl BufRead) -> Option<String> {
    let mut length = 0usize;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).ok()? == 0 {
            return None;
        }
        let line = line.trim();
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().ok()?;
            }
        }
    }
    if length == 0 || length > MAX_MESSAGE {
        return None;
    }
    let mut body = vec![0u8; length];
    reader.read_exact(&mut body).ok()?;
    String::from_utf8(body).ok()
}

fn halt(running: Option<Running>) {
    if let Some(mut running) = running {
        let _ = running.child.kill();
        let _ = running.child.wait();
    }
}

fn watch(app: AppHandle, run: u64) {
    loop {
        std::thread::sleep(WATCH);
        crate::live::check(&app);
        let state = app.state::<LspState>();
        let Ok(mut slot) = state.running.lock() else {
            return;
        };
        match slot.as_ref() {
            Some(running) if running.run == run => {}
            _ => return,
        }
        if state.now().saturating_sub(state.seen.load(Ordering::Relaxed)) < state.limit.load(Ordering::Relaxed) {
            continue;
        }
        if let Some(running) = slot.as_ref() {
            running.idle.store(true, Ordering::Relaxed);
        }
        halt(slot.take());
        drop(slot);
        crate::live::retire(&app);
        return;
    }
}

pub fn limit(app: &AppHandle, seconds: u64) {
    app.state::<LspState>().limit.store(seconds.max(10), Ordering::Relaxed);
}

pub fn start(app: &AppHandle, channel: Channel, seconds: u64) -> Result<(), String> {
    let state = app.state::<LspState>();
    let mut slot = state.running.lock().map_err(|_| "busy".to_string())?;
    halt(slot.take());
    crate::live::retire(app);
    state.limit.store(seconds.max(10), Ordering::Relaxed);
    state.touch();
    let binary = resource(app, "luau-lsp").ok_or_else(|| "missing".to_string())?;
    let types = resource(app, "globalTypes.d.luau").ok_or_else(|| "missing".to_string())?;
    let mut command = Command::new(binary);
    command
        .arg("lsp")
        .arg(format!("--definitions=@roblox={}", types.display()))
        .arg("--flag:LuauSolverV2=true")
        .env("MallocSpaceEfficient", "1")
        .current_dir(workspace())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if let Some(docs) = resource(app, "docs.json") {
        command.arg(format!("--docs={}", docs.display()));
    }
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let stdin = child.stdin.take().ok_or_else(|| "pipe".to_string())?;
    let stdout = child.stdout.take().ok_or_else(|| "pipe".to_string())?;
    let run = RUNS.fetch_add(1, Ordering::Relaxed);
    let idle = Arc::new(AtomicBool::new(false));
    let retired = idle.clone();
    let pipe = channel.clone();
    let relay = app.clone();
    std::thread::spawn(move || {
        let mut reader = BufReader::with_capacity(64 * 1024, stdout);
        while let Some(text) = read_message(&mut reader) {
            if text.len() < 2048 && text.contains("\"$/executor/expand\"") {
                crate::live::expand(&relay, &text);
                continue;
            }
            if pipe.send(InvokeResponseBody::Json(text)).is_err() {
                return;
            }
        }
        let closed = format!("{{\"closed\":true,\"idle\":{}}}", retired.load(Ordering::Relaxed));
        let _ = pipe.send(InvokeResponseBody::Json(closed));
    });
    let watcher = app.clone();
    std::thread::spawn(move || watch(watcher, run));
    *slot = Some(Running { child, stdin, run, idle, channel });
    Ok(())
}

pub fn running(app: &AppHandle) -> bool {
    app.state::<LspState>().running.lock().map(|slot| slot.is_some()).unwrap_or(false)
}

pub fn announce(app: &AppHandle, message: &str) {
    if let Ok(slot) = app.state::<LspState>().running.lock() {
        if let Some(running) = slot.as_ref() {
            let _ = running.channel.send(InvokeResponseBody::Json(message.to_string()));
        }
    }
}

pub fn feed(app: &AppHandle, message: String) {
    let _ = write(app, &[message], false);
}

pub fn send(app: &AppHandle, messages: &[String]) -> Result<(), String> {
    write(app, messages, true)
}

fn write(app: &AppHandle, messages: &[String], active: bool) -> Result<(), String> {
    let state = app.state::<LspState>();
    let mut slot = state.running.lock().map_err(|_| "busy".to_string())?;
    let running = slot.as_mut().ok_or_else(|| "stopped".to_string())?;
    if active {
        state.touch();
    }
    let mut wire = Vec::with_capacity(messages.iter().map(|message| message.len() + 32).sum());
    for message in messages {
        wire.extend_from_slice(format!("Content-Length: {}\r\n\r\n", message.len()).as_bytes());
        wire.extend_from_slice(message.as_bytes());
    }
    running
        .stdin
        .write_all(&wire)
        .and_then(|_| running.stdin.flush())
        .map_err(|error| error.to_string())
}

pub fn stop(app: &AppHandle) {
    let Some(state) = app.try_state::<LspState>() else {
        return;
    };
    let taken = state.running.lock().ok().and_then(|mut slot| slot.take());
    halt(taken);
    crate::live::retire(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn definitions_cover_every_opiumware_name() {
        let types = include_str!("../lsp/globalTypes.d.luau");
        let names = include_str!("../../src/lib/opium-globals.ts");
        let missing: Vec<&str> = names
            .split('"')
            .skip(1)
            .step_by(2)
            .filter(|name| {
                ![
                    format!("\ndeclare function {name}("),
                    format!("\ndeclare function {name}<"),
                    format!("\ndeclare {name}:"),
                    format!("\n    {name}: any,"),
                ]
                .iter()
                .any(|form| types.contains(form.as_str()))
            })
            .collect();
        assert!(missing.is_empty(), "undeclared: {missing:?}");
    }

    #[test]
    fn reads_framed_messages() {
        let wire = b"Content-Length: 2\r\n\r\n{}content-length: 7\r\nContent-Type: x\r\n\r\n{\"a\":1}";
        let mut reader = BufReader::new(&wire[..]);
        assert_eq!(read_message(&mut reader).as_deref(), Some("{}"));
        assert_eq!(read_message(&mut reader).as_deref(), Some("{\"a\":1}"));
        assert_eq!(read_message(&mut reader), None);
    }

    #[test]
    fn rejects_oversized_frames() {
        let wire = format!("Content-Length: {}\r\n\r\n", MAX_MESSAGE + 1);
        let mut reader = BufReader::new(wire.as_bytes());
        assert_eq!(read_message(&mut reader), None);
    }
}
