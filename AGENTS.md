# Exam Studio — Workspace Rules

## Automatic Versioning Rule (`MAJOR.[0..9].[0..9]`)

Whenever any code change, bug fix, or feature update is built for release, packaged, or pushed to GitHub after a previous version has already been built/tagged:

1. **Always bump the version automatically** — never reuse or force-overwrite an existing release version/tag (Tauri's in-app updater only installs updates with a strictly higher version number).
2. **Version format and rollover (`number.[0..9].[0..9]`)**:
   - Both `MINOR` and `PATCH` are strictly in the range `0..9`.
   - Default increment: `PATCH + 1` (e.g. `0.5.2` → `0.5.3`).
   - When `PATCH` is `9`: reset `PATCH` to `0` and increment `MINOR` (e.g. `0.5.9` → `0.6.0`).
   - When `MINOR` is `9` and `PATCH` is `9`: reset `MINOR` and `PATCH` to `0` and increment `MAJOR` (e.g. `0.9.9` → `1.0.0`).
3. **Files that MUST stay in sync on every version bump**:
   - `package.json` (`"version"`)
   - `src-tauri/tauri.conf.json` (`"version"`)
   - `src-tauri/Cargo.toml` (`version`)
   - `src-tauri/Cargo.lock` (auto-synced by `cargo update --workspace --offline --manifest-path src-tauri/Cargo.toml`)
   - `CHANGELOG.md` (add a new dated section for the new version)
4. **Release packaging**:
   - Run `scripts/package-update.ps1` to generate the signed Windows installer and updater manifest in `release/update-v<version>/`.
   - Commit the version bump and create/push a new annotated Git tag `v<version>`.

## UI Motion & Transition Rule (`0.5s` Default)

- Use **`0.5s`** (with smooth easing `cubic-bezier(0.22, 1, 0.36, 1)`) as the default duration for layout and panel transitions across the app (slide drawers, collapsible panels/passages, split-pane expand/collapse, icon rotations, etc.) so users can comfortably follow state changes.
- Toggle visual state via CSS classes directly on live DOM nodes (instead of replacing `innerHTML`) whenever animating expand/collapse transitions, and temporarily disable transition during active pointer drag/resize so resizing tracks the cursor 1:1.
