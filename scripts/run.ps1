param(
  [ValidateSet('desktop', 'desktop:electron', 'dev', 'build', 'preview', 'test', 'install', 'package:win', 'package:mac', 'package:linux', 'package:update')]
  [string]$Action = 'desktop',
  [string]$ReleaseNotes = ''
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$runtime = Get-ChildItem -LiteralPath '.tools' -Directory -Filter 'node-*-win-x64' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($runtime) { $env:PATH = $runtime.FullName + ';' + $env:PATH }
if ($Action -in @('desktop', 'package:win', 'package:mac', 'package:linux', 'package:update')) {
  if (-not (Get-Command cargo.exe -ErrorAction SilentlyContinue)) {
    $cargoBin = Join-Path $env:USERPROFILE '.cargo/bin'
    if (-not (Test-Path -LiteralPath (Join-Path $cargoBin 'cargo.exe'))) {
      $standalone = Get-ChildItem -LiteralPath $env:ProgramFiles -Directory -Filter 'Rust stable MSVC *' -ErrorAction SilentlyContinue |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'bin/cargo.exe') } |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
      if ($standalone) { $cargoBin = Join-Path $standalone.FullName 'bin' }
    }
    if (Test-Path -LiteralPath (Join-Path $cargoBin 'cargo.exe')) { $env:PATH = $cargoBin + ';' + $env:PATH }
  }
  if (Test-Path -LiteralPath 'tauri-tools/bin/cargo-tauri.exe') {
    $env:PATH = (Resolve-Path -LiteralPath 'tauri-tools/bin').Path + ';' + $env:PATH
  }
  if (-not $env:CARGO_HOME -and (Test-Path -LiteralPath 'vendor-config.toml') -and (Test-Path -LiteralPath 'vendor' -PathType Container)) {
    $env:CARGO_HOME = (New-Item -ItemType Directory -Path '.tools/exam-offline-cargo' -Force).FullName
    $env:CARGO_NET_OFFLINE = 'true'
    $vendorPath = (Resolve-Path -LiteralPath 'vendor').Path.Replace('\', '/')
    $cargoConfig = @"
[source.crates-io]
replace-with = "vendored-sources"

[source.vendored-sources]
directory = "$vendorPath"
"@
    [IO.File]::WriteAllText((Join-Path $env:CARGO_HOME 'config.toml'), $cargoConfig, [Text.UTF8Encoding]::new($false))
  }
}
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) { throw 'Can Node.js 24 LTS. Xem huong dan trong readme.md.' }
if ($Action -eq 'install') {
  & $npm.Source ci
} else {
  if (-not (Test-Path -LiteralPath 'node_modules')) {
    & $npm.Source ci
    if ($LASTEXITCODE -ne 0) { throw 'Khong cai duoc dependencies. Kiem tra ket noi mang.' }
  }
  if ($Action -eq 'package:update') {
    & (Join-Path $PSScriptRoot 'package-update.ps1') -ReleaseNotes $ReleaseNotes
  } else {
    & $npm.Source run $Action
  }
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
