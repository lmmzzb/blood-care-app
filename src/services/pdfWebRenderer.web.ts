import type { WebPdfInspection } from '@/services/pdfWebRenderer';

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
    try {
      const page1 = await pdf.getPage(1);
      const baseVp = page1.getViewport({ scale: 1.0 });
      const scale = Math.min(2.2, Math.max(1.2, 1800 / Math.max(baseVp.width, baseVp.height)));
      const viewport = page1.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page1.render({ canvasContext: ctx, viewport }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx !== -1) {
          renderedImageBase64 = dataUrl.slice(commaIdx + 1);
        }
      }
    } catch {
      renderedImageBase64 = null;
    }

    return {
      extractedText: allLines.join('\n').trim(),
      renderedImageBase64,
      renderedMimeType: 'image/jpeg',
    };
  } finally {
    await pdf.destroy().catch(() => undefined);
  }
}
