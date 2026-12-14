use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::database::{Database, Error};

type Result<T> = std::result::Result<T, Error>;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentRecord {
    pub id: String,
    pub asset_id: String,
    pub subject_id: String,
    pub title: String,
    pub file_name: String,
    pub ext: String,
    pub mime: String,
    pub kind: String,
    pub size: u64,
    pub sha256: String,
    pub topics: Vec<String>,
    pub note: String,
    pub storage_mode: String,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trashed_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub original_subject_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mindmap: Option<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddDocumentInput {
    pub id: String,
    pub subject_id: String,
    pub file_name: String,
    pub title: String,
    pub ext: String,
    pub mime: String,
    pub kind: String,
    pub topics: Vec<String>,
    pub note: String,
    #[serde(default)]
    pub mindmap: Option<Value>,
    pub bytes: Vec<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddDocumentResult {
    pub doc: DocumentRecord,
    pub duplicate: bool,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn sanitize_segment(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len().min(64));
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
        } else {
            out.push('_');
        }
        if out.len() >= 64 {
            break;
        }
    }
    if out.is_empty() {
        "item".into()
    } else {
        out
    }
}

/// Pure-Rust FIPS 180-4 SHA-256 implementation (zero extra crate dependencies).
pub fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = data.to_vec();
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (i, word) in chunk.chunks_exact(4).enumerate() {
            w[i] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut hex = String::with_capacity(64);
    for word in h {
        hex.push_str(&format!("{word:08x}"));
    }
    hex
}

fn row_to_document(row: &rusqlite::Row<'_>) -> rusqlite::Result<DocumentRecord> {
    let topics_raw: String = row.get(10)?;
    let topics: Vec<String> = serde_json::from_str(&topics_raw).unwrap_or_default();
    let mindmap_raw: Option<String> = row.get(17)?;
    let mindmap: Option<Value> = mindmap_raw.and_then(|raw| serde_json::from_str(&raw).ok());
    Ok(DocumentRecord {
        id: row.get(0)?,
        asset_id: row.get(1)?,
        subject_id: row.get(2)?,
        title: row.get(3)?,
        file_name: row.get(4)?,
        ext: row.get(5)?,
        mime: row.get(6)?,
        kind: row.get(7)?,
        size: row.get::<_, i64>(8)? as u64,
        sha256: row.get(9)?,
        topics,
        note: row.get(11)?,
        storage_mode: row.get(12)?,
        created_at: row.get(13)?,
        updated_at: row.get(14)?,
        trashed_at: row.get(15)?,
        original_subject_name: row.get(16)?,
        mindmap,
    })
}

pub fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<()> {
    if !src.exists() {
        return Ok(());
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let target = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir_recursive(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

impl Database {
    pub fn list_documents(&self) -> Result<Vec<DocumentRecord>> {
        let mut stmt = self.conn().prepare(
            "SELECT id, asset_id, subject_id, title, file_name, ext, mime, kind, size, sha256,
                    topics_json, note, storage_mode, created_at, updated_at, trashed_at, original_subject_name, mindmap_json
             FROM documents
             ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], row_to_document)?;
        let mut docs = Vec::new();
        for row in rows {
            docs.push(row?);
        }
        Ok(docs)
    }

    pub fn add_document(&mut self, data_dir: &Path, input: AddDocumentInput) -> Result<AddDocumentResult> {
        let sha256 = sha256_hex(&input.bytes);
        let existing: Option<DocumentRecord> = self
            .conn()
            .query_row(
                "SELECT id, asset_id, subject_id, title, file_name, ext, mime, kind, size, sha256,
                        topics_json, note, storage_mode, created_at, updated_at, trashed_at, original_subject_name, mindmap_json
                 FROM documents
                 WHERE subject_id = ?1 AND sha256 = ?2 AND trashed_at IS NULL
                 LIMIT 1",
                params![input.subject_id, sha256],
                row_to_document,
            )
            .optional()?;

        if let Some(mut dup) = existing {
            let mut changed = false;
            for topic in input.topics {
                let t = topic.trim().to_string();
                if !t.is_empty() && !dup.topics.contains(&t) {
                    dup.topics.push(t);
                    changed = true;
                }
            }
            if dup.mindmap.is_none() && input.mindmap.is_some() {
                dup.mindmap = input.mindmap;
                changed = true;
            }
            if changed {
                dup.updated_at = now_ms();
                let topics_json = serde_json::to_string(&dup.topics)?;
                let mindmap_json = dup
                    .mindmap
                    .as_ref()
                    .map(serde_json::to_string)
                    .transpose()?;
                self.conn().execute(
                    "UPDATE documents SET topics_json = ?1, mindmap_json = ?2, updated_at = ?3 WHERE id = ?4",
                    params![topics_json, mindmap_json, dup.updated_at, dup.id],
                )?;
            }
            return Ok(AddDocumentResult {
                doc: dup,
                duplicate: true,
            });
        }

        let now = now_ms();
        let asset_id = format!("asset-{}", sanitize_segment(&input.id));
        let safe_subject = sanitize_segment(&input.subject_id);
        let safe_ext = sanitize_segment(&input.ext);
        let rel_path = format!("Library/subjects/{safe_subject}/{asset_id}.{safe_ext}");
        let full_path = data_dir.join(&rel_path);
        if let Some(parent) = full_path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&full_path, &input.bytes)?;

        let topics: Vec<String> = input
            .topics
            .into_iter()
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect();
        let topics_json = serde_json::to_string(&topics)?;
        let size = input.bytes.len() as u64;

        let mindmap_json = input
            .mindmap
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;
        let doc = DocumentRecord {
            id: input.id,
            asset_id,
            subject_id: input.subject_id,
            title: input.title,
            file_name: input.file_name,
            ext: input.ext,
            mime: input.mime,
            kind: input.kind,
            size,
            sha256,
            topics,
            note: input.note,
            storage_mode: "managed".into(),
            created_at: now,
            updated_at: now,
            trashed_at: None,
            original_subject_name: None,
            mindmap: input.mindmap,
        };

        self.conn().execute(
            "INSERT INTO documents (
                id, asset_id, subject_id, title, file_name, ext, mime, kind, size, sha256,
                topics_json, note, storage_mode, rel_path, created_at, updated_at, trashed_at, original_subject_name, mindmap_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, NULL, NULL, ?17)",
            params![
                doc.id,
                doc.asset_id,
                doc.subject_id,
                doc.title,
                doc.file_name,
                doc.ext,
                doc.mime,
                doc.kind,
                doc.size as i64,
                doc.sha256,
                topics_json,
                doc.note,
                doc.storage_mode,
                rel_path,
                doc.created_at,
                doc.updated_at,
                mindmap_json,
            ],
        )?;

        Ok(AddDocumentResult {
            doc,
            duplicate: false,
        })
    }

    pub fn update_document(&mut self, doc: &DocumentRecord) -> Result<()> {
        let topics_json = serde_json::to_string(&doc.topics)?;
        let mindmap_json = doc
            .mindmap
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;
        let now = now_ms();
        self.conn().execute(
            "UPDATE documents SET title = ?1, note = ?2, topics_json = ?3, mindmap_json = ?4, updated_at = ?5 WHERE id = ?6",
            params![doc.title, doc.note, topics_json, mindmap_json, now, doc.id],
        )?;
        Ok(())
    }

    pub fn update_document_bytes(&mut self, data_dir: &Path, id: &str, bytes: &[u8]) -> Result<DocumentRecord> {
        let rel_path: String = self
            .conn()
            .query_row("SELECT rel_path FROM documents WHERE id = ?1", [id], |r| r.get(0))
            .optional()?
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "Không tìm thấy tài liệu."))?;
        let full_path = data_dir.join(&rel_path);
        if let Some(parent) = full_path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&full_path, bytes)?;
        let sha256 = sha256_hex(bytes);
        let size = bytes.len() as u64;
        let now = now_ms();
        self.conn().execute(
            "UPDATE documents SET size = ?1, sha256 = ?2, updated_at = ?3 WHERE id = ?4",
            params![size as i64, sha256, now, id],
        )?;
        let updated = self.conn().query_row(
            "SELECT id, asset_id, subject_id, title, file_name, ext, mime, kind, size, sha256,
                    topics_json, note, storage_mode, created_at, updated_at, trashed_at, original_subject_name, mindmap_json
             FROM documents WHERE id = ?1",
            [id],
            row_to_document,
        )?;
        Ok(updated)
    }

    pub fn trash_documents(&mut self, ids: &[String], subject_name: Option<&str>) -> Result<()> {
        let now = now_ms();
        for id in ids {
            self.conn().execute(
                "UPDATE documents SET trashed_at = ?1, updated_at = ?1, original_subject_name = COALESCE(?2, original_subject_name)
                 WHERE id = ?3 AND trashed_at IS NULL",
                params![now, subject_name, id],
            )?;
        }
        Ok(())
    }

    pub fn restore_documents(&mut self, ids: &[String], fallback_subject_id: Option<&str>) -> Result<()> {
        let now = now_ms();
        for id in ids {
            if let Some(sub) = fallback_subject_id {
                self.conn().execute(
                    "UPDATE documents SET trashed_at = NULL, updated_at = ?1, subject_id = ?2 WHERE id = ?3",
                    params![now, sub, id],
                )?;
            } else {
                self.conn().execute(
                    "UPDATE documents SET trashed_at = NULL, updated_at = ?1 WHERE id = ?2",
                    params![now, id],
                )?;
            }
        }
        Ok(())
    }

    pub fn delete_documents_forever(&mut self, data_dir: &Path, ids: &[String]) -> Result<()> {
        for id in ids {
            let rel: Option<String> = self
                .conn()
                .query_row("SELECT rel_path FROM documents WHERE id = ?1", [id], |r| r.get(0))
                .optional()?;
            self.conn().execute("DELETE FROM documents WHERE id = ?1", [id])?;
            if let Some(rel_path) = rel {
                let full = data_dir.join(rel_path);
                let _ = fs::remove_file(full);
            }
        }
        Ok(())
    }

    pub fn document_full_path(&self, data_dir: &Path, id: &str) -> Result<Option<PathBuf>> {
        let rel: Option<String> = self
            .conn()
            .query_row("SELECT rel_path FROM documents WHERE id = ?1", [id], |r| r.get(0))
            .optional()?;
        Ok(rel.map(|r| data_dir.join(r)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_standard_vector() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn manages_documents_on_disk_and_deduplicates() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let mut db = Database::open(&dir.path().join("exam-studio.sqlite3"))?;
        let added = db.add_document(
            dir.path(),
            AddDocumentInput {
                id: "doc-1".into(),
                subject_id: "sub-1".into(),
                file_name: "notes.md".into(),
                title: "Notes".into(),
                ext: "md".into(),
                mime: "text/markdown".into(),
                kind: "text".into(),
                topics: vec!["Chương 1".into()],
                note: "Ghi chú".into(),
                mindmap: Some(serde_json::json!({"title": "Notes", "children": [{"title": "Ý 1"}]})),
                bytes: b"# Hello".to_vec(),
            },
        )?;
        assert!(!added.duplicate);
        let path = db.document_full_path(dir.path(), "doc-1")?.unwrap();
        assert!(path.exists());

        let dup = db.add_document(
            dir.path(),
            AddDocumentInput {
                id: "doc-2".into(),
                subject_id: "sub-1".into(),
                file_name: "notes-copy.md".into(),
                title: "Notes Copy".into(),
                ext: "md".into(),
                mime: "text/markdown".into(),
                kind: "text".into(),
                topics: vec!["Chương 2".into()],
                note: "".into(),
                mindmap: None,
                bytes: b"# Hello".to_vec(),
            },
        )?;
        assert!(dup.duplicate);
        assert_eq!(dup.doc.topics, vec!["Chương 1", "Chương 2"]);

        db.trash_documents(&["doc-1".into()], Some("C++"))?;
        assert!(db.list_documents()?[0].trashed_at.is_some());

        db.restore_documents(&["doc-1".into()], None)?;
        assert!(db.list_documents()?[0].trashed_at.is_none());

        db.delete_documents_forever(dir.path(), &["doc-1".into()])?;
        assert!(db.list_documents()?.is_empty());
        assert!(!path.exists());
        Ok(())
    }
}
