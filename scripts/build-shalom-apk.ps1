# Builds the "Shalom POS" APK: the POS app pointed at our own server instead of Supabase.
# It installs next to the CrunchNum app (package com.alphaor05.crunchnum.shalom).
#
# Usage (PowerShell, from the project folder):
#   powershell -ExecutionPolicy Bypass -File scripts\build-shalom-apk.ps1
#
# Server address and key come from .env.shalom.local (not in git).
# The finished APK is copied to dist-apk\ShalomPOS-<version>.apk

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$settings = Join-Path $root '.env.shalom.local'
if (-not (Test-Path $settings)) { throw "Missing $settings (EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY, EXPO_PUBLIC_REALTIME)" }

# Variables already set in the environment win over the .env file (Supabase), so set them here.
foreach ($line in Get-Content $settings) {
  if ($line -match '^\s*(EXPO_PUBLIC_[A-Z_]+)\s*=\s*(.*)$') {
    Set-Item -Path "Env:$($Matches[1])" -Value $Matches[2].Trim()
  }
}
if (-not $env:EXPO_PUBLIC_SUPABASE_URL) { throw 'EXPO_PUBLIC_SUPABASE_URL is not set in .env.shalom.local' }

if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$env:Path = "C:\Program Files\nodejs;$env:Path"
$env:NODE_ENV = 'production'

Write-Host "Building Shalom POS against $env:EXPO_PUBLIC_SUPABASE_URL"

# The native (C++) build makes file names longer than Windows' 260-character limit when the
# project sits deep in the user folder. Build through a short drive letter that points at the
# project (nothing is moved or copied), and remove it again afterwards.
$drive = (68..90 | ForEach-Object { [char]$_ + ':' } | Where-Object { -not (Test-Path "$_\") } | Select-Object -Last 1)
if (-not $drive) { throw 'No free drive letter for the short build path' }
# Map the parent folder, not the project itself: Expo's tools look for package.json in the
# folders above android\ and never check a drive's top folder.
$parent = Split-Path -Parent $root
$leaf = Split-Path -Leaf $root
subst $drive $parent
if ($LASTEXITCODE -ne 0) { throw "Could not map $drive to $parent" }
Write-Host "Building from $drive\$leaf (short path for $root)"
Push-Location "$drive\$leaf\android"
try {
  # Tablets are ARM; skipping the x86 emulator builds makes this much faster.
  & .\gradlew.bat assembleShalom '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a' --no-daemon
  if ($LASTEXITCODE -ne 0) { throw "Gradle build failed ($LASTEXITCODE)" }
} finally {
  Pop-Location
  subst $drive /D
}

$apk = Get-ChildItem 'android\app\build\outputs\apk\shalom\*.apk' | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $apk) { throw 'No APK was produced' }

# Check the app inside really points at our server and not at Supabase.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($apk.FullName)
try {
  $entry = $zip.Entries | Where-Object { $_.FullName -eq 'assets/index.android.bundle' }
  $reader = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::GetEncoding('ISO-8859-1'))
  $bundle = $reader.ReadToEnd(); $reader.Close()
} finally { $zip.Dispose() }
$host1 = ([Uri]$env:EXPO_PUBLIC_SUPABASE_URL).Host
if (-not $bundle.Contains($host1)) { throw "The built app does not contain $host1" }
if ($bundle.Contains('uxbcdnofumukytzjhrrz')) { throw 'The built app still contains the Supabase project address' }

$version = (Get-Content app.json -Raw | ConvertFrom-Json).expo.version
New-Item -ItemType Directory -Force dist-apk | Out-Null
$out = Join-Path $root "dist-apk\ShalomPOS-$version.apk"
Copy-Item $apk.FullName $out -Force
Write-Host "OK: $out ($([math]::Round((Get-Item $out).Length / 1MB, 1)) MB), points at $host1"
