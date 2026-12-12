$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$ToolchainRoot = Join-Path (Split-Path -Parent $ProjectRoot) 'android-toolchain'

$env:JAVA_HOME = Join-Path $ToolchainRoot 'jdk-17'
$env:ANDROID_HOME = Join-Path $ToolchainRoot 'android-sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:GRADLE_USER_HOME = Join-Path $ToolchainRoot 'gradle-home'
$env:PATH = "$($env:JAVA_HOME)\bin;$($env:ANDROID_HOME)\platform-tools;$($env:PATH)"

if (-not (Test-Path $env:JAVA_HOME)) {
  throw "Missing JDK 17 at $($env:JAVA_HOME)"
}
if (-not (Test-Path $env:ANDROID_HOME)) {
  throw "Missing Android SDK at $($env:ANDROID_HOME)"
}

if (-not (Test-Path (Join-Path $ProjectRoot 'android'))) {
  Write-Host '[build-android-apk] android/ not found, running expo prebuild...'
  Push-Location $ProjectRoot
  try {
    & npx.cmd expo prebuild --platform android --no-install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Pop-Location
  }
}

& node (Join-Path $PSScriptRoot 'sync-android-config.js')
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

Push-Location (Join-Path $ProjectRoot 'android')
try {
  .\gradlew.bat assembleRelease --no-daemon --console=plain
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
} finally {
  Pop-Location
}

$ApkPath = Join-Path $ProjectRoot 'android\app\build\outputs\apk\release\app-release.apk'
if (Test-Path $ApkPath) {
  $Item = Get-Item $ApkPath
  Write-Host "APK built: $($Item.FullName) ($([math]::Round($Item.Length / 1MB, 2)) MB)"
}
