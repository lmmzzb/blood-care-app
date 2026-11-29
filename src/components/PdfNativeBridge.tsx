import { inflate } from 'pako';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { uint8ToBase64 } from '@/services/pdfInspector';
import {
  type WebPdfInspection,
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

interface RenderRequest {
  id: number;
  pdfBase64: string;
}

let cachedBundleJs: string | null = null;

function base64ToUint8(b64: string): Uint8Array {
  const lookup = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/=+$/, '');
  const len = Math.floor((clean.length * 3) / 4);
  const bytes = new Uint8Array(len);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = lookup.indexOf(clean[i]);
    const e2 = lookup.indexOf(clean[i + 1]);
    const e3 = i + 2 < clean.length ? lookup.indexOf(clean[i + 2]) : 0;
    const e4 = i + 3 < clean.length ? lookup.indexOf(clean[i + 3]) : 0;
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (i + 2 < clean.length) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (i + 3 < clean.length) bytes[p++] = ((e3 & 3) << 6) | e4;
  }
  return bytes;
}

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
  function groupItems(items) {
    var spans = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var text = item.str ? item.str.trim() : '';
      if (!text) continue;
      var t = item.transform || [1,0,0,1,0,0];
      spans.push({ x: t[4] || 0, y: t[5] || 0, text: text });
    }
    if (!spans.length) return [];
    spans.sort(function(a, b) { return (b.y - a.y) || (a.x - b.x); });
    var rows = [];
    for (var j = 0; j < spans.length; j++) {
      var s = spans[j];
      var last = rows[rows.length - 1];
      if (!last || Math.abs(last[0].y - s.y) > 4.5) {
        rows.push([s]);
      } else {
        last.push(s);
      }
    }
    return rows.map(function(row) {
      row.sort(function(a, b) { return a.x - b.x; });
      return row.map(function(x) { return x.text; }).join(' ')
        .replace(/([\\u4e00-\\u9fa5])\\s+(?=[\\u4e00-\\u9fa5])/g, '$1')
        .trim();
    });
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
        try {
          var page1 = await pdf.getPage(1);
          var baseVp = page1.getViewport({ scale: 1.0 });
          var scale = Math.min(2.2, Math.max(1.2, 1800 / Math.max(baseVp.width, baseVp.height)));
          var viewport = page1.getViewport({ scale: scale });
          var canvas = document.getElementById('c');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page1.render({ canvasContext: ctx, viewport: viewport }).promise;
          var dataUrl = canvas.toDataURL('image/jpeg', 0.92);
          var idx = dataUrl.indexOf(',');
          if (idx !== -1) renderedImageBase64 = dataUrl.slice(idx + 1);
        } catch (renderErr) {
          renderedImageBase64 = null;
        }

        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'result',
          id: reqId,
          extractedText: allLines.join('\\n').trim(),
          renderedImageBase64: renderedImageBase64,
          renderedMimeType: 'image/jpeg'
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

export function PdfNativeBridge(): React.ReactElement | null {
  const webViewRef = useRef<WebViewHandle | null>(null);
  const resolverRef = useRef<{
    id: number;
    resolve: (res: WebPdfInspection | null) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const reqSeqRef = useRef(0);
  const [activeRequest, setActiveRequest] = useState<RenderRequest | null>(null);

  const html = useMemo(() => {
    if (!activeRequest) return '';
    return buildBridgeHtml(getPdfJsBundleScript());
  }, [activeRequest]);

  useEffect(() => {
    registerNativePdfRenderer((bytes: Uint8Array) => {
      return new Promise<WebPdfInspection | null>((resolve) => {
        if (resolverRef.current) {
          clearTimeout(resolverRef.current.timer);
          resolverRef.current.resolve(null);
        }

        const id = ++reqSeqRef.current;
        const timer = setTimeout(() => {
          if (resolverRef.current?.id === id) {
            resolverRef.current = null;
            setActiveRequest(null);
            resolve(null);
          }
        }, 20000);

        resolverRef.current = { id, resolve, timer };
        setActiveRequest({ id, pdfBase64: uint8ToBase64(bytes) });
      });
    });

    return () => {
      registerNativePdfRenderer(null);
      if (resolverRef.current) {
        clearTimeout(resolverRef.current.timer);
        resolverRef.current.resolve(null);
        resolverRef.current = null;
      }
    };
  }, []);

  if (!activeRequest) return null;

  const handleLoadEnd = () => {
    webViewRef.current?.injectJavaScript(
      `window.__renderPdf(${JSON.stringify(activeRequest.id)}, ${JSON.stringify(activeRequest.pdfBase64)}); true;`
    );
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type: 'result' | 'error';
        id: number;
        extractedText?: string;
        renderedImageBase64?: string | null;
        renderedMimeType?: 'image/jpeg' | 'image/png';
      };
      const pending = resolverRef.current;
      if (!pending || pending.id !== msg.id) return;

      clearTimeout(pending.timer);
      resolverRef.current = null;
      setActiveRequest(null);

      if (msg.type === 'result') {
        pending.resolve({
          extractedText: msg.extractedText ?? '',
          renderedImageBase64: msg.renderedImageBase64 ?? null,
          renderedMimeType: msg.renderedMimeType ?? 'image/jpeg',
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
