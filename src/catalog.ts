import type { AppData, Subject, Topic } from './types';

export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}
export function topicsOf(subject: Subject): Topic[] {
  const topics = new Map((subject.topics ?? []).map(topic => [topic.name, topic]));
  for (const question of subject.questions) {
    if (!topics.has(question.topic)) topics.set(question.topic, {
      id: `legacy:${question.topic}`, name: question.topic, createdAt: subject.createdAt ?? subject.updatedAt,
    });
  }
  return [...topics.values()];
}
export function subjectById(data: AppData, id: string): Subject {
  const subject = data.subjects.find(item => item.id === id);
  if (!subject) throw new Error('Môn học đã thay đổi hoặc bị xóa. Hãy mở lại danh sách.');
  return subject;
}
export function renameSubject(data: AppData, id: string, name: string): string {
  const source = subjectById(data, id);
  const target = data.subjects.find(item => item.id !== id && nameKey(item.name) === nameKey(name));
  if (!target) {
    source.name = name.trim();
    source.updatedAt = Date.now();
    return id;
  }
  const usedIds = new Set(target.questions.map(question => question.id));
  const topics = topicsOf(target);
  const topicIds = new Set(topics.map(topic => topic.id));
  for (const question of source.questions) {
    // Preserve both questions when imported source IDs collide across subjects.
    if (usedIds.has(question.id)) question.id = `${question.id}~${crypto.randomUUID()}`;
    usedIds.add(question.id);
    target.questions.push(question);
  }
  for (const topic of topicsOf(source)) {
    const existing = topics.find(item => nameKey(item.name) === nameKey(topic.name));
    if (existing) {
      for (const question of target.questions) if (question.topic === topic.name) question.topic = existing.name;
    } else {
      if (topicIds.has(topic.id)) topic.id = crypto.randomUUID();
      topicIds.add(topic.id);
      topics.push(topic);
    }
  }
  // Reconcile topic metadata after question movement.
  const unique = new Map<string, Topic>();
  for (const topic of topics) if (!unique.has(nameKey(topic.name))) unique.set(nameKey(topic.name), topic);
  target.topics = [...unique.values()];
  target.updatedAt = Date.now();
  for (const attempt of [...data.history, ...(data.active ? [data.active] : [])]) {
    if (attempt.subjectId === id) attempt.subjectId = target.id;
  }
  data.subjects = data.subjects.filter(item => item.id !== id);
  return target.id;
}
export function renameTopic(subject: Subject, id: string, name: string) {
  const topics = topicsOf(subject);
  const source = topics.find(topic => topic.id === id);
  if (!source) throw new Error('Chủ đề đã thay đổi. Hãy mở lại danh sách.');
  const target = topics.find(topic => topic.id !== id && nameKey(topic.name) === nameKey(name));
  const nextName = target?.name ?? name.trim();
  for (const question of subject.questions) if (question.topic === source.name) question.topic = nextName;
  source.name = nextName;
  subject.topics = target ? topics.filter(topic => topic.id !== id) : topics;
  subject.updatedAt = Date.now();
}
