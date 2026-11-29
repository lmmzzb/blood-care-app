import pako from 'pako';

import {
  CBC_INDICATORS,
  computeFlag,
  getIndicatorDef,
  matchIndicatorByName,
} from '@/constants/cbcIndicators';
import { formatDateStr } from '@/db/database';
import type { AISettings, ReportValueInput } from '@/types/domain';

export interface ParsedReportResult {
  reportDate: string;
  hospitalName: string;
  values: ReportValueInput[];
  extractedText: string;
  parseMethod: 'ai_vision' | 'ai_text' | 'local_text';
  warning?: string;
}

export const SAMPLE_HOSPITAL_REPORT_TEXT = `北京协和医院 临床检验报告单（血常规）
报告日期：2026-11-20   科别：血液内科
项目名称              结果      提示   单位        参考区间
白细胞计数(WBC)       3.25      ↓      10^9/L      3.50-9.50
中性粒细胞百分比      54.6             %           40.0-75.0
淋巴细胞百分比        36.2             %           20.0-50.0
单核细胞百分比        6.8              %           3.0-10.0
嗜酸性粒细胞百分比    2.0              %           0.4-8.0
嗜碱性粒细胞百分比    0.4              %           0.0-1.0
中性粒细胞绝对值      1.77      ↓      10^9/L      1.80-6.30
淋巴细胞绝对值        1.18             10^9/L      1.10-3.20
红细胞计数(RBC)       4.18             10^12/L     3.80-5.80
血红蛋白(HGB)         118              g/L         115-175
红细胞压积(HCT)       35.8             %           35.0-50.0
平均红细胞体积(MCV)   85.6             fL          82.0-100.0
血小板计数(PLT)       142              10^9/L      125-350
C反应蛋白(CRP)        12.4      ↑      mg/L        0.00-10.00`;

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

function decodePdfLiteralString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') {
        out += '\n';
        i++;
      } else if (next === 'r') {
        out += ' ';
        i++;
      } else if (next === 't') {
        out += ' ';
        i++;
      } else if (next === '(' || next === ')' || next === '\\') {
        out += next;
        i++;
      } else if (/[0-7]/.test(next)) {
        const octMatch = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/);
        if (octMatch) {
          out += String.fromCharCode(parseInt(octMatch[0], 8));
          i += octMatch[0].length;
        }
      } else {
        out += next;
        i++;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodeHexString(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length < 2) return '';
  // UTF-16BE with BOM FEFF or 4-hex-digit CJK codepoints
  if (clean.toUpperCase().startsWith('FEFF') || clean.length % 4 === 0) {
    const start = clean.toUpperCase().startsWith('FEFF') ? 4 : 0;
    let text = '';
    for (let i = start; i + 3 < clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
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
    const code = parseInt(clean.slice(i, i + 2), 16);
    if (code >= 32 && code < 127) {
      ascii += String.fromCharCode(code);
    }
  }
  return ascii;
}

function extractReadableSegmentsFromStream(streamText: string): string[] {
  const lines: string[] = [];
  // Extract Tj / TJ strings inside BT...ET blocks or general stream content
  const tjRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|<([0-9A-Fa-f\s]+)>\s*Tj|\[([^\]]+)\]\s*TJ/g;
  let match: RegExpExecArray | null;
  let currentLine = '';

  while ((match = tjRegex.exec(streamText)) !== null) {
    let piece = '';
    if (match[1] !== undefined) {
      piece = decodePdfLiteralString(match[1]);
    } else if (match[2] !== undefined) {
      piece = decodeHexString(match[2]);
    } else if (match[3] !== undefined) {
      const arrayContent = match[3];
      const innerRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9A-Fa-f\s]+)>/g;
      let inner: RegExpExecArray | null;
      while ((inner = innerRegex.exec(arrayContent)) !== null) {
        if (inner[1] !== undefined) {
          piece += decodePdfLiteralString(inner[1]);
        } else if (inner[2] !== undefined) {
          piece += decodeHexString(inner[2]);
        }
      }
    }

    if (!piece) continue;
    currentLine += (currentLine && !currentLine.endsWith(' ') ? ' ' : '') + piece;
    if (currentLine.length > 140 || piece.includes('\n')) {
      lines.push(currentLine.trim());
      currentLine = '';
    }
  }
  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }
  return lines;
}

export interface PdfInspectionResult {
  extractedText: string;
  embeddedJpegBase64: string | null;
}

/**
 * Pure-JS PDF stream inspector:
 * 1. Decompresses /FlateDecode text streams via pako to extract selectable text.
 * 2. Extracts embedded JPEG images (/Filter /DCTDecode) from scanned hospital PDFs for AI Vision.
 */
export function inspectPdfBytes(bytes: Uint8Array): PdfInspectionResult {
  const latin1 = uint8ToLatin1(bytes);
  const textLines: string[] = [];
  let embeddedJpegBase64: string | null = null;

  let cursor = 0;
  while (cursor < latin1.length) {
    const streamIdx = latin1.indexOf('stream', cursor);
    if (streamIdx === -1) break;

    // Locate stream payload start (\r\n or \n)
    let dataStart = streamIdx + 6;
    if (latin1[dataStart] === '\r' && latin1[dataStart + 1] === '\n') {
      dataStart += 2;
    } else if (latin1[dataStart] === '\n' || latin1[dataStart] === '\r') {
      dataStart += 1;
    } else {
      cursor = streamIdx + 6;
      continue;
    }

    const endStreamIdx = latin1.indexOf('endstream', dataStart);
    if (endStreamIdx === -1) break;

    let dataEnd = endStreamIdx;
    if (latin1[dataEnd - 1] === '\n') dataEnd--;
    if (latin1[dataEnd - 1] === '\r') dataEnd--;

    const dictWindow = latin1.slice(Math.max(0, streamIdx - 400), streamIdx);
    const streamBytes = bytes.subarray(dataStart, dataEnd);

    if (
      !embeddedJpegBase64 &&
      dictWindow.includes('/DCTDecode') &&
      streamBytes.length > 4000
    ) {
      embeddedJpegBase64 = uint8ToBase64(streamBytes);
    } else if (dictWindow.includes('/FlateDecode') && !dictWindow.includes('/Image')) {
      try {
        const inflated = pako.inflate(streamBytes);
        const decoded = new TextDecoder('utf-8', { fatal: false }).decode(inflated);
        const segments = extractReadableSegmentsFromStream(decoded);
        if (segments.length > 0) {
          textLines.push(...segments);
        }
      } catch {
        // Ignore malformed or non-zlib compressed streams
      }
    } else if (!dictWindow.includes('/Image') && !dictWindow.includes('/Filter')) {
      const rawText = new TextDecoder('utf-8', { fatal: false }).decode(streamBytes);
      const segments = extractReadableSegmentsFromStream(rawText);
      if (segments.length > 0) {
        textLines.push(...segments);
      }
    }

    cursor = endStreamIdx + 9;
  }

  return {
    extractedText: textLines.join('\n').trim(),
    embeddedJpegBase64,
  };
}

function extractReportDate(text: string): string {
  const match = text.match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (!match) return formatDateStr();
  const [, y, m, d] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

function extractHospitalName(text: string): string {
  const lines = text.split(/\r?\n/).slice(0, 12);
  for (const line of lines) {
    const trimmed = line.trim();
    const hospMatch = trimmed.match(/[\u4e00-\u9fa5A-Za-z0-9()（）]{2,26}(?:医院|检验中心|医学检验|卫生服务中心|诊所)/);
    if (hospMatch) {
      return hospMatch[0];
    }
  }
  return '';
}

export function parseCbcTextToValues(rawText: string): {
  reportDate: string;
  hospitalName: string;
  values: ReportValueInput[];
} {
  const reportDate = extractReportDate(rawText);
  const hospitalName = extractHospitalName(rawText);
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const matchedByCode = new Map<string, ReportValueInput>();

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    // Combine with next line in case hospital PDF wraps value onto next line
    const candidateWindow = idx + 1 < lines.length ? `${line} ${lines[idx + 1]}` : line;

    // Extract candidate indicator label before first standalone number
    const labelPart = line.replace(/\s+\d+(?:\.\d+)?.*$/, '').trim();
    const def = matchIndicatorByName(labelPart || line);
    if (!def || matchedByCode.has(def.code)) continue;

    // Extract reference range like 3.50-9.50 or 3.5~9.5
    const rangeMatch = candidateWindow.match(/(\d+(?:\.\d+)?)\s*[-~～]\s*(\d+(?:\.\d+)?)/);
    let refLow = def.refLow;
    let refHigh = def.refHigh;
    let textWithoutRange = line;
    if (rangeMatch) {
      const low = parseFloat(rangeMatch[1]);
      const high = parseFloat(rangeMatch[2]);
      if (!Number.isNaN(low) && !Number.isNaN(high) && high >= low) {
        refLow = low;
        refHigh = high;
      }
      textWithoutRange = line.replace(rangeMatch[0], ' ');
    }

    // Remove power-of-ten unit tokens like 10^9/L before parsing numeric value
    const sanitized = textWithoutRange
      .replace(/10\s*\^\s*\d+\s*\/\s*[A-Za-z]+/gi, ' ')
      .replace(/×\s*10\^\d+/gi, ' ');

    const numMatches = sanitized.match(/\d+(?:\.\d+)?/g);
    if (!numMatches || numMatches.length === 0) continue;

    const value = parseFloat(numMatches[0]);
    if (Number.isNaN(value)) continue;

    matchedByCode.set(def.code, {
      indicatorCode: def.code,
      indicatorName: def.nameCn,
      value,
      unit: def.unit,
      refLow,
      refHigh,
      flag: computeFlag(value, refLow, refHigh),
    });
  }

  return {
    reportDate,
    hospitalName,
    values: Array.from(matchedByCode.values()),
  };
}

const AI_SYSTEM_PROMPT = `你是专业的医院血常规化验单结构化提取助手。
请从用户提供的化验单文本或图片中提取血常规信息，严格返回 JSON（不要输出 Markdown 代码块或多余解释），格式如下：
{
  "reportDate": "YYYY-MM-DD",
  "hospitalName": "医院名称，若无则填空字符串",
  "indicators": [
    {
      "code": "标准英文缩写代码，如 WBC, NEUT_PCT, LYMPH_PCT, MONO_PCT, EOS_PCT, BASO_PCT, NEUT_ABS, LYMPH_ABS, MONO_ABS, EOS_ABS, BASO_ABS, RBC, HGB, HCT, MCV, MCH, MCHC, RDW_CV, PLT, MPV, PDW, PCT, CRP, HS_CRP",
      "name": "中文指标名称",
      "value": 数值(number),
      "unit": "单位",
      "refLow": 参考下限(number或null),
      "refHigh": 参考上限(number或null)
    }
  ]
}
注意：只提取化验单上真实存在且带有明确数值的指标，不要臆造数据。`;

interface RawAIResponse {
  reportDate?: string;
  hospitalName?: string;
  indicators?: Array<{
    code?: string;
    name?: string;
    value?: number | string;
    unit?: string;
    refLow?: number | null;
    refHigh?: number | null;
  }>;
}

function normalizeAiJsonOutput(rawContent: string): {
  reportDate: string;
  hospitalName: string;
  values: ReportValueInput[];
} {
  const jsonText = rawContent
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  const parsed = JSON.parse(jsonText) as RawAIResponse;
  const dedup = new Map<string, ReportValueInput>();

  for (const item of parsed.indicators ?? []) {
    const numVal = typeof item.value === 'number' ? item.value : parseFloat(String(item.value ?? ''));
    if (Number.isNaN(numVal)) continue;

    const def =
      (item.code ? getIndicatorDef(item.code) : undefined) ??
      (item.name ? matchIndicatorByName(item.name) : undefined);

    const code = def?.code ?? (item.code?.toUpperCase() || item.name || 'UNKNOWN');
    if (dedup.has(code)) continue;

    const refLow = typeof item.refLow === 'number' ? item.refLow : def?.refLow ?? null;
    const refHigh = typeof item.refHigh === 'number' ? item.refHigh : def?.refHigh ?? null;

    dedup.set(code, {
      indicatorCode: code,
      indicatorName: def?.nameCn ?? item.name ?? code,
      value: numVal,
      unit: item.unit || def?.unit || '',
      refLow,
      refHigh,
      flag: computeFlag(numVal, refLow, refHigh),
    });
  }

  const validDate =
    parsed.reportDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.reportDate)
      ? parsed.reportDate
      : formatDateStr();

  return {
    reportDate: validDate,
    hospitalName: parsed.hospitalName?.trim() || '',
    values: Array.from(dedup.values()),
  };
}

export async function callOpenAICompatibleParser(
  settings: AISettings,
  input: { text?: string; imageBase64?: string; mimeType?: string }
): Promise<{ reportDate: string; hospitalName: string; values: ReportValueInput[] }> {
  const baseUrl = settings.apiBaseUrl.replace(/\/+$/, '');
  if (!settings.apiKey.trim()) {
    throw new Error('尚未配置 AI API Key');
  }

  const userContent: Array<Record<string, unknown>> = [];
  if (input.text) {
    userContent.push({
      type: 'text',
      text: `请提取以下血常规化验单文本中的结构化指标：\n\n${input.text}`,
    });
  }
  if (input.imageBase64) {
    const mime = input.mimeType || 'image/jpeg';
    userContent.push({
      type: 'text',
      text: '请识别这张血常规化验单图片中的报告日期、医院名称及各项指标数值：',
    });
    userContent.push({
      type: 'image_url',
      image_url: {
        url: `data:${mime};base64,${input.imageBase64}`,
      },
    });
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: settings.modelName.trim() || 'gpt-4o-mini',
      temperature: 0.1,
      messages: [
        { role: 'system', content: AI_SYSTEM_PROMPT },
        { role: 'user', content: userContent.length === 1 && input.text ? userContent[0].text : userContent },
      ],
    }),
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`AI 接口请求失败 (${response.status}): ${errBody.slice(0, 180)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('AI 接口未返回有效内容');
  }

  return normalizeAiJsonOutput(content);
}

export async function parsePdfDocument(
  bytes: Uint8Array,
  aiSettings: AISettings
): Promise<ParsedReportResult> {
  const { extractedText, embeddedJpegBase64 } = inspectPdfBytes(bytes);

  // Case 1: Electronic text PDF with readable characters
  if (extractedText.length >= 20) {
    if (aiSettings.apiKey.trim()) {
      try {
        const aiResult = await callOpenAICompatibleParser(aiSettings, { text: extractedText });
        if (aiResult.values.length > 0) {
          return {
            ...aiResult,
            extractedText,
            parseMethod: 'ai_text',
          };
        }
      } catch (err) {
        const localResult = parseCbcTextToValues(extractedText);
        return {
          ...localResult,
          extractedText,
          parseMethod: 'local_text',
          warning: `AI 解析失败，已自动降级为本地规则解析（${err instanceof Error ? err.message : '网络异常'}）`,
        };
      }
    }

    const localResult = parseCbcTextToValues(extractedText);
    return {
      ...localResult,
      extractedText,
      parseMethod: 'local_text',
      warning:
        localResult.values.length === 0
          ? '已提取 PDF 文本，但未能自动匹配到标准指标，请核对文本或手动添加指标。'
          : undefined,
    };
  }

  // Case 2: Scanned PDF containing embedded JPEG image
  if (embeddedJpegBase64) {
    if (!aiSettings.apiKey.trim()) {
      return {
        reportDate: formatDateStr(),
        hospitalName: '',
        values: [],
        extractedText: '',
        parseMethod: 'ai_vision',
        warning:
          '检测到该 PDF 为扫描件（含图片），需要前往「设置」配置支持视觉的多模态 AI API Key 才能自动识别，或先下方手动录入。',
      };
    }

    const aiResult = await callOpenAICompatibleParser(aiSettings, {
      imageBase64: embeddedJpegBase64,
      mimeType: 'image/jpeg',
    });
    return {
      ...aiResult,
      extractedText: '（通过 AI 视觉模型从扫描件 PDF 图像中提取）',
      parseMethod: 'ai_vision',
    };
  }

  // Case 3: Encrypted / custom font / non-JPEG scanned PDF
  return {
    reportDate: formatDateStr(),
    hospitalName: '',
    values: [],
    extractedText: '',
    parseMethod: 'local_text',
    warning:
      '未能从该 PDF 离线提取出文本（可能是特殊字体编码或非 JPEG 扫描件）。建议使用「拍照/相册选图」上传化验单截图，或使用「粘贴报告文本」功能。',
  };
}

export function createEmptyIndicatorRow(code: string): ReportValueInput {
  const def = getIndicatorDef(code) ?? CBC_INDICATORS[0];
  return {
    indicatorCode: def.code,
    indicatorName: def.nameCn,
    value: 0,
    unit: def.unit,
    refLow: def.refLow,
    refHigh: def.refHigh,
    flag: 'normal',
  };
}
