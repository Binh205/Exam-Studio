import type { ExamPreset, ExamSettings } from './types';

export function validExamSettings(input: unknown): input is ExamSettings {
  const settings = input as ExamSettings | null;
  return !!settings && Number.isSafeInteger(settings.count) && settings.count >= 0 &&
    Number.isInteger(settings.duration) && settings.duration >= 0 && settings.duration <= 600 &&
    ['exam', 'practice'].includes(settings.mode) &&
    [settings.advanced, settings.shuffleQuestions, settings.shuffleOptions].every(value => typeof value === 'boolean') &&
    Array.isArray(settings.rules) && settings.rules.length >= 1 && settings.rules.length <= 30 &&
    settings.rules.every(rule => !!rule && typeof rule.topic === 'string' && !!rule.topic.trim() &&
      ['*', 'easy', 'medium', 'hard'].includes(rule.difficulty) && Number.isSafeInteger(rule.count) && rule.count >= 0);
}

export function validExamPreset(input: unknown): input is ExamPreset {
  const preset = input as ExamPreset | null;
  return !!preset && typeof preset.id === 'string' && !!preset.id &&
    typeof preset.subjectId === 'string' && !!preset.subjectId &&
    typeof preset.name === 'string' && !!preset.name.trim() && preset.name.length <= 80 &&
    (preset.topic === undefined || (typeof preset.topic === 'string' && !!preset.topic.trim())) &&
    validExamSettings(preset.settings) &&
    (preset.topic === undefined || !preset.settings.advanced);
}
