import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';
import { DatePickerField } from '@/components/DateTimePickerField';
import { FlagBadge } from '@/components/FlagBadge';
import { FormLabel } from '@/components/FormFeedback';
import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';
import {
  CBC_INDICATORS,
  REPORT_TYPE_BADGE_COLORS,
  REPORT_TYPE_LABELS,
  REPORT_TYPE_ORDER,
  TREATMENT_STAGE_PRESETS,
  computeFlag,
  customIndicatorToDefinition,
  formatIndicatorValue,
  isMajorHematologyReportType,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  addDaysToDateStr,
  completeRecheckPlanCycle,
  getRecheckPlans,
  normalizeProfileId,
  parseValidDateUtc,
  saveRecheckPlans,
  saveReportWithValues,
} from '@/db/database';
import { cancelRecheckReminder, scheduleRecheckReminder } from '@/services/notifications';
import {
  type BatchAiStrategy,
  type BatchDuplicateAction,
  type BatchParseProgress,
  type BatchReportItem,
  recomputeBatchDuplicates,
} from '@/services/pdfBatchParser';
import { createEmptyIndicatorRow } from '@/services/pdfParser';
import type {
  CustomIndicatorDef,
  MemberProfile,
  RecheckPlan,
  ReportType,
  ReportValueInput,
  ReportWithValues,
} from '@/types/domain';

type BatchFilterTab = 'all' | 'ready' | 'duplicate' | 'attention';

const PARSE_METHOD_LABELS: Record<BatchReportItem['parseMethod'], string> = {
  local_text: '本地解析',
  ai_text: 'AI文本',
  ai_vision: 'AI识图',
  local_ocr: '本地OCR',
};

interface EditableModalRow extends ReportValueInput {
  valueStr: string;
}

interface BatchPdfImportViewProps {
  items: BatchReportItem[];
  onChangeItems: React.Dispatch<React.SetStateAction<BatchReportItem[]>>;
  parsing: boolean;
  progress: BatchParseProgress | null;
  onStopParsing: () => void;
  onRetryFailedItems: () => void;
  strategy: BatchAiStrategy;
  onChangeStrategy: (next: BatchAiStrategy) => void;
  onRerunAllWithStrategy: (next: BatchAiStrategy) => void;
  aiEnabled: boolean;
  aiReadyToUse: boolean;
  profiles: MemberProfile[];
  selectedProfileId: string;
  onChangeProfileId: (profileId: string) => void;
  existingDbReports: ReportWithValues[];
  customIndicators: CustomIndicatorDef[];
  onPickMorePdfs: () => void;
  onExitToSingle: () => void;
  onTransferItemToSingleEditor: (item: BatchReportItem) => void;
  onOpenSettings: () => void;
  onRefreshDbReports: () => Promise<ReportWithValues[]>;
  onNavigateToReports: () => void;
}

export function BatchPdfImportView({
  items,
  onChangeItems,
  parsing,
  progress,
  onStopParsing,
  onRetryFailedItems,
  strategy,
  onChangeStrategy,
  onRerunAllWithStrategy,
  aiEnabled,
  aiReadyToUse,
  profiles,
  selectedProfileId,
  onChangeProfileId,
  existingDbReports,
  customIndicators,
  onPickMorePdfs,
  onExitToSingle,
  onTransferItemToSingleEditor,
  onOpenSettings,
  onRefreshDbReports,
  onNavigateToReports,
}: BatchPdfImportViewProps) {
  const palette = useAppPalette();
  const [filterTab, setFilterTab] = useState<BatchFilterTab>('all');
  const [batchStage, setBatchStage] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  // Item quick-edit modal state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [modalDate, setModalDate] = useState('');
  const [modalHospital, setModalHospital] = useState('');
  const [modalType, setModalType] = useState<ReportType>('blood_routine');
  const [modalNote, setModalNote] = useState('');
  const [modalPinned, setModalPinned] = useState(false);
  const [modalRows, setModalRows] = useState<EditableModalRow[]>([]);
  const [modalShowRawText, setModalShowRawText] = useState(false);
  const [modalPickerOpen, setModalPickerOpen] = useState(false);
  const [modalPickerQuery, setModalPickerQuery] = useState('');

  const editingItem = useMemo(
    () => items.find((it) => it.id === editingItemId) ?? null,
    [items, editingItemId]
  );

  const counts = useMemo(() => {
    let ready = 0;
    let duplicate = 0;
    let attention = 0;
    let saved = 0;
    let checked = 0;

    for (const it of items) {
      if (it.status === 'saved') {
        saved++;
        continue;
      }
      if (it.duplicateMatch) duplicate++;
      const isAttention =
        it.status === 'failed' ||
        it.status === 'parsing' ||
        it.status === 'queued_slow' ||
        it.values.length === 0 ||
        !it.dateDetected;
      if (isAttention) attention++;
      if (it.status === 'ready' && it.values.length > 0 && !it.duplicateMatch) ready++;
      if (it.selected && it.values.length > 0 && it.duplicateAction !== 'skip') checked++;
    }
    return { ready, duplicate, attention, saved, checked };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (filterTab === 'ready') {
        return it.status === 'ready' && it.values.length > 0;
      }
      if (filterTab === 'duplicate') {
        return Boolean(it.duplicateMatch) && it.status !== 'saved';
      }
      if (filterTab === 'attention') {
        return (
          it.status !== 'saved' &&
          (it.status === 'failed' ||
            it.status === 'parsing' ||
            it.status === 'queued_slow' ||
            it.values.length === 0 ||
            !it.dateDetected)
        );
      }
      return true;
    });
  }, [items, filterTab]);

  const failedItemsCount = useMemo(
    () =>
      items.filter(
        (it) => it.status === 'failed' || (it.status === 'ready' && it.values.length === 0)
      ).length,
    [items]
  );

  const updateItemsAndDuplicates = (updater: (prev: BatchReportItem[]) => BatchReportItem[]) => {
    onChangeItems((prev) =>
      recomputeBatchDuplicates(updater(prev), existingDbReports, selectedProfileId)
    );
  };

  const toggleItemSelected = (item: BatchReportItem) => {
    if (item.status === 'saved' || item.status === 'parsing' || item.values.length === 0) return;
    updateItemsAndDuplicates((prev) =>
      prev.map((it) => {
        if (it.id !== item.id) return it;
        const nextSel = !it.selected;
        let nextAction = it.duplicateAction;
        if (nextSel && it.duplicateMatch && it.duplicateAction === 'skip') {
          nextAction = it.duplicateMatch.kind === 'db' ? 'overwrite' : 'keep_both';
        } else if (!nextSel && it.duplicateMatch) {
          nextAction = 'skip';
        }
        return { ...it, selected: nextSel, duplicateAction: nextAction };
      })
    );
  };

  const setItemDuplicateAction = (itemId: string, action: BatchDuplicateAction) => {
    updateItemsAndDuplicates((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        return {
          ...it,
          duplicateAction: action,
          selected: action !== 'skip' && it.values.length > 0,
        };
      })
    );
  };

  const selectAllValid = () => {
    updateItemsAndDuplicates((prev) =>
      prev.map((it) => {
        if (it.status !== 'ready' || it.values.length === 0) return it;
        if (it.duplicateMatch) return it;
        return { ...it, selected: true };
      })
    );
  };

  const deselectAll = () => {
    updateItemsAndDuplicates((prev) =>
      prev.map((it) => (it.status === 'saved' ? it : { ...it, selected: false }))
    );
  };

  const openEditModal = (item: BatchReportItem) => {
    setEditingItemId(item.id);
    setModalDate(item.reportDate);
    setModalHospital(item.hospitalName);
    setModalType(item.reportType);
    setModalNote(item.patientNote);
    setModalPinned(item.pinned);
    setModalRows(
      item.values.map((v) => ({
        ...v,
        valueStr: String(v.value),
      }))
    );
    setModalShowRawText(false);
    setModalPickerOpen(false);
    setModalPickerQuery('');
  };

  const allIndicatorDefs = useMemo(
    () => [...CBC_INDICATORS, ...customIndicators.map(customIndicatorToDefinition)],
    [customIndicators]
  );

  const modalPickerMatches = useMemo(() => {
    const used = new Set(modalRows.map((r) => r.indicatorCode));
    const q = modalPickerQuery.trim().toLowerCase();
    return allIndicatorDefs
      .filter((d) => {
        if (used.has(d.code)) return false;
        if (!q) return true;
        return (
          d.nameCn.toLowerCase().includes(q) ||
          d.code.toLowerCase().includes(q) ||
          d.aliases.some((a) => a.toLowerCase().includes(q))
        );
      })
      .slice(0, 30);
  }, [allIndicatorDefs, modalRows, modalPickerQuery]);

  const handleSaveItemModal = () => {
    if (!editingItem) return;
    if (parseValidDateUtc(modalDate) === null) {
      Alert.alert('日期无效', '请选择有效的 YYYY-MM-DD 检查日期');
      return;
    }

    const validRows: ReportValueInput[] = [];
    for (const row of modalRows) {
      const trimmed = row.valueStr.trim();
      if (!trimmed) continue;
      const num = Number.parseFloat(trimmed);
      if (Number.isNaN(num)) {
        Alert.alert('数值无效', `「${row.indicatorName}」的实测值格式不正确`);
        return;
      }
      validRows.push({
        indicatorCode: row.indicatorCode,
        indicatorName: row.indicatorName,
        value: num,
        unit: row.unit.trim(),
        refLow: row.refLow,
        refHigh: row.refHigh,
        flag: computeFlag(num, row.refLow, row.refHigh),
      });
    }

    updateItemsAndDuplicates((prev) =>
      prev.map((it) => {
        if (it.id !== editingItem.id) return it;
        return {
          ...it,
          status: validRows.length > 0 ? 'ready' : 'failed',
          selected: validRows.length > 0 ? (it.duplicateMatch ? it.selected : true) : false,
          reportDate: modalDate.trim(),
          dateDetected: true,
          hospitalName: modalHospital.trim(),
          reportType: modalType,
          patientNote: modalNote.trim(),
          pinned: modalPinned,
          values: validRows,
          warning: validRows.length > 0 ? undefined : '需至少包含 1 项有效指标数值方可保存',
        };
      })
    );
    setEditingItemId(null);
  };

  const handleBatchSave = async () => {
    const toSave = items.filter(
      (it) =>
        it.selected &&
        it.status !== 'saved' &&
        it.values.length > 0 &&
        it.duplicateAction !== 'skip'
    );
    if (toSave.length === 0) {
      Alert.alert('提示', '请至少勾选 1 份含有效指标的报告');
      return;
    }

    setSaving(true);
    setSaveBanner(null);
    let savedCount = 0;
    let overwrittenCount = 0;
    const savedIds = new Set<string>();
    const latestDateByType = new Map<ReportType, string>();

    try {
      for (const item of toSave) {
        const isOverwrite =
          item.duplicateAction === 'overwrite' && item.duplicateMatch?.kind === 'db';
        const existing = isOverwrite ? item.duplicateMatch?.existing : undefined;

        const savedReport = await saveReportWithValues(
          {
            id: existing?.id,
            profileId: selectedProfileId,
            reportType: item.reportType,
            createdAt: existing?.createdAt,
            reportDate: item.reportDate.trim(),
            hospitalName: item.hospitalName.trim() || '医院门诊检验科',
            patientNote:
              item.patientNote.trim() || !existing ? item.patientNote.trim() : existing.patientNote,
            sourceType: 'pdf',
            sourceFileName: `${item.sourceFileName} (${item.pageRangeLabel})`,
            pinned: existing ? Boolean(item.pinned || existing.pinned) : item.pinned,
            treatmentStage: batchStage.trim() || existing?.treatmentStage || '',
            // Batch mode stores structured indicators only (no heavy image attachments)
            attachments: existing?.attachments ?? [],
          },
          item.values
        );

        savedIds.add(item.id);
        savedCount++;
        if (isOverwrite) overwrittenCount++;

        const prevBestDate = latestDateByType.get(savedReport.reportType ?? item.reportType);
        if (!prevBestDate || savedReport.reportDate > prevBestDate) {
          latestDateByType.set(savedReport.reportType ?? item.reportType, savedReport.reportDate);
        }
      }

      const refreshedDb = await onRefreshDbReports();

      // Check once per recurring recheck category using the latest saved report date
      const allPlans = await getRecheckPlans();
      const plansToPostpone: { plan: RecheckPlan; latestDate: string; nextDate: string }[] = [];
      for (const plan of allPlans) {
        if (
          normalizeProfileId(plan.profileId) !== normalizeProfileId(selectedProfileId) ||
          !plan.enabled ||
          plan.mode !== 'recurring' ||
          plan.intervalDays === null
        ) {
          continue;
        }
        const latestForCat = latestDateByType.get(plan.category as ReportType);
        if (!latestForCat) continue;
        if (plan.lastCompletedDateStr && latestForCat <= plan.lastCompletedDateStr) continue;
        const suggested = addDaysToDateStr(latestForCat, plan.intervalDays);
        if (suggested && suggested !== plan.nextDateStr) {
          plansToPostpone.push({ plan, latestDate: latestForCat, nextDate: suggested });
        }
      }

      const applyBatchPostpone = async () => {
        let nextPlans = [...allPlans];
        for (const entry of plansToPostpone) {
          await cancelRecheckReminder(entry.plan.notificationId);
          const updatedPlan = completeRecheckPlanCycle(entry.plan, entry.latestDate);
          const notificationId = updatedPlan.nextDateStr
            ? await scheduleRecheckReminder({
                title: updatedPlan.title,
                dateStr: updatedPlan.nextDateStr,
                timeStr: updatedPlan.remindTime,
                advanceDays: updatedPlan.advanceDays,
                note: updatedPlan.note,
              })
            : null;
          nextPlans = nextPlans.map((p) =>
            p.id === entry.plan.id ? { ...updatedPlan, notificationId } : p
          );
        }
        await saveRecheckPlans(nextPlans);
      };

      if (plansToPostpone.length > 0) {
        const desc = plansToPostpone
          .map((e) => `「${e.plan.title}」→ ${e.nextDate}`)
          .join('、');
        if (Platform.OS === 'web') {
          if (
            typeof window !== 'undefined' &&
            typeof window.confirm === 'function' &&
            window.confirm(`本次批量导入了更新日期的报告，是否顺延以下复查计划？\n${desc}`)
          ) {
            await applyBatchPostpone();
          }
        } else {
          await new Promise<void>((resolve) => {
            Alert.alert(
              '顺延复查计划',
              `检测到比现有计划更晚的报告日期，是否顺延以下复查计划？\n${desc}`,
              [
                { text: '保持原计划', style: 'cancel', onPress: () => resolve() },
                {
                  text: '统一顺延',
                  onPress: () => {
                    void applyBatchPostpone().finally(() => resolve());
                  },
                },
              ]
            );
          });
        }
      }

      const nextItems = recomputeBatchDuplicates(
        items.map((it) =>
          savedIds.has(it.id) ? { ...it, status: 'saved', selected: false } : it
        ),
        refreshedDb,
        selectedProfileId
      );
      onChangeItems(nextItems);

      const remainingUnresolved = nextItems.filter(
        (it) => it.status !== 'saved' && (it.status === 'failed' || it.values.length === 0)
      ).length;

      const summaryMsg = `成功保存 ${savedCount} 份报告${overwrittenCount > 0 ? `（含覆盖更新 ${overwrittenCount} 份）` : ''}。`;
      if (remainingUnresolved === 0) {
        if (Platform.OS === 'web') {
          onNavigateToReports();
        } else {
          Alert.alert('批量导入完成', summaryMsg, [
            { text: '查看报告列表', onPress: onNavigateToReports },
          ]);
        }
        return;
      }

      setFilterTab('attention');
      setSaveBanner(
        `${summaryMsg}列表中仍有 ${remainingUnresolved} 份未识别项，可继续开启 AI 重跑或手动补录后保存，也可直接前往报告页。`
      );
    } finally {
      setSaving(false);
    }
  };

  const progressPct =
    progress && progress.totalCount > 0
      ? Math.min(100, Math.round((progress.completedCount / progress.totalCount) * 100))
      : 0;

  return (
    <View style={{ gap: 12 }}>
      {/* Batch Top Header & Controls */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>
              批量 PDF 识别队列（共 {items.length} 份）
            </Text>
            <Text style={{ fontSize: 11, color: palette.textSecondary, marginTop: 2 }}>
              仅保存结构化指标数据，不留存原图附件，轻量化不占空间
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Pressable
              disabled={parsing || saving}
              onPress={onPickMorePdfs}
              style={[
                styles.miniActionBtn,
                {
                  backgroundColor: palette.primarySurface,
                  borderColor: palette.primary,
                  opacity: parsing || saving ? 0.5 : 1,
                },
              ]}>
              <Ionicons name="folder-open-outline" size={13} color={palette.primaryDark} />
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primaryDark }}>
                重选 PDF
              </Text>
            </Pressable>
            <Pressable
              disabled={parsing || saving}
              onPress={onExitToSingle}
              style={[
                styles.miniActionBtn,
                {
                  backgroundColor: palette.cardAlt,
                  borderColor: palette.border,
                  opacity: parsing || saving ? 0.5 : 1,
                },
              ]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textSecondary }}>
                单份模式
              </Text>
            </Pressable>
          </View>
        </View>

        {parsing && progress && (
          <View
            style={[
              styles.progressBox,
              { backgroundColor: palette.primarySurface, borderColor: `${palette.primary}55` },
            ]}>
            <View style={styles.headerRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                <ActivityIndicator size="small" color={palette.primary} />
                <Text style={{ fontSize: 12, fontWeight: '800', color: palette.primaryDark, flex: 1 }} numberOfLines={2}>
                  {progress.message}
                </Text>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '800', color: palette.primaryDark }}>
                {progressPct}%
              </Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: palette.border }]}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${Math.max(4, progressPct)}%`, backgroundColor: palette.primary },
                ]}
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 11, color: palette.textSecondary }}>
                停止识别会保留已完成的结果
              </Text>
              <Pressable
                onPress={onStopParsing}
                style={[styles.stopBtn, { backgroundColor: palette.highSoft, borderColor: palette.high }]}>
                <Ionicons name="stop-circle-outline" size={14} color={palette.high} />
                <Text style={{ fontSize: 11, fontWeight: '800', color: palette.high }}>停止识别</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* AI Strategy Switch */}
        {(aiEnabled || aiReadyToUse) && (
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textSecondary }}>
              批量识别策略：
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {(
                [
                  { key: 'local_first', label: '本地优先 · 未识别调AI（快）' },
                  { key: 'always_ai', label: '全部走 AI 识别' },
                ] as const
              ).map((opt) => {
                const active = strategy === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    disabled={parsing}
                    onPress={() => onChangeStrategy(opt.key)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? palette.infoSoft : palette.cardAlt,
                        borderColor: active ? palette.info : palette.border,
                        opacity: parsing ? 0.6 : 1,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: active ? palette.info : palette.textSecondary,
                      }}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}

              {!parsing && items.some((it) => it.status !== 'saved') && (
                <Pressable
                  onPress={() => onRerunAllWithStrategy(strategy)}
                  style={[
                    styles.chip,
                    { backgroundColor: palette.primarySurface, borderColor: palette.primary },
                  ]}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: palette.primaryDark }}>
                    按当前策略重跑
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        )}

        {saveBanner && (
          <View
            style={[
              styles.bannerBox,
              { backgroundColor: palette.normalSoft, borderColor: palette.normal },
            ]}>
            <Ionicons name="checkmark-circle" size={17} color={palette.normal} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text, flex: 1, lineHeight: 17 }}>
              {saveBanner}
            </Text>
          </View>
        )}

        {failedItemsCount > 0 && !parsing && (
          <View
            style={[
              styles.bannerBox,
              { backgroundColor: '#FFFBEB', borderColor: '#F59E0B', flexDirection: 'column', alignItems: 'stretch' },
            ]}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7 }}>
              <Ionicons name="alert-circle" size={17} color="#D97706" style={{ marginTop: 1 }} />
              <Text style={{ fontSize: 12, color: '#92400E', flex: 1, lineHeight: 17 }}>
                有 <Text style={{ fontWeight: '800' }}>{failedItemsCount} 份</Text>
                未能自动识别出指标（可能为模糊扫描件、空白封面页或骨髓/MRD非标单），已自动取消勾选，不影响其余报告一键保存。
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {aiReadyToUse ? (
                <Pressable
                  onPress={onRetryFailedItems}
                  style={[styles.retryPillBtn, { backgroundColor: palette.info }]}>
                  <Ionicons name="sparkles" size={13} color="#FFFFFF" />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                    用 AI 重跑这 {failedItemsCount} 份未识别项
                  </Text>
                </Pressable>
              ) : (
                <>
                  <Pressable
                    onPress={onOpenSettings}
                    style={[styles.retryPillBtn, { backgroundColor: palette.primary }]}>
                    <Ionicons name="settings-outline" size={13} color="#FFFFFF" />
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                      前往「设置」开启 AI 后重跑
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={onRetryFailedItems}
                    style={[
                      styles.retryPillBtn,
                      { backgroundColor: palette.card, borderWidth: 1, borderColor: '#F59E0B' },
                    ]}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309' }}>
                      本地再试一次
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Shared Member & Treatment Stage */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Text style={[styles.cardTitle, { color: palette.text }]}>批量归属设置</Text>
        {profiles.length > 0 && (
          <View style={{ gap: 6 }}>
            <FormLabel label="归属成员档案（统一应用到本次保存的报告）" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}>
              {profiles.map((prof) => {
                const selected = prof.id === selectedProfileId;
                return (
                  <Pressable
                    key={prof.id}
                    onPress={() => onChangeProfileId(prof.id)}
                    style={[
                      styles.chip,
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

        <View style={{ gap: 6 }}>
          <FormLabel label="统一治疗阶段（选填）" />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}>
            {TREATMENT_STAGE_PRESETS.map((stg) => {
              const selected = batchStage === stg;
              return (
                <Pressable
                  key={stg}
                  onPress={() => setBatchStage(selected ? '' : stg)}
                  style={[
                    styles.chip,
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
                    {stg}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <TextInput
            value={batchStage}
            onChangeText={setBatchStage}
            placeholder="选填，例如：巩固第2疗程、移植后+3个月"
            placeholderTextColor={palette.textMuted}
            style={[styles.input, { color: palette.text, borderColor: palette.border }]}
          />
        </View>
      </View>

      {/* Filter Tabs + Bulk Selection */}
      <View style={{ gap: 8 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6 }}>
          {(
            [
              { key: 'all', label: `全部 (${items.length})` },
              { key: 'ready', label: `可保存 (${counts.ready})` },
              { key: 'duplicate', label: `疑似重复 (${counts.duplicate})` },
              { key: 'attention', label: `需核对 (${counts.attention})` },
            ] as const
          ).map((tab) => {
            const active = filterTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setFilterTab(tab.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.primary : palette.card,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: active ? '#FFFFFF' : palette.textSecondary,
                  }}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
            已勾选 {counts.checked} 份
            {counts.saved > 0 ? ` · 已入库 ${counts.saved} 份` : ''}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={selectAllValid}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primary }}>
                全选有效项
              </Text>
            </Pressable>
            <Pressable onPress={deselectAll}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textMuted }}>
                取消全选
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Report List */}
      <View style={{ gap: 10 }}>
        {filteredItems.length === 0 ? (
          <View
            style={[
              styles.card,
              { backgroundColor: palette.card, borderColor: palette.border, alignItems: 'center', padding: 24 },
            ]}>
            <Text style={{ fontSize: 13, color: palette.textMuted }}>当前筛选条件下暂无报告</Text>
          </View>
        ) : (
          filteredItems.map((item) => {
            const typeColors = REPORT_TYPE_BADGE_COLORS[item.reportType];
            const isParsingItem = item.status === 'parsing' || item.status === 'queued_slow';
            const isSaved = item.status === 'saved';
            const canToggle = !isSaved && !isParsingItem && item.values.length > 0;

            return (
              <View
                key={item.id}
                style={[
                  styles.itemCard,
                  {
                    backgroundColor: palette.card,
                    borderColor: isSaved
                      ? palette.normal
                      : item.duplicateMatch
                        ? '#F59E0B'
                        : item.status === 'failed'
                          ? palette.high
                          : item.selected
                            ? palette.primary
                            : palette.border,
                    opacity: isSaved ? 0.78 : 1,
                  },
                ]}>
                <View style={styles.itemTopRow}>
                  <Pressable
                    disabled={!canToggle}
                    onPress={() => toggleItemSelected(item)}
                    hitSlop={6}
                    style={{ paddingTop: 1 }}>
                    <Ionicons
                      name={
                        isSaved
                          ? 'checkmark-done-circle'
                          : item.selected
                            ? 'checkbox'
                            : 'square-outline'
                      }
                      size={22}
                      color={
                        isSaved
                          ? palette.normal
                          : item.selected
                            ? palette.primary
                            : canToggle
                              ? palette.textMuted
                              : palette.border
                      }
                    />
                  </Pressable>

                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text
                        style={{
                          fontSize: 14,
                          fontWeight: '800',
                          color: item.dateDetected ? palette.primary : '#D97706',
                        }}>
                        {item.reportDate}
                      </Text>
                      {!item.dateDetected && (
                        <View style={[styles.tagPill, { backgroundColor: '#FEF3C7' }]}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: '#B45309' }}>
                            日期需核对
                          </Text>
                        </View>
                      )}
                      <View style={[styles.tagPill, { backgroundColor: typeColors.bg }]}>
                        <Text style={{ fontSize: 10, fontWeight: '800', color: typeColors.text }}>
                          {REPORT_TYPE_LABELS[item.reportType]}
                        </Text>
                      </View>
                      <View style={[styles.tagPill, { backgroundColor: palette.cardAlt }]}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: palette.textSecondary }}>
                          {PARSE_METHOD_LABELS[item.parseMethod]}
                        </Text>
                      </View>
                      {isSaved && (
                        <View style={[styles.tagPill, { backgroundColor: palette.normalSoft }]}>
                          <Text style={{ fontSize: 10, fontWeight: '800', color: palette.normal }}>
                            已保存
                          </Text>
                        </View>
                      )}
                    </View>

                    <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }} numberOfLines={1}>
                      {item.hospitalName || '医院门诊检验科'}
                      <Text style={{ fontWeight: '500', color: palette.textMuted }}>
                        {' '}
                        · {item.sourceFileName} ({item.pageRangeLabel})
                      </Text>
                    </Text>

                    {isParsingItem && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <ActivityIndicator size="small" color={palette.primary} />
                        <Text style={{ fontSize: 11, color: palette.primaryDark, fontWeight: '700' }}>
                          {item.status === 'parsing' ? '正在识别解析...' : '排队等待识别...'}
                        </Text>
                      </View>
                    )}

                    {item.duplicateMatch && !isSaved && (
                      <View
                        style={[
                          styles.dupBox,
                          { backgroundColor: '#FFFBEB', borderColor: '#F59E0B' },
                        ]}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E' }}>
                          疑似与
                          {item.duplicateMatch.kind === 'db'
                            ? `已有报告（${item.duplicateMatch.existing.reportDate}）`
                            : `本批第 ${item.duplicateMatch.batchIndex} 份`}
                          重复（{item.duplicateMatch.sameValueCount}/{item.duplicateMatch.overlapCount}
                          项一致）
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                          {(
                            [
                              { key: 'skip', label: '跳过不导入' },
                              ...(item.duplicateMatch.kind === 'db'
                                ? ([{ key: 'overwrite', label: '覆盖更新原报告' }] as const)
                                : []),
                              { key: 'keep_both', label: '仍新增保留' },
                            ] as const
                          ).map((act) => {
                            const activeAct = item.duplicateAction === act.key;
                            return (
                              <Pressable
                                key={act.key}
                                onPress={() => setItemDuplicateAction(item.id, act.key)}
                                style={[
                                  styles.dupActionPill,
                                  {
                                    backgroundColor: activeAct ? '#D97706' : '#FFFFFF',
                                    borderColor: '#F59E0B',
                                  },
                                ]}>
                                <Text
                                  style={{
                                    fontSize: 10,
                                    fontWeight: '700',
                                    color: activeAct ? '#FFFFFF' : '#92400E',
                                  }}>
                                  {act.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    )}

                    {item.warning && !isSaved && (
                      <Text style={{ fontSize: 11, color: item.status === 'failed' ? palette.high : '#B45309', lineHeight: 16 }}>
                        {item.warning}
                      </Text>
                    )}

                    {item.values.length > 0 && (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 2 }}>
                        {item.values.slice(0, 4).map((v) => {
                          const arrow = v.flag === 'high' ? '↑' : v.flag === 'low' ? '↓' : '';
                          return (
                            <View
                              key={v.indicatorCode}
                              style={[
                                styles.valPill,
                                {
                                  backgroundColor:
                                    v.flag === 'high'
                                      ? palette.highSoft
                                      : v.flag === 'low'
                                        ? palette.lowSoft
                                        : palette.cardAlt,
                                },
                              ]}>
                              <Text
                                style={{
                                  fontSize: 10,
                                  fontWeight: '700',
                                  color:
                                    v.flag === 'high'
                                      ? palette.high
                                      : v.flag === 'low'
                                        ? palette.low
                                        : palette.textSecondary,
                                }}>
                                {v.indicatorName.slice(0, 5)} {formatIndicatorValue(v.value, v.indicatorCode)}
                                {arrow}
                              </Text>
                            </View>
                          );
                        })}
                        <Text style={{ fontSize: 10, color: palette.textMuted, alignSelf: 'center' }}>
                          共 {item.values.length} 项
                        </Text>
                      </View>
                    )}
                  </View>

                  {!isSaved && !isParsingItem && (
                    <Pressable
                      onPress={() => openEditModal(item)}
                      style={[
                        styles.editItemBtn,
                        { backgroundColor: palette.cardAlt, borderColor: palette.border },
                      ]}>
                      <Ionicons name="create-outline" size={14} color={palette.primary} />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primary }}>
                        {item.values.length === 0 ? '补录' : '核对'}
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Bottom Save Action */}
      <View style={{ gap: 8, marginTop: 4 }}>
        <Pressable
          disabled={parsing || saving || counts.checked === 0}
          onPress={() => void handleBatchSave()}
          style={[
            styles.saveBtn,
            {
              backgroundColor:
                parsing || saving || counts.checked === 0 ? palette.textMuted : palette.primary,
            },
          ]}>
          {saving ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.saveBtnText}>
              {parsing
                ? '等待识别完成后保存...'
                : `一键保存已勾选的 ${counts.checked} 份报告`}
            </Text>
          )}
        </Pressable>

        {counts.saved > 0 && !parsing && (
          <Pressable
            onPress={onNavigateToReports}
            style={[
              styles.secondaryBtn,
              { backgroundColor: palette.card, borderColor: palette.primary },
            ]}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: palette.primary }}>
              完成并前往报告列表（已保存 {counts.saved} 份）
            </Text>
          </Pressable>
        )}
      </View>

      {/* Single Item Quick Edit / Inspect Modal */}
      <Modal
        visible={editingItem !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setEditingItemId(null)}>
        <KeyboardModalContainer onBackdropPress={() => setEditingItemId(null)}>
          <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: palette.text }]}>核对单份报告</Text>
                {editingItem && (
                  <Text style={{ fontSize: 11, color: palette.textMuted }} numberOfLines={1}>
                    {editingItem.sourceFileName} · {editingItem.pageRangeLabel}
                  </Text>
                )}
              </View>
              <Pressable onPress={() => setEditingItemId(null)} hitSlop={8}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={{ gap: 10, paddingBottom: 20 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FormLabel label="检查日期" required />
                  <DatePickerField
                    value={modalDate}
                    onChange={setModalDate}
                    compact
                    placeholder="选择日期"
                  />
                </View>
                <View style={{ flex: 1.3 }}>
                  <FormLabel label="医院 / 机构" />
                  <TextInput
                    value={modalHospital}
                    onChangeText={setModalHospital}
                    placeholder="如：北京协和医院"
                    placeholderTextColor={palette.textMuted}
                    style={[styles.input, { color: palette.text, borderColor: palette.border }]}
                  />
                </View>
              </View>

              <FormLabel label="报告分类" />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6 }}>
                {REPORT_TYPE_ORDER.map((tKey) => {
                  const active = modalType === tKey;
                  return (
                    <Pressable
                      key={tKey}
                      onPress={() => {
                        setModalType(tKey);
                        if (isMajorHematologyReportType(tKey)) setModalPinned(true);
                      }}
                      style={[
                        styles.chip,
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
                        {REPORT_TYPE_LABELS[tKey]}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <FormLabel label="备注 / 结论" />
              <TextInput
                value={modalNote}
                onChangeText={setModalNote}
                placeholder="选填"
                placeholderTextColor={palette.textMuted}
                style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              />

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: palette.cardAlt,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>
                  ★ 星标为重点大查报告
                </Text>
                <Switch value={modalPinned} onValueChange={setModalPinned} />
              </View>

              {editingItem?.extractedText ? (
                <View>
                  <Pressable
                    onPress={() => setModalShowRawText((p) => !p)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primary }}>
                      {modalShowRawText ? '收起提取文本' : '查看提取到的原始文本'}
                    </Text>
                    <Ionicons
                      name={modalShowRawText ? 'chevron-up' : 'chevron-down'}
                      size={14}
                      color={palette.primary}
                    />
                  </Pressable>
                  {modalShowRawText && (
                    <Text
                      style={[
                        styles.rawBox,
                        { backgroundColor: palette.cardAlt, color: palette.textSecondary },
                      ]}>
                      {editingItem.extractedText}
                    </Text>
                  )}
                </View>
              ) : null}

              <View style={styles.headerRow}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                  指标明细 ({modalRows.length} 项)
                </Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable
                    onPress={() => setModalPickerOpen((p) => !p)}
                    style={[styles.miniActionBtn, { backgroundColor: palette.primarySoft, borderColor: palette.primary }]}>
                    <Ionicons name="add" size={14} color={palette.primaryDark} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primaryDark }}>
                      补录指标
                    </Text>
                  </Pressable>
                  {editingItem && (
                    <Pressable
                      onPress={() => {
                        setEditingItemId(null);
                        onTransferItemToSingleEditor(editingItem);
                      }}
                      style={[styles.miniActionBtn, { backgroundColor: palette.infoSoft, borderColor: palette.info }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: palette.info }}>
                        转入单份精修
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>

              {modalPickerOpen && (
                <View
                  style={[
                    styles.pickerBox,
                    { backgroundColor: palette.cardAlt, borderColor: palette.border },
                  ]}>
                  <TextInput
                    value={modalPickerQuery}
                    onChangeText={setModalPickerQuery}
                    placeholder="搜索指标名或英文缩写（如 WBC、ALT、PLT）"
                    placeholderTextColor={palette.textMuted}
                    style={[styles.input, { backgroundColor: palette.card, color: palette.text, borderColor: palette.border }]}
                  />
                  <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled>
                    {modalPickerMatches.map((def) => (
                      <Pressable
                        key={def.code}
                        onPress={() => {
                          const emptyRow = createEmptyIndicatorRow(def.code, customIndicators);
                          setModalRows((prev) => [...prev, { ...emptyRow, valueStr: '' }]);
                          setModalPickerOpen(false);
                          setModalPickerQuery('');
                        }}
                        style={[styles.pickerRow, { borderBottomColor: palette.border }]}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>
                          {def.nameCn} ({def.code})
                        </Text>
                        <Ionicons name="add-circle-outline" size={18} color={palette.primary} />
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              )}

              {modalRows.map((row, idx) => {
                const parsedVal = Number.parseFloat(row.valueStr);
                const liveFlag =
                  row.valueStr.trim() && !Number.isNaN(parsedVal)
                    ? computeFlag(parsedVal, row.refLow, row.refHigh)
                    : null;
                return (
                  <View
                    key={`${row.indicatorCode}_${idx}`}
                    style={[
                      styles.modalIndRow,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>
                        {row.indicatorName} ({row.indicatorCode})
                      </Text>
                      <Text style={{ fontSize: 10, color: palette.textMuted }}>
                        {row.unit || '无单位'}
                        {row.refLow !== null || row.refHigh !== null
                          ? ` · 参考 ${row.refLow ?? '-'} ~ ${row.refHigh ?? '-'}`
                          : ''}
                      </Text>
                    </View>
                    {liveFlag && <FlagBadge flag={liveFlag} compact />}
                    <TextInput
                      value={row.valueStr}
                      onChangeText={(txt) =>
                        setModalRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, valueStr: txt } : r))
                        )
                      }
                      keyboardType="decimal-pad"
                      placeholder="数值"
                      placeholderTextColor={palette.textMuted}
                      style={[
                        styles.modalValInput,
                        { backgroundColor: palette.card, color: palette.text, borderColor: palette.border },
                      ]}
                    />
                    <Pressable
                      onPress={() => setModalRows((prev) => prev.filter((_, i) => i !== idx))}
                      hitSlop={6}>
                      <Ionicons name="close-circle-outline" size={19} color={palette.textMuted} />
                    </Pressable>
                  </View>
                );
              })}

              <Pressable
                onPress={handleSaveItemModal}
                style={[styles.saveBtn, { backgroundColor: palette.primary, marginTop: 6 }]}>
                <Text style={styles.saveBtnText}>确认修改</Text>
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardModalContainer>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  miniActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  progressBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
    gap: 7,
  },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  stopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  bannerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  retryPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  itemCard: {
    borderRadius: 14,
    borderWidth: 1.2,
    padding: 12,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  tagPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  dupBox: {
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    gap: 6,
    marginTop: 2,
  },
  dupActionPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  valPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  editItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  saveBtn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  saveBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  secondaryBtn: {
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1.2,
    alignItems: 'center',
  },
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '88%',
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  rawBox: {
    marginTop: 6,
    padding: 10,
    borderRadius: 10,
    fontSize: 11,
    lineHeight: 16,
  },
  pickerBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 6,
  },
  pickerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  modalIndRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  modalValInput: {
    width: 74,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
});
