#!/usr/bin/env bash
set -euo pipefail
artifact=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
target=${2:?Provide a Rust target}
mode=${3:-development}
arch=x86_64
[[ "$target" != aarch64-apple-darwin ]] || arch=arm64
hdiutil verify "$artifact"
mountpoint=$(mktemp -d)
mounted=false
cleanup() {
  if $mounted; then hdiutil detach "$mountpoint"; fi
  rmdir "$mountpoint"
}
trap cleanup EXIT
hdiutil attach "$artifact" -mountpoint "$mountpoint" -readonly -nobrowse
mounted=true
app="$mountpoint/Exam Studio.app"
test -d "$app"
test -L "$mountpoint/Applications"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" = com.examstudio.app
test "$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$app/Contents/Info.plist")" = 13.0
lipo -verify_arch "$arch" "$app/Contents/MacOS/exam-studio"
codesign --verify --deep --strict --verbose=2 "$app"
if [[ "$mode" == signed ]]; then
  spctl --assess --type execute --verbose=2 "$app"
  xcrun stapler validate "$app"
fi
echo "Verified macOS $arch package ($mode). Test launch, import, exam and storage on a real Mac before publishing."
