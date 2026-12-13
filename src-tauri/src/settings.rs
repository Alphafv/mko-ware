use serde_json::{Map, Value};
use std::fs;
use std::path::PathBuf;

fn app_file() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("opiumware-ui")
        .join("settings.json")
}

fn opium_file() -> PathBuf {
    crate::files::root().join("settings.json")
}

fn read_object(path: &PathBuf) -> Map<String, Value> {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default()
}

fn write_object(path: &PathBuf, object: &Map<String, Value>) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&Value::Object(object.clone())).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())
}

fn merge(path: &PathBuf, patch: Value) -> Result<Value, String> {
    let mut current = read_object(path);
    if let Value::Object(patch) = patch {
        for (key, value) in patch {
            current.insert(key, value);
        }
    }
    write_object(path, &current)?;
    Ok(Value::Object(current))
}

pub fn app() -> Value {
    Value::Object(read_object(&app_file()))
}

pub fn save_app(patch: Value) -> Result<Value, String> {
    merge(&app_file(), patch)
}

pub fn opium() -> Option<Value> {
    let path = opium_file();
    path.exists().then(|| Value::Object(read_object(&path)))
}

pub fn save_opium(patch: Value) -> Result<Value, String> {
    let path = opium_file();
    if !path.exists() {
        return Err("Opiumware settings were not found".into());
    }
    let mut filtered = Map::new();
    if let Value::Object(patch) = patch {
        for (key, value) in patch {
            if value.is_boolean() || value.is_number() {
                filtered.insert(key, value);
            }
        }
    }
    merge(&path, Value::Object(filtered))
}
