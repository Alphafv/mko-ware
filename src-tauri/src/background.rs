use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};

pub const LIMIT: usize = 25 * 1024 * 1024;

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Slot {
    Home,
    Texture,
}

impl Slot {
    fn name(self) -> &'static str {
        match self {
            Self::Home => "background",
            Self::Texture => "texture",
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Info {
    pub kind: &'static str,
    pub size: usize,
}

fn dir() -> PathBuf {
    dirs::config_dir().unwrap_or_else(std::env::temp_dir).join("opiumware-ui")
}

pub fn kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpeg")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

pub fn check(bytes: &[u8]) -> Result<Info, String> {
    if bytes.len() > LIMIT {
        return Err("Choose an image under 25 MB.".into());
    }
    let kind = kind(bytes).ok_or("Choose a GIF, PNG, JPEG or WebP image.")?;
    Ok(Info { kind, size: bytes.len() })
}

fn save_at(dir: &std::path::Path, slot: Slot, bytes: &[u8]) -> Result<Info, String> {
    let info = check(bytes)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let file = dir.join(slot.name());
    let part = file.with_extension("part");
    fs::write(&part, bytes).map_err(|e| e.to_string())?;
    fs::rename(&part, file).map_err(|e| e.to_string())?;
    Ok(info)
}

pub fn save(slot: Slot, bytes: &[u8]) -> Result<Info, String> {
    save_at(&dir(), slot, bytes)
}

pub fn address(url: &str) -> Result<&str, String> {
    let url = url.trim();
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err("Use an address that starts with https://".into());
    }
    if url.len() > 2048 || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("That address is not valid".into());
    }
    Ok(url)
}

pub fn fetch(slot: Slot, url: &str) -> Result<Vec<u8>, String> {
    let url = address(url)?;
    fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    let part = dir().join(slot.name()).with_extension("download");
    let _ = fs::remove_file(&part);
    let status = Command::new("/usr/bin/curl")
        .args(["-sSfL", "--max-time", "40", "--max-redirs", "5", "--proto", "=https,http", "--proto-redir", "=https,http"])
        .args(["--max-filesize", &LIMIT.to_string(), "-A", "Mozilla/5.0", "-o"])
        .arg(&part)
        .arg("--url")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|_| "Could not start the download".to_string())?;
    let bytes = fs::read(&part).unwrap_or_default();
    let _ = fs::remove_file(&part);
    if !status.success() || bytes.is_empty() {
        return Err(match status.code() {
            Some(63) => "Choose an image under 25 MB.".into(),
            Some(6) | Some(7) | Some(28) => "Could not reach that address".into(),
            Some(22) => "That address did not return an image".into(),
            _ => "The download did not finish".into(),
        });
    }
    check(&bytes)?;
    Ok(bytes)
}

pub fn load(slot: Slot) -> Result<Vec<u8>, String> {
    fs::read(dir().join(slot.name())).map_err(|_| "No custom image is saved".to_string())
}

pub fn clear(slot: Slot) -> Result<(), String> {
    match fs::remove_file(dir().join(slot.name())) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_image_kinds() {
        assert_eq!(kind(b"GIF89a\x01\x00"), Some("gif"));
        assert_eq!(kind(b"GIF87a"), Some("gif"));
        assert_eq!(kind(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0]), Some("png"));
        assert_eq!(kind(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("jpeg"));
        assert_eq!(kind(b"RIFF\x00\x00\x00\x00WEBPVP8 "), Some("webp"));
        assert_eq!(kind(b"<html>"), None);
        assert_eq!(kind(b""), None);
    }

    #[test]
    fn refuses_large_or_unknown() {
        assert!(check(b"<svg></svg>").is_err());
        let mut big = b"GIF89a".to_vec();
        big.resize(LIMIT + 1, 0);
        assert!(check(&big).is_err());
        assert_eq!(check(b"GIF89a").unwrap(), Info { kind: "gif", size: 6 });
    }

    #[test]
    fn checks_addresses() {
        assert!(address("https://media.giphy.com/a.gif").is_ok());
        assert!(address("  HTTP://example.com/a.png ").is_ok());
        assert!(address("file:///etc/passwd").is_err());
        assert!(address("javascript:alert(1)").is_err());
        assert!(address("https://a.com/b c.gif").is_err());
        assert!(address("https://a.com/\nb").is_err());
    }

    #[test]
    fn stores_slots_separately_and_keeps_the_last_valid_image() {
        let dir = std::env::temp_dir().join(format!("ow-image-slots-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        save_at(&dir, Slot::Home, b"GIF89a-home").unwrap();
        save_at(&dir, Slot::Texture, b"GIF89a-texture").unwrap();
        assert!(save_at(&dir, Slot::Texture, b"not an image").is_err());
        assert_eq!(fs::read(dir.join("background")).unwrap(), b"GIF89a-home");
        assert_eq!(fs::read(dir.join("texture")).unwrap(), b"GIF89a-texture");
        fs::remove_file(dir.join("background")).unwrap();
        fs::remove_file(dir.join("texture")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
