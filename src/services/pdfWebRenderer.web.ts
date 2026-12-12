import {
  type DecodedRgbaImage,
  type WebPdfInspection,
  computeStitchedCanvasLayout,
} from '@/services/pdfWebRenderer';

interface PdfJsTextItem {
  str?: string;
  transform?: number[];
}

function groupPdfJsItemsIntoLines(items: PdfJsTextItem[]): string[] {
  const spans: Array<{ x: number; y: number; text: string }> = [];
  for (const item of items) {
    const text = item.str?.trim();
    if (!text) continue;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;
    spans.push({ x, y, text });
  }
  if (spans.length === 0) return [];

  spans.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Array<Array<{ x: number; y: number; text: string }>> = [];
  for (const span of spans) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow[0].y - span.y) > 4.5) {
      rows.push([span]);
    } else {
      lastRow.push(span);
    }
  }

  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    return row
      .map((s) => s.text)
      .join(' ')
      .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1')
      .trim();
  });
}

export async function inspectPdfOnWeb(bytes: Uint8Array): Promise<WebPdfInspection | null> {
  if (typeof document === 'undefined') return null;

  // Load legacy CJS build + inline worker so Metro web bundle works with zero external worker files
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const workerModule = require('pdfjs-dist/legacy/build/pdf.worker.js');
  (globalThis as Record<string, unknown>).pdfjsWorker = workerModule;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfjsLib = require('pdfjs-dist/legacy/build/pdf') as typeof import('pdfjs-dist');

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    isEvalSupported: false,
  });

  const pdf = await loadingTask.promise;
  try {
    const pageLimit = Math.min(pdf.numPages, 3);
    const allLines: string[] = [];

    for (let pageNum = 1; pageNum <= pageLimit; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const lines = groupPdfJsItemsIntoLines(textContent.items as PdfJsTextItem[]);
      if (lines.length > 0) {
        allLines.push(...lines);
      }
    }

    let renderedImageBase64: string | null = null;
    let renderedPageCount = 0;
    try {
      const renderPages = await Promise.all(
        Array.from({ length: pageLimit }, (_, i) => pdf.getPage(i + 1))
      );
      const baseSizes = renderPages.map((p) => {
        const vp = p.getViewport({ scale: 1.0 });
        return { width: vp.width, height: vp.height };
      });
      const layout = computeStitchedCanvasLayout(baseSizes, {
        maxWidth: renderPages.length > 1 ? 1280 : 1600,
        maxHeight: 4096,
        gap: 12,
      });

      const canvas = document.createElement('canvas');
      canvas.width = layout.canvasWidth;
      canvas.height = layout.canvasHeight;
      const ctx = canvas.getContext('2d');
      if (ctx && layout.placements.length > 0) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        for (let i = 0; i < renderPages.length; i++) {
          const placement = layout.placements[i];
          const viewport = renderPages[i].getViewport({ scale: placement.scale });
          const pageCanvas = document.createElement('canvas');
          pageCanvas.width = Math.round(viewport.width);
          pageCanvas.height = Math.round(viewport.height);
          const pageCtx = pageCanvas.getContext('2d');
          if (pageCtx) {
            pageCtx.fillStyle = '#FFFFFF';
            pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
            await renderPages[i].render({ canvasContext: pageCtx, viewport }).promise;
            const drawX = Math.max(0, Math.round((canvas.width - pageCanvas.width) / 2));
            ctx.drawImage(pageCanvas, drawX, placement.offsetY);
            if (i < renderPages.length - 1) {
              ctx.fillStyle = '#E2E8F0';
              ctx.fillRect(0, placement.offsetY + pageCanvas.height + 5, canvas.width, 2);
            }
            renderedPageCount++;
          }
        }

        const quality = renderPages.length > 1 ? 0.86 : 0.92;
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx !== -1) {
          renderedImageBase64 = dataUrl.slice(commaIdx + 1);
        }
      }
    } catch {
      renderedImageBase64 = null;
      renderedPageCount = 0;
    }

    return {
      extractedText: allLines.join('\n').trim(),
      renderedImageBase64,
      renderedMimeType: 'image/jpeg',
      renderedPageCount,
    };
  } finally {
    await pdf.destroy().catch(() => undefined);
  }
}

export async function decodeImageToRgbaOnNative(
  base64: string,
  mimeType: string,
  maxDimension = 1600
): Promise<DecodedRgbaImage | null> {
  if (typeof document === 'undefined' || !base64) return null;
  return new Promise<DecodedRgbaImage | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        const scale = Math.min(1, maxDimension / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * scale));
        const th = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, tw, th);
        const imageData = ctx.getImageData(0, 0, tw, th);
        resolve({
          width: tw,
          height: th,
          rgba: new Uint8Array(imageData.data.buffer),
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = `data:${mimeType || 'image/jpeg'};base64,${base64}`;
  });
}
