export interface WebPdfInspection {
  extractedText: string;
  renderedImageBase64: string | null;
  renderedMimeType: 'image/jpeg' | 'image/png';
}

export type NativePdfRendererFn = (bytes: Uint8Array) => Promise<WebPdfInspection | null>;

let nativeRenderer: NativePdfRendererFn | null = null;

export function registerNativePdfRenderer(fn: NativePdfRendererFn | null): void {
  nativeRenderer = fn;
}

export async function inspectPdfOnWeb(bytes: Uint8Array): Promise<WebPdfInspection | null> {
  if (!nativeRenderer) return null;
  return nativeRenderer(bytes);
}
