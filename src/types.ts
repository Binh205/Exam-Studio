export type Difficulty = 'easy' | 'medium' | 'hard';
export type CodeSlot = 'code1' | 'code2';
export type ImageSlot = 'image1' | 'image2';
export interface QuestionImage { src: string; caption: string }
export interface QuestionGroup {
  id: string;
  title?: string;
  passage: string;
  contentVersion?: 1 | 2;
  code?: string;
  image?: string;
  imageCaption?: string;
  order?: number;
  shuffleSubQuestions?: boolean;
}
export interface CustomFont {
  id: string;
  name: string;
  family: string;
  source: 'system' | 'file';
  dataUrl?: string;
}
export interface Question {
  storageKey?: string;
  id: string;
  topic: string;
  difficulty: Difficulty;
  question: string;
  options: string[];
  answer: number;
  code: string;
  image: string;
  imageCaption: string;
  contentVersion?: 1 | 2;
  codeBlocks?: Partial<Record<CodeSlot, string>>;
  images?: Partial<Record<ImageSlot, QuestionImage>>;
  explanation: string;
  dynamic?: { vars: string[] };
  generatedVars?: Record<string, unknown>;
  group?: QuestionGroup;
}
export interface Topic { id: string; name: string; createdAt: number }
export interface Subject { id: string; name: string; questions: Question[]; updatedAt: number; createdAt?: number; topics?: Topic[] }
export interface Rule { topic: string; difficulty: string; count: number }
export interface ExamSettings {
  count: number;
  duration: number;
  mode: 'practice' | 'exam';
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  advanced: boolean;
  rules: Rule[];
}
export interface ExamPreset {
  id: string;
  subjectId: string;
  name: string;
  settings: ExamSettings;
  topic?: string;
}
export interface ExamSet {
  id: string;
  subjectId: string;
  name: string;
  duration: number;
  questions: Question[];
  createdAt: number;
  mergedToBankAt?: number;
}
export interface NoteTextbox {
  id: string;
  x: number;
  y: number;
  html: string;
  color: string;
  fontSize: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}
export interface NoteStroke {
  id: string;
  tool: 'pen' | 'pencil' | 'highlighter';
  color: string;
  size: number;
  points: [number, number, number][];
}
export type NoteShapeKind = 'line' | 'arrow' | 'curve' | 'curved-arrow' | 'rect' | 'ellipse';
export interface NoteShape {
  id: string;
  kind: NoteShapeKind;
  color: string;
  size: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Relative perpendicular bend ratio for curved lines/arrows (e.g. 0.22) */
  bend?: number;
  /** Optional Draw.io-style binding of start point to a textbox */
  startBind?: { boxId: string };
}
export interface NotePage {
  id: string;
  name: string;
  background?: 'blank' | 'dots' | 'grid';
  textboxes: NoteTextbox[];
  strokes: NoteStroke[];
  shapes?: NoteShape[];
}
export interface NoteLayoutSnapshot {
  paletteCollapsed: boolean;
  passageCollapsed: boolean;
  passageRatio: number;
  fontSize: number;
}
export interface QuestionNoteData {
  layout?: NoteLayoutSnapshot;
  /** Vertical coordinate unit: 'px' (current, immune to bottom height growth like explanation reveal) or undefined (legacy %) */
  yUnit?: 'px';
  overlay: {
    textboxes: NoteTextbox[];
    strokes: NoteStroke[];
    shapes?: NoteShape[];
  };
  pages?: NotePage[];
}
export interface Attempt {
  id: string;
  subject: string;
  subjectId: string;
  mode: 'practice' | 'exam';
  startedAt: number;
  deadline: number | null;
  submittedAt?: number;
  questions: Question[];
  answers: (number | null)[];
  flags: boolean[];
  current: number;
  notes?: Record<string, QuestionNoteData>;
}
export interface QuestionReport {
  id: string;
  subjectId: string;
  questionId: string;
  groupId?: string;
  examSetId?: string;
  note: string;
  reportedAt: number;
  updatedAt: number;
}
export interface AppData {
  preferences?: {
    rememberDuration: boolean;
    examDuration: number;
    practiceDuration: number;
    confirmQuestionDelete?: boolean;
    theme?: 'light' | 'dark' | 'system';
    uiScale?: number;
    fontFamily?: string;
    customFonts?: CustomFont[];
    examPresets?: ExamPreset[];
    examSets?: ExamSet[];
    questionReports?: QuestionReport[];
    ignoredDuplicatePairs?: string[];
  };
  version: 1;
  revision: number;
  subjects: Subject[];
  history: Attempt[];
  active: Attempt | null;
  notifications?: ErrorNotice[];
}

export interface ErrorNotice {
  id: string;
  operation: string;
  reason: string;
  time: number;
  count: number;
  seen: boolean;
  question?: {
    subjectId: string;
    subjectName: string;
    questionId: string;
    storageKey?: string;
    topic: string;
    excerpt: string;
  };
}
