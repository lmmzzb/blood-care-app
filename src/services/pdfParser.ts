import {
  CBC_INDICATORS,
  computeFlag,
  getIndicatorDef,
  isProcalcitoninContext,
  matchIndicatorByName,
} from '@/constants/cbcIndicators';
import { formatDateStr, parseValidDateUtc } from '@/db/shared';
import {
  type LocalOcrProgressCallback,
  type OcrProgressDetail,
  type OcrProgressStage,
  type OcrProgressUpdate,
  recognizeImageWithLocalOcr,
} from '@/services/ocrEngine';
import {
  type EmbeddedImageAsset,
  type PdfInspectionResult,
  inspectPdfBytes,
  uint8ToBase64,
} from '@/services/pdfInspector';
import { inspectPdfOnWeb } from '@/services/pdfWebRenderer';
import type { AISettings, CustomIndicatorDef, ReportValueInput } from '@/types/domain';

export { inspectPdfBytes, uint8ToBase64 };
export type {
  EmbeddedImageAsset,
  LocalOcrProgressCallback,
  OcrProgressDetail,
  OcrProgressStage,
  OcrProgressUpdate,
  PdfInspectionResult,
};

export interface ParsedReportResult {
  reportDate: string;
  dateDetected?: boolean;
  hospitalName: string;
  values: ReportValueInput[];
  extractedText: string;
  parseMethod: 'ai_vision' | 'ai_text' | 'local_text' | 'local_ocr';
  summaryNote?: string;
  aiSuggested?: boolean;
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

const NON_INDICATOR_LINE_RE =
  /^(?:【[^】]+】\s*$|血常规\s*(?:【|\+)|肝功[一二三四五六七八九十两]*项\s*$|胆红素[一二三四五六七八九十两]*项\s*$|备注|注[：:]|说明|提示[：:]|地址|医院地址|联系电话|电话|开单医生|送检医生|检验者|审核者|核对者|采集时间|接收时间|检验时间|报告时间|标本号|标本状态|样本编号|样本类型|病历号|病案号(?:码)?|就诊卡号|条码号(?:码)?|住院号(?:码)?|床号|登记号|姓名|性别|年龄|科别|科室|送检病区|临床诊断|申请医师|就诊类型|检验目的|检验项目|检查项目|实验项目|序号\s*项目|项目名称|NO\.?\s*\d{6,}[A-Za-z0-9]*|本报告仅|※)/i;

function collapseCjkSpaces(input: string): string {
  // Collapse single OCR/PDF CJK intra-word spaces (e.g. "白 细 胞"), preserving multi-space column gaps and qualitative result tokens
  return input.replace(
    /([\u4e00-\u9fa5]) (?=(?!未检出|阴性|阳性|未测)[\u4e00-\u9fa5])/g,
    '$1'
  );
}

function normalizeReportLine(line: string): string {
  const preCollapsed = collapseCjkSpaces(line.replace(/\t+/g, '   ').replace(/\|/g, '   '));
  return normalizeMarkdownLine(preCollapsed);
}

function normalizeMarkdownLine(line: string): string {
  return line
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*[-*•]\s+/, '')
    .replace(/\|/g, ' ')
    .replace(/\*\*|__/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractExplicitReportDate(text: string): string | null {
  const normalized = text.replace(/\*\*|__/g, '');
  const primaryMatch = normalized.match(
    /(?:报告日期|报告时间|核收日期|审核日期|检验日期|检验时间|检查日期)[：:\s]*(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/
  );
  const secondaryMatch = normalized.match(
    /(?:采样时间|采集时间|采样日期|采集日期)[：:\s]*(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/
  );
  const match =
    primaryMatch ??
    secondaryMatch ??
    normalized.match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (match) {
    const [, y, m, d] = match;
    const formatted = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    if (parseValidDateUtc(formatted) !== null) return formatted;
  }
  // Fallback: hospital report serial numbers like "NO. 261129YLB00115" encode YYMMDD
  const serialMatch = normalized.match(
    /(?:NO\.?|样本编号)[：:\s]*(2[4-9])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z]{2,}\d+/i
  );
  if (serialMatch) {
    const [, yy, mm, dd] = serialMatch;
    const formatted = `20${yy}-${mm}-${dd}`;
    if (parseValidDateUtc(formatted) !== null) return formatted;
  }
  return null;
}

function extractReportDate(text: string): string {
  return extractExplicitReportDate(text) ?? formatDateStr();
}

export function extractHospitalName(text: string): string {
  const allLines = text.split(/\r?\n/);
  const ordered = [...allLines.slice(0, 20), ...allLines.slice(20)];
  for (const line of ordered) {
    const trimmed = normalizeReportLine(line);
    const hospMatch = trimmed.match(
      /[\u4e00-\u9fa5A-Za-z0-9()（）]{2,36}(?:医院|检验中心|医学检验|卫生服务中心|诊所)(?:[（(][\u4e00-\u9fa5A-Za-z0-9]{1,10}[）)]|[\u4e00-\u9fa5]{1,6}院区)?/
    );
    if (hospMatch) {
      return hospMatch[0];
    }
  }
  return '';
}

function stripLeadingRowNumber(line: string): string {
  return line
    .replace(/^\s*\d{1,2}(?:[.)、](?!\d)|\s+(?=[\u4e00-\u9fa5A-Za-z*]))\s*/, '')
    .replace(/^\s*\*\s*/, '')
    .trim();
}

function stripMutualRecognitionTag(label: string): string {
  return label.replace(/\s*(?:【?(?:深圳|浙江)HR】?)\s*$/i, '').trim();
}

function splitDualColumnLineIfNeeded(line: string): string[] {
  // Split side-by-side 2-column rows when a complete col-1 result+unit/range is followed by a col-2 indicator+result
  const m = line.match(
    /^(.+?\d.*?(?:10\^\d+\/L|10E\d+\/L|mL\/min(?:\/1\.73m\^?2)?|μg\/L|ug\/L|ng\/mL|pg\/mL|U\/mL|IU\/L|kU\/L|mmol\/L|μmol\/L|umol\/L|mg\/L|g\/L|U\/L|fL|pg|s|%|(?:\d+(?:\.\d+)?\s*[-~～\u2013]\s*\d+(?:\.\d+)?))(?:\s*[↑↓HL*])?)\s+((?:(?:[A-Z][A-Za-z0-9_#%\-]{1,14})(?:\s+★?[\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9()（）\/:\-]{0,24})?|★?[\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9()（）\/:\-]{1,30}|钾|钠|氯|镁)\s+(?:[<＜≤]?\d+(?:\.\d+)?|-{2,}|未检出|阴性).*)$/
  );
  if (m && m[1] && m[2]) {
    return [m[1].trim(), ...splitDualColumnLineIfNeeded(m[2].trim())];
  }
  return [line];
}

function splitLabelAndRemainder(cleanLine: string): { labelPart: string; remainder: string } {
  // Match label up to optional mutual-recognition tag (e.g. 深圳HR) and first result token
  const m = cleanLine.match(
    /^(.+?)(?:\s+【?(?:深圳|浙江)HR】?)?\s+((?:(?:-{2,}|—{2,}|未测|N\/A)(?=\s|$)|(?:未检出|阴性)(?=\s|[(（]|$)|(?:[<＜≤]|阴性\s*[(（]?[<＜]?)?\d+(?:\.\d+)?(?:e[+-]?\d+)?\b).*)$/i
  );
  if (m) {
    return { labelPart: stripMutualRecognitionTag(m[1].trim()), remainder: m[2].trim() };
  }
  // Fallback: label ends before trailing spaces + unit/number
  const labelOnly = cleanLine.replace(/\s+[<＜≤]?\d+(?:\.\d+)?.*$/, '').trim();
  const remainder = cleanLine.slice(labelOnly.length).trim();
  return { labelPart: stripMutualRecognitionTag(labelOnly || cleanLine), remainder };
}

function matchBareLeukocyteByUnit(
  labelPart: string,
  context: string,
  matchedByCode: ReadonlyMap<string, ReportValueInput>
) {
  const isAbsUnit = /10\s*[\^Ee]\s*9\s*\/\s*L?\b|10\s*[⁹]\s*\/\s*L?\b/i.test(context);
  const isPctUnit = /%/.test(context);
  const cleanLabel = labelPart.replace(/\s+/g, '');
  const map: Record<string, { abs: string; pct: string }> = {
    中性粒细胞: { abs: 'NEUT_ABS', pct: 'NEUT_PCT' },
    淋巴细胞: { abs: 'LYMPH_ABS', pct: 'LYMPH_PCT' },
    单核细胞: { abs: 'MONO_ABS', pct: 'MONO_PCT' },
    嗜酸性粒细胞: { abs: 'EOS_ABS', pct: 'EOS_PCT' },
    嗜碱性粒细胞: { abs: 'BASO_ABS', pct: 'BASO_PCT' },
  };
  const target = map[cleanLabel];
  if (!target) return undefined;
  if (isAbsUnit) return getIndicatorDef(target.abs);
  if (isPctUnit) return getIndicatorDef(target.pct);
  // If percentage variant already matched earlier in this report and current context isn't '%', map to absolute count
  if (matchedByCode.has(target.pct) && !matchedByCode.has(target.abs)) {
    return getIndicatorDef(target.abs);
  }
  return undefined;
}

const REFERENCE_LITERATURE_HEADER_RE =
  /^\s*(?:以下信息来自(?:相关)?指南及文献|参考文献\s*[：:]?$|声明\s*[：:]$)/;

/**
 * Truncate trailing guideline/literature/disclaimer boilerplate when enough main report text precedes it,
 * preventing reference percentages (e.g. "NPM1 28-35%") from being misread as patient test results.
 */
function stripReferenceLiteratureSection(rawText: string): string {
  const lines = rawText.split(/\r?\n/);
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (REFERENCE_LITERATURE_HEADER_RE.test(trimmed)) {
      const prefixLen = kept.join('').replace(/\s+/g, '').length;
      if (prefixLen >= 25) {
        break;
      }
    }
    kept.push(line);
  }
  return kept.join('\n');
}

export function parseCbcTextToValues(
  rawText: string,
  customDefs?: CustomIndicatorDef[]
): {
  reportDate: string;
  hospitalName: string;
  values: ReportValueInput[];
} {
  const reportDate = extractReportDate(rawText);
  const hospitalName = extractHospitalName(rawText);
  const mainBodyText = stripReferenceLiteratureSection(rawText);
  const lines = mainBodyText
    .split(/\r?\n/)
    .map((l) => normalizeReportLine(l))
    .filter(Boolean)
    .flatMap((l) => splitDualColumnLineIfNeeded(l));

  const matchedByCode = new Map<string, ReportValueInput>();

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (NON_INDICATOR_LINE_RE.test(line)) continue;

    const cleanLine = stripLeadingRowNumber(line);
    const { labelPart, remainder } = splitLabelAndRemainder(cleanLine);

    // Collect up to 3 subsequent non-indicator lines when value/range/unit were split onto adjacent lines
    const lookaheadParts: string[] = [];
    let consumedUntil = idx;
    const isLikelyUnitOrRangeOnly = (txt: string) =>
      /^(?:10\s*[\^Ee]\s*\d+\s*\/?\s*[A-Za-z]*|[μu]?\s*mol\/L|g\/L|mg\/L|U\/L|fL|pg|%|mL\/min|\d+(?:\.\d+)?\s*[-~～\u2013]\s*\d+(?:\.\d+)?|[↑↓])$/i.test(
        txt.trim()
      );

    const hasNumericResult = (txt: string) => {
      if (!txt) return false;
      const withoutRangeAndUnits = txt
        .replace(/(\d+(?:\.\d+)?)\s*[-~～\u2013]\s*(\d+(?:\.\d+)?)/g, ' ')
        .replace(/\b10\s*[\^Ee]\s*(?:9|12)(?:\s*\/\s*[A-Za-z]+)?\b/gi, ' ');
      return /\d+(?:\.\d+)?|未检出|阴性|-{2,}|—{2,}/.test(withoutRangeAndUnits);
    };

    if (!remainder || !hasNumericResult(remainder)) {
      for (let offset = 1; offset <= 3 && idx + offset < lines.length; offset++) {
        const candRaw = lines[idx + offset];
        if (NON_INDICATOR_LINE_RE.test(candRaw) || /[\u4e00-\u9fa5]{2,}\s*[：:]/.test(candRaw)) {
          break;
        }
        const candClean = stripLeadingRowNumber(candRaw);
        const candSplit = splitLabelAndRemainder(candClean);
        const candIsIndicator =
          !isLikelyUnitOrRangeOnly(candClean) &&
          Boolean(
            matchBareLeukocyteByUnit(candSplit.labelPart, candClean, matchedByCode) ??
              matchIndicatorByName(candSplit.labelPart, customDefs, candClean)
          );
        if (candIsIndicator) break;
        lookaheadParts.push(candClean);
        consumedUntil = idx + offset;
        const combined = [remainder, ...lookaheadParts].filter(Boolean).join(' ');
        if (hasNumericResult(combined) && /(\d+(?:\.\d+)?)\s*[-~～\u2013]\s*(\d+(?:\.\d+)?)/.test(combined)) {
          // Peek one more line if unit like 10E9/L sits immediately after
          if (idx + offset + 1 < lines.length && isLikelyUnitOrRangeOnly(lines[idx + offset + 1])) {
            lookaheadParts.push(stripLeadingRowNumber(lines[idx + offset + 1]));
            consumedUntil = idx + offset + 1;
          }
          break;
        }
      }
    }

    const valueSource = [remainder, ...lookaheadParts].filter(Boolean).join(' ').trim();
    const rangeSource = [cleanLine, ...lookaheadParts].filter(Boolean).join(' ').trim();

    const def =
      matchBareLeukocyteByUnit(labelPart, rangeSource, matchedByCode) ??
      matchIndicatorByName(labelPart, customDefs, rangeSource);
    if (!def || matchedByCode.has(def.code)) continue;

    if (consumedUntil > idx && valueSource) {
      idx = consumedUntil;
    }

    if (!valueSource || /^(?:-{2,}|—{2,}|未测|N\/A|\/)(?:\s|$)/i.test(valueSource)) {
      continue;
    }

    // Handle qualitative negative / below-detection-limit viral or MRD results like "未检出", "阴性", "<500", "<0.01"
    const belowLimitMatch = valueSource.match(
      /^(?:阴性\s*[(（]?\s*)?[<＜](\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i
    );
    const isQualitativeUndetected = /^(?:未检出|阴性)(?:\s|[(（]|$)/i.test(valueSource);

    // Extract reference range like 3.50-9.50, 3.5–9.5 or 3.5~9.5 from valueSource (avoiding numbers inside indicator names like (1-3)-β-D-葡聚糖)
    const rangeMatch = valueSource.match(
      /(\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*[-~～\u2013]\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i
    );
    let refLow = def.refLow;
    let refHigh = def.refHigh;
    let textWithoutRange = valueSource;
    if (rangeMatch) {
      const low = parseFloat(rangeMatch[1]);
      const high = parseFloat(rangeMatch[2]);
      if (!Number.isNaN(low) && !Number.isNaN(high) && high >= low) {
        refLow = low;
        refHigh = high;
      }
      textWithoutRange = valueSource.replace(rangeMatch[0], ' ');
    } else {
      const trailingUpperBound = valueSource
        .slice(belowLimitMatch ? belowLimitMatch[0].length : 0)
        .match(/[<＜≤]\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i);
      if (trailingUpperBound) {
        const parsedHigh = parseFloat(trailingUpperBound[1]);
        if (!Number.isNaN(parsedHigh) && parsedHigh >= 0) {
          refLow = 0;
          refHigh = parsedHigh;
        }
        textWithoutRange = valueSource.replace(trailingUpperBound[0], ' ');
      } else if (belowLimitMatch && def.refLow === 0) {
        const limitNum = parseFloat(belowLimitMatch[1]);
        if (!Number.isNaN(limitNum) && limitNum > 0) {
          refHigh = limitNum;
        }
      }
    }

    if ((belowLimitMatch || isQualitativeUndetected) && def.refLow === 0) {
      matchedByCode.set(def.code, {
        indicatorCode: def.code,
        indicatorName: def.nameCn,
        value: 0,
        unit: def.unit,
        refLow,
        refHigh,
        flag: computeFlag(0, refLow, refHigh),
      });
      continue;
    }

    // Remove power-of-ten unit tokens like 10^9/L, 10E9/L, 10E9, 10⁹/L or superscript-split "10 9 /L" before parsing numeric value
    const sanitized = textWithoutRange
      .replace(/\b10\s*[\^Ee]\s*(?:9|12)(?:\s*\/\s*[A-Za-z]+)?\b/gi, ' ')
      .replace(/10\s*[\^Ee]\s*\d+\s*\/\s*[A-Za-z]+/gi, ' ')
      .replace(/10\s*[⁰¹²³⁴⁵⁶⁷⁸⁹]+\s*\/\s*[A-Za-z]+/gi, ' ')
      .replace(/10\s+(?:9|12)\s*\/\s*L\b/gi, ' ')
      .replace(/×\s*10(?:\^\d+|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)\s*\/\s*[A-Za-z]+/gi, ' ');

    const numMatches = sanitized.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi);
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

const AI_JSON_SCHEMA_INSTRUCTION = `严格返回纯 JSON（不要输出 Markdown 标题、表格、代码块或多余解释），格式如下：
{
  "reportDate": "YYYY-MM-DD，若报告上未写明日期则填空字符串",
  "hospitalName": "医院或检测机构名称，若无则填空字符串",
  "summaryNote": "1-2句核心文字结论/免疫表型/突变定性/形态学意见摘要（如：检测到FLT3-ITD突变HIGH+、AR值0.546；或可见27.02%异常原始幼稚髓细胞；无明确结论则填空字符串）",
  "indicators": [
    {
      "code": "标准英文缩写代码，如 WBC, NEUT_PCT, LYMPH_PCT, MONO_PCT, EOS_PCT, BASO_PCT, NEUT_ABS, LYMPH_ABS, MONO_ABS, EOS_ABS, BASO_ABS, RBC, HGB, HCT, MCV, MCH, MCHC, RDW_CV, RDW_SD, RET_PCT, RET_ABS, FERR, PLT, MPV, PDW, PCT(血小板压积%), P_LCR, CRP, HS_CRP, ESR, SAA, ALT, AST, GGT, ALP, TBIL, DBIL, IBIL, TP, ALB, PA, LDH, CREA, UREA, UA, K, NA, CL, MG, CA, PHOS, CSA_C0, CSA_C2, FK506_C0, SIRO_C0, VORI_C0, POSA_C0, PROCAL(降钙素原ng/mL), IL6, CMV_DNA, EBV_DNA, BKV_DNA, G_TEST, GM_TEST, BM_BLAST_PCT, PB_BLAST_PCT, BM_GRAN_PCT, BM_ERY_PCT, BM_LYMPH_PCT, BM_GE_RATIO, BM_MEG_COUNT, MRD_FLOW, PB_MRD_FLOW, MRD_CD34_PCT, WT1_PCT, FLT3_ITD, BCR_ABL_PCT, RUNX1_RUNX1T1, CBFB_MYH11, PML_RARA, NPM1_PCT, KMT2A_MLL, CHIMERISM_TOTAL, CHIMERISM_T, CHIMERISM_B, CHIMERISM_NK, PT, INR, APTT, FIB, D_DIMER；其余医院特有项目或甲功/免疫/尿检等请保留化验单上的英文缩写或规范大写代码",
      "name": "中文指标名称",
      "value": 数值(number，若为<500、<0.01%或阴性/未检出填0；若为粒红比0.3:1取冒号前数值0.3；若定量写在结果解释句中如AR值0.546或可见27.02%异常原始细胞也请提取),
      "unit": "单位",
      "refLow": 参考下限(number或null),
      "refHigh": 参考上限(number或null)
    }
  ]
}
注意：只提取患者本次真实检测结果（遇到 ----- 或未测项请跳过；忽略报告后附带的参考文献/指南科普统计数据；注意区分血小板压积 PCT(%) 与降钙素原 PROCAL(ng/mL)；多列骨髓形态单请优先提取髓片结果），不要臆造数据。`;

const AI_SYSTEM_PROMPT = `你是专业的临床检验与血液内科报告（涵盖血常规、生化肝肾电解质、免疫抑制剂血药浓度、CMV/EBV病原学、骨髓/外周血细胞形态、流式MRD、分子病理/基因定量如FLT3-ITD/WT1/融合基因、移植供者嵌合率STR、凝血功能以及甲功/免疫等各类化验单）结构化提取助手。
无论医院或第三方检验机构的报告排版如何变化，请准确识别并返回结构化 JSON：${AI_JSON_SCHEMA_INSTRUCTION}`;

interface RawAIResponse {
  reportDate?: string;
  hospitalName?: string;
  summaryNote?: string;
  indicators?: Array<{
    code?: string;
    name?: string;
    value?: number | string;
    unit?: string;
    refLow?: number | null;
    refHigh?: number | null;
  }>;
}

function tryParseAiJson(rawContent: string): RawAIResponse | null {
  const candidates: string[] = [];
  const trimmed = rawContent.trim();
  if (trimmed) {
    candidates.push(trimmed);
  }

  const fenceMatch = rawContent.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch?.[1]) {
    candidates.push(fenceMatch[1].trim());
  }

  const firstBrace = rawContent.indexOf('{');
  const lastBrace = rawContent.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(rawContent.slice(firstBrace, lastBrace + 1).trim());
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as RawAIResponse;
      }
    } catch {
      // Try next JSON extraction candidate
    }
  }
  return null;
}

function normalizeAiJsonOutput(
  rawContent: string,
  customDefs?: CustomIndicatorDef[]
): {
  reportDate: string;
  dateDetected: boolean;
  hospitalName: string;
  summaryNote: string;
  values: ReportValueInput[];
} {
  const parsed = tryParseAiJson(rawContent);
  if (!parsed) {
    console.warn('[pdfParser] AI 未返回标准 JSON，尝试通过 Markdown/文本规则解析');
    const explicitDate = extractExplicitReportDate(rawContent);
    const fallback = parseCbcTextToValues(rawContent, customDefs);
    if (fallback.values.length > 0) {
      return {
        ...fallback,
        dateDetected: explicitDate !== null,
        summaryNote: '',
      };
    }
    throw new Error(
      `AI 返回内容无法解析为检验指标（片段：${rawContent.trim().slice(0, 100)}）`
    );
  }

  const dedup = new Map<string, ReportValueInput>();

  for (const item of parsed.indicators ?? []) {
    const rawValStr = String(item.value ?? '').trim();
    const isBelowLimit = /^[<＜]|^(?:阴性|未检出)/i.test(rawValStr);
    const numVal =
      typeof item.value === 'number'
        ? item.value
        : isBelowLimit
          ? 0
          : parseFloat(rawValStr);
    if (Number.isNaN(numVal)) continue;

    const normalizedCodeHint =
      item.code?.toUpperCase() === 'PCT' && isProcalcitoninContext(item.name ?? '', item.unit)
        ? 'PROCAL'
        : item.code;

    const def =
      (normalizedCodeHint ? getIndicatorDef(normalizedCodeHint, customDefs) : undefined) ??
      (item.name ? matchIndicatorByName(item.name, customDefs, item.unit) : undefined);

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

  const rawDate = parsed.reportDate?.trim() || '';
  const dateDetected = Boolean(
    rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && parseValidDateUtc(rawDate) !== null
  );
  const validDate = dateDetected ? rawDate : formatDateStr();

  return {
    reportDate: validDate,
    dateDetected,
    hospitalName: parsed.hospitalName?.trim() || '',
    summaryNote: parsed.summaryNote?.trim() || '',
    values: Array.from(dedup.values()),
  };
}

function buildCustomIndicatorHint(customDefs?: CustomIndicatorDef[]): string {
  if (!customDefs || customDefs.length === 0) return '';
  const list = customDefs
    .slice(0, 20)
    .map((c) => `${c.code}(${c.nameCn})`)
    .join('、');
  return `\n用户自定义指标参考：${list}。`;
}

export async function callOpenAICompatibleParser(
  settings: AISettings,
  input: { text?: string; imageBase64?: string; mimeType?: string },
  customDefs?: CustomIndicatorDef[]
): Promise<{
  reportDate: string;
  dateDetected: boolean;
  hospitalName: string;
  summaryNote: string;
  values: ReportValueInput[];
}> {
  const baseUrl = settings.apiBaseUrl.replace(/\/+$/, '');
  if (!settings.apiKey.trim()) {
    throw new Error('尚未配置 AI API Key');
  }

  const customHint = buildCustomIndicatorHint(customDefs);
  const userContent: Array<Record<string, unknown>> = [];
  if (input.text) {
    const cleanedText = stripReferenceLiteratureSection(input.text);
    userContent.push({
      type: 'text',
      text: `请提取以下医学检验报告单文本中的报告日期、医院名称、核心结论及各项检测指标，${AI_JSON_SCHEMA_INSTRUCTION}${customHint}\n\n报告单文本：\n${cleanedText}`,
    });
  }
  if (input.imageBase64) {
    const mime = input.mimeType || 'image/jpeg';
    userContent.push({
      type: 'text',
      text: `请识别这张医学检验报告单图片中的报告日期、医院名称、核心结论及各项检测指标数值，${AI_JSON_SCHEMA_INSTRUCTION}${customHint}`,
    });
    userContent.push({
      type: 'image_url',
      image_url: {
        url: `data:${mime};base64,${input.imageBase64}`,
      },
    });
  }

  const model = settings.modelName.trim() || 'gpt-4o-mini';

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model,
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

  return normalizeAiJsonOutput(content, customDefs);
}

function isLikelyUnsupportedVisionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /(?:400|404|415|422)|image_url|vision|multimodal|unsupported|not a multimodal|cannot read.*image/i.test(
    msg
  );
}

export async function parseReportImageWithSettings(
  input: { base64: string; mimeType?: string },
  aiSettings: AISettings,
  onProgress?: LocalOcrProgressCallback,
  customDefs?: CustomIndicatorDef[]
): Promise<ParsedReportResult> {
  if (aiSettings.enabled) {
    if (!aiSettings.apiKey.trim()) {
      return {
        reportDate: formatDateStr(),
        hospitalName: '',
        values: [],
        extractedText: '',
        parseMethod: 'ai_vision',
        aiSuggested: true,
        warning:
          '已开启外部 AI 接口识别，但尚未填写 API Key。请前往「设置」填写 API Key，或关闭 AI 开关改用本地开源 OCR。',
      };
    }

    onProgress?.({
      stage: 'recognize',
      percent: 45,
      message: '正在调用外部 AI 视觉模型识别化验单图片...',
    });
    try {
      const aiResult = await callOpenAICompatibleParser(
        aiSettings,
        {
          imageBase64: input.base64,
          mimeType: input.mimeType ?? 'image/jpeg',
        },
        customDefs
      );
      onProgress?.({
        stage: 'parse',
        percent: 96,
        message: '正在整理 AI 识别结果...',
      });
      return {
        ...aiResult,
        extractedText: '（通过外部 AI 视觉模型从图片中识别）',
        parseMethod: 'ai_vision',
        warning:
          aiResult.values.length === 0
            ? 'AI 已读取该图片，但未提取到定量检验数值（请查看上方备注结论或手动补充指标）。'
            : undefined,
      };
    } catch (visionErr) {
      if (!isLikelyUnsupportedVisionError(visionErr)) {
        throw visionErr;
      }
      // If user configured a text-only LLM (e.g. DeepSeek), extract text locally via PP-OCRv6 first and pass text to AI
      onProgress?.({
        stage: 'prepare',
        percent: 25,
        message: '当前 AI 模型可能不支持直接识图，正在通过本地 OCR 提取文字后交给 AI 解析...',
      });
      const ocrOut = await recognizeImageWithLocalOcr(
        {
          base64: input.base64,
          mimeType: input.mimeType ?? 'image/jpeg',
        },
        onProgress
      );
      const ocrText = ocrOut.text || ocrOut.fallbackText;
      if (!ocrText.trim()) {
        throw visionErr;
      }
      onProgress?.({
        stage: 'recognize',
        percent: 92,
        message: '正在将 OCR 识别文本发送给 AI 整理结构化指标...',
      });
      const aiTextResult = await callOpenAICompatibleParser(
        aiSettings,
        { text: ocrText },
        customDefs
      );
      return {
        ...aiTextResult,
        extractedText: ocrText,
        parseMethod: 'ai_text',
      };
    }
  }

  const ocrOut = await recognizeImageWithLocalOcr(
    {
      base64: input.base64,
      mimeType: input.mimeType ?? 'image/jpeg',
    },
    onProgress
  );

  let parsed = parseCbcTextToValues(ocrOut.text, customDefs);
  let usedText = ocrOut.text;
  if (parsed.values.length === 0 && ocrOut.fallbackText && ocrOut.fallbackText !== ocrOut.text) {
    const fallbackParsed = parseCbcTextToValues(ocrOut.fallbackText, customDefs);
    if (fallbackParsed.values.length > 0) {
      parsed = fallbackParsed;
      usedText = ocrOut.fallbackText;
    }
  }

  return {
    ...parsed,
    dateDetected: extractExplicitReportDate(usedText) !== null,
    extractedText: usedText,
    parseMethod: 'local_ocr',
    aiSuggested: parsed.values.length === 0,
    warning:
      parsed.values.length === 0
        ? `已通过本地开源 OCR 识别出 ${ocrOut.detectionCount} 处文字块，但未能自动匹配到内置标准指标（如属骨髓形态、流式 MRD、分子病理或非标准版式报告，建议前往「设置」开启 AI 识别；也可展开下方识别文本核对或手动添加）。`
        : undefined,
  };
}

export async function parsePdfDocument(
  bytes: Uint8Array,
  aiSettings: AISettings,
  onProgress?: LocalOcrProgressCallback,
  customDefs?: CustomIndicatorDef[]
): Promise<ParsedReportResult> {
  const inspected = inspectPdfBytes(bytes);
  let extractedText = inspected.extractedText;
  let embeddedImage: EmbeddedImageAsset | null = inspected.embeddedImage;

  onProgress?.({
    stage: 'prepare',
    percent: 12,
    message: '正在解析 PDF 内嵌文本层...',
  });

  const tryExtractFromText = async (
    text: string
  ): Promise<{
    result: ParsedReportResult | null;
    warning?: string;
    meta?: { reportDate: string; hospitalName: string; summaryNote?: string };
  }> => {
    if (text.length < 20) return { result: null };
    let warning: string | undefined;

    if (aiSettings.enabled) {
      if (aiSettings.apiKey.trim()) {
        try {
          onProgress?.({
            stage: 'recognize',
            percent: 55,
            message: '正在调用外部 AI 模型解析 PDF 文本...',
          });
          const aiResult = await callOpenAICompatibleParser(aiSettings, { text }, customDefs);
          if (aiResult.values.length > 0) {
            return {
              result: {
                ...aiResult,
                extractedText: text,
                parseMethod: 'ai_text',
              },
            };
          }
          if (aiResult.summaryNote) {
            return {
              result: null,
              meta: {
                reportDate: aiResult.reportDate,
                hospitalName: aiResult.hospitalName,
                summaryNote: aiResult.summaryNote,
              },
            };
          }
        } catch (err) {
          warning = `外部 AI 解析失败，已自动降级为本地规则解析（${err instanceof Error ? err.message : '网络异常'}）`;
        }
      } else {
        warning = '已开启外部 AI 识别但尚未填写 API Key，已自动使用本地规则解析。';
      }
    }

    const localResult = parseCbcTextToValues(text, customDefs);
    const meta = { reportDate: localResult.reportDate, hospitalName: localResult.hospitalName };
    if (localResult.values.length > 0) {
      return {
        result: {
          ...localResult,
          extractedText: text,
          parseMethod: 'local_text',
          warning,
        },
      };
    }

    return { result: null, warning, meta };
  };

  // Case 1: Pure-JS text extraction
  const initialTextAttempt = await tryExtractFromText(extractedText);
  if (initialTextAttempt.result) return initialTextAttempt.result;

  let aiFallbackWarning = initialTextAttempt.warning;
  let partialMeta = initialTextAttempt.meta ?? null;

  // Case 1.5 (Web & Native WebView): Fallback to PDF.js for encrypted/CMap/vector-outlined/multi-page PDFs.
  // Only skip WebView PDF.js rendering when pure-JS already extracted a single full-page image.
  const canSkipWebRender =
    inspected.pageCount === 1 &&
    !inspected.isEncrypted &&
    Boolean(embeddedImage) &&
    inspected.imageCount === 1;
  let usedWebRender = false;
  let renderedPageCount = 1;
  if (!canSkipWebRender) {
    onProgress?.({
      stage: 'decode',
      percent: 24,
      message: '正在渲染 PDF 页面并检查文字排版...',
    });
    const webInspection = await inspectPdfOnWeb(bytes).catch(() => null);
    if (webInspection) {
      const prevTrimmed = extractedText.trim();
      const webTrimmed = webInspection.extractedText.trim();
      if (webTrimmed.length >= 20 && webTrimmed !== prevTrimmed) {
        extractedText = webInspection.extractedText;
        const webTextAttempt = await tryExtractFromText(extractedText);
        if (webTextAttempt.result) return webTextAttempt.result;
        aiFallbackWarning = webTextAttempt.warning ?? aiFallbackWarning;
        partialMeta = webTextAttempt.meta ?? partialMeta;
      }
      const webPageCount = webInspection.renderedPageCount ?? 1;
      if (
        webInspection.renderedImageBase64 &&
        (!embeddedImage || webPageCount > 1 || inspected.imageCount > 1)
      ) {
        embeddedImage = {
          base64: webInspection.renderedImageBase64,
          mimeType: webInspection.renderedMimeType,
          pixelArea: 1,
        };
        usedWebRender = true;
        renderedPageCount = webPageCount;
      }
    }
  }

  // Case 2: Scanned / bitmap / browser-rendered vector PDF -> AI Vision (if enabled) or Local OCR (if AI disabled)
  if (embeddedImage) {
    if (aiSettings.enabled) {
      if (!aiSettings.apiKey.trim()) {
        return {
          reportDate: partialMeta?.reportDate ?? formatDateStr(),
          hospitalName: partialMeta?.hospitalName ?? '',
          summaryNote: partialMeta?.summaryNote,
          values: [],
          extractedText,
          parseMethod: 'ai_vision',
          aiSuggested: true,
          warning: usedWebRender
            ? renderedPageCount > 1
              ? `检测到该多页 PDF 无可直接提取的文本层，已在本地将前 ${renderedPageCount} 页拼接为图像。当前已开启 AI 识别但尚未填写 API Key，请前往「设置」填写，或关闭 AI 开关改用本地开源 OCR。`
              : '检测到该 PDF 无可直接提取的文本层（可能是扫描件或文字转曲防篡改报告），已在本地渲染为图像。当前已开启 AI 识别但尚未填写 API Key，请前往「设置」填写，或关闭 AI 开关改用本地开源 OCR。'
            : '检测到该 PDF 为扫描件或图片型报告。当前已开启 AI 识别但尚未填写 API Key，请前往「设置」填写，或关闭 AI 开关改用本地开源 OCR。',
        };
      }

      onProgress?.({
        stage: 'recognize',
        percent: 50,
        message: '正在调用外部 AI 模型识别扫描 PDF...',
      });
      const imgAiResult = await parseReportImageWithSettings(
        {
          base64: embeddedImage.base64,
          mimeType: embeddedImage.mimeType,
        },
        aiSettings,
        onProgress,
        customDefs
      );
      return {
        reportDate: imgAiResult.reportDate || partialMeta?.reportDate || formatDateStr(),
        hospitalName: imgAiResult.hospitalName || partialMeta?.hospitalName || '',
        summaryNote: imgAiResult.summaryNote || partialMeta?.summaryNote,
        values: imgAiResult.values,
        extractedText:
          extractedText ||
          (imgAiResult.parseMethod === 'ai_text'
            ? imgAiResult.extractedText
            : usedWebRender
              ? renderedPageCount > 1
                ? `（已本地将 PDF 前 ${renderedPageCount} 页垂直拼接并调用 AI 视觉模型识别）`
                : '（已本地渲染 PDF 页面并调用 AI 视觉模型识别）'
              : '（通过 AI 视觉模型从扫描件 PDF 图像中提取）'),
        parseMethod: imgAiResult.parseMethod,
        warning: imgAiResult.warning,
      };
    }

    // AI disabled -> run open-source on-device OCR
    try {
      const ocrResult = await parseReportImageWithSettings(
        { base64: embeddedImage.base64, mimeType: embeddedImage.mimeType },
        aiSettings,
        onProgress,
        customDefs
      );
      return {
        ...ocrResult,
        reportDate: ocrResult.reportDate || partialMeta?.reportDate || formatDateStr(),
        hospitalName: ocrResult.hospitalName || partialMeta?.hospitalName || '',
        extractedText: ocrResult.extractedText || extractedText,
      };
    } catch (err) {
      return {
        reportDate: partialMeta?.reportDate ?? formatDateStr(),
        hospitalName: partialMeta?.hospitalName ?? '',
        values: [],
        extractedText,
        parseMethod: 'local_ocr',
        aiSuggested: true,
        warning: err instanceof Error ? err.message : '本地 OCR 识别扫描 PDF 失败，请稍后重试。',
      };
    }
  }

  if (extractedText.length >= 20) {
    return {
      reportDate: partialMeta?.reportDate ?? formatDateStr(),
      hospitalName: partialMeta?.hospitalName ?? '',
      summaryNote: partialMeta?.summaryNote,
      values: [],
      extractedText,
      parseMethod: 'local_text',
      aiSuggested: !aiSettings.enabled,
      warning:
        aiFallbackWarning ??
        (aiSettings.enabled
          ? '已提取 PDF 文本，但未能从中抽出定量指标（请参考上方备注结论或手动添加指标）。'
          : '已提取 PDF 文本，但未能自动匹配到内置标准指标（如属分子病理、骨髓形态、流式 MRD 或非标准表格单，建议前往「设置」开启 AI 识别；也可展开下方原始文本核对或手动添加）。'),
    };
  }

  // Case 3: Encrypted / outlined paths / unsupported image compression (native fallback)
  return {
    reportDate: formatDateStr(),
    hospitalName: '',
    values: [],
    extractedText: '',
    parseMethod: 'local_text',
    aiSuggested: !aiSettings.enabled,
    warning:
      `未能从该 PDF 离线提取出文本或图像（可能是文字转曲或特殊编码）。建议截图后使用「拍照/相册选图」，或复制内容使用「粘贴文本」功能，也可前往「设置」开启 AI 识别。\n[PDF结构诊断：${inspected.diagnostics}]`,
  };
}

export function createEmptyIndicatorRow(
  code: string,
  customDefs?: CustomIndicatorDef[]
): ReportValueInput {
  const def = getIndicatorDef(code, customDefs) ?? CBC_INDICATORS[0];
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
