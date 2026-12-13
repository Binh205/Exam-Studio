import type { CustomFont } from './types';

export interface FontOption {
  id: string;
  name: string;
  family: string;
  cssValue: string;
  builtin: boolean;
}

export const BUILTIN_FONTS: FontOption[] = [
  { id: 'inter', name: 'Inter (Mặc định)', family: 'Inter', cssValue: "'Inter', system-ui, sans-serif", builtin: true },
  { id: 'arial', name: 'Arial', family: 'Arial', cssValue: 'Arial, Helvetica, sans-serif', builtin: true },
  { id: 'segoe-ui', name: 'Segoe UI', family: 'Segoe UI', cssValue: "'Segoe UI', system-ui, sans-serif", builtin: true },
  { id: 'roboto', name: 'Roboto', family: 'Roboto', cssValue: "Roboto, 'Segoe UI', Arial, sans-serif", builtin: true },
  { id: 'times-new-roman', name: 'Times New Roman', family: 'Times New Roman', cssValue: "'Times New Roman', Times, serif", builtin: true },
  { id: 'georgia', name: 'Georgia', family: 'Georgia', cssValue: "Georgia, 'Times New Roman', serif", builtin: true },
  { id: 'tahoma', name: 'Tahoma', family: 'Tahoma', cssValue: 'Tahoma, Geneva, sans-serif', builtin: true },
  { id: 'verdana', name: 'Verdana', family: 'Verdana', cssValue: 'Verdana, Geneva, sans-serif', builtin: true },
];

export const DEFAULT_FONT_FAMILY = 'Inter';
const loadedCustomFonts = new Set<string>();

export function quoteFontFamily(family: string): string {
  const clean = family.replace(/["'\\;{}<>]/g, '').trim();
  if (!clean) return 'Inter';
  return /\s/.test(clean) ? `'${clean}'` : clean;
}

export function allFontOptions(customFonts: CustomFont[] = []): FontOption[] {
  const seen = new Set(BUILTIN_FONTS.map(font => font.family.toLowerCase()));
  const extras: FontOption[] = [];
  for (const font of customFonts) {
    const key = font.family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    extras.push({
      id: font.id,
      name: font.name,
      family: font.family,
      cssValue: `${quoteFontFamily(font.family)}, Inter, system-ui, sans-serif`,
      builtin: false,
    });
  }
  return [...BUILTIN_FONTS, ...extras];
}

export function resolveFontCss(family: string | undefined, customFonts: CustomFont[] = []): string {
  const target = (family || DEFAULT_FONT_FAMILY).trim();
  const match = allFontOptions(customFonts).find(font => font.family.toLowerCase() === target.toLowerCase());
  if (match) return match.cssValue;
  return `${quoteFontFamily(target)}, Inter, system-ui, sans-serif`;
}

export async function registerCustomFonts(customFonts: CustomFont[] = []): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  for (const font of customFonts) {
    if (font.source !== 'file' || !font.dataUrl) continue;
    const key = `${font.id}:${font.family}`;
    if (loadedCustomFonts.has(key)) continue;
    try {
      const face = new FontFace(font.family, `url(${font.dataUrl})`);
      await face.load();
      document.fonts.add(face);
      loadedCustomFonts.add(key);
    } catch {
      // Ignore corrupt or unsupported font data without blocking app startup.
    }
  }
}

export function applyAppFont(family: string | undefined, customFonts: CustomFont[] = []): void {
  if (typeof document === 'undefined') return;
  const css = resolveFontCss(family, customFonts);
  document.documentElement.style.setProperty('--font-app', css);
}

export function validateCustomFont(font: unknown): font is CustomFont {
  if (!font || typeof font !== 'object') return false;
  const item = font as Record<string, unknown>;
  if (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 80) return false;
  if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 80) return false;
  if (typeof item.family !== 'string' || !item.family.trim() || item.family.length > 80) return false;
  if (item.source !== 'system' && item.source !== 'file') return false;
  if (item.source === 'file') {
    if (typeof item.dataUrl !== 'string' || !/^data:(font\/[a-z0-9.+-]+|application\/(font-woff2?|octet-stream|x-font-ttf|x-font-otf|vnd\.ms-fontobject));base64,/i.test(item.dataUrl)) {
      return false;
    }
  } else if (item.dataUrl !== undefined) {
    return false;
  }
  return true;
}

export function sanitizeFontName(raw: string): string {
  return raw.replace(/["'\\;{}<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}
