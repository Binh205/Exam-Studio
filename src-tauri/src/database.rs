use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::Path,
    time::Duration,
};

use rusqlite::{params, Connection, OpenFlags, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub type Error = Box<dyn std::error::Error + Send + Sync>;
type Result<T> = std::result::Result<T, Error>;

#[derive(Deserialize, Serialize)]
pub struct Workspace {
    version: u8,
    revision: i64,
    subjects: Vec<Subject>,
    history: Vec<Attempt>,
    active: Option<Attempt>,
    #[serde(skip_serializing_if = "Option::is_none")]
    preferences: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notifications: Option<Vec<Value>>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Subject {
    id: String,
    name: String,
    updated_at: f64,
    created_at: Option<f64>,
    #[serde(default)]
    topics: Vec<Topic>,
    questions: Vec<Question>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Topic {
    id: String,
    name: String,
    created_at: f64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Question {
    id: String,
    topic: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    storage_key: Option<String>,
    #[serde(flatten)]
    content: BTreeMap<String, Value>,
}

#[derive(Serialize)]
struct QuestionPayload<'a> {
    id: &'a str,
    topic: &'a str,
    #[serde(flatten)]
    content: &'a BTreeMap<String, Value>,
}

#[derive(Deserialize, Serialize)]
struct Attempt {
    id: String,
    #[serde(flatten)]
    snapshot: BTreeMap<String, Value>,
}

pub struct Database(Connection);

struct StoredQuestion {
    row: i64,
    subject: i64,
    position: i64,
    source: String,
    identity: String,
    payload: String,
}

impl Database {
    pub(crate) fn conn(&self) -> &Connection {
        &self.0
    }

    pub fn open_source(path: &Path) -> Result<Self> {
        let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        db.busy_timeout(Duration::from_secs(5))?;
        Ok(Self(db))
    }

    pub fn copy_to(&self, path: &Path) -> Result<()> {
        let path = path.to_str().ok_or("Đường dẫn dữ liệu cần dùng ký tự Unicode hợp lệ.")?;
        self.0.execute("VACUUM INTO ?1", [path])?;
        Ok(())
    }

    pub fn open(path: &Path) -> Result<Self> {
        let mut db = Connection::open(path)?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.pragma_update(None, "foreign_keys", true)?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute_batch(include_str!("schema.sql"))?;
        for (table, column, migration) in [
            ("workspace", "preferences", "ALTER TABLE workspace ADD COLUMN preferences TEXT"),
            ("workspace", "notifications", "ALTER TABLE workspace ADD COLUMN notifications TEXT"),
            ("subjects", "created_at", "ALTER TABLE subjects ADD COLUMN created_at INTEGER"),
            ("questions", "identity", "ALTER TABLE questions ADD COLUMN identity TEXT"),
            ("documents", "mindmap_json", "ALTER TABLE documents ADD COLUMN mindmap_json TEXT"),
        ] {
            add_column(&tx, table, column, migration)?;
        }
        tx.execute_batch(
            "UPDATE subjects SET created_at = updated_at WHERE created_at IS NULL;
             UPDATE questions SET identity = lower(hex(randomblob(16))) WHERE identity IS NULL;
             CREATE UNIQUE INDEX IF NOT EXISTS question_identity ON questions(identity);",
        )?;
        tx.commit()?;
        Ok(Self(db))
    }

    pub fn read(&mut self) -> Result<Workspace> {
        let tx = self.0.transaction()?;
        let (revision, preferences, notifications): (i64, Option<String>, Option<String>) =
            tx.query_row(
                "SELECT revision, preferences, notifications FROM workspace WHERE id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )?;
        let mut workspace = Workspace {
            version: 1,
            revision,
            subjects: read_subjects(&tx)?,
            history: Vec::new(),
            active: None,
            preferences: preferences.as_deref().map(serde_json::from_str).transpose()?,
            notifications: notifications.as_deref().map(serde_json::from_str).transpose()?,
        };
        {
            let mut statement = tx.prepare("SELECT active, payload FROM attempts ORDER BY id")?;
            let mut rows = statement.query([])?;
            while let Some(row) = rows.next()? {
                let active: bool = row.get(0)?;
                let payload: String = row.get(1)?;
                let attempt = serde_json::from_str(&payload)?;
                if active {
                    workspace.active = Some(attempt);
                } else {
                    workspace.history.push(attempt);
                }
            }
        }
        tx.commit()?;
        Ok(workspace)
    }

    pub fn write(&mut self, expected: i64, workspace: &Workspace) -> Result<bool> {
        if workspace.version != 1 {
            return Err("Phiên bản dữ liệu không được hỗ trợ.".into());
        }
        let tx = self.0.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let revision: i64 = tx.query_row("SELECT revision FROM workspace WHERE id = 1", [], |row| row.get(0))?;
        if expected != revision {
            return Ok(false);
        }

        let subjects = save_subjects(&tx, &workspace.subjects)?;
        save_questions(&tx, &subjects)?;
        tx.execute(
            "DELETE FROM subjects WHERE source_key NOT IN (SELECT value FROM json_each(?))",
            [ids(workspace.subjects.iter().map(|subject| &subject.id))?],
        )?;
        save_attempts(&tx, &workspace.history, workspace.active.as_ref())?;
        tx.execute(
            "UPDATE workspace SET revision = revision + 1, preferences = ?, notifications = ? WHERE id = 1",
            params![
                workspace.preferences.as_ref().map(serde_json::to_string).transpose()?,
                workspace.notifications.as_ref().map(serde_json::to_string).transpose()?,
            ],
        )?;
        tx.commit()?;
        Ok(true)
    }
}

impl Workspace {
    pub fn has_active_attempt(&self) -> bool {
        self.active.is_some()
    }
}

fn add_column(tx: &Transaction<'_>, table: &str, column: &str, migration: &str) -> Result<()> {
    let exists: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM pragma_table_info(?) WHERE name = ?)",
        params![table, column],
        |row| row.get(0),
    )?;
    if !exists {
        tx.execute(migration, [])?;
    }
    Ok(())
}

fn read_subjects(tx: &Transaction<'_>) -> Result<Vec<Subject>> {
    let mut subjects = tx.prepare("SELECT id, source_key, name, updated_at, created_at FROM subjects ORDER BY id")?;
    let mut topics = tx.prepare("SELECT source_key, name, created_at FROM topics WHERE subject_id = ? ORDER BY id")?;
    let mut questions = tx.prepare("SELECT payload, identity FROM questions WHERE subject_id = ? ORDER BY position")?;
    let mut rows = subjects.query([])?;
    let mut result = Vec::new();
    while let Some(row) = rows.next()? {
        let id: i64 = row.get(0)?;
        let subject_topics = topics
            .query_map([id], |topic| Ok(Topic {
                id: topic.get(0)?,
                name: topic.get(1)?,
                created_at: topic.get(2)?,
            }))?
            .collect::<rusqlite::Result<_>>()?;
        let mut subject_questions = Vec::new();
        let mut question_rows = questions.query([id])?;
        while let Some(row) = question_rows.next()? {
            let payload: String = row.get(0)?;
            let mut question: Question = serde_json::from_str(&payload)?;
            question.storage_key = Some(row.get(1)?);
            subject_questions.push(question);
        }
        result.push(Subject {
            id: row.get(1)?,
            name: row.get(2)?,
            updated_at: row.get(3)?,
            created_at: row.get(4)?,
            topics: subject_topics,
            questions: subject_questions,
        });
    }
    Ok(result)
}

fn ids<'a>(keys: impl Iterator<Item = &'a String>) -> Result<String> {
    Ok(serde_json::to_string(&keys.collect::<Vec<_>>())?)
}

fn save_subjects<'a>(tx: &Transaction<'_>, subjects: &'a [Subject]) -> Result<Vec<(i64, &'a Subject)>> {
    let mut lookup = tx.prepare("SELECT id, created_at FROM subjects WHERE source_key = ?")?;
    let mut insert = tx.prepare("INSERT INTO subjects (source_key, name, updated_at, created_at) VALUES (?, ?, ?, ?)")?;
    let mut update = tx.prepare("UPDATE subjects SET name = ?, updated_at = ?, created_at = ? WHERE id = ?")?;
    let mut stored = Vec::with_capacity(subjects.len());
    for subject in subjects {
        let previous = lookup.query_row([&subject.id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, Option<f64>>(1)?))
        }).optional()?;
        let created_at = subject.created_at.or(previous.and_then(|(_, date)| date)).unwrap_or(subject.updated_at);
        let row = if let Some((id, _)) = previous {
            update.execute(params![subject.name, subject.updated_at, created_at, id])?;
            id
        } else {
            insert.insert(params![subject.id, subject.name, subject.updated_at, created_at])?
        };
        save_topics(tx, row, subject, created_at)?;
        stored.push((row, subject));
    }
    Ok(stored)
}

fn save_topics(tx: &Transaction<'_>, row: i64, subject: &Subject, created_at: f64) -> Result<()> {
    let mut names: HashSet<&str> = subject.topics.iter().map(|topic| topic.name.as_str()).collect();
    let derived: Vec<_> = subject.questions.iter().filter_map(|question| {
        names.insert(&question.topic).then(|| Topic {
            id: format!("legacy:{}", question.topic),
            name: question.topic.clone(),
            created_at,
        })
    }).collect();
    let topics = subject.topics.iter().chain(&derived);
    tx.execute(
        "DELETE FROM topics WHERE subject_id = ? AND source_key NOT IN (SELECT value FROM json_each(?))",
        params![row, ids(topics.clone().map(|topic| &topic.id))?],
    )?;
    let mut free_name = tx.prepare(
        "UPDATE topics SET name = char(0) || lower(hex(randomblob(16)))
         WHERE subject_id = ? AND source_key = ? AND name <> ?",
    )?;
    let mut update = tx.prepare("UPDATE topics SET name = ?, created_at = ? WHERE subject_id = ? AND source_key = ?")?;
    let mut insert = tx.prepare("INSERT INTO topics (subject_id, source_key, name, created_at) VALUES (?, ?, ?, ?)")?;
    for topic in topics.clone() {
        free_name.execute(params![row, topic.id, topic.name])?;
    }
    for topic in topics {
        if update.execute(params![topic.name, topic.created_at, row, topic.id])? == 0 {
            insert.execute(params![row, topic.id, topic.name, topic.created_at])?;
        }
    }
    Ok(())
}

fn save_questions(tx: &Transaction<'_>, subjects: &[(i64, &Subject)]) -> Result<()> {
    let mut statement = tx.prepare("SELECT id, subject_id, position, source_key, identity, payload FROM questions")?;
    let previous = statement.query_map([], |row| Ok(StoredQuestion {
        row: row.get(0)?,
        subject: row.get(1)?,
        position: row.get(2)?,
        source: row.get(3)?,
        identity: row.get(4)?,
        payload: row.get(5)?,
    }))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let by_identity: HashMap<_, _> = previous.iter().map(|item| (item.identity.as_str(), item)).collect();
    let by_source: HashMap<_, _> = previous.iter().map(|item| ((item.subject, item.source.as_str()), item)).collect();
    let mut kept = HashSet::new();
    let mut changes = Vec::new();
    let mut free_key = tx.prepare("UPDATE questions SET source_key = char(0) || lower(hex(randomblob(16))) WHERE id = ?")?;
    for &(subject_row, subject) in subjects {
        for (position, question) in subject.questions.iter().enumerate() {
            let old = match question.storage_key.as_deref() {
                Some(key) => by_identity.get(key).copied(),
                None => by_source.get(&(subject_row, question.id.as_str())).copied(),
            };
            if let Some(old) = old {
                if !kept.insert(old.row) {
                    return Err("Mã lưu trữ câu hỏi bị trùng.".into());
                }
                if old.subject != subject_row || old.source != question.id {
                    free_key.execute([old.row])?;
                }
            }
            changes.push((subject_row, i64::try_from(position)?, question, old));
        }
    }
    let mut remove = tx.prepare("DELETE FROM questions WHERE id = ?")?;
    for old in &previous {
        if !kept.contains(&old.row) {
            remove.execute([old.row])?;
        }
    }
    let mut insert = tx.prepare(
        "INSERT INTO questions (subject_id, source_key, position, payload, identity)
         VALUES (?, ?, ?, ?, lower(hex(randomblob(16))))",
    )?;
    let mut update = tx.prepare("UPDATE questions SET subject_id = ?, source_key = ?, position = ?, payload = ? WHERE id = ?")?;
    for (subject, position, question, previous) in changes {
        let payload = serde_json::to_string(&QuestionPayload {
            id: &question.id,
            topic: &question.topic,
            content: &question.content,
        })?;
        match previous {
            Some(old) if old.subject != subject || old.source != question.id
                || old.position != position || old.payload != payload => {
                update.execute(params![subject, question.id, position, payload, old.row])?;
            }
            Some(_) => {}
            None => {
                insert.execute(params![subject, question.id, position, payload])?;
            }
        }
    }
    Ok(())
}

fn save_attempts(tx: &Transaction<'_>, history: &[Attempt], active: Option<&Attempt>) -> Result<()> {
    tx.execute(
        "DELETE FROM attempts WHERE source_key NOT IN (SELECT value FROM json_each(?))",
        [ids(history.iter().chain(active).map(|attempt| &attempt.id))?],
    )?;
    let mut lookup = tx.prepare("SELECT id, active, payload FROM attempts WHERE source_key = ?")?;
    let mut update = tx.prepare("UPDATE attempts SET active = ?, payload = ? WHERE id = ?")?;
    let mut insert = tx.prepare("INSERT INTO attempts (source_key, active, payload) VALUES (?, ?, ?)")?;
    let attempts = history.iter().map(|attempt| (attempt, false)).chain(active.map(|attempt| (attempt, true)));
    for (attempt, active) in attempts {
        let payload = serde_json::to_string(attempt)?;
        let previous = lookup.query_row([&attempt.id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, bool>(1)?, row.get::<_, String>(2)?))
        }).optional()?;
        match previous {
            Some((row, was_active, old)) if was_active != active || old != payload => {
                update.execute(params![active, payload, row])?;
            }
            Some(_) => {}
            None => {
                insert.execute(params![attempt.id, active, payload])?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn opens_an_electron_schema_and_keeps_ids_and_snapshots() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("exam-studio.sqlite3");
        let electron = Connection::open(&path)?;
        electron.execute_batch(include_str!("schema.sql"))?;
        electron.execute_batch(
            "UPDATE workspace SET revision = 7 WHERE id = 1;
             INSERT INTO subjects VALUES (3, 'data', 'Dữ liệu', 1234);
             INSERT INTO topics VALUES (7, 3, 'search', 'Tìm kiếm', 1234);
             INSERT INTO questions VALUES (9, 3, 'question', 0, '{\"id\":\"question\",\"topic\":\"Tìm kiếm\",\"question\":\"Câu cũ\"}');
             INSERT INTO attempts VALUES (4, 'active', 1, '{\"id\":\"active\",\"questions\":[{\"question\":\"Câu cũ\"}]}');
             INSERT INTO attempts VALUES (5, 'history', 0, '{\"id\":\"history\",\"questions\":[{\"question\":\"Đã nộp\"}]}');",
        )?;
        drop(electron);

        let mut database = Database::open(&path)?;
        let mut data = database.read()?;
        let identity = data.subjects[0].questions[0].storage_key.clone();
        assert!(identity.as_ref().is_some_and(|key| key.len() == 32));
        assert_eq!(data.subjects[0].created_at, Some(1234.0));
        assert_eq!(data.revision, 7);
        assert_eq!(data.active.as_ref().unwrap().id, "active");
        assert_eq!(data.history[0].id, "history");

        data.subjects[0].questions[0].content.insert("question".into(), json!("Câu đã sửa"));
        data.history.push(data.active.take().unwrap());
        data.notifications = Some(vec![json!({"id": "notice"})]);
        assert!(database.write(7, &data)?);
        assert!(!database.write(7, &data)?);
        drop(database);

        let mut database = Database::open(&path)?;
        let data = database.read()?;
        assert_eq!(data.revision, 8);
        assert_eq!(data.subjects[0].questions[0].storage_key, identity);
        assert_eq!(data.subjects[0].questions[0].content["question"], json!("Câu đã sửa"));
        assert_eq!(data.history[0].snapshot["questions"][0]["question"], json!("Câu cũ"));
        assert_eq!(data.notifications, Some(vec![json!({"id": "notice"})]));
        for (query, expected) in [
            ("SELECT id FROM subjects", 3),
            ("SELECT id FROM topics", 7),
            ("SELECT id FROM questions", 9),
            ("SELECT id FROM attempts WHERE source_key = 'active'", 4),
        ] {
            assert_eq!(database.0.query_row(query, [], |row| row.get::<_, i64>(0))?, expected);
        }
        Ok(())
    }

    #[test]
    fn rolls_back_a_failed_write_and_preserves_identity_during_a_move() -> Result<()> {
        let mut database = Database::open(Path::new(":memory:"))?;
        let initial: Workspace = serde_json::from_value(json!({
            "version": 1, "revision": 0, "history": [], "active": null,
            "subjects": [
                {"id": "a", "name": "A", "updatedAt": 1, "questions": [{"id": "q", "topic": "First"}]},
                {"id": "b", "name": "B", "updatedAt": 1, "questions": [{"id": "q", "topic": "Second"}]}
            ]
        }))?;
        assert!(database.write(0, &initial)?);
        let mut data = database.read()?;
        let old = data.subjects[0].questions.remove(0);
        let identity = old.storage_key.clone();
        data.subjects[1].questions.push(old);
        assert!(database.write(1, &data).is_err());
        assert_eq!(database.read()?.revision, 1);
        assert_eq!(database.read()?.subjects[0].questions[0].storage_key, identity);

        data.subjects[1].questions[1].id = "moved".into();
        data.subjects.remove(0);
        assert!(database.write(1, &data)?);
        let reloaded = database.read()?;
        assert_eq!(reloaded.subjects.len(), 1);
        assert_eq!(reloaded.subjects[0].questions[1].storage_key, identity);
        let original_id = database.0.query_row(
            "SELECT id FROM questions WHERE source_key = 'moved'",
            [],
            |row| row.get::<_, i64>(0),
        )?;
        assert_eq!(original_id, 1);
        Ok(())
    }
}
