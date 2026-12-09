const { DatabaseSync } = require('node:sqlite');
const { isDeepStrictEqual } = require('node:util');

function openDatabase(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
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
    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      source_key TEXT NOT NULL,
      position INTEGER NOT NULL,
      payload TEXT NOT NULL,
      UNIQUE (subject_id, source_key)
    );
    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_key TEXT NOT NULL UNIQUE,
      active INTEGER NOT NULL CHECK (active IN (0, 1)),
      payload TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_attempt ON attempts(active) WHERE active = 1;
  `);
  const workspaceColumns = db.prepare('PRAGMA table_info(workspace)').all();
  if (!workspaceColumns.some(column => column.name === 'preferences')) db.exec('ALTER TABLE workspace ADD COLUMN preferences TEXT');
  if (!workspaceColumns.some(column => column.name === 'notifications')) db.exec('ALTER TABLE workspace ADD COLUMN notifications TEXT');
  const subjectColumns = db.prepare('PRAGMA table_info(subjects)').all();
  if (!subjectColumns.some(column => column.name === 'created_at')) {
    db.exec('ALTER TABLE subjects ADD COLUMN created_at INTEGER; UPDATE subjects SET created_at = updated_at');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    source_key TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(subject_id, source_key),
    UNIQUE(subject_id, name)
  )`);
  const questionColumns = db.prepare('PRAGMA table_info(questions)').all();
  if (!questionColumns.some(column => column.name === 'identity')) {
    db.exec('ALTER TABLE questions ADD COLUMN identity TEXT');
    db.exec("UPDATE questions SET identity = lower(hex(randomblob(16))) WHERE identity IS NULL");
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS question_identity ON questions(identity)');
  const workspace = db.prepare('SELECT revision, preferences, notifications FROM workspace WHERE id = 1');
  const saveWorkspace = db.prepare('UPDATE workspace SET preferences = ?, notifications = ? WHERE id = 1');
  const saveCreated = db.prepare('UPDATE subjects SET created_at = ? WHERE id = ?');
  const revision = db.prepare('SELECT revision FROM workspace WHERE id = 1');
  const advance = db.prepare('UPDATE workspace SET revision = revision + 1 WHERE id = 1');
  const subjects = db.prepare('SELECT * FROM subjects ORDER BY id');
  const questions = db.prepare('SELECT * FROM questions WHERE subject_id = ? ORDER BY position');
  const allQuestions = db.prepare('SELECT * FROM questions');
  const readTopics = db.prepare('SELECT * FROM topics WHERE subject_id = ? ORDER BY id');
  const clearTopics = db.prepare('DELETE FROM topics WHERE subject_id = ? AND source_key = ?');
  const addTopic = db.prepare('INSERT INTO topics (subject_id, source_key, name, created_at) VALUES (?, ?, ?, ?)');
  const updateTopic = db.prepare('UPDATE topics SET name = ?, created_at = ? WHERE id = ?');
  const attempts = db.prepare('SELECT * FROM attempts ORDER BY id');
  const addSubject = db.prepare('INSERT INTO subjects (source_key, name, updated_at) VALUES (?, ?, ?)');
  const updateSubject = db.prepare('UPDATE subjects SET name = ?, updated_at = ? WHERE id = ?');
  const removeSubject = db.prepare('DELETE FROM subjects WHERE id = ?');
  const addQuestion = db.prepare("INSERT INTO questions (subject_id, source_key, position, payload, identity) VALUES (?, ?, ?, ?, lower(hex(randomblob(16))))");
  const updateQuestion = db.prepare('UPDATE questions SET subject_id = ?, source_key = ?, position = ?, payload = ? WHERE id = ?');
  const removeQuestion = db.prepare('DELETE FROM questions WHERE id = ?');
  const addAttempt = db.prepare('INSERT INTO attempts (source_key, active, payload) VALUES (?, ?, ?)');
  const updateAttempt = db.prepare('UPDATE attempts SET active = ?, payload = ? WHERE id = ?');
  const removeAttempt = db.prepare('DELETE FROM attempts WHERE id = ?');

  function read() {
    const row = workspace.get();
    const result = { version: 1, revision: row.revision, subjects: [], history: [], active: null };
    if (row.preferences) result.preferences = JSON.parse(row.preferences);
    if (row.notifications) result.notifications = JSON.parse(row.notifications);
    for (const row of subjects.all()) {
      result.subjects.push({
        id: row.source_key, name: row.name, updatedAt: row.updated_at, createdAt: row.created_at ?? row.updated_at,
        topics: readTopics.all(row.id).map(topic => ({ id: topic.source_key, name: topic.name, createdAt: topic.created_at })),
        questions: questions.all(row.id).map(q => ({ ...JSON.parse(q.payload), storageKey: q.identity })),
      });
    }
    for (const row of attempts.all()) {
      const attempt = JSON.parse(row.payload);
      if (row.active) result.active = attempt;
      else result.history.push(attempt);
    }
    return result;
  }

  function write(expected, data) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (revision.get().revision !== expected) {
        db.exec('ROLLBACK');
        return false;
      }
      const existingSubjects = new Map(subjects.all().map(row => [row.source_key, row]));
      const newSubjectKeys = new Set(data.subjects.map(subject => subject.id));
      const originalQuestions = allQuestions.all();
      const byIdentity = new Map(originalQuestions.map(row => [row.identity, row]));
      const keptQuestions = new Set();
      for (const subject of data.subjects) {
        const old = existingSubjects.get(subject.id);
        const id = old?.id ?? addSubject.run(subject.id, subject.name, subject.updatedAt).lastInsertRowid;
        saveCreated.run(subject.createdAt ?? old?.created_at ?? subject.updatedAt, id);
        if (old && (old.name !== subject.name || old.updated_at !== subject.updatedAt)) updateSubject.run(subject.name, subject.updatedAt, id);
        const oldQuestions = new Map(originalQuestions.filter(row => row.subject_id === Number(id)).map(row => [row.source_key, row]));
        subject.questions.forEach((question, position) => {
          const previous = question.storageKey ? byIdentity.get(question.storageKey) : oldQuestions.get(question.id);
          const payload = { ...question };
          delete payload.storageKey;
          if (previous && keptQuestions.has(previous.id)) throw new Error('Mã lưu trữ câu hỏi bị trùng.');
          if (!previous) addQuestion.run(id, question.id, position, JSON.stringify(payload));
          else {
            keptQuestions.add(previous.id);
            if (previous.subject_id !== Number(id) || previous.source_key !== question.id || previous.position !== position || !isDeepStrictEqual(JSON.parse(previous.payload), payload)) {
              updateQuestion.run(id, question.id, position, JSON.stringify(payload), previous.id);
            }
          }
        });
        const nextTopics = new Map((subject.topics ?? []).map(topic => [topic.name, topic]));
        for (const question of subject.questions) {
          if (!nextTopics.has(question.topic)) nextTopics.set(question.topic, { id: 'legacy:' + question.topic, name: question.topic, createdAt: subject.createdAt ?? subject.updatedAt });
        }
        const previousTopics = readTopics.all(id);
        const topicKeys = new Set([...nextTopics.values()].map(topic => topic.id));
        for (const topic of previousTopics) if (!topicKeys.has(topic.source_key)) clearTopics.run(id, topic.source_key);
        for (const topic of nextTopics.values()) {
          const previous = previousTopics.find(row => row.source_key === topic.id);
          if (previous) updateTopic.run(topic.name, topic.createdAt, previous.id);
          else addTopic.run(id, topic.id, topic.name, topic.createdAt);
        }
      }
      for (const row of originalQuestions) if (!keptQuestions.has(row.id)) removeQuestion.run(row.id);
      for (const row of existingSubjects.values()) if (!newSubjectKeys.has(row.source_key)) removeSubject.run(row.id);
      const existingAttempts = new Map(attempts.all().map(row => [row.source_key, row]));
      const next = data.history.map(attempt => ({ attempt, active: 0 }));
      if (data.active) next.push({ attempt: data.active, active: 1 });
      const keys = new Set(next.map(({ attempt }) => attempt.id));
      for (const row of existingAttempts.values()) if (!keys.has(row.source_key)) removeAttempt.run(row.id);
      for (const { attempt, active } of next) {
        const old = existingAttempts.get(attempt.id);
        if (!old) addAttempt.run(attempt.id, active, JSON.stringify(attempt));
        else if (old.active !== active || !isDeepStrictEqual(JSON.parse(old.payload), attempt)) {
          updateAttempt.run(active, JSON.stringify(attempt), old.id);
        }
      }
      saveWorkspace.run(data.preferences ? JSON.stringify(data.preferences) : null, data.notifications ? JSON.stringify(data.notifications) : null);
      advance.run();
      db.exec('COMMIT');
      return true;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { read, write, close: () => db.close() };
}

module.exports = { openDatabase };
