param([string]$ReleaseNotes = '')

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$config = Get-Content -LiteralPath (Join-Path $project 'src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json
$version = $config.version
$filename = "Exam-Studio-$version-Windows-x64-setup.exe"
$hostInfo = & rustc -vV
if ($hostInfo -notcontains 'host: x86_64-pc-windows-msvc') { throw 'Run this script with the Rust Windows x64 MSVC toolchain.' }

$previousKey = $env:TAURI_SIGNING_PRIVATE_KEY
$previousPassword = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
Push-Location -LiteralPath $project
try {
  if (-not $env:TAURI_SIGNING_PRIVATE_KEY) {
    $keyDir = Join-Path $env:LOCALAPPDATA 'Exam Studio Signing'
    $keyFile = Join-Path $keyDir 'updater.key'
    $publicKeyFile = "$keyFile.pub"
    $passwordFile = Join-Path $keyDir 'updater-password.dpapi'
    if (!(Test-Path -LiteralPath $keyFile) -or !(Test-Path -LiteralPath $passwordFile)) {
      throw 'Set TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD for the existing updater key.'
    }
    if ((Get-Content -LiteralPath $publicKeyFile -Raw).Trim() -ne $config.plugins.updater.pubkey) {
      throw 'The local signing key does not match tauri.conf.json.'
    }
    $secret = Get-Content -LiteralPath $passwordFile | ConvertTo-SecureString
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [Net.NetworkCredential]::new('', $secret).Password
    $env:TAURI_SIGNING_PRIVATE_KEY = $keyFile
  }

  & cargo update --workspace --offline --manifest-path 'src-tauri/Cargo.toml'
  if ($LASTEXITCODE -ne 0) { throw "Cargo lock sync failed with exit code $LASTEXITCODE." }

  $localTauri = Join-Path $project 'node_modules\.bin\tauri.cmd'
  if (Test-Path -LiteralPath $localTauri) {
    & $localTauri build --bundles nsis --ci --config 'src-tauri/tauri.release.conf.json' -- --locked
  } else {
    & cargo tauri build --bundles nsis --ci --config 'src-tauri/tauri.release.conf.json' -- --locked
  }
  if ($LASTEXITCODE -ne 0) { throw "Tauri bundle failed with exit code $LASTEXITCODE." }

  $target = (& cargo metadata --manifest-path src-tauri/Cargo.toml --format-version 1 --no-deps --locked | ConvertFrom-Json).target_directory
  if ($LASTEXITCODE -ne 0 -or !$target) { throw 'Could not locate Cargo target directory.' }
  $bundle = Join-Path $target "release/bundle/nsis/$($config.productName)_${version}_x64-setup.exe"
  $signature = (Get-Content -LiteralPath "$bundle.sig" -Raw).Trim()
  if (!$signature) { throw 'Updater signature is empty.' }
  $signedText = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($signature))
  if ($signedText -notmatch "(?m)^trusted comment:.*\tversion:$([regex]::Escape($version))\r?$") {
    throw 'The updater signature does not bind the version. Use Tauri CLI 2.13.0 or newer.'
  }
  $staging = Join-Path $project "release/update-v$version"
  New-Item -ItemType Directory -Force -Path $staging | Out-Null
  Copy-Item -LiteralPath $bundle -Destination (Join-Path $staging $filename)
  Copy-Item -LiteralPath "$bundle.sig" -Destination (Join-Path $staging "$filename.sig")
  $releaseUrl = $config.plugins.updater.endpoints[0] -replace '/latest/download/latest\.json$', "/download/v$version/$filename"
  $manifest = @{
    version = $version
    notes = $ReleaseNotes
    pub_date = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
    platforms = @{ 'windows-x86_64' = @{ signature = $signature; url = $releaseUrl } }
  } | ConvertTo-Json -Depth 5
  [IO.File]::WriteAllText((Join-Path $staging 'latest.json'), $manifest, [Text.UTF8Encoding]::new($false))
  Write-Host "Ready for GitHub Release v${version}: $staging"
} finally {
  $env:TAURI_SIGNING_PRIVATE_KEY = $previousKey
  $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $previousPassword
  Pop-Location
}
