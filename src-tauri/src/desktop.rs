use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::Manager;
use tempfile::NamedTempFile;

use crate::database::{Database, Error};

const DATABASE: &str = "exam-studio.sqlite3";

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct Settings {
    pub data_directory: Option<PathBuf>,
    pub auto_check: bool,
    pub last_checked_at: Option<u64>,
    pub last_attempt_at: Option<u64>,
    pub next_check_at: u64,
    pub available_version: Option<String>,
    pub checked_installed_version: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            data_directory: None,
            auto_check: true,
            last_checked_at: None,
            last_attempt_at: None,
            next_check_at: crate::updates::now() + crate::updates::CHECK_INTERVAL,
            available_version: None,
            checked_installed_version: None,
        }
    }
}

pub struct Desktop {
    pub local: Mutex<LocalState>,
    pub update: tauri::async_runtime::Mutex<Option<tauri_plugin_updater::Update>>,
}

pub struct LocalState {
    pub settings: Settings,
    config_file: PathBuf,
    pub directory: PathBuf,
    pub override_directory: bool,
    database: Option<Database>,
}

fn read_settings(path: &Path) -> Result<Option<Settings>, Error> {
    match fs::read(path) {
        Ok(content) => Ok(Some(serde_json::from_slice(&content)?)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

fn snapshot(database: &Database, destination: &Path) -> Result<(), Error> {
    let temp = NamedTempFile::new_in(destination.parent().expect("database has a parent"))?;
    database.copy_to(temp.path())?;
    temp.as_file().sync_all()?;
    temp.persist_noclobber(destination)?;
    Ok(())
}

impl LocalState {
    pub fn open(
        app: &tauri::AppHandle,
        override_directory: Option<PathBuf>,
    ) -> Result<Self, Error> {
        let config_dir = match &override_directory {
            Some(path) => path.clone(),
            None => app.path().app_config_dir()?,
        };
        let config_file = config_dir.join("desktop-settings.json");
        let stored = read_settings(&config_file)?;
        let first_launch = stored.is_none();
        let settings = stored.unwrap_or_default();
        let directory = match override_directory
            .clone()
            .or_else(|| settings.data_directory.clone())
        {
            Some(path) => path,
            None => app.path().home_dir()?.join("Exam Studio").join("Data"),
        };
        fs::create_dir_all(&directory)?;
        let target = directory.join(DATABASE);
        if first_launch && override_directory.is_none() && !target.try_exists()? {
            let legacy = app.path().config_dir()?.join("Exam Studio").join(DATABASE);
            if legacy.try_exists()? {
                let source = Database::open_source(&legacy)?;
                snapshot(&source, &target)?;
            }
        }
        let mut state = Self {
            settings,
            config_file,
            directory,
            override_directory: override_directory.is_some(),
            database: None,
        };
        if first_launch {
            state.save(state.settings.clone())?;
        }
        Ok(state)
    }

    pub fn save(&mut self, settings: Settings) -> Result<(), Error> {
        let parent = self.config_file.parent().expect("config has a parent");
        fs::create_dir_all(parent)?;
        let mut temp = NamedTempFile::new_in(parent)?;
        serde_json::to_writer_pretty(temp.as_file_mut(), &settings)?;
        temp.flush()?;
        temp.as_file().sync_all()?;
        temp.persist(&self.config_file)?;
        self.settings = settings;
        Ok(())
    }

    pub fn database(&mut self) -> Result<&mut Database, Error> {
        if self.database.is_none() {
            self.database = Some(Database::open(&self.directory.join(DATABASE))?);
        }
        Ok(self.database.as_mut().expect("database was opened"))
    }

    pub fn change_directory(&mut self, path: PathBuf) -> Result<(), Error> {
        if self.override_directory {
            return Err("Đường dẫn dữ liệu đang được đặt bằng EXAM_STUDIO_DATA_DIR.".into());
        }
        if !path.is_absolute() {
            return Err("Hãy chọn một đường dẫn thư mục tuyệt đối.".into());
        }
        fs::create_dir_all(&path)?;
        if path.canonicalize()? == self.directory.canonicalize()? {
            return Ok(());
        }
        for file in [
            DATABASE,
            "exam-studio.sqlite3-wal",
            "exam-studio.sqlite3-shm",
            "exam-studio.sqlite3-journal",
        ] {
            if path.join(file).try_exists()? {
                return Err(
                    "Thư mục đã chứa dữ liệu Exam Studio. Hãy chọn thư mục khác để tránh ghi đè."
                        .into(),
                );
            }
        }
        let destination = path.join(DATABASE);
        snapshot(self.database()?, &destination)?;
        let library_src = self.directory.join("Library");
        let library_dst = path.join("Library");
        if library_src.exists() {
            crate::library::copy_dir_recursive(&library_src, &library_dst)?;
        }
        let mut settings = self.settings.clone();
        settings.data_directory = Some(path.clone());
        match self.save(settings) {
            Ok(()) => {
                self.database = None;
                self.directory = path;
                Ok(())
            }
            Err(error) => {
                let _ = fs::remove_file(destination);
                Err(error)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_sqlite_without_overwriting_an_existing_workspace() -> Result<(), Error> {
        let root = tempfile::tempdir()?;
        let original = root.path().join("original");
        fs::create_dir(&original)?;
        let mut local = LocalState {
            settings: Settings::default(),
            config_file: root.path().join("config").join("desktop-settings.json"),
            directory: original.clone(),
            override_directory: false,
            database: None,
        };
        let workspace = serde_json::from_value(serde_json::json!({
            "version": 1, "revision": 0, "subjects": [], "history": [],
            "active": {"id":"unfinished"}
        }))?;
        assert!(local.database()?.write(0, &workspace)?);
        local.save(local.settings.clone())?;

        let destination = root.path().join("Dữ liệu mới");
        local.change_directory(destination.clone())?;
        assert!(local.database()?.read()?.has_active_attempt());
        let stored = read_settings(&local.config_file)?.expect("settings were saved");
        assert_eq!(stored.data_directory, Some(destination.clone()));
        assert!(local.change_directory(original.clone()).is_err());
        assert_eq!(local.directory, destination);

        let copied_legacy = root.path().join("legacy.sqlite3");
        snapshot(
            &Database::open_source(&original.join(DATABASE))?,
            &copied_legacy,
        )?;
        assert!(Database::open(&copied_legacy)?.read()?.has_active_attempt());
        Ok(())
    }
}
