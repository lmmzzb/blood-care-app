import {
  inferReportTypeFromValues,
  isMajorHematologyReportType,
} from '@/constants/cbcIndicators';
import {
  type DuplicateReportMatch,
  findDuplicateReportCandidate,
  formatDateStr,
} from '@/db/shared';
import type { EmbeddedImageAsset, PdfInspectionResult } from '@/services/pdfInspector';
import {
  callOpenAICompatibleParser,
  extractExplicitReportDate,
  inspectPdfBytes,
  parseCbcTextToValues,
  parseReportImageWithSettings,
} from '@/services/pdfParser';
import {
  extractPdfPageTextsOnWeb,
  renderPdfPageImageOnWeb,
} from '@/services/pdfWebRenderer';
import type {
  AISettings,
  CustomIndicatorDef,
  ReportType,
  ReportValueInput,
  ReportWithValues,
} from '@/types/domain';

export type BatchAiStrategy = 'local_first' | 'always_ai';
export type BatchDuplicateAction = 'skip' | 'overwrite' | 'keep_both';

export interface PdfBatchSourceInput {
  id: string;
  name: string;
  readBytes: () => Promise<Uint8Array>;
}

export interface PdfResolvedPage {
  pageNumber: number;
  text: string;
  embeddedImage: EmbeddedImageAsset | null;
}

export interface PdfReportSegment {
  id: string;
  sourceId: string;
  sourceFileName: string;
  pageNumbers: number[];
  pageRangeLabel: string;
  kind: 'text' | 'image';
  combinedText: string;
  inheritedHospitalName: string;
  localReportDate: string | null;
  localValues: ReportValueInput[];
  needsAiUpgrade: boolean;
  embeddedImage: EmbeddedImageAsset | null;
}

export interface BatchDuplicateInfo {
  kind: 'db' | 'batch';
  existing: ReportWithValues;
  overlapCount: number;
  sameValueCount: number;
  batchIndex?: number;
}

export interface BatchReportItem {
  id: string;
  sourceId: string;
  sourceFileName: string;
  pageNumbers: number[];
  pageRangeLabel: string;
  kind: 'text' | 'image';
  status: 'queued_fast' | 'queued_slow' | 'parsing' | 'ready' | 'failed' | 'saved';
  selected: boolean;
  reportDate: string;
  dateDetected: boolean;
  hospitalName: string;
  reportType: ReportType;
  patientNote: string;
  pinned: boolean;
  values: ReportValueInput[];
  extractedText: string;
  parseMethod: 'ai_vision' | 'ai_text' | 'local_text' | 'local_ocr';
  warning?: string;
  aiSuggested?: boolean;
  needsAiUpgrade: boolean;
  inheritedHospitalName: string;
  duplicateMatch: BatchDuplicateInfo | null;
  duplicateAction: BatchDuplicateAction;
}

export interface BatchPrepareOutcome {
  singleReportMode: boolean;
  singleBytes?: Uint8Array;
  items: BatchReportItem[];
  sourceReadErrors: { fileName: string; message: string }[];
}

export interface BatchParseProgress {
  completedCount: number;
  totalCount: number;
  currentFileName: string;
  currentPageLabel: string;
  phase: 'scanning' | 'fast_text' | 'slow_recognize' | 'done';
  message: string;
}

const CORE_OVERLAP_ANCHORS = new Set([
  'WBC',
  'NEUT_ABS',
  'HGB',
  'PLT',
  'ALT',
  'AST',
  'CREA',
  'UREA',
  'K',
  'NA',
  'CSA_C0',
  'FK506_C0',
  'CMV_DNA',
  'EBV_DNA',
  'BM_BLAST_PCT',
  'MRD_FLOW',
  'PT',
  'APTT',
  'FIB',
]);

const COMPLEX_REPORT_KEYWORDS_RE =
  /(?:骨髓|骨穿|细胞形态|免疫表型|流式|MRD|微小残留|融合基因|基因突变|突变检测|WT1|FLT3|NPM1|BCR[-/]ABL|嵌合率|STR|病理诊断|染色体|核型)/i;

const REPORT_HEADER_RE = /(?:检验报告单|临床检验|检查报告单?|报告日期|报告时间)/;

function formatPageRangeLabel(pageNumbers: number[]): string {
  if (pageNumbers.length === 0) return '第 1 页';
  if (pageNumbers.length === 1) return `第 ${pageNumbers[0]} 页`;
  const first = pageNumbers[0];
  const last = pageNumbers[pageNumbers.length - 1];
  const isContiguous = pageNumbers.every((p, idx) => idx === 0 || p === pageNumbers[idx - 1] + 1);
  return isContiguous ? `第 ${first}-${last} 页` : `第 ${pageNumbers.join(',')} 页`;
}

function extractSampleSerial(text: string): string | null {
  const m = text.match(
    /(?:样本编号|标本号|申请单号|条码号|检验号|NO\.?)[：:\s]*([A-Za-z0-9_-]{4,})/i
  );
  return m?.[1]?.trim().toUpperCase() || null;
}

function chooseBetterPageText(
  jsText: string,
  webText: string,
  customDefs?: CustomIndicatorDef[]
): string {
  const a = jsText.trim();
  const b = webText.trim();
  if (!a) return b;
  if (!b) return a;
  if (a === b) return a;

  const aMatches = parseCbcTextToValues(a, customDefs).values.length;
  const bMatches = parseCbcTextToValues(b, customDefs).values.length;
  if (bMatches > aMatches) return b;
  if (aMatches > bMatches) return a;
  return b.length > a.length + 12 ? b : a;
}

interface PageSignals {
  hasText: boolean;
  explicitDate: string | null;
  hospitalName: string;
  sampleSerial: string | null;
  hasReportHeader: boolean;
  localValues: ReportValueInput[];
  inferredType: ReportType | null;
  codes: Set<string>;
}

function extractPageSignals(
  pageText: string,
  customDefs?: CustomIndicatorDef[]
): PageSignals {
  const trimmed = pageText.trim();
  const hasText = trimmed.length >= 20;
  if (!hasText) {
    return {
      hasText: false,
      explicitDate: null,
      hospitalName: '',
      sampleSerial: null,
      hasReportHeader: false,
      localValues: [],
      inferredType: null,
      codes: new Set(),
    };
  }
  const parsed = parseCbcTextToValues(trimmed, customDefs);
  const explicitDate = extractExplicitReportDate(trimmed);
  const inferredType =
    parsed.values.length > 0 ? inferReportTypeFromValues(parsed.values, customDefs) : null;
  return {
    hasText: true,
    explicitDate,
    hospitalName: parsed.hospitalName,
    sampleSerial: extractSampleSerial(trimmed),
    hasReportHeader: REPORT_HEADER_RE.test(trimmed.slice(0, 280)),
    localValues: parsed.values,
    inferredType,
    codes: new Set(parsed.values.map((v) => v.indicatorCode)),
  };
}

interface AccumulatingGroup {
  pages: PdfResolvedPage[];
  hasText: boolean;
  explicitDate: string | null;
  hospitalName: string;
  sampleSerial: string | null;
  inferredType: ReportType | null;
  codes: Set<string>;
}

function shouldStartNewReportGroup(
  curr: AccumulatingGroup,
  nextSig: PageSignals
): boolean {
  if (!curr.hasText || !nextSig.hasText) {
    return true;
  }
  if (curr.explicitDate && nextSig.explicitDate && curr.explicitDate !== nextSig.explicitDate) {
    return true;
  }
  if (curr.sampleSerial && nextSig.sampleSerial && curr.sampleSerial !== nextSig.sampleSerial) {
    return true;
  }
  const overlapCodes: string[] = [];
  for (const code of nextSig.codes) {
    if (curr.codes.has(code)) {
      overlapCodes.push(code);
    }
  }
  if (overlapCodes.length >= 2 || overlapCodes.some((c) => CORE_OVERLAP_ANCHORS.has(c))) {
    return true;
  }
  if (
    curr.inferredType &&
    nextSig.inferredType &&
    curr.inferredType !== 'other' &&
    nextSig.inferredType !== 'other' &&
    curr.inferredType !== nextSig.inferredType &&
    (nextSig.hasReportHeader || Boolean(nextSig.explicitDate) || nextSig.codes.size >= 2)
  ) {
    return true;
  }
  return false;
}

/**
 * Pure segmentation helper (also unit-testable): splits resolved pages of a single PDF
 * into logical report segments based on dates, specimen IDs, report types, and indicator overlap.
 */
export function segmentResolvedPdfPages(params: {
  sourceId: string;
  sourceFileName: string;
  pages: PdfResolvedPage[];
  customDefs?: CustomIndicatorDef[];
}): PdfReportSegment[] {
  const { sourceId, sourceFileName, pages, customDefs } = params;
  if (pages.length === 0) return [];

  const groups: AccumulatingGroup[] = [];

  for (const page of pages) {
    const sig = extractPageSignals(page.text, customDefs);
    const lastGroup = groups[groups.length - 1];

    if (!lastGroup || shouldStartNewReportGroup(lastGroup, sig)) {
      groups.push({
        pages: [page],
        hasText: sig.hasText,
        explicitDate: sig.explicitDate,
        hospitalName: sig.hospitalName,
        sampleSerial: sig.sampleSerial,
        inferredType: sig.inferredType,
        codes: new Set(sig.codes),
      });
    } else {
      lastGroup.pages.push(page);
      if (!lastGroup.explicitDate && sig.explicitDate) {
        lastGroup.explicitDate = sig.explicitDate;
      }
      if (!lastGroup.hospitalName && sig.hospitalName) {
        lastGroup.hospitalName = sig.hospitalName;
      }
      if (!lastGroup.sampleSerial && sig.sampleSerial) {
        lastGroup.sampleSerial = sig.sampleSerial;
      }
      for (const c of sig.codes) {
        lastGroup.codes.add(c);
      }
      if (sig.inferredType && (!lastGroup.inferredType || lastGroup.inferredType === 'other')) {
        lastGroup.inferredType = sig.inferredType;
      }
    }
  }

  let lastKnownHospital = '';
  return groups.map((group, idx) => {
    const pageNumbers = group.pages.map((p) => p.pageNumber);
    const pageRangeLabel = formatPageRangeLabel(pageNumbers);
    const combinedText = group.pages
      .map((p) => p.text.trim())
      .filter(Boolean)
      .join('\n')
      .trim();

    if (group.hasText && combinedText.length >= 20) {
      const localParsed = parseCbcTextToValues(combinedText, customDefs);
      const explicitDate = extractExplicitReportDate(combinedText) ?? group.explicitDate;
      const hospitalName = localParsed.hospitalName || group.hospitalName;
      if (hospitalName) lastKnownHospital = hospitalName;

      const needsAiUpgrade =
        localParsed.values.length === 0 ||
        (COMPLEX_REPORT_KEYWORDS_RE.test(combinedText) && localParsed.values.length < 2);

      return {
        id: `${sourceId}_seg_${idx + 1}`,
        sourceId,
        sourceFileName,
        pageNumbers,
        pageRangeLabel,
        kind: 'text',
        combinedText,
        inheritedHospitalName: hospitalName || lastKnownHospital,
        localReportDate: explicitDate,
        localValues: localParsed.values,
        needsAiUpgrade,
        embeddedImage: group.pages.find((p) => p.embeddedImage)?.embeddedImage ?? null,
      };
    }

    return {
      id: `${sourceId}_seg_${idx + 1}`,
      sourceId,
      sourceFileName,
      pageNumbers,
      pageRangeLabel,
      kind: 'image',
      combinedText: '',
      inheritedHospitalName: lastKnownHospital,
      localReportDate: null,
      localValues: [],
      needsAiUpgrade: true,
      embeddedImage: group.pages[0]?.embeddedImage ?? null,
    };
  });
}

export async function inspectAndSegmentPdfBytes(
  bytes: Uint8Array,
  sourceId: string,
  sourceFileName: string,
  customDefs?: CustomIndicatorDef[]
): Promise<{
  inspection: PdfInspectionResult;
  pages: PdfResolvedPage[];
  segments: PdfReportSegment[];
}> {
  const inspection = inspectPdfBytes(bytes);
  let resolvedPages: PdfResolvedPage[] = inspection.pages.map((p) => ({
    pageNumber: p.pageNumber,
    text: p.extractedText,
    embeddedImage: p.embeddedImage,
  }));

  const hasAnyLowTextPage =
    resolvedPages.length === 0 ||
    resolvedPages.some((p) => p.text.trim().length < 20) ||
    inspection.isEncrypted;
  const totalPureJsMatches =
    inspection.extractedText.trim().length >= 20
      ? parseCbcTextToValues(inspection.extractedText, customDefs).values.length
      : 0;

  if (hasAnyLowTextPage || (totalPureJsMatches === 0 && inspection.pageCount > 0)) {
    const webTexts = await extractPdfPageTextsOnWeb(bytes).catch(() => null);
    if (webTexts && webTexts.pages.length > 0) {
      const totalPages = Math.max(inspection.pageCount, webTexts.pageCount, resolvedPages.length);
      const merged: PdfResolvedPage[] = [];
      for (let p = 1; p <= totalPages; p++) {
        const jsPage = resolvedPages.find((item) => item.pageNumber === p);
        const webPage = webTexts.pages.find((item) => item.pageNumber === p);
        const bestText = chooseBetterPageText(jsPage?.text ?? '', webPage?.text ?? '', customDefs);
        merged.push({
          pageNumber: p,
          text: bestText,
          embeddedImage: jsPage?.embeddedImage ?? null,
        });
      }
      resolvedPages = merged;
    }
  }

  if (resolvedPages.length === 0) {
    resolvedPages = [
      {
        pageNumber: 1,
        text: inspection.extractedText,
        embeddedImage: inspection.embeddedImage,
      },
    ];
  }

  const segments = segmentResolvedPdfPages({
    sourceId,
    sourceFileName,
    pages: resolvedPages,
    customDefs,
  });

  return { inspection, pages: resolvedPages, segments };
}

function buildBatchItemFromSegment(
  seg: PdfReportSegment,
  strategy: BatchAiStrategy,
  aiReadyToUse: boolean,
  customDefs?: CustomIndicatorDef[]
): BatchReportItem {
  const canFinishLocallyNow =
    seg.kind === 'text' &&
    !seg.needsAiUpgrade &&
    (strategy === 'local_first' || !aiReadyToUse);

  if (canFinishLocallyNow) {
    const reportType =
      seg.localValues.length > 0
        ? inferReportTypeFromValues(seg.localValues, customDefs)
        : 'blood_routine';
    return {
      id: seg.id,
      sourceId: seg.sourceId,
      sourceFileName: seg.sourceFileName,
      pageNumbers: seg.pageNumbers,
      pageRangeLabel: seg.pageRangeLabel,
      kind: seg.kind,
      status: 'ready',
      selected: seg.localValues.length > 0,
      reportDate: seg.localReportDate ?? formatDateStr(),
      dateDetected: seg.localReportDate !== null,
      hospitalName: seg.inheritedHospitalName,
      reportType,
      patientNote: '',
      pinned: isMajorHematologyReportType(reportType),
      values: seg.localValues,
      extractedText: seg.combinedText,
      parseMethod: 'local_text',
      warning: seg.localReportDate === null ? '未检测到检查日期，默认填入今天，请核对' : undefined,
      aiSuggested: false,
      needsAiUpgrade: false,
      inheritedHospitalName: seg.inheritedHospitalName,
      duplicateMatch: null,
      duplicateAction: 'keep_both',
    };
  }

  // If AI is unavailable and this text segment matched 0 indicators locally, still finalize immediately as needing review
  if (seg.kind === 'text' && !aiReadyToUse) {
    const reportType =
      seg.localValues.length > 0
        ? inferReportTypeFromValues(seg.localValues, customDefs)
        : 'blood_routine';
    return {
      id: seg.id,
      sourceId: seg.sourceId,
      sourceFileName: seg.sourceFileName,
      pageNumbers: seg.pageNumbers,
      pageRangeLabel: seg.pageRangeLabel,
      kind: seg.kind,
      status: seg.localValues.length > 0 ? 'ready' : 'failed',
      selected: seg.localValues.length > 0,
      reportDate: seg.localReportDate ?? formatDateStr(),
      dateDetected: seg.localReportDate !== null,
      hospitalName: seg.inheritedHospitalName,
      reportType,
      patientNote: '',
      pinned: isMajorHematologyReportType(reportType),
      values: seg.localValues,
      extractedText: seg.combinedText,
      parseMethod: 'local_text',
      aiSuggested: seg.localValues.length === 0,
      warning:
        seg.localValues.length === 0
          ? '未能从文本中匹配到标准指标（可开启 AI 重跑，或手动补充指标）'
          : undefined,
      needsAiUpgrade: seg.needsAiUpgrade,
      inheritedHospitalName: seg.inheritedHospitalName,
      duplicateMatch: null,
      duplicateAction: 'keep_both',
    };
  }

  return {
    id: seg.id,
    sourceId: seg.sourceId,
    sourceFileName: seg.sourceFileName,
    pageNumbers: seg.pageNumbers,
    pageRangeLabel: seg.pageRangeLabel,
    kind: seg.kind,
    status: 'queued_slow',
    selected: false,
    reportDate: seg.localReportDate ?? formatDateStr(),
    dateDetected: seg.localReportDate !== null,
    hospitalName: seg.inheritedHospitalName,
    reportType:
      seg.localValues.length > 0
        ? inferReportTypeFromValues(seg.localValues, customDefs)
        : 'blood_routine',
    patientNote: '',
    pinned: false,
    values: seg.localValues,
    extractedText: seg.combinedText,
    parseMethod: seg.kind === 'image' ? 'local_ocr' : 'local_text',
    needsAiUpgrade: seg.needsAiUpgrade,
    inheritedHospitalName: seg.inheritedHospitalName,
    duplicateMatch: null,
    duplicateAction: 'keep_both',
  };
}

/**
 * Check duplicates against both already-saved DB reports AND earlier active items in the same batch.
 * Adjusts default `selected` and `duplicateAction` when a newly discovered duplicate is encountered.
 */
export function recomputeBatchDuplicates(
  items: BatchReportItem[],
  existingDbReports: ReportWithValues[],
  profileId: string
): BatchReportItem[] {
  const acceptedBatchReports: { itemIndex: number; report: ReportWithValues }[] = [];

  return items.map((item, idx) => {
    if (item.values.length === 0 || item.status === 'saved') {
      return { ...item, duplicateMatch: null };
    }

    const dbMatch: DuplicateReportMatch | null = findDuplicateReportCandidate(
      {
        profileId,
        reportDate: item.reportDate,
        reportType: item.reportType,
        sourceFileName: item.sourceFileName,
        values: item.values,
      },
      existingDbReports
    );

    if (dbMatch) {
      const wasTrackedDb = item.duplicateMatch?.kind === 'db';
      return {
        ...item,
        selected: wasTrackedDb ? item.selected : false,
        duplicateAction: wasTrackedDb ? item.duplicateAction : 'skip',
        duplicateMatch: {
          kind: 'db',
          existing: dbMatch.existing,
          overlapCount: dbMatch.overlapCount,
          sameValueCount: dbMatch.sameValueCount,
        },
      };
    }

    const batchMatch = findDuplicateReportCandidate(
      {
        profileId,
        reportDate: item.reportDate,
        reportType: item.reportType,
        sourceFileName: item.sourceFileName,
        values: item.values,
      },
      acceptedBatchReports.map((entry) => entry.report)
    );

    if (batchMatch) {
      const matchedEntry = acceptedBatchReports.find(
        (e) => e.report.id === batchMatch.existing.id
      );
      const wasTrackedBatch = item.duplicateMatch?.kind === 'batch';
      return {
        ...item,
        selected: wasTrackedBatch ? item.selected : false,
        duplicateAction: wasTrackedBatch ? item.duplicateAction : 'skip',
        duplicateMatch: {
          kind: 'batch',
          existing: batchMatch.existing,
          overlapCount: batchMatch.overlapCount,
          sameValueCount: batchMatch.sameValueCount,
          batchIndex: matchedEntry?.itemIndex,
        },
      };
    }

    if (item.selected && item.duplicateAction !== 'skip') {
      acceptedBatchReports.push({
        itemIndex: idx + 1,
        report: {
          id: `batch_tmp_${item.id}`,
          profileId,
          reportType: item.reportType,
          reportDate: item.reportDate,
          hospitalName: item.hospitalName || '医院门诊检验科',
          patientNote: item.patientNote,
          sourceType: 'pdf',
          sourceFileName: `${item.sourceFileName} (${item.pageRangeLabel})`,
          pinned: item.pinned,
          createdAt: '',
          values: item.values.map((v, vIdx) => ({
            ...v,
            id: `bv_${idx}_${vIdx}`,
            reportId: `batch_tmp_${item.id}`,
          })),
        },
      });
    }

    return {
      ...item,
      duplicateMatch: null,
      duplicateAction: item.duplicateAction === 'skip' ? 'keep_both' : item.duplicateAction,
    };
  });
}

function mergeAdjacentScannedContinuationItems(
  items: BatchReportItem[],
  customDefs?: CustomIndicatorDef[]
): BatchReportItem[] {
  const result: BatchReportItem[] = [];

  for (const curr of items) {
    const prev = result[result.length - 1];
    const canCheckMerge =
      prev &&
      prev.sourceId === curr.sourceId &&
      prev.kind === 'image' &&
      curr.kind === 'image' &&
      prev.status === 'ready' &&
      curr.status === 'ready' &&
      prev.pageNumbers[prev.pageNumbers.length - 1] + 1 === curr.pageNumbers[0] &&
      !curr.dateDetected;

    if (canCheckMerge) {
      const prevCodes = new Set(prev.values.map((v) => v.indicatorCode));
      const hasOverlap = curr.values.some((v) => prevCodes.has(v.indicatorCode));
      const isSummaryOnlyTail = curr.values.length === 0 && Boolean(curr.patientNote);
      const isComplementarySameType =
        !hasOverlap &&
        curr.values.length > 0 &&
        (prev.values.length === 0 || prev.reportType === curr.reportType);

      if (isSummaryOnlyTail || isComplementarySameType) {
        const mergedValues = [...prev.values, ...curr.values];
        const mergedType =
          mergedValues.length > 0
            ? inferReportTypeFromValues(mergedValues, customDefs)
            : prev.reportType;
        const mergedPages = [...prev.pageNumbers, ...curr.pageNumbers];
        const mergedNotes = [prev.patientNote, curr.patientNote].filter(Boolean).join('；');
        const mergedText = [prev.extractedText, curr.extractedText]
          .filter((t) => t && !t.startsWith('（通过外部 AI'))
          .join('\n');

        result[result.length - 1] = {
          ...prev,
          pageNumbers: mergedPages,
          pageRangeLabel: formatPageRangeLabel(mergedPages),
          hospitalName: prev.hospitalName || curr.hospitalName,
          reportType: mergedType,
          pinned: isMajorHematologyReportType(mergedType),
          patientNote: mergedNotes,
          values: mergedValues,
          extractedText: mergedText || prev.extractedText,
          selected: mergedValues.length > 0,
        };
        continue;
      }
    }

    result.push(curr);
  }

  return result;
}

export async function prepareBatchPdfItems(params: {
  sources: PdfBatchSourceInput[];
  aiSettings: AISettings;
  strategy: BatchAiStrategy;
  customDefs?: CustomIndicatorDef[];
  existingDbReports: ReportWithValues[];
  profileId: string;
  onProgress?: (progress: BatchParseProgress) => void;
}): Promise<BatchPrepareOutcome> {
  const {
    sources,
    aiSettings,
    strategy,
    customDefs,
    existingDbReports,
    profileId,
    onProgress,
  } = params;
  const aiReadyToUse = aiSettings.enabled && Boolean(aiSettings.apiKey.trim());
  const allItems: BatchReportItem[] = [];
  const sourceReadErrors: { fileName: string; message: string }[] = [];

  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    onProgress?.({
      completedCount: i,
      totalCount: sources.length,
      currentFileName: src.name,
      currentPageLabel: '',
      phase: 'scanning',
      message: `正在扫描拆分 PDF（${i + 1}/${sources.length}）：${src.name}`,
    });

    try {
      const bytes = await src.readBytes();
      const { segments } = await inspectAndSegmentPdfBytes(bytes, src.id, src.name, customDefs);

      if (sources.length === 1 && segments.length <= 1) {
        const singleSeg = segments[0];
        if (!singleSeg || singleSeg.pageNumbers.length <= 3) {
          return {
            singleReportMode: true,
            singleBytes: bytes,
            items: [],
            sourceReadErrors: [],
          };
        }
      }

      for (const seg of segments) {
        allItems.push(buildBatchItemFromSegment(seg, strategy, aiReadyToUse, customDefs));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF 文件读取失败';
      sourceReadErrors.push({ fileName: src.name, message: msg });
      allItems.push({
        id: `${src.id}_err`,
        sourceId: src.id,
        sourceFileName: src.name,
        pageNumbers: [1],
        pageRangeLabel: '第 1 页',
        kind: 'image',
        status: 'failed',
        selected: false,
        reportDate: formatDateStr(),
        dateDetected: false,
        hospitalName: '',
        reportType: 'blood_routine',
        patientNote: '',
        pinned: false,
        values: [],
        extractedText: '',
        parseMethod: 'local_ocr',
        warning: `文件读取失败：${msg}`,
        aiSuggested: false,
        needsAiUpgrade: false,
        inheritedHospitalName: '',
        duplicateMatch: null,
        duplicateAction: 'keep_both',
      });
    }
  }

  return {
    singleReportMode: false,
    items: recomputeBatchDuplicates(allItems, existingDbReports, profileId),
    sourceReadErrors,
  };
}

async function resolveSlowBatchItem(params: {
  item: BatchReportItem;
  loadBytes: () => Promise<Uint8Array>;
  aiSettings: AISettings;
  strategy: BatchAiStrategy;
  customDefs?: CustomIndicatorDef[];
}): Promise<BatchReportItem> {
  const { item, loadBytes, aiSettings, strategy, customDefs } = params;
  const aiReadyToUse = aiSettings.enabled && Boolean(aiSettings.apiKey.trim());

  if (item.kind === 'text' && item.extractedText.trim().length >= 20) {
    let warning: string | undefined;
    if (aiReadyToUse) {
      try {
        const aiRes = await callOpenAICompatibleParser(
          aiSettings,
          { text: item.extractedText },
          customDefs
        );
        if (aiRes.values.length > 0 || aiRes.summaryNote) {
          const rType =
            aiRes.values.length > 0
              ? inferReportTypeFromValues(aiRes.values, customDefs)
              : 'bone_marrow';
          return {
            ...item,
            status: aiRes.values.length > 0 ? 'ready' : 'failed',
            selected: aiRes.values.length > 0,
            reportDate: aiRes.dateDetected ? aiRes.reportDate : item.reportDate,
            dateDetected: aiRes.dateDetected || item.dateDetected,
            hospitalName: aiRes.hospitalName || item.hospitalName || item.inheritedHospitalName,
            reportType: rType,
            pinned: isMajorHematologyReportType(rType),
            patientNote: aiRes.summaryNote || item.patientNote,
            values: aiRes.values,
            parseMethod: 'ai_text',
            aiSuggested: aiRes.values.length === 0,
            warning:
              aiRes.values.length === 0
                ? 'AI 已读取该文本但未提取到定量数值（已保留结论备注，请手动补录指标后保存）'
                : !aiRes.dateDetected && !item.dateDetected
                  ? '未检测到检查日期，默认填入今天，请核对'
                  : undefined,
          };
        }
      } catch (err) {
        warning = `AI 解析失败，已降级本地规则（${err instanceof Error ? err.message : '网络异常'}）`;
      }
    }

    // Fallback to local rule parsing (e.g. always_ai failed or AI returned nothing)
    const localRes = parseCbcTextToValues(item.extractedText, customDefs);
    const rType =
      localRes.values.length > 0
        ? inferReportTypeFromValues(localRes.values, customDefs)
        : item.reportType;
    return {
      ...item,
      status: localRes.values.length > 0 ? 'ready' : 'failed',
      selected: localRes.values.length > 0,
      hospitalName: localRes.hospitalName || item.hospitalName || item.inheritedHospitalName,
      reportType: rType,
      pinned: isMajorHematologyReportType(rType),
      values: localRes.values,
      parseMethod: 'local_text',
      aiSuggested: localRes.values.length === 0,
      warning:
        localRes.values.length === 0
          ? warning ?? '未能从文本中匹配到标准指标，请核对原始文本或手动添加'
          : warning,
    };
  }

  // Image / scanned / vector-outlined page flow
  const bytes = await loadBytes();
  const targetPage = item.pageNumbers[0] ?? 1;
  const pureJsInspected = inspectPdfBytes(bytes);
  const pureJsPage = pureJsInspected.pages.find((p) => p.pageNumber === targetPage);
  let pageImage: EmbeddedImageAsset | null = pureJsPage?.embeddedImage ?? null;

  if (!pageImage) {
    const rendered = await renderPdfPageImageOnWeb(bytes, targetPage).catch(() => null);
    if (rendered?.imageBase64) {
      pageImage = {
        base64: rendered.imageBase64,
        mimeType: rendered.mimeType,
        pixelArea: 1,
      };
    }
  }

  if (!pageImage) {
    return {
      ...item,
      status: 'failed',
      selected: false,
      aiSuggested: !aiReadyToUse,
      warning: '未能从该页提取或渲染图像（可能是加密 PDF 或特殊字体），建议截图后使用「相册选图」识别',
    };
  }

  // Respect strategy when parsing image: AI vision if enabled, else local OCR
  const effectiveSettings =
    strategy === 'always_ai' || aiReadyToUse
      ? aiSettings
      : { ...aiSettings, enabled: false };

  const parsed = await parseReportImageWithSettings(
    {
      base64: pageImage.base64,
      mimeType: pageImage.mimeType,
    },
    effectiveSettings,
    undefined,
    customDefs
  );

  const detectedDate = parsed.dateDetected ?? extractExplicitReportDate(parsed.extractedText) !== null;
  const rType =
    parsed.values.length > 0
      ? inferReportTypeFromValues(parsed.values, customDefs)
      : parsed.summaryNote
        ? 'bone_marrow'
        : item.reportType;

  return {
    ...item,
    status: parsed.values.length > 0 ? 'ready' : 'failed',
    selected: parsed.values.length > 0,
    reportDate: detectedDate ? parsed.reportDate : item.reportDate,
    dateDetected: detectedDate,
    hospitalName: parsed.hospitalName || item.hospitalName || item.inheritedHospitalName,
    reportType: rType,
    pinned: isMajorHematologyReportType(rType),
    patientNote: parsed.summaryNote || item.patientNote,
    values: parsed.values,
    extractedText: parsed.extractedText || item.extractedText,
    parseMethod: parsed.parseMethod,
    aiSuggested: parsed.aiSuggested ?? parsed.values.length === 0,
    warning:
      parsed.warning ??
      (!detectedDate && parsed.values.length > 0
        ? '未检测到检查日期，默认填入今天，请核对'
        : undefined),
  };
}

export async function runSlowBatchItemsQueue(params: {
  items: BatchReportItem[];
  sources: PdfBatchSourceInput[];
  aiSettings: AISettings;
  strategy: BatchAiStrategy;
  customDefs?: CustomIndicatorDef[];
  existingDbReports: ReportWithValues[];
  profileId: string;
  shouldCancel: () => boolean;
  onItemUpdated: (items: BatchReportItem[]) => void;
  onProgress?: (progress: BatchParseProgress) => void;
}): Promise<BatchReportItem[]> {
  const {
    sources,
    aiSettings,
    strategy,
    customDefs,
    existingDbReports,
    profileId,
    shouldCancel,
    onItemUpdated,
    onProgress,
  } = params;

  let workingItems = [...params.items];
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const aiReadyToUse = aiSettings.enabled && Boolean(aiSettings.apiKey.trim());

  const slowIndices = workingItems
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.status === 'queued_slow')
    .map(({ idx }) => idx);

  if (slowIndices.length === 0) {
    return recomputeBatchDuplicates(workingItems, existingDbReports, profileId);
  }

  // Group indices by sourceId so we load each PDF's bytes once and leverage WebView PDF cache
  let completedSlow = 0;
  let lastSourceId = '';
  let lastBytes: Uint8Array | null = null;

  const loadBytesForSource = async (sourceId: string): Promise<Uint8Array> => {
    if (lastSourceId === sourceId && lastBytes) return lastBytes;
    const src = sourceById.get(sourceId);
    if (!src) throw new Error('找不到原 PDF 文件引用');
    const bytes = await src.readBytes();
    lastSourceId = sourceId;
    lastBytes = bytes;
    return bytes;
  };

  // Run text-only AI items with concurrency 2 across files; keep image/OCR sequential to keep WebView & Worklet memory safe
  let cursor = 0;
  while (cursor < slowIndices.length) {
    if (shouldCancel()) {
      workingItems = workingItems.map((it) =>
        it.status === 'queued_slow' || it.status === 'parsing'
          ? {
              ...it,
              status: 'failed',
              selected: false,
              warning: '已手动停止识别，可点击「重试未识别项」继续',
            }
          : it
      );
      break;
    }

    const firstIdx = slowIndices[cursor];
    const firstItem = workingItems[firstIdx];
    const canPairConcurrentTextAi =
      aiReadyToUse &&
      firstItem.kind === 'text' &&
      firstItem.extractedText.trim().length >= 20 &&
      cursor + 1 < slowIndices.length &&
      workingItems[slowIndices[cursor + 1]].kind === 'text' &&
      workingItems[slowIndices[cursor + 1]].extractedText.trim().length >= 20;

    const batchSlice = canPairConcurrentTextAi
      ? [firstIdx, slowIndices[cursor + 1]]
      : [firstIdx];
    cursor += batchSlice.length;

    for (const idx of batchSlice) {
      workingItems[idx] = { ...workingItems[idx], status: 'parsing' };
    }
    onItemUpdated([...workingItems]);

    onProgress?.({
      completedCount: completedSlow,
      totalCount: slowIndices.length,
      currentFileName: firstItem.sourceFileName,
      currentPageLabel: firstItem.pageRangeLabel,
      phase: 'slow_recognize',
      message: `正在${aiReadyToUse ? 'AI 识别' : '本地 OCR 识别'}第 ${completedSlow + 1}/${slowIndices.length} 份：${firstItem.sourceFileName} (${firstItem.pageRangeLabel})`,
    });

    await Promise.all(
      batchSlice.map(async (idx) => {
        const target = workingItems[idx];
        try {
          const updated = await resolveSlowBatchItem({
            item: target,
            loadBytes: () => loadBytesForSource(target.sourceId),
            aiSettings,
            strategy,
            customDefs,
          });
          workingItems[idx] = updated;
        } catch (err) {
          workingItems[idx] = {
            ...target,
            status: 'failed',
            selected: false,
            aiSuggested: !aiReadyToUse,
            warning: err instanceof Error ? err.message : '识别异常，请核对或手动补录',
          };
        } finally {
          completedSlow++;
        }
      })
    );

    workingItems = recomputeBatchDuplicates(workingItems, existingDbReports, profileId);
    onItemUpdated(workingItems);
  }

  lastBytes = null;
  const merged = mergeAdjacentScannedContinuationItems(workingItems, customDefs);
  const finalized = recomputeBatchDuplicates(merged, existingDbReports, profileId);

  onProgress?.({
    completedCount: slowIndices.length,
    totalCount: slowIndices.length,
    currentFileName: '',
    currentPageLabel: '',
    phase: 'done',
    message: '批量识别完成',
  });

  onItemUpdated(finalized);
  return finalized;
}
