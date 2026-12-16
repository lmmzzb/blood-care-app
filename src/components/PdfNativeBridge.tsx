import { inflate } from 'pako';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { base64ToUint8, uint8ToBase64 } from '@/services/pdfInspector';
import {
  type DecodedRgbaImage,
  type WebPdfInspection,
  registerNativeImageDecoder,
  registerNativePdfRenderer,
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
  | { kind: 'pdf'; id: number; pdfBase64: string }
  | { kind: 'image'; id: number; imageBase64: string; mimeType: string; maxDimension: number };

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

  window.__renderPdf = async function(reqId, b64) {
    try {
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var task = window.pdfjsLib.getDocument({
        data: bytes,
        useSystemFonts: true,
        isEvalSupported: false
      });
      var pdf = await task.promise;
      try {
        var pageLimit = Math.min(pdf.numPages, 3);
        var allLines = [];
        for (var p = 1; p <= pageLimit; p++) {
          var page = await pdf.getPage(p);
          var tc = await page.getTextContent();
          var lines = groupItems(tc.items || []);
          for (var k = 0; k < lines.length; k++) allLines.push(lines[k]);
        }

        var renderedImageBase64 = null;
        var renderedPageCount = 0;
        try {
          var renderPages = [];
          var baseSizes = [];
          for (var rp = 1; rp <= pageLimit; rp++) {
            var rPage = await pdf.getPage(rp);
            var rVp = rPage.getViewport({ scale: 1.0 });
            renderPages.push(rPage);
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
          if (idx !== -1) renderedImageBase64 = dataUrl.slice(idx + 1);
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
})();
</script>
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
})();
</script>
</body>
</html>`;
}

export function PdfNativeBridge(): React.ReactElement | null {
  const webViewRef = useRef<WebViewHandle | null>(null);
  const resolverRef = useRef<
    | {
        kind: 'pdf';
        id: number;
        resolve: (res: WebPdfInspection | null) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    | {
        kind: 'image';
        id: number;
        resolve: (res: DecodedRgbaImage | null) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    | null
  >(null);
  const reqSeqRef = useRef(0);
  const [activeRequest, setActiveRequest] = useState<RenderRequest | null>(null);

  const html = useMemo(() => {
    if (!activeRequest) return '';
    return activeRequest.kind === 'pdf'
      ? buildBridgeHtml(getPdfJsBundleScript())
      : buildImageDecodeHtml();
  }, [activeRequest]);

  useEffect(() => {
    const clearPending = () => {
      if (resolverRef.current) {
        clearTimeout(resolverRef.current.timer);
        resolverRef.current.resolve(null);
        resolverRef.current = null;
      }
    };

    registerNativePdfRenderer((bytes: Uint8Array) => {
      return new Promise<WebPdfInspection | null>((resolve) => {
        clearPending();
        const id = ++reqSeqRef.current;
        const timer = setTimeout(() => {
          if (resolverRef.current?.id === id) {
            resolverRef.current = null;
            setActiveRequest(null);
            resolve(null);
          }
        }, 20000);

        resolverRef.current = { kind: 'pdf', id, resolve, timer };
        setActiveRequest({ kind: 'pdf', id, pdfBase64: uint8ToBase64(bytes) });
      });
    });

    registerNativeImageDecoder((base64: string, mimeType: string, maxDimension = 1600) => {
      return new Promise<DecodedRgbaImage | null>((resolve) => {
        clearPending();
        const id = ++reqSeqRef.current;
        const timer = setTimeout(() => {
          if (resolverRef.current?.id === id) {
            resolverRef.current = null;
            setActiveRequest(null);
            resolve(null);
          }
        }, 15000);

        resolverRef.current = { kind: 'image', id, resolve, timer };
        setActiveRequest({ kind: 'image', id, imageBase64: base64, mimeType, maxDimension });
      });
    });

    return () => {
      registerNativePdfRenderer(null);
      registerNativeImageDecoder(null);
      clearPending();
    };
  }, []);

  if (!activeRequest) return null;

  const handleLoadEnd = () => {
    if (activeRequest.kind === 'pdf') {
      webViewRef.current?.injectJavaScript(
        `window.__renderPdf(${JSON.stringify(activeRequest.id)}, ${JSON.stringify(activeRequest.pdfBase64)}); true;`
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.__decodeImage(${JSON.stringify(activeRequest.id)}, ${JSON.stringify(activeRequest.imageBase64)}, ${JSON.stringify(activeRequest.mimeType)}, ${JSON.stringify(activeRequest.maxDimension)}); true;`
      );
    }
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type: 'result' | 'image_result' | 'error';
        id: number;
        extractedText?: string;
        renderedImageBase64?: string | null;
        renderedMimeType?: 'image/jpeg' | 'image/png';
        renderedPageCount?: number;
        width?: number;
        height?: number;
        rgbaBase64?: string;
      };
      const pending = resolverRef.current;
      if (!pending || pending.id !== msg.id) return;

      clearTimeout(pending.timer);
      resolverRef.current = null;
      setActiveRequest(null);

      if (pending.kind === 'pdf' && msg.type === 'result') {
        pending.resolve({
          extractedText: msg.extractedText ?? '',
          renderedImageBase64: msg.renderedImageBase64 ?? null,
          renderedMimeType: msg.renderedMimeType ?? 'image/jpeg',
          renderedPageCount: msg.renderedPageCount,
        });
      } else if (
        pending.kind === 'image' &&
        msg.type === 'image_result' &&
        msg.width &&
        msg.height &&
        msg.rgbaBase64
      ) {
        pending.resolve({
          width: msg.width,
          height: msg.height,
          rgba: base64ToUint8(msg.rgbaBase64),
        });
      } else {
        pending.resolve(null);
      }
    } catch {
      // Ignore unrelated messages
    }
  };

  return (
    <View style={styles.hidden} pointerEvents="none">
      <TypedWebView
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
