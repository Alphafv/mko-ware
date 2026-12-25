use std::io::{BufRead, BufReader, Read};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter, Runtime};

static RUNNING: AtomicBool = AtomicBool::new(false);

const NO_PORTS: &str = r#"(
set -e; set -o pipefail
echo "step:quit"
for p in RobloxPlayer RobloxPlayerBeta Roblox; do pkill -x "$p" 2>/dev/null || true; done
sleep 2; ! pgrep -x 'Roblox|RobloxPlayer|RobloxPlayerBeta' >/dev/null || { echo "RobloxPlayer still open (quit it)"; exit 1; }
echo "step:cleanup"
curl -fsSL del.opiumwa.re | bash
echo "step:caches"
rm -rf "$HOME/Library/Caches/com.roblox.RobloxPlayer" "$HOME/Library/HTTPStorages/com.roblox.RobloxPlayer" "$HOME/Library/WebKit/com.roblox.RobloxPlayer"
[ ! -d "$HOME/Library/Logs/Roblox" ] || find "$HOME/Library/Logs/Roblox" -type f -name '*_Player_*.log' -delete
echo "step:download"
d="$(mktemp -d)"; mkdir "$d/m"
trap 'hdiutil detach "$d/m" >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
curl -fsSL "https://setup.rbxcdn.com/mac/Roblox.dmg" -o "$d/Roblox.dmg"
echo "step:verify"
hdiutil attach -readonly -nobrowse -mountpoint "$d/m" "$d/Roblox.dmg" >/dev/null
app="$(find "$d/m" -maxdepth 1 -name '*.app' -print -quit)"; [ -n "$app" ]
codesign --verify --deep --strict "$app"
codesign -dv "$app" 2>&1 | grep -q '^TeamIdentifier=2CFABCH843$'
echo "step:install"
open -W "$app"; echo "Roblox installed"
)"#;

const UPDATE_ROBLOX: &str = r#"(
set -e; set -o pipefail
echo "step:quit"
for p in RobloxPlayer RobloxPlayerBeta Roblox; do pkill -x "$p" 2>/dev/null || true; done
sleep 2; ! pgrep -x 'Roblox|RobloxPlayer|RobloxPlayerBeta' >/dev/null || { echo "RobloxPlayer still open (quit it)"; exit 1; }
echo "step:download"
d="$(mktemp -d)"; mkdir "$d/m"
trap 'hdiutil detach "$d/m" >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
curl -fsSL "https://setup.rbxcdn.com/mac/Roblox.dmg" -o "$d/Roblox.dmg"
echo "step:verify"
hdiutil attach -readonly -nobrowse -mountpoint "$d/m" "$d/Roblox.dmg" >/dev/null
app="$(find "$d/m" -maxdepth 1 -name '*.app' -print -quit)"; [ -n "$app" ]
codesign --verify --deep --strict "$app"
codesign -dv "$app" 2>&1 | grep -q '^TeamIdentifier=2CFABCH843$'
echo "step:install"
open -W "$app"; echo "Latest Roblox installed"
)"#;

const LAUNCH: &str = r#"echo "step:roblox"
/usr/libexec/PlistBuddy -c "Add :NSMicrophoneUsageDescription string 'Voice chat access'" /Applications/Roblox.app/Contents/Info.plist 2>/dev/null || /usr/libexec/PlistBuddy -c "Set :NSMicrophoneUsageDescription 'Voice chat access'" /Applications/Roblox.app/Contents/Info.plist
echo "step:opiumware"
/usr/libexec/PlistBuddy -c "Add :NSMicrophoneUsageDescription string 'Voice chat access'" /Applications/Opiumware.app/Contents/Info.plist 2>/dev/null || /usr/libexec/PlistBuddy -c "Set :NSMicrophoneUsageDescription 'Voice chat access'" /Applications/Opiumware.app/Contents/Info.plist
echo "step:sign"
codesign --force --deep --sign - /Applications/Roblox.app /Applications/Opiumware.app 2>&1
echo "Apps re-signed""#;

#[derive(serde::Serialize, Clone)]
pub struct FixLine {
    id: String,
    line: String,
}

#[derive(serde::Serialize)]
pub struct FixResult {
    ok: bool,
    code: i32,
    last: Option<String>,
}

fn script(id: &str) -> Option<(&'static str, bool)> {
    match id {
        "no-ports" => Some((NO_PORTS, false)),
        "update-roblox" => Some((UPDATE_ROBLOX, false)),
        "launch" => Some((LAUNCH, true)),
        _ => None,
    }
}

fn applescript_string(text: &str) -> String {
    format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
}

pub fn run<R: Runtime>(app: AppHandle<R>, id: String) -> Result<FixResult, String> {
    let Some((source, admin)) = script(&id) else {
        return Err("Unknown fix".into());
    };
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("A fix is already running".into());
    }
    let result = if admin {
        let _ = app.emit("quickfix:line", FixLine { id: id.clone(), line: "step:auth".into() });
        let command = format!("do shell script {} with administrator privileges", applescript_string(source));
        execute(&app, &id, "/usr/bin/osascript", &["-e", &command])
    } else {
        execute(&app, &id, "/bin/bash", &["-c", source])
    };
    RUNNING.store(false, Ordering::SeqCst);
    result
}

fn pump<R: Runtime, T: Read + Send + 'static>(reader: T, app: AppHandle<R>, id: String, last: Arc<Mutex<Option<String>>>) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        for line in BufReader::new(reader).lines().map_while(Result::ok) {
            for part in line.split('\r').map(str::trim).filter(|part| !part.is_empty()) {
                if !part.starts_with("step:") {
                    if let Ok(mut slot) = last.lock() {
                        *slot = Some(part.to_string());
                    }
                }
                let _ = app.emit("quickfix:line", FixLine { id: id.clone(), line: part.to_string() });
            }
        }
    })
}

fn execute<R: Runtime>(app: &AppHandle<R>, id: &str, program: &str, args: &[&str]) -> Result<FixResult, String> {
    let mut child = Command::new(program)
        .args(args)
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| error.to_string())?;
    let last = Arc::new(Mutex::new(None));
    let mut pumps = Vec::new();
    if let Some(out) = child.stdout.take() {
        pumps.push(pump(out, app.clone(), id.to_string(), last.clone()));
    }
    if let Some(err) = child.stderr.take() {
        pumps.push(pump(err, app.clone(), id.to_string(), last.clone()));
    }
    let status = child.wait().map_err(|error| error.to_string())?;
    for handle in pumps {
        let _ = handle.join();
    }
    let last = last.lock().ok().and_then(|slot| slot.clone());
    Ok(FixResult { ok: status.success(), code: status.code().unwrap_or(-1), last })
}

#[cfg(test)]
mod tests {
    #[test]
    fn launch_parses() {
        let out = std::process::Command::new("/bin/bash").arg("-n").arg("-c").arg(super::LAUNCH).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    }

    #[test]
    fn applescript_compiles() {
        let source = format!("return {}", super::applescript_string(super::LAUNCH));
        let out = std::process::Command::new("/usr/bin/osascript").arg("-e").arg(&source).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim_end(), super::LAUNCH.trim_end());
    }

    #[test]
    fn script_parses() {
        let out = std::process::Command::new("/bin/bash").arg("-n").arg("-c").arg(super::NO_PORTS).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    }

    #[test]
    fn update_roblox_parses() {
        let out = std::process::Command::new("/bin/bash").arg("-n").arg("-c").arg(super::UPDATE_ROBLOX).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    }
}
