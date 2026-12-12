/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const androidDir = path.join(projectRoot, 'android');
const toolchainDir = path.resolve(projectRoot, '..', 'android-toolchain');
const sdkDir = path.join(toolchainDir, 'android-sdk');
const cmakeStagingDir = path.resolve(projectRoot, '..', 'c').replace(/\\/g, '/');

// 1. Ensure @react-native-ocr/core AGP 9 fix is applied
require('./patch-ocr-gradle');

if (!fs.existsSync(androidDir)) {
  throw new Error(
    'android/ directory not found. Run "npx expo prebuild --platform android" first.'
  );
}

// 2. Ensure android/local.properties points to sibling android-toolchain/android-sdk
const localPropsPath = path.join(androidDir, 'local.properties');
const escapedSdkDir = sdkDir.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
const desiredLocalProps = `sdk.dir=${escapedSdkDir}\n`;
if (!fs.existsSync(localPropsPath) || fs.readFileSync(localPropsPath, 'utf8') !== desiredLocalProps) {
  fs.writeFileSync(localPropsPath, desiredLocalProps, 'utf8');
  console.log('[sync-android-config] Updated android/local.properties');
}

// 3. Ensure android/gradle.properties has minSdkVersion=26, supported ABIs, and Gradle heap
const gradlePropsPath = path.join(androidDir, 'gradle.properties');
if (fs.existsSync(gradlePropsPath)) {
  let gp = fs.readFileSync(gradlePropsPath, 'utf8');
  const original = gp;

  gp = gp.replace(
    /^org\.gradle\.jvmargs=.*$/m,
    'org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1024m'
  );
  gp = gp.replace(
    /^reactNativeArchitectures=.*$/m,
    'reactNativeArchitectures=arm64-v8a,x86_64'
  );
  if (/^android\.minSdkVersion=/m.test(gp)) {
    gp = gp.replace(/^android\.minSdkVersion=.*$/m, 'android.minSdkVersion=26');
  } else {
    gp = gp.replace(
      /^reactNativeArchitectures=.*$/m,
      'reactNativeArchitectures=arm64-v8a,x86_64\nandroid.minSdkVersion=26'
    );
  }

  if (gp !== original) {
    fs.writeFileSync(gradlePropsPath, gp, 'utf8');
    console.log('[sync-android-config] Updated android/gradle.properties');
  }
}

// 4. Ensure android/app/build.gradle has Windows short CMake object path & staging dir
const appBuildGradlePath = path.join(androidDir, 'app', 'build.gradle');
if (fs.existsSync(appBuildGradlePath)) {
  let bg = fs.readFileSync(appBuildGradlePath, 'utf8');
  const original = bg;

  if (!bg.includes('-DCMAKE_OBJECT_PATH_MAX=230')) {
    bg = bg.replace(
      /(buildConfigField\s+"String",\s+"REACT_NATIVE_RELEASE_LEVEL"[^\r\n]*\r?\n\s*\})/,
      `$1\n    externalNativeBuild {\n        cmake {\n            buildStagingDirectory file("${cmakeStagingDir}")\n        }\n    }`
    );
    bg = bg.replace(
      /(buildConfigField\s+"String",\s+"REACT_NATIVE_RELEASE_LEVEL"[^\r\n]*)/,
      `$1\n        externalNativeBuild {\n            cmake {\n                arguments "-DCMAKE_OBJECT_PATH_MAX=230"\n            }\n        }`
    );
  }

  if (bg !== original) {
    fs.writeFileSync(appBuildGradlePath, bg, 'utf8');
    console.log('[sync-android-config] Updated android/app/build.gradle');
  }
}

// 5. Ensure android/app/proguard-rules.pro ignores optional MMKV reference in background-downloader
const proguardPath = path.join(androidDir, 'app', 'proguard-rules.pro');
if (fs.existsSync(proguardPath)) {
  const pg = fs.readFileSync(proguardPath, 'utf8');
  if (!pg.includes('-dontwarn com.tencent.mmkv.**')) {
    const suffix = pg.endsWith('\n') ? '' : '\n';
    fs.writeFileSync(
      proguardPath,
      `${pg}${suffix}# @kesha-antonov/react-native-background-downloader optional MMKV reference\n-dontwarn com.tencent.mmkv.**\n`,
      'utf8'
    );
    console.log('[sync-android-config] Updated android/app/proguard-rules.pro');
  }
}
