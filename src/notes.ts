import { getStroke } from 'perfect-freehand';
import type { NoteLayoutSnapshot, NoteShape, NoteShapeKind, NoteStroke, NoteTextbox, QuestionNoteData } from './types';
import { icon } from './icons';

export type NoteTool = 'select' | 'text' | 'pen' | 'pencil' | 'highlighter' | 'shape' | 'eraser';

const DEFAULT_RECENT_COLORS = ['#dc2626', '#2563eb', '#059669', '#10223a'];

const PREF_COLOR_KEY = 'exam-studio-note-color';
const PREF_RECENT_COLORS_KEY = 'exam-studio-note-recent-colors';
const PREF_SIZE_KEY = 'exam-studio-note-size';
const PREF_BOLD_KEY = 'exam-studio-note-bold';
const PREF_ITALIC_KEY = 'exam-studio-note-italic';
const PREF_UNDERLINE_KEY = 'exam-studio-note-underline';
const PREF_STROKE_SIZE_KEY = 'exam-studio-note-stroke-size';
const PREF_BRUSH_MODE_KEY = 'exam-studio-note-brush-mode';
const PREF_SHAPE_KIND_KEY = 'exam-studio-note-shape-kind';
const PREF_TOOL_PRESETS_KEY = 'exam-studio-note-tool-presets';
const PREF_TOOLBAR_POS_KEY = 'exam-studio-note-toolbar-pos';
const PREF_TOOLBAR_COLLAPSED_KEY = 'exam-studio-note-toolbar-collapsed';

const MIN_FONT_SIZE = 11;
const MAX_FONT_SIZE = 28;
const DEFAULT_FONT_SIZE = 14;
const STROKE_SIZES = [2.5, 4.5, 7.5] as const;

export type PerToolPresetKey = 'text' | 'pen' | 'pencil' | 'highlighter' | 'shape';
export interface ToolColorSizePreset {
  color: string;
  size: number;
}

const DEFAULT_TOOL_PRESETS: Record<PerToolPresetKey, ToolColorSizePreset> = {
  text: { color: '#dc2626', size: DEFAULT_FONT_SIZE },
  pen: { color: '#dc2626', size: 4.5 },
  pencil: { color: '#10223a', size: 2.5 },
  highlighter: { color: '#eab308', size: 4.5 },
  shape: { color: '#2563eb', size: 4.5 },
};

export interface NoteStylePrefs {
  color: string;
  recentColors: string[];
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strokeSize: number;
  brushMode: 'pen' | 'pencil' | 'highlighter';
  shapeKind: NoteShapeKind;
  toolPresets: Record<PerToolPresetKey, ToolColorSizePreset>;
}

function readPref(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function writePref(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

function isValidHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = isValidHexColor(hex) ? hex.slice(1) : 'dc2626';
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0, s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  return { h, s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hh = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = isValidHexColor(hex) ? hex.slice(1) : 'dc2626';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function loadToolbarPos(): { x: number; y: number } | null {
  try {
    const parsed = JSON.parse(readPref(PREF_TOOLBAR_POS_KEY, 'null'));
    if (parsed && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch { /* ignore */ }
  return null;
}
function saveToolbarPos(pos: { x: number; y: number }) {
  writePref(PREF_TOOLBAR_POS_KEY, JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) }));
}

export function loadNoteStylePrefs(): NoteStylePrefs {
  const savedColor = readPref(PREF_COLOR_KEY, DEFAULT_RECENT_COLORS[0]);
  const color = isValidHexColor(savedColor) ? savedColor.toLowerCase() : DEFAULT_RECENT_COLORS[0];

  let recentColors = [...DEFAULT_RECENT_COLORS];
  try {
    const parsed = JSON.parse(readPref(PREF_RECENT_COLORS_KEY, '[]'));
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((c): c is string => typeof c === 'string' && isValidHexColor(c)).map(c => c.toLowerCase());
      if (valid.length) {
        recentColors = [...new Set([...valid, ...DEFAULT_RECENT_COLORS])].slice(0, 4);
      }
    }
  } catch { /* use defaults */ }

  const rawSize = Number(readPref(PREF_SIZE_KEY, String(DEFAULT_FONT_SIZE)));
  const fontSize = Number.isFinite(rawSize)
    ? Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(rawSize)))
    : DEFAULT_FONT_SIZE;

  const rawStroke = Number(readPref(PREF_STROKE_SIZE_KEY, String(STROKE_SIZES[1])));
  const strokeSize = STROKE_SIZES.includes(rawStroke as (typeof STROKE_SIZES)[number]) ? rawStroke : STROKE_SIZES[1];

  const rawBrush = readPref(PREF_BRUSH_MODE_KEY, 'pen');
  const brushMode: 'pen' | 'pencil' | 'highlighter' =
    rawBrush === 'highlighter' ? 'highlighter' : rawBrush === 'pencil' ? 'pencil' : 'pen';

  const validShapes: NoteShapeKind[] = ['line', 'arrow', 'curve', 'curved-arrow', 'rect', 'ellipse'];
  const rawShape = readPref(PREF_SHAPE_KIND_KEY, 'curved-arrow');
  const shapeKind: NoteShapeKind = validShapes.includes(rawShape as NoteShapeKind)
    ? (rawShape as NoteShapeKind)
    : 'curved-arrow';

  const toolPresets: Record<PerToolPresetKey, ToolColorSizePreset> = structuredClone(DEFAULT_TOOL_PRESETS);
  toolPresets.text = { color, size: fontSize };
  toolPresets.pen = { color, size: strokeSize };
  try {
    const parsedPresets = JSON.parse(readPref(PREF_TOOL_PRESETS_KEY, '{}'));
    if (parsedPresets && typeof parsedPresets === 'object') {
      for (const k of Object.keys(DEFAULT_TOOL_PRESETS) as PerToolPresetKey[]) {
        const entry = parsedPresets[k];
        if (entry && typeof entry === 'object') {
          if (typeof entry.color === 'string' && isValidHexColor(entry.color)) {
            toolPresets[k].color = entry.color.toLowerCase();
          }
          if (typeof entry.size === 'number' && Number.isFinite(entry.size)) {
            toolPresets[k].size = entry.size;
          }
        }
      }
    }
  } catch { /* use defaults */ }

  return {
    color,
    recentColors,
    fontSize,
    bold: readPref(PREF_BOLD_KEY, '0') === '1',
    italic: readPref(PREF_ITALIC_KEY, '0') === '1',
    underline: readPref(PREF_UNDERLINE_KEY, '0') === '1',
    strokeSize,
    brushMode,
    shapeKind,
    toolPresets,
  };
}

export function saveNoteStylePrefs(prefs: NoteStylePrefs) {
  writePref(PREF_COLOR_KEY, prefs.color);
  writePref(PREF_RECENT_COLORS_KEY, JSON.stringify(prefs.recentColors.slice(0, 4)));
  writePref(PREF_SIZE_KEY, String(prefs.fontSize));
  writePref(PREF_BOLD_KEY, prefs.bold ? '1' : '0');
  writePref(PREF_ITALIC_KEY, prefs.italic ? '1' : '0');
  writePref(PREF_UNDERLINE_KEY, prefs.underline ? '1' : '0');
  writePref(PREF_STROKE_SIZE_KEY, String(prefs.strokeSize));
  writePref(PREF_BRUSH_MODE_KEY, prefs.brushMode);
  writePref(PREF_SHAPE_KIND_KEY, prefs.shapeKind);
  writePref(PREF_TOOL_PRESETS_KEY, JSON.stringify(prefs.toolPresets));
}

export function emptyQuestionNote(): QuestionNoteData {
  return { overlay: { textboxes: [], strokes: [], shapes: [] } };
}

export function hasAnyNoteContent(note?: QuestionNoteData): boolean {
  if (!note) return false;
  if (note.overlay?.textboxes?.length || note.overlay?.strokes?.length || note.overlay?.shapes?.length) return true;
  if (note.pages?.some(p => p.textboxes.length || p.strokes.length || p.shapes?.length)) return true;
  return false;
}

export interface NoteSurfaceTarget {
  scopeKey: string;
  container: HTMLElement;
  label: string;
}

export interface ExamNotesOptions {
  surfaces: NoteSurfaceTarget[];
  getNote: (scopeKey: string) => QuestionNoteData;
  getLayoutSnapshot: () => NoteLayoutSnapshot;
  onSave: (scopeKey: string, data: QuestionNoteData) => void;
  active: boolean;
  hidden: boolean;
  tool: NoteTool;
  onToolChange: (tool: NoteTool) => void;
  onToggleHidden: () => void;
  onCloseMode: () => void;
}

export interface ExamNotesController {
  destroy(): void;
  isEditingText(): boolean;
}

function sanitizeNoteHtml(raw: string): string {
  const div = document.createElement('div');
  div.innerHTML = raw;
  const allowed = new Set(['b', 'strong', 'i', 'em', 'u', 'br', 'div', 'p', 'span']);
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent ?? '').replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]!));
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = [...el.childNodes].map(walk).join('');
    if (tag === 'br') return '<br>';
    if (!allowed.has(tag)) return inner;
    return `<${tag}>${inner}</${tag}>`;
  };
  return [...div.childNodes].map(walk).join('');
}

function isPlainEmpty(html: string): boolean {
  const div = document.createElement('div');
  div.innerHTML = html;
  return !(div.textContent ?? '').trim();
}

function isConnectorKind(kind: NoteShapeKind): boolean {
  return kind === 'line' || kind === 'arrow' || kind === 'curve' || kind === 'curved-arrow';
}

function isCurvedKind(kind: NoteShapeKind): boolean {
  return kind === 'curve' || kind === 'curved-arrow';
}

function getSvgPathFromStroke(stroke: number[][]): string {
  if (!stroke.length) return '';
  const d: (string | number)[] = [];
  const [first, ...rest] = stroke;
  d.push('M', first[0].toFixed(1), first[1].toFixed(1));
  if (!rest.length) return d.join(' ');
  d.push('Q');
  for (let i = 0; i < stroke.length; i++) {
    const p0 = stroke[i];
    const p1 = stroke[(i + 1) % stroke.length];
    d.push(
      p0[0].toFixed(1),
      p0[1].toFixed(1),
      ((p0[0] + p1[0]) / 2).toFixed(1),
      ((p0[1] + p1[1]) / 2).toFixed(1),
    );
  }
  d.push('Z');
  return d.join(' ');
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function computeCurveControlPx(x1: number, y1: number, x2: number, y2: number, bend: number): { cx: number; cy: number; mx: number; my: number } {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  // Perpendicular vector (-dy, dx) scaled by relative bend ratio
  const cx = mx - dy * bend;
  const cy = my + dx * bend;
  // Midpoint on the actual quadratic bezier at t=0.5: 0.25*P1 + 0.5*C + 0.25*P2
  const apexX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
  const apexY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
  return { cx, cy, mx: apexX, my: apexY };
}

function hitTestStroke(stroke: NoteStroke, px: number, py: number, w: number, radius: number): boolean {
  const threshold = radius + (stroke.tool === 'highlighter' ? stroke.size * 1.6 : stroke.size * 0.6);
  for (let i = 0; i < stroke.points.length; i++) {
    const x1 = (stroke.points[i][0] / 100) * w;
    const y1 = stroke.points[i][1];
    if (i === 0) {
      if (Math.hypot(px - x1, py - y1) <= threshold) return true;
    } else {
      const x0 = (stroke.points[i - 1][0] / 100) * w;
      const y0 = stroke.points[i - 1][1];
      if (distToSegment(px, py, x0, y0, x1, y1) <= threshold) return true;
    }
  }
  return false;
}

function resolveShapePx(
  shape: NoteShape,
  overlay: HTMLElement,
  w: number,
): { x1: number; y1: number; x2: number; y2: number } {
  const x2 = (shape.x2 / 100) * w;
  const y2 = shape.y2;
  let x1 = (shape.x1 / 100) * w;
  let y1 = shape.y1;

  if (shape.startBind && isConnectorKind(shape.kind)) {
    const boxEl = overlay.querySelector<HTMLElement>(`.note-textbox[data-box-id="${CSS.escape(shape.startBind.boxId)}"]`);
    if (boxEl) {
      const oRect = overlay.getBoundingClientRect();
      const bRect = boxEl.getBoundingClientRect();
      const left = bRect.left - oRect.left;
      const top = bRect.top - oRect.top;
      const bw = bRect.width;
      const bh = bRect.height;
      // 4 edge midpoints (Draw.io-style nearest anchor)
      const anchors = [
        { x: left, y: top + bh / 2 },
        { x: left + bw, y: top + bh / 2 },
        { x: left + bw / 2, y: top },
        { x: left + bw / 2, y: top + bh },
      ];
      let best = anchors[0];
      let bestDist = Infinity;
      for (const a of anchors) {
        const d = Math.hypot(a.x - x2, a.y - y2);
        if (d < bestDist) { bestDist = d; best = a; }
      }
      x1 = best.x;
      y1 = best.y;
    }
  }
  return { x1, y1, x2, y2 };
}

function hitTestShape(
  shape: NoteShape,
  overlay: HTMLElement,
  px: number,
  py: number,
  w: number,
  radius: number,
): boolean {
  const { x1, y1, x2, y2 } = resolveShapePx(shape, overlay, w);
  const tol = radius + shape.size * 0.7;
  if (shape.kind === 'line' || shape.kind === 'arrow') {
    return distToSegment(px, py, x1, y1, x2, y2) <= tol;
  }
  if (shape.kind === 'curve' || shape.kind === 'curved-arrow') {
    const { cx, cy } = computeCurveControlPx(x1, y1, x2, y2, shape.bend ?? 0.22);
    const steps = 16;
    let prevX = x1;
    let prevY = y1;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const inv = 1 - t;
      const nx = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
      const ny = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
      if (distToSegment(px, py, prevX, prevY, nx, ny) <= tol) return true;
      prevX = nx;
      prevY = ny;
    }
    return false;
  }
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  if (shape.kind === 'rect') {
    return (
      distToSegment(px, py, minX, minY, minX, maxY) <= tol ||
      distToSegment(px, py, maxX, minY, maxX, maxY) <= tol ||
      distToSegment(px, py, minX, minY, maxX, minY) <= tol ||
      distToSegment(px, py, minX, maxY, maxX, maxY) <= tol
    );
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(4, (maxX - minX) / 2);
  const ry = Math.max(4, (maxY - minY) / 2);
  const norm = Math.hypot((px - cx) / rx, (py - cy) / ry);
  return Math.abs(norm - 1) * ((rx + ry) / 2) <= tol;
}

function buildArrowheadPolygon(x2: number, y2: number, angle: number, sw: number, col: string): string {
  const headLen = Math.max(11, sw * 3.4);
  const spread = Math.PI / 6.5;
  const ax1 = x2 - headLen * Math.cos(angle - spread);
  const ay1 = y2 - headLen * Math.sin(angle - spread);
  const ax2 = x2 - headLen * Math.cos(angle + spread);
  const ay2 = y2 - headLen * Math.sin(angle + spread);
  return `<polygon points="${x2.toFixed(1)},${y2.toFixed(1)} ${ax1.toFixed(1)},${ay1.toFixed(1)} ${ax2.toFixed(1)},${ay2.toFixed(1)}" fill="${col}"/>`;
}

function buildShapeSvgMarkup(shape: NoteShape, overlay: HTMLElement, w: number, isSelected: boolean): string {
  const { x1, y1, x2, y2 } = resolveShapePx(shape, overlay, w);
  const sw = shape.size;
  const col = shape.color;
  const selOutline = isSelected ? ' class="note-shape-selected"' : '';

  if (shape.kind === 'line') {
    return `<g${selOutline}><line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/></g>`;
  }
  if (shape.kind === 'arrow') {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(11, sw * 3.4);
    const lineEndX = x2 - headLen * 0.65 * Math.cos(angle);
    const lineEndY = y2 - headLen * 0.65 * Math.sin(angle);
    return `<g${selOutline}><line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${lineEndX.toFixed(1)}" y2="${lineEndY.toFixed(1)}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>${buildArrowheadPolygon(x2, y2, angle, sw, col)}</g>`;
  }
  if (shape.kind === 'curve' || shape.kind === 'curved-arrow') {
    const { cx, cy } = computeCurveControlPx(x1, y1, x2, y2, shape.bend ?? 0.22);
    const pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    if (shape.kind === 'curve') {
      return `<g${selOutline}><path d="${pathD}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/></g>`;
    }
    // Tangent at t=1 for quadratic Bezier is along (P2 - C)
    const angle = Math.atan2(y2 - cy, x2 - cx);
    return `<g${selOutline}><path d="${pathD}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>${buildArrowheadPolygon(x2, y2, angle, sw, col)}</g>`;
  }
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  const rw = Math.abs(x2 - x1);
  const rh = Math.abs(y2 - y1);
  if (shape.kind === 'rect') {
    return `<g${selOutline}><rect x="${minX.toFixed(1)}" y="${minY.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="5" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linejoin="round"/></g>`;
  }
  const cx = minX + rw / 2;
  const cy = minY + rh / 2;
  return `<g${selOutline}><ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(rw / 2).toFixed(1)}" ry="${(rh / 2).toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}"/></g>`;
}

function buildStrokeSvgMarkup(stroke: NoteStroke, w: number): string {
  if (!stroke.points.length) return '';
  const pxPoints = stroke.points.map(([x, y, p]) => [(x / 100) * w, y, p]);
  const isHi = stroke.tool === 'highlighter';
  const isPencil = stroke.tool === 'pencil';
  const outline = getStroke(pxPoints, {
    size: isHi ? stroke.size * 3.4 : isPencil ? stroke.size * 0.95 : stroke.size * 1.45,
    thinning: isHi ? 0 : isPencil ? 0.25 : 0.55,
    smoothing: isPencil ? 0.35 : 0.55,
    streamline: isPencil ? 0.35 : 0.5,
    simulatePressure: !isHi,
    last: true,
  });
  const pathData = getSvgPathFromStroke(outline);
  if (!pathData) return '';
  if (isHi) return `<path d="${pathData}" fill="${stroke.color}" fill-opacity="0.34" class="note-stroke-hi"/>`;
  if (isPencil) return `<path d="${pathData}" fill="${stroke.color}" fill-opacity="0.76" class="note-stroke-pencil"/>`;
  return `<path d="${pathData}" fill="${stroke.color}"/>`;
}

const SHAPE_ICONS: Record<NoteShapeKind, { label: string; svg: string }> = {
  line: { label: 'Đường thẳng', svg: '<line x1="4" y1="20" x2="20" y2="4"/>' },
  arrow: { label: 'Mũi tên thẳng', svg: '<line x1="5" y1="19" x2="19" y2="5"/><polyline points="10 5 19 5 19 14"/>' },
  curve: { label: 'Đường cong', svg: '<path d="M4 18 Q 10 4 20 8"/>' },
  'curved-arrow': { label: 'Mũi tên cong', svg: '<path d="M4 18 Q 8 5 19 7"/><polyline points="13 3.5 19.5 7 15 12.5"/>' },
  rect: { label: 'Hình chữ nhật', svg: '<rect x="4" y="6" width="16" height="12" rx="2"/>' },
  ellipse: { label: 'Hình tròn / Elip', svg: '<ellipse cx="12" cy="12" rx="8" ry="6.5"/>' },
};

const BRUSH_ICONS: Record<'pen' | 'pencil' | 'highlighter', { label: string; svg: string }> = {
  pen: { label: 'Bút bi', svg: '<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/>' },
  pencil: { label: 'Bút chì', svg: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>' },
  highlighter: { label: 'Dạ quang', svg: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>' },
};

export function mountExamNotes(options: ExamNotesOptions): ExamNotesController {
  const cleanups: (() => void)[] = [];
  const stateByScope = new Map<string, QuestionNoteData>();
  const overlayByScope = new Map<string, HTMLElement>();
  const svgByScope = new Map<string, SVGSVGElement>();
  const handlesByScope = new Map<string, HTMLElement>();
  const saveTimers = new Map<string, number>();

  type HistorySnapshot = Record<string, QuestionNoteData['overlay']>;
  const undoStack: HistorySnapshot[] = [];
  const redoStack: HistorySnapshot[] = [];
  const MAX_HISTORY = 40;

  let currentTool: NoteTool = options.tool;
  let prefs: NoteStylePrefs = loadNoteStylePrefs();
  let selectedBox: { scopeKey: string; boxId: string } | null = null;
  let selectedShape: { scopeKey: string; shapeId: string } | null = null;
  let toolbarEl: HTMLElement | null = null;
  let toolbarCollapsed = readPref(PREF_TOOLBAR_COLLAPSED_KEY, '0') === '1';
  let openPopover: 'brush' | 'shape' | 'quick' | 'color' | null = null;
  let pickerHsv = hexToHsv(prefs.color);
  let colorInputMode: 'rgb' | 'hex' | 'hsl' = 'rgb';

  function activePresetKey(tool: NoteTool = currentTool): PerToolPresetKey {
    if (tool === 'pen' || tool === 'pencil' || tool === 'highlighter') return tool;
    if (tool === 'shape') return 'shape';
    return 'text';
  }

  function hydrateActiveToolPreset(tool: NoteTool) {
    if (tool === 'select' || tool === 'eraser') return;
    const key = activePresetKey(tool);
    const preset = prefs.toolPresets[key];
    if (!preset) return;
    prefs.color = preset.color;
    if (key === 'text') {
      prefs.fontSize = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(preset.size)));
    } else {
      prefs.strokeSize = STROKE_SIZES.includes(preset.size as (typeof STROKE_SIZES)[number]) ? preset.size : STROKE_SIZES[1];
    }
  }
  hydrateActiveToolPreset(currentTool);

  for (const s of options.surfaces) {
    const cloned = structuredClone(options.getNote(s.scopeKey));
    cloned.overlay ??= { textboxes: [], strokes: [], shapes: [] };
    cloned.overlay.textboxes ??= [];
    cloned.overlay.strokes ??= [];
    cloned.overlay.shapes ??= [];
    stateByScope.set(s.scopeKey, cloned);
  }

  function captureHistorySnapshot(): HistorySnapshot {
    const snap: HistorySnapshot = {};
    for (const [sk, d] of stateByScope) snap[sk] = structuredClone(d.overlay);
    return snap;
  }

  function pushUndo() {
    undoStack.push(captureHistorySnapshot());
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    syncToolbarUI();
  }

  function restoreHistorySnapshot(snap: HistorySnapshot) {
    selectedBox = null;
    selectedShape = null;
    for (const [sk, overlayData] of Object.entries(snap)) {
      const d = stateByScope.get(sk);
      const overlay = overlayByScope.get(sk);
      if (!d || !overlay) continue;
      d.overlay = structuredClone(overlayData);
      d.overlay.shapes ??= [];
      overlay.querySelectorAll('.note-textbox').forEach(el => el.remove());
      for (const box of d.overlay.textboxes) renderBoxElement(sk, box, overlay);
      renderSvg(sk);
      flushSave(sk, true);
    }
    syncToolbarUI();
  }

  function performUndo() {
    if (!undoStack.length) return;
    redoStack.push(captureHistorySnapshot());
    restoreHistorySnapshot(undoStack.pop()!);
  }

  function performRedo() {
    if (!redoStack.length) return;
    undoStack.push(captureHistorySnapshot());
    restoreHistorySnapshot(redoStack.pop()!);
  }

  function flushSave(scopeKey: string, immediate = false) {
    const existing = saveTimers.get(scopeKey);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      saveTimers.delete(scopeKey);
    }
    const commitNow = () => {
      const data = stateByScope.get(scopeKey);
      if (data) {
        if (hasAnyNoteContent(data)) {
          data.layout ??= options.getLayoutSnapshot();
          data.yUnit = 'px';
        } else {
          delete data.layout;
        }
        options.onSave(scopeKey, structuredClone(data));
      }
    };
    if (immediate) commitNow();
    else saveTimers.set(scopeKey, window.setTimeout(commitNow, 260));
  }

  function findNearbyTextbox(overlay: HTMLElement, clientX: number, clientY: number, pad = 16): string | null {
    const boxes = overlay.querySelectorAll<HTMLElement>('.note-textbox');
    for (const el of boxes) {
      const r = el.getBoundingClientRect();
      if (clientX >= r.left - pad && clientX <= r.right + pad && clientY >= r.top - pad && clientY <= r.bottom + pad) {
        return el.dataset.boxId ?? null;
      }
    }
    return null;
  }

  function highlightBindTarget(overlay: HTMLElement, boxId: string | null) {
    overlay.querySelectorAll<HTMLElement>('.note-textbox').forEach(el => {
      el.classList.toggle('is-bind-target', !!boxId && el.dataset.boxId === boxId);
    });
  }

  function findSelectedBox(): { scopeKey: string; box: NoteTextbox } | null {
    if (!selectedBox) return null;
    const data = stateByScope.get(selectedBox.scopeKey);
    const box = data?.overlay.textboxes.find(b => b.id === selectedBox!.boxId);
    if (!box) { selectedBox = null; return null; }
    return { scopeKey: selectedBox.scopeKey, box };
  }

  function findSelectedShape(): { scopeKey: string; shape: NoteShape } | null {
    if (!selectedShape) return null;
    const data = stateByScope.get(selectedShape.scopeKey);
    const shape = data?.overlay.shapes?.find(s => s.id === selectedShape!.shapeId);
    if (!shape) { selectedShape = null; return null; }
    return { scopeKey: selectedShape.scopeKey, shape };
  }

  function renderShapeHandles(scopeKey: string) {
    const layer = handlesByScope.get(scopeKey);
    const overlay = overlayByScope.get(scopeKey);
    if (!layer || !overlay) return;
    layer.innerHTML = '';
    if (!options.active || !selectedShape || selectedShape.scopeKey !== scopeKey) return;
    const sel = findSelectedShape();
    if (!sel || sel.scopeKey !== scopeKey) return;
    const shape = sel.shape;
    const rect = overlay.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const { x1, y1, x2, y2 } = resolveShapePx(shape, overlay, w);

    const addHandle = (kind: string, x: number, y: number, title: string, extraClass = '') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `note-shape-handle${extraClass ? ` ${extraClass}` : ''}`;
      btn.style.left = `${x}px`;
      btn.style.top = `${y}px`;
      btn.title = title;
      btn.setAttribute('aria-label', title);
      btn.addEventListener('pointerdown', e => {
        e.preventDefault();
        e.stopPropagation();
        startShapeHandleDrag(scopeKey, shape, kind, e, overlay);
      });
      layer.appendChild(btn);
    };

    if (isConnectorKind(shape.kind)) {
      addHandle('p1', x1, y1, shape.startBind ? 'Điểm đầu (đang gắn ghi chú — kéo ra để tách)' : 'Kéo điểm đầu (chạm vào ghi chú để gắn)', shape.startBind ? 'is-bound' : '');
      addHandle('p2', x2, y2, 'Kéo điểm cuối');
      if (isCurvedKind(shape.kind)) {
        const { mx, my } = computeCurveControlPx(x1, y1, x2, y2, shape.bend ?? 0.22);
        addHandle('bend', mx, my, 'Kéo để uốn độ cong', 'is-bend');
      }
    } else {
      addHandle('p1', x1, y1, 'Kéo đổi kích thước');
      addHandle('p2', x2, y2, 'Kéo đổi kích thước');
      addHandle('p12', x1, y2, 'Kéo đổi kích thước');
      addHandle('p21', x2, y1, 'Kéo đổi kích thước');
    }
  }

  function startShapeHandleDrag(
    scopeKey: string,
    shape: NoteShape,
    handleKind: string,
    startEvent: PointerEvent,
    overlay: HTMLElement,
  ) {
    const rect = overlay.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const preSnap = captureHistorySnapshot();
    let changed = false;
    overlay.setPointerCapture(startEvent.pointerId);

    const onMove = (ev: PointerEvent) => {
      changed = true;
      const px = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
      const py = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
      const pctX = Number(((px / rect.width) * 100).toFixed(3));
      const pxY = Number(py.toFixed(1));

      if (handleKind === 'p1') {
        shape.x1 = pctX;
        shape.y1 = pxY;
        if (isConnectorKind(shape.kind)) {
          const nearBox = findNearbyTextbox(overlay, ev.clientX, ev.clientY, 16);
          highlightBindTarget(overlay, nearBox);
          if (nearBox) shape.startBind = { boxId: nearBox };
          else delete shape.startBind;
        }
      } else if (handleKind === 'p2') {
        shape.x2 = pctX;
        shape.y2 = pxY;
      } else if (handleKind === 'p12') {
        shape.x1 = pctX;
        shape.y2 = pxY;
      } else if (handleKind === 'p21') {
        shape.x2 = pctX;
        shape.y1 = pxY;
      } else if (handleKind === 'bend') {
        const { x1, y1, x2, y2 } = resolveShapePx(shape, overlay, rect.width);
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq > 4) {
          // Apex at t=0.5 is at mid + 0.5 * bend * (-dy, dx), so bend = 2 * dot(P - mid, (-dy, dx)) / lenSq
          const proj = ((px - mx) * (-dy) + (py - my) * dx) / lenSq;
          shape.bend = Math.max(-1.2, Math.min(1.2, Number((proj * 2).toFixed(3))));
        }
      }
      renderSvg(scopeKey);
    };
    const onUp = () => {
      highlightBindTarget(overlay, null);
      overlay.removeEventListener('pointermove', onMove);
      overlay.removeEventListener('pointerup', onUp);
      overlay.removeEventListener('pointercancel', onUp);
      if (changed) {
        undoStack.push(preSnap);
        if (undoStack.length > MAX_HISTORY) undoStack.shift();
        redoStack.length = 0;
        flushSave(scopeKey, true);
        syncToolbarUI();
      }
    };
    overlay.addEventListener('pointermove', onMove);
    overlay.addEventListener('pointerup', onUp);
    overlay.addEventListener('pointercancel', onUp);
  }

  function renderSvg(scopeKey: string, previewStroke?: NoteStroke, previewShape?: NoteShape) {
    const svg = svgByScope.get(scopeKey);
    const overlay = overlayByScope.get(scopeKey);
    const data = stateByScope.get(scopeKey);
    if (!svg || !overlay || !data) return;
    const rect = overlay.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const parts: string[] = [];
    for (const st of data.overlay.strokes) parts.push(buildStrokeSvgMarkup(st, w));
    if (previewStroke) parts.push(buildStrokeSvgMarkup(previewStroke, w));
    for (const sh of data.overlay.shapes ?? []) {
      const isSel = selectedShape?.scopeKey === scopeKey && selectedShape.shapeId === sh.id;
      parts.push(buildShapeSvgMarkup(sh, overlay, w, isSel));
    }
    if (previewShape) parts.push(buildShapeSvgMarkup(previewShape, overlay, w, false));
    svg.innerHTML = parts.join('');
    renderShapeHandles(scopeKey);
  }

  function applyBoxStyles(boxEl: HTMLElement, box: NoteTextbox) {
    boxEl.style.left = `${box.x}%`;
    boxEl.style.top = `${box.y}px`;
    const contentEl = boxEl.querySelector<HTMLElement>('.note-tb-content');
    if (contentEl) {
      contentEl.style.color = box.color;
      contentEl.style.fontSize = `${box.fontSize}px`;
      contentEl.style.fontWeight = box.bold ? '700' : '400';
      contentEl.style.fontStyle = box.italic ? 'italic' : 'normal';
      contentEl.style.textDecoration = box.underline ? 'underline' : 'none';
    }
  }

  function setTool(next: NoteTool) {
    currentTool = next;
    if (next === 'pen' || next === 'pencil' || next === 'highlighter') {
      prefs.brushMode = next;
    }
    hydrateActiveToolPreset(next);
    saveNoteStylePrefs(prefs);
    options.onToolChange(currentTool);
    for (const overlay of overlayByScope.values()) {
      overlay.classList.remove('tool-select', 'tool-text', 'tool-pen', 'tool-pencil', 'tool-highlighter', 'tool-shape', 'tool-eraser');
      overlay.classList.add(`tool-${currentTool}`);
    }
    if (next !== 'select' && next !== 'text') clearSelection();
    else if (next === 'text') selectShape(null, null);
    syncToolbarUI();
  }

  function clearSelection() {
    selectedBox = null;
    const prevShapeScope = selectedShape?.scopeKey ?? null;
    selectedShape = null;
    for (const overlay of overlayByScope.values()) {
      overlay.querySelectorAll<HTMLElement>('.note-textbox').forEach(el => el.classList.remove('is-selected'));
    }
    if (prevShapeScope) renderSvg(prevShapeScope);
  }

  function selectBox(scopeKey: string | null, boxId: string | null) {
    const prevShapeScope = selectedShape?.scopeKey ?? null;
    selectedShape = null;
    selectedBox = scopeKey && boxId ? { scopeKey, boxId } : null;
    for (const [sk, overlay] of overlayByScope) {
      overlay.querySelectorAll<HTMLElement>('.note-textbox').forEach(el => {
        el.classList.toggle('is-selected', sk === scopeKey && el.dataset.boxId === boxId);
      });
    }
    if (prevShapeScope) renderSvg(prevShapeScope);
    syncToolbarUI();
  }

  function selectShape(scopeKey: string | null, shapeId: string | null) {
    const prevScope = selectedShape?.scopeKey ?? null;
    selectedBox = null;
    for (const overlay of overlayByScope.values()) {
      overlay.querySelectorAll<HTMLElement>('.note-textbox').forEach(el => el.classList.remove('is-selected'));
    }
    selectedShape = scopeKey && shapeId ? { scopeKey, shapeId } : null;
    if (prevScope && prevScope !== scopeKey) renderSvg(prevScope);
    if (scopeKey) renderSvg(scopeKey);
    syncToolbarUI();
  }

  function removeBox(scopeKey: string, boxId: string, recordUndo = true) {
    const data = stateByScope.get(scopeKey);
    const overlay = overlayByScope.get(scopeKey);
    if (!data || !overlay) return;
    if (!data.overlay.textboxes.some(b => b.id === boxId)) return;
    if (recordUndo) pushUndo();

    // Unbind any shapes attached to this textbox (preserving their resolved start coordinates)
    const rect = overlay.getBoundingClientRect();
    let unboundAny = false;
    for (const sh of data.overlay.shapes ?? []) {
      if (sh.startBind?.boxId === boxId) {
        if (rect.width > 0) {
          const resolved = resolveShapePx(sh, overlay, rect.width);
          sh.x1 = Number(((resolved.x1 / rect.width) * 100).toFixed(3));
          sh.y1 = Number(resolved.y1.toFixed(1));
        }
        delete sh.startBind;
        unboundAny = true;
      }
    }

    data.overlay.textboxes = data.overlay.textboxes.filter(b => b.id !== boxId);
    if (selectedBox?.scopeKey === scopeKey && selectedBox.boxId === boxId) selectedBox = null;
    overlay.querySelector<HTMLElement>(`.note-textbox[data-box-id="${CSS.escape(boxId)}"]`)?.remove();
    if (unboundAny) renderSvg(scopeKey);
    flushSave(scopeKey, true);
    syncToolbarUI();
  }

  function removeSelectedShape() {
    const sel = findSelectedShape();
    if (!sel) return;
    const data = stateByScope.get(sel.scopeKey);
    if (!data) return;
    pushUndo();
    data.overlay.shapes = (data.overlay.shapes ?? []).filter(s => s.id !== sel.shape.id);
    selectedShape = null;
    renderSvg(sel.scopeKey);
    flushSave(sel.scopeKey, true);
    syncToolbarUI();
  }

  function clampToolbarToViewport() {
    if (!toolbarEl) return;
    if (toolbarEl.style.left && toolbarEl.style.top) {
      const rect = toolbarEl.getBoundingClientRect();
      const left = Math.max(8, Math.min(window.innerWidth - rect.width - 8, parseFloat(toolbarEl.style.left) || 8));
      const top = Math.max(8, Math.min(window.innerHeight - rect.height - 8, parseFloat(toolbarEl.style.top) || 8));
      toolbarEl.style.left = `${left}px`;
      toolbarEl.style.top = `${top}px`;
    }
  }

  function toggleToolbarCollapsed() {
    if (toolbarEl && (!toolbarEl.style.left || !toolbarEl.style.top)) {
      // Pin current left/top before toggling so the collapse button stays at the exact same pixel position!
      const rect = toolbarEl.getBoundingClientRect();
      toolbarEl.style.left = `${Math.round(rect.left)}px`;
      toolbarEl.style.top = `${Math.round(rect.top)}px`;
      toolbarEl.style.bottom = 'auto';
      toolbarEl.style.transform = 'none';
      saveToolbarPos({ x: rect.left, y: rect.top });
    }
    toolbarCollapsed = !toolbarCollapsed;
    writePref(PREF_TOOLBAR_COLLAPSED_KEY, toolbarCollapsed ? '1' : '0');
    openPopover = null;
    syncToolbarUI();
    clampToolbarToViewport();
  }

  function currentToolIconSvg(): { svg: string; label: string } {
    if (currentTool === 'select') {
      return { svg: '<path d="m4 4 7 17 2.5-6.5L20 12 4 4z"/>', label: 'Chọn & di chuyển' };
    }
    if (currentTool === 'text') {
      return { svg: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>', label: 'Textbox' };
    }
    if (currentTool === 'eraser') {
      return { svg: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>', label: 'Tẩy theo nét' };
    }
    if (currentTool === 'shape') {
      return SHAPE_ICONS[prefs.shapeKind];
    }
    return BRUSH_ICONS[prefs.brushMode];
  }

  function syncToolbarUI() {
    if (!toolbarEl) return;
    toolbarEl.classList.toggle('is-collapsed', toolbarCollapsed);

    const selBox = findSelectedBox();
    const selShape = findSelectedShape();
    const activeColor = selBox ? selBox.box.color : selShape ? selShape.shape.color : prefs.color;
    const activeSize = selBox ? selBox.box.fontSize : prefs.fontSize;
    const activeStrokeSize = selShape ? selShape.shape.size : prefs.strokeSize;
    const activeBold = selBox ? !!selBox.box.bold : prefs.bold;
    const activeItalic = selBox ? !!selBox.box.italic : prefs.italic;
    const activeUnderline = selBox ? !!selBox.box.underline : prefs.underline;

    const isBrushActive = currentTool === 'pen' || currentTool === 'pencil' || currentTool === 'highlighter';
    const isTextContext = currentTool === 'text' || (currentTool === 'select' && !!selBox);
    const isStrokeContext = isBrushActive || currentTool === 'shape' || (currentTool === 'select' && !!selShape);

    const toggleCollapseBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-note-cmd="toggle-collapse"]');
    if (toggleCollapseBtn) {
      const label = toolbarCollapsed ? 'Mở rộng thanh công cụ (H)' : 'Thu gọn thanh công cụ (H)';
      toggleCollapseBtn.title = label;
      toggleCollapseBtn.setAttribute('aria-label', label);
      toggleCollapseBtn.setAttribute('aria-expanded', String(!toolbarCollapsed));
    }

    // Update collapsed quick-tool icon + color dot
    const quickIconSvg = toolbarEl.querySelector<SVGSVGElement>('.note-quick-tool-icon');
    const quickBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-note-cmd="toggle-quick"]');
    const quickDot = toolbarEl.querySelector<HTMLElement>('.note-quick-color-dot');
    const toolMeta = currentToolIconSvg();
    if (quickIconSvg) quickIconSvg.innerHTML = toolMeta.svg;
    if (quickBtn) {
      quickBtn.title = `Đang dùng: ${toolMeta.label} — Bấm để đổi nhanh công cụ`;
      quickBtn.setAttribute('aria-label', quickBtn.title);
    }
    if (quickDot) {
      const showColorDot = currentTool !== 'select' && currentTool !== 'eraser';
      quickDot.hidden = !showColorDot;
      if (showColorDot) quickDot.style.background = activeColor;
    }

    toolbarEl.querySelectorAll<HTMLButtonElement>('[data-note-tool]').forEach(btn => {
      const t = btn.dataset.noteTool;
      const on = t === 'brush' ? isBrushActive : t === currentTool;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });

    const brushBtnSvg = toolbarEl.querySelector<SVGSVGElement>('[data-note-tool="brush"] svg.note-brush-icon');
    if (brushBtnSvg) brushBtnSvg.innerHTML = BRUSH_ICONS[prefs.brushMode].svg;

    const shapeBtnSvg = toolbarEl.querySelector<SVGSVGElement>('[data-note-tool="shape"] svg.note-shape-icon');
    if (shapeBtnSvg) shapeBtnSvg.innerHTML = SHAPE_ICONS[prefs.shapeKind].svg;

    const textCtxEl = toolbarEl.querySelector<HTMLElement>('.note-ctx-text');
    const strokeCtxEl = toolbarEl.querySelector<HTMLElement>('.note-ctx-stroke');
    const ctxSepEl = toolbarEl.querySelector<HTMLElement>('.note-ctx-sep');
    if (textCtxEl) textCtxEl.hidden = !isTextContext;
    if (strokeCtxEl) strokeCtxEl.hidden = !isStrokeContext;
    if (ctxSepEl) ctxSepEl.hidden = !isTextContext && !isStrokeContext;

    const setToggle = (attr: string, on: boolean) => {
      const btn = toolbarEl!.querySelector<HTMLButtonElement>(`[data-note-style="${attr}"]`);
      if (btn) {
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', String(on));
      }
    };
    setToggle('bold', activeBold);
    setToggle('italic', activeItalic);
    setToggle('underline', activeUnderline);

    const sizeReadout = toolbarEl.querySelector<HTMLElement>('.note-tb-size-val');
    if (sizeReadout) {
      sizeReadout.textContent = String(activeSize);
      sizeReadout.title = `Cỡ chữ: ${activeSize}px`;
    }

    toolbarEl.querySelectorAll<HTMLButtonElement>('[data-note-stroke-size]').forEach(btn => {
      const on = Number(btn.dataset.noteStrokeSize) === activeStrokeSize;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });

    // Smart auto-flip popovers (open below if toolbar is near top of screen)
    const openBelow = toolbarEl.getBoundingClientRect().top < 250;
    const brushPop = toolbarEl.querySelector<HTMLElement>('.note-popover-brush');
    const shapePop = toolbarEl.querySelector<HTMLElement>('.note-popover-shape');
    const quickPop = toolbarEl.querySelector<HTMLElement>('.note-popover-quick');
    const colorPop = toolbarEl.querySelector<HTMLElement>('.note-popover-color');
    if (brushPop) {
      brushPop.hidden = openPopover !== 'brush' || toolbarCollapsed;
      brushPop.classList.toggle('open-below', openBelow);
    }
    if (shapePop) {
      shapePop.hidden = openPopover !== 'shape' || toolbarCollapsed;
      shapePop.classList.toggle('open-below', openBelow);
    }
    if (quickPop) {
      quickPop.hidden = openPopover !== 'quick' || !toolbarCollapsed;
      quickPop.classList.toggle('open-below', openBelow);
    }
    if (colorPop) {
      colorPop.hidden = openPopover !== 'color' || toolbarCollapsed;
      colorPop.classList.toggle('open-below', openBelow);
      if (!colorPop.hidden) syncColorPickerUI(activeColor);
    }

    toolbarEl.querySelectorAll<HTMLButtonElement>('[data-note-quick-mode]').forEach(btn => {
      const m = btn.dataset.noteQuickMode;
      const on = m === 'brush' ? isBrushActive : m === currentTool;
      btn.classList.toggle('is-active', on);
    });
    toolbarEl.querySelectorAll<HTMLButtonElement>('[data-note-brush-mode]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.noteBrushMode === prefs.brushMode);
    });
    toolbarEl.querySelectorAll<HTMLButtonElement>('[data-note-shape-kind]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.noteShapeKind === prefs.shapeKind);
    });

    const swatchWrap = toolbarEl.querySelector<HTMLElement>('.note-recent-colors');
    if (swatchWrap) {
      swatchWrap.innerHTML = prefs.recentColors.slice(0, 4).map(col => {
        const on = col.toLowerCase() === activeColor.toLowerCase();
        return `<button type="button" class="note-color-dot${on ? ' is-active' : ''}" data-note-color="${col}" title="Màu ${col}" aria-label="Chọn màu ${col}" aria-pressed="${on}" style="--swatch:${col}"></button>`;
      }).join('');
    }

    const totalItems = [...stateByScope.values()].reduce(
      (sum, d) => sum + d.overlay.textboxes.length + d.overlay.strokes.length + (d.overlay.shapes?.length ?? 0),
      0,
    );
    const clearBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-note-cmd="clear"]');
    if (clearBtn) clearBtn.disabled = totalItems === 0;
    const undoBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-note-cmd="undo"]');
    if (undoBtn) undoBtn.disabled = undoStack.length === 0;
    const redoBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-note-cmd="redo"]');
    if (redoBtn) redoBtn.disabled = redoStack.length === 0;
  }

  function renderBoxElement(scopeKey: string, box: NoteTextbox, overlay: HTMLElement): HTMLElement {
    const boxEl = document.createElement('div');
    boxEl.className = 'note-textbox';
    boxEl.dataset.boxId = box.id;
    boxEl.innerHTML = `<div class="note-tb-bar" title="Kéo để di chuyển"><span class="note-tb-grip" aria-hidden="true">⋮⋮</span><button type="button" class="note-tb-del" title="Xóa ghi chú" aria-label="Xóa ghi chú">${icon('close')}</button></div><div class="note-tb-content" contenteditable="${options.active ? 'true' : 'false'}" spellcheck="false" data-placeholder="Nhập ghi chú…"></div>`;

    const contentEl = boxEl.querySelector<HTMLElement>('.note-tb-content')!;
    contentEl.innerHTML = box.html;
    applyBoxStyles(boxEl, box);

    if (options.active) {
      boxEl.addEventListener('pointerdown', e => {
        if (currentTool !== 'select' && currentTool !== 'text') return;
        e.stopPropagation();
        openPopover = null;
        selectBox(scopeKey, box.id);
      });

      const delBtn = boxEl.querySelector<HTMLButtonElement>('.note-tb-del')!;
      delBtn.addEventListener('pointerdown', e => e.stopPropagation());
      delBtn.addEventListener('click', e => {
        e.stopPropagation();
        removeBox(scopeKey, box.id, true);
      });

      const barEl = boxEl.querySelector<HTMLElement>('.note-tb-bar')!;
      barEl.addEventListener('pointerdown', e => {
        if ((e.target as HTMLElement).closest('.note-tb-del')) return;
        e.preventDefault();
        e.stopPropagation();
        selectBox(scopeKey, box.id);
        const rect = overlay.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const startX = e.clientX;
        const startY = e.clientY;
        const origX = box.x;
        const origY = box.y;
        let moved = false;
        const preDragSnap = captureHistorySnapshot();
        boxEl.classList.add('is-dragging');
        barEl.setPointerCapture(e.pointerId);

        const hasBoundShapes = (stateByScope.get(scopeKey)?.overlay.shapes ?? []).some(sh => sh.startBind?.boxId === box.id);

        const onMove = (ev: PointerEvent) => {
          const dxPct = ((ev.clientX - startX) / rect.width) * 100;
          const dyPx = ev.clientY - startY;
          if (!moved && (Math.abs(ev.clientX - startX) > 2 || Math.abs(ev.clientY - startY) > 2)) moved = true;
          const boxRect = boxEl.getBoundingClientRect();
          const maxX = Math.max(0, ((rect.width - boxRect.width - 4) / rect.width) * 100);
          const maxY = Math.max(0, rect.height - boxRect.height - 4);
          box.x = Math.max(0, Math.min(maxX, Number((origX + dxPct).toFixed(2))));
          box.y = Math.max(0, Math.min(maxY, Number((origY + dyPx).toFixed(1))));
          boxEl.style.left = `${box.x}%`;
          boxEl.style.top = `${box.y}px`;
          if (hasBoundShapes) renderSvg(scopeKey);
        };
        const onUp = () => {
          boxEl.classList.remove('is-dragging');
          barEl.removeEventListener('pointermove', onMove);
          barEl.removeEventListener('pointerup', onUp);
          barEl.removeEventListener('pointercancel', onUp);
          if (moved) {
            undoStack.push(preDragSnap);
            if (undoStack.length > MAX_HISTORY) undoStack.shift();
            redoStack.length = 0;
            flushSave(scopeKey, true);
            syncToolbarUI();
          }
        };
        barEl.addEventListener('pointermove', onMove);
        barEl.addEventListener('pointerup', onUp);
        barEl.addEventListener('pointercancel', onUp);
      });

      contentEl.addEventListener('focus', () => selectBox(scopeKey, box.id));
      contentEl.addEventListener('input', () => {
        box.html = sanitizeNoteHtml(contentEl.innerHTML);
        // Re-render SVG in case textbox grew/shrank and has bound arrows
        if ((stateByScope.get(scopeKey)?.overlay.shapes ?? []).some(sh => sh.startBind?.boxId === box.id)) {
          renderSvg(scopeKey);
        }
        flushSave(scopeKey, false);
      });
      contentEl.addEventListener('blur', () => {
        box.html = sanitizeNoteHtml(contentEl.innerHTML);
        if (isPlainEmpty(box.html)) {
          removeBox(scopeKey, box.id, false);
        } else {
          flushSave(scopeKey, true);
        }
      });
      contentEl.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          contentEl.blur();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
          const k = e.key.toLowerCase();
          if (k === 'b' || k === 'i' || k === 'u') {
            e.preventDefault();
            applyStyleToggle(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline');
          }
        }
      });
    }

    overlay.appendChild(boxEl);
    return boxEl;
  }

  function syncColorPickerUI(hex: string) {
    if (!toolbarEl) return;
    const svEl = toolbarEl.querySelector<HTMLElement>('.note-cp-sv');
    const svThumb = toolbarEl.querySelector<HTMLElement>('.note-cp-sv-thumb');
    const hueThumb = toolbarEl.querySelector<HTMLElement>('.note-cp-hue-thumb');
    const previewDot = toolbarEl.querySelector<HTMLElement>('.note-cp-preview');
    if (svEl) svEl.style.setProperty('--cp-hue', `${pickerHsv.h}deg`);
    if (svThumb) {
      svThumb.style.left = `${(pickerHsv.s * 100).toFixed(1)}%`;
      svThumb.style.top = `${((1 - pickerHsv.v) * 100).toFixed(1)}%`;
    }
    if (hueThumb) {
      hueThumb.style.left = `${((pickerHsv.h / 360) * 100).toFixed(1)}%`;
    }
    if (previewDot) previewDot.style.background = hex;

    const hexWrap = toolbarEl.querySelector<HTMLElement>('.note-cp-mode-hex');
    const rgbWrap = toolbarEl.querySelector<HTMLElement>('.note-cp-mode-rgb');
    const hslWrap = toolbarEl.querySelector<HTMLElement>('.note-cp-mode-hsl');
    if (hexWrap) hexWrap.hidden = colorInputMode !== 'hex';
    if (rgbWrap) rgbWrap.hidden = colorInputMode !== 'rgb';
    if (hslWrap) hslWrap.hidden = colorInputMode !== 'hsl';

    const modeBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-note-cmd="cycle-color-mode"]');
    if (modeBtn) modeBtn.title = `Đổi hệ màu (hiện tại: ${colorInputMode.toUpperCase()})`;

    const hexInput = toolbarEl.querySelector<HTMLInputElement>('.note-cp-hex');
    if (hexInput && document.activeElement !== hexInput) hexInput.value = hex.toUpperCase();

    const rgb = hexToRgb(hex);
    const setNum = (sel: string, val: number) => {
      const inp = toolbarEl!.querySelector<HTMLInputElement>(sel);
      if (inp && document.activeElement !== inp) inp.value = String(val);
    };
    setNum('.note-cp-r', rgb.r);
    setNum('.note-cp-g', rgb.g);
    setNum('.note-cp-b', rgb.b);

    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    setNum('.note-cp-h', hsl.h);
    setNum('.note-cp-s', hsl.s);
    setNum('.note-cp-l', hsl.l);
  }

  function applyStyleToggle(kind: 'bold' | 'italic' | 'underline') {
    const sel = findSelectedBox();
    const domSel = window.getSelection();
    if (sel && domSel && !domSel.isCollapsed && domSel.rangeCount > 0) {
      const overlay = overlayByScope.get(sel.scopeKey);
      const contentEl = overlay?.querySelector<HTMLElement>(`.note-textbox[data-box-id="${CSS.escape(sel.box.id)}"] .note-tb-content`);
      if (contentEl && contentEl.contains(domSel.anchorNode) && contentEl.contains(domSel.focusNode)) {
        pushUndo();
        document.execCommand(kind);
        sel.box.html = sanitizeNoteHtml(contentEl.innerHTML);
        flushSave(sel.scopeKey, true);
        return;
      }
    }
    if (sel) {
      pushUndo();
      sel.box[kind] = !sel.box[kind];
      prefs[kind] = !!sel.box[kind];
      saveNoteStylePrefs(prefs);
      const overlay = overlayByScope.get(sel.scopeKey);
      const boxEl = overlay?.querySelector<HTMLElement>(`.note-textbox[data-box-id="${CSS.escape(sel.box.id)}"]`);
      if (boxEl) applyBoxStyles(boxEl, sel.box);
      flushSave(sel.scopeKey, true);
    } else {
      prefs[kind] = !prefs[kind];
      saveNoteStylePrefs(prefs);
    }
    syncToolbarUI();
  }

  function applyColor(rawColor: string, pushToRecent = false) {
    const color = rawColor.toLowerCase();
    prefs.color = color;
    const selBox = findSelectedBox();
    const selShape = findSelectedShape();
    const presetTarget: PerToolPresetKey = selBox ? 'text' : selShape ? 'shape' : activePresetKey();
    if (prefs.toolPresets[presetTarget]) prefs.toolPresets[presetTarget].color = color;

    if (pushToRecent && isValidHexColor(color)) {
      prefs.recentColors = [color, ...prefs.recentColors.filter(c => c.toLowerCase() !== color)].slice(0, 4);
    }
    saveNoteStylePrefs(prefs);

    if (selBox) {
      pushUndo();
      selBox.box.color = color;
      const overlay = overlayByScope.get(selBox.scopeKey);
      const boxEl = overlay?.querySelector<HTMLElement>(`.note-textbox[data-box-id="${CSS.escape(selBox.box.id)}"]`);
      if (boxEl) applyBoxStyles(boxEl, selBox.box);
      flushSave(selBox.scopeKey, true);
    }
    if (selShape) {
      pushUndo();
      selShape.shape.color = color;
      renderSvg(selShape.scopeKey);
      flushSave(selShape.scopeKey, true);
    }
    syncToolbarUI();
  }

  function applyStrokeSize(sz: number) {
    prefs.strokeSize = sz;
    const selShape = findSelectedShape();
    const presetTarget: PerToolPresetKey = selShape ? 'shape' : activePresetKey();
    if (presetTarget !== 'text' && prefs.toolPresets[presetTarget]) {
      prefs.toolPresets[presetTarget].size = sz;
    }
    saveNoteStylePrefs(prefs);
    if (selShape) {
      pushUndo();
      selShape.shape.size = sz;
      renderSvg(selShape.scopeKey);
      flushSave(selShape.scopeKey, true);
    }
    syncToolbarUI();
  }

  function stepFontSize(delta: number) {
    const sel = findSelectedBox();
    const base = sel ? sel.box.fontSize : prefs.fontSize;
    const next = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, base + delta));
    prefs.fontSize = next;
    prefs.toolPresets.text.size = next;
    saveNoteStylePrefs(prefs);
    if (sel) {
      pushUndo();
      sel.box.fontSize = next;
      const overlay = overlayByScope.get(sel.scopeKey);
      const boxEl = overlay?.querySelector<HTMLElement>(`.note-textbox[data-box-id="${CSS.escape(sel.box.id)}"]`);
      if (boxEl) applyBoxStyles(boxEl, sel.box);
      flushSave(sel.scopeKey, true);
    }
    syncToolbarUI();
  }

  // Mount overlay + SVG ink layer + handle layer onto each target surface
  for (const surface of options.surfaces) {
    surface.container.classList.add('has-note-surface');
    const overlay = document.createElement('div');
    overlay.className = `note-overlay${options.active ? ' is-active' : ''}${options.hidden ? ' is-hidden' : ''} tool-${currentTool}`;
    overlay.dataset.noteScope = surface.scopeKey;

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'note-svg-layer');
    svg.setAttribute('aria-hidden', 'true');
    overlay.appendChild(svg);

    const handleLayer = document.createElement('div');
    handleLayer.className = 'note-handle-layer';
    overlay.appendChild(handleLayer);

    surface.container.appendChild(overlay);
    overlayByScope.set(surface.scopeKey, overlay);
    svgByScope.set(surface.scopeKey, svg);
    handlesByScope.set(surface.scopeKey, handleLayer);

    const data = stateByScope.get(surface.scopeKey)!;
    // One-time migration for any in-progress legacy notes stored with % Y coordinates
    if (data.yUnit !== 'px' && hasAnyNoteContent(data)) {
      const initH = Math.max(1, overlay.getBoundingClientRect().height);
      for (const b of data.overlay.textboxes) b.y = Number(((b.y / 100) * initH).toFixed(1));
      for (const st of data.overlay.strokes) {
        st.points = st.points.map(([x, y, p]) => [x, Number(((y / 100) * initH).toFixed(1)), p]);
      }
      for (const sh of data.overlay.shapes ?? []) {
        sh.y1 = Number(((sh.y1 / 100) * initH).toFixed(1));
        sh.y2 = Number(((sh.y2 / 100) * initH).toFixed(1));
      }
      data.yUnit = 'px';
    } else if (data.yUnit !== 'px') {
      data.yUnit = 'px';
    }
    for (const box of data.overlay.textboxes) {
      renderBoxElement(surface.scopeKey, box, overlay);
    }
    renderSvg(surface.scopeKey);

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => renderSvg(surface.scopeKey));
      ro.observe(overlay);
      cleanups.push(() => ro.disconnect());
    }

    if (options.active) {
      const onOverlayPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        if ((e.target as HTMLElement).closest('.note-shape-handle')) return;
        openPopover = null;
        syncToolbarUI();

        if ((currentTool === 'select' || currentTool === 'text') && (e.target as HTMLElement).closest('.note-textbox')) {
          return;
        }
        const rect = overlay.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        // 0. Select / Move Shapes in Select tool
        if (currentTool === 'select') {
          const px = e.clientX - rect.left;
          const py = e.clientY - rect.top;
          const shapes = data.overlay.shapes ?? [];
          let hit: NoteShape | null = null;
          for (let i = shapes.length - 1; i >= 0; i--) {
            if (hitTestShape(shapes[i], overlay, px, py, rect.width, 10)) {
              hit = shapes[i];
              break;
            }
          }
          if (!hit) {
            clearSelection();
            syncToolbarUI();
            return;
          }
          e.preventDefault();
          selectShape(surface.scopeKey, hit.id);

          // Drag entire shape body to move
          const startX = e.clientX;
          const startY = e.clientY;
          const resolved = resolveShapePx(hit, overlay, rect.width);
          const origX1 = (resolved.x1 / rect.width) * 100;
          const origY1 = resolved.y1;
          const origX2 = hit.x2;
          const origY2 = hit.y2;
          const preSnap = captureHistorySnapshot();
          let moved = false;
          overlay.setPointerCapture(e.pointerId);

          const onMove = (ev: PointerEvent) => {
            if (!moved && (Math.abs(ev.clientX - startX) > 2 || Math.abs(ev.clientY - startY) > 2)) {
              moved = true;
              delete hit!.startBind;
            }
            if (!moved) return;
            const dxPct = ((ev.clientX - startX) / rect.width) * 100;
            const dyPx = ev.clientY - startY;
            hit!.x1 = Number((origX1 + dxPct).toFixed(3));
            hit!.y1 = Number((origY1 + dyPx).toFixed(1));
            hit!.x2 = Number((origX2 + dxPct).toFixed(3));
            hit!.y2 = Number((origY2 + dyPx).toFixed(1));
            renderSvg(surface.scopeKey);
          };
          const onUp = () => {
            overlay.removeEventListener('pointermove', onMove);
            overlay.removeEventListener('pointerup', onUp);
            overlay.removeEventListener('pointercancel', onUp);
            if (moved) {
              undoStack.push(preSnap);
              if (undoStack.length > MAX_HISTORY) undoStack.shift();
              redoStack.length = 0;
              flushSave(surface.scopeKey, true);
              syncToolbarUI();
            }
          };
          overlay.addEventListener('pointermove', onMove);
          overlay.addEventListener('pointerup', onUp);
          overlay.addEventListener('pointercancel', onUp);
          return;
        }

        // 1. Textbox creation
        if (currentTool === 'text') {
          e.preventDefault();
          const maxX = Math.max(0, ((rect.width - 120) / rect.width) * 100);
          const maxY = Math.max(0, rect.height - 56);
          const x = Math.max(0.5, Math.min(maxX, Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2))));
          const y = Math.max(4, Math.min(maxY, Number((e.clientY - rect.top).toFixed(1))));
          pushUndo();
          const newBox: NoteTextbox = {
            id: crypto.randomUUID(),
            x,
            y,
            html: '',
            color: prefs.color,
            fontSize: prefs.fontSize,
            bold: prefs.bold,
            italic: prefs.italic,
            underline: prefs.underline,
          };
          data.overlay.textboxes.push(newBox);
          const boxEl = renderBoxElement(surface.scopeKey, newBox, overlay);
          selectBox(surface.scopeKey, newBox.id);
          boxEl.querySelector<HTMLElement>('.note-tb-content')?.focus();
          return;
        }

        // 2. Freehand Pen / Pencil / Highlighter drawing
        if (currentTool === 'pen' || currentTool === 'pencil' || currentTool === 'highlighter') {
          e.preventDefault();
          overlay.setPointerCapture(e.pointerId);
          const toPoint = (ev: PointerEvent): [number, number, number] => [
            Number((((ev.clientX - rect.left) / rect.width) * 100).toFixed(3)),
            Number((ev.clientY - rect.top).toFixed(1)),
            Number((ev.pressure || 0.5).toFixed(2)),
          ];
          const stroke: NoteStroke = {
            id: crypto.randomUUID(),
            tool: currentTool,
            color: prefs.color,
            size: prefs.strokeSize,
            points: [toPoint(e)],
          };
          renderSvg(surface.scopeKey, stroke);

          const onMove = (ev: PointerEvent) => {
            stroke.points.push(toPoint(ev));
            renderSvg(surface.scopeKey, stroke);
          };
          const onUp = () => {
            overlay.removeEventListener('pointermove', onMove);
            overlay.removeEventListener('pointerup', onUp);
            overlay.removeEventListener('pointercancel', onUp);
            pushUndo();
            data.overlay.strokes.push(stroke);
            renderSvg(surface.scopeKey);
            flushSave(surface.scopeKey, true);
            syncToolbarUI();
          };
          overlay.addEventListener('pointermove', onMove);
          overlay.addEventListener('pointerup', onUp);
          overlay.addEventListener('pointercancel', onUp);
          return;
        }

        // 3. Basic Shapes (Line, Arrow, Curve, Curved-Arrow, Rect, Ellipse) + Smart Bind to Textbox
        if (currentTool === 'shape') {
          e.preventDefault();
          overlay.setPointerCapture(e.pointerId);
          const x1 = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(3));
          const y1 = Number((e.clientY - rect.top).toFixed(1));
          const nearBoxId = isConnectorKind(prefs.shapeKind)
            ? findNearbyTextbox(overlay, e.clientX, e.clientY, 16)
            : null;
          if (nearBoxId) highlightBindTarget(overlay, nearBoxId);

          const shape: NoteShape = {
            id: crypto.randomUUID(),
            kind: prefs.shapeKind,
            color: prefs.color,
            size: prefs.strokeSize,
            x1, y1, x2: x1, y2: y1,
            ...(isCurvedKind(prefs.shapeKind) ? { bend: 0.22 } : {}),
            ...(nearBoxId ? { startBind: { boxId: nearBoxId } } : {}),
          };

          const updateEnd = (ev: PointerEvent) => {
            let ex = ev.clientX - rect.left;
            let ey = ev.clientY - rect.top;
            const resolved = resolveShapePx(shape, overlay, rect.width);
            const sx = resolved.x1;
            const sy = resolved.y1;
            if (ev.shiftKey) {
              const dx = ex - sx;
              const dy = ey - sy;
              if (shape.kind === 'line' || shape.kind === 'arrow') {
                const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
                const len = Math.hypot(dx, dy);
                ex = sx + len * Math.cos(angle);
                ey = sy + len * Math.sin(angle);
              } else if (shape.kind === 'rect' || shape.kind === 'ellipse') {
                const side = Math.max(Math.abs(dx), Math.abs(dy));
                ex = sx + Math.sign(dx || 1) * side;
                ey = sy + Math.sign(dy || 1) * side;
              }
            }
            shape.x2 = Number((Math.max(0, Math.min(rect.width, ex)) / rect.width * 100).toFixed(3));
            shape.y2 = Number(Math.max(0, Math.min(rect.height, ey)).toFixed(1));
          };

          const onMove = (ev: PointerEvent) => {
            updateEnd(ev);
            renderSvg(surface.scopeKey, undefined, shape);
          };
          const onUp = (ev: PointerEvent) => {
            highlightBindTarget(overlay, null);
            overlay.removeEventListener('pointermove', onMove);
            overlay.removeEventListener('pointerup', onUp);
            overlay.removeEventListener('pointercancel', onUp);
            updateEnd(ev);
            const resolved = resolveShapePx(shape, overlay, rect.width);
            const pxDist = Math.hypot(resolved.x2 - resolved.x1, resolved.y2 - resolved.y1);
            if (pxDist >= 6) {
              pushUndo();
              data.overlay.shapes ??= [];
              data.overlay.shapes.push(shape);
              flushSave(surface.scopeKey, true);
              syncToolbarUI();
            }
            renderSvg(surface.scopeKey);
          };
          overlay.addEventListener('pointermove', onMove);
          overlay.addEventListener('pointerup', onUp);
          overlay.addEventListener('pointercancel', onUp);
          return;
        }

        // 4. Stroke / Shape Eraser
        if (currentTool === 'eraser') {
          e.preventDefault();
          overlay.setPointerCapture(e.pointerId);
          const preSnap = captureHistorySnapshot();
          let erasedAny = false;

          const eraseAt = (ev: PointerEvent) => {
            const px = ev.clientX - rect.left;
            const py = ev.clientY - rect.top;
            const beforeStrokes = data.overlay.strokes.length;
            const beforeShapes = (data.overlay.shapes ?? []).length;
            data.overlay.strokes = data.overlay.strokes.filter(st => !hitTestStroke(st, px, py, rect.width, 14));
            data.overlay.shapes = (data.overlay.shapes ?? []).filter(sh => !hitTestShape(sh, overlay, px, py, rect.width, 14));
            if (data.overlay.strokes.length !== beforeStrokes || data.overlay.shapes.length !== beforeShapes) {
              erasedAny = true;
              renderSvg(surface.scopeKey);
            }
          };
          eraseAt(e);

          const onMove = (ev: PointerEvent) => eraseAt(ev);
          const onUp = () => {
            overlay.removeEventListener('pointermove', onMove);
            overlay.removeEventListener('pointerup', onUp);
            overlay.removeEventListener('pointercancel', onUp);
            if (erasedAny) {
              undoStack.push(preSnap);
              if (undoStack.length > MAX_HISTORY) undoStack.shift();
              redoStack.length = 0;
              flushSave(surface.scopeKey, true);
              syncToolbarUI();
            }
          };
          overlay.addEventListener('pointermove', onMove);
          overlay.addEventListener('pointerup', onUp);
          overlay.addEventListener('pointercancel', onUp);
        }
      };

      overlay.addEventListener('pointerdown', onOverlayPointerDown);
      cleanups.push(() => overlay.removeEventListener('pointerdown', onOverlayPointerDown));
    }

    cleanups.push(() => {
      overlay.remove();
      surface.container.classList.remove('has-note-surface');
    });
  }

  // Global shortcuts while Note mode is active (outside textbox): Ctrl+Z/Y, Delete/Backspace, H (collapse toolbar)
  if (options.active) {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.matches('input,textarea,select,[contenteditable]')) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) { e.preventDefault(); performUndo(); return; }
        if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); performRedo(); return; }
      }
      if (!e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'h') {
          e.preventDefault();
          toggleToolbarCollapsed();
          return;
        }
        if ((e.key === 'Delete' || e.key === 'Backspace') && !e.altKey) {
          if (selectedShape) {
            e.preventDefault();
            removeSelectedShape();
            return;
          }
          if (selectedBox) {
            e.preventDefault();
            removeBox(selectedBox.scopeKey, selectedBox.boxId, true);
            return;
          }
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    cleanups.push(() => document.removeEventListener('keydown', onKeyDown));
  }

  // Mount compact floating toolbar
  if (options.active) {
    const bar = document.createElement('div');
    bar.className = 'note-floating-toolbar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Công cụ ghi chú câu hỏi');

    const strokeDotsHtml = STROKE_SIZES.map((sz, i) => {
      const label = i === 0 ? 'Nét mảnh' : i === 1 ? 'Nét vừa' : 'Nét đậm';
      const dotPx = i === 0 ? 6 : i === 1 ? 10 : 14;
      return `<button type="button" class="note-stroke-dot-btn" data-note-stroke-size="${sz}" title="${label}" aria-label="${label}"><i style="width:${dotPx}px;height:${dotPx}px"></i></button>`;
    }).join('');

    const brushChoicesHtml = (Object.entries(BRUSH_ICONS) as ['pen' | 'pencil' | 'highlighter', { label: string; svg: string }][]).map(([mode, meta]) =>
      `<button type="button" class="note-pop-item" data-note-brush-mode="${mode}" title="${meta.label}" aria-label="${meta.label}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${meta.svg}</svg>
        <span>${meta.label}</span>
      </button>`
    ).join('');

    const shapeChoicesHtml = (Object.entries(SHAPE_ICONS) as [NoteShapeKind, { label: string; svg: string }][]).map(([kind, meta]) =>
      `<button type="button" class="note-pop-item" data-note-shape-kind="${kind}" title="${meta.label}" aria-label="${meta.label}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${meta.svg}</svg>
        <span>${meta.label}</span>
      </button>`
    ).join('');

    bar.innerHTML = `
      <span class="note-toolbar-grip" title="Kéo để di chuyển thanh công cụ" aria-hidden="true">⋮⋮</span>
      <button type="button" class="note-tool-btn note-icon-only note-collapse-toggle" data-note-cmd="toggle-collapse" title="Thu gọn thanh công cụ (H)" aria-label="Thu gọn thanh công cụ">${icon('chevronLeft')}</button>
      <div class="note-collapsed-shell">
        <div class="note-pop-anchor">
          <button type="button" class="note-tool-btn note-icon-only has-caret note-quick-tool-btn is-active" data-note-cmd="toggle-quick" title="Đổi nhanh công cụ" aria-label="Đổi nhanh công cụ">
            <svg class="note-quick-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"></svg>
            <i class="note-quick-color-dot" aria-hidden="true"></i>
            <i class="note-caret" aria-hidden="true"></i>
          </button>
          <div class="note-popover note-popover-quick" hidden>
            <button type="button" class="note-pop-item" data-note-quick-mode="select" title="Chọn & di chuyển">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 4 7 17 2.5-6.5L20 12 4 4z"/></svg>
              <span>Chọn</span>
            </button>
            <button type="button" class="note-pop-item" data-note-quick-mode="text" title="Textbox (cỡ & màu gần nhất)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h16v3M9 20h6M12 4v16"/></svg>
              <span>Textbox</span>
            </button>
            <button type="button" class="note-pop-item" data-note-quick-mode="brush" title="Bút vẽ (ngòi, màu & độ đậm gần nhất)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${BRUSH_ICONS[prefs.brushMode].svg}</svg>
              <span>Bút vẽ</span>
            </button>
            <button type="button" class="note-pop-item" data-note-quick-mode="shape" title="Hình khối (hình & màu gần nhất)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SHAPE_ICONS[prefs.shapeKind].svg}</svg>
              <span>Hình khối</span>
            </button>
            <button type="button" class="note-pop-item" data-note-quick-mode="eraser" title="Tẩy theo nét">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>
              <span>Tẩy</span>
            </button>
          </div>
        </div>
        <button type="button" class="note-done-btn" data-note-cmd="done" title="Khóa ghi chú để chọn đáp án">Xong</button>
      </div>
      <div class="note-expanded-shell">
        <span class="note-toolbar-sep" aria-hidden="true"></span>
        <div class="note-toolbar-group">
          <button type="button" class="note-tool-btn note-icon-only" data-note-tool="select" title="Chọn, di chuyển & chỉnh sửa ghi chú / hình khối" aria-label="Chọn và di chuyển">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4 4 7 17 2.5-6.5L20 12 4 4z"/></svg>
          </button>
          <button type="button" class="note-tool-btn note-icon-only" data-note-tool="text" title="Tạo ô chữ (Textbox)" aria-label="Tạo ô chữ">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h16v3M9 20h6M12 4v16"/></svg>
          </button>
          <div class="note-pop-anchor">
            <button type="button" class="note-tool-btn note-icon-only has-caret" data-note-tool="brush" title="Bút bi / Bút chì / Dạ quang" aria-label="Bút vẽ">
              <svg class="note-brush-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${BRUSH_ICONS[prefs.brushMode].svg}</svg>
              <i class="note-caret" aria-hidden="true"></i>
            </button>
            <div class="note-popover note-popover-brush" hidden>${brushChoicesHtml}</div>
          </div>
          <div class="note-pop-anchor">
            <button type="button" class="note-tool-btn note-icon-only has-caret" data-note-tool="shape" title="Hình khối & Đường cong mũi tên (kéo từ Textbox để tự gắn kết)" aria-label="Hình khối">
              <svg class="note-shape-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${SHAPE_ICONS[prefs.shapeKind].svg}</svg>
              <i class="note-caret" aria-hidden="true"></i>
            </button>
            <div class="note-popover note-popover-shape" hidden>${shapeChoicesHtml}</div>
          </div>
          <button type="button" class="note-tool-btn note-icon-only" data-note-tool="eraser" title="Tẩy theo nét (quẹt chạm để xóa nét / hình)" aria-label="Tẩy theo nét">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>
          </button>
        </div>
        <span class="note-toolbar-sep note-ctx-sep" aria-hidden="true"></span>
        <div class="note-toolbar-group note-ctx-text">
          <button type="button" class="note-style-btn" data-note-style="bold" title="In đậm (Ctrl+B)" aria-label="In đậm"><strong>B</strong></button>
          <button type="button" class="note-style-btn" data-note-style="italic" title="In nghiêng (Ctrl+I)" aria-label="In nghiêng"><em>I</em></button>
          <button type="button" class="note-style-btn" data-note-style="underline" title="Gạch dưới (Ctrl+U)" aria-label="Gạch dưới"><span style="text-decoration:underline">U</span></button>
          <div class="note-toolbar-group note-size-group">
            <button type="button" class="note-size-step" data-note-size="-1" title="Giảm cỡ chữ" aria-label="Giảm cỡ chữ">−</button>
            <span class="note-tb-size-val" title="Cỡ chữ: ${prefs.fontSize}px">${prefs.fontSize}</span>
            <button type="button" class="note-size-step" data-note-size="1" title="Tăng cỡ chữ" aria-label="Tăng cỡ chữ">+</button>
          </div>
        </div>
        <div class="note-toolbar-group note-ctx-stroke" hidden>${strokeDotsHtml}</div>
        <span class="note-toolbar-sep" aria-hidden="true"></span>
        <div class="note-toolbar-group note-color-group" role="group" aria-label="Màu sắc">
          <div class="note-recent-colors"></div>
          <div class="note-pop-anchor">
            <button type="button" class="note-rainbow-picker" data-note-cmd="toggle-color" title="Chọn màu khác" aria-label="Chọn màu khác">
              <span class="note-rainbow-wheel" aria-hidden="true"></span>
              <span class="note-rainbow-plus" aria-hidden="true">+</span>
            </button>
            <div class="note-popover note-popover-color" hidden>
              <div class="note-cp-sv" role="slider" aria-label="Độ bão hòa và độ sáng">
                <div class="note-cp-sv-white"></div>
                <div class="note-cp-sv-black"></div>
                <span class="note-cp-sv-thumb"></span>
              </div>
              <div class="note-cp-bar-row">
                ${'EyeDropper' in window ? `<button type="button" class="note-cp-eye-btn" data-note-cmd="eyedropper" title="Hút màu trên màn hình" aria-label="Hút màu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg></button>` : ''}
                <span class="note-cp-preview"></span>
                <div class="note-cp-hue" role="slider" aria-label="Sắc độ (Hue)">
                  <span class="note-cp-hue-thumb"></span>
                </div>
              </div>
              <div class="note-cp-inputs-row">
                <div class="note-cp-mode note-cp-mode-rgb">
                  <label class="note-cp-field"><input type="number" class="note-cp-num note-cp-r" min="0" max="255" aria-label="Red"><span>R</span></label>
                  <label class="note-cp-field"><input type="number" class="note-cp-num note-cp-g" min="0" max="255" aria-label="Green"><span>G</span></label>
                  <label class="note-cp-field"><input type="number" class="note-cp-num note-cp-b" min="0" max="255" aria-label="Blue"><span>B</span></label>
                </div>
                <div class="note-cp-mode note-cp-mode-hex" hidden>
                  <label class="note-cp-field note-cp-field-hex"><input type="text" class="note-cp-hex" maxlength="7" spellcheck="false" aria-label="Mã màu Hex" value="${prefs.color.toUpperCase()}"><span>HEX</span></label>
                </div>
                <div class="note-cp-mode note-cp-mode-hsl" hidden>
                  <label class="note-cp-field"><input type="number" class="note-cp-num note-cp-h" min="0" max="360" aria-label="Hue"><span>H</span></label>
                  <label class="note-cp-field"><input type="number" class="note-cp-num note-cp-s" min="0" max="100" aria-label="Saturation"><span>S</span></label>
                  <label class="note-cp-field"><input type="number" class="note-cp-num note-cp-l" min="0" max="100" aria-label="Lightness"><span>L</span></label>
                </div>
                <button type="button" class="note-cp-mode-btn" data-note-cmd="cycle-color-mode" title="Đổi hệ màu (RGB / HEX / HSL)" aria-label="Đổi hệ màu">⇅</button>
              </div>
            </div>
          </div>
        </div>
        <span class="note-toolbar-sep" aria-hidden="true"></span>
        <div class="note-toolbar-group">
          <button type="button" class="note-tool-btn note-icon-only" data-note-cmd="undo" title="Hoàn tác (Ctrl+Z)" aria-label="Hoàn tác">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>
          </button>
          <button type="button" class="note-tool-btn note-icon-only" data-note-cmd="redo" title="Làm lại (Ctrl+Y)" aria-label="Làm lại">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"/></svg>
          </button>
          <button type="button" class="note-tool-btn note-icon-only note-tool-danger" data-note-cmd="clear" title="Xóa tất cả ghi chú trên câu này" aria-label="Xóa tất cả ghi chú">${icon('trash')}</button>
          <button type="button" class="note-done-btn" data-note-cmd="done" title="Khóa ghi chú để chọn đáp án">Xong</button>
        </div>
      </div>
    `;

    bar.addEventListener('mousedown', e => {
      if ((e.target as HTMLElement).closest('.note-cp-inputs-row')) return;
      e.preventDefault();
    });

    // Custom HSV Color Picker interactions (centered directly beneath/above rainbow button)
    const cpSv = bar.querySelector<HTMLElement>('.note-cp-sv')!;
    const cpHue = bar.querySelector<HTMLElement>('.note-cp-hue')!;
    const cpHex = bar.querySelector<HTMLInputElement>('.note-cp-hex')!;

    const bindCpDrag = (el: HTMLElement, onUpdate: (rx: number, ry: number) => void) => {
      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        const compute = (ev: PointerEvent, pushRecent: boolean) => {
          const r = el.getBoundingClientRect();
          const rx = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
          const ry = Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height)));
          onUpdate(rx, ry);
          const hex = hsvToHex(pickerHsv.h, pickerHsv.s, pickerHsv.v);
          applyColor(hex, pushRecent);
          syncColorPickerUI(hex);
        };
        compute(e, false);
        const onMove = (ev: PointerEvent) => compute(ev, false);
        const onUp = (ev: PointerEvent) => {
          el.removeEventListener('pointermove', onMove);
          el.removeEventListener('pointerup', onUp);
          el.removeEventListener('pointercancel', onUp);
          compute(ev, true);
        };
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
      });
    };
    bindCpDrag(cpSv, (rx, ry) => {
      pickerHsv.s = rx;
      pickerHsv.v = 1 - ry;
    });
    bindCpDrag(cpHue, rx => {
      pickerHsv.h = Math.round(rx * 360);
    });
    cpHex.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const val = cpHex.value.trim().startsWith('#') ? cpHex.value.trim() : `#${cpHex.value.trim()}`;
        if (isValidHexColor(val)) {
          pickerHsv = hexToHsv(val);
          applyColor(val, true);
          syncColorPickerUI(val);
        }
        cpHex.blur();
      }
    });
    cpHex.addEventListener('change', () => {
      const val = cpHex.value.trim().startsWith('#') ? cpHex.value.trim() : `#${cpHex.value.trim()}`;
      if (isValidHexColor(val)) {
        pickerHsv = hexToHsv(val);
        applyColor(val, true);
        syncColorPickerUI(val);
      }
    });

    const applyRgbInputs = (pushRecent: boolean) => {
      const r = Number(bar.querySelector<HTMLInputElement>('.note-cp-r')?.value ?? 0);
      const g = Number(bar.querySelector<HTMLInputElement>('.note-cp-g')?.value ?? 0);
      const b = Number(bar.querySelector<HTMLInputElement>('.note-cp-b')?.value ?? 0);
      if ([r, g, b].some(n => !Number.isFinite(n))) return;
      const hex = rgbToHex(r, g, b);
      pickerHsv = hexToHsv(hex);
      applyColor(hex, pushRecent);
      syncColorPickerUI(hex);
    };
    bar.querySelectorAll<HTMLInputElement>('.note-cp-r, .note-cp-g, .note-cp-b').forEach(inp => {
      inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { applyRgbInputs(true); inp.blur(); } });
      inp.addEventListener('input', () => applyRgbInputs(false));
      inp.addEventListener('change', () => applyRgbInputs(true));
    });

    const applyHslInputs = (pushRecent: boolean) => {
      const h = Number(bar.querySelector<HTMLInputElement>('.note-cp-h')?.value ?? 0);
      const s = Number(bar.querySelector<HTMLInputElement>('.note-cp-s')?.value ?? 0);
      const l = Number(bar.querySelector<HTMLInputElement>('.note-cp-l')?.value ?? 0);
      if ([h, s, l].some(n => !Number.isFinite(n))) return;
      const { r, g, b } = hslToRgb(h, s, l);
      const hex = rgbToHex(r, g, b);
      pickerHsv = hexToHsv(hex);
      applyColor(hex, pushRecent);
      syncColorPickerUI(hex);
    };
    bar.querySelectorAll<HTMLInputElement>('.note-cp-h, .note-cp-s, .note-cp-l').forEach(inp => {
      inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { applyHslInputs(true); inp.blur(); } });
      inp.addEventListener('input', () => applyHslInputs(false));
      inp.addEventListener('change', () => applyHslInputs(true));
    });

    bar.addEventListener('click', e => {
      const target = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!target) return;

      if (target.dataset.noteQuickMode) {
        const m = target.dataset.noteQuickMode;
        openPopover = null;
        setTool(m === 'brush' ? prefs.brushMode : (m as NoteTool));
        return;
      }
      if (target.dataset.noteBrushMode) {
        const mode = target.dataset.noteBrushMode as 'pen' | 'pencil' | 'highlighter';
        openPopover = null;
        setTool(mode);
        return;
      }
      if (target.dataset.noteShapeKind) {
        prefs.shapeKind = target.dataset.noteShapeKind as NoteShapeKind;
        saveNoteStylePrefs(prefs);
        openPopover = null;
        setTool('shape');
        return;
      }
      if (target.dataset.noteTool) {
        const t = target.dataset.noteTool;
        if (t === 'brush') {
          const alreadyBrush = currentTool === 'pen' || currentTool === 'pencil' || currentTool === 'highlighter';
          if (alreadyBrush) {
            openPopover = openPopover === 'brush' ? null : 'brush';
            syncToolbarUI();
          } else {
            openPopover = 'brush';
            setTool(prefs.brushMode);
          }
          return;
        }
        if (t === 'shape') {
          if (currentTool === 'shape') {
            openPopover = openPopover === 'shape' ? null : 'shape';
            syncToolbarUI();
          } else {
            openPopover = 'shape';
            setTool('shape');
          }
          return;
        }
        openPopover = null;
        setTool(t as NoteTool);
        return;
      }
      if (target.dataset.noteStrokeSize) {
        applyStrokeSize(Number(target.dataset.noteStrokeSize));
        return;
      }
      if (target.dataset.noteStyle) {
        applyStyleToggle(target.dataset.noteStyle as 'bold' | 'italic' | 'underline');
        return;
      }
      if (target.dataset.noteSize) {
        stepFontSize(Number(target.dataset.noteSize));
        return;
      }
      if (target.dataset.noteColor) {
        applyColor(target.dataset.noteColor, false);
        return;
      }
      if (target.dataset.noteCmd === 'undo') { performUndo(); return; }
      if (target.dataset.noteCmd === 'redo') { performRedo(); return; }
      if (target.dataset.noteCmd === 'cycle-color-mode') {
        colorInputMode = colorInputMode === 'rgb' ? 'hex' : colorInputMode === 'hex' ? 'hsl' : 'rgb';
        syncToolbarUI();
        return;
      }
      if (target.dataset.noteCmd === 'eyedropper') {
        const EyeDropperCtor = (window as unknown as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
        if (EyeDropperCtor) {
          void new EyeDropperCtor().open().then(res => {
            if (res?.sRGBHex && isValidHexColor(res.sRGBHex)) {
              pickerHsv = hexToHsv(res.sRGBHex);
              applyColor(res.sRGBHex, true);
              syncColorPickerUI(res.sRGBHex);
            }
          }).catch(() => { /* cancelled */ });
        }
        return;
      }
      if (target.dataset.noteCmd === 'toggle-color') {
        if (openPopover === 'color') {
          openPopover = null;
        } else {
          const selBox = findSelectedBox();
          const selShape = findSelectedShape();
          const curCol = selBox ? selBox.box.color : selShape ? selShape.shape.color : prefs.color;
          pickerHsv = hexToHsv(curCol);
          openPopover = 'color';
        }
        syncToolbarUI();
        return;
      }
      if (target.dataset.noteCmd === 'toggle-quick') {
        openPopover = openPopover === 'quick' ? null : 'quick';
        syncToolbarUI();
        return;
      }
      if (target.dataset.noteCmd === 'toggle-collapse') { toggleToolbarCollapsed(); return; }
      if (target.dataset.noteCmd === 'clear') {
        pushUndo();
        for (const [sk, d] of stateByScope) {
          if (d.overlay.textboxes.length || d.overlay.strokes.length || d.overlay.shapes?.length) {
            d.overlay.textboxes = [];
            d.overlay.strokes = [];
            d.overlay.shapes = [];
            overlayByScope.get(sk)?.querySelectorAll('.note-textbox').forEach(el => el.remove());
            renderSvg(sk);
            flushSave(sk, true);
          }
        }
        clearSelection();
        syncToolbarUI();
        return;
      }
      if (target.dataset.noteCmd === 'done') {
        options.onCloseMode();
      }
    });

    // Drag floating toolbar & persist latest position
    const grip = bar.querySelector<HTMLElement>('.note-toolbar-grip')!;
    grip.addEventListener('pointerdown', e => {
      e.preventDefault();
      const rect = bar.getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const offsetY = e.clientY - rect.top;
      bar.style.left = `${rect.left}px`;
      bar.style.top = `${rect.top}px`;
      bar.style.bottom = 'auto';
      bar.style.transform = 'none';
      grip.setPointerCapture(e.pointerId);

      const onMove = (ev: PointerEvent) => {
        const nextLeft = Math.max(8, Math.min(window.innerWidth - rect.width - 8, ev.clientX - offsetX));
        const nextTop = Math.max(8, Math.min(window.innerHeight - rect.height - 8, ev.clientY - offsetY));
        bar.style.left = `${nextLeft}px`;
        bar.style.top = `${nextTop}px`;
        // Re-evaluate popover flip live while dragging
        if (openPopover) syncToolbarUI();
      };
      const onUp = () => {
        grip.removeEventListener('pointermove', onMove);
        grip.removeEventListener('pointerup', onUp);
        grip.removeEventListener('pointercancel', onUp);
        const finalRect = bar.getBoundingClientRect();
        saveToolbarPos({ x: finalRect.left, y: finalRect.top });
      };
      grip.addEventListener('pointermove', onMove);
      grip.addEventListener('pointerup', onUp);
      grip.addEventListener('pointercancel', onUp);
    });

    document.body.appendChild(bar);
    toolbarEl = bar;
    syncToolbarUI();

    // Restore last saved toolbar position (clamped to current viewport)
    const savedPos = loadToolbarPos();
    if (savedPos) {
      const rect = bar.getBoundingClientRect();
      const left = Math.max(8, Math.min(window.innerWidth - rect.width - 8, savedPos.x));
      const top = Math.max(8, Math.min(window.innerHeight - rect.height - 8, savedPos.y));
      bar.style.left = `${left}px`;
      bar.style.top = `${top}px`;
      bar.style.bottom = 'auto';
      bar.style.transform = 'none';
    }

    const onWindowResize = () => clampToolbarToViewport();
    window.addEventListener('resize', onWindowResize);
    cleanups.push(() => {
      window.removeEventListener('resize', onWindowResize);
      bar.remove();
      toolbarEl = null;
    });
  }

  return {
    destroy() {
      for (const timer of saveTimers.values()) window.clearTimeout(timer);
      saveTimers.clear();
      for (const fn of cleanups) fn();
      cleanups.length = 0;
    },
    isEditingText() {
      const el = document.activeElement as HTMLElement | null;
      return !!el?.classList.contains('note-tb-content');
    },
  };
}
