import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { base64ToUint8 } from '@/services/pdfInspector';

export type SummaryBlockKind =
  | 'section'
  | 'category'
  | 'table'
  | 'course'
  | 'abnormal'
  | 'normal'
  | 'sub'
  | 'bullet'
  | 'body'
  | 'spacer';

export interface SummaryVisualBlock {
  kind: SummaryBlockKind;
  text: string;
  rows?: string[][];
}

function parsePipeTableRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null;
  const cells = trimmed
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim());
  if (cells.length < 2) return null;
  return cells;
}

function isMarkdownDividerRow(cells: string[]): boolean {
  return cells.every((c) => /^:?-{2,}:?$/.test(c));
}

/**
 * Parses editable plain-text visit summary into styled visual blocks for PNG rendering.
 */
export function parseSummaryVisualBlocks(summaryText: string): SummaryVisualBlock[] {
  const rawLines = summaryText.replace(/\r\n/g, '\n').split('\n');
  const blocks: SummaryVisualBlock[] = [];
  let inCourseSection = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();

    // Skip top title line because the PNG card already renders a styled header banner
    if (i === 0 && trimmed.startsWith('【血液科随访复诊摘要】')) {
      continue;
    }

    if (!trimmed) {
      if (blocks.length > 0 && blocks[blocks.length - 1]?.kind !== 'spacer') {
        blocks.push({ kind: 'spacer', text: '' });
      }
      continue;
    }

    const tableCells = parsePipeTableRow(trimmed);
    if (tableCells) {
      if (isMarkdownDividerRow(tableCells)) {
        continue;
      }
      const prev = blocks[blocks.length - 1];
      if (prev && prev.kind === 'table' && prev.rows) {
        const expectedCols = prev.rows[0]?.length ?? tableCells.length;
        const normalized = Array.from({ length: expectedCols }, (_, idx) => tableCells[idx] ?? '');
        prev.rows.push(normalized);
      } else {
        blocks.push({ kind: 'table', text: '', rows: [tableCells] });
      }
      continue;
    }

    if (/^[一二三四五六七八九十]+、/.test(trimmed)) {
      inCourseSection = trimmed.includes('化疗') || trimmed.includes('疗程方案');
      blocks.push({ kind: 'section', text: trimmed });
    } else if (/^【[^】]+】/.test(trimmed)) {
      blocks.push({ kind: 'category', text: trimmed });
    } else if (trimmed.startsWith('异常项：')) {
      const isNormal = trimmed.includes('均在参考范围内');
      blocks.push({ kind: isNormal ? 'normal' : 'abnormal', text: trimmed });
    } else if (trimmed.endsWith('均在参考范围内')) {
      blocks.push({ kind: 'normal', text: trimmed });
    } else if (
      trimmed.startsWith('用药：') ||
      trimmed.startsWith('评估/备注：') ||
      trimmed.startsWith('↳') ||
      /^近\s*\d+\s*次趋势/.test(trimmed)
    ) {
      blocks.push({ kind: 'sub', text: trimmed.replace(/^↳\s*/, '') });
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
      blocks.push({
        kind: inCourseSection ? 'course' : 'bullet',
        text: trimmed.slice(2).trim(),
      });
    } else {
      blocks.push({ kind: 'body', text: trimmed });
    }
  }

  while (blocks[0]?.kind === 'spacer') blocks.shift();
  while (blocks[blocks.length - 1]?.kind === 'spacer') blocks.pop();

  if (blocks.length === 0) {
    blocks.push({ kind: 'body', text: '暂无复诊摘要内容' });
  }

  return blocks;
}

/**
 * Builds the self-contained HTML5 Canvas renderer used by native WebView and Web iframe.
 */
export function buildSummaryImageBridgeHtml(): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body>
<canvas id="summary-canvas"></canvas>
<script>
(function() {
  var WIDTH = 1080;
  var CARD_X = 36;
  var CARD_W = 1008;
  var CARD_PAD_X = 44;
  var INNER_W = CARD_W - CARD_PAD_X * 2;
  var FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, font) {
    ctx.font = font;
    var chars = Array.from(text || '');
    if (chars.length === 0) return [''];
    var lines = [];
    var current = '';
    for (var i = 0; i < chars.length; i++) {
      var next = current + chars[i];
      if (current && ctx.measureText(next).width > maxWidth) {
        lines.push(current);
        current = chars[i];
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function computeTableColWidths(colCount) {
    if (colCount <= 1) return [INNER_W];
    if (colCount === 2) {
      var w0 = Math.round(INNER_W * 0.56);
      return [w0, INNER_W - w0];
    }
    var nameRatio = colCount === 3 ? 0.5 : colCount === 4 ? 0.42 : 0.35;
    var nameW = Math.round(INNER_W * nameRatio);
    var refW = Math.round(INNER_W * 0.19);
    var dateCount = colCount - 2;
    var eachDateW = Math.floor((INNER_W - nameW - refW) / dateCount);
    var used = nameW + refW + eachDateW * dateCount;
    nameW += INNER_W - used;
    var widths = [nameW];
    for (var d = 0; d < dateCount; d++) widths.push(eachDateW);
    widths.push(refW);
    return widths;
  }

  function measureTableLayout(ctx, rows) {
    if (!rows || rows.length === 0) return { colWidths: [INNER_W], rowLayouts: [], h: 0 };
    var colCount = rows[0].length;
    var colWidths = computeTableColWidths(colCount);
    var rowLayouts = [];
    var totalH = 0;
    var lineH = 29;
    var padX = 12;

    for (var r = 0; r < rows.length; r++) {
      var isHeader = r === 0;
      var padY = isHeader ? 12 : 10;
      var maxLines = 1;
      var cellLinesList = [];

      for (var c = 0; c < colCount; c++) {
        var cellText = (rows[r][c] || '').trim();
        var font = isHeader
          ? '700 21px ' + FONT_FAMILY
          : c === 0
            ? '600 22px ' + FONT_FAMILY
            : c === colCount - 1
              ? '500 20px ' + FONT_FAMILY
              : '600 22px ' + FONT_FAMILY;
        var lines = wrapLines(ctx, cellText, Math.max(40, colWidths[c] - padX * 2), font);
        if (lines.length > maxLines) maxLines = lines.length;
        cellLinesList.push({ lines: lines, font: font, text: cellText });
      }

      var rowH = maxLines * lineH + padY * 2;
      rowLayouts.push({ isHeader: isHeader, h: rowH, lineH: lineH, cells: cellLinesList });
      totalH += rowH;
    }

    return { colWidths: colWidths, rowLayouts: rowLayouts, h: totalH };
  }

  function measureAndBuildLayout(ctx, blocks) {
    var items = [];
    var y = 0;

    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      if (b.kind === 'spacer') {
        y += 14;
        continue;
      }

      if (b.kind === 'section') {
        if (items.length > 0) y += 16;
        var sFont = '700 30px ' + FONT_FAMILY;
        var sLines = wrapLines(ctx, b.text, INNER_W - 22, sFont);
        var sH = sLines.length * 42;
        items.push({ kind: 'section', y: y, h: sH, lines: sLines, font: sFont, lineH: 42 });
        y += sH + 12;
      } else if (b.kind === 'category') {
        y += 6;
        var cFont = '700 24px ' + FONT_FAMILY;
        var cLines = wrapLines(ctx, b.text, INNER_W - 36, cFont);
        var cH = cLines.length * 34 + 18;
        items.push({ kind: 'category', y: y, h: cH, lines: cLines, font: cFont, lineH: 34 });
        y += cH + 8;
      } else if (b.kind === 'table' && b.rows && b.rows.length > 0) {
        var tLayout = measureTableLayout(ctx, b.rows);
        items.push({
          kind: 'table',
          y: y,
          h: tLayout.h,
          colWidths: tLayout.colWidths,
          rowLayouts: tLayout.rowLayouts
        });
        y += tLayout.h + 14;
      } else if (b.kind === 'abnormal' || b.kind === 'normal') {
        var aFont = '600 24px ' + FONT_FAMILY;
        var aLines = wrapLines(ctx, b.text, INNER_W - 36, aFont);
        var aH = aLines.length * 35 + 22;
        items.push({ kind: b.kind, y: y, h: aH, lines: aLines, font: aFont, lineH: 35 });
        y += aH + 10;
      } else if (b.kind === 'sub') {
        var subFont = '400 23px ' + FONT_FAMILY;
        var subLines = wrapLines(ctx, b.text, INNER_W - 26, subFont);
        var subH = subLines.length * 33;
        items.push({ kind: 'sub', y: y, h: subH, lines: subLines, font: subFont, lineH: 33 });
        y += subH + 6;
      } else if (b.kind === 'course') {
        if (items.length > 0 && items[items.length - 1].kind !== 'section') y += 4;
        var crsFont = '700 25px ' + FONT_FAMILY;
        var crsLines = wrapLines(ctx, b.text, INNER_W - 28, crsFont);
        var crsH = crsLines.length * 36;
        items.push({ kind: 'course', y: y, h: crsH, lines: crsLines, font: crsFont, lineH: 36 });
        y += crsH + 6;
      } else if (b.kind === 'bullet') {
        var bFont = '500 25px ' + FONT_FAMILY;
        var bLines = wrapLines(ctx, b.text, INNER_W - 28, bFont);
        var bH = bLines.length * 36;
        items.push({ kind: 'bullet', y: y, h: bH, lines: bLines, font: bFont, lineH: 36 });
        y += bH + 8;
      } else {
        var dFont = '500 25px ' + FONT_FAMILY;
        var dLines = wrapLines(ctx, b.text, INNER_W, dFont);
        var dH = dLines.length * 36;
        items.push({ kind: 'body', y: y, h: dH, lines: dLines, font: dFont, lineH: 36 });
        y += dH + 8;
      }
    }

    return { items: items, bodyHeight: y };
  }

  function renderSummaryDataUrl(blocks, generatedAtText) {
    var canvas = document.getElementById('summary-canvas');
    var ctx = canvas.getContext('2d');
    canvas.width = WIDTH;
    canvas.height = 400;

    var layout = measureAndBuildLayout(ctx, blocks);
    var headerH = 196;
    var cardTop = 152;
    var cardPadTop = 36;
    var cardPadBottom = 34;
    var footerH = 112;
    var rawTotalH = cardTop + cardPadTop + layout.bodyHeight + cardPadBottom + footerH;
    var maxH = 11500;
    var totalH = Math.min(rawTotalH, maxH);
    var cardH = totalH - cardTop - footerH;

    canvas.width = WIDTH;
    canvas.height = totalH;

    // 1. Page background
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, WIDTH, totalH);

    // 2. Top teal medical banner
    var grad = ctx.createLinearGradient(0, 0, WIDTH, headerH);
    grad.addColorStop(0, '#0D9488');
    grad.addColorStop(1, '#0F766E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WIDTH, headerH);

    // Subtle decorative circle on banner right
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.arc(WIDTH - 90, 48, 120, 0, Math.PI * 2);
    ctx.fill();

    // Shield emblem badge
    roundRectPath(ctx, 48, 42, 68, 68, 18);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(77, 57, 10, 38);
    ctx.fillRect(63, 71, 38, 10);

    // Header text
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 38px ' + FONT_FAMILY;
    ctx.fillText('血康助手 · 复诊沟通摘要', 136, 42);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.font = '500 22px ' + FONT_FAMILY;
    ctx.fillText('生成时间：' + (generatedAtText || ''), 136, 92);

    // 3. Content card
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    roundRectPath(ctx, CARD_X, cardTop, CARD_W, cardH, 26);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, CARD_X, cardTop, CARD_W, cardH, 26);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    // Clip card body
    ctx.save();
    roundRectPath(ctx, CARD_X, cardTop, CARD_W, cardH, 26);
    ctx.clip();

    var originX = CARD_X + CARD_PAD_X;
    var originY = cardTop + cardPadTop;

    for (var idx = 0; idx < layout.items.length; idx++) {
      var item = layout.items[idx];
      var iy = originY + item.y;
      if (iy > cardTop + cardH - 16) break;

      if (item.kind === 'section') {
        roundRectPath(ctx, originX, iy + 5, 8, item.h - 10, 4);
        ctx.fillStyle = '#0D9488';
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.font = item.font;
        for (var l = 0; l < item.lines.length; l++) {
          ctx.fillText(item.lines[l], originX + 22, iy + l * item.lineH);
        }
      } else if (item.kind === 'category') {
        roundRectPath(ctx, originX, iy, INNER_W, item.h, 10);
        ctx.fillStyle = '#F0FDFA';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#99F6E4';
        ctx.stroke();
        ctx.fillStyle = '#0F766E';
        ctx.font = item.font;
        for (var cl = 0; cl < item.lines.length; cl++) {
          ctx.fillText(item.lines[cl], originX + 16, iy + 9 + cl * item.lineH);
        }
      } else if (item.kind === 'table') {
        ctx.save();
        roundRectPath(ctx, originX, iy, INNER_W, item.h, 12);
        ctx.clip();

        var curY = iy;
        var colWidths = item.colWidths;
        var colCount = colWidths.length;
        for (var r = 0; r < item.rowLayouts.length; r++) {
          var rowL = item.rowLayouts[r];
          ctx.fillStyle = rowL.isHeader ? '#F0FDFA' : r % 2 === 1 ? '#FFFFFF' : '#F8FAFC';
          ctx.fillRect(originX, curY, INNER_W, rowL.h);

          var curX = originX;
          for (var c = 0; c < colCount; c++) {
            var cw = colWidths[c];
            var cell = rowL.cells[c];
            var rawCellText = cell ? cell.text : '';
            var isValueCol = !rowL.isHeader && c > 0 && c < colCount - 1;
            var isHigh = isValueCol && rawCellText.indexOf('↑') !== -1;
            var isLow = isValueCol && rawCellText.indexOf('↓') !== -1;

            if (isHigh) {
              ctx.fillStyle = 'rgba(254, 226, 226, 0.5)';
              ctx.fillRect(curX, curY, cw, rowL.h);
            } else if (isLow) {
              ctx.fillStyle = 'rgba(219, 234, 254, 0.5)';
              ctx.fillRect(curX, curY, cw, rowL.h);
            }

            if (c > 0) {
              ctx.strokeStyle = rowL.isHeader ? '#CCFBF1' : '#E2E8F0';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(curX, curY);
              ctx.lineTo(curX, curY + rowL.h);
              ctx.stroke();
            }

            if (cell) {
              ctx.font = (isHigh || isLow) ? '700 22px ' + FONT_FAMILY : cell.font;
              ctx.fillStyle = rowL.isHeader
                ? '#0F766E'
                : isHigh
                  ? '#DC2626'
                  : isLow
                    ? '#2563EB'
                    : (rawCellText === '--' || rawCellText === '/')
                      ? '#94A3B8'
                      : c === colCount - 1
                        ? '#64748B'
                        : '#0F172A';

              var textBlockH = cell.lines.length * rowL.lineH;
              var textStartY = curY + Math.max(6, (rowL.h - textBlockH) / 2);
              if (c === 0) {
                ctx.textAlign = 'left';
                for (var tl = 0; tl < cell.lines.length; tl++) {
                  ctx.fillText(cell.lines[tl], curX + 12, textStartY + tl * rowL.lineH);
                }
              } else {
                ctx.textAlign = 'center';
                for (var tc = 0; tc < cell.lines.length; tc++) {
                  ctx.fillText(cell.lines[tc], curX + cw / 2, textStartY + tc * rowL.lineH);
                }
                ctx.textAlign = 'left';
              }
            }
            curX += cw;
          }

          ctx.strokeStyle = rowL.isHeader ? '#99F6E4' : '#E2E8F0';
          ctx.lineWidth = rowL.isHeader ? 1.5 : 1;
          ctx.beginPath();
          ctx.moveTo(originX, curY + rowL.h);
          ctx.lineTo(originX + INNER_W, curY + rowL.h);
          ctx.stroke();

          curY += rowL.h;
        }
        ctx.restore();

        roundRectPath(ctx, originX, iy, INNER_W, item.h, 12);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#CBD5E1';
        ctx.stroke();
      } else if (item.kind === 'abnormal') {
        roundRectPath(ctx, originX, iy, INNER_W, item.h, 12);
        ctx.fillStyle = '#FEF2F2';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#FECACA';
        ctx.stroke();
        ctx.fillStyle = '#B91C1C';
        ctx.font = item.font;
        for (var al = 0; al < item.lines.length; al++) {
          ctx.fillText(item.lines[al], originX + 18, iy + 11 + al * item.lineH);
        }
      } else if (item.kind === 'normal') {
        roundRectPath(ctx, originX, iy, INNER_W, item.h, 12);
        ctx.fillStyle = '#ECFDF5';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#A7F3D0';
        ctx.stroke();
        ctx.fillStyle = '#047857';
        ctx.font = item.font;
        for (var nl = 0; nl < item.lines.length; nl++) {
          ctx.fillText(item.lines[nl], originX + 18, iy + 11 + nl * item.lineH);
        }
      } else if (item.kind === 'sub') {
        ctx.fillStyle = '#475569';
        ctx.font = item.font;
        for (var sl = 0; sl < item.lines.length; sl++) {
          ctx.fillText(item.lines[sl], originX + 26, iy + sl * item.lineH);
        }
      } else if (item.kind === 'course') {
        ctx.fillStyle = '#0D9488';
        ctx.beginPath();
        ctx.arc(originX + 9, iy + 16, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.font = item.font;
        for (var crl = 0; crl < item.lines.length; crl++) {
          ctx.fillText(item.lines[crl], originX + 26, iy + crl * item.lineH);
        }
      } else if (item.kind === 'bullet') {
        ctx.fillStyle = '#0D9488';
        ctx.beginPath();
        ctx.arc(originX + 9, iy + 16, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1E293B';
        ctx.font = item.font;
        for (var bl = 0; bl < item.lines.length; bl++) {
          ctx.fillText(item.lines[bl], originX + 26, iy + bl * item.lineH);
        }
      } else {
        ctx.fillStyle = '#1E293B';
        ctx.font = item.font;
        for (var dl = 0; dl < item.lines.length; dl++) {
          ctx.fillText(item.lines[dl], originX, iy + dl * item.lineH);
        }
      }
    }
    ctx.restore();

    // 4. Footer disclaimer
    var footerY = totalH - footerH + 28;
    ctx.fillStyle = '#64748B';
    ctx.font = '500 22px ' + FONT_FAMILY;
    var footerText = '由「血康助手」本地生成 · 仅作个人健康记录整理，不替代临床诊断';
    var fw = ctx.measureText(footerText).width;
    ctx.fillText(footerText, Math.max(40, (WIDTH - fw) / 2), footerY);

    return canvas.toDataURL('image/png');
  }

  function postOut(payload) {
    var json = JSON.stringify(payload);
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(json);
    } else if (window.parent && window.parent !== window) {
      window.parent.postMessage(json, '*');
    }
  }

  window.__renderSummaryImage = function(id, blocks, generatedAtText) {
    try {
      var dataUrl = renderSummaryDataUrl(blocks, generatedAtText);
      var prefix = 'data:image/png;base64,';
      var base64 = dataUrl.indexOf(prefix) === 0 ? dataUrl.slice(prefix.length) : '';
      if (!base64) {
        postOut({ type: 'error', id: id, error: 'PNG 生成为空' });
        return;
      }
      postOut({ type: 'result', id: id, base64: base64 });
    } catch (e) {
      postOut({ type: 'error', id: id, error: String((e && e.message) || e) });
    }
  };

  window.addEventListener('message', function(event) {
    try {
      var msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (msg && msg.type === 'render' && msg.id != null) {
        window.__renderSummaryImage(msg.id, msg.blocks || [], msg.generatedAtText || '');
      }
    } catch (_err) {
      // Ignore unrelated messages
    }
  });
})();
</script>
</body>
</html>`;
}

function renderSummaryPngOnWebViaIframe(
  blocks: SummaryVisualBlock[],
  generatedAtText: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('当前环境不支持图片生成'));
      return;
    }

    const requestId = Date.now();
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.srcdoc = buildSummaryImageBridgeHtml();

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('生成复诊摘要长图超时'));
    }, 8000);

    const onMessage = (event: MessageEvent) => {
      try {
        const msg =
          typeof event.data === 'string'
            ? (JSON.parse(event.data) as { type?: string; id?: number; base64?: string; error?: string })
            : (event.data as { type?: string; id?: number; base64?: string; error?: string });
        if (!msg || msg.id !== requestId) return;
        cleanup();
        if (msg.type === 'result' && msg.base64) {
          resolve(msg.base64);
        } else {
          reject(new Error(msg.error || '生成图片失败'));
        }
      } catch {
        // Ignore unrelated window messages
      }
    };

    window.addEventListener('message', onMessage);
    iframe.onload = () => {
      iframe.contentWindow?.postMessage(
        JSON.stringify({ type: 'render', id: requestId, blocks, generatedAtText }),
        '*'
      );
    };
    document.body.appendChild(iframe);
  });
}

export function formatSummaryTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export async function shareVisitSummaryPng(params: {
  summaryText: string;
  renderNativeBase64?: (blocks: SummaryVisualBlock[], generatedAtText: string) => Promise<string>;
}): Promise<void> {
  const blocks = parseSummaryVisualBlocks(params.summaryText);
  const generatedAtText = formatSummaryTimestamp();
  const datePart = generatedAtText.slice(0, 10);
  const fileName = `bloodcare_visit_summary_${datePart}.png`;

  if (Platform.OS === 'web') {
    const base64 = await renderSummaryPngOnWebViaIframe(blocks, generatedAtText);
    const bytes = base64ToUint8(base64);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const blob = new Blob([copy], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
    return;
  }

  if (!params.renderNativeBase64) {
    throw new Error('图片渲染桥接未就绪');
  }

  const base64 = await params.renderNativeBase64(blocks, generatedAtText);
  const bytes = base64ToUint8(base64);
  const file = new File(Paths.cache, fileName);
  if (!file.exists) {
    file.create();
  }
  await file.write(bytes);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('当前设备不支持文件/图片分享功能');
  }

  await Sharing.shareAsync(file.uri, {
    mimeType: 'image/png',
    dialogTitle: '分享复诊摘要长图',
    UTI: 'public.png',
  });
}
