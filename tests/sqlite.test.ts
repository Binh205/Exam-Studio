import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { createAttempt, normalizeQuestions, validateBackup, normalizeQuestionImport } from '../src/engine.ts';
import { renameSubject } from '../src/catalog.ts';
import type { AppData } from '../src/types.ts';

const { openDatabase } = createRequire(import.meta.url)('../desktop/database.cjs') as {
  openDatabase(path: string): {
    read(): AppData;
    write(revision: number, data: AppData): boolean;
    close(): void;
  };
};

test('SQLite persists snapshots and generates unique IDs without reusing deleted IDs', () => {
  const folder = mkdtempSync(join(tmpdir(), 'exam-studio-'));
  const path = join(folder, 'exam.sqlite3');
  let db = openDatabase(path);
  try {
    const [question] = normalizeQuestions([{ id: 'external-1', question: '2 + 2?', options: ['4', '5'], answer: 0 }]);
    const state = db.read();
    state.subjects = ['a', 'b'].map(id => ({ id, name: id, updatedAt: 1, questions: [question] }));
    const attempt = createAttempt('a', 'a', [question], {
      count: 1, duration: 0, mode: 'exam', advanced: false,
      shuffleQuestions: false, shuffleOptions: false, rules: [],
    });
    state.active = attempt;
    state.preferences = { rememberDuration: true, examDuration: 120, practiceDuration: 0 };
    assert.equal(db.write(0, state), true);
    assert.equal(db.write(0, state), false);
    db.close();
    db = openDatabase(path);
    const reload = db.read();
    assert.deepEqual(reload.active, attempt);
    assert.deepEqual(reload.preferences, state.preferences);
    assert.equal(reload.subjects[0].createdAt, 1);
    const inspect = new DatabaseSync(path, { readOnly: true });
    try {
      const questionIds = () => inspect.prepare('SELECT id FROM questions ORDER BY id').all().map(row => row.id);
      assert.deepEqual(questionIds(), [1, 2]);
      const runId = inspect.prepare('SELECT id FROM attempts').get()?.id;
      reload.subjects[0].questions[0].question = 'Cập nhật từ JSON';
      reload.active = null;
      reload.history.push({ ...attempt, submittedAt: Date.now() });
      assert.equal(db.write(reload.revision, reload), true);
      assert.deepEqual(questionIds(), [1, 2]);
      assert.equal(inspect.prepare('SELECT id FROM attempts').get()?.id, runId);
      assert.equal(db.read().history[0].questions[0].question, '2 + 2?');
      const next = db.read();
      next.subjects[0].questions = [{ ...question, id: 'external-2' }];
      assert.equal(db.write(next.revision, next), true);
      assert.deepEqual(questionIds(), [2, 3]);
    } finally { inspect.close(); }
  } finally {
    db.close();
    rmSync(folder, { recursive: true });
  }
});

test('subject merge preserves both colliding source IDs and their SQLite primary keys', () => {
  const folder = mkdtempSync(join(tmpdir(), 'exam-studio-merge-'));
  const path = join(folder, 'exam.sqlite3');
  const db = openDatabase(path);
  try {
    const [question] = normalizeQuestions([{ id: 'same', topic: 'A', question: 'Question?', options: ['a', 'b'], answer: 0 }]);
    const state = db.read();
    state.subjects = ['one', 'two'].map(id => ({
      id, name: id, updatedAt: 1, questions: [structuredClone(question)],
      topics: [{ id: 'shared', name: id + ' empty', createdAt: 1 }],
    }));
    db.write(state.revision, state);
    const reload = db.read();
    const identities = reload.subjects.flatMap(subject => subject.questions.map(q => q.storageKey));
    renameSubject(reload, 'one', 'two');
    db.write(reload.revision, reload);
    const result = db.read();
    assert.equal(result.subjects.length, 1);
    assert.equal(result.subjects[0].questions.length, 2);
    assert.equal(result.subjects[0].topics?.length, 3);
    assert.equal(new Set(result.subjects[0].questions.map(q => q.id)).size, 2);
    assert.deepEqual(new Set(result.subjects[0].questions.map(q => q.storageKey)), new Set(identities));
    const inspector = new DatabaseSync(path, { readOnly: true });
    try { assert.deepEqual(inspector.prepare('SELECT id FROM questions ORDER BY id').all().map(row => row.id), [1, 2]); }
    finally { inspector.close(); }
    const backup = validateBackup(result);
    assert.equal(backup.subjects[0].questions.length, 2);
  } finally { db.close(); rmSync(folder, { recursive: true }); }
});

test('fresh imports ignore duplicate JSON IDs and empty catalog backups restore correctly', () => {
  const raw = { id: 1, question: 'Question?', options: ['a', 'b'], answer: 0 };
  const questions = normalizeQuestionImport([raw, raw], true);
  assert.equal(new Set(questions.map(q => q.id)).size, 2);
  const restored = validateBackup({
    version: 1, revision: 0, active: null, history: [],
    subjects: [{ id: 'empty', name: 'Empty', updatedAt: 1, questions: [], topics: [{ id: 'topic', name: 'Topic', createdAt: 1 }] }],
  });
  assert.equal(restored.subjects[0].topics?.length, 1);
  assert.equal(restored.subjects[0].questions.length, 0);
});

test('SQLite migrates the existing desktop schema and preserves creation date on edits', () => {
  const folder = mkdtempSync(join(tmpdir(), 'exam-studio-migration-'));
  const path = join(folder, 'exam.sqlite3');
  const legacy = new DatabaseSync(path);
  legacy.exec(`
    CREATE TABLE workspace (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL);
    INSERT INTO workspace VALUES (1, 7);
    CREATE TABLE subjects (id INTEGER PRIMARY KEY AUTOINCREMENT, source_key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, updated_at INTEGER NOT NULL);
    INSERT INTO subjects (source_key, name, updated_at) VALUES ('legacy', 'Old subject', 1234);
  `);
  legacy.close();
  const db = openDatabase(path);
  try {
    const state = db.read();
    assert.equal(state.revision, 7);
    assert.equal(state.subjects[0].createdAt, 1234);
    state.subjects[0].name = 'New name';
    state.subjects[0].updatedAt = 5000;
    assert.equal(db.write(7, state), true);
    assert.equal(db.read().subjects[0].createdAt, 1234);
  } finally { db.close(); rmSync(folder, { recursive: true }); }
});
