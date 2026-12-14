import type { MindMapNode } from './mindmap.ts';

export type DocumentKind = 'pdf' | 'image' | 'text' | 'office' | 'other';

function hasTauri(): boolean {
  return typeof window !== 'undefined' && !!window.__TAURI__;
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await window.__TAURI__!.core.invoke<T>(command, args);
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

export interface LibraryDocument {
  id: string;
  assetId: string;
  subjectId: string;
  title: string;
  fileName: string;
  ext: string;
  mime: string;
  kind: DocumentKind;
  size: number;
  sha256: string;
  topics: string[];
  note: string;
  storageMode: 'managed' | 'linked';
  createdAt: number;
  updatedAt: number;
  trashedAt?: number;
  originalSubjectName?: string;
  mindmap?: MindMapNode;
}

const DB_NAME = 'exam-studio-library';
const DB_VERSION = 1;
const DOC_STORE = 'documents';
const BLOB_STORE = 'blobs';

export function classifyDocument(fileName: string, mime = ''): { ext: string; kind: DocumentKind } {
  const match = /\.([a-z0-9]{1,10})$/i.exec(fileName.trim());
  const ext = match ? match[1].toLowerCase() : '';
  const m = mime.toLowerCase();
  if (ext === 'pdf' || m === 'application/pdf') return { ext: ext || 'pdf', kind: 'pdf' };
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext) || m.startsWith('image/')) {
    return { ext: ext || 'png', kind: 'image' };
  }
  if (['txt', 'md', 'markdown', 'csv', 'json'].includes(ext) || m.startsWith('text/')) {
    return { ext: ext || 'txt', kind: 'text' };
  }
  if (['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx'].includes(ext)) {
    return { ext, kind: 'office' };
  }
  return { ext: ext || 'file', kind: 'other' };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function documentKindLabel(kind: DocumentKind): string {
  return ({ pdf: 'PDF', image: 'Ảnh', text: 'Văn bản', office: 'Office', other: 'Khác' })[kind];
}

export async function hashBytes(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic hash for non-secure test contexts
  const bytes = new Uint8Array(buffer);
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16).padStart(8, '0')}-${bytes.length}`;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openLibraryDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Trình duyệt không hỗ trợ lưu trữ thư viện cục bộ.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DOC_STORE)) {
        const store = db.createObjectStore(DOC_STORE, { keyPath: 'id' });
        store.createIndex('subjectId', 'subjectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Không thể mở kho thư viện.'));
  });
  return dbPromise;
}

function reqPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Lỗi truy vấn thư viện.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Lỗi ghi dữ liệu thư viện.'));
    tx.onabort = () => reject(tx.error ?? new Error('Giao dịch thư viện bị hủy.'));
  });
}

export async function listLibraryDocuments(): Promise<LibraryDocument[]> {
  if (hasTauri()) return invoke<LibraryDocument[]>('library_list_documents');
  const db = await openLibraryDb();
  const tx = db.transaction(DOC_STORE, 'readonly');
  const all = await reqPromise(tx.objectStore(DOC_STORE).getAll());
  return (all as LibraryDocument[]).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getDocumentBlob(assetId: string, docId?: string, mime = 'application/octet-stream'): Promise<Blob | undefined> {
  if (hasTauri() && docId) {
    const bytes = await invoke<number[]>('library_read_document_bytes', { id: docId });
    return new Blob([new Uint8Array(bytes)], { type: mime });
  }
  const db = await openLibraryDb();
  const tx = db.transaction(BLOB_STORE, 'readonly');
  return (await reqPromise(tx.objectStore(BLOB_STORE).get(assetId))) as Blob | undefined;
}

export async function openDocumentNative(docId: string): Promise<boolean> {
  if (!hasTauri()) return false;
  await invoke<void>('library_open_document', { id: docId });
  return true;
}

export async function addLibraryFile(params: {
  subjectId: string;
  file: File | Blob;
  fileName: string;
  title?: string;
  topics?: string[];
  note?: string;
  id?: string;
  createdAt?: number;
  mindmap?: MindMapNode;
}): Promise<{ doc: LibraryDocument; duplicate: boolean }> {
  const buffer = await params.file.arrayBuffer();
  const { ext, kind } = classifyDocument(params.fileName, params.file.type);
  const id = params.id ?? crypto.randomUUID();
  const title = (params.title?.trim() || params.fileName.replace(/\.[^.]+$/, '') || params.fileName).slice(0, 140);
  const topics = [...new Set((params.topics ?? []).map(t => t.trim()).filter(Boolean))];
  const note = (params.note ?? '').trim().slice(0, 500);
  const mime = params.file.type || 'application/octet-stream';

  if (hasTauri()) {
    return invoke<{ doc: LibraryDocument; duplicate: boolean }>('library_add_document', {
      input: {
        id,
        subjectId: params.subjectId,
        fileName: params.fileName,
        title,
        ext,
        mime,
        kind,
        topics,
        note,
        mindmap: params.mindmap ?? null,
        bytes: Array.from(new Uint8Array(buffer)),
      },
    });
  }

  const sha256 = await hashBytes(buffer);
  const existing = await listLibraryDocuments();
  const dup = existing.find(d => !d.trashedAt && d.subjectId === params.subjectId && d.sha256 === sha256);
  if (dup) {
    const mergedTopics = [...new Set([...dup.topics, ...topics])];
    const shouldAttachMindmap = !!params.mindmap && !dup.mindmap;
    if (mergedTopics.length !== dup.topics.length || shouldAttachMindmap) {
      const updated: LibraryDocument = {
        ...dup,
        topics: mergedTopics,
        ...(shouldAttachMindmap ? { mindmap: params.mindmap } : {}),
        updatedAt: Date.now(),
      };
      await saveLibraryDocument(updated);
      return { doc: updated, duplicate: true };
    }
    return { doc: dup, duplicate: true };
  }

  const now = params.createdAt ?? Date.now();
  const assetId = `asset-${id}`;
  const doc: LibraryDocument = {
    id,
    assetId,
    subjectId: params.subjectId,
    title,
    fileName: params.fileName,
    ext,
    mime,
    kind,
    size: buffer.byteLength,
    sha256,
    topics,
    note,
    storageMode: 'managed',
    createdAt: now,
    updatedAt: now,
    ...(params.mindmap ? { mindmap: params.mindmap } : {}),
  };

  const db = await openLibraryDb();
  const tx = db.transaction([DOC_STORE, BLOB_STORE], 'readwrite');
  tx.objectStore(BLOB_STORE).put(new Blob([buffer], { type: doc.mime }), assetId);
  tx.objectStore(DOC_STORE).put(doc);
  await txDone(tx);
  return { doc, duplicate: false };
}

export async function saveLibraryDocument(doc: LibraryDocument): Promise<void> {
  if (hasTauri()) {
    await invoke<void>('library_update_document', { doc });
    return;
  }
  const db = await openLibraryDb();
  const tx = db.transaction(DOC_STORE, 'readwrite');
  tx.objectStore(DOC_STORE).put(doc);
  await txDone(tx);
}

export async function updateLibraryDocumentBytes(doc: LibraryDocument, bytes: Uint8Array): Promise<LibraryDocument> {
  if (hasTauri()) {
    return invoke<LibraryDocument>('library_update_document_bytes', {
      id: doc.id,
      bytes: Array.from(bytes),
    });
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const sha256 = await hashBytes(copy.buffer);
  const updated: LibraryDocument = {
    ...doc,
    size: copy.byteLength,
    sha256,
    updatedAt: Date.now(),
  };
  const db = await openLibraryDb();
  const tx = db.transaction([DOC_STORE, BLOB_STORE], 'readwrite');
  tx.objectStore(BLOB_STORE).put(new Blob([copy], { type: doc.mime }), doc.assetId);
  tx.objectStore(DOC_STORE).put(updated);
  await txDone(tx);
  return updated;
}

export async function trashLibraryDocuments(ids: string[], subjectName?: string): Promise<void> {
  if (hasTauri()) {
    await invoke<void>('library_trash_documents', { ids, subjectName: subjectName ?? null });
    return;
  }
  const db = await openLibraryDb();
  const tx = db.transaction(DOC_STORE, 'readwrite');
  const store = tx.objectStore(DOC_STORE);
  const now = Date.now();
  for (const id of ids) {
    const doc = (await reqPromise(store.get(id))) as LibraryDocument | undefined;
    if (doc && !doc.trashedAt) {
      store.put({ ...doc, trashedAt: now, updatedAt: now, originalSubjectName: subjectName ?? doc.originalSubjectName });
    }
  }
  await txDone(tx);
}

export async function restoreLibraryDocuments(ids: string[], fallbackSubjectId?: string): Promise<void> {
  if (hasTauri()) {
    await invoke<void>('library_restore_documents', { ids, fallbackSubjectId: fallbackSubjectId ?? null });
    return;
  }
  const db = await openLibraryDb();
  const tx = db.transaction(DOC_STORE, 'readwrite');
  const store = tx.objectStore(DOC_STORE);
  const now = Date.now();
  for (const id of ids) {
    const doc = (await reqPromise(store.get(id))) as LibraryDocument | undefined;
    if (doc && doc.trashedAt) {
      const next: LibraryDocument = { ...doc, updatedAt: now };
      delete next.trashedAt;
      if (fallbackSubjectId) next.subjectId = fallbackSubjectId;
      store.put(next);
    }
  }
  await txDone(tx);
}

export async function deleteLibraryDocumentsForever(ids: string[]): Promise<void> {
  if (hasTauri()) {
    await invoke<void>('library_delete_documents_forever', { ids });
    return;
  }
  const db = await openLibraryDb();
  const tx = db.transaction([DOC_STORE, BLOB_STORE], 'readwrite');
  const docStore = tx.objectStore(DOC_STORE);
  const blobStore = tx.objectStore(BLOB_STORE);
  for (const id of ids) {
    const doc = (await reqPromise(docStore.get(id))) as LibraryDocument | undefined;
    if (doc) {
      docStore.delete(id);
      blobStore.delete(doc.assetId);
    }
  }
  await txDone(tx);
}

export function buildAiPromptFromDocuments(params: {
  subjectName: string;
  docs: LibraryDocument[];
  count: number;
  difficulty: string;
}): string {
  const topics = [...new Set(params.docs.flatMap(d => d.topics))];
  const topicText = topics.length ? topics.join(', ') : 'Toàn bộ nội dung tài liệu đính kèm';
  const filesList = params.docs.map((d, i) => `${i + 1}. ${d.fileName} (${documentKindLabel(d.kind)}, ${formatFileSize(d.size)})${d.note ? ` — ${d.note}` : ''}`).join('\n');
  return `Bạn là trợ lý tạo ngân hàng câu hỏi trắc nghiệm cho ứng dụng Exam Studio.

Môn học: ${params.subjectName}
Chủ đề trọng tâm: ${topicText}
Số lượng câu cần tạo: ${params.count} câu
Độ khó mong muốn: ${params.difficulty}

Tài liệu nguồn tôi đính kèm:
${filesList}

Yêu cầu đầu ra:
1. Chỉ dựa trên nội dung tài liệu đính kèm, không bịa kiến thức ngoài phạm vi.
2. Trả về duy nhất một mảng JSON hợp lệ theo định dạng Exam Studio:
[
  {
    "id": "ma-cau-hoi-duy-nhat",
    "topic": "Tên chủ đề",
    "difficulty": "easy | medium | hard",
    "question": "Nội dung câu hỏi rõ ràng",
    "options": ["Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D"],
    "answer": 0,
    "explanation": "Giải thích ngắn gọn vì sao đáp án đúng và dẫn chiếu phần tài liệu."
  }
]
3. "answer" là chỉ số bắt đầu từ 0 (0 = A, 1 = B, 2 = C, 3 = D).
4. Mỗi câu chỉ có đúng 1 đáp án chính xác và các phương án nhiễu hợp lý.`;
}
