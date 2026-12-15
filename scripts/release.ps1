<#
.SYNOPSIS
  Automated release trigger for Exam Studio (MAJOR.[0..9].[0..9]).

.DESCRIPTION
  Workflow:
    1. Add a new top section in CHANGELOG.md:
         ## dd/MM/yyyy — Exam Studio <new_version>: <Short Title>
         - Bullet 1...
    2. Run: npm run release   (or: .\scripts\release.ps1)

  Or pass -Title "<Short Title>" to auto-bump the next version according to
  AGENTS.md (MAJOR.[0..9].[0..9]) and prepend a new CHANGELOG.md entry.

  The script automatically:
    - Validates version format (MAJOR.[0..9].[0..9]), strict monotonic increase, and unused Git tag
    - Syncs package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock
    - Runs scripts/package-update.ps1 to build & sign the Windows installer + latest.json
    - Commits staged/tracked changes, creates annotated tag v<version>, and pushes branch + tag to GitHub
#>
param(
  [string]$Title = '',
  [string]$Notes = '',
  [switch]$DryRun,
  [switch]$SkipPackage,
  [switch]$NoPush,
  [switch]$IncludeUntracked
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$utf8NoBom = [Text.UTF8Encoding]::new($false)

function Parse-ExamVersion([string]$ver) {
  if ($ver -notmatch '^(\d+)\.([0-9])\.([0-9])$') {
    throw "Phiên bản '$ver' không đúng chuẩn MAJOR.[0..9].[0..9] (ví dụ: 0.5.8, 0.6.0, 1.0.0)."
  }
  return @{
    Major = [int]$Matches[1]
    Minor = [int]$Matches[2]
    Patch = [int]$Matches[3]
    Raw   = $ver
  }
}

function Compare-ExamVersion($a, $b) {
  if ($a.Major -ne $b.Major) { return $a.Major.CompareTo($b.Major) }
  if ($a.Minor -ne $b.Minor) { return $a.Minor.CompareTo($b.Minor) }
  return $a.Patch.CompareTo($b.Patch)
}

function Get-NextExamVersion($cur) {
  $maj = $cur.Major
  $min = $cur.Minor
  $pat = $cur.Patch + 1
  if ($pat -gt 9) {
    $pat = 0
    $min += 1
    if ($min -gt 9) {
      $min = 0
      $maj += 1
    }
  }
  return "$maj.$min.$pat"
}

function Replace-FirstMatch([string]$path, [string]$pattern, [string]$replacement) {
  $content = [IO.File]::ReadAllText($path, $utf8NoBom)
  $regex = [regex]::new($pattern, [Text.RegularExpressions.RegexOptions]::Multiline)
  if (-not $regex.IsMatch($content)) {
    throw "Không tìm thấy trường version để cập nhật trong $path"
  }
  $updated = $regex.Replace($content, $replacement, 1)
  [IO.File]::WriteAllText($path, $updated, $utf8NoBom)
}

Push-Location -LiteralPath $project
try {
  $pkgPath = Join-Path $project 'package.json'
  $tauriConfPath = Join-Path $project 'src-tauri\tauri.conf.json'
  $cargoTomlPath = Join-Path $project 'src-tauri\Cargo.toml'
  $changelogPath = Join-Path $project 'CHANGELOG.md'

  $pkgJson = [IO.File]::ReadAllText($pkgPath, $utf8NoBom) | ConvertFrom-Json
  $currentVer = Parse-ExamVersion $pkgJson.version
  $suggestedNext = Get-NextExamVersion $currentVer

  $changelogRaw = [IO.File]::ReadAllText($changelogPath, $utf8NoBom)
  $topMatch = [regex]::Match(
    $changelogRaw,
    '(?m)^##\s+[^\r\n]*?Exam Studio\s+(\d+\.\d+\.\d+)\s*[:—-]\s*(.+?)\s*$'
  )
  if (-not $topMatch.Success) {
    throw "Không đọc được tiêu đề phiên bản đầu tiên trong CHANGELOG.md (định dạng: '## dd/MM/yyyy — Exam Studio x.y.z: Tiêu đề')."
  }

  $changelogVer = Parse-ExamVersion $topMatch.Groups[1].Value
  $releaseTitle = $topMatch.Groups[2].Value.Trim()
  $prependChangelog = $false

  if ((Compare-ExamVersion $changelogVer $currentVer) -le 0) {
    if ($Title.Trim()) {
      $targetVer = Parse-ExamVersion $suggestedNext
      $releaseTitle = $Title.Trim()
      $prependChangelog = $true
    } else {
      throw @"
CHANGELOG.md hiện vẫn đang ở phiên bản $($changelogVer.Raw) (bằng hoặc thấp hơn package.json $($currentVer.Raw)).
Hãy làm 1 trong 2 cách:
  1) Thêm mục mới cho phiên bản $suggestedNext vào đầu CHANGELOG.md rồi chạy lại script.
  2) Chạy trực tiếp: .\scripts\release.ps1 -Title "Mô tả ngắn bản cập nhật"
"@
    }
  } else {
    $targetVer = $changelogVer
  }

  $version = $targetVer.Raw
  $tagName = "v$version"

  # Check existing Git tag
  $existingTag = & git tag -l $tagName
  if ($existingTag) {
    throw "Git tag '$tagName' đã tồn tại! Không bao giờ ghi đè tag cũ — hãy tăng lên phiên bản cao hơn (gợi ý: $suggestedNext)."
  }

  # Extract release notes body for latest.json
  $releaseNotes = $Notes.Trim()
  if (-not $releaseNotes) {
    if ($prependChangelog) {
      $releaseNotes = $releaseTitle
    } else {
      $afterHeading = $changelogRaw.Substring($topMatch.Index + $topMatch.Length)
      $nextSection = [regex]::Match($afterHeading, '(?m)^##\s+')
      $sectionBody = if ($nextSection.Success) { $afterHeading.Substring(0, $nextSection.Index) } else { $afterHeading }
      $releaseNotes = ($sectionBody -replace '^\s+|\s+$', '')
    }
  }

  Write-Host "=== Exam Studio Auto-Release ===" -ForegroundColor Cyan
  Write-Host "  Phiên bản hiện tại : $($currentVer.Raw)"
  Write-Host "  Phiên bản mới      : $version (tag $tagName)"
  Write-Host "  Tiêu đề            : $releaseTitle"
  Write-Host "  Đóng gói Windows   : $(if ($SkipPackage) { 'Bỏ qua' } else { 'Có (scripts/package-update.ps1)' })"
  Write-Host "  Push lên GitHub    : $(if ($NoPush) { 'Không (-NoPush)' } else { 'Có (branch + tag)' })"

  if ($DryRun) {
    Write-Host "`n[DryRun] Kiểm tra hợp lệ! Chưa ghi file hay push lên GitHub." -ForegroundColor Yellow
    exit 0
  }

  # 1. Prepend CHANGELOG.md if -Title was passed
  if ($prependChangelog) {
    $today = Get-Date -Format 'dd/MM/yyyy'
    $bullet = if ($Notes.Trim()) { "- $($Notes.Trim())" } else { "- $releaseTitle" }
    $newBlock = "## $today — Exam Studio ${version}: $releaseTitle`n`n$bullet`n`n"
    $updatedChangelog = $changelogRaw.Insert($topMatch.Index, $newBlock)
    [IO.File]::WriteAllText($changelogPath, $updatedChangelog, $utf8NoBom)
    Write-Host "[1/5] Đã thêm mục $version vào CHANGELOG.md" -ForegroundColor Green
  } else {
    Write-Host "[1/5] Dùng mục $version đã soạn sẵn trong CHANGELOG.md" -ForegroundColor Green
  }

  # 2. Sync version across package.json, tauri.conf.json, Cargo.toml
  Replace-FirstMatch $pkgPath '("version"\s*:\s*")[^"]+(")' "`${1}$version`${2}"
  Replace-FirstMatch $tauriConfPath '("version"\s*:\s*")[^"]+(")' "`${1}$version`${2}"
  Replace-FirstMatch $cargoTomlPath '(^version\s*=\s*")[^"]+(")' "`${1}$version`${2}"
  Write-Host "[2/5] Đã đồng bộ version $version vào package.json, tauri.conf.json, Cargo.toml" -ForegroundColor Green

  # 3. Sync Cargo.lock (and package Windows installer if not skipped)
  if ($SkipPackage) {
    & cargo update --workspace --offline --manifest-path 'src-tauri/Cargo.toml'
    if ($LASTEXITCODE -ne 0) { throw "Cargo lock sync thất bại (exit $LASTEXITCODE)." }
    Write-Host "[3/5] Đã đồng bộ Cargo.lock (bỏ qua đóng gói Windows)" -ForegroundColor Yellow
  } else {
    Write-Host "[3/5] Đang đồng bộ Cargo.lock và đóng gói bản cài Windows ký số..." -ForegroundColor Cyan
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'package-update.ps1') -ReleaseNotes $releaseNotes
    if ($LASTEXITCODE -ne 0) { throw "package-update.ps1 thất bại (exit $LASTEXITCODE)." }
  }

  # 4. Commit & create annotated Git tag
  if ($IncludeUntracked) {
    & git add -A
  } else {
    & git add -u
    & git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock CHANGELOG.md
  }
  if ($LASTEXITCODE -ne 0) { throw 'git add thất bại.' }

  $commitMsg = "Release ${tagName}: $releaseTitle"
  & git commit -m $commitMsg
  if ($LASTEXITCODE -ne 0) { throw 'git commit thất bại.' }

  & git tag -a $tagName -m $commitMsg
  if ($LASTEXITCODE -ne 0) { throw "git tag $tagName thất bại." }
  Write-Host "[4/5] Đã commit và tạo tag $tagName" -ForegroundColor Green

  # 5. Push branch + tag to GitHub
  if (-not $NoPush) {
    & git push origin HEAD
    if ($LASTEXITCODE -ne 0) { throw 'git push branch thất bại.' }
    & git push origin $tagName
    if ($LASTEXITCODE -ne 0) { throw "git push tag $tagName thất bại." }
    Write-Host "[5/5] Đã đẩy branch và tag $tagName lên GitHub!" -ForegroundColor Green
  } else {
    Write-Host "[5/5] Đã bỏ qua git push (-NoPush)." -ForegroundColor Yellow
  }

  $staging = Join-Path $project "release\update-v$version"
  if (Test-Path -LiteralPath $staging) {
    Write-Host "`nHoàn tất! Bộ cài ký số sẵn sàng tại: $staging" -ForegroundColor Cyan
  }
} finally {
  Pop-Location
}
