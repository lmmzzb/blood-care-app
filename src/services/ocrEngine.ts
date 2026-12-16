import { Platform } from 'react-native';

import {
  cleanOcrTextForLabReport,
  groupOcrDetectionsIntoLines,
  ocrOutputToReportText,
} from '@/services/ocrTextNormalizer';
import { decodeImageToRgbaOnNative } from '@/services/pdfWebRenderer';

export interface LocalOcrInput {
  base64: string;
  mimeType?: string;
}

export interface LocalOcrOutput {
  text: string;
  fallbackText: string;
  detectionCount: number;
  engineLabel: string;
}

export type OcrProgressStage = 'prepare' | 'download' | 'decode' | 'recognize' | 'parse';

export interface OcrProgressDetail {
  message: string;
  percent?: number;
  stage?: OcrProgressStage;
}

export type OcrProgressUpdate = string | OcrProgressDetail;
export type LocalOcrProgressCallback = (update: OcrProgressUpdate) => void;

type OcrRunner = import('@react-native-ocr/core').Ocr;
type WorkletRuntime = import('react-native-worklets').WorkletRuntime;

const OCR_IMAGE_MAX_DIM = 1280;
const OCR_PASS_TIMEOUT_MS = 45_000;

const HF_ORIGIN_RE = /^https:\/\/huggingface\.co\//i;
const HF_MIRROR_ORIGIN = 'https://hf-mirror.com/';

function rewriteHuggingFaceMirror<T>(value: T): T {
  if (typeof value === 'string') {
    return (HF_ORIGIN_RE.test(value) ? value.replace(HF_ORIGIN_RE, HF_MIRROR_ORIGIN) : value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteHuggingFaceMirror(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = rewriteHuggingFaceMirror(v);
    }
    return out as T;
  }
  return value;
}

let cachedRunnerPromise: Promise<OcrRunner> | null = null;
let cachedRuntime: WorkletRuntime | undefined;
let runtimeSeq = 0;

function resetOcrRunnerState() {
  const prevPromise = cachedRunnerPromise;
  cachedRunnerPromise = null;
  cachedRuntime = undefined;
  if (prevPromise) {
    void prevPromise
      .then((r) => {
        try {
          r.dispose?.();
        } catch {
          // ignore disposal errors on wedged runner
        }
      })
      .catch(() => {});
  }
}

function getOrCreateOcrWorkletRuntime(): WorkletRuntime | undefined {
  if (cachedRuntime) return cachedRuntime;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rw = require('react-native-worklets') as typeof import('react-native-worklets');
    if (typeof rw?.createWorkletRuntime === 'function') {
      cachedRuntime = rw.createWorkletRuntime({ name: `BloodCareOcr_${++runtimeSeq}` });
    }
  } catch {
    cachedRuntime = undefined;
  }
  return cachedRuntime;
}

async function getOrCreateOcrRunner(
  onProgress?: LocalOcrProgressCallback
): Promise<OcrRunner> {
  if (cachedRunnerPromise) {
    onProgress?.({
      stage: 'prepare',
      percent: 72,
      message: '已命中本地 OCR 引擎缓存，准备识别...',
    });
    return cachedRunnerPromise;
  }

  cachedRunnerPromise = (async () => {
    onProgress?.({
      stage: 'prepare',
      percent: 8,
      message: '正在初始化端侧 OCR 引擎...',
    });

    let ocrLib: typeof import('@react-native-ocr/core');
    let rneLib: typeof import('react-native-executorch');
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      ocrLib = require('@react-native-ocr/core') as typeof import('@react-native-ocr/core');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      rneLib = require('react-native-executorch') as typeof import('react-native-executorch');
    } catch (err) {
      const detail = err instanceof Error ? `（${err.message}）` : '';
      throw new Error(
        `本地开源 OCR 需要原生运行环境（Expo Development Build / 正式原生包），当前环境无法加载端侧推理模块${detail}。请在「设置」中开启外部 AI 接口识别，或重新打包原生客户端。`
      );
    }

    if (
      !ocrLib ||
      !rneLib ||
      typeof ocrLib.createOcr !== 'function' ||
      !ocrLib.models?.ocr?.PADDLE?.PPOCRV6_SMALL
    ) {
      throw new Error(
        '本地开源 OCR 原生模块未能完成初始化，建议先在「设置」中开启外部 AI 接口识别。'
      );
    }

    // Use lightweight whole-page PP-OCRv6 (~23MB) via China mirror (hf-mirror.com)
    // so users in mainland China can download fast without VPN and avoid the 126MB layout model.
    // On Android, XNNPACK works reliably across both physical GPUs and emulators.
    const baseModel =
      Platform.OS === 'android'
        ? ocrLib.models.ocr.PADDLE.PPOCRV6_SMALL.XNNPACK
        : ocrLib.models.ocr.PADDLE.PPOCRV6_SMALL.DEFAULT;
    const modelConfig = rewriteHuggingFaceMirror(baseModel);

    onProgress?.({
      stage: 'download',
      percent: 12,
      message: '正在从国内镜像下载/校验轻量化 OCR 模型（约 23MB，仅首次需要）...',
    });

    let lastLoggedPct = -5;
    let resolvedConfig: typeof modelConfig;
    try {
      resolvedConfig = await rneLib.download(modelConfig, {
        onProgress: (progress: number) => {
          const rawPct = Math.min(100, Math.max(0, Math.round(progress * 100)));
          if (rawPct >= lastLoggedPct + 3 || rawPct === 100) {
            lastLoggedPct = rawPct;
            const mappedPct = 12 + Math.round(rawPct * 0.58); // 12% -> 70%
            onProgress?.({
              stage: 'download',
              percent: mappedPct,
              message:
                rawPct < 100
                  ? `正在下载本地开源 OCR 模型（${rawPct}%，国内镜像直连）...`
                  : '模型下载完成，正在加载端侧推理引擎...',
            });
          }
        },
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : '网络异常';
      throw new Error(
        `首次使用本地开源 OCR 需下载约 23MB 轻量化模型（hf-mirror.com 国内镜像），当前下载失败（${detail}）。请检查网络连接后重试，或在「设置」中开启外部 AI 接口。`
      );
    }

    const baseExtractor =
      typeof ocrLib.makeDbnetExtractBoxes === 'function'
        ? ocrLib.makeDbnetExtractBoxes({
            binThreshold: 0.28,
            boxThreshold: 0.48,
            unclipRatio: 1.55,
            minBoxSide: 5,
            maxCandidates: 320,
          })
        : resolvedConfig.modelOpts?.extractBoxes;

    const rawExtract = baseExtractor?.extract;
    const filteredExtractBoxes =
      baseExtractor && typeof rawExtract === 'function'
        ? {
            ...baseExtractor,
            extract: (
              outputs: Parameters<typeof rawExtract>[0],
              inputSize: Parameters<typeof rawExtract>[1],
              charLevel?: Parameters<typeof rawExtract>[2]
            ) => {
              'worklet';
              const quads = rawExtract(outputs, inputSize, Boolean(charLevel));
              const kept: typeof quads = [];
              for (let i = 0; i < quads.length; i++) {
                const q = quads[i];
                if (!q || q.length < 4) continue;
                let minX = q[0].x;
                let maxX = q[0].x;
                let minY = q[0].y;
                let maxY = q[0].y;
                for (let k = 1; k < q.length; k++) {
                  if (q[k].x < minX) minX = q[k].x;
                  if (q[k].x > maxX) maxX = q[k].x;
                  if (q[k].y < minY) minY = q[k].y;
                  if (q[k].y > maxY) maxY = q[k].y;
                }
                const w = maxX - minX;
                const h = maxY - minY;
                // Drop tiny QR/noise specks and full-width horizontal table rules that bloat SVTR passes
                if (w < 5 || h < 5 || w * h < 30) continue;
                if ((h <= 6 && w > h * 40) || (h <= 10 && w > h * 55)) continue;
                kept.push(q);
                if (kept.length >= 240) break;
              }
              return kept;
            },
          }
        : baseExtractor;

    const tunedConfig = filteredExtractBoxes
      ? {
          ...resolvedConfig,
          modelOpts: {
            ...resolvedConfig.modelOpts,
            extractBoxes: filteredExtractBoxes,
          },
        }
      : resolvedConfig;

    onProgress?.({
      stage: 'prepare',
      percent: 74,
      message: '正在加载端侧 PP-OCRv6 推理引擎...',
    });
    const dedicatedRuntime = getOrCreateOcrWorkletRuntime();
    return ocrLib.createOcr(tunedConfig, dedicatedRuntime);
  })().catch((err) => {
    resetOcrRunnerState();
    throw err;
  });

  return cachedRunnerPromise;
}

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function recognizeImageWithLocalOcr(
  input: LocalOcrInput,
  onProgress?: LocalOcrProgressCallback
): Promise<LocalOcrOutput> {
  if (!input.base64) {
    throw new Error('缺少图片数据，无法执行本地 OCR 识别。');
  }

  const runner = await getOrCreateOcrRunner(onProgress);

  onProgress?.({
    stage: 'decode',
    percent: 80,
    message: '正在解码并预处理化验单图像...',
  });
  const decoded = await decodeImageToRgbaOnNative(
    input.base64,
    input.mimeType ?? 'image/jpeg',
    OCR_IMAGE_MAX_DIM
  );
  if (!decoded) {
    throw new Error('无法解码图片像素数据，请换一张清晰的报告图片重试。');
  }

  onProgress?.({
    stage: 'recognize',
    percent: 86,
    message: '正在离线识别化验单文字与坐标（约需 5~20 秒，请耐心等待）...',
  });

  let result: Awaited<ReturnType<OcrRunner['runOcr']>>;
  try {
    result = await runWithTimeout(
      runner.runOcr({
        data: decoded.rgba,
        width: decoded.width,
        height: decoded.height,
        format: 'rgba',
        layout: 'hwc',
      }),
      OCR_PASS_TIMEOUT_MS,
      '本地 OCR 识别超时（图片线条过密或分辨率过高），已自动重置识别引擎。请重试，或裁剪保留表格主体后识别，也可以在「设置」中开启外部 AI 接口。'
    );
  } catch (err) {
    resetOcrRunnerState();
    throw err;
  }

  onProgress?.({
    stage: 'parse',
    percent: 95,
    message: '正在按坐标排版还原表格行并提取检验指标...',
  });
  const structuredText = ocrOutputToReportText(result);
  const flatText = cleanOcrTextForLabReport(
    groupOcrDetectionsIntoLines(result.detections).join('\n')
  );

  return {
    text: structuredText || flatText,
    fallbackText: flatText,
    detectionCount: result.detections.length,
    engineLabel: 'local_ocr (PP-OCRv6)',
  };
}
