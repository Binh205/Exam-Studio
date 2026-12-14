const MEDIA_PREFIX = 'exam-media://';
const MEDIA_URI_RE = /^exam-media:\/\/([0-9a-f]{64}\.(?:png|jpe?g|webp|gif))$/i;
const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,([a-z\d+/=\s]+)$/i;
const HTTP_RE = /^https?:\/\//i;
const DB_NAME = 'exam-studio-media';
const STORE_NAME = 'images';

const displayUrlCache = new Map<string, string>();
const memoryBlobFallback = new Map<string, Uint8Array>();

function hasTauri(): boolean {
  return typeof window !== 'undefined' && Boolean((window as Window & { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke);
}

async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const api = (window as unknown as { __TAURI__: { core: { invoke: <R>(c: string, a?: Record<string, unknown>) => Promise<R> } } }).__TAURI__;
  return api.core.invoke<T>(command, args);
}

export function isMediaUri(source: string): boolean {
  return MEDIA_URI_RE.test(source.trim());
}

export function mediaFilename(uri: string): string | null {
  const match = uri.trim().match(MEDIA_URI_RE);
  return match ? match[1].toLowerCase() : null;
}

export function mediaMime(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  return 'application/octet-stream';
}

function normalizeExt(raw?: string | null): 'png' | 'jpg' | 'webp' | 'gif' | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^\./, '').toLowerCase();
  if (cleaned === 'png') return 'png';
  if (cleaned === 'jpg' || cleaned === 'jpeg') return 'jpg';
  if (cleaned === 'webp') return 'webp';
  if (cleaned === 'gif') return 'gif';
  return null;
}

function detectImageExt(bytes: Uint8Array): 'png' | 'jpg' | 'webp' | 'gif' | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'gif';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function decodeDataImage(dataUri: string): { bytes: Uint8Array; ext: 'png' | 'jpg' | 'webp' | 'gif' } | null {
  const match = dataUri.trim().match(DATA_IMAGE_RE);
  if (!match) return null;
  const ext = normalizeExt(match[1]);
  if (!ext) return null;
  const binary = atob(match[2].replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, ext };
}

function sha256FallbackHex(data: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(n => n.toString(16).padStart(8, '0')).join('');
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const hash = await crypto.subtle.digest('SHA-256', copy);
      return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch {
      // Fall through to pure JS SHA-256
    }
  }
  return sha256FallbackHex(bytes);
}

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function cacheDisplayBytes(uri: string, filename: string, bytes: Uint8Array): string {
  const existing = displayUrlCache.get(uri);
  if (existing) return existing;
  const mime = mediaMime(filename);
  const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
    ? URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }))
    : `data:${mime};base64,${bytesToBase64(bytes)}`;
  displayUrlCache.set(uri, url);
  return url;
}

export function getCachedMediaUrl(uri: string): string | null {
  return displayUrlCache.get(uri) ?? null;
}

export async function saveMediaBytes(bytes: Uint8Array, hintExt?: string | null): Promise<string> {
  if (!bytes.length) throw new Error('File ảnh rỗng.');
  if (bytes.length > 15 * 1024 * 1024) throw new Error('File ảnh vượt quá giới hạn 15 MB.');
  const ext = detectImageExt(bytes) ?? normalizeExt(hintExt);
  if (!ext) throw new Error('Định dạng ảnh không được hỗ trợ (chỉ hỗ trợ PNG, JPEG, WebP, GIF).');

  if (hasTauri()) {
    const uri = await tauriInvoke<string>('media_save_bytes', { bytes: Array.from(bytes), ext });
    const name = mediaFilename(uri);
    if (name) cacheDisplayBytes(uri, name, bytes);
    return uri;
  }

  const hash = await sha256Hex(bytes);
  const filename = `${hash}.${ext}`;
  const uri = `${MEDIA_PREFIX}${filename}`;
  memoryBlobFallback.set(filename, bytes.slice());
  const db = await openMediaDb();
  if (db) {
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(bytes.slice(), filename);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    });
  }
  cacheDisplayBytes(uri, filename, bytes);
  return uri;
}

export async function readMediaBytes(uri: string): Promise<Uint8Array | null> {
  const filename = mediaFilename(uri);
  if (!filename) return null;

  if (hasTauri()) {
    try {
      const raw = await tauriInvoke<number[]>('media_read_bytes', { name: filename });
      return new Uint8Array(raw);
    } catch {
      return null;
    }
  }

  const mem = memoryBlobFallback.get(filename);
  if (mem) return mem.slice();
  const db = await openMediaDb();
  if (!db) return null;
  return new Promise(resolve => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(filename);
    req.onsuccess = () => {
      db.close();
      const val = req.result;
      if (val instanceof Uint8Array) resolve(val);
      else if (val instanceof ArrayBuffer) resolve(new Uint8Array(val));
      else resolve(null);
    };
    req.onerror = () => { db.close(); resolve(null); };
  });
}

export async function resolveMediaDisplayUrl(uri: string): Promise<string | null> {
  const cached = displayUrlCache.get(uri);
  if (cached) return cached;
  const filename = mediaFilename(uri);
  if (!filename) return null;
  const bytes = await readMediaBytes(uri);
  if (!bytes) return null;
  return cacheDisplayBytes(uri, filename, bytes);
}

export function hydrateMediaImages(root: ParentNode) {
  const images = root.querySelectorAll<HTMLImageElement>('img[data-media-src]');
  for (const img of images) {
    const uri = img.dataset.mediaSrc;
    if (!uri || !isMediaUri(uri)) continue;
    const cached = getCachedMediaUrl(uri);
    if (cached) {
      if (img.src !== cached) img.src = cached;
      continue;
    }
    void resolveMediaDisplayUrl(uri).then(url => {
      if (url && img.dataset.mediaSrc === uri) img.src = url;
    });
  }
}

function lookupZipImage(source: string, zipFiles: Map<string, Uint8Array>, zipJsonDir?: string): { bytes: Uint8Array; ext?: string } | null {
  const cleaned = source.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const candidates = [cleaned];
  if (zipJsonDir) {
    const joined = `${zipJsonDir.replace(/\/+$/, '')}/${cleaned}`;
    const parts: string[] = [];
    for (const part of joined.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') parts.pop();
      else parts.push(part);
    }
    candidates.unshift(parts.join('/'));
  }
  for (const key of candidates) {
    const exact = zipFiles.get(key);
    if (exact) return { bytes: exact, ext: key.split('.').pop() };
  }
  const lowerCandidates = new Set(candidates.map(c => c.toLowerCase()));
  for (const [key, bytes] of zipFiles.entries()) {
    if (lowerCandidates.has(key.toLowerCase())) return { bytes, ext: key.split('.').pop() };
  }
  return null;
}

export interface ImportMediaOptions {
  baseDir?: string;
  zipFiles?: Map<string, Uint8Array>;
  zipJsonDir?: string;
  onProgress?: (done: number, total: number, source: string) => void;
}

export async function importImageSource(source: string, options: ImportMediaOptions = {}): Promise<string> {
  const trimmed = source.trim();
  if (!trimmed || isMediaUri(trimmed) || DATA_IMAGE_RE.test(trimmed)) return trimmed;

  if (options.zipFiles) {
    const found = lookupZipImage(trimmed, options.zipFiles, options.zipJsonDir);
    if (found) return saveMediaBytes(found.bytes, found.ext);
  }

  if (HTTP_RE.test(trimmed)) {
    if (hasTauri()) {
      const uri = await tauriInvoke<string>('media_import_url', { url: trimmed });
      return uri;
    }
    try {
      const response = await fetch(trimmed);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const ct = response.headers.get('content-type') ?? '';
      const ctExt = ct.includes('png') ? 'png' : ct.includes('jpeg') || ct.includes('jpg') ? 'jpg' : ct.includes('webp') ? 'webp' : ct.includes('gif') ? 'gif' : undefined;
      const urlExt = trimmed.split('?')[0].split('.').pop();
      return await saveMediaBytes(bytes, ctExt ?? urlExt);
    } catch {
      // On browser web build, CORS may block fetching external URLs; keep original http(s) URL as fallback.
      return trimmed;
    }
  }

  // Local file path (absolute, file:///, or relative to JSON directory)
  if (hasTauri()) {
    return tauriInvoke<string>('media_import_local', {
      path: trimmed,
      baseDir: options.baseDir ?? null,
    });
  }

  throw new Error(`Không thể tự copy ảnh local “${trimmed}” trên trình duyệt web. Hãy dùng bản Desktop hoặc nạp gói .zip có kèm thư mục images/.`);
}

function extractHtmlImgSrcs(html: string): string[] {
  const srcs: string[] = [];
  const re = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const val = (match[1] ?? match[2] ?? '').trim();
    if (val) srcs.push(val);
  }
  return srcs;
}

function replaceHtmlImgSrcs(html: string, map: Map<string, string>): string {
  return html.replace(/(<img\b[^>]*\bsrc\s*=\s*)(?:"([^"]+)"|'([^']+)')/gi, (full, prefix: string, dq?: string, sq?: string) => {
    const quote = dq !== undefined ? '"' : "'";
    const raw = (dq ?? sq ?? '').trim();
    const replaced = map.get(raw);
    return replaced ? `${prefix}${quote}${replaced}${quote}` : full;
  });
}

/**
 * Resolve & copy all external/local/ZIP image references in a parsed JSON import document
 * into the local media store (`exam-media://<sha256>.<ext>`).
 */
export async function localizeImportPayloadImages(
  parsed: unknown,
  options: ImportMediaOptions = {},
): Promise<{ payload: unknown; importedCount: number }> {
  const items = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions))
      ? (parsed as { questions: unknown[] }).questions
      : null;
  if (!items) return { payload: parsed, importedCount: 0 };

  const cloned = structuredClone(parsed);
  const targetItems = Array.isArray(cloned) ? cloned : (cloned as { questions: unknown[] }).questions;
  const uniqueSources = new Set<string>();
  const collect = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const t = raw.trim();
    if (t && !isMediaUri(t) && !DATA_IMAGE_RE.test(t)) uniqueSources.add(t);
  };
  for (const entry of targetItems) {
    if (!entry || typeof entry !== 'object') continue;
    const q = entry as Record<string, unknown>;
    collect(q.image);
    if (q.images && typeof q.images === 'object' && !Array.isArray(q.images)) {
      const imgs = q.images as Record<string, { src?: unknown }>;
      collect(imgs.image1?.src);
      collect(imgs.image2?.src);
    }
    if (typeof q.question === 'string' && q.question.includes('<img')) extractHtmlImgSrcs(q.question).forEach(collect);
    if (typeof q.explanation === 'string' && q.explanation.includes('<img')) extractHtmlImgSrcs(q.explanation).forEach(collect);
    if (Array.isArray(q.options)) {
      for (const opt of q.options) {
        if (typeof opt === 'string' && opt.includes('<img')) extractHtmlImgSrcs(opt).forEach(collect);
        else if (opt && typeof opt === 'object' && typeof (opt as { text?: unknown }).text === 'string' && (opt as { text: string }).text.includes('<img')) {
          extractHtmlImgSrcs((opt as { text: string }).text).forEach(collect);
        }
      }
    }
  }

  const totalUnique = uniqueSources.size;
  const resolvedCache = new Map<string, string>();
  let importedCount = 0;
  let processedCount = 0;

  const resolveOne = async (raw: string): Promise<string> => {
    const trimmed = raw.trim();
    if (!trimmed || isMediaUri(trimmed) || DATA_IMAGE_RE.test(trimmed)) return trimmed;
    const hit = resolvedCache.get(trimmed);
    if (hit !== undefined) return hit;
    const next = await importImageSource(trimmed, options);
    resolvedCache.set(trimmed, next);
    processedCount++;
    if (next !== trimmed && isMediaUri(next)) importedCount++;
    options.onProgress?.(processedCount, totalUnique, trimmed);
    return next;
  };

  for (const entry of targetItems) {
    if (!entry || typeof entry !== 'object') continue;
    const q = entry as Record<string, unknown>;
    if (typeof q.image === 'string' && q.image.trim()) {
      q.image = await resolveOne(q.image);
    }
    if (q.images && typeof q.images === 'object' && !Array.isArray(q.images)) {
      const imgs = q.images as Record<string, { src?: unknown; caption?: unknown }>;
      for (const slot of ['image1', 'image2']) {
        const img = imgs[slot];
        if (img && typeof img.src === 'string' && img.src.trim()) {
          img.src = await resolveOne(img.src);
        }
      }
    }
    const htmlFields = ['question', 'explanation'] as const;
    for (const field of htmlFields) {
      if (typeof q[field] === 'string' && (q[field] as string).includes('<img')) {
        const srcs = extractHtmlImgSrcs(q[field] as string);
        const map = new Map<string, string>();
        for (const s of srcs) map.set(s, await resolveOne(s));
        q[field] = replaceHtmlImgSrcs(q[field] as string, map);
      }
    }
    if (Array.isArray(q.options)) {
      for (let i = 0; i < q.options.length; i++) {
        const opt = q.options[i];
        if (typeof opt === 'string' && opt.includes('<img')) {
          const srcs = extractHtmlImgSrcs(opt);
          const map = new Map<string, string>();
          for (const s of srcs) map.set(s, await resolveOne(s));
          q.options[i] = replaceHtmlImgSrcs(opt, map);
        } else if (opt && typeof opt === 'object' && typeof (opt as { text?: unknown }).text === 'string' && ((opt as { text: string }).text).includes('<img')) {
          const text = (opt as { text: string }).text;
          const srcs = extractHtmlImgSrcs(text);
          const map = new Map<string, string>();
          for (const s of srcs) map.set(s, await resolveOne(s));
          (opt as { text: string }).text = replaceHtmlImgSrcs(text, map);
        }
      }
    }
  }

  return { payload: cloned, importedCount };
}
