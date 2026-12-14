import test from 'node:test';
import assert from 'node:assert/strict';
import { createZip, readZip } from '../src/zip.ts';
import { buildSubjectZipBundle } from '../src/bundle.ts';
import { isMediaUri, localizeImportPayloadImages, readMediaBytes, saveMediaBytes } from '../src/media.ts';
import type { Subject } from '../src/types.ts';

// Minimal valid 1x1 transparent PNG
const samplePng = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

test('createZip and readZip round-trip UTF-8 text and binary images', async () => {
  const archive = createZip([
    { name: 'topics/chu-de-1.json', data: JSON.stringify([{ q: 'Hệ điều hành' }]) },
    { name: 'images/sample.png', data: samplePng },
  ]);
  const files = await readZip(archive);
  assert.equal(files.size, 2);
  assert.equal(new TextDecoder().decode(files.get('topics/chu-de-1.json')!), '[{"q":"Hệ điều hành"}]');
  assert.deepEqual(files.get('images/sample.png'), samplePng);
});

test('buildSubjectZipBundle splits topics into separate JSONs, bundles images, and round-trips on re-import', async () => {
  const storedUri = await saveMediaBytes(samplePng, 'png');
  assert.ok(isMediaUri(storedUri));

  const subject: Subject = {
    id: 'os-1',
    name: 'Hệ điều hành',
    updatedAt: Date.now(),
    questions: [
      {
        id: 'q1',
        topic: 'Process Management',
        difficulty: 'easy',
        question: 'Sơ đồ trạng thái tiến trình?',
        options: ['A', 'B'],
        answer: 0,
        code: '',
        image: storedUri,
        imageCaption: 'Hình 1',
        explanation: 'Giải thích.',
      },
      {
        id: 'q2',
        topic: 'Memory & Paging',
        difficulty: 'medium',
        question: '<p>Xem ảnh <img src="' + storedUri + '" alt="Bảng trang"></p>',
        contentVersion: 2,
        options: ['<p>Đúng</p>', '<p>Sai</p>'],
        answer: 0,
        code: '',
        image: '',
        imageCaption: '',
        explanation: '<p>OK</p>',
      },
    ],
  };

  const bundle = await buildSubjectZipBundle(subject);
  assert.equal(bundle.fileName, 'he-dieu-hanh.zip');
  assert.equal(bundle.topicCount, 2);
  assert.equal(bundle.questionCount, 2);
  assert.equal(bundle.imageCount, 1); // deduplicated!

  const unpacked = await readZip(bundle.zipBytes);
  assert.ok(unpacked.has('manifest.json'));
  assert.ok(unpacked.has('topics/process-management.json'));
  assert.ok(unpacked.has('topics/memory-paging.json'));

  const imageEntries = [...unpacked.keys()].filter(k => k.startsWith('images/'));
  assert.equal(imageEntries.length, 1);
  assert.deepEqual(unpacked.get(imageEntries[0]), samplePng);

  const topic1Raw = JSON.parse(new TextDecoder().decode(unpacked.get('topics/process-management.json')!));
  assert.equal(topic1Raw[0].image, imageEntries[0]);

  const topic2Raw = JSON.parse(new TextDecoder().decode(unpacked.get('topics/memory-paging.json')!));
  assert.ok(topic2Raw[0].question.includes(imageEntries[0]));

  // Re-import from ZIP and verify images localize back to exam-media://<sha256>.png
  const reimported1 = await localizeImportPayloadImages(topic1Raw, {
    zipFiles: unpacked,
    zipJsonDir: 'topics',
  });
  assert.equal(reimported1.importedCount, 1);
  const localizedQ1 = (reimported1.payload as { image: string }[])[0];
  assert.equal(localizedQ1.image, storedUri);

  const readBack = await readMediaBytes(localizedQ1.image);
  assert.deepEqual(readBack, samplePng);
});
