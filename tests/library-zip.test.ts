import test from 'node:test';
import assert from 'node:assert/strict';
import { createZip } from '../src/zip.ts';
import { prepareLibraryImports, type LibraryInputFile } from '../src/libraryZip.ts';

function mockFile(name: string, content: Uint8Array | string, type = ''): LibraryInputFile {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  return {
    name,
    type,
    async arrayBuffer() {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return copy.buffer;
    },
  };
}

test('prepareLibraryImports unpacks ZIP and pairs summaries/*.md with mindmaps/*.json', async () => {
  const zipBytes = createZip([
    {
      name: 'summaries/00-OS-tong-quan-va-huong-dan.md',
      data: '# Tổng quan Operating Systems\n\n## Lộ trình\n- Chương 1: Giới thiệu\n',
    },
    {
      name: 'mindmaps/00-OS-tong-quan-toan-mon.json',
      data: JSON.stringify({
        title: 'Operating Systems Master',
        summary: 'Tổng quan toàn môn.',
        children: [{ title: 'Chương 1', summary: 'Giới thiệu.' }],
      }),
    },
    {
      name: 'summaries/01-introduction-os.md',
      data: '# Chương 1: Giới thiệu Hệ điều hành\n\n## Khái niệm\n- Kernel: Nhân hệ điều hành\n',
    },
    {
      name: 'mindmaps/01-introduction-os.json',
      data: JSON.stringify({
        title: 'Ch. 1: Introduction to OS',
        summary: 'Giới thiệu kiến trúc OS.',
        children: [{ title: 'Dual-Mode', summary: 'User và Kernel mode.' }],
      }),
    },
    {
      name: 'summaries/02-no-json.md',
      data: '# Chương 2: Cấu trúc OS\n\n## System Calls\n- POSIX: Giao diện chuẩn UNIX\n',
    },
    {
      name: 'mindmaps/99-standalone-map.json',
      data: JSON.stringify({
        title: 'Sơ đồ độc lập',
        summary: 'Không có file md đi kèm.',
        children: [{ title: 'Nhánh 1' }],
      }),
    },
    {
      name: '__MACOSX/._01-introduction-os.md',
      data: 'junk',
    },
    {
      name: '.DS_Store',
      data: 'junk',
    },
  ]);

  const batch = await prepareLibraryImports([mockFile('OS-notes.zip', zipBytes, 'application/zip')]);

  assert.equal(batch.zipCount, 1);
  assert.equal(batch.items.length, 4);
  assert.equal(batch.pairedMindMapCount, 2);
  assert.equal(batch.autoMindMapCount, 1);
  assert.equal(batch.standaloneMindMapCount, 1);

  const ch0 = batch.items.find(i => i.fileName === '00-OS-tong-quan-va-huong-dan.md');
  assert.ok(ch0);
  assert.equal(ch0.title, 'Tổng quan Operating Systems');
  assert.equal(ch0.mindmapSource, 'paired-json');
  assert.equal(ch0.mindmap?.title, 'Operating Systems Master');

  const ch1 = batch.items.find(i => i.fileName === '01-introduction-os.md');
  assert.ok(ch1);
  assert.equal(ch1.title, 'Chương 1: Giới thiệu Hệ điều hành');
  assert.equal(ch1.mindmapSource, 'paired-json');
  assert.equal(ch1.pairedJsonName, '01-introduction-os.json');
  assert.equal(ch1.mindmap?.title, 'Ch. 1: Introduction to OS');

  const ch2 = batch.items.find(i => i.fileName === '02-no-json.md');
  assert.ok(ch2);
  assert.equal(ch2.mindmapSource, 'markdown-auto');
  assert.equal(ch2.mindmap?.title, 'Chương 2: Cấu trúc OS');
  assert.ok((ch2.mindmap?.children?.length ?? 0) >= 1);

  const standalone = batch.items.find(i => i.fileName === '99-standalone-map.json');
  assert.ok(standalone);
  assert.equal(standalone.mindmapSource, 'standalone-json');
  assert.equal(standalone.title, 'Sơ đồ độc lập');
  assert.equal(standalone.mindmap?.title, 'Sơ đồ độc lập');
});

test('prepareLibraryImports pairs loose .md and .mindmap.json files and keeps non-mindmap JSON intact', async () => {
  const batch = await prepareLibraryImports([
    mockFile('ch3-processes.md', '# Chương 3: Tiến trình\n\n- PCB: Process Control Block\n', 'text/markdown'),
    mockFile(
      'ch3-processes.mindmap.json',
      JSON.stringify({
        title: 'Processes Mind Map',
        children: [{ title: 'PCB', summary: 'Lưu trạng thái tiến trình.' }],
      }),
      'application/json',
    ),
    mockFile('questions.json', JSON.stringify([{ id: 'q1', question: 'Test?' }]), 'application/json'),
  ]);

  assert.equal(batch.zipCount, 0);
  assert.equal(batch.items.length, 2);
  assert.equal(batch.pairedMindMapCount, 1);

  const proc = batch.items.find(i => i.fileName === 'ch3-processes.md');
  assert.equal(proc?.mindmapSource, 'paired-json');
  assert.equal(proc?.mindmap?.title, 'Processes Mind Map');

  const questions = batch.items.find(i => i.fileName === 'questions.json');
  assert.equal(questions?.mindmapSource, 'none');
  assert.equal(questions?.mindmap, undefined);
});
