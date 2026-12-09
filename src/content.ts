import type { CodeSlot, ImageSlot, Question, QuestionImage } from './types';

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
