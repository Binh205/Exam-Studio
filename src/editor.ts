import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyleKit } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { allFontOptions } from './fonts';
import { escapeHtml } from './content';
import type { CustomFont } from './types';

export interface QuestionEditorValues {
  passage?: string;
  question: string;
  options: string[];
  explanation: string;
}

export interface QuestionEditorController {
  getValues(): QuestionEditorValues;
  setSubValues(values: { question: string; options: string[]; explanation: string }): void;
  setPassage(html: string): void;
  focusQuestion(): void;
  destroy(): void;
}

const FONT_SIZES = [12, 13, 14, 15, 16, 18, 20, 24, 28, 32];

const TEXT_COLORS = [
  '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0d9488', '#2563eb', '#7c3aed', '#64748b',
];

const HIGHLIGHT_COLORS = [
  '#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa', '#ddd6fe', '#e2e8f0', '#fecaca',
];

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
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c)).slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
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
  highlight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>`,
  image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`,
  clear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>`,
  math: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5H7l6 7-6 7h11"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
};

function createExtensions(placeholder: string) {
  return [
    StarterKit.configure({
      heading: false,
      horizontalRule: false,
    }),
    TextStyleKit.configure({
      lineHeight: false,
    }),
    Highlight.configure({ multicolor: true }),
    Subscript,
    Superscript,
    Image.configure({
      inline: true,
      allowBase64: true,
    }),
    Placeholder.configure({ placeholder }),
  ];
}

function getFontSizePx(editor: Editor): number {
  const raw = editor.getAttributes('textStyle').fontSize as string | undefined;
  const parsed = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) ? parsed : 15;
}

function normalizeEditorHtml(editor: Editor): string {
  const html = editor.getHTML();
  if (html === '<p></p>') return '';
  return html;
}

export function mountQuestionEditor(params: {
  container: HTMLElement;
  initial: QuestionEditorValues;
  customFonts: CustomFont[];
  defaultFontFamily: string;
  onChange: () => void;
}): QuestionEditorController {
  const { container, initial, customFonts, defaultFontFamily, onChange } = params;
  const fonts = allFontOptions(customFonts);
  const editors: Editor[] = [];
  const editorLabels = new Map<Editor, string>();
  let activeEditor: Editor | null = null;
  let lastTextColor = '#dc2626';
  let lastHighlightColor = '#fef08a';
  let recentTextColors = loadRecentColors('exam-studio-recent-text-colors');
  let recentHighlightColors = loadRecentColors('exam-studio-recent-highlight-colors');

  const sidebar = container.querySelector<HTMLElement>('#rt-sidebar')!;
  const passageHost = container.querySelector<HTMLElement>('#rt-passage');
  const questionHost = container.querySelector<HTMLElement>('#rt-question')!;
  const explanationHost = container.querySelector<HTMLElement>('#rt-explanation')!;
  const optionHosts = [...container.querySelectorAll<HTMLElement>('[data-rt-option]')];

  sidebar.innerHTML = `
    <div class="rt-side-view" id="rt-view-main">
      <div class="rt-side-head">
        <span class="rt-side-target" id="rt-active-target">Câu hỏi</span>
        <div class="rt-head-actions">
          <button type="button" class="rt-icon-btn" data-rt-cmd="undo" title="Hoàn tác (Ctrl+Z)">${icons.undo}</button>
          <button type="button" class="rt-icon-btn" data-rt-cmd="redo" title="Làm lại (Ctrl+Y)">${icons.redo}</button>
        </div>
      </div>

      <div class="rt-side-section">
        <span class="rt-mini-label">Phông &amp; cỡ chữ</span>
        <div class="rt-combo" id="rt-font-combo">
          <input type="text" class="rt-side-input rt-combo-input" data-rt-cmd="fontFamily" placeholder="${escapeHtml(defaultFontFamily)}" aria-label="Tìm và chọn phông chữ" autocomplete="off">
          <button type="button" class="rt-combo-toggle" data-rt-combo="font" tabindex="-1" aria-label="Mở danh sách phông chữ">▾</button>
          <div class="rt-combo-menu" id="rt-font-menu" hidden></div>
        </div>
        <div class="rt-size-row">
          <div class="rt-combo rt-size-combo" id="rt-size-combo">
            <input type="text" inputmode="numeric" class="rt-side-input rt-combo-input" data-rt-cmd="fontSize" placeholder="15" aria-label="Nhập cỡ chữ" autocomplete="off">
            <button type="button" class="rt-combo-toggle" data-rt-combo="size" tabindex="-1" aria-label="Mở danh sách cỡ chữ">▾</button>
            <div class="rt-combo-menu" id="rt-size-menu" hidden></div>
          </div>
          <button type="button" class="rt-icon-btn rt-size-step" data-rt-cmd="sizeUp" title="Tăng cỡ chữ"><span class="rt-txt-icon">A<sup>▲</sup></span></button>
          <button type="button" class="rt-icon-btn rt-size-step" data-rt-cmd="sizeDown" title="Giảm cỡ chữ"><span class="rt-txt-icon">A<sup>▼</sup></span></button>
        </div>
      </div>

      <div class="rt-side-section">
        <span class="rt-mini-label">Kiểu chữ</span>
        <div class="rt-action-grid">
          <button type="button" class="rt-row-btn" data-rt-cmd="bold" title="In đậm (Ctrl+B)">${icons.bold}<span>In đậm</span></button>
          <button type="button" class="rt-row-btn" data-rt-cmd="italic" title="In nghiêng (Ctrl+I)">${icons.italic}<span>In nghiêng</span></button>
          <button type="button" class="rt-row-btn" data-rt-cmd="underline" title="Gạch chân (Ctrl+U)">${icons.underline}<span>Gạch chân</span></button>
          <button type="button" class="rt-row-btn" data-rt-cmd="strike" title="Gạch ngang">${icons.strike}<span>Gạch ngang</span></button>
          <button type="button" class="rt-row-btn" data-rt-cmd="superscript" title="Số mũ"><span class="rt-txt-icon">x<sup>2</sup></span><span>Số mũ</span></button>
          <button type="button" class="rt-row-btn" data-rt-cmd="subscript" title="Chỉ số dưới"><span class="rt-txt-icon">x<sub>2</sub></span><span>Chỉ số dưới</span></button>
        </div>
      </div>

      <div class="rt-side-section">
        <span class="rt-mini-label">Màu sắc</span>
        <div class="rt-action-list">
          <button type="button" class="rt-row-btn rt-row-full" data-rt-toggle-palette="color" title="Đổi màu chữ">
            <span class="rt-color-mini"><span class="rt-color-glyph">A</span><span class="rt-color-bar" data-rt-bar="color" style="background:${lastTextColor}"></span></span>
            <span>Màu chữ</span>
            <span class="rt-chevron">▾</span>
          </button>
          <div class="rt-color-drawer" data-rt-drawer="color" hidden>
            <div class="rt-swatch-row">
              <button type="button" class="rt-swatch rt-swatch-none" data-rt-set-color="" title="Màu mặc định"></button>
              ${TEXT_COLORS.map(c => `<button type="button" class="rt-swatch" data-rt-set-color="${c}" style="background:${c}" title="${c}"></button>`).join('')}
              <label class="rt-swatch rt-swatch-picker" title="Chọn màu tùy chỉnh">
                ${icons.plus}
                <input type="color" id="rt-custom-color" value="${lastTextColor}">
              </label>
            </div>
            <div class="rt-recent-colors" id="rt-recent-color-row"></div>
          </div>

          <button type="button" class="rt-row-btn rt-row-full" data-rt-toggle-palette="highlight" title="Tô nền chữ">
            <span class="rt-color-mini">${icons.highlight}<span class="rt-color-bar" data-rt-bar="highlight" style="background:${lastHighlightColor}"></span></span>
            <span>Tô nền chữ</span>
            <span class="rt-chevron">▾</span>
          </button>
          <div class="rt-color-drawer" data-rt-drawer="highlight" hidden>
            <div class="rt-swatch-row">
              <button type="button" class="rt-swatch rt-swatch-none" data-rt-set-highlight="" title="Bỏ tô nền"></button>
              ${HIGHLIGHT_COLORS.map(c => `<button type="button" class="rt-swatch" data-rt-set-highlight="${c}" style="background:${c}" title="${c}"></button>`).join('')}
              <label class="rt-swatch rt-swatch-picker" title="Chọn màu nền tùy chỉnh">
                ${icons.plus}
                <input type="color" id="rt-custom-highlight" value="${lastHighlightColor}">
              </label>
            </div>
            <div class="rt-recent-colors" id="rt-recent-highlight-row"></div>
          </div>
        </div>
      </div>

      <div class="rt-side-section">
        <span class="rt-mini-label">Chèn &amp; cấu trúc</span>
        <div class="rt-action-list">
          <button type="button" class="rt-row-btn rt-row-full" data-rt-cmd="code" title="Định dạng mã ngắn trong dòng">${icons.code}<span>Mã trong dòng</span></button>
          <button type="button" class="rt-row-btn rt-row-full" data-rt-cmd="codeBlock" title="Chèn khung mã nhiều dòng">${icons.codeBlock}<span>Khối code</span></button>
          <button type="button" class="rt-row-btn rt-row-full" data-rt-cmd="bulletList" title="Danh sách gạch đầu dòng">${icons.bulletList}<span>Danh sách chấm</span></button>
          <button type="button" class="rt-row-btn rt-row-full" data-rt-cmd="orderedList" title="Danh sách đánh số">${icons.orderedList}<span>Danh sách số</span></button>
          <label class="rt-row-btn rt-row-full rt-img-row" title="Chọn ảnh từ máy tính">
            ${icons.image}<span>Chèn ảnh từ máy</span>
            <input type="file" id="rt-image-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
          </label>
          <button type="button" class="rt-row-btn rt-row-full" id="rt-open-math" title="Mở bảng công thức toán học">
            ${icons.math}<span>Công thức toán</span><span class="rt-chevron">›</span>
          </button>
          <button type="button" class="rt-row-btn rt-row-full" data-rt-cmd="clear" title="Xóa toàn bộ định dạng vùng chọn">${icons.clear}<span>Xóa định dạng</span></button>
        </div>
        <span class="rt-pop-error" id="rt-image-error" role="alert"></span>
      </div>
    </div>

    <div class="rt-side-view" id="rt-view-math" hidden>
      <div class="rt-side-head">
        <button type="button" class="rt-back-btn" id="rt-close-math">${icons.back}<span>Quay lại</span></button>
        <span class="rt-side-target" id="rt-math-target">Câu hỏi</span>
      </div>

      <div class="rt-side-section">
        <span class="rt-mini-label">Mẫu công thức</span>
        <div class="rt-math-grid">
          ${MATH_TEMPLATES.map(m => `<button type="button" class="rt-math-btn" data-rt-insert="${escapeHtml(m.value)}" title="${escapeHtml(m.title)}">${escapeHtml(m.label)}</button>`).join('')}
        </div>
      </div>

      <div class="rt-side-section">
        <span class="rt-mini-label">Ký hiệu toán học</span>
        <div class="rt-symbol-grid">
          ${MATH_SYMBOLS.map(s => `<button type="button" class="rt-math-btn" data-rt-insert="${escapeHtml(s)}" title="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}
        </div>
      </div>

      <div class="rt-side-section">
        <span class="rt-mini-label">Nhập nhanh LaTeX</span>
        <div class="rt-side-inline-actions">
          <input type="text" id="rt-math-input" class="rt-side-input" placeholder="\\frac{a}{b}" autocomplete="off">
          <button type="button" class="rt-qbtn primary" id="rt-math-insert">Chèn</button>
        </div>
      </div>
    </div>
  `;

  const mainView = sidebar.querySelector<HTMLElement>('#rt-view-main')!;
  const mathView = sidebar.querySelector<HTMLElement>('#rt-view-math')!;
  const activeTargetEl = sidebar.querySelector<HTMLElement>('#rt-active-target')!;
  const mathTargetEl = sidebar.querySelector<HTMLElement>('#rt-math-target')!;
  const fontInput = sidebar.querySelector<HTMLInputElement>('[data-rt-cmd="fontFamily"]')!;
  const sizeInput = sidebar.querySelector<HTMLInputElement>('[data-rt-cmd="fontSize"]')!;
  const fontMenu = sidebar.querySelector<HTMLElement>('#rt-font-menu')!;
  const sizeMenu = sidebar.querySelector<HTMLElement>('#rt-size-menu')!;
  const recentColorRow = sidebar.querySelector<HTMLElement>('#rt-recent-color-row')!;
  const recentHighlightRow = sidebar.querySelector<HTMLElement>('#rt-recent-highlight-row')!;

  function renderRecentColors() {
    if (recentTextColors.length) {
      recentColorRow.hidden = false;
      recentColorRow.innerHTML = `<span class="rt-recent-label">Gần đây</span><div class="rt-swatch-row">${recentTextColors.map(c => `<button type="button" class="rt-swatch" data-rt-set-color="${escapeHtml(c)}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>`).join('')}</div>`;
    } else {
      recentColorRow.hidden = true;
      recentColorRow.innerHTML = '';
    }
    if (recentHighlightColors.length) {
      recentHighlightRow.hidden = false;
      recentHighlightRow.innerHTML = `<span class="rt-recent-label">Gần đây</span><div class="rt-swatch-row">${recentHighlightColors.map(c => `<button type="button" class="rt-swatch" data-rt-set-highlight="${escapeHtml(c)}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>`).join('')}</div>`;
    } else {
      recentHighlightRow.hidden = true;
      recentHighlightRow.innerHTML = '';
    }
  }
  renderRecentColors();

  function renderFontMenu(filter = '') {
    const q = filter.trim().toLowerCase();
    const list = q ? fonts.filter(f => f.name.toLowerCase().includes(q) || f.family.toLowerCase().includes(q)) : fonts;
    const defaultItem = !q ? `<button type="button" class="rt-combo-item" data-rt-pick-font="">Mặc định (${escapeHtml(defaultFontFamily)})</button>` : '';
    const items = list.map(f => `<button type="button" class="rt-combo-item" data-rt-pick-font="${escapeHtml(f.family)}" style="font-family:'${escapeHtml(f.family)}', sans-serif">${escapeHtml(f.name)}</button>`).join('');
    fontMenu.innerHTML = defaultItem + (items || '<div class="rt-combo-empty">Không thấy phông phù hợp</div>');
  }

  function renderSizeMenu(filter = '') {
    const q = filter.trim();
    const list = q ? FONT_SIZES.filter(s => String(s).startsWith(q)) : FONT_SIZES;
    const items = (list.length ? list : FONT_SIZES).map(s => `<button type="button" class="rt-combo-item" data-rt-pick-size="${s}">${s}</button>`).join('');
    sizeMenu.innerHTML = items;
  }

  function closeColorDrawers() {
    sidebar.querySelectorAll<HTMLElement>('.rt-color-drawer').forEach(d => { d.hidden = true; });
    sidebar.querySelectorAll<HTMLElement>('[data-rt-toggle-palette]').forEach(b => b.classList.remove('is-active'));
  }

  function positionColorDrawer(trigger: HTMLElement, drawer: HTMLElement) {
    const rect = trigger.getBoundingClientRect();
    drawer.style.visibility = 'hidden';
    drawer.hidden = false;
    const dw = drawer.offsetWidth || 196;
    const dh = drawer.offsetHeight || 120;
    const pad = 10;
    // Open to the left of the sidebar if there's space; otherwise right below the button
    let left = rect.left - dw - 8;
    let top = rect.top;
    if (left < pad) {
      left = Math.max(pad, Math.min(rect.right - dw, window.innerWidth - dw - pad));
      top = rect.bottom + 6;
    }
    if (top + dh > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - dh - pad);
    }
    drawer.style.left = `${Math.round(left)}px`;
    drawer.style.top = `${Math.round(top)}px`;
    drawer.style.visibility = '';
  }

  function closeComboMenus() {
    fontMenu.hidden = true;
    sizeMenu.hidden = true;
  }

  function applyFontValue(raw: string) {
    const editor = activeEditor ?? questionEditor;
    const val = raw.trim();
    if (val) {
      const matched = fonts.find(f => f.family.toLowerCase() === val.toLowerCase() || f.name.toLowerCase() === val.toLowerCase());
      const family = matched ? matched.family : val;
      fontInput.value = family;
      editor.chain().focus().setFontFamily(family).run();
    } else {
      fontInput.value = '';
      editor.chain().focus().unsetFontFamily().run();
    }
    closeComboMenus();
    syncToolbarState(editor);
  }

  function applySizeValue(raw: string) {
    const editor = activeEditor ?? questionEditor;
    const num = parseInt(raw, 10);
    if (Number.isFinite(num)) {
      const clamped = Math.max(8, Math.min(72, num));
      sizeInput.value = String(clamped);
      editor.chain().focus().setFontSize(`${clamped}px`).run();
    } else {
      sizeInput.value = '';
      editor.chain().focus().unsetFontSize().run();
    }
    closeComboMenus();
    syncToolbarState(editor);
  }

  function syncToolbarState(editor: Editor) {
    const label = editorLabels.get(editor) ?? 'Câu hỏi';
    activeTargetEl.textContent = label;
    mathTargetEl.textContent = label;
    const activeMap: Record<string, boolean> = {
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      underline: editor.isActive('underline'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      subscript: editor.isActive('subscript'),
      superscript: editor.isActive('superscript'),
      codeBlock: editor.isActive('codeBlock'),
      bulletList: editor.isActive('bulletList'),
      orderedList: editor.isActive('orderedList'),
    };
    for (const [cmd, isActive] of Object.entries(activeMap)) {
      sidebar.querySelector<HTMLElement>(`[data-rt-cmd="${cmd}"]`)?.classList.toggle('is-active', isActive);
    }

    const textStyle = editor.getAttributes('textStyle');
    if (document.activeElement !== fontInput) {
      const currentFont = (textStyle.fontFamily as string | undefined)?.replace(/^['"]|['"]$/g, '') ?? '';
      fontInput.value = currentFont;
    }
    if (document.activeElement !== sizeInput) {
      const currentSize = (textStyle.fontSize as string | undefined) ?? '';
      const parsed = currentSize ? parseInt(currentSize, 10) : NaN;
      sizeInput.value = Number.isFinite(parsed) ? String(parsed) : '';
    }
  }

  function makeEditor(element: HTMLElement, content: string, placeholder: string, label: string): Editor {
    const editor = new Editor({
      element,
      extensions: createExtensions(placeholder),
      content,
      onFocus: ({ editor: ed }) => {
        activeEditor = ed;
        closeComboMenus();
        closeColorDrawers();
        syncToolbarState(ed);
      },
      onSelectionUpdate: ({ editor: ed }) => {
        activeEditor = ed;
        syncToolbarState(ed);
      },
      onUpdate: ({ editor: ed }) => {
        syncToolbarState(ed);
        onChange();
      },
    });
    editors.push(editor);
    editorLabels.set(editor, label);
    return editor;
  }

  const passageEditor = passageHost
    ? makeEditor(passageHost, initial.passage ?? '', 'Nhập đề bài chung, ngữ cảnh, đoạn code hoặc ảnh dùng chung cho các câu con…', 'Đề bài chung')
    : null;
  const questionEditor = makeEditor(questionHost, initial.question, 'Nhập nội dung câu hỏi…', 'Câu hỏi');
  const optionEditors = optionHosts.map((host, i) => {
    const letter = String.fromCharCode(65 + i);
    return makeEditor(host, initial.options[i] ?? '', `Nhập đáp án ${letter}…`, `Đáp án ${letter}`);
  });
  const explanationEditor = makeEditor(explanationHost, initial.explanation, 'Nhập giải thích chi tiết (không bắt buộc)…', 'Giải thích');
  activeEditor = questionEditor;
  syncToolbarState(questionEditor);

  // Custom combobox interactions for Font & Size
  fontInput.addEventListener('focus', () => {
    sizeMenu.hidden = true;
    renderFontMenu('');
    fontMenu.hidden = false;
  });
  fontInput.addEventListener('input', () => {
    renderFontMenu(fontInput.value);
    fontMenu.hidden = false;
  });
  fontInput.addEventListener('blur', () => {
    setTimeout(() => { if (!sidebar.querySelector('#rt-font-combo')?.contains(document.activeElement)) fontMenu.hidden = true; }, 120);
  });

  sizeInput.addEventListener('focus', () => {
    fontMenu.hidden = true;
    renderSizeMenu('');
    sizeMenu.hidden = false;
  });
  sizeInput.addEventListener('input', () => {
    sizeInput.value = sizeInput.value.replace(/[^\d]/g, '').slice(0, 2);
    renderSizeMenu(sizeInput.value);
    sizeMenu.hidden = false;
  });
  sizeInput.addEventListener('blur', () => {
    setTimeout(() => { if (!sidebar.querySelector('#rt-size-combo')?.contains(document.activeElement)) sizeMenu.hidden = true; }, 120);
  });

  // Switch sidebar between Main and Math views
  sidebar.querySelector('#rt-open-math')!.addEventListener('click', () => {
    closeComboMenus();
    closeColorDrawers();
    mainView.hidden = true;
    mathView.hidden = false;
  });
  sidebar.querySelector('#rt-close-math')!.addEventListener('click', () => {
    mathView.hidden = true;
    mainView.hidden = false;
  });

  // Prevent sidebar buttons from stealing focus/selection from the active editor
  sidebar.addEventListener('mousedown', event => {
    const target = event.target as HTMLElement;
    if (target.closest('button')) {
      event.preventDefault();
    }
  });

  sidebar.addEventListener('click', event => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('button');
    if (!target) return;
    if (target.id === 'rt-open-math' || target.id === 'rt-close-math' || target.id === 'rt-math-insert') return;
    event.preventDefault();

    if (target.dataset.rtCombo === 'font') {
      sizeMenu.hidden = true;
      const willOpen = fontMenu.hidden;
      if (willOpen) { renderFontMenu(''); fontInput.focus(); }
      fontMenu.hidden = !willOpen;
      return;
    }
    if (target.dataset.rtCombo === 'size') {
      fontMenu.hidden = true;
      const willOpen = sizeMenu.hidden;
      if (willOpen) { renderSizeMenu(''); sizeInput.focus(); }
      sizeMenu.hidden = !willOpen;
      return;
    }
    if (target.dataset.rtPickFont !== undefined) {
      applyFontValue(target.dataset.rtPickFont);
      return;
    }
    if (target.dataset.rtPickSize !== undefined) {
      applySizeValue(target.dataset.rtPickSize);
      return;
    }

    const editor = activeEditor ?? questionEditor;

    if (target.dataset.rtTogglePalette) {
      closeComboMenus();
      const kind = target.dataset.rtTogglePalette;
      const drawer = sidebar.querySelector<HTMLElement>(`[data-rt-drawer="${kind}"]`)!;
      const willOpen = drawer.hidden;
      closeColorDrawers();
      if (willOpen) {
        target.classList.add('is-active');
        positionColorDrawer(target, drawer);
      }
      return;
    }

    if (target.dataset.rtInsert !== undefined) {
      editor.chain().focus().insertContent(target.dataset.rtInsert).run();
      syncToolbarState(editor);
      return;
    }

    if (target.dataset.rtSetColor !== undefined) {
      const color = target.dataset.rtSetColor;
      if (color) {
        lastTextColor = color;
        sidebar.querySelector<HTMLElement>('[data-rt-bar="color"]')!.style.background = color;
        recentTextColors = saveRecentColor('exam-studio-recent-text-colors', recentTextColors, color);
        renderRecentColors();
        editor.chain().focus().setColor(color).run();
      } else {
        editor.chain().focus().unsetColor().run();
      }
      closeColorDrawers();
      syncToolbarState(editor);
      return;
    }

    if (target.dataset.rtSetHighlight !== undefined) {
      const color = target.dataset.rtSetHighlight;
      if (color) {
        lastHighlightColor = color;
        sidebar.querySelector<HTMLElement>('[data-rt-bar="highlight"]')!.style.background = color;
        recentHighlightColors = saveRecentColor('exam-studio-recent-highlight-colors', recentHighlightColors, color);
        renderRecentColors();
        editor.chain().focus().setHighlight({ color }).run();
      } else {
        editor.chain().focus().unsetHighlight().run();
      }
      closeColorDrawers();
      syncToolbarState(editor);
      return;
    }

    const cmd = target.dataset.rtCmd;
    if (!cmd) return;
    closeComboMenus();
    closeColorDrawers();
    const chain = editor.chain().focus();
    switch (cmd) {
      case 'undo': chain.undo().run(); break;
      case 'redo': chain.redo().run(); break;
      case 'bold': chain.toggleBold().run(); break;
      case 'italic': chain.toggleItalic().run(); break;
      case 'underline': chain.toggleUnderline().run(); break;
      case 'strike': chain.toggleStrike().run(); break;
      case 'code': chain.toggleCode().run(); break;
      case 'subscript': chain.toggleSubscript().run(); break;
      case 'superscript': chain.toggleSuperscript().run(); break;
      case 'codeBlock': chain.toggleCodeBlock().run(); break;
      case 'bulletList': chain.toggleBulletList().run(); break;
      case 'orderedList': chain.toggleOrderedList().run(); break;
      case 'sizeUp': {
        const current = getFontSizePx(editor);
        const next = FONT_SIZES.find(s => s > current) ?? FONT_SIZES[FONT_SIZES.length - 1];
        chain.setFontSize(`${next}px`).run();
        break;
      }
      case 'sizeDown': {
        const current = getFontSizePx(editor);
        const prev = [...FONT_SIZES].reverse().find(s => s < current) ?? FONT_SIZES[0];
        chain.setFontSize(`${prev}px`).run();
        break;
      }
      case 'clear': chain.unsetAllMarks().clearNodes().run(); break;
    }
    syncToolbarState(editor);
  });

  sidebar.addEventListener('change', event => {
    const target = event.target as HTMLInputElement;
    const editor = activeEditor ?? questionEditor;
    if (target.id === 'rt-custom-color') {
      lastTextColor = target.value;
      sidebar.querySelector<HTMLElement>('[data-rt-bar="color"]')!.style.background = lastTextColor;
      recentTextColors = saveRecentColor('exam-studio-recent-text-colors', recentTextColors, lastTextColor);
      renderRecentColors();
      editor.chain().focus().setColor(lastTextColor).run();
      closeColorDrawers();
      syncToolbarState(editor);
      return;
    }
    if (target.id === 'rt-custom-highlight') {
      lastHighlightColor = target.value;
      sidebar.querySelector<HTMLElement>('[data-rt-bar="highlight"]')!.style.background = lastHighlightColor;
      recentHighlightColors = saveRecentColor('exam-studio-recent-highlight-colors', recentHighlightColors, lastHighlightColor);
      renderRecentColors();
      editor.chain().focus().setHighlight({ color: lastHighlightColor }).run();
      closeColorDrawers();
      syncToolbarState(editor);
      return;
    }
    if (target.dataset.rtCmd === 'fontFamily') applyFontValue(target.value);
    else if (target.dataset.rtCmd === 'fontSize') applySizeValue(target.value);
  });

  sidebar.addEventListener('keydown', event => {
    const target = event.target as HTMLInputElement;
    if (event.key === 'Enter') {
      if (target.dataset.rtCmd === 'fontFamily') { event.preventDefault(); applyFontValue(target.value); }
      else if (target.dataset.rtCmd === 'fontSize') { event.preventDefault(); applySizeValue(target.value); }
    } else if (event.key === 'Escape') {
      closeComboMenus();
      closeColorDrawers();
    }
  });

  const onOutsidePointer = (event: MouseEvent) => {
    const target = event.target as Node;
    if (!sidebar.contains(target)) {
      closeComboMenus();
      closeColorDrawers();
    }
  };
  document.addEventListener('mousedown', onOutsidePointer);
  const scrollHost = container.closest('.modal-body');
  const onModalScroll = () => { closeColorDrawers(); };
  scrollHost?.addEventListener('scroll', onModalScroll, { passive: true });

  // Insert image directly from local computer
  const imageError = sidebar.querySelector<HTMLElement>('#rt-image-error')!;
  const imageFileInput = sidebar.querySelector<HTMLInputElement>('#rt-image-file')!;
  imageFileInput.addEventListener('change', () => {
    const file = imageFileInput.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      imageError.textContent = 'Ảnh tối đa 5 MB.';
      imageFileInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const target = activeEditor ?? questionEditor;
      target.chain().focus().setImage({ src: dataUrl, alt: file.name.replace(/\.[^.]+$/, '') }).run();
      imageFileInput.value = '';
      imageError.textContent = '';
    };
    reader.onerror = () => { imageError.textContent = 'Không đọc được file ảnh.'; };
    reader.readAsDataURL(file);
  });

  const mathInput = sidebar.querySelector<HTMLInputElement>('#rt-math-input')!;
  sidebar.querySelector('#rt-math-insert')!.addEventListener('click', () => {
    const expr = mathInput.value.trim();
    if (!expr) return;
    const wrapped = expr.startsWith('\\(') || expr.startsWith('\\[') ? expr : `\\(${expr}\\)`;
    const target = activeEditor ?? questionEditor;
    target.chain().focus().insertContent(wrapped).run();
    mathInput.value = '';
  });
  mathInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      sidebar.querySelector<HTMLButtonElement>('#rt-math-insert')!.click();
    }
  });

  return {
    getValues(): QuestionEditorValues {
      return {
        ...(passageEditor ? { passage: normalizeEditorHtml(passageEditor) } : {}),
        question: normalizeEditorHtml(questionEditor),
        options: optionEditors.map(normalizeEditorHtml),
        explanation: normalizeEditorHtml(explanationEditor),
      };
    },
    setSubValues(values: { question: string; options: string[]; explanation: string }) {
      questionEditor.commands.setContent(values.question || '', { emitUpdate: false });
      optionEditors.forEach((ed, i) => {
        ed.commands.setContent(values.options[i] ?? '', { emitUpdate: false });
      });
      explanationEditor.commands.setContent(values.explanation || '', { emitUpdate: false });
      activeEditor = questionEditor;
      syncToolbarState(questionEditor);
    },
    setPassage(html: string) {
      passageEditor?.commands.setContent(html || '', { emitUpdate: false });
    },
    focusQuestion() {
      questionEditor.commands.focus();
    },
    destroy() {
      document.removeEventListener('mousedown', onOutsidePointer);
      scrollHost?.removeEventListener('scroll', onModalScroll);
      for (const editor of editors) editor.destroy();
    },
  };
}
