import './style.css';
import hljs from 'highlight.js/lib/common';
import rust from 'highlight.js/lib/languages/rust';
import { createAttempt, examRules, instantiate, matches, normalizeQuestionImport, normalizeQuestions, QuestionGenerationError, QuestionImportError, retryMissedQuestions, selectQuestions, stats, validateBackup } from './engine';
import { desktop, emptyData, invoke, openStorage, readData, updateData } from './storage';
import { version as appVersion } from '../package.json';
import type { AppData, Attempt, CustomFont, Difficulty, ErrorNotice, ExamPreset, ExamSet, ExamSettings, NoteLayoutSnapshot, Question, QuestionGroup, QuestionReport, Rule, Subject } from './types';
import { codeGutterHtml, codeSlots, imageSlots, isRichHtmlEmpty, legacyGroupToPassageHtml, legacyQuestionToEditorFields, plainTextFromHtml, questionCode, questionImages, renderProse, renderRichHtml, trimTrailingNewline, usedAttachments, type Attachment } from './content';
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
import { decodeDataImage, getCachedMediaUrl, hydrateMediaImages, importImageSource, isMediaUri, localizeImportPayloadImages, mediaFilename, readMediaBytes, resolveMediaDisplayUrl, saveMediaBytes } from './media';
import { buildSubjectZipBundle } from './bundle';
import { buildStudyPackTemplateZip, buildStudyPackZip, type PackExportSelection } from './studyPack';
import { mountStudyPackWorkspace, type PackCommitPlan, type PackCommitResult, type PackWorkspaceTab } from './packWorkspace';
import { emptyBoxIllustration, icon } from './icons';
import { emptyQuestionNote, hasAnyNoteContent, mountExamNotes, type ExamNotesController, type NoteSurfaceTarget, type NoteTool } from './notes';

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
const mainViewOrder = Object.keys(mainViews) as Array<keyof typeof mainViews>;
let view: keyof typeof mainViews | 'exam' | 'review' = 'dashboard';
let lastRenderedMainView: keyof typeof mainViews | null = null;
let navResizeObserver: ResizeObserver | null = null;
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
let bankRevealAll = preference('bank-reveal-all', '0') === '1';
let setupTab: 'simple' | 'topics' | 'barem' | 'sets' = 'simple';
let baremDraft: { id: string; name: string; mode: 'exam' | 'practice'; duration: number; shuffleQuestions: boolean; shuffleOptions: boolean; rules: Rule[] } | null = null;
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
let editingQuestion: { subjectId: string; examSetId?: string; original: Question | null; id: string } | null = null;
let editingGroup: { subjectId: string; examSetId?: string; groupId: string | null; originalIds: string[] } | null = null;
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
interface ReportDialogState {
  subjectId: string;
  questionId: string;
  groupId?: string;
  examSetId?: string;
  questionNumber?: number;
  topic: string;
  excerpt: string;
  groupTitle?: string;
  sourceLabel?: string;
  returnToReportedList?: boolean;
}
let activeReportDialog: ReportDialogState | null = null;
let activeExamNotes: ExamNotesController | null = null;
let noteModeActive = false;
let notesHidden = false;
let noteActiveTool: NoteTool = 'text';
let noteLayoutTransitionTimer: number | null = null;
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
    const cls = `${settings.duration === minutes ? 'chip selected duration-chip' : 'chip duration-chip'}${minutes === 0 ? ' is-infinity' : ''}`;
    return button('preset-duration', label, cls, `data-minutes="${minutes}" aria-pressed="${settings.duration === minutes}" ${disabled}`);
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
  const prevPaletteDrawerScroll = root.querySelector<HTMLElement>('.palette-drawer')?.scrollTop ?? null;
  const prevPaletteListScroll = root.querySelector<HTMLElement>('.question-palette')?.scrollTop ?? null;
  const paletteOpen = matchMedia('(min-width: 761px)').matches || !!root.querySelector('details.palette-details[open]');
  const focus = document.activeElement as HTMLInputElement | null;
  const focusId = focus?.id;
  const start = focus?.selectionStart;
  const end = focus?.selectionEnd ?? null;
  const inExam = view === 'exam' || view === 'review';
  const hasResume = !!data.active && !inExam;
  const existingMain = root.querySelector<HTMLElement>('#main');
  const existingHeader = root.querySelector<HTMLElement>('.app-header');
  const sameExamShell = inExam && !!existingMain && !!existingHeader && existingMain.classList.contains('exam-main') && existingHeader.dataset.examView === view;
  const sameMainShell = !inExam && !!existingMain && !!existingHeader && !existingHeader.hasAttribute('data-exam-view') && existingHeader.dataset.hasResume === (hasResume ? '1' : '0');
  const renderMainContent = () => (view === 'setup' ? setupView() : view === 'bank' ? bankView() : view === 'library' ? libraryView() : view === 'history' ? historyView() : view === 'dashboard' ? dashboardView() : view === 'feedback' ? feedbackView() : examView(view === 'review'));

  if (sameExamShell) {
    existingMain.innerHTML = examView(view === 'review');
  } else if (sameMainShell) {
    const prevIdx = lastRenderedMainView ? mainViewOrder.indexOf(lastRenderedMainView) : -1;
    const nextIdx = mainViewOrder.indexOf(view as keyof typeof mainViews);
    const slideDir = prevIdx >= 0 && nextIdx >= 0 && nextIdx !== prevIdx
      ? (nextIdx > prevIdx ? 'from-right' : 'from-left')
      : '';
    existingHeader.querySelectorAll<HTMLElement>('.nav-item').forEach(btn => {
      const active = btn.dataset.view === view;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    existingMain.innerHTML = renderMainContent();
    existingMain.classList.remove('view-slide-from-right', 'view-slide-from-left');
    if (slideDir) {
      void existingMain.offsetWidth;
      existingMain.classList.add(`view-slide-${slideDir}`);
      if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    const scrollTopBtn = document.getElementById('scroll-top-btn');
    if (scrollTopBtn) scrollTopBtn.hidden = !(view === 'bank' || view === 'library' || view === 'history');
    syncNavPill(true);
  } else {
    root.innerHTML = `
    <a class="skip-link" href="#main">Đến nội dung</a>
    <header class="app-header"${inExam ? ` data-exam-view="${view}"` : ` data-has-resume="${hasResume ? '1' : '0'}"`}><div class="header-inner">
      <a href="#" class="brand" data-action="home" aria-label="Exam Studio — Trang chủ" title="Exam Studio">
        <span class="brand-full">
          <img class="logo-light" src="${import.meta.env.BASE_URL}light-mode-logo.png" alt="Exam Studio" width="226" height="60">
          <img class="logo-dark" src="${import.meta.env.BASE_URL}dark-mode-logo.png" alt="Exam Studio" width="226" height="60">
        </span>
        <img class="logo-mark" src="${import.meta.env.BASE_URL}logo-desktop.png" alt="Exam Studio" width="36" height="36">
      </a>
      ${inExam
        ? `<span class="exam-pill-sep" aria-hidden="true"></span>${button('leave-exam', `${view === 'review' ? reviewBackLabel() : 'Lưu và thoát'}`, 'text exam-pill-leave')}<div class="header-actions">${view === 'exam' && data.active ? `<div class="timer header-timer" id="exam-clock" role="timer" aria-label="Thời gian làm bài">${icon('clock')}<span></span></div>` : ''}${button('preferences', icon('settings'), 'icon-button', 'aria-label="Cài đặt và dữ liệu" title="Cài đặt và dữ liệu"')}</div>`
        : `<nav aria-label="Điều hướng chính"><span class="nav-pill-bg" aria-hidden="true"></span>${Object.entries(mainViews).map(([v, label]) => `<button class="nav-item ${view === v ? 'active' : ''}" data-action="navigate" data-view="${v}" data-tip="${esc(label)}" title="${esc(label)}" aria-label="${esc(label)}" ${view === v ? 'aria-current="page"' : ''}>${icon(v)}<span>${label}</span></button>`).join('')}</nav><div class="header-actions">${hasResume ? button('resume', `${icon('play')}<span class="hide-small">Tiếp tục bài</span>`, 'quiet') : ''}${notificationBell()}${button('preferences', icon('settings'), 'icon-button', 'aria-label="Cài đặt và dữ liệu" title="Cài đặt và dữ liệu"')}</div>`}
    </div></header>
    <main id="main" class="main ${inExam ? 'exam-main' : ''}" tabindex="-1">${renderMainContent()}</main>
    ${inExam ? '' : `<button type="button" id="scroll-top-btn" class="scroll-top-btn" data-action="scroll-top" title="Lên đầu trang" aria-label="Lên đầu trang"${view === 'bank' || view === 'library' || view === 'history' ? '' : ' hidden'}>${icon('chevronUp')}</button><footer class="footer"><span>Exam Studio <span class="version">v${appVersion}</span></span><span>Dữ liệu lưu ${dataLocation}</span></footer>`}`;
    bindNavPillObserver();
    syncNavPill(false);
  }
  if (!inExam) lastRenderedMainView = view as keyof typeof mainViews;
  if (focusId) {
    const next = document.getElementById(focusId) as HTMLInputElement | null;
    next?.focus({ preventScroll: true });
    if (typeof start === 'number' && ['text', 'search'].includes(next?.type ?? '')) next?.setSelectionRange(start, end);
  }
  root.querySelector('details.palette-details')?.toggleAttribute('open', paletteOpen);
  if (sameExamShell) {
    if (prevPaletteDrawerScroll !== null) {
      const nextPaletteDrawer = root.querySelector<HTMLElement>('.palette-drawer');
      if (nextPaletteDrawer) nextPaletteDrawer.scrollTop = prevPaletteDrawerScroll;
    }
    if (prevPaletteListScroll !== null) {
      const nextPaletteList = root.querySelector<HTMLElement>('.question-palette');
      if (nextPaletteList) nextPaletteList.scrollTop = prevPaletteListScroll;
    }
  }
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
  bindExamNotes();
  const headerEl = root.querySelector<HTMLElement>('.app-header');
  if (headerEl) document.documentElement.style.setProperty('--header-h', `${headerEl.offsetHeight}px`);
  hydrateMediaImages(root);
  updateClock();
  syncScrollChrome();
}

function syncNavPill(animate = true) {
  const nav = root.querySelector<HTMLElement>('.app-header nav');
  const pill = nav?.querySelector<HTMLElement>('.nav-pill-bg');
  const active = nav?.querySelector<HTMLElement>('.nav-item.active');
  if (!nav || !pill || !active) return;
  if (!animate) pill.style.transition = 'none';
  pill.style.width = `${active.offsetWidth}px`;
  pill.style.height = `${active.offsetHeight}px`;
  pill.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
  pill.style.opacity = '1';
  if (!animate) {
    void pill.offsetWidth;
    pill.style.transition = '';
  }
}

function bindNavPillObserver() {
  navResizeObserver?.disconnect();
  const nav = root.querySelector<HTMLElement>('.app-header nav');
  if (!nav || typeof ResizeObserver === 'undefined') return;
  navResizeObserver = new ResizeObserver(() => syncNavPill(false));
  navResizeObserver.observe(nav);
  nav.querySelectorAll('.nav-item').forEach(btn => navResizeObserver!.observe(btn));
}

function syncScrollChrome() {
  const btn = document.getElementById('scroll-top-btn');
  if (btn) btn.classList.toggle('is-visible', !btn.hidden && window.scrollY > 240);

  const header = root.querySelector<HTMLElement>('.app-header:not([data-exam-view])');
  if (header) {
    const currentlyScrolled = header.classList.contains('is-scrolled');
    if (!currentlyScrolled && window.scrollY > 44) {
      header.classList.add('is-scrolled');
      requestAnimationFrame(() => syncNavPill(true));
    } else if (currentlyScrolled && window.scrollY < 16) {
      header.classList.remove('is-scrolled');
      requestAnimationFrame(() => syncNavPill(true));
    }
  }
}
window.addEventListener('scroll', syncScrollChrome, { passive: true });
window.addEventListener('resize', () => syncNavPill(false), { passive: true });

function currentLayoutSnapshot(): NoteLayoutSnapshot {
  return {
    paletteCollapsed,
    passageCollapsed,
    passageRatio,
    fontSize,
  };
}

function layoutMatchesSnapshot(snap: NoteLayoutSnapshot, hasGroup: boolean): boolean {
  if (snap.paletteCollapsed !== paletteCollapsed) return false;
  if (snap.fontSize !== fontSize) return false;
  if (hasGroup) {
    if (snap.passageCollapsed !== passageCollapsed) return false;
    if (Math.abs(snap.passageRatio - passageRatio) > 0.5) return false;
  }
  return true;
}

function isExamLayoutLocked(): boolean {
  if (view !== 'exam' || !data.active) return false;
  if (noteModeActive) return true;
  const q = data.active.questions[data.active.current];
  return !!q && hasAnyNoteContent(data.active.notes?.[q.id]) && !notesHidden;
}

function applyLayoutSnapshotToDom(snap: NoteLayoutSnapshot) {
  paletteCollapsed = snap.paletteCollapsed;
  passageCollapsed = snap.passageCollapsed;
  passageRatio = snap.passageRatio;
  fontSize = snap.fontSize;
  setPreference('passage-ratio', String(passageRatio));
  setPreference('font-size', String(fontSize));
  document.documentElement.style.setProperty('--question-size', `${fontSize}px`);

  const drawer = root.querySelector<HTMLElement>('.palette-drawer');
  const workspace = root.querySelector<HTMLElement>('.exam-workspace');
  const edgeBtn = root.querySelector<HTMLButtonElement>('.exam-edge-right');
  if (drawer && workspace && edgeBtn) {
    drawer.classList.toggle('is-collapsed', paletteCollapsed);
    drawer.setAttribute('aria-hidden', String(paletteCollapsed));
    workspace.classList.toggle('palette-open', !paletteCollapsed);
    edgeBtn.classList.toggle('is-open', !paletteCollapsed);
    edgeBtn.setAttribute('aria-expanded', String(!paletteCollapsed));
  }

  const split = root.querySelector<HTMLElement>('.exam-split-card');
  const pane = split?.querySelector<HTMLElement>('.passage-pane');
  const passageBtn = split?.querySelector<HTMLButtonElement>('.passage-toggle-btn');
  if (split && pane) {
    split.classList.remove('is-resizing');
    split.style.setProperty('--passage-col', `${passageRatio}%`);
    split.classList.toggle('is-collapsed', passageCollapsed);
    pane.setAttribute('aria-hidden', String(passageCollapsed));
    if (passageBtn) passageBtn.setAttribute('aria-expanded', String(!passageCollapsed));
  }
}

function enterNotesWithTransition(targetMode: 'edit' | 'view') {
  if (noteLayoutTransitionTimer !== null) {
    window.clearTimeout(noteLayoutTransitionTimer);
    noteLayoutTransitionTimer = null;
  }
  const a = data.active;
  if (view !== 'exam' || !a) return;
  const q = a.questions[a.current];
  if (!q) return;
  const saved = a.notes?.[q.id];
  const savedLayout = saved && hasAnyNoteContent(saved) ? saved.layout : undefined;
  const hasGroup = !!q.group?.id;

  if (savedLayout && !layoutMatchesSnapshot(savedLayout, hasGroup)) {
    // Keep notes hidden while smoothly transitioning the live DOM to the saved layout (0.5s)
    notesHidden = true;
    noteModeActive = false;
    applyLayoutSnapshotToDom(savedLayout);
    noteLayoutTransitionTimer = window.setTimeout(() => {
      noteLayoutTransitionTimer = null;
      notesHidden = false;
      noteModeActive = targetMode === 'edit';
      render();
    }, 520);
    return;
  }

  notesHidden = false;
  noteModeActive = targetMode === 'edit';
  render();
}

function bindExamNotes() {
  activeExamNotes?.destroy();
  activeExamNotes = null;
  if (view !== 'exam' || !data.active) {
    noteModeActive = false;
    return;
  }
  const attempt = data.active;
  const q = attempt.questions[attempt.current];
  if (!q) return;

  const examMain = root.querySelector<HTMLElement>('#main.exam-main');
  if (!examMain) return;
  const surfaces: NoteSurfaceTarget[] = [{ scopeKey: q.id, container: examMain, label: 'Bài làm' }];

  const targetAttemptId = attempt.id;
  activeExamNotes = mountExamNotes({
    surfaces,
    getNote: scopeKey => attempt.notes?.[scopeKey] ?? emptyQuestionNote(),
    getLayoutSnapshot: currentLayoutSnapshot,
    onSave: (scopeKey, nextData) => {
      const hasContent = hasAnyNoteContent(nextData);
      attempt.notes ??= {};
      if (hasContent) attempt.notes[scopeKey] = nextData;
      else delete attempt.notes[scopeKey];

      const noteBtn = root.querySelector<HTMLElement>('[data-action="toggle-note-mode"]');
      if (noteBtn) {
        noteBtn.classList.toggle('has-notes', hasContent);
        const existingDot = noteBtn.querySelector('.note-btn-dot');
        if (hasContent && !existingDot) {
          const dot = document.createElement('i');
          dot.className = 'note-btn-dot';
          dot.setAttribute('aria-hidden', 'true');
          noteBtn.appendChild(dot);
        } else if (!hasContent && existingDot) {
          existingDot.remove();
        }
      }

      void updateData(draft => {
        const target = draft.active?.id === targetAttemptId ? draft.active : null;
        if (!target) return;
        target.notes ??= {};
        if (hasContent) target.notes[scopeKey] = nextData;
        else delete target.notes[scopeKey];
      }).then(fresh => {
        data = fresh;
      }).catch(() => { /* ignore background save race */ });
    },
    active: noteModeActive,
    hidden: notesHidden,
    tool: noteActiveTool,
    onToolChange: tool => { noteActiveTool = tool; },
    onToggleHidden: () => {
      notesHidden = !notesHidden;
      if (notesHidden) noteModeActive = false;
      render();
    },
    onCloseMode: () => {
      noteModeActive = false;
      render();
    },
  });
}

function bindPassageResizer() {
  const split = root.querySelector<HTMLElement>('.exam-split-card');
  const resizer = split?.querySelector<HTMLElement>('.passage-resizer');
  if (!split || !resizer) return;
  resizer.addEventListener('dblclick', () => {
    if (isExamLayoutLocked()) return;
    passageRatio = 46;
    split.style.setProperty('--passage-col', `${passageRatio}%`);
    setPreference('passage-ratio', String(passageRatio));
  });
  resizer.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.button !== 0 || split.classList.contains('is-collapsed') || isExamLayoutLocked()) return;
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

let errorLogFilter: 'all' | 'unread' = 'all';
let errorLogQuery = '';

function notificationBell(): string {
  const count = data.notifications?.filter(notice => !notice.seen).length ?? 0;
  return button('notifications', `${icon('errorLog')}${count ? `<span class="notification-count">${count}</span>` : ''}`, 'icon-button notification-bell', `aria-label="Nhật ký lỗi${count ? `, ${count} chưa xem` : ''}" title="Nhật ký lỗi (Error Log)"`);
}

function refreshNotificationBell() {
  root.querySelector('[data-action="notifications"]')?.insertAdjacentHTML('afterend', notificationBell());
  root.querySelector('[data-action="notifications"]')?.remove();
}

function renderErrorLogBody() {
  const host = document.querySelector<HTMLElement>('#error-log-list');
  if (!host) return;
  const allNotices = [...(data.notifications ?? [])].sort((left, right) => right.time - left.time);
  const kw = errorLogQuery.trim().toLocaleLowerCase('vi');
  const filtered = allNotices.filter(notice => {
    if (errorLogFilter === 'unread' && notice.seen) return false;
    if (!kw) return true;
    const hay = `${notice.operation} ${notice.reason} ${notice.question?.subjectName ?? ''} ${notice.question?.topic ?? ''} ${notice.question?.excerpt ?? ''}`.toLocaleLowerCase('vi');
    return hay.includes(kw);
  });
  const countEl = document.querySelector<HTMLElement>('#error-log-count');
  if (countEl) countEl.textContent = `${filtered.length} / ${allNotices.length} mục`;

  if (!allNotices.length) {
    host.innerHTML = `<div class="error-log-empty">
      <div class="error-log-empty-art">${emptyBoxIllustration()}</div>
      <strong>Hệ thống hoạt động ổn định</strong>
      <p>Chưa ghi nhận lỗi nào. Các lỗi nạp gói dữ liệu, sinh câu hỏi động hoặc thao tác bất thường sẽ tự động được lưu tại đây để bạn kiểm tra và sao chép.</p>
    </div>`;
    return;
  }
  if (!filtered.length) {
    host.innerHTML = `<div class="error-log-empty">
      <strong>Không tìm thấy bản ghi phù hợp</strong>
      <p>Thử đổi bộ lọc hoặc xóa từ khóa tìm kiếm.</p>
    </div>`;
    return;
  }
  host.innerHTML = filtered.map(notice => {
    const attrs = `data-id="${esc(notice.id)}"`;
    return `<article class="issue-row error-log-card${notice.seen ? '' : ' is-unread'}">
      <div class="notification-meta">
        <div class="error-log-op">
          ${notice.seen ? '' : '<span class="error-log-dot" aria-hidden="true"></span>'}
          <strong>${esc(notice.operation)}</strong>
          ${notice.count > 1 ? `<span class="tag">×${notice.count}</span>` : ''}
        </div>
        <span>${date(notice.time)}</span>
      </div>
      ${notice.question ? `<button type="button" class="issue-title" data-action="quick-issue" ${attrs}>${issueTitle({ ...notice.question, reason: notice.reason })}</button>` : ''}
      <p class="error-log-reason">${esc(notice.reason)}</p>
      ${notice.question ? issueActions(notice.id, 'data-id') : ''}
      <div class="issue-actions">
        ${notice.seen ? '' : button('seen-notice', 'Đánh dấu đã xem', 'text', attrs)}
        ${button('copy-notice', `${icon('copy')} Sao chép`, 'text', attrs)}
        ${button('delete-notice', `${icon('trash')} Xóa`, 'text danger', attrs)}
      </div>
    </article>`;
  }).join('');
}

function notificationDialog() {
  const notices = [...(data.notifications ?? [])].sort((left, right) => right.time - left.time);
  const unreadCount = notices.filter(n => !n.seen).length;
  showDialog('Nhật ký lỗi', `<div class="error-log-ws">
    <div class="error-log-toolbar">
      <label class="search-field">${icon('search')}<input id="error-log-search" type="search" value="${esc(errorLogQuery)}" placeholder="Tìm theo thao tác, thông báo lỗi, môn học…" aria-label="Tìm trong nhật ký lỗi"></label>
      <span id="error-log-count" class="hint">${notices.length} mục</span>
      <div class="error-log-toolbar-actions">
        ${button('seen-all-notices', 'Đã xem hết', 'secondary', unreadCount ? '' : 'disabled')}
        ${button('copy-all-notices', `${icon('copy')} Sao chép`, 'secondary', notices.length ? '' : 'disabled')}
        ${button('clear-notices', `${icon('trash')} Xóa hết`, 'secondary danger', notices.length ? '' : 'disabled')}
      </div>
    </div>
    <div id="error-log-list" class="error-log-list"></div>
    <div id="modal-error" role="alert"></div>
  </div>`, '', true);

  const modal = document.querySelector<HTMLElement>('dialog.modal');
  modal?.classList.add('error-log-dialog');
  const heading = modal?.querySelector<HTMLElement>('.modal-heading');
  const closeBtn = heading?.querySelector<HTMLElement>('[data-action="close-dialog"]');
  if (heading && closeBtn) {
    const tabs = document.createElement('div');
    tabs.className = 'pack-ws-tabs error-log-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.innerHTML = `<button type="button" class="pack-ws-tab${errorLogFilter === 'all' ? ' is-active' : ''}" data-action="error-log-filter" data-filter="all" role="tab" aria-selected="${errorLogFilter === 'all'}">Tất cả (${notices.length})</button><button type="button" class="pack-ws-tab${errorLogFilter === 'unread' ? ' is-active' : ''}" data-action="error-log-filter" data-filter="unread" role="tab" aria-selected="${errorLogFilter === 'unread'}">Chưa xem (${unreadCount})</button>`;
    heading.insertBefore(tabs, closeBtn);
  }
  document.querySelector<HTMLInputElement>('#error-log-search')?.addEventListener('input', event => {
    errorLogQuery = (event.target as HTMLInputElement).value;
    renderErrorLogBody();
  });
  renderErrorLogBody();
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
  return `<div class="resume-banner is-compact"><div class="resume-info">${icon('clock')}<strong>Đang làm:</strong><span class="resume-subj">${esc(attempt.subject)}</span><span class="meta">· ${stats(attempt).answered}/${attempt.questions.length} câu</span></div><div class="resume-actions">${button('discard-attempt', 'Bỏ bài', 'text danger')}${button('resume', 'Tiếp tục bài', 'primary')}</div></div>`;
}

function setupView(): string {
  const subject = currentSubject();
  if (!subject) return pageHeading('Tạo đề', 'Chọn môn học để tạo đề.', button('open-pack-workspace', `${icon('shelf')} My Shelf`)) + resumeBanner() + emptyState('Chưa có môn học', 'Mở My Shelf để nạp học liệu hoặc tạo môn mới trong Ngân hàng.', button('open-pack-workspace', `${icon('shelf')} Mở My Shelf`, 'primary') + button('go-bank', 'Mở Ngân hàng'));
  const topic = currentStudyTopic();
  const pool = setupPool(subject);
  const count = pool.length ? settings.count : 0;
  const subjectSets = (data.preferences?.examSets ?? []).filter(set => set.subjectId === subject.id);
  const subjectPresets = (data.preferences?.examPresets ?? []).filter(p => p.subjectId === subject.id);
  const packWsBtn = button('open-pack-workspace', `${icon('shelf')} My Shelf`);
  if (topic === null && !subject.questions.length && !subjectSets.length) {
    return pageHeading('Tạo đề', 'Chọn môn học để tạo đề.', packWsBtn + button('choose-subject', 'Chọn môn học'))
      + resumeBanner()
      + emptyState(esc(subject.name) + ' chưa có câu hỏi trong Ngân hàng', 'Bạn có thể mở My Shelf để nạp trọn bộ học liệu (.zip / .json) hoặc nạp Mã đề luyện riêng.', button('open-pack-workspace', `${icon('shelf')} Mở My Shelf`, 'primary') + button('exam-sets', 'Nạp Mã đề luyện riêng') + button('go-bank', 'Mở Ngân hàng'));
  }

  const activeTab: 'simple' | 'topics' | 'barem' | 'sets' = topic !== null ? 'simple' : setupTab;
  const advanced = activeTab === 'topics';
  const total = advanced ? settings.rules.reduce((n, r) => n + r.count, 0) : count;
  const topics = topicsOf(subject).map(t => t.name);
  const topicCount = new Set(subject.questions.map(q => q.topic)).size;
  const quickCounts = [10, 20, 40, 60].filter(n => n <= pool.length);

  const subjectChips = recentSubjects(4).map(s => {
    const isChosen = s.id === subjectId;
    return `<button type="button" class="setup-subj-chip ${isChosen ? 'chosen' : ''}" data-action="subject" data-id="${esc(s.id)}" aria-pressed="${isChosen}" title="${esc(s.name)}">
      ${isChosen ? icon('check') : icon('bank')}
      <span class="setup-subj-name">${esc(s.name)}</span>
      <span class="setup-subj-meta">${s.questions.length}c</span>
    </button>`;
  }).join('');

  const baremPickerBox = (placeholder: string) => `<button type="button" class="setup-barem-picker-box" data-action="exam-presets">
    <span class="setup-barem-picker-left">${icon('setup')}<span>${placeholder}</span></span>
    <span class="setup-barem-picker-right"><span class="badge soft">${subjectPresets.length} barem</span>${icon('chevron')}</span>
  </button>`;

  const baremPaneHtml = `
    <div class="setup-barem-head">
      <span class="hint">Tạo và chỉnh sửa tên cùng ma trận phân bố câu hỏi bên trong từng Barem mẫu.</span>
      ${button('edit-exam-preset', `${icon('plus')} Tạo Barem mới`, 'primary')}
    </div>
    ${subjectPresets.length
      ? `<div class="setup-sets-list">${subjectPresets.map(p => {
          const attrs = `data-id="${esc(p.id)}"`;
          const pRules = examRules(p.settings);
          const pCount = pRules.reduce((sum, r) => sum + r.count, 0);
          return `<div class="setup-set-row">
            <div class="setup-set-info">
              <strong>${esc(p.name)}</strong>
              <span class="meta">${modeName(p.settings.mode)} · ${pCount} câu · ${p.settings.duration ? `${p.settings.duration} phút` : 'Không giới hạn'} · ${pRules.length} nhóm</span>
            </div>
            <div class="setup-set-actions bank-row-actions">
              ${button('view-exam-preset', icon('eye'), 'icon-button bank-edit-icon', `${attrs} title="Xem chi tiết Barem" aria-label="Xem ${esc(p.name)}"`)}
              ${button('edit-exam-preset', icon('editSquare'), 'icon-button bank-edit-icon', `${attrs} title="Sửa Barem" aria-label="Sửa ${esc(p.name)}"`)}
              ${button('delete-exam-preset', icon('trash'), 'icon-button danger', `${attrs} title="Xóa Barem" aria-label="Xóa ${esc(p.name)}"`)}
            </div>
          </div>`;
        }).join('')}</div>`
      : `<div class="setup-sets-empty"><p class="hint">Chưa có Barem mẫu nào cho môn <strong>${esc(subject.name)}</strong>.</p></div>`}`;

  const setsPaneHtml = `
    <div class="setup-barem-head">
      <span class="hint">Đề thi mẫu cố định (đề các năm trước hoặc tự nhập) lưu sẵn để mở ra ôn bất cứ lúc nào.</span>
      ${button('open-import-exam-set', `${icon('upload')} Nạp mã đề`, 'primary')}
    </div>
    ${subjectSets.length
      ? `<div class="setup-sets-list">${subjectSets.map(set => {
          const attrs = `data-id="${esc(set.id)}"`;
          return `<div class="setup-set-row">
            <div class="setup-set-info">
              <strong>${esc(set.name)}</strong>
              <span class="meta">${set.questions.length} câu · ${set.duration ? `${set.duration} phút` : 'Không giới hạn'}</span>
            </div>
            <div class="setup-set-actions">
              ${button('start-exam-set', 'Luyện tập', 'primary', `${attrs} data-mode="practice"`)}
              ${button('start-exam-set', 'Thi thử', 'secondary', `${attrs} data-mode="exam"`)}
              ${button('merge-exam-set-to-bank', '+ Ngân hàng', 'text', `${attrs} title="Bổ sung câu mới vào Ngân hàng"`)}
              ${button('delete-exam-set', icon('trash'), 'icon-button danger', `${attrs} title="Xóa mã đề" aria-label="Xóa ${esc(set.name)}"`)}
            </div>
          </div>`;
        }).join('')}</div>`
      : `<div class="setup-sets-empty"><p class="hint">Chưa có mã đề nào cho môn <strong>${esc(subject.name)}</strong>.</p></div>`}`;

  const contentBody = activeTab === 'topics'
    ? `${baremPickerBox('Chọn nhanh một Barem mẫu để điền sẵn bảng phân bố…')}
      <div class="rules-table-card setup-rules-compact">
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
        <div class="rules-table-footer">${button('add-rule', `${icon('plus')} Thêm nhóm câu hỏi`, 'text')}${button('edit-exam-preset', 'Lưu bảng này thành Barem mẫu', 'text')}</div>
      </div>`
    : activeTab === 'barem'
      ? baremPaneHtml
      : activeTab === 'sets'
        ? setsPaneHtml
        : pool.length
          ? `${baremPickerBox('Chọn nhanh một Barem mẫu có sẵn để áp dụng…')}
            <div class="setup-quick-row">
              <label class="setup-count-inline"><span>Số câu hỏi</span><input id="question-count" type="number" min="1" max="${pool.length}" value="${count}" data-setting="count"></label>
              <div class="preset-row">${quickCounts.map(n => button('preset-count', `${n} câu`, count === n ? 'chip selected' : 'chip', `data-count="${n}"`)).join('')}${button('preset-count', 'Tất cả', count === pool.length ? 'chip selected' : 'chip', `data-count="${pool.length}"`)}</div>
            </div>`
          : '<p class="hint">Môn này chưa có câu hỏi trong Ngân hàng. Chuyển sang tab <strong>Mã đề</strong> hoặc nạp qua <strong>My Shelf</strong>.</p>';

  return `<div class="setup-page-shell">
    <div class="setup-head-row">
      <div><h1>Tạo đề</h1><span class="meta">${esc(subject.name)} · ${subject.questions.length} câu · ${topicCount} chủ đề</span></div>
      <div class="heading-actions">${packWsBtn}</div>
    </div>
    ${resumeBanner()}
    <div class="setup-layout setup-layout-compact">
      <div class="setup-left-col">
        <section class="panel setup-subject-bar">
          <div class="setup-step-head">
            <span class="setup-step-badge">1</span>
            <h2>Chọn môn học</h2>
            <div class="setup-step-right">${button('choose-subject', `Tìm & chọn (${data.subjects.length} môn)`, 'text')}</div>
          </div>
          <div class="setup-subj-strip">${subjectChips}</div>
        </section>

        <section class="panel setup-content-panel">
          <div class="setup-step-head">
            <span class="setup-step-badge">2</span>
            <h2>Nội dung đề</h2>
            <div class="setup-step-right"><span class="tag">${pool.length} câu có sẵn</span></div>
          </div>
          ${topic !== null ? `<div class="study-topic"><span>Ôn chủ đề <strong>${esc(topic)}</strong></span>${button('clear-study-topic', 'Bỏ lọc', 'text')}</div>` : `
          <div class="setup-mode-tabs" role="tablist" aria-label="Cách chọn câu hỏi">
            <button type="button" role="tab" data-action="allocation" data-value="simple" class="setup-mode-tab ${activeTab === 'simple' ? 'active' : ''}" aria-selected="${activeTab === 'simple'}">Tạo nhanh</button>
            <button type="button" role="tab" data-action="allocation" data-value="topics" class="setup-mode-tab ${activeTab === 'topics' ? 'active' : ''}" aria-selected="${activeTab === 'topics'}">Phân bố chủ đề</button>
            <button type="button" role="tab" data-action="allocation" data-value="barem" class="setup-mode-tab ${activeTab === 'barem' ? 'active' : ''}" aria-selected="${activeTab === 'barem'}">Barem mẫu${subjectPresets.length ? ` (${subjectPresets.length})` : ''}</button>
            <button type="button" role="tab" data-action="allocation" data-value="sets" class="setup-mode-tab ${activeTab === 'sets' ? 'active' : ''}" aria-selected="${activeTab === 'sets'}">Mã đề${subjectSets.length ? ` (${subjectSets.length})` : ''}</button>
          </div>`}
          <div class="allocation-pane${allocationSlide ? ` slide-from-${allocationSlide}` : ''}">${contentBody}</div>
          ${activeTab === 'simple' || activeTab === 'topics' ? `<p class="hint section-note">Mỗi câu xuất hiện một lần trong đề. Câu hỏi động được sinh số liệu khi bắt đầu.</p><p id="allocation-check" class="inline-error" role="status">${esc(allocationProblem(subject))}</p>` : ''}
        </section>
      </div>

      <aside class="panel setup-summary setup-summary-compact">
        <div class="setup-step-head"><span class="setup-step-badge">3</span><h2>Thiết lập</h2></div>
        <div class="mode-picker mode-picker-2col">
          <label class="mode-option ${settings.mode === 'exam' ? 'chosen' : ''}"><input type="radio" name="exam-mode" value="exam" data-setting="mode"${checked(settings.mode === 'exam')}><span><strong>Thi thử</strong><small>Chấm sau khi nộp</small></span></label>
          <label class="mode-option ${settings.mode === 'practice' ? 'chosen' : ''}"><input type="radio" name="exam-mode" value="practice" data-setting="mode"${checked(settings.mode === 'practice')}><span><strong>Luyện tập</strong><small>Xem giải thích ngay</small></span></label>
        </div>
        <div class="setup-duration-block">
          <div class="setup-duration-inline">
            <label for="duration" class="setup-duration-label">Thời gian</label>
            <div class="setup-duration-input-wrap">
              <input id="duration" type="number" min="0" max="600" value="${settings.duration}" data-setting="duration">
              <span class="meta">(phút)</span>
            </div>
          </div>
          ${durationPresets()}
        </div>
        <div class="setup-switches-2col">
          <label class="switch-row"><span>Trộn câu hỏi</span><input type="checkbox" role="switch" data-setting="shuffleQuestions"${checked(settings.shuffleQuestions)}></label>
          <label class="switch-row"><span>Trộn đáp án</span><input type="checkbox" role="switch" data-setting="shuffleOptions"${checked(settings.shuffleOptions)}></label>
        </div>
        <div class="exam-summary setup-exam-summary"><span>Tổng số câu</span><strong>${activeTab === 'sets' || activeTab === 'barem' ? '___' : `${total}<small> câu</small>`}</strong></div>
        <div class="setup-cta-stack">
          ${button('start', `${icon('play')} Bắt đầu làm bài`, 'primary full', data.active ? 'disabled title="Hãy hoàn thành hoặc bỏ bài đang làm trước"' : (!pool.length || activeTab === 'sets' || activeTab === 'barem') ? 'disabled' : '')}
          ${button('preview-paper', 'Xem trước đề giấy', 'secondary full', (!pool.length || activeTab === 'sets' || activeTab === 'barem') ? 'disabled' : '')}
        </div>
      </aside>
    </div>
    ${setupErrors()}
  </div>`;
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
  showDialog('Chọn Barem mẫu', `<p class="hint">Môn ${esc(subject.name)}</p>${rows ? `<ul class="preset-entries">${rows}</ul>` : '<p>Chưa có Barem mẫu cho môn này.</p>'}<div id="modal-error" role="alert"></div>`, '', true);
}

function viewExamPresetDialog(preset: ExamPreset) {
  const subject = currentSubject();
  if (!subject) return;
  const rules = examRules(preset.settings);
  const total = rules.reduce((sum, r) => sum + r.count, 0);
  const rows = rules.map(rule => {
    const matched = subject.questions.filter(q => matches(q, rule)).length;
    const topicLabel = rule.topic === '*' ? 'Tất cả chủ đề' : rule.topic;
    const diffLabel = rule.difficulty === '*' ? 'Tất cả' : (difficultyNames[rule.difficulty as Difficulty] ?? rule.difficulty);
    return `<div class="rule-row barem-view-row">
      <div class="rule-cell-topic"><span>${esc(topicLabel)}</span></div>
      <div class="rule-cell-diff"><span class="tag bank-pill${rule.difficulty !== '*' ? ` difficulty-${rule.difficulty}` : ''}">${esc(diffLabel)}</span></div>
      <div class="rule-cell-count"><strong>${rule.count} câu</strong></div>
      <div class="rule-cell-match"><span class="meta">${matched} có sẵn</span></div>
    </div>`;
  }).join('');
  showDialog(
    esc(preset.name),
    `<div class="barem-editor-form">
      <p class="hint">Môn <strong>${esc(subject.name)}</strong> · ${modeName(preset.settings.mode)} · <strong>${total} câu</strong> · ${preset.settings.duration ? `${preset.settings.duration} phút` : 'Không giới hạn'} · ${rules.length} nhóm</p>
      <div class="rules-table-card barem-editor-table barem-view-table">
        <div class="rules-table-head barem-view-head"><span>Chủ đề</span><span>Độ khó</span><span>Số câu</span><span>Ngân hàng</span></div>
        <div class="rules-rows">${rows}</div>
      </div>
    </div>`,
    '',
    true,
  );
}

function renderBaremEditorRows() {
  const subject = currentSubject();
  const host = document.querySelector<HTMLElement>('#barem-rules-host');
  const totalEl = document.querySelector<HTMLElement>('#barem-total-count');
  if (!subject || !baremDraft || !host) return;
  const topics = topicsOf(subject).map(t => t.name);
  const total = baremDraft.rules.reduce((sum, r) => sum + (Number.isFinite(r.count) ? r.count : 0), 0);
  if (totalEl) totalEl.textContent = `${total} câu · ${baremDraft.rules.length} nhóm`;
  host.innerHTML = baremDraft.rules.map((rule, index) => {
    const matched = subject.questions.filter(q => matches(q, rule)).length;
    return `<div class="rule-row">
      <div class="rule-cell-topic"><select data-barem-field="topic" data-index="${index}" aria-label="Chủ đề dòng ${index + 1}"><option value="*">Tất cả chủ đề</option>${rule.topic !== '*' && !topics.includes(rule.topic) ? `<option value="${esc(rule.topic)}" selected>${esc(rule.topic)} (đã thiếu)</option>` : ''}${topics.map(t => `<option value="${esc(t)}"${selected(t, rule.topic)}>${esc(t)}</option>`).join('')}</select></div>
      <div class="rule-cell-diff"><select data-barem-field="difficulty" data-index="${index}" aria-label="Độ khó dòng ${index + 1}"><option value="*">Tất cả</option>${Object.entries(difficultyNames).map(([k, v]) => `<option value="${k}"${selected(k, rule.difficulty)}>${v}</option>`).join('')}</select></div>
      <div class="rule-cell-count"><input type="number" min="0" max="${Math.max(1, subject.questions.length)}" value="${rule.count}" data-barem-field="count" data-index="${index}" aria-label="Số câu dòng ${index + 1}"></div>
      <div class="rule-cell-match"><span class="tag bank-pill">${matched} câu</span></div>
      <div class="rule-cell-remove">${button('barem-remove-rule', icon('trash'), 'icon-button danger', `data-index="${index}" title="Xóa dòng" aria-label="Xóa dòng ${index + 1}" ${baremDraft!.rules.length === 1 ? 'disabled' : ''}`)}</div>
    </div>`;
  }).join('');
  enhanceSelects(host);
}

function editExamPresetDialog(preset?: ExamPreset) {
  const subject = currentSubject();
  if (!subject) return;
  const baseSettings = preset ? structuredClone(preset.settings) : structuredClone(settings);
  const initialRules = baseSettings.advanced && baseSettings.rules.length
    ? structuredClone(baseSettings.rules)
    : [{ topic: '*', difficulty: '*', count: Math.max(1, baseSettings.count || 20) }];
  baremDraft = {
    id: preset?.id ?? '',
    name: preset?.name ?? '',
    mode: baseSettings.mode,
    duration: baseSettings.duration,
    shuffleQuestions: baseSettings.shuffleQuestions,
    shuffleOptions: baseSettings.shuffleOptions,
    rules: initialRules,
  };
  showDialog(
    preset ? 'Chỉnh sửa Barem mẫu' : 'Tạo Barem mẫu mới',
    `<div class="barem-editor-form">
      <div class="barem-meta-grid">
        <label>Tên Barem mẫu<input id="exam-preset-name" maxlength="80" value="${esc(baremDraft.name)}" placeholder="Ví dụ: Đề thi cuối kỳ CO3011 (60 câu)"></label>
        <label>Chế độ<select id="barem-mode"><option value="exam"${selected('exam', baremDraft.mode)}>Thi thử</option><option value="practice"${selected('practice', baremDraft.mode)}>Luyện tập</option></select></label>
        <label>Thời gian (phút)<input id="barem-duration" type="number" min="0" max="600" value="${baremDraft.duration}"></label>
      </div>
      <div class="barem-rules-head-row">
        <strong>Phân bố câu hỏi trong Barem</strong>
        <span class="tag" id="barem-total-count"></span>
      </div>
      <div class="rules-table-card barem-editor-table">
        <div class="rules-table-head"><span>Chủ đề</span><span>Độ khó</span><span>Số câu</span><span>Phù hợp</span><span>Xóa</span></div>
        <div class="rules-rows" id="barem-rules-host"></div>
        <div class="rules-table-footer">${button('barem-add-rule', `${icon('plus')} Thêm dòng phân bố`, 'text')}</div>
      </div>
      <div id="modal-error" role="alert"></div>
    </div>`,
    button('close-dialog', 'Hủy') + button('save-exam-preset', 'Lưu Barem', 'primary', `data-id="${esc(preset?.id)}"`),
    true,
  );
  renderBaremEditorRows();

  const dialog = document.querySelector('dialog.modal');
  dialog?.addEventListener('change', e => {
    const target = e.target as HTMLElement | null;
    if (!target || !baremDraft) return;
    if (target.id === 'barem-mode') baremDraft.mode = (target as HTMLSelectElement).value === 'practice' ? 'practice' : 'exam';
    if (target.id === 'barem-duration') baremDraft.duration = Math.max(0, Math.min(600, Math.round(Number((target as HTMLInputElement).value) || 0)));
    const fieldName = target.dataset.baremField;
    if (fieldName) {
      const idx = Number(target.dataset.index);
      const row = baremDraft.rules[idx];
      if (!row) return;
      if (fieldName === 'topic') row.topic = (target as HTMLSelectElement).value;
      if (fieldName === 'difficulty') row.difficulty = (target as HTMLSelectElement).value;
      if (fieldName === 'count') row.count = Math.max(0, Math.round(Number((target as HTMLInputElement).value) || 0));
      renderBaremEditorRows();
    }
  });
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
  const groupReportedCount = questions.filter(q => !!findQuestionReport(subjectId, q.id)).length;
  const subRows = questions.map((q, idx) => bankCard(q, startNumber + idx)).join('');
  return `<article class="bank-row bank-group-row" id="bank-group-${esc(group.id)}" tabindex="-1">
    <div class="bank-row-main">
      <div class="bank-cell-num"><strong>${rangeLabel}</strong><span class="tag tag-group bank-group-count">Nhóm · ${questions.length} câu</span>${groupReportedCount ? `<span class="tag bank-reported-tag" title="Nhóm này có ${groupReportedCount} câu bị báo lỗi">${icon('alert')} Báo lỗi (${groupReportedCount})</span>` : ''}</div>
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
  if (!subject) return pageHeading('Ngân hàng câu hỏi', 'Quản lý môn học và tài liệu của bạn.', button('open-pack-workspace', `${icon('shelf')} My Shelf`) + button('choose-subject', 'Môn học', 'primary')) + emptyState('Ngân hàng đang trống', 'Tạo môn học mới hoặc mở My Shelf để nạp trọn bộ gói học liệu (.zip / .json).', button('open-pack-workspace', `${icon('shelf')} Mở My Shelf`, 'primary') + button('choose-subject', 'Tạo môn học'));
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
  const dupCount = activeBankDuplicates(subject).length;
  const reportedCount = resolveSubjectReports(subject).length;
  const revealTip = bankRevealAll ? 'Đang hiện sẵn đáp án — bấm để ẩn' : 'Hiện sẵn đáp án cho tất cả câu';
  const dupBtn = dupCount ? button('open-dup-compare', `Rà trùng (${dupCount})`, 'secondary dup-alert-btn') : button('open-dup-compare', 'Rà trùng');
  const reportedBtn = reportedCount
    ? button('open-reported-questions', `${icon('alert')} Câu bị báo lỗi (${reportedCount})`, 'secondary report-alert-btn')
    : button('open-reported-questions', `${icon('alert')} Câu bị báo lỗi`, 'secondary');
  return `${pageHeading('Ngân hàng câu hỏi', 'Khám phá nội dung trước khi bắt đầu làm đề.', dupBtn + reportedBtn + button('open-pack-workspace', `${icon('shelf')} My Shelf`))}
    <section class="panel bank-toolbar bank-toolbar-single">
      ${bankSubjectPicker()}
      <label class="search-field">${icon('search')}<input type="search" id="bank-search" placeholder="Tìm câu hỏi, đề nhóm, ID, code…" value="${esc(query)}" aria-label="Tìm câu hỏi"></label>
      ${button('choose-topics', `Chủ đề · ${selectedTopics === null ? 'Tất cả' : selectedTopics.length + ' đã chọn'}`, 'secondary bank-filter-btn')}
      <select id="difficulty-filter" class="bank-filter-select" aria-label="Lọc độ khó"><option value="*">Tất cả độ khó</option>${Object.entries(difficultyNames).map(([k, v]) => `<option value="${k}"${selected(k, difficultyFilter)}>${v}</option>`).join('')}</select>
      <button type="button" class="button secondary bank-filter-btn bank-reveal-all-btn ${bankRevealAll ? 'is-on' : ''}" data-action="toggle-bank-reveal-all" data-tip="${esc(revealTip)}" title="${esc(revealTip)}" aria-label="${esc(revealTip)}" aria-pressed="${bankRevealAll}">${bankRevealAll ? bankEyeOpenSvg : bankEyeClosedSvg}</button>
      ${button('add-question', `${icon('plus')} Thêm câu hỏi`, 'primary bank-add-btn')}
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
const bankChevronSvg = icon('chevronDown', 'bank-chevron');
const bankEditSvg = icon('editSquare');
const bankEyeOpenSvg = icon('eye');
const bankEyeClosedSvg = icon('eyeOff');

function bankCard(template: Question, number: number): string {
  const opening = `<article class="bank-row" id="bank-question-${esc(template.id)}" tabindex="-1">`;
  const report = findQuestionReport(subjectId, template.id);
  const reportedTag = report ? `<span class="tag bank-reported-tag" title="${esc(report.note.trim() ? `Báo lỗi: ${report.note.trim()}` : 'Câu hỏi này đã được báo lỗi')}">${icon('alert')} Báo lỗi</span>` : '';
  const revealBtn = button('toggle-bank-answer', bankRevealAll ? bankEyeOpenSvg : bankEyeClosedSvg, `icon-button bank-edit-icon bank-eye-btn${bankRevealAll ? ' is-open' : ''}`, `aria-expanded="${bankRevealAll}" title="Hiện / Ẩn đáp án và giải thích" aria-label="Hiện đáp án câu ${number}"`);
  const actions = `<div class="bank-row-actions">${revealBtn}${button('edit-question', bankEditSvg, 'icon-button bank-edit-icon', `data-id="${esc(template.id)}" title="Sửa câu hỏi" aria-label="Sửa câu hỏi ${esc(template.id)}"`)}${button('delete-question', icon('trash'), 'icon-button danger', `data-id="${esc(template.id)}" title="Xóa câu hỏi" aria-label="Xóa câu hỏi ${esc(template.id)}"`)}</div>`;
  try {
    const q = displayQuestion(template);
    const optionsHtml = q.options.map((o, index) => `<button type="button" class="bank-opt ${index === q.answer ? 'is-correct' : ''}" data-action="pick-bank-option" data-correct="${index === q.answer ? '1' : '0'}"><b>${String.fromCharCode(65 + index)}</b><span class="prose">${questionProse(q, o)}</span><span class="bank-opt-check" aria-hidden="true">${index === q.answer ? icon('check') : ''}</span></button>`).join('');
    return `${opening}
      <div class="bank-row-main">
        <div class="bank-cell-num"><strong>Câu ${number}</strong>${reportedTag}</div>
        <div class="bank-cell-content">
          ${questionBody(q)}
          ${q.dynamic ? `<div class="bank-row-sub"><span class="bank-dynamic-inline"><span class="hint">Câu động</span>${button('preview-dynamic', 'Sinh lại mẫu', 'text', `data-id="${esc(q.id)}"`)}</span></div>` : ''}
        </div>
        <div class="bank-cell-topic"><span class="tag bank-pill">${esc(q.topic)}</span>${q.dynamic || q.generatedVars ? '<span class="tag bank-pill">Câu động</span>' : ''}</div>
        <div class="bank-cell-diff"><span class="tag bank-pill difficulty-${q.difficulty}">${difficultyNames[q.difficulty]}</span></div>
        <div class="bank-cell-actions">${actions}</div>
      </div>
      <div class="bank-qa-split ${bankRevealAll ? 'is-revealed' : ''}">
        <div class="bank-qa-options">${optionsHtml}</div>
        <div class="bank-qa-explain" aria-hidden="${!bankRevealAll}">
          <div class="bank-qa-explain-inner">
            <div class="explanation bank-explain-box"><strong>Giải thích</strong><div class="prose">${questionProse(q, q.explanation)}</div></div>
          </div>
        </div>
      </div>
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
    const rawCode = questionCode(q)[slot];
    if (!rawCode) return;
    const code = trimTrailingNewline(rawCode);
    const text = highlightCodeCached(code);
    const gutter = codeGutterHtml(code);
    if (!controls) return `<span class="embedded-code"><span class="code-body">${gutter}<code class="code-source">${text}</code></span></span>`;
    return `<span class="code-block"><span class="code-header"><span>Code ${slot.slice(-1)}</span>${button('copy-code', `${icon('copy')} Sao chép`, 'text', 'aria-label="Sao chép code"')}</span><span class="code-body">${gutter}<code class="code-source">${text}</code></span></span>`;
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
  const subjects = historySubjects().sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }));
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
    return pageHeading('Tài liệu', 'Lưu trữ, phân loại và mở tài liệu ôn tập theo từng môn học.', button('open-pack-workspace', `${icon('shelf')} My Shelf`, 'primary') + button('go-bank', 'Mở Ngân hàng'))
      + emptyState('Chưa có môn học', 'Mở My Shelf để nạp trực tiếp gói học liệu (.zip) — tự tạo môn, chủ đề, ngân hàng đề, tài liệu và mindmap.', button('open-pack-workspace', `${icon('shelf')} Mở My Shelf`, 'primary') + button('go-bank', 'Tạo môn trong Ngân hàng'));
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
      if (librarySort === 'name') return a.title.localeCompare(b.title, 'vi', { numeric: true, sensitivity: 'base' });
      if (librarySort === 'size') return b.size - a.size;
      return b.createdAt - a.createdAt;
    });

  const visibleIds = new Set(filtered.map(d => d.id));
  for (const id of [...librarySelected]) {
    if (!visibleIds.has(id)) librarySelected.delete(id);
  }
  const allChecked = filtered.length > 0 && filtered.every(d => librarySelected.has(d.id));
  const selectedCount = librarySelected.size;

  const trashToggleBtn = (trashCount > 0 || libraryTrash)
    ? (libraryTrash
      ? button('library-view-mode', `← Tài liệu (${activeCount})`, 'secondary', 'data-mode="active"')
      : button('library-view-mode', `${icon('trash')} Thùng rác (${trashCount})`, 'secondary', 'data-mode="trash"'))
    : '';
  const headingActions = `
    ${trashToggleBtn}
    ${button('open-pack-workspace', `${icon('shelf')} My Shelf`, 'secondary')}
  `;

  const bulkBar = selectedCount > 0
    ? `<div class="library-bulk-bar">
        <span>Đã chọn <strong>${selectedCount}</strong> tài liệu</span>
        <div class="library-bulk-actions">
          ${!libraryTrash
      ? `${button('prepare-ai', '✨ Chuẩn bị cho AI', 'primary')}${button('open-move-docs', 'Chuyển môn', 'secondary')}${button('bulk-trash-docs', 'Chuyển thùng rác', 'secondary')}`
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
      ${!libraryTrash ? button('add-document', `${icon('plus')} Thêm tài liệu`, 'primary bank-add-btn') : ''}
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

function documentWorkspaceMarkup(ws: ActiveDocWorkspaceState, doc: LibraryDocument): string {
  return `<div class="doc-ws-shell">
    ${ws.format === 'pdf' && ws.pdfUrl
      ? `<div class="doc-pdf-frame-wrap"><iframe class="doc-pdf-frame" src="${ws.pdfUrl}" title="${esc(doc.title)}"></iframe></div>`
      : `<div id="doc-ws-host" class="doc-ws-host"></div>`}
  </div>`;
}

function showDocumentWorkspaceDialog(ws: ActiveDocWorkspaceState, doc: LibraryDocument, initialMode: DocumentWorkspaceMode = 'read') {
  const editable = ws.format === 'md' || ws.format === 'txt';
  const fmtLabel = ws.format.toUpperCase();
  showDialog(esc(doc.title), documentWorkspaceMarkup(ws, doc), '', true);
  const dialog = document.querySelector<HTMLElement>('dialog.modal');
  dialog?.classList.add('doc-dialog', 'doc-reader-dialog');

  const heading = dialog?.querySelector<HTMLElement>('.modal-heading');
  const titleEl = heading?.querySelector<HTMLElement>('#dialog-title');
  const closeBtn = heading?.querySelector<HTMLElement>('[data-action="close-dialog"]');
  if (heading && titleEl && closeBtn) {
    const titleWrap = document.createElement('div');
    titleWrap.className = 'doc-heading-title-wrap';
    titleWrap.innerHTML = `<h2 id="dialog-title">${esc(doc.title)}</h2>
      <div class="doc-ws-meta-inline">
        <span class="badge soft">${fmtLabel}</span>
        <span class="doc-ws-filename" title="${esc(doc.fileName)}">${esc(doc.fileName)}</span>
        <span class="meta">· ${formatFileSize(doc.size)}</span>
        ${editable ? `<span id="doc-ws-status" class="doc-ws-status">Đã lưu</span>` : `<span class="doc-ws-status">Chỉ đọc</span>`}
      </div>`;
    titleEl.replaceWith(titleWrap);

    const controls = document.createElement('div');
    controls.className = 'doc-ws-controls';
    controls.innerHTML = `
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
        </div>
        <button type="button" class="doc-tool-btn primary" data-action="doc-save" id="doc-ws-save-btn" title="Lưu tài liệu (Ctrl+S)" disabled>Lưu thay đổi</button>` : ''}
      ${ws.format === 'docx' ? `<button type="button" class="doc-tool-btn primary" data-action="doc-clone-md" title="Giữ nguyên file Word gốc, tạo bản sao Markdown để chỉnh sửa">Tạo bản sao .md để sửa</button>` : ''}
      ${ws.format === 'pdf' ? `<button type="button" class="doc-tool-btn primary" data-action="doc-new-note-md" title="Tạo file ghi chú Markdown mới cùng chủ đề">+ Ghi chú .md</button>` : ''}
      <button type="button" class="mm-icon-action" data-action="doc-open-location" title="Mở thư mục chứa tài liệu" aria-label="Mở thư mục chứa tài liệu">${icon('library')}</button>
      <button type="button" class="mm-icon-action" data-action="doc-fullscreen" id="doc-fullscreen-btn" title="Toàn màn hình" aria-label="Bật hoặc tắt toàn màn hình">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>
      </button>`;
    heading.insertBefore(controls, closeBtn);
  }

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

let activePackWorkspace: { destroy(): void } | null = null;

async function commitStudyPackPlan(plan: PackCommitPlan): Promise<PackCommitResult> {
  const { pack, strategy, includeBank, includeExams, includePresets, includeDocs } = plan;
  const now = Date.now();
  const zipImages = pack.images;

  const localizeQuestions = async (questions: Question[]): Promise<Question[]> => {
    if (!questions.length) return [];
    const cloned = structuredClone(questions);
    const { payload } = await localizeImportPayloadImages(cloned, { zipFiles: zipImages });
    return Array.isArray(payload) ? (payload as Question[]) : cloned;
  };

  const localizedBank = includeBank ? await localizeQuestions(pack.bankQuestions) : [];
  const localizedExams = includeExams
    ? await Promise.all(pack.examSets.map(async (ex, idx) => ({
      ...ex,
      alsoAddToBank: plan.examAlsoBankOverrides.get(idx) ?? ex.alsoAddToBank,
      questions: await localizeQuestions(ex.questions),
    })))
    : [];

  let finalSubjectId = '';
  let finalSubjectName = '';
  const createdNewSubject = strategy === 'new-subject';
  let addedQuestions = 0;
  const addedQuestionIds: string[] = [];
  let skippedDuplicateQuestions = 0;
  let addedExamSets = 0;
  const addedExamSetIds: string[] = [];
  let addedPresets = 0;
  const addedPresetIds: string[] = [];

  await commit(draft => {
    let subject: Subject;
    if (strategy === 'new-subject') {
      const name = (plan.newSubjectName || pack.subjectName || 'Môn học mới').trim().slice(0, 120);
      subject = {
        id: crypto.randomUUID(),
        name,
        questions: [],
        topics: [],
        createdAt: now,
        updatedAt: now,
      };
      draft.subjects.push(subject);
    } else {
      subject = subjectById(draft, plan.targetSubjectId);
    }

    finalSubjectId = subject.id;
    finalSubjectName = subject.name;

    // Ensure all topics from pack & overrides exist on subject
    const existingTopics = strategy === 'replace' && includeBank ? [] : topicsOf(subject);
    const topicKeys = new Set(existingTopics.map(t => nameKey(t.name)));
    const nextTopics = [...existingTopics];
    const addTopicIfNew = (raw: string) => {
      const t = raw.trim();
      if (!t) return;
      const k = nameKey(t);
      if (!topicKeys.has(k)) {
        topicKeys.add(k);
        nextTopics.push({ id: crypto.randomUUID(), name: t, createdAt: now });
      }
    };
    for (const t of pack.topics) addTopicIfNew(t);
    for (const overrideList of plan.docTopicOverrides.values()) {
      for (const t of overrideList) addTopicIfNew(t);
    }
    subject.topics = nextTopics;

    // Bank questions (and exam questions marked alsoAddToBank)
    const bankCandidates: Question[] = [...localizedBank];
    for (const ex of localizedExams) {
      if (ex.alsoAddToBank) bankCandidates.push(...ex.questions);
    }

    if (bankCandidates.length) {
      if (strategy === 'replace') {
        const used = new Set<string>();
        subject.questions = bankCandidates.map(q => {
          const copy = structuredClone(q);
          while (used.has(copy.id)) copy.id = crypto.randomUUID();
          used.add(copy.id);
          return copy;
        });
        addedQuestions = subject.questions.length;
      } else {
        const dupMatches = findImportDuplicates(subject.questions, bankCandidates);
        const dupIndexes = new Set(dupMatches.map(m => m.index));
        const used = new Set(subject.questions.map(q => q.id));
        bankCandidates.forEach((q, idx) => {
          if (dupIndexes.has(idx)) {
            skippedDuplicateQuestions++;
            return;
          }
          const copy = structuredClone(q);
          while (used.has(copy.id)) copy.id = crypto.randomUUID();
          used.add(copy.id);
          subject.questions.push(copy);
          addedQuestionIds.push(copy.id);
          addedQuestions++;
        });
      }
    }

    // Exam sets
    if (localizedExams.length) {
      draft.preferences ??= { rememberDuration: true, examDuration: 60, practiceDuration: 0 };
      draft.preferences.examSets ??= [];
      if (strategy === 'replace') {
        draft.preferences.examSets = draft.preferences.examSets.filter(e => e.subjectId !== subject.id);
      }
      for (const ex of localizedExams) {
        const esId = crypto.randomUUID();
        draft.preferences.examSets.push({
          id: esId,
          subjectId: subject.id,
          name: ex.name,
          duration: ex.duration,
          questions: ex.questions.map(q => ({ ...structuredClone(q), id: crypto.randomUUID() })),
          createdAt: now,
          ...(ex.alsoAddToBank ? { mergedToBankAt: now } : {}),
        });
        addedExamSetIds.push(esId);
        addedExamSets++;
      }
    }

    // Exam presets
    if (includePresets && pack.examPresets.length) {
      draft.preferences ??= { rememberDuration: true, examDuration: 60, practiceDuration: 0 };
      draft.preferences.examPresets ??= [];
      if (strategy === 'replace') {
        draft.preferences.examPresets = draft.preferences.examPresets.filter(p => p.subjectId !== subject.id);
      }
      const existingPresetKeys = new Set(
        draft.preferences.examPresets.filter(p => p.subjectId === subject.id).map(p => nameKey(p.name)),
      );
      for (const preset of pack.examPresets) {
        if (existingPresetKeys.has(nameKey(preset.name))) continue;
        existingPresetKeys.add(nameKey(preset.name));
        const prId = crypto.randomUUID();
        draft.preferences.examPresets.push({
          id: prId,
          subjectId: subject.id,
          name: preset.name,
          settings: structuredClone(preset.settings),
          ...(preset.topic ? { topic: preset.topic } : {}),
        });
        addedPresetIds.push(prId);
        addedPresets++;
      }
    }

    subject.updatedAt = now;
  });

  // Documents & Mindmaps
  let addedDocs = 0;
  const addedDocIds: string[] = [];
  let updatedDocs = 0;
  let addedMindmaps = 0;
  if (includeDocs && pack.documents.length) {
    if (strategy === 'replace') {
      const existingLibDocs = await listLibraryDocuments();
      const oldDocIds = existingLibDocs
        .filter(d => !d.trashedAt && d.subjectId === finalSubjectId)
        .map(d => d.id);
      if (oldDocIds.length) {
        await deleteLibraryDocumentsForever(oldDocIds);
      }
    }
    for (let i = 0; i < pack.documents.length; i++) {
      const doc = pack.documents[i];
      const topics = plan.docTopicOverrides.get(i) ?? doc.topics;
      const bytesCopy = new Uint8Array(doc.bytes.byteLength);
      bytesCopy.set(doc.bytes);
      const { doc: savedDoc, duplicate } = await addLibraryFile({
        subjectId: finalSubjectId,
        file: new Blob([bytesCopy], { type: doc.mime }),
        fileName: doc.fileName,
        title: doc.title,
        topics,
        note: doc.note,
        mindmap: doc.mindmap,
      });
      if (duplicate) updatedDocs++;
      else {
        addedDocs++;
        addedDocIds.push(savedDoc.id);
      }
      if (doc.mindmap) addedMindmaps++;
    }
    await refreshLibrary();
  }

  subjectId = finalSubjectId;
  touchRecentSubject(finalSubjectId);
  previews.clear();
  resetFilters();
  render();
  notify(`Đã nạp gói học liệu vào “${finalSubjectName}” (+${addedQuestions} câu, +${addedExamSets} đề, +${addedDocs} tài liệu).`);

  return {
    subjectId: finalSubjectId,
    subjectName: finalSubjectName,
    createdNewSubject,
    addedQuestions,
    addedQuestionIds,
    skippedDuplicateQuestions,
    addedExamSets,
    addedExamSetIds,
    addedPresets,
    addedPresetIds,
    addedDocs,
    addedDocIds,
    updatedDocs,
    addedMindmaps,
    canUndo: strategy !== 'replace',
  };
}

async function undoStudyPackCommit(res: PackCommitResult) {
  if (!res.canUndo) throw new Error('Không thể hoàn tác chế độ ghi đè.');
  await commit(draft => {
    if (res.createdNewSubject) {
      draft.subjects = draft.subjects.filter(s => s.id !== res.subjectId);
    } else {
      const sub = draft.subjects.find(s => s.id === res.subjectId);
      if (sub && res.addedQuestionIds.length) {
        const dropQ = new Set(res.addedQuestionIds);
        sub.questions = sub.questions.filter(q => !dropQ.has(q.id));
        sub.updatedAt = Date.now();
      }
    }
    if (draft.preferences?.examSets && res.addedExamSetIds.length) {
      const dropEs = new Set(res.addedExamSetIds);
      draft.preferences.examSets = draft.preferences.examSets.filter(es => !dropEs.has(es.id));
    }
    if (draft.preferences?.examPresets && res.addedPresetIds.length) {
      const dropPr = new Set(res.addedPresetIds);
      draft.preferences.examPresets = draft.preferences.examPresets.filter(pr => !dropPr.has(pr.id));
    }
  });
  if (res.addedDocIds.length) {
    await deleteLibraryDocumentsForever(res.addedDocIds);
    await refreshLibrary();
  }
  ensureSubject();
  previews.clear();
  resetFilters();
  render();
  notify(`Đã hoàn tác đợt nạp vào “${res.subjectName}”.`);
}

async function exportStudyPackFromWorkspace(exportSubjectId: string, selection: PackExportSelection) {
  const subject = data.subjects.find(s => s.id === exportSubjectId);
  if (!subject) throw new Error('Không tìm thấy môn học cần xuất.');
  const examSets = (data.preferences?.examSets ?? []).filter(s => s.subjectId === subject.id);
  const examPresets = (data.preferences?.examPresets ?? []).filter(p => p.subjectId === subject.id);
  const activeDocs = libraryDocs.filter(d => d.subjectId === subject.id && !d.trashedAt);

  const docsWithBytes: Array<{ doc: LibraryDocument; bytes?: Uint8Array }> = [];
  for (const doc of activeDocs) {
    if (selection.documents) {
      const blob = await getDocumentBlob(doc.assetId, doc.id, doc.mime);
      const bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : undefined;
      docsWithBytes.push({ doc, bytes });
    } else {
      docsWithBytes.push({ doc });
    }
  }

  const DATA_IMG_RE = /^data:image\/(png|jpe?g|webp|gif);base64,/i;
  const HTTP_IMG_RE = /^https?:\/\//i;
  const result = await buildStudyPackZip({
    subject,
    examSets,
    examPresets,
    documents: docsWithBytes,
    selection,
    resolveImageBytes: async (rawSrc: string) => {
      let mediaUri: string | null = null;
      if (isMediaUri(rawSrc)) {
        mediaUri = rawSrc;
      } else if (DATA_IMG_RE.test(rawSrc)) {
        const decoded = decodeDataImage(rawSrc);
        if (decoded) {
          try { mediaUri = await saveMediaBytes(decoded.bytes, decoded.ext); } catch { mediaUri = null; }
        }
      } else if (HTTP_IMG_RE.test(rawSrc)) {
        try {
          const imported = await importImageSource(rawSrc);
          if (isMediaUri(imported)) mediaUri = imported;
        } catch { mediaUri = null; }
      }
      if (!mediaUri) return null;
      const fname = mediaFilename(mediaUri);
      if (!fname) return null;
      const bytes = await readMediaBytes(mediaUri);
      if (!bytes) return null;
      return { relPath: `images/${fname}`, bytes };
    },
  });

  downloadBlob(result.fileName, new Blob([new Uint8Array(result.zipBytes)], { type: 'application/zip' }));
  const parts: string[] = [];
  if (result.stats.bankCount) parts.push(`${result.stats.bankCount} câu hỏi`);
  if (result.stats.examSetCount) parts.push(`${result.stats.examSetCount} đề mẫu`);
  if (result.stats.presetCount) parts.push(`${result.stats.presetCount} ma trận`);
  if (result.stats.docCount) parts.push(`${result.stats.docCount} tài liệu`);
  if (result.stats.mindmapCount) parts.push(`${result.stats.mindmapCount} mindmap`);
  notify(`Đã xuất Study Pack “${result.fileName}” (${parts.join(' · ') || 'hoàn tất'}).`);
}

function openStudyPackWorkspace(initialTab: PackWorkspaceTab = 'import') {
  showDialog(
    'My Shelf',
    '<div id="pack-ws-host"></div>',
    '',
    true,
  );
  const dialog = document.querySelector<HTMLElement>('dialog.modal');
  dialog?.classList.add('doc-dialog', 'pack-dialog');
  const heading = dialog?.querySelector<HTMLElement>('.modal-heading');
  const closeBtn = heading?.querySelector<HTMLElement>('[data-action="close-dialog"]');
  let headerTabsContainer: HTMLElement | undefined;
  if (heading && closeBtn) {
    headerTabsContainer = document.createElement('div');
    headerTabsContainer.className = 'pack-modal-header-tabs';
    heading.insertBefore(headerTabsContainer, closeBtn);
  }
  const hostEl = document.querySelector<HTMLElement>('#pack-ws-host');
  if (!hostEl) return;

  activePackWorkspace?.destroy();
  activePackWorkspace = mountStudyPackWorkspace({
    container: hostEl,
    headerTabsContainer,
    subjects: data.subjects,
    currentSubjectId: subjectId,
    examSets: data.preferences?.examSets ?? [],
    examPresets: data.preferences?.examPresets ?? [],
    libraryDocs,
    initialTab,
    onCommitPack: commitStudyPackPlan,
    onUndoCommit: undoStudyPackCommit,
    onExportPack: exportStudyPackFromWorkspace,
    onDownloadTemplate: () => {
      const tpl = buildStudyPackTemplateZip();
      downloadBlob(tpl.fileName, new Blob([new Uint8Array(tpl.zipBytes)], { type: 'application/zip' }));
      notify(`Đã tải gói mẫu chuẩn “${tpl.fileName}”.`);
    },
    onNotify: notify,
  });
}

let pendingBulkMoveKind: 'docs' | 'topics' | null = null;

function openBulkMoveDialog(kind: 'docs' | 'topics') {
  const source = currentSubject();
  if (!source) return;
  if (kind === 'docs') {
    if (!librarySelected.size) { notify('Hãy chọn ít nhất 1 tài liệu để chuyển môn.'); return; }
  } else {
    if (!topicDraft.size) { notify('Hãy tích chọn ít nhất 1 chủ đề cần chuyển sang môn khác.'); return; }
  }
  pendingBulkMoveKind = kind;
  const otherSubjects = data.subjects.filter(s => s.id !== source.id);
  const selectedTopicsList = [...topicDraft];
  const affectedQuestionsCount = kind === 'topics'
    ? source.questions.filter(q => topicDraft.has(q.topic)).length
    : 0;
  const summaryText = kind === 'docs'
    ? `Đang chuyển <strong>${librarySelected.size} tài liệu</strong> (giữ nguyên Mindmap &amp; Chủ đề) ra khỏi môn <strong>${esc(source.name)}</strong>.`
    : `Đang chuyển <strong>${selectedTopicsList.length} chủ đề</strong> (gồm <strong>${affectedQuestionsCount} câu hỏi</strong>) ra khỏi môn <strong>${esc(source.name)}</strong>.`;

  const destOptions = [
    ...otherSubjects.map(s => `<option value="${esc(s.id)}">${esc(s.name)} (${s.questions.length} câu)</option>`),
    `<option value="__new__">+ Tạo môn học mới ngay tại đây…</option>`,
  ].join('');

  showDialog(
    kind === 'docs' ? 'Chuyển môn cho tài liệu' : 'Chuyển chủ đề & câu hỏi sang môn khác',
    `<div class="lib-add-form">
      <p class="modal-intro">${summaryText}</p>
      <label>Môn học đích<select id="bulk-move-dest">${destOptions}</select></label>
      <label id="bulk-move-new-wrap" class="form-row"${otherSubjects.length ? ' hidden' : ''}>Tên môn học mới<input id="bulk-move-new-name" maxlength="120" placeholder="Ví dụ: CO3011 - Quản lý Dự án Phần mềm"></label>
      <div id="modal-error" role="alert"></div>
    </div>`,
    button('close-dialog', 'Hủy') + button('confirm-bulk-move', 'Chuyển ngay', 'primary'),
  );

  const destSel = document.querySelector<HTMLSelectElement>('#bulk-move-dest');
  const newWrap = document.querySelector<HTMLElement>('#bulk-move-new-wrap');
  const syncNewWrap = () => {
    if (newWrap && destSel) newWrap.hidden = destSel.value !== '__new__';
  };
  destSel?.addEventListener('change', syncNewWrap);
  syncNewWrap();
}

async function executeBulkMove() {
  const kind = pendingBulkMoveKind;
  const source = currentSubject();
  if (!kind || !source) return;
  const destVal = document.querySelector<HTMLSelectElement>('#bulk-move-dest')?.value ?? '';
  const newName = (document.querySelector<HTMLInputElement>('#bulk-move-new-name')?.value ?? '').trim();
  const errEl = document.querySelector<HTMLElement>('#modal-error');
  if (destVal === '__new__' && !newName) {
    if (errEl) errEl.textContent = 'Hãy nhập tên môn học mới.';
    return;
  }

  const now = Date.now();
  let destId = destVal;
  let destName = '';

  if (kind === 'docs') {
    const ids = [...librarySelected];
    const movingDocs = libraryDocs.filter(d => ids.includes(d.id) && d.subjectId === source.id);
    if (!movingDocs.length) { closeDialog(); return; }

    await commit(draft => {
      let dest: Subject;
      if (destVal === '__new__') {
        dest = { id: crypto.randomUUID(), name: newName.slice(0, 120), questions: [], topics: [], createdAt: now, updatedAt: now };
        draft.subjects.push(dest);
      } else {
        dest = subjectById(draft, destVal);
      }
      destId = dest.id;
      destName = dest.name;
      // Sync topics from moved documents onto destination subject
      const existingTopics = topicsOf(dest);
      const keys = new Set(existingTopics.map(t => nameKey(t.name)));
      const nextTopics = [...existingTopics];
      for (const d of movingDocs) {
        for (const t of d.topics) {
          if (t.trim() && !keys.has(nameKey(t))) {
            keys.add(nameKey(t));
            nextTopics.push({ id: crypto.randomUUID(), name: t.trim(), createdAt: now });
          }
        }
      }
      dest.topics = nextTopics;
      dest.updatedAt = now;
    });

    for (const d of movingDocs) {
      await saveLibraryDocument({ ...d, subjectId: destId, updatedAt: now });
    }
    librarySelected.clear();
    await refreshLibrary();
    pendingBulkMoveKind = null;
    closeDialog();
    render();
    notify(`Đã chuyển ${movingDocs.length} tài liệu sang môn “${destName}”.`);
  } else {
    const chosenTopics = new Set(topicDraft);
    let movedQuestions = 0;

    await commit(draft => {
      const src = subjectById(draft, source.id);
      let dest: Subject;
      if (destVal === '__new__') {
        dest = { id: crypto.randomUUID(), name: newName.slice(0, 120), questions: [], topics: [], createdAt: now, updatedAt: now };
        draft.subjects.push(dest);
      } else {
        dest = subjectById(draft, destVal);
      }
      destId = dest.id;
      destName = dest.name;

      // Move matching questions
      const moving = src.questions.filter(q => chosenTopics.has(q.topic));
      src.questions = src.questions.filter(q => !chosenTopics.has(q.topic));
      const usedIds = new Set(dest.questions.map(q => q.id));
      for (const q of moving) {
        const copy = structuredClone(q);
        while (usedIds.has(copy.id)) copy.id = crypto.randomUUID();
        usedIds.add(copy.id);
        dest.questions.push(copy);
        movedQuestions++;
      }

      // Move topic entries from source to destination
      const srcTopics = topicsOf(src);
      src.topics = srcTopics.filter(t => !chosenTopics.has(t.name));
      const destTopics = topicsOf(dest);
      const destKeys = new Set(destTopics.map(t => nameKey(t.name)));
      for (const tName of chosenTopics) {
        if (!destKeys.has(nameKey(tName))) {
          destKeys.add(nameKey(tName));
          destTopics.push({ id: crypto.randomUUID(), name: tName, createdAt: now });
        }
      }
      dest.topics = destTopics;
      src.updatedAt = now;
      dest.updatedAt = now;
    });

    selectedTopics = null;
    pendingBulkMoveKind = null;
    previews.clear();
    closeDialog();
    render();
    notify(`Đã chuyển ${chosenTopics.size} chủ đề (${movedQuestions} câu hỏi) sang môn “${destName}”.`);
  }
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

function duplicatePairKey(subId: string, idA: string, idB: string): string {
  return idA < idB ? `${subId}::${idA}::${idB}` : `${subId}::${idB}::${idA}`;
}

function ignoredDuplicateSet(source: AppData = data): Set<string> {
  return new Set(source.preferences?.ignoredDuplicatePairs ?? []);
}

function activeBankDuplicates(subject: Subject): BankDuplicatePair[] {
  const ignored = ignoredDuplicateSet();
  const pairs = findBankDuplicates(subject.questions);
  if (!ignored.size) return pairs;
  return pairs.filter(p => !ignored.has(duplicatePairKey(subject.id, p.left.id, p.right.id)));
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

interface ResolvedQuestionReport {
  report: QuestionReport;
  question: Question;
  location: 'bank' | 'examSet';
  numberInSource: number;
  examSet?: ExamSet;
}

function allQuestionReports(source: AppData = data): QuestionReport[] {
  return source.preferences?.questionReports ?? [];
}

function findQuestionReport(subId: string, questionId: string, source: AppData = data): QuestionReport | undefined {
  return allQuestionReports(source).find(r => r.subjectId === subId && r.questionId === questionId);
}

function detectAttemptExamSet(attempt: Attempt, questionId: string): ExamSet | undefined {
  const sets = (data.preferences?.examSets ?? []).filter(es => es.subjectId === attempt.subjectId);
  const byTitle = sets.find(es => attempt.subject.endsWith(` · ${es.name}`) && es.questions.some(q => q.id === questionId));
  if (byTitle) return byTitle;
  return sets.find(es => es.questions.some(q => q.id === questionId));
}

function resolveSubjectReports(subject: Subject, source: AppData = data): ResolvedQuestionReport[] {
  const reports = allQuestionReports(source).filter(r => r.subjectId === subject.id);
  const sets = (source.preferences?.examSets ?? []).filter(es => es.subjectId === subject.id);
  const resolved: ResolvedQuestionReport[] = [];
  for (const report of reports) {
    if (report.examSetId) {
      const es = sets.find(s => s.id === report.examSetId);
      const esIdx = es ? es.questions.findIndex(q => q.id === report.questionId) : -1;
      if (es && esIdx >= 0) {
        resolved.push({ report, question: es.questions[esIdx], location: 'examSet', numberInSource: esIdx + 1, examSet: es });
        continue;
      }
    }
    const bankIdx = subject.questions.findIndex(q => q.id === report.questionId);
    if (bankIdx >= 0) {
      resolved.push({ report, question: subject.questions[bankIdx], location: 'bank', numberInSource: bankIdx + 1 });
      continue;
    }
    let foundSet: ExamSet | undefined;
    let foundIdx = -1;
    for (const es of sets) {
      const idx = es.questions.findIndex(q => q.id === report.questionId);
      if (idx >= 0) { foundSet = es; foundIdx = idx; break; }
    }
    if (foundSet && foundIdx >= 0) {
      resolved.push({ report, question: foundSet.questions[foundIdx], location: 'examSet', numberInSource: foundIdx + 1, examSet: foundSet });
    }
  }
  resolved.sort((a, b) => (b.report.updatedAt || b.report.reportedAt) - (a.report.updatedAt || a.report.reportedAt));
  return resolved;
}

function upsertQuestionReport(draft: AppData, params: { subjectId: string; questionId: string; groupId?: string; examSetId?: string; note: string }) {
  const prefs = ensurePreferences(draft);
  const list = [...(prefs.questionReports ?? [])];
  const now = Date.now();
  const idx = list.findIndex(r => r.subjectId === params.subjectId && r.questionId === params.questionId);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      groupId: params.groupId ?? list[idx].groupId,
      examSetId: params.examSetId ?? list[idx].examSetId,
      note: params.note,
      updatedAt: now,
    };
  } else {
    list.unshift({
      id: crypto.randomUUID(),
      subjectId: params.subjectId,
      questionId: params.questionId,
      ...(params.groupId ? { groupId: params.groupId } : {}),
      ...(params.examSetId ? { examSetId: params.examSetId } : {}),
      note: params.note,
      reportedAt: now,
      updatedAt: now,
    });
  }
  prefs.questionReports = list;
}

function removeQuestionReports(draft: AppData, predicate: (r: QuestionReport) => boolean) {
  if (!draft.preferences?.questionReports?.length) return;
  draft.preferences.questionReports = draft.preferences.questionReports.filter(r => !predicate(r));
}

const REPORT_QUICK_TAGS = [
  'Sai đề / code',
  'Sai đáp án đúng',
  'Sai giải thích',
  'Lỗi hiển thị / công thức',
];

function showReportQuestionDialog(state: ReportDialogState) {
  activeReportDialog = state;
  const existing = findQuestionReport(state.subjectId, state.questionId);
  const quickChips = REPORT_QUICK_TAGS.map(tag =>
    `<button type="button" class="report-quick-chip" data-action="report-quick-tag" data-tag="${esc(tag)}">${esc(tag)}</button>`
  ).join('');
  const body = `<div class="report-dialog-body">
    <div class="report-context-card">
      <div class="report-context-meta">
        ${state.questionNumber ? `<strong>Câu ${state.questionNumber}</strong>` : ''}
        <span class="tag">${esc(state.topic)}</span>
        ${state.groupTitle ? `<span class="tag tag-group">Nhóm: ${esc(state.groupTitle)}</span>` : state.groupId ? '<span class="tag tag-group">Nhóm đề chung</span>' : ''}
        ${state.sourceLabel ? `<span class="meta">· ${esc(state.sourceLabel)}</span>` : ''}
      </div>
      <p class="report-context-excerpt">${esc(state.excerpt)}</p>
    </div>
    <div class="report-quick-row" aria-label="Gợi ý lỗi thường gặp">${quickChips}</div>
    <label class="report-note-field">
      <span>Mô tả ngắn lỗi <em class="report-optional">(không bắt buộc)</em></span>
      <textarea id="report-note" rows="3" maxlength="500" placeholder="VD: Sai code dòng 8, đáp án B mới đúng, thiếu điều kiện đề…">${esc(existing?.note ?? '')}</textarea>
    </label>
    <p class="hint">Có thể để trống rồi bấm Lưu ngay — câu hỏi sẽ nằm trong mục <strong>Câu bị báo lỗi</strong> ở Ngân hàng để mở sửa sau.</p>
    <div id="modal-error" role="alert"></div>
  </div>`;
  const footer = `<div class="report-dialog-footer">
    <div class="report-footer-left">
      ${existing ? button('clear-question-report', 'Gỡ báo lỗi', 'danger') : ''}
    </div>
    <div class="report-footer-right">
      ${button('close-dialog', 'Hủy')}
      ${button('save-question-report', existing ? 'Cập nhật báo lỗi' : 'Lưu báo lỗi', 'primary')}
    </div>
  </div>`;
  showDialog(existing ? 'Chỉnh sửa báo lỗi câu hỏi' : 'Báo lỗi câu hỏi', body, footer, false);
  const dialog = document.querySelector('dialog.modal');
  dialog?.classList.add('report-question-dialog');
  const noteEl = dialog?.querySelector<HTMLTextAreaElement>('#report-note');
  if (noteEl) {
    noteEl.focus();
    noteEl.setSelectionRange(noteEl.value.length, noteEl.value.length);
    noteEl.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        dialog?.querySelector<HTMLButtonElement>('[data-action="save-question-report"]')?.click();
      }
    });
  }
}

function showReportedQuestionsDialog() {
  const subject = currentSubject();
  if (!subject) throw new Error('Chưa chọn môn học.');
  const items = resolveSubjectReports(subject);
  const listHtml = items.length
    ? `<div class="reported-summary-bar">
        <span><strong>${items.length}</strong> câu hỏi đang chờ sửa · Môn: <strong>${esc(subject.name)}</strong></span>
        <span class="hint">Bấm <strong>Mở sửa</strong> để mở trực tiếp workspace chỉnh sửa câu hỏi (hoặc cả nhóm đề chung).</span>
      </div>
      <div class="reported-list">${items.map(item => {
        const { report, question: q, location, numberInSource, examSet } = item;
        const sourceBadge = location === 'examSet' && examSet
          ? `<span class="tag reported-source-tag" title="Câu hỏi thuộc mã đề ${esc(examSet.name)}">Đề: ${esc(examSet.name)}</span>`
          : `<span class="tag">Ngân hàng · Câu #${numberInSource}</span>`;
        const groupBadge = q.group?.id
          ? `<span class="tag tag-group">Nhóm${q.group.title ? `: ${esc(q.group.title)}` : ' đề chung'}</span>`
          : '';
        const noteHtml = report.note.trim()
          ? `<div class="reported-note-box">${icon('alert')}<div class="reported-note-text">${esc(report.note.trim()).replace(/\r?\n/g, '<br>')}</div></div>`
          : `<div class="reported-note-box is-empty">${icon('alert')}<div class="reported-note-text">Chưa nhập ghi chú chi tiết.</div></div>`;
        const qPreview = excerpt(plainTextFromHtml(q.question) || q.question, 160);
        return `<article class="reported-card">
          <div class="reported-card-head">
            <div class="reported-card-meta">
              ${sourceBadge}
              <span class="tag">${esc(q.topic)}</span>
              <span class="tag difficulty-${q.difficulty}">${difficultyNames[q.difficulty]}</span>
              ${groupBadge}
            </div>
            <span class="meta reported-time">${date(report.updatedAt || report.reportedAt)}</span>
          </div>
          ${noteHtml}
          <p class="reported-q-preview">${esc(qPreview)}</p>
          <div class="reported-card-actions">
            ${button('edit-report-note', 'Sửa ghi chú', 'text', `data-id="${esc(q.id)}"`)}
            ${button('resolve-reported-question', `${icon('check')} Đã xong`, 'secondary', `data-id="${esc(q.id)}" title="Đánh dấu đã xử lý và gỡ khỏi danh sách báo lỗi"`)}
            ${button('edit-reported-question', `${icon('editSquare')} Mở sửa`, 'primary', `data-id="${esc(q.id)}"`)}
          </div>
        </article>`;
      }).join('')}</div>`
    : `<div class="reported-empty">${emptyState('Chưa có câu hỏi nào bị báo lỗi', 'Khi làm bài hoặc xem lại kết quả, bấm nút “Báo lỗi” ở góc trên câu hỏi để lưu nhanh các câu sai đề, sai code hoặc sai đáp án vào đây.', '')}</div>`;
  showDialog('Câu bị báo lỗi', `<div class="reported-dialog-body">${listHtml}<div id="modal-error" role="alert"></div></div>`, button('close-dialog', 'Đóng', 'secondary'), true);
  document.querySelector('dialog.modal')?.classList.add('reported-dialog');
}

function paletteButtonMarkup(a: Attempt, i: number, currentIndex: number, review: boolean): string {
  const isAnswered = a.answers[i] !== null;
  const isReported = !!findQuestionReport(a.subjectId, a.questions[i].id);
  const stateClass = review || a.mode === 'practice'
    ? !isAnswered ? 'blank' : a.answers[i] === a.questions[i].answer ? 'correct' : 'incorrect'
    : '';
  const statusLabel = isAnswered
    ? (review || a.mode === 'practice' ? (a.answers[i] === a.questions[i].answer ? ', trả lời đúng' : ', trả lời sai') : ', đã trả lời')
    : ', chưa trả lời';
  return `<button data-action="jump" data-index="${i}" class="palette-item ${isAnswered ? 'answered' : ''} ${stateClass} ${i === currentIndex ? 'current' : ''}${isReported ? ' is-reported' : ''}" aria-label="Câu ${i + 1}${statusLabel}${a.flags[i] ? ', đã đánh dấu' : ''}${isReported ? ', đã báo lỗi' : ''}" ${i === currentIndex ? 'aria-current="step"' : ''}>${i + 1}${a.flags[i] ? '<span class="palette-flag" aria-hidden="true">⚑</span>' : ''}${isReported ? '<span class="palette-reported" aria-hidden="true" title="Đã báo lỗi">!</span>' : ''}</button>`;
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

  const layoutLocked = !review && isExamLayoutLocked();
  const lockTip = 'Đang khóa bố cục để giữ đúng vị trí ghi chú — bấm Ẩn ghi chú để chỉnh bố cục';

  const paletteEdgeTab = `<button type="button" class="exam-edge-tab exam-edge-right${paletteCollapsed ? '' : ' is-open'}${layoutLocked ? ' is-locked' : ''}" data-action="toggle-palette" title="${layoutLocked ? lockTip : (paletteCollapsed ? `Hiện tiến độ làm bài (${s.answered}/${a.questions.length})` : 'Thu gọn tiến độ làm bài')}" aria-label="${paletteCollapsed ? 'Hiện tiến độ làm bài' : 'Thu gọn tiến độ làm bài'}" aria-expanded="${!paletteCollapsed}"${layoutLocked ? ' disabled' : ''}>${icon('chevronLeft')}</button>`;

  const passageToggleBtn = group
    ? `<button type="button" class="passage-toggle-btn${layoutLocked ? ' is-locked' : ''}" data-action="toggle-passage" title="${layoutLocked ? lockTip : (passageCollapsed ? `Hiện đề bài chung (${esc(groupRangeLabel)})` : 'Thu gọn đề bài chung')}" aria-label="${passageCollapsed ? 'Hiện đề bài chung' : 'Thu gọn đề bài chung'}" aria-expanded="${!passageCollapsed}"${layoutLocked ? ' disabled' : ''}><span class="pt-icon pt-icon-open">${icon('tocList')}</span><span class="pt-icon pt-icon-close">${icon('chevronLeft')}</span></button>`
    : '';

  const currentReport = findQuestionReport(a.subjectId, q.id);
  const reportTip = currentReport
    ? (currentReport.note.trim() ? `Đã báo lỗi: ${currentReport.note.trim()} — Bấm để sửa hoặc gỡ` : 'Đã báo lỗi câu này — Bấm để thêm ghi chú hoặc gỡ')
    : 'Báo lỗi nhập liệu / sai đề cho câu hỏi này';
  const reportBtn = button(
    'report-question',
    `${icon('alert')}<span>${currentReport ? 'Đã báo lỗi' : 'Báo lỗi'}</span>`,
    currentReport ? 'flag-button report-button reported' : 'flag-button report-button',
    `title="${esc(reportTip)}" aria-pressed="${!!currentReport}"`,
  );

  const qHasNote = !review && hasAnyNoteContent(a.notes?.[q.id]);
  const noteBtn = !review ? button(
    'toggle-note-mode',
    `${icon('editSquare')}<span>${noteModeActive ? 'Đang ghi chú' : 'Ghi chú'}</span>${qHasNote ? '<i class="note-btn-dot" aria-hidden="true"></i>' : ''}`,
    `flag-button note-mode-button${noteModeActive ? ' is-active' : ''}${qHasNote ? ' has-notes' : ''}`,
    `title="${noteModeActive ? 'Khóa ghi chú để chọn đáp án bình thường' : 'Mở chế độ ghi chú / tạo textbox trên câu hỏi'}" aria-pressed="${noteModeActive}"`,
  ) : '';
  const noteVisBtn = qHasNote ? button(
    'toggle-notes-visibility',
    notesHidden ? icon('eyeOff') : icon('eye'),
    `icon-button note-vis-button${notesHidden ? '' : ' is-on'}`,
    `title="${notesHidden ? 'Hiện ghi chú của câu này' : 'Ẩn ghi chú để mở khóa chỉnh bố cục'}" aria-label="${notesHidden ? 'Hiện ghi chú' : 'Ẩn ghi chú'}" aria-pressed="${!notesHidden}"`,
  ) : '';

  const fontBtnAttrs = layoutLocked ? ` disabled title="${esc(lockTip)}"` : '';
  const questionInnerHtml = `<div class="question-top"><div class="question-meta"><strong>Câu ${index + 1}<span class="meta"> / ${a.questions.length}</span></strong>${group ? `<span class="tag tag-group">Nhóm · ${groupPos + 1}/${groupIndices.length}</span>` : ''}${questionTags(q)}</div><div class="question-tools">${button('font-smaller', 'A−', 'icon-button', `aria-label="Giảm cỡ chữ"${fontBtnAttrs}`)}${button('font-larger', 'A+', 'icon-button', `aria-label="Tăng cỡ chữ"${fontBtnAttrs}`)}${noteBtn}${noteVisBtn}${button('check-question-duplicate', 'Trùng lặp', 'flag-button', 'title="Kiểm tra & so sánh câu trùng lặp trong ngân hàng"')}${reportBtn}${!review ? button('flag', `${icon('flag')}<span>${a.flags[index] ? 'Đã đánh dấu' : 'Đánh dấu'}</span>`, a.flags[index] ? 'flag-button marked' : 'flag-button', `aria-pressed="${a.flags[index]}"`) : ''}</div></div>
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
        <div class="passage-resizer${layoutLocked ? ' is-locked' : ''}" role="separator" aria-orientation="vertical" aria-label="Kéo để chỉnh chiều ngang đề bài chung" title="${layoutLocked ? lockTip : 'Kéo để chỉnh chiều ngang · Nhấp đúp để đặt lại'}"></div>
        <section class="question-pane question-panel">${questionInnerHtml}</section>
      </div>`
    : `<section class="panel question-panel">${questionInnerHtml}</section>`;

  const paletteExamMeta = `<div class="palette-exam-meta"><div class="palette-exam-title" title="${esc(a.subject)}">${esc(a.subject)}</div><div class="palette-exam-tags"><span class="tag">${a.mode === 'exam' ? 'Thi thử' : 'Luyện tập'}</span>${review && a.submittedAt ? `<span class="meta">${date(a.submittedAt)}</span>` : ''}</div></div>`;

  return `${paletteEdgeTab}<div class="exam-workspace${paletteCollapsed ? '' : ' palette-open'}">
    ${review ? `<section class="result-banner"><div class="result-score"><strong>${s.score.toFixed(1)}</strong><span>/ 10 điểm</span></div><div class="result-stats"><div><strong>${s.correct}</strong><span>Đúng</span></div><div><strong>${s.wrong}</strong><span>Sai</span></div><div><strong>${s.blank}</strong><span>Bỏ trống</span></div><div><strong>${duration(a.submittedAt! - a.startedAt)}</strong><span>Thời gian</span></div></div>${s.wrong || s.blank ? button('retry-attempt', s.wrong ? 'Luyện lại câu sai' : 'Luyện lại câu bỏ trống', 'secondary', `data-id="${esc(a.id)}"`) : ''}</section>` : ''}
    <div class="exam-layout${group ? ' has-group' : ''}">${mainContentHtml}</div></div>
    <aside class="panel palette-panel palette-drawer${paletteCollapsed ? ' is-collapsed' : ''}" aria-hidden="${paletteCollapsed}"><details class="palette-details" open><summary>Danh sách câu <span>${s.answered}/${a.questions.length}</span></summary><div class="palette-content">${paletteExamMeta}<div class="palette-heading"><h2>Tiến độ làm bài</h2><span>${s.answered}/${a.questions.length}</span></div><div class="progress-track"><div style="width:${s.answered / a.questions.length * 100}%"></div></div><div class="palette-filters">${[['all', 'Tất cả'], [review ? 'wrong' : 'blank', review ? 'Câu sai' : 'Chưa làm'], [review ? 'blank' : 'flagged', review ? 'Bỏ trống' : 'Đánh dấu']].map(([key, label]) => `<button data-action="palette-filter" data-value="${key}" class="${questionFilter === key ? 'active' : ''}" aria-pressed="${questionFilter === key}">${label}</button>`).join('')}</div><div class="question-palette">${renderPaletteMarkup(a, visible, index, review)}</div><div class="palette-legend">${review || a.mode === 'practice' ? '<span><i class="legend correct"></i>Đúng</span><span><i class="legend incorrect"></i>Sai</span>' : '<span><i class="legend answered"></i>Đã làm</span>'}<span><i class="legend current"></i>Đang xem</span><span>⚑ Đánh dấu</span></div>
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
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target as HTMLElement | null;
    if (!(target instanceof HTMLInputElement)) return;
    if (!['text', 'number', 'url', 'email'].includes(target.type)) return;
    const primaryBtn = dialog.querySelector<HTMLButtonElement>('.modal-footer button.primary:not(:disabled)');
    if (primaryBtn && !primaryBtn.closest('[hidden]')) {
      event.preventDefault();
      primaryBtn.click();
    }
  });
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
  activePackWorkspace?.destroy();
  activePackWorkspace = null;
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
      <section class="settings-section">
        <h3>Làm bài và xác nhận</h3>
        <label class="switch-row"><span>Nhớ thời gian cho lần sau</span><input id="remember-duration" type="checkbox"${checked(rememberDuration)}></label>
        <label class="switch-row form-row"><span>Hỏi lại trước khi xóa câu hỏi</span><input id="confirm-question-delete" type="checkbox"${checked(data.preferences?.confirmQuestionDelete !== false)}></label>
      </section>
    </div>
    <div class="settings-col">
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
  </div><div id="modal-error" role="alert"></div>`, '', true);
  document.querySelector('dialog.modal')?.classList.add('preferences-dialog');
}

type DraftSubQuestion = {
  id: string;
  difficulty: Difficulty;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  vars: string;
};

let editorWorkspaceMode: 'single' | 'group' = 'single';
let groupDraftSubs: DraftSubQuestion[] = [];
let groupActiveSubIndex = 0;

function emptyDraftSub(id?: string): DraftSubQuestion {
  return {
    id: id ?? crypto.randomUUID(),
    difficulty: 'medium',
    question: '',
    options: ['', '', '', ''],
    answer: 0,
    explanation: '',
    vars: '',
  };
}

function syncSelectDisplay(selectId: string, value: string) {
  const select = document.querySelector<HTMLSelectElement>(`#${selectId}`);
  if (!select) return;
  select.value = value;
  const label = select.closest('.cselect')?.querySelector<HTMLElement>('.cs-label');
  if (label) label.textContent = select.selectedOptions[0]?.textContent ?? '';
}

function captureCurrentSubFromDom() {
  if (!activeQuestionEditor || !groupDraftSubs[groupActiveSubIndex]) return;
  const values = activeQuestionEditor.getValues();
  const difficulty = (document.querySelector<HTMLSelectElement>('#question-difficulty')?.value ?? 'medium') as Difficulty;
  const answer = Number(document.querySelector<HTMLInputElement>('input[name="question-answer"]:checked')?.value ?? 0);
  const vars = document.querySelector<HTMLTextAreaElement>('#question-vars')?.value ?? '';
  groupDraftSubs[groupActiveSubIndex] = {
    ...groupDraftSubs[groupActiveSubIndex],
    difficulty,
    question: values.question,
    options: values.options,
    answer,
    explanation: values.explanation,
    vars,
  };
}

function isDraftSubFilled(sub: DraftSubQuestion): boolean {
  const filledOpts = sub.options.filter(o => !isRichHtmlEmpty(o)).length;
  return !isRichHtmlEmpty(sub.question) && filledOpts >= 2;
}

function renderEditorSubBar() {
  const bar = document.querySelector<HTMLElement>('#editor-sub-bar');
  if (!bar) return;
  const activeSubjectId = editingGroup?.subjectId ?? editingQuestion?.subjectId ?? subjectId;
  const pills = groupDraftSubs.map((sub, idx) => {
    const active = idx === groupActiveSubIndex;
    const filled = isDraftSubFilled(sub);
    const reported = !!findQuestionReport(activeSubjectId, sub.id);
    return `<button type="button" class="editor-sub-pill${active ? ' is-active' : ''}${filled ? ' is-filled' : ''}${reported ? ' is-reported' : ''}" data-action="editor-select-sub" data-index="${idx}" aria-pressed="${active}"${reported ? ' title="Câu con này đang bị báo lỗi"' : ''}><span class="editor-sub-dot" aria-hidden="true"></span><span>Câu ${idx + 1}</span>${reported ? '<span class="editor-sub-report-mark" aria-hidden="true">!</span>' : ''}</button>`;
  }).join('');
  bar.innerHTML = `<div class="editor-sub-pills" role="tablist" aria-label="Danh sách câu hỏi con">${pills}</div>
    <div class="editor-sub-actions">
      ${button('editor-add-sub', `${icon('plus')} Thêm câu con`, 'secondary editor-sub-add-btn')}
      ${button('editor-remove-sub', icon('trash'), 'icon-button danger', `title="Xóa câu con đang chọn" aria-label="Xóa câu con đang chọn"${groupDraftSubs.length <= 1 ? ' disabled' : ''}`)}
    </div>`;
  const saveBtn = document.querySelector<HTMLButtonElement>('dialog.modal [data-action="save-question"]');
  if (saveBtn && editorWorkspaceMode === 'group') {
    saveBtn.textContent = `Lưu nhóm (${groupDraftSubs.length} câu)`;
  }
}

function loadSubIntoDom(index: number) {
  const clamped = Math.max(0, Math.min(index, groupDraftSubs.length - 1));
  groupActiveSubIndex = clamped;
  const sub = groupDraftSubs[clamped];
  if (!sub || !activeQuestionEditor) return;
  activeQuestionEditor.setSubValues({
    question: sub.question,
    options: sub.options,
    explanation: sub.explanation,
  });
  syncSelectDisplay('question-difficulty', sub.difficulty);
  document.querySelectorAll<HTMLInputElement>('input[name="question-answer"]').forEach(radio => {
    radio.checked = Number(radio.value) === sub.answer;
  });
  const varsEl = document.querySelector<HTMLTextAreaElement>('#question-vars');
  if (varsEl) varsEl.value = sub.vars;
  const labelEl = document.querySelector<HTMLElement>('#editor-question-label');
  if (labelEl) labelEl.textContent = editorWorkspaceMode === 'group' ? `Câu hỏi con ${clamped + 1}` : 'Câu hỏi';
  const preview = document.querySelector<HTMLElement>('#editor-preview');
  if (preview) preview.hidden = true;
  renderEditorSubBar();
}

function syncWorkspaceModeUI() {
  const root = document.querySelector<HTMLElement>('#question-editor');
  if (!root) return;
  const isGroup = editorWorkspaceMode === 'group';
  root.classList.toggle('is-group-mode', isGroup);
  const groupDrawer = root.querySelector<HTMLElement>('.editor-group-drawer');
  if (groupDrawer) groupDrawer.setAttribute('aria-hidden', String(!isGroup));
  const singleGroupRow = root.querySelector<HTMLElement>('.editor-group-row');
  if (singleGroupRow) singleGroupRow.hidden = isGroup;
  const topicLabel = root.querySelector<HTMLElement>('#editor-topic-label');
  if (topicLabel) topicLabel.textContent = isGroup ? 'Chủ đề chung' : 'Chủ đề';
  const qLabel = root.querySelector<HTMLElement>('#editor-question-label');
  if (qLabel) qLabel.textContent = isGroup ? `Câu hỏi con ${groupActiveSubIndex + 1}` : 'Câu hỏi';
  document.querySelectorAll<HTMLElement>('.editor-mode-tabs .pack-ws-tab').forEach(btn => {
    const active = (btn.dataset.action === 'editor-mode-group') === isGroup;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  const saveBtn = document.querySelector<HTMLButtonElement>('dialog.modal [data-action="save-question"]');
  if (saveBtn) {
    saveBtn.textContent = isGroup ? `Lưu nhóm (${groupDraftSubs.length} câu)` : 'Lưu câu hỏi';
  }
  const preview = document.querySelector<HTMLElement>('#editor-preview');
  if (preview) preview.hidden = true;
  document.querySelector('#modal-error')?.replaceChildren();
  if (isGroup) renderEditorSubBar();
}

function subjectGroupSummaries(subject: Subject): Array<{ group: QuestionGroup; count: number; topic: string; label: string }> {
  const map = new Map<string, { group: QuestionGroup; count: number; topic: string }>();
  for (const q of subject.questions) {
    if (!q.group?.id) continue;
    const existing = map.get(q.group.id);
    if (existing) existing.count += 1;
    else map.set(q.group.id, { group: q.group, count: 1, topic: q.topic });
  }
  return [...map.values()].map(entry => {
    const rawTitle = entry.group.title?.trim() || plainTextFromHtml(entry.group.passage).trim();
    const shortTitle = rawTitle.length > 64 ? `${rawTitle.slice(0, 61)}…` : (rawTitle || 'Nhóm chưa đặt tên');
    return { ...entry, label: `${shortTitle} (${entry.count} câu)` };
  });
}

function injectEditorModeTabs(active: 'single' | 'group') {
  const heading = document.querySelector<HTMLElement>('dialog.modal .modal-heading');
  const closeBtn = heading?.querySelector<HTMLElement>('[data-action="close-dialog"]');
  if (!heading || !closeBtn) return;
  heading.querySelector('.editor-mode-tabs')?.remove();
  const tabs = document.createElement('div');
  tabs.className = 'pack-ws-tabs editor-mode-tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Chế độ nhập câu hỏi');
  tabs.innerHTML = `<button type="button" class="pack-ws-tab${active === 'single' ? ' is-active' : ''}" data-action="editor-mode-single" role="tab" aria-selected="${active === 'single'}">Câu hỏi đơn</button><button type="button" class="pack-ws-tab${active === 'group' ? ' is-active' : ''}" data-action="editor-mode-group" role="tab" aria-selected="${active === 'group'}">Nhóm câu hỏi</button>`;
  heading.insertBefore(tabs, closeBtn);
}

function openQuestionWorkspace(params: { mode: 'single' | 'group'; questionId?: string; groupId?: string; focusQuestionId?: string; examSetId?: string }) {
  const subject = currentSubject();
  if (!subject) throw new Error('Hãy chọn môn học.');

  const targetExamSet = params.examSetId
    ? (data.preferences?.examSets ?? []).find(es => es.id === params.examSetId && es.subjectId === subject.id)
    : undefined;
  const sourceQuestions = targetExamSet ? targetExamSet.questions : subject.questions;

  const isEditSingle = params.questionId !== undefined;
  const isEditGroup = params.groupId !== undefined;
  const isCreateNew = !isEditSingle && !isEditGroup;

  let originalQuestion: Question | null = null;
  let existingGroup: QuestionGroup | undefined;
  let initialTopic = '';
  let initialPassageHtml = '';
  let initialSubIndex = 0;

  if (isEditSingle) {
    const found = sourceQuestions.find(q => q.id === params.questionId);
    if (!found) throw new Error('Không tìm thấy câu hỏi.');
    originalQuestion = found;
    initialTopic = found.topic;
    const fields = legacyQuestionToEditorFields(found);
    groupDraftSubs = [{
      id: found.id,
      difficulty: found.difficulty,
      question: fields.question,
      options: fields.options,
      answer: found.answer,
      explanation: fields.explanation,
      vars: found.dynamic?.vars.join('\n') ?? '',
    }];
    editingQuestion = { subjectId, examSetId: targetExamSet?.id, id: found.id, original: structuredClone(found) };
    editingGroup = null;
  } else if (isEditGroup) {
    const members = sourceQuestions
      .filter(q => q.group?.id === params.groupId)
      .sort((a, b) => (a.group?.order ?? 0) - (b.group?.order ?? 0));
    if (!members.length) throw new Error('Không tìm thấy nhóm câu hỏi.');
    existingGroup = members[0].group;
    initialTopic = members[0].topic;
    initialPassageHtml = existingGroup ? legacyGroupToPassageHtml(existingGroup) : '';
    groupDraftSubs = members.map(m => {
      const fields = legacyQuestionToEditorFields(m);
      return {
        id: m.id,
        difficulty: m.difficulty,
        question: fields.question,
        options: fields.options,
        answer: m.answer,
        explanation: fields.explanation,
        vars: m.dynamic?.vars.join('\n') ?? '',
      };
    });
    if (params.focusQuestionId) {
      const focusIdx = groupDraftSubs.findIndex(sub => sub.id === params.focusQuestionId);
      if (focusIdx >= 0) initialSubIndex = focusIdx;
    }
    editingQuestion = null;
    editingGroup = { subjectId, examSetId: targetExamSet?.id, groupId: params.groupId!, originalIds: members.map(m => m.id) };
  } else {
    const first = emptyDraftSub();
    groupDraftSubs = params.mode === 'group' ? [first, emptyDraftSub()] : [first];
    editingQuestion = { subjectId, id: first.id, original: null };
    editingGroup = { subjectId, groupId: null, originalIds: [] };
  }

  editorWorkspaceMode = params.mode;
  groupActiveSubIndex = initialSubIndex;
  const activeSub = groupDraftSubs[groupActiveSubIndex];
  const groups = subjectGroupSummaries(subject);
  const currentGroupId = originalQuestion?.group?.id ?? '';
  const groupOptionsHtml = `<option value=""${selected('', currentGroupId)}>Không thuộc nhóm (Câu hỏi đơn)</option>`
    + groups.map(g => `<option value="${esc(g.group.id)}"${selected(g.group.id, currentGroupId)}>${esc(g.label)}</option>`).join('')
    + (isCreateNew ? `<option value="__new__">+ Tạo nhóm câu hỏi mới (Đề bài chung)…</option>` : '');

  const linkedReports = groupDraftSubs
    .map((sub, idx) => ({ idx, report: findQuestionReport(subject.id, sub.id) }))
    .filter((entry): entry is { idx: number; report: QuestionReport } => !!entry.report);
  const reportBannerHtml = linkedReports.length
    ? `<div class="editor-report-banner" role="note">
        <div class="editor-report-banner-main">
          <div class="editor-report-banner-head">${icon('alert')}<strong>Báo lỗi đã ghi nhận${targetExamSet ? ` · Đề: ${esc(targetExamSet.name)}` : ''}</strong></div>
          <div class="editor-report-banner-notes">${linkedReports.map(({ idx, report }) => {
            const prefix = editorWorkspaceMode === 'group' ? `<strong>Câu con ${idx + 1}:</strong> ` : '';
            const text = report.note.trim() ? esc(report.note.trim()).replace(/\r?\n/g, '<br>') : '<em>Chưa nhập ghi chú chi tiết.</em>';
            return `<div class="editor-report-note-line">${prefix}${text}</div>`;
          }).join('')}</div>
        </div>
        <label class="editor-resolve-report-check"><input id="editor-resolve-report" type="checkbox" checked><span>Đánh dấu đã sửa (gỡ báo lỗi) khi lưu</span></label>
      </div>`
    : '';

  const dialogTitle = isEditSingle
    ? (targetExamSet ? `Sửa câu hỏi · ${esc(targetExamSet.name)}` : 'Sửa câu hỏi')
    : isEditGroup
      ? (targetExamSet ? `Sửa nhóm câu hỏi · ${esc(targetExamSet.name)}` : 'Sửa nhóm câu hỏi')
      : 'Thêm câu hỏi';
  const saveLabel = editorWorkspaceMode === 'group' ? `Lưu nhóm (${groupDraftSubs.length} câu)` : 'Lưu câu hỏi';

  showDialog(dialogTitle, `<div id="question-editor" class="editor-layout${editorWorkspaceMode === 'group' ? ' is-group-mode' : ''}">
    <div class="editor-main-col">
      ${reportBannerHtml}
      <div class="editor-group-drawer" aria-hidden="${editorWorkspaceMode !== 'group'}">
        <div class="editor-group-drawer-inner">
          <div class="editor-group-box">
            <div class="editor-group-box-head">
              <span class="rt-field-label">Đề bài chung (Passage / Ngữ cảnh)</span>
              <label class="editor-shuffle-chip"><input id="group-shuffle-subs" type="checkbox"${checked(!!existingGroup?.shuffleSubQuestions)}><span>Trộn thứ tự câu con</span></label>
            </div>
            <label class="editor-group-title-field"><input id="group-title" value="${esc(existingGroup?.title ?? '')}" placeholder="Tiêu đề nhóm (tùy chọn) — VD: Bài 1 — Static vs Dynamic Scoping" maxlength="160"></label>
            <div id="rt-passage" class="rt-surface rt-surface-main rt-surface-passage"></div>
          </div>
          <div id="editor-sub-bar" class="editor-sub-bar"></div>
        </div>
      </div>

      <div class="import-target">
        <label><span id="editor-topic-label">${editorWorkspaceMode === 'group' ? 'Chủ đề chung' : 'Chủ đề'}</span><input id="question-topic" value="${esc(initialTopic)}" maxlength="160"></label>
        <label>Độ khó<select id="question-difficulty">${Object.entries(difficultyNames).map(([key, name]) => `<option value="${key}"${selected(key, activeSub.difficulty)}>${name}</option>`).join('')}</select></label>
      </div>

      <div class="form-row editor-group-row"${editorWorkspaceMode === 'group' ? ' hidden' : ''}>
        <label>Nhóm câu hỏi (tùy chọn)<select id="question-group-select" aria-label="Chọn nhóm câu hỏi">${groupOptionsHtml}</select></label>
      </div>

      <div class="form-row rt-field"><span id="editor-question-label" class="rt-field-label">${editorWorkspaceMode === 'group' ? `Câu hỏi con ${groupActiveSubIndex + 1}` : 'Câu hỏi'}</span><div id="rt-question" class="rt-surface rt-surface-main"></div></div>
      <fieldset class="editor-options"><legend>Đáp án · Chọn đáp án đúng</legend>${activeSub.options.map((_, index) => `<div class="editor-option"><input type="radio" name="question-answer" value="${index}"${checked(index === activeSub.answer)} aria-label="Đáp án đúng ${String.fromCharCode(65 + index)}"><span class="editor-option-letter">${String.fromCharCode(65 + index)}</span><div class="rt-surface rt-surface-option" data-rt-option="${index}" aria-label="Nội dung đáp án ${String.fromCharCode(65 + index)}"></div></div>`).join('')}</fieldset>
      <div class="form-row rt-field"><span class="rt-field-label">Giải thích</span><div id="rt-explanation" class="rt-surface rt-surface-main"></div></div>
      <div class="form-row editor-dynamic-section">
        <button type="button" class="bank-answer-toggle${activeSub.vars ? ' is-open' : ''}" data-action="toggle-dynamic-vars" aria-expanded="${activeSub.vars ? 'true' : 'false'}">${bankChevronSvg}<span>Biến câu động</span></button>
        <div class="editor-dynamic-drawer${activeSub.vars ? ' is-open' : ''}" aria-hidden="${activeSub.vars ? 'false' : 'true'}">
          <div class="editor-dynamic-inner">
            <label>Mỗi dòng một khai báo<textarea id="question-vars" spellcheck="false" placeholder="Để trống cho câu thường">${esc(activeSub.vars)}</textarea></label>
          </div>
        </div>
      </div>
      <section id="editor-preview" hidden aria-live="polite"></section><div id="modal-error" role="alert"></div>
    </div>
    <aside id="rt-sidebar" class="rt-sidebar" aria-label="Công cụ định dạng và chèn nội dung"></aside>
  </div>`,
    button('close-dialog', 'Hủy') + button('preview-question', 'Xem trước') + button('save-question', saveLabel, 'primary'), true);

  document.querySelector('dialog.modal')?.classList.add('editor-dialog');
  if (isCreateNew) injectEditorModeTabs(editorWorkspaceMode);
  if (editorWorkspaceMode === 'group') renderEditorSubBar();

  const groupSelect = document.querySelector<HTMLSelectElement>('#question-group-select');
  groupSelect?.addEventListener('change', () => {
    const val = groupSelect.value;
    if (val === '__new__') {
      syncSelectDisplay('question-group-select', '');
      captureCurrentSubFromDom();
      if (groupDraftSubs.length < 2) groupDraftSubs.push(emptyDraftSub());
      editorWorkspaceMode = 'group';
      syncWorkspaceModeUI();
      return;
    }
    if (val) {
      const topicInput = document.querySelector<HTMLInputElement>('#question-topic');
      const matched = groups.find(g => g.group.id === val);
      if (topicInput && !topicInput.value.trim() && matched?.topic) {
        topicInput.value = matched.topic;
      }
    }
  });

  const container = document.querySelector<HTMLElement>('#question-editor')!;
  const activeFont = data.preferences?.fontFamily ?? preference('font-family', DEFAULT_FONT_FAMILY);
  activeQuestionEditor = mountQuestionEditor({
    container,
    initial: {
      passage: initialPassageHtml,
      question: activeSub.question,
      options: activeSub.options,
      explanation: activeSub.explanation,
    },
    customFonts: data.preferences?.customFonts ?? [],
    defaultFontFamily: activeFont,
    onChange: () => {
      document.querySelector('#modal-error')?.replaceChildren();
      const preview = document.querySelector<HTMLElement>('#editor-preview');
      if (preview) preview.hidden = true;
      if (editorWorkspaceMode === 'group') {
        captureCurrentSubFromDom();
        const activePill = document.querySelector<HTMLElement>(`.editor-sub-pill[data-index="${groupActiveSubIndex}"]`);
        if (activePill && groupDraftSubs[groupActiveSubIndex]) {
          activePill.classList.toggle('is-filled', isDraftSubFilled(groupDraftSubs[groupActiveSubIndex]));
        }
      }
    },
  });
}

function questionEditor(id?: string) {
  openQuestionWorkspace({ mode: 'single', questionId: id });
}

function groupEditor(groupId?: string) {
  openQuestionWorkspace({ mode: 'group', groupId });
}

function editorQuestion(): Question {
  const vars = field('question-vars').split('\n').map(line => line.trim()).filter(Boolean);
  const values = activeQuestionEditor!.getValues();
  const groupSelectVal = (document.querySelector<HTMLSelectElement>('#question-group-select')?.value ?? '').trim();
  let resolvedGroup: QuestionGroup | undefined;
  if (groupSelectVal && groupSelectVal !== '__new__') {
    const subject = currentSubject();
    const members = subject?.questions.filter(q => q.group?.id === groupSelectVal) ?? [];
    const baseGroup = editingQuestion?.original?.group?.id === groupSelectVal
      ? editingQuestion.original.group
      : members[0]?.group;
    if (baseGroup) {
      const keepOrder = editingQuestion?.original?.group?.id === groupSelectVal
        ? editingQuestion.original.group.order
        : (members.reduce((max, q) => Math.max(max, q.group?.order ?? -1), -1) + 1);
      resolvedGroup = { ...structuredClone(baseGroup), order: keepOrder };
    }
  }
  const [question] = normalizeQuestions([{
    id: editingQuestion!.id, topic: field('question-topic'), difficulty: field('question-difficulty'),
    question: values.question, explanation: values.explanation,
    options: values.options,
    answer: Number(document.querySelector<HTMLInputElement>('input[name="question-answer"]:checked')?.value),
    contentVersion: 2,
    dynamic: vars.length ? { vars } : undefined,
    ...(resolvedGroup ? { group: resolvedGroup } : {}),
  }]);
  return question;
}

function collectUnifiedGroupQuestions(): Question[] {
  captureCurrentSubFromDom();
  const title = field('group-title').trim();
  const topic = field('question-topic').trim() || 'Chủ đề chung';
  const passage = activeQuestionEditor?.getValues().passage ?? '';
  const shuffleSubQuestions = !!document.querySelector<HTMLInputElement>('#group-shuffle-subs')?.checked;
  if (isRichHtmlEmpty(passage)) throw new Error('Vui lòng nhập Đề bài chung (Passage) cho nhóm câu hỏi.');
  if (!groupDraftSubs.length) throw new Error('Nhóm cần có ít nhất một câu hỏi con.');
  const gid = editingGroup?.groupId ?? crypto.randomUUID();
  const built: Question[] = [];
  for (let idx = 0; idx < groupDraftSubs.length; idx++) {
    const sub = groupDraftSubs[idx];
    const vars = sub.vars.split('\n').map(line => line.trim()).filter(Boolean);
    try {
      const [normalized] = normalizeQuestions([{
        id: sub.id || crypto.randomUUID(),
        topic,
        difficulty: sub.difficulty,
        question: sub.question,
        options: sub.options,
        answer: sub.answer,
        explanation: isRichHtmlEmpty(sub.explanation) ? '<p>Chưa có giải thích trong tài liệu.</p>' : sub.explanation,
        contentVersion: 2,
        dynamic: vars.length ? { vars } : undefined,
        group: {
          id: gid,
          ...(title ? { title } : {}),
          passage,
          contentVersion: 2,
          order: idx,
          ...(shuffleSubQuestions ? { shuffleSubQuestions: true } : {}),
        },
      }]);
      built.push(normalized);
    } catch (err) {
      loadSubIntoDom(idx);
      throw new Error(`Câu con ${idx + 1}: ${(err as Error).message}`);
    }
  }
  return built;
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
    `<div class="catalog-toolbar">
      <label class="search-field">${icon('search')}<input id="catalog-search" type="search" placeholder="${kind === 'subject' ? 'Tìm tên môn học' : 'Tìm tên chủ đề'}" aria-label="Tìm kiếm"></label>
      <div class="history-sort-wrap catalog-sort-wrap">${historySortSvg}<select id="catalog-sort-select" class="bank-filter-select history-sort-select" aria-label="Sắp xếp danh sách">
        <option value="az"${selected('az', catalogOrder)}>Tên A → Z</option>
        <option value="za"${selected('za', catalogOrder)}>Tên Z → A</option>
        <option value="newest"${selected('newest', catalogOrder)}>Mới nhất</option>
        <option value="oldest"${selected('oldest', catalogOrder)}>Cũ nhất</option>
      </select></div>
      ${manage ? button('create-catalog', `${icon('plus')} ${kind === 'subject' ? 'Thêm môn' : 'Thêm chủ đề'}`, 'primary bank-add-btn') : ''}
    </div>
    ${kind === 'topic' ? `<div class="catalog-selection">${button('topics-all', 'Chọn tất cả', 'text')}${button('topics-none', 'Bỏ chọn', 'text')}</div>` : ''}
    <div id="catalog-results"></div>`,
    kind === 'topic'
      ? (manage ? button('open-move-topics', 'Chuyển môn cho chủ đề đã chọn', 'secondary') : '') + button('close-dialog', 'Hủy') + button('apply-topics', 'Áp dụng', 'primary')
      : '', true);
  document.querySelector('dialog.modal')?.classList.add('catalog-dialog');
  document.querySelector<HTMLSelectElement>('#catalog-sort-select')?.addEventListener('change', event => {
    const val = (event.target as HTMLSelectElement).value as typeof catalogOrder;
    catalogOrder = val;
    renderCatalogResults();
  });
  renderCatalogResults();
}
function renderCatalogResults() {
  const search = nameKey(field('catalog-search'));
  const items = catalogItems().filter(item => nameKey(item.name).includes(search));
  items.sort((a, b) => catalogOrder === 'az' ? a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }) : catalogOrder === 'za' ? b.name.localeCompare(a.name, 'vi', { numeric: true, sensitivity: 'base' }) : (catalogOrder === 'newest' ? -1 : 1) * ((a.createdAt ?? 0) - (b.createdAt ?? 0)));
  const manage = view === 'bank';
  document.querySelector('#catalog-results')!.innerHTML = `<p class="hint catalog-count">${items.length} ${catalogKind === 'subject' ? 'môn' : 'chủ đề'}</p><div class="subject-picker-list">
    ${view === 'history' && catalogKind === 'subject' ? button('pick-subject', 'Tất cả môn học', 'secondary', 'data-id=""') : ''}
    ${items.map(item => {
    const count = catalogKind === 'topic' ? currentSubject()!.questions.filter(q => q.topic === item.name).length : data.subjects.find(s => s.id === item.id)?.questions.length;
    const label = `<span><strong>${esc(item.name)}</strong><small>${count !== undefined ? count + ' câu · ' : ''}${date(item.createdAt ?? 0)}</small></span>`;
    const pick = catalogKind === 'topic' ? `<label class="catalog-topic-choice"><input type="checkbox" data-topic-select="${esc(item.name)}"${checked(topicDraft.has(item.name))}>${label}</label>` : button('pick-subject', label, 'catalog-pick', `data-id="${esc(item.id)}" aria-pressed="${item.id === (view === 'history' ? historySubjectId : subjectId)}"`);
    return `<div class="catalog-row">${pick}${manage ? `<div class="catalog-row-actions">${button('rename-catalog', bankEditSvg, 'icon-button bank-edit-icon', `data-id="${esc(item.id)}" title="Sửa tên" aria-label="Sửa tên ${esc(item.name)}"`)}${button('delete-catalog', icon('trash'), 'icon-button danger', `data-id="${esc(item.id)}" title="Xóa" aria-label="Xóa ${esc(item.name)}"`)}</div>` : ''}</div>`;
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
  if (noteLayoutTransitionTimer !== null) {
    window.clearTimeout(noteLayoutTransitionTimer);
    noteLayoutTransitionTimer = null;
  }
  noteModeActive = false;
  notesHidden = false;
  await commit(draft => {
    const a = draft.active;
    if (!a || a.id !== activeId) return;
    a.submittedAt = a.deadline && Date.now() >= a.deadline ? a.deadline : Date.now();
    // Release ephemeral scratch notes when the exam finishes
    delete a.notes;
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

async function navigateQuestion(index: number, fromPalette = false) {
  const a = view === 'review' ? data.history.find(a => a.id === reviewId) : data.active;
  if (!a || index < 0 || index >= a.questions.length) return;
  if (noteLayoutTransitionTimer !== null) {
    window.clearTimeout(noteLayoutTransitionTimer);
    noteLayoutTransitionTimer = null;
  }
  noteModeActive = false;
  if (view === 'review') {
    reviewIndex = index;
  } else {
    const nextQ = a.questions[index];
    const savedNote = nextQ ? a.notes?.[nextQ.id] : undefined;
    if (savedNote && hasAnyNoteContent(savedNote) && savedNote.layout) {
      notesHidden = !layoutMatchesSnapshot(savedNote.layout, !!nextQ.group?.id);
    } else {
      notesHidden = false;
    }
    await activeChange(a => { a.current = index; });
  }
  render();
  if (!fromPalette) {
    root.querySelector<HTMLElement>('.palette-item.current')?.scrollIntoView({ block: 'nearest' });
    const headerH = root.querySelector<HTMLElement>('.app-header')?.offsetHeight ?? 88;
    const panel = root.querySelector<HTMLElement>('.exam-split-card, .question-panel');
    if (panel) {
      const top = panel.getBoundingClientRect().top;
      if (top < headerH) {
        window.scrollTo({ top: Math.max(0, window.scrollY + top - headerH - 12), behavior: 'instant' });
      }
    }
  }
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
    case 'scroll-top': window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'error-log-filter': {
      const mode = element.dataset.filter === 'unread' ? 'unread' : 'all';
      errorLogFilter = mode;
      document.querySelectorAll<HTMLElement>('.error-log-tabs .pack-ws-tab').forEach(btn => {
        const active = btn.dataset.filter === mode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      renderErrorLogBody();
      break;
    }
    case 'copy-all-notices': {
      const notices = [...(data.notifications ?? [])].sort((left, right) => right.time - left.time);
      if (!notices.length) break;
      const lines = notices.map((n, i) => `${i + 1}. [${date(n.time)}] ${n.operation}${n.count > 1 ? ` (×${n.count})` : ''}\n   - Lỗi: ${n.reason}${n.question ? `\n   - Câu hỏi: ${n.question.subjectName} / ${n.question.topic} (${n.question.questionId})` : ''}`);
      await navigator.clipboard.writeText(`# Exam Studio v${appVersion} — Error Log (${notices.length})\n\n${lines.join('\n\n')}`);
      notify(`Đã sao chép ${notices.length} mục nhật ký lỗi.`);
      break;
    }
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
    case 'home': view = 'dashboard'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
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
      closeDialog();
      render();
      notify('Đã xóa mã đề.');
      break;
    case 'exam-presets': examPresetsDialog(); break;
    case 'view-exam-preset': {
      const preset = data.preferences?.examPresets?.find(item => item.id === id && item.subjectId === subjectId);
      if (preset) viewExamPresetDialog(preset);
      break;
    }
    case 'edit-exam-preset': {
      const preset = data.preferences?.examPresets?.find(item => item.id === id && item.subjectId === subjectId);
      if (id && !preset) throw new Error('Mẫu đề này không còn tồn tại.');
      editExamPresetDialog(preset);
      break;
    }
    case 'barem-add-rule': {
      if (baremDraft && baremDraft.rules.length < 60) {
        baremDraft.rules.push({ topic: '*', difficulty: '*', count: 1 });
        renderBaremEditorRows();
      }
      break;
    }
    case 'barem-remove-rule': {
      if (baremDraft && baremDraft.rules.length > 1) {
        baremDraft.rules.splice(Number(element.dataset.index), 1);
        renderBaremEditorRows();
      }
      break;
    }
    case 'save-exam-preset': {
      const name = field('exam-preset-name').trim();
      const targetId = subjectId;
      if (!name || name.length > 80) throw new Error('Nhập tên Barem từ 1 đến 80 ký tự.');
      const draftRules = baremDraft ? structuredClone(baremDraft.rules) : structuredClone(settings.rules);
      const totalCount = draftRules.reduce((sum, r) => sum + r.count, 0);
      if (totalCount <= 0) throw new Error('Tổng số câu trong Barem phải lớn hơn 0.');
      const snapshot: ExamSettings = {
        count: totalCount,
        duration: baremDraft ? baremDraft.duration : settings.duration,
        mode: baremDraft ? baremDraft.mode : settings.mode,
        shuffleQuestions: baremDraft ? baremDraft.shuffleQuestions : settings.shuffleQuestions,
        shuffleOptions: baremDraft ? baremDraft.shuffleOptions : settings.shuffleOptions,
        advanced: true,
        rules: draftRules,
      };
      if (!validExamSettings(snapshot)) throw new Error('Kiểm tra lại số câu, thời gian và các dòng phân bố trước khi lưu.');
      await commit(draft => {
        subjectById(draft, targetId);
        const presets = ensurePreferences(draft).examPresets ??= [];
        if (presets.some(item => item.subjectId === targetId && item.id !== id && nameKey(item.name) === nameKey(name))) throw new Error('Môn này đã có Barem cùng tên.');
        const index = presets.findIndex(item => item.id === id && item.subjectId === targetId);
        if (id && index < 0) throw new Error('Barem mẫu này không còn tồn tại.');
        const preset = { id: id || crypto.randomUUID(), subjectId: targetId, name, settings: snapshot };
        if (index < 0) presets.push(preset);
        else presets[index] = preset;
      });
      baremDraft = null;
      closeDialog();
      render();
      notify(`Đã lưu Barem “${name}” (${totalCount} câu).`);
      break;
    }
    case 'apply-exam-preset': {
      data = await readData();
      const preset = data.preferences?.examPresets?.find(item => item.id === id && item.subjectId === subjectId);
      if (!preset || !currentSubject()) throw new Error('Mẫu hoặc môn học này không còn tồn tại.');
      settings = structuredClone(preset.settings);
      setupTab = settings.advanced ? 'topics' : 'simple';
      studyTopic = preset.topic === undefined ? null : { subjectId, name: preset.topic };
      setupFeedback = null;
      closeDialog();
      render();
      notify(`Đã áp dụng Barem “${preset.name}”.`);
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
      closeDialog();
      render();
      notify('Đã xóa Barem mẫu.');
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
    case 'editor-mode-single': {
      requireBank();
      if (editorWorkspaceMode === 'single') break;
      captureCurrentSubFromDom();
      editorWorkspaceMode = 'single';
      syncWorkspaceModeUI();
      break;
    }
    case 'editor-mode-group': {
      requireBank();
      if (editorWorkspaceMode === 'group') break;
      captureCurrentSubFromDom();
      if (groupDraftSubs.length < 2) groupDraftSubs.push(emptyDraftSub());
      editorWorkspaceMode = 'group';
      syncWorkspaceModeUI();
      break;
    }
    case 'editor-select-sub': {
      const idx = Number(element.dataset.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= groupDraftSubs.length || idx === groupActiveSubIndex) break;
      captureCurrentSubFromDom();
      loadSubIntoDom(idx);
      break;
    }
    case 'editor-add-sub': {
      if (groupDraftSubs.length >= 15) throw new Error('Mỗi nhóm hỗ trợ tối đa 15 câu hỏi con.');
      captureCurrentSubFromDom();
      groupDraftSubs.push(emptyDraftSub());
      loadSubIntoDom(groupDraftSubs.length - 1);
      activeQuestionEditor?.focusQuestion();
      break;
    }
    case 'editor-remove-sub': {
      if (groupDraftSubs.length <= 1) throw new Error('Nhóm cần giữ lại ít nhất 1 câu hỏi con.');
      groupDraftSubs.splice(groupActiveSubIndex, 1);
      loadSubIntoDom(Math.min(groupActiveSubIndex, groupDraftSubs.length - 1));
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
      if (editorWorkspaceMode === 'group') {
        captureCurrentSubFromDom();
        const sub = groupDraftSubs[groupActiveSubIndex];
        const title = field('group-title').trim();
        const passage = activeQuestionEditor?.getValues().passage ?? '';
        const previewGroup: QuestionGroup = {
          id: editingGroup?.groupId ?? 'preview-group',
          ...(title ? { title } : {}),
          passage,
          contentVersion: 2,
          order: groupActiveSubIndex,
        };
        const vars = sub.vars.split('\n').map(line => line.trim()).filter(Boolean);
        const [normalized] = normalizeQuestions([{
          id: sub.id,
          topic: field('question-topic').trim() || 'Chủ đề chung',
          difficulty: sub.difficulty,
          question: sub.question,
          options: sub.options,
          answer: sub.answer,
          explanation: isRichHtmlEmpty(sub.explanation) ? '<p>Chưa có giải thích trong tài liệu.</p>' : sub.explanation,
          contentVersion: 2,
          dynamic: vars.length ? { vars } : undefined,
          group: previewGroup,
        }]);
        const question = instantiate(normalized);
        preview.innerHTML = `<h3>Xem trước · Câu con ${groupActiveSubIndex + 1}</h3>${!isRichHtmlEmpty(passage) ? `<div class="bank-group-passage editor-preview-passage">${title ? `<div class="bank-group-title">${esc(title)}</div>` : ''}${groupPassageMarkup(previewGroup, false)}</div>` : ''}${questionBody(question, false)}${answerPreview(question)}`;
      } else {
        const question = instantiate(editorQuestion());
        preview.innerHTML = `<h3>Xem trước</h3>${questionBody(question, false)}${answerPreview(question)}`;
      }
      preview.hidden = false;
      preview.scrollIntoView({ block: 'nearest' });
      break;
    }
    case 'save-question': {
      requireBank();
      const shouldResolveReport = !!document.querySelector<HTMLInputElement>('#editor-resolve-report')?.checked;
      if (editorWorkspaceMode === 'group') {
        if (!editingGroup) return;
        const { subjectId: target, groupId: existingGid, examSetId, originalIds } = editingGroup;
        const built = collectUnifiedGroupQuestions();
        const replaceGroupInList = (list: Question[], gid: string, nextItems: Question[]) => {
          const oldById = new Map(list.filter(q => q.group?.id === gid).map(q => [q.id, q]));
          const firstIdx = list.findIndex(q => q.group?.id === gid);
          const preserved = nextItems.map(q => {
            const old = oldById.get(q.id);
            return old?.storageKey ? { ...q, storageKey: old.storageKey } : structuredClone(q);
          });
          const filtered = list.filter(q => q.group?.id !== gid);
          if (firstIdx >= 0) filtered.splice(firstIdx, 0, ...preserved);
          else filtered.push(...preserved);
          return filtered;
        };
        await commit(draft => {
          const subject = subjectById(draft, target);
          if (examSetId) {
            const set = draft.preferences?.examSets?.find(es => es.id === examSetId && es.subjectId === target);
            if (!set) throw new Error('Mã đề không còn tồn tại.');
            if (existingGid) {
              set.questions = replaceGroupInList(set.questions, existingGid, built);
              if (subject.questions.some(q => q.group?.id === existingGid)) {
                subject.questions = replaceGroupInList(subject.questions, existingGid, built);
                subject.updatedAt = Date.now();
              }
            } else {
              set.questions.push(...built);
            }
          } else if (existingGid) {
            subject.questions = replaceGroupInList(subject.questions, existingGid, built);
            subject.updatedAt = Date.now();
          } else {
            subject.questions.push(...built);
            subject.updatedAt = Date.now();
          }
          if (shouldResolveReport) {
            const resolvedIds = new Set([...originalIds, ...built.map(q => q.id)]);
            removeQuestionReports(draft, r => r.subjectId === target && resolvedIds.has(r.questionId));
          }
        });
        editingQuestion = null; editingGroup = null; previews.clear(); closeDialog(); render();
        notify(shouldResolveReport
          ? `Đã cập nhật nhóm (${built.length} câu) và gỡ báo lỗi.`
          : existingGid ? `Đã cập nhật nhóm (${built.length} câu).` : `Đã thêm nhóm câu hỏi (${built.length} câu).`);
        break;
      }
      if (!editingQuestion) return;
      const { original, subjectId: target, examSetId } = editingQuestion;
      const question = editorQuestion();
      await commit(draft => {
        const subject = subjectById(draft, target);
        if (examSetId) {
          const set = draft.preferences?.examSets?.find(es => es.id === examSetId && es.subjectId === target);
          if (!set) throw new Error('Mã đề không còn tồn tại.');
          if (original) {
            const idx = set.questions.findIndex(q => q.id === original.id);
            if (idx < 0) throw new Error('Câu hỏi trong mã đề đã bị xóa.');
            set.questions[idx] = structuredClone(question);
            const bankIdx = subject.questions.findIndex(q => q.id === original.id);
            if (bankIdx >= 0) {
              const bankCopy = structuredClone(question);
              if (subject.questions[bankIdx].storageKey) bankCopy.storageKey = subject.questions[bankIdx].storageKey;
              subject.questions[bankIdx] = bankCopy;
              subject.updatedAt = Date.now();
            }
          } else set.questions.push(question);
        } else if (original) {
          const index = subject.questions.findIndex(q => original.storageKey ? q.storageKey === original.storageKey : q.id === original.id);
          if (index < 0) throw new Error('Câu hỏi đã bị xóa.');
          if (JSON.stringify(subject.questions[index]) !== JSON.stringify(original)) throw new Error('Câu hỏi đã thay đổi ở cửa sổ khác. Hãy mở lại để sửa.');
          if (original.storageKey) question.storageKey = original.storageKey;
          subject.questions[index] = question;
          subject.updatedAt = Date.now();
        } else {
          subject.questions.push(question);
          subject.updatedAt = Date.now();
        }
        if (shouldResolveReport) {
          removeQuestionReports(draft, r => r.subjectId === target && r.questionId === question.id);
        }
      });
      editingQuestion = null; editingGroup = null; previews.clear(); closeDialog();
      if (original || examSetId) render();
      else openIssueQuestion({
        subjectId: target, subjectName: currentSubject()!.name, questionId: question.id,
        topic: question.topic, excerpt: excerpt(question.question), reason: '',
      }, false);
      notify(shouldResolveReport ? 'Đã lưu câu hỏi và gỡ báo lỗi.' : 'Đã lưu câu hỏi.'); break;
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
      const val = element.dataset.value;
      const nextTab: 'simple' | 'topics' | 'barem' | 'sets' =
        val === 'topics' || val === 'advanced' ? 'topics'
        : val === 'barem' ? 'barem'
        : val === 'sets' ? 'sets'
        : 'simple';
      if (nextTab !== setupTab) {
        const order = { simple: 0, topics: 1, barem: 2, sets: 3 };
        allocationSlide = order[nextTab] > order[setupTab] ? 'right' : 'left';
        setupTab = nextTab;
        if (nextTab === 'topics') settings.advanced = true;
        else if (nextTab === 'simple') settings.advanced = false;
        render();
        allocationSlide = null;
      }
      break;
    }
    case 'preset-count': settings.count = Number(element.dataset.count); render(); break;
    case 'add-rule': if (settings.rules.length < 60) settings.rules.push({ topic: '*', difficulty: '*', count: 1 }); render(); break;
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
      if (isExamLayoutLocked()) break;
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
      if (isExamLayoutLocked()) break;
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
    case 'toggle-note-mode': {
      if (noteModeActive) {
        noteModeActive = false;
        render();
      } else {
        enterNotesWithTransition('edit');
      }
      break;
    }
    case 'toggle-notes-visibility': {
      if (notesHidden) {
        enterNotesWithTransition('view');
      } else {
        notesHidden = true;
        noteModeActive = false;
        render();
      }
      break;
    }
    case 'open-dup-compare': {
      const subject = currentSubject();
      if (!subject) throw new Error('Chưa chọn môn học.');
      const pairs = activeBankDuplicates(subject);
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
      const ignored = ignoredDuplicateSet();
      const pairs = findDuplicatesForQuestion(bankSelf, subject.questions)
        .filter(p => !ignored.has(duplicatePairKey(subject.id, p.left.id, p.right.id)));
      if (!pairs.length) {
        notify('Không tìm thấy câu trùng lặp nào khác với câu này trong ngân hàng.');
        break;
      }
      dupCompare = { subjectId: subject.id, pairs, index: 0, confirmSide: null };
      showDupCompareDialog();
      break;
    }
    case 'report-question': {
      const attempt = view === 'review' ? data.history.find(a => a.id === reviewId) : data.active;
      if (!attempt) break;
      const idx = view === 'review' ? reviewIndex : attempt.current;
      const currentQ = attempt.questions[idx];
      const subject = data.subjects.find(s => s.id === attempt.subjectId);
      if (!currentQ || !subject) throw new Error('Không tìm thấy môn học gốc để lưu báo lỗi.');
      const matchedSet = detectAttemptExamSet(attempt, currentQ.id);
      const inBank = subject.questions.some(q => q.id === currentQ.id);
      showReportQuestionDialog({
        subjectId: subject.id,
        questionId: currentQ.id,
        groupId: currentQ.group?.id,
        examSetId: matchedSet?.id,
        questionNumber: idx + 1,
        topic: currentQ.topic,
        excerpt: excerpt(plainTextFromHtml(currentQ.question) || currentQ.question, 140),
        groupTitle: currentQ.group?.title,
        sourceLabel: matchedSet && !inBank ? `Đề: ${matchedSet.name}` : undefined,
      });
      break;
    }
    case 'report-quick-tag': {
      const tag = (element.dataset.tag ?? '').trim();
      const noteEl = document.querySelector<HTMLTextAreaElement>('#report-note');
      if (!tag || !noteEl) break;
      const current = noteEl.value.trim();
      if (!current) noteEl.value = tag;
      else if (!current.toLocaleLowerCase('vi').includes(tag.toLocaleLowerCase('vi'))) {
        noteEl.value = `${current}; ${tag}`;
      }
      noteEl.focus();
      noteEl.setSelectionRange(noteEl.value.length, noteEl.value.length);
      break;
    }
    case 'save-question-report': {
      if (!activeReportDialog) break;
      const note = (document.querySelector<HTMLTextAreaElement>('#report-note')?.value ?? '').trim();
      const target = activeReportDialog;
      const existed = !!findQuestionReport(target.subjectId, target.questionId);
      await commit(draft => {
        upsertQuestionReport(draft, {
          subjectId: target.subjectId,
          questionId: target.questionId,
          groupId: target.groupId,
          examSetId: target.examSetId,
          note,
        });
      });
      activeReportDialog = null;
      closeDialog();
      render();
      if (target.returnToReportedList) {
        showReportedQuestionsDialog();
      }
      notify(existed ? 'Đã cập nhật ghi chú báo lỗi.' : 'Đã báo lỗi câu hỏi — xem lại trong mục “Câu bị báo lỗi” ở Ngân hàng.');
      break;
    }
    case 'clear-question-report': {
      if (!activeReportDialog) break;
      const target = activeReportDialog;
      await commit(draft => {
        removeQuestionReports(draft, r => r.subjectId === target.subjectId && r.questionId === target.questionId);
      });
      activeReportDialog = null;
      closeDialog();
      render();
      if (target.returnToReportedList) {
        showReportedQuestionsDialog();
      }
      notify('Đã gỡ báo lỗi cho câu hỏi này.');
      break;
    }
    case 'open-reported-questions': {
      requireBank();
      showReportedQuestionsDialog();
      break;
    }
    case 'edit-report-note': {
      requireBank();
      const subject = currentSubject();
      if (!subject) throw new Error('Chưa chọn môn học.');
      const item = resolveSubjectReports(subject).find(r => r.question.id === id);
      if (!item) { showReportedQuestionsDialog(); break; }
      showReportQuestionDialog({
        subjectId: subject.id,
        questionId: item.question.id,
        groupId: item.question.group?.id,
        examSetId: item.examSet?.id,
        questionNumber: item.numberInSource,
        topic: item.question.topic,
        excerpt: excerpt(plainTextFromHtml(item.question.question) || item.question.question, 140),
        groupTitle: item.question.group?.title,
        sourceLabel: item.examSet ? `Đề: ${item.examSet.name}` : 'Ngân hàng',
        returnToReportedList: true,
      });
      break;
    }
    case 'resolve-reported-question': {
      requireBank();
      const subject = currentSubject();
      if (!subject) throw new Error('Chưa chọn môn học.');
      await commit(draft => {
        removeQuestionReports(draft, r => r.subjectId === subject.id && r.questionId === id);
      });
      render();
      showReportedQuestionsDialog();
      notify('Đã đánh dấu xử lý và gỡ khỏi danh sách báo lỗi.');
      break;
    }
    case 'edit-reported-question': {
      requireBank();
      const subject = currentSubject();
      if (!subject) throw new Error('Chưa chọn môn học.');
      const item = resolveSubjectReports(subject).find(r => r.question.id === id);
      if (!item) throw new Error('Không tìm thấy câu hỏi bị báo lỗi.');
      closeDialog();
      if (item.question.group?.id) {
        openQuestionWorkspace({
          mode: 'group',
          groupId: item.question.group.id,
          focusQuestionId: item.question.id,
          examSetId: item.examSet?.id,
        });
      } else {
        openQuestionWorkspace({
          mode: 'single',
          questionId: item.question.id,
          examSetId: item.examSet?.id,
        });
      }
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
      const pair = dupCompare.pairs[dupCompare.index];
      const targetSubjectId = dupCompare.subjectId;
      if (pair) {
        const pairKey = duplicatePairKey(targetSubjectId, pair.left.id, pair.right.id);
        await commit(draft => {
          const prefs = ensurePreferences(draft);
          const list = prefs.ignoredDuplicatePairs ?? [];
          if (!list.includes(pairKey)) prefs.ignoredDuplicatePairs = [...list, pairKey];
        });
      }
      dupCompare.pairs.splice(dupCompare.index, 1);
      dupCompare.confirmSide = null;
      render();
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
    case 'jump': await navigateQuestion(Number(element.dataset.index), !!element.closest('.palette-drawer, .question-palette')); break;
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
      if (noteLayoutTransitionTimer !== null) {
        window.clearTimeout(noteLayoutTransitionTimer);
        noteLayoutTransitionTimer = null;
      }
      noteModeActive = false;
      notesHidden = false;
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
      window.scrollTo({ top: 0, behavior: 'smooth' });
      break;
    case 'open-library': view = 'library'; libraryTrash = false; librarySelected.clear(); render(); break;
    case 'open-pack-workspace': openStudyPackWorkspace('import'); break;
    case 'open-move-docs': openBulkMoveDialog('docs'); break;
    case 'open-move-topics': openBulkMoveDialog('topics'); break;
    case 'confirm-bulk-move': await executeBulkMove(); break;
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
    case 'doc-open-location': {
      const docId = activeDocWorkspace?.docId;
      if (!docId) break;
      if (desktop) {
        const error = await desktop.openDataFolder();
        if (error) throw new Error(error);
        break;
      }
      await openLibraryDocument(docId, true);
      break;
    }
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
    case 'toggle-bank-reveal-all': {
      bankRevealAll = !bankRevealAll;
      setPreference('bank-reveal-all', bankRevealAll ? '1' : '0');
      render();
      break;
    }
    case 'pick-bank-option': {
      const row = element.closest('.bank-row');
      const split = row?.querySelector<HTMLElement>('.bank-qa-split');
      if (!row || !split) break;
      const wasRevealed = split.classList.contains('is-revealed');
      row.querySelectorAll('.bank-opt.is-wrong').forEach(el => el.classList.remove('is-wrong'));
      if (!wasRevealed) {
        split.classList.add('is-revealed');
        split.querySelector('.bank-qa-explain')?.setAttribute('aria-hidden', 'false');
        const eye = row.querySelector<HTMLElement>('.bank-eye-btn');
        if (eye) {
          eye.innerHTML = bankEyeOpenSvg;
          eye.classList.add('is-open');
          eye.setAttribute('aria-expanded', 'true');
        }
        if (element.dataset.correct !== '1') element.classList.add('is-wrong');
      } else if (element.dataset.correct !== '1') {
        element.classList.add('is-wrong');
      }
      break;
    }
    case 'toggle-bank-answer': {
      const row = element.closest('.bank-row');
      if (!row) break;
      const split = row.querySelector<HTMLElement>('.bank-qa-split');
      if (split) {
        const open = !split.classList.contains('is-revealed');
        split.classList.toggle('is-revealed', open);
        split.querySelector('.bank-qa-explain')?.setAttribute('aria-hidden', String(!open));
        if (!open) row.querySelectorAll('.bank-opt.is-wrong').forEach(el => el.classList.remove('is-wrong'));
        element.innerHTML = open ? bankEyeOpenSvg : bankEyeClosedSvg;
        element.setAttribute('aria-expanded', String(open));
        element.classList.toggle('is-open', open);
        break;
      }
      const drawer = row.querySelector<HTMLElement>('.bank-answer-drawer');
      if (!drawer) break;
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
    case 'font-smaller': case 'font-larger': if (isExamLayoutLocked()) break; fontSize = Math.max(16, Math.min(24, fontSize + (action === 'font-larger' ? 1 : -1))); setPreference('font-size', String(fontSize)); applyTheme(); break;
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
