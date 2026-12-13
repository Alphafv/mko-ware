use std::sync::Mutex;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Runtime, WebviewBuilder, WebviewUrl};

const DOCK_TINT: f64 = 0.32;

#[derive(Default)]
pub struct DockState {
    pub on: Mutex<bool>,
    pub glass: Mutex<usize>,
}

pub fn set_mode<R: Runtime>(app: &AppHandle<R>, on: bool) -> tauri::Result<()> {
    let Some(state) = app.try_state::<DockState>() else {
        return Ok(());
    };
    {
        let Ok(mut current) = state.on.lock() else {
            return Ok(());
        };
        if *current == on {
            return Ok(());
        }
        *current = on;
    }
    if on {
        create(app)?;
    } else {
        destroy(app);
    }
    Ok(())
}

fn take(slot: &Mutex<usize>) -> usize {
    slot.lock().map(|mut value| std::mem::take(&mut *value)).unwrap_or(0)
}

fn create<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if app.get_webview("dock").is_some() || !crate::compat::transparency() {
        return Ok(());
    }
    let Some(main) = app.get_webview_window("main") else {
        return Ok(());
    };
    let window = main.as_ref().window();
    let builder = WebviewBuilder::new("dock", WebviewUrl::App("index.html".into()))
        .transparent(true)
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .initialization_script("window.__OW_DOCK__ = true;");
    let dock = window.add_child(builder, LogicalPosition::new(-4000.0, -4000.0), LogicalSize::new(320.0, 48.0))?;
    let _ = dock.hide();
    #[cfg(target_os = "macos")]
    {
        let handle = app.clone();
        dock.with_webview(move |platform| {
            let glass = unsafe {
                mac::keep_painted(platform.inner().cast());
                mac::install(platform.inner().cast(), DOCK_TINT)
            };
            if let Some(state) = handle.try_state::<DockState>() {
                if let Ok(mut slot) = state.glass.lock() {
                    *slot = glass;
                }
            }
        })?;
    }
    Ok(())
}

fn destroy<R: Runtime>(app: &AppHandle<R>) {
    if let Some(dock) = app.get_webview("dock") {
        let _ = dock.close();
    }
    #[cfg(target_os = "macos")]
    if let Some(state) = app.try_state::<DockState>() {
        let glass = take(&state.glass);
        if glass != 0 {
            let _ = app.run_on_main_thread(move || unsafe { mac::remove(glass as *mut _) });
        }
    }
}

pub fn place<R: Runtime>(app: &AppHandle<R>, x: f64, y: f64, width: f64, height: f64, radius: f64, visible: bool) {
    let Some(dock) = app.get_webview("dock") else {
        return;
    };
    if visible {
        let _ = dock.set_position(LogicalPosition::new(x, y));
        let _ = dock.set_size(LogicalSize::new(width, height));
        let _ = dock.show();
    } else {
        let _ = dock.hide();
    }
    #[cfg(target_os = "macos")]
    {
        let glass = app
            .try_state::<DockState>()
            .and_then(|state| state.glass.lock().ok().map(|slot| *slot))
            .unwrap_or(0);
        if glass != 0 {
            let _ = app.run_on_main_thread(move || unsafe {
                mac::frame(glass as *mut _, x, y, width, height, radius, visible);
            });
        }
    }
}

#[cfg(target_os = "macos")]
pub mod mac {
    use objc2::encode::{Encode, Encoding};
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::{msg_send, sel};

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Point {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Size {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Rect {
        origin: Point,
        size: Size,
    }

    unsafe impl Encode for Point {
        const ENCODING: Encoding = Encoding::Struct("CGPoint", &[Encoding::Double, Encoding::Double]);
    }

    unsafe impl Encode for Size {
        const ENCODING: Encoding = Encoding::Struct("CGSize", &[Encoding::Double, Encoding::Double]);
    }

    unsafe impl Encode for Rect {
        const ENCODING: Encoding = Encoding::Struct("CGRect", &[Point::ENCODING, Size::ENCODING]);
    }

    const ZERO: Rect = Rect { origin: Point { x: 0.0, y: 0.0 }, size: Size { width: 0.0, height: 0.0 } };

    const FULLSCREEN: usize = 1 << 14;
    const PERFORM_NOW: usize = 1;

    pub unsafe fn haptic(pattern: isize) {
        let Some(class) = AnyClass::get(c"NSHapticFeedbackManager") else {
            return;
        };
        let performer: *mut AnyObject = msg_send![class, defaultPerformer];
        if performer.is_null() {
            return;
        }
        let _: () = msg_send![performer, performFeedbackPattern: pattern, performanceTime: PERFORM_NOW];
    }

    pub unsafe fn fullscreen(window: *mut AnyObject) -> bool {
        if window.is_null() {
            return false;
        }
        let mask: usize = msg_send![window, styleMask];
        mask & FULLSCREEN != 0
    }

    const BELOW: isize = -1;

    unsafe fn responds(object: *mut AnyObject, selector: objc2::runtime::Sel) -> bool {
        msg_send![object, respondsToSelector: selector]
    }

    unsafe fn glass_view() -> *mut AnyObject {
        if let Some(class) = AnyClass::get(c"NSGlassEffectView") {
            let view: *mut AnyObject = msg_send![class, alloc];
            let view: *mut AnyObject = msg_send![view, initWithFrame: ZERO];
            let _: () = msg_send![view, setStyle: 0isize];
            if responds(view, sel!(setEffectIsInteractive:)) {
                let _: () = msg_send![view, setEffectIsInteractive: true];
            }
            view
        } else {
            let Some(class) = AnyClass::get(c"NSVisualEffectView") else {
                return std::ptr::null_mut();
            };
            let view: *mut AnyObject = msg_send![class, alloc];
            let view: *mut AnyObject = msg_send![view, initWithFrame: ZERO];
            let _: () = msg_send![view, setMaterial: 6isize];
            let _: () = msg_send![view, setBlendingMode: 1isize];
            let _: () = msg_send![view, setState: 1isize];
            let _: () = msg_send![view, setWantsLayer: true];
            view
        }
    }

    unsafe fn tint(glass: *mut AnyObject, alpha: f64) {
        if glass.is_null() || alpha <= 0.0 || !responds(glass, sel!(setTintColor:)) {
            return;
        }
        let Some(class) = AnyClass::get(c"NSColor") else {
            return;
        };
        let color: *mut AnyObject = msg_send![class, colorWithWhite: 0.0f64, alpha: alpha];
        let _: () = msg_send![glass, setTintColor: color];
    }

    unsafe fn round(glass: *mut AnyObject, radius: f64) {
        if responds(glass, sel!(setCornerRadius:)) {
            let _: () = msg_send![glass, setCornerRadius: radius];
        } else {
            let layer: *mut AnyObject = msg_send![glass, layer];
            if !layer.is_null() {
                let _: () = msg_send![layer, setCornerRadius: radius];
                let _: () = msg_send![layer, setMasksToBounds: true];
            }
        }
    }

    pub unsafe fn keep_painted(webview: *mut AnyObject) {
        if !webview.is_null() && responds(webview, sel!(_setWindowOcclusionDetectionEnabled:)) {
            let _: () = msg_send![webview, _setWindowOcclusionDetectionEnabled: false];
        }
    }

    pub unsafe fn install(webview: *mut AnyObject, alpha: f64) -> usize {
        if webview.is_null() {
            return 0;
        }
        let parent: *mut AnyObject = msg_send![webview, superview];
        if parent.is_null() {
            return 0;
        }
        let glass = glass_view();
        if glass.is_null() {
            return 0;
        }
        tint(glass, alpha);
        let _: () = msg_send![glass, setHidden: true];
        let _: () = msg_send![parent, addSubview: glass, positioned: BELOW, relativeTo: webview];
        glass as usize
    }

    pub unsafe fn remove(view: *mut AnyObject) {
        if view.is_null() {
            return;
        }
        let _: () = msg_send![view, removeFromSuperview];
        let _: () = msg_send![view, release];
    }

    pub unsafe fn frame(glass: *mut AnyObject, x: f64, y: f64, width: f64, height: f64, radius: f64, visible: bool) {
        let parent: *mut AnyObject = msg_send![glass, superview];
        if parent.is_null() {
            return;
        }
        let flipped: bool = msg_send![parent, isFlipped];
        let bounds: Rect = msg_send![parent, bounds];
        let top = if flipped { y } else { bounds.size.height - y - height };
        let rect = Rect { origin: Point { x, y: top }, size: Size { width, height } };
        let _: () = msg_send![glass, setFrame: rect];
        round(glass, radius);
        let _: () = msg_send![glass, setHidden: !visible];
    }
}
