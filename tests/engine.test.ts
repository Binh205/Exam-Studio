import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttempt, expression, instantiate, normalizeQuestionImport, normalizeQuestions, selectQuestions, stats, validateBackup } from '../src/engine.ts';
import { findBankDuplicates } from '../src/duplicates.ts';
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

test('grouped questions import nested JSON, stay contiguous when shuffled, and survive backup round trip', () => {
  const imported = normalizeQuestionImport({
    questions: [
      {
        type: 'group',
        id: 'grp-1',
        topic: 'Scope',
        title: 'Bài 1',
        passage: 'Cho chương trình A...',
        code: 'int x = 1;',
        questions: [
          { id: 'g1-q1', question: 'Kết quả static?', options: ['1', '2'], answer: 0 },
          { id: 'g1-q2', question: 'Kết quả dynamic?', options: ['1', '2'], answer: 1 },
          { id: 'g1-q3', question: 'Static link trỏ đâu?', options: ['Main', 'Sub'], answer: 0 },
        ],
      },
      { id: 'single-1', topic: 'Lexer', question: 'Lexer làm gì?', options: ['Tokenize', 'Optimize'], answer: 0 },
      { id: 'single-2', topic: 'GC', question: 'GC là gì?', options: ['Thu gom rác', 'Biên dịch'], answer: 0 },
    ],
  });
  assert.equal(imported.length, 5);
  assert.equal(imported[0].group?.id, 'grp-1');
  assert.equal(imported[2].group?.order, 2);
  assert.equal(imported[3].group, undefined);

  for (let trial = 0; trial < 20; trial++) {
    const attempt = createAttempt('s', 'PPL', imported, { ...settings, count: 5, shuffleQuestions: true, shuffleOptions: false });
    const grpIndices = attempt.questions.flatMap((q, i) => q.group?.id === 'grp-1' ? [i] : []);
    assert.equal(grpIndices.length, 3);
    assert.deepEqual(grpIndices, [grpIndices[0], grpIndices[0] + 1, grpIndices[0] + 2]);
    assert.deepEqual(grpIndices.map(i => attempt.questions[i].id), ['g1-q1', 'g1-q2', 'g1-q3']);
  }

  const attempt = createAttempt('s', 'PPL', imported, { ...settings, count: 5 });
  const restored = validateBackup({
    version: 1, revision: 1,
    subjects: [{ id: 's', name: 'PPL', questions: imported, updatedAt: Date.now() }],
    history: [], active: attempt,
  });
  assert.equal(restored.subjects[0].questions[0].group?.passage, 'Cho chương trình A...');
  assert.equal(restored.active?.questions.filter(q => q.group?.id === 'grp-1').length, 3);
});

test('duplicate detection distinguishes identical sub-questions under different group passages', () => {
  const qs = normalizeQuestionImport([
    {
      type: 'group', id: 'g-a', topic: 'PPL', passage: 'Cho chương trình Pascal với thủ tục lồng nhau và phạm vi tĩnh', code: 'program Main; var x: integer; end.',
      questions: [{ id: 'a1', question: 'Kết quả in ra là gì?', options: ['1', '2'], answer: 0 }],
    },
    {
      type: 'group', id: 'g-b', topic: 'PPL', passage: 'Xét hàm bậc cao Python tạo closure và áp dụng map filter', code: 'def make_multiplier(k): return lambda x: x * k',
      questions: [{ id: 'b1', question: 'Kết quả in ra là gì?', options: ['1', '2'], answer: 0 }],
    },
  ]);
  assert.equal(findBankDuplicates(qs).length, 0);
});
