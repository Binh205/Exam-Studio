import jsep from 'jsep';
import type { AppData, Attempt, Difficulty, ExamSettings, Question, QuestionGroup, Rule } from './types';
import { validExamPreset } from './presets.ts';
import { codeSlots, contentParts, imageSlots, isRichHtmlEmpty, mathMarkup, proseFields, questionCode, questionImages } from './content.ts';
import { validateCustomFont } from './fonts.ts';
import { isMediaUri } from './media.ts';
import { questionContentFingerprint } from './duplicates.ts';

type Value = number | string | boolean | null | Value[];
type Scope = Record<string, Value>;
const mathFunctions = ['abs', 'ceil', 'floor', 'round', 'sqrt', 'cbrt', 'pow', 'min', 'max', 'log', 'log2', 'log10', 'exp', 'sin', 'cos', 'tan', 'trunc', 'sign'];
const binary: Record<string, (a: any, b: any) => Value> = {
  '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b,
  '/': (a, b) => a / b, '%': (a, b) => a % b, '**': (a, b) => a ** b,
  '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b, '==': (a, b) => a == b, '!=': (a, b) => a != b,
  '===': (a, b) => a === b, '!==': (a, b) => a !== b,
  '&': (a, b) => a & b, '|': (a, b) => a | b, '^': (a, b) => a ^ b,
  '<<': (a, b) => a << b, '>>': (a, b) => a >> b, '>>>': (a, b) => a >>> b,
};

// Only explicitly supported AST nodes and calls can run. Imported content never becomes JavaScript.
export function expression(source: string, scope: Scope, random = Math.random): Value {
  if (source.length > 2000) throw new Error('Biểu thức vượt quá 2.000 ký tự.');
  const root = jsep(source);
  let steps = 0;
  function visit(node: any, depth = 0): Value {
    if (++steps > 500 || depth > 40) throw new Error('Biểu thức quá phức tạp.');
    const next = (child: any) => visit(child, depth + 1);
    switch (node.type) {
      case 'Literal': return node.value;
      case 'Identifier':
        if (Object.hasOwn(scope, node.name)) return scope[node.name];
        throw new Error(`Biến chưa được khai báo: ${node.name}`);
      case 'ArrayExpression': return node.elements.map(next);
      case 'UnaryExpression': {
        const value = next(node.argument);
        if (node.operator === '-') return -Number(value);
        if (node.operator === '+') return Number(value);
        if (node.operator === '!') return !value;
        if (node.operator === '~') return ~Number(value);
        break;
      }
      case 'BinaryExpression': {
        const left = next(node.left);
        if (node.operator === '&&') return left ? next(node.right) : left;
        if (node.operator === '||') return left || next(node.right);
        if (node.operator === '??') return left ?? next(node.right);
        if (!Object.hasOwn(binary, node.operator)) break;
        return binary[node.operator](left, next(node.right));
      }
      case 'ConditionalExpression': return next(node.test) ? next(node.consequent) : next(node.alternate);
      case 'MemberExpression': {
        if (node.object.type === 'Identifier' && node.object.name === 'Math' && !node.computed) {
          if (node.property.name === 'PI') return Math.PI;
          if (node.property.name === 'E') return Math.E;
        }
        const object = next(node.object);
        const property = node.computed ? next(node.property) : node.property.name;
        if ((typeof object === 'string' || Array.isArray(object)) && property === 'length') return object.length;
        if ((Array.isArray(object) || typeof object === 'string') && Number.isInteger(property) && Number(property) >= 0 && Number(property) < object.length) return object[Number(property)];
        throw new Error('Thuộc tính này chưa được hỗ trợ.');
      }
      case 'CallExpression': {
        const args = node.arguments.map(next);
        const call = node.callee;
        if (call.type === 'Identifier') {
          if (call.name === 'randInt') {
            const [min, max] = args;
            if (args.length !== 2 || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max || max - min > 1e12) throw new Error('randInt cần hai số nguyên min ≤ max.');
            return Math.floor(random() * (max - min + 1)) + min;
          }
          if (call.name === 'randChoice') {
            if (args.length !== 1 || !Array.isArray(args[0]) || !args[0].length) throw new Error('randChoice cần một mảng có phần tử.');
            return args[0][Math.floor(random() * args[0].length)];
          }
          if (call.name === 'Number' && args.length === 1) return Number(args[0]);
          if (call.name === 'String' && args.length === 1) return String(args[0]);
        }
        if (call.type === 'MemberExpression' && !call.computed) {
          const method = call.property.name;
          if (call.object.type === 'Identifier' && call.object.name === 'Math' && mathFunctions.includes(method)) {
            return (Math as any)[method](...args);
          }
          const value = next(call.object);
          if (typeof value === 'number' && method === 'toFixed' && args.length <= 1 && Number(args[0] ?? 0) >= 0 && Number(args[0] ?? 0) <= 20) return value.toFixed(Number(args[0] ?? 0));
          if (typeof value === 'number' && method === 'toString' && args.length <= 1 && Number(args[0] ?? 10) >= 2 && Number(args[0] ?? 10) <= 36) return value.toString(Number(args[0] ?? 10));
        }
        throw new Error('Hàm này chưa được hỗ trợ.');
      }
    }
    throw new Error(`Cú pháp chưa được hỗ trợ: ${node.type}`);
  }
  const value = visit(root);
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Kết quả biểu thức phải là số hữu hạn.');
  return value;
}

export function instantiate(question: Question, random = Math.random): Question {
  if (!question.dynamic?.vars.length) return structuredClone(question);
  const scope: Scope = Object.create(null);
  for (const line of question.dynamic.vars) {
    if (!line.trim() || line.trim().startsWith('//')) continue;
    const match = /^\s*([A-Za-z_$][\w$]*)\s*=\s*(.+)$/.exec(line);
    if (!match || ['Math', 'Number', 'String', 'randInt', 'randChoice', '__proto__', 'constructor', 'prototype'].includes(match[1])) throw new Error(`Khai báo biến không hợp lệ: ${line}`);
    scope[match[1]] = expression(match[2], scope, random);
  }
  const interpolate = (text: string, field: string) => {
    try { return text.replace(/\{\{([^}]+)\}\}/g, (_, expr) => String(expression(expr.trim(), scope, random))); }
    catch (error) { throw new Error(`${field} · ${(error as Error).message}`); }
  };
  const generated = {
    ...structuredClone(question),
    question: interpolate(question.question, 'Thân câu'), code: interpolate(question.code, 'Code 1'),
    options: question.options.map((option, index) => interpolate(option, `Đáp án ${String.fromCharCode(65 + index)}`)),
    explanation: interpolate(question.explanation, 'Giải thích'),
    imageCaption: interpolate(question.imageCaption, 'Chú thích ảnh 1'), generatedVars: scope,
  };
  for (const slot of codeSlots) {
    const code = generated.codeBlocks?.[slot];
    if (generated.codeBlocks && code !== undefined) generated.codeBlocks[slot] = interpolate(code, slot);
  }
  for (const slot of imageSlots) {
    const image = generated.images?.[slot];
    if (image) image.caption = interpolate(image.caption, `Chú thích ${slot}`);
  }
  if (!generated.question.trim() || generated.options.some(option => !option.trim())) throw new Error('Câu động sinh ra nội dung trống. Hãy kiểm tra công thức và miền số liệu.');
  const seen = new Map<string, string>();
  for (const [index, option] of generated.options.entries()) {
    const label = String.fromCharCode(65 + index);
    const previous = seen.get(option.trim());
    if (previous) throw new Error(`Câu động sinh ra các đáp án trùng nhau (${previous} và ${label}). Hãy kiểm tra công thức và miền số liệu.`);
    seen.set(option.trim(), label);
  }
  if (generated.contentVersion === 1) validateQuestionContent(generated);
  return generated;
}

export function safeImage(source: string): boolean {
  return !source || /^data:image\/(png|jpe?g|webp|gif);base64,[a-z\d+/=\s]+$/i.test(source) || /^https?:\/\//i.test(source) || isMediaUri(source);
}

function validateQuestionContent(question: Question) {
  const fields = [
    ['Thân câu', question.question],
    ...question.options.map((option, index) => [`Đáp án ${String.fromCharCode(65 + index)}`, option]),
    ['Giải thích', question.explanation],
  ];
  const assets = { ...questionCode(question), ...questionImages(question) };
  for (const [field, value] of fields) {
    for (const match of contentParts(value)) {
      const slot = match[2] as keyof typeof assets | undefined;
      if (slot && !assets[slot]) throw new Error(`${field} · Thiếu nội dung cho [[${slot}]].`);
      if (match[3] !== undefined || match[4] !== undefined) {
        try { mathMarkup(match[3] ?? match[4], match[4] !== undefined); }
        catch (error) { throw new Error(`${field} · ${(error as Error).message}`); }
      }
    }
  }
}

export class QuestionImportError extends Error {
  constructor(readonly index: number, readonly source: unknown, readonly reason: string) {
    super(`Câu ${index + 1}: ${reason}`);
  }
}

function normalizeRawChoiceItem(value: unknown, index: number): unknown {
  if (!value || typeof value !== 'object') return value;
  const item = value as Record<string, unknown>;
  const fail = (message: string): never => { throw new QuestionImportError(index, value, message); };
  if (item.type !== undefined && item.type !== 'single_choice') fail('Chỉ hỗ trợ câu hỏi có một đáp án đúng hoặc nhóm câu hỏi (type: "group").');
  const topic = item.topic ?? (Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === 'string').join(' · ') : undefined);
  if (!Array.isArray(item.options) || !item.options.some(option => typeof option === 'object')) return { ...item, topic };
  const labels = new Map<string, number>();
  const options = item.options.map((option, position) => {
    if (!option || typeof option.label !== 'string' || typeof option.text !== 'string') fail('Mỗi lựa chọn cần có label và text.');
    const label = option.label.trim().toUpperCase();
    if (!label || labels.has(label)) fail('Nhãn đáp án bị trùng hoặc rỗng.');
    labels.set(label, position);
    return option.text;
  });
  const answer = typeof item.correct_answer === 'string'
    ? labels.get(item.correct_answer.trim().toUpperCase())
    : item.answer;
  if (answer === undefined) fail('correct_answer phải khớp với một nhãn đáp án.');
  return { ...item, topic, options, answer };
}

function isNestedGroupEntry(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return item.type === 'group' || (typeof item.passage === 'string' && Array.isArray(item.questions));
}

function flattenImportItems(items: unknown[], freshIds: boolean): { flat: unknown[]; sources: unknown[] } {
  const flat: unknown[] = [];
  const sources: unknown[] = [];
  const remappedGroupIds = new Map<string, string>();
  const remapGroupId = (rawId: string): string => {
    if (!freshIds) return rawId;
    let mapped = remappedGroupIds.get(rawId);
    if (!mapped) {
      mapped = crypto.randomUUID();
      remappedGroupIds.set(rawId, mapped);
    }
    return mapped;
  };

  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (isNestedGroupEntry(raw)) {
      const fail = (message: string): never => { throw new QuestionImportError(flat.length, raw, message); };
      if (typeof raw.passage !== 'string' || !raw.passage.trim()) return fail('Nhóm câu hỏi thiếu nội dung mô tả đề lớn (passage).');
      if (!Array.isArray(raw.questions) || !raw.questions.length) return fail('Nhóm câu hỏi cần có ít nhất một câu hỏi con trong mảng questions.');
      const passage = raw.passage;
      const subQuestions = raw.questions;
      const baseGroupId = raw.id === undefined ? crypto.randomUUID() : String(raw.id).trim();
      if (!baseGroupId) return fail('ID của nhóm câu hỏi không được để trống.');
      const groupId = freshIds ? crypto.randomUUID() : baseGroupId;
      const groupTopic = raw.topic ?? (Array.isArray(raw.tags) ? raw.tags.filter(tag => typeof tag === 'string').join(' · ') : undefined);
      const groupContentVersion = raw.groupContentVersion === 2 || raw.contentVersion === 2 ? 2
        : raw.groupContentVersion === 1 || raw.contentVersion === 1 ? 1 : undefined;
      const groupBase: Omit<QuestionGroup, 'order'> = {
        id: groupId,
        passage,
        ...(typeof raw.title === 'string' && raw.title.trim() ? { title: raw.title.trim() } : {}),
        ...(groupContentVersion ? { contentVersion: groupContentVersion } : {}),
        ...(typeof raw.code === 'string' && raw.code ? { code: raw.code } : {}),
        ...(typeof raw.image === 'string' && raw.image ? { image: raw.image } : {}),
        ...(typeof raw.imageCaption === 'string' && raw.imageCaption ? { imageCaption: raw.imageCaption } : {}),
        ...(typeof raw.shuffleSubQuestions === 'boolean' ? { shuffleSubQuestions: raw.shuffleSubQuestions } : {}),
      };
      subQuestions.forEach((subRaw, subIdx) => {
        const normalizedSub = normalizeRawChoiceItem(subRaw, flat.length);
        if (!normalizedSub || typeof normalizedSub !== 'object') {
          flat.push(normalizedSub);
          sources.push(subRaw);
          return;
        }
        const subObj = normalizedSub as Record<string, unknown>;
        const preparedSub: Record<string, unknown> = {
          ...subObj,
          ...(freshIds ? { id: crypto.randomUUID() } : {}),
          topic: subObj.topic ?? groupTopic,
          difficulty: subObj.difficulty ?? raw.difficulty,
          ...(subObj.contentVersion === undefined && raw.contentVersion !== undefined ? { contentVersion: raw.contentVersion } : {}),
          group: { ...groupBase, order: subIdx },
        };
        flat.push(preparedSub);
        sources.push(subRaw);
      });
      continue;
    }

    const normalized = normalizeRawChoiceItem(raw, flat.length);
    if (normalized && typeof normalized === 'object') {
      const obj = { ...(normalized as Record<string, unknown>) };
      if (freshIds) obj.id = crypto.randomUUID();
      if (obj.group && typeof obj.group === 'object' && !Array.isArray(obj.group)) {
        const g = obj.group as Record<string, unknown>;
        if (typeof g.id === 'string' && g.id.trim()) {
          obj.group = { ...g, id: remapGroupId(g.id.trim()) };
        }
      }
      flat.push(obj);
    } else {
      flat.push(normalized);
    }
    sources.push(raw);
  }
  return { flat, sources };
}

export function normalizeQuestionImport(input: unknown, freshIds = false): Question[] {
  if (Array.isArray(input)) {
    const { flat, sources } = flattenImportItems(input, freshIds);
    return normalizeQuestions(flat, sources);
  }
  const document = input as { questions?: unknown[] } | null;
  if (!Array.isArray(document?.questions)) {
    throw new Error('JSON cần là mảng câu hỏi hoặc đối tượng có mảng questions.');
  }
  const { flat, sources } = flattenImportItems(document.questions, freshIds);
  return normalizeQuestions(flat, sources);
}

export function normalizeQuestions(input: unknown, sources?: unknown[], inferContentVersion = true): Question[] {
  if (!Array.isArray(input) || !input.length) throw new Error('JSON phải là mảng chứa ít nhất một câu hỏi.');
  if (input.length > 10000) throw new Error('Mỗi lần nạp tối đa 10.000 câu hỏi.');
  const ids = new Set<string>();
  return input.map((item: any, index) => {
    const fail = (text: string): never => { throw new QuestionImportError(index, sources?.[index] ?? item, text); };
    if (!item || typeof item !== 'object') fail('Cần một đối tượng câu hỏi.');
    if (typeof item.question !== 'string' || !item.question.trim()) fail('Thiếu nội dung question.');
    if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 12 || item.options.some((o: unknown) => typeof o !== 'string' || !o.trim())) fail('options cần 2–12 đáp án có nội dung.');
    if (!Number.isInteger(item.answer) || item.answer < 0 || item.answer >= item.options.length) fail('answer phải là chỉ số đáp án, bắt đầu từ 0.');
    const id = item.id === undefined ? crypto.randomUUID() : String(item.id);
    if (!id.trim() || ids.has(id)) fail('ID bị trùng hoặc rỗng.');
    ids.add(id);
    if (item.difficulty !== undefined && !['easy', 'medium', 'hard'].includes(String(item.difficulty).toLowerCase())) fail('difficulty cần là easy, medium hoặc hard.');
    const text = (key: string, fallback = '') => item[key] === undefined ? fallback : String(item[key]);
    const q: Question = {
      id, question: item.question, options: item.options.slice(), answer: item.answer,
      topic: text('topic', 'Chủ đề chung').trim() || 'Chủ đề chung',
      difficulty: item.difficulty ? String(item.difficulty).toLowerCase() as Question['difficulty'] : 'medium',
      code: text('code'), image: text('image'), imageCaption: text('imageCaption'),
      explanation: text('explanation', 'Chưa có giải thích trong tài liệu.'),
    };
    if (!safeImage(q.image)) fail('Ảnh cần là URL http/https hoặc Data URI PNG, JPEG, WebP, GIF.');
    if (item.contentVersion !== undefined && item.contentVersion !== 1 && item.contentVersion !== 2) fail('Phiên bản định dạng câu hỏi không được hỗ trợ.');
    if (item.contentVersion === 2) {
      if (isRichHtmlEmpty(q.question)) fail('Nội dung câu hỏi không được để trống.');
      if (q.options.some(opt => isRichHtmlEmpty(opt))) fail('Tất cả đáp án cần có nội dung.');
    }
    if (item.codeBlocks !== undefined) {
      if (!item.codeBlocks || typeof item.codeBlocks !== 'object' || Array.isArray(item.codeBlocks)) fail('codeBlocks phải chứa code1 hoặc code2.');
      q.codeBlocks = {};
      for (const [slot, code] of Object.entries(item.codeBlocks)) {
        if ((slot !== 'code1' && slot !== 'code2') || typeof code !== 'string' || !code.trim()) return fail('Code phải là văn bản có nội dung tại code1 hoặc code2.');
        q.codeBlocks[slot] = code;
      }
    }
    if (item.images !== undefined) {
      if (!item.images || typeof item.images !== 'object' || Array.isArray(item.images)) fail('images phải chứa image1 hoặc image2.');
      q.images = {};
      for (const [slot, value] of Object.entries(item.images)) {
        const image = value as { src?: unknown; caption?: unknown } | null;
        if ((slot !== 'image1' && slot !== 'image2') || typeof image?.src !== 'string' || !image.src || !safeImage(image.src) ||
          (image.caption !== undefined && typeof image.caption !== 'string')) return fail('Ảnh tại image1 hoặc image2 cần có src là URL http/https hoặc Data URI hợp lệ và caption dạng văn bản.');
        q.images[slot] = { src: image.src, caption: image.caption ?? '' };
      }
    }
    if (item.contentVersion === 2) q.contentVersion = 2;
    else if (item.contentVersion === 1 || q.codeBlocks || q.images ||
      (inferContentVersion && proseFields(q).some(field => contentParts(field).length))) q.contentVersion = 1;
    if (item.dynamic !== undefined) {
      if (!item.dynamic || !Array.isArray(item.dynamic.vars) || item.dynamic.vars.length > 50 || item.dynamic.vars.some((v: unknown) => typeof v !== 'string')) fail('dynamic.vars cần là mảng tối đa 50 chuỗi khai báo biến.');
      q.dynamic = { vars: item.dynamic.vars.slice() };
      try { instantiate(q, () => 0.5); } catch (error) { fail(`Câu động — ${(error as Error).message}`); }
    }
    if (item.group !== undefined) {
      if (!item.group || typeof item.group !== 'object' || Array.isArray(item.group)) return fail('Thông tin nhóm câu hỏi (group) không hợp lệ.');
      const g = item.group as Record<string, unknown>;
      if (typeof g.id !== 'string' || !g.id.trim()) return fail('group.id phải là chuỗi không rỗng.');
      if (typeof g.passage !== 'string' || !g.passage.trim()) return fail('group.passage không được để trống.');
      const groupId = g.id.trim();
      const groupPassage = g.passage;
      if (g.contentVersion !== undefined && g.contentVersion !== 1 && g.contentVersion !== 2) return fail('group.contentVersion không được hỗ trợ.');
      if (g.contentVersion === 2 && isRichHtmlEmpty(groupPassage)) return fail('Nội dung mô tả đề lớn (group.passage) không được để trống.');
      if (g.title !== undefined && typeof g.title !== 'string') return fail('group.title phải là chuỗi.');
      if (g.code !== undefined && typeof g.code !== 'string') return fail('group.code phải là chuỗi.');
      if (g.image !== undefined && (typeof g.image !== 'string' || !safeImage(g.image))) return fail('group.image cần là URL http/https hoặc Data URI hợp lệ.');
      if (g.imageCaption !== undefined && typeof g.imageCaption !== 'string') return fail('group.imageCaption phải là chuỗi.');
      if (g.order !== undefined && (!Number.isInteger(g.order) || (g.order as number) < 0)) return fail('group.order phải là số nguyên không âm.');
      if (g.shuffleSubQuestions !== undefined && typeof g.shuffleSubQuestions !== 'boolean') return fail('group.shuffleSubQuestions phải là boolean.');
      q.group = {
        id: groupId,
        passage: groupPassage,
        ...(typeof g.title === 'string' && g.title.trim() ? { title: g.title.trim() } : {}),
        ...(g.contentVersion === 1 || g.contentVersion === 2 ? { contentVersion: g.contentVersion } : {}),
        ...(typeof g.code === 'string' && g.code ? { code: g.code } : {}),
        ...(typeof g.image === 'string' && g.image ? { image: g.image } : {}),
        ...(typeof g.imageCaption === 'string' && g.imageCaption ? { imageCaption: g.imageCaption } : {}),
        ...(typeof g.order === 'number' ? { order: g.order } : {}),
        ...(typeof g.shuffleSubQuestions === 'boolean' ? { shuffleSubQuestions: g.shuffleSubQuestions } : {}),
      };
    }
    if (q.contentVersion === 1 && !q.dynamic?.vars.length) {
      try { validateQuestionContent(q); } catch (error) { fail((error as Error).message); }
    }
    return q;
  });
}

export function shuffle<T>(items: T[]): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const other = Math.floor(Math.random() * (i + 1));
    [result[i], result[other]] = [result[other], result[i]];
  }
  return result;
}

export function matches(q: Question, rule: Rule): boolean {
  return (rule.topic === '*' || q.topic === rule.topic) && (rule.difficulty === '*' || q.difficulty === rule.difficulty);
}

function deduplicateQuestionPool(questions: Question[]): Question[] {
  const byKey = new Map<string, Question>();
  for (const q of questions) {
    const key = questionContentFingerprint(q);
    const existing = byKey.get(key);
    if (!existing || ((q.contentVersion ?? 0) > (existing.contentVersion ?? 0))) {
      byKey.set(key, q);
    }
  }
  return [...byKey.values()];
}

function groupQuestionsAsUnits(questions: Question[]): Question[][] {
  const units: Question[][] = [];
  const byGroupId = new Map<string, Question[]>();
  for (const q of questions) {
    const gid = q.group?.id;
    if (!gid) {
      units.push([q]);
      continue;
    }
    let list = byGroupId.get(gid);
    if (!list) {
      list = [];
      byGroupId.set(gid, list);
      units.push(list);
    }
    list.push(q);
  }
  for (const unit of units) {
    if (unit.length > 1) {
      unit.sort((a, b) => (a.group?.order ?? 0) - (b.group?.order ?? 0));
    }
  }
  return units;
}

function selectWithGroups(pool: Question[], rules: Rule[], randomize: boolean): Question[] {
  const used = new Set<Question>();
  const picked: Question[] = [];
  const units = groupQuestionsAsUnits(pool);

  for (const [index, rule] of rules.entries()) {
    if (!rule.count) continue;
    // Build eligible units (each unit keeps only its members matching this rule and not yet used).
    const eligibleUnits = units
      .map(unit => unit.filter(q => !used.has(q) && matches(q, rule)))
      .filter(unit => unit.length > 0);
    const orderedUnits = randomize ? shuffle(eligibleUnits) : eligibleUnits;

    let remaining = rule.count;
    const rulePicked: Question[] = [];
    const deferred: Question[][] = [];

    // Pass 1: take full units that fit within remaining count.
    for (const unit of orderedUnits) {
      if (remaining === 0) break;
      if (unit.length <= remaining) {
        rulePicked.push(...unit);
        unit.forEach(q => used.add(q));
        remaining -= unit.length;
      } else {
        deferred.push(unit);
      }
    }

    // Pass 2: if still short and only larger groups remain, take the leading questions from the smallest fitting group.
    if (remaining > 0 && deferred.length) {
      deferred.sort((a, b) => a.length - b.length);
      for (const unit of deferred) {
        if (remaining === 0) break;
        const slice = unit.slice(0, remaining);
        rulePicked.push(...slice);
        slice.forEach(q => used.add(q));
        remaining -= slice.length;
      }
    }

    if (remaining > 0) {
      const assigned = rule.count - remaining;
      const topic = rule.topic === '*' ? 'Tất cả chủ đề' : rule.topic;
      const difficulty = ({ easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' })[rule.difficulty as Difficulty];
      throw new Error(`Không đủ câu cho nhóm ${index + 1} (${topic}${difficulty ? ` · ${difficulty}` : ''}). Hãy giảm nhóm từ ${rule.count} xuống ${assigned} câu hoặc đổi bộ lọc.`);
    }
    picked.push(...rulePicked);
  }
  return picked;
}

// Bipartite matching allocates overlapping rules without losing an available valid allocation.
export function selectQuestions(questions: Question[], rules: Rule[], randomize = true): Question[] {
  if (!rules.length || rules.some(r => !Number.isSafeInteger(r.count) || r.count < 0)) throw new Error('Số câu yêu cầu chưa hợp lệ.');
  if (!rules.some(rule => rule.count)) throw new Error('Vui lòng chọn ít nhất một câu hỏi.');
  const uniquePool = deduplicateQuestionPool(questions);
  if (questions.some(q => q.group?.id)) {
    try {
      return selectWithGroups(uniquePool, rules, randomize);
    } catch (error) {
      if (uniquePool.length < questions.length) return selectWithGroups(questions, rules, randomize);
      throw error;
    }
  }
  const runAllocation = (pool: Question[]): Question[] => {
    const candidates: number[][] = [];
    const owners = new Map<number, number>();
    function allocate(slot: number): boolean {
      const pending = [slot];
      const reachedFrom = new Map<number, number>();
      const displaced = new Map<number, number>();
      const scanned = new Set<number[]>();
      for (let i = 0; i < pending.length; i++) {
        const current = pending[i];
        const eligible = candidates[current];
        if (scanned.has(eligible)) continue;
        scanned.add(eligible);
        for (const question of eligible) {
          if (reachedFrom.has(question)) continue;
          reachedFrom.set(question, current);
          const owner = owners.get(question);
          if (owner === undefined) {
            let freeQuestion: number | undefined = question;
            while (freeQuestion !== undefined) {
              const newOwner: number = reachedFrom.get(freeQuestion)!;
              owners.set(freeQuestion, newOwner);
              freeQuestion = displaced.get(newOwner);
            }
            return true;
          }
          displaced.set(owner, question);
          pending.push(owner);
        }
      }
      return false;
    }
    for (const [index, rule] of rules.entries()) {
      if (!rule.count) continue;
      const indices = pool.flatMap((question, i) => matches(question, rule) ? [i] : []);
      const eligible = randomize ? shuffle(indices) : indices;
      let free = 0;
      for (let assigned = 0; assigned < rule.count; assigned++) {
        const slot = candidates.length;
        candidates.push(eligible);
        while (free < eligible.length && owners.has(eligible[free])) free++;
        if (free < eligible.length) {
          owners.set(eligible[free++], slot);
          continue;
        }
        if (owners.size < pool.length && allocate(slot)) continue;
        const topic = rule.topic === '*' ? 'Tất cả chủ đề' : rule.topic;
        const difficulty = ({ easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' })[rule.difficulty as Difficulty];
        throw new Error(`Không đủ câu cho nhóm ${index + 1} (${topic}${difficulty ? ` · ${difficulty}` : ''}). Hãy giảm nhóm từ ${rule.count} xuống ${assigned} câu hoặc đổi bộ lọc.`);
      }
    }
    return [...owners.entries()].sort((a, b) => a[1] - b[1]).map(([index]) => pool[index]);
  };
  try {
    return runAllocation(uniquePool);
  } catch (error) {
    if (uniquePool.length < questions.length) return runAllocation(questions);
    throw error;
  }
}

export function examRules(settings: ExamSettings): Rule[] {
  return settings.advanced ? settings.rules : [{ topic: '*', difficulty: '*', count: settings.count }];
}

export class QuestionGenerationError extends Error {
  constructor(readonly failures: { question: Question; reason: string }[]) {
    super(`Có ${failures.length} câu hỏi bị lỗi khi tạo đề.`);
  }
}

export function createAttempt(subjectId: string, subject: string, questions: Question[], settings: ExamSettings): Attempt {
  if (!Number.isInteger(settings.duration) || settings.duration < 0 || settings.duration > 600) throw new Error('Thời gian cần là số nguyên từ 0 đến 600 phút.');
  let chosen = selectQuestions(questions, examRules(settings));
  if (settings.shuffleQuestions) {
    if (chosen.some(q => q.group?.id)) {
      const units = shuffle(groupQuestionsAsUnits(chosen));
      chosen = units.flatMap(unit =>
        unit.length > 1 && unit[0].group?.shuffleSubQuestions ? shuffle(unit) : unit
      );
    } else {
      chosen = shuffle(chosen);
    }
  } else if (chosen.some(q => q.group?.id)) {
    chosen = groupQuestionsAsUnits(chosen).flat();
  }
  const prepared: Question[] = [];
  const failures: QuestionGenerationError['failures'] = [];
  for (const template of chosen) {
    let q: Question;
    try { q = instantiate(template); }
    catch (error) {
      failures.push({ question: template, reason: (error as Error).message });
      continue;
    }
    const options = q.options.map((text, i) => ({ text, correct: i === q.answer }));
    const ordered = settings.shuffleOptions ? shuffle(options) : options;
    prepared.push({ ...q, options: ordered.map(o => o.text), answer: ordered.findIndex(o => o.correct) });
  }
  if (failures.length) throw new QuestionGenerationError(failures);
  return beginAttempt(subjectId, subject, prepared, settings.mode, settings.duration);
}

function beginAttempt(subjectId: string, subject: string, questions: Question[], mode: Attempt['mode'], duration: number): Attempt {
  const startedAt = Date.now();
  return {
    id: crypto.randomUUID(), subjectId, subject, mode, startedAt,
    deadline: duration ? startedAt + duration * 60000 : null,
    questions, answers: questions.map(() => null), flags: questions.map(() => false), current: 0,
  };
}

export function retryMissedQuestions(source: Attempt, includeBlank: boolean): Attempt {
  const questions = source.questions.filter((question, index) => {
    const answer = source.answers[index];
    return answer === null ? includeBlank : answer !== question.answer;
  });
  if (!questions.length) throw new Error('Hãy chọn ít nhất một câu để luyện lại.');
  return beginAttempt(source.subjectId, source.subject, structuredClone(questions), 'practice', 0);
}

export function stats(attempt: Attempt) {
  const correct = attempt.questions.filter((q, i) => q.answer === attempt.answers[i]).length;
  const answered = attempt.answers.filter(a => a !== null).length;
  return { correct, answered, wrong: answered - correct, blank: attempt.questions.length - answered, score: correct / attempt.questions.length * 10 };
}

export function validateBackup(input: unknown): AppData {
  const data = input as AppData;
  if (!data || data.version !== 1 || !Array.isArray(data.subjects) || !Array.isArray(data.history)) throw new Error('Bản sao lưu không đúng định dạng Exam Studio v1.');
  const subjectIds = new Set<string>();
  const subjects = data.subjects.map(s => {
    if (!s || typeof s.id !== 'string' || !s.id || subjectIds.has(s.id) || typeof s.name !== 'string' || !s.name.trim() || !Number.isFinite(s.updatedAt)) throw new Error('Môn học trong bản sao lưu không hợp lệ.');
    subjectIds.add(s.id);
    if (!Array.isArray(s.questions)) throw new Error('Ngân hàng câu hỏi không hợp lệ.');
    const questions = s.questions.length ? normalizeQuestions(s.questions, undefined, false) : [];
    questions.forEach((q, index) => {
      const key = s.questions[index].storageKey;
      if (typeof key === 'string' && /^[a-f0-9]{32}$/.test(key)) q.storageKey = key;
    });
    if (s.topics && (!Array.isArray(s.topics) || s.topics.some(t => !t || typeof t.id !== 'string' || !t.id || typeof t.name !== 'string' || !t.name.trim() || !Number.isFinite(t.createdAt)) || new Set(s.topics.map(t => t.id)).size !== s.topics.length || new Set(s.topics.map(t => t.name)).size !== s.topics.length)) throw new Error('Danh sách chủ đề không hợp lệ.');
    return { id: s.id, name: s.name, updatedAt: s.updatedAt, createdAt: Number.isFinite(s.createdAt) ? s.createdAt : s.updatedAt, questions, ...(s.topics ? { topics: s.topics } : {}) };
  });
  function attempt(a: Attempt, submitted: boolean): Attempt {
    if (!a || typeof a.id !== 'string' || !a.id || typeof a.subject !== 'string' || typeof a.subjectId !== 'string' || !['practice', 'exam'].includes(a.mode) || !Number.isFinite(a.startedAt) || a.startedAt <= 0 || (a.deadline !== null && (!Number.isFinite(a.deadline) || a.deadline < a.startedAt))) throw new Error('Lượt làm bài không hợp lệ.');
    if (submitted && (!Number.isFinite(a.submittedAt) || a.submittedAt! < a.startedAt)) throw new Error('Thời điểm nộp bài không hợp lệ.');
    // Snapshot strings are already interpolated. Templates are retained for optional future practice.
    const questions = normalizeQuestions(a.questions.map(q => ({ ...q, dynamic: undefined })), undefined, false);
    if (!Array.isArray(a.answers) || a.answers.length !== questions.length || a.answers.some((v, i) => v !== null && (!Number.isInteger(v) || v < 0 || v >= questions[i].options.length)) || !Array.isArray(a.flags) || a.flags.length !== questions.length || a.flags.some(v => typeof v !== 'boolean') || !Number.isInteger(a.current) || a.current < 0 || a.current >= questions.length) throw new Error('Đáp án hoặc vị trí câu trong bản sao lưu không hợp lệ.');
    return { id: a.id, subject: a.subject, subjectId: a.subjectId, mode: a.mode, startedAt: a.startedAt, deadline: a.deadline, ...(submitted ? { submittedAt: a.submittedAt } : {}), questions, answers: a.answers, flags: a.flags, current: a.current, ...(a.notes && typeof a.notes === 'object' ? { notes: a.notes } : {}) };
  }
  const history = data.history.map(a => attempt(a, true));
  if (new Set(history.map(a => a.id)).size !== history.length) throw new Error('Lịch sử có lượt làm trùng ID.');
  const active = data.active ? attempt(data.active, false) : null;
  if (active && history.some(a => a.id === active.id)) throw new Error('Bài đang làm đã có trong lịch sử.');
  const preferences = data.preferences;
  if (preferences && (typeof preferences.rememberDuration !== 'boolean' || [preferences.examDuration, preferences.practiceDuration].some(value => !Number.isInteger(value) || value < 0 || value > 600))) throw new Error('Cấu hình thời gian trong bản sao lưu không hợp lệ.');
  if (preferences?.theme && !['light', 'dark', 'system'].includes(preferences.theme)) throw new Error('Chế độ hiển thị không hợp lệ.');
  if (preferences?.uiScale !== undefined && (!Number.isInteger(preferences.uiScale) || preferences.uiScale < 70 || preferences.uiScale > 140)) throw new Error('Tỷ lệ hiển thị không hợp lệ.');
  if (preferences?.fontFamily !== undefined && (typeof preferences.fontFamily !== 'string' || preferences.fontFamily.length > 80)) throw new Error('Phông chữ mặc định không hợp lệ.');
  if (preferences?.customFonts !== undefined && (!Array.isArray(preferences.customFonts) || !preferences.customFonts.every(validateCustomFont))) throw new Error('Danh sách phông chữ tùy chỉnh không hợp lệ.');
  if (preferences?.confirmQuestionDelete !== undefined && typeof preferences.confirmQuestionDelete !== 'boolean') throw new Error('Cấu hình xác nhận xóa không hợp lệ.');
  if (preferences?.examPresets !== undefined && (!Array.isArray(preferences.examPresets) ||
    !preferences.examPresets.every(preset => validExamPreset(preset) && subjectIds.has(preset.subjectId)) ||
    new Set(preferences.examPresets.map(preset => preset.id)).size !== preferences.examPresets.length)) throw new Error('Danh sách mẫu đề không hợp lệ.');
  if (preferences?.examSets !== undefined && (!Array.isArray(preferences.examSets) ||
    preferences.examSets.some(set => !set || typeof set.id !== 'string' || !set.id || typeof set.subjectId !== 'string' || !subjectIds.has(set.subjectId) ||
      typeof set.name !== 'string' || !set.name.trim() || !Number.isInteger(set.duration) || set.duration < 0 || set.duration > 600 ||
      !Array.isArray(set.questions) || !set.questions.length || !Number.isFinite(set.createdAt)) ||
    new Set(preferences.examSets.map(set => set.id)).size !== preferences.examSets.length)) throw new Error('Danh sách mã đề luyện riêng không hợp lệ.');
  const notifications = data.notifications;
  if (notifications !== undefined && (!Array.isArray(notifications) || notifications.some(notice =>
    !notice || typeof notice.id !== 'string' || typeof notice.operation !== 'string' || typeof notice.reason !== 'string' ||
    !Number.isFinite(new Date(notice.time).getTime()) || !Number.isInteger(notice.count) || notice.count < 1 || typeof notice.seen !== 'boolean' ||
    (notice.question && [notice.question.subjectId, notice.question.subjectName, notice.question.questionId,
      notice.question.topic, notice.question.excerpt].some(value => typeof value !== 'string'))) ||
    new Set(notifications.map(notice => notice.id)).size !== notifications.length)) throw new Error('Nhật ký lỗi trong bản sao lưu không hợp lệ.');
  return { version: 1, revision: 0, subjects, history, active, ...(preferences ? { preferences } : {}), ...(notifications ? { notifications } : {}) };
}
