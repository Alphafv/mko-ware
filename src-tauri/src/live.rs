use serde_json::{json, Value};
use std::collections::{HashSet, VecDeque};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const CONNECTOR: &str = include_str!("../connect.luau");
const HEAD_LIMIT: usize = 16 * 1024;
const BODY_LIMIT: usize = 24 * 1024 * 1024;
const NODE_LIMIT: usize = 12_000;
const CHILD_LIMIT: usize = 300;
const POLL: Duration = Duration::from_secs(25);
const PATIENCE: Duration = Duration::from_secs(15);
const STALE: Duration = Duration::from_secs(70);
const GONE: &str = "{\"live\":false}";
const WORKERS: usize = 12;

static BUSY: AtomicUsize = AtomicUsize::new(0);

#[derive(Default)]
pub struct LiveState {
    inner: Mutex<Inner>,
    signal: Condvar,
}

#[derive(Default)]
struct Inner {
    port: u16,
    token: String,
    wanted: bool,
    session: Option<String>,
    commands: VecDeque<String>,
    pending: HashSet<String>,
    nodes: usize,
    heard: Option<Instant>,
}

struct Request {
    method: String,
    path: String,
    session: String,
    body: Vec<u8>,
}

fn token() -> Option<String> {
    let mut bytes = [0u8; 16];
    std::fs::File::open("/dev/urandom").and_then(|mut file| file.read_exact(&mut bytes)).ok()?;
    Some(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|window| window == needle)
}

fn read_request(stream: &mut TcpStream) -> Option<Request> {
    let mut buffer = Vec::with_capacity(2048);
    let mut chunk = [0u8; 8192];
    let split = loop {
        if let Some(at) = find(&buffer, b"\r\n\r\n") {
            break at;
        }
        if buffer.len() > HEAD_LIMIT {
            return None;
        }
        let count = stream.read(&mut chunk).ok()?;
        if count == 0 {
            return None;
        }
        buffer.extend_from_slice(&chunk[..count]);
    };
    let head = String::from_utf8_lossy(&buffer[..split]).into_owned();
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let method = first.next()?.to_string();
    let path = first.next()?.split('?').next()?.to_string();
    let mut length = 0usize;
    let mut session = String::new();
    let mut expects = false;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        match name.trim().to_ascii_lowercase().as_str() {
            "content-length" => length = value.parse().ok()?,
            "x-roblox-lsp-session" => session = value.chars().take(80).collect(),
            "expect" => expects = value.eq_ignore_ascii_case("100-continue"),
            _ => {}
        }
    }
    if length > BODY_LIMIT {
        return None;
    }
    let mut body = buffer.split_off(split + 4);
    if expects && body.len() < length {
        stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n").ok()?;
    }
    while body.len() < length {
        let count = stream.read(&mut chunk).ok()?;
        if count == 0 {
            return None;
        }
        body.extend_from_slice(&chunk[..count]);
    }
    body.truncate(length);
    Some(Request { method, path, session, body })
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes()).and_then(|_| stream.write_all(body.as_bytes())).and_then(|_| stream.flush());
}

fn text<'a>(node: &'a Value, key: &str) -> &'a str {
    node.get(key).and_then(Value::as_str).unwrap_or("")
}

fn plugin_tree(node: &Value, budget: &mut usize) -> Value {
    let mut children = Vec::new();
    if let Some(list) = node.get("children").and_then(Value::as_array) {
        for child in list.iter().take(CHILD_LIMIT) {
            if *budget == 0 {
                break;
            }
            *budget -= 1;
            children.push(plugin_tree(child, budget));
        }
    }
    let mut out = json!({
        "Name": text(node, "name"),
        "ClassName": text(node, "className"),
        "DebugId": text(node, "debugId"),
        "ChildrenComplete": node.get("childrenComplete").and_then(Value::as_bool).unwrap_or(false),
        "Children": children,
    });
    if let Some(character) = node.get("characterDebugId").and_then(Value::as_str) {
        out["CharacterDebugId"] = Value::from(character);
    }
    out
}

fn notify(method: &str, params: Value) -> String {
    json!({ "jsonrpc": "2.0", "method": method, "params": params }).to_string()
}

fn ingest(app: &AppHandle, request: &Request) -> Option<()> {
    let payload: Value = serde_json::from_slice(&request.body).ok()?;
    let state = app.state::<LiveState>();
    match payload.get("type").and_then(Value::as_str)? {
        "initialize" => {
            let mut budget = NODE_LIMIT;
            let tree = plugin_tree(payload.get("datamodelInfo")?, &mut budget);
            let up = crate::lsp::running(app);
            {
                let mut inner = state.inner.lock().ok()?;
                if !inner.wanted || !up {
                    inner.session = None;
                    return Some(());
                }
                inner.session = Some(request.session.clone());
                inner.heard = Some(Instant::now());
                inner.commands.clear();
                inner.pending.clear();
                inner.nodes = NODE_LIMIT - budget;
            }
            state.signal.notify_all();
            crate::lsp::feed(app, notify("$/executor/full", json!({ "tree": tree })));
            crate::lsp::announce(app, "{\"live\":true}");
        }
        "update" => {
            let mut expanded = Vec::new();
            let mut diffs = Vec::new();
            {
                let mut inner = state.inner.lock().ok()?;
                if inner.session.as_deref() != Some(request.session.as_str()) {
                    return Some(());
                }
                inner.heard = Some(Instant::now());
                for diff in payload.get("diff").and_then(Value::as_array)? {
                    match diff.get("type").and_then(Value::as_str) {
                        Some("add") => {
                            if inner.nodes >= NODE_LIMIT {
                                continue;
                            }
                            inner.nodes += 1;
                        }
                        Some("remove") => inner.nodes = inner.nodes.saturating_sub(1),
                        _ => {}
                    }
                    diffs.push(diff.clone());
                }
                if let Some(list) = payload.get("expanded").and_then(Value::as_array) {
                    for id in list.iter().filter_map(Value::as_str) {
                        inner.pending.remove(id);
                        expanded.push(id.to_string());
                    }
                }
            }
            if diffs.is_empty() && expanded.is_empty() {
                return Some(());
            }
            let complete = payload.get("complete").and_then(Value::as_bool).unwrap_or(true);
            let grew = !expanded.is_empty();
            crate::lsp::feed(app, notify("$/executor/update", json!({ "diffs": diffs, "expanded": expanded, "complete": complete })));
            if grew {
                crate::lsp::announce(app, "{\"expanded\":true}");
            }
        }
        _ => {}
    }
    Some(())
}

fn poll(app: &AppHandle, session: &str) -> (&'static str, String) {
    let state = app.state::<LiveState>();
    let Ok(mut inner) = state.inner.lock() else {
        return ("204 No Content", String::new());
    };
    let deadline = Instant::now() + POLL;
    loop {
        if inner.session.as_deref() != Some(session) {
            return ("200 OK", "{\"type\":\"stop\"}".to_string());
        }
        inner.heard = Some(Instant::now());
        if let Some(command) = inner.commands.pop_front() {
            return ("200 OK", command);
        }
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return ("204 No Content", String::new());
        }
        match state.signal.wait_timeout(inner, left) {
            Ok((guard, _)) => inner = guard,
            Err(_) => return ("204 No Content", String::new()),
        }
    }
}

fn serve(app: &AppHandle, mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(PATIENCE));
    let _ = stream.set_write_timeout(Some(PATIENCE));
    let Some(request) = read_request(&mut stream) else {
        return;
    };
    let state = app.state::<LiveState>();
    let prefix = state.inner.lock().map(|inner| format!("/{}", inner.token)).unwrap_or_default();
    let Some(route) = request.path.strip_prefix(prefix.as_str()) else {
        return respond(&mut stream, "404 Not Found", "{}");
    };
    match (request.method.as_str(), route) {
        ("GET", "/uuid_validator") => respond(&mut stream, "200 OK", "{\"OriginValidator\":\"opiumware\"}"),
        ("POST", "/data") => match ingest(app, &request) {
            Some(()) => respond(&mut stream, "200 OK", "{}"),
            None => respond(&mut stream, "400 Bad Request", "{}"),
        },
        ("GET", "/commands") => {
            let (status, body) = poll(app, &request.session);
            respond(&mut stream, status, &body);
        }
        ("POST", "/disconnect") => {
            let mine = state.inner.lock().map(|inner| inner.session.as_deref() == Some(request.session.as_str())).unwrap_or(false);
            if mine {
                part(app);
            }
            respond(&mut stream, "200 OK", "{}");
        }
        _ => respond(&mut stream, "404 Not Found", "{}"),
    }
}

fn listen(app: &AppHandle) -> Option<(u16, String)> {
    let state = app.state::<LiveState>();
    let mut inner = state.inner.lock().ok()?;
    if inner.port != 0 {
        return Some((inner.port, inner.token.clone()));
    }
    let listener = TcpListener::bind(("127.0.0.1", 0)).ok()?;
    let port = listener.local_addr().ok()?.port();
    let secret = token()?;
    inner.port = port;
    inner.token = secret.clone();
    let handle = app.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            if BUSY.load(Ordering::Relaxed) >= WORKERS {
                continue;
            }
            BUSY.fetch_add(1, Ordering::Relaxed);
            let app = handle.clone();
            std::thread::spawn(move || {
                serve(&app, stream);
                BUSY.fetch_sub(1, Ordering::Relaxed);
            });
        }
    });
    Some((port, secret))
}

pub fn connector(app: &AppHandle, fresh: bool) -> Option<String> {
    let (wanted, linked) = app.state::<LiveState>().inner.lock().map(|inner| (inner.wanted, inner.session.is_some())).unwrap_or((false, false));
    if !wanted || !crate::lsp::running(app) || (linked && !fresh) {
        return None;
    }
    if linked {
        retire(app);
    }
    let (port, secret) = listen(app)?;
    Some(format!(
        "task.spawn(function(...)\npcall(function(...)\n{CONNECTOR}\nend, ...)\nend, {{ host = \"127.0.0.1:{port}/{secret}\", syncBytecode = false, initialHierarchyDepth = 1, lazyHierarchyDepth = 1 }})"
    ))
}

pub fn expand(app: &AppHandle, message: &str) {
    let Ok(value) = serde_json::from_str::<Value>(message) else {
        return;
    };
    let Some(params) = value.get("params") else {
        return;
    };
    let Some(id) = params.get("debugId").and_then(Value::as_str) else {
        return;
    };
    let selector = params.get("selector").and_then(Value::as_str).filter(|selector| selector.len() <= 1024);
    let state = app.state::<LiveState>();
    let Ok(mut inner) = state.inner.lock() else {
        return;
    };
    if inner.session.is_none() || inner.commands.len() >= 64 {
        return;
    }
    if selector.is_none() && !inner.pending.insert(id.to_string()) {
        return;
    }
    if inner.pending.len() > 512 {
        inner.pending.clear();
    }
    let mut command = json!({ "type": "expand", "debugId": id });
    if let Some(selector) = selector {
        command["selector"] = Value::from(selector);
    }
    inner.commands.push_back(command.to_string());
    drop(inner);
    state.signal.notify_all();
}

pub fn retire(app: &AppHandle) {
    let Some(state) = app.try_state::<LiveState>() else {
        return;
    };
    if let Ok(mut inner) = state.inner.lock() {
        inner.session = None;
        inner.commands.clear();
        inner.pending.clear();
        inner.nodes = 0;
        inner.heard = None;
    }
    state.signal.notify_all();
}

fn part(app: &AppHandle) {
    retire(app);
    crate::lsp::feed(app, notify("$/plugin/clear", Value::Null));
    crate::lsp::announce(app, GONE);
}

pub fn check(app: &AppHandle) {
    let Some(state) = app.try_state::<LiveState>() else {
        return;
    };
    let silent = state
        .inner
        .lock()
        .map(|inner| inner.session.is_some() && inner.heard.is_some_and(|heard| heard.elapsed() > STALE))
        .unwrap_or(false);
    if silent {
        part(app);
    }
}

pub fn want(app: &AppHandle, on: bool) {
    let state = app.state::<LiveState>();
    let changed = state.inner.lock().map(|mut inner| std::mem::replace(&mut inner.wanted, on) != on).unwrap_or(false);
    if changed && !on {
        part(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_and_caps_the_tree() {
        let child = json!({ "name": "Part", "className": "Part", "debugId": "1_2", "childrenComplete": false, "children": [] });
        let tree = json!({
            "name": "Game",
            "className": "DataModel",
            "debugId": "1_1",
            "childrenComplete": true,
            "characterDebugId": "",
            "children": vec![child; 5],
        });
        let mut budget = 3;
        let out = plugin_tree(&tree, &mut budget);
        assert_eq!(out["Name"], "Game");
        assert_eq!(out["ChildrenComplete"], true);
        assert_eq!(out["CharacterDebugId"], "");
        assert_eq!(out["Children"].as_array().map(Vec::len), Some(3));
        assert_eq!(out["Children"][0]["DebugId"], "1_2");
        assert_eq!(budget, 0);
    }

    #[test]
    fn connector_script_is_patched() {
        assert!(CONNECTOR.contains("command.type == \"stop\""));
        assert!(!CONNECTOR.contains("lz4"));
    }
}
