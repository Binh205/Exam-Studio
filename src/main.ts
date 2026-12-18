import './style.css';
import hljs from 'highlight.js/lib/common';
import rust from 'highlight.js/lib/languages/rust';
import { createAttempt, examRules, instantiate, matches, normalizeQuestionImport, normalizeQuestions, QuestionGenerationError, QuestionImportError, retryMissedQuestions, selectQuestions, stats, validateBackup } from './engine';
import { desktop, emptyData, invoke, openStorage, readData, updateData } from './storage';
import { version as appVersion } from '../package.json';
import type { AppData, Attempt, CustomFont, ErrorNotice, ExamPreset, ExamSet, ExamSettings, Question, QuestionGroup, Subject } from './types';
import { codeSlots, imageSlots, legacyQuestionToEditorFields, plainTextFromHtml, questionCode, questionImages, renderProse, renderRichHtml, usedAttachments, type Attachment } from './content';
import { allFontOptions, applyAppFont, DEFAULT_FONT_FAMILY, registerCustomFonts, sanitizeFontName } from './fonts';
import { mountQuestionEditor, type QuestionEditorController } from './editor';
import { buildDevSeedData, DEV_SEED_BULK_MARKER, DEV_SEED_PPL_SUBJECT_ID, DEV_SEED_SUBJECT_ID, seedDevLibraryDocuments } from './devSeed';
import { buildStarterSampleData, seedStarterLibraryDocuments, STARTER_SUBJECT_ID } from './starterSeed';
import { closeCustomSelect, enhanceSelects } from './select';
import { addLibraryFile, buildAiPromptFromDocuments, deleteLibraryDocumentsForever, documentKindLabel, formatFileSize, getDocumentBlob, listLibraryDocuments, openDocumentNative, restoreLibraryDocuments, saveLibraryDocument, trashLibraryDocuments, updateLibraryDocumentBytes, type DocumentKind, type LibraryDocument } from './library';
import { prepareLibraryImports, type PreparedLibraryBatch } from './libraryZip';
import { docxBytesToMarkdownAndHtml } from './docFormats';
import { mountDocumentWorkspace, type DocumentEditorController, type DocumentWorkspaceMode } from './docWorkspace';
import { buildMindMapAiPrompt, countMindMapNodes, markdownToMindMap, mountMindMapViewer, parseMindMapJson, type MindMapController } from './mindmap';
import { nameKey, topicsOf, renameSubject, renameTopic, subjectById } from './catalog';
import { validExamSettings } from './presets';
import { findBankDuplicates, findDuplicatesForQuestion, findImportDuplicates, type BankDuplicatePair, type DuplicateMatch } from './duplicates';
import { average, dashboardResults, dateRange, inRange, previousRange, topicResults, type DateRange, type Result, type ResultMode } from './dashboard';
import { readZip } from './zip';
import { getCachedMediaUrl, hydrateMediaImages, isMediaUri, localizeImportPayloadImages, resolveMediaDisplayUrl } from './media';
import { buildSubjectZipBundle } from './bundle';

hljs.registerLanguage('rust', rust);
const highlightCache = new Map<string, string>();
function highlightCodeCached(code: string): string {
  if (code.length >= 20000) return esc(code);
  const cached = highlightCache.get(code);
  if (cached !== undefined) return cached;
  const highlighted = hljs.highlightAuto(code).value;
  if (highlightCache.size >= 500) highlightCache.clear();
  highlightCache.set(code, highlighted);
  return highlighted;
}
const root = document.querySelector<HTMLDivElement>('#app')!;
let data: AppData = emptyData();
const mainViews = { dashboard: 'Dashboard', setup: 'Tạo đề', bank: 'Ngân hàng', library: 'Tài liệu', history: 'Lịch sử', feedback: 'Góp ý' } as const;
let view: keyof typeof mainViews | 'exam' | 'review' = 'dashboard';
let reviewReturn: 'history' | 'dashboard' = 'history';
let subjectId = '';
let recentSubjectIds: string[] = (() => {
  try {
    const parsed = JSON.parse(preference('recent-subjects', '[]'));
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
})();
function touchRecentSubject(id: string) {
  if (!id) return;
  recentSubjectIds = [id, ...recentSubjectIds.filter(item => item !== id)].slice(0, 20);
  setPreference('recent-subjects', JSON.stringify(recentSubjectIds));
}
function recentSubjects(limit = 4): Subject[] {
  const byId = new Map(data.subjects.map(s => [s.id, s]));
  const ordered: Subject[] = [];
  const seen = new Set<string>();
  for (const id of [subjectId, ...recentSubjectIds]) {
    const s = byId.get(id);
    if (s && !seen.has(s.id)) {
      seen.add(s.id);
      ordered.push(s);
      if (ordered.length === limit) return ordered;
    }
  }
  for (const s of data.subjects) {
    if (!seen.has(s.id)) {
      seen.add(s.id);
      ordered.push(s);
      if (ordered.length === limit) break;
    }
  }
  return ordered;
}
let reviewId = '';
let reviewIndex = 0;
let questionFilter = 'all';
let query = '';
let difficultyFilter = '*';
let historyQuery = '';
let historySubjectId = '';
let historyMode = 'all';
let historySort: 'newest' | 'oldest' | 'score-desc' | 'score-asc' = 'newest';
let libraryDocs: LibraryDocument[] = [];
let libraryQuery = '';
let libraryTopic = '*';
let libraryKind: 'all' | DocumentKind = 'all';
let librarySort: 'newest' | 'oldest' | 'name' | 'size' = 'newest';
let libraryTrash = false;
const librarySelected = new Set<string>();
let pendingLibraryFiles: File[] = [];
let pendingLibraryBatch: PreparedLibraryBatch | null = null;
let editingDocumentId: string | null = null;
let historyRange: DateRange | null = null;
let dashboardSubjectId = '';
let topicResultSubjectId = '';
let topicResultPage = 0;
const topicsPerPage = 6;
let dashboardMode: ResultMode = 'exam';
let dashboardPeriod = '30';
let dashboardFrom = '';
let dashboardTo = '';
let dashboardCustomRange: DateRange | null = null;
let selectedTopics: string[] | null = null;
let catalogKind: 'subject' | 'topic' = 'subject';
let catalogOrder = 'az';
let topicDraft = new Set<string>();
let naming: { kind: 'subject' | 'topic'; sourceId: string; subjectId: string; name: string; targetId: string } | null = null;
let deletingSubject: { id: string; name: string; signature: string } | null = null;
let bankPage = 0;
let historyPage = 0;
const pageSizes = [10, 20, 50];
let bankPageSize = preferredPageSize('bank');
let historyPageSize = preferredPageSize('history');
let busy = false;
let rememberDuration = true;
let editingQuestion: { subjectId: string; original: Question | null; id: string } | null = null;
let editingGroup: { subjectId: string; groupId: string | null; originalIds: string[] } | null = null;
let activeQuestionEditor: QuestionEditorController | null = null;
let activeMindMap: MindMapController | null = null;
let mindmapDocId: string | null = null;
interface ActiveDocWorkspaceState {
  docId: string;
  format: 'md' | 'txt' | 'docx' | 'pdf';
  text: string;
  readHtml: string;
  pdfUrl?: string;
  controller: DocumentEditorController | null;
}
let activeDocWorkspace: ActiveDocWorkspaceState | null = null;
interface DupCompareState {
  subjectId: string;
  pairs: BankDuplicatePair[];
  index: number;
  confirmSide: 'left' | 'right' | null;
}
let dupCompare: DupCompareState | null = null;
let dupHighlightOn = false;
interface PendingExamSetEntry {
  fileName: string;
  name: string;
  duration: number;
  questions: Question[];
  imageCount: number;
}
let pendingExamSetImports: PendingExamSetEntry[] = [];

function teardownDocWorkspace() {
  if (!activeDocWorkspace) return;
  activeDocWorkspace.controller?.destroy();
  activeDocWorkspace.controller = null;
  if (activeDocWorkspace.pdfUrl) {
    URL.revokeObjectURL(activeDocWorkspace.pdfUrl);
    activeDocWorkspace.pdfUrl = undefined;
  }
  activeDocWorkspace = null;
}
let staged: Question[] | null = null;
type DuplicateChoice = 'import' | 'skip' | 'preserve';
let duplicateReview: {
  targetId: string; replacing: boolean; signature: string; matches: DuplicateMatch[];
  choices: Map<number, DuplicateChoice>; page: number;
} | null = null;
let replacingBank: { targetId: string; signature: string; questions: Question[] } | null = null;
type QuestionIssue = NonNullable<ErrorNotice['question']> & { reason: string };
let setupFeedback: { subjectId: string; message: string; issues: QuestionIssue[] } | null = null;
let importIssue: QuestionImportError | null = null;
let importIssueFile: string | null = null;
let importedMediaCount = 0;
type PendingImportFile = {
  name: string;
  text: string;
  size: number;
  baseDir?: string;
  zipFiles?: Map<string, Uint8Array>;
  zipJsonDir?: string;
};
let pendingImportFiles: PendingImportFile[] = [];
let setupSubjectBeforeJump: string | null = null;
let studyTopic: { subjectId: string; name: string } | null = null;
let lastFocus: HTMLElement | null = null;
let lastPassageScroll: { groupId: string; scrollTop: number } | null = null;
let passageCollapsed = false;
let paletteCollapsed = false;
let passageRatio = (() => {
  const n = Number(preference('passage-ratio', '48'));
  return Number.isFinite(n) && n >= 25 && n <= 70 ? n : 48;
})();
let fontSize = Number(preference('font-size', '18')) || 18;
let settings: ExamSettings = {
  count: 20, duration: 45, mode: 'exam', shuffleQuestions: true,
  shuffleOptions: true, advanced: false, rules: [{ topic: '*', difficulty: '*', count: 10 }],
};
const difficultyNames: Record<string, string> = { easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' };
const dataLocation = desktop ? 'trên máy này' : 'trên trình duyệt này';
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('exam-studio-updates') : null;
interface NativeSettings {
  directory: string;
  directoryEditable: boolean;
  updaterSupported: boolean;
  autoCheck: boolean;
  version: string;
  lastCheckedAt: number | null;
  nextCheckAt: number;
  availableVersion: string | null;
}
let nativeSettings: NativeSettings | null = null;
let availableUpdate: { version: string; notes: string | null } | null = null;
let automaticUpdateCheck = false;
let pendingDataDirectory: string | null = null;

function preference(key: string, fallback: string): string {
  try { return localStorage.getItem(`exam-studio-${key}`) ?? fallback; } catch { return fallback; }
}
function setPreference(key: string, value: string) {
  try { localStorage.setItem(`exam-studio-${key}`, value); } catch { /* Session preferences still work. */ }
}
function preferredPageSize(list: 'bank' | 'history'): number {
  const size = Number(preference(`${list}-page-size`, '20'));
  return pageSizes.includes(size) ? size : 20;
}
function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
function icon(name: string): string {
  const paths: Record<string, string> = {
    setup: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h4"/>',
    feedback: '<path d="M4 5h16v11H9l-5 4zM8 9h8m-8 3h5"/>',
    bank: '<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v15c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v15"/>',
    library: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
    history: '<path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2"/>',
    dashboard: '<path d="M3 3v18h18M6 15l5-5 4 2 5-7"/>',
    upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    download: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    play: '<path d="m9 5 11 7-11 7z"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    flag: '<path d="M5 21V4c5-4 9 4 14 0v11c-5 4-9-4-14 0"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
    settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
    edit: '<path d="m16 3 5 5L9 20H4v-5zM13 6l5 5"/>',
    sort: '<path d="M4 7h12M4 12h9M4 17h6m9-13v16m-3-3 3 3 3-3"/>',
    panelLeftClose: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18"/><path d="m15 9-3 3 3 3"/>',
    panelLeftOpen: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18"/><path d="m13 9 3 3-3 3"/>',
    panelRightClose: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15 3v18"/><path d="m9 9 3 3-3 3"/>',
    panelRightOpen: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15 3v18"/><path d="m11 9-3 3 3 3"/>',
    tocList: '<circle cx="4.5" cy="6.5" r="1.4" fill="currentColor" stroke="none"/><line x1="9" y1="6.5" x2="20" y2="6.5" stroke-width="2.1"/><circle cx="4.5" cy="12" r="1.4" fill="currentColor" stroke="none"/><line x1="9" y1="12" x2="20" y2="12" stroke-width="2.1"/><circle cx="4.5" cy="17.5" r="1.4" fill="currentColor" stroke="none"/><line x1="9" y1="17.5" x2="20" y2="17.5" stroke-width="2.1"/>',
    chevronLeft: '<path d="m15 6-6 6 6 6" stroke-width="2.2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  };
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name] ?? paths.setup}</svg>`;
}
function button(action: string, label: string, kind = 'secondary', attrs = ''): string {
  return `<button class="button ${kind}" data-action="${action}" ${attrs}>${label}</button>`;
}
function selected(value: unknown, current: unknown): string { return value === current ? ' selected' : ''; }
function checked(value: boolean): string { return value ? ' checked' : ''; }
function currentSubject() { return data.subjects.find(s => s.id === subjectId); }
function currentStudyTopic() { return studyTopic?.subjectId === subjectId ? studyTopic.name : null; }
function setupPool(subject: Subject) {
  const topic = currentStudyTopic();
  return topic === null ? subject.questions : subject.questions.filter(question => question.topic === topic);
}

function allocationProblem(subject: Subject): string {
  const topic = currentStudyTopic();
  if (topic !== null && !setupPool(subject).length) return `“${topic}” không còn câu nào. Hãy bỏ lọc hoặc cập nhật ngân hàng.`;
  const topics = new Set(topicsOf(subject).map(item => item.name));
  const rules = examRules(topic === null ? settings : { ...settings, advanced: false });
  const missing = rules.findIndex(rule => rule.topic !== '*' && !topics.has(rule.topic));
  if (missing >= 0) return `Nhóm ${missing + 1}: Chủ đề “${rules[missing].topic}” không còn trong ngân hàng. Hãy chọn chủ đề khác.`;
  try { selectQuestions(setupPool(subject), rules, false); }
  catch (error) { return (error as Error).message; }
  return '';
}

function refreshAllocationProblem() {
  const status = document.getElementById('allocation-check');
  const subject = currentSubject();
  if (status && subject) status.textContent = allocationProblem(subject);
}
let allocationSlide: 'left' | 'right' | null = null;
function durationPresets(): string {
  const isPractice = settings.mode === 'practice';
  const items = [15, 30, 45, 60, 120, 0];
  return `<div class="duration-grid" aria-label="Chọn nhanh thời gian">${items.map(minutes => {
    const label = minutes ? `${minutes}m` : '∞';
    const disabled = minutes === 0 && !isPractice ? 'disabled title="Chỉ dùng cho chế độ Luyện tập"' : minutes === 0 ? 'title="Không giới hạn thời gian"' : `title="${minutes} phút"`;
    return button('preset-duration', label, settings.duration === minutes ? 'chip selected duration-chip' : 'chip duration-chip', `data-minutes="${minutes}" aria-pressed="${settings.duration === minutes}" ${disabled}`);
  }).join('')}</div>`;
}
async function saveDuration() {
  const value = settings.duration;
  const mode = settings.mode;
  const remember = rememberDuration;
  if (!Number.isInteger(value) || value < 0 || value > 600) return;
  await commit(draft => {
    draft.preferences ??= { rememberDuration: true, examDuration: 45, practiceDuration: 45 };
    draft.preferences.rememberDuration = remember;
    if (remember) draft.preferences[mode === 'exam' ? 'examDuration' : 'practiceDuration'] = value;
  });
}
function ensureSubject() {
  if (!currentSubject()) {
    subjectId = recentSubjectIds.find(id => data.subjects.some(s => s.id === id)) ?? data.subjects[0]?.id ?? '';
  }
  if (subjectId) touchRecentSubject(subjectId);
}
function date(value: number): string { return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(value); }
function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
function notify(message: string, error = false) {
  const item = document.createElement('div');
  item.className = `toast${error ? ' error' : ''}`;
  item.textContent = message;
  document.querySelector('#notifications')!.append(item);
  setTimeout(() => item.remove(), error ? 8000 : 3500);
}
const UI_SCALES = [75, 80, 85, 90, 95, 100, 110, 120, 125];
function clampUiScale(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(70, Math.min(140, Math.round(value)));
}
function currentUiScale(): number {
  const saved = data.preferences?.uiScale;
  if (typeof saved === 'number' && Number.isFinite(saved)) return clampUiScale(saved);
  return clampUiScale(Number(preference('ui-scale', '100')) || 100);
}
function applyUiScale(scalePercent = currentUiScale()) {
  const scale = clampUiScale(scalePercent);
  setPreference('ui-scale', String(scale));
  if (window.__TAURI__) {
    invoke<void>('set_zoom', { scale: scale / 100 }).catch(() => { /* fallback ignored */ });
  } else {
    document.documentElement.style.zoom = scale === 100 ? '' : `${scale}%`;
  }
  const headerEl = root.querySelector<HTMLElement>('.app-header');
  if (headerEl) document.documentElement.style.setProperty('--header-h', `${headerEl.offsetHeight}px`);
}
async function setUiScale(scalePercent: number, announce = false) {
  const scale = clampUiScale(scalePercent);
  applyUiScale(scale);
  const scaleValueEl = document.querySelector<HTMLElement>('#ui-scale-value');
  if (scaleValueEl) scaleValueEl.textContent = `${scale}%`;
  try {
    await commit(draft => { ensurePreferences(draft).uiScale = scale; });
  } catch { /* Preference already applied locally. */ }
  if (announce) notify(`Tỷ lệ hiển thị: ${scale}%`);
}
function stepUiScale(delta: -1 | 1) {
  const cur = currentUiScale();
  if (delta > 0) {
    const next = UI_SCALES.find(s => s > cur) ?? Math.min(140, cur + 10);
    void setUiScale(next, true);
  } else {
    const prev = [...UI_SCALES].reverse().find(s => s < cur) ?? Math.max(70, cur - 10);
    void setUiScale(prev, true);
  }
}

function applyTheme() {
  const choice = data.preferences?.theme ?? preference('theme', 'light');
  document.documentElement.dataset.theme = choice === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', document.documentElement.dataset.theme === 'dark' ? '#101f33' : '#f8f6f0');
  document.documentElement.style.setProperty('--question-size', `${Math.min(24, Math.max(16, fontSize))}px`);
  const customFonts = data.preferences?.customFonts ?? [];
  const activeFont = data.preferences?.fontFamily ?? preference('font-family', DEFAULT_FONT_FAMILY);
  applyAppFont(activeFont, customFonts);
  void registerCustomFonts(customFonts);
}
applyTheme();
applyUiScale();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

async function commit(change: (draft: AppData) => void) {
  data = await updateData(change);
  channel?.postMessage('changed');
  ensureSubject();
}
function activeChange(change: (attempt: Attempt) => void, allowExpired = false) {
  const id = data.active?.id;
  return commit(draft => {
    if (!draft.active || draft.active.id !== id) throw new Error('Bài làm đã thay đổi ở tab khác. Hãy tải lại dữ liệu.');
    if (!allowExpired && draft.active.deadline && Date.now() >= draft.active.deadline) throw new Error('Đã hết thời gian làm bài.');
    change(draft.active);
  });
}
channel?.addEventListener('message', async () => {
  if (busy || document.querySelector('dialog[open]')) return;
  data = await readData();
  ensureSubject();
  if (view === 'exam' && !data.active) view = 'history';
  render();
});

function render() {
  const prevPassage = root.querySelector<HTMLElement>('.passage-scroll[data-group-id]');
  if (prevPassage?.dataset.groupId) {
    lastPassageScroll = { groupId: prevPassage.dataset.groupId, scrollTop: prevPassage.scrollTop };
  }
  const paletteOpen = matchMedia('(min-width: 761px)').matches || !!root.querySelector('details.palette-details[open]');
  const focus = document.activeElement as HTMLInputElement | null;
  const focusId = focus?.id;
  const start = focus?.selectionStart;
  const end = focus?.selectionEnd ?? null;
  const inExam = view === 'exam' || view === 'review';
  const existingMain = root.querySelector<HTMLElement>('#main');
  const existingHeader = root.querySelector<HTMLElement>('.app-header');
  const sameExamShell = inExam && !!existingMain && !!existingHeader && existingMain.classList.contains('exam-main') && existingHeader.dataset.examView === view;
  if (sameExamShell) {
    existingMain.innerHTML = examView(view === 'review');
  } else {
    root.innerHTML = `
    <a class="skip-link" href="#main">Đến nội dung</a>
    <header class="app-header"${inExam ? ` data-exam-view="${view}"` : ''}><div class="header-inner">
      <a href="#" class="brand" data-action="home" aria-label="Exam Studio — Trang chủ">
        <img class="logo-light" src="${import.meta.env.BASE_URL}light-mode-logo.png" alt="Exam Studio" width="226" height="60">
        <img class="logo-dark" src="${import.meta.env.BASE_URL}dark-mode-logo.png" alt="Exam Studio" width="226" height="60">
      </a>
      ${inExam ? `<span class="workspace-label">${view === 'review' ? 'Xem lại bài làm' : 'Phòng làm bài'}</span>` : `<nav aria-label="Điều hướng chính">${Object.entries(mainViews).map(([v, label]) => `<button class="nav-item ${view === v ? 'active' : ''}" data-action="navigate" data-view="${v}" ${view === v ? 'aria-current="page"' : ''}>${icon(v)}<span>${label}</span></button>`).join('')}</nav>`}
      <div class="header-actions">${view === 'exam' && data.active ? `<div class="timer header-timer" id="exam-clock" role="timer" aria-label="Thời gian làm bài">${icon('clock')}<span></span></div>` : ''}${data.active && view !== 'exam' ? button('resume', `${icon('play')}<span class="hide-small">Tiếp tục bài</span>`, 'quiet') : ''}${notificationBell()}${button('preferences', icon('settings'), 'icon-button', 'aria-label="Cài đặt và dữ liệu" title="Cài đặt và dữ liệu"')}</div>
    </div></header>
    <main id="main" class="main ${inExam ? 'exam-main' : ''}" tabindex="-1">${view === 'setup' ? setupView() : view === 'bank' ? bankView() : view === 'library' ? libraryView() : view === 'history' ? historyView() : view === 'dashboard' ? dashboardView() : view === 'feedback' ? feedbackView() : examView(view === 'review')}</main>
    ${inExam ? '' : `<footer class="footer"><span>Exam Studio <span class="version">v${appVersion}</span></span><span>Dữ liệu lưu ${dataLocation}</span></footer>`}`;
  }
  if (focusId) {
    const next = document.getElementById(focusId) as HTMLInputElement | null;
    next?.focus({ preventScroll: true });
    if (typeof start === 'number' && ['text', 'search'].includes(next?.type ?? '')) next?.setSelectionRange(start, end);
  }
  root.querySelector('details.palette-details')?.toggleAttribute('open', paletteOpen);
  if (lastPassageScroll) {
    const nextPassage = root.querySelector<HTMLElement>('.passage-scroll[data-group-id]');
    if (nextPassage && nextPassage.dataset.groupId === lastPassageScroll.groupId) {
      nextPassage.scrollTop = lastPassageScroll.scrollTop;
    } else if (!nextPassage) {
      lastPassageScroll = null;
    }
  }
  enhanceSelects(root);
  bindScoreChartInteractions();
  bindPassageResizer();
  const headerEl = root.querySelector<HTMLElement>('.app-header');
  if (headerEl) document.documentElement.style.setProperty('--header-h', `${headerEl.offsetHeight}px`);
  hydrateMediaImages(root);
  updateClock();
}

function bindPassageResizer() {
  const split = root.querySelector<HTMLElement>('.exam-split-card');
  const resizer = split?.querySelector<HTMLElement>('.passage-resizer');
  if (!split || !resizer) return;
  resizer.addEventListener('dblclick', () => {
    passageRatio = 46;
    split.style.setProperty('--passage-col', `${passageRatio}%`);
    setPreference('passage-ratio', String(passageRatio));
  });
  resizer.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.button !== 0 || split.classList.contains('is-collapsed')) return;
    e.preventDefault();
    resizer.setPointerCapture(e.pointerId);
    resizer.classList.add('is-dragging');
    split.classList.add('is-resizing');
    document.body.classList.add('is-resizing-split');
    const rect = split.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      passageRatio = Math.max(25, Math.min(68, Math.round(pct * 10) / 10));
      split.style.setProperty('--passage-col', `${passageRatio}%`);
    };
    const onUp = () => {
      resizer.classList.remove('is-dragging');
      split.classList.remove('is-resizing');
      document.body.classList.remove('is-resizing-split');
      resizer.removeEventListener('pointermove', onMove);
      resizer.removeEventListener('pointerup', onUp);
      resizer.removeEventListener('pointercancel', onUp);
      setPreference('passage-ratio', String(passageRatio));
    };
    resizer.addEventListener('pointermove', onMove);
    resizer.addEventListener('pointerup', onUp);
    resizer.addEventListener('pointercancel', onUp);
  });
}

function bindScoreChartInteractions() {
  const wrap = root.querySelector<HTMLElement>('.dashboard-chart-wrap');
  if (!wrap) return;
  const tooltip = wrap.querySelector<HTMLElement>('.chart-tooltip')!;

  function setFocusSeries(seriesId: string | null) {
    wrap!.classList.toggle('has-focus', seriesId !== null);
    wrap!.querySelectorAll<Element>('[data-series]').forEach(el => {
      el.classList.toggle('is-focused', seriesId !== null && el.getAttribute('data-series') === seriesId);
    });
  }

  function showTooltip(point: HTMLElement) {
    const subject = point.dataset.tipSubject ?? '';
    const mode = point.dataset.tipMode ?? '';
    const score = point.dataset.tipScore ?? '';
    const wrong = Number(point.dataset.tipWrong ?? '0');
    const blank = Number(point.dataset.tipBlank ?? '0');
    const correct = point.dataset.tipCorrect ?? '0';
    const total = point.dataset.tipTotal ?? '0';
    const when = point.dataset.tipDate ?? '';
    const dur = point.dataset.tipDuration ?? '';
    const seriesClass = [...point.classList].find(c => c.startsWith('series-')) ?? 'series-0';

    tooltip.innerHTML = `
      <div class="chart-tip-head">
        <span class="chart-tip-dot ${seriesClass}"></span>
        <strong class="chart-tip-subject">${esc(subject)}</strong>
        <span class="chart-tip-mode">${esc(mode)}</span>
      </div>
      <div class="chart-tip-score"><strong>${esc(score)}</strong><span>/ 10 điểm</span></div>
      <div class="chart-tip-stats">
        <span class="${wrong > 0 ? 'tip-wrong' : 'tip-ok'}">${wrong} câu sai</span>
        <span>· ${esc(correct)}/${esc(total)} đúng${blank > 0 ? ` · ${blank} trống` : ''}</span>
      </div>
      <div class="chart-tip-time">${esc(when)} · Thời lượng ${esc(dur)}</div>
    `;
    tooltip.style.visibility = 'hidden';
    tooltip.hidden = false;
    const rect = point.getBoundingClientRect();
    const tw = tooltip.offsetWidth || 230;
    const th = tooltip.offsetHeight || 96;
    const pad = 10;
    let left = rect.left + rect.width / 2 - tw / 2;
    left = Math.max(pad, Math.min(left, window.innerWidth - tw - pad));
    let top = rect.top - th - 12;
    if (top < pad) top = rect.bottom + 12;
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
    tooltip.style.visibility = '';
  }

  function hideTooltip() {
    tooltip.hidden = true;
  }

  wrap.addEventListener('mouseover', event => {
    const target = event.target as Element | null;
    const point = target?.closest<HTMLElement>('.dashboard-point');
    if (point) {
      setFocusSeries(point.dataset.series ?? null);
      showTooltip(point);
      return;
    }
    const seriesEl = target?.closest<Element>('[data-series]');
    if (seriesEl) {
      setFocusSeries(seriesEl.getAttribute('data-series'));
      hideTooltip();
    }
  });

  wrap.addEventListener('mouseleave', () => {
    setFocusSeries(null);
    hideTooltip();
  });

  wrap.addEventListener('focusin', event => {
    const point = (event.target as Element | null)?.closest<HTMLElement>('.dashboard-point');
    if (point) {
      setFocusSeries(point.dataset.series ?? null);
      showTooltip(point);
    }
  });

  wrap.addEventListener('focusout', event => {
    if (!wrap.contains(event.relatedTarget as Node | null)) {
      setFocusSeries(null);
      hideTooltip();
    }
  });
}

function pageHeading(title: string, subtitle: string, actions = ''): string {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div><div class="heading-actions">${actions}</div></div>`;
}
const feedbackTypes = { bug: 'Báo lỗi', feature: 'Đề xuất tính năng', other: 'Góp ý khác' };
const emptyFeedback = () => ({ type: 'bug' as keyof typeof feedbackTypes, title: '', description: '', steps: '' });
let feedbackDraft = loadFeedbackDraft();

function loadFeedbackDraft(): ReturnType<typeof emptyFeedback> {
  try {
    const { type, title, description, steps } = JSON.parse(preference('feedback-draft', '{}'));
    if (Object.hasOwn(feedbackTypes, type) && typeof title === 'string' && typeof description === 'string' && typeof steps === 'string') {
      return { type, title, description, steps };
    }
  } catch { /* Start with an empty draft if the stored draft is unreadable. */ }
  return emptyFeedback();
}

function saveFeedbackDraft() {
  setPreference('feedback-draft', JSON.stringify(feedbackDraft));
  const error = document.getElementById('feedback-error');
  if (error) error.hidden = true;
}

function feedbackView(): string {
  return `<section class="feedback-page" aria-labelledby="feedback-heading">
    <header class="feedback-heading"><h1 id="feedback-heading">Góp ý một chút,</h1><p>để Exam Studio tốt hơn mỗi ngày.</p></header>
    <div class="feedback-card">
      <aside class="feedback-art" aria-label="Góc nhỏ của bạn">
        <img class="feedback-painting" src="${import.meta.env.BASE_URL}feedback/starrynight.png" alt="Bức tranh rồng giữa bầu trời đêm đầy sao" width="828" height="663">
        <div class="feedback-art-caption">
          <img class="feedback-avatar" src="${import.meta.env.BASE_URL}feedback/Levianeer.png" alt="" width="1200" height="1200">
          <p>Raidnity<br>"Ăn coi nồi, ngồi coi phim"</p>
        </div>
      </aside>
      <section class="feedback-panel" aria-label="Soạn góp ý">
      <label>Loại góp ý<select id="feedback-type">${Object.entries(feedbackTypes).map(([value, label]) =>
    `<option value="${value}"${selected(value, feedbackDraft.type)}>${label}</option>`).join('')}</select></label>
      <label>Tiêu đề<input id="feedback-title" maxlength="120" required placeholder="Bạn muốn chia sẻ điều gì?" value="${esc(feedbackDraft.title)}"></label>
      <label>Nội dung<textarea id="feedback-description" maxlength="6000" required placeholder="${feedbackDraft.type === 'bug' ? 'Chuyện gì xảy ra và bạn mong đợi điều gì?' : 'Kể mình nghe ý tưởng hoặc vấn đề bạn gặp nhé…'}">${esc(feedbackDraft.description)}</textarea></label>
      ${feedbackDraft.type === 'bug' ? `<details class="feedback-steps"${feedbackDraft.steps.trim() ? ' open' : ''}><summary>Thêm các bước tái hiện (không bắt buộc)</summary><label>Các bước tái hiện<textarea id="feedback-steps" maxlength="3000" placeholder="Bạn đã thao tác thế nào trước khi gặp lỗi?">${esc(feedbackDraft.steps)}</textarea></label></details>` : ''}
      <p class="hint">Bản nháp được lưu trên thiết bị này. Issue trên GitHub là công khai. Hãy bỏ thông tin cá nhân và dữ liệu ngân hàng đề trước khi gửi.</p>
      <div id="feedback-error" class="inline-error" role="alert" hidden></div>
      <div class="feedback-actions">${button('clear-feedback', 'Xóa bản nháp')}${button('preview-feedback', 'Xem trước', 'primary')}</div>
      </section>
    </div>
    </section>`;
}

function feedbackPreview() {
  const { type, title, description, steps } = feedbackDraft;
  if (!title.trim() || !description.trim()) {
    const error = document.getElementById('feedback-error')!;
    error.textContent = 'Nhập tiêu đề và nội dung góp ý.';
    error.hidden = false;
    document.getElementById(title.trim() ? 'feedback-description' : 'feedback-title')?.focus();
    return;
  }
  const issueTitle = `[${feedbackTypes[type]}] ${title.trim()}`;
  const sections = [`### Mô tả\n\n${description.trim()}`];
  if (type === 'bug' && steps.trim()) sections.push(`### Các bước tái hiện\n\n${steps.trim()}`);
  sections.push(`### Phiên bản\n\nExam Studio ${appVersion}`);
  const body = sections.join('\n\n');
  const url = new URL('https://github.com/Binh205/Exam-Studio/issues/new');
  url.searchParams.set('title', issueTitle);
  url.searchParams.set('body', body);
  // Keep the browser launch URL short. The preview always contains the full report.
  const needsPaste = url.href.length > 2000;
  if (needsPaste) url.searchParams.delete('body');
  const open = window.__TAURI__ || window.examDesktop?.openFeedback
    ? button('open-feedback', 'Mở GitHub Issues', 'primary', `data-url="${esc(url.href)}"`)
    : `<a class="button primary" href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">Mở GitHub Issues</a>`;
  showDialog('Xem trước góp ý', `<div class="feedback-preview">
    <p class="hint">Đăng nhập GitHub và bấm tạo issue để gửi.</p>
    ${needsPaste ? '<p class="hint">Nội dung dài. Hãy sao chép nội dung rồi dán vào ô mô tả trên GitHub.</p>' : ''}
    <label>Tiêu đề<input readonly value="${esc(issueTitle)}"></label>
    <label>Nội dung Markdown<textarea id="feedback-preview-body" readonly>${esc(body)}</textarea></label>
    <div id="modal-error" role="alert"></div></div>`,
    button('close-dialog', 'Sửa lại') + button('copy-feedback', 'Sao chép nội dung') + open, true);
}
function emptyState(title: string, text: string, actions: string, symbol = 'bank'): string {
  return `<section class="empty-state"><div class="empty-icon">${icon(symbol)}</div><h2>${title}</h2><p>${text}</p><div class="empty-actions">${actions}</div></section>`;
}
function setupErrors(): string {
  if (setupFeedback?.subjectId !== subjectId) return '';
  return `<section class="panel setup-errors" aria-labelledby="setup-error-title"><h2 id="setup-error-title" tabindex="-1">${esc(setupFeedback.message)}</h2>${setupFeedback.issues.map((issue, index) => `<article class="issue-row"><button class="issue-title" data-action="quick-issue" data-index="${index}">${issueTitle(issue)}</button><p>${esc(issue.reason)}</p>${issueActions(index, 'data-index')}</article>`).join('')}</section>`;
}

function issueTitle(issue: QuestionIssue): string {
  return `<strong>${esc(issue.subjectName)} › ${esc(issue.topic)} · ID ${esc(issue.questionId)}</strong><span>${esc(issue.excerpt)}</span>`;
}

function issueActions(id: string | number, attribute: 'data-index' | 'data-id'): string {
  const attrs = `${attribute}="${esc(id)}"`;
  return `<div class="issue-actions">${button('quick-issue', 'Xem nhanh', 'text', attrs)}${button('open-issue', 'Đến câu trong ngân hàng', 'text', attrs)}${button('edit-issue', 'Sửa câu', 'text', attrs)}</div>`;
}

function findIssueQuestion(issue: QuestionIssue) {
  for (const subject of data.subjects) {
    const question = issue.storageKey ? subject.questions.find(q => q.storageKey === issue.storageKey)
      : subject.id === issue.subjectId ? subject.questions.find(q => q.id === issue.questionId) : undefined;
    if (question) return { subject, question };
  }
  return null;
}

function showIssue(issue: QuestionIssue, fromNotice = false) {
  const target = findIssueQuestion(issue);
  let question = target?.question;
  if (question?.dynamic) {
    try { question = instantiate(question); } catch { /* Show the source template when generation fails. */ }
  }
  showDialog('Xem nhanh câu hỏi', `<div class="issue-title">${issueTitle(issue)}</div><p class="inline-error">${esc(issue.reason)}</p>${question ? `${questionBody(question, false)}${answerPreview(question)}${question.dynamic && !question.generatedVars ? `<h3>Biến câu động</h3><pre>${esc(question.dynamic.vars.join('\n'))}</pre>` : ''}` : '<p>Câu nguồn không còn trong Ngân hàng.</p>'}`, fromNotice ? button('notifications', 'Quay lại thông báo') : button('close-dialog', 'Đóng'), true);
}

function openIssueQuestion(issue: QuestionIssue, edit: boolean, fromNotice = false) {
  const target = findIssueQuestion(issue);
  if (!target) { showIssue(issue, fromNotice); return; }
  if (view === 'setup' && subjectId !== target.subject.id) setupSubjectBeforeJump = subjectId;
  closeDialog(false);
  subjectId = target.subject.id;
  view = 'bank';
  resetFilters();
  bankPage = Math.floor(target.subject.questions.indexOf(target.question) / bankPageSize);
  render();
  const card = document.getElementById(`bank-question-${target.question.id}`);
  card?.classList.add('bank-card-target');
  card?.focus({ preventScroll: true });
  card?.scrollIntoView({ block: 'center' });
  if (edit) questionEditor(target.question.id);
}

function goToSetup() {
  if (setupSubjectBeforeJump && data.subjects.some(subject => subject.id === setupSubjectBeforeJump)) subjectId = setupSubjectBeforeJump;
  setupSubjectBeforeJump = null;
  view = 'setup';
  render();
}

function notificationBell(): string {
  const count = data.notifications?.filter(notice => !notice.seen).length ?? 0;
  return button('notifications', `${icon('bell')}${count ? `<span class="notification-count">${count}</span>` : ''}`, 'icon-button notification-bell', `aria-label="Thông báo${count ? `, ${count} chưa xem` : ''}" title="Thông báo"`);
}

function refreshNotificationBell() {
  root.querySelector('[data-action="notifications"]')?.insertAdjacentHTML('afterend', notificationBell());
  root.querySelector('[data-action="notifications"]')?.remove();
}

function notificationDialog() {
  const notices = [...(data.notifications ?? [])].sort((left, right) => right.time - left.time);
  const content = notices.map(notice => {
    const attrs = `data-id="${esc(notice.id)}"`;
    return `<article class="issue-row"><div class="notification-meta"><strong>${esc(notice.operation)}</strong><span>${date(notice.time)} · ${notice.seen ? 'Đã xem' : 'Chưa xem'}${notice.count > 1 ? ` · ${notice.count} lần` : ''}</span></div>
      ${notice.question ? `<button class="issue-title" data-action="quick-issue" ${attrs}>${issueTitle({ ...notice.question, reason: notice.reason })}</button>` : ''}
      <p>${esc(notice.reason)}</p>${notice.question ? issueActions(notice.id, 'data-id') : ''}
      <div class="issue-actions">${notice.seen ? '' : button('seen-notice', 'Đánh dấu đã xem', 'text', attrs)}${button('copy-notice', 'Sao chép chi tiết', 'text', attrs)}${button('delete-notice', 'Xóa', 'text danger', attrs)}</div></article>`;
  }).join('');
  showDialog('Thông báo', `${content || '<p>Chưa có thông báo.</p>'}<div id="modal-error" role="alert"></div>`,
    `${button('seen-all-notices', 'Đánh dấu tất cả đã xem', 'text', notices.some(n => !n.seen) ? '' : 'disabled')}${button('clear-notices', 'Xóa tất cả', 'text danger', notices.length ? '' : 'disabled')}${button('close-dialog', 'Đóng', 'primary')}`, true);
}

async function logIssues(operation: string, entries: { reason: string; question?: ErrorNotice['question'] }[]) {
  try {
    const time = Date.now();
    const notices = entries.map(entry => ({ ...entry, operation, time, id: crypto.randomUUID(), count: 1, seen: false }));
    await commit(draft => {
      const journal = draft.notifications ??= [];
      for (const notice of notices) {
        const current = journal.find(row => row.operation === operation && row.reason === notice.reason &&
          (notice.question?.storageKey
            ? row.question?.storageKey === notice.question.storageKey
            : row.question?.subjectId === notice.question?.subjectId && row.question?.questionId === notice.question?.questionId));
        if (current) Object.assign(current, { count: current.count + 1, time, seen: false, question: notice.question });
        else journal.push(notice);
      }
    });
    refreshNotificationBell();
  } catch { notify('Chưa lưu được lỗi vào nhật ký.', true); }
}

function resumeBanner(): string {
  const attempt = data.active;
  if (!attempt) return '';
  return `<div class="resume-banner"><div>${icon('clock')}<div><strong>Bạn có một bài đang làm</strong><span>${esc(attempt.subject)} · Đã trả lời ${stats(attempt).answered}/${attempt.questions.length} câu</span></div></div><div class="resume-actions">${button('discard-attempt', 'Bỏ bài', 'text danger')}${button('resume', 'Tiếp tục bài', 'primary')}</div></div>`;
}

function setupView(): string {
  const subject = currentSubject();
  if (!subject) return pageHeading('Tạo đề', 'Chọn môn học để tạo đề.') + resumeBanner() + emptyState('Chưa có môn học', 'Mở Ngân hàng để tạo môn và nạp câu hỏi.', button('go-bank', 'Mở Ngân hàng', 'primary'));
  const topic = currentStudyTopic();
  const pool = setupPool(subject);
  const count = pool.length ? settings.count : 0;
  const advanced = topic === null && settings.advanced;
  const subjectSets = (data.preferences?.examSets ?? []).filter(set => set.subjectId === subject.id);
  const examSetsBtn = button('exam-sets', subjectSets.length ? `Mã đề (${subjectSets.length})` : 'Mã đề');
  if (topic === null && !subject.questions.length) return pageHeading('Tạo đề', 'Chọn môn học để tạo đề.', button('choose-subject', 'Chọn môn học') + examSetsBtn + button('exam-presets', 'Mẫu đề')) + resumeBanner() + emptyState(esc(subject.name) + ' chưa có câu hỏi trong Ngân hàng', 'Bạn có thể nạp câu hỏi vào Ngân hàng hoặc nạp Mã đề luyện riêng ngay tại đây.', button('exam-sets', 'Nạp Mã đề luyện riêng', 'primary') + button('go-bank', 'Mở Ngân hàng'));
  const total = advanced ? settings.rules.reduce((n, r) => n + r.count, 0) : count;
  const topics = topicsOf(subject).map(topic => topic.name);
  return `${pageHeading('Tạo đề', 'Chọn nội dung và thiết lập một lượt làm bài.', examSetsBtn + button('exam-presets', 'Mẫu đề'))}
    ${resumeBanner()}
    <div class="setup-layout"><div class="stack">
      <section class="panel"><div class="section-heading"><h2>Chọn môn học</h2><div>${button('choose-subject', 'Tìm và chọn môn', 'text')}<span class="meta">${data.subjects.length} môn</span></div></div>
      <div class="subject-grid">${recentSubjects(4).map(s => `<button class="subject-card ${s.id === subjectId ? 'chosen' : ''}" data-action="subject" data-id="${esc(s.id)}" aria-pressed="${s.id === subjectId}"><span class="subject-icon">${icon('bank')}</span><strong>${esc(s.name)}</strong><span>${s.questions.length} câu hỏi · ${new Set(s.questions.map(q => q.topic)).size} chủ đề</span><span class="subject-check">${s.id === subjectId ? icon('check') : ''}</span></button>`).join('')}</div></section>
      <section class="panel"><div class="section-heading"><h2>Nội dung đề</h2><span class="tag">${pool.length} câu có sẵn</span></div>
        ${topic !== null ? `<div class="study-topic"><span>Ôn chủ đề <strong>${esc(topic)}</strong></span>${button('clear-study-topic', 'Bỏ lọc', 'text')}</div>${pool.length ? '' : '<p class="hint">Ngân hàng hiện không còn câu nào trong chủ đề này.</p>'}` : ''}
        ${topic === null ? `<div class="segmented segmented-sliding ${settings.advanced ? 'is-advanced' : ''}" aria-label="Cách chọn câu hỏi"><span class="segmented-thumb" aria-hidden="true"></span><button data-action="allocation" data-value="simple" class="${!settings.advanced ? 'active' : ''}" aria-pressed="${!settings.advanced}">Chọn nhanh</button><button data-action="allocation" data-value="advanced" class="${settings.advanced ? 'active' : ''}" aria-pressed="${settings.advanced}">Phân bố theo chủ đề</button></div>` : ''}
        <div class="allocation-pane${allocationSlide ? ` slide-from-${allocationSlide}` : ''}">
        ${advanced ? `<div class="rules-table-card">
          <div class="rules-table-head"><span>Chủ đề</span><span>Độ khó</span><span>Số câu</span><span>Phù hợp</span><span>Xóa</span></div>
          <div class="rules-rows">${settings.rules.map((rule, index) => {
    const matched = subject.questions.filter(q => matches(q, rule)).length;
    return `<div class="rule-row">
              <div class="rule-cell-topic"><select data-setting="rule-topic" data-index="${index}" aria-label="Chủ đề nhóm ${index + 1}"><option value="*">Tất cả chủ đề</option>${rule.topic !== '*' && !topics.includes(rule.topic) ? `<option value="${esc(rule.topic)}" selected>${esc(rule.topic)} (đã thiếu)</option>` : ''}${topics.map(t => `<option value="${esc(t)}"${selected(t, rule.topic)}>${esc(t)}</option>`).join('')}</select></div>
              <div class="rule-cell-diff"><select data-setting="rule-difficulty" data-index="${index}" aria-label="Độ khó nhóm ${index + 1}"><option value="*">Tất cả</option>${Object.entries(difficultyNames).map(([k, v]) => `<option value="${k}"${selected(k, rule.difficulty)}>${v}</option>`).join('')}</select></div>
              <div class="rule-cell-count"><input type="number" min="0" max="${subject.questions.length}" value="${rule.count}" data-setting="rule-count" data-index="${index}" aria-label="Số câu nhóm ${index + 1}"></div>
              <div class="rule-cell-match"><span class="tag bank-pill">${matched} câu</span></div>
              <div class="rule-cell-remove">${button('remove-rule', icon('trash'), 'icon-button danger', `data-index="${index}" title="Xóa nhóm" aria-label="Xóa nhóm ${index + 1}" ${settings.rules.length === 1 ? 'disabled' : ''}`)}</div>
            </div>`;
  }).join('')}</div>
          <div class="rules-table-footer">${button('add-rule', `${icon('plus')} Thêm nhóm câu hỏi`, 'text')}</div>
        </div>` : pool.length ? `<label class="count-label">Số câu hỏi<input id="question-count" type="number" min="1" max="${pool.length}" value="${count}" data-setting="count"></label><div class="preset-row">${[10, 20, 40].filter(n => n <= pool.length).map(n => button('preset-count', `${n} câu`, count === n ? 'chip selected' : 'chip', `data-count="${n}"`)).join('')}${button('preset-count', 'Tất cả', count === pool.length ? 'chip selected' : 'chip', `data-count="${pool.length}"`)}</div>` : ''}
        </div>
        <p class="hint section-note">Mỗi câu xuất hiện một lần trong đề. Câu hỏi động được sinh số liệu khi bắt đầu.</p>
        <p id="allocation-check" class="inline-error" role="status">${esc(allocationProblem(subject))}</p>
      </section>
    </div><aside class="panel setup-summary"><h2>Thiết lập</h2><div class="mode-picker"><label class="mode-option ${settings.mode === 'exam' ? 'chosen' : ''}"><input type="radio" name="exam-mode" value="exam" data-setting="mode"${checked(settings.mode === 'exam')}><span><strong>Thi thử</strong><small>Xem kết quả sau khi nộp bài</small></span></label><label class="mode-option ${settings.mode === 'practice' ? 'chosen' : ''}"><input type="radio" name="exam-mode" value="practice" data-setting="mode"${checked(settings.mode === 'practice')}><span><strong>Luyện tập</strong><small>Xem giải thích sau khi trả lời</small></span></label></div>
    <label class="duration-field"><span class="duration-label-row"><span>Thời gian làm bài</span><span class="meta">(phút)</span></span><input id="duration" type="number" min="0" max="600" value="${settings.duration}" data-setting="duration"></label>${durationPresets()}
    <label class="switch-row"><span>Trộn thứ tự câu hỏi</span><input type="checkbox" role="switch" data-setting="shuffleQuestions"${checked(settings.shuffleQuestions)}></label>
    <label class="switch-row"><span>Trộn thứ tự đáp án</span><input type="checkbox" role="switch" data-setting="shuffleOptions"${checked(settings.shuffleOptions)}></label>
    <div class="exam-summary"><span>Tổng số câu</span><strong>${total}<small> câu</small></strong></div>${button('start', `${icon('play')} Bắt đầu làm bài`, 'primary full', data.active ? 'disabled title="Hãy hoàn thành hoặc bỏ bài đang làm trước"' : !pool.length ? 'disabled' : '')}<span class="hint center">Bài làm được tự động lưu.</span>${button('preview-paper', 'Xem trước đề giấy', 'secondary full', !pool.length ? 'disabled' : '')}</aside></div>${setupErrors()}`;
}

function examSetsDialog() {
  const subject = currentSubject();
  if (!subject) return;
  const sets = (data.preferences?.examSets ?? []).filter(set => set.subjectId === subject.id);
  const rows = sets.map(set => {
    const attrs = `data-id="${esc(set.id)}"`;
    const dynCount = set.questions.filter(q => q.dynamic?.vars.length).length;
    const statusBadge = set.mergedToBankAt
      ? '<span class="badge soft">Đã bổ sung vào Ngân hàng</span>'
      : '<span class="badge soft">Độc lập</span>';
    return `<li class="preset-entry exam-set-entry">
      <div class="exam-set-info">
        <div class="exam-set-title-row"><strong>${esc(set.name)}</strong> ${statusBadge}</div>
        <p class="hint">${set.questions.length} câu${dynCount ? ` (${dynCount} câu động)` : ''} · ${set.duration ? `${set.duration} phút` : 'Không giới hạn'}</p>
      </div>
      <div class="preset-actions">
        ${button('start-exam-set', 'Luyện tập', 'primary', `${attrs} data-mode="practice"`)}
        ${button('start-exam-set', 'Thi thử', 'secondary', `${attrs} data-mode="exam"`)}
        ${button('merge-exam-set-to-bank', '+ Vào Ngân hàng', 'text', `${attrs} title="Bổ sung các câu hỏi mới của mã đề này vào Ngân hàng (tự bỏ qua câu trùng)"`)}
        ${button('delete-exam-set', 'Xóa', 'text danger', attrs)}
      </div>
    </li>`;
  }).join('');
  showDialog('Mã đề luyện riêng', `
    <p class="hint" style="margin-bottom:14px">Môn <strong>${esc(subject.name)}</strong> · Mã đề được lưu <strong>độc lập</strong>, không tự trộn vào Ngân hàng câu hỏi. Khi cần, bạn có thể bấm <strong>+ Vào Ngân hàng</strong> để bổ sung các câu chưa có.</p>
    ${rows ? `<ul class="preset-entries">${rows}</ul>` : '<p class="hint" style="padding:18px 0">Chưa có mã đề nào cho môn này. Bấm <strong>+ Nạp mã đề (.json / .zip)</strong> bên dưới để thêm.</p>'}
    <div id="modal-error" role="alert"></div>
  `, button('close-dialog', 'Đóng') + button('open-import-exam-set', `${icon('upload')} Nạp mã đề (.json / .zip)`, 'primary'), true);
}

function importExamSetDialog() {
  const subject = currentSubject();
  if (!subject) return;
  pendingExamSetImports = [];
  showDialog('Nạp mã đề luyện riêng', `<div class="lib-add-form">
    <p class="hint">Môn <strong>${esc(subject.name)}</strong> · Hỗ trợ chọn <strong>một hoặc nhiều file</strong> <code>.json</code> / <code>.zip</code> cùng lúc (mỗi file tự tạo thành 1 mã đề độc lập kèm ảnh <code>images/</code>).</p>
    <div class="lib-picker-box form-row">
      <label class="button secondary lib-pick-btn">${icon('upload')} Chọn một hoặc nhiều file mã đề (.json / .zip)<input type="file" id="exam-set-file-input" accept=".json,.zip,application/json,application/zip" multiple hidden></label>
      <div id="exam-set-file-status"><p class="hint">Chưa chọn file nào.</p></div>
    </div>
    <div id="exam-set-single-fields" class="form-row" style="display:grid;grid-template-columns:minmax(0,1fr) 150px;gap:12px">
      <label>Tên mã đề<input id="exam-set-name" maxlength="100" placeholder="Ví dụ: Đề cuối kỳ OS HK242"></label>
      <label>Thời gian (phút)<input id="exam-set-duration" type="number" min="0" max="600" value="60"></label>
    </div>
    <label class="checkbox-row form-row" style="margin-top:6px">
      <input type="checkbox" id="exam-set-also-bank">
      <span>Đồng thời bổ sung các câu hỏi mới vào <strong>Ngân hàng câu hỏi</strong> môn này (tự lọc trùng v1/v2)</span>
    </label>
    <div id="modal-error" role="alert"></div>
  </div>`, button('exam-sets', 'Quay lại') + button('confirm-import-exam-set', 'Lưu mã đề', 'primary', 'id="confirm-exam-set-btn" disabled'), true);
}

function examPresetsDialog() {
  const subject = currentSubject();
  if (!subject) return;
  const presets = (data.preferences?.examPresets ?? []).filter(preset => preset.subjectId === subject.id);
  const rows = presets.map(preset => {
    const attrs = `data-id="${esc(preset.id)}"`;
    const count = examRules(preset.settings).reduce((sum, rule) => sum + rule.count, 0);
    return `<li class="preset-entry"><div><strong>${esc(preset.name)}</strong><p class="hint">${modeName(preset.settings.mode)} · ${count} câu${preset.topic ? ` · ${esc(preset.topic)}` : ''}</p></div><div class="preset-actions">
      ${button('apply-exam-preset', 'Dùng mẫu', 'secondary', attrs)}
      ${button('edit-exam-preset', 'Cập nhật', 'text', attrs)}
      ${button('delete-exam-preset', 'Xóa', 'text danger', attrs)}
    </div></li>`;
  }).join('');
  showDialog('Mẫu đề', `<p class="hint">Môn ${esc(subject.name)}</p>${rows ? `<ul class="preset-entries">${rows}</ul>` : '<p>Chưa có mẫu đề cho môn này.</p>'}<div id="modal-error" role="alert"></div>`,
    button('close-dialog', 'Đóng') + button('edit-exam-preset', 'Lưu cấu hình hiện tại', 'primary'), true);
}

function editExamPresetDialog(preset?: ExamPreset) {
  showDialog(preset ? 'Cập nhật mẫu đề' : 'Lưu mẫu đề', `<label>Tên mẫu<input id="exam-preset-name" maxlength="80" value="${esc(preset?.name)}"></label>
    <p class="hint">${preset ? 'Mẫu sẽ dùng cấu hình đang hiển thị trên màn hình Tạo đề.' : 'Lưu số câu, chế độ, thời gian, cách trộn và cách phân bố hiện tại.'}</p><div id="modal-error" role="alert"></div>`,
    button('exam-presets', 'Quay lại') + button('save-exam-preset', 'Lưu mẫu', 'primary', `data-id="${esc(preset?.id)}"`));
}

function bankSubjectPicker(): string {
  return button('choose-subject', `${icon('bank')} ${esc(currentSubject()?.name ?? 'Chọn môn học')}`, 'bank-subject-picker', 'aria-haspopup="dialog"');
}
function pageSizePicker(list: 'bank' | 'history', size: number): string {
  return `<label class="page-size">Mục mỗi trang<select id="${list}-page-size">${pageSizes.map(value =>
    `<option value="${value}"${selected(value, size)}>${value}</option>`).join('')}</select></label>`;
}
function pageNavigation(list: 'bank' | 'history', page: number, pages: number): string {
  if (pages <= 1) return '';
  return `<nav class="pagination list-pagination" aria-label="${list === 'bank' ? 'Trang ngân hàng câu hỏi' : 'Trang lịch sử'}">
    ${button(`${list}-prev`, 'Trang trước', 'secondary', page === 0 ? 'disabled' : '')}
    <span role="status">Trang ${page + 1} / ${pages}</span>
    ${button(`${list}-next`, 'Trang sau', 'secondary', page === pages - 1 ? 'disabled' : '')}
  </nav>`;
}
type BankEntry =
  | { kind: 'single'; question: Question; startNumber: number }
  | { kind: 'group'; group: QuestionGroup; questions: Question[]; startNumber: number };

function buildBankEntries(questions: Question[]): BankEntry[] {
  const entries: BankEntry[] = [];
  const byGroup = new Map<string, Extract<BankEntry, { kind: 'group' }>>();
  let number = 1;
  for (const q of questions) {
    if (!q.group?.id) {
      entries.push({ kind: 'single', question: q, startNumber: number });
      number++;
      continue;
    }
    let entry = byGroup.get(q.group.id);
    if (!entry) {
      entry = { kind: 'group', group: q.group, questions: [], startNumber: number };
      byGroup.set(q.group.id, entry);
      entries.push(entry);
    }
    entry.questions.push(q);
    number++;
  }
  let running = 1;
  for (const entry of entries) {
    entry.startNumber = running;
    if (entry.kind === 'group') {
      entry.questions.sort((a, b) => (a.group?.order ?? 0) - (b.group?.order ?? 0));
      running += entry.questions.length;
    } else {
      running++;
    }
  }
  return entries;
}

function bankGroupCard(entry: Extract<BankEntry, { kind: 'group' }>): string {
  const { group, questions, startNumber } = entry;
  const endNumber = startNumber + questions.length - 1;
  const rangeLabel = questions.length > 1 ? `Câu ${startNumber}–${endNumber}` : `Câu ${startNumber}`;
  const topics = [...new Set(questions.map(q => q.topic))];
  const diffs = [...new Set(questions.map(q => q.difficulty))];
  const actions = `<div class="bank-row-actions">${button('edit-group', bankEditSvg, 'icon-button bank-edit-icon', `data-id="${esc(group.id)}" title="Sửa nhóm câu hỏi" aria-label="Sửa nhóm câu hỏi"`)}${button('delete-group', icon('trash'), 'icon-button danger', `data-id="${esc(group.id)}" title="Xóa cả nhóm câu hỏi" aria-label="Xóa cả nhóm câu hỏi"`)}</div>`;
  const subRows = questions.map((q, idx) => bankCard(q, startNumber + idx)).join('');
  return `<article class="bank-row bank-group-row" id="bank-group-${esc(group.id)}" tabindex="-1">
    <div class="bank-row-main">
      <div class="bank-cell-num"><strong>${rangeLabel}</strong><span class="tag tag-group bank-group-count">Nhóm · ${questions.length} câu</span></div>
      <div class="bank-cell-content">
        ${group.title ? `<div class="bank-group-title">${esc(group.title)}</div>` : ''}
        <div class="bank-group-passage">${groupPassageMarkup(group, true)}</div>
        <div class="bank-row-sub">
          <button type="button" class="bank-answer-toggle" data-action="toggle-bank-group" aria-expanded="false">${bankChevronSvg}<span>Xem ${questions.length} câu hỏi con trong nhóm</span></button>
        </div>
      </div>
      <div class="bank-cell-topic">${topics.map(t => `<span class="tag bank-pill">${esc(t)}</span>`).join('')}</div>
      <div class="bank-cell-diff">${diffs.map(d => `<span class="tag bank-pill difficulty-${d}">${difficultyNames[d]}</span>`).join('')}</div>
      <div class="bank-cell-actions">${actions}</div>
    </div>
    <div class="bank-group-drawer" aria-hidden="true"><div class="bank-group-inner">${subRows}</div></div>
  </article>`;
}

function bankView(): string {
  const subject = currentSubject();
  if (!subject) return pageHeading('Ngân hàng câu hỏi', 'Quản lý môn học và tài liệu của bạn.', button('choose-subject', 'Môn học', 'primary')) + emptyState('Ngân hàng đang trống', 'Tạo môn học hoặc nạp ngân hàng câu hỏi JSON.', button('choose-subject', 'Tạo môn học', 'primary') + button('import', `${icon('upload')} Nạp JSON`));
  const kw = query.trim().toLocaleLowerCase('vi');
  const filtered = subject.questions.filter(q => (selectedTopics === null || selectedTopics.includes(q.topic)) && (difficultyFilter === '*' || q.difficulty === difficultyFilter) && `${q.id} ${q.question} ${q.code} ${q.topic} ${q.explanation} ${q.group?.title ?? ''} ${q.group?.passage ?? ''} ${q.group?.code ?? ''}`.toLocaleLowerCase('vi').includes(kw));
  const entries = buildBankEntries(filtered);
  const pages = Math.max(1, Math.ceil(entries.length / bankPageSize));
  bankPage = Math.max(0, Math.min(bankPage, pages - 1));
  const first = bankPage * bankPageSize;
  const slice = entries.slice(first, first + bankPageSize);
  const startNum = slice.length ? slice[0].startNumber : 0;
  const lastEntry = slice[slice.length - 1];
  const endNum = lastEntry ? (lastEntry.kind === 'group' ? lastEntry.startNumber + lastEntry.questions.length - 1 : lastEntry.startNumber) : 0;
  const groupCount = entries.filter(e => e.kind === 'group').length;
  const tableContent = slice.length
    ? `<div class="bank-table-head"><span>Câu</span><span>Nội dung câu hỏi</span><span>Chủ đề</span><span>Độ khó</span><span>Thao tác</span></div>
       <div class="bank-rows">${slice.map(entry => entry.kind === 'group' ? bankGroupCard(entry) : bankCard(entry.question, entry.startNumber)).join('')}</div>`
    : `<div class="bank-empty-cell">${emptyState('Chưa tìm thấy câu phù hợp', 'Thử từ khóa khác hoặc xóa bộ lọc.', button('reset-filters', 'Xóa bộ lọc'))}</div>`;
  const footer = `<div class="bank-table-footer">
    <div class="bank-footer-left">
      <span class="meta">Hiển thị <strong>${startNum}–${endNum}</strong> trong <strong>${filtered.length}</strong> câu${groupCount ? ` (${groupCount} nhóm đề chung)` : ''}</span>
      <label class="bank-page-size-label"><span>Số dòng:</span><select id="bank-page-size" aria-label="Số mục mỗi trang">${pageSizes.map(n => `<option value="${n}"${selected(String(n), String(bankPageSize))}>${n} / trang</option>`).join('')}</select></label>
    </div>
    <nav class="bank-pager" aria-label="Trang ngân hàng câu hỏi">
      ${button('bank-prev', '‹ Trước', 'secondary bank-page-btn', bankPage === 0 ? 'disabled' : '')}
      <span class="bank-page-pill" aria-current="page">${bankPage + 1}</span>
      ${pages > 1 ? `<span class="meta">/ ${pages}</span>` : ''}
      ${button('bank-next', 'Sau ›', 'secondary bank-page-btn', bankPage >= pages - 1 ? 'disabled' : '')}
    </nav>
  </div>`;
  const dupCount = findBankDuplicates(subject.questions).length;
  return `${pageHeading('Ngân hàng câu hỏi', 'Khám phá nội dung trước khi bắt đầu làm đề.', (dupCount ? button('open-dup-compare', `Rà trùng (${dupCount})`, 'secondary dup-alert-btn') : button('open-dup-compare', 'Rà trùng')) + button('open-library', `${icon('library')} Tài liệu`) + button('export-subject', `${icon('download')} Xuất ZIP`) + button('import', `${icon('upload')} Nạp đề`) + button('add-group', `${icon('plus')} Thêm nhóm`) + button('add-question', `${icon('plus')} Thêm câu hỏi`, 'primary'))}
    <section class="panel bank-toolbar bank-toolbar-single">
      ${bankSubjectPicker()}
      <label class="search-field">${icon('search')}<input type="search" id="bank-search" placeholder="Tìm câu hỏi, đề nhóm, ID, code…" value="${esc(query)}" aria-label="Tìm câu hỏi"></label>
      ${button('choose-topics', `Chủ đề · ${selectedTopics === null ? 'Tất cả' : selectedTopics.length + ' đã chọn'}`, 'secondary bank-filter-btn')}
      <select id="difficulty-filter" class="bank-filter-select" aria-label="Lọc độ khó"><option value="*">Tất cả độ khó</option>${Object.entries(difficultyNames).map(([k, v]) => `<option value="${k}"${selected(k, difficultyFilter)}>${v}</option>`).join('')}</select>
    </section>
    <section class="panel bank-table-card">${tableContent}${footer}</section>`;
}
const previews = new Map<string, Question>();
function displayQuestion(q: Question): Question {
  if (!q.dynamic) return q;
  const key = `${subjectId}/${q.id}`;
  if (!previews.has(key)) previews.set(key, instantiate(q));
  return previews.get(key)!;
}
const bankChevronSvg = `<svg class="bank-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const bankEditSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg>`;

function bankCard(template: Question, number: number): string {
  const opening = `<article class="bank-row" id="bank-question-${esc(template.id)}" tabindex="-1">`;
  const actions = `<div class="bank-row-actions">${button('edit-question', bankEditSvg, 'icon-button bank-edit-icon', `data-id="${esc(template.id)}" title="Sửa câu hỏi" aria-label="Sửa câu hỏi ${esc(template.id)}"`)}${button('delete-question', icon('trash'), 'icon-button danger', `data-id="${esc(template.id)}" title="Xóa câu hỏi" aria-label="Xóa câu hỏi ${esc(template.id)}"`)}</div>`;
  try {
    const q = displayQuestion(template);
    return `${opening}
      <div class="bank-row-main">
        <div class="bank-cell-num"><strong>Câu ${number}</strong></div>
        <div class="bank-cell-content">
          ${questionBody(q)}
          <div class="bank-row-sub">
            <button type="button" class="bank-answer-toggle" data-action="toggle-bank-answer" aria-expanded="false">${bankChevronSvg}<span>Đáp án và giải thích</span></button>
            ${q.dynamic ? `<span class="bank-dynamic-inline"><span class="hint">Câu động</span>${button('preview-dynamic', 'Sinh lại mẫu', 'text', `data-id="${esc(q.id)}"`)}</span>` : ''}
          </div>
        </div>
        <div class="bank-cell-topic"><span class="tag bank-pill">${esc(q.topic)}</span>${q.dynamic || q.generatedVars ? '<span class="tag bank-pill">Câu động</span>' : ''}</div>
        <div class="bank-cell-diff"><span class="tag bank-pill difficulty-${q.difficulty}">${difficultyNames[q.difficulty]}</span></div>
        <div class="bank-cell-actions">${actions}</div>
      </div>
      <div class="bank-answer-drawer" aria-hidden="true"><div class="bank-answer-inner">${answerPreview(q)}</div></div>
    </article>`;
  } catch (error) {
    return `${opening}
      <div class="bank-row-main">
        <div class="bank-cell-num"><strong>Câu ${number}</strong></div>
        <div class="bank-cell-content">${questionBody(template)}<p class="inline-error">${esc((error as Error).message)}</p></div>
        <div class="bank-cell-topic"><span class="tag bank-pill">${esc(template.topic)}</span></div>
        <div class="bank-cell-diff"><span class="tag bank-pill difficulty-${template.difficulty}">${difficultyNames[template.difficulty]}</span></div>
        <div class="bank-cell-actions">${actions}</div>
      </div>
    </article>`;
  }
}
function answerPreview(q: Question): string {
  return `<div class="preview-options">${q.options.map((o, index) => `<div class="preview-option ${index === q.answer ? 'correct' : ''}"><b>${String.fromCharCode(65 + index)}</b><span class="prose">${questionProse(q, o)}</span>${index === q.answer ? icon('check') : ''}</div>`).join('')}</div><div class="explanation"><strong>Giải thích</strong><div class="prose">${questionProse(q, q.explanation)}</div></div>`;
}
function questionTags(q: Question): string {
  return `<span class="tag">${esc(q.topic)}</span><span class="tag difficulty-${q.difficulty}">${difficultyNames[q.difficulty]}</span>${q.dynamic || q.generatedVars ? '<span class="tag">Câu động</span>' : ''}`;
}
function attachmentMarkup(q: Question, slot: Attachment, controls: boolean): string | undefined {
  if (slot === 'code1' || slot === 'code2') {
    const code = questionCode(q)[slot];
    if (!code) return;
    const text = highlightCodeCached(code);
    if (!controls) return `<span class="embedded-code"><code>${text}</code></span>`;
    return `<span class="code-block"><span class="code-header"><span>Code ${slot.slice(-1)}</span>${button('copy-code', `${icon('copy')} Sao chép`, 'text', 'aria-label="Sao chép code"')}</span><code class="code-source">${text}</code></span>`;
  }
  const image = questionImages(q)[slot];
  if (!image) return;
  const mediaAttr = isMediaUri(image.src) ? ` data-media-src="${esc(image.src)}"` : '';
  const displaySrc = isMediaUri(image.src) ? (getCachedMediaUrl(image.src) ?? '') : image.src;
  const tag = `<img src="${esc(displaySrc)}"${mediaAttr} alt="${esc(image.caption || 'Ảnh minh họa câu hỏi')}" loading="lazy" referrerpolicy="no-referrer">`;
  const picture = controls ? `<button type="button" class="image-button" data-action="image" data-src="${esc(image.src)}" data-caption="${esc(image.caption)}" aria-label="Phóng to ảnh câu hỏi">${tag}</button>` : tag;
  return `<span class="embedded-image">${picture}${image.caption ? `<span class="image-caption">${esc(image.caption)}</span>` : ''}</span>`;
}

function questionProse(q: Question, text: string, controls = false): string {
  if (q.contentVersion === 2) {
    return renderRichHtml(text, {
      highlightCode: highlightCodeCached,
      controls,
      copyButtonHtml: button('copy-code', `${icon('copy')} Sao chép`, 'text', 'aria-label="Sao chép code"'),
    });
  }
  return q.contentVersion ? renderProse(text, slot => attachmentMarkup(q, slot, controls)) : esc(text);
}

function questionBody(q: Question, controls = true): string {
  const used = usedAttachments(q);
  const extra = [...codeSlots, ...imageSlots].filter(slot => !used.has(slot)).map(slot => attachmentMarkup(q, slot, controls) ?? '').join('');
  return `<div class="question-text">${questionProse(q, q.question, controls)}</div>${extra}`;
}

function groupPassageMarkup(group: QuestionGroup, controls = true): string {
  const fakeQ: Question = {
    id: group.id, topic: '', difficulty: 'medium', question: group.passage, options: [], answer: 0,
    code: group.code ?? '', image: group.image ?? '', imageCaption: group.imageCaption ?? '',
    contentVersion: group.contentVersion, explanation: '',
  };
  const bodyHtml = group.contentVersion === 2
    ? renderRichHtml(group.passage, {
      highlightCode: highlightCodeCached,
      controls,
      copyButtonHtml: button('copy-code', `${icon('copy')} Sao chép`, 'text', 'aria-label="Sao chép code"'),
    })
    : group.contentVersion === 1
      ? renderProse(group.passage, slot => attachmentMarkup(fakeQ, slot, controls))
      : esc(group.passage).replace(/\r?\n/g, '<br>');
  const extraCode = group.code && group.contentVersion !== 2
    ? (attachmentMarkup(fakeQ, 'code1', controls) ?? '')
    : '';
  const extraImage = group.image && group.contentVersion !== 2
    ? (attachmentMarkup(fakeQ, 'image1', controls) ?? '')
    : '';
  return `<div class="passage-body prose">${bodyHtml}</div>${extraCode}${extraImage}`;
}

function groupIndicesInAttempt(a: Attempt, groupId: string): number[] {
  const indices: number[] = [];
  for (let i = 0; i < a.questions.length; i++) {
    if (a.questions[i].group?.id === groupId) indices.push(i);
  }
  return indices;
}

function formatQuestionRange(indices: number[]): string {
  if (!indices.length) return '';
  if (indices.length === 1) return `Câu ${indices[0] + 1}`;
  const contiguous = indices.every((v, idx) => idx === 0 || v === indices[idx - 1] + 1);
  return contiguous
    ? `Câu ${indices[0] + 1}–${indices[indices.length - 1] + 1}`
    : `Câu ${indices.map(i => i + 1).join(', ')}`;
}

type PaperContent = 'exam' | 'answers' | 'solutions';

function paperMarkup(draft: Attempt, content: PaperContent): string {
  const title = { exam: 'Đề giấy', answers: 'Đáp án', solutions: 'Lời giải' }[content];
  const minutes = draft.deadline === null ? 0 : (draft.deadline - draft.startedAt) / 60000;
  const header = `<header class="paper-header"><h3>${title} · ${esc(draft.subject)}</h3>
    <p>${draft.questions.length} câu · ${minutes ? `${minutes} phút` : 'Không giới hạn thời gian'}</p>
    ${content === 'exam' ? '<p>Họ và tên: ................................................................</p>' : ''}</header>`;
  if (content === 'answers') {
    return header + `<ol class="paper-answers">${draft.questions.map(q => `<li>${String.fromCharCode(65 + q.answer)}</li>`).join('')}</ol>`;
  }
  let lastGroupId: string | undefined;
  return header + draft.questions.map((q, index) => {
    let passageBlock = '';
    if (q.group && q.group.id !== lastGroupId) {
      const range = formatQuestionRange(groupIndicesInAttempt(draft, q.group.id));
      passageBlock = `<section class="paper-passage"><h4>Đề bài chung (${range})${q.group.title ? ` · ${esc(q.group.title)}` : ''}</h4>${groupPassageMarkup(q.group, false)}</section>`;
    }
    lastGroupId = q.group?.id;
    return `${passageBlock}<section class="paper-question">
    <h4>Câu ${index + 1}</h4>${questionBody(q, false)}
    <ol type="A">${q.options.map((option, choice) =>
    `<li>${questionProse(q, option)}${content === 'solutions' && choice === q.answer ? ' <strong>(Đáp án đúng)</strong>' : ''}</li>`).join('')}</ol>
    ${content === 'solutions' && q.explanation.trim() ? `<p class="paper-explanation"><strong>Giải thích:</strong> ${questionProse(q, q.explanation)}</p>` : ''}
    </section>`;
  }).join('');
}

function paperPreview(draft: Attempt) {
  showDialog('Xem trước đề giấy', `<div class="paper-toolbar">
    <label>Nội dung<select id="paper-content"><option value="exam">Đề</option><option value="answers">Đáp án</option><option value="solutions">Lời giải</option></select></label>
    <label>Thu phóng<select id="paper-zoom"><option value=".5">50%</option><option value=".75" selected>75%</option><option value="1">100%</option></select></label>
    <div class="paper-navigation" aria-label="Chuyển trang">
      <button type="button" class="button secondary" id="paper-prev">Trang trước</button>
      <span id="paper-position" role="status"></span>
      <button type="button" class="button secondary" id="paper-next">Trang sau</button>
    </div>
    </div><div class="paper-viewport" tabindex="0" aria-label="Bản xem trước A4">
      <div class="paper-sheet"><div class="paper-clip"><div class="paper-columns"></div></div></div>
    </div>`, button('close-dialog', 'Đóng'), true);
  const dialog = document.querySelector<HTMLDialogElement>('dialog')!;
  dialog.classList.add('paper-dialog');
  const viewport = dialog.querySelector<HTMLElement>('.paper-viewport')!;
  const columns = dialog.querySelector<HTMLElement>('.paper-columns')!;
  const sheet = dialog.querySelector<HTMLElement>('.paper-sheet')!;
  const position = dialog.querySelector<HTMLElement>('#paper-position')!;
  const previous = dialog.querySelector<HTMLButtonElement>('#paper-prev')!;
  const next = dialog.querySelector<HTMLButtonElement>('#paper-next')!;
  const content = dialog.querySelector<HTMLSelectElement>('#paper-content')!;
  const zoom = dialog.querySelector<HTMLSelectElement>('#paper-zoom')!;
  let page = 0;

  function showPage() {
    if (!dialog.open) return;
    const style = getComputedStyle(columns);
    // Each overflow column is one A4 content area. The gap accounts for both page margins.
    const stride = Number.parseFloat(style.width) + Number.parseFloat(style.columnGap);
    const count = Math.max(1, 1 + Math.round((columns.scrollWidth - columns.clientWidth) / stride));
    page = Math.min(Math.max(0, page), count - 1);
    columns.style.transform = `translateX(${-page * stride}px)`;
    position.textContent = `Trang ${page + 1}/${count} · A4`;
    previous.disabled = page === 0;
    next.disabled = page === count - 1;
  }
  function showContent() {
    page = 0;
    columns.style.transform = '';
    columns.innerHTML = paperMarkup(draft, content.value as PaperContent);
    for (const image of columns.querySelectorAll('img')) image.loading = 'eager';
    showPage();
    viewport.scrollTo(0, 0);
  }
  function turnPage(offset: number) {
    page += offset;
    showPage();
    viewport.scrollTop = 0;
  }
  previous.onclick = () => turnPage(-1);
  next.onclick = () => turnPage(1);
  content.onchange = showContent;
  zoom.onchange = () => { sheet.style.zoom = zoom.value; showPage(); };
  columns.addEventListener('load', showPage, true);
  columns.addEventListener('error', showPage, true);
  showContent();
  void document.fonts?.ready.then(showPage);
}

const shortDate = (time: number) => new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' }).format(time);
const scoreText = (score: number) => score.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const modeName = (mode: Attempt['mode']) => mode === 'exam' ? 'Thi thử' : 'Luyện tập';
const scoreChange = (delta: number) => `${delta >= .05 ? '+' : ''}${scoreText(Math.abs(delta) < .05 ? 0 : delta)} điểm`;

function dashboardRange(): DateRange | null {
  return dashboardPeriod === 'custom' ? dashboardCustomRange : dateRange(dashboardPeriod, '', '');
}

function scoreChart(results: Result[], subjectNames: Map<string, string>): string {
  const width = Math.max(440, results.length * 26 + 64);
  const height = 200;
  const span = results.at(-1)!.time - results[0].time;
  const spread = width - 64 - (results.length - 1) * 26;
  const series = new Map<string, { label: string; index: number; points: string[] }>();
  const y = (score: number) => 184 - score * 16.8;
  const points = results.map((row, index) => {
    const { attempt, time, correct, score } = row;
    const x = results.length === 1 ? width / 2 : 32 + index * 26 + (span ? (time - results[0].time) / span * spread : index / (results.length - 1) * spread);
    const subject = subjectNames.get(attempt.subjectId) ?? attempt.subject;
    const key = JSON.stringify([attempt.subjectId, attempt.mode]);
    const group = series.get(key) ?? { label: `${subject} · ${modeName(attempt.mode)}`, index: series.size, points: [] };
    group.points.push(`${x},${y(score)}`);
    series.set(key, group);
    const summary = stats(attempt);
    const label = `${group.label} · ${date(time)} · ${scoreText(score)}/10 · ${summary.wrong} câu sai`;
    return `<button type="button" class="dashboard-point series-${group.index % 6}" style="left:${x / width * 100}%;top:${y(score)}px" data-action="review" data-id="${esc(attempt.id)}" data-series="${group.index}" data-tip-subject="${esc(subject)}" data-tip-mode="${esc(modeName(attempt.mode))}" data-tip-score="${scoreText(score)}" data-tip-wrong="${summary.wrong}" data-tip-blank="${summary.blank}" data-tip-correct="${correct}" data-tip-total="${attempt.questions.length}" data-tip-date="${esc(date(time))}" data-tip-duration="${esc(duration(time - attempt.startedAt))}" aria-label="${esc('Xem bài: ' + label)}"></button>`;
  });
  return `<div class="dashboard-chart-wrap"><div class="dashboard-chart-scroll"><div class="dashboard-chart" style="min-width:${width}px">
    <svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
      ${[0, 2, 4, 6, 8, 10].map(tick => `<line x1="32" x2="${width - 26}" y1="${y(tick)}" y2="${y(tick)}"/><text x="20" y="${y(tick) + 4}" text-anchor="end">${tick}</text>`).join('')}
      ${[...series.values()].map(group => `<g class="chart-series series-${group.index % 6}" data-series="${group.index}">
        <polyline class="chart-line" points="${group.points.join(' ')}" fill="none" stroke="currentColor" stroke-width="2.2" vector-effect="non-scaling-stroke"/>
        <polyline class="chart-hit-line" points="${group.points.join(' ')}" fill="none" stroke="transparent" stroke-width="16" vector-effect="non-scaling-stroke"/>
      </g>`).join('')}
    </svg>${points.join('')}
    <div class="dashboard-dates"><span>${shortDate(results[0].time)}</span>${span ? `<span>${shortDate(results.at(-1)!.time)}</span>` : ''}</div>
  </div></div><ul class="dashboard-legend">${[...series.values()].map(group => `<li class="dashboard-legend-item" data-series="${group.index}"><i class="series-${group.index % 6}"></i><span>${esc(group.label)}</span></li>`).join('')}</ul><div class="chart-tooltip" hidden role="tooltip"></div></div>`;
}

function topicResultsPanel(results: Result[], subjectNames: Map<string, string>): string {
  if (!subjectNames.has(topicResultSubjectId)) topicResultSubjectId = '';
  const subjectFilter = dashboardSubjectId || topicResultSubjectId;
  const topics = topicResults(subjectFilter ? results.filter(row => row.attempt.subjectId === subjectFilter) : results);
  const pageCount = Math.max(1, Math.ceil(topics.length / topicsPerPage));
  topicResultPage = Math.min(Math.max(0, topicResultPage), pageCount - 1);
  const first = topicResultPage * topicsPerPage;
  const bank = new Map(data.subjects.map(subject => [subject.id, new Set(subject.questions.map(q => q.topic))]));
  return `<section class="panel dashboard-section" aria-labelledby="topic-results-title">
    <div class="dashboard-topic-heading">
      <h2 id="topic-results-title" tabindex="-1">Kết quả theo chủ đề</h2>
      ${dashboardSubjectId ? `<span class="meta">${esc(subjectNames.get(dashboardSubjectId))}</span>` :
      `<label>Môn học<select id="topic-result-subject"><option value="">Tất cả môn học</option>${[...subjectNames].map(([id, name]) =>
        `<option value="${esc(id)}"${selected(id, topicResultSubjectId)}>${esc(name)}</option>`).join('')}</select></label>`}
    </div>
    ${topics.length ? `<p class="meta">Tỷ lệ đúng thấp được xếp trước. Tổng số câu gồm cả câu bỏ trống.</p>
    <ul class="dashboard-topics">${topics.slice(first, first + topicsPerPage).map(topic => {
          const name = subjectNames.get(topic.subjectId);
          const label = `${topic.name} · ${name}`;
          const study = bank.get(topic.subjectId)?.has(topic.name)
            ? button('study-topic', 'Ôn chủ đề này', 'secondary', `data-id="${esc(topic.subjectId)}" data-topic="${esc(topic.name)}" aria-label="Ôn chủ đề ${esc(label)}"`)
            : '<span class="meta topic-study-action">Không còn câu trong ngân hàng</span>';
          return `<li><div><strong>${esc(topic.name)}</strong>${!subjectFilter ? `<small>${esc(name)}</small>` : ''}</div>
        <progress max="${topic.total}" value="${topic.correct}" aria-label="Tỷ lệ đúng của ${esc(label)}"></progress>
        <span>${Math.round(topic.correct / topic.total * 100)}% · ${topic.correct}/${topic.total} câu · ${topic.attempts} lượt</span>${study}</li>`;
        }).join('')}</ul>
    ${pageCount > 1 ? `<div class="pagination" aria-label="Trang kết quả theo chủ đề">
      ${button('topic-results-prev', 'Trang trước', 'secondary', topicResultPage === 0 ? 'disabled' : '')}
      <span class="meta">Trang ${topicResultPage + 1}/${pageCount} · ${topics.length} chủ đề</span>
      ${button('topic-results-next', 'Trang sau', 'secondary', topicResultPage === pageCount - 1 ? 'disabled' : '')}
    </div>` : ''}` : '<p class="hint">Môn này chưa có kết quả theo chế độ và khoảng thời gian đang chọn.</p>'}
  </section>`;
}

function dashboardView(): string {
  const subjects = historySubjects().sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  const subjectNames = new Map(subjects.map(item => [item.id, item.name]));
  if (!subjectNames.has(dashboardSubjectId)) dashboardSubjectId = '';
  const range = dashboardRange();
  const awaitingDates = dashboardPeriod === 'custom' && !range;
  const results = awaitingDates ? [] : dashboardResults(data.history, dashboardSubjectId, dashboardMode, range);
  const mean = average(results);
  const latest = results.at(-1);
  const lastMatching = latest && results.slice(0, -1).reverse().find(row =>
    row.attempt.subjectId === latest.attempt.subjectId && row.attempt.mode === latest.attempt.mode);
  const comparison = range && mean !== null ? previousRange(range) : null;
  const previousMean = comparison
    ? average(dashboardResults(data.history, dashboardSubjectId, dashboardMode, comparison)) : null;
  const firstAction = data.subjects.length ? button('go-setup', 'Tạo đề', 'primary') : button('go-bank', 'Mở Ngân hàng', 'primary');
  return `${pageHeading('Dashboard', 'Theo dõi điểm và xem chủ đề cần ôn.', button('dashboard-history', 'Xem lịch sử', 'secondary', awaitingDates ? 'disabled' : ''))}
    ${resumeBanner()}
    <section class="panel dashboard-filters" aria-label="Bộ lọc Dashboard">
      <label>Môn học<select id="dashboard-subject"><option value="">Tất cả môn học</option>${subjects.map(item => `<option value="${esc(item.id)}"${selected(item.id, dashboardSubjectId)}>${esc(item.name)}</option>`).join('')}</select></label>
      <label>Chế độ<select id="dashboard-mode">${(['all', 'exam', 'practice'] as const).map(mode => `<option value="${mode}"${selected(mode, dashboardMode)}>${mode === 'all' ? 'Tất cả chế độ' : modeName(mode)}</option>`).join('')}</select></label>
      <label>Khoảng thời gian<select id="dashboard-period">${[['7', '7 ngày'], ['30', '30 ngày'], ['90', '90 ngày'], ['all', 'Toàn bộ'], ['custom', 'Tùy chọn']].map(([value, label]) => `<option value="${value}"${selected(value, dashboardPeriod)}>${label}</option>`).join('')}</select></label>
      ${dashboardPeriod === 'custom' ? `<label>Từ ngày<input id="dashboard-from" type="date" value="${esc(dashboardFrom)}"></label><label>Đến ngày<input id="dashboard-to" type="date" value="${esc(dashboardTo)}"></label>${button('dashboard-dates', 'Áp dụng')}<p id="dashboard-date-error" class="inline-error" role="alert"></p>` : ''}
    </section>
    ${!latest || mean === null
      ? emptyState(awaitingDates ? 'Chọn khoảng thời gian' : 'Chưa có kết quả phù hợp', awaitingDates ? 'Chọn ngày bắt đầu và ngày kết thúc rồi bấm Áp dụng.' : data.history.length ? 'Thử đổi môn, chế độ hoặc khoảng thời gian.' : 'Điểm sẽ xuất hiện sau khi bạn nộp bài.', data.history.length || awaitingDates ? '' : firstAction, 'dashboard')
      : `<dl class="dashboard-metrics">
        <div class="panel"><dt>Lượt làm</dt><dd>${results.length}</dd></div>
        <div class="panel"><dt>Điểm trung bình</dt><dd>${scoreText(mean)}</dd><small>${comparison ? previousMean === null ? 'Kỳ trước chưa có dữ liệu' : `${scoreChange(mean - previousMean)} so với ${shortDate(comparison.start)} – ${shortDate(comparison.end - 1)}` : 'Thang điểm 10'}</small></div>
        <div class="panel"><dt>Điểm cao nhất</dt><dd>${scoreText(results.reduce((best, row) => Math.max(best, row.score), 0))}</dd></div>
        <div class="panel"><dt>Điểm gần nhất</dt><dd>${scoreText(latest.score)}</dd><small>${lastMatching ? `${scoreChange(latest.score - lastMatching.score)} so với lượt trước cùng môn và chế độ` : 'Chưa đủ lượt để so sánh'}</small></div>
      </dl>
      <section class="panel dashboard-section"><h2>Tiến độ điểm</h2>${scoreChart(results, subjectNames)}</section>
      ${topicResultsPanel(results, subjectNames)}
      <section class="panel dashboard-section"><h2>Lượt làm gần đây</h2><ul class="dashboard-recent">${results.slice(-5).reverse().map(({ attempt, score, time }) => `<li><div><strong>${esc(subjectNames.get(attempt.subjectId) ?? attempt.subject)}</strong><small>${modeName(attempt.mode)} · ${date(time)}</small></div><span>${scoreText(score)}/10</span>${button('review', 'Xem bài', 'secondary', `data-id="${esc(attempt.id)}"`)}</li>`).join('')}</ul></section>`}
  `;
}

async function refreshLibrary() {
  try {
    libraryDocs = await listLibraryDocuments();
  } catch {
    libraryDocs = [];
  }
}

function libraryView(): string {
  const subject = currentSubject();
  if (!subject) {
    return pageHeading('Tài liệu', 'Lưu trữ, phân loại và mở tài liệu ôn tập theo từng môn học.', button('go-bank', 'Mở Ngân hàng', 'primary'))
      + emptyState('Chưa có môn học', 'Tạo môn học trong Ngân hàng trước khi thêm tài liệu.', button('go-bank', 'Tạo môn trong Ngân hàng', 'primary'));
  }
  const subjectDocs = libraryDocs.filter(d => d.subjectId === subject.id);
  const trashCount = subjectDocs.filter(d => !!d.trashedAt).length;
  const activeCount = subjectDocs.length - trashCount;
  const topics = topicsOf(subject).map(t => t.name);
  const pool = subjectDocs.filter(d => (libraryTrash ? !!d.trashedAt : !d.trashedAt));
  const qLower = libraryQuery.trim().toLocaleLowerCase('vi');
  const filtered = pool
    .filter(d => {
      if (libraryTopic === '__unassigned__' && d.topics.length > 0) return false;
      if (libraryTopic !== '*' && libraryTopic !== '__unassigned__' && !d.topics.includes(libraryTopic)) return false;
      if (libraryKind !== 'all' && d.kind !== libraryKind) return false;
      if (qLower && !`${d.title} ${d.fileName} ${d.note} ${d.topics.join(' ')}`.toLocaleLowerCase('vi').includes(qLower)) return false;
      return true;
    })
    .sort((a, b) => {
      if (librarySort === 'oldest') return a.createdAt - b.createdAt;
      if (librarySort === 'name') return a.title.localeCompare(b.title, 'vi');
      if (librarySort === 'size') return b.size - a.size;
      return b.createdAt - a.createdAt;
    });

  const visibleIds = new Set(filtered.map(d => d.id));
  for (const id of [...librarySelected]) {
    if (!visibleIds.has(id)) librarySelected.delete(id);
  }
  const allChecked = filtered.length > 0 && filtered.every(d => librarySelected.has(d.id));
  const selectedCount = librarySelected.size;

  const headingActions = `
    <div class="segmented segmented-sliding library-mode-toggle ${libraryTrash ? 'is-advanced' : ''}" aria-label="Chế độ xem thư viện">
      <span class="segmented-thumb" aria-hidden="true"></span>
      <button type="button" data-action="library-view-mode" data-mode="active" class="${!libraryTrash ? 'active' : ''}" aria-pressed="${!libraryTrash}">Tài liệu (${activeCount})</button>
      <button type="button" data-action="library-view-mode" data-mode="trash" class="${libraryTrash ? 'active' : ''}" aria-pressed="${libraryTrash}">Thùng rác (${trashCount})</button>
    </div>
    ${!libraryTrash ? button('add-document', `${icon('plus')} Thêm tài liệu`, 'primary') : ''}
  `;

  const bulkBar = selectedCount > 0
    ? `<div class="library-bulk-bar">
        <span>Đã chọn <strong>${selectedCount}</strong> tài liệu</span>
        <div class="library-bulk-actions">
          ${!libraryTrash
      ? `${button('prepare-ai', '✨ Chuẩn bị cho AI', 'primary')}${button('bulk-trash-docs', 'Chuyển thùng rác', 'secondary')}`
      : `${button('bulk-restore-docs', 'Khôi phục', 'primary')}${button('bulk-delete-docs', 'Xóa vĩnh viễn', 'danger-solid')}`}
          ${button('clear-lib-selection', 'Bỏ chọn', 'text')}
        </div>
      </div>`
    : '';

  const rows = filtered.map(doc => {
    const isChecked = librarySelected.has(doc.id);
    const topicPills = doc.topics.length
      ? doc.topics.map(t => `<span class="tag bank-pill">${esc(t)}</span>`).join('')
      : '<span class="tag bank-pill lib-unassigned">Chưa phân loại</span>';
    const hasMindMap = !!doc.mindmap;
    const mindmapSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M7.5 12h4.5c1.5 0 2-6 4.5-6M12 12c1.5 0 2 6 4.5 6"/></svg>`;
    const rowActions = !libraryTrash
      ? `${button('open-doc', 'Mở', 'secondary bank-edit-btn', `data-id="${esc(doc.id)}"`)}${button('open-mindmap', `${mindmapSvg}<span>Tổng hợp</span>`, hasMindMap ? 'quiet bank-edit-btn lib-mm-btn has-mm' : 'secondary bank-edit-btn lib-mm-btn', `data-id="${esc(doc.id)}" title="${hasMindMap ? `Xem sơ đồ tổng hợp (${countMindMapNodes(doc.mindmap!)} nút)` : 'Nạp sơ đồ tổng hợp cho tài liệu'}"`)}${button('edit-doc', bankEditSvg, 'icon-button bank-edit-icon', `data-id="${esc(doc.id)}" title="Chi tiết & sửa" aria-label="Sửa ${esc(doc.title)}"`)}${button('trash-doc', icon('trash'), 'icon-button danger', `data-id="${esc(doc.id)}" title="Chuyển vào thùng rác" aria-label="Xóa ${esc(doc.title)}"`)}`
      : `${button('restore-doc', 'Khôi phục', 'secondary bank-edit-btn', `data-id="${esc(doc.id)}"`)}${button('delete-doc-forever', icon('trash'), 'icon-button danger', `data-id="${esc(doc.id)}" title="Xóa vĩnh viễn" aria-label="Xóa vĩnh viễn ${esc(doc.title)}"`)}`;
    return `<article class="lib-row ${isChecked ? 'is-selected' : ''}">
      <div class="lib-cell-check"><input type="checkbox" data-lib-select="${esc(doc.id)}"${checked(isChecked)} aria-label="Chọn ${esc(doc.title)}"></div>
      <div class="lib-cell-name">
        <button type="button" class="lib-title-btn" data-action="${libraryTrash ? 'edit-doc' : 'open-doc'}" data-id="${esc(doc.id)}">${esc(doc.title)}</button>
        <span class="lib-sub-meta">${esc(doc.fileName)}${doc.note ? ` · ${esc(doc.note)}` : ''}</span>
      </div>
      <div class="lib-cell-center"><span class="tag bank-pill lib-kind-${doc.kind}">${documentKindLabel(doc.kind)}</span></div>
      <div class="lib-cell-topics">${topicPills}</div>
      <div class="lib-cell-center lib-size">${formatFileSize(doc.size)}</div>
      <div class="lib-cell-center lib-date">${shortDate(doc.createdAt)}</div>
      <div class="lib-cell-center"><div class="bank-row-actions">${rowActions}</div></div>
    </article>`;
  }).join('');

  const tableContent = filtered.length
    ? `<div class="lib-table-head"><span><input type="checkbox" id="lib-select-all"${checked(allChecked)} aria-label="Chọn tất cả"></span><span>Tên tài liệu</span><span>Loại</span><span>Chủ đề</span><span>Dung lượng</span><span>Ngày thêm</span><span>Thao tác</span></div>
       <div class="bank-rows">${rows}</div>`
    : `<div class="bank-empty-cell">${emptyState(
      libraryTrash ? 'Thùng rác đang trống' : 'Chưa có tài liệu nào',
      libraryTrash ? 'Các tài liệu bạn xóa tạm sẽ nằm ở đây để có thể khôi phục.' : 'Kéo thả file PDF, TXT, Markdown, ảnh, Office hoặc gói .ZIP (gồm .md + .json sơ đồ cây) vào đây, hoặc bấm "+ Thêm tài liệu".',
      !libraryTrash ? button('add-document', `${icon('plus')} Thêm tài liệu`, 'primary') : '',
    )}</div>`;

  const totalSize = pool.reduce((sum, d) => sum + d.size, 0);
  const footer = `<div class="bank-table-footer">
    <div class="bank-footer-left">
      <span class="meta">Hiển thị <strong>${filtered.length}</strong> / <strong>${pool.length}</strong> tài liệu · Tổng dung lượng <strong>${formatFileSize(totalSize)}</strong></span>
    </div>
    <span class="hint">Lưu cục bộ (offline) · Quản lý môn &amp; chủ đề tại ${button('go-bank', 'Ngân hàng', 'text')}</span>
  </div>`;

  return `${pageHeading('Tài liệu', 'Lưu trữ, phân loại và chuẩn bị tài liệu ôn tập theo từng môn học.', headingActions)}
    <section class="panel bank-toolbar bank-toolbar-single lib-toolbar">
      ${bankSubjectPicker()}
      <label class="search-field">${icon('search')}<input type="search" id="lib-search" placeholder="Tìm tên tài liệu, ghi chú…" value="${esc(libraryQuery)}" aria-label="Tìm tài liệu"></label>
      <select id="lib-topic" class="bank-filter-select" aria-label="Lọc chủ đề">
        <option value="*"${selected('*', libraryTopic)}>Tất cả chủ đề</option>
        <option value="__unassigned__"${selected('__unassigned__', libraryTopic)}>Chưa phân loại</option>
        ${topics.map(t => `<option value="${esc(t)}"${selected(t, libraryTopic)}>${esc(t)}</option>`).join('')}
      </select>
      <select id="lib-kind" class="bank-filter-select lib-kind-select" aria-label="Lọc loại file">
        <option value="all"${selected('all', libraryKind)}>Mọi loại file</option>
        <option value="pdf"${selected('pdf', libraryKind)}>PDF</option>
        <option value="image"${selected('image', libraryKind)}>Ảnh</option>
        <option value="text"${selected('text', libraryKind)}>Văn bản (TXT/MD)</option>
        <option value="office"${selected('office', libraryKind)}>Office (DOCX/PPTX)</option>
      </select>
      <div class="history-sort-wrap">${historySortSvg}<select id="lib-sort" class="bank-filter-select history-sort-select" aria-label="Sắp xếp tài liệu">
        <option value="newest"${selected('newest', librarySort)}>Mới nhất</option>
        <option value="oldest"${selected('oldest', librarySort)}>Cũ nhất</option>
        <option value="name"${selected('name', librarySort)}>Tên A → Z</option>
        <option value="size"${selected('size', librarySort)}>Dung lượng lớn</option>
      </select></div>
    </section>
    ${bulkBar}
    <section class="panel bank-table-card lib-drop-target" id="lib-drop-zone">${tableContent}${footer}</section>`;
}

function renderPendingLibraryPreview(batch: PreparedLibraryBatch | null): string {
  if (!batch || !batch.items.length) {
    return '<p class="hint">Chưa chọn file nào. Hỗ trợ PDF, TXT, MD, PNG, JPG, WebP, DOCX, PPTX, XLSX và gói <strong>.ZIP</strong> (tự động giải nén file tổng hợp <code>.md</code> kèm ghép cặp <code>.json</code> sơ đồ cây)…</p>';
  }
  const mmTotal = batch.pairedMindMapCount + batch.autoMindMapCount + batch.standaloneMindMapCount;
  const parts: string[] = [];
  if (batch.zipCount) parts.push(`Đã giải nén ${batch.zipCount} gói ZIP`);
  parts.push(`${batch.items.length} tài liệu`);
  if (mmTotal) {
    const detail = batch.pairedMindMapCount && batch.autoMindMapCount
      ? `${batch.pairedMindMapCount} từ JSON + ${batch.autoMindMapCount} tự tạo từ MD`
      : batch.pairedMindMapCount
        ? `${batch.pairedMindMapCount} ghép từ JSON`
        : batch.autoMindMapCount
          ? `${batch.autoMindMapCount} tự tạo từ MD`
          : `${batch.standaloneMindMapCount} sơ đồ JSON`;
    parts.push(`${mmTotal} sơ đồ cây (${detail})`);
  }
  const summaryBanner = `<p class="hint" style="margin:6px 0 8px"><strong>${esc(parts.join(' · '))}</strong></p>`;
  const rows = batch.items.map(item => {
    const mmBadge = item.mindmapSource === 'paired-json'
      ? ` <span class="badge soft" title="${esc(`Ghép với ${item.pairedJsonName ?? 'JSON'}`)}">+ Sơ đồ JSON</span>`
      : item.mindmapSource === 'markdown-auto'
        ? ' <span class="badge soft">+ Sơ đồ từ MD</span>'
        : item.mindmapSource === 'standalone-json'
          ? ' <span class="badge soft">Sơ đồ JSON</span>'
          : '';
    return `<li><strong>${esc(item.title)}</strong> <span class="meta">${esc(item.fileName)} · ${formatFileSize(item.size)}</span>${mmBadge}</li>`;
  }).join('');
  return `${summaryBanner}<ul class="lib-pending-list">${rows}</ul>`;
}

async function preparePendingLibrarySelection(files: File[]) {
  pendingLibraryFiles = [...files];
  pendingLibraryBatch = null;
  const host = document.querySelector('#lib-pending-files');
  const errEl = document.querySelector('#modal-error');
  if (errEl) errEl.textContent = '';
  if (!files.length) {
    if (host) host.innerHTML = renderPendingLibraryPreview(null);
    return;
  }
  if (host) host.innerHTML = '<p class="hint">Đang đọc và ghép cặp tài liệu / sơ đồ cây…</p>';
  try {
    const batch = await prepareLibraryImports(files);
    if (pendingLibraryFiles.length !== files.length) return;
    pendingLibraryBatch = batch;
    if (host) host.innerHTML = renderPendingLibraryPreview(batch);
  } catch (error) {
    pendingLibraryBatch = null;
    if (host) host.innerHTML = '<p class="hint">Không đọc được file đã chọn.</p>';
    if (errEl) errEl.textContent = (error as Error).message;
  }
}

function addDocumentDialog(initialFiles: File[] = []) {
  const subject = currentSubject();
  if (!subject) throw new Error('Hãy tạo môn học trong Ngân hàng trước.');
  pendingLibraryFiles = [...initialFiles];
  pendingLibraryBatch = null;
  const topics = topicsOf(subject).map(t => t.name);
  const fileSummary = pendingLibraryFiles.length
    ? '<p class="hint">Đang đọc và ghép cặp tài liệu / sơ đồ cây…</p>'
    : renderPendingLibraryPreview(null);
  const topicCheckboxes = topics.length
    ? `<div class="lib-topic-checks">${topics.map(t => `<label class="lib-topic-pill"><input type="checkbox" name="lib-add-topic" value="${esc(t)}"><span>${esc(t)}</span></label>`).join('')}</div>`
    : '<p class="hint">Môn này chưa có chủ đề. Tài liệu sẽ lưu ở mục <strong>Chưa phân loại</strong>.</p>';
  showDialog('Thêm tài liệu', `<div class="lib-add-form">
    <p class="hint">Môn học: <strong>${esc(subject.name)}</strong> · Chế độ: <strong>Sao chép vào kho tài liệu cục bộ (offline)</strong>. File trùng nội dung (SHA-256) sẽ tự gộp chủ đề và sơ đồ cây thay vì nhân đôi.</p>
    <div class="lib-picker-box form-row">
      <label class="button secondary lib-pick-btn">${icon('upload')} Chọn file hoặc gói .ZIP từ máy<input type="file" id="lib-file-input" multiple hidden></label>
      <div id="lib-pending-files">${fileSummary}</div>
    </div>
    <div class="form-row"><span class="rt-field-label">Gắn chủ đề (tùy chọn, có thể chọn nhiều)</span>${topicCheckboxes}</div>
    <label class="form-row">Ghi chú ngắn<input id="lib-add-note" maxlength="500" placeholder="Ví dụ: Slide chương 3, đề cương ôn cuối kỳ…"></label>
    <div id="modal-error" role="alert"></div>
  </div>`, button('close-dialog', 'Hủy') + button('confirm-add-documents', 'Lưu tài liệu', 'primary'), true);
  if (pendingLibraryFiles.length) void preparePendingLibrarySelection(pendingLibraryFiles);
}

function editDocumentDialog(docId: string) {
  const doc = libraryDocs.find(d => d.id === docId);
  if (!doc) throw new Error('Không tìm thấy tài liệu.');
  const subject = data.subjects.find(s => s.id === doc.subjectId);
  const topics = subject ? topicsOf(subject).map(t => t.name) : [];
  editingDocumentId = doc.id;
  const topicCheckboxes = topics.length
    ? `<div class="lib-topic-checks">${topics.map(t => `<label class="lib-topic-pill"><input type="checkbox" name="lib-edit-topic" value="${esc(t)}"${checked(doc.topics.includes(t))}><span>${esc(t)}</span></label>`).join('')}</div>`
    : '<p class="hint">Môn này chưa có chủ đề.</p>';
  showDialog('Chi tiết tài liệu', `<div class="lib-edit-form">
    <label>Tên hiển thị<input id="lib-edit-title" value="${esc(doc.title)}" maxlength="140"></label>
    <label class="form-row">Ghi chú<textarea id="lib-edit-note" class="lib-note-area" maxlength="500" placeholder="Ghi chú nội dung, số trang cần ôn…">${esc(doc.note)}</textarea></label>
    <div class="form-row"><span class="rt-field-label">Chủ đề liên quan</span>${topicCheckboxes}</div>
    <dl class="lib-meta-grid form-row">
      <div><dt>File gốc</dt><dd>${esc(doc.fileName)}</dd></div>
      <div><dt>Loại &amp; Dung lượng</dt><dd>${documentKindLabel(doc.kind)} · ${formatFileSize(doc.size)}</dd></div>
      <div><dt>Ngày thêm</dt><dd>${date(doc.createdAt)}</dd></div>
      <div><dt>Checksum SHA-256</dt><dd><code>${esc(doc.sha256.slice(0, 16))}…</code></dd></div>
    </dl>
    <div class="settings-actions form-row">
      ${button('open-doc', 'Mở tài liệu', 'secondary', `data-id="${esc(doc.id)}"`)}
      ${button('download-doc', `${icon('download')} Tải xuống`, 'secondary', `data-id="${esc(doc.id)}"`)}
    </div>
    <div id="modal-error" role="alert"></div>
  </div>`, button('close-dialog', 'Hủy') + button('save-doc-edit', 'Lưu thay đổi', 'primary'), true);
}

function documentWorkspaceMarkup(ws: ActiveDocWorkspaceState, doc: LibraryDocument, initialMode: DocumentWorkspaceMode): string {
  const editable = ws.format === 'md' || ws.format === 'txt';
  const fmtLabel = ws.format.toUpperCase();

  return `<div class="doc-ws-shell">
    <div class="doc-ws-topbar">
      <div class="doc-ws-meta-inline">
        <span class="badge soft">${fmtLabel}</span>
        <span class="doc-ws-filename" title="${esc(doc.fileName)}">${esc(doc.fileName)}</span>
        <span class="meta">· ${formatFileSize(doc.size)}</span>
        ${editable ? `<span id="doc-ws-status" class="doc-ws-status">Đã lưu</span>` : `<span class="doc-ws-status">Chỉ đọc</span>`}
      </div>
      <div class="doc-ws-controls">
        ${ws.format !== 'pdf' ? `
          <div class="doc-zoom-bar" role="group" aria-label="Thu phóng tài liệu">
            <button type="button" class="doc-zoom-btn" data-action="doc-zoom-out" title="Thu nhỏ (Ctrl+-)">−</button>
            <button type="button" class="doc-zoom-val" data-action="doc-zoom-reset" id="doc-ws-zoom" title="Đặt lại 100% (Ctrl+0)">100%</button>
            <button type="button" class="doc-zoom-btn" data-action="doc-zoom-in" title="Phóng to (Ctrl++)">+</button>
          </div>` : ''}
        ${editable ? `
          <div class="doc-mode-switch" role="group" aria-label="Chế độ xem và sửa">
            <button type="button" data-action="doc-mode" data-mode="read" id="doc-mode-read" class="${initialMode === 'read' ? 'active' : ''}">Đọc</button>
            <button type="button" data-action="doc-mode" data-mode="edit" id="doc-mode-edit" class="${initialMode === 'edit' ? 'active' : ''}">Chỉnh sửa</button>
          </div>` : ''}
        ${ws.format === 'docx' ? `<button type="button" class="doc-tool-btn primary" data-action="doc-clone-md" title="Giữ nguyên file Word gốc, tạo bản sao Markdown để chỉnh sửa">Tạo bản sao .md để sửa</button>` : ''}
        ${ws.format === 'pdf' ? `<button type="button" class="doc-tool-btn primary" data-action="doc-new-note-md" title="Tạo file ghi chú Markdown mới cùng chủ đề">+ Ghi chú .md</button>` : ''}
        <button type="button" class="doc-tool-btn" data-action="doc-open-external" title="Mở bằng ứng dụng mặc định trên máy hoặc tải về">Mở ngoài</button>
        <button type="button" class="mm-icon-action" data-action="doc-fullscreen" id="doc-fullscreen-btn" title="Toàn màn hình" aria-label="Bật hoặc tắt toàn màn hình">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>
        </button>
      </div>
    </div>
    ${ws.format === 'pdf' && ws.pdfUrl
      ? `<div class="doc-pdf-frame-wrap"><iframe class="doc-pdf-frame" src="${ws.pdfUrl}" title="${esc(doc.title)}"></iframe></div>`
      : `<div id="doc-ws-host" class="doc-ws-host"></div>`}
  </div>`;
}

function showDocumentWorkspaceDialog(ws: ActiveDocWorkspaceState, doc: LibraryDocument, initialMode: DocumentWorkspaceMode = 'read') {
  const editable = ws.format === 'md' || ws.format === 'txt';
  const footer = editable
    ? `${button('open-mindmap', 'Sơ đồ cây', 'secondary', `data-id="${esc(doc.id)}"`)}${button('close-dialog', 'Đóng')}${button('doc-save', 'Lưu thay đổi', 'primary', 'id="doc-ws-save-btn" title="Lưu tài liệu (Ctrl+S)" disabled')}`
    : `${button('open-mindmap', 'Sơ đồ cây', 'secondary', `data-id="${esc(doc.id)}"`)}${button('close-dialog', 'Đóng', 'primary')}`;
  showDialog(esc(doc.title), documentWorkspaceMarkup(ws, doc, initialMode), footer, true);
  document.querySelector('dialog.modal')?.classList.add('doc-dialog');
  activeDocWorkspace = ws;
  mountActiveDocWorkspace(initialMode);
}

function updateDocWorkspaceChrome() {
  const ws = activeDocWorkspace;
  if (!ws || !ws.controller) return;
  const mode = ws.controller.getMode();
  const dirty = ws.controller.isDirty();
  const zoom = ws.controller.getZoom();
  document.querySelector('#doc-mode-read')?.classList.toggle('active', mode === 'read');
  document.querySelector('#doc-mode-edit')?.classList.toggle('active', mode === 'edit');
  const zoomEl = document.querySelector('#doc-ws-zoom');
  if (zoomEl) zoomEl.textContent = `${zoom}%`;
  const statusEl = document.querySelector('#doc-ws-status');
  if (statusEl) {
    statusEl.textContent = dirty ? 'Chưa lưu •' : 'Đã lưu';
    statusEl.classList.toggle('is-dirty', dirty);
  }
  const saveBtn = document.querySelector<HTMLButtonElement>('#doc-ws-save-btn');
  if (saveBtn) saveBtn.disabled = !dirty;
}

function mountActiveDocWorkspace(initialMode: DocumentWorkspaceMode = 'read') {
  const ws = activeDocWorkspace;
  if (!ws || ws.format === 'pdf') return;
  const host = document.querySelector<HTMLElement>('#doc-ws-host');
  if (!host) return;
  ws.controller?.destroy();
  ws.controller = mountDocumentWorkspace({
    container: host,
    format: ws.format,
    initialText: ws.text,
    initialReadHtml: ws.readHtml,
    customFonts: data.preferences?.customFonts,
    initialMode,
    onDirtyChange: () => updateDocWorkspaceChrome(),
    onModeChange: () => updateDocWorkspaceChrome(),
    onZoomChange: () => updateDocWorkspaceChrome(),
    onSaveShortcut: () => { void saveActiveWorkspaceDocument(); },
  });
  updateDocWorkspaceChrome();
}

async function saveActiveWorkspaceDocument() {
  const ws = activeDocWorkspace;
  if (!ws || !ws.controller) return;
  if (ws.format !== 'md' && ws.format !== 'txt') return;
  const doc = libraryDocs.find(d => d.id === ws.docId);
  if (!doc) throw new Error('Không tìm thấy tài liệu.');
  const nextText = ws.controller.getSerializedText();
  const bytes = new TextEncoder().encode(nextText);
  await updateLibraryDocumentBytes(doc, bytes);
  ws.text = nextText;
  ws.controller.markSaved();
  await refreshLibrary();
  updateDocWorkspaceChrome();
  notify(`Đã lưu “${doc.fileName}”.`);
}

function showImageViewerDialog(params: {
  title: string;
  src: string;
  caption?: string;
  footer?: string;
  revokeUrl?: string;
}) {
  const { title, src, caption = '', footer = '', revokeUrl } = params;
  const body = `<div class="imgv-shell">
    <div class="doc-ws-topbar imgv-topbar">
      <span class="mm-top-hint">Cuộn chuột để phóng to/thu nhỏ · Kéo ảnh để di chuyển · Nhấp đúp để phóng 200%</span>
      <div class="doc-ws-controls">
        <div class="doc-zoom-bar" role="group" aria-label="Thu phóng ảnh">
          <button type="button" class="doc-zoom-btn" id="imgv-zoom-out" title="Thu nhỏ">−</button>
          <button type="button" class="doc-zoom-val" id="imgv-zoom-reset" title="Đặt lại 100%">100%</button>
          <button type="button" class="doc-zoom-btn" id="imgv-zoom-in" title="Phóng to">+</button>
        </div>
        <button type="button" class="doc-tool-btn" id="imgv-rotate" title="Xoay 90°">↻ Xoay</button>
        <button type="button" class="mm-icon-action" id="imgv-fullscreen-btn" title="Toàn màn hình" aria-label="Bật hoặc tắt toàn màn hình">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>
        </button>
      </div>
    </div>
    <div class="imgv-viewport" id="imgv-viewport">
      <img class="imgv-img" id="imgv-img" src="${esc(src)}" alt="${esc(caption || title)}" referrerpolicy="no-referrer" draggable="false">
    </div>
    ${caption ? `<p class="imgv-caption">${esc(caption)}</p>` : ''}
  </div>`;

  showDialog(esc(title), body, footer || button('close-dialog', 'Đóng', 'primary'), true);
  const dialog = document.querySelector<HTMLDialogElement>('dialog.modal');
  dialog?.classList.add('doc-dialog', 'img-viewer-dialog');
  if (!dialog) return;

  const viewport = dialog.querySelector<HTMLElement>('#imgv-viewport')!;
  const img = dialog.querySelector<HTMLImageElement>('#imgv-img')!;
  const zoomResetBtn = dialog.querySelector<HTMLButtonElement>('#imgv-zoom-reset')!;
  const zoomInBtn = dialog.querySelector<HTMLButtonElement>('#imgv-zoom-in')!;
  const zoomOutBtn = dialog.querySelector<HTMLButtonElement>('#imgv-zoom-out')!;
  const rotateBtn = dialog.querySelector<HTMLButtonElement>('#imgv-rotate')!;
  const fullBtn = dialog.querySelector<HTMLButtonElement>('#imgv-fullscreen-btn')!;

  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let rot = 0;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let originX = 0;
  let originY = 0;

  function applyTransform(smooth = false) {
    img.style.transition = smooth ? 'transform 0.5s cubic-bezier(.22, 1, .36, 1)' : 'none';
    img.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${zoom.toFixed(3)}) rotate(${rot}deg)`;
    zoomResetBtn.textContent = `${Math.round(zoom * 100)}%`;
    viewport.classList.toggle('is-zoomed', zoom > 1.01);
  }

  function setZoom(next: number, smooth = true) {
    zoom = Math.max(0.5, Math.min(4, next));
    if (zoom <= 1) { panX = 0; panY = 0; }
    applyTransform(smooth);
  }

  zoomInBtn.addEventListener('click', () => setZoom(zoom + 0.25));
  zoomOutBtn.addEventListener('click', () => setZoom(zoom - 0.25));
  zoomResetBtn.addEventListener('click', () => { panX = 0; panY = 0; rot = 0; setZoom(1); });
  rotateBtn.addEventListener('click', () => { rot = (rot + 90) % 360; applyTransform(true); });
  fullBtn.addEventListener('click', () => {
    const isFull = dialog.classList.toggle('is-fullscreen');
    fullBtn.title = isFull ? 'Thu nhỏ cửa sổ' : 'Toàn màn hình';
    fullBtn.setAttribute('aria-label', fullBtn.title);
    fullBtn.innerHTML = isFull
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>';
  });

  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.18 : -0.18;
    setZoom(zoom + delta, false);
  }, { passive: false });

  viewport.addEventListener('dblclick', () => {
    if (zoom > 1.1) { panX = 0; panY = 0; setZoom(1); }
    else setZoom(2);
  });

  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    originX = panX;
    originY = panY;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-dragging');
  });
  viewport.addEventListener('pointermove', event => {
    if (!dragging) return;
    panX = originX + (event.clientX - startX);
    panY = originY + (event.clientY - startY);
    applyTransform(false);
  });
  const stopDrag = () => {
    if (!dragging) return;
    dragging = false;
    viewport.classList.remove('is-dragging');
  };
  viewport.addEventListener('pointerup', stopDrag);
  viewport.addEventListener('pointercancel', stopDrag);

  if (revokeUrl) {
    dialog.addEventListener('close', () => URL.revokeObjectURL(revokeUrl), { once: true });
  }
}

async function openLibraryDocument(docId: string, forceDownload = false, initialMode: DocumentWorkspaceMode = 'read') {
  const doc = libraryDocs.find(d => d.id === docId);
  if (!doc) throw new Error('Không tìm thấy tài liệu.');
  const ext = doc.ext.toLowerCase();
  const supportsWorkspace = !forceDownload && ['md', 'markdown', 'txt', 'docx', 'pdf'].includes(ext);

  if (!supportsWorkspace && !forceDownload && await openDocumentNative(doc.id)) return;
  const blob = await getDocumentBlob(doc.assetId, doc.id, doc.mime);
  if (!blob) throw new Error('Không tìm thấy dữ liệu file gốc trong kho cục bộ.');

  if (supportsWorkspace) {
    let ws: ActiveDocWorkspaceState;
    if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
      const text = await blob.text();
      ws = {
        docId: doc.id,
        format: ext === 'txt' ? 'txt' : 'md',
        text,
        readHtml: '',
        controller: null,
      };
    } else if (ext === 'docx') {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const { markdown, html } = await docxBytesToMarkdownAndHtml(bytes);
      ws = {
        docId: doc.id,
        format: 'docx',
        text: markdown,
        readHtml: html,
        controller: null,
      };
    } else {
      const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([await blob.arrayBuffer()], { type: 'application/pdf' });
      ws = {
        docId: doc.id,
        format: 'pdf',
        text: '',
        readHtml: '',
        pdfUrl: URL.createObjectURL(pdfBlob),
        controller: null,
      };
    }
    showDocumentWorkspaceDialog(ws, doc, initialMode);
    return;
  }

  if (forceDownload || doc.kind === 'office' || doc.kind === 'other') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    if (!forceDownload) notify(`Đã tải “${doc.fileName}” để mở bằng ứng dụng trên máy.`);
    return;
  }

  if (doc.kind === 'text') {
    const text = await blob.text();
    showDialog(esc(doc.title), `<div class="lib-text-preview"><div class="lib-preview-meta"><span>${esc(doc.fileName)} · ${formatFileSize(doc.size)}</span>${button('download-doc', `${icon('download')} Tải xuống`, 'text', `data-id="${esc(doc.id)}"`)}</div><pre class="lib-text-content">${esc(text.slice(0, 200000))}</pre></div>`, button('close-dialog', 'Đóng', 'primary'), true);
    return;
  }

  if (doc.kind === 'image') {
    const url = URL.createObjectURL(blob);
    showImageViewerDialog({
      title: doc.title,
      src: url,
      caption: `${doc.fileName}${doc.note ? ` — ${doc.note}` : ''}`,
      footer: button('download-doc', `${icon('download')} Tải xuống`, 'secondary', `data-id="${esc(doc.id)}"`) + button('close-dialog', 'Đóng', 'primary'),
      revokeUrl: url,
    });
    return;
  }
}

function mindmapViewerDialog(docId: string) {
  const doc = libraryDocs.find(d => d.id === docId);
  if (!doc) throw new Error('Không tìm thấy tài liệu.');
  mindmapDocId = doc.id;
  if (!doc.mindmap) {
    mindmapEditorDialog(doc.id);
    return;
  }
  showDialog(`Sơ đồ tổng hợp · ${esc(doc.title)}`, `<div id="mindmap-root" class="mm-container"></div><div id="modal-error" role="alert"></div>`, '', true);
  document.querySelector('dialog.modal')?.classList.add('mindmap-dialog');
  const host = document.querySelector<HTMLElement>('#mindmap-root')!;
  activeMindMap = mountMindMapViewer({
    container: host,
    root: doc.mindmap,
    onEditRequest: () => mindmapEditorDialog(doc.id),
    onExportRequest: () => {
      const slug = doc.title.replace(/[^\p{L}\p{N}_-]/gu, '-') || 'mindmap';
      download(`${slug}-mindmap.json`, doc.mindmap);
      notify('Đã xuất file JSON sơ đồ tổng hợp.');
    },
  });
}

function mindmapEditorDialog(docId: string) {
  const doc = libraryDocs.find(d => d.id === docId);
  if (!doc) throw new Error('Không tìm thấy tài liệu.');
  mindmapDocId = doc.id;
  const existingJson = doc.mindmap ? JSON.stringify(doc.mindmap, null, 2) : '';
  const canAutoParse = doc.kind === 'text';
  showDialog(`Nạp sơ đồ tổng hợp · ${esc(doc.title)}`, `<div class="mm-editor-form">
    <p class="hint">Tạo sơ đồ tư duy dạng cây (mở/thu từng nhánh giống NotebookLM) bằng cách sao chép Prompt gửi AI chat rồi dán JSON vào bên dưới${canAutoParse ? ', hoặc tạo nhanh trực tiếp từ nội dung văn bản/Markdown' : ''}.</p>
    <div class="settings-actions form-row">
      ${button('copy-mindmap-prompt', `${icon('copy')} Sao chép Prompt tạo Mind Map`, 'secondary')}
      ${button('pick-mindmap-json', `${icon('upload')} Chọn file JSON`, 'secondary')}
      ${canAutoParse ? button('auto-mindmap-md', '✨ Tạo nhanh từ nội dung file', 'secondary') : ''}
      ${doc.mindmap ? button('clear-mindmap', 'Xóa sơ đồ', 'text danger') : ''}
    </div>
    <label class="form-row">Nội dung JSON sơ đồ cây<textarea id="mindmap-json-input" class="lib-ai-textarea" spellcheck="false" placeholder='{"title": "${esc(doc.title)}", "summary": "...", "children": [...]}'>${esc(existingJson)}</textarea></label>
    <div id="modal-error" role="alert"></div>
  </div>`, `${doc.mindmap ? button('open-mindmap', 'Quay lại sơ đồ', 'secondary', `data-id="${esc(doc.id)}"`) : button('close-dialog', 'Hủy')}${button('save-mindmap', 'Lưu & Xem sơ đồ', 'primary')}`, true);
}

function prepareAiDialog(docs: LibraryDocument[]) {
  const subject = currentSubject();
  if (!subject || !docs.length) return;
  const promptText = buildAiPromptFromDocuments({ subjectName: subject.name, docs, count: 10, difficulty: 'Hỗn hợp (Dễ, Trung bình, Khó)' });
  showDialog('Chuẩn bị cho AI Chat', `<div class="lib-ai-dialog">
    <p class="hint">Sao chép prompt đã điền sẵn môn học, chủ đề và danh sách file bên dưới, dán vào ChatGPT / Gemini / Claude kèm file đính kèm, sau đó quay lại <strong>Ngân hàng → Nạp JSON</strong>.</p>
    <div class="import-target form-row">
      <label>Số câu muốn tạo<input type="number" id="ai-prompt-count" min="1" max="100" value="10"></label>
      <label>Độ khó<select id="ai-prompt-diff"><option value="Hỗn hợp (Dễ, Trung bình, Khó)">Hỗn hợp</option><option value="Dễ">Dễ</option><option value="Trung bình">Trung bình</option><option value="Khó">Khó</option></select></label>
    </div>
    <label class="form-row">Prompt đã chuẩn bị<textarea id="ai-prompt-output" class="lib-ai-textarea" spellcheck="false">${esc(promptText)}</textarea></label>
    <div id="modal-error" role="alert"></div>
  </div>`, button('close-dialog', 'Đóng') + button('go-bank-import', 'Sang Ngân hàng nạp JSON', 'secondary') + button('copy-ai-prompt', `${icon('copy')} Sao chép prompt`, 'primary'), true);
}

const historySortSvg = `<svg class="history-sort-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/></svg>`;
function historyView(): string {
  const list = data.history
    .filter(a => (!historySubjectId || a.subjectId === historySubjectId) && (historyMode === 'all' || a.mode === historyMode) && inRange(a.submittedAt!, historyRange))
    .sort((a, b) => {
      if (historySort === 'oldest') return a.submittedAt! - b.submittedAt!;
      if (historySort === 'score-desc') return stats(b).score - stats(a).score || b.submittedAt! - a.submittedAt!;
      if (historySort === 'score-asc') return stats(a).score - stats(b).score || b.submittedAt! - a.submittedAt!;
      return b.submittedAt! - a.submittedAt!;
    });
  const pages = Math.max(1, Math.ceil(list.length / historyPageSize));
  historyPage = Math.max(0, Math.min(historyPage, pages - 1));
  const first = historyPage * historyPageSize;
  const slice = list.slice(first, first + historyPageSize);
  const startNum = list.length ? first + 1 : 0;
  const endNum = first + slice.length;
  const tableContent = slice.length
    ? `<div class="history-table-head"><span>Môn học</span><span>Chế độ</span><span>Thời gian nộp</span><span>Kết quả</span><span>Điểm</span><span>Thao tác</span></div>
       <div class="bank-rows">${slice.map(historyCard).join('')}</div>`
    : `<div class="bank-empty-cell">${emptyState('Chưa tìm thấy lượt làm', 'Thử đổi bộ lọc hoặc tìm bằng tên môn học khác.', '')}</div>`;
  const footer = `<div class="bank-table-footer">
    <div class="bank-footer-left">
      <span class="meta">Hiển thị <strong>${startNum}–${endNum}</strong> trong <strong>${list.length}</strong> lượt làm</span>
      <label class="bank-page-size-label"><span>Số dòng:</span><select id="history-page-size" aria-label="Số lượt mỗi trang">${pageSizes.map(n => `<option value="${n}"${selected(String(n), String(historyPageSize))}>${n} / trang</option>`).join('')}</select></label>
    </div>
    <nav class="bank-pager" aria-label="Trang lịch sử">
      ${button('history-prev', '‹ Trước', 'secondary bank-page-btn', historyPage === 0 ? 'disabled' : '')}
      <span class="bank-page-pill" aria-current="page">${historyPage + 1}</span>
      ${pages > 1 ? `<span class="meta">/ ${pages}</span>` : ''}
      ${button('history-next', 'Sau ›', 'secondary bank-page-btn', historyPage >= pages - 1 ? 'disabled' : '')}
    </nav>
  </div>`;
  return `${pageHeading('Lịch sử làm bài', 'Mở lại đề, đáp án đã chọn và giải thích của từng lượt làm.', data.history.length ? button('clear-history', 'Xóa lịch sử', 'text danger') : '')}
    ${historyRange ? `<div class="history-range-bar"><span class="meta">${shortDate(historyRange.start)} – ${shortDate(historyRange.end - 1)}</span>${button('clear-history-range', 'Bỏ lọc theo ngày', 'chip')}</div>` : ''}
    ${data.history.length ? `<section class="panel bank-toolbar bank-toolbar-single history-toolbar-compact">
      ${button('choose-subject', `${icon('bank')} ${esc(historySubjectId ? historySubjects().find(s => s.id === historySubjectId)?.name ?? 'Môn đã lưu' : 'Tất cả môn học')}`, 'bank-subject-picker')}
      <div class="history-toolbar-right">
        <select id="history-mode" class="bank-filter-select" aria-label="Lọc chế độ"><option value="all"${selected(historyMode, 'all')}>Tất cả chế độ</option><option value="exam"${selected(historyMode, 'exam')}>Thi thử</option><option value="practice"${selected(historyMode, 'practice')}>Luyện tập</option></select>
        <div class="history-sort-wrap">${historySortSvg}<select id="history-sort" class="bank-filter-select history-sort-select" aria-label="Sắp xếp lịch sử"><option value="newest"${selected('newest', historySort)}>Mới nhất</option><option value="oldest"${selected('oldest', historySort)}>Cũ nhất</option><option value="score-desc"${selected('score-desc', historySort)}>Điểm cao → thấp</option><option value="score-asc"${selected('score-asc', historySort)}>Điểm thấp → cao</option></select></div>
      </div>
    </section>
    <section class="panel bank-table-card">${tableContent}${footer}</section>` : emptyState('Chưa có bài làm nào', 'Kết quả và đề đã làm sẽ xuất hiện tại đây sau khi bạn nộp bài.', button('go-setup', 'Tạo đề đầu tiên', 'primary'), 'history')}`;
}
function historyCard(attempt: Attempt): string {
  const summary = stats(attempt);
  const time = attempt.submittedAt!;
  const scoreClass = summary.score >= 8 ? 'score-high' : summary.score >= 5 ? 'score-mid' : 'score-low';
  const modeClass = attempt.mode === 'exam' ? 'mode-exam' : 'mode-practice';
  return `<article class="history-row">
    <div class="history-cell-subject">
      <strong>${esc(attempt.subject)}</strong>
      <span class="history-sub-meta">${attempt.questions.length} câu · Thời gian làm ${duration(time - attempt.startedAt)}</span>
    </div>
    <div class="history-cell-center"><span class="tag bank-pill ${modeClass}">${modeName(attempt.mode)}</span></div>
    <div class="history-cell-center history-cell-date">${date(time)}</div>
    <div class="history-cell-center history-cell-result"><span>${summary.correct}/${attempt.questions.length} đúng</span>${summary.blank ? `<small class="hint">${summary.blank} bỏ trống</small>` : ''}</div>
    <div class="history-cell-center"><span class="history-score-pill ${scoreClass}"><strong>${summary.score.toFixed(1)}</strong><span>/10</span></span></div>
    <div class="history-cell-center"><div class="bank-row-actions">${button('review', 'Xem bài', 'secondary bank-edit-btn', `data-id="${esc(attempt.id)}"`)}${button('delete-attempt', icon('trash'), 'icon-button danger', `data-id="${esc(attempt.id)}" title="Xóa lượt làm" aria-label="Xóa lượt làm ${esc(attempt.subject)} ngày ${date(time)}"`)}</div></div>
  </article>`;
}

function reviewBackLabel(): string {
  return reviewReturn === 'dashboard' ? 'Về Dashboard' : 'Về lịch sử';
}

function retryDialog(source: Attempt) {
  const { wrong, blank } = stats(source);
  const includeBlank = wrong === 0;
  showDialog('Luyện lại câu sai', `<p>${wrong} câu sai · ${blank} câu bỏ trống. Lượt luyện dùng lại đề đã làm và không giới hạn thời gian.</p>
    ${blank ? `<label class="switch-row form-row"><span>Thêm câu bỏ trống</span><input id="retry-blanks" type="checkbox"${checked(includeBlank)}></label>` : ''}
    <p id="retry-count" class="hint" role="status">${wrong + (includeBlank ? blank : 0)} câu sẽ được luyện lại.</p><div id="modal-error" role="alert"></div>`,
    button('close-dialog', 'Hủy') + button('start-retry', 'Bắt đầu luyện', 'primary', `data-id="${esc(source.id)}"`));
}

function openActiveAttempt() {
  closeDialog();
  view = 'exam';
  questionFilter = 'all';
  render();
  window.scrollTo({ top: 0 });
}

function renderDupCompareColumn(label: string, q: Question, bankIndex: number, isTargetDelete: boolean): string {
  const rendered = displayQuestion(q);
  const verLabel = q.contentVersion === 2 ? 'Rich HTML (v2)' : q.contentVersion === 1 ? 'Cũ (v1)' : 'Văn bản';
  const posLabel = bankIndex >= 0 ? `Câu #${bankIndex + 1}` : 'Trong bài làm';
  return `<section class="dup-col ${isTargetDelete ? 'is-deleting' : ''}">
    <header class="dup-col-head">
      <div><strong>${label}</strong> <span class="meta">· ${posLabel} · ID: <code>${esc(q.id)}</code></span></div>
      <div class="dup-col-badges">
        <span class="badge soft">${verLabel}</span>
        ${questionTags(q)}
      </div>
    </header>
    <div class="dup-col-body">
      ${questionBody({ ...rendered, dynamic: undefined }, false)}
      <div class="dup-options">
        ${rendered.options.map((opt, idx) => `<div class="dup-opt ${idx === rendered.answer ? 'is-correct' : ''}"><strong>${String.fromCharCode(65 + idx)}.</strong> <span class="prose">${questionProse(rendered, opt)}</span>${idx === rendered.answer ? ' <span class="dup-opt-tick">✓ Đúng</span>' : ''}</div>`).join('')}
      </div>
      ${rendered.explanation.trim() ? `<div class="dup-exp"><strong>Giải thích:</strong><div class="prose">${questionProse(rendered, rendered.explanation)}</div></div>` : ''}
    </div>
  </section>`;
}

interface DomToken {
  node: Text;
  start: number;
  end: number;
  key: string;
}

function collectDomTokens(containers: Element[]): DomToken[] {
  const tokens: DomToken[] = [];
  const re = /[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;
  for (const el of containers) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let cur: Node | null;
    while ((cur = walker.nextNode())) {
      const textNode = cur as Text;
      const text = textNode.nodeValue ?? '';
      if (!text.trim()) continue;
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        tokens.push({
          node: textNode,
          start: m.index,
          end: m.index + m[0].length,
          key: m[0].normalize('NFC').toLocaleLowerCase('vi'),
        });
      }
    }
  }
  return tokens;
}

function lcsMatchedIndices(a: string[], b: string[]): { matchedA: Set<number>; matchedB: Set<number> } {
  const m = a.length;
  const n = b.length;
  const matchedA = new Set<number>();
  const matchedB = new Set<number>();
  if (!m || !n) return { matchedA, matchedB };
  // Guard memory for extremely long texts: fallback to bag-of-words matching
  if (m * n > 250000) {
    const countsB = new Map<string, number>();
    for (const k of b) countsB.set(k, (countsB.get(k) ?? 0) + 1);
    const used = new Map<string, number>();
    for (let i = 0; i < m; i++) {
      const c = countsB.get(a[i]) ?? 0;
      const u = used.get(a[i]) ?? 0;
      if (u < c) { matchedA.add(i); used.set(a[i], u + 1); }
    }
    const countsA = new Map<string, number>();
    for (const k of a) countsA.set(k, (countsA.get(k) ?? 0) + 1);
    used.clear();
    for (let j = 0; j < n; j++) {
      const c = countsA.get(b[j]) ?? 0;
      const u = used.get(b[j]) ?? 0;
      if (u < c) { matchedB.add(j); used.set(b[j], u + 1); }
    }
    return { matchedA, matchedB };
  }
  const dp = new Uint16Array((m + 1) * (n + 1));
  const stride = n + 1;
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
      else dp[i * stride + j] = Math.max(dp[(i + 1) * stride + j], dp[i * stride + (j + 1)]);
    }
  }
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      matchedA.add(i);
      matchedB.add(j);
      i++; j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      i++;
    } else {
      j++;
    }
  }
  return { matchedA, matchedB };
}

function wrapDomTokens(tokens: DomToken[], matched: Set<number>) {
  const byNode = new Map<Text, Array<{ start: number; end: number; same: boolean }>>();
  tokens.forEach((tok, idx) => {
    let list = byNode.get(tok.node);
    if (!list) { list = []; byNode.set(tok.node, list); }
    list.push({ start: tok.start, end: tok.end, same: matched.has(idx) });
  });
  for (const [textNode, ranges] of byNode.entries()) {
    const parent = textNode.parentNode;
    if (!parent) continue;
    const raw = textNode.nodeValue ?? '';
    // Merge adjacent ranges with identical same/diff state (bridging pure whitespace between them)
    const merged: Array<{ start: number; end: number; same: boolean }> = [];
    for (const r of ranges) {
      const prev = merged[merged.length - 1];
      if (prev && prev.same === r.same && /^\s*$/.test(raw.slice(prev.end, r.start))) {
        prev.end = r.end;
      } else {
        merged.push({ ...r });
      }
    }
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const r of merged) {
      if (r.start > pos) frag.appendChild(document.createTextNode(raw.slice(pos, r.start)));
      const span = document.createElement('span');
      span.className = r.same ? 'dup-hl-same' : 'dup-hl-diff';
      span.textContent = raw.slice(r.start, r.end);
      frag.appendChild(span);
      pos = r.end;
    }
    if (pos < raw.length) frag.appendChild(document.createTextNode(raw.slice(pos)));
    parent.replaceChild(frag, textNode);
  }
}

function annotateDupComparison(dialog: Element) {
  const cols = dialog.querySelectorAll<HTMLElement>('.dup-col');
  if (cols.length < 2) return;
  const [leftCol, rightCol] = [cols[0], cols[1]];

  const stemSelectors = '.question-text, .embedded-code, .code-block';
  const leftStemTokens = collectDomTokens([...leftCol.querySelectorAll(stemSelectors)]);
  const rightStemTokens = collectDomTokens([...rightCol.querySelectorAll(stemSelectors)]);
  const stemMatch = lcsMatchedIndices(leftStemTokens.map(t => t.key), rightStemTokens.map(t => t.key));
  wrapDomTokens(leftStemTokens, stemMatch.matchedA);
  wrapDomTokens(rightStemTokens, stemMatch.matchedB);

  const leftExpTokens = collectDomTokens([...leftCol.querySelectorAll('.dup-exp .prose')]);
  const rightExpTokens = collectDomTokens([...rightCol.querySelectorAll('.dup-exp .prose')]);
  if (leftExpTokens.length && rightExpTokens.length) {
    const expMatch = lcsMatchedIndices(leftExpTokens.map(t => t.key), rightExpTokens.map(t => t.key));
    wrapDomTokens(leftExpTokens, expMatch.matchedA);
    wrapDomTokens(rightExpTokens, expMatch.matchedB);
  }

  const normOpt = (el: Element) => (el.querySelector('.prose')?.textContent ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
  const leftOpts = [...leftCol.querySelectorAll<HTMLElement>('.dup-opt')];
  const rightOpts = [...rightCol.querySelectorAll<HTMLElement>('.dup-opt')];
  const rightSet = new Set(rightOpts.map(normOpt));
  const leftSet = new Set(leftOpts.map(normOpt));
  const markOpt = (el: HTMLElement, isSame: boolean) => {
    el.classList.add(isSame ? 'dup-opt-same' : 'dup-opt-diff');
    const tag = document.createElement('span');
    tag.className = `dup-opt-hl-badge ${isSame ? 'same' : 'diff'}`;
    tag.textContent = isSame ? 'Trùng' : 'Khác';
    el.appendChild(tag);
  };
  leftOpts.forEach(el => markOpt(el, rightSet.has(normOpt(el))));
  rightOpts.forEach(el => markOpt(el, leftSet.has(normOpt(el))));
}

function showDupCompareDialog() {
  if (!dupCompare || !dupCompare.pairs.length) {
    closeDialog();
    notify('Không còn cặp câu hỏi trùng lặp nào.');
    return;
  }
  const subject = data.subjects.find(s => s.id === dupCompare!.subjectId);
  if (!subject) { closeDialog(); return; }
  dupCompare.index = Math.max(0, Math.min(dupCompare.index, dupCompare.pairs.length - 1));
  const pair = dupCompare.pairs[dupCompare.index];
  const leftIdx = subject.questions.findIndex(q => q.id === pair.left.id);
  const rightIdx = subject.questions.findIndex(q => q.id === pair.right.id);
  const matchBadge = pair.kind === 'exact'
    ? '<span class="badge soft dup-badge-exact">Trùng hoàn toàn (100%)</span>'
    : `<span class="badge soft dup-badge-sim">Tương đồng ${Math.round(pair.score * 100)}%</span>`;

  const body = `<div class="dup-ws-shell${dupHighlightOn ? ' dup-hl-on' : ''}">
    <div class="doc-ws-topbar">
      <div class="doc-ws-meta-inline">
        <strong>Cặp ${dupCompare.index + 1} / ${dupCompare.pairs.length}</strong>
        ${matchBadge}
        <span class="meta">· Môn: ${esc(subject.name)}</span>
        <span class="dup-hl-legend" aria-hidden="${!dupHighlightOn}">
          <span class="dup-hl-chip same">Trùng nhau</span>
          <span class="dup-hl-chip diff">Khác nhau</span>
        </span>
      </div>
      <div class="doc-ws-controls">
        <button type="button" class="doc-tool-btn dup-hl-btn${dupHighlightOn ? ' active' : ''}" data-action="dup-toggle-highlight" aria-pressed="${dupHighlightOn}" title="Tô màu những phần trùng và khác nhau giữa 2 câu">Tô phần trùng</button>
        ${dupCompare.pairs.length > 1 ? `
          <button type="button" class="doc-tool-btn" data-action="dup-prev" ${dupCompare.index === 0 ? 'disabled' : ''}>‹ Cặp trước</button>
          <button type="button" class="doc-tool-btn" data-action="dup-next" ${dupCompare.index >= dupCompare.pairs.length - 1 ? 'disabled' : ''}>Cặp sau ›</button>` : ''}
        <button type="button" class="mm-icon-action" data-action="dup-fullscreen" id="dup-fullscreen-btn" title="Toàn màn hình" aria-label="Bật hoặc tắt toàn màn hình">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>
        </button>
      </div>
    </div>
    <div class="dup-compare-grid">
      ${renderDupCompareColumn('Câu Trái (A)', pair.left, leftIdx, dupCompare.confirmSide === 'left')}
      ${renderDupCompareColumn('Câu Phải (B)', pair.right, rightIdx, dupCompare.confirmSide === 'right')}
    </div>
    <div id="modal-error" role="alert"></div>
  </div>`;

  const targetQ = dupCompare.confirmSide === 'left' ? pair.left : dupCompare.confirmSide === 'right' ? pair.right : null;
  const targetIdx = dupCompare.confirmSide === 'left' ? leftIdx : rightIdx;
  const footer = dupCompare.confirmSide && targetQ
    ? `<div class="dup-confirm-bar">
        <span class="dup-confirm-text">Xác nhận xóa vĩnh viễn <strong>${dupCompare.confirmSide === 'left' ? 'Câu Trái (A)' : 'Câu Phải (B)'}</strong> (${targetIdx >= 0 ? `Câu #${targetIdx + 1} · ` : ''}ID: <code>${esc(targetQ.id)}</code>) khỏi ngân hàng?</span>
        <div class="dup-confirm-actions">
          ${button('dup-cancel-delete', 'Hủy')}
          ${button('dup-confirm-delete', 'Xác nhận xóa câu trùng', 'danger-solid')}
        </div>
      </div>`
    : `<div class="dup-footer-actions">
        ${button('dup-skip', 'Không trùng (Bỏ qua)', 'secondary')}
        <div class="dup-footer-right">
          ${leftIdx >= 0 ? button('dup-ask-delete', 'Giữ Phải · Xóa câu Trái', 'secondary', 'data-side="left"') : ''}
          ${rightIdx >= 0 ? button('dup-ask-delete', 'Giữ Trái · Xóa câu Phải', 'primary', 'data-side="right"') : ''}
        </div>
      </div>`;

  const wasFull = !!document.querySelector('dialog.modal.dup-compare-dialog.is-fullscreen');
  showDialog('So sánh & Xử lý câu hỏi trùng lặp', body, footer, true);
  const dialog = document.querySelector('dialog.modal');
  dialog?.classList.add('doc-dialog', 'dup-compare-dialog');
  if (wasFull) dialog?.classList.add('is-fullscreen');
  if (dialog) annotateDupComparison(dialog);
}

function paletteButtonMarkup(a: Attempt, i: number, currentIndex: number, review: boolean): string {
  const isAnswered = a.answers[i] !== null;
  const stateClass = review || a.mode === 'practice'
    ? !isAnswered ? 'blank' : a.answers[i] === a.questions[i].answer ? 'correct' : 'incorrect'
    : '';
  const statusLabel = isAnswered
    ? (review || a.mode === 'practice' ? (a.answers[i] === a.questions[i].answer ? ', trả lời đúng' : ', trả lời sai') : ', đã trả lời')
    : ', chưa trả lời';
  return `<button data-action="jump" data-index="${i}" class="palette-item ${isAnswered ? 'answered' : ''} ${stateClass} ${i === currentIndex ? 'current' : ''}" aria-label="Câu ${i + 1}${statusLabel}${a.flags[i] ? ', đã đánh dấu' : ''}" ${i === currentIndex ? 'aria-current="step"' : ''}>${i + 1}${a.flags[i] ? '<span class="palette-flag" aria-hidden="true">⚑</span>' : ''}</button>`;
}

function renderPaletteMarkup(a: Attempt, visible: number[], currentIndex: number, review: boolean): string {
  if (!visible.length) return '<p class="hint">Không có câu trong bộ lọc này.</p>';
  const hasGroups = visible.some(i => a.questions[i].group?.id);
  if (!hasGroups) {
    return visible.map(i => paletteButtonMarkup(a, i, currentIndex, review)).join('');
  }
  const blocks: string[] = [];
  let cursor = 0;
  while (cursor < visible.length) {
    const i = visible[cursor];
    const gid = a.questions[i].group?.id;
    if (!gid) {
      blocks.push(paletteButtonMarkup(a, i, currentIndex, review));
      cursor++;
      continue;
    }
    const run: number[] = [];
    while (cursor < visible.length && a.questions[visible[cursor]].group?.id === gid) {
      run.push(visible[cursor]);
      cursor++;
    }
    const g = a.questions[run[0]].group!;
    const activeCluster = run.includes(currentIndex) ? ' is-active' : '';
    const label = g.title ? esc(g.title) : `Nhóm ${formatQuestionRange(run)}`;
    blocks.push(`<div class="palette-group-cluster${activeCluster}" title="${label}"><div class="palette-group-label">${formatQuestionRange(run)}${g.title ? ` · ${esc(g.title)}` : ''}</div><div class="palette-group-items">${run.map(idx => paletteButtonMarkup(a, idx, currentIndex, review)).join('')}</div></div>`);
  }
  return blocks.join('');
}

function examView(review: boolean): string {
  const a = review ? data.history.find(a => a.id === reviewId) : data.active;
  if (!a) return emptyState('Không có bài đang mở', 'Chọn một đề hoặc mở lại bài từ lịch sử.', button('go-setup', 'Về tạo đề'));
  const index = review ? reviewIndex : a.current;
  const q = a.questions[index];
  const s = stats(a);
  const answered = a.answers[index] !== null;
  const feedback = review || (a.mode === 'practice' && answered);
  const correct = a.answers[index] === q.answer;
  const visible = a.questions.map((_, i) => i).filter(i => questionFilter === 'all' || (questionFilter === 'blank' && a.answers[i] === null) || (questionFilter === 'flagged' && a.flags[i]) || (questionFilter === 'wrong' && a.answers[i] !== null && a.answers[i] !== a.questions[i].answer));

  const group = q.group;
  const groupIndices = group ? groupIndicesInAttempt(a, group.id) : [];
  const groupPos = group ? groupIndices.indexOf(index) : -1;
  const groupRangeLabel = group ? formatQuestionRange(groupIndices) : '';
  const groupSubNav = group && groupIndices.length > 1
    ? `<div class="group-subnav" role="tablist" aria-label="Các câu hỏi trong nhóm">${groupIndices.map((gi, pos) => {
      const subAnswered = a.answers[gi] !== null;
      const subState = review || a.mode === 'practice'
        ? !subAnswered ? '' : a.answers[gi] === a.questions[gi].answer ? 'correct' : 'incorrect'
        : subAnswered ? 'answered' : '';
      return `<button type="button" class="group-subnav-pill ${subState}${gi === index ? ' current' : ''}" data-action="jump" data-index="${gi}" aria-current="${gi === index ? 'true' : 'false'}">Câu ${gi + 1}<span class="group-subnav-pos">(${pos + 1}/${groupIndices.length})</span>${a.flags[gi] ? '<span class="group-subnav-flag" aria-hidden="true">⚑</span>' : ''}</button>`;
    }).join('')}</div>`
    : '';

  const paletteEdgeTab = `<button type="button" class="exam-edge-tab exam-edge-right${paletteCollapsed ? '' : ' is-open'}" data-action="toggle-palette" title="${paletteCollapsed ? `Hiện tiến độ làm bài (${s.answered}/${a.questions.length})` : 'Thu gọn tiến độ làm bài'}" aria-label="${paletteCollapsed ? 'Hiện tiến độ làm bài' : 'Thu gọn tiến độ làm bài'}" aria-expanded="${!paletteCollapsed}">${icon('chevronLeft')}</button>`;

  const passageToggleBtn = group
    ? `<button type="button" class="passage-toggle-btn" data-action="toggle-passage" title="${passageCollapsed ? `Hiện đề bài chung (${esc(groupRangeLabel)})` : 'Thu gọn đề bài chung'}" aria-label="${passageCollapsed ? 'Hiện đề bài chung' : 'Thu gọn đề bài chung'}" aria-expanded="${!passageCollapsed}"><span class="pt-icon pt-icon-open">${icon('tocList')}</span><span class="pt-icon pt-icon-close">${icon('chevronLeft')}</span></button>`
    : '';

  const questionInnerHtml = `<div class="question-top"><div class="question-meta"><strong>Câu ${index + 1}<span class="meta"> / ${a.questions.length}</span></strong>${group ? `<span class="tag tag-group">Nhóm · ${groupPos + 1}/${groupIndices.length}</span>` : ''}${questionTags(q)}</div><div class="question-tools">${button('font-smaller', 'A−', 'icon-button', 'aria-label="Giảm cỡ chữ"')}${button('font-larger', 'A+', 'icon-button', 'aria-label="Tăng cỡ chữ"')}${button('check-question-duplicate', 'Trùng lặp', 'flag-button', 'title="Kiểm tra & so sánh câu trùng lặp trong ngân hàng"')}${!review ? button('flag', `${icon('flag')}<span>${a.flags[index] ? 'Đã đánh dấu' : 'Đánh dấu'}</span>`, a.flags[index] ? 'flag-button marked' : 'flag-button', `aria-pressed="${a.flags[index]}"`) : ''}</div></div>
    ${groupSubNav}
    ${questionBody({ ...q, dynamic: undefined })}
    <div class="answer-list" role="group" aria-label="Các đáp án">${q.options.map((option, i) => {
    const chosen = a.answers[index] === i;
    const state = feedback ? i === q.answer ? 'correct' : chosen ? 'incorrect' : '' : chosen ? 'chosen' : '';
    return `<button id="answer-${i}" class="answer ${state}" data-action="answer" data-index="${i}" aria-pressed="${chosen}" ${review || (a.mode === 'practice' && answered) ? 'disabled' : ''}><span class="answer-letter">${String.fromCharCode(65 + i)}</span><span class="answer-text prose">${questionProse(q, option)}</span>${feedback && i === q.answer ? `<span class="answer-state">${icon('check')}<span>Đúng</span></span>` : feedback && chosen ? `<span class="answer-state">${icon('close')}<span>Đã chọn</span></span>` : chosen ? `<span class="answer-state">${icon('check')}</span>` : ''}</button>`;
  }).join('')}</div>
    ${feedback ? `<div class="explanation ${correct ? 'success' : 'neutral'}"><strong>${correct ? 'Bạn đã trả lời đúng' : answered ? 'Đáp án đúng là ' + String.fromCharCode(65 + q.answer) : 'Bạn đã bỏ trống câu này'}</strong><div class="prose">${questionProse(q, q.explanation, true)}</div></div>` : ''}
    <div class="question-footer">${button('previous', 'Câu trước', 'secondary', index === 0 ? 'disabled' : '')}<span class="hint keyboard-hint">Phím 1–9 chọn đáp án · ← → chuyển câu</span>${button('next', 'Câu tiếp', 'primary', index === a.questions.length - 1 ? 'disabled' : '')}</div>${!review ? `<div class="mobile-submit">${button('submit', 'Nộp bài', 'secondary full')}<p class="save-status">${icon('check')} Đã lưu · ${s.answered}/${a.questions.length} câu đã trả lời</p></div>` : ''}`;

  const mainContentHtml = group
    ? `<div class="panel exam-split-card${passageCollapsed ? ' is-collapsed' : ''}" style="--passage-col:${passageRatio}%">
        ${passageToggleBtn}
        <aside class="passage-pane" aria-label="Mô tả đề bài chung" aria-hidden="${passageCollapsed}">
          <div class="passage-pane-inner">
            <div class="passage-header">
              <div class="passage-header-top">
                <span class="passage-kicker">${icon('bank')}<span>ĐỀ BÀI CHUNG · ${groupRangeLabel}</span></span>
              </div>
              ${group.title ? `<h2 class="passage-title">${esc(group.title)}</h2>` : ''}
            </div>
            <div class="passage-scroll" data-group-id="${esc(group.id)}">
              ${groupPassageMarkup(group, true)}
            </div>
          </div>
        </aside>
        <div class="passage-resizer" role="separator" aria-orientation="vertical" aria-label="Kéo để chỉnh chiều ngang đề bài chung" title="Kéo để chỉnh chiều ngang · Nhấp đúp để đặt lại"></div>
        <section class="question-pane question-panel">${questionInnerHtml}</section>
      </div>`
    : `<section class="panel question-panel">${questionInnerHtml}</section>`;

  return `${paletteEdgeTab}<div class="exam-workspace${paletteCollapsed ? '' : ' palette-open'}"><div class="exam-topline"><div>${button('leave-exam', `${review ? reviewBackLabel() : 'Lưu và thoát'}`, 'text')}<span class="divider"></span><span class="exam-subject" title="${esc(a.subject)}">${esc(a.subject)}</span><span class="tag">${a.mode === 'exam' ? 'Thi thử' : 'Luyện tập'}</span></div>${review ? `<div class="exam-topline-right"><span class="meta">${date(a.submittedAt!)}</span></div>` : ''}</div>
    ${review ? `<section class="result-banner"><div class="result-score"><strong>${s.score.toFixed(1)}</strong><span>/ 10 điểm</span></div><div class="result-stats"><div><strong>${s.correct}</strong><span>Đúng</span></div><div><strong>${s.wrong}</strong><span>Sai</span></div><div><strong>${s.blank}</strong><span>Bỏ trống</span></div><div><strong>${duration(a.submittedAt! - a.startedAt)}</strong><span>Thời gian</span></div></div>${s.wrong || s.blank ? button('retry-attempt', s.wrong ? 'Luyện lại câu sai' : 'Luyện lại câu bỏ trống', 'secondary', `data-id="${esc(a.id)}"`) : ''}</section>` : ''}
    <div class="exam-layout${group ? ' has-group' : ''}">${mainContentHtml}</div></div>
    <aside class="panel palette-panel palette-drawer${paletteCollapsed ? ' is-collapsed' : ''}" aria-hidden="${paletteCollapsed}"><details class="palette-details" open><summary>Danh sách câu <span>${s.answered}/${a.questions.length}</span></summary><div class="palette-content"><div class="palette-heading"><h2>Tiến độ làm bài</h2><span>${s.answered}/${a.questions.length}</span></div><div class="progress-track"><div style="width:${s.answered / a.questions.length * 100}%"></div></div><div class="palette-filters">${[['all', 'Tất cả'], [review ? 'wrong' : 'blank', review ? 'Câu sai' : 'Chưa làm'], [review ? 'blank' : 'flagged', review ? 'Bỏ trống' : 'Đánh dấu']].map(([key, label]) => `<button data-action="palette-filter" data-value="${key}" class="${questionFilter === key ? 'active' : ''}" aria-pressed="${questionFilter === key}">${label}</button>`).join('')}</div><div class="question-palette">${renderPaletteMarkup(a, visible, index, review)}</div><div class="palette-legend">${review || a.mode === 'practice' ? '<span><i class="legend correct"></i>Đúng</span><span><i class="legend incorrect"></i>Sai</span>' : '<span><i class="legend answered"></i>Đã làm</span>'}<span><i class="legend current"></i>Đang xem</span><span>⚑ Đánh dấu</span></div>
    ${!review ? `${button('submit', 'Nộp bài', 'primary full')}<p class="save-status">${icon('check')} Đã lưu ${dataLocation}</p>` : `<div class="result-navigation">${button('home', 'Về trang chủ', 'primary full')}${reviewReturn === 'history' ? button('go-history', reviewBackLabel(), 'secondary full') : ''}</div>`}</div></details></aside>`;
}

function showDialog(title: string, body: string, footer = '', wide = false) {
  closeDialog(false);
  lastFocus = document.activeElement as HTMLElement;
  const dialog = document.createElement('dialog');
  dialog.className = wide ? 'modal wide' : 'modal';
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.innerHTML = `<div class="modal-heading"><h2 id="dialog-title">${title}</h2>${button('close-dialog', icon('close'), 'icon-button', 'aria-label="Đóng hộp thoại"')}</div><div class="modal-body">${body}</div>${footer ? `<div class="modal-footer">${footer}</div>` : ''}`;
  dialog.addEventListener('click', event => { if (event.target === dialog) closeDialog(); });
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (!busy) closeDialog(); });
  document.body.append(dialog);
  enhanceSelects(dialog);
  hydrateMediaImages(dialog);
  dialog.showModal();
}
function closeDialog(restoreFocus = true) {
  closeCustomSelect();
  activeQuestionEditor?.destroy();
  activeQuestionEditor = null;
  activeMindMap?.destroy();
  activeMindMap = null;
  teardownDocWorkspace();
  replacingBank = null;
  const dialog = document.querySelector('dialog');
  dialog?.close();
  dialog?.remove();
  if (restoreFocus) lastFocus?.focus({ preventScroll: true });
}
function confirmDialog(title: string, text: string, action: string, label: string, attrs = '', destructive = false) {
  showDialog(title, `<p>${text}</p><div id="modal-error" role="alert"></div>`, button('close-dialog', 'Hủy') + button(action, label, destructive ? 'danger-solid' : 'primary', attrs));
}
function importDialog() {
  if (!data.subjects.length) { catalogDialog('subject'); notify('Hãy tạo môn học trước khi nạp JSON.'); return; }
  staged = null;
  duplicateReview = null;
  importIssue = null;
  importIssueFile = null;
  importedMediaCount = 0;
  pendingImportFiles = [];
  showDialog('Nạp ngân hàng câu hỏi', `<div id="import-form"><p class="modal-intro">Chọn môn đã có, sau đó chọn một hoặc nhiều file JSON / gói ZIP (hoặc kéo thả vào đây) hoặc dán nội dung. Ảnh đính kèm từ URL mạng, file máy hoặc trong ZIP sẽ tự động lưu vào kho dữ liệu.</p><label>Môn học<select id="import-target">${data.subjects.map(s => `<option value="${esc(s.id)}"${selected(s.id, subjectId)}>${esc(s.name)}</option>`).join('')}</select></label><label class="form-row" id="import-mode-label">Cách nạp<select id="import-mode"><option value="append">Thêm</option><option value="replace">Ghi đè</option></select></label><div class="import-file-row">${button('choose-json', `${icon('upload')} Chọn file JSON / ZIP`)}${button('sample', 'Tải mẫu', 'text')}<span class="hint" id="file-name">Hỗ trợ nhiều file .json &amp; .zip</span></div><div id="import-progress" class="import-progress" hidden role="status" aria-live="polite"></div><div id="import-file-list" class="import-file-list" hidden></div><label>Nội dung JSON<textarea id="json-input" spellcheck="false"></textarea></label><div id="import-preview" aria-live="polite"></div></div><div id="import-confirmation" hidden></div><div id="modal-error" role="alert"></div>`, `<div id="import-controls" class="import-footer">${button('close-dialog', 'Hủy')}${button('validate-json', 'Kiểm tra JSON')}${button('confirm-import', 'Nạp câu hỏi', 'primary', 'disabled')}</div><div id="import-confirm-actions" class="import-footer" hidden>${button('cancel-replace-import', 'Hủy')}${button('confirm-replace-import', 'Xác nhận ghi đè', 'danger-solid')}</div>`, true);
}
function setImportProgress(message: string | null) {
  const el = document.querySelector<HTMLElement>('#import-progress');
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = '';
  } else {
    el.hidden = false;
    el.textContent = message;
  }
}
async function writeErrorLog(scope: string, message: string): Promise<string | null> {
  if (!window.__TAURI__) return null;
  try {
    return await invoke<string>('append_error_log', { scope, message });
  } catch {
    return null;
  }
}
function showImportConfirmation(show: boolean) {
  document.querySelector<HTMLElement>('#import-form')!.hidden = show;
  document.querySelector<HTMLElement>('#import-controls')!.hidden = show;
  document.querySelector<HTMLElement>('#import-confirmation')!.hidden = !show;
  document.querySelector<HTMLElement>('#import-confirm-actions')!.hidden = !show;
  document.querySelector('#dialog-title')!.textContent = show ? 'Xác nhận ghi đè ngân hàng câu hỏi' : 'Nạp ngân hàng câu hỏi';
  document.querySelector('#modal-error')!.textContent = '';
  document.querySelector<HTMLButtonElement>(`[data-action="${show ? 'cancel-replace-import' : 'confirm-import'}"]`)!.focus();
}
async function saveImportedQuestions(target: string, questions: Question[], replacing: boolean, signature: string) {
  await commit(draft => {
    const subject = subjectById(draft, target);
    if (JSON.stringify(subject) !== signature) throw new Error('Ngân hàng câu hỏi đã thay đổi ở cửa sổ khác. Hãy kiểm tra JSON và rà trùng lại.');
    const used = new Set(replacing ? [] : subject.questions.map(q => q.id));
    const added = questions.map(question => {
      const q = structuredClone(question);
      while (used.has(q.id)) q.id = crypto.randomUUID();
      used.add(q.id);
      return q;
    });
    if (!replacing) subject.questions.push(...added);
    else {
      subject.questions = added;
      subject.topics = topicsOf({ ...subject, topics: [] });
    }
    subject.updatedAt = Date.now();
  });
  subjectId = target; settings.count = Math.min(20, currentSubject()!.questions.length);
  settings.rules = [{ topic: '*', difficulty: '*', count: Math.min(10, currentSubject()!.questions.length) }];
  staged = null; duplicateReview = null; pendingImportFiles = []; importIssueFile = null; previews.clear(); resetFilters(); closeDialog(); view = 'bank'; render();
  notify(replacing ? 'Đã ghi đè ngân hàng câu hỏi.' : 'Đã thêm câu hỏi vào ngân hàng.');
}
async function pickFiles(accept: string): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.multiple = true;
    input.addEventListener('change', () => { resolve([...(input.files ?? [])]); input.remove(); }, { once: true });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); }, { once: true });
    input.click();
  });
}
async function pickFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept;
    input.addEventListener('change', () => { resolve(input.files?.[0] ?? null); input.remove(); }, { once: true });
    input.addEventListener('cancel', () => { resolve(null); input.remove(); }, { once: true });
    input.click();
  });
}
function renderImportFileList() {
  const list = document.querySelector<HTMLElement>('#import-file-list');
  const label = document.querySelector<HTMLElement>('#file-name');
  const textarea = document.querySelector<HTMLTextAreaElement>('#json-input');
  if (!list || !label || !textarea) return;
  if (!pendingImportFiles.length) {
    list.hidden = true;
    list.innerHTML = '';
    textarea.placeholder = '';
    if (!textarea.value.trim()) label.textContent = 'Hỗ trợ nhiều file .json & .zip';
    return;
  }
  const totalSize = pendingImportFiles.reduce((sum, item) => sum + item.size, 0);
  label.textContent = `${pendingImportFiles.length} file đã chọn · ${formatFileSize(totalSize)}`;
  textarea.value = '';
  textarea.placeholder = `Đã chọn ${pendingImportFiles.length} file đề thi. Bấm "Kiểm tra JSON" để kiểm tra toàn bộ (và tự lưu ảnh đính kèm), hoặc dán nội dung JSON vào đây để thay thế.`;
  list.hidden = false;
  list.innerHTML = `<div class="import-file-list-head"><span class="hint">Danh sách file sẽ nạp (${pendingImportFiles.length})</span>${button('clear-import-files', 'Xóa tất cả', 'text')}</div><ul class="import-file-chips">${pendingImportFiles.map((item, idx) => `<li class="import-file-chip"><span><strong>${esc(item.name)}</strong> <small>${formatFileSize(item.size)}</small></span>${button('remove-import-file', '×', 'icon-button', `data-index="${idx}" aria-label="Bỏ file ${esc(item.name)}"`)}</li>`).join('')}</ul>`;
}
type NativePickedImportFile = { name: string; dir: string; size: number; isZip: boolean; text?: string; bytes?: number[] };
async function unpackZipToPending(zipName: string, bytes: Uint8Array): Promise<PendingImportFile[]> {
  setImportProgress(`Đang giải nén gói ZIP “${zipName}”…`);
  const zipFiles = await readZip(bytes);
  const decoder = new TextDecoder('utf-8');
  const jsonPaths = [...zipFiles.keys()]
    .filter(path => /\.json$/i.test(path) && !/(^|\/)manifest\.json$/i.test(path) && !path.startsWith('__MACOSX/'))
    .sort((a, b) => a.localeCompare(b, 'vi'));
  if (!jsonPaths.length) throw new Error(`File ZIP “${zipName}” không chứa file .json câu hỏi nào.`);
  return jsonPaths.map(path => {
    const raw = zipFiles.get(path)!;
    const slash = path.lastIndexOf('/');
    return {
      name: `${zipName} › ${path}`,
      text: decoder.decode(raw),
      size: raw.byteLength,
      zipFiles,
      zipJsonDir: slash >= 0 ? path.slice(0, slash) : '',
    };
  });
}
function mergePendingImportFiles(loaded: PendingImportFile[]) {
  const maxTotal = 50 * 1024 * 1024;
  const next = [...pendingImportFiles];
  for (const item of loaded) {
    const existingIndex = next.findIndex(old => old.name === item.name && old.size === item.size);
    if (existingIndex >= 0) next[existingIndex] = item;
    else next.push(item);
  }
  const totalSize = next.reduce((sum, item) => sum + item.size, 0);
  if (totalSize > maxTotal) throw new Error('Tổng dung lượng các file JSON vượt quá 50 MB.');
  pendingImportFiles = next;
  renderImportFileList();
  invalidateImport();
}
async function loadNativeImportFiles(picked: NativePickedImportFile[]) {
  if (!picked.length) return;
  try {
    const loaded: PendingImportFile[] = [];
    for (let i = 0; i < picked.length; i++) {
      const item = picked[i];
      if (item.isZip) {
        setImportProgress(`Đang giải nén file ${i + 1}/${picked.length}: “${item.name}”…`);
        loaded.push(...await unpackZipToPending(item.name, new Uint8Array(item.bytes ?? [])));
      } else {
        setImportProgress(`Đang đọc file ${i + 1}/${picked.length}: “${item.name}”…`);
        loaded.push({ name: item.name, text: item.text ?? '', size: item.size, baseDir: item.dir || undefined });
      }
    }
    mergePendingImportFiles(loaded);
  } finally {
    setImportProgress(null);
  }
}
async function loadJsonFiles(files: File[]) {
  if (!files.length) return;
  const maxJson = 20 * 1024 * 1024;
  const maxZip = 100 * 1024 * 1024;
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      if (file.size > maxZip) throw new Error(`File ZIP “${file.name}” vượt quá 100 MB.`);
    } else if (/\.json$/i.test(file.name)) {
      if (file.size > maxJson) throw new Error(`File “${file.name}” vượt quá 20 MB.`);
    } else {
      throw new Error(`File “${file.name}” không phải định dạng .json hoặc .zip.`);
    }
  }
  try {
    if (files.length === 1 && !pendingImportFiles.length && /\.json$/i.test(files[0].name)) {
      const file = files[0];
      setImportProgress(`Đang đọc “${file.name}”…`);
      (document.querySelector('#json-input') as HTMLTextAreaElement).value = await file.text();
      document.querySelector('#file-name')!.textContent = file.name;
      renderImportFileList();
      invalidateImport();
      return;
    }
    const loaded: PendingImportFile[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (/\.zip$/i.test(file.name)) {
        setImportProgress(`Đang giải nén file ${i + 1}/${files.length}: “${file.name}”…`);
        const bytes = new Uint8Array(await file.arrayBuffer());
        loaded.push(...await unpackZipToPending(file.name, bytes));
      } else {
        setImportProgress(`Đang đọc file ${i + 1}/${files.length}: “${file.name}”…`);
        loaded.push({ name: file.name, text: await file.text(), size: file.size });
      }
    }
    mergePendingImportFiles(loaded);
  } finally {
    setImportProgress(null);
  }
}
async function pickAndLoadImportFiles() {
  if (window.__TAURI__) {
    setImportProgress('Đang chờ chọn file từ máy…');
    try {
      const picked = await invoke<NativePickedImportFile[]>('pick_import_files');
      if (picked.length) await loadNativeImportFiles(picked);
    } finally {
      setImportProgress(null);
    }
    return;
  }
  const files = await pickFiles('.json,.zip,application/json,application/zip');
  if (files.length) await loadJsonFiles(files);
}
function field(id: string) { return (document.getElementById(id) as HTMLInputElement).value; }
function invalidateImport() {
  staged = null;
  duplicateReview = null;
  importIssue = null;
  importIssueFile = null;
  importedMediaCount = 0;
  document.querySelector('#import-preview')?.replaceChildren();
  document.querySelector('#modal-error')?.replaceChildren();
  const confirm = document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]');
  if (confirm) confirm.disabled = true;
}
function importIssueContext(issue: QuestionImportError) {
  const source = (issue.source ?? {}) as Record<string, unknown>;
  const tags = Array.isArray(source.tags) ? source.tags.filter(tag => typeof tag === 'string').join(' · ') : '';
  return {
    source,
    topic: (typeof source.topic === 'string' ? source.topic.trim() : tags) || 'Chủ đề chung',
    id: typeof source.id === 'string' || typeof source.id === 'number' ? String(source.id) : '',
  };
}

async function validateImport() {
  invalidateImport();
  let totalImportedImages = 0;
  try {
    if (pendingImportFiles.length) {
      const combined: Question[] = [];
      for (let i = 0; i < pendingImportFiles.length; i++) {
        const item = pendingImportFiles[i];
        setImportProgress(`Đang kiểm tra file ${i + 1}/${pendingImportFiles.length}: “${item.name}”…`);
        let parsed: unknown;
        try { parsed = JSON.parse(item.text.replace(/^\uFEFF/, '')); }
        catch { throw new Error(`File “${item.name}”: JSON sai cú pháp. Hãy kiểm tra dấu ngoặc, dấu phẩy và dấu nháy kép.`); }
        let localized: unknown;
        try {
          const res = await localizeImportPayloadImages(parsed, {
            baseDir: item.baseDir,
            zipFiles: item.zipFiles,
            zipJsonDir: item.zipJsonDir,
            onProgress: (done, total) => setImportProgress(`Đang lưu ảnh (${done}/${total}) của file “${item.name}” vào kho cục bộ…`),
          });
          localized = res.payload;
          totalImportedImages += res.importedCount;
        } catch (error) {
          throw new Error(`File “${item.name}”: ${(error as Error).message}`);
        }
        try { combined.push(...normalizeQuestionImport(localized, true)); }
        catch (error) {
          if (!(error instanceof QuestionImportError)) throw new Error(`File “${item.name}”: ${(error as Error).message}`);
          importIssue = error;
          importIssueFile = item.name;
          importSummary();
          const subject = data.subjects.find(s => s.id === field('import-target'));
          const { topic, id } = importIssueContext(error);
          const detail = `${subject?.name ?? 'Môn đã chọn'} › ${item.name} › ${topic}${id ? ` · ID ${id}` : ''} · ${error.message}`;
          await logIssues('Kiểm tra JSON', [{ reason: detail }]);
          await writeErrorLog('Kiểm tra JSON', detail);
          return;
        }
        if (combined.length > 10000) throw new Error('Tổng số câu hỏi vượt quá giới hạn 10.000 câu cho mỗi lần nạp.');
      }
      staged = combined;
    } else {
      setImportProgress('Đang kiểm tra nội dung JSON…');
      if (new Blob([field('json-input')]).size > 20 * 1024 * 1024) throw new Error('Nội dung JSON vượt quá 20 MB.');
      let parsed: unknown;
      try { parsed = JSON.parse(field('json-input').replace(/^\uFEFF/, '')); } catch { throw new Error('JSON sai cú pháp. Hãy kiểm tra dấu ngoặc, dấu phẩy và dấu nháy kép.'); }
      const res = await localizeImportPayloadImages(parsed, {
        onProgress: (done, total) => setImportProgress(`Đang lưu ảnh (${done}/${total}) vào kho cục bộ…`),
      });
      totalImportedImages += res.importedCount;
      try { staged = normalizeQuestionImport(res.payload, true); }
      catch (error) {
        if (!(error instanceof QuestionImportError)) throw error;
        importIssue = error;
        importSummary();
        const subject = data.subjects.find(s => s.id === field('import-target'));
        const { topic, id } = importIssueContext(error);
        const detail = `${subject?.name ?? 'Môn đã chọn'} › ${topic}${id ? ` · ID ${id}` : ''} · ${error.message}`;
        await logIssues('Kiểm tra JSON', [{ reason: detail }]);
        await writeErrorLog('Kiểm tra JSON', detail);
        return;
      }
    }
    importedMediaCount = totalImportedImages;
    data = await readData();
    importSummary();
    document.querySelector('#modal-error')!.textContent = '';
  } finally {
    setImportProgress(null);
  }
}
function importSummary() {
  const target = data.subjects.find(s => s.id === field('import-target'));
  if (importIssue) {
    const { source, topic, id } = importIssueContext(importIssue);
    const choices = Array.isArray(source.options) ? source.options.slice(0, 12).map(value =>
      `<li>${esc(excerpt(typeof value === 'object' && value ? value.text : value, 400))}</li>`).join('') : '';
    document.querySelector('#import-preview')!.innerHTML = `<div class="inline-error"><details><summary><strong>${esc(target?.name)} › ${importIssueFile ? `${esc(importIssueFile)} › ` : ''}${esc(topic)} · Câu ${importIssue.index + 1}${id ? ` · ID ${esc(id)}` : ''}</strong><br>${esc(importIssue.reason)} · Xem nhanh</summary><p>${esc(excerpt(source.question, 1000) || 'Thiếu nội dung câu hỏi.')}</p>${choices ? `<ol type="A">${choices}</ol>` : ''}</details></div>`;
    return;
  }
  if (!staged || !target) return;
  const replacing = field('import-mode') === 'replace';
  if (duplicateReview?.targetId !== target.id || duplicateReview.replacing !== replacing) {
    duplicateReview = {
      targetId: target.id, replacing, signature: JSON.stringify(target),
      matches: findImportDuplicates(staged, target.questions), choices: new Map(), page: 0,
    };
  }
  const review = duplicateReview;
  const exact = review.matches.filter(match => match.kind === 'exact').length;
  const similar = review.matches.length - exact;
  const summary = replacing
    ? `Thay ${target?.questions.length ?? 0} câu hỏi và ${target ? topicsOf(target).length : 0} chủ đề của môn ${esc(target?.name)}. Bạn sẽ cần xác nhận trước khi ghi đè.`
    : `Thêm ${staged.length} câu vào ${esc(target?.name)}. Giữ lại các câu hỏi hiện có.`;
  const rows = review.matches.slice(review.page * 12, review.page * 12 + 12).map(match => {
    const incoming = staged![match.index];
    const chosen = duplicateChoice(match);
    const compare = (question: Question) => `<p class="hint">${esc(question.topic)}</p>${questionBody(question, false)}${answerPreview(question)}`;
    return `<details class="duplicate-entry"><summary>Câu ${match.index + 1} · ${match.kind === 'exact' ? 'Trùng nội dung' : 'Gần giống'} · ${esc(excerpt(incoming.question, 80))}</summary>
      <div class="duplicate-compare"><section><h3>Câu trong file</h3>${compare(incoming)}</section><section><h3>${match.source === 'bank' ? 'Câu trong ngân hàng' : 'Câu trước đó trong file'}</h3>${compare(match.match)}</section></div>
      <label>Cách xử lý<select data-duplicate-index="${match.index}">
        ${chosen === '' ? '<option value="" selected disabled>Chọn cách xử lý</option>' : ''}
        <option value="import"${selected('import', chosen)}>Nạp câu trong file</option>
        <option value="skip"${selected('skip', chosen)}>Bỏ qua câu trong file</option>
        ${replacing && match.source === 'bank' ? `<option value="preserve"${selected('preserve', chosen)}>Giữ câu đang có</option>` : ''}
      </select></label></details>`;
  }).join('');
  const pages = Math.ceil(review.matches.length / 12);
  const fileCountNote = pendingImportFiles.length > 1 ? ` từ ${pendingImportFiles.length} file` : '';
  const mediaNote = importedMediaCount > 0 ? `<span>${importedMediaCount} ảnh đã lưu vào kho cục bộ</span>` : '';
  document.querySelector('#import-preview')!.innerHTML = `<div class="import-preview"><strong>${icon('check')} JSON hợp lệ · ${staged.length} câu hỏi${fileCountNote}</strong><div><span>${staged.length - review.matches.length} câu mới</span><span>${exact} câu trùng</span><span>${similar} câu gần giống</span>${mediaNote}</div><p class="hint">${summary}</p></div>
    ${rows ? `<div class="duplicate-list"><p class="hint">${replacing ? 'Khi ghi đè, hãy chọn cách xử lý từng câu gần giống.' : 'Mặc định nạp các câu trong file. Mở từng mục nếu muốn so sánh hoặc bỏ qua.'}</p>${rows}
      ${pages > 1 ? `<div class="preset-actions">${button('duplicates-previous', 'Trang trước', 'secondary', review.page === 0 ? 'disabled' : '')}<span>${review.page + 1}/${pages}</span>${button('duplicates-next', 'Trang sau', 'secondary', review.page + 1 === pages ? 'disabled' : '')}</div>` : ''}
    </div>` : ''}<p id="duplicate-status" class="hint" role="status"></p>`;
  hydrateMediaImages(document.querySelector('#import-preview')!);
  refreshDuplicateStatus();
}

function duplicateChoice(match: DuplicateMatch): DuplicateChoice | '' {
  return duplicateReview?.choices.get(match.index) ??
    (duplicateReview?.replacing && match.kind === 'similar' ? '' : 'import');
}

function selectedImportQuestions(): Question[] {
  if (!staged || !duplicateReview) return [];
  const matches = new Map(duplicateReview.matches.map(match => [match.index, match]));
  const preserved = new Set<Question>();
  return staged.flatMap((question, index) => {
    const match = matches.get(index);
    if (!match) return [question];
    const choice = duplicateChoice(match);
    if (choice === 'import') return [question];
    if (choice !== 'preserve' || preserved.has(match.match)) return [];
    preserved.add(match.match);
    return [match.match];
  });
}

function refreshDuplicateStatus() {
  if (!duplicateReview) return;
  const pending = duplicateReview.matches.filter(match => duplicateChoice(match) === '').length;
  const count = selectedImportQuestions().length;
  const confirm = document.querySelector<HTMLButtonElement>('[data-action="confirm-import"]')!;
  confirm.disabled = pending > 0 || count === 0;
  document.querySelector('#duplicate-status')!.textContent = pending
    ? `Còn ${pending} câu gần giống cần duyệt.`
    : `${count} câu sẽ được lưu.`;
}
function excerpt(value: unknown, limit = 160): string {
  if (typeof value !== 'string') return '';
  const text = /<[a-z][\s\S]*>/i.test(value) ? plainTextFromHtml(value) : value.trim();
  return text.length > limit ? text.slice(0, limit) + '…' : text;
}
function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function download(name: string, value: unknown) {
  downloadBlob(name, new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' }));
}
function sample() {
  download('exam-studio-mau.json', [
    { id: 'array-size', topic: 'Bộ nhớ', difficulty: 'easy', question: 'Mảng {{n}} phần tử i32 chiếm bao nhiêu byte?', dynamic: { vars: ['n = randInt(3, 8)', 'ans = n * 4'] }, options: ['{{ans}} byte', '{{ans + 4}} byte', '{{n}} byte', '{{n * 2}} byte'], answer: 0, explanation: 'Mỗi i32 chiếm 4 byte. Tổng dung lượng là {{n}} × 4 = {{ans}} byte.' },
    { id: 'binary-search', topic: 'Thuật toán', difficulty: 'medium', question: 'Độ phức tạp thời gian của tìm kiếm nhị phân trên mảng đã sắp xếp là gì?', options: ['O(n)', 'O(log n)', 'O(n²)', 'O(1)'], answer: 1, code: '', image: '', imageCaption: '', explanation: 'Mỗi bước loại bỏ một nửa không gian tìm kiếm.' },
  ]);
}
async function refreshNativeSettings() {
  if (!window.__TAURI__) return;
  try { nativeSettings = await invoke<NativeSettings>('desktop_settings'); }
  catch { nativeSettings = null; }
}

function updateSettingsPanel(): string {
  const settings = nativeSettings;
  if (!settings?.updaterSupported) return '';
  const version = availableUpdate?.version ?? settings.availableVersion;
  const last = settings.lastCheckedAt === null ? 'Chưa kiểm tra' : date(settings.lastCheckedAt * 1000);
  return `<section class="settings-section" id="desktop-update-settings"><h3>Cập nhật ứng dụng</h3>
    <label class="switch-row"><span>Tự kiểm tra cập nhật mỗi 30 ngày</span><input id="auto-check-update" type="checkbox"${checked(settings.autoCheck)}></label>
    <p class="hint">Phiên bản v${esc(settings.version)} · ${esc(last)}${settings.autoCheck ? ` · Kiểm tra từ ${shortDate(settings.nextCheckAt * 1000)}` : ''}</p>
    <div class="settings-actions">${button('check-update', 'Kiểm tra ngay')}${version ? button('confirm-update', `Cài v${esc(version)}`, 'primary') : ''}</div>
    <p id="update-status" class="hint" role="status"></p>
  </section>`;
}

async function checkUpdate(manual: boolean) {
  if (!window.__TAURI__ || (!manual && (automaticUpdateCheck || busy || availableUpdate))) return;
  if (!manual) automaticUpdateCheck = true;
  const status = document.getElementById('update-status');
  if (manual && status) status.textContent = 'Đang kiểm tra bản cập nhật…';
  try {
    const update = await invoke<typeof availableUpdate>('check_for_update', { manual });
    if (manual || update) availableUpdate = update;
    if (manual || update) {
      await refreshNativeSettings();
      const panel = document.getElementById('desktop-update-settings');
      if (panel) {
        panel.outerHTML = updateSettingsPanel();
        const currentStatus = document.getElementById('update-status');
        if (currentStatus) currentStatus.textContent = update ? `Đã có bản v${update.version}.` : 'Chưa có phiên bản mới trên GitHub Releases.';
      } else if (update) {
        notify(`Đã có bản v${update.version}. Mở Cài đặt để cài đặt.`);
      }
    }
  } catch (error) {
    if (manual) {
      if (status) status.textContent = '';
      throw error;
    }
  } finally {
    if (!manual) automaticUpdateCheck = false;
  }
}

function storageSettings(): string {
  if (!desktop) {
    return button('persist-storage', 'Yêu cầu giữ dữ liệu lâu dài', 'text') + '<p class="hint">Dữ liệu của bản web có thể bị xóa trong cài đặt trình duyệt.</p>';
  }
  return `${nativeSettings ? `<p class="storage-path">${esc(nativeSettings.directory)}</p>` : ''}
    <div class="settings-actions">${button('open-data-folder', 'Mở thư mục dữ liệu')}${nativeSettings?.directoryEditable ? button('choose-data-directory', 'Đổi thư mục') : ''}</div>
    <p class="hint">File SQLite · exam-studio.sqlite3</p>`;
}

function helpTipButton(id: string, label: string): string {
  return `<button type="button" class="help-tip-btn" data-action="toggle-help-tip" data-target="${id}" aria-expanded="false" aria-label="${esc(label)}" title="Xem ghi chú">?</button>`;
}

function helpTipDrawer(id: string, content: string): string {
  return `<div class="help-tip-drawer" id="${id}" aria-hidden="true"><div class="help-tip-inner"><p class="help-tip-text">${content}</p></div></div>`;
}

function fontSettingsSection(): string {
  const customFonts = data.preferences?.customFonts ?? [];
  const activeFont = data.preferences?.fontFamily ?? preference('font-family', DEFAULT_FONT_FAMILY);
  const options = allFontOptions(customFonts);
  const customList = customFonts.length
    ? `<ul class="custom-font-list">${customFonts.map(f => `
      <li class="custom-font-item">
        <span style="font-family:'${esc(f.family)}', sans-serif">${esc(f.name)} <small class="hint">(${f.source === 'file' ? 'File đã tải' : 'Font hệ thống'})</small></span>
        <span class="custom-font-actions">
          ${activeFont.toLowerCase() === f.family.toLowerCase()
        ? '<span class="tag">Mặc định</span>'
        : button('use-custom-font', 'Đặt mặc định', 'text', `data-family="${esc(f.family)}"`)}
          ${button('remove-custom-font', 'Xóa', 'text danger', `data-id="${esc(f.id)}"`)}
        </span>
      </li>`).join('')}</ul>`
    : '';
  return `<section class="settings-section">
    <div class="settings-head-row"><h3>Phông chữ</h3>${helpTipButton('tip-font', 'Ghi chú về phông chữ')}</div>
    ${helpTipDrawer('tip-font', 'Phông chữ mặc định và các font bạn thêm được lưu cục bộ và giữ nguyên qua các bản cập nhật.')}
    <select id="font-family-select" aria-label="Phông chữ mặc định">
      ${options.map(f => `<option value="${esc(f.family)}"${selected(f.family.toLowerCase(), activeFont.toLowerCase())}>${esc(f.name)}</option>`).join('')}
    </select>
    <div class="font-preview-box">
      <span>Xem trước: </span><strong>Tiếng Việt ă â đ ê ô ơ ư — 1234567890.</strong>
    </div>
    <div class="font-add-row form-row">
      <input id="custom-font-name" placeholder="Tên font trên máy (vd: Be Vietnam Pro)" maxlength="60">
      ${button('add-system-font', 'Thêm')}
      ${button('upload-custom-font', `${icon('upload')} Tải file`)}
    </div>
    ${customList}
  </section>`;
}

function preferencesDialog() {
  const scale = currentUiScale();
  const activeTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  showDialog('Cài đặt và dữ liệu', `<div class="settings-grid">
    <div class="settings-col">
      <section class="settings-section">
        <div class="settings-head-row"><h3>Giao diện</h3>${helpTipButton('tip-appearance', 'Ghi chú về giao diện và tỷ lệ hiển thị')}</div>
        ${helpTipDrawer('tip-appearance', 'Phím tắt phóng to/thu nhỏ toàn ứng dụng: <code>Ctrl +</code> phóng to · <code>Ctrl −</code> thu nhỏ · <code>Ctrl 0</code> đặt lại 100%.')}
        <div class="setting-inline-row">
          <span class="setting-inline-label">Chế độ hiển thị</span>
          <div class="theme-icon-group" role="group" aria-label="Chế độ hiển thị">
            <button type="button" class="theme-icon-btn${activeTheme === 'light' ? ' active' : ''}" data-action="set-theme" data-value="light" aria-pressed="${activeTheme === 'light'}" title="Chế độ Sáng" aria-label="Chế độ Sáng">${icon('sun')}</button>
            <button type="button" class="theme-icon-btn${activeTheme === 'dark' ? ' active' : ''}" data-action="set-theme" data-value="dark" aria-pressed="${activeTheme === 'dark'}" title="Chế độ Tối" aria-label="Chế độ Tối">${icon('moon')}</button>
          </div>
        </div>
        <div class="setting-inline-row form-row">
          <span class="setting-inline-label">Tỷ lệ hiển thị</span>
          <div class="edge-zoom-pill" role="group" aria-label="Tỷ lệ hiển thị">
            <span id="ui-scale-value" class="edge-zoom-val">${scale}%</span>
            <div class="edge-zoom-actions">
              <button type="button" class="edge-zoom-btn" data-action="ui-scale-down" title="Thu nhỏ (Ctrl −)" aria-label="Thu nhỏ">−</button>
              <button type="button" class="edge-zoom-btn" data-action="ui-scale-up" title="Phóng to (Ctrl +)" aria-label="Phóng to">+</button>
              <button type="button" class="edge-zoom-reset" data-action="ui-scale-reset" title="Đặt lại 100% (Ctrl 0)">Reset</button>
            </div>
          </div>
        </div>
      </section>
      ${fontSettingsSection()}
    </div>
    <div class="settings-col">
      <section class="settings-section">
        <h3>Làm bài và xác nhận</h3>
        <label class="switch-row"><span>Nhớ thời gian cho lần sau</span><input id="remember-duration" type="checkbox"${checked(rememberDuration)}></label>
        <label class="switch-row form-row"><span>Hỏi lại trước khi xóa câu hỏi</span><input id="confirm-question-delete" type="checkbox"${checked(data.preferences?.confirmQuestionDelete !== false)}></label>
      </section>
      <section class="settings-section">
        <div class="settings-head-row"><h3>Sao lưu dữ liệu</h3>${helpTipButton('tip-backup', 'Ghi chú về sao lưu dữ liệu')}</div>
        ${helpTipDrawer('tip-backup', `Ngân hàng câu hỏi, lịch sử và bài đang làm được lưu ${esc(dataLocation)}. Xuất bản sao lưu để chuyển máy; khôi phục sẽ thay toàn bộ dữ liệu hiện tại.`)}
        <div class="settings-actions">${button('backup', `${icon('download')} Xuất bản sao lưu`)}${button('restore', `${icon('upload')} Khôi phục từ file`)}</div>
      </section>
      <section class="settings-section">
        <div class="settings-head-row"><h3>Lưu trữ</h3>${helpTipButton('tip-storage', 'Ghi chú về lưu trữ')}</div>
        ${helpTipDrawer('tip-storage', desktop ? 'Dữ liệu lưu cục bộ trên máy bằng SQLite và có thể đổi thư mục lưu trữ bất cứ lúc nào.' : 'Dữ liệu của bản web lưu trong IndexedDB của trình duyệt và có thể bị xóa khi dọn bộ nhớ trình duyệt.')}
        <p class="settings-stat-line">${data.subjects.length} môn học · ${data.subjects.reduce((n, s) => n + s.questions.length, 0)} câu hỏi · ${data.history.length} lượt làm</p>
        ${storageSettings()}
      </section>
      ${updateSettingsPanel()}
      <p class="hint settings-version">Exam Studio v${appVersion} · ${desktop ? 'SQLite' : 'IndexedDB'}</p>
    </div>
  </div><div id="modal-error" role="alert"></div>`, button('close-dialog', 'Hoàn tất', 'primary'), true);
  document.querySelector('dialog.modal')?.classList.add('preferences-dialog');
}

function questionEditor(id?: string) {
  const subject = currentSubject();
  if (!subject) throw new Error('Hãy chọn môn học.');
  const original = id === undefined ? null : subject.questions.find(q => q.id === id);
  if (original === undefined) throw new Error('Không tìm thấy câu hỏi.');
  const question: Question = original ?? {
    id: crypto.randomUUID(), topic: '', difficulty: 'medium', question: '', options: ['', '', '', ''], answer: 0,
    code: '', image: '', imageCaption: '', explanation: '',
  };
  editingQuestion = { subjectId, id: question.id, original: structuredClone(original) };
  showDialog(original ? 'Sửa câu hỏi' : 'Thêm câu hỏi', `<div id="question-editor" class="editor-layout">
    <div class="editor-main-col">
      <div class="import-target"><label>Chủ đề<input id="question-topic" value="${esc(question.topic)}" maxlength="160"></label>
      <label>Độ khó<select id="question-difficulty">${Object.entries(difficultyNames).map(([key, name]) => `<option value="${key}"${selected(key, question.difficulty)}>${name}</option>`).join('')}</select></label></div>
      <div class="form-row rt-field"><span class="rt-field-label">Câu hỏi</span><div id="rt-question" class="rt-surface rt-surface-main"></div></div>
      <fieldset class="editor-options"><legend>Đáp án · Chọn đáp án đúng</legend>${question.options.map((_, index) => `<div class="editor-option"><input type="radio" name="question-answer" value="${index}"${checked(index === question.answer)} aria-label="Đáp án đúng ${String.fromCharCode(65 + index)}"><span class="editor-option-letter">${String.fromCharCode(65 + index)}</span><div class="rt-surface rt-surface-option" data-rt-option="${index}" aria-label="Nội dung đáp án ${String.fromCharCode(65 + index)}"></div></div>`).join('')}</fieldset>
      <div class="form-row rt-field"><span class="rt-field-label">Giải thích</span><div id="rt-explanation" class="rt-surface rt-surface-main"></div></div>
      <div class="form-row editor-dynamic-section">
        <button type="button" class="bank-answer-toggle${question.dynamic ? ' is-open' : ''}" data-action="toggle-dynamic-vars" aria-expanded="${question.dynamic ? 'true' : 'false'}">${bankChevronSvg}<span>Biến câu động</span></button>
        <div class="editor-dynamic-drawer${question.dynamic ? ' is-open' : ''}" aria-hidden="${question.dynamic ? 'false' : 'true'}">
          <div class="editor-dynamic-inner">
            <label>Mỗi dòng một khai báo<textarea id="question-vars" spellcheck="false" placeholder="Để trống cho câu thường">${esc(question.dynamic?.vars.join('\n') ?? '')}</textarea></label>
          </div>
        </div>
      </div>
      <section id="editor-preview" hidden aria-live="polite"></section><div id="modal-error" role="alert"></div>
    </div>
    <aside id="rt-sidebar" class="rt-sidebar" aria-label="Công cụ định dạng và chèn nội dung"></aside>
  </div>`,
    button('close-dialog', 'Hủy') + button('preview-question', 'Xem trước') + button('save-question', 'Lưu câu hỏi', 'primary'), true);
  document.querySelector('dialog.modal')?.classList.add('editor-dialog');

  const container = document.querySelector<HTMLElement>('#question-editor')!;
  const initialFields = legacyQuestionToEditorFields(question);
  const activeFont = data.preferences?.fontFamily ?? preference('font-family', DEFAULT_FONT_FAMILY);
  activeQuestionEditor = mountQuestionEditor({
    container,
    initial: initialFields,
    customFonts: data.preferences?.customFonts ?? [],
    defaultFontFamily: activeFont,
    onChange: () => {
      document.querySelector('#modal-error')?.replaceChildren();
      const preview = document.querySelector<HTMLElement>('#editor-preview');
      if (preview) preview.hidden = true;
    },
  });
}

function editorQuestion(): Question {
  const vars = field('question-vars').split('\n').map(line => line.trim()).filter(Boolean);
  const values = activeQuestionEditor!.getValues();
  const [question] = normalizeQuestions([{
    id: editingQuestion!.id, topic: field('question-topic'), difficulty: field('question-difficulty'),
    question: values.question, explanation: values.explanation,
    options: values.options,
    answer: Number(document.querySelector<HTMLInputElement>('input[name="question-answer"]:checked')?.value),
    contentVersion: 2,
    dynamic: vars.length ? { vars } : undefined,
    ...(editingQuestion?.original?.group ? { group: structuredClone(editingQuestion.original.group) } : {}),
  }]);
  return question;
}

function renderGroupSubCard(index: number, sub?: Partial<Question>): string {
  const opts = sub?.options?.length ? sub.options : ['', '', '', ''];
  const ans = sub?.answer ?? 0;
  const diff = sub?.difficulty ?? 'medium';
  const qText = sub?.contentVersion === 2 ? plainTextFromHtml(sub.question ?? '') : (sub?.question ?? '');
  const expText = sub?.contentVersion === 2 ? plainTextFromHtml(sub.explanation ?? '') : (sub?.explanation ?? '');
  return `<div class="group-sub-card" data-sub-index="${index}" data-sub-id="${esc(sub?.id ?? '')}">
    <div class="group-sub-head">
      <strong>Câu con ${index + 1}</strong>
      <div class="group-sub-head-right">
        <select class="group-sub-diff" aria-label="Độ khó câu con ${index + 1}">${Object.entries(difficultyNames).map(([key, name]) => `<option value="${key}"${selected(key, diff)}>${name}</option>`).join('')}</select>
        ${button('group-remove-sub', icon('trash'), 'icon-button danger', `title="Xóa câu con" aria-label="Xóa câu con ${index + 1}"`)}
      </div>
    </div>
    <label class="form-row">Nội dung câu hỏi<textarea class="group-sub-question" rows="2" placeholder="Nhập câu hỏi con...">${esc(qText)}</textarea></label>
    <div class="group-sub-options">${opts.map((opt, oi) => {
    const optText = sub?.contentVersion === 2 ? plainTextFromHtml(opt) : opt;
    return `<label class="group-sub-opt"><input type="radio" name="group-sub-ans-${index}" value="${oi}"${checked(oi === ans)} aria-label="Đáp án đúng ${String.fromCharCode(65 + oi)}"><span class="editor-option-letter">${String.fromCharCode(65 + oi)}</span><input type="text" class="group-sub-opt-input" value="${esc(optText)}" placeholder="Đáp án ${String.fromCharCode(65 + oi)}"></label>`;
  }).join('')}</div>
    <label class="form-row">Giải thích<textarea class="group-sub-explanation" rows="2" placeholder="Giải thích đáp án (tùy chọn)">${esc(expText)}</textarea></label>
  </div>`;
}

function reindexGroupSubCards() {
  const cards = [...document.querySelectorAll<HTMLElement>('#group-sub-list .group-sub-card')];
  cards.forEach((card, idx) => {
    card.dataset.subIndex = String(idx);
    const title = card.querySelector('.group-sub-head strong');
    if (title) title.textContent = `Câu con ${idx + 1}`;
    card.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach(r => { r.name = `group-sub-ans-${idx}`; });
  });
}

function groupEditor(groupId?: string) {
  const subject = currentSubject();
  if (!subject) throw new Error('Hãy chọn môn học.');
  const members = groupId
    ? subject.questions.filter(q => q.group?.id === groupId).sort((a, b) => (a.group?.order ?? 0) - (b.group?.order ?? 0))
    : [];
  if (groupId && !members.length) throw new Error('Không tìm thấy nhóm câu hỏi.');
  const existingGroup = members[0]?.group;
  const passageText = existingGroup?.contentVersion === 2
    ? plainTextFromHtml(existingGroup.passage)
    : (existingGroup?.passage ?? '');
  editingGroup = {
    subjectId,
    groupId: groupId ?? null,
    originalIds: members.map(m => m.id),
  };
  const initialSubs: Partial<Question>[] = members.length ? members : [{}, {}];
  showDialog(groupId ? 'Sửa nhóm câu hỏi' : 'Thêm nhóm câu hỏi (Đề lớn + nhiều câu con)', `<div id="group-editor" class="group-editor-form">
    <div class="import-target">
      <label>Tiêu đề nhóm (tùy chọn)<input id="group-title" value="${esc(existingGroup?.title ?? '')}" placeholder="VD: Bài 1 — Static vs Dynamic Scoping" maxlength="160"></label>
      <label>Chủ đề chung<input id="group-topic" value="${esc(members[0]?.topic ?? '')}" placeholder="VD: Scope & Binding" maxlength="160"></label>
    </div>
    <label class="form-row">Mô tả đề lớn (Passage / Ngữ cảnh chung)<textarea id="group-passage" rows="4" placeholder="Nhập mô tả đề bài, ngữ cảnh, văn phạm BNF, yêu cầu chung cho các câu con...">${esc(passageText)}</textarea></label>
    <label class="form-row">Đoạn code chung (tùy chọn — tự động tô màu cú pháp)<textarea id="group-code" rows="5" spellcheck="false" placeholder="Dán đoạn code chung (C/C++, Python, Haskell, ANTLR...) nếu có">${esc(existingGroup?.code ?? '')}</textarea></label>
    <label class="switch-row form-row"><span>Cho phép trộn thứ tự các câu con khi tạo đề</span><input id="group-shuffle-subs" type="checkbox"${checked(!!existingGroup?.shuffleSubQuestions)}></label>
    <div class="group-subs-header">
      <h3>Danh sách câu hỏi con</h3>
      ${button('group-add-sub', `${icon('plus')} Thêm câu con`, 'secondary')}
    </div>
    <div id="group-sub-list" class="group-sub-list">${initialSubs.map((sub, i) => renderGroupSubCard(i, sub)).join('')}</div>
    <div id="modal-error" role="alert"></div>
  </div>`, button('close-dialog', 'Hủy') + button('save-group', 'Lưu nhóm câu hỏi', 'primary'), true);
  document.querySelector('dialog.modal')?.classList.add('editor-dialog');
}

function collectGroupEditorQuestions(): Question[] {
  const title = field('group-title').trim();
  const topic = field('group-topic').trim() || 'Chủ đề chung';
  const passage = field('group-passage').trim();
  const code = field('group-code');
  const shuffleSubQuestions = !!document.querySelector<HTMLInputElement>('#group-shuffle-subs')?.checked;
  if (!passage) throw new Error('Vui lòng nhập mô tả đề lớn (passage) cho nhóm.');
  const cards = [...document.querySelectorAll<HTMLElement>('#group-sub-list .group-sub-card')];
  if (!cards.length) throw new Error('Nhóm cần có ít nhất một câu hỏi con.');
  const gid = editingGroup?.groupId ?? crypto.randomUUID();
  const rawQuestions = cards.map((card, idx) => {
    const id = card.dataset.subId || crypto.randomUUID();
    const difficulty = (card.querySelector<HTMLSelectElement>('.group-sub-diff')?.value ?? 'medium') as Question['difficulty'];
    const question = card.querySelector<HTMLTextAreaElement>('.group-sub-question')?.value.trim() ?? '';
    const options = [...card.querySelectorAll<HTMLInputElement>('.group-sub-opt-input')].map(el => el.value.trim());
    const answer = Number(card.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value ?? 0);
    const explanation = card.querySelector<HTMLTextAreaElement>('.group-sub-explanation')?.value.trim() || 'Chưa có giải thích trong tài liệu.';
    return {
      id, topic, difficulty, question, options, answer, explanation,
      group: {
        id: gid,
        ...(title ? { title } : {}),
        passage,
        ...(code.trim() ? { code } : {}),
        order: idx,
        ...(shuffleSubQuestions ? { shuffleSubQuestions: true } : {}),
      },
    };
  });
  return normalizeQuestions(rawQuestions);
}

function ensurePreferences(draft: AppData) {
  draft.preferences ??= { rememberDuration: true, examDuration: 45, practiceDuration: 45 };
  return draft.preferences;
}
function requireBank() {
  if (view !== 'bank') throw new Error('Mở Ngân hàng để quản lý môn học, chủ đề và câu hỏi.');
}
function historySubjects() {
  const items = new Map(data.subjects.map(s => [s.id, { id: s.id, name: s.name, createdAt: s.createdAt ?? s.updatedAt }]));
  for (const attempt of data.history) {
    if (!items.has(attempt.subjectId)) items.set(attempt.subjectId, { id: attempt.subjectId, name: attempt.subject, createdAt: attempt.startedAt });
  }
  return [...items.values()];
}
function catalogItems() {
  if (catalogKind === 'topic') return topicsOf(currentSubject()!);
  return view === 'history' ? historySubjects() : data.subjects.map(s => ({ id: s.id, name: s.name, createdAt: s.createdAt ?? s.updatedAt }));
}
function catalogDialog(kind: 'subject' | 'topic') {
  catalogKind = kind;
  if (kind === 'topic') topicDraft = new Set(selectedTopics ?? topicsOf(currentSubject()!).map(t => t.name));
  const manage = view === 'bank';
  showDialog(kind === 'subject' ? 'Chọn môn học' : 'Chọn chủ đề',
    `<div class="catalog-toolbar"><label class="search-field">${icon('search')}<input id="catalog-search" type="search" placeholder="${kind === 'subject' ? 'Tìm tên môn học' : 'Tìm tên chủ đề'}" aria-label="Tìm kiếm"></label><div class="catalog-filter">${button('toggle-catalog-filter', `${icon('sort')} Bộ lọc`, 'secondary', 'aria-expanded="false" aria-controls="catalog-sort-menu"')}<div id="catalog-sort-menu" class="catalog-sort-menu" hidden>${[['az', 'A → Z'], ['za', 'Z → A'], ['oldest', 'Ngày tạo ↑ Tăng dần'], ['newest', 'Ngày tạo ↓ Giảm dần']].map(([key, name]) => button('catalog-sort', `${icon('sort')} ${name}`, key === catalogOrder ? 'quiet' : 'text', `data-order="${key}" aria-pressed="${key === catalogOrder}"`)).join('')}</div></div>${manage ? button('create-catalog', icon('plus'), 'icon-button', `aria-label="Tạo ${kind === 'subject' ? 'môn học' : 'chủ đề'}"`) : ''}</div>
    ${kind === 'topic' ? `<div class="catalog-selection">${button('topics-all', 'Chọn tất cả', 'text')}${button('topics-none', 'Bỏ chọn', 'text')}</div>` : ''}
    <div id="catalog-results"></div>`,
    kind === 'topic' ? button('close-dialog', 'Hủy') + button('apply-topics', 'Áp dụng', 'primary') : button('close-dialog', 'Đóng'), true);
  renderCatalogResults();
}
function renderCatalogResults() {
  const search = nameKey(field('catalog-search'));
  const items = catalogItems().filter(item => nameKey(item.name).includes(search));
  items.sort((a, b) => catalogOrder === 'az' ? a.name.localeCompare(b.name, 'vi') : catalogOrder === 'za' ? b.name.localeCompare(a.name, 'vi') : (catalogOrder === 'newest' ? -1 : 1) * ((a.createdAt ?? 0) - (b.createdAt ?? 0)));
  const manage = view === 'bank';
  document.querySelector('#catalog-results')!.innerHTML = `<p class="hint">${items.length} ${catalogKind === 'subject' ? 'môn' : 'chủ đề'}</p><div class="subject-picker-list">
    ${view === 'history' && catalogKind === 'subject' ? button('pick-subject', 'Tất cả môn học', 'secondary', 'data-id=""') : ''}
    ${items.map(item => {
    const count = catalogKind === 'topic' ? currentSubject()!.questions.filter(q => q.topic === item.name).length : data.subjects.find(s => s.id === item.id)?.questions.length;
    const label = `<span><strong>${esc(item.name)}</strong><small>${count !== undefined ? count + ' câu · ' : ''}${date(item.createdAt ?? 0)}</small></span>`;
    const pick = catalogKind === 'topic' ? `<label class="catalog-topic-choice"><input type="checkbox" data-topic-select="${esc(item.name)}"${checked(topicDraft.has(item.name))}>${label}</label>` : button('pick-subject', label, 'catalog-pick', `data-id="${esc(item.id)}" aria-pressed="${item.id === (view === 'history' ? historySubjectId : subjectId)}"`);
    return `<div class="catalog-row">${pick}${manage ? `<div class="catalog-row-actions">${button('rename-catalog', icon('edit'), 'icon-button', `data-id="${esc(item.id)}" aria-label="Sửa tên ${esc(item.name)}"`)}${button('delete-catalog', icon('trash'), 'icon-button danger', `data-id="${esc(item.id)}" aria-label="Xóa ${esc(item.name)}"`)}</div>` : ''}</div>`;
  }).join('') || '<p>Không có kết quả phù hợp.</p>'}</div>`;
}
function namingDialog(sourceId = '') {
  requireBank();
  const source = catalogItems().find(item => item.id === sourceId);
  naming = { kind: catalogKind, sourceId, subjectId, name: source?.name ?? '', targetId: '' };
  showDialog(`${source ? 'Sửa tên' : 'Tạo'} ${catalogKind === 'subject' ? 'môn học' : 'chủ đề'}`,
    `<label>Tên ${catalogKind === 'subject' ? 'môn học' : 'chủ đề'}<input id="catalog-name" maxlength="${catalogKind === 'subject' ? 120 : 160}" value="${esc(source?.name ?? '')}" autocomplete="off" aria-autocomplete="list" aria-controls="name-suggestions"></label><div id="name-suggestions" class="name-suggestions"></div><p id="merge-hint" class="hint"></p><div id="modal-error" role="alert"></div>`,
    button('catalog-back', 'Quay lại') + button('save-catalog-name', 'Lưu', 'primary'));
  renderNameSuggestions();
}
function renderNameSuggestions() {
  if (!naming) return;
  const value = nameKey(field('catalog-name'));
  const items = catalogItems().filter(item => item.id !== naming!.sourceId && (!value || nameKey(item.name).includes(value))).slice(0, 8);
  document.querySelector('#name-suggestions')!.innerHTML = items.map(item => button('suggest-name', esc(item.name), 'text', `data-id="${esc(item.id)}"`)).join('');
  const target = items.find(item => nameKey(item.name) === value);
  document.querySelector('#merge-hint')!.textContent = naming.sourceId && target ? `Lưu tên này sẽ gộp vào “${target.name}”. Bạn sẽ được xem xác nhận trước khi gộp.` : '';
}
function deleteSubjectDialog(id: string) {
  requireBank();
  const subject = subjectById(data, id);
  deletingSubject = { id, name: subject.name, signature: JSON.stringify(subject) };
  confirmDialog('Xóa môn học?', `Môn <strong>${esc(subject.name)}</strong> có <strong>${topicsOf(subject).length} chủ đề</strong> và <strong>${subject.questions.length} câu hỏi</strong>. Bạn có chắc muốn xóa môn cùng các câu hỏi này?`, 'type-delete-subject', 'Tiếp tục xóa', '', true);
}
async function saveCatalogName() {
  requireBank();
  if (!naming) return;
  const change = { ...naming };
  let nextId = change.sourceId;
  await commit(draft => {
    if (change.kind === 'subject') {
      const source = change.sourceId ? subjectById(draft, change.sourceId) : null;
      const target = draft.subjects.find(item => item.id !== change.sourceId && nameKey(item.name) === nameKey(change.name));
      if ((target?.id ?? '') !== change.targetId) throw new Error('Danh sách môn đã thay đổi. Hãy mở lại để xác nhận.');
      if (!source) {
        if (target) throw new Error('Tên môn đã tồn tại.');
        nextId = crypto.randomUUID();
        draft.subjects.push({ id: nextId, name: change.name, createdAt: Date.now(), updatedAt: Date.now(), questions: [], topics: [] });
      } else {
        nextId = renameSubject(draft, change.sourceId, change.name);
        for (const preset of draft.preferences?.examPresets ?? []) {
          if (preset.subjectId === change.sourceId) preset.subjectId = nextId;
        }
        for (const set of draft.preferences?.examSets ?? []) {
          if (set.subjectId === change.sourceId) set.subjectId = nextId;
        }
      }
    } else {
      const subject = subjectById(draft, change.subjectId);
      const topics = topicsOf(subject);
      const target = topics.find(item => item.id !== change.sourceId && nameKey(item.name) === nameKey(change.name));
      if ((target?.id ?? '') !== change.targetId) throw new Error('Danh sách chủ đề đã thay đổi. Hãy mở lại để xác nhận.');
      if (change.sourceId) renameTopic(subject, change.sourceId, change.name);
      else {
        if (target) throw new Error('Tên chủ đề đã tồn tại.');
        subject.topics = [...topics, { id: crypto.randomUUID(), name: change.name, createdAt: Date.now() }];
        subject.updatedAt = Date.now();
      }
    }
  });
  if (change.kind === 'subject') subjectId = nextId;
  naming = null; previews.clear(); resetFilters(); render(); catalogDialog(change.kind);
}
async function deleteQuestion(id: string, skipFutureConfirmation: boolean) {
  requireBank();
  const target = subjectId;
  await commit(draft => {
    const subject = subjectById(draft, target);
    if (!subject.questions.some(q => q.id === id)) throw new Error('Câu hỏi đã bị xóa.');
    subject.topics = topicsOf(subject);
    subject.questions = subject.questions.filter(q => q.id !== id);
    subject.updatedAt = Date.now();
    if (skipFutureConfirmation) ensurePreferences(draft).confirmQuestionDelete = false;
  });
  closeDialog(); previews.clear(); render(); notify('Đã xóa câu hỏi.');
}

async function finishExam() {
  const activeId = data.active?.id;
  if (!activeId) return false;
  await commit(draft => {
    const a = draft.active;
    if (!a || a.id !== activeId) return;
    a.submittedAt = a.deadline && Date.now() >= a.deadline ? a.deadline : Date.now();
    if (!draft.history.some(old => old.id === a.id)) draft.history.push(a);
    draft.active = null;
  });
  const submitted = data.history.some(a => a.id === activeId);
  if (submitted) { reviewReturn = 'history'; reviewId = activeId; reviewIndex = 0; questionFilter = 'all'; view = 'review'; }
  else view = 'history';
  closeDialog(); render(); window.scrollTo({ top: 0 });
  return submitted;
}
function updateClock() {
  const a = data.active;
  const clock = document.querySelector('#exam-clock');
  if (!clock || !a) return;
  const remaining = a.deadline ? a.deadline - Date.now() : Date.now() - a.startedAt;
  clock.querySelector('span')!.textContent = duration(Math.max(0, remaining));
  clock.classList.toggle('warning', !!a.deadline && remaining < 300000);
  clock.classList.toggle('critical', !!a.deadline && remaining < 60000);
}
setInterval(async () => {
  updateClock();
  if (data.active?.deadline && Date.now() >= data.active.deadline && !busy) {
    busy = true;
    try { if (await finishExam()) notify('Đã hết giờ. Bài làm đã được nộp và lưu.'); }
    catch (error) { notify(`Chưa lưu được bài hết giờ. ${(error as Error).message}`, true); }
    finally { busy = false; }
  }
}, 1000);

async function navigateQuestion(index: number) {
  const a = view === 'review' ? data.history.find(a => a.id === reviewId) : data.active;
  if (!a || index < 0 || index >= a.questions.length) return;
  if (view === 'review') reviewIndex = index;
  else await activeChange(a => { a.current = index; });
  render();
  if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
}

async function handleAction(action: string, element: HTMLElement) {
  const id = element.dataset.id ?? '';
  switch (action) {
    case 'quick-issue': case 'open-issue': case 'edit-issue': {
      data = await readData();
      const notice = id ? data.notifications?.find(n => n.id === id) : undefined;
      const issue = id ? notice?.question && { ...notice.question, reason: notice.reason }
        : setupFeedback?.issues[Number(element.dataset.index)];
      if (!issue) return;
      if (notice && !notice.seen) {
        await commit(draft => {
          const current = draft.notifications?.find(n => n.id === id);
          if (current) current.seen = true;
        });
        refreshNotificationBell();
      }
      if (action === 'quick-issue') showIssue(issue, !!notice);
      else openIssueQuestion(issue, action === 'edit-issue', !!notice);
      break;
    }
    case 'notifications': data = await readData(); refreshNotificationBell(); notificationDialog(); break;
    case 'seen-notice': case 'seen-all-notices': case 'delete-notice': case 'confirm-clear-notices': {
      await commit(draft => {
        if (action === 'confirm-clear-notices') draft.notifications = [];
        else if (action === 'delete-notice') draft.notifications = draft.notifications?.filter(n => n.id !== id);
        else for (const notice of draft.notifications ?? []) {
          if (action === 'seen-all-notices' || notice.id === id) notice.seen = true;
        }
      });
      refreshNotificationBell();
      notificationDialog();
      break;
    }
    case 'clear-notices': confirmDialog('Xóa nhật ký lỗi?', 'Toàn bộ thông báo đã lưu sẽ bị xóa.', 'confirm-clear-notices', 'Xóa tất cả', '', true); break;
    case 'copy-notice': {
      const notice = data.notifications?.find(n => n.id === id);
      if (!notice) return;
      const q = notice.question;
      await navigator.clipboard.writeText([notice.operation, date(notice.time), q && `${q.subjectName} › ${q.topic} · ID ${q.questionId}`, q?.excerpt, notice.reason].filter(Boolean).join('\n'));
      notify('Đã sao chép chi tiết lỗi.');
      break;
    }
    case 'go-bank': view = 'bank'; render(); break;
    case 'choose-topics': catalogDialog('topic'); break;
    case 'toggle-catalog-filter': {
      const menu = document.querySelector<HTMLElement>('#catalog-sort-menu')!;
      menu.hidden = !menu.hidden; element.setAttribute('aria-expanded', String(!menu.hidden)); break;
    }
    case 'catalog-sort':
      catalogOrder = element.dataset.order!;
      document.querySelector<HTMLElement>('#catalog-sort-menu')!.hidden = true;
      document.querySelector('[data-action="toggle-catalog-filter"]')!.setAttribute('aria-expanded', 'false');
      document.querySelectorAll<HTMLElement>('[data-action="catalog-sort"]').forEach(item => {
        const selected = item.dataset.order === catalogOrder;
        item.setAttribute('aria-pressed', String(selected));
        item.classList.toggle('quiet', selected); item.classList.toggle('text', !selected);
      });
      renderCatalogResults(); break;
    case 'topics-all': topicDraft = new Set(topicsOf(currentSubject()!).map(t => t.name)); renderCatalogResults(); break;
    case 'topics-none': topicDraft.clear(); renderCatalogResults(); break;
    case 'apply-topics': selectedTopics = [...topicDraft]; bankPage = 0; closeDialog(); render(); break;
    case 'create-catalog': namingDialog(); break;
    case 'rename-catalog': namingDialog(id); break;
    case 'catalog-back': catalogDialog(catalogKind); break;
    case 'suggest-name': {
      const item = catalogItems().find(item => item.id === id)!;
      (document.querySelector('#catalog-name') as HTMLInputElement).value = item.name;
      renderNameSuggestions(); break;
    }
    case 'save-catalog-name': {
      requireBank();
      if (!naming) return;
      const name = field('catalog-name').trim();
      if (!name) throw new Error('Hãy nhập tên.');
      const target = catalogItems().find(item => item.id !== naming!.sourceId && nameKey(item.name) === nameKey(name));
      if (!naming.sourceId && target) throw new Error('Tên đã tồn tại. Hãy chọn mục đó trong danh sách.');
      naming.name = name; naming.targetId = target?.id ?? '';
      if (target) {
        confirmDialog('Gộp dữ liệu?', `Gộp <strong>${esc(catalogItems().find(item => item.id === naming!.sourceId)!.name)}</strong> vào <strong>${esc(target.name)}</strong>? Các câu hỏi sẽ được giữ lại. Câu có mã JSON trùng sẽ được cấp mã nguồn mới để giữ cả hai.`, 'confirm-catalog-name', 'Gộp dữ liệu');
      } else await saveCatalogName();
      break;
    }
    case 'confirm-catalog-name': await saveCatalogName(); break;
    case 'delete-catalog': {
      requireBank();
      if (catalogKind === 'subject') deleteSubjectDialog(id);
      else {
        const topic = topicsOf(currentSubject()!).find(t => t.id === id)!;
        const count = currentSubject()!.questions.filter(q => q.topic === topic.name).length;
        confirmDialog('Xóa chủ đề?', `Xóa chủ đề <strong>${esc(topic.name)}</strong> cùng <strong>${count} câu hỏi</strong> thuộc chủ đề này?`, 'confirm-delete-topic', 'Xóa chủ đề', `data-id="${esc(id)}" data-subject="${esc(subjectId)}"`, true);
      }
      break;
    }
    case 'type-delete-subject': {
      requireBank();
      if (!deletingSubject) return;
      showDialog('Xác nhận xóa môn học', `<p>Vui lòng nhập <strong class="copyable-name">${esc(deletingSubject.name)}</strong> để xác nhận xóa.</p><p class="hint">Bạn có thể chọn và sao chép tên môn ở trên.</p><label class="form-row">Tên môn học<input id="delete-subject-name" autocomplete="off" spellcheck="false"></label><div id="modal-error" role="alert"></div>`, button('close-dialog', 'Hủy') + button('confirm-delete-subject', 'Xóa môn học', 'danger-solid', 'disabled'));
      break;
    }
    case 'confirm-delete-subject': {
      requireBank();
      if (!deletingSubject || field('delete-subject-name') !== deletingSubject.name) throw new Error('Tên môn học chưa khớp.');
      const pending = deletingSubject;
      await commit(draft => {
        if (JSON.stringify(subjectById(draft, pending.id)) !== pending.signature) throw new Error('Môn học đã thay đổi. Hãy mở lại để kiểm tra số câu trước khi xóa.');
        draft.subjects = draft.subjects.filter(s => s.id !== pending.id);
        if (draft.preferences?.examPresets) draft.preferences.examPresets = draft.preferences.examPresets.filter(preset => preset.subjectId !== pending.id);
        if (draft.preferences?.examSets) draft.preferences.examSets = draft.preferences.examSets.filter(set => set.subjectId !== pending.id);
      });
      deletingSubject = null; closeDialog(); resetFilters(); render(); catalogDialog('subject'); break;
    }
    case 'confirm-delete-topic': {
      requireBank();
      await commit(draft => {
        const subject = subjectById(draft, element.dataset.subject!);
        const topics = topicsOf(subject);
        const topic = topics.find(t => t.id === id);
        if (!topic) throw new Error('Chủ đề đã bị xóa.');
        subject.topics = topics.filter(t => t.id !== id);
        subject.questions = subject.questions.filter(q => q.topic !== topic.name);
        subject.updatedAt = Date.now();
      });
      closeDialog(); previews.clear(); resetFilters(); render(); catalogDialog('topic'); break;
    }
    case 'delete-question':
      requireBank();
      if (data.preferences?.confirmQuestionDelete === false) await deleteQuestion(id, false);
      else showDialog('Xóa câu hỏi?', `<p>Bạn có chắc muốn xóa câu hỏi này?</p><label class="switch-row form-row"><span>Không hiện lại xác nhận này</span><input id="skip-delete-confirmation" type="checkbox"></label><div id="modal-error" role="alert"></div>`, button('close-dialog', 'Hủy') + button('confirm-delete-question', 'Xóa câu hỏi', 'danger-solid', `data-id="${esc(id)}"`));
      break;
    case 'confirm-delete-question': await deleteQuestion(id, !!document.querySelector<HTMLInputElement>('#skip-delete-confirmation')?.checked); break;
    case 'home': view = 'dashboard'; render(); window.scrollTo({ top: 0 }); break;
    case 'go-setup': goToSetup(); break;
    case 'preview-feedback': if (view === 'feedback') feedbackPreview(); break;
    case 'clear-feedback':
      if (feedbackDraft.title || feedbackDraft.description || feedbackDraft.steps) {
        confirmDialog('Xóa bản nháp?', 'Nội dung góp ý đã soạn sẽ bị xóa khỏi thiết bị này.', 'confirm-clear-feedback', 'Xóa bản nháp', '', true);
      }
      break;
    case 'confirm-clear-feedback':
      feedbackDraft = emptyFeedback();
      saveFeedbackDraft();
      closeDialog();
      render();
      document.getElementById('feedback-title')?.focus();
      break;
    case 'copy-feedback': {
      const body = document.querySelector<HTMLTextAreaElement>('#feedback-preview-body')!;
      try {
        await navigator.clipboard.writeText(body.value);
        document.querySelector('#modal-error')?.replaceChildren();
        notify('Đã sao chép nội dung góp ý.');
      } catch {
        body.focus();
        body.select();
        throw new Error('Nội dung đã được chọn. Nhấn Ctrl+C để sao chép.');
      }
      break;
    }
    case 'open-feedback': {
      const url = element.dataset.url!;
      if (window.__TAURI__) await invoke<void>('open_feedback', { url });
      else await window.examDesktop?.openFeedback?.(url);
      document.querySelector('#modal-error')?.replaceChildren();
      break;
    }
    case 'reload': window.location.reload(); break;
    case 'navigate':
      if (element.dataset.view === 'setup') goToSetup();
      else { view = element.dataset.view as typeof view; render(); }
      break;
    case 'go-history': view = 'history'; render(); break;
    case 'dashboard-history':
      historySubjectId = dashboardSubjectId;
      historyMode = dashboardMode;
      historyRange = dashboardRange();
      historyQuery = '';
      historyPage = 0;
      view = 'history';
      render();
      break;
    case 'clear-history-range': historyRange = null; historyPage = 0; render(); break;
    case 'topic-results-prev': case 'topic-results-next':
      if (view !== 'dashboard') break;
      topicResultPage += action === 'topic-results-next' ? 1 : -1;
      render();
      document.getElementById('topic-results-title')?.focus();
      break;
    case 'exam-sets': examSetsDialog(); break;
    case 'open-import-exam-set': importExamSetDialog(); break;
    case 'confirm-import-exam-set': {
      const subject = currentSubject();
      if (!subject) throw new Error('Chưa chọn môn học.');
      if (!pendingExamSetImports.length) throw new Error('Hãy chọn ít nhất 1 file mã đề (.json hoặc .zip) hợp lệ trước.');
      const alsoBank = !!document.querySelector<HTMLInputElement>('#exam-set-also-bank')?.checked;
      const entries = pendingExamSetImports.map((entry, idx) => {
        if (pendingExamSetImports.length === 1 && idx === 0) {
          const customName = field('exam-set-name').trim() || entry.name;
          const customDuration = Math.max(0, Math.min(600, Math.round(Number(field('exam-set-duration')) || 0)));
          return { ...entry, name: customName, duration: customDuration };
        }
        return entry;
      });
      let bankAdded = 0;
      let bankSkipped = 0;
      let totalQuestions = 0;
      await commit(draft => {
        const sub = subjectById(draft, subject.id);
        const prefs = ensurePreferences(draft);
        const sets = prefs.examSets ??= [];
        const now = Date.now();
        const usedIds = new Set(sub.questions.map(q => q.id));
        for (let sIdx = entries.length - 1; sIdx >= 0; sIdx--) {
          const entry = entries[sIdx];
          const incoming = structuredClone(entry.questions);
          totalQuestions += incoming.length;
          if (alsoBank) {
            const dupIndices = new Set(findImportDuplicates(incoming, sub.questions).map(d => d.index));
            for (let i = 0; i < incoming.length; i++) {
              if (dupIndices.has(i)) { bankSkipped++; continue; }
              const clone = structuredClone(incoming[i]);
              while (usedIds.has(clone.id)) clone.id = crypto.randomUUID();
              usedIds.add(clone.id);
              sub.questions.push(clone);
              bankAdded++;
            }
          }
          sets.unshift({
            id: crypto.randomUUID(),
            subjectId: subject.id,
            name: entry.name.slice(0, 100),
            duration: entry.duration,
            questions: incoming,
            createdAt: now + sIdx,
            ...(alsoBank ? { mergedToBankAt: now } : {}),
          });
        }
        if (bankAdded) sub.updatedAt = now;
      });
      pendingExamSetImports = [];
      render();
      examSetsDialog();
      const setLabel = entries.length === 1 ? `mã đề “${entries[0].name}”` : `${entries.length} mã đề (${totalQuestions} câu)`;
      notify(alsoBank
        ? `Đã lưu ${setLabel} và bổ sung ${bankAdded} câu mới vào Ngân hàng${bankSkipped ? ` (bỏ qua ${bankSkipped} câu trùng)` : ''}.`
        : `Đã lưu độc lập ${setLabel}.`);
      break;
    }
    case 'start-exam-set': {
      const subject = currentSubject();
      const set = data.preferences?.examSets?.find(s => s.id === id && s.subjectId === subjectId);
      if (!subject || !set) throw new Error('Mã đề không còn tồn tại.');
      const mode: Attempt['mode'] = element.dataset.mode === 'exam' ? 'exam' : 'practice';
      const setSettings: ExamSettings = {
        count: set.questions.length,
        duration: mode === 'exam' ? set.duration : 0,
        mode,
        shuffleQuestions: false,
        shuffleOptions: true,
        advanced: false,
        rules: [{ topic: '*', difficulty: '*', count: set.questions.length }],
      };
      const attempt = createAttempt(subject.id, `${subject.name} · ${set.name}`, set.questions, setSettings);
      await commit(draft => {
        if (draft.active) throw new Error('Bạn có bài đang làm. Hãy hoàn thành hoặc bỏ bài đó trước khi mở mã đề mới.');
        draft.active = attempt;
      });
      closeDialog();
      openActiveAttempt();
      break;
    }
    case 'merge-exam-set-to-bank': {
      const subject = currentSubject();
      const set = data.preferences?.examSets?.find(s => s.id === id && s.subjectId === subjectId);
      if (!subject || !set) throw new Error('Mã đề không còn tồn tại.');
      let added = 0;
      let skipped = 0;
      await commit(draft => {
        const sub = subjectById(draft, subject.id);
        const targetSet = draft.preferences?.examSets?.find(s => s.id === id);
        if (!targetSet) return;
        const dupIndices = new Set(findImportDuplicates(targetSet.questions, sub.questions).map(d => d.index));
        const used = new Set(sub.questions.map(q => q.id));
        for (let i = 0; i < targetSet.questions.length; i++) {
          if (dupIndices.has(i)) { skipped++; continue; }
          const clone = structuredClone(targetSet.questions[i]);
          while (used.has(clone.id)) clone.id = crypto.randomUUID();
          used.add(clone.id);
          sub.questions.push(clone);
          added++;
        }
        const now = Date.now();
        if (added) sub.updatedAt = now;
        targetSet.mergedToBankAt = now;
      });
      render();
      examSetsDialog();
      notify(added
        ? `Đã bổ sung ${added} câu mới từ “${set.name}” vào Ngân hàng${skipped ? ` (bỏ qua ${skipped} câu trùng)` : ''}.`
        : `Toàn bộ ${skipped} câu của “${set.name}” đã có trong Ngân hàng.`);
      break;
    }
    case 'delete-exam-set': {
      const set = data.preferences?.examSets?.find(s => s.id === id && s.subjectId === subjectId);
      if (set) confirmDialog('Xóa mã đề?', `Xóa mã đề “${esc(set.name)}”? (Các câu hỏi trong Ngân hàng câu hỏi sẽ không bị ảnh hưởng.)`, 'confirm-delete-exam-set', 'Xóa mã đề', `data-id="${esc(id)}"`, true);
      break;
    }
    case 'confirm-delete-exam-set':
      await commit(draft => {
        const prefs = ensurePreferences(draft);
        prefs.examSets = (prefs.examSets ?? []).filter(set => set.id !== id || set.subjectId !== subjectId);
      });
      render();
      examSetsDialog();
      notify('Đã xóa mã đề.');
      break;
    case 'exam-presets': examPresetsDialog(); break;
    case 'edit-exam-preset': {
      const preset = data.preferences?.examPresets?.find(item => item.id === id && item.subjectId === subjectId);
      if (id && !preset) throw new Error('Mẫu đề này không còn tồn tại.');
      editExamPresetDialog(preset);
      break;
    }
    case 'save-exam-preset': {
      const name = field('exam-preset-name').trim();
      const topic = currentStudyTopic();
      const snapshot = structuredClone(settings);
      const targetId = subjectId;
      if (!name || name.length > 80) throw new Error('Nhập tên mẫu từ 1 đến 80 ký tự.');
      if (!validExamSettings(snapshot)) throw new Error('Kiểm tra lại số câu, thời gian và cách phân bố trước khi lưu.');
      await commit(draft => {
        subjectById(draft, targetId);
        const presets = ensurePreferences(draft).examPresets ??= [];
        if (presets.some(item => item.subjectId === targetId && item.id !== id && nameKey(item.name) === nameKey(name))) throw new Error('Môn này đã có mẫu cùng tên.');
        const index = presets.findIndex(item => item.id === id && item.subjectId === targetId);
        if (id && index < 0) throw new Error('Mẫu đề này không còn tồn tại.');
        const preset = { id: id || crypto.randomUUID(), subjectId: targetId, name, settings: snapshot, ...(topic === null ? {} : { topic }) };
        if (index < 0) presets.push(preset);
        else presets[index] = preset;
      });
      examPresetsDialog();
      notify('Đã lưu mẫu đề.');
      break;
    }
    case 'apply-exam-preset': {
      data = await readData();
      const preset = data.preferences?.examPresets?.find(item => item.id === id && item.subjectId === subjectId);
      if (!preset || !currentSubject()) throw new Error('Mẫu hoặc môn học này không còn tồn tại.');
      settings = structuredClone(preset.settings);
      studyTopic = preset.topic === undefined ? null : { subjectId, name: preset.topic };
      setupFeedback = null;
      closeDialog();
      render();
      notify(`Đã dùng mẫu “${preset.name}”.`);
      break;
    }
    case 'delete-exam-preset': {
      const preset = data.preferences?.examPresets?.find(item => item.id === id && item.subjectId === subjectId);
      if (preset) confirmDialog('Xóa mẫu đề?', `Xóa mẫu “${esc(preset.name)}” của môn này?`, 'confirm-delete-exam-preset', 'Xóa mẫu', `data-id="${esc(id)}"`, true);
      break;
    }
    case 'confirm-delete-exam-preset':
      await commit(draft => {
        const prefs = ensurePreferences(draft);
        prefs.examPresets = (prefs.examPresets ?? []).filter(preset => preset.id !== id || preset.subjectId !== subjectId);
      });
      examPresetsDialog();
      break;
    case 'study-topic': {
      data = await readData();
      const subject = data.subjects.find(item => item.id === id);
      const topic = element.dataset.topic;
      if (!subject || topic === undefined) throw new Error('Môn học này không còn trong Ngân hàng.');
      const available = subject.questions.filter(question => question.topic === topic).length;
      if (!available) {
        render();
        throw new Error('Chủ đề này không còn câu hỏi trong Ngân hàng.');
      }
      subjectId = subject.id;
      setupSubjectBeforeJump = null;
      setupFeedback = null;
      studyTopic = { subjectId, name: topic };
      settings.advanced = false;
      settings.rules = [{ topic: '*', difficulty: '*', count: Math.min(10, subject.questions.length) }];
      settings.count = Math.min(10, available);
      settings.mode = 'practice';
      settings.duration = rememberDuration ? data.preferences?.practiceDuration ?? 45 : 45;
      resetFilters();
      goToSetup();
      document.getElementById('main')?.focus();
      break;
    }
    case 'clear-study-topic': {
      studyTopic = null;
      setupFeedback = null;
      settings.count = Math.min(settings.count, currentSubject()?.questions.length ?? 0);
      render();
      break;
    }
    case 'dashboard-dates': {
      dashboardFrom = field('dashboard-from');
      dashboardTo = field('dashboard-to');
      const range = dateRange('custom', dashboardFrom, dashboardTo);
      if (!range || !Number.isFinite(range.start) || !Number.isFinite(range.end) || range.start >= range.end) {
        document.querySelector('#dashboard-date-error')!.textContent = 'Chọn hai ngày hợp lệ. Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.';
        break;
      }
      dashboardCustomRange = range;
      topicResultPage = 0;
      render();
      break;
    }
    case 'choose-subject': catalogDialog('subject'); break;
    case 'pick-subject': if (view === 'history') { historySubjectId = id; historyPage = 0; closeDialog(); render(); } else { closeDialog(); await handleAction('subject', element); } break;
    case 'preset-duration': settings.duration = Number(element.dataset.minutes); await saveDuration(); render(); break;
    case 'add-question': requireBank(); questionEditor(); break;
    case 'edit-question': requireBank(); questionEditor(id); break;
    case 'add-group': requireBank(); groupEditor(); break;
    case 'edit-group': requireBank(); groupEditor(id); break;
    case 'group-add-sub': {
      const list = document.querySelector<HTMLElement>('#group-sub-list');
      if (!list) break;
      const count = list.querySelectorAll('.group-sub-card').length;
      if (count >= 15) throw new Error('Mỗi nhóm hỗ trợ tối đa 15 câu hỏi con.');
      list.insertAdjacentHTML('beforeend', renderGroupSubCard(count));
      list.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      break;
    }
    case 'group-remove-sub': {
      const list = document.querySelector<HTMLElement>('#group-sub-list');
      const card = element.closest('.group-sub-card');
      if (!list || !card) break;
      if (list.querySelectorAll('.group-sub-card').length <= 1) throw new Error('Nhóm cần giữ lại ít nhất 1 câu hỏi con.');
      card.remove();
      reindexGroupSubCards();
      break;
    }
    case 'save-group': {
      requireBank();
      if (!editingGroup) return;
      const { subjectId: target, groupId: existingGid } = editingGroup;
      const built = collectGroupEditorQuestions();
      await commit(draft => {
        const subject = subjectById(draft, target);
        if (existingGid) {
          const oldById = new Map(subject.questions.filter(q => q.group?.id === existingGid).map(q => [q.id, q]));
          const firstIdx = subject.questions.findIndex(q => q.group?.id === existingGid);
          const preserved = built.map(q => {
            const old = oldById.get(q.id);
            return old?.storageKey ? { ...q, storageKey: old.storageKey } : q;
          });
          subject.questions = subject.questions.filter(q => q.group?.id !== existingGid);
          if (firstIdx >= 0) subject.questions.splice(firstIdx, 0, ...preserved);
          else subject.questions.push(...preserved);
        } else {
          subject.questions.push(...built);
        }
        subject.updatedAt = Date.now();
      });
      editingGroup = null; previews.clear(); closeDialog(); render();
      notify(existingGid ? `Đã cập nhật nhóm (${built.length} câu).` : `Đã thêm nhóm câu hỏi (${built.length} câu).`);
      break;
    }
    case 'delete-group': {
      requireBank();
      const subject = currentSubject();
      const count = subject?.questions.filter(q => q.group?.id === id).length ?? 0;
      if (!count) throw new Error('Không tìm thấy nhóm câu hỏi.');
      confirmDialog('Xóa cả nhóm câu hỏi?', `Toàn bộ <strong>${count} câu hỏi con</strong> thuộc nhóm này sẽ bị xóa khỏi ngân hàng. Thao tác không thể hoàn tác.`, 'confirm-delete-group', `Xóa ${count} câu`, `data-id="${esc(id)}"`, true);
      break;
    }
    case 'confirm-delete-group': {
      requireBank();
      await commit(draft => {
        const subject = subjectById(draft, subjectId);
        const before = subject.questions.length;
        subject.questions = subject.questions.filter(q => q.group?.id !== id);
        if (subject.questions.length === before) throw new Error('Nhóm câu hỏi đã bị xóa trước đó.');
        subject.updatedAt = Date.now();
      });
      previews.clear(); closeDialog(); render();
      notify('Đã xóa nhóm câu hỏi.');
      break;
    }
    case 'add-system-font': {
      const raw = field('custom-font-name');
      const name = sanitizeFontName(raw);
      if (!name) throw new Error('Nhập tên phông chữ hợp lệ (ví dụ: Be Vietnam Pro, Calibri).');
      const exists = allFontOptions(data.preferences?.customFonts).some(f => f.family.toLowerCase() === name.toLowerCase());
      if (exists) throw new Error(`Phông chữ “${name}” đã có trong danh sách.`);
      const item: CustomFont = { id: crypto.randomUUID(), name, family: name, source: 'system' };
      await commit(draft => {
        const prefs = ensurePreferences(draft);
        prefs.customFonts = [...(prefs.customFonts ?? []), item];
        prefs.fontFamily = item.family;
      });
      setPreference('font-family', item.family);
      applyTheme();
    applyUiScale();
      preferencesDialog();
      notify(`Đã thêm và đặt “${name}” làm mặc định.`);
      break;
    }
    case 'upload-custom-font': {
      const file = await pickFile('.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2');
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) throw new Error('File phông chữ tối đa 5 MB.');
      const baseName = sanitizeFontName(file.name.replace(/\.[^.]+$/, ''));
      if (!baseName) throw new Error('Tên file phông chữ không hợp lệ.');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Không đọc được file phông chữ.'));
        reader.readAsDataURL(file);
      });
      const item: CustomFont = { id: crypto.randomUUID(), name: baseName, family: baseName, source: 'file', dataUrl };
      await registerCustomFonts([item]);
      await commit(draft => {
        const prefs = ensurePreferences(draft);
        const list = (prefs.customFonts ?? []).filter(f => f.family.toLowerCase() !== item.family.toLowerCase());
        prefs.customFonts = [...list, item];
        prefs.fontFamily = item.family;
      });
      setPreference('font-family', item.family);
      applyTheme();
    applyUiScale();
      preferencesDialog();
      notify(`Đã tải và đặt “${baseName}” làm mặc định.`);
      break;
    }
    case 'use-custom-font': {
      const family = element.dataset.family;
      if (!family) break;
      await commit(draft => { ensurePreferences(draft).fontFamily = family; });
      setPreference('font-family', family);
      applyTheme();
    applyUiScale();
      preferencesDialog();
      notify(`Đã đặt “${family}” làm phông chữ mặc định.`);
      break;
    }
    case 'remove-custom-font': {
      const targetId = element.dataset.id;
      if (!targetId) break;
      await commit(draft => {
        const prefs = ensurePreferences(draft);
        const removed = (prefs.customFonts ?? []).find(f => f.id === targetId);
        prefs.customFonts = (prefs.customFonts ?? []).filter(f => f.id !== targetId);
        if (removed && prefs.fontFamily?.toLowerCase() === removed.family.toLowerCase()) {
          prefs.fontFamily = DEFAULT_FONT_FAMILY;
        }
      });
      setPreference('font-family', data.preferences?.fontFamily ?? DEFAULT_FONT_FAMILY);
      applyTheme();
    applyUiScale();
      preferencesDialog();
      notify('Đã xóa phông chữ tùy chỉnh.');
      break;
    }
    case 'preview-question': {
      document.querySelector('#modal-error')!.textContent = '';
      const preview = document.querySelector<HTMLElement>('#editor-preview')!;
      preview.hidden = true;
      const question = instantiate(editorQuestion());
      preview.innerHTML = `<h3>Xem trước</h3>${questionBody(question, false)}${answerPreview(question)}`;
      preview.hidden = false;
      preview.scrollIntoView({ block: 'nearest' });
      break;
    }
    case 'save-question': {
      requireBank();
      if (!editingQuestion) return;
      const { original, subjectId: target } = editingQuestion;
      const question = editorQuestion();
      await commit(draft => {
        const subject = subjectById(draft, target);
        if (original) {
          const index = subject.questions.findIndex(q => original.storageKey ? q.storageKey === original.storageKey : q.id === original.id);
          if (index < 0) throw new Error('Câu hỏi đã bị xóa.');
          if (JSON.stringify(subject.questions[index]) !== JSON.stringify(original)) throw new Error('Câu hỏi đã thay đổi ở cửa sổ khác. Hãy mở lại để sửa.');
          if (original.storageKey) question.storageKey = original.storageKey;
          subject.questions[index] = question;
        } else subject.questions.push(question);
        subject.updatedAt = Date.now();
      });
      editingQuestion = null; previews.clear(); closeDialog();
      if (original) render();
      else openIssueQuestion({
        subjectId: target, subjectName: currentSubject()!.name, questionId: question.id,
        topic: question.topic, excerpt: excerpt(question.question), reason: '',
      }, false);
      notify('Đã lưu câu hỏi.'); break;
    }
    case 'import': requireBank(); importDialog(); break;
    case 'import-file': requireBank(); importDialog(); await pickAndLoadImportFiles(); break;
    case 'choose-json': await pickAndLoadImportFiles(); break;
    case 'remove-import-file': {
      const idx = Number(element.dataset.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < pendingImportFiles.length) {
        pendingImportFiles.splice(idx, 1);
        renderImportFileList();
        invalidateImport();
      }
      break;
    }
    case 'clear-import-files': {
      pendingImportFiles = [];
      renderImportFileList();
      invalidateImport();
      break;
    }
    case 'sample': sample(); break;
    case 'close-dialog': closeDialog(); break;
    case 'preferences': await refreshNativeSettings(); preferencesDialog(); break;
    case 'choose-data-directory': {
      pendingDataDirectory = await invoke<string | null>('choose_data_directory');
      if (pendingDataDirectory) {
        confirmDialog('Đổi thư mục dữ liệu?', `Sao chép dữ liệu hiện tại sang <strong>${esc(pendingDataDirectory)}</strong> và dùng thư mục đó từ bây giờ. Bản ở thư mục cũ vẫn được giữ.`, 'apply-data-directory', 'Sao chép và đổi');
      }
      break;
    }
    case 'apply-data-directory':
      if (!pendingDataDirectory) break;
      await invoke('set_data_directory', { path: pendingDataDirectory });
      pendingDataDirectory = null;
      await refreshNativeSettings();
      preferencesDialog();
      notify('Đã đổi thư mục dữ liệu.');
      break;
    case 'check-update': await checkUpdate(true); break;
    case 'confirm-update':
      if (data.active) throw new Error('Hãy nộp bài đang làm trước khi cài bản cập nhật.');
      if (!availableUpdate && nativeSettings?.availableVersion) await checkUpdate(true);
      if (!availableUpdate) break;
      confirmDialog(
        `Cài Exam Studio v${esc(availableUpdate.version)}?`,
        `Ứng dụng sẽ đóng để cài bản cập nhật.${availableUpdate.notes ? `<br><br>${esc(availableUpdate.notes).replace(/\r?\n/g, '<br>')}` : ''}`,
        'install-update', 'Tải và cài',
      );
      break;
    case 'install-update':
      if (!availableUpdate) break;
      element.textContent = 'Đang tải và xác minh…';
      try { await invoke('install_update', { version: availableUpdate.version }); }
      finally { element.textContent = 'Tải và cài'; }
      break;
    case 'validate-json': await validateImport(); break;
    case 'confirm-import': {
      requireBank();
      const review = duplicateReview;
      if (!staged || !review) throw new Error('Hãy kiểm tra JSON trước khi nạp.');
      if (review.matches.some(match => !duplicateChoice(match))) throw new Error('Hãy duyệt từng câu gần giống.');
      const questions = selectedImportQuestions();
      if (!questions.length) throw new Error('Hãy chọn ít nhất một câu để lưu.');
      const { targetId, signature } = review;
      if (review.replacing) {
        const subject = subjectById(await readData(), targetId);
        if (JSON.stringify(subject) !== signature) throw new Error('Ngân hàng câu hỏi đã thay đổi ở cửa sổ khác. Hãy kiểm tra JSON và rà trùng lại.');
        replacingBank = { targetId, signature, questions: structuredClone(questions) };
        document.querySelector('#import-confirmation')!.innerHTML = `<p>Bạn có chắc chắn muốn ghi đè ngân hàng câu hỏi của môn <strong>“${esc(subject.name)}”</strong> không?</p><p>Toàn bộ <strong>${subject.questions.length} câu hỏi hiện có</strong> và <strong>${topicsOf(subject).length} chủ đề hiện có</strong>, kể cả chủ đề rỗng, sẽ được thay bằng <strong>${questions.length} câu hỏi ${[...review.choices.values()].includes('preserve') ? 'trong kết quả' : 'mới'}</strong> và <strong>${new Set(questions.map(q => q.topic)).size} chủ đề mới</strong>. Thao tác này không thể hoàn tác. Nếu muốn giữ lại ngân hàng cũ, hãy xuất bản sao lưu trước khi tiếp tục.</p><p class="hint">Các môn học khác, lịch sử làm bài và bài đang làm được giữ nguyên.</p>`;
        showImportConfirmation(true);
      } else await saveImportedQuestions(targetId, questions, false, signature);
      break;
    }
    case 'duplicates-previous': case 'duplicates-next':
      if (duplicateReview) {
        duplicateReview.page += action === 'duplicates-next' ? 1 : -1;
        importSummary();
        document.querySelector<HTMLElement>('.duplicate-entry summary')?.focus();
      }
      break;
    case 'cancel-replace-import': {
      replacingBank = null;
      data = await readData();
      const current = data.subjects.find(subject => subject.id === duplicateReview?.targetId);
      if (!current) invalidateImport();
      else if (JSON.stringify(current) !== duplicateReview?.signature) {
        duplicateReview = null;
        importSummary();
      }
      showImportConfirmation(false);
      break;
    }
    case 'confirm-replace-import': {
      requireBank();
      if (!replacingBank || document.querySelector<HTMLElement>('#import-confirmation')?.hidden !== false) throw new Error('Hãy kiểm tra JSON và xác nhận lại trước khi ghi đè.');
      const { targetId, questions, signature } = replacingBank;
      await saveImportedQuestions(targetId, questions, true, signature);
      break;
    }
    case 'subject': subjectId = id; touchRecentSubject(id); studyTopic = null; setupFeedback = null; settings.count = Math.min(settings.count, currentSubject()!.questions.length); settings.rules = [{ topic: '*', difficulty: '*', count: Math.min(10, currentSubject()!.questions.length) }]; resetFilters(); render(); break;
    case 'allocation': {
      const next = element.dataset.value === 'advanced';
      if (next !== settings.advanced) {
        allocationSlide = next ? 'right' : 'left';
        settings.advanced = next;
        render();
        allocationSlide = null;
      }
      break;
    }
    case 'preset-count': settings.count = Number(element.dataset.count); render(); break;
    case 'add-rule': if (settings.rules.length < 30) settings.rules.push({ topic: '*', difficulty: '*', count: 1 }); render(); break;
    case 'remove-rule': if (settings.rules.length > 1) settings.rules.splice(Number(element.dataset.index), 1); render(); break;
    case 'preview-paper': case 'start': {
      const subject = currentSubject();
      if (!subject) return;
      const topic = currentStudyTopic();
      const pool = setupPool(subject);
      let attempt: Attempt;
      setupFeedback = null;
      try { attempt = createAttempt(subject.id, subject.name, pool, topic === null ? settings : { ...settings, advanced: false }); }
      catch (error) {
        const issues = error instanceof QuestionGenerationError ? error.failures.map(({ question, reason }) => ({
          subjectId: subject.id, subjectName: subject.name, questionId: question.id, storageKey: question.storageKey,
          topic: question.topic, excerpt: excerpt(question.question), reason,
        })) : [];
        setupFeedback = { subjectId: subject.id, message: (error as Error).message, issues };
        await logIssues(action === 'preview-paper' ? 'Xem trước đề giấy' : 'Tạo đề', issues.length ? issues.map(({ reason, ...question }) => ({ reason, question })) : [{ reason: `${subject.name} · ${setupFeedback.message}` }]);
        render();
        document.querySelector<HTMLElement>('#setup-error-title')?.focus();
        break;
      }
      if (action === 'preview-paper') { paperPreview(attempt); break; }
      await commit(draft => {
        if (draft.active) throw new Error('Bạn có bài đang làm. Hãy hoàn thành hoặc bỏ bài đó trước khi tạo đề mới.');
        const latest = draft.subjects.find(s => s.id === subject.id);
        if (!latest || latest.updatedAt !== subject.updatedAt) throw new Error('Ngân hàng câu hỏi đã thay đổi ở tab khác. Hãy thử lại.');
        draft.active = attempt;
      });
      openActiveAttempt(); break;
    }
    case 'resume': data = await readData(); if (!data.active) throw new Error('Bài làm đã được nộp hoặc thay đổi.'); view = 'exam'; questionFilter = 'all'; render(); break;
    case 'answer': {
      if (view !== 'exam' || !data.active) return;
      const current = data.active.current;
      const answer = Number(element.dataset.index);
      await activeChange(a => { if (a.mode === 'practice' && a.answers[current] !== null) return; a.answers[current] = answer; });
      render(); break;
    }
    case 'toggle-passage': {
      passageCollapsed = !passageCollapsed;
      const split = root.querySelector<HTMLElement>('.exam-split-card');
      const pane = split?.querySelector<HTMLElement>('.passage-pane');
      const toggleBtn = split?.querySelector<HTMLButtonElement>('.passage-toggle-btn');
      if (split && pane) {
        split.classList.toggle('is-collapsed', passageCollapsed);
        pane.setAttribute('aria-hidden', String(passageCollapsed));
        if (toggleBtn) {
          toggleBtn.setAttribute('aria-expanded', String(!passageCollapsed));
          toggleBtn.setAttribute('aria-label', passageCollapsed ? 'Hiện đề bài chung' : 'Thu gọn đề bài chung');
          toggleBtn.title = passageCollapsed ? 'Hiện đề bài chung' : 'Thu gọn đề bài chung';
        }
      } else {
        render();
      }
      break;
    }
    case 'toggle-palette': {
      paletteCollapsed = !paletteCollapsed;
      const drawer = root.querySelector<HTMLElement>('.palette-drawer');
      const workspace = root.querySelector<HTMLElement>('.exam-workspace');
      const btn = root.querySelector<HTMLButtonElement>('.exam-edge-right');
      if (drawer && workspace && btn) {
        drawer.classList.toggle('is-collapsed', paletteCollapsed);
        drawer.setAttribute('aria-hidden', String(paletteCollapsed));
        workspace.classList.toggle('palette-open', !paletteCollapsed);
        btn.classList.toggle('is-open', !paletteCollapsed);
        btn.setAttribute('aria-expanded', String(!paletteCollapsed));
        btn.setAttribute('aria-label', paletteCollapsed ? 'Hiện tiến độ làm bài' : 'Thu gọn tiến độ làm bài');
        btn.title = paletteCollapsed ? 'Hiện tiến độ làm bài' : 'Thu gọn tiến độ làm bài';
      } else {
        render();
      }
      break;
    }
    case 'flag': { const current = data.active?.current; if (current !== undefined) await activeChange(a => { a.flags[current] = !a.flags[current]; }); render(); break; }
    case 'open-dup-compare': {
      const subject = currentSubject();
      if (!subject) throw new Error('Chưa chọn môn học.');
      const pairs = findBankDuplicates(subject.questions);
      if (!pairs.length) { notify('Ngân hàng môn này không có câu hỏi trùng lặp nào!'); break; }
      dupCompare = { subjectId: subject.id, pairs, index: 0, confirmSide: null };
      showDupCompareDialog();
      break;
    }
    case 'check-question-duplicate': {
      const attempt = view === 'review' ? data.history.find(a => a.id === reviewId) : data.active;
      if (!attempt) break;
      const idx = view === 'review' ? reviewIndex : attempt.current;
      const currentQ = attempt.questions[idx];
      const subject = data.subjects.find(s => s.id === attempt.subjectId);
      if (!currentQ || !subject) throw new Error('Không tìm thấy môn học gốc trong ngân hàng.');
      const bankSelf = subject.questions.find(q => q.id === currentQ.id) ?? currentQ;
      const pairs = findDuplicatesForQuestion(bankSelf, subject.questions);
      if (!pairs.length) {
        notify('Không tìm thấy câu trùng lặp nào khác với câu này trong ngân hàng.');
        break;
      }
      dupCompare = { subjectId: subject.id, pairs, index: 0, confirmSide: null };
      showDupCompareDialog();
      break;
    }
    case 'dup-toggle-highlight': {
      dupHighlightOn = !dupHighlightOn;
      const shell = document.querySelector<HTMLElement>('.dup-ws-shell');
      const legend = shell?.querySelector<HTMLElement>('.dup-hl-legend');
      shell?.classList.toggle('dup-hl-on', dupHighlightOn);
      legend?.setAttribute('aria-hidden', String(!dupHighlightOn));
      element.classList.toggle('active', dupHighlightOn);
      element.setAttribute('aria-pressed', String(dupHighlightOn));
      break;
    }
    case 'dup-prev': if (dupCompare && dupCompare.index > 0) { dupCompare.index--; dupCompare.confirmSide = null; showDupCompareDialog(); } break;
    case 'dup-next': if (dupCompare && dupCompare.index < dupCompare.pairs.length - 1) { dupCompare.index++; dupCompare.confirmSide = null; showDupCompareDialog(); } break;
    case 'dup-skip': {
      if (!dupCompare) break;
      dupCompare.pairs.splice(dupCompare.index, 1);
      dupCompare.confirmSide = null;
      showDupCompareDialog();
      break;
    }
    case 'dup-ask-delete': {
      if (!dupCompare) break;
      dupCompare.confirmSide = element.dataset.side === 'left' ? 'left' : 'right';
      showDupCompareDialog();
      break;
    }
    case 'dup-cancel-delete': {
      if (!dupCompare) break;
      dupCompare.confirmSide = null;
      showDupCompareDialog();
      break;
    }
    case 'dup-confirm-delete': {
      if (!dupCompare || !dupCompare.confirmSide) break;
      const pair = dupCompare.pairs[dupCompare.index];
      const deleteId = dupCompare.confirmSide === 'left' ? pair.left.id : pair.right.id;
      const targetSubjectId = dupCompare.subjectId;
      await commit(draft => {
        const sub = draft.subjects.find(s => s.id === targetSubjectId);
        if (!sub) return;
        sub.questions = sub.questions.filter(q => q.id !== deleteId);
        sub.updatedAt = Date.now();
      });
      dupCompare.pairs = dupCompare.pairs.filter(p => p.left.id !== deleteId && p.right.id !== deleteId);
      dupCompare.confirmSide = null;
      render();
      if (dupCompare.pairs.length) {
        showDupCompareDialog();
        notify('Đã xóa câu trùng khỏi ngân hàng.');
      } else {
        dupCompare = null;
        closeDialog();
        notify('Đã xóa câu trùng — không còn cặp trùng lặp nào.');
      }
      break;
    }
    case 'dup-fullscreen': {
      const dialog = document.querySelector<HTMLElement>('dialog.modal.dup-compare-dialog');
      const isFull = !!dialog?.classList.toggle('is-fullscreen');
      const btn = document.querySelector<HTMLButtonElement>('#dup-fullscreen-btn');
      if (btn) {
        btn.title = isFull ? 'Thu nhỏ cửa sổ' : 'Toàn màn hình';
        btn.setAttribute('aria-label', btn.title);
        btn.innerHTML = isFull
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>';
      }
      break;
    }
    case 'jump': await navigateQuestion(Number(element.dataset.index)); break;
    case 'previous': case 'next': await navigateQuestion((view === 'review' ? reviewIndex : data.active?.current ?? 0) + (action === 'next' ? 1 : -1)); break;
    case 'palette-filter': questionFilter = element.dataset.value!; render(); break;
    case 'leave-exam':
      if (view === 'review') { view = reviewReturn; render(); }
      else showDialog('Tạm rời bài làm?', '<p>Câu trả lời đã được lưu. Đồng hồ của bài có giới hạn thời gian sẽ tiếp tục chạy khi bạn rời màn hình.</p>',
        button('discard-attempt', 'Bỏ bài', 'text danger') + button('close-dialog', 'Làm tiếp') + button('save-leave', 'Lưu và thoát', 'primary'));
      break;
    case 'discard-attempt':
      if (data.active) confirmDialog('Bỏ bài đang làm?', 'Câu trả lời của bài này sẽ bị xóa. Bài bị bỏ sẽ không xuất hiện trong Lịch sử và Dashboard.',
        'confirm-discard-attempt', 'Bỏ bài', `data-id="${esc(data.active.id)}"`, true);
      break;
    case 'confirm-discard-attempt': {
      let discarded = false;
      await commit(draft => {
        discarded = draft.active?.id === id;
        if (discarded) draft.active = null;
      });
      closeDialog();
      view = 'setup';
      render();
      notify(discarded ? 'Đã bỏ bài đang làm.' : 'Bài làm đã thay đổi. Hãy kiểm tra Lịch sử hoặc bài đang mở.', !discarded);
      break;
    }
    case 'save-leave': closeDialog(); view = 'setup'; render(); break;
    case 'submit': if (data.active) { const s = stats(data.active); confirmDialog('Nộp bài làm?', `Bạn đã trả lời <strong>${s.answered}/${data.active.questions.length}</strong> câu. Còn <strong>${s.blank} câu chưa trả lời</strong> và <strong>${data.active.flags.filter(Boolean).length} câu đánh dấu</strong>.`, 'confirm-submit', 'Nộp bài'); } break;
    case 'confirm-submit': if (await finishExam()) notify('Đã nộp bài và lưu kết quả.'); break;
    case 'review': reviewReturn = view === 'dashboard' ? 'dashboard' : 'history'; reviewId = id; reviewIndex = 0; questionFilter = 'all'; view = 'review'; render(); window.scrollTo({ top: 0 }); break;
    case 'retry-attempt': {
      data = await readData();
      if (data.active) throw new Error('Hãy hoàn thành hoặc bỏ bài đang làm trước khi luyện lại.');
      const source = data.history.find(item => item.id === id);
      if (!source) throw new Error('Không tìm thấy lượt làm trong Lịch sử.');
      retryDialog(source);
      break;
    }
    case 'start-retry': {
      const includeBlank = document.querySelector<HTMLInputElement>('#retry-blanks')?.checked ?? false;
      await commit(draft => {
        if (draft.active) throw new Error('Hãy hoàn thành hoặc bỏ bài đang làm trước khi luyện lại.');
        const source = draft.history.find(item => item.id === id);
        if (!source) throw new Error('Không tìm thấy lượt làm trong Lịch sử.');
        draft.active = retryMissedQuestions(source, includeBlank);
      });
      openActiveAttempt();
      break;
    }
    case 'delete-attempt': confirmDialog('Xóa lượt làm?', 'Lượt làm này sẽ được xóa khỏi lịch sử.', 'confirm-delete-attempt', 'Xóa lượt làm', `data-id="${esc(id)}"`, true); break;
    case 'confirm-delete-attempt': await commit(d => { d.history = d.history.filter(a => a.id !== id); }); closeDialog(); render(); notify('Đã xóa lượt làm.'); break;
    case 'clear-history': confirmDialog('Xóa toàn bộ lịch sử?', `${data.history.length} lượt làm sẽ bị xóa. Bạn có thể xuất bản sao lưu trong Cài đặt trước khi thực hiện.`, 'confirm-clear-history', 'Xóa lịch sử', '', true); break;
    case 'confirm-clear-history': await commit(d => { d.history = []; }); closeDialog(); render(); break;
    case 'export-subject': {
      const subject = currentSubject()!;
      const bundle = await buildSubjectZipBundle(subject);
      downloadBlob(bundle.fileName, new Blob([new Uint8Array(bundle.zipBytes)], { type: 'application/zip' }));
      notify(`Đã xuất gói ZIP “${bundle.fileName}” (${bundle.questionCount} câu, ${bundle.topicCount} chủ đề${bundle.imageCount ? `, ${bundle.imageCount} ảnh` : ''}).`);
      break;
    }
    case 'backup': data = await readData(); download(`exam-studio-backup-${new Date().toISOString().slice(0, 10)}.json`, data); notify('Đã tạo file sao lưu để tải xuống.'); break;
    case 'restore': {
      const file = await pickFile('.json,application/json');
      if (!file) return;
      if (file.size > 100 * 1024 * 1024) throw new Error('Bản sao lưu vượt quá 100 MB.');
      const restored = validateBackup(JSON.parse((await file.text()).replace(/^\uFEFF/, '')));
      pendingRestore = restored;
      confirmDialog('Khôi phục bản sao lưu?', `Bản sao lưu có <strong>${restored.subjects.length} môn</strong>, <strong>${restored.history.length} lượt làm</strong>${restored.active ? ' và một bài đang làm' : ''}. Dữ liệu hiện tại sẽ được thay toàn bộ.`, 'confirm-restore', 'Khôi phục dữ liệu', '', true); break;
    }
    case 'confirm-restore': {
      if (!pendingRestore) return;
      const restored = pendingRestore;
      await commit(d => { Object.assign(d, restored, { revision: d.revision, notifications: restored.notifications, preferences: restored.preferences }); });
      pendingRestore = null; previews.clear(); resetFilters(); closeDialog(); view = 'setup'; render(); notify('Đã khôi phục dữ liệu.'); break;
    }
    case 'open-data-folder': {
      const error = await desktop?.openDataFolder();
      if (error) throw new Error(error);
      break;
    }
    case 'persist-storage': { const granted = await navigator.storage?.persist?.(); notify(granted ? 'Trình duyệt đã cấp quyền giữ dữ liệu lâu dài.' : 'Trình duyệt chưa cấp quyền. Bạn vẫn có thể xuất bản sao lưu.'); break; }
    case 'reset-filters': resetFilters(); render(); break;
    case 'bank-prev': case 'bank-next':
    case 'history-prev': case 'history-next':
      if (action.startsWith('bank-')) bankPage += action === 'bank-next' ? 1 : -1;
      else historyPage += action === 'history-next' ? 1 : -1;
      render();
      document.getElementById('main')?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
      break;
    case 'open-library': view = 'library'; libraryTrash = false; librarySelected.clear(); render(); break;
    case 'doc-fullscreen': {
      const dialog = document.querySelector<HTMLElement>('dialog.modal.doc-dialog');
      const isFull = !!dialog?.classList.toggle('is-fullscreen');
      const btn = document.querySelector<HTMLButtonElement>('#doc-fullscreen-btn');
      if (btn) {
        btn.title = isFull ? 'Thu nhỏ cửa sổ' : 'Toàn màn hình';
        btn.setAttribute('aria-label', btn.title);
        btn.innerHTML = isFull
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>';
      }
      break;
    }
    case 'doc-back': closeDialog(); break;
    case 'doc-mode': {
      const next = element.dataset.mode === 'edit' ? 'edit' : 'read';
      activeDocWorkspace?.controller?.setMode(next);
      break;
    }
    case 'doc-zoom-in': activeDocWorkspace?.controller?.setZoom((activeDocWorkspace.controller.getZoom()) + 10); break;
    case 'doc-zoom-out': activeDocWorkspace?.controller?.setZoom((activeDocWorkspace.controller.getZoom()) - 10); break;
    case 'doc-zoom-reset': activeDocWorkspace?.controller?.setZoom(100); break;
    case 'doc-toggle-toc': {
      const panel = document.querySelector<HTMLElement>('#doc-toc-panel');
      const body = document.querySelector<HTMLElement>('#doc-ws-body');
      if (panel && body) {
        panel.hidden = !panel.hidden;
        body.classList.toggle('has-toc', !panel.hidden);
      }
      break;
    }
    case 'doc-save': await saveActiveWorkspaceDocument(); break;
    case 'doc-open-external': {
      const docId = activeDocWorkspace?.docId;
      if (!docId) break;
      if (await openDocumentNative(docId)) break;
      await openLibraryDocument(docId, true);
      break;
    }
    case 'doc-clone-md': {
      const ws = activeDocWorkspace;
      const doc = ws ? libraryDocs.find(d => d.id === ws.docId) : undefined;
      if (!ws || !doc) break;
      const baseName = doc.fileName.replace(/\.docx$/i, '');
      const mdFileName = `${baseName}-editable.md`;
      const mdBlob = new Blob([ws.text], { type: 'text/markdown' });
      const res = await addLibraryFile({
        subjectId: doc.subjectId,
        file: mdBlob,
        fileName: mdFileName,
        title: `${doc.title} (Bản chỉnh sửa)`,
        topics: doc.topics,
        note: `Tạo từ bản gốc ${doc.fileName}`,
        mindmap: doc.mindmap,
      });
      await refreshLibrary();
      await openLibraryDocument(res.doc.id, false, 'edit');
      notify(`Đã tạo bản sao “${mdFileName}” để chỉnh sửa trực tiếp.`);
      break;
    }
    case 'doc-new-note-md': {
      const ws = activeDocWorkspace;
      const doc = ws ? libraryDocs.find(d => d.id === ws.docId) : undefined;
      if (!ws || !doc) break;
      const baseName = doc.fileName.replace(/\.pdf$/i, '');
      const noteFileName = `${baseName}-ghi-chu.md`;
      const template = `# Ghi chú: ${doc.title}\n\n> Nguồn PDF: ${doc.fileName}\n\n## Tóm tắt nội dung chính\n\n- \n`;
      const res = await addLibraryFile({
        subjectId: doc.subjectId,
        file: new Blob([template], { type: 'text/markdown' }),
        fileName: noteFileName,
        title: `Ghi chú — ${doc.title}`,
        topics: doc.topics,
        note: `Ghi chú cho ${doc.fileName}`,
      });
      await refreshLibrary();
      await openLibraryDocument(res.doc.id, false, 'edit');
      notify(`Đã tạo file ghi chú “${noteFileName}”.`);
      break;
    }
    case 'go-bank-import': closeDialog(); view = 'bank'; render(); importDialog(); break;
    case 'library-view-mode': libraryTrash = element.dataset.mode === 'trash'; librarySelected.clear(); render(); break;
    case 'add-document': addDocumentDialog(); break;
    case 'confirm-add-documents': {
      const subject = currentSubject();
      if (!subject) throw new Error('Chưa chọn môn học.');
      if (!pendingLibraryFiles.length) throw new Error('Hãy chọn ít nhất 1 file để thêm vào thư viện.');
      const batch = pendingLibraryBatch ?? await prepareLibraryImports(pendingLibraryFiles);
      if (!batch.items.length) throw new Error('Không tìm thấy tài liệu hợp lệ nào trong file đã chọn.');
      const chosenTopics = [...document.querySelectorAll<HTMLInputElement>('input[name="lib-add-topic"]:checked')].map(i => i.value);
      const note = field('lib-add-note');
      let added = 0;
      let dupes = 0;
      let withMindMap = 0;
      for (const item of batch.items) {
        const res = await addLibraryFile({
          subjectId: subject.id,
          file: item.blob,
          fileName: item.fileName,
          title: item.title,
          topics: chosenTopics,
          note,
          mindmap: item.mindmap,
        });
        if (item.mindmap) withMindMap++;
        if (res.duplicate) dupes++;
        else added++;
      }
      pendingLibraryFiles = [];
      pendingLibraryBatch = null;
      await refreshLibrary();
      closeDialog();
      render();
      const mmText = withMindMap ? ` kèm ${withMindMap} sơ đồ cây` : '';
      notify(dupes
        ? `Đã thêm ${added} tài liệu mới${mmText} (${dupes} file trùng nội dung đã được gộp).`
        : `Đã thêm ${added} tài liệu${mmText} vào thư viện.`);
      break;
    }
    case 'open-mindmap': mindmapViewerDialog(id); break;
    case 'copy-mindmap-prompt': {
      const doc = libraryDocs.find(d => d.id === mindmapDocId);
      const subject = currentSubject();
      if (!doc || !subject) throw new Error('Không tìm thấy tài liệu.');
      const prompt = buildMindMapAiPrompt(subject.name, doc.title, doc.fileName);
      await navigator.clipboard.writeText(prompt);
      notify('Đã sao chép Prompt tạo Mind Map! Dán vào AI chat kèm tài liệu rồi dán JSON vào ô bên dưới.');
      break;
    }
    case 'pick-mindmap-json': {
      const file = await pickFile('.json,application/json');
      if (!file) return;
      const text = (await file.text()).replace(/^\uFEFF/, '');
      const box = document.querySelector<HTMLTextAreaElement>('#mindmap-json-input');
      if (box) box.value = text;
      notify(`Đã nạp nội dung từ “${file.name}”.`);
      break;
    }
    case 'auto-mindmap-md': {
      const doc = libraryDocs.find(d => d.id === mindmapDocId);
      if (!doc) throw new Error('Không tìm thấy tài liệu.');
      const blob = await getDocumentBlob(doc.assetId, doc.id, doc.mime);
      if (!blob) throw new Error('Không đọc được nội dung file.');
      const text = await blob.text();
      const generated = markdownToMindMap(doc.title, text);
      const box = document.querySelector<HTMLTextAreaElement>('#mindmap-json-input');
      if (box) box.value = JSON.stringify(generated, null, 2);
      notify('Đã tạo nhanh cấu trúc cây từ nội dung file! Bấm "Lưu & Xem sơ đồ" để mở.');
      break;
    }
    case 'save-mindmap': {
      const doc = libraryDocs.find(d => d.id === mindmapDocId);
      if (!doc) throw new Error('Không tìm thấy tài liệu.');
      const parsed = parseMindMapJson(field('mindmap-json-input'));
      await saveLibraryDocument({ ...doc, mindmap: parsed, updatedAt: Date.now() });
      await refreshLibrary();
      render();
      mindmapViewerDialog(doc.id);
      notify('Đã lưu sơ đồ tổng hợp.');
      break;
    }
    case 'clear-mindmap': {
      const doc = libraryDocs.find(d => d.id === mindmapDocId);
      if (!doc) throw new Error('Không tìm thấy tài liệu.');
      const next = { ...doc, updatedAt: Date.now() };
      delete next.mindmap;
      await saveLibraryDocument(next);
      await refreshLibrary();
      closeDialog();
      render();
      notify('Đã xóa sơ đồ tổng hợp của tài liệu.');
      break;
    }
    case 'open-doc': await openLibraryDocument(id, false); break;
    case 'download-doc': await openLibraryDocument(id, true); break;
    case 'edit-doc': editDocumentDialog(id); break;
    case 'save-doc-edit': {
      const doc = libraryDocs.find(d => d.id === editingDocumentId);
      if (!doc) throw new Error('Không tìm thấy tài liệu.');
      const title = field('lib-edit-title').trim();
      if (!title) throw new Error('Tên hiển thị không được để trống.');
      const chosenTopics = [...document.querySelectorAll<HTMLInputElement>('input[name="lib-edit-topic"]:checked')].map(i => i.value);
      await saveLibraryDocument({ ...doc, title, note: field('lib-edit-note').trim(), topics: chosenTopics, updatedAt: Date.now() });
      await refreshLibrary();
      closeDialog();
      render();
      notify('Đã cập nhật thông tin tài liệu.');
      break;
    }
    case 'trash-doc':
      await trashLibraryDocuments([id], currentSubject()?.name);
      librarySelected.delete(id);
      await refreshLibrary();
      render();
      notify('Đã chuyển tài liệu vào thùng rác.');
      break;
    case 'bulk-trash-docs':
      await trashLibraryDocuments([...librarySelected], currentSubject()?.name);
      librarySelected.clear();
      await refreshLibrary();
      render();
      notify('Đã chuyển các tài liệu đã chọn vào thùng rác.');
      break;
    case 'restore-doc':
      await restoreLibraryDocuments([id]);
      librarySelected.delete(id);
      await refreshLibrary();
      render();
      notify('Đã khôi phục tài liệu.');
      break;
    case 'bulk-restore-docs':
      await restoreLibraryDocuments([...librarySelected]);
      librarySelected.clear();
      await refreshLibrary();
      render();
      notify('Đã khôi phục các tài liệu đã chọn.');
      break;
    case 'delete-doc-forever':
      await deleteLibraryDocumentsForever([id]);
      librarySelected.delete(id);
      await refreshLibrary();
      render();
      notify('Đã xóa vĩnh viễn tài liệu.');
      break;
    case 'bulk-delete-docs':
      await deleteLibraryDocumentsForever([...librarySelected]);
      librarySelected.clear();
      await refreshLibrary();
      render();
      notify('Đã xóa vĩnh viễn các tài liệu đã chọn.');
      break;
    case 'clear-lib-selection': librarySelected.clear(); render(); break;
    case 'prepare-ai': {
      const docs = libraryDocs.filter(d => librarySelected.has(d.id));
      if (!docs.length) throw new Error('Chọn ít nhất 1 tài liệu để chuẩn bị cho AI.');
      prepareAiDialog(docs);
      break;
    }
    case 'copy-ai-prompt': {
      const box = document.querySelector<HTMLTextAreaElement>('#ai-prompt-output')!;
      await navigator.clipboard.writeText(box.value);
      notify('Đã sao chép prompt! Dán vào AI chat kèm file tài liệu.');
      break;
    }
    case 'toggle-dynamic-vars': {
      const section = element.closest('.editor-dynamic-section');
      const drawer = section?.querySelector<HTMLElement>('.editor-dynamic-drawer');
      if (!drawer) break;
      const open = !drawer.classList.contains('is-open');
      drawer.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', String(!open));
      element.setAttribute('aria-expanded', String(open));
      element.classList.toggle('is-open', open);
      break;
    }
    case 'toggle-bank-group': {
      const row = element.closest('.bank-group-row');
      const drawer = row?.querySelector<HTMLElement>('.bank-group-drawer');
      if (!row || !drawer) break;
      const open = !drawer.classList.contains('is-open');
      drawer.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', String(!open));
      element.setAttribute('aria-expanded', String(open));
      element.classList.toggle('is-open', open);
      break;
    }
    case 'toggle-bank-answer': {
      const row = element.closest('.bank-row');
      const drawer = row?.querySelector<HTMLElement>('.bank-answer-drawer');
      if (!row || !drawer) break;
      const open = !drawer.classList.contains('is-open');
      drawer.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', String(!open));
      element.setAttribute('aria-expanded', String(open));
      element.classList.toggle('is-open', open);
      break;
    }
    case 'preview-dynamic': previews.delete(`${subjectId}/${id}`); render(); break;
    case 'copy-code': await navigator.clipboard.writeText(element.closest('.code-block')!.querySelector('code')!.textContent!); notify('Đã sao chép code.'); break;
    case 'image': {
      const rawSrc = element.dataset.src ?? '';
      const displaySrc = isMediaUri(rawSrc) ? (await resolveMediaDisplayUrl(rawSrc) ?? rawSrc) : rawSrc;
      showImageViewerDialog({
        title: 'Ảnh câu hỏi',
        src: displaySrc,
        caption: element.dataset.caption || '',
      });
      break;
    }
    case 'set-theme': {
      const nextTheme = element.dataset.value === 'dark' ? 'dark' : 'light';
      setPreference('theme', nextTheme);
      await commit(draft => { ensurePreferences(draft).theme = nextTheme; });
      applyTheme();
      document.querySelectorAll<HTMLButtonElement>('.theme-icon-btn').forEach(btn => {
        const active = btn.dataset.value === nextTheme;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      break;
    }
    case 'toggle-help-tip': {
      const targetId = element.dataset.target;
      const drawer = targetId ? document.getElementById(targetId) : null;
      if (!drawer) break;
      const open = !drawer.classList.contains('is-open');
      drawer.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', String(!open));
      element.classList.toggle('is-open', open);
      element.setAttribute('aria-expanded', String(open));
      break;
    }
    case 'ui-scale-down': stepUiScale(-1); break;
    case 'ui-scale-up': stepUiScale(1); break;
    case 'ui-scale-reset': await setUiScale(100, true); break;
    case 'font-smaller': case 'font-larger': fontSize = Math.max(16, Math.min(24, fontSize + (action === 'font-larger' ? 1 : -1))); setPreference('font-size', String(fontSize)); applyTheme(); break;
  }
}
let pendingRestore: AppData | null = null;
function resetFilters() { query = ''; selectedTopics = null; difficultyFilter = '*'; bankPage = 0; }

document.addEventListener('click', async event => {
  const element = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!element || element.hasAttribute('disabled')) return;
  event.preventDefault();
  if (busy) return;
  busy = true;
  root.setAttribute('aria-busy', 'true');
  element.setAttribute('aria-busy', 'true');
  try { await handleAction(element.dataset.action!, element); }
  catch (error) {
    const message = (error as Error).message || 'Không thể hoàn thành thao tác. Vui lòng thử lại.';
    const operation = ({
      start: 'Tạo đề', 'validate-json': 'Kiểm tra JSON', 'confirm-import': 'Nạp ngân hàng',
      'confirm-replace-import': 'Ghi đè ngân hàng', 'save-question': 'Lưu câu hỏi',
      'choose-json': 'Chọn file JSON / ZIP', 'import-file': 'Nạp file đề', 'export-subject': 'Xuất gói ZIP',
      restore: 'Khôi phục dữ liệu', 'confirm-restore': 'Khôi phục dữ liệu',
    } as Record<string, string>)[element.dataset.action!];
    const logPath = await writeErrorLog(operation ?? element.dataset.action!, message);
    const displayMessage = logPath ? `${message} (Đã ghi nhật ký lỗi tại exam-studio-error.log)` : message;
    const modalError = document.querySelector('#modal-error');
    if (modalError) modalError.textContent = displayMessage;
    else notify(displayMessage, true);
    if (operation) {
      const subject = editingQuestion && currentSubject();
      const question = element.dataset.action === 'save-question' && subject && editingQuestion?.original;
      await logIssues(operation, [{
        reason: message, ...(question && subject ? {
          question: {
            subjectId: subject.id, subjectName: subject.name, questionId: question.id, storageKey: question.storageKey,
            topic: question.topic, excerpt: excerpt(question.question),
          }
        } : {}),
      }]);
    }
  } finally {
    busy = false; root.removeAttribute('aria-busy'); element.removeAttribute('aria-busy');
  }
});

document.addEventListener('input', event => {
  const target = event.target as HTMLInputElement;
  if (target.id === 'feedback-title' || target.id === 'feedback-description' || target.id === 'feedback-steps') {
    const key = target.id === 'feedback-title' ? 'title' : target.id === 'feedback-description' ? 'description' : 'steps';
    feedbackDraft[key] = target.value;
    saveFeedbackDraft();
  }
  if (target.id === 'catalog-search') renderCatalogResults();
  if (target.id === 'catalog-name') renderNameSuggestions();
  if (target.id === 'delete-subject-name') document.querySelector<HTMLButtonElement>('[data-action="confirm-delete-subject"]')!.disabled = target.value !== deletingSubject?.name;
  if (target.id === 'bank-search') { query = target.value; bankPage = 0; render(); }
  if (target.id === 'lib-search') { libraryQuery = target.value; render(); }
  if (target.id === 'ai-prompt-count') {
    const subject = currentSubject();
    const docs = libraryDocs.filter(d => librarySelected.has(d.id));
    const box = document.querySelector<HTMLTextAreaElement>('#ai-prompt-output');
    const diff = document.querySelector<HTMLSelectElement>('#ai-prompt-diff')?.value ?? 'Hỗn hợp (Dễ, Trung bình, Khó)';
    if (subject && docs.length && box) {
      box.value = buildAiPromptFromDocuments({ subjectName: subject.name, docs, count: Math.max(1, Number(target.value) || 10), difficulty: diff });
    }
  }
  if (target.id === 'history-search') { historyQuery = target.value; historyPage = 0; render(); }
  if (target.id === 'json-input') {
    if (pendingImportFiles.length) {
      pendingImportFiles = [];
      renderImportFileList();
    }
    invalidateImport();
  }
  if (target.closest('#question-editor')) {
    document.querySelector('#modal-error')?.replaceChildren();
    document.querySelector<HTMLElement>('#editor-preview')!.hidden = true;
  }
});
document.addEventListener('change', async event => {
  const target = event.target as HTMLInputElement;
  if (target.id === 'feedback-type' && Object.hasOwn(feedbackTypes, target.value)) {
    feedbackDraft.type = target.value as keyof typeof feedbackTypes;
    saveFeedbackDraft();
    render();
    return;
  }
  if (target.id === 'retry-blanks') {
    const start = document.querySelector<HTMLButtonElement>('[data-action="start-retry"]');
    const source = data.history.find(item => item.id === start?.dataset.id);
    if (source && start) {
      const { wrong, blank } = stats(source);
      const count = wrong + (target.checked ? blank : 0);
      start.disabled = count === 0;
      document.querySelector('#retry-count')!.textContent = `${count} câu sẽ được luyện lại.`;
    }
    return;
  }
  if (target.id === 'remember-duration') {
    rememberDuration = target.checked;
    try { await saveDuration(); } catch (error) { notify((error as Error).message, true); }
  }
  if (target.id === 'font-family-select') {
    const family = target.value || DEFAULT_FONT_FAMILY;
    setPreference('font-family', family);
    try { await commit(draft => { ensurePreferences(draft).fontFamily = family; }); applyTheme(); } catch (error) { notify((error as Error).message, true); }
  }
  if (target.id === 'theme-select') {
    setPreference('theme', target.value);
    try { await commit(draft => { ensurePreferences(draft).theme = target.value as 'light' | 'dark' | 'system'; }); applyTheme(); } catch (error) { notify((error as Error).message, true); }
  }
  if (target.id === 'ui-scale-select') {
    await setUiScale(Number(target.value));
  }
  if (target.id === 'auto-check-update') {
    const enabled = target.checked;
    target.disabled = true;
    try {
      await invoke('set_auto_check', { enabled });
      await refreshNativeSettings();
      target.closest('section')?.insertAdjacentHTML('afterend', updateSettingsPanel());
      target.closest('section')?.remove();
      document.getElementById(target.id)?.focus({ preventScroll: true });
      if (enabled) void checkUpdate(false);
    } catch (error) {
      target.checked = !enabled;
      notify((error as Error).message, true);
    } finally { target.disabled = false; }
    return;
  }
  if (target.id === 'confirm-question-delete') {
    try { await commit(draft => { ensurePreferences(draft).confirmQuestionDelete = target.checked; }); } catch (error) { notify((error as Error).message, true); }
  }
  if (target.id === 'history-mode') { historyMode = target.value; historyPage = 0; render(); }
  if (target.id === 'history-sort') { historySort = target.value as typeof historySort; historyPage = 0; render(); }
  if (target.id === 'lib-topic') { libraryTopic = target.value; render(); }
  if (target.id === 'lib-kind') { libraryKind = target.value as typeof libraryKind; render(); }
  if (target.id === 'lib-sort') { librarySort = target.value as typeof librarySort; render(); }
  if (target.id === 'lib-select-all') {
    const subject = currentSubject();
    if (subject) {
      const checks = [...root.querySelectorAll<HTMLInputElement>('[data-lib-select]')];
      if (target.checked) checks.forEach(c => librarySelected.add(c.dataset.libSelect!));
      else checks.forEach(c => librarySelected.delete(c.dataset.libSelect!));
      render();
    }
    return;
  }
  if (target.dataset.libSelect) {
    if (target.checked) librarySelected.add(target.dataset.libSelect);
    else librarySelected.delete(target.dataset.libSelect);
    render();
    return;
  }
  if (target.id === 'exam-set-file-input') {
    const files = [...(target.files ?? [])];
    const statusEl = document.querySelector('#exam-set-file-status');
    const errEl = document.querySelector('#modal-error');
    const saveBtn = document.querySelector<HTMLButtonElement>('#confirm-exam-set-btn');
    const singleFields = document.querySelector<HTMLElement>('#exam-set-single-fields');
    const nameInput = document.querySelector<HTMLInputElement>('#exam-set-name');
    const durInput = document.querySelector<HTMLInputElement>('#exam-set-duration');
    if (errEl) errEl.textContent = '';
    pendingExamSetImports = [];
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Lưu mã đề'; }
    if (!files.length) {
      if (singleFields) singleFields.style.display = 'grid';
      if (statusEl) statusEl.innerHTML = '<p class="hint">Chưa chọn file nào.</p>';
      return;
    }
    const parsedEntries: PendingExamSetEntry[] = [];
    const fileErrors: string[] = [];
    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const file = files[fIdx];
      if (statusEl) statusEl.innerHTML = `<p class="hint">Đang đọc & kiểm tra file ${fIdx + 1}/${files.length}: <strong>${esc(file.name)}</strong>…</p>`;
      try {
        const isZip = /\.zip$/i.test(file.name);
        const rawPayloads: Array<{ parsed: unknown; zipImages?: Map<string, Uint8Array> }> = [];
        let defaultName = file.name.replace(/\.(?:json|zip)$/i, '');
        let defaultDuration = 60;
        if (isZip) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const zipFiles = await readZip(bytes);
          const decoder = new TextDecoder('utf-8');
          const jsonPaths = [...zipFiles.keys()]
            .filter(p => /\.json$/i.test(p) && !/(^|\/)manifest\.json$/i.test(p) && !p.startsWith('__MACOSX/'))
            .sort((a, b) => a.localeCompare(b, 'vi'));
          if (!jsonPaths.length) throw new Error('Không tìm thấy file .json câu hỏi nào trong gói ZIP.');
          for (const jp of jsonPaths) {
            const parsed = JSON.parse(decoder.decode(zipFiles.get(jp)!));
            rawPayloads.push({ parsed, zipImages: zipFiles });
          }
        } else {
          const text = await file.text();
          rawPayloads.push({ parsed: JSON.parse(text) });
        }
        const allQuestions: Question[] = [];
        let totalImages = 0;
        for (const item of rawPayloads) {
          const obj = item.parsed as Record<string, unknown> | null;
          if (obj && !Array.isArray(obj)) {
            if (typeof obj.title === 'string' && obj.title.trim()) defaultName = obj.title.trim();
            if (typeof obj.duration === 'number' && Number.isInteger(obj.duration) && obj.duration >= 0 && obj.duration <= 600) defaultDuration = obj.duration;
          }
          const localized = await localizeImportPayloadImages(item.parsed, { zipFiles: item.zipImages });
          totalImages += localized.importedCount;
          const normalized = normalizeQuestionImport(localized.payload);
          allQuestions.push(...normalized);
        }
        if (!allQuestions.length) throw new Error('File không có câu hỏi hợp lệ nào.');
        parsedEntries.push({
          fileName: file.name,
          name: defaultName,
          duration: defaultDuration,
          questions: allQuestions,
          imageCount: totalImages,
        });
      } catch (error) {
        fileErrors.push(`${file.name}: ${(error as Error).message}`);
      }
    }
    pendingExamSetImports = parsedEntries;
    if (singleFields) singleFields.style.display = parsedEntries.length > 1 ? 'none' : 'grid';
    if (parsedEntries.length === 1) {
      if (nameInput) nameInput.value = parsedEntries[0].name;
      if (durInput) durInput.value = String(parsedEntries[0].duration);
    }
    if (saveBtn) {
      saveBtn.disabled = !parsedEntries.length;
      saveBtn.textContent = parsedEntries.length > 1 ? `Lưu ${parsedEntries.length} mã đề` : 'Lưu mã đề';
    }
    if (statusEl) {
      if (!parsedEntries.length) {
        statusEl.innerHTML = '<p class="hint">Không có file mã đề hợp lệ nào.</p>';
      } else {
        const totalQ = parsedEntries.reduce((s, e) => s + e.questions.length, 0);
        const totalImg = parsedEntries.reduce((s, e) => s + e.imageCount, 0);
        const rows = parsedEntries.map(e => {
          const dyn = e.questions.filter(q => q.dynamic?.vars.length).length;
          return `<li><strong>${esc(e.name)}</strong> <span class="meta">${e.questions.length} câu${dyn ? ` · ${dyn} câu động` : ''}${e.imageCount ? ` · ${e.imageCount} ảnh` : ''} · ${e.duration ? `${e.duration} phút` : '∞'}</span></li>`;
        }).join('');
        statusEl.innerHTML = `<p class="hint" style="margin:6px 0 6px"><strong>Đã đọc ${parsedEntries.length} mã đề · Tổng ${totalQ} câu${totalImg ? ` · ${totalImg} ảnh` : ''}</strong></p><ul class="lib-pending-list">${rows}</ul>`;
      }
    }
    if (errEl && fileErrors.length) {
      errEl.textContent = `Có ${fileErrors.length} file lỗi: ${fileErrors.join(' | ')}`;
    }
    return;
  }
  if (target.id === 'lib-file-input') {
    void preparePendingLibrarySelection([...(target.files ?? [])]);
    return;
  }
  if (target.id === 'ai-prompt-diff') {
    const subject = currentSubject();
    const docs = libraryDocs.filter(d => librarySelected.has(d.id));
    const box = document.querySelector<HTMLTextAreaElement>('#ai-prompt-output');
    const count = Math.max(1, Number(document.querySelector<HTMLInputElement>('#ai-prompt-count')?.value) || 10);
    if (subject && docs.length && box) {
      box.value = buildAiPromptFromDocuments({ subjectName: subject.name, docs, count, difficulty: target.value });
    }
    return;
  }
  if (target.id === 'bank-page-size' || target.id === 'history-page-size') {
    const size = Number(target.value);
    if (!pageSizes.includes(size)) return;
    if (target.id === 'bank-page-size') { bankPageSize = size; bankPage = 0; }
    else { historyPageSize = size; historyPage = 0; }
    setPreference(target.id, String(size));
    render();
    return;
  }
  if (target.id === 'dashboard-subject') { dashboardSubjectId = target.value; topicResultPage = 0; render(); }
  if (target.id === 'topic-result-subject') { topicResultSubjectId = target.value; topicResultPage = 0; render(); }
  if (target.id === 'dashboard-mode') { dashboardMode = target.value as ResultMode; topicResultPage = 0; render(); }
  if (target.id === 'dashboard-period') { dashboardPeriod = target.value; topicResultPage = 0; render(); }
  if (target.id === 'dashboard-from') dashboardFrom = target.value;
  if (target.id === 'dashboard-to') dashboardTo = target.value;
  if (target.matches('[data-topic-select]')) { if (target.checked) topicDraft.add(target.dataset.topicSelect!); else topicDraft.delete(target.dataset.topicSelect!); }
  if (target.id === 'difficulty-filter') { difficultyFilter = target.value; bankPage = 0; render(); }
  if (target.id === 'import-target' || target.id === 'import-mode') importSummary();
  if (target.dataset.duplicateIndex !== undefined && duplicateReview) {
    duplicateReview.choices.set(Number(target.dataset.duplicateIndex), target.value as DuplicateChoice);
    refreshDuplicateStatus();
    return;
  }
  const setting = target.dataset.setting;
  if (!setting) return;
  if (setting === 'subject') { subjectId = target.value; studyTopic = null; resetFilters(); render(); return; }
  // Updating a number must preserve the button receiving the user's next click after blur.
  if (setting === 'count' || setting === 'duration' || setting === 'rule-count') {
    if (setting === 'rule-count') settings.rules[Number(target.dataset.index)].count = Number(target.value);
    else settings[setting] = Number(target.value);
    if (setting === 'duration') {
      root.querySelectorAll<HTMLElement>('[data-action="preset-duration"]').forEach(button => {
        const active = Number(button.dataset.minutes) === settings.duration;
        button.classList.toggle('selected', active); button.setAttribute('aria-pressed', String(active));
      });
      try { await saveDuration(); } catch (error) { notify((error as Error).message, true); }
    }
    const total = settings.advanced ? settings.rules.reduce((sum, rule) => sum + rule.count, 0) : settings.count;
    const summary = root.querySelector('.exam-summary strong');
    if (summary) summary.innerHTML = `${total}<small> câu</small>`;
    root.querySelectorAll<HTMLElement>('[data-action="preset-count"]').forEach(button => button.classList.toggle('selected', Number(button.dataset.count) === settings.count));
    if (setting !== 'duration') refreshAllocationProblem();
    return;
  }
  if (setting.startsWith('rule-')) {
    const rule = settings.rules[Number(target.dataset.index)];
    if (setting === 'rule-topic') rule.topic = target.value;
    if (setting === 'rule-difficulty') rule.difficulty = target.value;
  } else if (setting === 'shuffleQuestions' || setting === 'shuffleOptions') settings[setting] = target.checked;
  else if (setting === 'mode') {
    settings.mode = target.value as ExamSettings['mode'];
    settings.duration = rememberDuration ? data.preferences?.[settings.mode === 'exam' ? 'examDuration' : 'practiceDuration'] ?? 45 : 45;
  }
  render();
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    if (event.key === '=' || event.key === '+' || event.code === 'NumpadAdd') {
      event.preventDefault();
      stepUiScale(1);
      return;
    }
    if (event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract') {
      event.preventDefault();
      stepUiScale(-1);
      return;
    }
    if (event.key === '0' || event.code === 'Numpad0') {
      event.preventDefault();
      void setUiScale(100, true);
      return;
    }
  }
  if (document.querySelector('dialog[open]') || busy || event.ctrlKey || event.metaKey || event.altKey || (event.target as HTMLElement).matches('input,textarea,select,[contenteditable]')) return;
  if (view !== 'exam' && view !== 'review') return;
  let action: HTMLElement | null = null;
  if (event.key === 'ArrowLeft') action = root.querySelector('[data-action="previous"]');
  if (event.key === 'ArrowRight') action = root.querySelector('[data-action="next"]');
  if (view === 'exam' && /^[1-9]$/.test(event.key)) action = root.querySelector(`[data-action="answer"][data-index="${Number(event.key) - 1}"]`);
  if (action && !action.hasAttribute('disabled')) { event.preventDefault(); action.click(); }
});
document.addEventListener('dragover', event => {
  const importForm = (event.target as HTMLElement | null)?.closest<HTMLElement>('#import-form');
  if (importForm && !busy) { event.preventDefault(); importForm.classList.add('is-dragover'); return; }
  if (view === 'bank' && !data.subjects.length) { event.preventDefault(); document.querySelector('#drop-zone')?.classList.add('dragging'); }
});
document.addEventListener('dragleave', event => {
  const importForm = (event.target as HTMLElement | null)?.closest<HTMLElement>('#import-form');
  if (importForm && !importForm.contains(event.relatedTarget as Node | null)) importForm.classList.remove('is-dragover');
  if (!event.relatedTarget) document.querySelector('#drop-zone')?.classList.remove('dragging');
});
document.addEventListener('drop', async event => {
  const importForm = (event.target as HTMLElement | null)?.closest<HTMLElement>('#import-form');
  if (importForm && !busy) {
    event.preventDefault();
    importForm.classList.remove('is-dragover');
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length) { try { await loadJsonFiles(files); } catch (error) { document.querySelector('#modal-error')!.textContent = (error as Error).message; } }
    return;
  }
  event.preventDefault();
  if (view !== 'bank' || data.subjects.length || busy) return;
  const files = [...(event.dataTransfer?.files ?? [])];
  if (files.length) { importDialog(); try { await loadJsonFiles(files); } catch (error) { document.querySelector('#modal-error')!.textContent = (error as Error).message; } }
});
document.addEventListener('dragover', event => {
  const zone = (event.target as HTMLElement | null)?.closest<HTMLElement>('#lib-drop-zone');
  if (!zone || view !== 'library' || libraryTrash) return;
  event.preventDefault();
  zone.classList.add('is-dragover');
});
document.addEventListener('dragleave', event => {
  const zone = (event.target as HTMLElement | null)?.closest<HTMLElement>('#lib-drop-zone');
  if (!zone) return;
  if (!zone.contains(event.relatedTarget as Node | null)) zone.classList.remove('is-dragover');
});
document.addEventListener('drop', event => {
  const zone = (event.target as HTMLElement | null)?.closest<HTMLElement>('#lib-drop-zone');
  if (!zone || view !== 'library' || libraryTrash) return;
  event.preventDefault();
  zone.classList.remove('is-dragover');
  const files = [...(event.dataTransfer?.files ?? [])];
  if (files.length) addDocumentDialog(files);
});

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && !busy && !document.querySelector('dialog[open]')) {
    try { data = await readData(); ensureSubject(); if (view === 'exam' && !data.active) view = 'history'; render(); } catch { notify('Chưa đọc được dữ liệu. Hãy tải lại trang.', true); }
  }
});

async function boot() {
  try {
    await openStorage(); data = await readData();
    if (import.meta.env.DEV && (!data.subjects.some(s => s.id === DEV_SEED_SUBJECT_ID) || !data.subjects.some(s => s.id === DEV_SEED_BULK_MARKER) || !data.subjects.some(s => s.id === DEV_SEED_PPL_SUBJECT_ID))) {
      const seed = buildDevSeedData();
      data = await updateData(draft => {
        for (const subject of seed.subjects) {
          if (!draft.subjects.some(s => s.id === subject.id)) draft.subjects.push(subject);
        }
        for (const attempt of seed.history) {
          if (!draft.history.some(a => a.id === attempt.id)) draft.history.push(attempt);
        }
        const prefs = ensurePreferences(draft);
        prefs.examPresets ??= [];
        for (const preset of seed.presets ?? []) {
          if (!prefs.examPresets.some(p => p.id === preset.id)) prefs.examPresets.push(preset);
        }
      });
    }
    if (import.meta.env.DEV) {
      await seedDevLibraryDocuments();
      if (!data.subjects.some(s => s.id === STARTER_SUBJECT_ID)) {
        const starter = buildStarterSampleData();
        data = await updateData(draft => {
          if (!draft.subjects.some(s => s.id === starter.subject.id)) draft.subjects.unshift(starter.subject);
          const prefs = ensurePreferences(draft);
          prefs.examSets ??= [];
          if (!prefs.examSets.some(es => es.id === starter.examSet.id)) prefs.examSets.unshift(starter.examSet);
        });
      }
      await seedStarterLibraryDocuments();
    } else if (!data.subjects.length && !data.history.length && !data.active && !preference('starter-seeded', '')) {
      const starter = buildStarterSampleData();
      data = await updateData(draft => {
        if (!draft.subjects.length) {
          draft.subjects.push(starter.subject);
          const prefs = ensurePreferences(draft);
          prefs.examSets ??= [];
          prefs.examSets.push(starter.examSet);
        }
      });
      await seedStarterLibraryDocuments();
      setPreference('starter-seeded', '1');
    }
    await refreshLibrary();
    ensureSubject();
    settings.count = Math.min(settings.count, currentSubject()?.questions.length ?? settings.count);
    settings.rules = [{ topic: '*', difficulty: '*', count: Math.min(10, currentSubject()?.questions.length ?? 10) }];
    applyTheme();
    applyUiScale();
    rememberDuration = data.preferences?.rememberDuration ?? true;
    if (rememberDuration) settings.duration = data.preferences?.examDuration ?? 45;
    render();
    if (window.__TAURI__) {
      const scheduleUpdateCheck = () => {
        void checkUpdate(false);
        window.setTimeout(scheduleUpdateCheck, 60 * 60 * 1000);
      };
      scheduleUpdateCheck();
    }
  } catch (error) {
    root.innerHTML = `<main class="main">${emptyState('Chưa mở được dữ liệu', desktop ? 'Hãy kiểm tra dung lượng và quyền truy cập thư mục dữ liệu của ứng dụng.' : 'Hãy mở app qua localhost hoặc HTTPS và cho phép trình duyệt lưu dữ liệu.', button('reload', 'Tải lại', 'primary'))}<p class="inline-error">${esc((error as Error).message)}</p></main>`;
  }
}
void boot();
