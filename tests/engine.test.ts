import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttempt, expression, instantiate, normalizeQuestions, selectQuestions, stats, validateBackup } from '../src/engine.ts';
import type { ExamSettings } from '../src/types.ts';

const raw = (id = 'q1', topic = 'A') => ({ id, topic, question: 'Chọn đáp án', options: ['Đúng', 'Sai', 'Khác'], answer: 0 });
const settings: ExamSettings = { count: 2, duration: 45, mode: 'exam', shuffleQuestions: true, shuffleOptions: true, advanced: false, rules: [] };

test('import preserves existing fields, supplies defaults and catches invalid answers', () => {
  const [q] = normalizeQuestions([raw()]);
  assert.equal(q.difficulty, 'medium');
  assert.equal(q.code, '');
  assert.throws(() => normalizeQuestions([{ ...raw(), answer: 3 }]), /Câu 1/);
  assert.throws(() => normalizeQuestions([{ ...raw(), options: ['one'] }]), /2–12/);
  assert.throws(() => normalizeQuestions([raw(), raw()]), /ID/);
  assert.throws(() => normalizeQuestions([{ ...raw(), image: 'javascript:alert(1)' }]), /Ảnh/);
});

test('dynamic values interpolate question, code, choices and explanation consistently', () => {
  const [q] = normalizeQuestions([{ ...raw(), question: '{{n}} × 4?', code: 'let n = {{n}};', options: ['{{ans}}', '{{ans + 4}}'], explanation: '{{n}} * 4 = {{ans}}', dynamic: { vars: ['n = randInt(3, 8)', 'ans = n * 4'] } }]);
  const generated = instantiate(q, () => 0);
  assert.equal(generated.question, '3 × 4?');
  assert.deepEqual(generated.options, ['12', '16']);
  assert.equal(generated.code, 'let n = 3;');
  assert.equal(generated.explanation, '3 * 4 = 12');
  assert.equal(q.question, '{{n}} × 4?');
});

test('safe expression engine supports documented arithmetic, arrays and math', () => {
  assert.equal(expression('Math.floor(7 / 2) + Number("2")', {}), 5);
  assert.equal(expression('randChoice([2, 4, 8])', {}, () => 0.99), 8);
  assert.equal(expression('n > 2 ? n * n : 0', { n: 3 }), 9);
  assert.equal(expression('(10 / 3).toFixed(2)', {}), '3.33');
  assert.equal(expression('2 ** 3', {}), 8);
  assert.equal(expression('values[1]', { values: [4, 8] }), 8);
});

test('imported expressions cannot access globals, constructors or arbitrary methods', () => {
  for (const expr of ['window.alert(1)', 'globalThis', '({}).constructor', 'Math.random()', '[1].constructor', 'Number.constructor("return 1")()', '[1].map(Number)', 'Math["pow"](2,3)']) {
    assert.throws(() => expression(expr, {}), expr);
  }
  assert.throws(() => expression('1 / 0', {}), /hữu hạn/);
  assert.throws(() => expression('randInt(8, 3)', {}), /randInt/);
  assert.throws(() => normalizeQuestions([{ ...raw(), dynamic: { vars: ['n = process.exit()'] } }]), /Câu động/);
});

test('dynamic choices that collide for a generated value fail clearly', () => {
  const [q] = normalizeQuestions([{ ...raw(), options: ['{{n}}', '1'], dynamic: { vars: ['n = randInt(1, 3)'] } }]);
  assert.throws(() => instantiate(q, () => 0), /đáp án trùng/);
});

test('overlapping rules get a complete allocation without duplicate questions', () => {
  const bank = normalizeQuestions([raw('a', 'A'), raw('b', 'B'), raw('c', 'B')]);
  for (let i = 0; i < 30; i++) {
    const picked = selectQuestions(bank, [{ topic: '*', difficulty: '*', count: 2 }, { topic: 'A', difficulty: '*', count: 1 }]);
    assert.equal(picked.length, 3);
    assert.equal(new Set(picked.map(q => q.id)).size, 3);
    assert.equal(picked[2].topic, 'A');
  }
});

test('insufficient overlapping allocations fail instead of silently shortening a test', () => {
  const bank = normalizeQuestions([raw('a', 'A'), raw('b', 'B')]);
  assert.throws(() => selectQuestions(bank, [{ topic: 'A', difficulty: '*', count: 1 }, { topic: 'A', difficulty: '*', count: 1 }]), /Không đủ/);
  assert.throws(() => selectQuestions(bank, [{ topic: '*', difficulty: '*', count: 0 }]), /ít nhất/);
});

test('shuffled choices retain the right answer and immutable snapshots', () => {
  const bank = normalizeQuestions([raw('a'), raw('b')]);
  for (let i = 0; i < 30; i++) {
    const attempt = createAttempt('s', 'Môn học', bank, settings);
    for (const q of attempt.questions) assert.equal(q.options[q.answer], 'Đúng');
    attempt.answers = attempt.questions.map(q => q.answer);
    assert.equal(stats(attempt).score, 10);
    assert.equal(stats(attempt).blank, 0);
    bank[0].question = 'Thay đổi trong ngân hàng';
    assert.notEqual(attempt.questions[0].options, bank[0].options);
    assert.equal(attempt.deadline, attempt.startedAt + 45 * 60000);
  }
});

test('scoring distinguishes wrong answers and unanswered questions', () => {
  const bank = normalizeQuestions([raw('a'), raw('b'), raw('c')]);
  const attempt = createAttempt('s', 'Môn', bank, { ...settings, count: 3, shuffleOptions: false });
  attempt.answers = [0, 1, null];
  const result = stats(attempt);
  assert.deepEqual({ ...result, score: undefined }, { correct: 1, answered: 2, wrong: 1, blank: 1, score: undefined });
  assert.ok(Math.abs(result.score - 10 / 3) < 1e-12);
});

test('backup round trip retains snapshots and validates every saved answer', () => {
  const bank = normalizeQuestions([raw('a'), raw('b')]);
  const a = createAttempt('s', 'Môn', bank, settings);
  a.answers[0] = a.questions[0].answer;
  const backup = { version: 1, revision: 1, subjects: [{ id: 's', name: 'Môn', questions: bank, updatedAt: Date.now() }], history: [], active: a };
  const restored = validateBackup(JSON.parse(JSON.stringify(backup)));
  assert.deepEqual(restored.active?.questions, a.questions);
  assert.deepEqual(restored.active?.answers, a.answers);
  a.answers[0] = 99;
  assert.throws(() => validateBackup(backup), /Đáp án/);
});

test('backup accepts completed dynamic snapshots without evaluating templates again', () => {
  const bank = normalizeQuestions([{ ...raw('a'), question: '{{n}}?', dynamic: { vars: ['n = randInt(1, 9)'] } }]);
  const a = createAttempt('s', 'Môn', bank, { ...settings, count: 1 });
  a.submittedAt = a.startedAt + 1000;
  const restored = validateBackup({ version: 1, subjects: [], history: [a], active: null });
  assert.equal(restored.history[0].questions[0].question, a.questions[0].question);
  assert.equal(stats(restored.history[0]).score, stats(a).score);
});
