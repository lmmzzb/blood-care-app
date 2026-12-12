import type {
  LocalOcrInput,
  LocalOcrOutput,
  LocalOcrProgressCallback,
  OcrProgressDetail,
  OcrProgressStage,
  OcrProgressUpdate,
} from '@/services/ocrEngine';

export type { OcrProgressDetail, OcrProgressStage, OcrProgressUpdate };

export async function recognizeImageWithLocalOcr(
  _input: LocalOcrInput,
  _onProgress?: LocalOcrProgressCallback
): Promise<LocalOcrOutput> {
  throw new Error(
    '当前为 Web 浏览器环境，端侧开源 OCR（@react-native-ocr/core）仅支持 iOS / Android 原生应用。您可以在「设置」中开启外部 AI 接口识图，或使用「电子版 PDF」/「粘贴文本」导入。'
  );
}
