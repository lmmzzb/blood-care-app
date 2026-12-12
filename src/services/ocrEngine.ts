import { Platform } from 'react-native';

import {
  groupOcrDetectionsIntoLines,
  cleanOcrTextForLabReport,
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

export type LocalOcrProgressCallback = (message: string) => void;

type OcrRunner = import('@react-native-ocr/core').Ocr<
  import('@react-native-ocr/core').DocLayoutLabel
>;

let cachedRunnerPromise: Promise<OcrRunner> | null = null;

async function getOrCreateOcrRunner(
  onProgress?: LocalOcrProgressCallback
): Promise<OcrRunner> {
  if (cachedRunnerPromise) {
    return cachedRunnerPromise;
  }

  cachedRunnerPromise = (async () => {
    let ocrLib: typeof import('@react-native-ocr/core');
    let rneLib: typeof import('react-native-executorch');
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      ocrLib = require('@react-native-ocr/core') as typeof import('@react-native-ocr/core');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      rneLib = require('react-native-executorch') as typeof import('react-native-executorch');
    } catch {
      throw new Error(
        '本地开源 OCR 需要原生运行环境（Expo Development Build / 正式原生包），当前环境（如 Expo Go）未包含 ExecuTorch 原生模块。请构建原生包，或在「设置」中开启外部 AI 接口识别。'
      );
    }

    const useEmulatorSafeBackend = Platform.OS === 'android' && ocrLib.isEmulator();
    const modelConfig = useEmulatorSafeBackend
      ? {
          ...ocrLib.models.ocr.PADDLE.PPOCRV6_SMALL.XNNPACK,
          layout: ocrLib.models.layoutDetection.PP_DOCLAYOUT.XNNPACK,
          documentModels: ocrLib.models.documentModels.PP_HELPERS.XNNPACK,
        }
      : {
          ...ocrLib.models.ocr.PADDLE.PPOCRV6_SMALL.DEFAULT,
          layout: ocrLib.models.layoutDetection.PP_DOCLAYOUT.DEFAULT,
          documentModels: ocrLib.models.documentModels.PP_HELPERS.DEFAULT,
        };

    onProgress?.('正在准备本地开源 OCR 模型（首次使用将自动下载并缓存）...');
    let lastLoggedPct = -10;
    const resolvedConfig = await rneLib.download(modelConfig, {
      onProgress: (progress: number) => {
        const pct = Math.min(100, Math.max(0, Math.round(progress * 100)));
        if (pct >= lastLoggedPct + 5 || pct === 100) {
          lastLoggedPct = pct;
          onProgress?.(`正在下载/校验本地开源 OCR 模型（${pct}%）...`);
        }
      },
    });

    onProgress?.('正在加载端侧 OCR 推理引擎...');
    return ocrLib.createOcr<import('@react-native-ocr/core').DocLayoutLabel>(resolvedConfig);
  })().catch((err) => {
    cachedRunnerPromise = null;
    throw err;
  });

  return cachedRunnerPromise;
}

export async function recognizeImageWithLocalOcr(
  input: LocalOcrInput,
  onProgress?: LocalOcrProgressCallback
): Promise<LocalOcrOutput> {
  if (!input.base64) {
    throw new Error('缺少图片数据，无法执行本地 OCR 识别。');
  }

  const runner = await getOrCreateOcrRunner(onProgress);

  onProgress?.('正在解码图片像素数据...');
  const decoded = await decodeImageToRgbaOnNative(
    input.base64,
    input.mimeType ?? 'image/jpeg',
    1600
  );
  if (!decoded) {
    throw new Error('无法解码图片像素数据，请换一张清晰的报告图片重试。');
  }

  onProgress?.('正在离线识别化验单版面与表格（PP-OCRv6 + SLANet）...');
  const result = await runner.runOcr(
    {
      data: decoded.rgba,
      width: decoded.width,
      height: decoded.height,
      format: 'rgba',
      layout: 'hwc',
    },
    {
      orientation: true,
      dewarp: true,
      tables: true,
    }
  );

  const structuredText = ocrOutputToReportText(result);
  const flatText = cleanOcrTextForLabReport(
    groupOcrDetectionsIntoLines(result.detections).join('\n')
  );

  return {
    text: structuredText || flatText,
    fallbackText: flatText,
    detectionCount: result.detections.length,
    engineLabel: 'local_ocr (@react-native-ocr/core)',
  };
}
