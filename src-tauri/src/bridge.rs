use flate2::{write::ZlibEncoder, Compression};
use serde::Serialize;
use std::io::Write;
use std::process::Command;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio::time::timeout;

pub const HOST: &str = "127.0.0.1";
pub const FIRST_PORT: u16 = 8390;
pub const LAST_PORT: u16 = 8420;
const PREFIX: &str = "OpiumwareScript ";

#[derive(Serialize, Clone, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Client {
    pub port: u16,
    pub pid: Option<u32>,
    pub command: Option<String>,
    pub roblox: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SendResult {
    pub port: u16,
    pub ok: bool,
    pub bytes: usize,
    pub error: Option<String>,
}

fn lsof_listeners() -> Option<Vec<Client>> {
    let range = format!("-iTCP@{HOST}:{FIRST_PORT}-{LAST_PORT}");
    let out = Command::new("lsof")
        .args(["-nP", &range, "-sTCP:LISTEN", "-F", "pcn"])
        .output()
        .ok()?;
    if !out.status.success() && out.stdout.is_empty() {
        return if out.status.code() == Some(1) { Some(Vec::new()) } else { None };
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut found: Vec<Client> = Vec::new();
    let mut pid: Option<u32> = None;
    let mut command: Option<String> = None;
    for line in text.lines() {
        if line.is_empty() {
            continue;
        }
        let (tag, value) = line.split_at(1);
        match tag {
            "p" => pid = value.parse().ok(),
            "c" => command = Some(value.to_string()),
            "n" => {
                let port = value.rsplit(':').next().and_then(|p| p.parse::<u16>().ok());
                if let Some(port) = port {
                    if (FIRST_PORT..=LAST_PORT).contains(&port) && !found.iter().any(|c| c.port == port) {
                        let roblox = command
                            .as_deref()
                            .map(|c| c.to_lowercase().contains("roblox"))
                            .unwrap_or(false);
                        found.push(Client { port, pid, command: command.clone(), roblox });
                    }
                }
            }
            _ => {}
        }
    }
    found.sort_by_key(|c| c.port);
    Some(found)
}

async fn probe(port: u16) -> bool {
    matches!(
        timeout(Duration::from_millis(300), TcpStream::connect((HOST, port))).await,
        Ok(Ok(_))
    )
}

pub async fn find_clients() -> Vec<Client> {
    if let Ok(Some(list)) = tokio::task::spawn_blocking(lsof_listeners).await {
        return list;
    }
    let checks = (FIRST_PORT..=LAST_PORT).map(|port| async move { (port, probe(port).await) });
    futures_util::future::join_all(checks)
        .await
        .into_iter()
        .filter(|(_, open)| *open)
        .map(|(port, _)| Client { port, pid: None, command: None, roblox: true })
        .collect()
}

pub fn encode(message: &str) -> Vec<u8> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    let _ = encoder.write_all(message.as_bytes());
    encoder.finish().unwrap_or_default()
}

async fn deliver(port: u16, payload: &[u8]) -> Result<usize, String> {
    let mut stream = timeout(Duration::from_millis(800), TcpStream::connect((HOST, port)))
        .await
        .map_err(|_| "connect timed out".to_string())?
        .map_err(|e| e.to_string())?;
    timeout(Duration::from_secs(3), async {
        stream.write_all(payload).await?;
        stream.shutdown().await
    })
    .await
    .map_err(|_| "send timed out".to_string())?
    .map_err(|e| e.to_string())?;
    Ok(payload.len())
}

pub async fn execute(code: &str, port: Option<u16>, all: bool) -> Result<Vec<SendResult>, String> {
    let payload = encode(&format!("{PREFIX}{code}"));
    let targets: Vec<u16> = match port {
        Some(port) => vec![port],
        None => {
            let clients: Vec<Client> = find_clients().await.into_iter().filter(|c| c.roblox).collect();
            if clients.is_empty() {
                return Err(format!("No ports found. Nothing is listening on ports {FIRST_PORT} to {LAST_PORT}."));
            }
            if all {
                clients.iter().map(|c| c.port).collect()
            } else {
                vec![clients[0].port]
            }
        }
    };
    let mut results = Vec::with_capacity(targets.len());
    for target in targets {
        match deliver(target, &payload).await {
            Ok(bytes) => results.push(SendResult { port: target, ok: true, bytes, error: None }),
            Err(error) => results.push(SendResult { port: target, ok: false, bytes: 0, error: Some(error) }),
        }
    }
    Ok(results)
}
