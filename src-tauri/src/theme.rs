use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;

const LIMIT: usize = 64 * 1024;
const NAME_LIMIT: usize = 24;
const COLORS: [&str; 10] = ["window", "panel", "raised", "text", "secondary", "muted", "faint", "accent", "onAccent", "error"];
const CODE: [&str; 12] = ["text", "keyword", "string", "number", "comment", "global", "special", "function", "property", "variable", "operator", "gutter"];
const SYNTAX: [&str; 10] = ["keyword", "string", "number", "comment", "global", "special", "function", "property", "variable", "operator"];

pub const TEMPLATE: &str = r##"{
  "name": "My theme",
  "appearance": "dark",
  "window": "#0c0c0e",
  "panel": "#101012",
  "raised": "#151517",
  "text": "#ededf0",
  "secondary": "#a3a3ab",
  "muted": "#8e8e97",
  "faint": "#55555d",
  "accent": "#f4f4f6",
  "onAccent": "#0d0d0f",
  "error": "#ff6961",
  "code": {
    "text": "#e8e8ec",
    "keyword": "#ffffff",
    "string": "#e3c4a3",
    "number": "#eaa9b6",
    "comment": "#6a6a74",
    "global": "#a3cfdc",
    "special": "#c4b6f4",
    "function": "#f0f0f3",
    "property": "#b3b3bc",
    "variable": "#d2d2d8",
    "operator": "#85858f",
    "gutter": "#4f4f57"
  }
}
"##;

#[derive(Serialize, Debug, PartialEq)]
pub struct Theme {
    pub name: String,
    pub light: bool,
    pub vars: Vec<(String, String)>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Rgb(u8, u8, u8);

impl Rgb {
    fn hex(self) -> String {
        format!("#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }

    fn triplet(self) -> String {
        format!("{} {} {}", self.0, self.1, self.2)
    }

    fn alpha(self, alpha: f32) -> String {
        format!("rgba({}, {}, {}, {})", self.0, self.1, self.2, alpha)
    }

    fn mix(self, other: Rgb, amount: f32) -> Rgb {
        let blend = |from: u8, to: u8| (from as f32 + (to as f32 - from as f32) * amount).round().clamp(0.0, 255.0) as u8;
        Rgb(blend(self.0, other.0), blend(self.1, other.1), blend(self.2, other.2))
    }

    fn bright(self) -> bool {
        0.299 * self.0 as f32 + 0.587 * self.1 as f32 + 0.114 * self.2 as f32 > 150.0
    }
}

fn color(text: &str) -> Option<Rgb> {
    let digits = text.trim().strip_prefix('#')?;
    if !digits.chars().all(|digit| digit.is_ascii_hexdigit()) {
        return None;
    }
    let wide: String = match digits.len() {
        3 => digits.chars().flat_map(|digit| [digit, digit]).collect(),
        6 => digits.to_string(),
        _ => return None,
    };
    let part = |at: usize| u8::from_str_radix(&wide[at..at + 2], 16).ok();
    Some(Rgb(part(0)?, part(2)?, part(4)?))
}

fn read(entry: &Value, label: &str) -> Result<Rgb, String> {
    entry.as_str().and_then(color).ok_or_else(|| format!("\"{label}\" must be a hex color like #1a1a1e"))
}

pub fn parse(text: &str) -> Result<Theme, String> {
    if text.len() > LIMIT {
        return Err("The file is too large to be a theme".into());
    }
    let value: Value = serde_json::from_str(text).map_err(|error| format!("The file is not valid JSON, see line {}", error.line()))?;
    let object = value.as_object().ok_or("A theme file must be a JSON object")?;
    let mut name = "Custom".to_string();
    let mut light = false;
    let mut colors: HashMap<&str, Rgb> = HashMap::new();
    let mut code: HashMap<&str, Rgb> = HashMap::new();
    for (key, entry) in object {
        match key.as_str() {
            "name" => {
                let given: String = entry.as_str().ok_or("\"name\" must be text")?.trim().chars().take(NAME_LIMIT).collect();
                if !given.is_empty() {
                    name = given;
                }
            }
            "appearance" => {
                light = match entry.as_str() {
                    Some("dark") => false,
                    Some("light") => true,
                    _ => return Err("\"appearance\" must be \"dark\" or \"light\"".into()),
                }
            }
            "code" => {
                let inner = entry.as_object().ok_or("\"code\" must be an object of colors")?;
                for (part, entry) in inner {
                    let label = format!("code.{part}");
                    let slot = CODE.iter().find(|slot| **slot == part.as_str()).ok_or_else(|| format!("\"{label}\" is not a theme setting"))?;
                    code.insert(slot, read(entry, &label)?);
                }
            }
            other => {
                let slot = COLORS.iter().find(|slot| **slot == other).ok_or_else(|| format!("\"{other}\" is not a theme setting"))?;
                colors.insert(slot, read(entry, other)?);
            }
        }
    }
    Ok(Theme { name, light, vars: build(light, &colors, &code) })
}

fn build(light: bool, colors: &HashMap<&str, Rgb>, code: &HashMap<&str, Rgb>) -> Vec<(String, String)> {
    let mut vars: Vec<(String, String)> = Vec::new();
    let mut set = |name: &str, value: String| vars.push((format!("--{name}"), value));
    let pick = |key: &str| colors.get(key).copied();
    let ink = if light { Rgb(0, 0, 0) } else { Rgb(255, 255, 255) };
    let window = pick("window");
    let panel = pick("panel");
    let raised = pick("raised").or(panel.map(|panel| panel.mix(ink, 0.04)));
    let ground = panel.or(window).unwrap_or(if light { Rgb(255, 255, 255) } else { Rgb(16, 16, 18) });

    if let Some(window) = window {
        set("base-solid", window.hex());
        set("base", window.alpha(if light { 0.94 } else { 0.9 }));
        set("web-bg", window.hex());
    }
    if let Some(panel) = panel {
        set("panel", panel.hex());
        if light {
            set("bg-sunken", panel.mix(ink, 0.05).hex());
        }
    }
    if let Some(raised) = raised {
        set("panel-2", raised.hex());
        set("surface-solid", raised.hex());
        set("surface-float", raised.alpha(if light { 0.97 } else { 0.96 }));
        if !light {
            set("exec-top", raised.mix(ink, 0.1).hex());
            set("exec-bottom", raised.mix(ink, 0.045).hex());
        }
    }

    let text = pick("text");
    if let Some(text) = text {
        set("text", text.hex());
    }
    for (key, name, amount) in [("secondary", "text-2", 0.34), ("muted", "text-3", 0.44), ("faint", "text-4", 0.7)] {
        if let Some(shade) = pick(key).or(text.map(|text| text.mix(ground, amount))) {
            set(name, shade.hex());
        }
    }

    let accent = pick("accent");
    if let Some(accent) = accent {
        set("accent", accent.hex());
        set("accent-hover", accent.mix(ink, 0.18).hex());
        set("accent-rgb", accent.triplet());
    }
    let on_accent = pick("onAccent").or(accent.map(|accent| if accent.bright() { Rgb(13, 13, 15) } else { Rgb(255, 255, 255) }));
    if let Some(on_accent) = on_accent {
        set("on-accent", on_accent.hex());
        set("on-accent-rgb", on_accent.triplet());
    }

    if let Some(error) = pick("error") {
        set("danger", error.hex());
        set("danger-fill", error.alpha(if light { 0.08 } else { 0.16 }));
        set("danger-edge", error.alpha(if light { 0.3 } else { 0.35 }));
    }

    let code_text = code.get("text").copied().or(text);
    if let Some(code_text) = code_text {
        set("code-text", code_text.hex());
        set("code-gutter-active", code_text.mix(ground, 0.1).hex());
    }
    if let Some(gutter) = code.get("gutter").copied() {
        set("code-gutter", gutter.hex());
        set("code-fold", gutter.mix(ink, 0.06).hex());
    }
    for part in SYNTAX {
        if let Some(shade) = code.get(part).copied() {
            set(&format!("syn-{part}"), shade.hex());
        }
    }
    vars
}

pub fn copy_template() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    if unsafe { mac::general().is_some_and(|board| mac::write(board, TEMPLATE)) } {
        return Ok(());
    }
    Err("The clipboard was not available".into())
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::rc::autoreleasepool;
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::msg_send;
    use std::ffi::CString;

    const PLAIN: &str = "public.utf8-plain-text";

    unsafe fn string(text: &str) -> Option<*mut AnyObject> {
        let raw = CString::new(text).ok()?;
        let value: *mut AnyObject = msg_send![AnyClass::get(c"NSString")?, stringWithUTF8String: raw.as_ptr()];
        (!value.is_null()).then_some(value)
    }

    pub unsafe fn general() -> Option<*mut AnyObject> {
        let board: *mut AnyObject = msg_send![AnyClass::get(c"NSPasteboard")?, generalPasteboard];
        (!board.is_null()).then_some(board)
    }

    pub unsafe fn write(board: *mut AnyObject, text: &str) -> bool {
        autoreleasepool(|_| {
            let (Some(value), Some(kind)) = (string(text), string(PLAIN)) else {
                return false;
            };
            let _: isize = msg_send![board, clearContents];
            msg_send![board, setString: value, forType: kind]
        })
    }

    #[cfg(test)]
    pub unsafe fn scratch() -> Option<*mut AnyObject> {
        let board: *mut AnyObject = msg_send![AnyClass::get(c"NSPasteboard")?, pasteboardWithUniqueName];
        (!board.is_null()).then_some(board)
    }

    #[cfg(test)]
    pub unsafe fn read(board: *mut AnyObject) -> Option<String> {
        autoreleasepool(|_| {
            let value: *mut AnyObject = msg_send![board, stringForType: string(PLAIN)?];
            if value.is_null() {
                return None;
            }
            let raw: *const std::ffi::c_char = msg_send![value, UTF8String];
            (!raw.is_null()).then(|| std::ffi::CStr::from_ptr(raw).to_string_lossy().into_owned())
        })
    }

    #[cfg(test)]
    pub unsafe fn discard(board: *mut AnyObject) {
        let _: () = msg_send![board, releaseGlobally];
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn writes_the_template_to_a_pasteboard() {
        unsafe {
            let board = mac::scratch().expect("a scratch pasteboard");
            assert!(mac::write(board, TEMPLATE));
            assert_eq!(mac::read(board).as_deref(), Some(TEMPLATE));
            mac::discard(board);
        }
    }

    fn var<'a>(theme: &'a Theme, name: &str) -> Option<&'a str> {
        theme.vars.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str())
    }

    #[test]
    fn template_loads_and_lists_every_setting() {
        let theme = parse(TEMPLATE).expect("template parses");
        assert_eq!(theme.name, "My theme");
        assert!(!theme.light);
        assert_eq!(var(&theme, "--text"), Some("#ededf0"));
        assert_eq!(var(&theme, "--base"), Some("rgba(12, 12, 14, 0.9)"));
        assert_eq!(var(&theme, "--syn-string"), Some("#e3c4a3"));
        assert_eq!(var(&theme, "--accent-rgb"), Some("244 244 246"));
        for key in COLORS {
            assert!(TEMPLATE.contains(&format!("\n  \"{key}\":")), "{key}");
        }
        for key in CODE {
            assert!(TEMPLATE.contains(&format!("\n    \"{key}\":")), "{key}");
        }
    }

    #[test]
    fn fills_in_what_is_left_out() {
        let theme = parse(r##"{ "panel": "#102030", "text": "#fff", "accent": "#2040ff" }"##).expect("parses");
        assert_eq!(theme.name, "Custom");
        assert_eq!(var(&theme, "--panel"), Some("#102030"));
        assert_eq!(var(&theme, "--text"), Some("#ffffff"));
        assert!(var(&theme, "--panel-2").is_some());
        assert!(var(&theme, "--text-2").is_some());
        assert_eq!(var(&theme, "--on-accent"), Some("#ffffff"));
        assert_eq!(var(&theme, "--base"), None);
        assert_eq!(parse("{}").expect("empty").vars.len(), 0);
    }

    #[test]
    fn light_themes_keep_their_own_shades() {
        let theme = parse(r##"{ "appearance": "light", "panel": "#ffffff", "error": "#d70015" }"##).expect("parses");
        assert!(theme.light);
        assert_eq!(var(&theme, "--danger-fill"), Some("rgba(215, 0, 21, 0.08)"));
        assert_eq!(var(&theme, "--exec-top"), None);
        assert!(var(&theme, "--bg-sunken").is_some());
    }

    #[test]
    fn explains_what_is_wrong() {
        assert_eq!(parse("nope").unwrap_err(), "The file is not valid JSON, see line 1");
        assert_eq!(parse("[]").unwrap_err(), "A theme file must be a JSON object");
        assert_eq!(parse(r##"{ "textt": "#fff" }"##).unwrap_err(), "\"textt\" is not a theme setting");
        assert_eq!(parse(r#"{ "text": "white" }"#).unwrap_err(), "\"text\" must be a hex color like #1a1a1e");
        assert_eq!(parse(r#"{ "code": { "keyword": 5 } }"#).unwrap_err(), "\"code.keyword\" must be a hex color like #1a1a1e");
        assert_eq!(parse(r##"{ "code": { "loop": "#fff" } }"##).unwrap_err(), "\"code.loop\" is not a theme setting");
        assert_eq!(parse(r#"{ "appearance": "sepia" }"#).unwrap_err(), "\"appearance\" must be \"dark\" or \"light\"");
        assert!(parse(&" ".repeat(LIMIT + 1)).is_err());
    }
}
