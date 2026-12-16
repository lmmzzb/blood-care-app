export interface OcrPointLike {
  x: number;
  y: number;
}

export interface OcrDetectionLike {
  text: string;
  confidence?: number;
  quad: readonly OcrPointLike[];
}

export interface OcrBlockLike {
  regionType?: string;
  text?: string;
  lines?: readonly OcrDetectionLike[];
  isTable?: boolean;
  tableHtml?: string;
}

export interface OcrOutputLike {
  blocks?: readonly OcrBlockLike[];
  detections?: readonly OcrDetectionLike[];
}

interface BoxSpan {
  text: string;
  xmin: number;
  xmax: number;
  centerX: number;
  centerY: number;
  height: number;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/**
 * Clean common OCR character confusions on Chinese medical lab reports
 * (e.g. `1O^9/L`, `10E9/L`, `10*9/L`, `μ mol/L`, full-width punctuation).
 */
export function cleanOcrTextForLabReport(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/1[Oo0]\s*[Ee]\s*(9|12)\s*\/\s*[Ll]/g, '10^$1/L')
    .replace(/1[Oo]\s*[\^*×]?\s*(9|12)\s*\/\s*[Ll]/g, '10^$1/L')
    .replace(/10\s*\*\s*(9|12)\s*\/\s*[Ll]/g, '10^$1/L')
    .replace(/[μu]\s+mol\s*\/\s*[Ll]/gi, 'μmol/L')
    .replace(/[＜]/g, '<')
    .replace(/[＞]/g, '>')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function isLikelyValueOrUnitCell(cell: string): boolean {
  const t = cell.trim();
  if (!t) return false;
  if (/^[↑↓危HHLL*-]+$/i.test(t)) return true;
  if (/^[<＜≤]?\d+(?:\.\d+)?(?:\s*[-~～\u2013]\s*\d+(?:\.\d+)?)?[↑↓]?$/.test(t)) return true;
  if (/(?:g\/L|U\/L|mmol\/L|[μu]\s*mol\/L|mg\/L|ml\/min|10\^\d+\/L|10E\d+\/L|^%$)/i.test(t)) {
    return true;
  }
  return false;
}

function isLikelyIndicatorNameCell(cell: string): boolean {
  const t = cell.trim();
  if (!t || isLikelyValueOrUnitCell(t)) return false;
  return /[\u4e00-\u9fa5]{2,}|^(?:钾|钠|氯|镁)$/.test(t);
}

/**
 * Extract readable table rows from SLANet HTML (`<table><tr><td>...`).
 * Automatically splits side-by-side 2-column lab report rows into two lines.
 */
export function parseTableHtmlToLines(tableHtml: string): string[] {
  if (!tableHtml || !tableHtml.trim()) return [];

  const lines: string[] = [];
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
    const rowBody = rowMatch[1] ?? '';
    const cells: string[] = [];
    const cellRegex = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const stripped = decodeHtmlEntities((cellMatch[1] ?? '').replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      if (stripped) {
        cells.push(stripped);
      }
    }

    if (cells.length === 0) continue;

    // Detect 2-column side-by-side layout (e.g. left indicator+value+range+unit | right indicator+value+range+unit)
    let splitIdx = -1;
    if (cells.length >= 6) {
      for (let i = 3; i <= cells.length - 2; i++) {
        if (isLikelyValueOrUnitCell(cells[i - 1] ?? '') && isLikelyIndicatorNameCell(cells[i] ?? '')) {
          splitIdx = i;
          break;
        }
      }
    }

    if (splitIdx !== -1) {
      const left = cells.slice(0, splitIdx).join('   ').trim();
      const right = cells.slice(splitIdx).join('   ').trim();
      if (left) lines.push(left);
      if (right) lines.push(right);
    } else {
      lines.push(cells.join('   '));
    }
  }

  return lines;
}

function clusterSpansToLines(spans: BoxSpan[]): string[] {
  if (spans.length === 0) return [];

  const sortedHeights = spans.map((s) => s.height).sort((a, b) => a - b);
  const medianHeight = sortedHeights[Math.floor(sortedHeights.length / 2)] ?? 16;
  const rowTolerance = Math.max(8, medianHeight * 0.55);

  const sorted = [...spans].sort((a, b) => a.centerY - b.centerY || a.xmin - b.xmin);

  const rows: { avgY: number; items: BoxSpan[] }[] = [];
  for (const span of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(span.centerY - lastRow.avgY) > rowTolerance) {
      rows.push({ avgY: span.centerY, items: [span] });
    } else {
      lastRow.items.push(span);
      lastRow.avgY =
        lastRow.items.reduce((sum, item) => sum + item.centerY, 0) / lastRow.items.length;
    }
  }

  return rows.map((row) => {
    row.items.sort((a, b) => a.xmin - b.xmin);
    return row.items.map((item) => item.text).join('   ').trim();
  });
}

function toBoxSpans(detections: readonly OcrDetectionLike[]): BoxSpan[] {
  const spans: BoxSpan[] = [];
  for (const det of detections) {
    const cleanText = det.text?.trim();
    if (!cleanText || !det.quad || det.quad.length === 0) continue;

    let xmin = Infinity;
    let xmax = -Infinity;
    let ymin = Infinity;
    let ymax = -Infinity;
    for (const pt of det.quad) {
      if (pt.x < xmin) xmin = pt.x;
      if (pt.x > xmax) xmax = pt.x;
      if (pt.y < ymin) ymin = pt.y;
      if (pt.y > ymax) ymax = pt.y;
    }

    spans.push({
      text: cleanText,
      xmin,
      xmax,
      centerX: (xmin + xmax) / 2,
      centerY: (ymin + ymax) / 2,
      height: Math.max(4, ymax - ymin),
    });
  }
  return spans;
}

/**
 * Reconstruct reading-order lines from OCR bounding quads by clustering boxes
 * with overlapping Y ranges and sorting each row left-to-right by X.
 * Automatically detects and separates side-by-side 2-column lab tables.
 */
export function groupOcrDetectionsIntoLines(detections: readonly OcrDetectionLike[]): string[] {
  const spans = toBoxSpans(detections);
  if (spans.length === 0) return [];

  let minX = Infinity;
  let maxX = -Infinity;
  for (const s of spans) {
    if (s.xmin < minX) minX = s.xmin;
    if (s.xmax > maxX) maxX = s.xmax;
  }

  // Check if the block/page is genuinely a 2-column side-by-side lab report:
  // Column 2 must contain an indicator name followed by a numeric/qualitative result
  // (avoiding false splits on single-column tables whose rightmost column is 检测方法 like 电阻抗法/比色法).
  const totalW = maxX - minX;
  if (totalW > 120 && spans.length >= 12) {
    const splitX = minX + totalW * 0.48;
    const rawRows = clusterSpansToLines(spans);
    const twoColRowRe =
      /(?:g\/L|U\/L|mmol\/L|[μu]\s*mol\/L|mg\/L|ml\/min|10\^\d+\/L|10E\d+\/L|fL|pg|%|\d+\.\d+\s*[-~～]\s*\d+\.\d+)\s+(?:★?[\u4e00-\u9fa5A-Za-z0-9#%\-]{2,24}|钾|钠|氯|镁)\s+(?:[↑↓HL*]\s*)?(?:[<＜≤]?\d+(?:\.\d+)?|-{2,}|未检出|阴性)/i;
    let twoColLikeCount = 0;
    for (const rowText of rawRows) {
      if (
        twoColRowRe.test(rowText) ||
        /(?:实验项目|项目名称|序号).*?(?:实验项目|项目名称|序号)/.test(rowText)
      ) {
        twoColLikeCount++;
      }
    }

    const leftSpans = spans.filter((s) => s.centerX < splitX);
    const rightSpans = spans.filter((s) => s.centerX >= splitX);
    const leftHasMeasurements = leftSpans.filter((s) => /\d+\.\d+/.test(s.text)).length >= 3;

    if (twoColLikeCount >= 3 && leftHasMeasurements && rightSpans.length >= 6) {
      return [...clusterSpansToLines(leftSpans), ...clusterSpansToLines(rightSpans)];
    }
  }

  return clusterSpansToLines(spans);
}

/**
 * Convert `@react-native-ocr/core` result (`blocks` + `detections`) into clean
 * line-oriented lab report text suitable for `parseCbcTextToValues`.
 */
export function ocrOutputToReportText(output: OcrOutputLike): string {
  const allLines: string[] = [];

  for (const block of output.blocks ?? []) {
    if (block.isTable && block.tableHtml) {
      const tableLines = parseTableHtmlToLines(block.tableHtml);
      if (tableLines.length > 0) {
        allLines.push(...tableLines);
        continue;
      }
    }

    if (block.lines && block.lines.length > 0) {
      const grouped = groupOcrDetectionsIntoLines(block.lines);
      if (grouped.length > 0) {
        allLines.push(...grouped);
        continue;
      }
    }

    if (block.text && block.text.trim()) {
      allLines.push(block.text.trim());
    }
  }

  if (allLines.length === 0 && output.detections && output.detections.length > 0) {
    allLines.push(...groupOcrDetectionsIntoLines(output.detections));
  }

  return cleanOcrTextForLabReport(allLines.join('\n'));
}
