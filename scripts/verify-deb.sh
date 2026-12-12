#!/usr/bin/env bash
set -euo pipefail
artifact=${1:?Provide the .deb path}
test "$(dpkg-deb -f "$artifact" Package)" = exam-studio
test "$(dpkg-deb -f "$artifact" Architecture)" = amd64
dpkg-deb --info "$artifact"
test -x /usr/bin/exam-studio
desktop=$(dpkg -L exam-studio | sed -n '/\/applications\/.*\.desktop$/p')
test -n "$desktop"
desktop-file-validate "$desktop"
test -s /usr/share/icons/hicolor/256x256/apps/exam-studio.png
while IFS= read -r library; do
  case "$library" in
    /usr/bin/exam-studio|*.so)
      if ldd "$library" | grep 'not found'; then
        echo "Missing runtime library for $library" >&2
        exit 1
      fi
      ;;
  esac
done < <(dpkg -L exam-studio)

# Isolate the smoke test from all real user data, including paths with spaces and Unicode.
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export EXAM_STUDIO_DATA_DIR="$scratch/Dữ liệu kiểm thử"
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export GDK_BACKEND=x11
export LIBGL_ALWAYS_SOFTWARE=1
# Do not disable WebKit sandboxing. A sandbox failure must fail this test.
dbus-run-session -- xvfb-run -a bash -c '
  set -euo pipefail
  exam-studio > "$EXAM_STUDIO_DATA_DIR.log" 2>&1 &
  app_pid=$!
  trap '\''kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true'\'' EXIT
  for attempt in $(seq 1 60); do
    kill -0 "$app_pid" || { cat "$EXAM_STUDIO_DATA_DIR.log"; exit 1; }
    if python3 -c '\''import os, sqlite3
from pathlib import Path
p = Path(os.environ["EXAM_STUDIO_DATA_DIR"]) / "exam-studio.sqlite3"
assert p.is_file()
with sqlite3.connect(p.as_uri() + "?mode=ro", uri=True) as db:
    assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    assert db.execute("SELECT revision FROM workspace WHERE id=1").fetchone() is not None
'\'' 2>/dev/null; then
      echo "Native app opened and initialized SQLite in an isolated Unicode path."
      exit 0
    fi
    sleep 1
  done
  cat "$EXAM_STUDIO_DATA_DIR.log"
  echo "Timed out waiting for the native app to initialize SQLite" >&2
  exit 1
'
