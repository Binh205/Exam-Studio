import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyleKit } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import { allFontOptions } from './fonts';
import { escapeHtml } from './content';
import {
  extractOutlineFromMarkdown,
  htmlToMarkdown,
  htmlToPlainText,
  markdownToHtml,
  plainTextToHtml,
} from './docFormats';
import type { CustomFont } from './types';

export type DocumentWorkspaceMode = 'read' | 'edit';

export interface DocumentEditorController {
  getMode(): DocumentWorkspaceMode;
  setMode(mode: DocumentWorkspaceMode): void;
  getZoom(): number;
  setZoom(zoom: number): void;
  isDirty(): boolean;
  getSerializedText(): string;
  markSaved(): void;
  destroy(): void;
}

const FONT_SIZES = [12, 13, 14, 15, 16, 18, 20, 24, 28, 32];
const TEXT_COLORS = ['#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0d9488', '#2563eb', '#7c3aed', '#64748b'];
const HIGHLIGHT_COLORS = ['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa', '#ddd6fe', '#e2e8f0', '#fecaca'];
const MATH_TEMPLATES = [
  { label: 'a/b', value: '\\(\\frac{a}{b}\\)', title: 'Phân số' },
  { label: '√x', value: '\\(\\sqrt{x}\\)', title: 'Căn bậc hai' },
  { label: 'xⁿ', value: '\\(x^{2}\\)', title: 'Số mũ' },
  { label: 'xₙ', value: '\\(x_{n}\\)', title: 'Chỉ số dưới' },
  { label: '∑', value: '\\(\\sum_{i=1}^{n}\\)', title: 'Tổng sigma' },
  { label: '∫', value: '\\(\\int_{a}^{b}\\)', title: 'Tích phân' },
  { label: 'lim', value: '\\(\\lim_{x \\to 0}\\)', title: 'Giới hạn' },
  { label: '[…]', value: '\\[a^{2} + b^{2} = c^{2}\\]', title: 'Công thức dòng riêng' },
];
const MATH_SYMBOLS = [
  '≤', '≥', '≠', '≈', '±', '×', '÷', '→',
  '∈', '∉', '⊂', '∪', '∩', '∞', 'π', '√',
  'α', 'β', 'θ', 'λ', 'Δ', 'Ω', '∑', '∏',
];

const RECENT_LIMIT = 5;
function loadRecentColors(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c)).slice(0, RECENT_LIMIT)
      : [];
  } catch { return []; }
}
function saveRecentColor(key: string, list: string[], color: string): string[] {
  const normalized = color.trim().toLowerCase();
  const next = [normalized, ...list.filter(c => c.toLowerCase() !== normalized)].slice(0, RECENT_LIMIT);
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

const icons = {
  undo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>`,
  redo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>`,
  bold: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/></svg>`,
  italic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/></svg>`,
  underline: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" x2="20" y1="20" y2="20"/></svg>`,
  strike: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/></svg>`,
  code: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  codeBlock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9-3 3 3 3"/><path d="m14 9 3 3-3 3"/></svg>`,
  bulletList: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="9" x2="20" y1="6" y2="6"/><line x1="9" x2="20" y1="12" y2="12"/><line x1="9" x2="20" y1="18" y2="18"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/></svg>`,
  orderedList: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" x2="20" y1="6" y2="6"/><line x1="10" x2="20" y1="12" y2="12"/><line x1="10" x2="20" y1="18" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>`,
  quote: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>`,
  table: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" x2="21" y1="10" y2="10"/><line x1="3" x2="21" y1="15" y2="15"/><line x1="12" x2="12" y1="4" y2="20"/></svg>`,
  highlight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>`,
  image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`,
  clear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>`,
  math: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5H7l6 7-6 7h11"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
};

function getFontSizePx(editor: Editor): number {
  const raw = editor.getAttributes('textStyle').fontSize as string | undefined;
  const parsed = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) ? parsed : 15;
}

export function mountDocumentWorkspace(params: {
  container: HTMLElement;
  format: 'md' | 'txt' | 'docx';
  initialText: string;
  initialReadHtml: string;
  customFonts?: CustomFont[];
  initialMode?: DocumentWorkspaceMode;
  onDirtyChange?: (dirty: boolean) => void;
  onModeChange?: (mode: DocumentWorkspaceMode) => void;
  onZoomChange?: (zoom: number) => void;
  onSaveShortcut?: () => void;
}): DocumentEditorController {
  const { container, format, customFonts = [] } = params;
  const editable = format === 'md' || format === 'txt';
  let mode: DocumentWorkspaceMode = editable ? (params.initialMode ?? 'read') : 'read';
  let zoom = 100;
  let dirty = false;
  let initialEditorHtml = '';
  let currentText = params.initialText;
  let editor: Editor | null = null;
  const hasToc = format === 'md' || format === 'docx';
  let tocVisible = hasToc;
  let tocWidth = 236;

  const fonts = allFontOptions(customFonts);
  let recentTextColors = loadRecentColors('exam-studio-recent-text-colors');
  let recentHighlightColors = loadRecentColors('exam-studio-recent-hl-colors');

  container.innerHTML = `
    <div class="doc-ws-body ${mode === 'edit' ? 'is-editing' : 'is-reading'} ${tocVisible ? 'has-toc' : ''}" id="doc-ws-body" style="--doc-toc-w: ${tocWidth}px">
      ${hasToc ? `
      <button type="button" class="doc-toc-toggle" id="doc-toc-toggle" data-doc-toc="toggle" title="${tocVisible ? 'Thu gọn mục lục' : 'Hiện mục lục'}" aria-label="${tocVisible ? 'Thu gọn mục lục' : 'Hiện mục lục'}" aria-expanded="${tocVisible}">
        <span class="pt-icon pt-icon-open">${icons.bulletList}</span>
        <span class="pt-icon pt-icon-close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg></span>
      </button>
      <aside class="doc-toc-panel" id="doc-toc-panel" aria-hidden="${!tocVisible}">
        <div class="doc-toc-inner">
          <div class="doc-toc-head">
            <span>Mục lục</span>
          </div>
          <nav class="doc-toc-list" id="doc-toc-list" aria-label="Mục lục tài liệu"></nav>
        </div>
      </aside>
      <div class="doc-toc-resizer" id="doc-toc-resizer" role="separator" aria-orientation="vertical" aria-label="Kéo để chỉnh độ rộng mục lục" title="Kéo để chỉnh độ rộng mục lục"></div>` : ''}
      <div class="doc-stage-wrap">
        <div class="doc-stage" id="doc-stage">
          <div class="doc-paper" id="doc-paper" style="--doc-zoom: 1">
            <div class="doc-read-view" id="doc-read-view"></div>
            <div class="doc-edit-view" id="doc-edit-view" hidden></div>
          </div>
        </div>
      </div>
      ${editable ? `
      <aside class="rt-sidebar doc-rt-sidebar" id="doc-rt-sidebar" aria-label="Thanh công cụ định dạng tài liệu" aria-hidden="${mode !== 'edit'}">
        <div class="doc-rt-inner">
        <div class="rt-side-view" id="doc-rt-main">
          <div class="rt-side-head">
            <span class="rt-side-target">Định dạng</span>
            <div class="rt-head-actions">
              <button type="button" class="rt-icon-btn" data-dcmd="undo" title="Hoàn tác (Ctrl+Z)">${icons.undo}</button>
              <button type="button" class="rt-icon-btn" data-dcmd="redo" title="Làm lại (Ctrl+Y)">${icons.redo}</button>
              <button type="button" class="rt-icon-btn" data-dcmd="clear" title="Xóa định dạng">${icons.clear}</button>
            </div>
          </div>

          <div class="rt-side-section">
            <span class="rt-mini-label">Tiêu đề</span>
            <div class="doc-heading-row">
              <button type="button" class="rt-icon-btn doc-h-btn" data-dcmd="h1" title="Tiêu đề 1 (H1)">H1</button>
              <button type="button" class="rt-icon-btn doc-h-btn" data-dcmd="h2" title="Tiêu đề 2 (H2)">H2</button>
              <button type="button" class="rt-icon-btn doc-h-btn" data-dcmd="h3" title="Tiêu đề 3 (H3)">H3</button>
              <button type="button" class="rt-icon-btn doc-h-btn" data-dcmd="p" title="Đoạn văn thường">P</button>
            </div>
            <div class="rt-combo" id="doc-rt-font-combo">
              <input type="text" class="rt-side-input rt-combo-input" id="doc-rt-font-input" placeholder="Phông chữ mặc định" autocomplete="off" spellcheck="false">
              <button type="button" class="rt-combo-toggle" id="doc-rt-font-toggle" tabindex="-1">▾</button>
              <div class="rt-combo-menu" id="doc-rt-font-menu" hidden></div>
            </div>
            <div class="rt-size-row">
              <button type="button" class="rt-icon-btn rt-size-step" data-dcmd="sizeDec" title="Giảm cỡ chữ">−</button>
              <div class="rt-combo rt-size-combo" id="doc-rt-size-combo">
                <input type="text" class="rt-side-input rt-combo-input" id="doc-rt-size-input" inputmode="numeric" value="15" autocomplete="off">
                <button type="button" class="rt-combo-toggle" id="doc-rt-size-toggle" tabindex="-1">▾</button>
                <div class="rt-combo-menu" id="doc-rt-size-menu" hidden>
                  ${FONT_SIZES.map(s => `<button type="button" class="rt-combo-item" data-dsize="${s}">${s} px</button>`).join('')}
                </div>
              </div>
              <button type="button" class="rt-icon-btn rt-size-step" data-dcmd="sizeInc" title="Tăng cỡ chữ">+</button>
            </div>
          </div>

          <div class="rt-side-section">
            <span class="rt-mini-label">Kiểu chữ</span>
            <div class="rt-action-grid">
              <button type="button" class="rt-row-btn" data-dcmd="bold" title="In đậm (Ctrl+B)">${icons.bold}<span>In đậm</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="italic" title="In nghiêng (Ctrl+I)">${icons.italic}<span>In nghiêng</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="underline" title="Gạch chân (Ctrl+U)">${icons.underline}<span>Gạch chân</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="strike" title="Gạch ngang">${icons.strike}<span>Gạch ngang</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="subscript" title="Chỉ số dưới"><span class="rt-txt-icon">x<sub>2</sub></span><span>Chỉ số dưới</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="superscript" title="Số mũ"><span class="rt-txt-icon">x<sup>2</sup></span><span>Số mũ</span></button>
            </div>
          </div>

          <div class="rt-side-section">
            <span class="rt-mini-label">Màu sắc</span>
            <div class="rt-action-grid">
              <button type="button" class="rt-row-btn" data-dpop="text" id="doc-rt-text-trigger" title="Màu chữ">
                <span class="rt-color-mini"><span class="rt-color-glyph">A</span><span class="rt-color-bar" id="doc-rt-text-bar" style="background:#dc2626"></span></span>
                <span>Màu chữ</span>
              </button>
              <button type="button" class="rt-row-btn" data-dpop="highlight" id="doc-rt-hl-trigger" title="Tô sáng nền">
                <span class="rt-color-mini">${icons.highlight}<span class="rt-color-bar" id="doc-rt-hl-bar" style="background:#fef08a"></span></span>
                <span>Tô nền</span>
              </button>
            </div>
          </div>

          <div class="rt-side-section">
            <span class="rt-mini-label">Cấu trúc & Chèn</span>
            <div class="rt-action-grid">
              <button type="button" class="rt-row-btn" data-dcmd="bulletList" title="Danh sách chấm">${icons.bulletList}<span>Danh sách</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="orderedList" title="Danh sách số">${icons.orderedList}<span>Đánh số</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="code" title="Mã nội dòng">${icons.code}<span>Mã dòng</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="codeBlock" title="Khối code">${icons.codeBlock}<span>Khối code</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="blockquote" title="Trích dẫn">${icons.quote}<span>Trích dẫn</span></button>
              <button type="button" class="rt-row-btn" data-dcmd="table" title="Chèn bảng 3×3">${icons.table}<span>Chèn bảng</span></button>
            </div>
            <div class="rt-action-list">
              <button type="button" class="rt-row-btn rt-row-full rt-img-row" data-dcmd="image" title="Chèn ảnh từ máy">${icons.image}<span>Chèn ảnh từ máy</span></button>
              <button type="button" class="rt-row-btn rt-row-full" data-dcmd="openMath" title="Công thức & Ký hiệu Toán">${icons.math}<span>Công thức Toán</span><span class="rt-chevron">›</span></button>
            </div>
            <input type="file" id="doc-rt-image-file" accept="image/*" hidden>
          </div>
        </div>

        <div class="rt-side-view" id="doc-rt-math" hidden>
          <div class="rt-side-head">
            <button type="button" class="rt-back-btn" data-dcmd="closeMath">${icons.back}<span>Quay lại</span></button>
          </div>
          <div class="rt-side-section">
            <span class="rt-mini-label">Mẫu công thức (LaTeX)</span>
            <div class="rt-math-grid">
              ${MATH_TEMPLATES.map(m => `<button type="button" class="rt-math-btn" data-dmath="${escapeHtml(m.value)}" title="${escapeHtml(m.title)}">${m.label}</button>`).join('')}
            </div>
          </div>
          <div class="rt-side-section">
            <span class="rt-mini-label">Ký hiệu toán học</span>
            <div class="rt-symbol-grid">
              ${MATH_SYMBOLS.map(sym => `<button type="button" class="rt-math-btn" data-dsym="${escapeHtml(sym)}">${sym}</button>`).join('')}
            </div>
          </div>
        </div>

        <div class="rt-color-drawer" id="doc-rt-pop-text" hidden>
          <span class="rt-mini-label">Màu chữ</span>
          <div class="rt-swatch-row">
            <button type="button" class="rt-swatch rt-swatch-none" data-dcmd="resetColor" title="Mặc định"></button>
            ${TEXT_COLORS.map(c => `<button type="button" class="rt-swatch" data-dcolor="${c}" style="background:${c}"></button>`).join('')}
            <label class="rt-swatch rt-swatch-picker" title="Chọn màu tùy ý">${icons.plus}<input type="color" id="doc-rt-text-picker" value="#dc2626"></label>
          </div>
          <div class="rt-recent-colors" id="doc-rt-recent-text-wrap">
            <span class="rt-recent-label">Dùng gần đây</span>
            <div class="rt-swatch-row" id="doc-rt-recent-text"></div>
          </div>
        </div>

        <div class="rt-color-drawer" id="doc-rt-pop-highlight" hidden>
          <span class="rt-mini-label">Tô sáng nền</span>
          <div class="rt-swatch-row">
            <button type="button" class="rt-swatch rt-swatch-none" data-dcmd="resetHighlight" title="Không tô"></button>
            ${HIGHLIGHT_COLORS.map(c => `<button type="button" class="rt-swatch" data-dhl="${c}" style="background:${c}"></button>`).join('')}
            <label class="rt-swatch rt-swatch-picker" title="Chọn màu tùy ý">${icons.plus}<input type="color" id="doc-rt-hl-picker" value="#fef08a"></label>
          </div>
          <div class="rt-recent-colors" id="doc-rt-recent-hl-wrap">
            <span class="rt-recent-label">Dùng gần đây</span>
            <div class="rt-swatch-row" id="doc-rt-recent-hl"></div>
          </div>
        </div>
        </div>
      </aside>` : ''}
    </div>
  `;

  const bodyEl = container.querySelector<HTMLElement>('#doc-ws-body')!;
  const tocPanel = container.querySelector<HTMLElement>('#doc-toc-panel');
  const tocResizer = container.querySelector<HTMLElement>('#doc-toc-resizer');
  const tocToggle = container.querySelector<HTMLButtonElement>('#doc-toc-toggle');
  const tocList = container.querySelector<HTMLElement>('#doc-toc-list');
  const stageEl = container.querySelector<HTMLElement>('#doc-stage')!;
  const paperEl = container.querySelector<HTMLElement>('#doc-paper')!;
  const readEl = container.querySelector<HTMLElement>('#doc-read-view')!;
  const editEl = container.querySelector<HTMLElement>('#doc-edit-view')!;
  const sidebarEl = container.querySelector<HTMLElement>('#doc-rt-sidebar');

  function setTocVisible(visible: boolean) {
    if (!hasToc) return;
    tocVisible = visible;
    tocPanel?.setAttribute('aria-hidden', String(!tocVisible));
    if (tocToggle) {
      tocToggle.setAttribute('aria-expanded', String(tocVisible));
      tocToggle.setAttribute('aria-label', tocVisible ? 'Thu gọn mục lục' : 'Hiện mục lục');
      tocToggle.title = tocVisible ? 'Thu gọn mục lục' : 'Hiện mục lục';
    }
    bodyEl.classList.toggle('has-toc', tocVisible);
  }

  function renderReadView() {
    if (format === 'md') {
      readEl.innerHTML = markdownToHtml(currentText, { forEditor: false });
    } else if (format === 'txt') {
      readEl.innerHTML = `<pre class="doc-plain-pre">${escapeHtml(currentText)}</pre>`;
    } else {
      readEl.innerHTML = params.initialReadHtml;
    }
    const headings = readEl.querySelectorAll('h1, h2, h3, h4');
    headings.forEach((h, idx) => { h.id = `doc-h-${idx}`; });
    renderToc();
  }

  function renderToc() {
    if (!hasToc || !tocList) return;
    const items = extractOutlineFromMarkdown(currentText);
    if (!items.length) {
      tocList.innerHTML = '<p class="hint" style="font-size:12px;padding:4px 6px">Không có tiêu đề mục lục.</p>';
      return;
    }
    tocList.innerHTML = items
      .map(it => `<button type="button" class="doc-toc-item level-${it.level}" data-doc-jump="${escapeHtml(it.id)}" title="${escapeHtml(it.text)}">${escapeHtml(it.text)}</button>`)
      .join('');
  }

  function setDirty(next: boolean) {
    if (dirty === next) return;
    dirty = next;
    params.onDirtyChange?.(dirty);
  }

  function ensureEditor(): Editor {
    if (editor) return editor;
    const html = format === 'md' ? markdownToHtml(currentText, { forEditor: true }) : plainTextToHtml(currentText);
    editor = new Editor({
      element: editEl,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4] },
        }),
        TextStyleKit.configure({ lineHeight: false }),
        Highlight.configure({ multicolor: true }),
        Subscript,
        Superscript,
        Image.configure({ inline: true, allowBase64: true }),
        TableKit.configure({ table: { resizable: false } }),
        Placeholder.configure({ placeholder: 'Nhập nội dung tài liệu…' }),
      ],
      content: html,
      onUpdate: ({ editor: ed }) => {
        setDirty(ed.getHTML() !== initialEditorHtml);
        syncToolbar();
      },
      onSelectionUpdate: () => syncToolbar(),
      onFocus: () => syncToolbar(),
    });
    initialEditorHtml = editor.getHTML();
    return editor;
  }

  function syncTextFromEditor() {
    if (!editor) return;
    const html = editor.getHTML();
    currentText = format === 'md' ? htmlToMarkdown(html) : htmlToPlainText(html);
  }

  function setMode(next: DocumentWorkspaceMode) {
    if (!editable) return;
    if (mode === next) return;
    if (mode === 'edit' && next === 'read') {
      if (dirty) syncTextFromEditor();
      renderReadView();
    }
    mode = next;
    bodyEl.classList.toggle('is-editing', mode === 'edit');
    bodyEl.classList.toggle('is-reading', mode === 'read');
    readEl.hidden = mode === 'edit';
    editEl.hidden = mode !== 'edit';
    if (sidebarEl) sidebarEl.setAttribute('aria-hidden', String(mode !== 'edit'));
    if (mode === 'edit') {
      const ed = ensureEditor();
      syncToolbar();
      requestAnimationFrame(() => ed.commands.focus());
    }
    params.onModeChange?.(mode);
  }

  function setZoom(next: number) {
    zoom = Math.max(70, Math.min(200, Math.round(next)));
    paperEl.style.setProperty('--doc-zoom', String(zoom / 100));
    params.onZoomChange?.(zoom);
  }

  const mainPanel = container.querySelector<HTMLElement>('#doc-rt-main');
  const mathPanel = container.querySelector<HTMLElement>('#doc-rt-math');
  const fontInput = container.querySelector<HTMLInputElement>('#doc-rt-font-input');
  const fontMenu = container.querySelector<HTMLElement>('#doc-rt-font-menu');
  const fontToggle = container.querySelector<HTMLButtonElement>('#doc-rt-font-toggle');
  const sizeInput = container.querySelector<HTMLInputElement>('#doc-rt-size-input');
  const sizeMenu = container.querySelector<HTMLElement>('#doc-rt-size-menu');
  const sizeToggle = container.querySelector<HTMLButtonElement>('#doc-rt-size-toggle');
  const textBar = container.querySelector<HTMLElement>('#doc-rt-text-bar');
  const hlBar = container.querySelector<HTMLElement>('#doc-rt-hl-bar');
  const popText = container.querySelector<HTMLElement>('#doc-rt-pop-text');
  const popHl = container.querySelector<HTMLElement>('#doc-rt-pop-highlight');
  const recentTextWrap = container.querySelector<HTMLElement>('#doc-rt-recent-text-wrap');
  const recentHlWrap = container.querySelector<HTMLElement>('#doc-rt-recent-hl-wrap');
  const recentTextEl = container.querySelector<HTMLElement>('#doc-rt-recent-text');
  const recentHlEl = container.querySelector<HTMLElement>('#doc-rt-recent-hl');
  const textPicker = container.querySelector<HTMLInputElement>('#doc-rt-text-picker');
  const hlPicker = container.querySelector<HTMLInputElement>('#doc-rt-hl-picker');
  const imageInput = container.querySelector<HTMLInputElement>('#doc-rt-image-file');

  function closePopovers() {
    if (popText) popText.hidden = true;
    if (popHl) popHl.hidden = true;
    if (fontMenu) fontMenu.hidden = true;
    if (sizeMenu) sizeMenu.hidden = true;
  }

  function positionDrawer(trigger: HTMLElement, drawer: HTMLElement) {
    const rect = trigger.getBoundingClientRect();
    drawer.style.top = `${Math.min(window.innerHeight - 180, rect.bottom + 6)}px`;
    drawer.style.left = `${Math.max(12, Math.min(window.innerWidth - 208, rect.left))}px`;
  }

  function renderRecentRows() {
    if (recentTextWrap && recentTextEl) {
      recentTextWrap.hidden = !recentTextColors.length;
      recentTextEl.innerHTML = recentTextColors.map(c => `<button type="button" class="rt-swatch" data-dcolor="${c}" style="background:${c}"></button>`).join('');
    }
    if (recentHlWrap && recentHlEl) {
      recentHlWrap.hidden = !recentHighlightColors.length;
      recentHlEl.innerHTML = recentHighlightColors.map(c => `<button type="button" class="rt-swatch" data-dhl="${c}" style="background:${c}"></button>`).join('');
    }
  }
  renderRecentRows();

  function renderFontMenu(filter = '') {
    if (!fontMenu) return;
    const q = filter.trim().toLowerCase();
    const list = q ? fonts.filter(f => f.name.toLowerCase().includes(q)) : fonts;
    fontMenu.innerHTML = list.length
      ? `<button type="button" class="rt-combo-item" data-dfont="">Mặc định</button>${list.map(f => `<button type="button" class="rt-combo-item" data-dfont="${escapeHtml(f.family)}" style="font-family:${escapeHtml(f.family)}">${escapeHtml(f.name)}</button>`).join('')}`
      : '<span class="rt-combo-empty">Không tìm thấy phông chữ</span>';
  }
  renderFontMenu();

  function syncToolbar() {
    if (!editor || !sidebarEl) return;
    const ed = editor;
    const setActive = (cmd: string, active: boolean) => {
      sidebarEl.querySelector<HTMLElement>(`[data-dcmd="${cmd}"]`)?.classList.toggle('is-active', active);
    };
    setActive('h1', ed.isActive('heading', { level: 1 }));
    setActive('h2', ed.isActive('heading', { level: 2 }));
    setActive('h3', ed.isActive('heading', { level: 3 }));
    setActive('p', ed.isActive('paragraph'));
    setActive('bold', ed.isActive('bold'));
    setActive('italic', ed.isActive('italic'));
    setActive('underline', ed.isActive('underline'));
    setActive('strike', ed.isActive('strike'));
    setActive('subscript', ed.isActive('subscript'));
    setActive('superscript', ed.isActive('superscript'));
    setActive('code', ed.isActive('code'));
    setActive('codeBlock', ed.isActive('codeBlock'));
    setActive('bulletList', ed.isActive('bulletList'));
    setActive('orderedList', ed.isActive('orderedList'));
    setActive('blockquote', ed.isActive('blockquote'));
    setActive('table', ed.isActive('table'));

    const ts = ed.getAttributes('textStyle') as { fontFamily?: string; fontSize?: string; color?: string };
    const hl = ed.getAttributes('highlight') as { color?: string };
    if (fontInput && document.activeElement !== fontInput) {
      const matched = ts.fontFamily ? fonts.find(f => f.family === ts.fontFamily) : undefined;
      fontInput.value = matched ? matched.name : '';
    }
    if (sizeInput && document.activeElement !== sizeInput) {
      sizeInput.value = String(getFontSizePx(ed));
    }
    if (textBar && ts.color) textBar.style.background = ts.color;
    if (hlBar && hl.color) hlBar.style.background = hl.color;
  }

  function applyColor(color: string) {
    if (!editor) return;
    editor.chain().focus().setColor(color).run();
    if (textBar) textBar.style.background = color;
    recentTextColors = saveRecentColor('exam-studio-recent-text-colors', recentTextColors, color);
    renderRecentRows();
  }
  function applyHighlight(color: string) {
    if (!editor) return;
    editor.chain().focus().setHighlight({ color }).run();
    if (hlBar) hlBar.style.background = color;
    recentHighlightColors = saveRecentColor('exam-studio-recent-hl-colors', recentHighlightColors, color);
    renderRecentRows();
  }
  function applyFontSize(px: number) {
    if (!editor) return;
    const clamped = Math.max(10, Math.min(48, Math.round(px)));
    editor.chain().focus().setFontSize(`${clamped}px`).run();
    if (sizeInput) sizeInput.value = String(clamped);
  }

  const onContainerClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const tocAction = target.closest<HTMLElement>('[data-doc-toc]');
    if (tocAction) {
      const act = tocAction.dataset.docToc;
      setTocVisible(act === 'open' ? true : act === 'close' ? false : !tocVisible);
      return;
    }

    const tocJump = target.closest<HTMLElement>('[data-doc-jump]');
    if (tocJump) {
      const id = tocJump.dataset.docJump!;
      const idx = Number(id.replace('doc-h-', ''));
      const heading = mode === 'edit'
        ? editEl.querySelectorAll('h1, h2, h3, h4')[idx]
        : readEl.querySelector(`#${id}`);
      heading?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    if (!sidebarEl?.contains(target)) {
      closePopovers();
      return;
    }

    const popTrigger = target.closest<HTMLElement>('[data-dpop]');
    if (popTrigger) {
      const which = popTrigger.dataset.dpop;
      const targetPop = which === 'text' ? popText : popHl;
      const wasHidden = targetPop?.hidden ?? true;
      closePopovers();
      if (targetPop && wasHidden) {
        positionDrawer(popTrigger, targetPop);
        targetPop.hidden = false;
      }
      return;
    }

    const colorBtn = target.closest<HTMLElement>('[data-dcolor]');
    if (colorBtn?.dataset.dcolor) { applyColor(colorBtn.dataset.dcolor); closePopovers(); return; }
    const hlBtn = target.closest<HTMLElement>('[data-dhl]');
    if (hlBtn?.dataset.dhl) { applyHighlight(hlBtn.dataset.dhl); closePopovers(); return; }

    const fontItem = target.closest<HTMLElement>('[data-dfont]');
    if (fontItem && editor) {
      const family = fontItem.dataset.dfont ?? '';
      if (family) editor.chain().focus().setFontFamily(family).run();
      else editor.chain().focus().unsetFontFamily().run();
      if (fontInput) fontInput.value = family ? (fontItem.textContent ?? '') : '';
      closePopovers();
      return;
    }

    const sizeItem = target.closest<HTMLElement>('[data-dsize]');
    if (sizeItem?.dataset.dsize) { applyFontSize(Number(sizeItem.dataset.dsize)); closePopovers(); return; }

    const mathBtn = target.closest<HTMLElement>('[data-dmath]');
    if (mathBtn?.dataset.dmath && editor) { editor.chain().focus().insertContent(mathBtn.dataset.dmath).run(); return; }

    const symBtn = target.closest<HTMLElement>('[data-dsym]');
    if (symBtn?.dataset.dsym && editor) { editor.chain().focus().insertContent(symBtn.dataset.dsym).run(); return; }

    const cmdBtn = target.closest<HTMLElement>('[data-dcmd]');
    if (!cmdBtn || !editor) return;
    const cmd = cmdBtn.dataset.dcmd;
    switch (cmd) {
      case 'h1': editor.chain().focus().toggleHeading({ level: 1 }).run(); break;
      case 'h2': editor.chain().focus().toggleHeading({ level: 2 }).run(); break;
      case 'h3': editor.chain().focus().toggleHeading({ level: 3 }).run(); break;
      case 'p': editor.chain().focus().setParagraph().run(); break;
      case 'bold': editor.chain().focus().toggleBold().run(); break;
      case 'italic': editor.chain().focus().toggleItalic().run(); break;
      case 'underline': editor.chain().focus().toggleUnderline().run(); break;
      case 'strike': editor.chain().focus().toggleStrike().run(); break;
      case 'subscript': editor.chain().focus().toggleSubscript().run(); break;
      case 'superscript': editor.chain().focus().toggleSuperscript().run(); break;
      case 'code': editor.chain().focus().toggleCode().run(); break;
      case 'codeBlock': editor.chain().focus().toggleCodeBlock().run(); break;
      case 'bulletList': editor.chain().focus().toggleBulletList().run(); break;
      case 'orderedList': editor.chain().focus().toggleOrderedList().run(); break;
      case 'blockquote': editor.chain().focus().toggleBlockquote().run(); break;
      case 'table': editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); break;
      case 'clear': editor.chain().focus().unsetAllMarks().clearNodes().run(); break;
      case 'resetColor': editor.chain().focus().unsetColor().run(); closePopovers(); break;
      case 'resetHighlight': editor.chain().focus().unsetHighlight().run(); closePopovers(); break;
      case 'sizeDec': applyFontSize(getFontSizePx(editor) - 1); break;
      case 'sizeInc': applyFontSize(getFontSizePx(editor) + 1); break;
      case 'undo': editor.chain().focus().undo().run(); break;
      case 'redo': editor.chain().focus().redo().run(); break;
      case 'image': imageInput?.click(); break;
      case 'openMath': if (mainPanel && mathPanel) { mainPanel.hidden = true; mathPanel.hidden = false; } break;
      case 'closeMath': if (mainPanel && mathPanel) { mathPanel.hidden = true; mainPanel.hidden = false; } break;
    }
    syncToolbar();
  };

  container.addEventListener('click', onContainerClick);

  fontInput?.addEventListener('focus', () => { closePopovers(); renderFontMenu(fontInput.value); if (fontMenu) fontMenu.hidden = false; });
  fontInput?.addEventListener('input', () => { renderFontMenu(fontInput.value); if (fontMenu) fontMenu.hidden = false; });
  fontToggle?.addEventListener('click', e => { e.stopPropagation(); const wasHidden = fontMenu?.hidden ?? true; closePopovers(); renderFontMenu(''); if (fontMenu) fontMenu.hidden = !wasHidden; });
  sizeToggle?.addEventListener('click', e => { e.stopPropagation(); const wasHidden = sizeMenu?.hidden ?? true; closePopovers(); if (sizeMenu) sizeMenu.hidden = !wasHidden; });
  sizeInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = parseInt(sizeInput.value, 10);
      if (Number.isFinite(val)) applyFontSize(val);
      closePopovers();
    }
  });
  textPicker?.addEventListener('input', () => applyColor(textPicker.value));
  hlPicker?.addEventListener('input', () => applyHighlight(hlPicker.value));
  imageInput?.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    imageInput.value = '';
    if (!file || !editor) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        editor?.chain().focus().setImage({ src: reader.result, alt: file.name }).run();
      }
    };
    reader.readAsDataURL(file);
  });

  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    setZoom(zoom + (event.deltaY < 0 ? 10 : -10));
  };
  stageEl.addEventListener('wheel', onWheel, { passive: false });

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    if (event.key.toLowerCase() === 's' && editable) {
      event.preventDefault();
      params.onSaveShortcut?.();
    } else if (event.key === '=' || event.key === '+') {
      event.preventDefault();
      setZoom(zoom + 10);
    } else if (event.key === '-') {
      event.preventDefault();
      setZoom(zoom - 10);
    } else if (event.key === '0') {
      event.preventDefault();
      setZoom(100);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Horizontal drag resize for TOC panel (right .rt-sidebar stays strictly fixed at 252px)
  let resizingToc = false;
  let resizeStartX = 0;
  let resizeStartW = tocWidth;
  const onResizeStart = (event: PointerEvent) => {
    if (!tocResizer) return;
    event.preventDefault();
    resizingToc = true;
    resizeStartX = event.clientX;
    resizeStartW = tocWidth;
    tocResizer.classList.add('is-dragging');
    bodyEl.classList.add('is-resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };
  const onResizeMove = (event: PointerEvent) => {
    if (!resizingToc) return;
    const maxW = Math.min(420, Math.max(240, Math.floor(bodyEl.clientWidth * 0.42)));
    tocWidth = Math.max(168, Math.min(maxW, Math.round(resizeStartW + (event.clientX - resizeStartX))));
    bodyEl.style.setProperty('--doc-toc-w', `${tocWidth}px`);
  };
  const onResizeEnd = () => {
    if (!resizingToc) return;
    resizingToc = false;
    tocResizer?.classList.remove('is-dragging');
    bodyEl.classList.remove('is-resizing');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  };
  tocResizer?.addEventListener('pointerdown', onResizeStart);
  window.addEventListener('pointermove', onResizeMove);
  window.addEventListener('pointerup', onResizeEnd);

  renderReadView();
  if (mode === 'edit') {
    readEl.hidden = true;
    editEl.hidden = false;
    ensureEditor();
    syncToolbar();
  }

  return {
    getMode: () => mode,
    setMode,
    getZoom: () => zoom,
    setZoom,
    isDirty: () => dirty,
    getSerializedText: () => {
      if (mode === 'edit') syncTextFromEditor();
      return currentText;
    },
    markSaved: () => {
      if (editor) initialEditorHtml = editor.getHTML();
      setDirty(false);
      if (mode === 'read') renderReadView();
      else renderToc();
    },
    destroy: () => {
      container.removeEventListener('click', onContainerClick);
      stageEl.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      tocResizer?.removeEventListener('pointerdown', onResizeStart);
      window.removeEventListener('pointermove', onResizeMove);
      window.removeEventListener('pointerup', onResizeEnd);
      editor?.destroy();
      editor = null;
    },
  };
}
