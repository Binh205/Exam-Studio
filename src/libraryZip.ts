import { markdownToMindMap, parseMindMapJson, type MindMapNode } from './mindmap.ts';
import { readZip } from './zip.ts';

export interface LibraryInputFile {
  name: string;
  type?: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type PreparedMindMapSource = 'paired-json' | 'markdown-auto' | 'standalone-json' | 'none';

export interface PreparedLibraryItem {
  fileName: string;
  title: string;
  mime: string;
  bytes: Uint8Array;
  blob: Blob;
  size: number;
  mindmap?: MindMapNode;
  mindmapSource: PreparedMindMapSource;
  fromZip?: string;
  pairedJsonName?: string;
}

export interface PreparedLibraryBatch {
  items: PreparedLibraryItem[];
  zipCount: number;
  pairedMindMapCount: number;
  autoMindMapCount: number;
  standaloneMindMapCount: number;
}

const textDecoder = new TextDecoder('utf-8');

const MIME_BY_EXT: Record<string, string> = {
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export function isZipFile(fileName: string, mime = ''): boolean {
  const lower = fileName.trim().toLowerCase();
  const m = mime.trim().toLowerCase();
  return lower.endsWith('.zip') || m === 'application/zip' || m === 'application/x-zip-compressed';
}

function isIgnoredZipPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) return true;
  const parts = normalized.split('/');
  if (parts.some(p => p === '__MACOSX' || p.startsWith('._'))) return true;
  const base = parts[parts.length - 1].toLowerCase();
  return base === '.ds_store' || base === 'thumbs.db' || base === 'desktop.ini';
}

function splitPath(rawPath: string): { dir: string; base: string; stem: string; ext: string } {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const slash = normalized.lastIndexOf('/');
  const dir = slash >= 0 ? normalized.slice(0, slash) : '';
  const base = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  return { dir, base, stem, ext };
}

function normalizeMatchStem(stem: string, isMindMapJson = false): string {
  let s = stem.trim().toLocaleLowerCase('vi');
  if (isMindMapJson) {
    s = s.replace(/(?:[._-]?(?:mindmap|mind-map|tree|sodo|so-do))$/i, '');
  }
  return s.replace(/[\s_-]+/g, '-');
}

function extractLeadingCode(stem: string): string | null {
  const match = /^(\d+[a-z]?)(?:[-_.\s]|$)/i.exec(stem.trim());
  return match ? match[1].toLowerCase() : null;
}

function inferMime(ext: string, fallback = ''): string {
  if (fallback && fallback !== 'application/octet-stream') return fallback;
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function extractMarkdownHeading(markdown: string): string | null {
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^#\s+(.+)$/.exec(line);
    if (match) {
      const cleaned = match[1].replace(/[*_`]/g, '').trim();
      if (cleaned) return cleaned.slice(0, 140);
    }
    break;
  }
  return null;
}

function tryParseMindMapJson(bytes: Uint8Array): MindMapNode | null {
  try {
    const raw = textDecoder.decode(bytes);
    const parsed = parseMindMapJson(raw);
    // Require either children or summary so generic JSON objects with a "title" field aren't misclassified
    if (!parsed.children?.length && !parsed.summary) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface RawEntry {
  path: string;
  dir: string;
  fileName: string;
  stem: string;
  ext: string;
  mime: string;
  bytes: Uint8Array;
  fromZip?: string;
}

interface MindMapCandidate {
  entry: RawEntry;
  mindmap: MindMapNode;
  matchStem: string;
  leadingCode: string | null;
  matched: boolean;
}

/**
 * Unpack any `.zip` archives and pair documents (`.md`, `.pdf`, `.txt`, ...) with matching
 * Exam Studio Mind Map `.json` files. Markdown files without a paired JSON automatically
 * receive a generated mind map when `autoMindMapFromMarkdown` is enabled (default: true).
 */
export async function prepareLibraryImports(
  files: LibraryInputFile[],
  options: { autoMindMapFromMarkdown?: boolean } = {},
): Promise<PreparedLibraryBatch> {
  const autoMindMapFromMarkdown = options.autoMindMapFromMarkdown ?? true;
  const rawEntries: RawEntry[] = [];
  let zipCount = 0;

  for (const file of files) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (isZipFile(file.name, file.type)) {
      zipCount++;
      const unpacked = await readZip(bytes);
      const sortedPaths = [...unpacked.keys()].sort((a, b) => a.localeCompare(b, 'vi'));
      for (const path of sortedPaths) {
        if (isIgnoredZipPath(path)) continue;
        const payload = unpacked.get(path)!;
        const { dir, base, stem, ext } = splitPath(path);
        rawEntries.push({
          path,
          dir,
          fileName: base,
          stem,
          ext,
          mime: inferMime(ext),
          bytes: payload,
          fromZip: file.name,
        });
      }
    } else {
      const { dir, base, stem, ext } = splitPath(file.name);
      rawEntries.push({
        path: file.name,
        dir,
        fileName: base,
        stem,
        ext,
        mime: inferMime(ext, file.type),
        bytes,
      });
    }
  }

  const docEntries: RawEntry[] = [];
  const mindmapCandidates: MindMapCandidate[] = [];

  for (const entry of rawEntries) {
    if (entry.ext === 'json') {
      const mindmap = tryParseMindMapJson(entry.bytes);
      if (mindmap) {
        mindmapCandidates.push({
          entry,
          mindmap,
          matchStem: normalizeMatchStem(entry.stem, true),
          leadingCode: extractLeadingCode(entry.stem),
          matched: false,
        });
        continue;
      }
    }
    docEntries.push(entry);
  }

  const pairedByDocIndex = new Map<number, MindMapCandidate>();

  // Pass 1: Exact normalized stem match (prefer same directory, then anywhere across folders like summaries/ + mindmaps/)
  for (let i = 0; i < docEntries.length; i++) {
    const doc = docEntries[i];
    const docStem = normalizeMatchStem(doc.stem, false);
    let candidate = mindmapCandidates.find(c => !c.matched && c.matchStem === docStem && c.entry.dir === doc.dir);
    if (!candidate) {
      candidate = mindmapCandidates.find(c => !c.matched && c.matchStem === docStem);
    }
    if (candidate) {
      candidate.matched = true;
      pairedByDocIndex.set(i, candidate);
    }
  }

  // Pass 2: Same non-root directory with exactly 1 unmatched document and 1 unmatched mindmap
  const unmatchedDocsByDir = new Map<string, number[]>();
  for (let i = 0; i < docEntries.length; i++) {
    if (pairedByDocIndex.has(i)) continue;
    const dir = docEntries[i].dir;
    if (!dir) continue;
    const list = unmatchedDocsByDir.get(dir) ?? [];
    list.push(i);
    unmatchedDocsByDir.set(dir, list);
  }
  for (const [dir, docIndices] of unmatchedDocsByDir.entries()) {
    if (docIndices.length !== 1) continue;
    const dirCandidates = mindmapCandidates.filter(c => !c.matched && c.entry.dir === dir);
    if (dirCandidates.length === 1) {
      dirCandidates[0].matched = true;
      pairedByDocIndex.set(docIndices[0], dirCandidates[0]);
    }
  }

  // Pass 3: Unique leading chapter/topic code match (e.g. 00-summary.md <-> 00-master-mindmap.json)
  const unmatchedDocsByCode = new Map<string, number[]>();
  for (let i = 0; i < docEntries.length; i++) {
    if (pairedByDocIndex.has(i)) continue;
    const code = extractLeadingCode(docEntries[i].stem);
    if (!code) continue;
    const list = unmatchedDocsByCode.get(code) ?? [];
    list.push(i);
    unmatchedDocsByCode.set(code, list);
  }
  for (const [code, docIndices] of unmatchedDocsByCode.entries()) {
    if (docIndices.length !== 1) continue;
    const codeCandidates = mindmapCandidates.filter(c => !c.matched && c.leadingCode === code);
    if (codeCandidates.length === 1) {
      codeCandidates[0].matched = true;
      pairedByDocIndex.set(docIndices[0], codeCandidates[0]);
    }
  }

  const items: PreparedLibraryItem[] = [];
  let pairedMindMapCount = 0;
  let autoMindMapCount = 0;
  let standaloneMindMapCount = 0;

  for (let i = 0; i < docEntries.length; i++) {
    const doc = docEntries[i];
    const paired = pairedByDocIndex.get(i);
    const isMarkdown = doc.ext === 'md' || doc.ext === 'markdown';
    const mdText = isMarkdown ? textDecoder.decode(doc.bytes) : '';
    const heading = isMarkdown ? extractMarkdownHeading(mdText) : null;
    const title = (heading || doc.stem || doc.fileName).slice(0, 140);

    let mindmap: MindMapNode | undefined;
    let mindmapSource: PreparedMindMapSource = 'none';
    let pairedJsonName: string | undefined;

    if (paired) {
      mindmap = paired.mindmap;
      mindmapSource = 'paired-json';
      pairedJsonName = paired.entry.fileName;
      pairedMindMapCount++;
    } else if (isMarkdown && autoMindMapFromMarkdown && mdText.trim()) {
      mindmap = markdownToMindMap(title, mdText);
      mindmapSource = 'markdown-auto';
      autoMindMapCount++;
    }

    const bytesCopy = new Uint8Array(doc.bytes.byteLength);
    bytesCopy.set(doc.bytes);

    items.push({
      fileName: doc.fileName,
      title,
      mime: doc.mime,
      bytes: bytesCopy,
      blob: new Blob([bytesCopy], { type: doc.mime }),
      size: bytesCopy.byteLength,
      ...(mindmap ? { mindmap } : {}),
      mindmapSource,
      ...(doc.fromZip ? { fromZip: doc.fromZip } : {}),
      ...(pairedJsonName ? { pairedJsonName } : {}),
    });
  }

  // Keep any standalone MindMap JSONs that had no matching document so nothing is lost
  for (const candidate of mindmapCandidates) {
    if (candidate.matched) continue;
    const entry = candidate.entry;
    const bytesCopy = new Uint8Array(entry.bytes.byteLength);
    bytesCopy.set(entry.bytes);
    standaloneMindMapCount++;
    items.push({
      fileName: entry.fileName,
      title: candidate.mindmap.title.slice(0, 140),
      mime: entry.mime,
      bytes: bytesCopy,
      blob: new Blob([bytesCopy], { type: entry.mime }),
      size: bytesCopy.byteLength,
      mindmap: candidate.mindmap,
      mindmapSource: 'standalone-json',
      ...(entry.fromZip ? { fromZip: entry.fromZip } : {}),
    });
  }

  return {
    items,
    zipCount,
    pairedMindMapCount,
    autoMindMapCount,
    standaloneMindMapCount,
  };
}
