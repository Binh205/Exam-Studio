use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

use crate::library::sha256_hex;

const MAX_IMAGE_BYTES: usize = 15 * 1024 * 1024;

fn normalize_ext(raw: &str) -> Option<&'static str> {
    match raw.trim().trim_start_matches('.').to_ascii_lowercase().as_str() {
        "png" => Some("png"),
        "jpg" | "jpeg" => Some("jpg"),
        "webp" => Some("webp"),
        "gif" => Some("gif"),
        _ => None,
    }
}

fn detect_image_ext(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Some("png");
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("jpg");
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some("gif");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    None
}

fn ext_from_content_type(ct: &str) -> Option<&'static str> {
    let mime = ct.split(';').next()?.trim().to_ascii_lowercase();
    match mime.as_str() {
        "image/png" => Some("png"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/webp" => Some("webp"),
        "image/gif" => Some("gif"),
        _ => None,
    }
}

pub fn is_valid_media_filename(name: &str) -> bool {
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return false;
    };
    stem.len() == 64
        && stem.bytes().all(|b| b.is_ascii_hexdigit())
        && normalize_ext(ext).is_some()
}

pub fn save_image_bytes(
    data_dir: &Path,
    bytes: &[u8],
    hint_ext: Option<&str>,
) -> Result<String, String> {
    if bytes.is_empty() {
        return Err("File ảnh rỗng.".into());
    }
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("File ảnh vượt quá giới hạn 15 MB.".into());
    }
    let ext = detect_image_ext(bytes)
        .or_else(|| hint_ext.and_then(normalize_ext))
        .ok_or_else(|| "Định dạng ảnh không được hỗ trợ (chỉ hỗ trợ PNG, JPEG, WebP, GIF).".to_string())?;
    let hash = sha256_hex(bytes);
    let filename = format!("{hash}.{ext}");
    let images_dir = data_dir.join("Library").join("images");
    fs::create_dir_all(&images_dir).map_err(|e| format!("Không tạo được thư mục ảnh: {e}"))?;
    let full_path = images_dir.join(&filename);
    if !full_path.exists() {
        fs::write(&full_path, bytes).map_err(|e| format!("Không lưu được file ảnh: {e}"))?;
    }
    Ok(format!("exam-media://{filename}"))
}

fn decode_percent(input: &str) -> String {
    let mut out = Vec::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn resolve_local_path(raw: &str, base_dir: Option<&str>) -> PathBuf {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed
        .strip_prefix("file:///")
        .or_else(|| trimmed.strip_prefix("FILE:///"))
    {
        let decoded = decode_percent(rest);
        // Windows: file:///C:/Users/... -> C:/Users/... ; Unix: file:///home/... -> /home/...
        #[cfg(windows)]
        {
            return PathBuf::from(decoded);
        }
        #[cfg(not(windows))]
        {
            return PathBuf::from(format!("/{decoded}"));
        }
    }
    let candidate = PathBuf::from(trimmed);
    if candidate.is_absolute() {
        candidate
    } else if let Some(dir) = base_dir.filter(|d| !d.trim().is_empty()) {
        Path::new(dir).join(candidate)
    } else {
        candidate
    }
}

pub fn import_local_image(
    data_dir: &Path,
    raw_path: &str,
    base_dir: Option<&str>,
) -> Result<String, String> {
    let full = resolve_local_path(raw_path, base_dir);
    if !full.exists() || !full.is_file() {
        return Err(format!("Không tìm thấy file ảnh trên máy: {}", full.display()));
    }
    let meta = fs::metadata(&full).map_err(|e| format!("Không đọc được thông tin ảnh: {e}"))?;
    if meta.len() as usize > MAX_IMAGE_BYTES {
        return Err(format!("Ảnh “{}” vượt quá giới hạn 15 MB.", full.display()));
    }
    let bytes = fs::read(&full).map_err(|e| format!("Không đọc được ảnh: {e}"))?;
    let hint_ext = full.extension().and_then(|e| e.to_str());
    save_image_bytes(data_dir, &bytes, hint_ext)
}

pub async fn import_url_image(data_dir: &Path, url: &str) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("ExamStudio/0.5")
        .build()
        .map_err(|e| format!("Không khởi tạo được trình tải ảnh: {e}"))?;
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Không tải được ảnh từ URL ({url}): {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Máy chủ ảnh trả về lỗi HTTP {} cho URL ({url}).",
            response.status().as_u16()
        ));
    }
    if let Some(len) = response.content_length() {
        if len as usize > MAX_IMAGE_BYTES {
            return Err(format!("Ảnh từ URL ({url}) vượt quá giới hạn 15 MB."));
        }
    }
    let ct_ext = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(ext_from_content_type);
    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Không đọc được dữ liệu ảnh từ URL ({url}): {e}"))?;
    let url_ext = url
        .split('?')
        .next()
        .and_then(|p| p.rsplit('.').next())
        .and_then(normalize_ext);
    save_image_bytes(data_dir, &bytes, ct_ext.or(url_ext))
}

pub fn read_image_bytes(data_dir: &Path, name: &str) -> Result<Vec<u8>, String> {
    if !is_valid_media_filename(name) {
        return Err("Tên file ảnh không hợp lệ.".into());
    }
    let path = data_dir.join("Library").join("images").join(name);
    if !path.exists() {
        return Err("Không tìm thấy ảnh trong kho dữ liệu.".into());
    }
    fs::read(&path).map_err(|e| format!("Không đọc được ảnh: {e}"))
}
