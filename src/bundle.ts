import type { Question, Subject } from './types';
import { createZip, type ZipEntryInput } from './zip.ts';
import {
  decodeDataImage,
  importImageSource,
  isMediaUri,
  mediaFilename,
  readMediaBytes,
  saveMediaBytes,
} from './media.ts';

const HTTP_RE = /^https?:\/\//i;
const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,/i;

export function slugifyFileName(raw: string, fallback = 'de-thi'): string {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return normalized || fallback;
}

function extractHtmlImgSrcs(html: string): string[] {
  const srcs: string[] = [];
  const re = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const val = (match[1] ?? match[2] ?? '').trim();
    if (val) srcs.push(val);
  }
  return srcs;
}

function replaceHtmlImgSrcs(html: string, map: Map<string, string>): string {
  return html.replace(/(<img\b[^>]*\bsrc\s*=\s*)(?:"([^"]+)"|'([^']+)')/gi, (full, prefix: string, dq?: string, sq?: string) => {
    const quote = dq !== undefined ? '"' : "'";
    const raw = (dq ?? sq ?? '').trim();
    const replaced = map.get(raw);
    return replaced ? `${prefix}${quote}${replaced}${quote}` : full;
  });
}

export interface SubjectZipBundle {
  zipBytes: Uint8Array;
  fileName: string;
  topicCount: number;
  questionCount: number;
  imageCount: number;
}

export async function buildSubjectZipBundle(subject: Subject): Promise<SubjectZipBundle> {
  const zipImages = new Map<string, Uint8Array>();
  const resolvedSrc = new Map<string, string>();

  const bundleImage = async (raw: string): Promise<string> => {
    const trimmed = raw.trim();
    if (!trimmed) return trimmed;
    const hit = resolvedSrc.get(trimmed);
    if (hit !== undefined) return hit;

    let mediaUri: string | null = null;
    if (isMediaUri(trimmed)) {
      mediaUri = trimmed;
    } else if (DATA_IMAGE_RE.test(trimmed)) {
      const decoded = decodeDataImage(trimmed);
      if (decoded) {
        try {
          mediaUri = await saveMediaBytes(decoded.bytes, decoded.ext);
        } catch {
          mediaUri = null;
        }
      }
    } else if (HTTP_RE.test(trimmed)) {
      try {
        const imported = await importImageSource(trimmed);
        if (isMediaUri(imported)) mediaUri = imported;
      } catch {
        mediaUri = null;
      }
    }

    if (mediaUri) {
      const filename = mediaFilename(mediaUri);
      if (filename) {
        const bytes = await readMediaBytes(mediaUri);
        if (bytes) {
          const relPath = `images/${filename}`;
          zipImages.set(relPath, bytes);
          resolvedSrc.set(trimmed, relPath);
          return relPath;
        }
      }
    }

    resolvedSrc.set(trimmed, trimmed);
    return trimmed;
  };

  const rewriteHtml = async (html: string): Promise<string> => {
    if (!html || !html.includes('<img')) return html;
    const srcs = extractHtmlImgSrcs(html);
    if (!srcs.length) return html;
    const map = new Map<string, string>();
    for (const src of srcs) map.set(src, await bundleImage(src));
    return replaceHtmlImgSrcs(html, map);
  };

  const byTopic = new Map<string, Omit<Question, 'storageKey'>[]>();
  for (const question of subject.questions) {
    const { storageKey: _storageKey, ...rest } = structuredClone(question);
    if (rest.image) rest.image = await bundleImage(rest.image);
    if (rest.images) {
      for (const slot of ['image1', 'image2'] as const) {
        const img = rest.images[slot];
        if (img?.src) img.src = await bundleImage(img.src);
      }
    }
    rest.question = await rewriteHtml(rest.question);
    rest.explanation = await rewriteHtml(rest.explanation);
    rest.options = await Promise.all(rest.options.map(opt => rewriteHtml(opt)));

    const topicName = (rest.topic || 'Chủ đề chung').trim() || 'Chủ đề chung';
    const list = byTopic.get(topicName) ?? [];
    list.push(rest);
    byTopic.set(topicName, list);
  }

  const entries: ZipEntryInput[] = [];
  const usedSlugs = new Set<string>();
  const topicFiles: { topic: string; file: string; count: number }[] = [];

  for (const [topicName, questions] of byTopic.entries()) {
    const baseSlug = slugifyFileName(topicName, 'chu-de');
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }
    usedSlugs.add(slug);
    const file = `topics/${slug}.json`;
    topicFiles.push({ topic: topicName, file, count: questions.length });
    entries.push({ name: file, data: JSON.stringify(questions, null, 2) });
  }

  for (const [relPath, bytes] of zipImages.entries()) {
    entries.push({ name: relPath, data: bytes });
  }

  entries.unshift({
    name: 'manifest.json',
    data: JSON.stringify({
      format: 'exam-studio-bundle',
      version: 1,
      subject: subject.name,
      exportedAt: new Date().toISOString(),
      topicCount: topicFiles.length,
      questionCount: subject.questions.length,
      imageCount: zipImages.size,
      topics: topicFiles,
    }, null, 2),
  });

  const zipBytes = createZip(entries);
  const fileName = `${slugifyFileName(subject.name, 'ngan-hang-de')}.zip`;
  return {
    zipBytes,
    fileName,
    topicCount: topicFiles.length,
    questionCount: subject.questions.length,
    imageCount: zipImages.size,
  };
}
