import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { isRichHtmlEmpty, legacyQuestionToEditorFields, plainTextFromHtml, safeImageSource } from '../src/content.ts';
import { allFontOptions, BUILTIN_FONTS, resolveFontCss, sanitizeFontName, validateCustomFont } from '../src/fonts.ts';
import { addLibraryFile, buildAiPromptFromDocuments, classifyDocument, deleteLibraryDocumentsForever, formatFileSize, getDocumentBlob, listLibraryDocuments, restoreLibraryDocuments, trashLibraryDocuments } from '../src/library.ts';
import { buildMindMapAiPrompt, countMindMapNodes, markdownToMindMap, parseMindMapJson } from '../src/mindmap.ts';
import { normalizeQuestions, validateBackup } from '../src/engine.ts';
import type { AppData, CustomFont, Question } from '../src/types.ts';

test('contentVersion 2 accepts rich HTML questions with formatting, code, images and math', () => {
  const [q] = normalizeQuestions([{
    id: 'rich-1',
    topic: 'Lập trình',
    difficulty: 'medium',
    contentVersion: 2,
    question: '<p>Cho đoạn <span style="color:#dc2626"><strong>code</strong></span> sau:</p><pre><code>int x = 5;</code></pre><p>Giá trị của \\(x^{2}\\) là?</p>',
    options: [
      '<p><mark style="background-color:#fef08a">25</mark></p>',
      '<p><code>10</code></p>',
      '<p>5<sub>2</sub></p>',
      '<p>Không xác định</p>',
    ],
    answer: 0,
    explanation: '<p>Vì <b>5 × 5 = 25</b>.</p>',
  }]);
  assert.equal(q.contentVersion, 2);
  assert.match(q.question, /int x = 5;/);
  assert.equal(q.options.length, 4);
});

test('contentVersion 2 rejects empty rich HTML question or empty options', () => {
  assert.throws(() => normalizeQuestions([{
    id: 'empty-q',
    topic: 'Test',
    contentVersion: 2,
    question: '<p>   </p>',
    options: ['<p>A</p>', '<p>B</p>'],
    answer: 0,
  }]), /Nội dung câu hỏi/);

  assert.throws(() => normalizeQuestions([{
    id: 'empty-opt',
    topic: 'Test',
    contentVersion: 2,
    question: '<p>Câu hỏi hợp lệ</p>',
    options: ['<p>A</p>', '<p></p>'],
    answer: 0,
  }]), /đáp án/);
});

test('rich HTML helpers extract plain text, detect emptiness, and validate image sources', () => {
  assert.equal(plainTextFromHtml('<p>Xin <b>chào</b> &amp; <code>x &lt; 5</code></p>'), 'Xin chào & x < 5');
  assert.equal(isRichHtmlEmpty('<p></p>'), true);
  assert.equal(isRichHtmlEmpty('<p>   <br> </p>'), true);
  assert.equal(isRichHtmlEmpty('<p><img src="https://example.com/a.png"></p>'), false);
  assert.equal(safeImageSource('https://example.com/pic.png'), true);
  assert.equal(safeImageSource('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(safeImageSource('javascript:alert(1)'), false);
});

test('legacyQuestionToEditorFields converts plain text and legacy code/image slots into editor HTML', () => {
  const legacy: Question = {
    id: 'leg-1',
    topic: 'C++',
    difficulty: 'easy',
    contentVersion: 1,
    question: 'Đoạn mã sau in gì?\n[[code1]]',
    options: ['x < 5', 'x >= 5'],
    answer: 0,
    code: '',
    codeBlocks: { code1: 'int x = 3;\ncout << x;' },
    image: '',
    imageCaption: '',
    images: { image1: { src: 'https://example.com/fig.png', caption: 'Minh họa' } },
    explanation: 'Giá trị x = 3.',
  };
  const converted = legacyQuestionToEditorFields(legacy);
  assert.match(converted.question, /<pre><code>int x = 3;\ncout &lt;&lt; x;<\/code><\/pre>/);
  assert.match(converted.question, /<img src="https:\/\/example\.com\/fig\.png" alt="Minh họa">/);
  assert.equal(converted.options[0], '<p>x &lt; 5</p>');
  assert.equal(converted.explanation, '<p>Giá trị x = 3.</p>');
});

test('font utilities manage built-in fonts, custom fonts, sanitization and CSS resolution', () => {
  const custom: CustomFont[] = [
    { id: 'f1', name: 'Be Vietnam Pro', family: 'Be Vietnam Pro', source: 'system' },
    { id: 'f2', name: 'MyFont', family: 'MyFont', source: 'file', dataUrl: 'data:font/woff2;base64,d09GMg==' },
  ];
  const list = allFontOptions(custom);
  assert.equal(list.length, BUILTIN_FONTS.length + 2);
  assert.equal(resolveFontCss('Be Vietnam Pro', custom), "'Be Vietnam Pro', Inter, system-ui, sans-serif");
  assert.equal(resolveFontCss('Arial', custom), 'Arial, Helvetica, sans-serif');
  assert.equal(sanitizeFontName('  "Be Vietnam; Pro"<script>  '), 'Be Vietnam Proscript');

  assert.equal(validateCustomFont(custom[0]), true);
  assert.equal(validateCustomFont(custom[1]), true);
  assert.equal(validateCustomFont({ id: 'bad', name: 'Bad', family: 'Bad', source: 'file', dataUrl: 'javascript:alert(1)' }), false);
  assert.equal(validateCustomFont({ id: 'bad2', name: '', family: 'X', source: 'system' }), false);
});

test('backup validation preserves font preferences and contentVersion 2 questions across round trip', () => {
  const backup: AppData = {
    version: 1,
    revision: 3,
    preferences: {
      rememberDuration: true,
      examDuration: 45,
      practiceDuration: 30,
      theme: 'dark',
      fontFamily: 'Be Vietnam Pro',
      customFonts: [
        { id: 'f-sys', name: 'Be Vietnam Pro', family: 'Be Vietnam Pro', source: 'system' },
        { id: 'f-file', name: 'CustomWoff', family: 'CustomWoff', source: 'file', dataUrl: 'data:font/woff2;base64,d09GMg==' },
      ],
    },
    subjects: [{
      id: 'sub-1',
      name: 'Kiểm thử local',
      updatedAt: Date.now(),
      questions: normalizeQuestions([{
        id: 'q-rich',
        topic: 'Rich Text',
        contentVersion: 2,
        question: '<p><strong>Đậm</strong> và <em>nghiêng</em></p>',
        options: ['<p>Đúng</p>', '<p>Sai</p>'],
        answer: 0,
        explanation: '<p>Giải thích</p>',
      }]),
    }],
    history: [],
    active: null,
  };

  const validated = validateBackup(structuredClone(backup));
  assert.equal(validated.preferences?.fontFamily, 'Be Vietnam Pro');
  assert.equal(validated.preferences?.customFonts?.length, 2);
  assert.equal(validated.subjects[0].questions[0].contentVersion, 2);

  assert.throws(() => validateBackup({
    ...structuredClone(backup),
    preferences: { ...backup.preferences!, customFonts: [{ id: 'x', name: 'Bad', family: 'Bad', source: 'file', dataUrl: 'https://evil.com/x.woff2' }] },
  }), /phông chữ tùy chỉnh/);
});

test('document library classifies files, deduplicates by SHA-256, trashes/restores, and builds AI prompt', async () => {
  assert.deepEqual(classifyDocument('slide.PDF', 'application/pdf'), { ext: 'pdf', kind: 'pdf' });
  assert.deepEqual(classifyDocument('notes.md', 'text/markdown'), { ext: 'md', kind: 'text' });
  assert.deepEqual(classifyDocument('diagram.webp', 'image/webp'), { ext: 'webp', kind: 'image' });
  assert.deepEqual(classifyDocument('report.docx', ''), { ext: 'docx', kind: 'office' });
  assert.equal(formatFileSize(1536), '1.5 KB');

  const blob = new Blob(['# Chương 1\nNội dung ôn tập'], { type: 'text/markdown' });
  const first = await addLibraryFile({ subjectId: 'sub-lib', file: blob, fileName: 'chuong-1.md', topics: ['Chương 1'], note: 'Ghi chú' });
  assert.equal(first.duplicate, false);
  assert.ok(await getDocumentBlob(first.doc.assetId));

  // Adding identical file in same subject deduplicates and merges topics
  const second = await addLibraryFile({ subjectId: 'sub-lib', file: blob, fileName: 'chuong-1-copy.md', topics: ['Chương 2'] });
  assert.equal(second.duplicate, true);
  assert.deepEqual(second.doc.topics.sort(), ['Chương 1', 'Chương 2']);

  const prompt = buildAiPromptFromDocuments({ subjectName: 'C++', docs: [second.doc], count: 5, difficulty: 'Trung bình' });
  assert.match(prompt, /Môn học: C\+\+/);
  assert.match(prompt, /Chương 1, Chương 2/);
  assert.match(prompt, /chuong-1\.md/);

  await trashLibraryDocuments([first.doc.id], 'C++');
  assert.ok((await listLibraryDocuments()).find(d => d.id === first.doc.id)?.trashedAt);

  await restoreLibraryDocuments([first.doc.id]);
  assert.equal((await listLibraryDocuments()).find(d => d.id === first.doc.id)?.trashedAt, undefined);

  await deleteLibraryDocumentsForever([first.doc.id]);
  assert.equal((await listLibraryDocuments()).find(d => d.id === first.doc.id), undefined);
  assert.equal(await getDocumentBlob(first.doc.assetId), undefined);
});

test('mindmap parses JSON, converts Markdown headings/bullets, and builds AI prompt', () => {
  const parsed = parseMindMapJson('```json\n{"title":"Root","summary":"Intro","children":[{"title":"Branch A","children":[{"title":"Leaf 1"}]}]}\n```');
  assert.equal(parsed.title, 'Root');
  assert.equal(countMindMapNodes(parsed), 3);
  assert.throws(() => parseMindMapJson('{"title":""}'), /title/);

  const fromMd = markdownToMindMap('Fallback', '# C++\n## Con trỏ\n- Toán tử &: Lấy địa chỉ\n- Toán tử *: Đọc giá trị');
  assert.equal(fromMd.title, 'C++');
  assert.equal(fromMd.children?.[0].title, 'Con trỏ');
  assert.equal(fromMd.children?.[0].children?.[0].title, 'Toán tử &');
  assert.equal(fromMd.children?.[0].children?.[0].summary, 'Lấy địa chỉ');

  const prompt = buildMindMapAiPrompt('C++', 'Con trỏ', 'cpp.pdf');
  assert.match(prompt, /Con trỏ/);
  assert.match(prompt, /cpp\.pdf/);
});
