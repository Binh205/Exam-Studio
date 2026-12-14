import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { IDBFactory } from 'fake-indexeddb';
import { createRequire } from 'node:module';
import type { AppData } from '../src/types.ts';

const bundle = await build({
  entryPoints: ['src/main.ts'], bundle: true, write: false, format: 'iife',
  loader: { '.css': 'empty' }, define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.DEV': 'false' },
});
const script = bundle.outputFiles[0].text;
const fixture = [
  { id: 'static', topic: 'Thuật toán', question: 'Tìm kiếm nhị phân?', options: ['O(n)', 'O(log n)', 'O(n²)'], answer: 1, explanation: 'Chia đôi không gian tìm kiếm.' },
  { id: 'dynamic', topic: 'Bộ nhớ', question: '{{n}} phần tử?', options: ['{{n * 4}} byte', '{{n}} byte'], answer: 0, dynamic: { vars: ['n = randInt(3, 8)'] }, explanation: '{{n}} × 4 = {{n * 4}} byte.' },
  { id: 'code', topic: 'Code', question: '<script>bad()</script> in câu hỏi', code: 'const a = 1;', options: ['1', '2'], answer: 0 },
];

async function until(predicate: () => unknown, message: string) {
  const limit = Date.now() + 5000;
  while (Date.now() < limit) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail(message);
}

async function openApp(
  factory = new IDBFactory(),
  mobile = false,
  desktop?: NonNullable<Window['examDesktop']>,
  tauri = false,
  native?: (command: string, args: Record<string, unknown>) => unknown,
) {
  const dom = new JSDOM('<div id="app"></div><div id="notifications"></div>', { url: 'http://127.0.0.1:5173/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  Object.assign(w, {
    indexedDB: desktop ? undefined : factory, structuredClone,
    examDesktop: tauri ? undefined : desktop,
    __TAURI__: tauri ? { core: { invoke: async (command: string, args: Record<string, unknown> = {}) => {
      if (command === 'read_workspace') return desktop!.read();
      if (command === 'write_workspace') return desktop!.write(args.revision as number, args.workspace as AppData);
      if (command === 'open_data_folder') return desktop!.openDataFolder();
      if (native) return native(command, args);
      throw new Error(`Unexpected Tauri command ${command}`);
    } } } : undefined,
    matchMedia: (query: string) => ({ matches: !mobile && query.includes('min-width'), addEventListener() {} }),
    scrollTo() {},
    BroadcastChannel: undefined,
  });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  let tick: () => Promise<void> = async () => {};
  w.setInterval = ((fn: () => Promise<void>) => { tick = fn; return 1; }) as any;
  w.eval(script);
  await until(() => w.document.querySelector('#main'), 'App failed to boot');
  async function click(action: string, extra = '') {
    const element = w.document.querySelector<HTMLButtonElement>(`[data-action="${action}"]${extra}`);
    assert.ok(element, `Missing action ${action}${extra}`);
    assert.ok(!element.disabled, `Disabled action ${action}${extra}`);
    element.click();
    await until(() => !w.document.querySelector('#app[aria-busy]'), `Action ${action} did not settle`);
    const error = w.document.querySelector('#modal-error')?.textContent;
    assert.ok(!error, `Action ${action} failed: ${error}`);
  }
  function change(selector: string, value: string | boolean) {
    const element = w.document.querySelector<HTMLInputElement>(selector)!;
    assert.ok(element, `Missing input ${selector}`);
    if (typeof value === 'boolean') element.checked = value;
    else element.value = value;
    element.dispatchEvent(new w.Event('change', { bubbles: true }));
  }
  async function stored(): Promise<AppData> {
    if (desktop) return desktop.read();
    return new Promise((resolve, reject) => {
      const request = factory.open('exam-studio', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const read = db.transaction('data').objectStore('data').get('workspace');
        read.onsuccess = () => { resolve(read.result); db.close(); };
        read.onerror = () => reject(read.error);
      };
    });
  }
  async function importFixture(payload: unknown = fixture) {
    await click('go-bank');
    await click('choose-subject');
    await click('create-catalog');
    change('#catalog-name', 'Môn kiểm thử');
    await click('save-catalog-name');
    await click('close-dialog');
    await click('import');
    const textarea = w.document.querySelector<HTMLTextAreaElement>('#json-input')!;
    textarea.value = JSON.stringify(payload);
    textarea.dispatchEvent(new w.Event('input', { bubbles: true }));
    await click('validate-json');
    assert.match(w.document.querySelector('#import-preview')!.textContent!, /3 câu hỏi/);
    await click('confirm-import');
    assert.equal((await stored()).subjects[0].questions.length, 3);
  }
  return { dom, w, click, change, stored, importFixture, tick: () => tick(), factory };
}

test('Tauri renderer bridge imports, resumes, and submits through SQLite without IndexedDB', async () => {
  const { openDatabase } = createRequire(import.meta.url)('../desktop/database.cjs');
  const db = openDatabase(':memory:');
  const bridge = {
    read: async () => db.read(),
    write: async (revision: number, state: AppData) => db.write(revision, state),
    openDataFolder: async () => '',
  };
  const first = await openApp(undefined, false, bridge, true);
  let second: Awaited<ReturnType<typeof openApp>> | undefined;
  try {
    await first.importFixture({
      title: 'Đề ôn tập',
      questions: fixture.map(({ options, answer, ...question }) => ({
        ...question,
        type: 'single_choice',
        options: options.map((text, i) => ({ label: String.fromCharCode(65 + i), text })).reverse(),
        correct_answer: String.fromCharCode(65 + answer),
      })),
    });
    const [imported] = db.read().subjects[0].questions;
    assert.equal(imported.options[imported.answer], 'O(log n)');
    await first.click('navigate', '[data-view="setup"]');
    await first.click('start');
    await first.click('answer', '[data-index="0"]');
    second = await openApp(undefined, false, bridge, true);
    await second.click('resume');
    assert.equal(second.w.document.querySelector('.answer[aria-pressed="true"]')?.id, 'answer-0');
    await second.click('submit');
    await second.click('confirm-submit');
    assert.equal(db.read().history.length, 1);
    await second.click('preferences');
    assert.ok(second.w.document.querySelector('[data-action="open-data-folder"]'));
  } finally { first.dom.window.close(); second?.dom.window.close(); db.close(); }
});

test('desktop settings confirm storage changes and offer a manual update when auto check is off', async () => {
  const bridge = {
    read: async (): Promise<AppData> => ({ version: 1, revision: 0, subjects: [], history: [], active: null }),
    write: async () => false,
    openDataFolder: async () => '',
  };
  let directory = 'C:/Users/Test/Exam Studio/Data';
  const destination = 'D:/Dữ liệu Exam Studio';
  let autoCheck = true;
  let installed: unknown;
  const app = await openApp(undefined, false, bridge, true, (command, args) => {
    switch (command) {
      case 'desktop_settings':
        return { directory, directoryEditable: true, updaterSupported: true, autoCheck, version: '0.4.1',
          lastCheckedAt: null, nextCheckAt: 2_000_000_000, availableVersion: null };
      case 'set_auto_check': autoCheck = args.enabled === true; return;
      case 'choose_data_directory': return destination;
      case 'set_data_directory': directory = String(args.path); return;
      case 'check_for_update': return args.manual ? { version: '0.4.2', notes: 'Dashboard' } : null;
      case 'install_update': installed = args.version; return;
      default: throw new Error(`Unexpected Tauri command ${command}`);
    }
  });
  try {
    await app.click('preferences');
    assert.equal(app.w.document.querySelector('.storage-path')?.textContent, directory);
    await app.click('choose-data-directory');
    assert.notEqual(directory, destination);
    await app.click('apply-data-directory');
    assert.equal(app.w.document.querySelector('.storage-path')?.textContent, destination);
    app.change('#auto-check-update', false);
    await until(() => !app.w.document.querySelector('#auto-check-update:disabled'), 'Update setting did not settle');
    assert.equal(autoCheck, false);
    await app.click('check-update');
    await app.click('confirm-update');
    assert.equal(installed, undefined);
    await app.click('install-update');
    assert.equal(installed, '0.4.2');
  } finally { app.dom.window.close(); }
});

test('review retries saved dynamic questions and Dashboard starts a subject-specific practice', async () => {
  const app = await openApp();
  let second: Awaited<ReturnType<typeof openApp>> | undefined;
  try {
    await app.importFixture();
    await app.click('navigate', '[data-view="setup"]');
    await app.click('start');
    const original = (await app.stored()).active!;
    const index = original.questions.findIndex(question => question.topic === 'Bộ nhớ');
    assert.notEqual(index, -1);
    await app.click('jump', `[data-index="${index}"]`);
    await app.click('answer', `[data-index="${1 - original.questions[index].answer}"]`);
    await app.click('submit');
    await app.click('confirm-submit');
    await app.click('retry-attempt');
    assert.match(app.w.document.querySelector('#retry-count')!.textContent!, /1 câu/);
    app.change('#retry-blanks', true);
    assert.match(app.w.document.querySelector('#retry-count')!.textContent!, /3 câu/);
    app.change('#retry-blanks', false);
    await app.click('start-retry');
    const retried = (await app.stored()).active!;
    assert.equal(retried.mode, 'practice');
    assert.equal(retried.deadline, null);
    assert.deepEqual(retried.questions, [original.questions[index]]);
    assert.deepEqual(retried.answers, [null]);
    assert.deepEqual(retried.flags, [false]);

    await app.click('leave-exam');
    await app.click('discard-attempt');
    await app.click('confirm-discard-attempt');
    const afterDiscard = await app.stored();
    assert.equal(afterDiscard.active, null);
    assert.equal(afterDiscard.history.length, 1);

    await app.click('navigate', '[data-view="dashboard"]');
    await app.click('study-topic', '[data-topic="Bộ nhớ"]');
    assert.match(app.w.document.querySelector('.study-topic')!.textContent!, /Bộ nhớ/);
    assert.equal(app.w.document.querySelector<HTMLInputElement>('#question-count')!.max, '1');
    app.change('[data-setting="duration"]', '1');
    await app.click('start');
    const scoped = (await app.stored()).active!;
    assert.equal(scoped.mode, 'practice');
    assert.deepEqual(scoped.questions.map(question => question.topic), ['Bộ nhớ']);

    second = await openApp(app.factory);
    await app.click('leave-exam');
    await app.click('discard-attempt');
    second.w.Date.now = () => scoped.deadline!;
    await second.tick();
    await app.click('confirm-discard-attempt');
    const afterDeadline = await app.stored();
    assert.equal(afterDeadline.active, null);
    assert.equal(afterDeadline.history.filter(attempt => attempt.id === scoped.id).length, 1);
  } finally { app.dom.window.close(); second?.dom.window.close(); }
});

test('exam presets survive reopening and preflight names overlapping groups', async () => {
  const app = await openApp();
  let reopened: Awaited<ReturnType<typeof openApp>> | undefined;
  try {
    await app.importFixture();
    await app.click('navigate', '[data-view="setup"]');
    await app.click('allocation', '[data-value="advanced"]');
    app.change('[data-setting="rule-topic"][data-index="0"]', 'Bộ nhớ');
    app.change('[data-setting="rule-count"][data-index="0"]', '1');
    await app.click('add-rule');
    app.change('[data-setting="rule-topic"][data-index="1"]', 'Bộ nhớ');
    assert.match(app.w.document.querySelector('#allocation-check')!.textContent!, /nhóm 2.*xuống 0/);
    app.change('[data-setting="rule-count"][data-index="1"]', '0');
    assert.equal(app.w.document.querySelector('#allocation-check')!.textContent, '');
    app.change('[data-setting="duration"]', '17');
    await app.click('exam-presets');
    await app.click('edit-exam-preset');
    app.change('#exam-preset-name', 'Ôn bộ nhớ');
    await app.click('save-exam-preset');

    reopened = await openApp(app.factory);
    await reopened.click('navigate', '[data-view="setup"]');
    await reopened.click('exam-presets');
    await reopened.click('apply-exam-preset');
    assert.equal(reopened.w.document.querySelector<HTMLInputElement>('#duration')!.value, '17');
    assert.equal(reopened.w.document.querySelector<HTMLSelectElement>('[data-setting="rule-topic"][data-index="0"]')!.value, 'Bộ nhớ');
    await reopened.click('start');
    assert.deepEqual((await reopened.stored()).active!.questions.map(question => question.topic), ['Bộ nhớ']);
  } finally { app.dom.window.close(); reopened?.dom.window.close(); }
});

test('import flags exact duplicates and requires per-question review before replacing similar items', async () => {
  const app = await openApp();
  try {
    await app.importFixture();
    const original = (await app.stored()).subjects[0].questions[0];
    await app.click('import');
    app.change('#json-input', JSON.stringify([fixture[0], { ...fixture[1], question: 'Một nội dung hoàn toàn khác' }]));
    await app.click('validate-json');
    assert.match(app.w.document.querySelector('#import-preview')!.textContent!, /1 câu trùng/);
    app.change('[data-duplicate-index="0"]', 'skip');
    await app.click('confirm-import');
    assert.equal((await app.stored()).subjects[0].questions.length, 4);

    await app.click('import');
    app.change('#import-mode', 'replace');
    app.change('#json-input', JSON.stringify([{ ...fixture[0], options: ['O(n)', 'O(log n)', 'O(1)'] }]));
    await app.click('validate-json');
    assert.match(app.w.document.querySelector('#duplicate-status')!.textContent!, /1 câu gần giống/);
    assert.ok(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!.disabled);
    app.change('[data-duplicate-index="0"]', 'preserve');
    await app.click('confirm-import');
    await app.click('confirm-replace-import');
    assert.deepEqual((await app.stored()).subjects[0].questions, [original]);
  } finally { app.dom.window.close(); }
});

test('normal UI entry points import JSON, generate dynamic previews, submit and review snapshots', async () => {
  const app = await openApp();
  try {
    await app.importFixture();
    assert.equal(app.w.document.querySelector('.bank-card .question-text')?.textContent, 'Tìm kiếm nhị phân?');
    assert.ok(!app.w.document.querySelector('.bank-list script'));
    assert.ok(!app.w.document.querySelector('.bank-list')!.textContent!.includes('{{'));
    await app.click('navigate', '[data-view="setup"]');
    const startButton = app.w.document.querySelector('[data-action="start"]');
    app.change('[data-setting="duration"]', '0');
    assert.equal(app.w.document.querySelector('[data-action="start"]'), startButton);
    app.change('[data-setting="shuffleOptions"]', false);
    await app.click('start');
    const before = (await app.stored()).active!;
    assert.equal(before.questions.length, 3);
    assert.equal(before.deadline, null);
    assert.equal(app.w.document.querySelector('details.palette-details')!.hasAttribute('open'), true);
    await app.click('answer', `[data-index="${before.questions[0].answer}"]`);
    await app.click('flag');
    await app.click('next');
    await app.click('submit');
    assert.match(app.w.document.querySelector('dialog')!.textContent!, /2 câu chưa trả lời/);
    await app.click('confirm-submit');
    const after = await app.stored();
    assert.equal(after.active, null);
    assert.equal(after.history.length, 1);
    assert.equal(after.history[0].flags[0], true);
    assert.deepEqual(after.history[0].questions, before.questions);
    assert.equal(app.w.document.querySelector('.result-score strong')!.textContent, '3.3');
    await app.click('go-history');
    await app.click('review');
    assert.equal(app.w.document.querySelectorAll('.answer[disabled]').length, before.questions[0].options.length);
  } finally { app.dom.window.close(); }
});

test('practice locks choices, persists progress across reload and submits at deadline', async () => {
  const first = await openApp();
  let second: Awaited<ReturnType<typeof openApp>> | undefined;
  try {
    await first.importFixture();
    await first.click('navigate', '[data-view="setup"]');
    first.change('[data-setting="mode"][value="practice"]', 'practice');
    first.change('[data-setting="duration"]', '1');
    await first.click('start');
    await first.click('answer', '[data-index="0"]');
    const saved = (await first.stored()).active!;
    assert.ok(first.w.document.querySelector('.explanation'));
    assert.equal(first.w.document.querySelectorAll('.answer:not([disabled])').length, 0);
    first.dom.window.close();
    second = await openApp(first.factory, true);
    await second.click('resume');
    assert.equal(second.w.document.querySelector('details.palette-details')!.hasAttribute('open'), false);
    assert.ok(second.w.document.querySelector('.mobile-submit [data-action="submit"]'));
    assert.equal(second.w.document.querySelector('.answer[aria-pressed="true"]')!.getAttribute('data-index'), '0');
    second.w.Date.now = () => saved.deadline! + 1000;
    await second.tick();
    const submitted = await second.stored();
    assert.equal(submitted.active, null);
    assert.equal(submitted.history[0].submittedAt, saved.deadline);
    await second.tick();
    assert.equal((await second.stored()).history.length, 1);
  } finally { first.dom.window.close(); second?.dom.window.close(); }
});

test('invalid JSON blocks import and editing validated content requires revalidation', async () => {
  const app = await openApp();
  try {
    await app.click('go-bank');
    await app.click('choose-subject'); await app.click('create-catalog');
    app.change('#catalog-name', 'Môn kiểm thử'); await app.click('save-catalog-name'); await app.click('close-dialog');
    await app.click('import');
    const textarea = app.w.document.querySelector<HTMLTextAreaElement>('#json-input')!;
    textarea.value = '[{"id":"import-07","topic":"Chủ đề lỗi","question":"Thiếu đáp án"}]';
    await app.click('validate-json');
    const importError = app.w.document.querySelector('#import-preview details');
    assert.match(importError?.textContent ?? '', /Môn kiểm thử.*Chủ đề lỗi.*Câu 1.*import-07.*Thiếu đáp án/);
    assert.ok(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!.disabled);
    textarea.value = JSON.stringify(fixture);
    textarea.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    await app.click('validate-json');
    assert.equal(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!.disabled, false);
    textarea.value = '[]';
    textarea.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    assert.equal(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!.disabled, true);
  } finally { app.dom.window.close(); }
});

for (const storage of ['IndexedDB', 'SQLite'] as const) {
  test(`${storage}: import defaults to append and replacement requires confirmation for only the selected subject`, async () => {
    const db = storage === 'SQLite' ? createRequire(import.meta.url)('../desktop/database.cjs').openDatabase(':memory:') : undefined;
    const app = await openApp(undefined, false, db ? {
      read: async () => db.read(), write: async (revision, state) => db.write(revision, state), openDataFolder: async () => '',
    } : undefined);
    const setJson = (payload: unknown) => {
      const textarea = app.w.document.querySelector<HTMLTextAreaElement>('#json-input')!;
      textarea.value = JSON.stringify(payload);
      textarea.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    };
    try {
      await app.importFixture();
      const targetId = (await app.stored()).subjects[0].id;
      await app.click('import');
      assert.equal(app.w.document.querySelector<HTMLSelectElement>('#import-mode')!.value, 'append');
      assert.ok(!app.w.document.querySelector<HTMLElement>('#import-mode-label')!.hidden);
      setJson([fixture[0]]);
      await app.click('validate-json'); await app.click('confirm-import');
      assert.equal((await app.stored()).subjects[0].questions.length, 4);
      assert.equal(new Set((await app.stored()).subjects[0].questions.map(q => q.id)).size, 4);

      await app.click('navigate', '[data-view="setup"]');
      await app.click('start'); await app.click('submit'); await app.click('confirm-submit');
      await app.click('home'); await app.click('navigate', '[data-view="setup"]');
      await app.click('start'); await app.click('leave-exam');
      await app.click('save-leave');
      await app.click('navigate', '[data-view="bank"]');
      await app.click('choose-subject'); await app.click('create-catalog');
      app.change('#catalog-name', 'Môn khác'); await app.click('save-catalog-name'); await app.click('close-dialog');
      await app.click('import'); setJson([fixture[1]]);
      await app.click('validate-json'); await app.click('confirm-import');
      const before = await app.stored();
      const other = before.subjects.find(s => s.id !== targetId)!;
      assert.ok(before.active); assert.equal(before.history.length, 1);

      await app.click('import');
      app.change('#import-mode', 'replace');
      assert.ok(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!.disabled);
      setJson([fixture[0], { ...fixture[2], question: 'Câu mới <script>bad()</script>' }]);
      await app.click('validate-json');
      app.change('#import-target', targetId);
      assert.match(app.w.document.querySelector('#import-preview')!.textContent!, /Thay 4 câu hỏi/);
      await app.click('confirm-import');
      assert.match(app.w.document.querySelector('#import-confirmation')!.textContent!, /“Môn kiểm thử”/);
      assert.match(app.w.document.querySelector('#import-confirmation')!.textContent!, /4 câu hỏi hiện có.*2 câu hỏi mới/);
      assert.match(app.w.document.querySelector('#import-confirmation')!.textContent!, /không thể hoàn tác/);
      assert.equal(app.w.document.activeElement?.getAttribute('data-action'), 'cancel-replace-import');
      assert.deepEqual(await app.stored(), before);
      await app.click('cancel-replace-import');
      assert.deepEqual(await app.stored(), before);
      assert.equal(app.w.document.querySelector<HTMLSelectElement>('#import-target')!.value, targetId);
      assert.equal(app.w.document.querySelector<HTMLSelectElement>('#import-mode')!.value, 'replace');
      assert.match(app.w.document.querySelector<HTMLTextAreaElement>('#json-input')!.value, /Câu mới/);
      await app.click('confirm-import'); await app.click('confirm-replace-import');
      const after = await app.stored();
      const replaced = after.subjects.find(s => s.id === targetId)!;
      assert.equal(replaced.questions.length, 2);
      assert.equal(replaced.questions[1].question, 'Câu mới <script>bad()</script>');
      assert.deepEqual(replaced.topics?.map(topic => topic.name).sort(), ['Code', 'Thuật toán']);
      assert.ok(replaced.questions.every(q => !before.subjects[0].questions.some(old => old.id === q.id)));
      assert.deepEqual(after.subjects.find(s => s.id === other.id), other);
      assert.deepEqual(after.history, before.history);
      assert.deepEqual(after.active, before.active);
      await app.click('import');
      assert.equal(app.w.document.querySelector<HTMLSelectElement>('#import-mode')!.value, 'append');
      assert.ok(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!.disabled);
    } finally { app.dom.window.close(); db?.close(); }
  });
}

test('replacement refuses to overwrite a bank changed after its confirmation was shown', async () => {
  const db = createRequire(import.meta.url)('../desktop/database.cjs').openDatabase(':memory:');
  const app = await openApp(undefined, false, {
    read: async () => db.read(), write: async (revision, state) => db.write(revision, state), openDataFolder: async () => '',
  });
  try {
    await app.importFixture(); await app.click('import');
    app.change('#import-mode', 'replace');
    app.w.document.querySelector<HTMLTextAreaElement>('#json-input')!.value = JSON.stringify([fixture[0]]);
    await app.click('validate-json'); await app.click('confirm-import');
    const latest = db.read();
    latest.subjects[0].questions[0].question = 'Được sửa từ cửa sổ khác';
    db.write(latest.revision, latest);
    const before = db.read();
    app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-replace-import"]')!.click();
    await until(() => app.w.document.querySelector('#modal-error')!.textContent?.includes('đã thay đổi'), 'Missing concurrent replacement error');
    await until(() => !app.w.document.querySelector('#app[aria-busy]'), 'Replacement error did not settle');
    assert.deepEqual(db.read().subjects, before.subjects);
    await app.click('cancel-replace-import');
    await app.click('confirm-import'); await app.click('confirm-replace-import');
    assert.equal(db.read().subjects[0].questions.length, 1);
  } finally { app.dom.window.close(); db.close(); }
});

test('generation errors locate off-page questions and survive reopening the notification journal', async () => {
  const db = createRequire(import.meta.url)('../desktop/database.cjs').openDatabase(':memory:');
  const legacy = db.read();
  const base = { ...fixture[0], code: '', image: '', imageCaption: '', difficulty: 'medium' };
  const questions = Array.from({ length: 22 }, (_, i) => ({ ...base, id: `q-${i}`, question: `Câu nguồn ${i}` }));
  const broken = { vars: ['x = missing'] };
  Object.assign(questions[0], { dynamic: broken });
  Object.assign(questions[21], { dynamic: broken });
  legacy.subjects = [{ id: 'algorithms', name: 'Cấu trúc dữ liệu', updatedAt: 1, questions }];
  db.write(legacy.revision, legacy);
  const bridge = {
    read: async () => db.read(), write: async (revision: number, state: AppData) => db.write(revision, state), openDataFolder: async () => '',
  };
  const first = await openApp(undefined, false, bridge);
  let second: Awaited<ReturnType<typeof openApp>> | undefined;
  try {
    await first.click('navigate', '[data-view="setup"]');
    first.change('#question-count', '22');
    await first.click('start'); await first.click('start');
    assert.equal(db.read().active, null);
    assert.equal(first.w.document.querySelectorAll('.setup-errors .issue-row').length, 2);
    assert.match(first.w.document.querySelector('.setup-errors')!.textContent!, /Cấu trúc dữ liệu.*Thuật toán.*q-21/);
    await first.click('navigate', '[data-view="bank"]');
    first.change('#difficulty-filter', 'hard');
    await first.click('navigate', '[data-view="setup"]');
    const issues = [...first.w.document.querySelectorAll('.setup-errors .issue-row')];
    const index = issues.findIndex(issue => issue.textContent?.includes('q-21'));
    await first.click('open-issue', `[data-index="${index}"]`);
    assert.equal(first.w.document.querySelector('.bank-card-target')?.id, 'bank-question-q-21');
    assert.match(first.w.document.querySelector('.pagination')?.textContent ?? '', /2 \/ 2/);
    await first.click('navigate', '[data-view="setup"]');
    assert.equal(first.w.document.querySelector<HTMLInputElement>('#question-count')?.value, '22');

    second = await openApp(undefined, false, bridge);
    assert.equal(second.w.document.querySelector('.notification-count')?.textContent, '2');
    await second.click('notifications');
    assert.match(second.w.document.querySelector('dialog')!.textContent!, /2 lần/);
    await second.click('seen-all-notices');
    assert.ok(!second.w.document.querySelector('.notification-count'));
    const remaining = db.read();
    remaining.subjects[0].questions = remaining.subjects[0].questions.filter((q: { id: string }) => q.id !== 'q-21');
    db.write(remaining.revision, remaining);
    const noticeId = db.read().notifications.find((n: { question: { questionId: string } }) => n.question.questionId === 'q-21').id;
    await second.click('quick-issue', `[data-id="${noticeId}"]`);
    assert.match(second.w.document.querySelector('dialog')!.textContent!, /Câu nguồn không còn/);
    await second.click('notifications', ':not(.notification-bell)');
    await second.click('clear-notices'); await second.click('confirm-clear-notices');
    assert.deepEqual(db.read().notifications, []);
  } finally { first.dom.window.close(); second?.dom.window.close(); db.close(); }
});

test('question editor positions math and multiple attachments, then renders the same in an attempt', async () => {
  const app = await openApp();
  try {
    await app.importFixture();
    await app.click('add-question');
    app.change('#question-text', 'Trước [[code2]] giữa [[image1]] sau \\(\\frac{1}{2}\\)');
    app.change('[data-editor-option="0"]', '\\(x^{2}\\)');
    app.change('[data-editor-option="1"]', '3');
    app.change('[data-editor-option="2"]', '4');
    app.change('[data-editor-option="3"]', '5');
    assert.ok(app.w.document.querySelector<HTMLDetailsElement>('[data-attachment="code1"]')?.hidden);
    await app.click('add-attachment', '[data-kind="code"]');
    await app.click('add-attachment', '[data-kind="code"]');
    app.change('#editor-code1', 'unused code');
    app.change('#editor-code2', 'const value = 2;');
    await app.click('remove-attachment', '[data-slot="code1"]');
    await app.click('add-attachment', '[data-kind="image"]');
    app.change('#editor-image1', 'https://example.test/diagram.png');
    app.change('#editor-image1-caption', 'Sơ đồ');
    await app.click('preview-question');
    const preview = app.w.document.querySelector('#editor-preview')!;
    assert.match(preview.textContent!, /Trước.*const value = 2;.*giữa.*Sơ đồ.*sau/s);
    assert.ok(preview.querySelector('mfrac'));
    assert.ok(preview.querySelector('msup'));
    await app.click('save-question');
    const question = (await app.stored()).subjects[0].questions.at(-1)!;
    assert.deepEqual(question.codeBlocks, { code2: 'const value = 2;' });
    assert.deepEqual(question.images, { image1: { src: 'https://example.test/diagram.png', caption: 'Sơ đồ' } });
    await app.click('navigate', '[data-view="setup"]');
    app.change('#question-count', '4');
    app.change('[data-setting="shuffleQuestions"]', false);
    await app.click('start');
    const active = (await app.stored()).active!;
    const index = active.questions.findIndex(item => item.id === question.id);
    await app.click('jump', `[data-index="${index}"]`);
    assert.match(app.w.document.querySelector('.question-text')!.textContent!, /const value = 2;/);
    assert.ok(app.w.document.querySelector('.answer-text math msup'));
    assert.equal(active.questions[index].codeBlocks?.code2, question.codeBlocks?.code2);
  } finally { app.dom.window.close(); }
});

test('practice colors incorrect answers immediately and result offers both destinations', async () => {
  const app = await openApp();
  try {
    await app.importFixture();
    await app.click('navigate', '[data-view="setup"]');
    app.change('[data-setting="mode"][value="practice"]', 'practice');
    await app.click('preset-duration', '[data-minutes="0"]');
    await app.click('start');
    const active = (await app.stored()).active!;
    await app.click('answer', `[data-index="${(active.questions[0].answer + 1) % active.questions[0].options.length}"]`);
    assert.ok(app.w.document.querySelector('.palette-item.current.incorrect'));
    await app.click('next');
    await app.click('answer', `[data-index="${active.questions[1].answer}"]`);
    assert.ok(app.w.document.querySelector('.palette-item.current.correct'));
    await app.click('submit'); await app.click('confirm-submit');
    assert.ok(app.w.document.querySelector('.result-navigation [data-action="home"]'));
    assert.ok(app.w.document.querySelector('.result-navigation [data-action="go-history"]'));
    await app.click('home', '.primary');
    assert.equal(app.w.document.querySelector('nav [aria-current="page"]')?.getAttribute('data-view'), 'dashboard');
  } finally { app.dom.window.close(); }
});

test('duration preferences are stored separately per mode and restored through SQLite', async () => {
  const { openDatabase } = createRequire(import.meta.url)('../desktop/database.cjs');
  const db = openDatabase(':memory:');
  const bridge = { read: async () => db.read(), write: async (r: number, d: AppData) => db.write(r, d), openDataFolder: async () => '' };
  const app = await openApp(undefined, false, bridge);
  let reload: Awaited<ReturnType<typeof openApp>> | undefined;
  try {
    await app.importFixture();
    await app.click('navigate', '[data-view="setup"]');
    await app.click('preset-duration', '[data-minutes="120"]');
    app.change('[data-setting="mode"][value="practice"]', 'practice');
    await app.click('preset-duration', '[data-minutes="0"]');
    reload = await openApp(undefined, false, bridge);
    await reload.click('navigate', '[data-view="setup"]');
    assert.equal(reload.w.document.querySelector<HTMLInputElement>('#duration')!.value, '120');
    reload.change('[data-setting="mode"][value="practice"]', 'practice');
    assert.equal(reload.w.document.querySelector<HTMLInputElement>('#duration')!.value, '0');
    await reload.click('preferences');
    reload.change('#remember-duration', false);
    await until(() => db.read().preferences?.rememberDuration === false, 'Remember setting was not saved');
    assert.equal(db.read().preferences.examDuration, 120);
  } finally { app.dom.window.close(); reload?.dom.window.close(); db.close(); }
});

test('bank editing preserves question IDs, creation dates and completed snapshots', async () => {
  const app = await openApp();
  try {
    await app.importFixture();
    await app.click('navigate', '[data-view="setup"]');
    await app.click('start'); await app.click('submit'); await app.click('confirm-submit');
    const history = (await app.stored()).history;
    const original = (await app.stored()).subjects[0];
    await app.click('home');
    await app.click('navigate', '[data-view="setup"]');
    await app.click('choose-subject');
    const search = app.w.document.querySelector<HTMLInputElement>('#catalog-search')!;
    search.value = 'không tồn tại'; search.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    assert.equal(app.w.document.querySelectorAll('[data-action="pick-subject"]').length, 0);
    search.value = ''; search.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    await app.click('toggle-catalog-filter');
    await app.click('catalog-sort', '[data-order="newest"]');
    await app.click('pick-subject');
    await app.click('navigate', '[data-view="bank"]');
    await app.click('choose-subject');
    await app.click('rename-catalog'); app.change('#catalog-name', 'Môn đã sửa'); await app.click('save-catalog-name'); await app.click('close-dialog');
    await app.click('choose-topics');
    await app.click('rename-catalog', '[data-id="legacy:Thuật toán"]');
    app.change('#catalog-name', 'Tìm kiếm'); await app.click('save-catalog-name'); await app.click('close-dialog');
    const staticId = (await app.stored()).subjects[0].questions[0].id;
    await app.click('edit-question', `[data-id="${staticId}"]`);
    app.change('#question-text', 'Nội dung đã hiệu chỉnh');
    app.change('[data-editor-option="0"]', 'Đáp án đã sửa');
    app.change('#question-explanation', 'Giải thích đã sửa');
    await app.click('save-question');
    const saved = await app.stored();
    assert.equal(saved.subjects[0].name, 'Môn đã sửa');
    assert.equal(saved.subjects[0].createdAt, original.createdAt);
    const question = saved.subjects[0].questions.find(q => q.id === staticId)!;
    assert.equal(question.topic, 'Tìm kiếm');
    assert.equal(question.question, 'Nội dung đã hiệu chỉnh');
    assert.equal(question.options[0], 'Đáp án đã sửa');
    assert.deepEqual(saved.history, history);
  } finally { app.dom.window.close(); }
});

test('concurrent tabs retain both answers and submission creates a single history record', async () => {
  const first = await openApp();
  let second: Awaited<ReturnType<typeof openApp>> | undefined;
  try {
    await first.importFixture();
    await first.click('navigate', '[data-view="setup"]');
    await first.click('start');
    const before = (await first.stored()).active!;
    second = await openApp(first.factory);
    await second.click('resume');
    await second.click('next');
    await Promise.all([
      first.click('answer', `[data-index="${before.questions[0].answer}"]`),
      second.click('answer', `[data-index="${before.questions[1].answer}"]`),
    ]);
    const active = (await first.stored()).active!;
    assert.equal(active.answers[0], before.questions[0].answer);
    assert.equal(active.answers[1], before.questions[1].answer);
    await Promise.all([first.click('submit'), second.click('submit')]);
    await Promise.all([first.click('confirm-submit'), second.click('confirm-submit')]);
    const finished = await first.stored();
    assert.equal(finished.active, null);
    assert.equal(finished.history.length, 1);
    assert.equal(finished.history[0].answers.filter(a => a !== null).length, 2);
  } finally { first.dom.window.close(); second?.dom.window.close(); }
});

test('catalog selection is read-only outside bank and topic checkboxes filter multiple topics', async () => {
  const app = await openApp();
  try {
    assert.equal(app.w.document.querySelector('[data-action="import"]'), null);
    await app.importFixture();
    await app.click('choose-topics'); await app.click('topics-none');
    app.change('[data-topic-select="Thuật toán"]', true);
    app.change('[data-topic-select="Bộ nhớ"]', true);
    await app.click('apply-topics');
    assert.equal(app.w.document.querySelectorAll('.bank-card').length, 2);
    await app.click('navigate', '[data-view="setup"]');
    assert.equal(app.w.document.querySelector('#remember-duration'), null);
    await app.click('choose-subject');
    assert.equal(app.w.document.querySelector('[data-action="create-catalog"]'), null);
    assert.equal(app.w.document.querySelector('[data-action="delete-catalog"]'), null);
    await app.click('close-dialog');
    await app.click('preferences');
    assert.ok(app.w.document.querySelector('#remember-duration'));
    assert.equal(app.w.document.querySelector<HTMLSelectElement>('#theme-select')!.value, 'light');
  } finally { app.dom.window.close(); }
});

test('subject deletion requires both confirmations and exact name, question deletion preference can be restored', async () => {
  const app = await openApp();
  try {
    await app.importFixture();
    await app.click('delete-question');
    app.change('#skip-delete-confirmation', true);
    await app.click('confirm-delete-question');
    assert.equal((await app.stored()).subjects[0].questions.length, 2);
    await app.click('delete-question');
    assert.equal(app.w.document.querySelector('dialog'), null);
    assert.equal((await app.stored()).subjects[0].questions.length, 1);
    await app.click('preferences');
    app.change('#confirm-question-delete', true);
    await until(async () => (await app.stored()).preferences?.confirmQuestionDelete, 'Preference did not save');
    await app.click('close-dialog');
    await app.click('choose-subject'); await app.click('delete-catalog');
    assert.match(app.w.document.querySelector('dialog')!.textContent!, /chủ đề/);
    await app.click('type-delete-subject');
    assert.ok(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-delete-subject"]')!.disabled);
    const input = app.w.document.querySelector<HTMLInputElement>('#delete-subject-name')!;
    input.value = 'Sai tên'; input.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    assert.ok(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-delete-subject"]')!.disabled);
    input.value = 'Môn kiểm thử'; input.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    await app.click('confirm-delete-subject');
    assert.equal((await app.stored()).subjects.length, 0);
  } finally { app.dom.window.close(); }
});

test('empty topics persist, topic merge updates matching questions, history filters modes', async () => {
  const app = await openApp();
  try {
    await app.importFixture();
    await app.click('choose-topics'); await app.click('create-catalog');
    app.change('#catalog-name', 'Chủ đề trống'); await app.click('save-catalog-name');
    assert.match(app.w.document.querySelector('#catalog-results')!.textContent!, /Chủ đề trống/);
    await app.click('rename-catalog', '[data-id="legacy:Thuật toán"]');
    app.change('#catalog-name', 'Bộ nhớ'); await app.click('save-catalog-name'); await app.click('confirm-catalog-name');
    assert.equal((await app.stored()).subjects[0].questions.filter(q => q.topic === 'Bộ nhớ').length, 2);
    await app.click('close-dialog'); await app.click('navigate', '[data-view="setup"]');
    await app.click('start'); await app.click('submit'); await app.click('confirm-submit');
    await app.click('go-history');
    app.change('#history-mode', 'practice');
    assert.equal(app.w.document.querySelectorAll('.history-card').length, 0);
    app.change('#history-mode', 'exam');
    assert.equal(app.w.document.querySelectorAll('.history-card').length, 1);
    await app.click('choose-subject');
    assert.equal(app.w.document.querySelector('[data-action="rename-catalog"]'), null);
  } finally { app.dom.window.close(); }
});

test('subject rename suggests matching names and confirms merging into an existing empty subject', async () => {
  const app = await openApp();
  try {
    await app.importFixture();
    const source = (await app.stored()).subjects[0].id;
    await app.click('choose-subject'); await app.click('create-catalog');
    app.change('#catalog-name', 'CO3005 - Nguyên lý Ngôn ngữ lập trình');
    await app.click('save-catalog-name'); await app.click('close-dialog');
    const target = (await app.stored()).subjects.find(s => s.id !== source)!.id;
    await app.click('choose-subject');
    await app.click('rename-catalog', `[data-id="${source}"]`);
    const input = app.w.document.querySelector<HTMLInputElement>('#catalog-name')!;
    input.value = 'CO3005  '; input.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    assert.match(app.w.document.querySelector('#name-suggestions')!.textContent!, /Nguyên lý/);
    await app.click('suggest-name', `[data-id="${target}"]`);
    await app.click('save-catalog-name');
    assert.match(app.w.document.querySelector('#dialog-title')!.textContent!, /Gộp/);
    await app.click('confirm-catalog-name');
    const result = await app.stored();
    assert.equal(result.subjects.length, 1);
    assert.equal(result.subjects[0].id, target);
    assert.equal(result.subjects[0].questions.length, 3);
  } finally { app.dom.window.close(); }
});

test('multi-file JSON import merges files, reports per-file errors, and supports removing files', async () => {
  const app = await openApp();
  const makeJsonFile = (name: string, payload: unknown) => {
    const content = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return { name, size: Buffer.byteLength(content, 'utf8'), text: async () => content };
  };
  const dropOntoImport = async (files: ReturnType<typeof makeJsonFile>[]) => {
    const form = app.w.document.querySelector('#import-form')!;
    const event = new app.w.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files } });
    form.dispatchEvent(event);
    await new Promise(resolve => setTimeout(resolve, 30));
  };
  try {
    await app.click('go-bank');
    await app.click('choose-subject'); await app.click('create-catalog');
    app.change('#catalog-name', 'Hệ điều hành'); await app.click('save-catalog-name'); await app.click('close-dialog');
    await app.click('import');

    await dropOntoImport([
      makeJsonFile('chu-de-1.json', [fixture[0]]),
      makeJsonFile('chu-de-loi.json', [{ id: 'bad-1', topic: 'Process Management', question: 'Thiếu đáp án' }]),
      makeJsonFile('chu-de-2.json', [fixture[1], fixture[2]]),
    ]);
    assert.equal(app.w.document.querySelectorAll('.import-file-chip').length, 3);

    await app.click('validate-json');
    assert.match(app.w.document.querySelector('#import-preview')!.textContent!, /chu-de-loi\.json.*Process Management.*Câu 1.*bad-1/);
    assert.equal(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!.disabled, true);

    await app.click('remove-import-file', '[data-index="1"]');
    assert.equal(app.w.document.querySelectorAll('.import-file-chip').length, 2);

    await app.click('validate-json');
    assert.match(app.w.document.querySelector('#import-preview')!.textContent!, /3 câu hỏi từ 2 file/);
    assert.equal(app.w.document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!.disabled, false);

    await app.click('confirm-import');
    const saved = await app.stored();
    assert.equal(saved.subjects[0].questions.length, 3);
  } finally { app.dom.window.close(); }
});
