import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';

import { BatchPdfImportView } from '@/components/BatchPdfImportView';
import { DatePickerField } from '@/components/DateTimePickerField';
import { FlagBadge } from '@/components/FlagBadge';
import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';
import { PdfNativeBridge } from '@/components/PdfNativeBridge';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  CBC_INDICATORS,
  KEY_CODES_BY_REPORT_TYPE,
  REPORT_TEMPLATE_CODES,
  REPORT_TYPE_LABELS,
  REPORT_TYPE_ORDER,
  TREATMENT_STAGE_PRESETS,
  computeFlag,
  customIndicatorToDefinition,
  getIndicatorDef,
  inferReportTypeFromValues,
  isMajorHematologyReportType,
  mapIndicatorCategoryToReportType,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_PROFILE_ID,
  addDaysToDateStr,
  completeRecheckPlanCycle,
  findDuplicateReportCandidate,
  formatDateStr,
  getAISettings,
  getActiveProfileId,
  getCustomIndicators,
  getRecheckPlans,
  getReportById,
  listProfiles,
  listReports,
  normalizeProfileId,
  parseValidDateUtc,
  saveCustomIndicators,
  saveRecheckPlans,
  saveReportWithValues,
  type DuplicateReportMatch,
} from '@/db/database';
import { cancelRecheckReminder, scheduleRecheckReminder } from '@/services/notifications';
import {
  type BatchAiStrategy,
  type BatchParseProgress,
  type BatchReportItem,
  type PdfBatchSourceInput,
  prepareBatchPdfItems,
  recomputeBatchDuplicates,
  runSlowBatchItemsQueue,
} from '@/services/pdfBatchParser';
import {
  SAMPLE_HOSPITAL_REPORT_TEXT,
  callOpenAICompatibleParser,
  createEmptyIndicatorRow,
  parseCbcTextToValues,
  parsePdfDocument,
  parseReportImageWithSettings,
  type OcrProgressStage,
  type OcrProgressUpdate,
} from '@/services/pdfParser';
import { MAX_REPORT_ATTACHMENTS, persistAttachmentImage } from '@/services/reportAttachments';
import type {
  CustomIndicatorDef,
  IndicatorCategory,
  MemberProfile,
  ReportSourceType,
  ReportType,
  ReportValueInput,
  ReportWithValues,
} from '@/types/domain';

interface EditableRow extends ReportValueInput {
  valueStr: string;
  refLowStr: string;
  refHighStr: string;
}

function toEditableRows(items: ReportValueInput[], blankZero = false): EditableRow[] {
  return items.map((item) => ({
    ...item,
    valueStr: blankZero && item.value === 0 ? '' : String(item.value),
    refLowStr: item.refLow !== null ? String(item.refLow) : '',
    refHighStr: item.refHigh !== null ? String(item.refHigh) : '',
  }));
}

function doesIndicatorMatchReportType(
  code: string,
  targetType: ReportType,
  customDefs?: CustomIndicatorDef[]
): boolean {
  if (targetType === 'other') return true;
  const upper = code.toUpperCase();
  if (
    REPORT_TEMPLATE_CODES[targetType].includes(upper) ||
    KEY_CODES_BY_REPORT_TYPE[targetType].includes(upper)
  ) {
    return true;
  }
  const def = getIndicatorDef(upper, customDefs);
  if (!def) return false;
  return mapIndicatorCategoryToReportType(def.category) === targetType;
}

function mapReportTypeToDefaultIndicatorCategory(rType: ReportType): IndicatorCategory {
  if (rType === 'biochemistry') return 'biochem';
  if (rType === 'drug_level') return 'drug_level';
  if (rType === 'infection') return 'infection';
  if (rType === 'bone_marrow') return 'bone_marrow';
  if (rType === 'mrd') return 'mrd';
  if (rType === 'gene') return 'gene';
  if (rType === 'chimerism') return 'chimerism';
  if (rType === 'coagulation') return 'coagulation';
  if (rType === 'other') return 'custom';
  return 'wbc';
}

export default function ImportReportScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const { mode, editId, reportType: paramReportType } = useLocalSearchParams<{
    mode?: string;
    editId?: string;
    reportType?: string;
  }>();

  const initialReportType: ReportType = normalizeReportType(paramReportType);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | undefined>(undefined);
  const [reportType, setReportType] = useState<ReportType>(initialReportType);
  const [sourceType, setSourceType] = useState<ReportSourceType>(
    mode === 'pdf' || mode === 'image' || mode === 'text' || mode === 'manual' ? mode : 'pdf'
  );
  const [sourceFileName, setSourceFileName] = useState<string | null>(null);
  const [reportDate, setReportDate] = useState(formatDateStr());
  const [hospitalName, setHospitalName] = useState('');
  const [patientNote, setPatientNote] = useState('');
  const [pinned, setPinned] = useState(isMajorHematologyReportType(initialReportType));
  const [treatmentStage, setTreatmentStage] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [rows, setRows] = useState<EditableRow[]>(() =>
    mode === 'manual'
      ? toEditableRows(
          REPORT_TEMPLATE_CODES[initialReportType].map((code) => createEmptyIndicatorRow(code)),
          true
        )
      : []
  );

  const [parsing, setParsing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState<OcrProgressStage>('prepare');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [extractedPreview, setExtractedPreview] = useState<string>('');
  const [showRawText, setShowRawText] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiReadyToUse, setAiReadyToUse] = useState(false);
  const [aiSuggestedHint, setAiSuggestedHint] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [batchItems, setBatchItems] = useState<BatchReportItem[]>([]);
  const [batchParsing, setBatchParsing] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchParseProgress | null>(null);
  const [batchStrategy, setBatchStrategy] = useState<BatchAiStrategy>('local_first');
  const batchSourcesRef = useRef<PdfBatchSourceInput[]>([]);
  const batchCancelRef = useRef(false);
  const lastImportSourceRef = useRef<
    | { kind: 'pdf'; bytes: Uint8Array }
    | { kind: 'image'; base64: string; mimeType: string }
    | { kind: 'text'; text: string }
    | null
  >(null);

  const handleProgressUpdate = (update: OcrProgressUpdate) => {
    if (typeof update === 'string') {
      setStatusMessage(update);
      return;
    }
    setStatusMessage(update.message);
    if (typeof update.percent === 'number' && Number.isFinite(update.percent)) {
      setProgressPct(Math.max(0, Math.min(100, Math.round(update.percent))));
    }
    if (update.stage) {
      setProgressStage(update.stage);
    }
  };

  // Text paste modal
  const [textModalOpen, setTextModalOpen] = useState(mode === 'text');
  const [pastedText, setPastedText] = useState('');

  // Add indicator modal & custom indicator creator
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCategory, setPickerCategory] = useState<'current_type' | 'all' | IndicatorCategory>(
    'current_type'
  );
  const [autoDetectedType, setAutoDetectedType] = useState<ReportType | null>(null);
  const [typeConflictPrompt, setTypeConflictPrompt] = useState<{
    targetType: ReportType;
    matchingRows: EditableRow[];
    filledCount: number;
    dominantCurrentType: ReportType;
  } | null>(null);
  const [customIndicators, setCustomIndicators] = useState<CustomIndicatorDef[]>([]);
  const [customCreateOpen, setCustomCreateOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [customUnit, setCustomUnit] = useState('');
  const [customLowStr, setCustomLowStr] = useState('');
  const [customHighStr, setCustomHighStr] = useState('');
  const [customErrs, setCustomErrs] = useState<{ name?: string; code?: string; range?: string }>({});

  // Member profile attribution
  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>(DEFAULT_PROFILE_ID);
  const [existingReportsForProfile, setExistingReportsForProfile] = useState<ReportWithValues[]>([]);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    match: DuplicateReportMatch;
    validValues: ReportValueInput[];
  } | null>(null);

  // Form validation state
  const [saveErrors, setSaveErrors] = useState<{
    reportDate?: string;
    values?: string;
    invalidIndices: number[];
  }>({ invalidIndices: [] });

  useFocusEffect(
    useCallback(() => {
      getAISettings().then((s) => {
        setAiEnabled(s.enabled);
        setAiReadyToUse(s.enabled && Boolean(s.apiKey.trim()));
      });
      getCustomIndicators().then((customs) => {
        setCustomIndicators(customs);
      });
      if (!editId) {
        listReports(selectedProfileId).then((repList) => {
          setExistingReportsForProfile(repList);
          setBatchItems((prev) =>
            prev.length > 0 ? recomputeBatchDuplicates(prev, repList, selectedProfileId) : prev
          );
        });
      }
    }, [editId, selectedProfileId])
  );

  useEffect(() => {
    if (editId) return;
    listReports(selectedProfileId).then((repList) => {
      setExistingReportsForProfile(repList);
      setBatchItems((prev) =>
        prev.length > 0 ? recomputeBatchDuplicates(prev, repList, selectedProfileId) : prev
      );
    });
  }, [editId, selectedProfileId]);

  const duplicateMatchHint = useMemo(() => {
    if (editId || parseValidDateUtc(reportDate) === null) return null;
    const numericVals = rows
      .map((r) => {
        const trimmed = r.valueStr.trim();
        if (!trimmed) return null;
        const num = Number.parseFloat(trimmed);
        if (Number.isNaN(num)) return null;
        return { indicatorCode: r.indicatorCode, value: num };
      })
      .filter((x): x is { indicatorCode: string; value: number } => x !== null);
    if (numericVals.length === 0) return null;
    return findDuplicateReportCandidate(
      {
        editId,
        profileId: selectedProfileId,
        reportDate: reportDate.trim(),
        reportType,
        sourceFileName,
        values: numericVals,
      },
      existingReportsForProfile
    );
  }, [editId, reportDate, rows, selectedProfileId, reportType, sourceFileName, existingReportsForProfile]);

  useEffect(() => {
    if (mode === 'text' && !editId) setTextModalOpen(true);
  }, [mode, editId]);

  useEffect(() => {
    Promise.all([listProfiles(), getActiveProfileId(), getCustomIndicators()]).then(
      ([profList, activeProfId, customs]) => {
        setProfiles(profList);
        if (!editId) {
          setSelectedProfileId(activeProfId);
        }
        setCustomIndicators(customs);
      }
    );
  }, [editId]);

  useEffect(() => {
    if (!editId) return;
    getReportById(editId).then((existing) => {
      if (!existing) return;
      setEditingCreatedAt(existing.createdAt);
      setSelectedProfileId(normalizeProfileId(existing.profileId));
      setReportType(normalizeReportType(existing.reportType));
      setSourceType(existing.sourceType);
      setSourceFileName(existing.sourceFileName);
      setReportDate(existing.reportDate);
      setHospitalName(existing.hospitalName);
      setPatientNote(existing.patientNote);
      setPinned(Boolean(existing.pinned));
      setTreatmentStage(existing.treatmentStage ?? '');
      setAttachments(existing.attachments ?? []);
      setRows(
        existing.values.map((v) => ({
          indicatorCode: v.indicatorCode,
          indicatorName: v.indicatorName,
          value: v.value,
          unit: v.unit,
          refLow: v.refLow,
          refHigh: v.refHigh,
          flag: v.flag,
          valueStr: String(v.value),
          refLowStr: v.refLow !== null ? String(v.refLow) : '',
          refHighStr: v.refHigh !== null ? String(v.refHigh) : '',
        }))
      );
      setStatusMessage('正在编辑已有检验报告，修改完成后点击底部保存即可更新。');
    });
  }, [editId]);

  const applyParsedResult = (result: {
    reportDate: string;
    hospitalName: string;
    values: ReportValueInput[];
    extractedText?: string;
    summaryNote?: string;
    aiSuggested?: boolean;
    warning?: string;
  }) => {
    if (result.reportDate) setReportDate(result.reportDate);
    if (result.hospitalName) setHospitalName(result.hospitalName);
    if (result.extractedText !== undefined) setExtractedPreview(result.extractedText);
    if (result.summaryNote) {
      const noteText = result.summaryNote;
      setPatientNote((prev) => (prev.trim() ? prev : noteText));
    }
    const detectedType =
      result.values.length > 0
        ? inferReportTypeFromValues(result.values, customIndicators)
        : reportType;
    if (result.values.length > 0) {
      setReportType(detectedType);
      setAutoDetectedType(detectedType);
      if (!editId && isMajorHematologyReportType(detectedType)) {
        setPinned(true);
      }
    }
    setAiSuggestedHint(Boolean(result.aiSuggested) || result.values.length === 0);
    setRows(toEditableRows(result.values));
    setStatusMessage(
      result.warning ??
        (result.values.length > 0
          ? `已自动归类为【${REPORT_TYPE_LABELS[detectedType]}】，识别出 ${result.values.length} 项指标，请核对数值后点击保存。`
          : '未识别到有效指标（如属非标准或专病复杂报告，建议前往「设置」开启 AI 识别，也可手动添加指标）。')
    );
  };

  const runPdfParse = async (bytes: Uint8Array) => {
    setParsing(true);
    setProgressPct(8);
    setProgressStage('prepare');
    setStatusMessage('正在读取并解析 PDF 报告...');
    try {
      const [aiSettings, latestCustoms] = await Promise.all([
        getAISettings(),
        getCustomIndicators(),
      ]);
      setCustomIndicators(latestCustoms);
      setAiEnabled(aiSettings.enabled);
      setAiReadyToUse(aiSettings.enabled && Boolean(aiSettings.apiKey.trim()));
      const result = await parsePdfDocument(bytes, aiSettings, handleProgressUpdate, latestCustoms);
      setProgressPct(100);
      setProgressStage('parse');
      applyParsedResult(result);
    } catch (err) {
      setStatusMessage(`PDF 读取失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setParsing(false);
    }
  };

  const runImageParse = async (base64Data: string, mimeType: string) => {
    const [aiSettings, latestCustoms] = await Promise.all([
      getAISettings(),
      getCustomIndicators(),
    ]);
    setCustomIndicators(latestCustoms);
    setAiEnabled(aiSettings.enabled);
    setAiReadyToUse(aiSettings.enabled && Boolean(aiSettings.apiKey.trim()));
    setParsing(true);
    setProgressPct(10);
    setProgressStage('prepare');
    setStatusMessage(
      aiSettings.enabled
        ? '正在调用外部 AI 模型识别化验单图片...'
        : '正在准备本地开源 OCR 引擎...'
    );
    try {
      const parsed = await parseReportImageWithSettings(
        {
          base64: base64Data,
          mimeType,
        },
        aiSettings,
        handleProgressUpdate,
        latestCustoms
      );
      setProgressPct(100);
      setProgressStage('parse');
      applyParsedResult(parsed);
    } catch (err) {
      setStatusMessage(`图片识别失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setParsing(false);
    }
  };

  const executeBatchSlowQueue = async (
    initialItems: BatchReportItem[],
    sources: PdfBatchSourceInput[],
    strategyToUse: BatchAiStrategy
  ) => {
    const [aiSettings, latestCustoms, latestReports] = await Promise.all([
      getAISettings(),
      getCustomIndicators(),
      listReports(selectedProfileId),
    ]);
    setAiEnabled(aiSettings.enabled);
    setAiReadyToUse(aiSettings.enabled && Boolean(aiSettings.apiKey.trim()));
    setCustomIndicators(latestCustoms);
    setExistingReportsForProfile(latestReports);

    const hasSlow = initialItems.some((it) => it.status === 'queued_slow');
    if (!hasSlow) {
      setBatchItems(recomputeBatchDuplicates(initialItems, latestReports, selectedProfileId));
      setBatchParsing(false);
      setBatchProgress(null);
      return;
    }

    batchCancelRef.current = false;
    setBatchParsing(true);
    try {
      const finalized = await runSlowBatchItemsQueue({
        items: initialItems,
        sources,
        aiSettings,
        strategy: strategyToUse,
        customDefs: latestCustoms,
        existingDbReports: latestReports,
        profileId: selectedProfileId,
        shouldCancel: () => batchCancelRef.current,
        onItemUpdated: (updated) => setBatchItems(updated),
        onProgress: (prog) => setBatchProgress(prog),
      });
      setBatchItems(finalized);
    } finally {
      setBatchParsing(false);
      setBatchProgress(null);
    }
  };

  const handlePickPdf = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
        multiple: true,
        base64: false,
      });
      if (picked.canceled || !picked.assets?.length) return;

      const assets = picked.assets;
      const batchIdPrefix = `pdfsrc_${Date.now().toString(36)}`;
      const sources: PdfBatchSourceInput[] = assets.map((asset, idx) => ({
        id: `${batchIdPrefix}_${idx}`,
        name: asset.name,
        readBytes: async () => {
          if (Platform.OS === 'web') {
            if (asset.file) {
              return new Uint8Array(await asset.file.arrayBuffer());
            }
            const resp = await fetch(asset.uri);
            return new Uint8Array(await resp.arrayBuffer());
          }
          return new File(asset.uri).bytes();
        },
      }));

      setParsing(true);
      setProgressPct(10);
      setProgressStage('prepare');
      const initialScanMsg =
        assets.length > 1
          ? `正在扫描选中的 ${assets.length} 个 PDF 文件...`
          : '正在检查 PDF 页数与多报告结构...';
      setStatusMessage(initialScanMsg);
      if (batchMode) {
        setBatchParsing(true);
        setBatchProgress({
          completedCount: 0,
          totalCount: assets.length,
          currentFileName: assets[0].name,
          currentPageLabel: '',
          phase: 'scanning',
          message: initialScanMsg,
        });
      }

      const [aiSettings, latestCustoms, latestReports] = await Promise.all([
        getAISettings(),
        getCustomIndicators(),
        listReports(selectedProfileId),
      ]);
      setAiEnabled(aiSettings.enabled);
      setAiReadyToUse(aiSettings.enabled && Boolean(aiSettings.apiKey.trim()));
      setCustomIndicators(latestCustoms);
      setExistingReportsForProfile(latestReports);

      const outcome = await prepareBatchPdfItems({
        sources,
        aiSettings,
        strategy: batchStrategy,
        customDefs: latestCustoms,
        existingDbReports: latestReports,
        profileId: selectedProfileId,
        onProgress: (prog) => {
          setStatusMessage(prog.message);
          if (batchMode) {
            setBatchProgress(prog);
          }
          if (prog.totalCount > 0) {
            setProgressPct(Math.max(10, Math.round((prog.completedCount / prog.totalCount) * 80)));
          }
        },
      });

      if (outcome.singleReportMode && outcome.singleBytes) {
        setBatchParsing(false);
        setBatchProgress(null);
        setBatchMode(false);
        setSourceType('pdf');
        setSourceFileName(assets[0].name);
        lastImportSourceRef.current = { kind: 'pdf', bytes: outcome.singleBytes };
        await runPdfParse(outcome.singleBytes);
        return;
      }

      setParsing(false);
      batchSourcesRef.current = sources;
      setBatchItems(outcome.items);
      setBatchMode(true);
      await executeBatchSlowQueue(outcome.items, sources, batchStrategy);
    } catch (err) {
      setParsing(false);
      setBatchParsing(false);
      setStatusMessage(`PDF 读取失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleRetryFailedBatchItems = async () => {
    if (batchParsing) return;
    const nextItems: BatchReportItem[] = batchItems.map((it) =>
      it.status === 'failed' || (it.status === 'ready' && it.values.length === 0)
        ? { ...it, status: 'queued_slow', warning: undefined }
        : it
    );
    setBatchItems(nextItems);
    await executeBatchSlowQueue(nextItems, batchSourcesRef.current, batchStrategy);
  };

  const handleRerunBatchWithStrategy = async (nextStrategy: BatchAiStrategy) => {
    if (batchParsing) return;
    setBatchStrategy(nextStrategy);
    const [aiSettings, latestCustoms, latestReports] = await Promise.all([
      getAISettings(),
      getCustomIndicators(),
      listReports(selectedProfileId),
    ]);
    const aiReady = aiSettings.enabled && Boolean(aiSettings.apiKey.trim());

    const resetItems: BatchReportItem[] = batchItems.map((it) => {
      if (it.status === 'saved') return it;
      if (nextStrategy === 'always_ai' && aiReady) {
        return { ...it, status: 'queued_slow', warning: undefined };
      }
      if (it.kind === 'text' && it.extractedText.trim().length >= 20 && !it.needsAiUpgrade) {
        const localRes = parseCbcTextToValues(it.extractedText, latestCustoms);
        const rType =
          localRes.values.length > 0
            ? inferReportTypeFromValues(localRes.values, latestCustoms)
            : it.reportType;
        return {
          ...it,
          status: localRes.values.length > 0 ? 'ready' : aiReady ? 'queued_slow' : 'failed',
          selected: localRes.values.length > 0,
          reportType: rType,
          pinned: isMajorHematologyReportType(rType),
          values: localRes.values,
          parseMethod: 'local_text',
          warning: undefined,
        };
      }
      return { ...it, status: 'queued_slow', warning: undefined };
    });

    const withDups = recomputeBatchDuplicates(resetItems, latestReports, selectedProfileId);
    setBatchItems(withDups);
    await executeBatchSlowQueue(withDups, batchSourcesRef.current, nextStrategy);
  };

  const handleTransferBatchItemToSingleEditor = (item: BatchReportItem) => {
    setBatchMode(false);
    setSourceType('pdf');
    setSourceFileName(`${item.sourceFileName} (${item.pageRangeLabel})`);
    setReportDate(item.reportDate);
    setHospitalName(item.hospitalName);
    setPatientNote(item.patientNote);
    setReportType(item.reportType);
    setAutoDetectedType(item.values.length > 0 ? item.reportType : null);
    setPinned(item.pinned);
    setExtractedPreview(item.extractedText);
    setRows(toEditableRows(item.values));
    setSaveErrors({ invalidIndices: [] });
    setAiSuggestedHint(Boolean(item.aiSuggested) || item.values.length === 0);
    lastImportSourceRef.current =
      item.kind === 'text' && item.extractedText ? { kind: 'text', text: item.extractedText } : null;
    setStatusMessage('已转入单份精修模式，核对或手动补充指标后点击底部保存即可。');
  };

  const handlePickImage = async (useCamera: boolean) => {
    try {
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('权限提示', '需要相机权限才能拍摄化验单。');
          return;
        }
      }

      const result = useCamera
        ? await ImagePicker.launchCameraAsync({ quality: 0.85, base64: true })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.85,
            base64: true,
          });

      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setSourceType('image');
      setSourceFileName(asset.fileName ?? '化验单图片.jpg');

      let base64Data = asset.base64 ?? '';
      if (!base64Data && Platform.OS !== 'web') {
        base64Data = await new File(asset.uri).base64();
      }

      // Always archive the original photo locally (up to 4 pages) so doctors/patients can inspect it later
      const savedAttachment = await persistAttachmentImage({
        uri: asset.uri,
        base64: base64Data || undefined,
        mimeType: asset.mimeType ?? 'image/jpeg',
      });
      if (savedAttachment) {
        setAttachments((prev) =>
          prev.length < MAX_REPORT_ATTACHMENTS && !prev.includes(savedAttachment)
            ? [...prev, savedAttachment]
            : prev
        );
      }

      if (!base64Data) {
        setStatusMessage('已将化验单原图留档至本报告，但未能读取图片像素数据，请重试或手动录入。');
        return;
      }

      const mimeType = asset.mimeType ?? 'image/jpeg';
      lastImportSourceRef.current = { kind: 'image', base64: base64Data, mimeType };
      await runImageParse(base64Data, mimeType);
    } catch (err) {
      setStatusMessage(`图片识别失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleParseText = async (inputText: string) => {
    const clean = inputText.trim();
    if (!clean) {
      Alert.alert('提示', '请先输入或粘贴检验报告单文本');
      return;
    }
    lastImportSourceRef.current = { kind: 'text', text: clean };
    setTextModalOpen(false);
    setSourceType('text');
    setSourceFileName('文本粘贴解析');
    setParsing(true);
    setProgressPct(35);
    setProgressStage('parse');
    setStatusMessage('正在解析化验单文本...');

    try {
      const [aiSettings, latestCustoms] = await Promise.all([
        getAISettings(),
        getCustomIndicators(),
      ]);
      setCustomIndicators(latestCustoms);
      setAiEnabled(aiSettings.enabled);
      setAiReadyToUse(aiSettings.enabled && Boolean(aiSettings.apiKey.trim()));
      let aiWarning: string | undefined;
      if (aiSettings.enabled) {
        if (aiSettings.apiKey.trim()) {
          try {
            setProgressPct(55);
            setProgressStage('recognize');
            setStatusMessage('正在调用外部 AI 模型解析文本...');
            const aiParsed = await callOpenAICompatibleParser(
              aiSettings,
              { text: clean },
              latestCustoms
            );
            if (aiParsed.values.length > 0 || aiParsed.summaryNote) {
              setProgressPct(100);
              setProgressStage('parse');
              applyParsedResult({
                ...aiParsed,
                extractedText: clean,
                warning:
                  aiParsed.values.length === 0
                    ? 'AI 已读取该文本，但未提取到定量数值（已回填结论备注，请核对或手动添加指标）。'
                    : undefined,
              });
              return;
            }
          } catch (err) {
            aiWarning = `外部 AI 解析失败，已降级为本地规则解析（${err instanceof Error ? err.message : '网络异常'}）`;
          }
        } else {
          aiWarning = '已开启外部 AI 识别但尚未填写 API Key，已改用本地规则解析。';
        }
      }
      setProgressPct(80);
      setProgressStage('parse');
      const localParsed = parseCbcTextToValues(clean, latestCustoms);
      setProgressPct(100);
      applyParsedResult({
        ...localParsed,
        extractedText: clean,
        aiSuggested: localParsed.values.length === 0 && !aiSettings.enabled,
        warning:
          localParsed.values.length === 0
            ? aiWarning ??
              (aiSettings.enabled
                ? '已读取文本，但未能提取到定量指标，请手动添加或调整文本。'
                : '未能从粘贴文本中自动匹配到内置标准指标（如属分子病理、骨髓形态、流式 MRD 或非标准版式报告，建议前往「设置」开启 AI 识别，或手动添加指标）。')
            : aiWarning,
      });
    } finally {
      setParsing(false);
    }
  };

  const handleRetryWithEnabledAi = async () => {
    const src = lastImportSourceRef.current;
    if (!src || parsing) return;
    const aiSettings = await getAISettings();
    setAiEnabled(aiSettings.enabled);
    const ready = aiSettings.enabled && Boolean(aiSettings.apiKey.trim());
    setAiReadyToUse(ready);
    if (!ready) {
      router.push('/settings');
      return;
    }
    if (src.kind === 'pdf') {
      await runPdfParse(src.bytes);
    } else if (src.kind === 'image') {
      await runImageParse(src.base64, src.mimeType);
    } else {
      await handleParseText(src.text);
    }
  };

  const updateRowField = (
    idx: number,
    field: 'valueStr' | 'refLowStr' | 'refHighStr' | 'unit',
    val: string
  ) => {
    setRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, [field]: val };
        const numVal = parseFloat(next.valueStr);
        const low = next.refLowStr.trim() ? parseFloat(next.refLowStr) : null;
        const high = next.refHighStr.trim() ? parseFloat(next.refHighStr) : null;
        next.value = Number.isNaN(numVal) ? 0 : numVal;
        next.refLow = low !== null && !Number.isNaN(low) ? low : null;
        next.refHigh = high !== null && !Number.isNaN(high) ? high : null;
        next.flag = computeFlag(next.value, next.refLow, next.refHigh);
        return next;
      })
    );
  };

  const handleAddIndicator = (code: string) => {
    if (rows.some((r) => r.indicatorCode === code)) {
      setPickerOpen(false);
      return;
    }
    setRows((prev) => [
      ...prev,
      ...toEditableRows([createEmptyIndicatorRow(code, customIndicators)], true),
    ]);
    setPickerOpen(false);
  };

  const handleCreateCustomIndicator = async () => {
    const cleanName = customName.trim();
    const cleanCode = customCode.trim().toUpperCase().replace(/\s+/g, '_');
    const errs: { name?: string; code?: string; range?: string } = {};
    if (!cleanName) {
      errs.name = '请填写自定义指标名称（例如：铁饱和度）';
    }
    if (!cleanCode || !/^[A-Z0-9_]{2,20}$/.test(cleanCode)) {
      errs.code = '请输入 2~20 位英文/数字/下划线代码（例如 TSAT）';
    } else if (
      CBC_INDICATORS.some((d) => d.code === cleanCode) ||
      customIndicators.some((c) => c.code === cleanCode) ||
      rows.some((r) => r.indicatorCode === cleanCode)
    ) {
      errs.code = `代码 ${cleanCode} 已存在，请直接选择或换一个代码`;
    }
    const lowNum = customLowStr.trim() ? Number.parseFloat(customLowStr.trim()) : null;
    const highNum = customHighStr.trim() ? Number.parseFloat(customHighStr.trim()) : null;
    if (
      (customLowStr.trim() && Number.isNaN(lowNum)) ||
      (customHighStr.trim() && Number.isNaN(highNum))
    ) {
      errs.range = '参考上下限请填写有效数字或留空';
    } else if (lowNum !== null && highNum !== null && highNum < lowNum) {
      errs.range = '参考上限不能小于参考下限';
    }

    if (errs.name || errs.code || errs.range) {
      setCustomErrs(errs);
      return;
    }

    const newDef: CustomIndicatorDef = {
      code: cleanCode,
      nameCn: cleanName,
      unit: customUnit.trim(),
      refLow: lowNum,
      refHigh: highNum,
      category: mapReportTypeToDefaultIndicatorCategory(reportType),
      createdAt: new Date().toISOString(),
    };
    const nextCustoms = [...customIndicators, newDef];
    await saveCustomIndicators(nextCustoms);
    setCustomIndicators(nextCustoms);
    setRows((prev) => [
      ...prev,
      ...toEditableRows(
        [
          {
            indicatorCode: newDef.code,
            indicatorName: newDef.nameCn,
            value: 0,
            unit: newDef.unit,
            refLow: newDef.refLow,
            refHigh: newDef.refHigh,
            flag: 'normal',
          },
        ],
        true
      ),
    ]);
    setCustomCreateOpen(false);
    setCustomName('');
    setCustomCode('');
    setCustomUnit('');
    setCustomLowStr('');
    setCustomHighStr('');
    setCustomErrs({});
    setPickerOpen(false);
  };

  const handleAddAttachmentOnly = async (useCamera: boolean) => {
    if (attachments.length >= MAX_REPORT_ATTACHMENTS) {
      Alert.alert('数量上限', `每份报告最多附带 ${MAX_REPORT_ATTACHMENTS} 张原单照片。`);
      return;
    }
    if (useCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('权限提示', '需要相机权限才能拍摄原单照片。');
        return;
      }
    }
    const res = useCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.82, base64: Platform.OS === 'web' })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.82,
          base64: Platform.OS === 'web',
        });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    const savedUri = await persistAttachmentImage({
      uri: asset.uri,
      base64: asset.base64 ?? undefined,
      mimeType: asset.mimeType ?? 'image/jpeg',
    });
    if (savedUri) {
      setAttachments((prev) => [...prev, savedUri].slice(0, MAX_REPORT_ATTACHMENTS));
    }
  };

  const buildTemplateRowsForType = (targetType: ReportType): EditableRow[] =>
    toEditableRows(
      REPORT_TEMPLATE_CODES[targetType].map((code) =>
        createEmptyIndicatorRow(code, customIndicators)
      ),
      true
    );

  const handleSelectReportType = (nextType: ReportType) => {
    if (nextType === reportType) return;

    const filledRows = rows.filter((r) => r.valueStr.trim() !== '');

    // 1. Blank template / empty rows: immediately switch both reportType AND template indicator rows
    if (filledRows.length === 0) {
      setReportType(nextType);
      setAutoDetectedType(null);
      if (!editId && isMajorHematologyReportType(nextType)) {
        setPinned(true);
      }
      if (rows.length > 0 || mode === 'manual') {
        setRows(buildTemplateRowsForType(nextType));
        setStatusMessage(
          `已切换为【${REPORT_TYPE_LABELS[nextType]}】常用指标模板，可直接填写数值或增删指标。`
        );
      }
      setSaveErrors({ invalidIndices: [] });
      return;
    }

    // 2. Switching to 'other' (mixed/comprehensive panel): naturally retains all mixed rows
    if (nextType === 'other') {
      setReportType('other');
      setStatusMessage(`已归类为【综合/其他】，保留当前全部 ${rows.length} 项指标。`);
      return;
    }

    // 3. Check whether existing filled indicators actually belong to nextType
    const nonMatchingFilled = filledRows.filter(
      (r) => !doesIndicatorMatchReportType(r.indicatorCode, nextType, customIndicators)
    );
    if (nonMatchingFilled.length === 0) {
      setReportType(nextType);
      if (!editId && isMajorHematologyReportType(nextType)) {
        setPinned(true);
      }
      const matchingAll = rows.filter((r) =>
        doesIndicatorMatchReportType(r.indicatorCode, nextType, customIndicators)
      );
      if (matchingAll.length !== rows.length) {
        setRows(matchingAll);
      }
      setStatusMessage(`已切换为【${REPORT_TYPE_LABELS[nextType]}】。`);
      return;
    }

    // 4. Conflict detected (e.g., all rows are Blood Routine, user clicked Biochemistry / Drug Level)
    const matchingRows = rows.filter((r) =>
      doesIndicatorMatchReportType(r.indicatorCode, nextType, customIndicators)
    );
    const dominantCurrentType = inferReportTypeFromValues(filledRows, customIndicators);
    setTypeConflictPrompt({
      targetType: nextType,
      matchingRows,
      filledCount: filledRows.length,
      dominantCurrentType,
    });
  };

  const openIndicatorPicker = () => {
    setPickerQuery('');
    setPickerCategory(reportType === 'other' ? 'all' : 'current_type');
    setPickerOpen(true);
  };

  const commitReportSave = async (
    validValues: ReportValueInput[],
    overwriteExisting?: ReportWithValues
  ) => {
    const targetId = overwriteExisting ? overwriteExisting.id : editId;
    const targetCreatedAt = overwriteExisting ? overwriteExisting.createdAt : editingCreatedAt;
    const mergedAttachments = overwriteExisting
      ? Array.from(new Set([...attachments, ...(overwriteExisting.attachments ?? [])])).slice(
          0,
          MAX_REPORT_ATTACHMENTS
        )
      : attachments;
    const mergedNote =
      patientNote.trim() || !overwriteExisting
        ? patientNote
        : overwriteExisting.patientNote;
    const mergedStage =
      treatmentStage.trim() || !overwriteExisting
        ? treatmentStage.trim()
        : overwriteExisting.treatmentStage ?? '';
    const mergedPinned = overwriteExisting ? Boolean(pinned || overwriteExisting.pinned) : pinned;

    const saved = await saveReportWithValues(
      {
        id: targetId,
        profileId: selectedProfileId,
        reportType,
        createdAt: targetCreatedAt,
        reportDate: reportDate.trim(),
        hospitalName: hospitalName.trim() || '医院门诊检验科',
        patientNote: mergedNote,
        sourceType,
        sourceFileName,
        pinned: mergedPinned,
        treatmentStage: mergedStage,
        attachments: mergedAttachments,
      },
      validValues
    );

    const recheckableTypes = new Set<string>([
      'blood_routine',
      'biochemistry',
      'drug_level',
      'infection',
      'bone_marrow',
      'mrd',
      'gene',
      'chimerism',
    ]);

    if (!editId && !overwriteExisting && recheckableTypes.has(reportType)) {
      const plans = await getRecheckPlans();
      const targetPlan = plans.find(
        (p) =>
          normalizeProfileId(p.profileId) === normalizeProfileId(selectedProfileId) &&
          p.enabled &&
          p.category === reportType &&
          p.mode === 'recurring' &&
          p.intervalDays !== null &&
          addDaysToDateStr(saved.reportDate, p.intervalDays) !== p.nextDateStr
      );
      const suggestedDate =
        targetPlan && targetPlan.intervalDays
          ? addDaysToDateStr(saved.reportDate, targetPlan.intervalDays)
          : null;

      if (targetPlan && suggestedDate) {
        const applyPostpone = async () => {
          await cancelRecheckReminder(targetPlan.notificationId);
          const updatedPlan = completeRecheckPlanCycle(targetPlan, saved.reportDate);
          const notificationId = updatedPlan.nextDateStr
            ? await scheduleRecheckReminder({
                title: updatedPlan.title,
                dateStr: updatedPlan.nextDateStr,
                timeStr: updatedPlan.remindTime,
                advanceDays: updatedPlan.advanceDays,
                note: updatedPlan.note,
              })
            : null;
          const nextPlans = plans.map((p) =>
            p.id === targetPlan.id ? { ...updatedPlan, notificationId } : p
          );
          await saveRecheckPlans(nextPlans);
        };

        if (Platform.OS === 'web') {
          const shouldPostpone =
            typeof window !== 'undefined' && typeof window.confirm === 'function'
              ? window.confirm(
                  `已保存${REPORT_TYPE_LABELS[reportType]}报告！\n是否将复查计划「${targetPlan.title}」顺延至 ${suggestedDate}（报告日期后 ${targetPlan.intervalDays} 天）？`
                )
              : false;
          if (shouldPostpone) {
            await applyPostpone();
          }
          router.replace(`/report/${saved.id}`);
          return;
        }

        Alert.alert(
          '报告已保存',
          `是否将复查计划「${targetPlan.title}」顺延至 ${suggestedDate}（报告日期后 ${targetPlan.intervalDays} 天）？`,
          [
            {
              text: '保持原计划',
              style: 'cancel',
              onPress: () => router.replace(`/report/${saved.id}`),
            },
            {
              text: '顺延提醒',
              onPress: () => {
                void applyPostpone().finally(() => {
                  router.replace(`/report/${saved.id}`);
                });
              },
            },
          ]
        );
        return;
      }
    }

    router.replace(`/report/${saved.id}`);
  };

  const handleSave = async () => {
    const nextErrs: { reportDate?: string; values?: string; invalidIndices: number[] } = {
      invalidIndices: [],
    };
    if (parseValidDateUtc(reportDate) === null) {
      nextErrs.reportDate = '请选择有效的检查日期';
    }

    const validValues: ReportValueInput[] = [];
    rows.forEach((row, idx) => {
      const trimmed = row.valueStr.trim();
      if (!trimmed) return;
      const num = Number.parseFloat(trimmed);
      if (Number.isNaN(num)) {
        nextErrs.invalidIndices.push(idx);
      } else {
        validValues.push({
          indicatorCode: row.indicatorCode,
          indicatorName: row.indicatorName,
          value: num,
          unit: row.unit.trim(),
          refLow: row.refLow,
          refHigh: row.refHigh,
          flag: computeFlag(num, row.refLow, row.refHigh),
        });
      }
    });

    if (nextErrs.invalidIndices.length > 0) {
      const badNames = nextErrs.invalidIndices
        .map((i) => rows[i]?.indicatorName || `第${i + 1}项`)
        .join('、');
      nextErrs.values = `以下指标的实测数值格式无效：${badNames}`;
    } else if (validValues.length === 0) {
      nextErrs.values = `请至少填写一项有效的${REPORT_TYPE_LABELS[reportType]}指标实测值`;
    }

    if (nextErrs.reportDate || nextErrs.values) {
      setSaveErrors(nextErrs);
      return;
    }
    setSaveErrors({ invalidIndices: [] });

    if (!editId) {
      const latestReports = await listReports(selectedProfileId);
      setExistingReportsForProfile(latestReports);
      const dupMatch = findDuplicateReportCandidate(
        {
          profileId: selectedProfileId,
          reportDate: reportDate.trim(),
          reportType,
          sourceFileName,
          values: validValues,
        },
        latestReports
      );
      if (dupMatch) {
        setDuplicatePrompt({ match: dupMatch, validValues });
        return;
      }
    }

    await commitReportSave(validValues);
  };

  const usedCodes = new Set(rows.map((r) => r.indicatorCode));
  const allDefinitions = [
    ...CBC_INDICATORS,
    ...customIndicators.map(customIndicatorToDefinition),
  ];
  const filteredIndicators = allDefinitions.filter((d) => {
    if (usedCodes.has(d.code)) return false;
    if (pickerCategory === 'current_type') {
      if (!doesIndicatorMatchReportType(d.code, reportType, customIndicators)) return false;
    } else if (pickerCategory !== 'all' && d.category !== pickerCategory) {
      return false;
    }
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      d.nameCn.toLowerCase().includes(q) ||
      d.code.toLowerCase().includes(q) ||
      d.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'android' ? 'height' : undefined}>
      <ScrollView
        style={[styles.container, { backgroundColor: palette.background }]}
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
      <PdfNativeBridge />
      {batchMode ? (
        <BatchPdfImportView
          items={batchItems}
          onChangeItems={setBatchItems}
          parsing={batchParsing}
          progress={batchProgress}
          onStopParsing={() => {
            batchCancelRef.current = true;
          }}
          onRetryFailedItems={() => void handleRetryFailedBatchItems()}
          strategy={batchStrategy}
          onChangeStrategy={setBatchStrategy}
          onRerunAllWithStrategy={(next) => void handleRerunBatchWithStrategy(next)}
          aiEnabled={aiEnabled}
          aiReadyToUse={aiReadyToUse}
          profiles={profiles}
          selectedProfileId={selectedProfileId}
          onChangeProfileId={setSelectedProfileId}
          existingDbReports={existingReportsForProfile}
          customIndicators={customIndicators}
          onPickMorePdfs={() => void handlePickPdf()}
          onExitToSingle={() => setBatchMode(false)}
          onTransferItemToSingleEditor={handleTransferBatchItemToSingleEditor}
          onOpenSettings={() => router.push('/settings')}
          onRefreshDbReports={async () => {
            const refreshed = await listReports(selectedProfileId);
            setExistingReportsForProfile(refreshed);
            return refreshed;
          }}
          onNavigateToReports={() => router.replace('/(tabs)/reports')}
        />
      ) : (
        <>
      {/* Import Source Triggers */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.cardTitle, { color: palette.text }]}>1. 选择报告导入方式</Text>
          <Pressable
            onPress={() => router.push('/settings')}
            style={[
              styles.engineModePill,
              {
                backgroundColor: aiEnabled ? palette.infoSoft : palette.primarySurface,
                borderColor: aiEnabled ? palette.info : palette.primary,
              },
            ]}>
            <Text
              style={{
                fontSize: 11,
                fontWeight: '700',
                color: aiEnabled ? palette.info : palette.primaryDark,
              }}>
              {aiEnabled ? 'AI 模式 · 切换' : '本地 OCR · 切换'}
            </Text>
          </Pressable>
        </View>
        <View style={styles.btnGrid}>
          <View style={styles.btnRow}>
            <Pressable
              onPress={handlePickPdf}
              style={[styles.sourceBtn, { backgroundColor: palette.primarySurface, borderColor: palette.primary }]}>
              <Ionicons name="document-attach-outline" size={20} color={palette.primary} />
              <Text style={[styles.sourceBtnText, { color: palette.primaryDark }]}>
                选择 PDF（支持多选）
              </Text>
            </Pressable>

            <Pressable
              onPress={() => handlePickImage(false)}
              style={[styles.sourceBtn, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
              <Ionicons name="images-outline" size={20} color={palette.info} />
              <Text style={[styles.sourceBtnText, { color: palette.text }]}>相册选图</Text>
            </Pressable>
          </View>

          <View style={styles.btnRow}>
            <Pressable
              onPress={() => handlePickImage(true)}
              style={[styles.sourceBtn, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
              <Ionicons name="camera-outline" size={20} color={palette.info} />
              <Text style={[styles.sourceBtnText, { color: palette.text }]}>拍照识单</Text>
            </Pressable>

            <Pressable
              onPress={() => setTextModalOpen(true)}
              style={[styles.sourceBtn, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
              <Ionicons name="clipboard-outline" size={20} color="#7C3AED" />
              <Text style={[styles.sourceBtnText, { color: palette.text }]}>粘贴文本 / 示例</Text>
            </Pressable>
          </View>
          <Text style={{ fontSize: 11, color: palette.textMuted, lineHeight: 16 }}>
            支持一次多选多个 PDF 批量导入，也可自动拆分合并多页 PDF 中的多份独立报告
          </Text>
        </View>

        {parsing && (
          <View
            style={[
              styles.progressCard,
              {
                backgroundColor: palette.primarySurface,
                borderColor: palette.primary + '55',
              },
            ]}>
            <View style={styles.progressHeader}>
              <View style={styles.progressTitleRow}>
                <ActivityIndicator size="small" color={palette.primary} />
                <Text style={[styles.progressTitle, { color: palette.primaryDark }]}>
                  正在识别化验单
                </Text>
              </View>
              <View style={[styles.progressPctBadge, { backgroundColor: palette.primary }]}>
                <Text style={styles.progressPctText}>{progressPct}%</Text>
              </View>
            </View>

            <View style={[styles.progressTrack, { backgroundColor: palette.border }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.max(5, progressPct)}%`,
                    backgroundColor: palette.primary,
                  },
                ]}
              />
            </View>

            <View style={styles.progressStageRow}>
              {(
                [
                  { key: 'prepare', label: '准备' },
                  { key: 'download', label: '模型' },
                  { key: 'decode', label: '解码' },
                  { key: 'recognize', label: '识别' },
                  { key: 'parse', label: '提取' },
                ] as const
              ).map((step, idx, arr) => {
                const activeIdx = arr.findIndex((item) => item.key === progressStage);
                const isDone = activeIdx > idx;
                const isCurrent = activeIdx === idx;
                return (
                  <View
                    key={step.key}
                    style={[
                      styles.progressStageChip,
                      {
                        backgroundColor: isCurrent
                          ? palette.primary
                          : isDone
                            ? palette.primary + '22'
                            : palette.card,
                        borderColor: isCurrent || isDone ? palette.primary : palette.border,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: '700',
                        color: isCurrent
                          ? '#FFFFFF'
                          : isDone
                            ? palette.primaryDark
                            : palette.textMuted,
                      }}>
                      {isDone ? `✓ ${step.label}` : step.label}
                    </Text>
                  </View>
                );
              })}
            </View>

            <Text style={[styles.progressMessage, { color: palette.primaryDark }]}>
              {statusMessage || '正在处理中...'}
            </Text>
            <Text style={[styles.progressHint, { color: palette.textSecondary }]}>
              {aiEnabled
                ? '正在通过已启用的 AI 模型识别，请保持当前页面开启。'
                : '离线识别首次将从国内镜像缓存约 23MB 轻量化模型，后续完全离线运行；请耐心等待。'}
            </Text>
          </View>
        )}

        {!parsing && statusMessage && (
          <View style={[styles.statusBox, { backgroundColor: palette.cardAlt }]}>
            <Text style={[styles.statusText, { color: palette.textSecondary }]}>
              {statusMessage}
            </Text>
            {aiSuggestedHint && aiReadyToUse && lastImportSourceRef.current ? (
              <Pressable
                onPress={() => void handleRetryWithEnabledAi()}
                style={[
                  styles.aiRetryBtn,
                  { backgroundColor: palette.infoSoft, borderColor: palette.info },
                ]}>
                <Ionicons name="sparkles" size={14} color={palette.info} />
                <Text style={{ color: palette.info, fontWeight: '800', fontSize: 13 }}>
                  使用已开启的 AI 重新识别当前报告
                </Text>
              </Pressable>
            ) : null}
            {(aiSuggestedHint || statusMessage.includes('设置')) && (
              <Pressable onPress={() => router.push('/settings')} style={{ marginTop: 6 }}>
                <Text style={{ color: palette.primary, fontWeight: '700', fontSize: 13 }}>
                  {aiReadyToUse ? '前往「设置」调整 AI 接口配置 →' : '前往「设置」开启 / 配置 AI 识别 →'}
                </Text>
              </Pressable>
            )}
          </View>
        )}

        {!parsing && duplicateMatchHint && (
          <View
            style={[
              styles.dupWarningBox,
              { backgroundColor: '#FFFBEB', borderColor: '#F59E0B' },
            ]}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7 }}>
              <Ionicons name="warning-outline" size={16} color="#D97706" style={{ marginTop: 1 }} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400E' }}>
                  检测到疑似重复报告（{duplicateMatchHint.existing.reportDate} ·{' '}
                  {duplicateMatchHint.existing.hospitalName || '医院门诊检验科'}）
                </Text>
                <Text style={{ fontSize: 11, lineHeight: 16, color: '#B45309' }}>
                  已有报告包含 {duplicateMatchHint.existing.values.length} 项指标（其中{' '}
                  {duplicateMatchHint.sameValueCount} 项与本次数值完全一致），点击底部保存时可选择覆盖更新或取消重复导入。
                </Text>
              </View>
            </View>
            <Pressable
              onPress={() => router.push(`/report/${duplicateMatchHint.existing.id}`)}
              style={{ alignSelf: 'flex-start', marginLeft: 23 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#B45309' }}>
                查看已有报告详情 →
              </Text>
            </Pressable>
          </View>
        )}

        {extractedPreview ? (
          <View>
            <Pressable
              onPress={() => setShowRawText((p) => !p)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ fontSize: 12, color: palette.primary, fontWeight: '600' }}>
                {showRawText ? '收起提取文本' : '查看提取到的原始文本'}
              </Text>
              <Ionicons
                name={showRawText ? 'chevron-up' : 'chevron-down'}
                size={14}
                color={palette.primary}
              />
            </Pressable>
            {showRawText && (
              <Text
                style={[
                  styles.rawPreview,
                  { backgroundColor: palette.cardAlt, color: palette.textSecondary },
                ]}>
                {extractedPreview}
              </Text>
            )}
          </View>
        ) : null}
      </View>

      {/* Metadata Form */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Text style={[styles.cardTitle, { color: palette.text }]}>2. 核对检查基本信息</Text>
        <View style={styles.twoCol}>
          <View style={{ flex: 1 }}>
            <FormLabel label="检查日期" required />
            <DatePickerField
              value={reportDate}
              onChange={(picked) => {
                setReportDate(picked);
                setSaveErrors((p) => ({ ...p, reportDate: undefined }));
              }}
              placeholder="选择日期"
              hasError={Boolean(saveErrors.reportDate)}
              compact
              accessibilityLabel="选择检查日期"
            />
            <FieldErrorText error={saveErrors.reportDate} />
          </View>
          <View style={{ flex: 1.4 }}>
            <FormLabel label="医院 / 机构" />
            <TextInput
              value={hospitalName}
              onChangeText={setHospitalName}
              placeholder="如：北京协和医院"
              placeholderTextColor={palette.textMuted}
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
            />
          </View>
        </View>
        <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>症状 / 复查备注</Text>
        <TextInput
          value={patientNote}
          onChangeText={setPatientNote}
          placeholder="例如：发热第3天抽血、或服用铁剂后复查"
          placeholderTextColor={palette.textMuted}
          style={[styles.input, { color: palette.text, borderColor: palette.border }]}
        />
        {profiles.length > 0 && (
          <View style={{ gap: 6, marginTop: 2 }}>
            <FormLabel label="归属成员档案" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}>
              {profiles.map((prof) => {
                const selected = prof.id === selectedProfileId;
                return (
                  <Pressable
                    key={prof.id}
                    onPress={() => setSelectedProfileId(prof.id)}
                    style={[
                      styles.memberChip,
                      {
                        backgroundColor: selected ? prof.avatarColor : palette.cardAlt,
                        borderColor: selected ? prof.avatarColor : palette.border,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: selected ? '#FFFFFF' : palette.textSecondary,
                      }}>
                      {prof.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        <View style={{ gap: 6, marginTop: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <FormLabel label="检验报告分类" required />
            {autoDetectedType && autoDetectedType === reportType && rows.some((r) => r.valueStr.trim() !== '') ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: palette.normalSoft,
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                  borderRadius: 999,
                }}>
                <Ionicons name="sparkles" size={11} color={palette.normal} />
                <Text style={{ fontSize: 10, fontWeight: '700', color: palette.normal }}>
                  已按识别指标自动匹配
                </Text>
              </View>
            ) : null}
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}>
            {REPORT_TYPE_ORDER.map((typeKey) => {
              const selected = reportType === typeKey;
              return (
                <Pressable
                  key={typeKey}
                  onPress={() => handleSelectReportType(typeKey)}
                  style={[
                    styles.memberChip,
                    {
                      backgroundColor: selected ? palette.primary : palette.cardAlt,
                      borderColor: selected ? palette.primary : palette.border,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: selected ? '#FFFFFF' : palette.textSecondary,
                    }}>
                    {REPORT_TYPE_LABELS[typeKey]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <View style={{ gap: 6, marginTop: 4 }}>
          <FormLabel label="所属治疗阶段（选填，便于纵向归档筛选）" />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}>
            {TREATMENT_STAGE_PRESETS.map((stage) => {
              const selected = treatmentStage === stage;
              return (
                <Pressable
                  key={stage}
                  onPress={() => setTreatmentStage(selected ? '' : stage)}
                  style={[
                    styles.memberChip,
                    {
                      backgroundColor: selected ? palette.primarySurface : palette.cardAlt,
                      borderColor: selected ? palette.primary : palette.border,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: selected ? palette.primaryDark : palette.textSecondary,
                    }}>
                    {stage}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <TextInput
            value={treatmentStage}
            onChangeText={setTreatmentStage}
            placeholder="也可手动填写，如：巩固第3疗程、移植后+6个月大查"
            placeholderTextColor={palette.textMuted}
            style={[styles.input, { color: palette.text, borderColor: palette.border }]}
          />
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: pinned ? '#FFFBEB' : palette.cardAlt,
            borderWidth: 1,
            borderColor: pinned ? '#F59E0B' : palette.border,
            borderRadius: 12,
            paddingHorizontal: 12,
            paddingVertical: 8,
            marginTop: 4,
          }}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: palette.text }}>
              ★ 星标为重点大查报告
            </Text>
            <Text style={{ fontSize: 11, color: palette.textSecondary }}>
              适合初诊、每次骨穿/MRD/基因大查，可在报告页一键筛选调阅
            </Text>
          </View>
          <Switch
            value={pinned}
            onValueChange={setPinned}
            trackColor={{ false: palette.border, true: '#FCD34D' }}
            thumbColor={pinned ? '#D97706' : '#F8FAFC'}
          />
        </View>

        {/* Original Report Image Attachments */}
        <View style={{ gap: 8, marginTop: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
              纸质单 / 骨穿图文原单留档（{attachments.length}/{MAX_REPORT_ATTACHMENTS}）
            </Text>
            {attachments.length < MAX_REPORT_ATTACHMENTS && (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Pressable
                  onPress={() => void handleAddAttachmentOnly(false)}
                  style={[styles.addRowBtn, { backgroundColor: palette.cardAlt, borderWidth: 1, borderColor: palette.border }]}>
                  <Ionicons name="image-outline" size={14} color={palette.primary} />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primary }}>
                    选照片
                  </Text>
                </Pressable>
                {Platform.OS !== 'web' && (
                  <Pressable
                    onPress={() => void handleAddAttachmentOnly(true)}
                    style={[styles.addRowBtn, { backgroundColor: palette.cardAlt, borderWidth: 1, borderColor: palette.border }]}>
                    <Ionicons name="camera-outline" size={14} color={palette.primary} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primary }}>
                      拍原单
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
          {attachments.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10, paddingVertical: 2 }}>
              {attachments.map((uri, aIdx) => (
                <View key={`${uri}_${aIdx}`} style={{ position: 'relative' }}>
                  <Image
                    source={{ uri }}
                    contentFit="cover"
                    style={{
                      width: 76,
                      height: 96,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: palette.border,
                    }}
                  />
                  <Pressable
                    onPress={() =>
                      setAttachments((prev) => prev.filter((_, idx) => idx !== aIdx))
                    }
                    style={{
                      position: 'absolute',
                      top: -6,
                      right: -6,
                      backgroundColor: '#DC2626',
                      borderRadius: 999,
                      width: 20,
                      height: 20,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                    <Ionicons name="close" size={13} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>

      {/* Indicators Verification List */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.listHeader}>
          <Text style={[styles.cardTitle, { color: palette.text }]}>
            3. 校对{REPORT_TYPE_LABELS[reportType]}指标 ({rows.length} 项)
          </Text>
          <Pressable
            onPress={openIndicatorPicker}
            style={[styles.addRowBtn, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="add" size={16} color={palette.primaryDark} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
              添加指标
            </Text>
          </Pressable>
        </View>

        {rows.length === 0 ? (
          <View style={styles.emptyRows}>
            <Text style={{ color: palette.textMuted, fontSize: 13, textAlign: 'center' }}>
              请先从上方导入 PDF / 图片 / 文本，或点击「添加指标」手动录入。
            </Text>
            <Pressable
              onPress={() =>
                setRows(
                  toEditableRows(
                    REPORT_TEMPLATE_CODES[reportType].map((code) =>
                      createEmptyIndicatorRow(code, customIndicators)
                    ),
                    true
                  )
                )
              }
              style={[styles.quickFillBtn, { borderColor: palette.primary }]}>
              <Text style={{ color: palette.primary, fontSize: 13, fontWeight: '700' }}>
                生成常用 {REPORT_TEMPLATE_CODES[reportType].length} 项{REPORT_TYPE_LABELS[reportType]}
                空白模板
              </Text>
            </Pressable>
          </View>
        ) : (
          rows.map((row, idx) => (
            <View
              key={`${row.indicatorCode}_${idx}`}
              style={[styles.indCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
              <View style={styles.indTop}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.indName, { color: palette.text }]}>
                    {row.indicatorName}{' '}
                    <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                      ({row.indicatorCode})
                    </Text>
                  </Text>
                </View>
                {row.valueStr.trim() ? <FlagBadge flag={row.flag} compact /> : null}
                <Pressable
                  onPress={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                  style={{ padding: 4 }}>
                  <Ionicons name="close-circle-outline" size={20} color={palette.textMuted} />
                </Pressable>
              </View>

              <View style={styles.indInputsRow}>
                <View style={{ flex: 1.2 }}>
                  <Text style={[styles.miniLabel, { color: palette.textMuted }]}>实测值</Text>
                  <TextInput
                    value={row.valueStr}
                    onChangeText={(v) => {
                      updateRowField(idx, 'valueStr', v);
                      setSaveErrors((prev) => ({
                        ...prev,
                        values: undefined,
                        invalidIndices: prev.invalidIndices.filter((i) => i !== idx),
                      }));
                    }}
                    keyboardType="decimal-pad"
                    placeholder="数值"
                    placeholderTextColor={palette.textMuted}
                    style={[
                      styles.miniInput,
                      {
                        backgroundColor: palette.card,
                        color: palette.text,
                        borderColor: saveErrors.invalidIndices.includes(idx)
                          ? palette.high
                          : palette.border,
                        borderWidth: saveErrors.invalidIndices.includes(idx) ? 1.5 : 1,
                      },
                    ]}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.miniLabel, { color: palette.textMuted }]}>单位</Text>
                  <TextInput
                    value={row.unit}
                    onChangeText={(v) => updateRowField(idx, 'unit', v)}
                    style={[
                      styles.miniInput,
                      { backgroundColor: palette.card, color: palette.text, borderColor: palette.border },
                    ]}
                  />
                </View>
                <View style={{ flex: 0.9 }}>
                  <Text style={[styles.miniLabel, { color: palette.textMuted }]}>参考下限</Text>
                  <TextInput
                    value={row.refLowStr}
                    onChangeText={(v) => updateRowField(idx, 'refLowStr', v)}
                    keyboardType="decimal-pad"
                    style={[
                      styles.miniInput,
                      { backgroundColor: palette.card, color: palette.text, borderColor: palette.border },
                    ]}
                  />
                </View>
                <View style={{ flex: 0.9 }}>
                  <Text style={[styles.miniLabel, { color: palette.textMuted }]}>参考上限</Text>
                  <TextInput
                    value={row.refHighStr}
                    onChangeText={(v) => updateRowField(idx, 'refHighStr', v)}
                    keyboardType="decimal-pad"
                    style={[
                      styles.miniInput,
                      { backgroundColor: palette.card, color: palette.text, borderColor: palette.border },
                    ]}
                  />
                </View>
              </View>
            </View>
          ))
        )}
      </View>

      <FormErrorSummary
        errors={[saveErrors.reportDate, saveErrors.values].filter((v): v is string => Boolean(v))}
      />

      <Pressable onPress={handleSave} style={[styles.saveBtn, { backgroundColor: palette.primary }]}>
        <Text style={styles.saveBtnText}>
          {editId
            ? `更新${REPORT_TYPE_LABELS[reportType]}报告`
            : `保存${REPORT_TYPE_LABELS[reportType]}报告`}
        </Text>
      </Pressable>
        </>
      )}

      {/* Paste Text Modal */}
      <Modal
        visible={textModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setTextModalOpen(false)}>
        <KeyboardModalContainer onBackdropPress={() => setTextModalOpen(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.card, maxHeight: '88%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>粘贴化验单文本识别</Text>
              <Pressable onPress={() => setTextModalOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}>
              <Text style={{ fontSize: 12, color: palette.textSecondary, marginBottom: 8 }}>
                可从医院小程序、公众号或 PDF 复制检验报告文字粘贴到下方自动提取：
              </Text>
              <TextInput
                value={pastedText}
                onChangeText={setPastedText}
                multiline
                placeholder="粘贴血常规、生化、骨髓、流式MRD或基因检测报告文字..."
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.pasteBox,
                  { color: palette.text, borderColor: palette.border, backgroundColor: palette.cardAlt },
                ]}
              />
              <View style={styles.modalBtnRow}>
                <Pressable
                  onPress={() => setPastedText(SAMPLE_HOSPITAL_REPORT_TEXT)}
                  style={[styles.secondaryBtn, { borderColor: palette.primary }]}>
                  <Text style={{ color: palette.primary, fontWeight: '700', fontSize: 13 }}>
                    填入示例化验单
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => handleParseText(pastedText)}
                  style={[styles.primaryModalBtn, { backgroundColor: palette.primary }]}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}>
                    立即解析
                  </Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardModalContainer>
      </Modal>

      {/* Add Indicator Picker Modal */}
      <Modal
        visible={pickerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerOpen(false)}>
        <KeyboardModalContainer onBackdropPress={() => setPickerOpen(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.card, maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>选择或新建化验指标</Text>
              <Pressable onPress={() => setPickerOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

            <View style={{ gap: 8, marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TextInput
                  value={pickerQuery}
                  onChangeText={setPickerQuery}
                  placeholder="搜索名称或缩写（如 铁蛋白、ALT、PLT）"
                  placeholderTextColor={palette.textMuted}
                  style={[
                    styles.input,
                    { flex: 1, color: palette.text, borderColor: palette.border },
                  ]}
                />
                <Pressable
                  onPress={() => {
                    setCustomCreateOpen((p) => !p);
                    setCustomErrs({});
                  }}
                  style={[
                    styles.addRowBtn,
                    {
                      backgroundColor: customCreateOpen ? palette.primary : palette.primarySurface,
                      paddingVertical: 9,
                    },
                  ]}>
                  <Ionicons
                    name={customCreateOpen ? 'chevron-up' : 'add'}
                    size={16}
                    color={customCreateOpen ? '#FFFFFF' : palette.primaryDark}
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: customCreateOpen ? '#FFFFFF' : palette.primaryDark,
                    }}>
                    自定义
                  </Text>
                </Pressable>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6 }}>
                {reportType !== 'other' && (
                  <Pressable
                    onPress={() => setPickerCategory('current_type')}
                    style={[
                      styles.memberChip,
                      {
                        backgroundColor:
                          pickerCategory === 'current_type' ? palette.primary : palette.cardAlt,
                        borderColor:
                          pickerCategory === 'current_type' ? palette.primary : palette.border,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: pickerCategory === 'current_type' ? '#FFFFFF' : palette.textSecondary,
                      }}>
                      本分类({REPORT_TYPE_LABELS[reportType]})
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => setPickerCategory('all')}
                  style={[
                    styles.memberChip,
                    {
                      backgroundColor: pickerCategory === 'all' ? palette.primary : palette.cardAlt,
                      borderColor: pickerCategory === 'all' ? palette.primary : palette.border,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: pickerCategory === 'all' ? '#FFFFFF' : palette.textSecondary,
                    }}>
                    全部指标
                  </Text>
                </Pressable>
                {CATEGORY_ORDER.map((cat) => {
                  const active = pickerCategory === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setPickerCategory(cat)}
                      style={[
                        styles.memberChip,
                        {
                          backgroundColor: active ? palette.primary : palette.cardAlt,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: active ? '#FFFFFF' : palette.textSecondary,
                        }}>
                        {CATEGORY_LABELS[cat]}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}>
            {customCreateOpen && (
              <View
                style={[
                  styles.indCard,
                  {
                    backgroundColor: palette.cardAlt,
                    borderColor: palette.primary,
                    marginBottom: 10,
                  },
                ]}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: palette.primaryDark }}>
                  新建自定义化验指标
                </Text>
                <View style={styles.twoCol}>
                  <View style={{ flex: 1.2 }}>
                    <FormLabel label="指标名称" required />
                    <TextInput
                      value={customName}
                      onChangeText={(t) => {
                        setCustomName(t);
                        setCustomErrs((p) => ({ ...p, name: undefined }));
                      }}
                      placeholder="例如：血清叶酸"
                      placeholderTextColor={palette.textMuted}
                      style={[
                        styles.miniInput,
                        {
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderColor: customErrs.name ? palette.high : palette.border,
                        },
                      ]}
                    />
                    <FieldErrorText error={customErrs.name} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormLabel label="英文代码" required />
                    <TextInput
                      value={customCode}
                      onChangeText={(t) => {
                        setCustomCode(t.toUpperCase());
                        setCustomErrs((p) => ({ ...p, code: undefined }));
                      }}
                      autoCapitalize="characters"
                      placeholder="例如 FOLATE"
                      placeholderTextColor={palette.textMuted}
                      style={[
                        styles.miniInput,
                        {
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderColor: customErrs.code ? palette.high : palette.border,
                        },
                      ]}
                    />
                    <FieldErrorText error={customErrs.code} />
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <FormLabel label="单位" />
                    <TextInput
                      value={customUnit}
                      onChangeText={setCustomUnit}
                      placeholder="例如 ng/mL"
                      placeholderTextColor={palette.textMuted}
                      style={[
                        styles.miniInput,
                        { backgroundColor: palette.card, color: palette.text, borderColor: palette.border },
                      ]}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormLabel label="参考下限" />
                    <TextInput
                      value={customLowStr}
                      onChangeText={(t) => {
                        setCustomLowStr(t);
                        setCustomErrs((p) => ({ ...p, range: undefined }));
                      }}
                      keyboardType="decimal-pad"
                      placeholder="可选"
                      placeholderTextColor={palette.textMuted}
                      style={[
                        styles.miniInput,
                        { backgroundColor: palette.card, color: palette.text, borderColor: palette.border },
                      ]}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormLabel label="参考上限" />
                    <TextInput
                      value={customHighStr}
                      onChangeText={(t) => {
                        setCustomHighStr(t);
                        setCustomErrs((p) => ({ ...p, range: undefined }));
                      }}
                      keyboardType="decimal-pad"
                      placeholder="可选"
                      placeholderTextColor={palette.textMuted}
                      style={[
                        styles.miniInput,
                        { backgroundColor: palette.card, color: palette.text, borderColor: palette.border },
                      ]}
                    />
                  </View>
                </View>
                <FieldErrorText error={customErrs.range} />
                <FormErrorSummary
                  errors={[customErrs.name, customErrs.code, customErrs.range].filter(
                    (x): x is string => Boolean(x)
                  )}
                />
                <Pressable
                  onPress={() => void handleCreateCustomIndicator()}
                  style={[styles.primaryModalBtn, { backgroundColor: palette.primary, flex: 0 }]}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>
                    保存自定义指标并添加到当前报告
                  </Text>
                </Pressable>
              </View>
            )}

              {filteredIndicators.length === 0 ? (
                <Text style={{ color: palette.textMuted, padding: 16, textAlign: 'center' }}>
                  没有匹配的指标，可点击右上角「自定义」新建指标
                </Text>
              ) : (
                filteredIndicators.map((ind) => (
                  <Pressable
                    key={ind.code}
                    onPress={() => handleAddIndicator(ind.code)}
                    style={[styles.pickerRow, { borderBottomColor: palette.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>
                        {ind.nameCn} ({ind.code})
                      </Text>
                      <Text style={{ fontSize: 12, color: palette.textMuted }}>
                        {CATEGORY_LABELS[ind.category]} · 参考区间：
                        {ind.refLow} ~ {ind.refHigh} {ind.unit}
                      </Text>
                    </View>
                    <Ionicons name="add-circle-outline" size={22} color={palette.primary} />
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        </KeyboardModalContainer>
      </Modal>

      {/* Duplicate Report Guard Modal */}
      <Modal
        visible={duplicatePrompt !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setDuplicatePrompt(null)}>
        <View style={[styles.modalOverlay, { justifyContent: 'center', padding: 20 }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setDuplicatePrompt(null)}
          />
          {duplicatePrompt ? (
            <View
              style={[
                styles.modalCard,
                {
                  backgroundColor: palette.card,
                  borderRadius: 20,
                  gap: 12,
                },
              ]}>
              <View style={styles.modalHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <Ionicons name="copy-outline" size={20} color="#D97706" />
                  <Text style={[styles.modalTitle, { color: palette.text }]}>发现疑似重复报告</Text>
                </View>
                <Pressable onPress={() => setDuplicatePrompt(null)} hitSlop={8}>
                  <Ionicons name="close" size={22} color={palette.textSecondary} />
                </Pressable>
              </View>

              <View
                style={[
                  styles.dupSummaryCard,
                  { backgroundColor: palette.cardAlt, borderColor: palette.border },
                ]}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                  已有记录：{duplicatePrompt.match.existing.reportDate} ·{' '}
                  {duplicatePrompt.match.existing.hospitalName || '医院门诊检验科'}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textSecondary, lineHeight: 18 }}>
                  分类：【
                  {REPORT_TYPE_LABELS[
                    normalizeReportType(duplicatePrompt.match.existing.reportType)
                  ]}
                  】 · 共 {duplicatePrompt.match.existing.values.length} 项指标（与本次重合{' '}
                  {duplicatePrompt.match.overlapCount} 项，其中{' '}
                  {duplicatePrompt.match.sameValueCount} 项数值完全一致）
                </Text>
                {duplicatePrompt.match.existing.sourceFileName ? (
                  <Text style={{ fontSize: 11, color: palette.textMuted }}>
                    原导入来源：{duplicatePrompt.match.existing.sourceFileName}
                  </Text>
                ) : null}
              </View>

              <Text style={{ fontSize: 12, color: palette.textSecondary, lineHeight: 18 }}>
                保存两份完全相同的报告会导致趋势折线图同日重复及统计异常，请选择处理方式：
              </Text>

              <View style={{ gap: 8 }}>
                <Pressable
                  onPress={() => {
                    const { match, validValues } = duplicatePrompt;
                    setDuplicatePrompt(null);
                    void commitReportSave(validValues, match.existing);
                  }}
                  style={[styles.conflictActionBtn, { backgroundColor: palette.primary }]}>
                  <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
                    覆盖更新原报告（推荐，不重复记录）
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    const { validValues } = duplicatePrompt;
                    setDuplicatePrompt(null);
                    void commitReportSave(validValues);
                  }}
                  style={[
                    styles.conflictActionBtn,
                    {
                      backgroundColor: palette.cardAlt,
                      borderWidth: 1,
                      borderColor: palette.border,
                    },
                  ]}>
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: '700' }}>
                    仍保留两份，继续新增报告
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    setDuplicatePrompt(null);
                    router.back();
                  }}
                  style={[
                    styles.conflictActionBtn,
                    {
                      backgroundColor: '#FEF2F2',
                      borderWidth: 1,
                      borderColor: '#FECACA',
                    },
                  ]}>
                  <Text style={{ color: '#B91C1C', fontSize: 13, fontWeight: '700' }}>
                    放弃本次导入，直接返回
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setDuplicatePrompt(null)}
                  style={[styles.conflictActionBtn, { paddingVertical: 8 }]}>
                  <Text style={{ color: palette.textMuted, fontSize: 12, fontWeight: '700' }}>
                    继续留在本页修改日期或指标
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Category Switch Conflict Resolution Modal */}
      <Modal
        visible={typeConflictPrompt !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setTypeConflictPrompt(null)}>
        <View style={[styles.modalOverlay, { justifyContent: 'center', padding: 20 }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setTypeConflictPrompt(null)}
          />
          {typeConflictPrompt ? (
            <View
              style={[
                styles.modalCard,
                {
                  backgroundColor: palette.card,
                  borderRadius: 20,
                  gap: 12,
                },
              ]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="help-circle" size={24} color="#D97706" />
                <Text style={[styles.modalTitle, { color: palette.text, flex: 1 }]}>
                  切换为「{REPORT_TYPE_LABELS[typeConflictPrompt.targetType]}」？
                </Text>
              </View>

              {typeConflictPrompt.matchingRows.length > 0 ? (
                <Text style={{ fontSize: 13, color: palette.textSecondary, lineHeight: 20 }}>
                  当前已录入的指标属于混合检验项目：其中{' '}
                  <Text style={{ fontWeight: '800', color: palette.primary }}>
                    {typeConflictPrompt.matchingRows.length} 项
                  </Text>{' '}
                  属于【{REPORT_TYPE_LABELS[typeConflictPrompt.targetType]}】，另有{' '}
                  {rows.length - typeConflictPrompt.matchingRows.length} 项属于其他分类。请选择处理方式：
                </Text>
              ) : (
                <Text style={{ fontSize: 13, color: palette.textSecondary, lineHeight: 20 }}>
                  当前已识别/填写的{' '}
                  <Text style={{ fontWeight: '800', color: palette.text }}>
                    {typeConflictPrompt.filledCount} 项
                  </Text>{' '}
                  指标均为【{REPORT_TYPE_LABELS[typeConflictPrompt.dominantCurrentType]}】项目，不包含【
                  {REPORT_TYPE_LABELS[typeConflictPrompt.targetType]}】指标。切换分类后希望如何处理？
                </Text>
              )}

              <View style={{ gap: 8, marginTop: 2 }}>
                {typeConflictPrompt.matchingRows.length > 0 && (
                  <Pressable
                    onPress={() => {
                      const next = typeConflictPrompt.targetType;
                      const kept = typeConflictPrompt.matchingRows;
                      setReportType(next);
                      setAutoDetectedType(null);
                      if (!editId && isMajorHematologyReportType(next)) setPinned(true);
                      setRows(kept);
                      setSaveErrors({ invalidIndices: [] });
                      setStatusMessage(
                        `已筛选保留 ${kept.length} 项【${REPORT_TYPE_LABELS[next]}】指标，剔除了非本类项目。`
                      );
                      setTypeConflictPrompt(null);
                    }}
                    style={[styles.conflictActionBtn, { backgroundColor: palette.primary }]}>
                    <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
                      仅保留这 {typeConflictPrompt.matchingRows.length} 项【
                      {REPORT_TYPE_LABELS[typeConflictPrompt.targetType]}】指标
                    </Text>
                  </Pressable>
                )}

                <Pressable
                  onPress={() => {
                    const next = typeConflictPrompt.targetType;
                    setReportType(next);
                    setAutoDetectedType(null);
                    if (!editId && isMajorHematologyReportType(next)) setPinned(true);
                    setSourceType('manual');
                    setSourceFileName(null);
                    setExtractedPreview('');
                    setRows(buildTemplateRowsForType(next));
                    setSaveErrors({ invalidIndices: [] });
                    setStatusMessage(
                      `已清空原【${REPORT_TYPE_LABELS[typeConflictPrompt.dominantCurrentType]}】数据，并载入【${REPORT_TYPE_LABELS[next]}】常用指标模板。`
                    );
                    setTypeConflictPrompt(null);
                  }}
                  style={[
                    styles.conflictActionBtn,
                    {
                      backgroundColor:
                        typeConflictPrompt.matchingRows.length > 0
                          ? palette.primarySurface
                          : palette.primary,
                    },
                  ]}>
                  <Text
                    style={{
                      color:
                        typeConflictPrompt.matchingRows.length > 0
                          ? palette.primaryDark
                          : '#FFFFFF',
                      fontSize: 13,
                      fontWeight: '800',
                    }}>
                    切换并载入【{REPORT_TYPE_LABELS[typeConflictPrompt.targetType]}】空白指标模板
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    const next = typeConflictPrompt.targetType;
                    setReportType(next);
                    setAutoDetectedType(null);
                    if (!editId && isMajorHematologyReportType(next)) setPinned(true);
                    setSourceFileName(null);
                    setExtractedPreview('');
                    setRows([]);
                    setSaveErrors({ invalidIndices: [] });
                    setStatusMessage(
                      `已切换为【${REPORT_TYPE_LABELS[next]}】并清空旧指标，请从上方重新选择 PDF / 拍照 / 粘贴文本导入。`
                    );
                    setTypeConflictPrompt(null);
                  }}
                  style={[
                    styles.conflictActionBtn,
                    {
                      backgroundColor: palette.cardAlt,
                      borderWidth: 1,
                      borderColor: palette.border,
                    },
                  ]}>
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: '700' }}>
                    清空列表，重新导入【{REPORT_TYPE_LABELS[typeConflictPrompt.targetType]}】报告
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    setReportType('other');
                    setAutoDetectedType(null);
                    setStatusMessage(
                      `已归为【综合/其他】混合报告，保留现有 ${rows.length} 项指标，可继续点击「+ 添加指标」补录其他分类项目。`
                    );
                    setTypeConflictPrompt(null);
                  }}
                  style={[
                    styles.conflictActionBtn,
                    {
                      backgroundColor: palette.cardAlt,
                      borderWidth: 1,
                      borderColor: palette.border,
                    },
                  ]}>
                  <Text style={{ color: palette.textSecondary, fontSize: 12, fontWeight: '700' }}>
                    同单合查：保留现有指标并归为「综合/其他」
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setTypeConflictPrompt(null)}
                  style={[styles.conflictActionBtn, { paddingVertical: 9 }]}>
                  <Text style={{ color: palette.textMuted, fontSize: 13, fontWeight: '700' }}>
                    取消（保持【{REPORT_TYPE_LABELS[reportType]}】不变）
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 38 },
  card: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  btnGrid: { gap: 8 },
  btnRow: { flexDirection: 'row', gap: 8 },
  sourceBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  sourceBtnText: { fontSize: 13, fontWeight: '700' },
  parsingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  progressCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  progressPctBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  progressPctText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  progressStageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  progressStageChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  progressMessage: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
  },
  progressHint: {
    fontSize: 11,
    lineHeight: 16,
  },
  statusBox: { padding: 10, borderRadius: 10 },
  statusText: { fontSize: 12, lineHeight: 18 },
  aiRetryBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 9,
    borderWidth: 1,
  },
  dupWarningBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 5,
  },
  dupSummaryCard: {
    padding: 11,
    borderRadius: 11,
    borderWidth: 1,
    gap: 3,
  },
  rawPreview: {
    marginTop: 6,
    padding: 10,
    borderRadius: 10,
    fontSize: 11,
    lineHeight: 16,
  },
  twoCol: { flexDirection: 'row', gap: 10 },
  fieldLabel: { fontSize: 12, fontWeight: '700', marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  listHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  addRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  emptyRows: { alignItems: 'center', paddingVertical: 16, gap: 12 },
  quickFillBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  indCard: { borderRadius: 12, borderWidth: 1, padding: 10, gap: 8 },
  indTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  indName: { fontSize: 14, fontWeight: '700' },
  indInputsRow: { flexDirection: 'row', gap: 6 },
  miniLabel: { fontSize: 10, marginBottom: 3 },
  miniInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 13,
  },
  saveBtn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  saveBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  pasteBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    minHeight: 160,
    maxHeight: 240,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  modalBtnRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryModalBtn: {
    flex: 1.3,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  memberChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  conflictActionBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  engineModePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
});
