use dirs::data_local_dir;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime};

const ASR_UPLOAD_RETENTION: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const ASR_CACHE_CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);

pub fn start_asr_cache_cleanup(cache_dir: PathBuf) {
    thread::spawn(move || loop {
        clean_asr_uploads(&cache_dir, SystemTime::now());
        thread::sleep(ASR_CACHE_CHECK_INTERVAL);
    });
}

fn clean_asr_uploads(cache_dir: &Path, now: SystemTime) {
    let cache_dir = match cache_dir.canonicalize() {
        Ok(path) => path,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return,
        Err(e) => {
            log::warn!("Could not locate the ASR upload cache: {}", e);
            return;
        }
    };

    // Older versions stored uploads directly under AppCache.
    clean_asr_upload_directory(&cache_dir, now);
    let asr_dir = cache_dir.join("asr");
    if asr_dir
        .canonicalize()
        .is_ok_and(|resolved| resolved == asr_dir)
    {
        clean_asr_upload_directory(&asr_dir, now);
    }
}

fn clean_asr_upload_directory(dir: &Path, now: SystemTime) {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return,
        Err(e) => {
            log::warn!(
                "Could not scan the ASR upload cache at {}: {}",
                dir.display(),
                e
            );
            return;
        }
    };

    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some((timestamp, extension)) = name
            .to_str()
            .and_then(|name| name.strip_prefix("pot_asr_upload_"))
            .and_then(|name| name.split_once('.'))
        else {
            continue;
        };
        if timestamp.is_empty()
            || !timestamp.bytes().all(|byte| byte.is_ascii_digit())
            || extension.is_empty()
        {
            continue;
        }

        // DirEntry metadata describes the entry itself, including any symlink.
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        let expired = metadata
            .modified()
            .ok()
            .and_then(|modified| now.duration_since(modified).ok())
            .is_some_and(|age| age >= ASR_UPLOAD_RETENTION);
        if metadata.is_file() && expired {
            if let Err(e) = fs::remove_file(entry.path()) {
                if e.kind() != io::ErrorKind::NotFound {
                    log::warn!(
                        "Could not remove expired ASR upload {}: {}",
                        entry.path().display(),
                        e
                    );
                }
            }
        }
    }
}

pub fn get_app_root() -> Option<PathBuf> {
    // This logic mimics how Tauri resolves the local data directory on Windows.
    // It's usually %LOCALAPPDATA%/com.pot-app.desktop
    if let Some(mut data_dir) = data_local_dir() {
        data_dir.push("com.pot-app.desktop");
        return Some(data_dir);
    }
    None
}

pub fn check_and_clear_cache() {
    if let Some(app_root) = get_app_root() {
        let flag_file = app_root.join(".clear_webview_cache");
        if flag_file.exists() {
            println!("Cache clear flag found. Clearing WebView2 data...");
            let webview_dir = app_root.join("EBWebView");
            if webview_dir.exists() {
                // Retry logic for deletion
                let max_retries = 5;
                for i in 0..max_retries {
                    if let Err(e) = fs::remove_dir_all(&webview_dir) {
                        eprintln!("Failed to remove WebView2 data (attempt {}/{}): {}", i + 1, max_retries, e);
                        std::thread::sleep(std::time::Duration::from_millis(1000));
                    } else {
                        println!("WebView2 data cleared successfully.");
                        break;
                    }
                }
            }
            let _ = fs::remove_file(flag_file);
        }
    }
}

pub fn set_clear_cache_flag() -> Result<(), String> {
    if let Some(app_root) = get_app_root() {
        if !app_root.exists() {
             let _ = fs::create_dir_all(&app_root);
        }
        let flag_file = app_root.join(".clear_webview_cache");
        if let Err(e) = fs::write(&flag_file, "") {
            return Err(format!("Failed to write flag file: {}", e));
        }
        Ok(())
    } else {
        Err("Could not determine app root".to_string())
    }
}
