mod background;
mod bridge;
mod compat;
mod console;
mod dock;
mod files;
mod instances;
mod live;
mod lsp;
mod quickfix;
mod settings;
mod system;
mod theme;

use notify::Watcher;
use serde_json::Value;
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

#[tauri::command]
async fn clients() -> Vec<bridge::Client> {
    bridge::find_clients().await
}

#[tauri::command]
async fn execute(code: String, port: Option<u16>, all: Option<bool>) -> Result<Vec<bridge::SendResult>, String> {
    bridge::execute(&code, port, all.unwrap_or(false)).await
}

#[tauri::command]
fn dock_frame(app: AppHandle, x: f64, y: f64, width: f64, height: f64, radius: f64, visible: bool) {
    dock::place(&app, x, y, width, height, radius, visible);
}

#[tauri::command]
async fn glass_mode(app: AppHandle, on: bool) -> Result<(), String> {
    dock::set_mode(&app, on).map_err(|error| error.to_string())
}

#[derive(serde::Serialize)]
struct LspInfo {
    available: bool,
    root: String,
}

#[tauri::command]
fn lsp_info(app: AppHandle) -> LspInfo {
    LspInfo { available: lsp::available(&app), root: lsp::root() }
}

#[tauri::command(async)]
fn lsp_start(app: AppHandle, channel: tauri::ipc::Channel, seconds: u64) -> Result<(), String> {
    lsp::start(&app, channel, seconds)
}

#[tauri::command]
fn lsp_limit(app: AppHandle, seconds: u64) {
    lsp::limit(&app, seconds);
}

#[tauri::command]
fn lsp_live(app: AppHandle, on: bool) {
    live::want(&app, on);
}

#[tauri::command]
fn lsp_connector(app: AppHandle, fresh: bool) -> Option<String> {
    live::connector(&app, fresh)
}

#[tauri::command(async)]
fn lsp_send(app: AppHandle, messages: Vec<String>) -> Result<(), String> {
    lsp::send(&app, &messages)
}

#[tauri::command(async)]
fn lsp_stop(app: AppHandle) {
    lsp::stop(&app);
}

#[tauri::command]
fn haptic(app: AppHandle, pattern: u8) {
    #[cfg(target_os = "macos")]
    {
        let pattern = pattern.min(2) as isize;
        let _ = app.run_on_main_thread(move || unsafe { dock::mac::haptic(pattern) });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, pattern);
}

#[tauri::command]
fn window_fullscreen(app: AppHandle) -> bool {
    #[cfg(target_os = "macos")]
    if let Some(pointer) = app.get_window("main").and_then(|window| window.ns_window().ok()) {
        return unsafe { dock::mac::fullscreen(pointer.cast()) };
    }
    let _ = app;
    false
}

#[tauri::command]
fn focus_main(app: AppHandle) {
    if let Some(webview) = app.get_webview("main") {
        let _ = webview.set_focus();
    }
}

#[tauri::command]
fn console_port() -> u16 {
    console::CONSOLE_PORT
}

#[derive(serde::Serialize)]
struct SystemCaps {
    os: String,
    glass: bool,
    limp: bool,
    arch: String,
}

#[tauri::command]
fn system_caps() -> SystemCaps {
    let os = std::process::Command::new("sw_vers")
        .arg("-productVersion")
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .map(|text| text.trim().to_string())
        .unwrap_or_default();
    #[cfg(target_os = "macos")]
    let glass = objc2::runtime::AnyClass::get(c"NSGlassEffectView").is_some();
    #[cfg(not(target_os = "macos"))]
    let glass = false;
    let limp = compat::limp(&os);
    SystemCaps { os, glass, limp, arch: std::env::consts::ARCH.to_string() }
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct RobloxInfo {
    installed: Option<String>,
    latest: Option<String>,
    up_to_date: bool,
}

fn installed_roblox() -> Option<String> {
    let out = std::process::Command::new("/usr/libexec/PlistBuddy")
        .args(["-c", "Print :CFBundleShortVersionString", "/Applications/Roblox.app/Contents/Info.plist"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let version = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!version.is_empty()).then_some(version)
}

fn latest_roblox() -> Result<String, String> {
    let out = std::process::Command::new("/usr/bin/curl")
        .args(["-fsSL", "--max-time", "8", "https://clientsettingscdn.roblox.com/v2/client-version/MacPlayer"])
        .output()
        .map_err(|error| error.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    let reply: Value = serde_json::from_slice(&out.stdout).map_err(|error| error.to_string())?;
    reply
        .get("version")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "Roblox did not report a version".to_string())
}

fn roblox_versions(installed: Option<String>, latest: Result<String, String>) -> RobloxInfo {
    let latest = latest.ok();
    let up_to_date = matches!((&installed, &latest), (Some(now), Some(new)) if now == new);
    RobloxInfo { installed, latest, up_to_date }
}

#[tauri::command]
async fn roblox_info() -> RobloxInfo {
    tauri::async_runtime::spawn_blocking(|| roblox_versions(installed_roblox(), latest_roblox()))
        .await
        .unwrap_or(RobloxInfo { installed: None, latest: None, up_to_date: false })
}

#[cfg(test)]
mod roblox_tests {
    use super::roblox_versions;

    #[test]
    fn compares_versions() {
        let same = roblox_versions(Some("0.751.0.7511605".into()), Ok("0.751.0.7511605".into()));
        assert!(same.up_to_date);
        let older = roblox_versions(Some("0.748.0.7481526".into()), Ok("0.751.0.7511605".into()));
        assert!(!older.up_to_date);
        assert_eq!(older.latest.as_deref(), Some("0.751.0.7511605"));
        let offline = roblox_versions(Some("0.748.0.7481526".into()), Err("offline".into()));
        assert!(!offline.up_to_date);
        assert!(offline.latest.is_none());
    }
}

#[tauri::command]
async fn quick_fix(app: AppHandle, id: String) -> Result<quickfix::FixResult, String> {
    tauri::async_runtime::spawn_blocking(move || quickfix::run(app, id))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
fn launch_instance(accounts: Vec<String>) -> Result<bool, String> {
    instances::launch(&accounts)
}

#[tauri::command]
async fn avatar_headshots(ids: Vec<u64>) -> Result<Vec<instances::Headshot>, String> {
    tauri::async_runtime::spawn_blocking(move || instances::headshots(&ids))
        .await
        .map_err(|error| error.to_string())?
}

const QUICK_SCRIPTS: [(&str, &str, &str); 2] = [
    ("quick-lumen", "Lumen", r#"loadstring(game:HttpGet("https://lum3n.lol"))()"#),
    (
        "quick-infinite-yield",
        "Infinite Yield",
        r#"loadstring(game:HttpGet("https://raw.githubusercontent.com/EdgeIY/infiniteyield/master/source"))()"#,
    ),
];

fn app_menu(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, MenuItemKind, Submenu};
    let named = |entry: &MenuItemKind<tauri::Wry>, name: &str| matches!(entry, MenuItemKind::Predefined(predefined) if predefined.text().map(|text| text == name).unwrap_or(false));
    let menu = Menu::default(app)?;
    let mut tabbed = false;
    for item in menu.items()? {
        let MenuItemKind::Submenu(submenu) = item else {
            continue;
        };
        let items = submenu.items()?;
        if let Some((index, entry)) = items.iter().enumerate().find(|(_, entry)| named(entry, "Select All")) {
            submenu.remove(entry)?;
            submenu.insert(&MenuItem::with_id(app, "select-all", "Select All", true, Some("CmdOrCtrl+A"))?, index)?;
        }
        if let Some((index, entry)) = items.iter().enumerate().find(|(_, entry)| named(entry, "Close Window")) {
            submenu.remove(entry)?;
            if tabbed {
                if let Some(divider) = index.checked_sub(1).and_then(|before| items.get(before)).filter(|_| index + 1 == items.len()) {
                    if matches!(divider, MenuItemKind::Predefined(_)) {
                        submenu.remove(divider)?;
                    }
                }
            } else {
                tabbed = true;
                submenu.insert(&MenuItem::with_id(app, "close-tab", "Close Tab", true, Some("CmdOrCtrl+W"))?, index)?;
                submenu.insert(&MenuItem::with_id(app, "close-window", "Close Window", true, Some("CmdOrCtrl+Shift+W"))?, index + 1)?;
            }
        }
    }
    let quick = Submenu::with_id(app, "quick-scripts", "Quick Scripts", true)?;
    for (id, name, _) in QUICK_SCRIPTS {
        quick.append(&MenuItem::with_id(app, id, name, true, None::<&str>)?)?;
    }
    let items = menu.items()?;
    let window = items.iter().position(|item| matches!(item, MenuItemKind::Submenu(submenu) if submenu.text().map(|text| text == "Window").unwrap_or(false)));
    menu.insert(&quick, window.unwrap_or(items.len()))?;
    app.set_menu(menu)?;
    Ok(())
}

fn close_window(app: &tauri::AppHandle) {
    let windows = app.webview_windows();
    let target = windows.values().find(|window| window.is_focused().unwrap_or(false)).or_else(|| windows.get("main"));
    if let Some(window) = target {
        let _ = window.close();
    }
}

#[tauri::command]
fn window_close(app: AppHandle) {
    close_window(&app);
}

#[cfg(target_os = "macos")]
fn present_notifications_in_foreground() {
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    unsafe extern "C-unwind" fn present(_: *mut AnyObject, _: Sel, _: *mut AnyObject, _: *mut AnyObject) -> Bool {
        Bool::YES
    }
    let Some(class) = AnyClass::get(c"NotificationCenterDelegate") else {
        return;
    };
    let types = if cfg!(target_arch = "aarch64") { c"B@:@@" } else { c"c@:@@" };
    unsafe {
        let imp: Imp = std::mem::transmute(present as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject, *mut AnyObject) -> Bool);
        objc2::ffi::class_addMethod(
            class as *const AnyClass as *mut AnyClass,
            objc2::sel!(userNotificationCenter:shouldPresentNotification:),
            imp,
            types.as_ptr(),
        );
    }
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}

#[tauri::command]
fn user_info() -> system::UserInfo {
    system::user_info()
}

#[tauri::command]
fn roots() -> Vec<files::Root> {
    files::roots()
}

#[tauri::command]
fn list_dir(path: String, scripts_only: Option<bool>) -> Result<Vec<files::Entry>, String> {
    files::list(&path, scripts_only.unwrap_or(false))
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    files::read(&path)
}

#[tauri::command]
fn write_file(path: String, content: String) -> Result<(), String> {
    files::write(&path, &content)
}

#[tauri::command]
fn create_file(dir: String, name: String, content: Option<String>) -> Result<String, String> {
    files::create_file(&dir, &name, content.as_deref().unwrap_or(""))
}

#[tauri::command]
fn create_folder(dir: String, name: String) -> Result<String, String> {
    files::create_folder(&dir, &name)
}

#[tauri::command]
fn rename_path(path: String, name: String) -> Result<String, String> {
    files::rename(&path, &name)
}

#[tauri::command]
fn trash_path(path: String) -> Result<(), String> {
    files::trash(&path)
}

#[tauri::command]
fn move_path(path: String, dir: String) -> Result<String, String> {
    files::move_into(&path, &dir)
}

#[tauri::command]
fn add_autoexec(name: String, content: String) -> Result<files::Added, String> {
    files::add_autoexec(&name, &content)
}

async fn blocking<T: Send + 'static>(job: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn background_save(request: tauri::ipc::Request<'_>) -> Result<background::Info, String> {
    let slot = match request.headers().get("x-background-slot").and_then(|value| value.to_str().ok()) {
        Some("texture") => background::Slot::Texture,
        Some("home") => background::Slot::Home,
        _ => return Err("No image location was specified".into()),
    };
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("No image was sent".into());
    };
    let bytes = bytes.clone();
    blocking(move || background::save(slot, &bytes)).await
}

#[tauri::command]
async fn background_fetch(slot: background::Slot, url: String) -> Result<tauri::ipc::Response, String> {
    blocking(move || background::fetch(slot, &url)).await.map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn background_load(slot: background::Slot) -> Result<tauri::ipc::Response, String> {
    blocking(move || background::load(slot)).await.map(tauri::ipc::Response::new)
}

#[tauri::command]
fn background_clear(slot: background::Slot) -> Result<(), String> {
    background::clear(slot)
}

#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    files::reveal(&path)
}

#[tauri::command]
fn app_settings() -> Value {
    settings::app()
}

#[tauri::command]
fn save_app_settings(patch: Value) -> Result<Value, String> {
    settings::save_app(patch)
}

#[tauri::command]
fn theme_parse(text: String) -> Result<theme::Theme, String> {
    theme::parse(&text)
}

#[tauri::command]
fn theme_copy() -> Result<(), String> {
    theme::copy_template()
}

#[tauri::command]
fn opium_settings() -> Option<Value> {
    settings::opium()
}

#[tauri::command]
fn save_opium_settings(patch: Value) -> Result<Value, String> {
    settings::save_opium(patch)
}

async fn watch_clients(app: AppHandle) {
    let mut last: Option<Vec<bridge::Client>> = None;
    loop {
        let now = bridge::find_clients().await;
        if last.as_ref() != Some(&now) {
            let _ = app.emit("clients", &now);
            last = Some(now);
        }
        tokio::time::sleep(Duration::from_millis(1500)).await;
    }
}

fn watch_files(app: AppHandle) {
    std::thread::spawn(move || {
        let (tx, rx) = channel();
        let Ok(mut watcher) = notify::recommended_watcher(tx) else { return };
        if watcher.watch(&files::root(), notify::RecursiveMode::Recursive).is_err() {
            return;
        }
        let mut pending = false;
        loop {
            match rx.recv_timeout(Duration::from_millis(220)) {
                Ok(Ok(_)) => pending = true,
                Ok(Err(_)) => {}
                Err(RecvTimeoutError::Timeout) => {
                    if pending {
                        pending = false;
                        let _ = app.emit("fs-changed", ());
                    }
                }
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
    });
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            present_notifications_in_foreground();
            let _ = app_menu(app.handle());
            app.on_menu_event(|app, event| match event.id().as_ref() {
                "select-all" => {
                    let _ = app.emit("select-all", ());
                }
                "close-tab" => {
                    let _ = app.emit("close-tab", ());
                }
                "close-window" => close_window(app),
                id => {
                    if let Some((_, name, code)) = QUICK_SCRIPTS.iter().find(|(key, _, _)| *key == id) {
                        let _ = app.emit("quick-script", serde_json::json!({ "name": name, "code": code }));
                    }
                }
            });
            if !compat::webkit_supported() {
                compat::alert(
                    "Mko ware needs a newer Safari",
                    "Update Safari to 14.1 or later in Software Update, then open Mko ware again.",
                );
                std::process::exit(0);
            }
            if let Some(config) = app.config().app.windows.iter().find(|window| window.label == "main").cloned() {
                let transparent = config.transparent && compat::transparency();
                tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
                    .transparent(transparent)
                    .build()?;
            }
            app.manage(dock::DockState::default());
            app.manage(lsp::LspState::default());
            app.manage(live::LiveState::default());
            #[cfg(target_os = "macos")]
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.with_webview(|platform| unsafe { dock::mac::keep_painted(platform.inner().cast()) });
            }
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(watch_clients(handle.clone()));
            tauri::async_runtime::spawn(console::serve(handle.clone()));
            let fallback = handle.clone();
            watch_files(handle);
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(1500));
                if let Some(window) = fallback.get_webview_window("main") {
                    if !window.is_visible().unwrap_or(false) {
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            clients,
            execute,
            console_port,
            dock_frame,
            glass_mode,
            haptic,
            window_fullscreen,
            window_close,
            theme_parse,
            theme_copy,
            lsp_info,
            lsp_start,
            lsp_limit,
            lsp_live,
            lsp_connector,
            lsp_send,
            lsp_stop,
            system_caps,
            quick_fix,
            launch_instance,
            avatar_headshots,
            notify,
            focus_main,
            user_info,
            roots,
            list_dir,
            read_file,
            write_file,
            create_file,
            create_folder,
            rename_path,
            trash_path,
            move_path,
            add_autoexec,
            background_save,
            background_fetch,
            background_load,
            background_clear,
            reveal_path,
            app_settings,
            save_app_settings,
            opium_settings,
            save_opium_settings,
            roblox_info
        ])
        .build(tauri::generate_context!())
        .expect("error while running Mko ware")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                lsp::stop(app);
            }
        });
}
