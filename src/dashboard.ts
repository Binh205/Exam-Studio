import { stats } from './engine';
import type { Attempt } from './types';

export type DateRange = { start: number; end: number };
export type ResultMode = Attempt['mode'] | 'all';
export type Result = { attempt: Attempt; time: number; correct: number; score: number };

function localDay(value: string): Date {
  return new Date(value + 'T00:00:00');
}

export function dateRange(period: string, from: string, to: string, now = new Date()): DateRange | null {
  if (period === 'all') return null;
  const end = period === 'custom' ? localDay(to) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = period === 'custom' ? localDay(from) : new Date(end);
  if (period !== 'custom') start.setDate(start.getDate() - Number(period) + 1);
  end.setDate(end.getDate() + 1);
  return { start: start.getTime(), end: end.getTime() };
}

export function inRange(time: number, range: DateRange | null): boolean {
  return !range || (time >= range.start && time < range.end);
}

export function previousRange(range: DateRange): DateRange {
  const start = new Date(range.start);
  const end = new Date(range.end);
  // Count calendar days independently of daylight saving changes.
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - (day(end) - day(start)) / 86_400_000);
  return { start: start.getTime(), end: range.start };
}

export function dashboardResults(history: Attempt[], subjectId: string, mode: ResultMode, range: DateRange | null): Result[] {
  return history.flatMap(attempt => {
    const time = attempt.submittedAt;
    if (time === undefined || !Number.isFinite(time) || !attempt.questions.length ||
        (subjectId && attempt.subjectId !== subjectId) || (mode !== 'all' && attempt.mode !== mode) || !inRange(time, range)) return [];
    const { correct, score } = stats(attempt);
    return [{ attempt, time, correct, score }];
  }).sort((a, b) => a.time - b.time || a.attempt.id.localeCompare(b.attempt.id));
}

export function average(results: Result[]): number | null {
  return results.length ? results.reduce((sum, row) => sum + row.score, 0) / results.length : null;
}

export function topicResults(results: Result[]) {
  const topics = new Map<string, { subjectId: string; name: string; total: number; correct: number; attempts: number }>();
  for (const { attempt } of results) {
    const seen = new Set<string>();
    attempt.questions.forEach((question, index) => {
      const key = JSON.stringify([attempt.subjectId, question.topic]);
      const topic = topics.get(key) ?? { subjectId: attempt.subjectId, name: question.topic, total: 0, correct: 0, attempts: 0 };
      topic.total++;
      if (question.answer === attempt.answers[index]) topic.correct++;
      if (!seen.has(key)) topic.attempts++;
      seen.add(key);
      topics.set(key, topic);
    });
  }
  return [...topics.values()].sort((a, b) =>
    a.correct / a.total - b.correct / b.total || b.total - a.total || a.name.localeCompare(b.name, 'vi'));
}
