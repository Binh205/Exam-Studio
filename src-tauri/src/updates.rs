use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::State;
use tauri_plugin_updater::{Error as UpdateError, UpdaterExt};

use crate::desktop::Desktop;

const DAY: u64 = 24 * 60 * 60;
pub const CHECK_INTERVAL: u64 = 30 * DAY;

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    notes: Option<String>,
}

#[tauri::command]
pub async fn check_for_update(
    app: tauri::AppHandle,
    desktop: State<'_, Desktop>,
    manual: bool,
) -> Result<Option<UpdateInfo>, String> {
    if !cfg!(target_os = "windows") {
        return Ok(None);
    }
    let mut pending = desktop.update.lock().await;
    let time = now();
    {
        let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
        let mut settings = local.settings.clone();
        let recently_attempted = settings
            .last_attempt_at
            .is_some_and(|last| time.saturating_sub(last) < DAY);
        if !manual && (!settings.auto_check || time < settings.next_check_at || recently_attempted)
        {
            return Ok(None);
        }
        settings.last_attempt_at = Some(time);
        local.save(settings).map_err(|error| error.to_string())?;
    }
    let result = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| format!("Không khởi tạo được trình cập nhật: {error}"))?
        .check()
        .await;
    let update = match result {
        Ok(update) => update,
        Err(UpdateError::ReleaseNotFound) => None,
        Err(error) => return Err(format!("Chưa kiểm tra được bản cập nhật: {error}")),
    };
    let info = update.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        notes: update.body.clone(),
    });
    *pending = update;
    let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
    let mut settings = local.settings.clone();
    let time = now();
    settings.last_checked_at = Some(time);
    settings.next_check_at = time + CHECK_INTERVAL;
    settings.available_version = info.as_ref().map(|update| update.version.clone());
    settings.checked_installed_version = Some(app.package_info().version.to_string());
    local.save(settings).map_err(|error| error.to_string())?;
    Ok(info)
}

#[tauri::command]
pub async fn install_update(desktop: State<'_, Desktop>, version: String) -> Result<(), String> {
    let pending = desktop.update.lock().await;
    let update = pending
        .as_ref()
        .filter(|update| update.version == version)
        .ok_or("Hãy kiểm tra lại phiên bản trước khi cài đặt.")?;
    {
        let mut local = desktop.local.lock().map_err(|error| error.to_string())?;
        let workspace = local
            .database()
            .and_then(|db| db.read())
            .map_err(|error| error.to_string())?;
        if workspace.has_active_attempt() {
            return Err("Hãy nộp bài đang làm trước khi cài bản cập nhật.".into());
        }
    }
    let mut download = update.clone();
    download.timeout = Some(Duration::from_secs(180));
    download
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|error| format!("Không cài được bản cập nhật: {error}"))
}
