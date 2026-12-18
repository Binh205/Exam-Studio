#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod database;
mod desktop;
mod library;
mod media;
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
fn library_list_documents(desktop: State<'_, Desktop>) -> Result<Vec<library::DocumentRecord>, String> {
    desktop.with_database(|database| database.list_documents())
}

#[tauri::command]
fn library_add_document(
    desktop: State<'_, Desktop>,
    input: library::AddDocumentInput,
) -> Result<library::AddDocumentResult, String> {
    let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
    let dir = local.directory.clone();
    let database = local.database().map_err(|error| error.to_string())?;
    database
        .add_document(&dir, input)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn library_update_document(
    desktop: State<'_, Desktop>,
    doc: library::DocumentRecord,
) -> Result<(), String> {
    desktop.with_database(|database| database.update_document(&doc))
}

#[tauri::command]
fn library_update_document_bytes(
    desktop: State<'_, Desktop>,
    id: String,
    bytes: Vec<u8>,
) -> Result<library::DocumentRecord, String> {
    let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
    let dir = local.directory.clone();
    let database = local.database().map_err(|error| error.to_string())?;
    database
        .update_document_bytes(&dir, &id, &bytes)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn library_trash_documents(
    desktop: State<'_, Desktop>,
    ids: Vec<String>,
    subject_name: Option<String>,
) -> Result<(), String> {
    desktop.with_database(|database| database.trash_documents(&ids, subject_name.as_deref()))
}

#[tauri::command]
fn library_restore_documents(
    desktop: State<'_, Desktop>,
    ids: Vec<String>,
    fallback_subject_id: Option<String>,
) -> Result<(), String> {
    desktop.with_database(|database| database.restore_documents(&ids, fallback_subject_id.as_deref()))
}

#[tauri::command]
fn library_delete_documents_forever(
    desktop: State<'_, Desktop>,
    ids: Vec<String>,
) -> Result<(), String> {
    let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
    let dir = local.directory.clone();
    let database = local.database().map_err(|error| error.to_string())?;
    database
        .delete_documents_forever(&dir, &ids)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn library_open_document(
    app: tauri::AppHandle,
    desktop: State<'_, Desktop>,
    id: String,
) -> Result<(), String> {
    let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
    let dir = local.directory.clone();
    let database = local.database().map_err(|error| error.to_string())?;
    let path = database
        .document_full_path(&dir, &id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "Không tìm thấy tài liệu trong kho dữ liệu.".to_string())?;
    if !path.exists() {
        return Err("File tài liệu không còn tồn tại trên ổ đĩa.".into());
    }
    app.opener()
        .open_path(path.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn library_read_document_bytes(
    desktop: State<'_, Desktop>,
    id: String,
) -> Result<Vec<u8>, String> {
    let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
    let dir = local.directory.clone();
    let database = local.database().map_err(|error| error.to_string())?;
    let path = database
        .document_full_path(&dir, &id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "Không tìm thấy tài liệu trong kho dữ liệu.".to_string())?;
    std::fs::read(&path).map_err(|error| format!("Không đọc được file tài liệu: {error}"))
}

#[tauri::command]
fn set_zoom(window: tauri::WebviewWindow, scale: f64) -> Result<(), String> {
    if !scale.is_finite() {
        return Err("Tỷ lệ hiển thị không hợp lệ.".into());
    }
    let clamped = scale.clamp(0.7, 1.4);
    window
        .set_zoom(clamped)
        .map_err(|error| format!("Không chỉnh được tỷ lệ hiển thị: {error}"))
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PickedImportFile {
    name: String,
    dir: String,
    size: u64,
    is_zip: bool,
    text: Option<String>,
    bytes: Option<Vec<u8>>,
}

#[tauri::command]
async fn pick_import_files(app: tauri::AppHandle) -> Result<Vec<PickedImportFile>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .add_filter("Đề thi (JSON, ZIP)", &["json", "zip"])
            .set_title("Chọn file JSON hoặc gói ZIP đề thi")
            .blocking_pick_files()
    })
    .await
    .map_err(|error| error.to_string())?;
    let Some(paths) = picked else {
        return Ok(Vec::new());
    };
    let mut results = Vec::with_capacity(paths.len());
    for file_path in paths {
        let path = file_path.into_path().map_err(|error| error.to_string())?;
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file.json")
            .to_string();
        let dir = path
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        let meta = std::fs::metadata(&path).map_err(|error| error.to_string())?;
        let size = meta.len();
        let lower = name.to_ascii_lowercase();
        if lower.ends_with(".zip") {
            if size > 100 * 1024 * 1024 {
                return Err(format!("File ZIP “{name}” vượt quá 100 MB."));
            }
            let bytes = std::fs::read(&path).map_err(|error| error.to_string())?;
            results.push(PickedImportFile {
                name,
                dir,
                size,
                is_zip: true,
                text: None,
                bytes: Some(bytes),
            });
        } else if lower.ends_with(".json") {
            if size > 20 * 1024 * 1024 {
                return Err(format!("File JSON “{name}” vượt quá 20 MB."));
            }
            let text = std::fs::read_to_string(&path).map_err(|error| error.to_string())?;
            results.push(PickedImportFile {
                name,
                dir,
                size,
                is_zip: false,
                text: Some(text),
                bytes: None,
            });
        } else {
            return Err(format!("File “{name}” không phải định dạng .json hoặc .zip."));
        }
    }
    Ok(results)
}

#[tauri::command]
fn media_save_bytes(
    desktop: State<'_, Desktop>,
    bytes: Vec<u8>,
    ext: Option<String>,
) -> Result<String, String> {
    let dir = desktop
        .local
        .lock()
        .map_err(|error| error.to_string())?
        .directory
        .clone();
    media::save_image_bytes(&dir, &bytes, ext.as_deref())
}

#[tauri::command]
fn media_import_local(
    desktop: State<'_, Desktop>,
    path: String,
    base_dir: Option<String>,
) -> Result<String, String> {
    let dir = desktop
        .local
        .lock()
        .map_err(|error| error.to_string())?
        .directory
        .clone();
    media::import_local_image(&dir, &path, base_dir.as_deref())
}

#[tauri::command]
async fn media_import_url(desktop: State<'_, Desktop>, url: String) -> Result<String, String> {
    let dir = desktop
        .local
        .lock()
        .map_err(|error| error.to_string())?
        .directory
        .clone();
    media::import_url_image(&dir, &url).await
}

#[tauri::command]
fn media_read_bytes(desktop: State<'_, Desktop>, name: String) -> Result<Vec<u8>, String> {
    let dir = desktop
        .local
        .lock()
        .map_err(|error| error.to_string())?
        .directory
        .clone();
    media::read_image_bytes(&dir, &name)
}

#[tauri::command]
fn append_error_log(
    desktop: State<'_, Desktop>,
    scope: String,
    message: String,
) -> Result<String, String> {
    use std::io::Write;
    let dir = desktop
        .local
        .lock()
        .map_err(|error| error.to_string())?
        .directory
        .clone();
    let log_path = dir.join("exam-studio-error.log");
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|e| e.to_string())?;
    let line = format!("[{ts}] [{scope}] {}\n", message.replace('\n', " "));
    file.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
    Ok(log_path.to_string_lossy().into_owned())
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
            library_list_documents,
            library_add_document,
            library_update_document,
            library_update_document_bytes,
            library_trash_documents,
            library_restore_documents,
            library_delete_documents_forever,
            library_open_document,
            library_read_document_bytes,
            pick_import_files,
            media_save_bytes,
            media_import_local,
            media_import_url,
            media_read_bytes,
            append_error_log,
            open_data_folder,
            open_feedback,
            set_zoom,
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
