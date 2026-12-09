import type { AppData } from './types';

declare global {
  interface Window {
    examDesktop?: DesktopBridge;
    __TAURI__?: { core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> } };
  }
}

interface DesktopBridge {
  read(): Promise<AppData>;
  write(revision: number, data: AppData): Promise<boolean>;
  openDataFolder(): Promise<string>;
  openFeedback?(url: string): Promise<void>;
}

export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try { return await window.__TAURI__!.core.invoke<T>(command, args); }
  catch (error) { throw error instanceof Error ? error : new Error(String(error)); }
}

export const desktop: DesktopBridge | undefined = window.__TAURI__ ? {
  read: () => invoke('read_workspace'),
  write: (revision, workspace) => invoke('write_workspace', { revision, workspace }),
  openDataFolder: async () => { await invoke<void>('open_data_folder'); return ''; },
} : window.examDesktop;

export const emptyData = (): AppData => ({ version: 1, revision: 0, subjects: [], history: [], active: null });
let database: IDBDatabase;
export async function openStorage(): Promise<void> {
  if (desktop) return;
  database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('exam-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('data');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Hãy đóng tab Exam Studio cũ rồi tải lại.'));
  });
  database.onversionchange = () => database.close();
}
export async function readData(): Promise<AppData> {
  if (desktop) return desktop.read();
  return new Promise((resolve, reject) => {
    const request = database.transaction('data', 'readonly').objectStore('data').get('workspace');
    request.onsuccess = () => resolve(request.result ?? emptyData());
    request.onerror = () => reject(request.error);
  });
}
// The read-modify-write happens in one IndexedDB transaction, including across browser tabs.
export async function updateData(change: (data: AppData) => void): Promise<AppData> {
  if (desktop) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const data = await desktop.read();
      const revision = data.revision;
      change(data);
      data.revision = revision + 1;
      if (await desktop.write(revision, data)) return desktop.read();
    }
    throw new Error('Dữ liệu vừa thay đổi. Hãy thử lại.');
  }
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('data', 'readwrite');
    const store = transaction.objectStore('data');
    const request = store.get('workspace');
    let data: AppData;
    let error: unknown;
    request.onsuccess = () => {
      try {
        data = request.result ?? emptyData();
        change(data);
        data.revision++;
        store.put(data, 'workspace');
      } catch (caught) { error = caught; transaction.abort(); }
    };
    transaction.oncomplete = () => resolve(data);
    transaction.onabort = () => reject(error ?? transaction.error ?? new Error('Không thể lưu dữ liệu.'));
    transaction.onerror = () => { error ??= transaction.error; };
  });
}
