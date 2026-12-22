import type { ExamPreset, ExamSet, Subject } from './types.ts';
import type { LibraryDocument } from './library.ts';
import { documentKindLabel, formatFileSize } from './library.ts';
import { escapeHtml } from './content.ts';
import { topicsOf, nameKey } from './catalog.ts';
import { countMindMapNodes } from './mindmap.ts';
import { enhanceSelects } from './select.ts';
import {
  buildAiErrorRepairPrompt,
  buildStudyPackAiPrompt,
  inspectStudyPackJson,
  inspectStudyPackZip,
  type InspectedStudyPack,
  type PackAiPromptScope,
  type PackExportSelection,
} from './studyPack.ts';

export type PackWorkspaceTab = 'import' | 'export' | 'template';
export type PackImportStrategy = 'merge' | 'new-subject' | 'replace';
type ExportDetailSection = 'bank' | 'exams' | 'presets' | 'documents' | 'mindmaps';

export interface PackCommitPlan {
  pack: InspectedStudyPack;
  strategy: PackImportStrategy;
  targetSubjectId: string;
  newSubjectName: string;
  includeBank: boolean;
  includeExams: boolean;
  includePresets: boolean;
  includeDocs: boolean;
  docTopicOverrides: Map<number, string[]>;
  examAlsoBankOverrides: Map<number, boolean>;
}

export interface PackCommitResult {
  subjectId: string;
  subjectName: string;
  createdNewSubject: boolean;
  addedQuestions: number;
  addedQuestionIds: string[];
  skippedDuplicateQuestions: number;
  addedExamSets: number;
  addedExamSetIds: string[];
  addedPresets: number;
  addedPresetIds: string[];
  addedDocs: number;
  addedDocIds: string[];
  updatedDocs: number;
  addedMindmaps: number;
  canUndo: boolean;
}

export interface PackWorkspaceHost {
  container: HTMLElement;
  headerTabsContainer?: HTMLElement;
  subjects: Subject[];
  currentSubjectId: string;
  examSets: ExamSet[];
  examPresets: ExamPreset[];
  libraryDocs: LibraryDocument[];
  initialTab?: PackWorkspaceTab;
  onCommitPack(plan: PackCommitPlan): Promise<PackCommitResult>;
  onUndoCommit?(result: PackCommitResult): Promise<void>;
  onExportPack(subjectId: string, selection: PackExportSelection): Promise<void>;
  onDownloadTemplate(): void;
  onNotify(message: string): void;
}

const esc = escapeHtml;

const packIcons = {
  upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  sparkle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
  bank: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`,
  exam: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
  doc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
  mindmap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M7.5 12h4.5c1.5 0 2-6 4.5-6M12 12c1.5 0 2 6 4.5 6"/></svg>`,
  layers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  expand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
};

function downloadTextFile(fileName: string, content: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function mountStudyPackWorkspace(host: PackWorkspaceHost): { destroy(): void } {
  let tab: PackWorkspaceTab = host.initialTab ?? 'import';

  // Import tab state
  let inspecting = false;
  let committing = false;
  let pack: InspectedStudyPack | null = null;
  let strategy: PackImportStrategy = 'merge';
  let targetSubjectId = host.currentSubjectId || host.subjects[0]?.id || '';
  let newSubjectName = '';
  let replaceConfirmed = false;
  let mismatchConfirmed = false;
  let undoing = false;
  let includeBank = true;
  let includeExams = true;
  let includePresets = true;
  let includeDocs = true;
  const docTopicOverrides = new Map<number, string[]>();
  const examAlsoBankOverrides = new Map<number, boolean>();
  let commitResult: PackCommitResult | null = null;
  let commitError = '';

  // Export tab state + granular item sets
  let exportSubjectId = host.currentSubjectId || host.subjects[0]?.id || '';
  let exportSel: Record<ExportDetailSection, boolean> = {
    bank: true,
    exams: true,
    presets: true,
    documents: true,
    mindmaps: true,
  };
  let activeExportDetail: ExportDetailSection | null = null;
  const selectedBankTopics = new Set<string>();
  const selectedExamIds = new Set<string>();
  const selectedPresetIds = new Set<string>();
  const selectedDocIds = new Set<string>();
  const selectedMmDocIds = new Set<string>();
  let exporting = false;

  // Template / AI Prompt tab state
  let promptScope: PackAiPromptScope = 'full';
  let promptSubjectId = host.currentSubjectId || '';
  let customSubjectName = '';

  function exportItemsFor(subId: string) {
    const subject = host.subjects.find(s => s.id === subId);
    const bankTopicsMap = new Map<string, number>();
    if (subject) {
      for (const q of subject.questions) {
        const t = (q.topic || 'Chủ đề chung').trim() || 'Chủ đề chung';
        bankTopicsMap.set(t, (bankTopicsMap.get(t) ?? 0) + 1);
      }
    }
    const bankTopics = [...bankTopicsMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'vi', { numeric: true, sensitivity: 'base' }))
      .map(([name, count]) => ({ name, count }));
    const sets = host.examSets.filter(s => s.subjectId === subId && s.questions.length > 0);
    const presets = host.examPresets.filter(p => p.subjectId === subId);
    const docs = host.libraryDocs.filter(d => d.subjectId === subId && !d.trashedAt);
    const mindmaps = docs.filter(d => !!d.mindmap);
    const docBytes = docs.reduce((sum, d) => sum + d.size, 0);
    return {
      subject,
      bankTopics,
      bankCount: subject?.questions.length ?? 0,
      sets,
      presets,
      docs,
      docBytes,
      mindmaps,
    };
  }

  function resetExportGranularForSubject(subId: string) {
    const info = exportItemsFor(subId);
    selectedBankTopics.clear();
    info.bankTopics.forEach(t => selectedBankTopics.add(t.name));
    selectedExamIds.clear();
    info.sets.forEach(s => selectedExamIds.add(s.id));
    selectedPresetIds.clear();
    info.presets.forEach(p => selectedPresetIds.add(p.id));
    selectedDocIds.clear();
    info.docs.forEach(d => selectedDocIds.add(d.id));
    selectedMmDocIds.clear();
    info.mindmaps.forEach(d => selectedMmDocIds.add(d.id));
    exportSel = {
      bank: info.bankCount > 0,
      exams: info.sets.length > 0,
      presets: info.presets.length > 0,
      documents: info.docs.length > 0,
      mindmaps: info.mindmaps.length > 0,
    };
    activeExportDetail = null;
  }

  if (exportSubjectId) resetExportGranularForSubject(exportSubjectId);

  function findMatchingSubjectId(name: string): string {
    const key = nameKey(name);
    if (!key) return host.currentSubjectId || host.subjects[0]?.id || '';
    const exact = host.subjects.find(s => nameKey(s.name) === key);
    if (exact) return exact.id;
    return host.currentSubjectId || host.subjects[0]?.id || '';
  }

  async function handleInputFile(file: File) {
    const lower = file.name.toLowerCase();
    const isZip = lower.endsWith('.zip');
    const isJson = lower.endsWith('.json');
    if (!isZip && !isJson) {
      host.onNotify('Vui lòng chọn file Study Pack (.zip) hoặc file dữ liệu (.json).');
      return;
    }
    inspecting = true;
    commitResult = null;
    commitError = '';
    pack = null;
    render();
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const result = isZip
        ? await inspectStudyPackZip(bytes, file.name)
        : inspectStudyPackJson(bytes, file.name);
      pack = result;
      docTopicOverrides.clear();
      examAlsoBankOverrides.clear();
      replaceConfirmed = false;
      mismatchConfirmed = false;
      includeBank = result.bankQuestions.length > 0;
      includeExams = result.examSets.length > 0;
      includePresets = result.examPresets.length > 0;
      includeDocs = result.documents.length > 0;
      newSubjectName = result.subjectName || 'Môn học mới';

      const exactMatch = result.subjectName
        ? host.subjects.find(s => nameKey(s.name) === nameKey(result.subjectName))
        : undefined;
      if (exactMatch) {
        strategy = 'merge';
        targetSubjectId = exactMatch.id;
      } else if (!host.subjects.length || result.hasExplicitSubject) {
        strategy = 'new-subject';
        targetSubjectId = host.currentSubjectId || host.subjects[0]?.id || '';
      } else {
        strategy = 'merge';
        targetSubjectId = findMatchingSubjectId(result.subjectName);
      }
    } catch (err) {
      commitError = (err as Error).message || 'Không thể đọc file đã chọn.';
    } finally {
      inspecting = false;
      render();
    }
  }

  function hasSubjectMismatch(): boolean {
    if (!pack || !pack.hasExplicitSubject || strategy === 'new-subject') return false;
    const targetSub = host.subjects.find(s => s.id === targetSubjectId);
    if (!targetSub) return false;
    return nameKey(targetSub.name) !== nameKey(pack.subjectName);
  }

  function isFullExportSelected(info: ReturnType<typeof exportItemsFor>): boolean {
    const bankFull = info.bankCount === 0 || (exportSel.bank && selectedBankTopics.size === info.bankTopics.length);
    const examFull = info.sets.length === 0 || (exportSel.exams && selectedExamIds.size === info.sets.length);
    const presetFull = info.presets.length === 0 || (exportSel.presets && selectedPresetIds.size === info.presets.length);
    const docFull = info.docs.length === 0 || (exportSel.documents && selectedDocIds.size === info.docs.length);
    const mmFull = info.mindmaps.length === 0 || (exportSel.mindmaps && selectedMmDocIds.size === info.mindmaps.length);
    const hasAnything = info.bankCount + info.sets.length + info.presets.length + info.docs.length + info.mindmaps.length > 0;
    return hasAnything && bankFull && examFull && presetFull && docFull && mmFull;
  }

  function renderImportTab(): string {
    if (inspecting) {
      return `<div class="pack-empty-stage">
        <div class="pack-spinner" aria-hidden="true"></div>
        <h3>Đang giải nén &amp; kiểm thử chặt (Strict Validator)…</h3>
        <p class="hint">Đang đối chiếu manifest, cú pháp JSON, schema câu hỏi, đường dẫn ảnh và cấu trúc sơ đồ tư duy.</p>
      </div>`;
    }

    if (commitResult) {
      const r = commitResult;
      return `<div class="pack-success-stage">
        <div class="pack-status-banner is-pass">
          <div class="pack-status-icon">${packIcons.check}</div>
          <div>
            <strong>Nạp gói học liệu thành công vào môn “${esc(r.subjectName)}”</strong>
            <p class="hint">Toàn bộ dữ liệu đã được phân bổ tự động vào Ngân hàng, Đề mẫu, Tài liệu và Sơ đồ tư duy.</p>
          </div>
        </div>
        <div class="pack-stat-grid">
          <div class="pack-stat-card"><span>Ngân hàng câu hỏi</span><strong>+${r.addedQuestions}</strong><small>${r.skippedDuplicateQuestions ? `Đã tự lọc ${r.skippedDuplicateQuestions} câu trùng` : 'Không có câu trùng'}</small></div>
          <div class="pack-stat-card"><span>Đề mẫu &amp; Ma trận</span><strong>+${r.addedExamSets} đề</strong><small>${r.addedPresets} mẫu ma trận</small></div>
          <div class="pack-stat-card"><span>Tài liệu</span><strong>+${r.addedDocs}</strong><small>${r.updatedDocs ? `Cập nhật ${r.updatedDocs} tài liệu đã có` : 'Lưu cục bộ offline'}</small></div>
          <div class="pack-stat-card"><span>Sơ đồ tư duy</span><strong>+${r.addedMindmaps}</strong><small>Đã gắn trực tiếp vào tài liệu</small></div>
        </div>
        <div class="pack-stage-actions">
          <button type="button" class="button secondary" data-pack-action="reset-import">${packIcons.upload} Nạp gói khác</button>
          ${r.canUndo && host.onUndoCommit ? `<button type="button" class="button danger" data-pack-action="undo-commit"${undoing ? ' disabled' : ''}>${undoing ? 'Đang hoàn tác…' : 'Hoàn tác đợt nạp này'}</button>` : ''}
        </div>
      </div>`;
    }

    if (!pack) {
      return `<div class="pack-dropzone" id="pack-dropzone" tabindex="0" role="button" aria-label="Kéo thả hoặc chọn file Study Pack .zip hoặc .json">
        <input type="file" id="pack-file-input" accept=".zip,.json,application/zip,application/x-zip-compressed,application/json" hidden>
        <div class="pack-drop-icon">${packIcons.upload}</div>
        <h3>Thả file Study Pack <code>.zip</code> hoặc <code>.json</code> vào đây để kiểm thử &amp; nạp</h3>
        <p class="hint">Cổng nạp duy nhất cho <strong>Ngân hàng câu hỏi · Đề mẫu · Tài liệu · Mindmap</strong>. Tự động phát hiện tên môn để đề xuất <strong>Tạo môn mới</strong> nếu chưa có, tránh nạp nhầm môn.</p>
        <div class="pack-drop-actions">
          <button type="button" class="button primary" data-pack-action="pick-zip">${packIcons.upload} Chọn file .ZIP / .JSON</button>
          <button type="button" class="button secondary" data-pack-action="go-tab" data-tab="template">${packIcons.sparkle} Lấy mẫu chuẩn &amp; AI Prompt</button>
        </div>
        ${commitError ? `<p class="inline-error" role="alert">${esc(commitError)}</p>` : ''}
      </div>`;
    }

    if (!pack.valid) {
      const errorRows = pack.errors.map((err, i) => `
        <article class="pack-issue-card is-error">
          <div class="pack-issue-head">
            <span class="pack-issue-badge is-error">${esc(err.code)}</span>
            <code class="pack-issue-file">${esc(err.file)}${err.location ? ` · ${esc(err.location)}` : ''}</code>
            <span class="meta">#${i + 1}</span>
          </div>
          <p class="pack-issue-msg">${esc(err.message)}</p>
          <p class="pack-issue-fix"><strong>Đề xuất sửa:</strong> ${esc(err.suggestion)}</p>
        </article>
      `).join('');

      const warnRows = pack.warnings.map(w => `
        <article class="pack-issue-card is-warning">
          <div class="pack-issue-head">
            <span class="pack-issue-badge is-warning">${esc(w.code)}</span>
            <code class="pack-issue-file">${esc(w.file)}</code>
          </div>
          <p class="pack-issue-msg">${esc(w.message)}</p>
          <p class="pack-issue-fix"><strong>Ghi chú:</strong> ${esc(w.suggestion)}</p>
        </article>
      `).join('');

      return `<div class="pack-review-shell">
        <div class="pack-status-banner is-error">
          <div class="pack-status-icon">${packIcons.alert}</div>
          <div class="pack-status-text">
            <strong>Kiểm thử thất bại — Phát hiện ${pack.errors.length} lỗi trong “${esc(pack.fileName)}”</strong>
            <p class="hint">Chế độ Strict đã chặn nạp để bảo vệ dữ liệu. Hãy copy báo cáo lỗi bên dưới gửi cho AI sửa lại gói rồi kiểm thử lại.</p>
          </div>
          <div class="pack-status-actions">
            <button type="button" class="button primary" data-pack-action="copy-error-log">${packIcons.copy} Copy log lỗi cho AI sửa</button>
            <button type="button" class="button secondary" data-pack-action="download-error-log">${packIcons.download} Tải log (.md)</button>
            <button type="button" class="button quiet" data-pack-action="reset-import">Chọn gói khác</button>
          </div>
        </div>
        <div class="pack-issue-list">${errorRows}${warnRows}</div>
      </div>`;
    }

    const modeLabel = pack.mode === 'study-pack-v1'
      ? 'Chuẩn Study Pack v1'
      : pack.mode === 'legacy-bundle'
        ? 'Gói cũ (exam-studio-bundle)'
        : pack.mode === 'json-single'
          ? 'File JSON đơn lẻ'
          : 'Tự nhận diện gói cũ (Legacy Auto)';

    const allCandidateTopics = [...new Set([
      ...pack.topics,
      ...(strategy !== 'new-subject'
        ? topicsOf(host.subjects.find(s => s.id === targetSubjectId) ?? { id: '', name: '', questions: [], updatedAt: 0 }).map(t => t.name)
        : []),
    ])];

    const warningsHtml = pack.warnings.length
      ? `<div class="pack-warn-strip">${pack.warnings.map(w => `<p><strong>Lưu ý:</strong> ${esc(w.message)} <span class="hint">${esc(w.suggestion)}</span></p>`).join('')}</div>`
      : '';

    const docRows = pack.documents.map((doc, idx) => {
      const assignedTopics = docTopicOverrides.get(idx) ?? doc.topics;
      const selectedTopic = assignedTopics[0] ?? '';
      const mmBadge = doc.mindmap
        ? `<span class="badge soft">${doc.mindmapSource === 'manifest' ? 'Mindmap (manifest)' : doc.mindmapSource === 'paired-json' ? 'Mindmap (ghép JSON)' : doc.mindmapSource === 'standalone-json' ? 'Mindmap độc lập' : 'Mindmap (từ MD)'} · ${countMindMapNodes(doc.mindmap)} nút</span>`
        : '<span class="meta">Không có mindmap</span>';
      return `<div class="pack-map-row">
        <div class="pack-map-title">
          <strong>${esc(doc.title)}</strong>
          <span class="meta">${esc(doc.sourcePath)} · ${formatFileSize(doc.size)}</span>
        </div>
        <div class="pack-map-topic">
          <select class="pack-inline-select" data-pack-doc-topic="${idx}" aria-label="Chủ đề cho ${esc(doc.title)}">
            <option value=""${selectedTopic === '' ? ' selected' : ''}>Chưa phân loại</option>
            ${allCandidateTopics.map(t => `<option value="${esc(t)}"${selectedTopic === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}
          </select>
        </div>
        <div class="pack-map-mm">${mmBadge}</div>
      </div>`;
    }).join('');

    const examRows = pack.examSets.map((ex, idx) => {
      const alsoBank = examAlsoBankOverrides.get(idx) ?? ex.alsoAddToBank;
      return `<div class="pack-map-row">
        <div class="pack-map-title">
          <strong>${esc(ex.name)}</strong>
          <span class="meta">${ex.questions.length} câu · ${ex.duration} phút · ${esc(ex.sourceFile)}</span>
        </div>
        <label class="checkbox-row"><input type="checkbox" data-pack-exam-bank="${idx}"${alsoBank ? ' checked' : ''}><span>Cũng thêm vào Ngân hàng</span></label>
      </div>`;
    }).join('');

    const mismatch = hasSubjectMismatch();
    const targetSubObj = host.subjects.find(s => s.id === targetSubjectId);
    const canCommit = !committing
      && (includeBank || includeExams || includePresets || includeDocs)
      && (strategy !== 'new-subject' || !!newSubjectName.trim())
      && (strategy !== 'replace' || replaceConfirmed)
      && (!mismatch || mismatchConfirmed)
      && (strategy === 'new-subject' || !!targetSubjectId);

    return `<div class="pack-review-shell">
      <div class="pack-status-banner is-pass">
        <div class="pack-status-icon">${packIcons.check}</div>
        <div class="pack-status-text">
          <strong>Kiểm thử đạt chuẩn (0 lỗi) · ${esc(pack.fileName)}</strong>
          <p class="hint">${esc(modeLabel)} · Môn gợi ý: <strong>${esc(pack.subjectName)}</strong> · ${pack.stats.topicCount} chủ đề · ${pack.stats.imageCount} ảnh</p>
        </div>
        <div class="pack-status-actions">
          <button type="button" class="button quiet" data-pack-action="reset-import">Chọn gói khác</button>
        </div>
      </div>
      ${warningsHtml}

      <div class="pack-stat-grid">
        <label class="pack-stat-toggle ${includeBank ? 'is-on' : ''} ${pack.stats.bankCount === 0 ? 'is-empty' : ''}">
          <input type="checkbox" data-pack-toggle="bank"${includeBank ? ' checked' : ''}${pack.stats.bankCount === 0 ? ' disabled' : ''}>
          <span>Ngân hàng câu hỏi</span>
          <strong>${pack.stats.bankCount} câu</strong>
        </label>
        <label class="pack-stat-toggle ${includeExams ? 'is-on' : ''} ${pack.stats.examSetCount === 0 ? 'is-empty' : ''}">
          <input type="checkbox" data-pack-toggle="exams"${includeExams ? ' checked' : ''}${pack.stats.examSetCount === 0 ? ' disabled' : ''}>
          <span>Đề mẫu (ExamSet)</span>
          <strong>${pack.stats.examSetCount} đề</strong>
        </label>
        <label class="pack-stat-toggle ${includePresets ? 'is-on' : ''} ${pack.stats.presetCount === 0 ? 'is-empty' : ''}">
          <input type="checkbox" data-pack-toggle="presets"${includePresets ? ' checked' : ''}${pack.stats.presetCount === 0 ? ' disabled' : ''}>
          <span>Ma trận đề mẫu</span>
          <strong>${pack.stats.presetCount} mẫu</strong>
        </label>
        <label class="pack-stat-toggle ${includeDocs ? 'is-on' : ''} ${pack.stats.docCount === 0 ? 'is-empty' : ''}">
          <input type="checkbox" data-pack-toggle="docs"${includeDocs ? ' checked' : ''}${pack.stats.docCount === 0 ? ' disabled' : ''}>
          <span>Tài liệu &amp; Mindmap</span>
          <strong>${pack.stats.docCount} tài liệu · ${pack.stats.mindmapCount} sơ đồ</strong>
        </label>
      </div>

      <section class="pack-card">
        <div class="pack-card-head">
          <h4>Đích nạp &amp; Chế độ xử lý dữ liệu</h4>
        </div>
        <div class="pack-strategy-grid">
          <button type="button" class="pack-strategy-box ${strategy === 'merge' ? 'is-selected' : ''}" data-pack-strategy="merge"${!host.subjects.length ? ' disabled' : ''}>
            <strong>Gộp thông minh</strong>
            <span>Tự lọc trùng câu hỏi &amp; SHA-256 tài liệu, giữ nguyên lịch sử làm bài.</span>
          </button>
          <button type="button" class="pack-strategy-box ${strategy === 'new-subject' ? 'is-selected' : ''}" data-pack-strategy="new-subject">
            <strong>Tạo môn học mới</strong>
            <span>Tạo một môn độc lập hoàn toàn, không đụng vào các môn hiện có.</span>
          </button>
          <button type="button" class="pack-strategy-box is-danger ${strategy === 'replace' ? 'is-selected' : ''}" data-pack-strategy="replace"${!host.subjects.length ? ' disabled' : ''}>
            <strong>Ghi đè dữ liệu môn</strong>
            <span>Xóa toàn bộ dữ liệu cũ của các mục đã chọn (ngân hàng, đề mẫu, barem, tài liệu) trong môn đích rồi nạp mới từ gói này.</span>
          </button>
        </div>

        <div class="pack-dest-row">
          ${strategy === 'new-subject'
            ? `<label>Tên môn học mới<input type="text" id="pack-new-subject-name" value="${esc(newSubjectName)}" maxlength="120" placeholder="Ví dụ: CO3011 - Quản lý Dự án Phần mềm"></label>`
            : `<label>Môn học đích<select id="pack-target-subject">${host.subjects.map(s => `<option value="${esc(s.id)}"${s.id === targetSubjectId ? ' selected' : ''}>${esc(s.name)} (${s.questions.length} câu)</option>`).join('')}</select></label>`}
        </div>
        ${mismatch ? `<div class="pack-warn-strip pack-mismatch-guard">
          <p><strong>Cảnh báo lệch tên môn!</strong> Gói này thuộc môn <strong>“${esc(pack.subjectName)}”</strong> nhưng bạn đang chọn nạp vào môn <strong>“${esc(targetSubObj?.name ?? '')}”</strong>.</p>
          <div class="pack-mismatch-actions">
            <label class="checkbox-row"><input type="checkbox" id="pack-mismatch-confirm"${mismatchConfirmed ? ' checked' : ''}><span>Tôi xác nhận cố tình gộp vào môn khác tên này</span></label>
            <button type="button" class="button secondary" data-pack-strategy="new-subject">Chuyển sang Tạo môn mới “${esc(pack.subjectName)}”</button>
          </div>
        </div>` : ''}
        ${strategy === 'replace' ? `<label class="checkbox-row pack-replace-confirm"><input type="checkbox" id="pack-replace-confirm"${replaceConfirmed ? ' checked' : ''}><span>Tôi hiểu hành động này sẽ <strong>xóa toàn bộ dữ liệu cũ</strong> thuộc các mục đã chọn trong môn đích trước khi nạp.</span></label>` : ''}
      </section>

      ${pack.topics.length ? `<section class="pack-card">
        <div class="pack-card-head"><h4>Chủ đề sẽ được đồng bộ (${pack.topics.length})</h4></div>
        <div class="pack-topic-chips">${pack.topics.map(t => `<span class="tag bank-pill">${esc(t)}</span>`).join('')}</div>
      </section>` : ''}

      ${pack.examSets.length && includeExams ? `<section class="pack-card">
        <div class="pack-card-head"><h4>Đề mẫu / Mã đề luyện riêng (${pack.examSets.length})</h4></div>
        <div class="pack-map-list">${examRows}</div>
      </section>` : ''}

      ${pack.documents.length && includeDocs ? `<section class="pack-card">
        <div class="pack-card-head"><h4>Ánh xạ Tài liệu ↔ Chủ đề ↔ Mindmap (${pack.documents.length})</h4><span class="hint">Có thể đổi chủ đề ngay tại đây</span></div>
        <div class="pack-map-list">${docRows}</div>
      </section>` : ''}

      ${commitError ? `<p class="inline-error" role="alert">${esc(commitError)}</p>` : ''}

      <div class="pack-commit-bar">
        <span class="hint">Mọi thao tác sẽ được áp dụng gọn trong 1 lần nạp.</span>
        <button type="button" class="button primary" data-pack-action="commit-pack"${canCommit ? '' : ' disabled'}>${committing ? 'Đang nạp vào ứng dụng…' : 'Nạp gói học liệu vào Exam Studio'}</button>
      </div>
    </div>`;
  }

  function renderExportDetailPanel(info: ReturnType<typeof exportItemsFor>): string {
    const enabledSections: Array<{ key: ExportDetailSection; label: string; countText: string }> = [];
    if (exportSel.bank && info.bankTopics.length > 0) {
      enabledSections.push({ key: 'bank', label: 'Chủ đề Ngân hàng', countText: `${selectedBankTopics.size}/${info.bankTopics.length}` });
    }
    if (exportSel.exams && info.sets.length > 0) {
      enabledSections.push({ key: 'exams', label: 'Đề mẫu (Mã đề)', countText: `${selectedExamIds.size}/${info.sets.length}` });
    }
    if (exportSel.presets && info.presets.length > 0) {
      enabledSections.push({ key: 'presets', label: 'Ma trận mẫu đề', countText: `${selectedPresetIds.size}/${info.presets.length}` });
    }
    if (exportSel.documents && info.docs.length > 0) {
      enabledSections.push({ key: 'documents', label: 'Tài liệu ôn tập', countText: `${selectedDocIds.size}/${info.docs.length}` });
    }
    if (exportSel.mindmaps && info.mindmaps.length > 0) {
      enabledSections.push({ key: 'mindmaps', label: 'Sơ đồ tư duy', countText: `${selectedMmDocIds.size}/${info.mindmaps.length}` });
    }

    if (!enabledSections.length) return '';

    if (!activeExportDetail || !enabledSections.some(s => s.key === activeExportDetail)) {
      activeExportDetail = enabledSections[0].key;
    }

    let itemsHtml = '';
    if (activeExportDetail === 'bank') {
      itemsHtml = info.bankTopics.map(t => {
        const checked = selectedBankTopics.has(t.name);
        return `<label class="pack-detail-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" data-pack-detail-item="bank" value="${esc(t.name)}"${checked ? ' checked' : ''}>
          <span class="pack-detail-name">${esc(t.name)}</span>
          <span class="pack-detail-meta">${t.count} câu</span>
        </label>`;
      }).join('');
    } else if (activeExportDetail === 'exams') {
      itemsHtml = info.sets.map(s => {
        const checked = selectedExamIds.has(s.id);
        return `<label class="pack-detail-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" data-pack-detail-item="exams" value="${esc(s.id)}"${checked ? ' checked' : ''}>
          <span class="pack-detail-name">${esc(s.name)}</span>
          <span class="pack-detail-meta">${s.questions.length} câu · ${s.duration}p</span>
        </label>`;
      }).join('');
    } else if (activeExportDetail === 'presets') {
      itemsHtml = info.presets.map(p => {
        const checked = selectedPresetIds.has(p.id);
        return `<label class="pack-detail-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" data-pack-detail-item="presets" value="${esc(p.id)}"${checked ? ' checked' : ''}>
          <span class="pack-detail-name">${esc(p.name)}</span>
          <span class="pack-detail-meta">${p.settings.count} câu</span>
        </label>`;
      }).join('');
    } else if (activeExportDetail === 'documents') {
      itemsHtml = info.docs.map(d => {
        const checked = selectedDocIds.has(d.id);
        return `<label class="pack-detail-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" data-pack-detail-item="documents" value="${esc(d.id)}"${checked ? ' checked' : ''}>
          <span class="pack-detail-name">${esc(d.title)}</span>
          <span class="pack-detail-meta">${documentKindLabel(d.kind)} · ${formatFileSize(d.size)}</span>
        </label>`;
      }).join('');
    } else if (activeExportDetail === 'mindmaps') {
      itemsHtml = info.mindmaps.map(d => {
        const checked = selectedMmDocIds.has(d.id);
        return `<label class="pack-detail-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" data-pack-detail-item="mindmaps" value="${esc(d.id)}"${checked ? ' checked' : ''}>
          <span class="pack-detail-name">${esc(d.title)}</span>
          <span class="pack-detail-meta">${countMindMapNodes(d.mindmap!)} nút</span>
        </label>`;
      }).join('');
    }

    return `<section class="pack-card pack-detail-card">
      <div class="pack-detail-head">
        <div class="pack-detail-tabs" role="tablist">
          ${enabledSections.map(s => `<button type="button" class="pack-detail-tab ${activeExportDetail === s.key ? 'is-active' : ''}" data-pack-detail-tab="${s.key}">${s.label} <span class="pack-detail-pill">${s.countText}</span></button>`).join('')}
        </div>
        <div class="pack-detail-bulk">
          <button type="button" class="button secondary pack-mini-btn" data-pack-detail-bulk="all" data-section="${activeExportDetail}">Chọn hết</button>
          <button type="button" class="button secondary pack-mini-btn" data-pack-detail-bulk="none" data-section="${activeExportDetail}">Bỏ chọn</button>
        </div>
      </div>
      <div class="pack-detail-grid">${itemsHtml}</div>
    </section>`;
  }

  function renderExportTab(): { body: string; footer: string } {
    if (!host.subjects.length) {
      return {
        body: `<div class="pack-empty-stage">
          <h3>Chưa có môn học nào để xuất</h3>
          <p class="hint">Hãy tạo môn học hoặc nạp một gói Study Pack trước.</p>
        </div>`,
        footer: '',
      };
    }

    const info = exportItemsFor(exportSubjectId);
    const allOn = isFullExportSelected(info);

    const selectedBankQuestionCount = exportSel.bank
      ? info.bankTopics.filter(t => selectedBankTopics.has(t.name)).reduce((s, t) => s + t.count, 0)
      : 0;
    const selectedExamCount = exportSel.exams ? selectedExamIds.size : 0;
    const selectedPresetCount = exportSel.presets ? selectedPresetIds.size : 0;
    const selectedDocCount = exportSel.documents ? selectedDocIds.size : 0;
    const selectedMmCount = exportSel.mindmaps ? selectedMmDocIds.size : 0;

    const canExport = !exporting && (
      selectedBankQuestionCount > 0
      || selectedExamCount > 0
      || selectedPresetCount > 0
      || selectedDocCount > 0
      || selectedMmCount > 0
    );

    const summaryParts: string[] = [];
    if (selectedBankQuestionCount > 0) summaryParts.push(`${selectedBankQuestionCount} câu (${selectedBankTopics.size} chủ đề)`);
    if (selectedExamCount > 0) summaryParts.push(`${selectedExamCount} mã đề`);
    if (selectedPresetCount > 0) summaryParts.push(`${selectedPresetCount} ma trận`);
    if (selectedDocCount > 0) summaryParts.push(`${selectedDocCount} tài liệu`);
    if (selectedMmCount > 0) summaryParts.push(`${selectedMmCount} mindmap`);

    const tile = (
      key: ExportDetailSection | 'all',
      iconSvg: string,
      title: string,
      meta: string,
      selected: boolean,
      disabled = false,
      focused = false,
    ) => `<button type="button" class="pack-export-tile ${selected ? 'is-selected' : ''} ${focused ? 'is-focused' : ''} ${disabled ? 'is-disabled' : ''}" data-pack-export-box="${key}" aria-pressed="${selected}"${disabled ? ' disabled' : ''}>
      <span class="pack-tile-icon" aria-hidden="true">${iconSvg}</span>
      <span class="pack-tile-copy">
        <strong class="pack-tile-title">${title}</strong>
        <span class="pack-tile-meta">${meta}</span>
      </span>
      <span class="pack-tile-check" aria-hidden="true">${packIcons.check}</span>
    </button>`;

    const body = `<div class="pack-export-shell">
      <div class="pack-export-subject-bar">
        <label class="pack-inline-label" for="pack-export-subject">Môn học cần đóng gói</label>
        <select id="pack-export-subject" class="pack-subject-select">${host.subjects.map(s => `<option value="${esc(s.id)}"${s.id === exportSubjectId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      </div>

      <section class="pack-card">
        <div class="pack-card-head">
          <h4>Chọn thành phần đưa vào gói Study Pack (.zip)</h4>
          <span class="hint">Ấn vào từng ô để bật/tắt — tùy chọn chi tiết từng chủ đề &amp; tài liệu ở bên dưới</span>
        </div>
        <div class="pack-export-grid">
          ${tile('all', packIcons.layers, 'Tất cả (Full Pack)', 'Chọn nhanh toàn bộ môn học', allOn)}
          ${tile('bank', packIcons.bank, 'Ngân hàng câu hỏi', `${selectedBankQuestionCount}/${info.bankCount} câu · ${selectedBankTopics.size}/${info.bankTopics.length} chủ đề`, exportSel.bank && selectedBankQuestionCount > 0, info.bankCount === 0, activeExportDetail === 'bank')}
          ${tile('exams', packIcons.exam, 'Đề mẫu (Mã đề)', `${selectedExamCount}/${info.sets.length} mã đề luyện riêng`, exportSel.exams && selectedExamCount > 0, info.sets.length === 0, activeExportDetail === 'exams')}
          ${tile('presets', packIcons.sparkle, 'Ma trận mẫu đề', `${selectedPresetCount}/${info.presets.length} cấu hình mẫu`, exportSel.presets && selectedPresetCount > 0, info.presets.length === 0, activeExportDetail === 'presets')}
          ${tile('documents', packIcons.doc, 'Tài liệu ôn tập', `${selectedDocCount}/${info.docs.length} tài liệu · ${formatFileSize(info.docBytes)}`, exportSel.documents && selectedDocCount > 0, info.docs.length === 0, activeExportDetail === 'documents')}
          ${tile('mindmaps', packIcons.mindmap, 'Sơ đồ tư duy', `${selectedMmCount}/${info.mindmaps.length} sơ đồ${!exportSel.documents && exportSel.mindmaps ? ' (độc lập)' : ''}`, exportSel.mindmaps && selectedMmCount > 0, info.mindmaps.length === 0, activeExportDetail === 'mindmaps')}
        </div>
      </section>

      ${renderExportDetailPanel(info)}
    </div>`;

    const footer = `<div class="pack-pinned-bar">
      <span class="hint">${summaryParts.length ? `Sẽ đóng gói: <strong>${esc(summaryParts.join(' · '))}</strong>` : 'Hãy chọn ít nhất 1 thành phần để xuất gói .zip.'}</span>
      <button type="button" class="button primary" data-pack-action="run-export"${canExport ? '' : ' disabled'}>${packIcons.download} ${exporting ? 'Đang đóng gói .ZIP…' : 'Xuất Study Pack (.zip)'}</button>
    </div>`;

    return { body, footer };
  }

  function renderTemplateTab(): string {
    const selectedSubject = host.subjects.find(s => s.id === promptSubjectId);
    const subjectName = selectedSubject ? selectedSubject.name : customSubjectName.trim();
    const topicList = selectedSubject ? topicsOf(selectedSubject).map(t => t.name) : [];
    const promptText = buildStudyPackAiPrompt({
      scope: promptScope,
      subjectName: subjectName || undefined,
      topics: topicList.length ? topicList : undefined,
    });

    return `<div class="pack-template-shell">
      <section class="pack-card pack-template-hero">
        <div class="pack-template-hero-copy">
          <h4>Gói mẫu chuẩn Exam Studio Study Pack v1 (.zip)</h4>
          <p class="hint">Gồm sẵn <code>manifest.json</code>, <code>bank/</code>, <code>exams/</code>, <code>presets/</code>, <code>docs/</code>, <code>mindmaps/</code> để tham khảo hoặc gửi kèm cho AI.</p>
        </div>
        <button type="button" class="button primary" data-pack-action="download-template">${packIcons.download} Tải gói mẫu chuẩn (.zip)</button>
      </section>

      <section class="pack-card pack-prompt-card">
        <div class="pack-card-head">
          <h4>Trình tạo Prompt chuẩn cho AI (ChatGPT / Claude / Gemini)</h4>
          <button type="button" class="button primary" data-pack-action="copy-ai-prompt">${packIcons.copy} Copy Prompt cho AI</button>
        </div>

        <div class="pack-prompt-toolbar">
          <div class="pack-scope-pills" role="group" aria-label="Phạm vi gói AI cần tạo">
            <button type="button" class="button chip ${promptScope === 'full' ? 'selected' : ''}" data-pack-scope="full">Trọn bộ (Full Pack)</button>
            <button type="button" class="button chip ${promptScope === 'bank_exams' ? 'selected' : ''}" data-pack-scope="bank_exams">Ngân hàng + Đề mẫu</button>
            <button type="button" class="button chip ${promptScope === 'docs_mindmaps' ? 'selected' : ''}" data-pack-scope="docs_mindmaps">Tài liệu + Mindmap</button>
          </div>
          <div class="pack-prompt-subject-inline">
            <select id="pack-prompt-subject" aria-label="Lấy sẵn tên môn và chủ đề từ app">
              <option value="">-- Nhập tên môn mới --</option>
              ${host.subjects.map(s => `<option value="${esc(s.id)}"${s.id === promptSubjectId ? ' selected' : ''}>${esc(s.name)} (${topicsOf(s).length} chủ đề)</option>`).join('')}
            </select>
            ${!promptSubjectId ? `<input type="text" id="pack-prompt-custom-subject" value="${esc(customSubjectName)}" placeholder="Tên môn dự kiến (VD: CO3011 - QLDAPM)">` : ''}
          </div>
        </div>

        <textarea class="pack-prompt-preview" id="pack-ai-prompt-text" readonly spellcheck="false">${esc(promptText)}</textarea>
      </section>
    </div>`;
  }

  function renderTabsMarkup(): string {
    return `<nav class="pack-ws-tabs" role="tablist" aria-label="Chức năng Study Pack Workspace">
      <button type="button" role="tab" class="pack-ws-tab ${tab === 'import' ? 'is-active' : ''}" aria-selected="${tab === 'import'}" data-pack-action="go-tab" data-tab="import">${packIcons.upload}<span>Nạp tài liệu</span></button>
      <button type="button" role="tab" class="pack-ws-tab ${tab === 'export' ? 'is-active' : ''}" aria-selected="${tab === 'export'}" data-pack-action="go-tab" data-tab="export">${packIcons.download}<span>Xuất tài liệu</span></button>
      <button type="button" role="tab" class="pack-ws-tab ${tab === 'template' ? 'is-active' : ''}" aria-selected="${tab === 'template'}" data-pack-action="go-tab" data-tab="template">${packIcons.sparkle}<span>Mẫu</span></button>
    </nav>`;
  }

  function render(resetScroll = false) {
    const prevBodyScroll = resetScroll ? 0 : (host.container.querySelector<HTMLElement>('.pack-ws-body')?.scrollTop ?? 0);
    const prevDetailScroll = resetScroll ? 0 : (host.container.querySelector<HTMLElement>('.pack-detail-grid')?.scrollTop ?? 0);

    let bodyHtml = '';
    let pinnedFooterHtml = '';
    if (tab === 'import') {
      bodyHtml = renderImportTab();
    } else if (tab === 'export') {
      const rendered = renderExportTab();
      bodyHtml = rendered.body;
      pinnedFooterHtml = rendered.footer;
    } else {
      bodyHtml = renderTemplateTab();
    }

    if (host.headerTabsContainer) {
      host.headerTabsContainer.innerHTML = renderTabsMarkup();
    }

    host.container.innerHTML = `<div class="pack-ws-shell">
      ${host.headerTabsContainer ? '' : `<header class="pack-ws-header"><div class="pack-ws-header-right">${renderTabsMarkup()}</div></header>`}
      <div class="pack-ws-body">${bodyHtml}</div>
      ${pinnedFooterHtml}
    </div>`;

    bindInteractions();
    enhanceSelects(host.container);

    if (prevBodyScroll > 0) {
      const nextBody = host.container.querySelector<HTMLElement>('.pack-ws-body');
      if (nextBody) nextBody.scrollTop = prevBodyScroll;
    }
    if (prevDetailScroll > 0) {
      const nextDetail = host.container.querySelector<HTMLElement>('.pack-detail-grid');
      if (nextDetail) nextDetail.scrollTop = prevDetailScroll;
    }
  }

  function bindInteractions() {
    const root = host.container;

    const dropzone = root.querySelector<HTMLElement>('#pack-dropzone');
    const fileInput = root.querySelector<HTMLInputElement>('#pack-file-input');
    if (dropzone && fileInput) {
      dropzone.addEventListener('dragover', e => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
      dropzone.addEventListener('drop', e => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
        const file = e.dataTransfer?.files?.[0];
        if (file) void handleInputFile(file);
      });
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (file) void handleInputFile(file);
      });
    }

    root.querySelector<HTMLInputElement>('#pack-new-subject-name')?.addEventListener('input', e => {
      newSubjectName = (e.target as HTMLInputElement).value;
      const btn = root.querySelector<HTMLButtonElement>('[data-pack-action="commit-pack"]');
      if (btn) btn.disabled = !newSubjectName.trim();
    });

    root.querySelector<HTMLSelectElement>('#pack-target-subject')?.addEventListener('change', e => {
      targetSubjectId = (e.target as HTMLSelectElement).value;
      mismatchConfirmed = false;
      render();
    });

    root.querySelector<HTMLInputElement>('#pack-mismatch-confirm')?.addEventListener('change', e => {
      mismatchConfirmed = (e.target as HTMLInputElement).checked;
      render();
    });

    root.querySelector<HTMLInputElement>('#pack-replace-confirm')?.addEventListener('change', e => {
      replaceConfirmed = (e.target as HTMLInputElement).checked;
      render();
    });

    root.querySelectorAll<HTMLInputElement>('[data-pack-toggle]').forEach(el => {
      el.addEventListener('change', () => {
        const key = el.dataset.packToggle;
        if (key === 'bank') includeBank = el.checked;
        if (key === 'exams') includeExams = el.checked;
        if (key === 'presets') includePresets = el.checked;
        if (key === 'docs') includeDocs = el.checked;
        render();
      });
    });

    root.querySelectorAll<HTMLSelectElement>('[data-pack-doc-topic]').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = Number(sel.dataset.packDocTopic);
        const val = sel.value.trim();
        docTopicOverrides.set(idx, val ? [val] : []);
      });
    });

    root.querySelectorAll<HTMLInputElement>('[data-pack-exam-bank]').forEach(cb => {
      cb.addEventListener('change', () => {
        const idx = Number(cb.dataset.packExamBank);
        examAlsoBankOverrides.set(idx, cb.checked);
      });
    });

    root.querySelector<HTMLSelectElement>('#pack-export-subject')?.addEventListener('change', e => {
      exportSubjectId = (e.target as HTMLSelectElement).value;
      resetExportGranularForSubject(exportSubjectId);
      render();
    });

    root.querySelectorAll<HTMLInputElement>('[data-pack-detail-item]').forEach(cb => {
      cb.addEventListener('change', () => {
        const kind = cb.dataset.packDetailItem as ExportDetailSection;
        const val = cb.value;
        const targetSet = kind === 'bank' ? selectedBankTopics
          : kind === 'exams' ? selectedExamIds
            : kind === 'presets' ? selectedPresetIds
              : kind === 'documents' ? selectedDocIds
                : selectedMmDocIds;
        if (cb.checked) targetSet.add(val);
        else targetSet.delete(val);
        render();
      });
    });

    root.querySelector<HTMLSelectElement>('#pack-prompt-subject')?.addEventListener('change', e => {
      promptSubjectId = (e.target as HTMLSelectElement).value;
      render();
    });

    root.querySelector<HTMLInputElement>('#pack-prompt-custom-subject')?.addEventListener('input', e => {
      customSubjectName = (e.target as HTMLInputElement).value;
      const preview = root.querySelector<HTMLTextAreaElement>('#pack-ai-prompt-text');
      if (preview) {
        preview.value = buildStudyPackAiPrompt({
          scope: promptScope,
          subjectName: customSubjectName.trim() || undefined,
        });
      }
    });
  }

  const onClick = async (e: Event) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-pack-action],[data-pack-strategy],[data-pack-export-box],[data-pack-scope],[data-pack-detail-tab],[data-pack-detail-bulk]',
    );
    if (!target) return;

    const strat = target.dataset.packStrategy as PackImportStrategy | undefined;
    if (strat && !target.hasAttribute('disabled')) {
      strategy = strat;
      replaceConfirmed = false;
      mismatchConfirmed = false;
      render();
      return;
    }

    const detailTab = target.dataset.packDetailTab as ExportDetailSection | undefined;
    if (detailTab) {
      activeExportDetail = detailTab;
      render();
      return;
    }

    const bulkDir = target.dataset.packDetailBulk as 'all' | 'none' | undefined;
    if (bulkDir) {
      const sec = target.dataset.section as ExportDetailSection;
      const info = exportItemsFor(exportSubjectId);
      if (sec === 'bank') {
        selectedBankTopics.clear();
        if (bulkDir === 'all') info.bankTopics.forEach(t => selectedBankTopics.add(t.name));
      } else if (sec === 'exams') {
        selectedExamIds.clear();
        if (bulkDir === 'all') info.sets.forEach(s => selectedExamIds.add(s.id));
      } else if (sec === 'presets') {
        selectedPresetIds.clear();
        if (bulkDir === 'all') info.presets.forEach(p => selectedPresetIds.add(p.id));
      } else if (sec === 'documents') {
        selectedDocIds.clear();
        if (bulkDir === 'all') info.docs.forEach(d => selectedDocIds.add(d.id));
      } else if (sec === 'mindmaps') {
        selectedMmDocIds.clear();
        if (bulkDir === 'all') info.mindmaps.forEach(d => selectedMmDocIds.add(d.id));
      }
      render();
      return;
    }

    const box = target.dataset.packExportBox as (ExportDetailSection | 'all') | undefined;
    if (box && !target.hasAttribute('disabled')) {
      const info = exportItemsFor(exportSubjectId);
      if (box === 'all') {
        const next = !isFullExportSelected(info);
        if (next) {
          resetExportGranularForSubject(exportSubjectId);
        } else {
          exportSel = { bank: false, exams: false, presets: false, documents: false, mindmaps: false };
          selectedBankTopics.clear();
          selectedExamIds.clear();
          selectedPresetIds.clear();
          selectedDocIds.clear();
          selectedMmDocIds.clear();
          activeExportDetail = null;
        }
      } else {
        const nextOn = !exportSel[box];
        exportSel = { ...exportSel, [box]: nextOn };
        if (nextOn) {
          // Ensure items in this category are populated if it was empty
          if (box === 'bank' && !selectedBankTopics.size) info.bankTopics.forEach(t => selectedBankTopics.add(t.name));
          if (box === 'exams' && !selectedExamIds.size) info.sets.forEach(s => selectedExamIds.add(s.id));
          if (box === 'presets' && !selectedPresetIds.size) info.presets.forEach(p => selectedPresetIds.add(p.id));
          if (box === 'documents' && !selectedDocIds.size) info.docs.forEach(d => selectedDocIds.add(d.id));
          if (box === 'mindmaps' && !selectedMmDocIds.size) info.mindmaps.forEach(d => selectedMmDocIds.add(d.id));
          activeExportDetail = box;
        } else if (activeExportDetail === box) {
          activeExportDetail = null;
        }
      }
      render();
      return;
    }

    const scope = target.dataset.packScope as PackAiPromptScope | undefined;
    if (scope) {
      promptScope = scope;
      render();
      return;
    }

    const action = target.dataset.packAction;
    if (!action) return;

    if (action === 'go-tab') {
      const next = target.dataset.tab as PackWorkspaceTab;
      if (next && next !== tab) {
        tab = next;
        render(true);
      }
    } else if (action === 'pick-zip') {
      host.container.querySelector<HTMLInputElement>('#pack-file-input')?.click();
    } else if (action === 'reset-import') {
      pack = null;
      commitResult = null;
      commitError = '';
      render();
    } else if (action === 'copy-error-log' && pack) {
      const ok = await copyText(buildAiErrorRepairPrompt(pack));
      host.onNotify(ok ? 'Đã copy báo cáo lỗi & đề xuất sửa — bạn có thể dán thẳng cho AI sửa!' : 'Không copy được vào clipboard.');
    } else if (action === 'download-error-log' && pack) {
      downloadTextFile(`study-pack-errors-${Date.now()}.md`, buildAiErrorRepairPrompt(pack));
      host.onNotify('Đã tải xuống file báo cáo lỗi (.md).');
    } else if (action === 'commit-pack' && pack && pack.valid) {
      committing = true;
      commitError = '';
      render();
      try {
        commitResult = await host.onCommitPack({
          pack,
          strategy,
          targetSubjectId,
          newSubjectName: newSubjectName.trim(),
          includeBank,
          includeExams,
          includePresets,
          includeDocs,
          docTopicOverrides,
          examAlsoBankOverrides,
        });
      } catch (err) {
        commitError = (err as Error).message || 'Không thể nạp gói học liệu.';
      } finally {
        committing = false;
        render();
      }
    } else if (action === 'undo-commit' && commitResult && host.onUndoCommit) {
      undoing = true;
      render();
      try {
        await host.onUndoCommit(commitResult);
        commitResult = null;
        pack = null;
      } catch (err) {
        host.onNotify((err as Error).message || 'Không thể hoàn tác đợt nạp.');
      } finally {
        undoing = false;
        render();
      }
    } else if (action === 'run-export') {
      exporting = true;
      render();
      try {
        await host.onExportPack(exportSubjectId, {
          bank: exportSel.bank && selectedBankTopics.size > 0,
          exams: exportSel.exams && selectedExamIds.size > 0,
          presets: exportSel.presets && selectedPresetIds.size > 0,
          documents: exportSel.documents && selectedDocIds.size > 0,
          mindmaps: exportSel.mindmaps && selectedMmDocIds.size > 0,
          bankTopics: [...selectedBankTopics],
          examSetIds: [...selectedExamIds],
          presetIds: [...selectedPresetIds],
          documentIds: [...selectedDocIds],
          mindmapDocIds: [...selectedMmDocIds],
        });
      } catch (err) {
        host.onNotify((err as Error).message || 'Xuất gói thất bại.');
      } finally {
        exporting = false;
        render();
      }
    } else if (action === 'download-template') {
      host.onDownloadTemplate();
    } else if (action === 'copy-ai-prompt') {
      const text = host.container.querySelector<HTMLTextAreaElement>('#pack-ai-prompt-text')?.value ?? '';
      const ok = await copyText(text);
      host.onNotify(ok ? 'Đã copy Prompt chuẩn Study Pack v1 cho AI!' : 'Không copy được vào clipboard.');
    }
  };

  host.container.addEventListener('click', onClick);
  host.headerTabsContainer?.addEventListener('click', onClick);
  render(true);

  return {
    destroy() {
      host.container.removeEventListener('click', onClick);
      host.headerTabsContainer?.removeEventListener('click', onClick);
      host.container.innerHTML = '';
      if (host.headerTabsContainer) host.headerTabsContainer.innerHTML = '';
    },
  };
}
