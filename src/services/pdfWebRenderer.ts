export interface WebPdfInspection {
  extractedText: string;
  renderedImageBase64: string | null;
  renderedMimeType: 'image/jpeg' | 'image/png';
  renderedPageCount?: number;
}

export interface StitchedPagePlacement {
  scale: number;
  width: number;
  height: number;
  offsetY: number;
}

export interface StitchedCanvasLayout {
  canvasWidth: number;
  canvasHeight: number;
  gap: number;
  placements: StitchedPagePlacement[];
}

/**
 * Compute proportional scales and Y offsets so 1..N rendered PDF pages stack cleanly
 * within GPU/WebView memory bounds (`maxWidth <= 1600`, `maxHeight <= 4096`).
 */
export function computeStitchedCanvasLayout(
  baseSizes: Array<{ width: number; height: number }>,
  options?: { maxWidth?: number; maxHeight?: number; gap?: number }
): StitchedCanvasLayout {
  const gap = options?.gap ?? 12;
  const targetWidthLimit = options?.maxWidth ?? (baseSizes.length > 1 ? 1280 : 1600);
  const maxHeight = options?.maxHeight ?? 4096;

  if (baseSizes.length === 0) {
    return { canvasWidth: 0, canvasHeight: 0, gap, placements: [] };
  }

  const initialPlacements = baseSizes.map((sz) => {
    const safeW = Math.max(1, sz.width);
    const safeH = Math.max(1, sz.height);
    const idealScale = Math.min(2.2, Math.max(1.0, targetWidthLimit / Math.max(safeW, safeH)));
    return {
      scale: idealScale,
      width: Math.round(safeW * idealScale),
      height: Math.round(safeH * idealScale),
    };
  });

  const totalGap = gap * Math.max(0, initialPlacements.length - 1);
  const rawTotalHeight = initialPlacements.reduce((sum, p) => sum + p.height, 0) + totalGap;
  const availablePageHeight = Math.max(100, maxHeight - totalGap);
  const rawPagesHeight = Math.max(1, rawTotalHeight - totalGap);
  const heightShrinkRatio = rawTotalHeight > maxHeight ? availablePageHeight / rawPagesHeight : 1;

  let offsetY = 0;
  let maxCanvasWidth = 1;
  const placements: StitchedPagePlacement[] = initialPlacements.map((p, idx) => {
    const scale = p.scale * heightShrinkRatio;
    const width = Math.max(1, Math.round(baseSizes[idx].width * scale));
    const height = Math.max(1, Math.round(baseSizes[idx].height * scale));
    const placement: StitchedPagePlacement = { scale, width, height, offsetY };
    offsetY += height + (idx < initialPlacements.length - 1 ? gap : 0);
    if (width > maxCanvasWidth) maxCanvasWidth = width;
    return placement;
  });

  return {
    canvasWidth: maxCanvasWidth,
    canvasHeight: Math.max(1, offsetY),
    gap,
    placements,
  };
}

export interface DecodedRgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

export type NativePdfRendererFn = (bytes: Uint8Array) => Promise<WebPdfInspection | null>;
export type NativeImageDecoderFn = (
  base64: string,
  mimeType: string,
  maxDimension?: number
) => Promise<DecodedRgbaImage | null>;

let nativeRenderer: NativePdfRendererFn | null = null;
let nativeImageDecoder: NativeImageDecoderFn | null = null;

export function registerNativePdfRenderer(fn: NativePdfRendererFn | null): void {
  nativeRenderer = fn;
}

export function registerNativeImageDecoder(fn: NativeImageDecoderFn | null): void {
  nativeImageDecoder = fn;
}

export async function inspectPdfOnWeb(bytes: Uint8Array): Promise<WebPdfInspection | null> {
  if (!nativeRenderer) return null;
  return nativeRenderer(bytes);
}

export async function decodeImageToRgbaOnNative(
  base64: string,
  mimeType: string,
  maxDimension = 1600
): Promise<DecodedRgbaImage | null> {
  if (!nativeImageDecoder) return null;
  return nativeImageDecoder(base64, mimeType, maxDimension);
}
