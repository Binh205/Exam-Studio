import type { CodeSlot, ImageSlot, Question, QuestionGroup, QuestionImage } from './types';
import { getCachedMediaUrl, isMediaUri } from './media.ts';

export const codeSlots = ['code1', 'code2'] as const;
export const imageSlots = ['image1', 'image2'] as const;
export type Attachment = CodeSlot | ImageSlot;

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function questionCode(question: Question): Question['codeBlocks'] & object {
  return question.codeBlocks ?? (question.code ? { code1: question.code } : {});
}

export function questionImages(question: Question): Partial<Record<ImageSlot, QuestionImage>> {
  return question.images ?? (question.image ? { image1: { src: question.image, caption: question.imageCaption } } : {});
}

// Delimiters are interpreted only in prose fields. Code and image sources are opaque.
export function contentParts(text: string) {
  const markers = /\\(\[\[(?:code|image)[12]\]\])|\[\[((?:code|image)[12])\]\]|\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g;
  return [...text.matchAll(markers)];
}

export function usedAttachments(question: Question): Set<Attachment> {
  const used = new Set<Attachment>();
  if (!question.contentVersion) return used;
  for (const field of proseFields(question)) {
    for (const match of contentParts(field)) if (match[2]) used.add(match[2] as Attachment);
  }
  return used;
}

export function proseFields(question: Question): string[] {
  return [question.question, ...question.options, question.explanation];
}

const mathSymbols: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ',
  mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', phi: 'φ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ',
  Pi: 'Π', Sigma: 'Σ', Omega: 'Ω', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', times: '×', cdot: '·', div: '÷', pm: '±', infty: '∞', sum: '∑', prod: '∏',
  int: '∫', in: '∈', notin: '∉', subset: '⊂', cup: '∪', cap: '∩', to: '→', rightarrow: '→',
};
const mathFunctions = new Set(['sin', 'cos', 'tan', 'ln', 'log', 'exp', 'min', 'max', 'lim']);

export function mathMarkup(source: string, display: boolean): string {
  if (!source.trim() || source.length > 2000) throw new Error('Công thức cần có nội dung và dài tối đa 2.000 ký tự.');
  const tokens = source.match(/\\[A-Za-z]+|\\.|[^\s]/gu) ?? [];
  let index = 0;
  function atom(depth: number): string {
    if (depth > 30) throw new Error('Công thức có quá nhiều nhóm lồng nhau.');
    const token = tokens[index++];
    if (!token || ['}', '^', '_'].includes(token)) throw new Error('Thiếu thành phần trong công thức.');
    if (token === '{') return `<mrow>${group(depth + 1, true)}</mrow>`;
    if (token === '\\frac') return `<mfrac>${atom(depth + 1)}${atom(depth + 1)}</mfrac>`;
    if (token === '\\sqrt') return `<msqrt>${atom(depth + 1)}</msqrt>`;
    if (token === '\\\\') throw new Error('Hãy nhập một công thức cho mỗi khối.');
    if (['\\{', '\\}', '\\_', '\\%', '\\#', '\\$'].includes(token)) return `<mo>${escapeHtml(token.slice(1))}</mo>`;
    if (token.startsWith('\\')) {
      const command = token.slice(1);
      if (Object.hasOwn(mathSymbols, command)) return `<mo>${mathSymbols[command]}</mo>`;
      if (mathFunctions.has(command)) return `<mi mathvariant="normal">${command}</mi>`;
      throw new Error(`Lệnh toán học ${token} chưa được hỗ trợ.`);
    }
    if (/\d/.test(token)) {
      let number = token;
      while (index < tokens.length && /\d/.test(tokens[index]) && tokens[index].length === 1) number += tokens[index++];
      return `<mn>${number}</mn>`;
    }
    if (/\p{L}/u.test(token)) return `<mi>${escapeHtml(token)}</mi>`;
    return `<mo>${escapeHtml(token)}</mo>`;
  }
  function group(depth: number, enclosed: boolean): string {
    let result = '';
    while (index < tokens.length && tokens[index] !== '}') {
      const base = atom(depth);
      let sup: string | undefined;
      let sub: string | undefined;
      while (tokens[index] === '^' || tokens[index] === '_') {
        const isSup = tokens[index++] === '^';
        if (isSup ? sup : sub) throw new Error('Dùng ngoặc nhọn để nhóm nhiều ký tự ở chỉ số hoặc số mũ.');
        if (isSup) sup = atom(depth + 1);
        else sub = atom(depth + 1);
      }
      if (sup && sub) result += `<msubsup>${base}${sub}${sup}</msubsup>`;
      else if (sup) result += `<msup>${base}${sup}</msup>`;
      else if (sub) result += `<msub>${base}${sub}</msub>`;
      else result += base;
    }
    if (enclosed && tokens[index++] !== '}') throw new Error('Còn thiếu dấu } trong công thức.');
    return result;
  }
  const body = group(0, false);
  if (index !== tokens.length) throw new Error('Dư dấu } trong công thức.');
  return `<math display="${display ? 'block' : 'inline'}"><mrow>${body}</mrow></math>`;
}

export function renderProse(text: string, attachment: (slot: Attachment) => string | undefined): string {
  let html = '';
  let position = 0;
  for (const match of contentParts(text)) {
    html += escapeHtml(text.slice(position, match.index));
    if (match[1]) html += escapeHtml(match[1]);
    else if (match[2]) html += attachment(match[2] as Attachment) ?? escapeHtml(match[0]);
    else {
      try { html += mathMarkup(match[3] ?? match[4], match[4] !== undefined); }
      catch { html += escapeHtml(match[0]); }
    }
    position = match.index + match[0].length;
  }
  return html + escapeHtml(text.slice(position));
}

export function safeImageSource(source: string): boolean {
  return !source || /^data:image\/(png|jpe?g|webp|gif);base64,[a-z\d+/=\s]+$/i.test(source) || /^https?:\/\//i.test(source) || isMediaUri(source);
}

const allowedRichTags = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'span',
  'sub', 'sup', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'img',
]);

const safeColorValue = /^(#[0-9a-f]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0|1|0?\.\d+)\s*\)|transparent)$/i;
const safeFontSizeValue = /^(\d{1,2}(?:\.\d+)?)(px|pt|em|rem|%)$/i;
const safeFontFamilyValue = /^[a-zA-Z0-9\s,'"-]{1,120}$/;

function sanitizeStyle(rawStyle: string): string {
  const parts: string[] = [];
  for (const decl of rawStyle.split(';')) {
    const colon = decl.indexOf(':');
    if (colon < 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const value = decl.slice(colon + 1).trim();
    if (!value || /url\s*\(|expression\s*\(|javascript:/i.test(value)) continue;
    if ((prop === 'color' || prop === 'background-color') && safeColorValue.test(value)) {
      parts.push(`${prop}:${value}`);
    } else if (prop === 'font-size' && safeFontSizeValue.test(value)) {
      const size = parseFloat(value);
      if (size >= 8 && size <= 72) parts.push(`font-size:${value}`);
    } else if (prop === 'font-family' && safeFontFamilyValue.test(value)) {
      parts.push(`font-family:${value}`);
    }
  }
  return parts.join(';');
}

function renderInlineMathInText(text: string): string {
  const mathRegex = /\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g;
  let html = '';
  let position = 0;
  for (const match of text.matchAll(mathRegex)) {
    html += escapeHtml(text.slice(position, match.index));
    try { html += mathMarkup(match[1] ?? match[2], match[2] !== undefined); }
    catch { html += escapeHtml(match[0]); }
    position = match.index + match[0].length;
  }
  return html + escapeHtml(text.slice(position));
}

export interface RichRenderOptions {
  highlightCode?: (code: string) => string;
  controls?: boolean;
  copyButtonHtml?: string;
}

export function trimTrailingNewline(code: string): string {
  return code.replace(/\r\n?/g, '\n').replace(/\n$/, '');
}

export function codeGutterHtml(code: string): string {
  const count = trimTrailingNewline(code).split('\n').length;
  let html = '<span class="code-gutter" aria-hidden="true">';
  for (let i = 1; i <= count; i++) html += `<span>${i}</span>`;
  return `${html}</span>`;
}

export function renderRichHtml(html: string, options: RichRenderOptions = {}): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return escapeHtml(plainTextFromHtml(html));
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');

  function serialize(node: Node, insideCode: boolean): string {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? '';
      return insideCode ? escapeHtml(text) : renderInlineMathInText(text);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed') return '';

    if (tag === 'pre') {
      const codeText = trimTrailingNewline(el.textContent ?? '');
      const highlighted = options.highlightCode ? options.highlightCode(codeText) : escapeHtml(codeText);
      const gutter = codeGutterHtml(codeText);
      if (options.controls) {
        const copyBtn = options.copyButtonHtml ?? '';
        return `<span class="code-block"><span class="code-header"><span>Code</span>${copyBtn}</span><span class="code-body">${gutter}<code class="code-source">${highlighted}</code></span></span>`;
      }
      return `<pre class="rich-code-block"><span class="code-body">${gutter}<code class="code-source">${highlighted}</code></span></pre>`;
    }

    if (tag === 'img') {
      const src = (el.getAttribute('src') ?? '').trim();
      if (!src || !safeImageSource(src)) return '';
      const alt = el.getAttribute('alt') ?? '';
      const mediaAttr = isMediaUri(src) ? ` data-media-src="${escapeHtml(src)}"` : '';
      const displaySrc = isMediaUri(src) ? (getCachedMediaUrl(src) ?? '') : src;
      const imgTag = `<img src="${escapeHtml(displaySrc)}"${mediaAttr} alt="${escapeHtml(alt || 'Ảnh minh họa câu hỏi')}" loading="lazy" referrerpolicy="no-referrer">`;
      if (options.controls) {
        return `<span class="embedded-image"><button type="button" class="image-button" data-action="image" data-src="${escapeHtml(src)}" data-caption="${escapeHtml(alt)}" aria-label="Phóng to ảnh câu hỏi">${imgTag}</button>${alt ? `<span class="image-caption">${escapeHtml(alt)}</span>` : ''}</span>`;
      }
      return `<span class="embedded-image">${imgTag}${alt ? `<span class="image-caption">${escapeHtml(alt)}</span>` : ''}</span>`;
    }

    const inner = [...el.childNodes].map(child => serialize(child, insideCode || tag === 'code')).join('');
    if (!allowedRichTags.has(tag)) return inner;
    if (tag === 'br') return '<br>';

    const attrs: string[] = [];
    if (tag === 'span' || tag === 'mark') {
      const style = sanitizeStyle(el.getAttribute('style') ?? '');
      if (style) attrs.push(`style="${escapeHtml(style)}"`);
    }
    const attrStr = attrs.length ? ` ${attrs.join(' ')}` : '';
    return `<${tag}${attrStr}>${inner}</${tag}>`;
  }

  return [...doc.body.childNodes].map(node => serialize(node, false)).join('');
}

export function plainTextFromHtml(html: string): string {
  if (!html) return '';
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  }
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

export function isRichHtmlEmpty(html: string): boolean {
  if (!html) return true;
  if (/<img\b/i.test(html)) return false;
  return !plainTextFromHtml(html);
}

function plainTextToParagraphs(text: string): string {
  if (!text) return '';
  return text.split(/\r?\n/).map(line => `<p>${line ? escapeHtml(line) : '<br>'}</p>`).join('');
}

function legacyAttachmentHtml(question: Question, slot: Attachment): string {
  if (slot === 'code1' || slot === 'code2') {
    const code = questionCode(question)[slot];
    return code ? `<pre><code>${escapeHtml(code)}</code></pre>` : '';
  }
  const img = questionImages(question)[slot];
  return img?.src ? `<p><img src="${escapeHtml(img.src)}" alt="${escapeHtml(img.caption || '')}"></p>` : '';
}

function legacyFieldToHtml(question: Question, text: string, used: Set<Attachment>): string {
  if (!text) return '';
  if (question.contentVersion === 2) return text;
  if (!question.contentVersion) return plainTextToParagraphs(text);
  const markers = /\\(\[\[(?:code|image)[12]\]\])|\[\[((?:code|image)[12])\]\]/g;
  let result = '';
  let pos = 0;
  for (const match of text.matchAll(markers)) {
    const chunk = text.slice(pos, match.index);
    if (chunk) result += plainTextToParagraphs(chunk);
    if (match[1]) {
      result += `<p>${escapeHtml(match[1])}</p>`;
    } else if (match[2]) {
      const slot = match[2] as Attachment;
      used.add(slot);
      result += legacyAttachmentHtml(question, slot);
    }
    pos = match.index + match[0].length;
  }
  const tail = text.slice(pos);
  if (tail) result += plainTextToParagraphs(tail);
  return result;
}

export function legacyQuestionToEditorFields(question: Question): { question: string; options: string[]; explanation: string } {
  if (question.contentVersion === 2) {
    return { question: question.question, options: [...question.options], explanation: question.explanation };
  }
  const used = new Set<Attachment>();
  let qHtml = legacyFieldToHtml(question, question.question, used);
  const options = question.options.map(opt => legacyFieldToHtml(question, opt, used));
  const explanation = legacyFieldToHtml(question, question.explanation, used);
  for (const slot of [...codeSlots, ...imageSlots]) {
    if (!used.has(slot)) qHtml += legacyAttachmentHtml(question, slot);
  }
  return { question: qHtml, options, explanation };
}

export function legacyGroupToPassageHtml(group: QuestionGroup): string {
  if (group.contentVersion === 2) return group.passage;
  let html = plainTextToParagraphs(group.passage ?? '');
  if (group.code) html += `<pre><code>${escapeHtml(group.code)}</code></pre>`;
  if (group.image) html += `<p><img src="${escapeHtml(group.image)}" alt="${escapeHtml(group.imageCaption || '')}"></p>`;
  return html;
}
