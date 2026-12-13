use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;

pub const CONSOLE_PORT: u16 = 38390;
const HEAD_LIMIT: usize = 16 * 1024;
const BODY_LIMIT: usize = 512 * 1024;
const TEXT_LIMIT: usize = 8000;
const ENTRY_LIMIT: usize = 500;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub kind: String,
    pub text: String,
    pub time: f64,
}

#[derive(Deserialize)]
struct Payload {
    #[serde(default)]
    entries: Vec<Value>,
}

fn sanitize(value: &Value) -> Entry {
    let kind = match value.get("kind").and_then(Value::as_str) {
        Some(k @ ("output" | "info" | "warning" | "error" | "clear")) => k.to_string(),
        _ => "output".to_string(),
    };
    let text = match value.get("text") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    };
    let text = match text.char_indices().nth(TEXT_LIMIT) {
        Some((cut, _)) => text[..cut].to_string(),
        None => text,
    };
    let time = value.get("time").and_then(Value::as_f64).filter(|t| t.is_finite()).unwrap_or(0.0);
    Entry { kind, text, time }
}

fn parse(body: &[u8]) -> Option<Vec<Entry>> {
    let text = String::from_utf8_lossy(body);
    let payload: Payload = serde_json::from_str(&text).ok()?;
    Some(payload.entries.iter().take(ENTRY_LIMIT).map(sanitize).collect())
}

fn find_head_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| i + 4)
}

async fn respond(stream: &mut TcpStream, status: &str) {
    let body = if status.starts_with("200") { "ok" } else { status };
    let reply = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(reply.as_bytes()).await;
    let _ = stream.shutdown().await;
}

async fn handle(mut stream: TcpStream, app: AppHandle) {
    let mut buf: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 8192];
    let head_end = loop {
        if let Some(end) = find_head_end(&buf) {
            break end;
        }
        if buf.len() > HEAD_LIMIT {
            respond(&mut stream, "413 Payload Too Large").await;
            return;
        }
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => return,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
    };
    if head_end > HEAD_LIMIT {
        respond(&mut stream, "413 Payload Too Large").await;
        return;
    }
    let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
    let mut lines = head.split("\r\n");
    let method = lines.next().and_then(|line| line.split_whitespace().next()).unwrap_or("").to_string();
    if method.is_empty() {
        respond(&mut stream, "400 Bad Request").await;
        return;
    }
    if method != "POST" {
        respond(&mut stream, "405 Method Not Allowed").await;
        return;
    }
    let mut length: Option<usize> = None;
    let mut json = false;
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-type") {
                json = value.trim().to_ascii_lowercase().starts_with("application/json");
            }
            if name.trim().eq_ignore_ascii_case("content-length") {
                match value.trim().parse::<usize>() {
                    Ok(n) => length = Some(n),
                    Err(_) => {
                        respond(&mut stream, "400 Bad Request").await;
                        return;
                    }
                }
            }
        }
    }
    if !json {
        respond(&mut stream, "415 Unsupported Media Type").await;
        return;
    }
    let Some(length) = length else {
        respond(&mut stream, "400 Bad Request").await;
        return;
    };
    if length > BODY_LIMIT {
        respond(&mut stream, "413 Payload Too Large").await;
        return;
    }
    let mut body: Vec<u8> = buf[head_end..].to_vec();
    while body.len() < length {
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => return,
            Ok(n) => body.extend_from_slice(&chunk[..n]),
        }
    }
    body.truncate(length);
    match parse(&body) {
        Some(entries) => {
            if !entries.is_empty() {
                let _ = app.emit("console", &entries);
            }
            respond(&mut stream, "200 OK").await;
        }
        None => respond(&mut stream, "400 Bad Request").await,
    }
}

pub async fn serve(app: AppHandle) {
    let listener = match TcpListener::bind(("127.0.0.1", CONSOLE_PORT)).await {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("console listener could not bind 127.0.0.1:{CONSOLE_PORT}: {error}");
            return;
        }
    };
    loop {
        let Ok((stream, _)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(100)).await;
            continue;
        };
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = timeout(Duration::from_secs(5), handle(stream, app)).await;
        });
    }
}
