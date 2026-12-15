import test from 'node:test';
import assert from 'node:assert/strict';
import { findBankDuplicates, findDuplicatesForQuestion, findImportDuplicates } from '../src/duplicates.ts';
import { selectQuestions } from '../src/engine.ts';
import type { Question } from '../src/types.ts';

const legacyV1: Question = {
  id: 'q-v1',
  topic: 'Chủ đề 2: Quản lý Process',
  difficulty: 'hard',
  contentVersion: 1,
  question: 'Xét đoạn mã C sử dụng toán tử logic đoản mạch (short-circuit evaluation) kết hợp với fork() dưới đây. Có bao nhiêu lần chữ "BK" được in ra?\n[code1]',
  options: ['8', '5', '3', '4'],
  answer: 3,
  code: 'int main() { if (fork() && fork()) { fork(); } printf("BK\\n"); return 0; }',
  codeBlocks: { code1: 'int main() { if (fork() && fork()) { fork(); } printf("BK\\n"); return 0; }' },
  image: '',
  imageCaption: '',
  explanation: 'Tổng cộng 4 tiến trình in BK.',
};

const richV2: Question = {
  id: 'q-v2',
  topic: 'Chủ đề 2: Quản lý Process',
  difficulty: 'hard',
  contentVersion: 2,
  question: '<p>Xét đoạn mã C sử dụng toán tử logic đoản mạch (short-circuit evaluation) kết hợp với fork() dưới đây. Có bao nhiêu lần chữ "BK" được in ra?</p><pre><code>int main() { if (fork() &amp;&amp; fork()) { fork(); } printf("BK\\n"); return 0; }</code></pre>',
  options: ['<p>3</p>', '<p>4</p>', '<p>5</p>', '<p>8</p>'],
  answer: 1,
  code: '',
  image: '',
  imageCaption: '',
  explanation: '<p>Tổng cộng 4 tiến trình in BK.</p>',
};

const otherQ: Question = {
  id: 'q-other',
  topic: 'Chủ đề 2: Quản lý Process',
  difficulty: 'easy',
  question: 'PCB là viết tắt của cụm từ nào?',
  options: ['Process Control Block', 'Program Counter Base', 'Page Cache Buffer', 'Processor Core Bus'],
  answer: 0,
  code: '',
  image: '',
  imageCaption: '',
  explanation: 'Process Control Block.',
};

test('duplicate detector catches exact v1 vs v2 duplicates with shuffled options', () => {
  const importMatches = findImportDuplicates([richV2], [legacyV1]);
  assert.equal(importMatches.length, 1);
  assert.equal(importMatches[0].kind, 'exact');
  assert.equal(importMatches[0].match.id, 'q-v1');

  const bankPairs = findBankDuplicates([legacyV1, otherQ, richV2]);
  assert.equal(bankPairs.length, 1);
  assert.equal(bankPairs[0].kind, 'exact');
  assert.equal(bankPairs[0].left.id, 'q-v1');
  assert.equal(bankPairs[0].right.id, 'q-v2');

  const forTarget = findDuplicatesForQuestion(richV2, [legacyV1, otherQ, richV2]);
  assert.equal(forTarget.length, 1);
  assert.equal(forTarget[0].right.id, 'q-v1');
});

test('selectQuestions avoids picking both v1 and v2 duplicates into the same exam when unique questions exist', () => {
  const chosen = selectQuestions([legacyV1, richV2, otherQ], [{ topic: '*', difficulty: '*', count: 2 }], false);
  assert.equal(chosen.length, 2);
  const ids = new Set(chosen.map(q => q.id));
  assert.ok(ids.has('q-other'));
  assert.ok(!(ids.has('q-v1') && ids.has('q-v2')));
});
