import { deflate, inflate } from 'pako';

export interface EmbeddedImageAsset {
  base64: string;
  mimeType: 'image/jpeg' | 'image/png';
  pixelArea: number;
}

export interface PdfPageInspection {
  pageNumber: number;
  extractedText: string;
  embeddedImage: EmbeddedImageAsset | null;
}

export interface PdfInspectionResult {
  extractedText: string;
  embeddedJpegBase64: string | null;
  embeddedImage: EmbeddedImageAsset | null;
  imageCount: number;
  diagnostics: string;
  pageCount: number;
  isEncrypted: boolean;
  pages: PdfPageInspection[];
}

interface PdfObject {
  id: number;
  dictText: string;
  rawText: string;
  streamBytes: Uint8Array | null;
}

interface FontCMap {
  codeByteLen: 1 | 2;
  map: Map<number, string>;
}

interface TextSpan {
  x: number;
  y: number;
  text: string;
}

function uint8ToLatin1(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let result = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    result += String.fromCharCode(...slice);
  }
  return result;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    output +=
      chars[(n >> 18) & 63] +
      chars[(n >> 12) & 63] +
      chars[(n >> 6) & 63] +
      chars[n & 63];
  }
  if (i < bytes.length) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const n = (b0 << 16) | (b1 << 8);
    output += chars[(n >> 18) & 63] + chars[(n >> 12) & 63];
    output += i + 1 < bytes.length ? chars[(n >> 6) & 63] : '=';
    output += '=';
  }
  return output;
}

export function base64ToUint8(b64: string): Uint8Array {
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

function skipWsAndComments(text: string, pos: number): number {
  let i = pos;
  while (i < text.length) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\0') {
      i++;
    } else if (ch === '%') {
      while (i < text.length && text[i] !== '\r' && text[i] !== '\n') i++;
    } else {
      break;
    }
  }
  return i;
}

function readStreamBounds(
  latin1: string,
  searchFrom: number,
  limit: number
): { dictEnd: number; dataStart: number; dataEnd: number; afterStream: number } | null {
  const streamIdx = latin1.indexOf('stream', searchFrom);
  if (streamIdx === -1 || streamIdx >= limit) return null;

  // Make sure `stream` is not part of another word like `endstream`
  if (streamIdx > 0 && /[A-Za-z0-9_]/.test(latin1[streamIdx - 1])) {
    return null;
  }

  let dataStart = streamIdx + 6;
  if (latin1[dataStart] === '\r' && latin1[dataStart + 1] === '\n') {
    dataStart += 2;
  } else if (latin1[dataStart] === '\n' || latin1[dataStart] === '\r') {
    dataStart += 1;
  } else {
    return null;
  }

  const endStreamIdx = latin1.indexOf('endstream', dataStart);
  if (endStreamIdx === -1) return null;

  let dataEnd = endStreamIdx;
  if (dataEnd >= dataStart + 2 && latin1[dataEnd - 2] === '\r' && latin1[dataEnd - 1] === '\n') {
    dataEnd -= 2;
  } else if (
    dataEnd >= dataStart + 1 &&
    (latin1[dataEnd - 1] === '\n' || latin1[dataEnd - 1] === '\r')
  ) {
    dataEnd -= 1;
  }

  return {
    dictEnd: streamIdx,
    dataStart,
    dataEnd,
    afterStream: endStreamIdx + 9,
  };
}

function parsePdfObjects(bytes: Uint8Array, latin1: string): Map<number, PdfObject> {
  const objects = new Map<number, PdfObject>();
  const objHeaderRegex = /(?:^|[\r\n\s])(\d+)\s+\d+\s+obj\b/g;
  let match: RegExpExecArray | null;

  while ((match = objHeaderRegex.exec(latin1)) !== null) {
    const id = Number.parseInt(match[1], 10);
    const bodyStart = match.index + match[0].length;
    const nextEndObj = latin1.indexOf('endobj', bodyStart);
    if (nextEndObj === -1) continue;

    // Check if there is a stream before endobj (or if endobj appeared inside binary stream data)
    const tentativeLimit = Math.min(latin1.length, bodyStart + 4096);
    const streamBounds = readStreamBounds(latin1, bodyStart, tentativeLimit);

    let dictText = '';
    let rawText = '';
    let streamBytes: Uint8Array | null = null;
    let objEnd = nextEndObj;

    if (streamBounds && streamBounds.dictEnd <= nextEndObj) {
      dictText = latin1.slice(bodyStart, streamBounds.dictEnd).trim();
      let dataEnd = streamBounds.dataEnd;
      const directLenMatch = dictText.match(/\/Length\s+(\d+)\b(?!\s+\d+\s+R)/);
      if (directLenMatch) {
        const declaredLen = Number.parseInt(directLenMatch[1], 10);
        const endStreamStart = streamBounds.afterStream - 9;
        if (
          !Number.isNaN(declaredLen) &&
          declaredLen > 0 &&
          streamBounds.dataStart + declaredLen <= endStreamStart
        ) {
          dataEnd = streamBounds.dataStart + declaredLen;
        }
      }
      streamBytes = bytes.subarray(streamBounds.dataStart, dataEnd);
      const realEndObj = latin1.indexOf('endobj', streamBounds.afterStream);
      objEnd = realEndObj !== -1 ? realEndObj : streamBounds.afterStream;
      rawText = dictText;
    } else {
      rawText = latin1.slice(bodyStart, nextEndObj).trim();
      dictText = rawText;
    }

    objects.set(id, { id, dictText, rawText, streamBytes });
    objHeaderRegex.lastIndex = objEnd + 6;
  }

  // Decompress PDF 1.5+ /ObjStm object streams so indirect Font/ToUnicode/Page objects become visible
  for (const obj of Array.from(objects.values())) {
    if (!obj.streamBytes || !/\/Type\s*\/ObjStm\b/.test(obj.dictText)) continue;
    const decodedBytes = tryInflateStream(obj.dictText, obj.streamBytes);
    if (!decodedBytes) continue;

    const firstMatch = obj.dictText.match(/\/First\s+(\d+)/);
    const nMatch = obj.dictText.match(/\/N\s+(\d+)/);
    if (!firstMatch || !nMatch) continue;

    const firstOffset = Number.parseInt(firstMatch[1], 10);
    const count = Number.parseInt(nMatch[1], 10);
    if (Number.isNaN(firstOffset) || Number.isNaN(count) || firstOffset > decodedBytes.length) {
      continue;
    }

    const decodedStr = uint8ToLatin1(decodedBytes);
    const headerTokens = decodedStr
      .slice(0, firstOffset)
      .trim()
      .split(/\s+/)
      .map((s) => Number.parseInt(s, 10));

    for (let i = 0; i < count && i * 2 + 1 < headerTokens.length; i++) {
      const embeddedId = headerTokens[i * 2];
      const relOffset = headerTokens[i * 2 + 1];
      const nextRelOffset =
        i + 1 < count && (i + 1) * 2 + 1 < headerTokens.length
          ? headerTokens[(i + 1) * 2 + 1]
          : decodedStr.length - firstOffset;

      const sliceStart = firstOffset + relOffset;
      const sliceEnd = firstOffset + nextRelOffset;
      if (sliceStart >= 0 && sliceEnd > sliceStart && sliceEnd <= decodedStr.length) {
        const embeddedBody = decodedStr.slice(sliceStart, sliceEnd).trim();
        if (!objects.has(embeddedId)) {
          objects.set(embeddedId, {
            id: embeddedId,
            dictText: embeddedBody,
            rawText: embeddedBody,
            streamBytes: null,
          });
        }
      }
    }
  }

  return objects;
}

function tryInflateStream(dictText: string, streamBytes: Uint8Array): Uint8Array | null {
  if (/\/FlateDecode\b/.test(dictText)) {
    try {
      return inflate(streamBytes);
    } catch {
      return null;
    }
  }
  if (!/\/Filter\b/.test(dictText)) {
    return streamBytes;
  }
  return null;
}

function resolveIntValue(
  dictText: string,
  key: string,
  objects: Map<number, PdfObject>
): number | null {
  const refMatch = dictText.match(new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R\\b`));
  if (refMatch) {
    const target = objects.get(Number.parseInt(refMatch[1], 10));
    if (target) {
      const num = Number.parseInt(target.rawText.trim(), 10);
      if (!Number.isNaN(num)) return num;
    }
  }
  const directMatch = dictText.match(new RegExp(`/${key}\\s+(\\d+)\\b`));
  if (directMatch) {
    const num = Number.parseInt(directMatch[1], 10);
    if (!Number.isNaN(num)) return num;
  }
  return null;
}

function hexToUtf16String(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (!clean) return '';
  if (clean.length <= 2) {
    const code = Number.parseInt(clean, 16);
    return code >= 32 && code !== 127 ? String.fromCharCode(code) : '';
  }
  let out = '';
  for (let i = 0; i + 3 < clean.length; i += 4) {
    const code = Number.parseInt(clean.slice(i, i + 4), 16);
    if (code >= 0xd800 && code <= 0xdbff && i + 7 < clean.length) {
      const low = Number.parseInt(clean.slice(i + 4, i + 8), 16);
      if (low >= 0xdc00 && low <= 0xdfff) {
        const cp = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        out += String.fromCodePoint(cp);
        i += 4;
        continue;
      }
    }
    if (code >= 32 && code !== 127) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function parseToUnicodeCMap(cmapText: string): FontCMap {
  const map = new Map<number, string>();
  let codeByteLen: 1 | 2 = 2;

  const csMatch = cmapText.match(/begincodespacerange([\s\S]*?)endcodespacerange/);
  if (csMatch) {
    const firstPair = csMatch[1].match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
    if (firstPair && firstPair[1].length <= 2 && firstPair[2].length <= 2) {
      codeByteLen = 1;
    }
  }

  const bfCharRegex = /beginbfchar([\s\S]*?)endbfchar/g;
  let block: RegExpExecArray | null;
  while ((block = bfCharRegex.exec(cmapText)) !== null) {
    const entryRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let m: RegExpExecArray | null;
    while ((m = entryRegex.exec(block[1])) !== null) {
      const src = Number.parseInt(m[1], 16);
      const dst = hexToUtf16String(m[2]);
      if (!Number.isNaN(src) && dst) {
        map.set(src, dst);
      }
    }
  }

  const bfRangeRegex = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((block = bfRangeRegex.exec(cmapText)) !== null) {
    const body = block[1];
    const rangeRegex =
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:\[([^\]]+)\]|<([0-9A-Fa-f]+)>)/g;
    let m: RegExpExecArray | null;
    while ((m = rangeRegex.exec(body)) !== null) {
      const start = Number.parseInt(m[1], 16);
      const end = Number.parseInt(m[2], 16);
      if (Number.isNaN(start) || Number.isNaN(end) || end < start || end - start > 4096) {
        continue;
      }

      if (m[3] !== undefined) {
        const arrItems = m[3].match(/<([0-9A-Fa-f]+)>/g) ?? [];
        for (let i = 0; i < arrItems.length && start + i <= end; i++) {
          const dst = hexToUtf16String(arrItems[i].slice(1, -1));
          if (dst) map.set(start + i, dst);
        }
      } else if (m[4] !== undefined) {
        const baseHex = m[4];
        const baseCode = Number.parseInt(baseHex, 16);
        if (Number.isNaN(baseCode)) continue;
        for (let c = start; c <= end; c++) {
          const offset = c - start;
          const cp = baseCode + offset;
          if (cp >= 32 && cp !== 127 && cp <= 0x10ffff) {
            map.set(c, String.fromCodePoint(cp));
          }
        }
      }
    }
  }

  return { codeByteLen, map };
}

function buildFontCMaps(objects: Map<number, PdfObject>): {
  byObjId: Map<number, FontCMap>;
  fallbackByName: Map<string, FontCMap>;
} {
  const byObjId = new Map<number, FontCMap>();

  const getCMapFromStreamObj = (streamObjId: number): FontCMap | null => {
    const target = objects.get(streamObjId);
    if (!target?.streamBytes) return null;
    const inflated = tryInflateStream(target.dictText, target.streamBytes);
    if (!inflated) return null;
    const cmapText = uint8ToLatin1(inflated);
    if (!cmapText.includes('beginbfchar') && !cmapText.includes('beginbfrange')) return null;
    const parsed = parseToUnicodeCMap(cmapText);
    return parsed.map.size > 0 ? parsed : null;
  };

  for (const obj of objects.values()) {
    const toUniMatch = obj.dictText.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
    if (toUniMatch) {
      const cmap = getCMapFromStreamObj(Number.parseInt(toUniMatch[1], 10));
      if (cmap) byObjId.set(obj.id, cmap);
    }
  }

  // Link parent Type0 font -> DescendantFonts if ToUnicode was placed on descendant
  for (const obj of objects.values()) {
    if (byObjId.has(obj.id)) continue;
    const descMatch = obj.dictText.match(/\/DescendantFonts\s*\[\s*(\d+)\s+\d+\s+R/);
    if (descMatch) {
      const descCmap = byObjId.get(Number.parseInt(descMatch[1], 10));
      if (descCmap) byObjId.set(obj.id, descCmap);
    }
  }

  const fallbackByName = new Map<string, FontCMap>();
  for (const obj of objects.values()) {
    const fontEntryRegex = /\/([A-Za-z0-9_+-]+)\s+(\d+)\s+\d+\s+R/g;
    let m: RegExpExecArray | null;
    while ((m = fontEntryRegex.exec(obj.dictText)) !== null) {
      const fontKey = m[1];
      const fontObjId = Number.parseInt(m[2], 10);
      const cmap = byObjId.get(fontObjId);
      if (cmap && !fallbackByName.has(fontKey)) {
        fallbackByName.set(fontKey, cmap);
      }
    }
  }

  return { byObjId, fallbackByName };
}

function decodePdfLiteralBytes(raw: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') {
        bytes.push(10);
        i++;
      } else if (next === 'r') {
        bytes.push(13);
        i++;
      } else if (next === 't') {
        bytes.push(9);
        i++;
      } else if (next === 'b') {
        bytes.push(8);
        i++;
      } else if (next === 'f') {
        bytes.push(12);
        i++;
      } else if (next === '(' || next === ')' || next === '\\') {
        bytes.push(next.charCodeAt(0));
        i++;
      } else if (next === '\r' || next === '\n') {
        i++;
        if (next === '\r' && raw[i + 1] === '\n') i++;
      } else if (/[0-7]/.test(next)) {
        const octMatch = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/);
        if (octMatch) {
          bytes.push(Number.parseInt(octMatch[0], 8) & 0xff);
          i += octMatch[0].length;
        }
      } else {
        bytes.push(next.charCodeAt(0));
        i++;
      }
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff);
    }
  }
  return bytes;
}

function decodeBytesWithCMap(bytes: number[], cmap: FontCMap): { text: string; hits: number } {
  let out = '';
  let hits = 0;
  if (cmap.codeByteLen === 2) {
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      const mapped = cmap.map.get(code);
      if (mapped !== undefined) {
        out += mapped;
        hits++;
      } else if (code >= 32 && code < 127) {
        out += String.fromCharCode(code);
      }
    }
  } else {
    for (const b of bytes) {
      const mapped = cmap.map.get(b);
      if (mapped !== undefined) {
        out += mapped;
        hits++;
      } else if (b >= 32 && b < 127) {
        out += String.fromCharCode(b);
      }
    }
  }
  return { text: out, hits };
}

function decodeFallbackHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length < 2) return '';
  if (clean.toUpperCase().startsWith('FEFF') || clean.length % 4 === 0) {
    const start = clean.toUpperCase().startsWith('FEFF') ? 4 : 0;
    let text = '';
    for (let i = start; i + 3 < clean.length; i += 4) {
      const code = Number.parseInt(clean.slice(i, i + 4), 16);
      if (code >= 32 && code !== 127) {
        text += String.fromCharCode(code);
      }
    }
    if (/[\u4e00-\u9fa5A-Za-z0-9]/.test(text)) {
      return text;
    }
  }
  let ascii = '';
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const code = Number.parseInt(clean.slice(i, i + 2), 16);
    if (code >= 32 && code < 127) {
      ascii += String.fromCharCode(code);
    }
  }
  return ascii;
}

function decodeFallbackLiteralBytes(bytes: number[]): string {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code >= 32 && code !== 127) out += String.fromCharCode(code);
    }
    return out;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    try {
      return new TextDecoder('gb18030', { fatal: false }).decode(new Uint8Array(bytes));
    } catch {
      return bytes
        .map((b) =>
          b >= 32 && b !== 127 ? String.fromCharCode(b) : b === 10 || b === 13 || b === 9 ? ' ' : ''
        )
        .join('');
    }
  }
}

function decodePdfTextToken(
  tokenValue: string,
  isHex: boolean,
  cmap: FontCMap | undefined
): string {
  if (cmap) {
    if (isHex) {
      const clean = tokenValue.replace(/\s+/g, '');
      const bytes: number[] = [];
      for (let i = 0; i + 1 < clean.length; i += 2) {
        bytes.push(Number.parseInt(clean.slice(i, i + 2), 16));
      }
      const res = decodeBytesWithCMap(bytes, cmap);
      return res.hits > 0 ? res.text : decodeFallbackHex(tokenValue);
    }
    const rawBytes = decodePdfLiteralBytes(tokenValue);
    const res = decodeBytesWithCMap(rawBytes, cmap);
    return res.hits > 0 ? res.text : decodeFallbackLiteralBytes(rawBytes);
  }

  if (isHex) {
    return decodeFallbackHex(tokenValue);
  }
  return decodeFallbackLiteralBytes(decodePdfLiteralBytes(tokenValue));
}

type ContentToken =
  | { kind: 'literal'; value: string }
  | { kind: 'hex'; value: string }
  | { kind: 'array'; items: ContentToken[] }
  | { kind: 'name'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'op'; value: string };

function readLiteralToken(src: string, start: number): { value: string; next: number } {
  let depth = 1;
  let i = start + 1;
  let out = '';
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      out += ch + src[i + 1];
      i += 2;
      continue;
    }
    if (ch === '(') {
      depth++;
      out += ch;
    } else if (ch === ')') {
      depth--;
      if (depth > 0) out += ch;
    } else {
      out += ch;
    }
    i++;
  }
  return { value: out, next: i };
}

function tokenizeContentStream(src: string): ContentToken[] {
  const tokens: ContentToken[] = [];
  let i = 0;

  const parseOne = (): ContentToken | null => {
    i = skipWsAndComments(src, i);
    if (i >= src.length) return null;

    const ch = src[i];
    if (ch === '(') {
      const { value, next } = readLiteralToken(src, i);
      i = next;
      return { kind: 'literal', value };
    }
    if (ch === '<') {
      if (src[i + 1] === '<') {
        const closeDict = src.indexOf('>>', i + 2);
        i = closeDict !== -1 ? closeDict + 2 : src.length;
        return { kind: 'op', value: 'DICT' };
      }
      const closeHex = src.indexOf('>', i + 1);
      const hexVal = closeHex !== -1 ? src.slice(i + 1, closeHex) : '';
      i = closeHex !== -1 ? closeHex + 1 : src.length;
      return { kind: 'hex', value: hexVal };
    }
    if (ch === '[') {
      i++;
      const items: ContentToken[] = [];
      while (i < src.length) {
        i = skipWsAndComments(src, i);
        if (i >= src.length || src[i] === ']') {
          i++;
          break;
        }
        const item = parseOne();
        if (item) items.push(item);
      }
      return { kind: 'array', items };
    }
    if (ch === ']') {
      i++;
      return { kind: 'op', value: ']' };
    }
    if (ch === '/') {
      i++;
      const start = i;
      while (i < src.length && !/[\s()<>[\]{}/%]/.test(src[i])) i++;
      return { kind: 'name', value: src.slice(start, i) };
    }

    const start = i;
    while (i < src.length && !/[\s()<>[\]{}/%]/.test(src[i])) i++;
    const word = src.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      return { kind: 'number', value: Number.parseFloat(word) };
    }
    return { kind: 'op', value: word };
  };

  while (i < src.length) {
    const tok = parseOne();
    if (!tok) break;
    tokens.push(tok);
  }
  return tokens;
}

type Matrix2D = [number, number, number, number, number, number];

function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

function extractSpansFromContentStream(
  streamText: string,
  resolveFont: (fontKey: string) => FontCMap | undefined
): TextSpan[] {
  const tokens = tokenizeContentStream(streamText);
  const stack: ContentToken[] = [];
  const spans: TextSpan[] = [];
  const ctmStack: Matrix2D[] = [];
  let ctm: Matrix2D = [1, 0, 0, 1, 0, 0];

  let currentFont = '';
  let lineX = 0;
  let lineY = 0;
  let tx = 0;
  let ty = 0;
  let leading = 14;

  const popNumber = (fallback = 0): number => {
    const t = stack.pop();
    return t?.kind === 'number' ? t.value : fallback;
  };

  const pushSpan = (text: string) => {
    const cleaned = text.replace(/\0/g, '').trim();
    if (!cleaned) return;
    const worldX = ctm[0] * tx + ctm[2] * ty + ctm[4];
    const worldY = ctm[1] * tx + ctm[3] * ty + ctm[5];
    spans.push({ x: worldX, y: worldY, text: cleaned });
  };

  for (const tok of tokens) {
    if (tok.kind !== 'op') {
      stack.push(tok);
      continue;
    }

    const op = tok.value;
    if (op === 'q') {
      ctmStack.push([...ctm]);
      stack.length = 0;
    } else if (op === 'Q') {
      ctm = ctmStack.pop() ?? [1, 0, 0, 1, 0, 0];
      stack.length = 0;
    } else if (op === 'cm') {
      const f = popNumber(0);
      const e = popNumber(0);
      const d = popNumber(1);
      const c = popNumber(0);
      const b = popNumber(0);
      const a = popNumber(1);
      ctm = multiplyMatrix([a, b, c, d, e, f], ctm);
      stack.length = 0;
    } else if (op === 'BT') {
      lineX = 0;
      lineY = 0;
      tx = 0;
      ty = 0;
      stack.length = 0;
    } else if (op === 'ET') {
      stack.length = 0;
    } else if (op === 'Tf') {
      stack.pop(); // size
      const fontTok = stack.pop();
      if (fontTok?.kind === 'name') {
        currentFont = fontTok.value;
      }
      stack.length = 0;
    } else if (op === 'TL') {
      leading = popNumber(leading);
      stack.length = 0;
    } else if (op === 'Tm') {
      const f = popNumber(0);
      const e = popNumber(0);
      stack.length = 0;
      lineX = e;
      lineY = f;
      tx = e;
      ty = f;
    } else if (op === 'Td' || op === 'TD') {
      const dy = popNumber(0);
      const dx = popNumber(0);
      if (op === 'TD') leading = -dy;
      lineX += dx;
      lineY += dy;
      tx = lineX;
      ty = lineY;
      stack.length = 0;
    } else if (op === 'T*') {
      lineY -= leading;
      tx = lineX;
      ty = lineY;
      stack.length = 0;
    } else if (op === 'Tj' || op === "'" || op === '"') {
      if (op === "'" || op === '"') {
        lineY -= leading;
        tx = lineX;
        ty = lineY;
      }
      const strTok = stack.pop();
      const cmap = resolveFont(currentFont);
      if (strTok?.kind === 'literal') {
        pushSpan(decodePdfTextToken(strTok.value, false, cmap));
      } else if (strTok?.kind === 'hex') {
        pushSpan(decodePdfTextToken(strTok.value, true, cmap));
      }
      stack.length = 0;
    } else if (op === 'TJ') {
      const arrTok = stack.pop();
      const cmap = resolveFont(currentFont);
      if (arrTok?.kind === 'array') {
        let joined = '';
        for (const item of arrTok.items) {
          if (item.kind === 'literal') {
            joined += decodePdfTextToken(item.value, false, cmap);
          } else if (item.kind === 'hex') {
            joined += decodePdfTextToken(item.value, true, cmap);
          } else if (item.kind === 'number' && item.value < -180 && joined && !joined.endsWith(' ')) {
            joined += ' ';
          }
        }
        pushSpan(joined);
      }
      stack.length = 0;
    } else {
      stack.length = 0;
    }
  }

  return spans;
}

function reconstructLinesFromSpans(spans: TextSpan[]): string[] {
  if (spans.length === 0) return [];

  const sorted = [...spans].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: TextSpan[][] = [];

  for (const span of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow[0].y - span.y) > 4.5) {
      rows.push([span]);
    } else {
      lastRow.push(span);
    }
  }

  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const rawLine = row.map((s) => s.text).join(' ');
    // Collapse spurious single spaces inserted between Chinese characters by PDF glyph placement
    return rawLine
      .replace(/([\u4e00-\u9fa5])\s+(?=(?!未检出|阴性|阳性|未测)[\u4e00-\u9fa5])/g, '$1')
      .trim();
  });
}

function resolveResourcesDictText(
  ownerDictText: string,
  objects: Map<number, PdfObject>,
  depth = 0
): string {
  const resRef = ownerDictText.match(/\/Resources\s+(\d+)\s+\d+\s+R/);
  if (resRef) {
    const resObj = objects.get(Number.parseInt(resRef[1], 10));
    if (resObj) return resObj.dictText;
  }
  if (/\/Resources\s*<</.test(ownerDictText)) {
    return ownerDictText;
  }
  if (depth < 4) {
    const parentRef = ownerDictText.match(/\/Parent\s+(\d+)\s+\d+\s+R/);
    if (parentRef) {
      const parentObj = objects.get(Number.parseInt(parentRef[1], 10));
      if (parentObj) return resolveResourcesDictText(parentObj.dictText, objects, depth + 1);
    }
  }
  return ownerDictText;
}

function resolveFontMapFromResources(
  resText: string,
  objects: Map<number, PdfObject>,
  byObjId: Map<number, FontCMap>
): Map<string, FontCMap> {
  const result = new Map<string, FontCMap>();

  let fontDictText = resText;
  const fontRef = resText.match(/\/Font\s+(\d+)\s+\d+\s+R/);
  if (fontRef) {
    const fontDictObj = objects.get(Number.parseInt(fontRef[1], 10));
    if (fontDictObj) fontDictText = fontDictObj.dictText;
  } else {
    const inlineFontMatch = resText.match(/\/Font\s*<<([\s\S]*?)>>/);
    if (inlineFontMatch) fontDictText = inlineFontMatch[1];
  }

  const entryRegex = /\/([A-Za-z0-9_+-]+)\s+(\d+)\s+\d+\s+R/g;
  let m: RegExpExecArray | null;
  while ((m = entryRegex.exec(fontDictText)) !== null) {
    const cmap = byObjId.get(Number.parseInt(m[2], 10));
    if (cmap) result.set(m[1], cmap);
  }
  return result;
}

function readXObjectDictText(resText: string, objects: Map<number, PdfObject>): string {
  const xobjRef = resText.match(/\/XObject\s+(\d+)\s+\d+\s+R/);
  if (xobjRef) {
    return objects.get(Number.parseInt(xobjRef[1], 10))?.dictText ?? '';
  }
  const inlineXobj = resText.match(/\/XObject\s*<<([\s\S]*?)>>/);
  return inlineXobj ? inlineXobj[1] : '';
}

function resolvePageFormXObjects(
  resText: string,
  objects: Map<number, PdfObject>
): PdfObject[] {
  const xobjText = readXObjectDictText(resText, objects);
  if (!xobjText) return [];

  const forms: PdfObject[] = [];
  const entryRegex = /\/[A-Za-z0-9_+-]+\s+(\d+)\s+\d+\s+R/g;
  let m: RegExpExecArray | null;
  while ((m = entryRegex.exec(xobjText)) !== null) {
    const target = objects.get(Number.parseInt(m[1], 10));
    if (target?.streamBytes && /\/Subtype\s*\/Form\b/.test(target.dictText)) {
      forms.push(target);
    }
  }
  return forms;
}

function resolvePageImageObjectIds(
  resText: string,
  formObjects: PdfObject[],
  objects: Map<number, PdfObject>
): number[] {
  const ids: number[] = [];
  const seen = new Set<number>();

  const collectFromRes = (rt: string) => {
    const xobjText = readXObjectDictText(rt, objects);
    if (!xobjText) return;
    const entryRegex = /\/[A-Za-z0-9_+-]+\s+(\d+)\s+\d+\s+R/g;
    let m: RegExpExecArray | null;
    while ((m = entryRegex.exec(xobjText)) !== null) {
      const targetId = Number.parseInt(m[1], 10);
      if (seen.has(targetId)) continue;
      const target = objects.get(targetId);
      if (
        target?.streamBytes &&
        (/\/Subtype\s*\/Image\b/.test(target.dictText) || /\/DCTDecode\b/.test(target.dictText))
      ) {
        seen.add(targetId);
        ids.push(targetId);
      }
    }
  };

  collectFromRes(resText);
  for (const formObj of formObjects) {
    const formResText = resolveResourcesDictText(formObj.dictText, objects);
    collectFromRes(formResText);
  }
  return ids;
}

function collectOrderedPageObjects(objects: Map<number, PdfObject>): PdfObject[] {
  const ordered: PdfObject[] = [];
  const visited = new Set<number>();

  const rootPagesCandidates = Array.from(objects.values()).filter(
    (o) => /\/Type\s*\/Pages\b/.test(o.dictText) && !/\/Parent\s+\d+\s+\d+\s+R/.test(o.dictText)
  );

  const walkNode = (nodeId: number) => {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const node = objects.get(nodeId);
    if (!node) return;

    if (/\/Type\s*\/Page\b(?!s)/.test(node.dictText)) {
      ordered.push(node);
      return;
    }

    const kidsMatch = node.dictText.match(/\/Kids\s*\[([\s\S]*?)\]/);
    if (kidsMatch) {
      const refRegex = /(\d+)\s+\d+\s+R/g;
      let m: RegExpExecArray | null;
      while ((m = refRegex.exec(kidsMatch[1])) !== null) {
        walkNode(Number.parseInt(m[1], 10));
      }
    }
  };

  for (const root of rootPagesCandidates) {
    walkNode(root.id);
  }

  for (const obj of objects.values()) {
    if (!visited.has(obj.id) && /\/Type\s*\/Page\b(?!s)/.test(obj.dictText)) {
      visited.add(obj.id);
      ordered.push(obj);
    }
  }

  return ordered;
}

function getJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x00) {
      i += 2;
      continue;
    }
    const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (i + 8 < bytes.length) {
        const height = (bytes[i + 5] << 8) | bytes[i + 6];
        const width = (bytes[i + 7] << 8) | bytes[i + 8];
        return { width, height };
      }
      return null;
    }
    if (segLen < 2) break;
    i += 2 + segLen;
  }
  return null;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

interface ColorSpaceSpec {
  kind: 'rgb' | 'gray' | 'cmyk' | 'indexed';
  channels: number;
  palette?: Uint8Array;
  paletteStride?: number;
}

function resolveColorSpaceSpec(
  dictText: string,
  objects: Map<number, PdfObject>
): ColorSpaceSpec | null {
  if (/\/ImageMask\s+true\b/.test(dictText)) {
    return { kind: 'gray', channels: 1 };
  }

  let csText = dictText;
  const csIndirect = dictText.match(/\/ColorSpace\s+(\d+)\s+\d+\s+R/);
  if (csIndirect) {
    const csObj = objects.get(Number.parseInt(csIndirect[1], 10));
    if (csObj) csText = csObj.rawText;
  } else {
    const csArray = dictText.match(/\/ColorSpace\s*(\[[\s\S]*?\])/);
    if (csArray) csText = csArray[1];
  }

  if (/\/Indexed\b/.test(csText)) {
    const paletteStride = /\/(?:DeviceGray|CalGray)\b/.test(csText) ? 1 : 3;
    let paletteBytes: Uint8Array | null = null;
    const refPalette = csText.match(/(\d+)\s+\d+\s+R\s*\]/);
    if (refPalette) {
      const palObj = objects.get(Number.parseInt(refPalette[1], 10));
      if (palObj?.streamBytes) {
        paletteBytes = tryInflateStream(palObj.dictText, palObj.streamBytes) ?? palObj.streamBytes;
      }
    } else {
      const hexPalette = csText.match(/<([0-9A-Fa-f\s]+)>\s*\]/);
      if (hexPalette) {
        const clean = hexPalette[1].replace(/\s+/g, '');
        paletteBytes = new Uint8Array(Math.floor(clean.length / 2));
        for (let i = 0; i < paletteBytes.length; i++) {
          paletteBytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
        }
      } else {
        const litPalette = csText.match(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*\]/);
        if (litPalette) {
          paletteBytes = new Uint8Array(decodePdfLiteralBytes(litPalette[1]));
        }
      }
    }
    if (paletteBytes && paletteBytes.length >= paletteStride) {
      return { kind: 'indexed', channels: 1, palette: paletteBytes, paletteStride };
    }
  }

  if (/\/(?:DeviceRGB|CalRGB)\b/.test(csText)) {
    return { kind: 'rgb', channels: 3 };
  }
  if (/\/(?:DeviceGray|CalGray)\b/.test(csText)) {
    return { kind: 'gray', channels: 1 };
  }
  if (/\/DeviceCMYK\b/.test(csText)) {
    return { kind: 'cmyk', channels: 4 };
  }

  const iccMatch = csText.match(/\/ICCBased\s+(\d+)\s+\d+\s+R/);
  if (iccMatch) {
    const iccObj = objects.get(Number.parseInt(iccMatch[1], 10));
    const n = iccObj ? resolveIntValue(iccObj.dictText, 'N', objects) : null;
    if (n === 3) return { kind: 'rgb', channels: 3 };
    if (n === 1) return { kind: 'gray', channels: 1 };
    if (n === 4) return { kind: 'cmyk', channels: 4 };
  }

  return null;
}

function resolvePredictor(dictText: string, objects: Map<number, PdfObject>): number {
  const direct = resolveIntValue(dictText, 'Predictor', objects);
  if (direct !== null) return direct;
  const dpRef = dictText.match(/\/DecodeParms\s+(\d+)\s+\d+\s+R/);
  if (dpRef) {
    const dpObj = objects.get(Number.parseInt(dpRef[1], 10));
    if (dpObj) return resolveIntValue(dpObj.dictText, 'Predictor', objects) ?? 1;
  }
  return 1;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterPngRows(
  inflated: Uint8Array,
  height: number,
  rawRowBytes: number,
  bpp: number
): Uint8Array | null {
  const pngRowBytes = 1 + rawRowBytes;
  if (inflated.length < height * pngRowBytes) return null;
  const out = new Uint8Array(height * rawRowBytes);
  for (let y = 0; y < height; y++) {
    const srcStart = y * pngRowBytes;
    const filter = inflated[srcStart];
    const dstStart = y * rawRowBytes;
    const prevStart = (y - 1) * rawRowBytes;
    for (let i = 0; i < rawRowBytes; i++) {
      const raw = inflated[srcStart + 1 + i];
      const a = i >= bpp ? out[dstStart + i - bpp] : 0;
      const b = y > 0 ? out[prevStart + i] : 0;
      const c = y > 0 && i >= bpp ? out[prevStart + i - bpp] : 0;
      let val = raw;
      if (filter === 1) val = (raw + a) & 0xff;
      else if (filter === 2) val = (raw + b) & 0xff;
      else if (filter === 3) val = (raw + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (raw + paethPredictor(a, b, c)) & 0xff;
      out[dstStart + i] = val;
    }
  }
  return out;
}

function unpackSamplesTo8Bit(
  raw: Uint8Array,
  width: number,
  height: number,
  channels: number,
  bpc: number,
  invertBinary: boolean,
  isIndexed: boolean
): Uint8Array | null {
  const srcRowBytes = Math.ceil((width * channels * bpc) / 8);
  if (raw.length < height * srcRowBytes) return null;
  const dstRowBytes = width * channels;
  const out = new Uint8Array(height * dstRowBytes);

  if (bpc === 8) {
    for (let y = 0; y < height; y++) {
      out.set(raw.subarray(y * srcRowBytes, y * srcRowBytes + dstRowBytes), y * dstRowBytes);
    }
    return out;
  }

  if (bpc === 16) {
    for (let y = 0; y < height; y++) {
      const sBase = y * srcRowBytes;
      const dBase = y * dstRowBytes;
      for (let i = 0; i < dstRowBytes; i++) {
        out[dBase + i] = raw[sBase + i * 2];
      }
    }
    return out;
  }

  const mask = (1 << bpc) - 1;
  const scale = isIndexed ? 1 : Math.round(255 / mask);
  for (let y = 0; y < height; y++) {
    const sBase = y * srcRowBytes;
    const dBase = y * dstRowBytes;
    for (let i = 0; i < dstRowBytes; i++) {
      const bitPos = i * bpc;
      const byteVal = raw[sBase + (bitPos >> 3)];
      const shift = 8 - bpc - (bitPos & 7);
      let sample = (byteVal >> shift) & mask;
      if (bpc === 1 && invertBinary) sample = 1 - sample;
      out[dBase + i] = isIndexed ? sample : sample * scale;
    }
  }
  return out;
}

function encodeFlateImageToPng(
  dictText: string,
  streamBytes: Uint8Array,
  objects: Map<number, PdfObject>
): { asset: EmbeddedImageAsset | null; reason: string } {
  const width = resolveIntValue(dictText, 'Width', objects);
  const height = resolveIntValue(dictText, 'Height', objects);
  if (!width || !height) return { asset: null, reason: 'no-dims' };
  if (width < 160 || height < 160) {
    return { asset: null, reason: `${width}x${height}(small)` };
  }

  const bpc = resolveIntValue(dictText, 'BitsPerComponent', objects) ?? 1;
  const effectiveBpc = /\/BitsPerComponent\b/.test(dictText) ? bpc : /\/ImageMask\s+true\b/.test(dictText) ? 1 : 8;
  if (![1, 2, 4, 8, 16].includes(effectiveBpc)) {
    return { asset: null, reason: `${width}x${height} bpc=${effectiveBpc}` };
  }

  const csSpec = resolveColorSpaceSpec(dictText, objects);
  if (!csSpec) {
    const csHint = dictText.match(/\/ColorSpace\s*(\S+)/)?.[1] ?? 'none';
    return { asset: null, reason: `${width}x${height} bpc=${effectiveBpc} cs=${csHint}` };
  }

  let inflated: Uint8Array;
  try {
    inflated = inflate(streamBytes);
  } catch {
    return { asset: null, reason: `${width}x${height} inflate-err` };
  }

  const predictor = resolvePredictor(dictText, objects);
  const rawRowBytes = Math.ceil((width * csSpec.channels * effectiveBpc) / 8);
  const pngRowBytes = 1 + rawRowBytes;

  // Fast path: 8-bit RGB or Gray already formatted with PNG predictor or raw rows
  let colorType = csSpec.kind === 'gray' ? 0 : 2;
  let scanlines: Uint8Array | null = null;

  if (
    effectiveBpc === 8 &&
    (csSpec.kind === 'rgb' || csSpec.kind === 'gray') &&
    predictor >= 10 &&
    inflated.length >= height * pngRowBytes
  ) {
    scanlines = inflated.subarray(0, height * pngRowBytes);
  } else {
    let rawSamples = inflated;
    if (predictor >= 10) {
      const bpp = Math.max(1, Math.floor((csSpec.channels * effectiveBpc + 7) / 8));
      const unfiltered = unfilterPngRows(inflated, height, rawRowBytes, bpp);
      if (!unfiltered) {
        return {
          asset: null,
          reason: `${width}x${height} pred=${predictor} len=${inflated.length}`,
        };
      }
      rawSamples = unfiltered;
    }

    const invertBinary =
      /\/Decode\s*\[\s*1(?:\.0+)?\s+0(?:\.0+)?\s*\]/.test(dictText) ||
      (/\/ImageMask\s+true\b/.test(dictText) && !/\/Decode\s*\[\s*0/.test(dictText));

    const unpacked = unpackSamplesTo8Bit(
      rawSamples,
      width,
      height,
      csSpec.channels,
      effectiveBpc,
      invertBinary,
      csSpec.kind === 'indexed'
    );
    if (!unpacked) {
      return {
        asset: null,
        reason: `${width}x${height} bpc=${effectiveBpc} ch=${csSpec.channels} len=${rawSamples.length}`,
      };
    }

    if (csSpec.kind === 'indexed' && csSpec.palette) {
      const stride = csSpec.paletteStride ?? 3;
      const outChannels = stride === 1 ? 1 : 3;
      colorType = stride === 1 ? 0 : 2;
      const outPngRowBytes = 1 + width * outChannels;
      scanlines = new Uint8Array(height * outPngRowBytes);
      const pal = csSpec.palette;
      for (let y = 0; y < height; y++) {
        const dstOffset = y * outPngRowBytes;
        scanlines[dstOffset] = 0;
        const srcRowStart = y * width;
        for (let x = 0; x < width; x++) {
          const pIdx = unpacked[srcRowStart + x] * stride;
          const pOut = dstOffset + 1 + x * outChannels;
          for (let c = 0; c < outChannels; c++) {
            scanlines[pOut + c] = pal[pIdx + c] ?? 0;
          }
        }
      }
    } else if (csSpec.kind === 'cmyk') {
      colorType = 2;
      const outPngRowBytes = 1 + width * 3;
      scanlines = new Uint8Array(height * outPngRowBytes);
      for (let y = 0; y < height; y++) {
        const dstOffset = y * outPngRowBytes;
        scanlines[dstOffset] = 0;
        const srcRowStart = y * width * 4;
        for (let x = 0; x < width; x++) {
          const s = srcRowStart + x * 4;
          const c = unpacked[s] / 255;
          const m = unpacked[s + 1] / 255;
          const yy = unpacked[s + 2] / 255;
          const k = unpacked[s + 3] / 255;
          const pOut = dstOffset + 1 + x * 3;
          scanlines[pOut] = Math.round(255 * (1 - c) * (1 - k));
          scanlines[pOut + 1] = Math.round(255 * (1 - m) * (1 - k));
          scanlines[pOut + 2] = Math.round(255 * (1 - yy) * (1 - k));
        }
      }
    } else {
      const outPngRowBytes = 1 + width * csSpec.channels;
      scanlines = new Uint8Array(height * outPngRowBytes);
      for (let y = 0; y < height; y++) {
        const dstOffset = y * outPngRowBytes;
        scanlines[dstOffset] = 0;
        scanlines.set(
          unpacked.subarray(y * width * csSpec.channels, (y + 1) * width * csSpec.channels),
          dstOffset + 1
        );
      }
    }
  }

  const ihdrData = new Uint8Array(13);
  const ihdrView = new DataView(ihdrData.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = colorType;
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  const idatData = deflate(scanlines);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = makePngChunk('IHDR', ihdrData);
  const idat = makePngChunk('IDAT', idatData);
  const iend = makePngChunk('IEND', new Uint8Array(0));

  const pngBytes = new Uint8Array(sig.length + ihdr.length + idat.length + iend.length);
  let offset = 0;
  for (const part of [sig, ihdr, idat, iend]) {
    pngBytes.set(part, offset);
    offset += part.length;
  }

  return {
    asset: {
      base64: uint8ToBase64(pngBytes),
      mimeType: 'image/png',
      pixelArea: width * height,
    },
    reason: `${width}x${height} ok`,
  };
}

function collectSmaskIds(objects: Map<number, PdfObject>): Set<number> {
  const smaskIds = new Set<number>();
  for (const obj of objects.values()) {
    const smaskMatch = obj.dictText.match(/\/SMask\s+(\d+)\s+\d+\s+R/);
    if (smaskMatch) smaskIds.add(Number.parseInt(smaskMatch[1], 10));
  }
  return smaskIds;
}

function extractImageAssetFromObject(
  obj: PdfObject,
  objects: Map<number, PdfObject>,
  smaskIds: Set<number>,
  imageNotes: string[]
): EmbeddedImageAsset | null {
  if (!obj.streamBytes || smaskIds.has(obj.id)) return null;
  if (!/\/Subtype\s*\/Image\b/.test(obj.dictText) && !/\/DCTDecode\b/.test(obj.dictText)) return null;

  if (/\/DCTDecode\b/.test(obj.dictText)) {
    if (obj.streamBytes.length < 4000) {
      imageNotes.push(`#${obj.id}:jpeg-small(${obj.streamBytes.length})`);
      return null;
    }
    const dims = getJpegDimensions(obj.streamBytes) ?? {
      width: resolveIntValue(obj.dictText, 'Width', objects) ?? 0,
      height: resolveIntValue(obj.dictText, 'Height', objects) ?? 0,
    };
    if (dims.width > 0 && dims.height > 0 && dims.width < 120 && dims.height < 120) {
      imageNotes.push(`#${obj.id}:jpeg-${dims.width}x${dims.height}(small)`);
      return null;
    }
    const pixelArea =
      dims.width > 0 && dims.height > 0 ? dims.width * dims.height : obj.streamBytes.length * 10;
    return {
      base64: uint8ToBase64(obj.streamBytes),
      mimeType: 'image/jpeg',
      pixelArea,
    };
  }

  if (/\/FlateDecode\b/.test(obj.dictText)) {
    const { asset, reason } = encodeFlateImageToPng(obj.dictText, obj.streamBytes, objects);
    imageNotes.push(`#${obj.id}:${reason}`);
    return asset;
  }

  return null;
}

function extractBestEmbeddedImage(
  objects: Map<number, PdfObject>,
  latin1: string,
  bytes: Uint8Array,
  smaskIds: Set<number>,
  decodedImageCache: Map<number, EmbeddedImageAsset | null>,
  imageNotes: string[]
): EmbeddedImageAsset | null {
  const candidates: EmbeddedImageAsset[] = [];

  for (const obj of objects.values()) {
    if (!obj.streamBytes || smaskIds.has(obj.id)) continue;
    if (!/\/Subtype\s*\/Image\b/.test(obj.dictText) && !/\/DCTDecode\b/.test(obj.dictText)) continue;

    let asset = decodedImageCache.get(obj.id);
    if (asset === undefined) {
      asset = extractImageAssetFromObject(obj, objects, smaskIds, imageNotes);
      decodedImageCache.set(obj.id, asset);
    }
    if (asset) candidates.push(asset);
  }

  // Fallback raw stream scan if object headers were malformed
  if (candidates.length === 0) {
    let cursor = 0;
    while (cursor < latin1.length) {
      const bounds = readStreamBounds(latin1, cursor, latin1.length);
      if (!bounds) break;
      const dictWindow = latin1.slice(Math.max(0, bounds.dictEnd - 600), bounds.dictEnd);
      const streamBytes = bytes.subarray(bounds.dataStart, bounds.dataEnd);
      if (dictWindow.includes('/DCTDecode') && streamBytes.length > 4000) {
        const dims = getJpegDimensions(streamBytes);
        const pixelArea = dims ? dims.width * dims.height : streamBytes.length * 10;
        candidates.push({
          base64: uint8ToBase64(streamBytes),
          mimeType: 'image/jpeg',
          pixelArea,
        });
      }
      cursor = bounds.afterStream;
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.pixelArea - a.pixelArea);
  return candidates[0];
}

/**
 * Pure-JS PDF stream & CMap inspector:
 * 1. Parses indirect objects and PDF 1.5+ /ObjStm compressed object streams.
 * 2. Decodes /ToUnicode CMaps (Identity-H / CID Chinese hospital PDFs) and groups text by (x, y) lines per page.
 * 3. Extracts the largest embedded JPEG (/DCTDecode) or lossless bitmap (/FlateDecode -> PNG) globally and per page.
 */
export function inspectPdfBytes(bytes: Uint8Array): PdfInspectionResult {
  const latin1 = uint8ToLatin1(bytes);
  const objects = parsePdfObjects(bytes, latin1);
  const { byObjId, fallbackByName } = buildFontCMaps(objects);
  const smaskIds = collectSmaskIds(objects);
  const decodedImageCache = new Map<number, EmbeddedImageAsset | null>();
  const imageNotes: string[] = [];

  const pageLines: string[] = [];
  const pages: PdfPageInspection[] = [];
  const visitedContentIds = new Set<number>();
  const orderedPageObjects = collectOrderedPageObjects(objects);

  // 1. Walk /Type /Page objects in /Kids order so per-page text, fonts, Form XObjects & images match accurately
  for (let pageIdx = 0; pageIdx < orderedPageObjects.length; pageIdx++) {
    const obj = orderedPageObjects[pageIdx];
    const pageResText = resolveResourcesDictText(obj.dictText, objects);
    const pageFontMap = resolveFontMapFromResources(pageResText, objects, byObjId);
    const resolveFont = (key: string) => pageFontMap.get(key) ?? fallbackByName.get(key);

    const contentIds: number[] = [];
    const arrMatch = obj.dictText.match(/\/Contents\s*\[([^\]]+)\]/);
    if (arrMatch) {
      const refRegex = /(\d+)\s+\d+\s+R/g;
      let m: RegExpExecArray | null;
      while ((m = refRegex.exec(arrMatch[1])) !== null) {
        contentIds.push(Number.parseInt(m[1], 10));
      }
    } else {
      const singleMatch = obj.dictText.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
      if (singleMatch) {
        contentIds.push(Number.parseInt(singleMatch[1], 10));
      }
    }

    const pageSpans: TextSpan[] = [];
    for (const cid of contentIds) {
      visitedContentIds.add(cid);
      const contentObj = objects.get(cid);
      if (!contentObj?.streamBytes) continue;
      const inflated = tryInflateStream(contentObj.dictText, contentObj.streamBytes);
      if (!inflated) continue;
      const streamText = uint8ToLatin1(inflated);
      pageSpans.push(...extractSpansFromContentStream(streamText, resolveFont));
    }

    const formObjects = resolvePageFormXObjects(pageResText, objects);
    const seenPageFormIds = new Set<number>();
    for (const formObj of formObjects) {
      if (seenPageFormIds.has(formObj.id) || !formObj.streamBytes) continue;
      seenPageFormIds.add(formObj.id);
      visitedContentIds.add(formObj.id);
      const inflated = tryInflateStream(formObj.dictText, formObj.streamBytes);
      if (!inflated) continue;
      const formResText = resolveResourcesDictText(formObj.dictText, objects);
      const formFontMap = resolveFontMapFromResources(formResText, objects, byObjId);
      const resolveFormFont = (key: string) =>
        formFontMap.get(key) ?? pageFontMap.get(key) ?? fallbackByName.get(key);
      const streamText = uint8ToLatin1(inflated);
      pageSpans.push(...extractSpansFromContentStream(streamText, resolveFormFont));
    }

    const currentPageLines = pageSpans.length > 0 ? reconstructLinesFromSpans(pageSpans) : [];
    if (currentPageLines.length > 0) {
      pageLines.push(...currentPageLines);
    }

    const pageImageIds = resolvePageImageObjectIds(pageResText, formObjects, objects);
    const pageImageCandidates: EmbeddedImageAsset[] = [];
    for (const imgId of pageImageIds) {
      let asset = decodedImageCache.get(imgId);
      if (asset === undefined) {
        const imgObj = objects.get(imgId);
        asset = imgObj
          ? extractImageAssetFromObject(imgObj, objects, smaskIds, imageNotes)
          : null;
        decodedImageCache.set(imgId, asset);
      }
      if (asset) pageImageCandidates.push(asset);
    }
    pageImageCandidates.sort((a, b) => b.pixelArea - a.pixelArea);

    pages.push({
      pageNumber: pageIdx + 1,
      extractedText: currentPageLines.join('\n').trim(),
      embeddedImage: pageImageCandidates[0] ?? null,
    });
  }

  // 2. Fallback: inspect remaining non-image, non-ObjStm, non-CMap streams (e.g. Form XObjects or headerless PDFs)
  if (pageLines.length === 0) {
    const resolveFont = (key: string) => fallbackByName.get(key);
    for (const obj of objects.values()) {
      if (
        visitedContentIds.has(obj.id) ||
        !obj.streamBytes ||
        /\/Subtype\s*\/Image\b/.test(obj.dictText) ||
        /\/Type\s*\/ObjStm\b/.test(obj.dictText)
      ) {
        continue;
      }
      const inflated = tryInflateStream(obj.dictText, obj.streamBytes);
      if (!inflated) continue;
      const streamText = uint8ToLatin1(inflated);
      if (streamText.includes('begincmap') || streamText.includes('beginbfchar')) continue;
      const spans = extractSpansFromContentStream(streamText, resolveFont);
      if (spans.length > 0) {
        pageLines.push(...reconstructLinesFromSpans(spans));
      }
    }
  }

  const embeddedImage = extractBestEmbeddedImage(
    objects,
    latin1,
    bytes,
    smaskIds,
    decodedImageCache,
    imageNotes
  );
  if (pages.length === 1 && !pages[0].embeddedImage && embeddedImage) {
    pages[0].embeddedImage = embeddedImage;
  } else if (pages.length === 0 && (pageLines.length > 0 || embeddedImage)) {
    pages.push({
      pageNumber: 1,
      extractedText: pageLines.join('\n').trim(),
      embeddedImage,
    });
  }

  const imageObjs = Array.from(objects.values()).filter((o) =>
    /\/Subtype\s*\/Image\b/.test(o.dictText)
  );
  const filters = Array.from(
    new Set(
      imageObjs.flatMap(
        (o) =>
          o.dictText.match(
            /\/(?:DCTDecode|FlateDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode|LZWDecode|RunLengthDecode)\b/g
          ) ?? []
      )
    )
  );
  const pageCount = orderedPageObjects.length;
  const hasEncrypt = /\/Encrypt\b/.test(latin1);
  const imgDetail = imageNotes.length > 0 ? ` [${imageNotes.slice(0, 4).join('; ')}]` : '';
  const diagnostics = `对象:${objects.size} 页:${pageCount} CMap:${byObjId.size} 图像:${imageObjs.length}${filters.length ? `(${filters.join(',')})` : ''}${imgDetail}${hasEncrypt ? ' [加密]' : ''}`;

  return {
    extractedText: pageLines.join('\n').trim(),
    embeddedJpegBase64: embeddedImage?.mimeType === 'image/jpeg' ? embeddedImage.base64 : null,
    embeddedImage,
    imageCount: imageObjs.length,
    diagnostics,
    pageCount,
    isEncrypted: hasEncrypt,
    pages,
  };
}
