import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createZip, type ZipEntryInput } from '../src/zip.ts';
import {
  buildAiErrorRepairPrompt,
  buildStudyPackAiPrompt,
  buildStudyPackTemplateZip,
  buildStudyPackZip,
  extractChapterCode,
  inspectStudyPackJson,
  inspectStudyPackZip,
  STUDY_PACK_FORMAT,
  STUDY_PACK_VERSION,
} from '../src/studyPack.ts';
import type { ExamPreset, ExamSet, Subject } from '../src/types.ts';
import type { LibraryDocument } from '../src/library.ts';

test('Template ZIP passes Strict Validation with zero errors and zero warnings', async () => {
  const tpl = buildStudyPackTemplateZip();
  const report = await inspectStudyPackZip(tpl.zipBytes, tpl.fileName);

  assert.equal(report.valid, true);
  assert.equal(report.mode, 'study-pack-v1');
  assert.equal(report.errors.length, 0);
  assert.equal(report.warnings.length, 0);
  assert.equal(report.stats.bankCount, 2);
  assert.equal(report.stats.examSetCount, 1);
  assert.equal(report.stats.presetCount, 1);
  assert.equal(report.stats.docCount, 1);
  assert.equal(report.stats.mindmapCount, 1);
  assert.equal(report.documents[0].mindmapSource, 'manifest');
  assert.deepEqual(report.documents[0].topics, ['Chương 1: Tổng quan Quản lý Dự án Phần mềm']);
});

test('Strict Validator blocks invalid pack and builds AI repair prompt with fix suggestions', async () => {
  const badManifest = {
    format: STUDY_PACK_FORMAT,
    version: STUDY_PACK_VERSION,
    subject: { name: 'Test Subject' },
    topics: [{ id: 't1', name: 'Topic 1' }],
    bank: [
      { file: 'bank/q1.json', topicId: 't1' },
      { file: 'bank/missing.json', topicId: 't_unknown' },
    ],
    documents: [
      { file: 'docs/d1.md', topicIds: ['t1'], mindmap: 'mindmaps/bad.json' },
    ],
  };

  const badQuestions = [
    {
      topic: 'Topic 1',
      difficulty: 'easy',
      question: 'Câu hỏi có đáp án sai chỉ số và ảnh bị thiếu',
      options: ['A', 'B', 'C', 'D'],
      answer: 4, // out of range!
      image: 'images/not-found.png',
    },
    {
      topic: 'Topic 1',
      difficulty: 'medium',
      question: 'Câu hỏi thiếu ảnh trong ZIP',
      options: ['A', 'B'],
      answer: 0,
      image: 'images/missing-pic.png',
    },
  ];

  const zipBytes = createZip([
    { name: 'manifest.json', data: JSON.stringify(badManifest) },
    { name: 'bank/q1.json', data: JSON.stringify(badQuestions) },
    { name: 'docs/d1.md', data: '# Hello\nContent' },
    { name: 'mindmaps/bad.json', data: '{ "title": "", "children": "not-an-array" }' },
  ]);

  const report = await inspectStudyPackZip(zipBytes, 'broken-pack.zip');
  assert.equal(report.valid, false);
  const codes = new Set(report.errors.map(e => e.code));
  assert.ok(codes.has('QUESTION_SCHEMA_ERROR'), 'should catch out-of-range answer');
  assert.ok(codes.has('MISSING_IMAGE_ASSET'), 'should catch missing image file');
  assert.ok(codes.has('MISSING_ZIP_ENTRY'), 'should catch missing bank/missing.json');
  assert.ok(codes.has('UNKNOWN_TOPIC_ID'), 'should catch unknown topicId');
  assert.ok(codes.has('MINDMAP_INVALID'), 'should catch invalid mindmap JSON');

  const aiPrompt = buildAiErrorRepairPrompt(report);
  assert.match(aiPrompt, /QUESTION_SCHEMA_ERROR/);
  assert.match(aiPrompt, /MISSING_IMAGE_ASSET/);
  assert.match(aiPrompt, /Đề xuất sửa/);
  assert.match(aiPrompt, /0-based/);
});

test('extractChapterCode matches both 01-intro and Chương-01--... styles', () => {
  assert.equal(extractChapterCode('01-introduction'), '1');
  assert.equal(extractChapterCode('Chương-01--Giới-thiệu-về-QLDAPM--mindmap'), '1');
  assert.equal(extractChapterCode('Chương-13--Chất-lượng--mindmap'), '13');
  assert.equal(extractChapterCode('13-software-quality'), '13');
  assert.equal(extractChapterCode('Ch05_Effort'), '5');
});

test('Legacy Auto-Adapter correctly parses CO3011-style pack (backup + chapters + Chương-XX mindmaps)', async () => {
  const zipBytes = createZip([
    {
      name: 'Pack/co3011-backup.json',
      data: JSON.stringify({
          version: 1,
          revision: 1,
          subjects: [{
            id: 's1',
            name: 'CO3011 - QLDAPM',
            topics: [{ id: 't1', name: 'Chủ đề 1: Tổng quan', createdAt: 1 }],
            questions: [{
              id: 'q1', topic: 'Chủ đề 1: Tổng quan', difficulty: 'easy',
              question: 'Test?', options: ['A', 'B'], answer: 0, explanation: 'Because A',
            }],
          }],
        }),
      },
      { name: 'Pack/chapters/01-intro.md', data: '# Chương 1\n> Môn: CO3011 | Chủ đề: Chủ đề 1: Tổng quan\nNội dung.' },
      { name: 'Pack/mindmaps/Chương-01--Tổng-quan--mindmap.json', data: JSON.stringify({ title: 'Chương 1', children: [{ title: 'Ý 1' }] }) },
    ]);
    const report = await inspectStudyPackZip(zipBytes, 'Pack.zip');
    assert.equal(report.valid, true);
    assert.equal(report.stats.bankCount, 1);
    assert.equal(report.stats.docCount, 1);
    assert.equal(report.documents[0].mindmapSource, 'paired-json');
    assert.deepEqual(report.documents[0].topics, ['Chủ đề 1: Tổng quan']);
});

test('Selective Study Pack Export round-trips cleanly (All, Bank-only, Mindmap-only)', async () => {
  const subject: Subject = {
    id: 'sub-1',
    name: 'Hệ điều hành (CO2017)',
    updatedAt: 1000,
    topics: [{ id: 'top-1', name: 'Tiến trình & Luồng', createdAt: 1000 }],
    questions: [
      {
        id: 'q-1', topic: 'Tiến trình & Luồng', difficulty: 'medium',
        question: 'PCB là viết tắt của gì?', options: ['Process Control Block', 'Program Counter Buffer'],
        answer: 0, code: '', image: '', imageCaption: '', explanation: 'PCB = Process Control Block',
      },
    ],
  };

  const examSets: ExamSet[] = [{
    id: 'es-1', subjectId: 'sub-1', name: 'Đề giữa kỳ OS', duration: 60, createdAt: 1000,
    questions: [structuredClone(subject.questions[0])],
  }];

  const examPresets: ExamPreset[] = [{
    id: 'pr-1', subjectId: 'sub-1', name: 'Ôn nhanh OS',
    settings: { count: 10, duration: 20, mode: 'practice', shuffleQuestions: true, shuffleOptions: true, advanced: false, rules: [{ topic: '*', difficulty: '*', count: 10 }] },
  }];

  const docBytes = new TextEncoder().encode('# Chương 1: Tiến trình\nNội dung tóm tắt.');
  const docs: Array<{ doc: LibraryDocument; bytes?: Uint8Array }> = [{
    doc: {
      id: 'd-1', assetId: 'a-1', subjectId: 'sub-1', title: 'Chương 1: Tiến trình',
      fileName: '01-process.md', ext: 'md', mime: 'text/markdown', kind: 'text',
      size: docBytes.byteLength, sha256: 'abc', topics: ['Tiến trình & Luồng'], note: '',
      storageMode: 'managed', createdAt: 1000, updatedAt: 1000,
      mindmap: { title: 'Tiến trình', children: [{ title: 'PCB' }] },
    },
    bytes: docBytes,
  }];

  // 1. Full export
  const full = await buildStudyPackZip({
    subject, examSets, examPresets, documents: docs,
    selection: { bank: true, exams: true, presets: true, documents: true, mindmaps: true },
  });
  const fullInspected = await inspectStudyPackZip(full.zipBytes, full.fileName);
  assert.equal(fullInspected.valid, true);
  assert.equal(fullInspected.stats.bankCount, 1);
  assert.equal(fullInspected.stats.examSetCount, 1);
  assert.equal(fullInspected.stats.presetCount, 1);
  assert.equal(fullInspected.stats.docCount, 1);
  assert.equal(fullInspected.stats.mindmapCount, 1);

  // 2. Mindmaps-only export
  const mmOnly = await buildStudyPackZip({
    subject, examSets, examPresets, documents: docs,
    selection: { bank: false, exams: false, presets: false, documents: false, mindmaps: true },
  });
  const mmInspected = await inspectStudyPackZip(mmOnly.zipBytes, mmOnly.fileName);
  assert.equal(mmInspected.valid, true);
  assert.equal(mmInspected.stats.bankCount, 0);
  assert.equal(mmInspected.stats.examSetCount, 0);
  assert.equal(mmInspected.stats.docCount, 1);
  assert.equal(mmInspected.stats.mindmapCount, 1);
  assert.equal(mmInspected.documents[0].mindmapSource, 'standalone-json');

  // 3. AI Prompt builder sanity check
  const prompt = buildStudyPackAiPrompt({ scope: 'full', subjectName: subject.name, topics: ['Tiến trình & Luồng'] });
  assert.match(prompt, /exam-studio-study-pack/);
  assert.match(prompt, /Hệ điều hành/);
  assert.match(prompt, /Tiến trình & Luồng/);
});

test('inspectStudyPackJson validates standalone .json files and sets hasExplicitSubject accurately', () => {
  const enc = new TextEncoder();
  const rawArray = enc.encode(JSON.stringify([
    { topic: 'Ch 1', difficulty: 'easy', question: 'Q1?', options: ['A', 'B'], answer: 0 },
  ]));
  const arrReport = inspectStudyPackJson(rawArray, 'q1.json');
  assert.equal(arrReport.valid, true);
  assert.equal(arrReport.mode, 'json-single');
  assert.equal(arrReport.hasExplicitSubject, false);
  assert.equal(arrReport.stats.bankCount, 1);

  const backupJson = enc.encode(JSON.stringify({
    version: 1,
    subjects: [{
      id: 's1', name: 'CO3011 - QLDAPM',
      questions: [{ id: 'q1', topic: 'T1', difficulty: 'medium', question: 'Q?', options: ['A', 'B'], answer: 1 }],
    }],
  }));
  const backupReport = inspectStudyPackJson(backupJson, 'co3011-backup.json');
  assert.equal(backupReport.valid, true);
  assert.equal(backupReport.hasExplicitSubject, true);
  assert.equal(backupReport.subjectName, 'CO3011 - QLDAPM');
  assert.equal(backupReport.stats.bankCount, 1);
});

test('Granular export filters export only selected topics and documents', async () => {
  const subject: Subject = {
    id: 'sub-2',
    name: 'Môn Test',
    updatedAt: 1000,
    questions: [
      { id: 'q1', topic: 'Chủ đề A', difficulty: 'easy', question: 'A?', options: ['1', '2'], answer: 0, code: '', image: '', imageCaption: '', explanation: '' },
      { id: 'q2', topic: 'Chủ đề B', difficulty: 'easy', question: 'B?', options: ['1', '2'], answer: 1, code: '', image: '', imageCaption: '', explanation: '' },
    ],
  };
  const b1 = new TextEncoder().encode('# Doc 1');
  const b2 = new TextEncoder().encode('# Doc 2');
  const docs: Array<{ doc: LibraryDocument; bytes?: Uint8Array }> = [
    {
      doc: { id: 'doc-1', assetId: 'a1', subjectId: 'sub-2', title: 'Doc 1', fileName: 'd1.md', ext: 'md', mime: 'text/markdown', kind: 'text', size: b1.byteLength, sha256: '1', topics: ['Chủ đề A'], note: '', storageMode: 'managed', createdAt: 1, updatedAt: 1 },
      bytes: b1,
    },
    {
      doc: { id: 'doc-2', assetId: 'a2', subjectId: 'sub-2', title: 'Doc 2', fileName: 'd2.md', ext: 'md', mime: 'text/markdown', kind: 'text', size: b2.byteLength, sha256: '2', topics: ['Chủ đề B'], note: '', storageMode: 'managed', createdAt: 2, updatedAt: 2 },
      bytes: b2,
    },
  ];

  const partial = await buildStudyPackZip({
    subject, examSets: [], examPresets: [], documents: docs,
    selection: {
      bank: true, exams: false, presets: false, documents: true, mindmaps: false,
      bankTopics: ['Chủ đề A'],
      documentIds: ['doc-2'],
    },
  });
  const inspected = await inspectStudyPackZip(partial.zipBytes, partial.fileName);
  assert.equal(inspected.valid, true);
  assert.equal(inspected.stats.bankCount, 1);
  assert.equal(inspected.bankQuestions[0].topic, 'Chủ đề A');
  assert.equal(inspected.stats.docCount, 1);
  assert.equal(inspected.documents[0].title, 'Doc 2');
});
