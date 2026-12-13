use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub fn root() -> PathBuf {
    dirs::home_dir().unwrap_or_default().join("Opiumware")
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Root {
    pub id: String,
    pub name: String,
    pub path: String,
    pub scripts_only: bool,
    pub exists: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub dir: bool,
    pub size: u64,
    pub modified: u64,
}

const SCRIPT_EXTENSIONS: [&str; 4] = ["lua", "luau", "txt", "iy"];

fn is_script(name: &str) -> bool {
    match Path::new(name).extension().and_then(|e| e.to_str()) {
        Some(ext) => SCRIPT_EXTENSIONS.contains(&ext.to_lowercase().as_str()),
        None => true,
    }
}

fn base() -> Result<PathBuf, String> {
    fs::canonicalize(root()).map_err(|_| format!("Opiumware folder not found at {}", root().display()))
}

fn inside(path: &Path) -> Result<PathBuf, String> {
    let base = base()?;
    let resolved = if path.exists() {
        fs::canonicalize(path).map_err(|e| e.to_string())?
    } else {
        let parent = path.parent().ok_or("That path is not valid")?;
        let name = path.file_name().ok_or("That path is not valid")?;
        fs::canonicalize(parent).map_err(|e| e.to_string())?.join(name)
    };
    if resolved.starts_with(&base) {
        Ok(resolved)
    } else {
        Err("That path is outside the Opiumware folder".into())
    }
}

fn check_name(name: &str) -> Result<&str, String> {
    let name = name.trim();
    if name.is_empty() || name == "." || name == ".." || name.contains('/') || name.contains('\0') {
        return Err("That name is not valid".into());
    }
    Ok(name)
}

fn millis(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn roots() -> Vec<Root> {
    let base = root();
    [
        ("autoexec", "Auto-Execute", base.join("autoexec"), false),
        ("scripts", "Scripts", base.clone(), true),
        ("workspace", "Workspace", base.join("workspace"), false),
    ]
    .into_iter()
    .map(|(id, name, path, scripts_only)| Root {
        id: id.into(),
        name: name.into(),
        exists: path.is_dir(),
        path: path.to_string_lossy().into_owned(),
        scripts_only,
    })
    .collect()
}

pub fn list(path: &str, scripts_only: bool) -> Result<Vec<Entry>, String> {
    let dir = inside(Path::new(path))?;
    let mut out = Vec::new();
    for item in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let Ok(item) = item else { continue };
        let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let Ok(meta) = item.metadata() else { continue };
        let dir = meta.is_dir();
        if scripts_only && (dir || !is_script(&name)) {
            continue;
        }
        out.push(Entry {
            name,
            path: item.path().to_string_lossy().into_owned(),
            dir,
            size: meta.len(),
            modified: millis(&meta),
        });
    }
    out.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

pub fn read(path: &str) -> Result<String, String> {
    let file = inside(Path::new(path))?;
    let bytes = fs::read(&file).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

pub fn write(path: &str, content: &str) -> Result<(), String> {
    let file = inside(Path::new(path))?;
    fs::write(&file, content).map_err(|e| e.to_string())
}

fn unique(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
    let ext = path.extension().and_then(|e| e.to_str());
    for n in 2.. {
        let candidate = match ext {
            Some(ext) => dir.join(format!("{stem} {n}.{ext}")),
            None => dir.join(format!("{stem} {n}")),
        };
        if !candidate.exists() {
            return candidate;
        }
    }
    first
}

pub fn create_file(dir: &str, name: &str, content: &str) -> Result<String, String> {
    let dir = inside(Path::new(dir))?;
    let target = unique(&dir, check_name(name)?);
    fs::write(&target, content).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

pub fn create_folder(dir: &str, name: &str) -> Result<String, String> {
    let dir = inside(Path::new(dir))?;
    let target = unique(&dir, check_name(name)?);
    fs::create_dir(&target).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

pub fn rename(path: &str, name: &str) -> Result<String, String> {
    let from = inside(Path::new(path))?;
    let parent = from.parent().ok_or("That path is not valid")?;
    let to = parent.join(check_name(name)?);
    if to.exists() {
        return Err("Something with that name already exists".into());
    }
    fs::rename(&from, &to).map_err(|e| e.to_string())?;
    Ok(to.to_string_lossy().into_owned())
}

pub fn trash(path: &str) -> Result<(), String> {
    let target = inside(Path::new(path))?;
    if target == base()? {
        return Err("The Opiumware folder itself cannot be removed".into());
    }
    trash::delete(&target).map_err(|e| e.to_string())
}

pub fn reveal(path: &str) -> Result<(), String> {
    let target = inside(Path::new(path))?;
    std::process::Command::new("open")
        .arg("-R")
        .arg(&target)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

pub fn move_into(path: &str, dir: &str) -> Result<String, String> {
    let base = base()?;
    let from = inside(Path::new(path))?;
    if from == base || from == base.join("autoexec") || from == base.join("workspace") {
        return Err("That folder stays where it is".into());
    }
    let target = inside(Path::new(dir))?;
    if !target.is_dir() {
        return Err("Drop it on a folder".into());
    }
    if target.starts_with(&from) {
        return Err("A folder cannot go inside itself".into());
    }
    if from.parent() == Some(target.as_path()) {
        return Ok(from.to_string_lossy().into_owned());
    }
    let name = from.file_name().and_then(|n| n.to_str()).ok_or("That path is not valid")?;
    let to = unique(&target, name);
    fs::rename(&from, &to).map_err(|e| e.to_string())?;
    Ok(to.to_string_lossy().into_owned())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Added {
    pub path: String,
    pub fresh: bool,
}

pub fn add_autoexec(name: &str, content: &str) -> Result<Added, String> {
    let dir = base()?.join("autoexec");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = check_name(name)?;
    let name = if Path::new(name).extension().is_some() { name.to_string() } else { format!("{name}.lua") };
    let same = dir.join(&name);
    if fs::read(&same).map(|bytes| bytes == content.as_bytes()).unwrap_or(false) {
        return Ok(Added { path: same.to_string_lossy().into_owned(), fresh: false });
    }
    let target = unique(&dir, &name);
    fs::write(&target, content).map_err(|e| e.to_string())?;
    Ok(Added { path: target.to_string_lossy().into_owned(), fresh: true })
}
