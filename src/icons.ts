/**
 * Centralized SVG icon registry for Exam Studio.
 * All UI modules should import `icon()` from here to keep stroke weight,
 * viewBox, and visual language consistent across the entire app.
 */
export const ICON_PATHS = {
  // Navigation & Primary Views
  setup: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h4"/>',
  feedback: '<path d="M4 5h16v11H9l-5 4zM8 9h8m-8 3h5"/>',
  bank: '<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v15c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v15"/>',
  library: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  shelf: '<rect x="3" y="4" width="4" height="16" rx="0.8"/><rect x="9" y="6" width="4" height="14" rx="0.8"/><path d="M13.8 7.5 17.3 6.5 20.8 19 17.2 20Z"/><path d="M2 20h20"/>',
  history: '<path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2"/>',
  dashboard: '<path d="M3 3v18h18M6 15l5-5 4 2 5-7"/>',

  // Common CRUD & Row Actions (Bank, Barem, Library)
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M4.8 15.6C3.1 14 2 12 2 12s3.5-7 10-7c1.4 0 2.7.3 3.9.8"/><path d="M19.2 8.4C20.9 10 22 12 22 12s-3.5 7-10 7c-1.4 0-2.7-.3-3.9-.8"/><path d="M9.3 13.3a3 3 0 0 1 4-4"/><path d="M14.7 10.7a3 3 0 0 1-4 4"/><path d="M4 20 20 4"/>',
  editSquare: '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/>',
  edit: '<path d="m16 3 5 5L9 20H4v-5zM13 6l5 5"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',

  // Transfer, Study Pack & Content Types
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  sparkle: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  mindmap: '<circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M7.5 12h4.5c1.5 0 2-6 4.5-6M12 12c1.5 0 2 6 4.5 6"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  exam: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  errorLog: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="12" x2="12" y2="15.5"/><line x1="12" y1="18.2" x2="12.01" y2="18.2"/>',

  // Controls, Layout & Theme
  play: '<path d="m9 5 11 7-11 7z"/>',
  flag: '<path d="M5 21V4c5-4 9 4 14 0v11c-5 4-9-4-14 0"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  chevronUp: '<path d="m18 15-6-6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6" stroke-width="2.2"/>',
  sort: '<path d="M4 7h12M4 12h9M4 17h6m9-13v16m-3-3 3 3 3-3"/>',
  panelLeftClose: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18"/><path d="m15 9-3 3 3 3"/>',
  panelLeftOpen: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18"/><path d="m13 9 3 3-3 3"/>',
  panelRightClose: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15 3v18"/><path d="m9 9 3 3-3 3"/>',
  panelRightOpen: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15 3v18"/><path d="m11 9-3 3 3 3"/>',
  tocList: '<circle cx="4.5" cy="6.5" r="1.4" fill="currentColor" stroke="none"/><line x1="9" y1="6.5" x2="20" y2="6.5" stroke-width="2.1"/><circle cx="4.5" cy="12" r="1.4" fill="currentColor" stroke="none"/><line x1="9" y1="12" x2="20" y2="12" stroke-width="2.1"/><circle cx="4.5" cy="17.5" r="1.4" fill="currentColor" stroke="none"/><line x1="9" y1="17.5" x2="20" y2="17.5" stroke-width="2.1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
} as const;

export type IconName = keyof typeof ICON_PATHS;

export function icon(name: string, className = ''): string {
  const path = ICON_PATHS[name as IconName] ?? ICON_PATHS.setup;
  const cls = className ? ` class="${className}"` : '';
  return `<svg aria-hidden="true"${cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
}

export function emptyBoxIllustration(className = ''): string {
  const cls = className ? ` class="${className}"` : '';
  return `<svg aria-hidden="true"${cls} viewBox="0 0 80 68" fill="none">
    <polygon points="16,25 40,17 64,25 40,33" fill="color-mix(in srgb, var(--primary) 10%, var(--soft))"/>
    <polygon points="16,33 40,41 40,60 16,52" fill="color-mix(in srgb, var(--primary) 14%, var(--surface))"/>
    <polygon points="40,41 64,33 64,52 40,60" fill="color-mix(in srgb, var(--primary) 22%, var(--surface))"/>
    <path d="M16 36v16l24 8 24-8V36M40 33v27M16 25l24-8 24 8M40 17v16" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <polygon points="16,25 40,33 35,44 11,36" fill="color-mix(in srgb, var(--primary) 10%, var(--surface))" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="40,33 64,25 69,36 45,44" fill="color-mix(in srgb, var(--primary) 16%, var(--surface))" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="28" cy="20" r="11" fill="var(--surface)" stroke="currentColor" stroke-width="2"/>
    <line x1="28" y1="14.5" x2="28" y2="21.2" stroke="var(--primary)" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="28" cy="25.2" r="1.5" fill="var(--primary)"/>
  </svg>`;
}
