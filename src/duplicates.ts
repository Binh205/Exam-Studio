import { plainTextFromHtml, questionCode, questionImages } from './content.ts';
import type { Question } from './types.ts';

export interface DuplicateMatch {
  index: number;
  source: 'bank' | 'file';
  match: Question;
  kind: 'exact' | 'similar';
}

export interface BankDuplicatePair {
  left: Question;
  right: Question;
  kind: 'exact' | 'similar';
  score: number;
}

const collapseSpace = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ');

function normalizedFieldText(question: Question, raw: string): string {
  const cleaned = question.contentVersion === 2
    ? plainTextFromHtml(raw)
    : raw.replace(/\[(?:code[12]|image[12])\]/gi, ' ');
  return collapseSpace(cleaned);
}

function normalizedGroupContext(question: Question): string {
  const g = question.group;
  if (!g) return '';
  const passageText = g.contentVersion === 2
    ? plainTextFromHtml(g.passage)
    : g.passage.replace(/\[(?:code[12]|image[12])\]/gi, ' ');
  return collapseSpace([passageText, g.code ? collapseSpace(g.code) : ''].filter(Boolean).join(' '));
}

function normalizedFullQuestionText(question: Question): string {
  const stem = normalizedFieldText(question, question.question);
  const groupCtx = normalizedGroupContext(question);
  if (question.contentVersion === 2) return collapseSpace([groupCtx, stem].filter(Boolean).join(' '));
  const code = questionCode(question);
  const parts = [groupCtx, stem, code.code1 ? collapseSpace(code.code1) : '', code.code2 ? collapseSpace(code.code2) : ''].filter(Boolean);
  return collapseSpace(parts.join(' '));
}

const stemKey = (text: string) => collapseSpace(text).toLocaleLowerCase('vi');

export function questionContentFingerprint(question: Question): string {
  const images = questionImages(question);
  const fullStem = stemKey(normalizedFullQuestionText(question));
  const normalizedOptions = question.options.map(opt => stemKey(normalizedFieldText(question, opt)));
  const answerText = normalizedOptions[question.answer] ?? '';
  return JSON.stringify([
    fullStem,
    answerText,
    [...normalizedOptions].sort(),
    images.image1?.src ?? '',
    images.image2?.src ?? '',
    question.group?.image ?? '',
    question.dynamic?.vars ?? [],
  ]);
}

function wordsOf(stem: string): Set<string> {
  return new Set(stem.match(/[\p{L}\p{N}]+/gu) ?? []);
}

function diceScore(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return (2 * shared) / (a.size + b.size);
}

type Candidate = { question: Question; source: DuplicateMatch['source']; words: Set<string> };

function similarityBetween(a: Question, aWords: Set<string>, b: Question, bWords: Set<string>): number {
  // Sibling sub-questions inside the same QuestionGroup intentionally use parallel phrasing
  // (e.g. "chỗ trống (1)" vs "chỗ trống (2)"); exact/stem checks still catch true duplicates.
  if (a.group?.id && a.group.id === b.group?.id) return 0;
  if (aWords.size < 5 || bWords.size < 5) return 0;
  return diceScore(aWords, bWords);
}

export function findImportDuplicates(incoming: Question[], bank: Question[]): DuplicateMatch[] {
  const exact = new Map<string, Candidate>();
  const stems = new Map<string, Candidate>();
  const index = new Map<string, Candidate[]>();

  function remember(question: Question, source: Candidate['source'], key: string, stem: string, words: Set<string>) {
    const candidate = { question, source, words };
    if (!exact.has(key)) exact.set(key, candidate);
    if (!stems.has(stem)) stems.set(stem, candidate);
    for (const word of words) {
      const bucket = index.get(word) ?? [];
      if (bucket.length < 100) bucket.push(candidate);
      index.set(word, bucket);
    }
  }

  for (const question of bank) {
    const stem = stemKey(normalizedFullQuestionText(question));
    remember(question, 'bank', questionContentFingerprint(question), stem, wordsOf(stem));
  }

  return incoming.flatMap((question, position) => {
    const key = questionContentFingerprint(question);
    const stem = stemKey(normalizedFullQuestionText(question));
    const words = wordsOf(stem);
    const identical = exact.get(key);
    let similar = stems.get(stem);
    if (!identical && !similar && words.size >= 5) {
      const buckets = [...words]
        .flatMap(word => (index.has(word) ? [index.get(word)!] : []))
        .sort((a, b) => a.length - b.length)
        .slice(0, 6);
      let best = 0.8;
      for (const candidate of new Set(buckets.flat())) {
        const score = similarityBetween(question, words, candidate.question, candidate.words);
        if (score >= best) {
          similar = candidate;
          best = score;
        }
      }
    }
    remember(question, 'file', key, stem, words);
    const match = identical ?? similar;
    if (!match) return [];
    return [{ index: position, match: match.question, source: match.source, kind: identical ? 'exact' : 'similar' }];
  });
}

/**
 * Scan an entire question bank and return all exact or high-similarity duplicate pairs
 * (including legacy v1 vs rich HTML v2 duplicates).
 */
export function findBankDuplicates(questions: Question[]): BankDuplicatePair[] {
  const pairs: BankDuplicatePair[] = [];
  const seenPairs = new Set<string>();
  const exact = new Map<string, Question>();
  const stems = new Map<string, Question>();
  const index = new Map<string, Array<{ q: Question; words: Set<string> }>>();

  for (const q of questions) {
    const key = questionContentFingerprint(q);
    const stem = stemKey(normalizedFullQuestionText(q));
    const words = wordsOf(stem);

    const exactHit = exact.get(key);
    const stemHit = !exactHit ? stems.get(stem) : undefined;
    let bestSim: { q: Question; score: number } | undefined;

    if (!exactHit && !stemHit && words.size >= 5) {
      const buckets = [...words]
        .flatMap(w => (index.has(w) ? [index.get(w)!] : []))
        .sort((a, b) => a.length - b.length)
        .slice(0, 6);
      let best = 0.78;
      for (const cand of new Set(buckets.flat())) {
        if (cand.q.id === q.id) continue;
        const score = similarityBetween(q, words, cand.q, cand.words);
        if (score >= best) {
          best = score;
          bestSim = { q: cand.q, score };
        }
      }
    }

    const match = exactHit ?? stemHit ?? bestSim?.q;
    if (match && match.id !== q.id) {
      const pairKey = [match.id, q.id].sort().join('::');
      if (!seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        pairs.push({
          left: match,
          right: q,
          kind: exactHit ? 'exact' : 'similar',
          score: exactHit ? 1 : stemHit ? 0.98 : (bestSim?.score ?? 0.8),
        });
      }
    }

    if (!exact.has(key)) exact.set(key, q);
    if (!stems.has(stem)) stems.set(stem, q);
    for (const w of words) {
      const bucket = index.get(w) ?? [];
      if (bucket.length < 100) bucket.push({ q, words });
      index.set(w, bucket);
    }
  }

  return pairs.sort((a, b) => b.score - a.score);
}

/**
 * Find suspected duplicates in `bank` for a specific question (e.g. flagged during Practice/Review).
 */
export function findDuplicatesForQuestion(target: Question, bank: Question[]): BankDuplicatePair[] {
  const targetKey = questionContentFingerprint(target);
  const targetStem = stemKey(normalizedFullQuestionText(target));
  const targetWords = wordsOf(targetStem);
  const results: BankDuplicatePair[] = [];

  for (const candidate of bank) {
    if (candidate.id === target.id) continue;
    const candKey = questionContentFingerprint(candidate);
    if (candKey === targetKey) {
      results.push({ left: target, right: candidate, kind: 'exact', score: 1 });
      continue;
    }
    const candStem = stemKey(normalizedFullQuestionText(candidate));
    if (candStem === targetStem) {
      results.push({ left: target, right: candidate, kind: 'similar', score: 0.98 });
      continue;
    }
    const candWords = wordsOf(candStem);
    const sameGroup = !!(target.group?.id && target.group.id === candidate.group?.id);
    if (!sameGroup && targetWords.size >= 4 && candWords.size >= 4) {
      const score = diceScore(targetWords, candWords);
      if (score >= 0.72) {
        results.push({ left: target, right: candidate, kind: 'similar', score });
      }
    }
  }
  return results.sort((a, b) => b.score - a.score);
}
