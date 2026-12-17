import {
  type DecodedRgbaImage,
  type WebPdfInspection,
  type WebPdfPageImageResult,
  type WebPdfPageTextItem,
  type WebPdfPageTextsResult,
  computeStitchedCanvasLayout,
} from '@/services/pdfWebRenderer';

interface PdfJsTextItem {
  str?: string;
  transform?: number[];
  width?: number;
}

interface PdfJsSpan {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  text: string;
}

function clusterPdfJsSpansToLines(spans: PdfJsSpan[], rowTol: number): string[] {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Array<{ avgY: number; items: PdfJsSpan[] }> = [];
  for (const span of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow.avgY - span.y) > rowTol) {
      rows.push({ avgY: span.y, items: [span] });
    } else {
      lastRow.items.push(span);
      lastRow.avgY =
        lastRow.items.reduce((sum, it) => sum + it.y, 0) / lastRow.items.length;
    }
  }

  return rows.map((row) => {
    row.items.sort((a, b) => a.x - b.x);
    let out = '';
    for (let i = 0; i < row.items.length; i++) {
      const cur = row.items[i];
      if (i === 0) {
        out = cur.text;
      } else {
        const prev = row.items[i - 1];
        const gap = cur.x - (prev.x + prev.w);
        out += gap > cur.h * 0.75 ? `   ${cur.text}` : ` ${cur.text}`;
      }
    }
    return out
      .replace(/([\u4e00-\u9fa5]) (?=(?!未检出|阴性|阳性|未测)[\u4e00-\u9fa5])/g, '$1')
      .trim();
  });
}

function groupPdfJsItemsIntoLines(items: PdfJsTextItem[]): string[] {
  const spans: PdfJsSpan[] = [];
  const heights: number[] = [];
  let minX = Infinity;
  let maxX = -Infinity;

  for (const item of items) {
    const text = item.str?.trim();
    if (!text) continue;
    const t = item.transform ?? [1, 0, 0, 1, 0, 0];
    const x = t[4] ?? 0;
    const y = t[5] ?? 0;
    const h = Math.max(6, Math.hypot(t[0] ?? 0, t[1] ?? 0) || Math.abs(t[3] ?? 0) || 10);
    const w = item.width ?? text.length * h * 0.55;
    spans.push({ x, y, w, h, cx: x + w / 2, text });
    heights.push(h);
    if (x < minX) minX = x;
    if (x + w > maxX) maxX = x + w;
  }
  if (spans.length === 0) return [];

  heights.sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] ?? 10;
  const rowTol = Math.max(7, medianH * 0.72);
  const rawLines = clusterPdfJsSpansToLines(spans, rowTol);

  const totalW = maxX - minX;
  if (totalW > 180 && spans.length >= 16) {
    const splitX = minX + totalW * 0.48;
    const twoColRowRe =
      /(?:g\/L|U\/L|mmol\/L|[μu]\s*mol\/L|mg\/L|ml\/min|10\^\d+\/L|10E\d+\/L|fL|pg|%|\d+\.\d+\s*[-~～]\s*\d+\.\d+)\s+(?:★?[\u4e00-\u9fa5A-Za-z0-9#%\-]{2,24}|钾|钠|氯|镁)\s+(?:[↑↓HL*]\s*)?(?:[<＜≤]?\d+(?:\.\d+)?|-{2,}|未检出|阴性)/i;
    let twoColCount = 0;
    for (const line of rawLines) {
      if (
        twoColRowRe.test(line) ||
        /(?:实验项目|项目名称|序号).*?(?:实验项目|项目名称|序号)/.test(line)
      ) {
        twoColCount++;
      }
    }
    const leftSpans = spans.filter((s) => s.cx < splitX);
    const rightSpans = spans.filter((s) => s.cx >= splitX);
    const leftHasMeasurements = leftSpans.filter((s) => /\d+\.\d+/.test(s.text)).length >= 3;
    if (twoColCount >= 3 && leftHasMeasurements && rightSpans.length >= 6) {
      return [
        ...clusterPdfJsSpansToLines(leftSpans, rowTol),
        ...clusterPdfJsSpansToLines(rightSpans, rowTol),
      ];
    }
  }

  return rawLines;
}

async function openPdfJsDocument(bytes: Uint8Array) {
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

  return loadingTask.promise;
}

async function renderPdfPagesToJpegBase64(
  renderPages: import('pdfjs-dist').PDFPageProxy[]
): Promise<{ imageBase64: string | null; renderedPageCount: number }> {
  let renderedImageBase64: string | null = null;
  let renderedPageCount = 0;
  try {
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
  return { imageBase64: renderedImageBase64, renderedPageCount };
}

export async function inspectPdfOnWeb(bytes: Uint8Array): Promise<WebPdfInspection | null> {
  if (typeof document === 'undefined') return null;
  const pdf = await openPdfJsDocument(bytes);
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

    const renderPages = await Promise.all(
      Array.from({ length: pageLimit }, (_, i) => pdf.getPage(i + 1))
    );
    const { imageBase64, renderedPageCount } = await renderPdfPagesToJpegBase64(renderPages);

    return {
      extractedText: allLines.join('\n').trim(),
      renderedImageBase64: imageBase64,
      renderedMimeType: 'image/jpeg',
      renderedPageCount,
    };
  } finally {
    await pdf.destroy().catch(() => undefined);
  }
}

export async function extractPdfPageTextsOnWeb(
  bytes: Uint8Array
): Promise<WebPdfPageTextsResult | null> {
  if (typeof document === 'undefined') return null;
  const pdf = await openPdfJsDocument(bytes);
  try {
    const pages: WebPdfPageTextItem[] = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const lines = groupPdfJsItemsIntoLines(textContent.items as PdfJsTextItem[]);
      pages.push({
        pageNumber: pageNum,
        text: lines.join('\n').trim(),
      });
    }
    return {
      pageCount: pdf.numPages,
      pages,
    };
  } finally {
    await pdf.destroy().catch(() => undefined);
  }
}

export async function renderPdfPageImageOnWeb(
  bytes: Uint8Array,
  pageNumber: number
): Promise<WebPdfPageImageResult | null> {
  if (typeof document === 'undefined') return null;
  const pdf = await openPdfJsDocument(bytes);
  try {
    if (pageNumber < 1 || pageNumber > pdf.numPages) return null;
    const page = await pdf.getPage(pageNumber);
    const { imageBase64 } = await renderPdfPagesToJpegBase64([page]);
    if (!imageBase64) return null;
    return {
      pageNumber,
      imageBase64,
      mimeType: 'image/jpeg',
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
