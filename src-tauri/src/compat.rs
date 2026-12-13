#[cfg(target_os = "macos")]
use objc2::runtime::{AnyClass, AnyObject};
#[cfg(target_os = "macos")]
use objc2::{msg_send, sel};

const WEBKIT_FLOOR: u32 = 611;

pub fn limp(os: &str) -> bool {
    let mut parts = os.trim().split('.').map(|part| part.parse::<u32>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(major), minor) => (major, minor.unwrap_or(0)) < (10, 15),
        _ => false,
    }
}

pub fn webkit_supported() -> bool {
    tauri::webview_version()
        .ok()
        .and_then(|version| version.split('.').next().and_then(|head| head.parse::<u32>().ok()))
        .map_or(true, |head| head % 1000 >= WEBKIT_FLOOR)
}

#[cfg(target_os = "macos")]
pub fn transparency() -> bool {
    let Some(class) = AnyClass::get(c"WKWebViewConfiguration") else {
        return false;
    };
    class.responds_to(sel!(_setDrawsBackground:))
        || class.responds_to(sel!(setDrawsBackground:))
        || class.instance_variable(c"_drawsBackground").is_some()
}

#[cfg(not(target_os = "macos"))]
pub fn transparency() -> bool {
    true
}

#[cfg(target_os = "macos")]
pub fn alert(title: &str, text: &str) {
    let (Some(panel_class), Some(string_class), Some(app_class)) =
        (AnyClass::get(c"NSAlert"), AnyClass::get(c"NSString"), AnyClass::get(c"NSApplication"))
    else {
        return;
    };
    let (Ok(title), Ok(text)) = (std::ffi::CString::new(title), std::ffi::CString::new(text)) else {
        return;
    };
    unsafe {
        let app: *mut AnyObject = msg_send![app_class, sharedApplication];
        if !app.is_null() {
            let _: () = msg_send![app, activateIgnoringOtherApps: true];
        }
        let title: *mut AnyObject = msg_send![string_class, stringWithUTF8String: title.as_ptr()];
        let text: *mut AnyObject = msg_send![string_class, stringWithUTF8String: text.as_ptr()];
        let panel: *mut AnyObject = msg_send![panel_class, new];
        if panel.is_null() {
            return;
        }
        let _: () = msg_send![panel, setMessageText: title];
        let _: () = msg_send![panel, setInformativeText: text];
        let _: isize = msg_send![panel, runModal];
        let _: () = msg_send![panel, release];
    }
}

#[cfg(not(target_os = "macos"))]
pub fn alert(_title: &str, _text: &str) {}
