import test from 'node:test';
import assert from 'node:assert/strict';
import { createZip } from '../src/zip.ts';
import {
  docxBytesToMarkdownAndHtml,
  extractOutlineFromMarkdown,
  htmlToMarkdown,
  htmlToPlainText,
  markdownToHtml,
  plainTextToHtml,
} from '../src/docFormats.ts';

test('markdownToHtml and htmlToMarkdown preserve headings, formatting, code blocks, lists and tables', () => {
  const md = [
    '# Chương 1: Giới thiệu',
    '',
    '> Ghi chú quan trọng',
    '',
    'Đoạn văn có **in đậm**, *in nghiêng* và `inline code`.',
    '',
    '## Bảng so sánh',
    '',
    '| Thuật toán | Đặc điểm |',
    '| --- | --- |',
    '| FCFS | Đơn giản |',
    '| SJF | Tối ưu WT |',
    '',
    '```c',
    'int x = 1;',
    '```',
    '',
    '- Ý một',
    '- Ý hai',
  ].join('\n');

  const readHtml = markdownToHtml(md, { forEditor: false });
  assert.match(readHtml, /<h1>Chương 1: Giới thiệu<\/h1>/);
  assert.match(readHtml, /<table class="doc-table">/);
  assert.match(readHtml, /<strong>in đậm<\/strong>/);

  const editHtml = markdownToHtml(md, { forEditor: true });
  assert.match(editHtml, /<table><thead><tr><th><p>Thuật toán<\/p><\/th>/);

  const roundTrip = htmlToMarkdown(editHtml);
  assert.match(roundTrip, /# Chương 1: Giới thiệu/);
  assert.match(roundTrip, /\| FCFS \| Đơn giản \|/);
  assert.match(roundTrip, /int x = 1;/);
  assert.match(roundTrip, /- Ý một/);
});

test('plainTextToHtml and htmlToPlainText round-trip line breaks cleanly', () => {
  const txt = 'Dòng 1\nDòng 2\nDòng 3';
  const html = plainTextToHtml(txt);
  assert.equal(htmlToPlainText(html).trim(), txt);
});

test('extractOutlineFromMarkdown extracts H1-H4 and ignores # inside fenced code blocks', () => {
  const md = [
    '# Tiêu đề chính',
    '```python',
    '# comment trong code khong phai heading',
    '```',
    '## Mục 1',
    '### Mục 1.1',
  ].join('\n');
  const outline = extractOutlineFromMarkdown(md);
  assert.equal(outline.length, 3);
  assert.deepEqual(
    outline.map(o => [o.level, o.text]),
    [
      [1, 'Tiêu đề chính'],
      [2, 'Mục 1'],
      [3, 'Mục 1.1'],
    ],
  );
});

test('docxBytesToMarkdownAndHtml unpacks word/document.xml with headings, emphasis, lists and tables', async () => {
  const docxBytes = createZip([
    {
      name: 'word/document.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Hệ điều hành</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Quan trọng</w:t></w:r><w:r><w:t>: cần nhớ</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Mục danh sách</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>Cột A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cột B</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>Giá trị 1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Giá trị 2</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
  </w:body>
</w:document>`,
    },
  ]);

  const { markdown, html } = await docxBytesToMarkdownAndHtml(docxBytes);
  assert.match(markdown, /^# Hệ điều hành/m);
  assert.match(markdown, /\*\*Quan trọng\*\*: cần nhớ/);
  assert.match(markdown, /- Mục danh sách/);
  assert.match(markdown, /\| Cột A \| Cột B \|/);
  assert.match(html, /<h1>Hệ điều hành<\/h1>/);
  assert.match(html, /<table class="doc-table">/);
});
