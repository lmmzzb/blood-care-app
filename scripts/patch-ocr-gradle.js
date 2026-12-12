/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');

// AGP 9.x removed `targetSdk` from LibraryExtension.defaultConfig; remove it from @react-native-ocr/core if present.
const targetFile = path.join(
  __dirname,
  '..',
  'node_modules',
  '@react-native-ocr',
  'core',
  'android',
  'build.gradle.kts'
);

if (fs.existsSync(targetFile)) {
  const original = fs.readFileSync(targetFile, 'utf8');
  const targetLine = /^\s*targetSdk\s*=\s*\(getExtOrDefault\("targetSdkVersion",\s*34\)\s*as\s*Number\)\.toInt\(\)\r?\n/m;
  if (targetLine.test(original)) {
    fs.writeFileSync(targetFile, original.replace(targetLine, ''), 'utf8');
    console.log('[patch-ocr-gradle] Removed deprecated targetSdk from @react-native-ocr/core build.gradle.kts');
  }
}
