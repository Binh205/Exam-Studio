import { questionCode, questionImages } from './content';
import type { Question } from './types';

export interface DuplicateMatch {
  index: number;
  source: 'bank' | 'file';
  match: Question;
  kind: 'exact' | 'similar';
}

const textKey = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ');
const stemKey = (text: string) => textKey(text).toLocaleLowerCase('vi');

function fingerprint(question: Question): string {
  const code = questionCode(question);
  const images = questionImages(question);
  return JSON.stringify([
    textKey(question.question), textKey(question.options[question.answer]), question.options.map(textKey).sort(),
    code.code1, code.code2, images.image1?.src, images.image2?.src, question.dynamic?.vars,
  ]);
}

type Candidate = { question: Question; source: DuplicateMatch['source']; words: Set<string> };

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
  const wordsOf = (stem: string) => new Set(stem.match(/[\p{L}\p{N}]+/gu) ?? []);
  for (const question of bank) {
    const stem = stemKey(question.question);
    remember(question, 'bank', fingerprint(question), stem, wordsOf(stem));
  }
  return incoming.flatMap((question, position) => {
    const key = fingerprint(question);
    const stem = stemKey(question.question);
    const words = wordsOf(stem);
    const identical = exact.get(key);
    let similar = stems.get(stem);
    if (!identical && !similar && words.size >= 5) {
      const buckets = [...words].flatMap(word => index.has(word) ? [index.get(word)!] : [])
        .sort((a, b) => a.length - b.length).slice(0, 6);
      let best = 0.8;
      for (const candidate of new Set(buckets.flat())) {
        if (candidate.words.size < 5) continue;
        let shared = 0;
        for (const word of words) if (candidate.words.has(word)) shared++;
        const score = 2 * shared / (words.size + candidate.words.size);
        if (score >= best) { similar = candidate; best = score; }
      }
    }
    remember(question, 'file', key, stem, words);
    const match = identical ?? similar;
    if (!match) return [];
    return [{ index: position, match: match.question, source: match.source, kind: identical ? 'exact' : 'similar' }];
  });
}
