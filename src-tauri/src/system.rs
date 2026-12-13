use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserInfo {
    pub username: String,
    pub full_name: Option<String>,
}

pub fn user_info() -> UserInfo {
    let username = dirs::home_dir()
        .and_then(|home| home.file_name().map(|name| name.to_string_lossy().into_owned()))
        .or_else(|| std::env::var("USER").ok())
        .unwrap_or_else(|| "there".into());
    let full_name = Command::new("id")
        .arg("-F")
        .output()
        .ok()
        .filter(|out| out.status.success())
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_string())
        .filter(|name| !name.is_empty());
    UserInfo { username, full_name }
}
