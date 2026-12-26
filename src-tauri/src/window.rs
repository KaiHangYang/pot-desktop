#[cfg(any(target_os = "macos", target_os = "linux"))]
use std::fs;

use crate::config::get;
use crate::config::set;
use crate::StringWrapper;
use crate::TtsStringWrapper;
use crate::APP;
#[cfg(any(target_os = "macos", target_os = "linux"))]
use dirs::cache_dir;
use log::{info, warn};
use tauri::{Emitter, Listener, Manager, Monitor, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

// Get daemon window instance
fn get_daemon_window() -> WebviewWindow {
    let app_handle = APP.get().unwrap();
    match app_handle.get_webview_window("daemon") {
        Some(v) => v,
        None => {
            warn!("Daemon window not found, create new daemon window!");
            WebviewWindowBuilder::new(
                app_handle,
                "daemon",
                WebviewUrl::App("daemon.html".into()),
            )
            .title("Daemon")
            .visible(false)
            .build()
            .unwrap()
        }
    }
}

// Get monitor where the mouse is currently located
fn get_current_monitor(x: i32, y: i32) -> Option<Monitor> {
    info!("Mouse position: {}, {}", x, y);
    let daemon_window = get_daemon_window();
    let monitors = daemon_window.available_monitors().unwrap_or_default();

    for m in &monitors {
        let size = m.size();
        let position = m.position();

        if x >= position.x
            && x <= (position.x + size.width as i32)
            && y >= position.y
            && y <= (position.y + size.height as i32)
        {
            info!("Current Monitor: {:?}", m);
            return Some(m.clone());
        }
    }
    warn!("Current Monitor not found, using primary/first monitor");
    daemon_window
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| monitors.into_iter().next())
}

fn get_window_monitor(window: &WebviewWindow) -> Option<Monitor> {
    window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
        .or_else(|| window.available_monitors().ok()?.into_iter().next())
}

// Creating a window on the mouse monitor
fn build_window(label: &str, title: &str) -> (WebviewWindow, bool) {
    use mouse_position::mouse_position::{Mouse, Position};

    let mouse_position = match Mouse::get_mouse_position() {
        Mouse::Position { x, y } => Position { x, y },
        Mouse::Error => {
            warn!("Mouse position not found, using (0, 0) as default");
            Position { x: 0, y: 0 }
        }
    };
    let current_monitor = get_current_monitor(mouse_position.x, mouse_position.y);

    let app_handle = APP.get().unwrap();
    match app_handle.get_webview_window(label) {
        Some(v) => {
            info!("Window existence: {}", label);
            let _ = v.set_focus();
            (v, true)
        }
        None => {
            info!("Window not existence, Creating new window: {}", label);
            let mut builder = WebviewWindowBuilder::new(
                app_handle,
                label,
                WebviewUrl::App("index.html".into()),
            )
            .focused(true)
            .title(title)
            .visible(false);

            if let Some(m) = current_monitor {
                let position = m.position();
                builder = builder.position(position.x.into(), position.y.into());
            }

            if label == "asr" {
                builder = builder.disable_drag_drop_handler();
            }
            if label == "tts" {
                builder = builder.always_on_top(true);
            }

            #[cfg(target_os = "macos")]
            {
                builder = builder
                    .title_bar_style(tauri::TitleBarStyle::Overlay)
                    .hidden_title(true);
            }
            #[cfg(target_os = "windows")]
            {
                builder = builder.transparent(true).decorations(false);
            }
            #[cfg(target_os = "linux")]
            {
                builder = builder.transparent(false).decorations(false);
            }
            #[cfg(not(target_os = "linux"))]
            {
                if label != "screenshot" {
                    builder = builder.shadow(true);
                }
            }
            let window = builder.build().unwrap();
            let _ = window.current_monitor();
            (window, false)
        }
    }
}

pub fn config_window() {
    let (window, _exists) = build_window("config", "Config");
    let _ = window.set_min_size(Some(tauri::LogicalSize::new(800, 400)));
    let _ = window.set_size(tauri::LogicalSize::new(800, 600));
    let _ = window.center();
}

fn translate_window() -> WebviewWindow {
    use mouse_position::mouse_position::{Mouse, Position};
    // Mouse physical position
    let mut mouse_position = match Mouse::get_mouse_position() {
        Mouse::Position { x, y } => Position { x, y },
        Mouse::Error => {
            warn!("Mouse position not found, using (0, 0) as default");
            Position { x: 0, y: 0 }
        }
    };
    let (window, exists) = build_window("translate", "Translate");
    if exists {
        return window;
    }
    let _ = window.set_skip_taskbar(true);
    // Get Translate Window Size
    let width = match get("translate_window_width") {
        Some(v) => v.as_i64().unwrap(),
        None => {
            set("translate_window_width", 350);
            350
        }
    };
    let height = match get("translate_window_height") {
        Some(v) => v.as_i64().unwrap(),
        None => {
            set("translate_window_height", 420);
            420
        }
    };

    let monitor = get_window_monitor(&window);
    let dpi = monitor.as_ref().map(|m| m.scale_factor()).unwrap_or(1.0);

    let _ = window.set_size(tauri::LogicalSize::new(width as f64, height as f64));

    let position_type = match get("translate_window_position") {
        Some(v) => v.as_str().unwrap().to_string(),
        None => "mouse".to_string(),
    };

    match position_type.as_str() {
        "mouse" => {
            if let Some(monitor) = monitor {
                // Adjust window position
                let monitor_size = monitor.size();
                let monitor_size_width = monitor_size.width as f64;
                let monitor_size_height = monitor_size.height as f64;
                let monitor_position = monitor.position();
                let monitor_position_x = monitor_position.x as f64;
                let monitor_position_y = monitor_position.y as f64;

                if mouse_position.x as f64 + width as f64 * dpi
                    > monitor_position_x + monitor_size_width
                {
                    mouse_position.x -= (width as f64 * dpi) as i32;
                    if (mouse_position.x as f64) < monitor_position_x {
                        mouse_position.x = monitor_position_x as i32;
                    }
                }
                if mouse_position.y as f64 + height as f64 * dpi
                    > monitor_position_y + monitor_size_height
                {
                    mouse_position.y -= (height as f64 * dpi) as i32;
                    if (mouse_position.y as f64) < monitor_position_y {
                        mouse_position.y = monitor_position_y as i32;
                    }
                }

                let _ = window.set_position(tauri::PhysicalPosition::new(
                    mouse_position.x,
                    mouse_position.y,
                ));
            }
        }
        _ => {
            let position_x = match get("translate_window_position_x") {
                Some(v) => v.as_i64().unwrap(),
                None => 0,
            };
            let position_y = match get("translate_window_position_y") {
                Some(v) => v.as_i64().unwrap(),
                None => 0,
            };
            let _ = window.set_position(tauri::PhysicalPosition::new(
                (position_x as f64) * dpi,
                (position_y as f64) * dpi,
            ));
        }
    }

    window
}

pub fn selection_translate() {
    use selection::get_text;
    // Get Selected Text
    let text = get_text();
    if !text.trim().is_empty() {
        let app_handle = APP.get().unwrap();
        // Write into State
        let state: tauri::State<StringWrapper> = app_handle.state();
        state.0.lock().unwrap().replace_range(.., &text);
    }

    let window = translate_window();
    window.emit("new_text", text).unwrap();
}

fn tts_window() -> WebviewWindow {
    use mouse_position::mouse_position::{Mouse, Position};
    let mut mouse_position = match Mouse::get_mouse_position() {
        Mouse::Position { x, y } => Position { x, y },
        Mouse::Error => {
            warn!("Mouse position not found, using (0, 0) as default");
            Position { x: 0, y: 0 }
        }
    };
    let (window, exists) = build_window("tts", "TTS");
    if exists {
        return window;
    }
    let _ = window.set_skip_taskbar(true);
    let _ = window.set_always_on_top(true);

    let width: i64 = 360;
    let height: i64 = 156;

    let monitor = get_window_monitor(&window);
    let dpi = monitor.as_ref().map(|m| m.scale_factor()).unwrap_or(1.0);

    let _ = window.set_size(tauri::LogicalSize::new(width as f64, height as f64));

    if let Some(monitor) = monitor {
        let monitor_size = monitor.size();
        let monitor_size_width = monitor_size.width as f64;
        let monitor_size_height = monitor_size.height as f64;
        let monitor_position = monitor.position();
        let monitor_position_x = monitor_position.x as f64;
        let monitor_position_y = monitor_position.y as f64;

        if mouse_position.x as f64 + width as f64 * dpi > monitor_position_x + monitor_size_width {
            mouse_position.x -= (width as f64 * dpi) as i32;
            if (mouse_position.x as f64) < monitor_position_x {
                mouse_position.x = monitor_position_x as i32;
            }
        }
        if mouse_position.y as f64 + height as f64 * dpi > monitor_position_y + monitor_size_height {
            mouse_position.y -= (height as f64 * dpi) as i32;
            if (mouse_position.y as f64) < monitor_position_y {
                mouse_position.y = monitor_position_y as i32;
            }
        }

        let _ = window.set_position(tauri::PhysicalPosition::new(
            mouse_position.x,
            mouse_position.y,
        ));
    }

    window
}

pub fn selection_tts() {
    use selection::get_text;
    let text = get_text();
    let app_handle = APP.get().unwrap();
    let state: tauri::State<TtsStringWrapper> = app_handle.state();
    state.0.lock().unwrap().replace_range(.., &text);

    let window = tts_window();
    window.emit("new_tts_text", text).unwrap();
}

pub fn input_translate() {
    let app_handle = APP.get().unwrap();
    // Clear State
    let state: tauri::State<StringWrapper> = app_handle.state();
    state
        .0
        .lock()
        .unwrap()
        .replace_range(.., "[INPUT_TRANSLATE]");
    let window = translate_window();
    let position_type = match get("translate_window_position") {
        Some(v) => v.as_str().unwrap().to_string(),
        None => "mouse".to_string(),
    };
    if position_type == "mouse" {
        let _ = window.center();
    }

    window.emit("new_text", "[INPUT_TRANSLATE]").unwrap();
}

pub fn text_translate(text: String) {
    let app_handle = APP.get().unwrap();
    // Clear State
    let state: tauri::State<StringWrapper> = app_handle.state();
    state.0.lock().unwrap().replace_range(.., &text);
    let window = translate_window();
    window.emit("new_text", text).unwrap();
}

pub fn image_translate() {
    let app_handle = APP.get().unwrap();
    let state: tauri::State<StringWrapper> = app_handle.state();
    state
        .0
        .lock()
        .unwrap()
        .replace_range(.., "[IMAGE_TRANSLATE]");
    let window = translate_window();
    window.emit("new_text", "[IMAGE_TRANSLATE]").unwrap();
}

pub fn recognize_window() {
    let (window, exists) = build_window("recognize", "Recognize");
    if exists {
        window.emit("new_image", "").unwrap();
        return;
    }
    let width = match get("recognize_window_width") {
        Some(v) => v.as_i64().unwrap(),
        None => {
            set("recognize_window_width", 800);
            800
        }
    };
    let height = match get("recognize_window_height") {
        Some(v) => v.as_i64().unwrap(),
        None => {
            set("recognize_window_height", 400);
            400
        }
    };
    let _ = window.set_size(tauri::LogicalSize::new(width as f64, height as f64));
    let _ = window.center();
    window.emit("new_image", "").unwrap();
}

pub fn asr_window() {
    let (window, exists) = build_window("asr", "Asr");
    if exists {
        if window.is_minimized().unwrap() {
            window.unminimize().unwrap();
        }
        window.show().unwrap();
        window.set_focus().unwrap();
        return;
    }
    let width = match get("asr_window_width") {
        Some(v) => v.as_i64().unwrap(),
        None => {
            set("asr_window_width", 800);
            800
        }
    };
    let height = match get("asr_window_height") {
        Some(v) => v.as_i64().unwrap(),
        None => {
            set("asr_window_height", 400);
            400
        }
    };
    let _ = window.set_size(tauri::LogicalSize::new(width as f64, height as f64));
    let _ = window.center();
    let _ = window.show();
    let _ = window.set_focus();
}

pub fn asr_record() {
    asr_window();
}

#[cfg(not(target_os = "macos"))]
fn screenshot_window() -> WebviewWindow {
    let (window, _exists) = build_window("screenshot", "Screenshot");

    window.set_skip_taskbar(true).unwrap();
    #[cfg(target_os = "macos")]
    {
        let monitor = window.current_monitor().unwrap().unwrap();
        let size = monitor.size();
        window.set_decorations(false).unwrap();
        window.set_size(*size).unwrap();
    }

    #[cfg(not(target_os = "macos"))]
    window.set_fullscreen(true).unwrap();

    window.set_always_on_top(true).unwrap();
    window
}

#[cfg(target_os = "linux")]
fn is_wayland_session() -> bool {
    std::env::var("XDG_SESSION_TYPE")
        .map(|v| v.eq_ignore_ascii_case("wayland"))
        .unwrap_or(false)
        || std::env::var("WAYLAND_DISPLAY")
            .map(|v| !v.is_empty())
            .unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn portal_wayland_screenshot<F>(on_success: F)
where
    F: FnOnce() + Send + 'static,
{
    std::thread::spawn(move || {
        let app_handle = APP.get().unwrap();
        let mut app_cache_dir_path = cache_dir().expect("Get Cache Dir Failed");
        app_cache_dir_path.push(&app_handle.config().identifier);
        if !app_cache_dir_path.exists() {
            let _ = fs::create_dir_all(&app_cache_dir_path);
        }
        app_cache_dir_path.push("pot_screenshot_cut.png");
        let _ = fs::remove_file(&app_cache_dir_path);

        let result = pollster::block_on(async {
            let response = ashpd::desktop::screenshot::Screenshot::request()
                .interactive(true)
                .modal(true)
                .send()
                .await?
                .response()?;
            Ok::<String, ashpd::Error>(response.uri().as_str().to_string())
        });

        match result {
            Ok(uri_str) => {
                info!("Wayland portal screenshot URI: {}", uri_str);
                if let Ok(url) = reqwest::Url::parse(&uri_str) {
                    if let Ok(src_path) = url.to_file_path() {
                        if let Err(e) = fs::copy(&src_path, &app_cache_dir_path) {
                            warn!("Failed to copy portal screenshot: {}", e);
                            return;
                        }
                        on_success();
                    }
                }
            }
            Err(e) => {
                warn!("Wayland portal screenshot canceled or failed: {}", e);
            }
        }
    });
}

pub fn ocr_recognize() {
    #[cfg(target_os = "macos")]
    {
        let app_handle = APP.get().unwrap();
        let mut app_cache_dir_path = cache_dir().expect("Get Cache Dir Failed");
        app_cache_dir_path.push(&app_handle.config().identifier);
        if !app_cache_dir_path.exists() {
            // 创建目录
            fs::create_dir_all(&app_cache_dir_path).expect("Create Cache Dir Failed");
        }
        app_cache_dir_path.push("pot_screenshot_cut.png");

        let path = app_cache_dir_path.to_string_lossy().replace("\\\\?\\", "");
        println!("Screenshot path: {}", path);
        if let Ok(_output) = std::process::Command::new("/usr/sbin/screencapture")
            .arg("-i")
            .arg("-r")
            .arg(path)
            .output()
        {
            recognize_window();
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        #[cfg(target_os = "linux")]
        if is_wayland_session() {
            portal_wayland_screenshot(recognize_window);
            return;
        }
        let window = screenshot_window();
        let window_ = window.clone();
        window.listen("success", move |event| {
            recognize_window();
            window_.unlisten(event.id())
        });
    }
}
pub fn ocr_translate() {
    #[cfg(target_os = "macos")]
    {
        let app_handle = APP.get().unwrap();
        let mut app_cache_dir_path = cache_dir().expect("Get Cache Dir Failed");
        app_cache_dir_path.push(&app_handle.config().identifier);
        if !app_cache_dir_path.exists() {
            // 创建目录
            fs::create_dir_all(&app_cache_dir_path).expect("Create Cache Dir Failed");
        }
        app_cache_dir_path.push("pot_screenshot_cut.png");

        let path = app_cache_dir_path.to_string_lossy().replace("\\\\?\\", "");
        println!("Screenshot path: {}", path);
        if let Ok(_output) = std::process::Command::new("/usr/sbin/screencapture")
            .arg("-i")
            .arg("-r")
            .arg(path)
            .output()
        {
            image_translate();
            ();
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        #[cfg(target_os = "linux")]
        if is_wayland_session() {
            portal_wayland_screenshot(image_translate);
            return;
        }
        let window = screenshot_window();
        let window_ = window.clone();
        window.listen("success", move |event| {
            image_translate();
            window_.unlisten(event.id())
        });
    }
}

#[tauri::command(async)]
pub fn updater_window() {
    let (window, _exists) = build_window("updater", "Updater");
    window
        .set_min_size(Some(tauri::LogicalSize::new(600, 400)))
        .unwrap();
    window.set_size(tauri::LogicalSize::new(600, 400)).unwrap();
    window.center().unwrap();
}
