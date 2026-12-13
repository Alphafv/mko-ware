use serde::{Deserialize, Serialize};
use std::process::{Command, Stdio};

#[derive(Serialize, Debug, PartialEq)]
pub struct Headshot {
    pub id: u64,
    pub url: String,
}

#[derive(Deserialize)]
struct Reply {
    data: Vec<Item>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    target_id: u64,
    state: String,
    image_url: Option<String>,
}

pub fn launch(accounts: &[String]) -> Result<bool, String> {
    let _ = accounts;
    Ok(false)
}

fn parse(body: &[u8]) -> Result<Vec<Headshot>, String> {
    let reply: Reply = serde_json::from_slice(body).map_err(|error| error.to_string())?;
    Ok(reply
        .data
        .into_iter()
        .filter(|item| item.state == "Completed")
        .filter_map(|item| {
            let id = item.target_id;
            item.image_url.filter(|url| url.starts_with("https://")).map(|url| Headshot { id, url })
        })
        .collect())
}

pub fn headshots(ids: &[u64]) -> Result<Vec<Headshot>, String> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let list = ids.iter().take(50).map(u64::to_string).collect::<Vec<_>>().join(",");
    let url = format!("https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds={list}&size=150x150&format=Png&isCircular=false");
    let output = Command::new("/usr/bin/curl")
        .args(["-fsS", "--max-time", "8", &url])
        .stdin(Stdio::null())
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    parse(&output.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_finished_headshots() {
        let body = br#"{"data":[{"targetId":1,"state":"Completed","imageUrl":"https://tr.rbxcdn.com/a/150/150/AvatarHeadshot/Png/noFilter","version":"TN3"},{"targetId":2,"state":"Pending","imageUrl":null},{"targetId":3,"state":"Completed","imageUrl":"http://plain.example/x"}]}"#;
        assert_eq!(parse(body).unwrap(), vec![Headshot { id: 1, url: "https://tr.rbxcdn.com/a/150/150/AvatarHeadshot/Png/noFilter".into() }]);
    }
}
