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
 * (e.g. `1O^9/L`, `10*9/L`, full-width punctuation).
 */
export function cleanOcrTextForLabReport(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/1[Oo]\s*[\^*×]?\s*(9|12)\s*\/\s*[Ll]/g, '10^$1/L')
    .replace(/10\s*\*\s*(9|12)\s*\/\s*[Ll]/g, '10^$1/L')
    .replace(/[＜]/g, '<')
    .replace(/[＞]/g, '>')
    .replace(/[：]/g, '：')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/**
 * Extract readable table rows from SLANet HTML (`<table><tr><td>...`).
 * Joins cells with triple spaces so column boundaries stay intact for `parseCbcTextToValues`.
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

    if (cells.length > 0) {
      lines.push(cells.join('   '));
    }
  }

  return lines;
}

/**
 * Reconstruct reading-order lines from OCR bounding quads by clustering boxes
 * with overlapping Y ranges and sorting each row left-to-right by X.
 */
export function groupOcrDetectionsIntoLines(detections: readonly OcrDetectionLike[]): string[] {
  interface BoxSpan {
    text: string;
    xmin: number;
    xmax: number;
    centerY: number;
    height: number;
  }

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
      centerY: (ymin + ymax) / 2,
      height: Math.max(4, ymax - ymin),
    });
  }

  if (spans.length === 0) return [];

  const sortedHeights = spans.map((s) => s.height).sort((a, b) => a - b);
  const medianHeight = sortedHeights[Math.floor(sortedHeights.length / 2)] ?? 16;
  const rowTolerance = Math.max(8, medianHeight * 0.55);

  spans.sort((a, b) => a.centerY - b.centerY || a.xmin - b.xmin);

  const rows: { avgY: number; items: BoxSpan[] }[] = [];
  for (const span of spans) {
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
