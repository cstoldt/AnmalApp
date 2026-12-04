#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

fn js_str(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
        .replace('\r', "\\r")
}

fn normalize_url(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    }
}

#[tauri::command]
fn open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let url = normalize_url(&url);
    let parsed: tauri::Url = url.parse().map_err(|_| format!("Invalid URL: {url}"))?;

    if let Some(window) = app.get_webview_window("browser") {
        window.set_focus().map_err(|e| e.to_string())?;
        window
            .eval(format!("window.location.href = \"{}\";", js_str(&url)))
            .map_err(|e| e.to_string())?;
    } else {
        WebviewWindowBuilder::new(&app, "browser", WebviewUrl::External(parsed))
            .title("TextWeave Browser")
            .inner_size(1280.0, 800.0)
            .min_inner_size(480.0, 320.0)
            .initialization_script(include_str!("content.js"))
            .build()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn close_browser(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("browser") {
        window.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![open_url, close_browser])
        .run(tauri::generate_context!())
        .expect("error while running TextWeave");
}

fn main() {
    run()
}