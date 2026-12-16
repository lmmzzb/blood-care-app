/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');

const nodeModulesDir = path.join(__dirname, '..', 'node_modules', '@react-native-ocr', 'core');

// 1. AGP 9.x removed `targetSdk` from LibraryExtension.defaultConfig
const gradleFile = path.join(nodeModulesDir, 'android', 'build.gradle.kts');
if (fs.existsSync(gradleFile)) {
  const original = fs.readFileSync(gradleFile, 'utf8');
  const targetLine =
    /^\s*targetSdk\s*=\s*\(getExtOrDefault\("targetSdkVersion",\s*34\)\s*as\s*Number\)\.toInt\(\)\r?\n/m;
  if (targetLine.test(original)) {
    fs.writeFileSync(gradleFile, original.replace(targetLine, ''), 'utf8');
    console.log('[patch-ocr] Removed deprecated targetSdk from @react-native-ocr/core build.gradle.kts');
  }
}

// 2. react-native-executorch@1.0.0 removed PPOCRV6_SMALL.XNNPACK_FP32, which crashes
//    @react-native-ocr/core@0.11.0 during module initialization unless guarded.
for (const relPath of [
  path.join('lib', 'module', 'models.js'),
  path.join('src', 'models.ts'),
]) {
  const modelFile = path.join(nodeModulesDir, relPath);
  if (!fs.existsSync(modelFile)) continue;
  const original = fs.readFileSync(modelFile, 'utf8');
  const patched = original.replace(
    /^\s*XNNPACK_FP32:\s*ppOcrV6\(RNE_PPOCRV6\.XNNPACK_FP32\),?\r?\n/m,
    '        ...(RNE_PPOCRV6?.XNNPACK_FP32 ? { XNNPACK_FP32: ppOcrV6(RNE_PPOCRV6.XNNPACK_FP32) } : {}),\n'
  );
  if (patched !== original) {
    fs.writeFileSync(modelFile, patched, 'utf8');
    console.log(`[patch-ocr] Guarded missing XNNPACK_FP32 in ${relPath}`);
  }
}

// 3. React Native 0.87+ (Bridgeless) removed RCTCxxBridge, which breaks
//    @react-native-ocr/core@0.11.0 iOS compilation in RnOcr.mm.
//    Install JSI bindings via RCTTurboModuleWithJSIBindings instead.
const iosMmFile = path.join(nodeModulesDir, 'ios', 'RnOcr.mm');
if (fs.existsSync(iosMmFile)) {
  const original = fs.readFileSync(iosMmFile, 'utf8');
  if (original.includes('RCTCxxBridge')) {
    const patched = [
      '#import "RnOcr.h"',
      '#import "../cpp/RnOcr.h"',
      '#import <ReactCommon/RCTTurboModuleWithJSIBindings.h>',
      '#import <jsi/jsi.h>',
      '',
      '@interface RnOcr () <RCTTurboModuleWithJSIBindings>',
      '@end',
      '',
      '@implementation RnOcr {',
      '    BOOL _installed;',
      '}',
      '',
      'RCT_EXPORT_MODULE()',
      '',
      '- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:',
      '    (const facebook::react::ObjCTurboModule::InitParams &)params {',
      '    return std::make_shared<facebook::react::NativeRnOcrSpecJSI>(params);',
      '}',
      '',
      '- (void)installJSIBindingsWithRuntime:(facebook::jsi::Runtime &)runtime',
      '                          callInvoker:(const std::shared_ptr<facebook::react::CallInvoker> &)callInvoker {',
      '    rnocr::install(runtime);',
      '    _installed = YES;',
      '}',
      '',
      'RCT_EXPORT_SYNCHRONOUS_TYPED_METHOD(NSNumber *, install) {',
      '    return @(_installed);',
      '}',
      '',
      '@end',
      '',
    ].join('\n');
    if (patched !== original) {
      fs.writeFileSync(iosMmFile, patched, 'utf8');
      console.log('[patch-ocr] Patched RnOcr.mm to use RCTTurboModuleWithJSIBindings for RN 0.87+');
    }
  }
}
