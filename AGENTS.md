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
   - Commit the version bump on the active `feature/*` / `fix/*` / `chore/*` branch, merge via PR into `dev` and then `main`, and create/push the annotated Git tag `v<version>` on `main` (see Git Branching Rule below).

## Git Branching & PR Workflow Rule (`feature/* → dev → main`)

Always follow [docs/GIT_WORKFLOW.md](docs/GIT_WORKFLOW.md):

1. **NEVER commit or push directly to `dev` or `main`** (even if the local Git credentials have admin bypass on GitHub Rulesets).
2. **Always branch from `dev`** before committing any change, using a valid branch prefix accepted by CI (`Branch Policy`):
   - `feature/*`, `fix/*`, `bugfix/*`, `hotfix/*`, `chore/*`, `docs/*`, `refactor/*`, `test/*`.
3. **Push the working branch** (`git push -u origin <branch>`) so changes go through a **Pull Request → `dev`** with all CI checks green (`Branch Policy`, `Build & Unit Tests`, `Rust Check & Tests`).
4. **Release promotion (`dev → main`)**:
   - Only merge into `main` via a PR originating from `dev`.
   - Create and push release tags (`v<version>`) on `main` after the `dev → main` PR is merged (unless the user explicitly instructs otherwise).

## UI Motion & Transition Rule (`0.5s` Default)

- Use **`0.5s`** (with smooth easing `cubic-bezier(0.22, 1, 0.36, 1)`) as the default duration for layout and panel transitions across the app (slide drawers, collapsible panels/passages, split-pane expand/collapse, icon rotations, etc.) so users can comfortably follow state changes.
- Toggle visual state via CSS classes directly on live DOM nodes (instead of replacing `innerHTML`) whenever animating expand/collapse transitions, and temporarily disable transition during active pointer drag/resize so resizing tracks the cursor 1:1.
