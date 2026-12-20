import type { ExamPreset, ExamSettings, ExamSet, Question, Subject } from './types.ts';
import type { LibraryDocument } from './library.ts';
import { normalizeQuestionImport, QuestionImportError } from './engine.ts';
import { markdownToMindMap, parseMindMapJson, type MindMapNode } from './mindmap.ts';
import { createZip, readZip, type ZipEntryInput } from './zip.ts';
import { slugifyFileName } from './bundle.ts';
import { topicsOf } from './catalog.ts';
import { validExamSettings } from './presets.ts';

export const STUDY_PACK_FORMAT = 'exam-studio-study-pack' as const;
export const STUDY_PACK_VERSION = 1 as const;

export type PackValidationSeverity = 'error' | 'warning';

export interface PackValidationIssue {
  severity: PackValidationSeverity;
  code: string;
  file: string;
  location?: string;
  message: string;
  suggestion: string;
}

export interface StudyPackManifestTopic {
  id?: string;
  name: string;
}

export interface StudyPackManifestBankEntry {
  file: string;
  topic?: string;
  topicId?: string;
}

export interface StudyPackManifestExamEntry {
  file: string;
  name?: string;
  duration?: number;
  alsoAddToBank?: boolean;
}

export interface StudyPackManifestDocEntry {
  file: string;
  title?: string;
  topics?: string[];
  topicIds?: string[];
  note?: string;
  mindmap?: string;
}

export interface StudyPackManifestMindmapEntry {
  file: string;
  title?: string;
  topics?: string[];
  topicIds?: string[];
}

export interface StudyPackManifest {
  format: typeof STUDY_PACK_FORMAT;
  version: typeof STUDY_PACK_VERSION;
  exportedAt?: string;
  subject: {
    name: string;
    code?: string;
  };
  topics?: StudyPackManifestTopic[];
  bank?: StudyPackManifestBankEntry[];
  exams?: StudyPackManifestExamEntry[];
  presets?: string;
  documents?: StudyPackManifestDocEntry[];
  mindmaps?: StudyPackManifestMindmapEntry[];
}

export interface StagedExamSet {
  name: string;
  duration: number;
  questions: Question[];
  alsoAddToBank: boolean;
  sourceFile: string;
}

export interface StagedPreset {
  name: string;
  settings: ExamSettings;
  topic?: string;
  sourceFile: string;
}

export interface StagedDocument {
  fileName: string;
  sourcePath: string;
  title: string;
  mime: string;
  bytes: Uint8Array;
  size: number;
  topics: string[];
  note: string;
  mindmap?: MindMapNode;
  mindmapSource: 'manifest' | 'paired-json' | 'standalone-json' | 'markdown-auto' | 'none';
  pairedMindmapFile?: string;
}

export interface InspectedStudyPack {
  fileName: string;
  mode: 'study-pack-v1' | 'legacy-bundle' | 'legacy-auto' | 'json-single';
  subjectName: string;
  hasExplicitSubject: boolean;
  subjectCode?: string;
  topics: string[];
  bankQuestions: Question[];
  examSets: StagedExamSet[];
  examPresets: StagedPreset[];
  documents: StagedDocument[];
  images: Map<string, Uint8Array>;
  errors: PackValidationIssue[];
  warnings: PackValidationIssue[];
  valid: boolean;
  stats: {
    bankCount: number;
    examSetCount: number;
    examQuestionCount: number;
    presetCount: number;
    docCount: number;
    mindmapCount: number;
    imageCount: number;
    topicCount: number;
  };
}

export interface PackExportSelection {
  bank: boolean;
  exams: boolean;
  presets: boolean;
  documents: boolean;
  mindmaps: boolean;
  bankTopics?: string[];
  examSetIds?: string[];
  presetIds?: string[];
  documentIds?: string[];
  mindmapDocIds?: string[];
}

export type PackAiPromptScope = 'full' | 'bank_exams' | 'docs_mindmaps';

const textDecoder = new TextDecoder('utf-8');
const HTTP_RE = /^https?:\/\//i;
const DATA_RE = /^data:/i;
const MEDIA_RE = /^media:\/\//i;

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

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg']);

function isIgnoredZipPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) return true;
  const parts = normalized.split('/');
  if (parts.some(p => p === '__MACOSX' || p.startsWith('._'))) return true;
  const base = parts[parts.length - 1].toLowerCase();
  return base === '.ds_store' || base === 'thumbs.db' || base === 'desktop.ini';
}

function normalizeZipPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').trim();
}

function hasUnsafePath(path: string): boolean {
  return path.split('/').some(seg => seg === '..');
}

function splitPath(rawPath: string): { dir: string; base: string; stem: string; ext: string } {
  const normalized = normalizeZipPath(rawPath);
  const slash = normalized.lastIndexOf('/');
  const dir = slash >= 0 ? normalized.slice(0, slash) : '';
  const base = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  return { dir, base, stem, ext };
}

function inferMime(ext: string): string {
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function stripCommonRootFolder(entries: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const clean = new Map<string, Uint8Array>();
  for (const [rawKey, bytes] of entries.entries()) {
    if (isIgnoredZipPath(rawKey)) continue;
    clean.set(normalizeZipPath(rawKey), bytes);
  }
  if (!clean.size) return clean;
  const keys = [...clean.keys()];
  const firstSlash = keys[0].indexOf('/');
  if (firstSlash <= 0) return clean;
  const rootPrefix = keys[0].slice(0, firstSlash + 1);
  if (keys.every(k => k.startsWith(rootPrefix))) {
    const stripped = new Map<string, Uint8Array>();
    for (const [k, v] of clean.entries()) {
      const rest = k.slice(rootPrefix.length);
      if (rest) stripped.set(rest, v);
    }
    return stripped;
  }
  return clean;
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
    if (!line.startsWith('---')) break;
  }
  return null;
}

function extractMarkdownMetadata(markdown: string): { subject?: string; topics: string[] } {
  const topics: string[] = [];
  let subject: string | undefined;
  const headLines = markdown.split(/\r?\n/).slice(0, 20);
  for (const rawLine of headLines) {
    const line = rawLine.trim();
    // Format: > Môn: Quản lý Dự án Phần mềm (CO3011) | Chủ đề: Chủ đề 1: ... | Nguồn: ...
    if (line.startsWith('>')) {
      const segments = line.replace(/^>\s*/, '').split('|').map(s => s.trim());
      for (const seg of segments) {
        const subMatch = /^(?:Môn|Môn học|Subject)\s*:\s*(.+)$/i.exec(seg);
        if (subMatch && !subject) subject = subMatch[1].trim();
        const topicMatch = /^(?:Chủ đề|Topic)\s*:\s*(.+)$/i.exec(seg);
        if (topicMatch) {
          const t = topicMatch[1].trim();
          if (t && !topics.includes(t)) topics.push(t);
        }
      }
    }
  }
  return { subject, topics };
}

function normalizeMatchStem(stem: string, isMindMapJson = false): string {
  let s = stem.trim().toLocaleLowerCase('vi');
  if (isMindMapJson) {
    s = s.replace(/(?:[._-]?(?:mindmap|mind-map|tree|sodo|so-do))$/i, '');
  }
  return s.replace(/[\s_-]+/g, '-');
}

/**
 * Extracts normalized chapter/topic number code so `01-introduction.md` matches
 * `Chương-01--Giới-thiệu--mindmap.json`, `Chuong_1.json`, `Ch01.md`, `Bai-01.md`, etc.
 */
export function extractChapterCode(stem: string): string | null {
  const normalized = stem
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .trim()
    .toLowerCase();
  const leading = /^(\d{1,3}[a-z]?)(?:[-_.\s]|$)/i.exec(normalized);
  if (leading) return leading[1].replace(/^0+(?=\d)/, '');
  const prefixed = /^(?:chuong|chapter|ch|bai|lesson|phan|part|topic|chu-de|unit)[-_\s.]*(\d{1,3}[a-z]?)(?:[-_.\s]|$)/i.exec(normalized);
  if (prefixed) return prefixed[1].replace(/^0+(?=\d)/, '');
  return null;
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

function isRelativeAssetPath(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  return !HTTP_RE.test(trimmed) && !DATA_RE.test(trimmed) && !MEDIA_RE.test(trimmed);
}

function collectQuestionImageRefs(q: Question): string[] {
  const refs: string[] = [];
  if (q.image) refs.push(q.image);
  if (q.images?.image1?.src) refs.push(q.images.image1.src);
  if (q.images?.image2?.src) refs.push(q.images.image2.src);
  if (q.group?.image) refs.push(q.group.image);
  refs.push(...extractHtmlImgSrcs(q.question));
  refs.push(...extractHtmlImgSrcs(q.explanation));
  for (const opt of q.options) refs.push(...extractHtmlImgSrcs(opt));
  if (q.group?.passage) refs.push(...extractHtmlImgSrcs(q.group.passage));
  return [...new Set(refs.filter(isRelativeAssetPath))];
}

function suggestFixForQuestionError(reason: string): string {
  const r = reason.toLowerCase();
  if (r.includes('answer') || r.includes('correct_answer')) {
    return 'Kiểm tra trường "answer": phải là số nguyên 0-based (0 = đáp án A, 1 = B, 2 = C...) và nhỏ hơn options.length.';
  }
  if (r.includes('options')) {
    return 'Đảm bảo "options" là mảng gồm 2 đến 12 chuỗi không rỗng.';
  }
  if (r.includes('question')) {
    return 'Đảm bảo mỗi đối tượng câu hỏi có trường "question" dạng chuỗi không rỗng.';
  }
  if (r.includes('difficulty')) {
    return 'Chỉ sử dụng 1 trong 3 giá trị cho "difficulty": "easy", "medium" hoặc "hard".';
  }
  if (r.includes('id bị trùng') || r.includes('id')) {
    return 'Đảm bảo mỗi câu hỏi có "id" duy nhất (hoặc bỏ trường "id" để app tự sinh UUID).';
  }
  if (r.includes('passage') || r.includes('nhóm')) {
    return 'Với câu hỏi nhóm (type: "group"), cần có "passage" không rỗng và mảng "questions" chứa ít nhất 1 câu con.';
  }
  if (r.includes('ảnh')) {
    return 'Đường dẫn ảnh phải là file có thật trong thư mục images/ của ZIP, URL http(s) hoặc Data URI hợp lệ.';
  }
  return 'Kiểm tra lại cấu trúc JSON của câu hỏi theo mẫu chuẩn trong tab "Mẫu chuẩn & AI Prompt".';
}

function validateQuestionsPayload(
  raw: unknown,
  filePath: string,
  forcedTopic: string | undefined,
  zipFiles: Map<string, Uint8Array>,
  errors: PackValidationIssue[],
): Question[] {
  let items: unknown[];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as { questions?: unknown[] }).questions)) {
    items = (raw as { questions: unknown[] }).questions;
  } else {
    errors.push({
      severity: 'error',
      code: 'QUESTIONS_INVALID_ROOT',
      file: filePath,
      message: 'File câu hỏi phải là mảng câu hỏi [...] hoặc đối tượng có mảng "questions".',
      suggestion: 'Bọc danh sách câu hỏi trong mảng JSON [...] hoặc { "questions": [...] }.',
    });
    return [];
  }

  if (!items.length) {
    errors.push({
      severity: 'error',
      code: 'QUESTIONS_EMPTY',
      file: filePath,
      message: 'File câu hỏi đang rỗng (0 câu hỏi).',
      suggestion: 'Thêm ít nhất 1 câu hỏi hợp lệ hoặc xóa tham chiếu file này khỏi manifest.json.',
    });
    return [];
  }

  // Validate per-item so we can report multiple broken questions in one pass instead of stopping at the first error
  const validQuestions: Question[] = [];
  const seenIds = new Set<string>();
  const fileDir = splitPath(filePath).dir;
  const PLACEHOLDER_PREFIX = 'https://study-pack.local/';

  const maskRelativeImages = (rawItem: unknown): { masked: unknown; relRefs: string[]; restoreMap: Map<string, string> } => {
    const relRefs: string[] = [];
    const restoreMap = new Map<string, string>();
    const cloned = structuredClone(rawItem);
    const maskStr = (val: unknown): string | undefined => {
      if (typeof val !== 'string' || !val.trim()) return undefined;
      if (!isRelativeAssetPath(val)) return undefined;
      relRefs.push(val.trim());
      const placeholder = `${PLACEHOLDER_PREFIX}${encodeURIComponent(val.trim())}`;
      restoreMap.set(placeholder, val.trim());
      return placeholder;
    };
    const visitObj = (obj: Record<string, unknown>) => {
      const mImg = maskStr(obj.image);
      if (mImg) obj.image = mImg;
      if (obj.images && typeof obj.images === 'object' && !Array.isArray(obj.images)) {
        const imgs = obj.images as Record<string, Record<string, unknown> | undefined>;
        for (const slot of ['image1', 'image2']) {
          if (imgs[slot] && typeof imgs[slot]?.src === 'string') {
            const m = maskStr(imgs[slot]!.src);
            if (m) imgs[slot]!.src = m;
          }
        }
      }
      if (obj.group && typeof obj.group === 'object' && !Array.isArray(obj.group)) {
        const grp = obj.group as Record<string, unknown>;
        const mGrp = maskStr(grp.image);
        if (mGrp) grp.image = mGrp;
      }
      if (Array.isArray(obj.questions)) {
        for (const sub of obj.questions) {
          if (sub && typeof sub === 'object' && !Array.isArray(sub)) visitObj(sub as Record<string, unknown>);
        }
      }
    };
    if (cloned && typeof cloned === 'object' && !Array.isArray(cloned)) {
      visitObj(cloned as Record<string, unknown>);
    }
    return { masked: cloned, relRefs, restoreMap };
  };

  const restoreRelativeImages = (q: Question, restoreMap: Map<string, string>) => {
    if (!restoreMap.size) return;
    if (q.image && restoreMap.has(q.image)) q.image = restoreMap.get(q.image)!;
    if (q.images?.image1?.src && restoreMap.has(q.images.image1.src)) q.images.image1.src = restoreMap.get(q.images.image1.src)!;
    if (q.images?.image2?.src && restoreMap.has(q.images.image2.src)) q.images.image2.src = restoreMap.get(q.images.image2.src)!;
    if (q.group?.image && restoreMap.has(q.group.image)) q.group.image = restoreMap.get(q.group.image)!;
  };

  for (let i = 0; i < items.length; i++) {
    const { masked, relRefs, restoreMap } = maskRelativeImages(items[i]);
    // Verify relative image references exist in ZIP even if other fields have errors
    for (const ref of [...new Set(relRefs)]) {
      const direct = normalizeZipPath(ref);
      const relativeToFile = fileDir ? normalizeZipPath(`${fileDir}/${ref}`) : direct;
      if (!zipFiles.has(direct) && !zipFiles.has(relativeToFile)) {
        errors.push({
          severity: 'error',
          code: 'MISSING_IMAGE_ASSET',
          file: filePath,
          location: `Mục #${i + 1}`,
          message: `Không tìm thấy file ảnh "${ref}" trong gói ZIP.`,
          suggestion: `Đặt file ảnh đúng đường dẫn "${direct}" vào trong ZIP (thư mục images/) hoặc sửa lại đường dẫn ảnh trong câu hỏi.`,
        });
      }
    }

    try {
      const normalized = normalizeQuestionImport([masked], false);
      for (const q of normalized) {
        restoreRelativeImages(q, restoreMap);
        if (seenIds.has(q.id)) {
          errors.push({
            severity: 'error',
            code: 'QUESTION_DUPLICATE_ID',
            file: filePath,
            location: `Mục #${i + 1} (id: ${q.id})`,
            message: `Trùng ID câu hỏi "${q.id}" trong cùng file.`,
            suggestion: 'Đổi "id" thành giá trị duy nhất (UUID) hoặc bỏ trường "id" để app tự tạo.',
          });
          continue;
        }
        seenIds.add(q.id);
        if (forcedTopic && (!q.topic || q.topic === 'Chủ đề chung')) {
          q.topic = forcedTopic;
        }
        // Also check inline HTML <img src="..."> relative refs
        const htmlRefs = collectQuestionImageRefs(q).filter(ref => !relRefs.includes(ref));
        for (const ref of htmlRefs) {
          const direct = normalizeZipPath(ref);
          const relativeToFile = fileDir ? normalizeZipPath(`${fileDir}/${ref}`) : direct;
          if (!zipFiles.has(direct) && !zipFiles.has(relativeToFile)) {
            errors.push({
              severity: 'error',
              code: 'MISSING_IMAGE_ASSET',
              file: filePath,
              location: `Mục #${i + 1}`,
              message: `Không tìm thấy file ảnh "${ref}" trong gói ZIP.`,
              suggestion: `Đặt file ảnh đúng đường dẫn "${direct}" vào trong ZIP (thư mục images/) hoặc sửa lại đường dẫn ảnh trong câu hỏi.`,
            });
          }
        }
        validQuestions.push(q);
      }
    } catch (err) {
      const reason = err instanceof QuestionImportError ? err.reason : (err as Error).message;
      errors.push({
        severity: 'error',
        code: 'QUESTION_SCHEMA_ERROR',
        file: filePath,
        location: `Mục #${i + 1}`,
        message: reason,
        suggestion: suggestFixForQuestionError(reason),
      });
    }
  }
  return validQuestions;
}

function parseJsonStrict(
  bytes: Uint8Array,
  filePath: string,
  errors: PackValidationIssue[],
): { ok: true; value: unknown } | { ok: false } {
  try {
    const text = textDecoder.decode(bytes).replace(/^\uFEFF/, '');
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    errors.push({
      severity: 'error',
      code: 'JSON_SYNTAX_ERROR',
      file: filePath,
      message: `Lỗi cú pháp JSON: ${(err as Error).message}`,
      suggestion: 'Kiểm tra lại dấu phẩy thừa, ngoặc nhọn/vuông đóng mở, hoặc chuỗi chưa escape ký tự đặc biệt (\\n, \\").',
    });
    return { ok: false };
  }
}

function makeEmptyReport(fileName: string, mode: InspectedStudyPack['mode'] = 'study-pack-v1'): InspectedStudyPack {
  return {
    fileName,
    mode,
    subjectName: '',
    hasExplicitSubject: false,
    topics: [],
    bankQuestions: [],
    examSets: [],
    examPresets: [],
    documents: [],
    images: new Map(),
    errors: [],
    warnings: [],
    valid: false,
    stats: {
      bankCount: 0,
      examSetCount: 0,
      examQuestionCount: 0,
      presetCount: 0,
      docCount: 0,
      mindmapCount: 0,
      imageCount: 0,
      topicCount: 0,
    },
  };
}

function finalizeReport(report: InspectedStudyPack): InspectedStudyPack {
  const topicSet = new Set<string>(report.topics.map(t => t.trim()).filter(Boolean));
  for (const q of report.bankQuestions) {
    if (q.topic?.trim()) topicSet.add(q.topic.trim());
  }
  for (const doc of report.documents) {
    for (const t of doc.topics) {
      if (t.trim()) topicSet.add(t.trim());
    }
  }
  report.topics = [...topicSet];
  report.valid = report.errors.length === 0;
  report.stats = {
    bankCount: report.bankQuestions.length,
    examSetCount: report.examSets.length,
    examQuestionCount: report.examSets.reduce((sum, s) => sum + s.questions.length, 0),
    presetCount: report.examPresets.length,
    docCount: report.documents.length,
    mindmapCount: report.documents.filter(d => !!d.mindmap).length,
    imageCount: report.images.size,
    topicCount: report.topics.length,
  };
  return report;
}

function collectImagesFromZip(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const images = new Map<string, Uint8Array>();
  for (const [path, bytes] of files.entries()) {
    const { ext } = splitPath(path);
    if (path.toLowerCase().startsWith('images/') || IMAGE_EXTS.has(ext)) {
      if (path.toLowerCase().startsWith('images/')) {
        images.set(path, bytes);
      }
    }
  }
  return images;
}

/**
 * Inspects and strictly validates a `.zip` file (Study Pack v1, Legacy Bundle, or Legacy Auto-detected pack).
 * Any schema/syntax/missing-asset issue is recorded in `errors` and sets `valid = false`.
 */
export async function inspectStudyPackZip(zipBytes: Uint8Array, fileName = 'study-pack.zip'): Promise<InspectedStudyPack> {
  let rawEntries: Map<string, Uint8Array>;
  try {
    rawEntries = await readZip(zipBytes);
  } catch (err) {
    const report = makeEmptyReport(fileName);
    report.errors.push({
      severity: 'error',
      code: 'ZIP_INVALID',
      file: fileName,
      message: `Không thể giải nén file ZIP: ${(err as Error).message}`,
      suggestion: 'Đảm bảo file là định dạng .zip chuẩn (Deflate hoặc Store), không bị hỏng hoặc đặt mật khẩu.',
    });
    return finalizeReport(report);
  }

  const files = stripCommonRootFolder(rawEntries);
  if (!files.size) {
    const report = makeEmptyReport(fileName);
    report.errors.push({
      severity: 'error',
      code: 'PACK_EMPTY',
      file: fileName,
      message: 'File ZIP không chứa bất kỳ tệp tin nào.',
      suggestion: 'Đóng gói ít nhất 1 mục dữ liệu (ngân hàng câu hỏi, đề mẫu, tài liệu hoặc mindmap) kèm manifest.json.',
    });
    return finalizeReport(report);
  }

  const manifestBytes = files.get('manifest.json');
  if (manifestBytes) {
    const report = makeEmptyReport(fileName, 'study-pack-v1');
    const parsed = parseJsonStrict(manifestBytes, 'manifest.json', report.errors);
    if (!parsed.ok) return finalizeReport(report);
    const obj = parsed.value as Record<string, unknown> | null;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      report.errors.push({
        severity: 'error',
        code: 'MANIFEST_INVALID',
        file: 'manifest.json',
        message: 'manifest.json phải là một đối tượng JSON.',
        suggestion: 'Sử dụng cấu trúc { "format": "exam-studio-study-pack", "version": 1, "subject": { "name": "..." }, ... }.',
      });
      return finalizeReport(report);
    }
    if (obj.format === STUDY_PACK_FORMAT) {
      return inspectManifestV1(obj as unknown as StudyPackManifest, files, report);
    }
    if (obj.format === 'exam-studio-bundle') {
      return inspectLegacyBundle(obj, files, fileName);
    }
    report.errors.push({
      severity: 'error',
      code: 'MANIFEST_UNKNOWN_FORMAT',
      file: 'manifest.json',
      location: 'format',
      message: `Trường "format" không được hỗ trợ: "${String(obj.format ?? '')}".`,
      suggestion: `Đặt "format": "${STUDY_PACK_FORMAT}" và "version": ${STUDY_PACK_VERSION} trong manifest.json.`,
    });
    return finalizeReport(report);
  }

  return inspectLegacyAuto(files, fileName);
}

/**
 * Inspects and strictly validates a standalone `.json` file (question array, backup/subject JSON,
 * ExamSet JSON, or MindMap JSON) so Study Pack Workspace completely replaces legacy JSON importers.
 */
export function inspectStudyPackJson(bytes: Uint8Array, fileName = 'questions.json'): InspectedStudyPack {
  const report = makeEmptyReport(fileName, 'json-single');
  const parsed = parseJsonStrict(bytes, fileName, report.errors);
  if (!parsed.ok) return finalizeReport(report);

  const val = parsed.value;
  const emptyZip = new Map<string, Uint8Array>();

  if (val && typeof val === 'object' && !Array.isArray(val) && Array.isArray((val as { subjects?: unknown[] }).subjects)) {
    const subjects = (val as { subjects: Record<string, unknown>[] }).subjects;
    if (!subjects.length) {
      report.errors.push({
        severity: 'error',
        code: 'BACKUP_NO_SUBJECTS',
        file: fileName,
        message: 'File JSON không có môn học nào trong mảng "subjects".',
        suggestion: 'Kiểm tra lại dữ liệu xuất hoặc dùng định dạng mảng câu hỏi [...].',
      });
      return finalizeReport(report);
    }
    const firstSub = subjects[0];
    if (typeof firstSub?.name === 'string' && firstSub.name.trim()) {
      report.subjectName = firstSub.name.trim();
      report.hasExplicitSubject = true;
    }
    for (const sub of subjects) {
      if (Array.isArray(sub?.topics)) {
        for (const t of sub.topics as Record<string, unknown>[]) {
          if (typeof t?.name === 'string' && t.name.trim()) report.topics.push(t.name.trim());
        }
      }
      if (Array.isArray(sub?.questions) && sub.questions.length) {
        report.bankQuestions.push(...validateQuestionsPayload(sub.questions, fileName, undefined, emptyZip, report.errors));
      }
    }
    return finalizeReport(report);
  }

  if (val && typeof val === 'object' && !Array.isArray(val) && typeof (val as { duration?: unknown }).duration === 'number' && Array.isArray((val as { questions?: unknown[] }).questions)) {
    const obj = val as Record<string, unknown>;
    const questions = validateQuestionsPayload(val, fileName, undefined, emptyZip, report.errors);
    if (questions.length) {
      report.examSets.push({
        name: (typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : splitPath(fileName).stem).slice(0, 100),
        duration: typeof obj.duration === 'number' && obj.duration >= 0 && obj.duration <= 600 ? Math.round(obj.duration) : 60,
        questions,
        alsoAddToBank: false,
        sourceFile: fileName,
      });
    }
    report.subjectName = splitPath(fileName).stem;
    return finalizeReport(report);
  }

  if (Array.isArray(val) || (val && typeof val === 'object' && Array.isArray((val as { questions?: unknown[] }).questions))) {
    report.bankQuestions.push(...validateQuestionsPayload(val, fileName, undefined, emptyZip, report.errors));
    report.subjectName = splitPath(fileName).stem;
    return finalizeReport(report);
  }

  if (val && typeof val === 'object' && !Array.isArray(val) && typeof (val as { title?: unknown }).title === 'string') {
    try {
      const mindmap = parseMindMapJson(textDecoder.decode(bytes));
      const bytesCopy = new Uint8Array(bytes.byteLength);
      bytesCopy.set(bytes);
      report.documents.push({
        fileName,
        sourcePath: fileName,
        title: mindmap.title.slice(0, 140),
        mime: 'application/json',
        bytes: bytesCopy,
        size: bytesCopy.byteLength,
        topics: [],
        note: '',
        mindmap,
        mindmapSource: 'standalone-json',
        pairedMindmapFile: fileName,
      });
      report.subjectName = mindmap.title;
      return finalizeReport(report);
    } catch (err) {
      report.errors.push({
        severity: 'error',
        code: 'MINDMAP_INVALID',
        file: fileName,
        message: `Sơ đồ tư duy không hợp lệ: ${(err as Error).message}`,
        suggestion: 'Kiểm tra lại JSON mindmap: cần có "title" không rỗng, tùy chọn "summary" và mảng "children".',
      });
      return finalizeReport(report);
    }
  }

  report.errors.push({
    severity: 'error',
    code: 'JSON_UNRECOGNIZED',
    file: fileName,
    message: 'Không nhận diện được định dạng file JSON (không phải ngân hàng câu hỏi, đề mẫu, backup môn học hay mindmap).',
    suggestion: 'Sử dụng mảng câu hỏi [...], đối tượng { "questions": [...] }, hoặc đóng gói thành Study Pack v1 (.zip).',
  });
  return finalizeReport(report);
}

function inspectManifestV1(
  manifest: StudyPackManifest,
  files: Map<string, Uint8Array>,
  report: InspectedStudyPack,
): InspectedStudyPack {
  report.mode = 'study-pack-v1';
  report.images = collectImagesFromZip(files);

  if (manifest.version !== STUDY_PACK_VERSION) {
    report.errors.push({
      severity: 'error',
      code: 'MANIFEST_VERSION_UNSUPPORTED',
      file: 'manifest.json',
      location: 'version',
      message: `Phiên bản manifest không hợp lệ: "${String(manifest.version)}".`,
      suggestion: `Đặt "version": ${STUDY_PACK_VERSION} trong manifest.json.`,
    });
  }

  const subjectName = typeof manifest.subject?.name === 'string' ? manifest.subject.name.trim() : '';
  if (!subjectName) {
    report.errors.push({
      severity: 'error',
      code: 'MANIFEST_MISSING_SUBJECT',
      file: 'manifest.json',
      location: 'subject.name',
      message: 'Thiếu tên môn học trong manifest.json (subject.name).',
      suggestion: 'Thêm "subject": { "name": "Tên môn học" } vào manifest.json.',
    });
  }
  report.subjectName = subjectName;
  report.hasExplicitSubject = !!subjectName;
  if (typeof manifest.subject?.code === 'string' && manifest.subject.code.trim()) {
    report.subjectCode = manifest.subject.code.trim();
  }

  // Topics lookup table
  const topicById = new Map<string, string>();
  if (manifest.topics !== undefined) {
    if (!Array.isArray(manifest.topics)) {
      report.errors.push({
        severity: 'error',
        code: 'MANIFEST_INVALID_TOPICS',
        file: 'manifest.json',
        location: 'topics',
        message: 'Trường "topics" trong manifest.json phải là mảng.',
        suggestion: 'Khai báo "topics": [{ "id": "t1", "name": "Chủ đề 1" }].',
      });
    } else {
      manifest.topics.forEach((t, idx) => {
        const name = typeof t?.name === 'string' ? t.name.trim() : '';
        if (!name) {
          report.errors.push({
            severity: 'error',
            code: 'MANIFEST_TOPIC_EMPTY_NAME',
            file: 'manifest.json',
            location: `topics[${idx}]`,
            message: 'Chủ đề thiếu trường "name".',
            suggestion: 'Mỗi phần tử trong "topics" phải có "name" không rỗng.',
          });
          return;
        }
        report.topics.push(name);
        if (typeof t.id === 'string' && t.id.trim()) {
          topicById.set(t.id.trim(), name);
        }
      });
    }
  }

  const resolveTopicRef = (topicId: string | undefined, location: string): string | undefined => {
    if (!topicId) return undefined;
    const hit = topicById.get(topicId.trim());
    if (!hit) {
      report.errors.push({
        severity: 'error',
        code: 'UNKNOWN_TOPIC_ID',
        file: 'manifest.json',
        location,
        message: `topicId "${topicId}" không tồn tại trong danh sách "topics" của manifest.json.`,
        suggestion: `Thêm chủ đề có id "${topicId}" vào mảng "topics" hoặc sửa lại topicId cho khớp.`,
      });
    }
    return hit;
  };

  const requireZipFile = (rawPath: unknown, location: string): { path: string; bytes: Uint8Array } | null => {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      report.errors.push({
        severity: 'error',
        code: 'MANIFEST_MISSING_FILE_FIELD',
        file: 'manifest.json',
        location,
        message: 'Thiếu đường dẫn "file".',
        suggestion: 'Cung cấp đường dẫn tương đối tới file bên trong ZIP (ví dụ "bank/01.json").',
      });
      return null;
    }
    const path = normalizeZipPath(rawPath);
    if (hasUnsafePath(path)) {
      report.errors.push({
        severity: 'error',
        code: 'UNSAFE_PATH',
        file: 'manifest.json',
        location,
        message: `Đường dẫn không hợp lệ (chứa ".."): "${rawPath}".`,
        suggestion: 'Chỉ sử dụng đường dẫn tương đối bên trong gói ZIP, không dùng "..".',
      });
      return null;
    }
    const bytes = files.get(path);
    if (!bytes) {
      report.errors.push({
        severity: 'error',
        code: 'MISSING_ZIP_ENTRY',
        file: 'manifest.json',
        location,
        message: `Không tìm thấy file "${path}" bên trong gói ZIP.`,
        suggestion: `Đảm bảo file "${path}" đã được nén đúng vị trí trong ZIP (chú ý chữ hoa/thường và dấu tiếng Việt).`,
      });
      return null;
    }
    return { path, bytes };
  };

  // 1. Bank files
  if (manifest.bank !== undefined) {
    if (!Array.isArray(manifest.bank)) {
      report.errors.push({
        severity: 'error',
        code: 'MANIFEST_INVALID_BANK',
        file: 'manifest.json',
        location: 'bank',
        message: 'Trường "bank" phải là mảng khai báo các file câu hỏi.',
        suggestion: 'Ví dụ: "bank": [{ "file": "bank/01.json", "topicId": "t1" }].',
      });
    } else {
      manifest.bank.forEach((entry, idx) => {
        const hit = requireZipFile(entry?.file, `bank[${idx}].file`);
        const forcedTopic = entry?.topic?.trim() || resolveTopicRef(entry?.topicId, `bank[${idx}].topicId`);
        if (!hit) return;
        const parsed = parseJsonStrict(hit.bytes, hit.path, report.errors);
        if (!parsed.ok) return;
        const questions = validateQuestionsPayload(parsed.value, hit.path, forcedTopic, files, report.errors);
        report.bankQuestions.push(...questions);
      });
    }
  }

  // 2. Exam sets
  if (manifest.exams !== undefined) {
    if (!Array.isArray(manifest.exams)) {
      report.errors.push({
        severity: 'error',
        code: 'MANIFEST_INVALID_EXAMS',
        file: 'manifest.json',
        location: 'exams',
        message: 'Trường "exams" phải là mảng khai báo các mã đề.',
        suggestion: 'Ví dụ: "exams": [{ "file": "exams/gk.json", "name": "Đề giữa kỳ", "duration": 60 }].',
      });
    } else {
      manifest.exams.forEach((entry, idx) => {
        const hit = requireZipFile(entry?.file, `exams[${idx}].file`);
        if (!hit) return;
        const parsed = parseJsonStrict(hit.bytes, hit.path, report.errors);
        if (!parsed.ok) return;
        const rawObj = parsed.value as Record<string, unknown> | null;
        const name = (entry.name || (typeof rawObj?.name === 'string' ? rawObj.name : '') || splitPath(hit.path).stem).trim();
        const rawDuration = entry.duration ?? (typeof rawObj?.duration === 'number' ? rawObj.duration : 60);
        const duration = Number.isFinite(rawDuration) && rawDuration >= 0 && rawDuration <= 600 ? Math.round(rawDuration) : NaN;
        if (!Number.isFinite(duration)) {
          report.errors.push({
            severity: 'error',
            code: 'EXAM_INVALID_DURATION',
            file: hit.path,
            location: `exams[${idx}].duration`,
            message: `Thời gian làm bài không hợp lệ: "${String(rawDuration)}".`,
            suggestion: 'Đặt "duration" là số nguyên từ 0 đến 600 (phút).',
          });
        }
        const questions = validateQuestionsPayload(parsed.value, hit.path, undefined, files, report.errors);
        if (questions.length) {
          report.examSets.push({
            name: name.slice(0, 100),
            duration: Number.isFinite(duration) ? duration : 60,
            questions,
            alsoAddToBank: !!entry.alsoAddToBank,
            sourceFile: hit.path,
          });
        }
      });
    }
  }

  // 3. Presets
  if (manifest.presets !== undefined) {
    const hit = requireZipFile(manifest.presets, 'presets');
    if (hit) {
      const parsed = parseJsonStrict(hit.bytes, hit.path, report.errors);
      if (parsed.ok) {
        const list = Array.isArray(parsed.value)
          ? parsed.value
          : (parsed.value && typeof parsed.value === 'object' && Array.isArray((parsed.value as { presets?: unknown[] }).presets))
            ? (parsed.value as { presets: unknown[] }).presets
            : null;
        if (!list) {
          report.errors.push({
            severity: 'error',
            code: 'PRESETS_INVALID_ROOT',
            file: hit.path,
            message: 'File presets phải là mảng hoặc đối tượng có mảng "presets".',
            suggestion: 'Định dạng chuẩn: [{ "name": "Đề giữa kỳ", "settings": { "count": 20, "duration": 45, "mode": "exam", "shuffleQuestions": true, "shuffleOptions": true, "advanced": false, "rules": [] } }].',
          });
        } else {
          list.forEach((rawPreset, idx) => {
            const p = rawPreset as Record<string, unknown> | null;
            const name = typeof p?.name === 'string' ? p.name.trim() : '';
            if (!name || !p?.settings || !validExamSettings(p.settings)) {
              report.errors.push({
                severity: 'error',
                code: 'PRESET_SCHEMA_ERROR',
                file: hit.path,
                location: `presets[${idx}]`,
                message: 'Mẫu đề (preset) thiếu tên hoặc cấu hình "settings" không hợp lệ.',
                suggestion: 'Kiểm tra các trường settings: count, duration, mode ("exam"|"practice"), shuffleQuestions, shuffleOptions, advanced, rules.',
              });
              return;
            }
            report.examPresets.push({
              name: name.slice(0, 80),
              settings: p.settings as ExamSettings,
              ...(typeof p.topic === 'string' && p.topic.trim() ? { topic: p.topic.trim() } : {}),
              sourceFile: hit.path,
            });
          });
        }
      }
    }
  }

  // 4. Documents (+ optional paired MindMap)
  if (manifest.documents !== undefined) {
    if (!Array.isArray(manifest.documents)) {
      report.errors.push({
        severity: 'error',
        code: 'MANIFEST_INVALID_DOCUMENTS',
        file: 'manifest.json',
        location: 'documents',
        message: 'Trường "documents" phải là mảng.',
        suggestion: 'Ví dụ: "documents": [{ "file": "docs/01.md", "title": "Chương 1", "topicIds": ["t1"], "mindmap": "mindmaps/01.mindmap.json" }].',
      });
    } else {
      manifest.documents.forEach((entry, idx) => {
        const hit = requireZipFile(entry?.file, `documents[${idx}].file`);
        const docTopics: string[] = [];
        if (Array.isArray(entry?.topics)) {
          for (const t of entry.topics) if (typeof t === 'string' && t.trim()) docTopics.push(t.trim());
        }
        if (Array.isArray(entry?.topicIds)) {
          entry.topicIds.forEach((tid, tIdx) => {
            const resolved = resolveTopicRef(tid, `documents[${idx}].topicIds[${tIdx}]`);
            if (resolved) docTopics.push(resolved);
          });
        }

        let mindmap: MindMapNode | undefined;
        let mindmapSource: StagedDocument['mindmapSource'] = 'none';
        let pairedMindmapFile: string | undefined;
        if (entry?.mindmap) {
          const mmHit = requireZipFile(entry.mindmap, `documents[${idx}].mindmap`);
          if (mmHit) {
            try {
              mindmap = parseMindMapJson(textDecoder.decode(mmHit.bytes));
              mindmapSource = 'manifest';
              pairedMindmapFile = mmHit.path;
            } catch (err) {
              report.errors.push({
                severity: 'error',
                code: 'MINDMAP_INVALID',
                file: mmHit.path,
                location: `documents[${idx}].mindmap`,
                message: `Sơ đồ tư duy không hợp lệ: ${(err as Error).message}`,
                suggestion: 'File mindmap JSON phải là đối tượng có "title" (chuỗi không rỗng), tùy chọn "summary" và mảng "children" đệ quy.',
              });
            }
          }
        }

        if (!hit) return;
        const { base, stem, ext } = splitPath(hit.path);
        const isMd = ext === 'md' || ext === 'markdown';
        const mdText = isMd ? textDecoder.decode(hit.bytes) : '';
        const heading = isMd ? extractMarkdownHeading(mdText) : null;
        const title = (entry.title?.trim() || heading || stem || base).slice(0, 140);

        if (!mindmap && isMd && mdText.trim()) {
          mindmap = markdownToMindMap(title, mdText);
          mindmapSource = 'markdown-auto';
        }

        const bytesCopy = new Uint8Array(hit.bytes.byteLength);
        bytesCopy.set(hit.bytes);
        report.documents.push({
          fileName: base,
          sourcePath: hit.path,
          title,
          mime: inferMime(ext),
          bytes: bytesCopy,
          size: bytesCopy.byteLength,
          topics: [...new Set(docTopics)],
          note: (entry.note ?? '').trim().slice(0, 500),
          ...(mindmap ? { mindmap } : {}),
          mindmapSource,
          ...(pairedMindmapFile ? { pairedMindmapFile } : {}),
        });
      });
    }
  }

  // 5. Standalone MindMaps
  if (manifest.mindmaps !== undefined) {
    if (!Array.isArray(manifest.mindmaps)) {
      report.errors.push({
        severity: 'error',
        code: 'MANIFEST_INVALID_MINDMAPS',
        file: 'manifest.json',
        location: 'mindmaps',
        message: 'Trường "mindmaps" phải là mảng.',
        suggestion: 'Ví dụ: "mindmaps": [{ "file": "mindmaps/01.mindmap.json", "title": "Sơ đồ Chương 1", "topicIds": ["t1"] }].',
      });
    } else {
      manifest.mindmaps.forEach((entry, idx) => {
        const hit = requireZipFile(entry?.file, `mindmaps[${idx}].file`);
        const mmTopics: string[] = [];
        if (Array.isArray(entry?.topics)) {
          for (const t of entry.topics) if (typeof t === 'string' && t.trim()) mmTopics.push(t.trim());
        }
        if (Array.isArray(entry?.topicIds)) {
          entry.topicIds.forEach((tid, tIdx) => {
            const resolved = resolveTopicRef(tid, `mindmaps[${idx}].topicIds[${tIdx}]`);
            if (resolved) mmTopics.push(resolved);
          });
        }
        if (!hit) return;
        try {
          const mindmap = parseMindMapJson(textDecoder.decode(hit.bytes));
          const { base } = splitPath(hit.path);
          const bytesCopy = new Uint8Array(hit.bytes.byteLength);
          bytesCopy.set(hit.bytes);
          report.documents.push({
            fileName: base,
            sourcePath: hit.path,
            title: (entry.title?.trim() || mindmap.title).slice(0, 140),
            mime: 'application/json',
            bytes: bytesCopy,
            size: bytesCopy.byteLength,
            topics: [...new Set(mmTopics)],
            note: '',
            mindmap,
            mindmapSource: 'standalone-json',
            pairedMindmapFile: hit.path,
          });
        } catch (err) {
          report.errors.push({
            severity: 'error',
            code: 'MINDMAP_INVALID',
            file: hit.path,
            location: `mindmaps[${idx}]`,
            message: `Sơ đồ tư duy không hợp lệ: ${(err as Error).message}`,
            suggestion: 'File mindmap JSON phải có "title" không rỗng, tùy chọn "summary" và mảng "children".',
          });
        }
      });
    }
  }

  const totalItems = report.bankQuestions.length + report.examSets.length + report.examPresets.length + report.documents.length;
  if (totalItems === 0 && report.errors.length === 0) {
    report.errors.push({
      severity: 'error',
      code: 'PACK_EMPTY',
      file: 'manifest.json',
      message: 'Gói Study Pack không khai báo dữ liệu nào (bank, exams, presets, documents, mindmaps đều trống).',
      suggestion: 'Khai báo ít nhất 1 mục trong manifest.json.',
    });
  }

  return finalizeReport(report);
}

function inspectLegacyBundle(
  manifest: Record<string, unknown>,
  files: Map<string, Uint8Array>,
  fileName: string,
): InspectedStudyPack {
  const report = makeEmptyReport(fileName, 'legacy-bundle');
  report.images = collectImagesFromZip(files);
  const manifestSub = typeof manifest.subject === 'string' ? manifest.subject.trim() : '';
  report.subjectName = manifestSub || splitPath(fileName).stem;
  report.hasExplicitSubject = !!manifestSub;
  report.warnings.push({
    severity: 'warning',
    code: 'LEGACY_BUNDLE_FORMAT',
    file: 'manifest.json',
    message: 'Gói này đang dùng định dạng cũ "exam-studio-bundle" (chỉ chứa ngân hàng câu hỏi).',
    suggestion: 'Bạn vẫn có thể nạp bình thường; sau khi nạp có thể dùng tab "Xuất gói" để xuất lại theo chuẩn Study Pack v1.',
  });

  const topicEntries = Array.isArray(manifest.topics) ? manifest.topics : [];
  for (let i = 0; i < topicEntries.length; i++) {
    const entry = topicEntries[i] as Record<string, unknown> | null;
    const rel = typeof entry?.file === 'string' ? normalizeZipPath(entry.file) : '';
    const topicName = typeof entry?.topic === 'string' ? entry.topic.trim() : undefined;
    if (topicName) report.topics.push(topicName);
    const bytes = rel ? files.get(rel) : undefined;
    if (!bytes) {
      report.errors.push({
        severity: 'error',
        code: 'MISSING_ZIP_ENTRY',
        file: 'manifest.json',
        location: `topics[${i}].file`,
        message: `Không tìm thấy file chủ đề "${rel}" trong ZIP.`,
        suggestion: 'Kiểm tra lại file trong thư mục topics/ của gói ZIP.',
      });
      continue;
    }
    const parsed = parseJsonStrict(bytes, rel, report.errors);
    if (!parsed.ok) continue;
    report.bankQuestions.push(...validateQuestionsPayload(parsed.value, rel, topicName, files, report.errors));
  }
  return finalizeReport(report);
}

function inspectLegacyAuto(files: Map<string, Uint8Array>, fileName: string): InspectedStudyPack {
  const report = makeEmptyReport(fileName, 'legacy-auto');
  report.images = collectImagesFromZip(files);
  report.warnings.push({
    severity: 'warning',
    code: 'LEGACY_NO_MANIFEST',
    file: fileName,
    message: 'Gói ZIP không có manifest.json chuẩn Study Pack v1 — đã tự động nhận diện theo cấu trúc thư mục.',
    suggestion: 'Kiểm tra kỹ bảng phân bổ Môn / Chủ đề / Mindmap bên dưới trước khi bấm Nạp. Khuyến nghị dùng mẫu Study Pack v1 cho các lần tạo bằng AI sau.',
  });

  interface LegacyDocEntry {
    path: string;
    dir: string;
    base: string;
    stem: string;
    ext: string;
    bytes: Uint8Array;
  }
  interface LegacyMindmapCandidate {
    path: string;
    dir: string;
    base: string;
    stem: string;
    bytes: Uint8Array;
    mindmap: MindMapNode;
    matchStem: string;
    chapterCode: string | null;
    matched: boolean;
  }

  const docEntries: LegacyDocEntry[] = [];
  const mmCandidates: LegacyMindmapCandidate[] = [];
  const sortedPaths = [...files.keys()].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' }));

  for (const path of sortedPaths) {
    const bytes = files.get(path)!;
    const { dir, base, stem, ext } = splitPath(path);
    const lowerPath = path.toLowerCase();
    if (lowerPath.startsWith('images/')) continue;

    if (ext === 'json') {
      const parsed = parseJsonStrict(bytes, path, report.errors);
      if (!parsed.ok) continue;
      const val = parsed.value;

      // 1. Backup / Subject wrapper JSON (e.g. co3011-exam-studio-backup.json)
      if (val && typeof val === 'object' && !Array.isArray(val) && Array.isArray((val as { subjects?: unknown[] }).subjects)) {
        const subjects = (val as { subjects: Record<string, unknown>[] }).subjects;
        if (!subjects.length) {
          report.errors.push({
            severity: 'error',
            code: 'BACKUP_NO_SUBJECTS',
            file: path,
            message: 'File backup JSON không có môn học nào trong mảng "subjects".',
            suggestion: 'Kiểm tra lại dữ liệu xuất trong file JSON.',
          });
          continue;
        }
        if (subjects.length > 1) {
          report.warnings.push({
            severity: 'warning',
            code: 'LEGACY_MULTI_SUBJECT',
            file: path,
            message: `File chứa ${subjects.length} môn học; gói Study Pack sẽ gộp câu hỏi vào môn đầu tiên ("${String(subjects[0]?.name ?? '')}").`,
            suggestion: 'Nên tách mỗi môn học thành 1 Study Pack riêng để quản lý gọn hơn.',
          });
        }
        const firstSub = subjects[0];
        if (!report.subjectName && typeof firstSub?.name === 'string' && firstSub.name.trim()) {
          report.subjectName = firstSub.name.trim();
          report.hasExplicitSubject = true;
        }
        for (const sub of subjects) {
          if (Array.isArray(sub?.topics)) {
            for (const t of sub.topics as Record<string, unknown>[]) {
              if (typeof t?.name === 'string' && t.name.trim()) report.topics.push(t.name.trim());
            }
          }
          if (Array.isArray(sub?.questions) && sub.questions.length) {
            report.bankQuestions.push(...validateQuestionsPayload(sub.questions, path, undefined, files, report.errors));
          }
        }
        continue;
      }

      // 2. Mindmap JSON (in mindmaps/ folder or matches MindMapNode shape with title + children/summary)
      const isInMindmapDir = /(?:^|\/)mindmaps?\//i.test(lowerPath) || /mind-?map/i.test(stem);
      if (isInMindmapDir) {
        try {
          const mindmap = parseMindMapJson(textDecoder.decode(bytes));
          mmCandidates.push({
            path, dir, base, stem, bytes, mindmap,
            matchStem: normalizeMatchStem(stem, true),
            chapterCode: extractChapterCode(stem),
            matched: false,
          });
        } catch (err) {
          report.errors.push({
            severity: 'error',
            code: 'MINDMAP_INVALID',
            file: path,
            message: `Sơ đồ tư duy không hợp lệ: ${(err as Error).message}`,
            suggestion: 'Kiểm tra lại JSON mindmap: cần có "title" không rỗng, tùy chọn "summary" và mảng "children".',
          });
        }
        continue;
      }

      // 3. ExamSet JSON (in exams/ folder or object with duration + questions)
      const isExamDir = /(?:^|\/)exams?\//i.test(lowerPath);
      if (isExamDir || (val && typeof val === 'object' && !Array.isArray(val) && typeof (val as { duration?: unknown }).duration === 'number' && Array.isArray((val as { questions?: unknown[] }).questions))) {
        const obj = val as Record<string, unknown>;
        const questions = validateQuestionsPayload(val, path, undefined, files, report.errors);
        if (questions.length) {
          report.examSets.push({
            name: (typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : stem).slice(0, 100),
            duration: typeof obj.duration === 'number' && obj.duration >= 0 && obj.duration <= 600 ? Math.round(obj.duration) : 60,
            questions,
            alsoAddToBank: false,
            sourceFile: path,
          });
        }
        continue;
      }

      // 4. Question bank JSON (array or { questions: [...] })
      if (Array.isArray(val) || (val && typeof val === 'object' && Array.isArray((val as { questions?: unknown[] }).questions))) {
        report.bankQuestions.push(...validateQuestionsPayload(val, path, undefined, files, report.errors));
        continue;
      }

      // 5. Fallback: try MindMapNode if object has title + (children or summary)
      if (val && typeof val === 'object' && !Array.isArray(val) && typeof (val as { title?: unknown }).title === 'string') {
        const maybeObj = val as { children?: unknown; summary?: unknown };
        if (Array.isArray(maybeObj.children) || typeof maybeObj.summary === 'string') {
          try {
            const mindmap = parseMindMapJson(textDecoder.decode(bytes));
            mmCandidates.push({
              path, dir, base, stem, bytes, mindmap,
              matchStem: normalizeMatchStem(stem, true),
              chapterCode: extractChapterCode(stem),
              matched: false,
            });
            continue;
          } catch {
            // Fall through to doc entry
          }
        }
      }

      docEntries.push({ path, dir, base, stem, ext, bytes });
    } else {
      docEntries.push({ path, dir, base, stem, ext, bytes });
    }
  }

  // Pair documents with mindmaps (Pass 1: exact stem, Pass 2: chapter code, Pass 3: same dir 1:1)
  const pairedByDoc = new Map<number, LegacyMindmapCandidate>();

  for (let i = 0; i < docEntries.length; i++) {
    const doc = docEntries[i];
    const docStem = normalizeMatchStem(doc.stem, false);
    let cand = mmCandidates.find(c => !c.matched && c.matchStem === docStem && c.dir === doc.dir);
    if (!cand) cand = mmCandidates.find(c => !c.matched && c.matchStem === docStem);
    if (cand) {
      cand.matched = true;
      pairedByDoc.set(i, cand);
    }
  }

  const unmatchedByCode = new Map<string, number[]>();
  for (let i = 0; i < docEntries.length; i++) {
    if (pairedByDoc.has(i)) continue;
    const code = extractChapterCode(docEntries[i].stem);
    if (!code) continue;
    const list = unmatchedByCode.get(code) ?? [];
    list.push(i);
    unmatchedByCode.set(code, list);
  }
  for (const [code, docIndices] of unmatchedByCode.entries()) {
    if (docIndices.length !== 1) continue;
    const codeCands = mmCandidates.filter(c => !c.matched && c.chapterCode === code);
    if (codeCands.length === 1) {
      codeCands[0].matched = true;
      pairedByDoc.set(docIndices[0], codeCands[0]);
    }
  }

  const unmatchedByDir = new Map<string, number[]>();
  for (let i = 0; i < docEntries.length; i++) {
    if (pairedByDoc.has(i)) continue;
    if (!docEntries[i].dir) continue;
    const list = unmatchedByDir.get(docEntries[i].dir) ?? [];
    list.push(i);
    unmatchedByDir.set(docEntries[i].dir, list);
  }
  for (const [dir, docIndices] of unmatchedByDir.entries()) {
    if (docIndices.length !== 1) continue;
    const dirCands = mmCandidates.filter(c => !c.matched && c.dir === dir);
    if (dirCands.length === 1) {
      dirCands[0].matched = true;
      pairedByDoc.set(docIndices[0], dirCands[0]);
    }
  }

  for (let i = 0; i < docEntries.length; i++) {
    const doc = docEntries[i];
    const paired = pairedByDoc.get(i);
    const isMd = doc.ext === 'md' || doc.ext === 'markdown';
    const mdText = isMd ? textDecoder.decode(doc.bytes) : '';
    const heading = isMd ? extractMarkdownHeading(mdText) : null;
    const meta = isMd ? extractMarkdownMetadata(mdText) : { topics: [] };
    if (!report.subjectName && meta.subject) {
      report.subjectName = meta.subject;
      report.hasExplicitSubject = true;
    }
    const title = (heading || doc.stem || doc.base).slice(0, 140);

    let mindmap: MindMapNode | undefined;
    let mindmapSource: StagedDocument['mindmapSource'] = 'none';
    let pairedMindmapFile: string | undefined;
    if (paired) {
      mindmap = paired.mindmap;
      mindmapSource = 'paired-json';
      pairedMindmapFile = paired.path;
    } else if (isMd && mdText.trim()) {
      mindmap = markdownToMindMap(title, mdText);
      mindmapSource = 'markdown-auto';
    }

    const bytesCopy = new Uint8Array(doc.bytes.byteLength);
    bytesCopy.set(doc.bytes);
    report.documents.push({
      fileName: doc.base,
      sourcePath: doc.path,
      title,
      mime: inferMime(doc.ext),
      bytes: bytesCopy,
      size: bytesCopy.byteLength,
      topics: meta.topics,
      note: '',
      ...(mindmap ? { mindmap } : {}),
      mindmapSource,
      ...(pairedMindmapFile ? { pairedMindmapFile } : {}),
    });
  }

  for (const cand of mmCandidates) {
    if (cand.matched) continue;
    const bytesCopy = new Uint8Array(cand.bytes.byteLength);
    bytesCopy.set(cand.bytes);
    report.documents.push({
      fileName: cand.base,
      sourcePath: cand.path,
      title: cand.mindmap.title.slice(0, 140),
      mime: 'application/json',
      bytes: bytesCopy,
      size: bytesCopy.byteLength,
      topics: [],
      note: '',
      mindmap: cand.mindmap,
      mindmapSource: 'standalone-json',
      pairedMindmapFile: cand.path,
    });
  }

  if (!report.subjectName) {
    report.subjectName = splitPath(fileName).stem || 'Môn học mới';
  }

  const totalItems = report.bankQuestions.length + report.examSets.length + report.examPresets.length + report.documents.length;
  if (totalItems === 0 && report.errors.length === 0) {
    report.errors.push({
      severity: 'error',
      code: 'PACK_EMPTY',
      file: fileName,
      message: 'Không tìm thấy dữ liệu học liệu hợp lệ nào trong file ZIP.',
      suggestion: 'Hãy đóng gói câu hỏi (.json), tài liệu (.md/.pdf/...) hoặc mindmap (.json) theo chuẩn Study Pack v1.',
    });
  }

  return finalizeReport(report);
}

/**
 * Builds a structured AI repair prompt from validation errors so the user can copy-paste
 * directly to ChatGPT/Claude/Gemini to fix the ZIP pack.
 */
export function buildAiErrorRepairPrompt(pack: InspectedStudyPack): string {
  const lines: string[] = [
    `Gói học liệu "${pack.fileName}" bị hệ thống kiểm thử chặt (Strict Validator) của Exam Studio từ chối nạp do phát hiện ${pack.errors.length} lỗi.`,
    '',
    'Hãy sửa TẤT CẢ các lỗi dưới đây và xuất lại gói `.zip` đúng chuẩn **Exam Studio Study Pack v1**:',
    '',
    '### Danh sách lỗi cần sửa',
  ];

  pack.errors.forEach((err, i) => {
    const loc = err.location ? ` (${err.location})` : '';
    lines.push(`${i + 1}. **[${err.code}]** \`${err.file}\`${loc}`);
    lines.push(`   - **Nguyên nhân**: ${err.message}`);
    lines.push(`   - **Đề xuất sửa**: ${err.suggestion}`);
  });

  if (pack.warnings.length) {
    lines.push('', '### Cảnh báo kèm theo');
    pack.warnings.forEach((w, i) => {
      lines.push(`${i + 1}. [${w.code}] \`${w.file}\`: ${w.message}`);
    });
  }

  lines.push(
    '',
    '### Quy chuẩn bắt buộc của Exam Studio Study Pack v1',
    '- File `manifest.json` ở thư mục gốc với `"format": "exam-studio-study-pack"`, `"version": 1`, `"subject": { "name": "..." }`.',
    '- Mọi đường dẫn trong `manifest.json` phải tồn tại chính xác bên trong file `.zip` (phân biệt chữ hoa/thường).',
    '- Câu hỏi trắc nghiệm: `question` (chuỗi không rỗng), `options` (mảng 2–12 chuỗi không rỗng), `answer` (số nguyên **0-based**: 0 = A, 1 = B...), `difficulty` (`"easy" | "medium" | "hard"`), `topic` (chuỗi).',
    '- Ảnh đính kèm: đặt trong `images/` và tham chiếu bằng đường dẫn tương đối `"images/ten-anh.png"`.',
    '- Sơ đồ tư duy (Mindmap JSON): đối tượng `{ "title": "...", "summary": "...", "children": [...] }` hợp lệ, không thừa dấu phẩy.',
  );

  return lines.join('\n');
}

export interface StudyPackExportResult {
  zipBytes: Uint8Array;
  fileName: string;
  stats: {
    bankCount: number;
    examSetCount: number;
    presetCount: number;
    docCount: number;
    mindmapCount: number;
    imageCount: number;
  };
}

/**
 * Exports a subject into a standard Exam Studio Study Pack v1 `.zip`,
 * filtered strictly by the user's selected category boxes.
 */
export async function buildStudyPackZip(params: {
  subject: Subject;
  examSets: ExamSet[];
  examPresets: ExamPreset[];
  documents: Array<{ doc: LibraryDocument; bytes?: Uint8Array }>;
  selection: PackExportSelection;
  resolveImageBytes?: (rawSrc: string) => Promise<{ relPath: string; bytes: Uint8Array } | null>;
}): Promise<StudyPackExportResult> {
  const { subject, examSets, examPresets, documents, selection, resolveImageBytes } = params;
  const entries: ZipEntryInput[] = [];
  const zipImages = new Map<string, Uint8Array>();
  const resolvedSrc = new Map<string, string>();

  const rewriteImageSrc = async (raw: string): Promise<string> => {
    const trimmed = raw.trim();
    if (!trimmed) return trimmed;
    const cached = resolvedSrc.get(trimmed);
    if (cached !== undefined) return cached;
    if (resolveImageBytes) {
      const resolved = await resolveImageBytes(trimmed);
      if (resolved) {
        zipImages.set(resolved.relPath, resolved.bytes);
        resolvedSrc.set(trimmed, resolved.relPath);
        return resolved.relPath;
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
    for (const s of srcs) map.set(s, await rewriteImageSrc(s));
    return html.replace(/(<img\b[^>]*\bsrc\s*=\s*)(?:"([^"]+)"|'([^']+)')/gi, (full, prefix: string, dq?: string, sq?: string) => {
      const quote = dq !== undefined ? '"' : "'";
      const raw = (dq ?? sq ?? '').trim();
      const replaced = map.get(raw);
      return replaced ? `${prefix}${quote}${replaced}${quote}` : full;
    });
  };

  const prepareQuestion = async (q: Question): Promise<Omit<Question, 'storageKey'>> => {
    const { storageKey: _storageKey, ...rest } = structuredClone(q);
    if (rest.image) rest.image = await rewriteImageSrc(rest.image);
    if (rest.images) {
      for (const slot of ['image1', 'image2'] as const) {
        const img = rest.images[slot];
        if (img?.src) img.src = await rewriteImageSrc(img.src);
      }
    }
    if (rest.group?.image) rest.group.image = await rewriteImageSrc(rest.group.image);
    if (rest.group?.passage) rest.group.passage = await rewriteHtml(rest.group.passage);
    rest.question = await rewriteHtml(rest.question);
    rest.explanation = await rewriteHtml(rest.explanation);
    rest.options = await Promise.all(rest.options.map(opt => rewriteHtml(opt)));
    return rest;
  };

  // Build canonical topic list with short IDs
  const topicNames = new Set<string>(topicsOf(subject).map(t => t.name));
  for (const { doc } of documents) {
    for (const t of doc.topics) if (t.trim()) topicNames.add(t.trim());
  }
  const manifestTopics: StudyPackManifestTopic[] = [];
  const topicIdByName = new Map<string, string>();
  let tIdx = 1;
  for (const name of topicNames) {
    const id = `t${tIdx++}`;
    topicIdByName.set(name, id);
    manifestTopics.push({ id, name });
  }

  const manifest: StudyPackManifest = {
    format: STUDY_PACK_FORMAT,
    version: STUDY_PACK_VERSION,
    exportedAt: new Date().toISOString(),
    subject: { name: subject.name },
    topics: manifestTopics,
  };

  let bankCount = 0;
  let examSetCount = 0;
  let presetCount = 0;
  let docCount = 0;
  let mindmapCount = 0;

  const bankTopicFilter = selection.bankTopics ? new Set(selection.bankTopics) : null;
  const examSetFilter = selection.examSetIds ? new Set(selection.examSetIds) : null;
  const presetFilter = selection.presetIds ? new Set(selection.presetIds) : null;
  const docIdFilter = selection.documentIds ? new Set(selection.documentIds) : null;
  const mmDocIdFilter = selection.mindmapDocIds ? new Set(selection.mindmapDocIds) : null;

  // 1. Bank
  if (selection.bank && subject.questions.length) {
    const byTopic = new Map<string, Omit<Question, 'storageKey'>[]>();
    for (const q of subject.questions) {
      const tName = (q.topic || 'Chủ đề chung').trim() || 'Chủ đề chung';
      if (bankTopicFilter && !bankTopicFilter.has(tName)) continue;
      const prepared = await prepareQuestion(q);
      if (!topicIdByName.has(tName)) {
        const id = `t${tIdx++}`;
        topicIdByName.set(tName, id);
        manifestTopics.push({ id, name: tName });
      }
      const list = byTopic.get(tName) ?? [];
      list.push(prepared);
      byTopic.set(tName, list);
    }
    const usedSlugs = new Set<string>();
    const bankEntries: StudyPackManifestBankEntry[] = [];
    for (const [topicName, list] of byTopic.entries()) {
      const base = slugifyFileName(topicName, 'chu-de');
      let slug = base;
      let suffix = 2;
      while (usedSlugs.has(slug)) slug = `${base}-${suffix++}`;
      usedSlugs.add(slug);
      const rel = `bank/${slug}.json`;
      entries.push({ name: rel, data: JSON.stringify(list, null, 2) });
      bankEntries.push({ file: rel, topicId: topicIdByName.get(topicName) });
      bankCount += list.length;
    }
    if (bankEntries.length) manifest.bank = bankEntries;
  }

  // 2. Exam Sets
  if (selection.exams && examSets.length) {
    const usedSlugs = new Set<string>();
    const examEntries: StudyPackManifestExamEntry[] = [];
    for (const set of examSets) {
      if (!set.questions.length) continue;
      if (examSetFilter && !examSetFilter.has(set.id)) continue;
      const base = slugifyFileName(set.name, 'ma-de');
      let slug = base;
      let suffix = 2;
      while (usedSlugs.has(slug)) slug = `${base}-${suffix++}`;
      usedSlugs.add(slug);
      const rel = `exams/${slug}.json`;
      const preparedQuestions = await Promise.all(set.questions.map(prepareQuestion));
      entries.push({
        name: rel,
        data: JSON.stringify({
          name: set.name,
          duration: set.duration,
          questions: preparedQuestions,
        }, null, 2),
      });
      examEntries.push({
        file: rel,
        name: set.name,
        duration: set.duration,
        alsoAddToBank: false,
      });
      examSetCount++;
    }
    if (examEntries.length) manifest.exams = examEntries;
  }

  // 3. Exam Presets
  if (selection.presets && examPresets.length) {
    const filteredPresets = presetFilter ? examPresets.filter(p => presetFilter.has(p.id)) : examPresets;
    if (filteredPresets.length) {
      const rel = 'presets/presets.json';
      const payload = filteredPresets.map(p => ({
        name: p.name,
        settings: p.settings,
        ...(p.topic ? { topic: p.topic } : {}),
      }));
      entries.push({ name: rel, data: JSON.stringify(payload, null, 2) });
      manifest.presets = rel;
      presetCount = payload.length;
    }
  }

  // 4. Documents & Mindmaps
  const usedDocNames = new Set<string>();
  const usedMmNames = new Set<string>();
  const exportedMmDocIds = new Set<string>();

  if (selection.documents && documents.length) {
    const docEntries: StudyPackManifestDocEntry[] = [];
    for (const { doc, bytes } of documents) {
      if (!bytes) continue;
      if (docIdFilter && !docIdFilter.has(doc.id)) continue;
      const { stem, ext } = splitPath(doc.fileName);
      const safeStem = slugifyFileName(stem || doc.title, 'tai-lieu');
      let name = ext ? `${safeStem}.${ext}` : safeStem;
      let suffix = 2;
      while (usedDocNames.has(name)) name = ext ? `${safeStem}-${suffix++}.${ext}` : `${safeStem}-${suffix++}`;
      usedDocNames.add(name);
      const rel = `docs/${name}`;
      entries.push({ name: rel, data: bytes });

      let mmRel: string | undefined;
      const includeThisMm = selection.mindmaps && !!doc.mindmap && (!mmDocIdFilter || mmDocIdFilter.has(doc.id));
      if (includeThisMm && doc.mindmap) {
        let mmName = `${safeStem}.mindmap.json`;
        let mmSuffix = 2;
        while (usedMmNames.has(mmName)) mmName = `${safeStem}-${mmSuffix++}.mindmap.json`;
        usedMmNames.add(mmName);
        mmRel = `mindmaps/${mmName}`;
        entries.push({ name: mmRel, data: JSON.stringify(doc.mindmap, null, 2) });
        exportedMmDocIds.add(doc.id);
        mindmapCount++;
      }

      const topicIds = doc.topics.map(t => topicIdByName.get(t)).filter((id): id is string => !!id);
      docEntries.push({
        file: rel,
        title: doc.title,
        ...(topicIds.length ? { topicIds } : {}),
        ...(doc.note ? { note: doc.note } : {}),
        ...(mmRel ? { mindmap: mmRel } : {}),
      });
      docCount++;
    }
    if (docEntries.length) manifest.documents = docEntries;
  }

  if (selection.mindmaps && documents.length) {
    // Export any selected mindmaps whose parent document wasn't exported
    const mmEntries: StudyPackManifestMindmapEntry[] = [];
    for (const { doc } of documents) {
      if (!doc.mindmap || exportedMmDocIds.has(doc.id)) continue;
      if (mmDocIdFilter && !mmDocIdFilter.has(doc.id)) continue;
      const safeStem = slugifyFileName(doc.title || doc.fileName, 'mindmap');
      let mmName = `${safeStem}.mindmap.json`;
      let mmSuffix = 2;
      while (usedMmNames.has(mmName)) mmName = `${safeStem}-${mmSuffix++}.mindmap.json`;
      usedMmNames.add(mmName);
      const mmRel = `mindmaps/${mmName}`;
      entries.push({ name: mmRel, data: JSON.stringify(doc.mindmap, null, 2) });
      const topicIds = doc.topics.map(t => topicIdByName.get(t)).filter((id): id is string => !!id);
      mmEntries.push({
        file: mmRel,
        title: doc.title,
        ...(topicIds.length ? { topicIds } : {}),
      });
      mindmapCount++;
    }
    if (mmEntries.length) manifest.mindmaps = mmEntries;
  }

  for (const [relPath, bytes] of zipImages.entries()) {
    entries.push({ name: relPath, data: bytes });
  }

  entries.unshift({
    name: 'manifest.json',
    data: JSON.stringify(manifest, null, 2),
  });

  const zipBytes = createZip(entries);
  const fileName = `${slugifyFileName(subject.name, 'study-pack')}-study-pack.zip`;
  return {
    zipBytes,
    fileName,
    stats: {
      bankCount,
      examSetCount,
      presetCount,
      docCount,
      mindmapCount,
      imageCount: zipImages.size,
    },
  };
}

/**
 * Generates a 100% valid reference Study Pack v1 `.zip` template that passes Strict Validation.
 */
export function buildStudyPackTemplateZip(): { zipBytes: Uint8Array; fileName: string } {
  const manifest: StudyPackManifest = {
    format: STUDY_PACK_FORMAT,
    version: STUDY_PACK_VERSION,
    exportedAt: new Date().toISOString(),
    subject: {
      name: 'CO3011 - Quản lý Dự án Phần mềm (Mẫu)',
      code: 'CO3011',
    },
    topics: [
      { id: 't1', name: 'Chương 1: Tổng quan Quản lý Dự án Phần mềm' },
      { id: 't2', name: 'Chương 2: Lập kế hoạch & Ước lượng' },
    ],
    bank: [
      { file: 'bank/01-tong-quan.json', topicId: 't1' },
    ],
    exams: [
      { file: 'exams/de-mau-giua-ky.json', name: 'Đề mẫu giữa kỳ (Template)', duration: 45, alsoAddToBank: false },
    ],
    presets: 'presets/presets.json',
    documents: [
      {
        file: 'docs/01-tong-quan.md',
        title: 'Chương 1: Tổng quan QLDAPM',
        topicIds: ['t1'],
        note: 'Tài liệu mẫu chuẩn Study Pack v1',
        mindmap: 'mindmaps/01-tong-quan.mindmap.json',
      },
    ],
  };

  const sampleBank = [
    {
      topic: 'Chương 1: Tổng quan Quản lý Dự án Phần mềm',
      difficulty: 'easy',
      question: 'Theo Fred Brooks, đặc tính nào của phần mềm khiến tiến độ khó quan sát trực tiếp bằng mắt thường?',
      options: [
        'Invisibility (Tính vô hình)',
        'Flexibility (Tính linh hoạt)',
        'Conformity (Tính tuân thủ)',
        'Portability (Tính khả chuyển)',
      ],
      answer: 0,
      explanation: 'Invisibility (tính vô hình) khiến tiến độ phần mềm khó đo đạc trực quan nếu không có milestone và deliverables cụ thể.',
    },
    {
      topic: 'Chương 1: Tổng quan Quản lý Dự án Phần mềm',
      difficulty: 'medium',
      question: 'Hoạt động nào cần được thực hiện TRƯỚC khi lập kế hoạch chi tiết dự án (Project Planning)?',
      options: [
        'Project Execution',
        'Feasibility Study (Nghiên cứu khả thi)',
        'Acceptance Testing',
        'Contract Closure',
      ],
      answer: 1,
      explanation: 'Cần đánh giá khả thi (Feasibility Study) để chắc chắn dự án đáng làm trước khi tốn chi phí lập kế hoạch chi tiết.',
    },
  ];

  const sampleExam = {
    name: 'Đề mẫu giữa kỳ (Template)',
    duration: 45,
    questions: [
      {
        topic: 'Chương 2: Lập kế hoạch & Ước lượng',
        difficulty: 'medium',
        question: 'Trong phương pháp Step Wise, sản phẩm nào được xây dựng trước để suy ra mạng lưới hoạt động?',
        options: [
          'PBS (Product Breakdown Structure) và PFD (Product Flow Diagram)',
          'Biểu đồ Gantt chi tiết theo ngày',
          'Hợp đồng thanh lý dự án',
          'Báo cáo nghiệm thu cuối kỳ',
        ],
        answer: 0,
        explanation: 'Step 4 của Step Wise phân rã sản phẩm (PBS), lập luồng phụ thuộc sản phẩm (PFD) rồi mới suy ra Activity Network.',
      },
    ],
  };

  const samplePresets = [
    {
      name: 'Ôn nhanh 20 câu',
      settings: {
        count: 20,
        duration: 30,
        mode: 'practice',
        shuffleQuestions: true,
        shuffleOptions: true,
        advanced: false,
        rules: [{ topic: '*', difficulty: '*', count: 20 }],
      },
    },
  ];

  const sampleDoc = `# Chương 1: Tổng quan Quản lý Dự án Phần mềm

## 1. 4 đặc tính của dự án phần mềm (Fred Brooks)
- **Invisibility**: Tiến độ khó nhìn thấy trực tiếp → cần milestone rõ ràng.
- **Complexity**: Độ phức tạp cao trên mỗi đơn vị chi phí.
- **Conformity**: Phải tuân theo quy trình tổ chức và luật lệ con người.
- **Flexibility**: Dễ bị ép sửa đổi → nguy cơ trượt phạm vi (*scope creep*).

## 2. Quy trình cốt lõi
1. Feasibility Study (*Is it worth doing?*)
2. Planning (*How do we do it?*)
3. Project Execution (*Do it!*)
`;

  const sampleMindmap: MindMapNode = {
    title: 'Chương 1: Tổng quan QLDAPM',
    summary: 'Các đặc tính cốt lõi của dự án phần mềm và 3 giai đoạn quản lý chính.',
    children: [
      {
        title: '4 đặc tính phần mềm (Brooks)',
        summary: 'Lý do quản lý dự án phần mềm khác dự án kỹ thuật truyền thống.',
        children: [
          { title: 'Invisibility', summary: 'Khó thấy tiến độ thực tế → cần milestone kiểm chứng được.' },
          { title: 'Complexity', summary: 'Độ phức tạp trạng thái rất cao.' },
          { title: 'Conformity', summary: 'Phải uốn theo quy trình con người.' },
          { title: 'Flexibility', summary: 'Dễ bị yêu cầu thay đổi phút chót (scope creep).' },
        ],
      },
      {
        title: '3 giai đoạn cốt lõi',
        summary: 'Thứ tự bắt buộc từ đánh giá khả thi đến thực thi.',
        children: [
          { title: 'Feasibility Study', summary: 'Đánh giá có đáng làm không trước khi lập kế hoạch.' },
          { title: 'Planning', summary: 'Lập kế hoạch phạm vi, tiến độ, nguồn lực và rủi ro.' },
          { title: 'Execution', summary: 'Triển khai, giám sát và điều chỉnh.' },
        ],
      },
    ],
  };

  const readme = `EXAM STUDIO STUDY PACK v1 — TEMPLATE CHUẨN
========================================
1. Giữ nguyên manifest.json ở thư mục gốc của file .zip với:
   "format": "exam-studio-study-pack", "version": 1
2. Các thư mục tùy chọn (có thể chỉ giữ phần bạn cần):
   - bank/*.json      : Ngân hàng câu hỏi trắc nghiệm
   - exams/*.json     : Đề mẫu / Mã đề luyện riêng
   - presets/*.json   : Cấu hình ma trận đề mẫu
   - docs/*           : Tài liệu ôn tập (.md, .pdf, .docx, .txt, ...)
   - mindmaps/*.json  : Sơ đồ tư duy dạng cây MindMapNode
   - images/*         : Ảnh đính kèm dùng chung
3. Nén tất cả thành 1 file .zip và kéo thả vào Workspace "Gói học liệu (.zip)" trong Exam Studio.
`;

  const zipBytes = createZip([
    { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    { name: 'bank/01-tong-quan.json', data: JSON.stringify(sampleBank, null, 2) },
    { name: 'exams/de-mau-giua-ky.json', data: JSON.stringify(sampleExam, null, 2) },
    { name: 'presets/presets.json', data: JSON.stringify(samplePresets, null, 2) },
    { name: 'docs/01-tong-quan.md', data: sampleDoc },
    { name: 'mindmaps/01-tong-quan.mindmap.json', data: JSON.stringify(sampleMindmap, null, 2) },
    { name: 'README.txt', data: readme },
  ]);

  return { zipBytes, fileName: 'exam-studio-study-pack-v1-template.zip' };
}

/**
 * Generates a ready-to-paste AI prompt that produces a 100% valid Study Pack v1 ZIP.
 */
export function buildStudyPackAiPrompt(options: {
  scope: PackAiPromptScope;
  subjectName?: string;
  topics?: string[];
}): string {
  const subjectLine = options.subjectName?.trim() || '<Điền tên môn học, ví dụ: CO3011 - Quản lý Dự án Phần mềm>';
  const topicsBlock = options.topics?.length
    ? options.topics.map((t, i) => `    { "id": "t${i + 1}", "name": ${JSON.stringify(t)} }`).join(',\n')
    : `    { "id": "t1", "name": "Chủ đề 1: ..." },\n    { "id": "t2", "name": "Chủ đề 2: ..." }`;

  const includeBank = options.scope === 'full' || options.scope === 'bank_exams';
  const includeDocs = options.scope === 'full' || options.scope === 'docs_mindmaps';

  const sections: string[] = [
    `Hãy đóng gói toàn bộ học liệu cho môn "${subjectLine}" từ tài liệu tôi đính kèm thành 1 file .zip theo đúng chuẩn **Exam Studio Study Pack v1** (hệ thống có Strict Validator nên tuyệt đối tuân thủ schema bên dưới).`,
    '',
    '### 1. Cấu trúc thư mục trong file `.zip`',
    '```text',
    'study-pack.zip',
    '├── manifest.json                 # BẮT BUỘC ở thư mục gốc',
    ...(includeBank ? [
      '├── bank/                         # Ngân hàng câu hỏi chia theo chủ đề (.json)',
      '├── exams/                        # Đề mẫu / Mã đề luyện riêng (.json)',
      '├── presets/presets.json          # (Tùy chọn) Ma trận mẫu đề',
    ] : []),
    ...(includeDocs ? [
      '├── docs/                         # Tài liệu tổng hợp (.md)',
      '├── mindmaps/                     # Sơ đồ tư duy tương ứng (*.mindmap.json)',
    ] : []),
    '└── images/                       # (Nếu có ảnh) Tham chiếu bằng "images/ten-anh.png"',
    '```',
    '',
    '### 2. Schema `manifest.json` (BẮT BUỘC)',
    '```json',
    '{',
    `  "format": "${STUDY_PACK_FORMAT}",`,
    `  "version": ${STUDY_PACK_VERSION},`,
    `  "subject": { "name": ${JSON.stringify(subjectLine)} },`,
    '  "topics": [',
    topicsBlock,
    '  ],',
    ...(includeBank ? [
      '  "bank": [',
      '    { "file": "bank/01-chu-de-1.json", "topicId": "t1" }',
      '  ],',
      '  "exams": [',
      '    { "file": "exams/de-giua-ky.json", "name": "Đề giữa kỳ mẫu", "duration": 60, "alsoAddToBank": false }',
      '  ],',
    ] : []),
    ...(includeDocs ? [
      '  "documents": [',
      '    {',
      '      "file": "docs/01-chu-de-1.md",',
      '      "title": "Chương 1: ...",',
      '      "topicIds": ["t1"],',
      '      "mindmap": "mindmaps/01-chu-de-1.mindmap.json"',
      '    }',
      '  ]',
    ] : []),
    '}',
    '```',
  ];

  if (includeBank) {
    sections.push(
      '',
      '### 3. Schema câu hỏi trong `bank/*.json` và `exams/*.json`',
      '- `bank/*.json` là mảng câu hỏi `[...]`. `exams/*.json` là `{ "name": "...", "duration": 60, "questions": [...] }`.',
      '- Mỗi câu hỏi gồm:',
      '```json',
      '{',
      '  "topic": "Tên chủ đề khớp với manifest.topics",',
      '  "difficulty": "easy | medium | hard",',
      '  "question": "Nội dung câu hỏi (hỗ trợ LaTeX \\\\(...\\\\))",',
      '  "options": ["Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D"],',
      '  "answer": 0,',
      '  "explanation": "Giải thích chi tiết vì sao đúng."',
      '}',
      '```',
      '- **QUAN TRỌNG**: `answer` là chỉ số **0-based** (0 = A, 1 = B, 2 = C, 3 = D). Không dùng chuỗi "A"/"B".',
    );
  }

  if (includeDocs) {
    sections.push(
      '',
      `### ${includeBank ? '4' : '3'}. Schema Tài liệu (\`docs/*.md\`) & Mindmap (\`mindmaps/*.mindmap.json\`)`,
      '- Mỗi tài liệu `.md` trình bày rõ ràng bằng Markdown (`#`, `##`, bảng, công thức, mục lưu ý ra thi).',
      '- Mỗi file mindmap là 1 JSON hợp lệ đúng 3 trường `title`, `summary`, `children` (đệ quy tối đa 14 cấp):',
      '```json',
      '{',
      '  "title": "Tiêu đề chương",',
      '  "summary": "Tóm tắt 1-2 câu",',
      '  "children": [',
      '    { "title": "Nhánh 1", "summary": "Ý chính", "children": [{ "title": "Ý con", "summary": "Chi tiết" }] }',
      '  ]',
      '}',
      '```',
    );
  }

  sections.push(
    '',
    '### Quy tắc kiểm tra trước khi nén `.zip`',
    '1. Mọi file khai báo trong `manifest.json` phải tồn tại chính xác trong `.zip` (không sai chính tả, không sai hoa/thường).',
    '2. Toàn bộ JSON mã hóa UTF-8, hợp lệ cú pháp (không thừa dấu phẩy cuối).',
    '3. Mọi `topicId` trong `bank` và `documents` phải khớp với `id` đã khai báo trong `manifest.topics`.',
    '4. Không có file ảnh bị thiếu nếu câu hỏi có trường `image`.',
  );

  return sections.join('\n');
}
