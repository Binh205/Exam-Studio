CREATE TABLE IF NOT EXISTS workspace (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL
);
INSERT OR IGNORE INTO workspace (id, revision) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  source_key TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(subject_id, source_key),
  UNIQUE(subject_id, name)
);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  source_key TEXT NOT NULL,
  position INTEGER NOT NULL,
  payload TEXT NOT NULL,
  UNIQUE(subject_id, source_key)
);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_key TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  payload TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_attempt ON attempts(active) WHERE active = 1;

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL UNIQUE,
  subject_id TEXT NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  ext TEXT NOT NULL,
  mime TEXT NOT NULL,
  kind TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  topics_json TEXT NOT NULL,
  note TEXT NOT NULL,
  storage_mode TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  trashed_at INTEGER,
  original_subject_name TEXT,
  mindmap_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_documents_subject ON documents(subject_id);
