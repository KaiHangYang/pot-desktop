use crate::config::{get, set};
use crate::window::{
    asr_record, input_translate, ocr_recognize, ocr_translate, selection_translate, selection_tts,
};
use crate::APP;
use log::{info, warn};
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[cfg(target_os = "linux")]
mod gnome_wayland {
    use crate::config::get;
    use log::{info, warn};
    use std::process::Command;

    const MEDIA_KEYS_SCHEMA: &str = "org.gnome.settings-daemon.plugins.media-keys";
    const CUSTOM_KEY_SCHEMA: &str =
        "org.gnome.settings-daemon.plugins.media-keys.custom-keybinding";
    const BASE_PATH: &str = "/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings";

    pub fn is_gnome_wayland() -> bool {
        let is_wayland = std::env::var("XDG_SESSION_TYPE")
            .map(|v| v.eq_ignore_ascii_case("wayland"))
            .unwrap_or(false)
            || std::env::var("WAYLAND_DISPLAY")
                .map(|v| !v.is_empty())
                .unwrap_or(false);
        if !is_wayland {
            return false;
        }
        let is_gnome = std::env::var("XDG_CURRENT_DESKTOP")
            .map(|v| v.to_ascii_lowercase().contains("gnome"))
            .unwrap_or(false);
        if !is_gnome {
            return false;
        }
        Command::new("gsettings")
            .args(["get", MEDIA_KEYS_SCHEMA, "custom-keybindings"])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    fn slot_info(name: &str) -> Option<(&'static str, &'static str, &'static str)> {
        match name {
            "hotkey_selection_translate" => Some((
                "pot-selection-translate",
                "Pot Selection Translate",
                "selection_translate",
            )),
            "hotkey_selection_tts" => {
                Some(("pot-selection-tts", "Pot Selection TTS", "selection_tts"))
            }
            "hotkey_input_translate" => Some((
                "pot-input-translate",
                "Pot Input Translate",
                "input_translate",
            )),
            "hotkey_ocr_recognize" => {
                Some(("pot-ocr-recognize", "Pot OCR Recognize", "ocr_recognize"))
            }
            "hotkey_ocr_translate" => {
                Some(("pot-ocr-translate", "Pot OCR Translate", "ocr_translate"))
            }
            "hotkey_asr" => Some(("pot-asr", "Pot ASR", "asr")),
            _ => None,
        }
    }

    pub fn to_gnome_binding(hotkey: &str) -> String {
        let parts: Vec<&str> = hotkey
            .split('+')
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .collect();
        let mut out = String::new();
        for part in parts {
            match part {
                "Ctrl" | "Control" => out.push_str("<Control>"),
                "Shift" => out.push_str("<Shift>"),
                "Alt" => out.push_str("<Alt>"),
                "Super" | "Command" | "Meta" => out.push_str("<Super>"),
                "`" => out.push_str("grave"),
                "\\" => out.push_str("backslash"),
                "[" => out.push_str("bracketleft"),
                "]" => out.push_str("bracketright"),
                "," => out.push_str("comma"),
                "=" => out.push_str("equal"),
                "-" => out.push_str("minus"),
                "PLUS" => out.push_str("plus"),
                "." => out.push_str("period"),
                "'" => out.push_str("apostrophe"),
                ";" => out.push_str("semicolon"),
                "/" => out.push_str("slash"),
                "Backspace" => out.push_str("BackSpace"),
                "Capslock" => out.push_str("Caps_Lock"),
                "Contextmenu" => out.push_str("Menu"),
                "Space" => out.push_str("space"),
                "Pagedown" => out.push_str("Page_Down"),
                "Pageup" => out.push_str("Page_Up"),
                "Esc" => out.push_str("Escape"),
                "Printscreen" => out.push_str("Print"),
                "Scrolllock" => out.push_str("Scroll_Lock"),
                k if k.starts_with("Num") && k.len() > 3 => {
                    out.push_str("KP_");
                    out.push_str(&k[3..]);
                }
                k if k.len() == 1 && k.chars().all(|c| c.is_ascii_alphabetic()) => {
                    out.push_str(&k.to_ascii_lowercase());
                }
                other => out.push_str(other),
            }
        }
        out
    }

    fn get_custom_paths() -> Result<Vec<String>, String> {
        let output = Command::new("gsettings")
            .args(["get", MEDIA_KEYS_SCHEMA, "custom-keybindings"])
            .output()
            .map_err(|e| format!("Failed to run gsettings: {}", e))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let mut paths = Vec::new();
        for token in raw.split('\'') {
            if token.starts_with('/') {
                paths.push(token.to_string());
            }
        }
        Ok(paths)
    }

    fn set_custom_paths(paths: &[String]) -> Result<(), String> {
        let formatted = if paths.is_empty() {
            "@as []".to_string()
        } else {
            let quoted: Vec<String> = paths.iter().map(|p| format!("'{}'", p)).collect();
            format!("[{}]", quoted.join(", "))
        };
        let output = Command::new("gsettings")
            .args(["set", MEDIA_KEYS_SCHEMA, "custom-keybindings", &formatted])
            .output()
            .map_err(|e| format!("Failed to update custom-keybindings: {}", e))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        Ok(())
    }

    fn set_key_prop(path: &str, prop: &str, value: &str) -> Result<(), String> {
        let schema_path = format!("{}:{}", CUSTOM_KEY_SCHEMA, path);
        let output = Command::new("gsettings")
            .args(["set", &schema_path, prop, value])
            .output()
            .map_err(|e| format!("Failed to set {}: {}", prop, e))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        Ok(())
    }

    fn get_key_prop(path: &str, prop: &str) -> Option<String> {
        let schema_path = format!("{}:{}", CUSTOM_KEY_SCHEMA, path);
        let output = Command::new("gsettings")
            .args(["get", &schema_path, prop])
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Some(raw.trim_matches('\'').to_string())
    }

    pub fn register(name: &str, hotkey: &str) -> Result<(), String> {
        let Some((slug, title, endpoint)) = slot_info(name) else {
            return Ok(());
        };
        let port = get("server_port")
            .and_then(|v| v.as_i64())
            .unwrap_or(60828);
        let path = format!("{}/{}/", BASE_PATH, slug);
        let binding = to_gnome_binding(hotkey);
        let command = format!("curl -s http://127.0.0.1:{}/{}", port, endpoint);

        let mut paths = get_custom_paths()?;
        if !paths.iter().any(|p| p == &path) {
            paths.push(path.clone());
            set_custom_paths(&paths)?;
        }
        set_key_prop(&path, "name", title)?;
        set_key_prop(&path, "command", &command)?;
        set_key_prop(&path, "binding", &binding)?;
        info!(
            "Registered GNOME Wayland shortcut: {} ({}) -> {}",
            hotkey, binding, command
        );
        Ok(())
    }

    pub fn unregister(name: &str) -> Result<(), String> {
        let Some((slug, _, _)) = slot_info(name) else {
            return Ok(());
        };
        let path = format!("{}/{}/", BASE_PATH, slug);
        let mut paths = get_custom_paths()?;
        let prev_len = paths.len();
        paths.retain(|p| p != &path);
        if paths.len() != prev_len {
            let _ = set_key_prop(&path, "binding", "");
            set_custom_paths(&paths)?;
            info!("Unregistered GNOME Wayland shortcut: {}", name);
        } else {
            warn!("GNOME Wayland shortcut not present when unregistering: {}", name);
        }
        Ok(())
    }

    pub fn is_registered(hotkey: &str) -> bool {
        let target = to_gnome_binding(hotkey);
        if target.is_empty() {
            return false;
        }
        let Ok(paths) = get_custom_paths() else {
            return false;
        };
        for path in paths {
            if let Some(binding) = get_key_prop(&path, "binding") {
                if binding.eq_ignore_ascii_case(&target) {
                    return true;
                }
            }
        }
        false
    }
}

fn register<F>(app_handle: &AppHandle, name: &str, handler: F, key: &str) -> Result<(), String>
where
    F: Fn() + Send + Sync + 'static,
{
    let hotkey = {
        if key.is_empty() {
            match get(name) {
                Some(v) => v.as_str().unwrap().to_string(),
                None => {
                    set(name, "");
                    String::new()
                }
            }
        } else {
            key.to_string()
        }
    };

    if !hotkey.is_empty() {
        #[cfg(target_os = "linux")]
        if gnome_wayland::is_gnome_wayland() {
            return gnome_wayland::register(name, &hotkey);
        }

        match app_handle
            .global_shortcut()
            .on_shortcut(hotkey.as_str(), move |_app, _shortcut, event| {
                if event.state() == ShortcutState::Pressed {
                    handler();
                }
            }) {
            Ok(()) => {
                info!("Registered global shortcut: {} for {}", hotkey, name);
            }
            Err(e) => {
                warn!("Failed to register global shortcut: {} {:?}", hotkey, e);
                return Err(e.to_string());
            }
        };
    }
    Ok(())
}

// Register global shortcuts
pub fn register_shortcut(shortcut: &str) -> Result<(), String> {
    let app_handle = APP.get().unwrap();
    match shortcut {
        "hotkey_selection_translate" => register(
            app_handle,
            "hotkey_selection_translate",
            selection_translate,
            "",
        )?,
        "hotkey_selection_tts" => {
            register(app_handle, "hotkey_selection_tts", selection_tts, "")?
        }
        "hotkey_input_translate" => {
            register(app_handle, "hotkey_input_translate", input_translate, "")?
        }
        "hotkey_ocr_recognize" => register(app_handle, "hotkey_ocr_recognize", ocr_recognize, "")?,
        "hotkey_ocr_translate" => register(app_handle, "hotkey_ocr_translate", ocr_translate, "")?,
        "hotkey_asr" => register(app_handle, "hotkey_asr", asr_record, "")?,
        "all" => {
            register(
                app_handle,
                "hotkey_selection_translate",
                selection_translate,
                "",
            )?;
            register(app_handle, "hotkey_selection_tts", selection_tts, "")?;
            register(app_handle, "hotkey_input_translate", input_translate, "")?;
            register(app_handle, "hotkey_ocr_recognize", ocr_recognize, "")?;
            register(app_handle, "hotkey_ocr_translate", ocr_translate, "")?;
            register(app_handle, "hotkey_asr", asr_record, "")?;
        }
        _ => {}
    }
    Ok(())
}

#[tauri::command]
pub fn register_shortcut_by_frontend(name: &str, shortcut: &str) -> Result<(), String> {
    let app_handle = APP.get().unwrap();
    match name {
        "hotkey_selection_translate" => register(
            app_handle,
            "hotkey_selection_translate",
            selection_translate,
            shortcut,
        )?,
        "hotkey_selection_tts" => register(
            app_handle,
            "hotkey_selection_tts",
            selection_tts,
            shortcut,
        )?,
        "hotkey_input_translate" => register(
            app_handle,
            "hotkey_input_translate",
            input_translate,
            shortcut,
        )?,
        "hotkey_ocr_recognize" => {
            register(app_handle, "hotkey_ocr_recognize", ocr_recognize, shortcut)?
        }
        "hotkey_ocr_translate" => {
            register(app_handle, "hotkey_ocr_translate", ocr_translate, shortcut)?
        }
        "hotkey_asr" => register(app_handle, "hotkey_asr", asr_record, shortcut)?,
        _ => {}
    }
    Ok(())
}

#[tauri::command]
#[allow(unused_variables)]
pub fn unregister_shortcut_by_frontend(name: &str, shortcut: &str) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if gnome_wayland::is_gnome_wayland() {
        return gnome_wayland::unregister(name);
    }

    if !shortcut.is_empty() {
        let app_handle = APP.get().unwrap();
        let _ = app_handle.global_shortcut().unregister(shortcut);
    }
    Ok(())
}

#[tauri::command]
pub fn is_shortcut_registered(shortcut: &str) -> bool {
    if shortcut.is_empty() {
        return false;
    }
    #[cfg(target_os = "linux")]
    if gnome_wayland::is_gnome_wayland() {
        return gnome_wayland::is_registered(shortcut);
    }

    let app_handle = APP.get().unwrap();
    app_handle.global_shortcut().is_registered(shortcut)
}
