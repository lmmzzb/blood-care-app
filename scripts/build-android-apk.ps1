param(
  [switch]$Fast,
  [switch]$Arm64Only
)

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

$AndroidDir = Join-Path $ProjectRoot 'android'
$HasAndroidDir = Test-Path $AndroidDir

if ($Fast) {
  if (-not $HasAndroidDir) {
    throw 'android/ directory not found. Cannot run fast incremental build; run "npm run apk" first.'
  }
  if (-not (Test-Path (Join-Path $AndroidDir 'local.properties'))) {
    & node (Join-Path $PSScriptRoot 'sync-android-config.js')
    if ($LASTEXITCODE -ne 0) {
      exit $LASTEXITCODE
    }
  }
} else {
  if (-not $HasAndroidDir) {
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
}

$GradleArgs = @('assembleRelease', '--console=plain')
if ($Fast) {
  # Reuse Gradle daemon & build cache, and skip release lint for faster local JS/TS iteration
  $GradleArgs += @('--daemon', '--build-cache', '-x', 'lintVitalAnalyzeRelease', '-x', 'lintVitalReportRelease', '-x', 'lintVitalRelease')
} else {
  $GradleArgs += '--no-daemon'
}
if ($Arm64Only) {
  $GradleArgs += '-PreactNativeArchitectures=arm64-v8a'
}

Push-Location $AndroidDir
try {
  & .\gradlew.bat @GradleArgs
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
