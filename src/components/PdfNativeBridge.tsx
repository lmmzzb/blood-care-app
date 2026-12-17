import { inflate } from 'pako';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { base64ToUint8, uint8ToBase64 } from '@/services/pdfInspector';
import {
  type DecodedRgbaImage,
  type WebPdfInspection,
  type WebPdfPageImageResult,
  type WebPdfPageTextsResult,
  registerNativeImageDecoder,
  registerNativePdfPageRenderer,
  registerNativePdfRenderer,
  registerNativePdfTextsExtractor,
} from '@/services/pdfWebRenderer';
import { PDFJS_BUNDLE_DEFLATE_BASE64 } from '@/services/pdfjsWebViewPayload';

interface WebViewHandle {
  injectJavaScript: (script: string) => void;
}

interface NativeWebViewProps {
  ref?: React.Ref<WebViewHandle | null>;
  originWhitelist?: string[];
  javaScriptEnabled?: boolean;
  source: { html: string };
  onLoadEnd?: () => void;
  onMessage?: (event: WebViewMessageEvent) => void;
}

const TypedWebView = WebView as unknown as React.ComponentType<NativeWebViewProps>;

type RenderRequest =
  | {
      kind: 'pdf';
      id: number;
      pdfBase64: string;
      resolve: (res: WebPdfInspection | null) => void;
    }
  | {
      kind: 'pdf_texts';
      id: number;
      cacheKey: string;
      pdfBase64: string;
      resolve: (res: WebPdfPageTextsResult | null) => void;
    }
  | {
      kind: 'pdf_page_image';
      id: number;
      cacheKey: string;
      pageNumber: number;
      pdfBase64: string;
      resolve: (res: { result: WebPdfPageImageResult | null; cacheMiss?: boolean }) => void;
    }
  | {
      kind: 'image';
      id: number;
      imageBase64: string;
      mimeType: string;
      maxDimension: number;
      resolve: (res: DecodedRgbaImage | null) => void;
    };

type BridgeMode = 'none' | 'image' | 'pdf';

const IMAGE_DECODE_SCRIPT = `
  function uint8ToB64(bytes) {
    var chunks = [];
    for (var i = 0; i < bytes.length; i += 0x8000) {
      var sub = bytes.subarray(i, i + 0x8000);
      chunks.push(String.fromCharCode.apply(null, sub));
    }
    return btoa(chunks.join(''));
  }

  window.__decodeImage = function(reqId, b64, mimeType, maxDimension) {
    var img = new Image();
    img.onload = function() {
      try {
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        if (!w || !h) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', id: reqId, message: 'empty image' }));
          return;
        }
        var scale = Math.min(1, (maxDimension || 1600) / Math.max(w, h));
        var tw = Math.max(1, Math.round(w * scale));
        var th = Math.max(1, Math.round(h * scale));
        var canvas = document.getElementById('imgc');
        canvas.width = tw;
        canvas.height = th;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, tw, th);
        var imageData = ctx.getImageData(0, 0, tw, th);
        var rgbaB64 = uint8ToB64(new Uint8Array(imageData.data.buffer));
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'image_result',
          id: reqId,
          width: tw,
          height: th,
          rgbaBase64: rgbaB64
        }));
      } catch (err) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'error',
          id: reqId,
          message: String(err && err.message ? err.message : err)
        }));
      }
    };
    img.onerror = function() {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', id: reqId, message: 'image load failed' }));
    };
    img.src = 'data:' + (mimeType || 'image/jpeg') + ';base64,' + b64;
  };
`;

let cachedBundleJs: string | null = null;

function getPdfJsBundleScript(): string {
  if (!cachedBundleJs) {
    const compressed = base64ToUint8(PDFJS_BUNDLE_DEFLATE_BASE64);
    const inflated = inflate(compressed);
    if (typeof TextDecoder !== 'undefined') {
      cachedBundleJs = new TextDecoder('utf-8').decode(inflated);
    } else {
      let str = '';
      for (let i = 0; i < inflated.length; i += 0x8000) {
        str += String.fromCharCode(...inflated.subarray(i, i + 0x8000));
      }
      cachedBundleJs = str;
    }
  }
  return cachedBundleJs;
}

function buildBridgeHtml(bundleJs: string): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body>
<canvas id="c"></canvas>
<script>
${bundleJs}
</script>
<script>
(function() {
  function clusterSpansToLines(spans, rowTol) {
    if (!spans.length) return [];
    var sorted = spans.slice().sort(function(a, b) { return (b.y - a.y) || (a.x - b.x); });
    var rows = [];
    for (var j = 0; j < sorted.length; j++) {
      var s = sorted[j];
      var last = rows[rows.length - 1];
      if (!last || Math.abs(last.avgY - s.y) > rowTol) {
        rows.push({ avgY: s.y, items: [s] });
      } else {
        last.items.push(s);
        var sumY = 0;
        for (var k = 0; k < last.items.length; k++) sumY += last.items[k].y;
        last.avgY = sumY / last.items.length;
      }
    }
    return rows.map(function(row) {
      row.items.sort(function(a, b) { return a.x - b.x; });
      var out = '';
      for (var m = 0; m < row.items.length; m++) {
        var cur = row.items[m];
        if (m === 0) {
          out = cur.text;
        } else {
          var prev = row.items[m - 1];
          var prevEnd = prev.x + (prev.w || 0);
          var gap = cur.x - prevEnd;
          if (gap > cur.h * 0.75) {
            out += '   ' + cur.text;
          } else {
            out += ' ' + cur.text;
          }
        }
      }
      return out
        .replace(/([\\u4e00-\\u9fa5]) (?=(?!未检出|阴性|阳性|未测)[\\u4e00-\\u9fa5])/g, '$1')
        .trim();
    });
  }

  function groupItems(items) {
    var spans = [];
    var heights = [];
    var minX = Infinity;
    var maxX = -Infinity;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var text = item.str ? item.str.trim() : '';
      if (!text) continue;
      var t = item.transform || [1,0,0,1,0,0];
      var x = t[4] || 0;
      var y = t[5] || 0;
      var h = Math.max(6, Math.hypot(t[0] || 0, t[1] || 0) || Math.abs(t[3] || 0) || 10);
      var w = item.width || (text.length * h * 0.55);
      spans.push({ x: x, y: y, w: w, h: h, cx: x + w / 2, text: text });
      heights.push(h);
      if (x < minX) minX = x;
      if (x + w > maxX) maxX = x + w;
    }
    if (!spans.length) return [];
    heights.sort(function(a, b) { return a - b; });
    var medianH = heights[Math.floor(heights.length / 2)] || 10;
    var rowTol = Math.max(7, medianH * 0.72);
    var rawLines = clusterSpansToLines(spans, rowTol);
    var totalW = maxX - minX;
    if (totalW > 180 && spans.length >= 16) {
      var splitX = minX + totalW * 0.48;
      var twoColCount = 0;
      var twoColRe = /(?:g\\/L|U\\/L|mmol\\/L|[μu]\\s*mol\\/L|mg\\/L|ml\\/min|10\\^\\d+\\/L|10E\\d+\\/L|fL|pg|%|\\d+\\.\\d+\\s*[-~～]\\s*\\d+\\.\\d+)\\s+(?:★?[\\u4e00-\\u9fa5A-Za-z0-9#%\\-]{2,24}|钾|钠|氯|镁)\\s+(?:[↑↓HL*]\\s*)?(?:[<＜≤]?\\d+(?:\\.\\d+)?|-{2,}|未检出|阴性)/i;
      for (var li = 0; li < rawLines.length; li++) {
        if (twoColRe.test(rawLines[li]) ||
            /(?:实验项目|项目名称|序号).*?(?:实验项目|项目名称|序号)/.test(rawLines[li])) {
          twoColCount++;
        }
      }
      var leftSpans = spans.filter(function(s) { return s.cx < splitX; });
      var rightSpans = spans.filter(function(s) { return s.cx >= splitX; });
      var leftMeasCount = leftSpans.filter(function(s) { return /\\d+\\.\\d+/.test(s.text); }).length;
      if (twoColCount >= 3 && leftMeasCount >= 3 && rightSpans.length >= 6) {
        return clusterSpansToLines(leftSpans, rowTol).concat(clusterSpansToLines(rightSpans, rowTol));
      }
    }
    return rawLines;
  }

  window.__cachedPdf = { key: null, doc: null };

  async function openCachedPdf(cacheKey, b64) {
    if (cacheKey && window.__cachedPdf.key === cacheKey && window.__cachedPdf.doc) {
      return window.__cachedPdf.doc;
    }
    if (!b64) return null;
    if (window.__cachedPdf.doc) {
      await window.__cachedPdf.doc.destroy().catch(function() {});
      window.__cachedPdf = { key: null, doc: null };
    }
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var task = window.pdfjsLib.getDocument({
      data: bytes,
      useSystemFonts: true,
      isEvalSupported: false
    });
    var pdf = await task.promise;
    if (cacheKey) {
      window.__cachedPdf = { key: cacheKey, doc: pdf };
    }
    return pdf;
  }

  async function renderPagesStitched(renderPages) {
    var baseSizes = [];
    for (var rp = 0; rp < renderPages.length; rp++) {
      var rVp = renderPages[rp].getViewport({ scale: 1.0 });
      baseSizes.push({ width: rVp.width, height: rVp.height });
    }

    var gap = 12;
    var targetWidthLimit = renderPages.length > 1 ? 1280 : 1600;
    var maxHeight = 4096;
    var initialPlacements = [];
    var totalPagesHeight = 0;
    for (var bi = 0; bi < baseSizes.length; bi++) {
      var sz = baseSizes[bi];
      var safeW = Math.max(1, sz.width);
      var safeH = Math.max(1, sz.height);
      var idealScale = Math.min(2.2, Math.max(1.0, targetWidthLimit / Math.max(safeW, safeH)));
      var pw = Math.round(safeW * idealScale);
      var ph = Math.round(safeH * idealScale);
      initialPlacements.push({ scale: idealScale, width: pw, height: ph });
      totalPagesHeight += ph;
    }

    var totalGap = gap * Math.max(0, initialPlacements.length - 1);
    var rawTotalHeight = totalPagesHeight + totalGap;
    var heightShrinkRatio = rawTotalHeight > maxHeight
      ? Math.max(100, maxHeight - totalGap) / Math.max(1, totalPagesHeight)
      : 1;

    var offsetY = 0;
    var maxCanvasWidth = 1;
    var placements = [];
    for (var pi = 0; pi < initialPlacements.length; pi++) {
      var fScale = initialPlacements[pi].scale * heightShrinkRatio;
      var fw = Math.max(1, Math.round(baseSizes[pi].width * fScale));
      var fh = Math.max(1, Math.round(baseSizes[pi].height * fScale));
      placements.push({ scale: fScale, width: fw, height: fh, offsetY: offsetY });
      offsetY += fh + (pi < initialPlacements.length - 1 ? gap : 0);
      if (fw > maxCanvasWidth) maxCanvasWidth = fw;
    }

    var canvas = document.getElementById('c');
    canvas.width = maxCanvasWidth;
    canvas.height = Math.max(1, offsetY);
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    var renderedPageCount = 0;
    for (var ri = 0; ri < renderPages.length; ri++) {
      var pl = placements[ri];
      var vp = renderPages[ri].getViewport({ scale: pl.scale });
      var pageCanvas = document.createElement('canvas');
      pageCanvas.width = Math.round(vp.width);
      pageCanvas.height = Math.round(vp.height);
      var pCtx = pageCanvas.getContext('2d');
      pCtx.fillStyle = '#FFFFFF';
      pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      await renderPages[ri].render({ canvasContext: pCtx, viewport: vp }).promise;
      var drawX = Math.max(0, Math.round((canvas.width - pageCanvas.width) / 2));
      ctx.drawImage(pageCanvas, drawX, pl.offsetY);
      if (ri < renderPages.length - 1) {
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(0, pl.offsetY + pageCanvas.height + 5, canvas.width, 2);
      }
      renderedPageCount++;
    }

    var quality = renderPages.length > 1 ? 0.86 : 0.92;
    var dataUrl = canvas.toDataURL('image/jpeg', quality);
    var idx = dataUrl.indexOf(',');
    return {
      renderedImageBase64: idx !== -1 ? dataUrl.slice(idx + 1) : null,
      renderedPageCount: renderedPageCount
    };
  }

  window.__renderPdf = async function(reqId, b64) {
    try {
      var pdf = await openCachedPdf(null, b64);
      try {
        var pageLimit = Math.min(pdf.numPages, 3);
        var allLines = [];
        var renderPages = [];
        for (var p = 1; p <= pageLimit; p++) {
          var page = await pdf.getPage(p);
          var tc = await page.getTextContent();
          var lines = groupItems(tc.items || []);
          for (var k = 0; k < lines.length; k++) allLines.push(lines[k]);
          renderPages.push(page);
        }

        var renderedImageBase64 = null;
        var renderedPageCount = 0;
        try {
          var res = await renderPagesStitched(renderPages);
          renderedImageBase64 = res.renderedImageBase64;
          renderedPageCount = res.renderedPageCount;
        } catch (renderErr) {
          renderedImageBase64 = null;
          renderedPageCount = 0;
        }

        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'result',
          id: reqId,
          extractedText: allLines.join('\\n').trim(),
          renderedImageBase64: renderedImageBase64,
          renderedMimeType: 'image/jpeg',
          renderedPageCount: renderedPageCount
        }));
      } finally {
        await pdf.destroy().catch(function() {});
      }
    } catch (err) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'error',
        id: reqId,
        message: String(err && err.message ? err.message : err)
      }));
    }
  };

  window.__extractPdfTexts = async function(reqId, cacheKey, b64) {
    try {
      var pdf = await openCachedPdf(cacheKey, b64);
      if (!pdf) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'error',
          id: reqId,
          message: 'failed to open pdf'
        }));
        return;
      }
      var pages = [];
      for (var p = 1; p <= pdf.numPages; p++) {
        var page = await pdf.getPage(p);
        var tc = await page.getTextContent();
        var lines = groupItems(tc.items || []);
        pages.push({ pageNumber: p, text: lines.join('\\n').trim() });
      }
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'pdf_texts_result',
        id: reqId,
        pageCount: pdf.numPages,
        pages: pages
      }));
    } catch (err) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'error',
        id: reqId,
        message: String(err && err.message ? err.message : err)
      }));
    }
  };

  window.__renderPdfPage = async function(reqId, cacheKey, pageNumber, optB64) {
    try {
      var pdf = await openCachedPdf(cacheKey, optB64 || '');
      if (!pdf) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'cache_miss',
          id: reqId
        }));
        return;
      }
      if (pageNumber < 1 || pageNumber > pdf.numPages) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'error',
          id: reqId,
          message: 'invalid page number'
        }));
        return;
      }
      var page = await pdf.getPage(pageNumber);
      var res = await renderPagesStitched([page]);
      if (!res.renderedImageBase64) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'error',
          id: reqId,
          message: 'render returned empty image'
        }));
        return;
      }
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'pdf_page_image_result',
        id: reqId,
        pageNumber: pageNumber,
        imageBase64: res.renderedImageBase64,
        mimeType: 'image/jpeg'
      }));
    } catch (err) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'error',
        id: reqId,
        message: String(err && err.message ? err.message : err)
      }));
    }
  };
${IMAGE_DECODE_SCRIPT}
})();
</script>
<canvas id="imgc" style="display:none"></canvas>
</body>
</html>`;
}

function buildImageDecodeHtml(): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body>
<canvas id="imgc"></canvas>
<script>
(function() {
${IMAGE_DECODE_SCRIPT}
})();
</script>
</body>
</html>`;
}

export function PdfNativeBridge(): React.ReactElement | null {
  const webViewRef = useRef<WebViewHandle | null>(null);
  const queueRef = useRef<RenderRequest[]>([]);
  const inFlightRef = useRef<{ req: RenderRequest; timer: ReturnType<typeof setTimeout> } | null>(
    null
  );
  const reqSeqRef = useRef(0);
  const pdfSessionSeqRef = useRef(0);
  const pdfKeyMapRef = useRef<WeakMap<Uint8Array, string>>(new WeakMap());
  const lastCachedKeyRef = useRef<string | null>(null);
  const bridgeModeRef = useRef<BridgeMode>('none');
  const webViewLoadedRef = useRef(false);

  const [bridgeMode, setBridgeMode] = useState<BridgeMode>('none');
  const [webViewEpoch, setWebViewEpoch] = useState(0);

  const html = useMemo(() => {
    if (bridgeMode === 'pdf') return buildBridgeHtml(getPdfJsBundleScript());
    if (bridgeMode === 'image') return buildImageDecodeHtml();
    return '';
  }, [bridgeMode]);

  const injectRequest = useCallback((req: RenderRequest) => {
    const wv = webViewRef.current;
    if (!wv) return;
    if (req.kind === 'pdf') {
      wv.injectJavaScript(
        `window.__renderPdf(${JSON.stringify(req.id)}, ${JSON.stringify(req.pdfBase64)}); true;`
      );
    } else if (req.kind === 'pdf_texts') {
      wv.injectJavaScript(
        `window.__extractPdfTexts(${JSON.stringify(req.id)}, ${JSON.stringify(req.cacheKey)}, ${JSON.stringify(req.pdfBase64)}); true;`
      );
    } else if (req.kind === 'pdf_page_image') {
      wv.injectJavaScript(
        `window.__renderPdfPage(${JSON.stringify(req.id)}, ${JSON.stringify(req.cacheKey)}, ${JSON.stringify(req.pageNumber)}, ${JSON.stringify(req.pdfBase64)}); true;`
      );
    } else {
      wv.injectJavaScript(
        `window.__decodeImage(${JSON.stringify(req.id)}, ${JSON.stringify(req.imageBase64)}, ${JSON.stringify(req.mimeType)}, ${JSON.stringify(req.maxDimension)}); true;`
      );
    }
  }, []);

  const dispatchNextRef = useRef<() => void>(() => {});

  useEffect(() => {
    const queue = queueRef.current;

    const dispatchNext = () => {
      if (inFlightRef.current || queue.length === 0) return;
      const next = queue.shift()!;
      const timeoutMs =
        next.kind === 'pdf_texts' ? 45000 : next.kind === 'image' ? 15000 : 20000;

      const timer = setTimeout(() => {
        if (inFlightRef.current?.req.id !== next.id) return;
        inFlightRef.current = null;
        lastCachedKeyRef.current = null;
        webViewLoadedRef.current = false;
        setWebViewEpoch((e) => e + 1);
        if (next.kind === 'pdf_page_image') {
          next.resolve({ result: null });
        } else {
          next.resolve(null);
        }
        dispatchNext();
      }, timeoutMs);

      inFlightRef.current = { req: next, timer };

      const curMode = bridgeModeRef.current;
      const needUpgrade =
        curMode === 'none' || (curMode === 'image' && next.kind !== 'image');
      if (needUpgrade) {
        const targetMode: BridgeMode = next.kind === 'image' ? 'image' : 'pdf';
        bridgeModeRef.current = targetMode;
        webViewLoadedRef.current = false;
        setBridgeMode(targetMode);
        return;
      }

      if (webViewLoadedRef.current && webViewRef.current) {
        injectRequest(next);
      }
    };

    dispatchNextRef.current = dispatchNext;

    const getPdfSessionKey = (bytes: Uint8Array): string => {
      let key = pdfKeyMapRef.current.get(bytes);
      if (!key) {
        key = `pdf_${++pdfSessionSeqRef.current}_${bytes.length}`;
        pdfKeyMapRef.current.set(bytes, key);
      }
      return key;
    };

    const enqueue = (req: RenderRequest) => {
      queue.push(req);
      dispatchNext();
    };

    registerNativePdfRenderer((bytes: Uint8Array) => {
      return new Promise<WebPdfInspection | null>((resolve) => {
        const id = ++reqSeqRef.current;
        enqueue({ kind: 'pdf', id, pdfBase64: uint8ToBase64(bytes), resolve });
      });
    });

    registerNativePdfTextsExtractor(async (bytes: Uint8Array) => {
      const cacheKey = getPdfSessionKey(bytes);
      const result = await new Promise<WebPdfPageTextsResult | null>((resolve) => {
        const id = ++reqSeqRef.current;
        enqueue({
          kind: 'pdf_texts',
          id,
          cacheKey,
          pdfBase64: uint8ToBase64(bytes),
          resolve,
        });
      });
      if (result) {
        lastCachedKeyRef.current = cacheKey;
      }
      return result;
    });

    registerNativePdfPageRenderer(async (bytes: Uint8Array, pageNumber: number) => {
      const cacheKey = getPdfSessionKey(bytes);
      const useCachedOnly = lastCachedKeyRef.current === cacheKey;
      const firstAttempt = await new Promise<{
        result: WebPdfPageImageResult | null;
        cacheMiss?: boolean;
      }>((resolve) => {
        const id = ++reqSeqRef.current;
        enqueue({
          kind: 'pdf_page_image',
          id,
          cacheKey,
          pageNumber,
          pdfBase64: useCachedOnly ? '' : uint8ToBase64(bytes),
          resolve,
        });
      });
      if (firstAttempt.result) {
        lastCachedKeyRef.current = cacheKey;
        return firstAttempt.result;
      }
      if (!firstAttempt.cacheMiss) return null;

      lastCachedKeyRef.current = null;
      const retryAttempt = await new Promise<{
        result: WebPdfPageImageResult | null;
        cacheMiss?: boolean;
      }>((resolve) => {
        const id = ++reqSeqRef.current;
        enqueue({
          kind: 'pdf_page_image',
          id,
          cacheKey,
          pageNumber,
          pdfBase64: uint8ToBase64(bytes),
          resolve,
        });
      });
      if (retryAttempt.result) {
        lastCachedKeyRef.current = cacheKey;
      }
      return retryAttempt.result;
    });

    registerNativeImageDecoder((base64: string, mimeType: string, maxDimension = 1600) => {
      return new Promise<DecodedRgbaImage | null>((resolve) => {
        const id = ++reqSeqRef.current;
        enqueue({ kind: 'image', id, imageBase64: base64, mimeType, maxDimension, resolve });
      });
    });

    return () => {
      registerNativePdfRenderer(null);
      registerNativePdfTextsExtractor(null);
      registerNativePdfPageRenderer(null);
      registerNativeImageDecoder(null);
      if (inFlightRef.current) {
        clearTimeout(inFlightRef.current.timer);
        const pending = inFlightRef.current.req;
        inFlightRef.current = null;
        if (pending.kind === 'pdf_page_image') {
          pending.resolve({ result: null });
        } else {
          pending.resolve(null);
        }
      }
      while (queue.length > 0) {
        const item = queue.shift()!;
        if (item.kind === 'pdf_page_image') {
          item.resolve({ result: null });
        } else {
          item.resolve(null);
        }
      }
    };
  }, [injectRequest]);

  if (bridgeMode === 'none') return null;

  const handleLoadEnd = () => {
    webViewLoadedRef.current = true;
    const current = inFlightRef.current?.req;
    if (current) {
      injectRequest(current);
    }
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type:
          | 'result'
          | 'pdf_texts_result'
          | 'pdf_page_image_result'
          | 'image_result'
          | 'cache_miss'
          | 'error';
        id: number;
        extractedText?: string;
        renderedImageBase64?: string | null;
        renderedMimeType?: 'image/jpeg' | 'image/png';
        renderedPageCount?: number;
        pageCount?: number;
        pages?: { pageNumber: number; text: string }[];
        pageNumber?: number;
        imageBase64?: string;
        mimeType?: 'image/jpeg';
        width?: number;
        height?: number;
        rgbaBase64?: string;
      };
      const flight = inFlightRef.current;
      if (!flight || flight.req.id !== msg.id) return;

      clearTimeout(flight.timer);
      inFlightRef.current = null;
      const req = flight.req;

      if (req.kind === 'pdf' && msg.type === 'result') {
        req.resolve({
          extractedText: msg.extractedText ?? '',
          renderedImageBase64: msg.renderedImageBase64 ?? null,
          renderedMimeType: msg.renderedMimeType ?? 'image/jpeg',
          renderedPageCount: msg.renderedPageCount,
        });
      } else if (req.kind === 'pdf_texts' && msg.type === 'pdf_texts_result') {
        req.resolve({
          pageCount: msg.pageCount ?? (msg.pages?.length ?? 0),
          pages: msg.pages ?? [],
        });
      } else if (req.kind === 'pdf_page_image') {
        if (msg.type === 'cache_miss') {
          req.resolve({ result: null, cacheMiss: true });
        } else if (msg.type === 'pdf_page_image_result' && msg.imageBase64) {
          req.resolve({
            result: {
              pageNumber: msg.pageNumber ?? req.pageNumber,
              imageBase64: msg.imageBase64,
              mimeType: 'image/jpeg',
            },
          });
        } else {
          req.resolve({ result: null });
        }
      } else if (
        req.kind === 'image' &&
        msg.type === 'image_result' &&
        msg.width &&
        msg.height &&
        msg.rgbaBase64
      ) {
        req.resolve({
          width: msg.width,
          height: msg.height,
          rgba: base64ToUint8(msg.rgbaBase64),
        });
      } else {
        req.resolve(null);
      }

      dispatchNextRef.current();
    } catch {
      // Ignore unrelated messages
    }
  };

  return (
    <View style={styles.hidden} pointerEvents="none">
      <TypedWebView
        key={`bridge_${bridgeMode}_${webViewEpoch}`}
        ref={webViewRef}
        originWhitelist={['*']}
        javaScriptEnabled
        source={{ html }}
        onLoadEnd={handleLoadEnd}
        onMessage={handleMessage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0.01,
    overflow: 'hidden',
  },
});
