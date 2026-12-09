#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod database;
mod desktop;
mod updates;

use std::{path::PathBuf, sync::Mutex};

use database::{Database, Workspace};
use desktop::{Desktop, LocalState};
use serde::Serialize;
use tauri::{Manager, State, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

impl Desktop {
    fn with_database<T>(
        &self,
        action: impl FnOnce(&mut Database) -> Result<T, database::Error>,
    ) -> Result<T, String> {
        let mut local = self.local.lock().map_err(|error| error.to_string())?;
        let database = local.database().map_err(|error| error.to_string())?;
        action(database).map_err(|error| error.to_string())
    }
}

#[tauri::command]
fn read_workspace(desktop: State<'_, Desktop>) -> Result<Workspace, String> {
    desktop.with_database(Database::read)
}

#[tauri::command]
fn write_workspace(
    desktop: State<'_, Desktop>,
    revision: i64,
    workspace: Workspace,
) -> Result<bool, String> {
    desktop.with_database(|database| database.write(revision, &workspace))
}

#[tauri::command]
fn open_data_folder(app: tauri::AppHandle, desktop: State<'_, Desktop>) -> Result<(), String> {
    let directory = desktop
        .local
        .lock()
        .map_err(|error| error.to_string())?
        .directory
        .clone();
    app.opener()
        .open_path(directory.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn open_feedback(app: tauri::AppHandle, url: String) -> Result<(), String> {
    const ISSUE_FORM: &str = "https://github.com/Binh205/Exam-Studio/issues/new?";
    if !url.starts_with(ISSUE_FORM) || url.len() > 2000 || url.chars().any(char::is_control) {
        return Err("Địa chỉ gửi góp ý không hợp lệ.".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopSettings {
    directory: PathBuf,
    directory_editable: bool,
    updater_supported: bool,
    auto_check: bool,
    version: String,
    last_checked_at: Option<u64>,
    next_check_at: u64,
    available_version: Option<String>,
}

#[tauri::command]
fn desktop_settings(
    app: tauri::AppHandle,
    desktop: State<'_, Desktop>,
) -> Result<DesktopSettings, String> {
    let local = desktop.local.lock().map_err(|error| error.to_string())?;
    let version = app.package_info().version.to_string();
    let available_version =
        if local.settings.checked_installed_version.as_deref() == Some(version.as_str()) {
            local.settings.available_version.clone()
        } else {
            None
        };
    Ok(DesktopSettings {
        directory: local.directory.clone(),
        directory_editable: !local.override_directory,
        updater_supported: cfg!(target_os = "windows"),
        auto_check: local.settings.auto_check,
        version,
        last_checked_at: local.settings.last_checked_at,
        next_check_at: local.settings.next_check_at,
        available_version,
    })
}

#[tauri::command]
fn set_auto_check(desktop: State<'_, Desktop>, enabled: bool) -> Result<(), String> {
    let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
    let mut settings = local.settings.clone();
    settings.auto_check = enabled;
    local.save(settings).map_err(|error| error.to_string())
}

#[tauri::command]
async fn choose_data_directory(
    app: tauri::AppHandle,
    desktop: State<'_, Desktop>,
) -> Result<Option<PathBuf>, String> {
    let previous = desktop
        .local
        .lock()
        .map_err(|error| error.to_string())?
        .directory
        .clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_directory(previous)
            .set_title("Chọn thư mục dữ liệu Exam Studio")
            .blocking_pick_folder()
    })
    .await
    .map_err(|error| error.to_string())?;
    picked
        .map(|path| path.into_path().map_err(|error| error.to_string()))
        .transpose()
}

#[tauri::command]
async fn set_data_directory(app: tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let desktop = app.state::<Desktop>();
        let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
        local
            .change_directory(path)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let override_directory = std::env::var_os("EXAM_STUDIO_DATA_DIR")
                .filter(|path| !path.is_empty())
                .map(PathBuf::from);
            let local =
                LocalState::open(app.handle(), override_directory.clone()).map_err(|error| {
                    std::io::Error::other(format!("Không mở được thư mục dữ liệu: {error}"))
                })?;
            let config = app
                .config()
                .app
                .windows
                .iter()
                .find(|window| window.label == "main")
                .ok_or_else(|| std::io::Error::other("Thiếu cấu hình cửa sổ chính."))?;
            let mut window = WebviewWindowBuilder::from_config(app.handle(), config)?;
            if let Some(path) = override_directory {
                window = window.data_directory(path.join("webview"));
            }
            app.manage(Desktop {
                local: Mutex::new(local),
                update: tauri::async_runtime::Mutex::new(None),
            });
            window.build().map_err(|error| {
                std::io::Error::other(format!("Không mở được cửa sổ Exam Studio: {error}"))
            })?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_workspace,
            write_workspace,
            open_data_folder,
            open_feedback,
            desktop_settings,
            choose_data_directory,
            set_data_directory,
            set_auto_check,
            updates::check_for_update,
            updates::install_update
        ])
        .run(tauri::generate_context!())
        .expect("could not start Exam Studio");
}
