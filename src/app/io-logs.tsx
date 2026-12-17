import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

import { Text } from '@/components/AppText';
import { DatePickerModal } from '@/components/DateTimePickerField';
import { FluidIoQuickModal } from '@/components/FluidIoQuickModal';
import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { IO_CATEGORY_META_LIST, IO_CATEGORY_META_MAP } from '@/constants/ioCategories';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_IO_RETENTION_DAYS,
  DEFAULT_PROFILE_ID,
  IO_CATEGORY_LABELS,
  IO_RETENTION_DAY_OPTIONS,
  STOOL_CONSISTENCY_LABELS,
  URINE_APPEARANCE_LABELS,
  addDaysToDateStr,
  buildIoDailyReportText,
  clearFluidIoLogs,
  deleteFluidIoLog,
  formatDateStr,
  formatIoAmount,
  formatTimeStr,
  getActiveProfileId,
  getIoRetentionCutoffDate,
  getIoRetentionDays,
  listFluidIoLogs,
  listHealthLogs,
  listProfiles,
  normalizeProfileId,
  saveFluidIoLog,
  setIoRetentionDays,
  subscribeActiveProfileChange,
  summarizeIoLogsByDate,
  summarizeIoLogsForDate,
} from '@/db/database';
import type {
  DailyHealthLog,
  DailyIoSummary,
  FluidIoLog,
  IoCategory,
  IoRetentionDays,
  MemberProfile,
} from '@/types/domain';

type IoViewMode = 'split' | 'timeline';
type IoFilterTab = 'all' | 'liquid' | 'urine_stool';

const FILTER_TABS: { key: IoFilterTab; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'liquid', label: '纯液体' },
  { key: 'urine_stool', label: '尿 / 便' },
];

function MiniLiquidBalanceChart({ summaries }: { summaries: DailyIoSummary[] }) {
  const palette = useAppPalette();
  const [chartWidth, setChartWidth] = useState(320);
  const chronological = useMemo(() => [...summaries].slice(0, 7).reverse(), [summaries]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 140) setChartWidth(w);
  };

  if (chronological.length < 2) return null;

  const height = 114;
  const padTop = 14;
  const padBottom = 22;
  const padLeft = 8;
  const padRight = 8;
  const plotW = Math.max(120, chartWidth - padLeft - padRight);
  const plotH = height - padTop - padBottom;
  const maxVal = Math.max(
    500,
    ...chronological.map((s) => Math.max(s.totalLiquidIntakeMl, s.totalLiquidOutputMl))
  );
  const slotW = plotW / Math.max(1, chronological.length);
  const barW = Math.min(14, Math.max(7, slotW * 0.25));

  return (
    <View onLayout={handleLayout} style={{ width: '100%' }}>
      <View style={styles.chartLegendRow}>
        <View style={styles.chartLegendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#0284C7' }]} />
          <Text style={{ fontSize: 11, color: palette.textSecondary }}>纯液入 (ml)</Text>
        </View>
        <View style={styles.chartLegendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#0D9488' }]} />
          <Text style={{ fontSize: 11, color: palette.textSecondary }}>纯液出 (ml)</Text>
        </View>
      </View>

      <Svg width={chartWidth} height={height}>
        <Line
          x1={padLeft}
          y1={padTop + plotH}
          x2={padLeft + plotW}
          y2={padTop + plotH}
          stroke={palette.border}
          strokeWidth={1}
        />
        <Line
          x1={padLeft}
          y1={padTop + plotH * 0.5}
          x2={padLeft + plotW}
          y2={padTop + plotH * 0.5}
          stroke={palette.border}
          strokeDasharray="3,3"
          strokeWidth={1}
        />
        {chronological.map((item, idx) => {
          const cx = padLeft + idx * slotW + slotW / 2;
          const inH = Math.max(
            item.totalLiquidIntakeMl > 0 ? 4 : 0,
            (item.totalLiquidIntakeMl / maxVal) * plotH
          );
          const outH = Math.max(
            item.totalLiquidOutputMl > 0 ? 4 : 0,
            (item.totalLiquidOutputMl / maxVal) * plotH
          );
          const baseY = padTop + plotH;

          return (
            <React.Fragment key={item.dateStr}>
              {inH > 0 && (
                <Rect
                  x={cx - barW - 1.5}
                  y={baseY - inH}
                  width={barW}
                  height={inH}
                  rx={3}
                  fill="#0284C7"
                />
              )}
              {outH > 0 && (
                <Rect
                  x={cx + 1.5}
                  y={baseY - outH}
                  width={barW}
                  height={outH}
                  rx={3}
                  fill="#0D9488"
                />
              )}
              <SvgText
                x={cx}
                y={height - 6}
                fontSize={10}
                fill={palette.textSecondary}
                textAnchor="middle">
                {item.dateStr.slice(5)}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
}

function formatEntryTagText(item: FluidIoLog): string | null {
  const parts: string[] = [];
  if (item.urineAppearance) parts.push(URINE_APPEARANCE_LABELS[item.urineAppearance]);
  if (item.stoolConsistency) parts.push(STOOL_CONSISTENCY_LABELS[item.stoolConsistency]);
  if (item.itemLabel) parts.push(item.itemLabel);
  return parts.length > 0 ? parts.join(' · ') : null;
}

export default function IoLogsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const todayStr = formatDateStr();
  const yesterdayStr = addDaysToDateStr(todayStr, -1) ?? todayStr;

  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);
  const [allLogs, setAllLogs] = useState<FluidIoLog[]>([]);
  const [healthLogs, setHealthLogs] = useState<DailyHealthLog[]>([]);
  const [retentionDays, setRetentionDaysState] = useState<IoRetentionDays>(DEFAULT_IO_RETENTION_DAYS);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [viewMode, setViewMode] = useState<IoViewMode>('split');
  const [filterTab, setFilterTab] = useState<IoFilterTab>('all');
  const [showChart, setShowChart] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const [clearConfirmStep, setClearConfirmStep] = useState<0 | 1 | 2>(0);
  const [clearingIo, setClearingIo] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  // Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [modalCategory, setModalCategory] = useState<IoCategory>('liquid_drink');
  const [editingItem, setEditingItem] = useState<FluidIoLog | null>(null);

  const loadData = useCallback(async (overrideProfileId?: string) => {
    const [profileList, storedActiveId] = await Promise.all([
      listProfiles(),
      getActiveProfileId(),
    ]);
    const profId = normalizeProfileId(overrideProfileId ?? storedActiveId);
    setProfiles(profileList);
    setActiveProfileIdState(profId);

    const [ioList, hLogList, savedRetention] = await Promise.all([
      listFluidIoLogs(profId),
      listHealthLogs(profId),
      getIoRetentionDays(),
    ]);
    setAllLogs(ioList);
    setHealthLogs(hLogList);
    setRetentionDaysState(savedRetention);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData])
  );

  useEffect(() => {
    return subscribeActiveProfileChange((nextId) => {
      void loadData(nextId);
    });
  }, [loadData]);

  const activeProfileName = profiles.find((p) => p.id === activeProfileId)?.name ?? '本人';

  const dayLogs = useMemo(() => {
    return allLogs
      .filter((item) => item.recordedDate === selectedDate)
      .sort(
        (a, b) =>
          b.recordedTime.localeCompare(a.recordedTime) || b.createdAt.localeCompare(a.createdAt)
      );
  }, [allLogs, selectedDate]);

  const filteredDayLogs = useMemo(() => {
    if (filterTab === 'all') return dayLogs;
    if (filterTab === 'liquid') {
      return dayLogs.filter(
        (i) =>
          i.category === 'liquid_drink' ||
          i.category === 'liquid_iv' ||
          i.category === 'urine' ||
          (i.category === 'stool' && i.unit === 'ml')
      );
    }
    return dayLogs.filter((i) => i.category === 'urine' || i.category === 'stool');
  }, [dayLogs, filterTab]);

  const splitGroups = useMemo(() => {
    const intakeLogs = dayLogs.filter((i) => i.direction === 'intake');
    const outputLogs = dayLogs.filter((i) => i.direction === 'output');

    const groupByCategory = (items: FluidIoLog[], order: IoCategory[]) =>
      order
        .map((cat) => {
          const matched = items.filter((i) => i.category === cat);
          if (matched.length === 0) return null;
          const totalMl = matched
            .filter((m) => m.unit === 'ml')
            .reduce((sum, m) => sum + m.amount, 0);
          const totalG = matched
            .filter((m) => m.unit === 'g')
            .reduce((sum, m) => sum + m.amount, 0);
          return {
            category: cat,
            meta: IO_CATEGORY_META_MAP[cat],
            items: matched,
            totalMl: Math.round(totalMl * 10) / 10,
            totalG: Math.round(totalG * 10) / 10,
          };
        })
        .filter((g): g is NonNullable<typeof g> => g !== null);

    return {
      intakeGroups: groupByCategory(intakeLogs, ['liquid_drink', 'liquid_iv', 'solid_food']),
      outputGroups: groupByCategory(outputLogs, ['urine', 'stool']),
    };
  }, [dayLogs]);

  const daySummary = useMemo(
    () => summarizeIoLogsForDate(allLogs, selectedDate),
    [allLogs, selectedDate]
  );

  const dailySummaries = useMemo(() => summarizeIoLogsByDate(allLogs), [allLogs]);

  const weightByDateMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of healthLogs) {
      if (h.weightKg !== null) {
        map.set(h.dateStr, h.weightKg);
      }
    }
    return map;
  }, [healthLogs]);

  const openQuickAdd = (category: IoCategory) => {
    setEditingItem(null);
    setModalCategory(category);
    setModalVisible(true);
  };

  const openEditItem = (item: FluidIoLog) => {
    setEditingItem(item);
    setModalCategory(item.category);
    setModalVisible(true);
  };

  const handleRepeatOnce = async (item: FluidIoLog) => {
    const saved = await saveFluidIoLog({
      profileId: activeProfileId,
      direction: item.direction,
      category: item.category,
      amount: item.amount,
      unit: item.unit,
      itemLabel: item.itemLabel,
      urineAppearance: item.urineAppearance,
      stoolConsistency: item.stoolConsistency,
      recordedDate: formatDateStr(),
      recordedTime: formatTimeStr(),
      note: item.note,
    });
    setSelectedDate(saved.recordedDate);
    await loadData(activeProfileId);
    setBannerMsg(
      `已按此刻(${saved.recordedTime})再记一笔：${IO_CATEGORY_LABELS[saved.category]} ${formatIoAmount(saved.amount)} ${saved.unit}`
    );
  };

  const handleDeleteLog = (item: FluidIoLog) => {
    const meta = IO_CATEGORY_META_MAP[item.category];
    const run = async () => {
      await deleteFluidIoLog(item.id);
      await loadData(activeProfileId);
      setBannerMsg(
        `已删除 ${item.recordedTime}「${meta.compactLabel} ${formatIoAmount(item.amount)} ${item.unit}」`
      );
    };
    if (Platform.OS === 'web') {
      void run();
      return;
    }
    Alert.alert(
      '删除出入量记录',
      `确定删除 ${item.recordedDate} ${item.recordedTime} 这笔「${meta.shortLabel} ${formatIoAmount(item.amount)} ${item.unit}」吗？`,
      [
        { text: '取消', style: 'cancel' },
        { text: '删除', style: 'destructive', onPress: () => void run() },
      ]
    );
  };

  const handleCopyDailyReport = async () => {
    const text = buildIoDailyReportText(daySummary, dayLogs, activeProfileName);
    await Clipboard.setStringAsync(text);
    setCopiedReport(true);
    setBannerMsg(`已复制 ${selectedDate} 出入量查房汇总文本`);
    setTimeout(() => setCopiedReport(false), 2400);
  };

  const cutoffDateStr = getIoRetentionCutoffDate(retentionDays, todayStr);

  const shiftSelectedDate = (deltaDays: number) => {
    const next = addDaysToDateStr(selectedDate, deltaDays);
    if (!next) return;
    if (next < cutoffDateStr || next > todayStr) return;
    setSelectedDate(next);
  };

  const handleChangeRetentionDays = async (days: IoRetentionDays) => {
    if (days === retentionDays) return;
    const nextCutoff = getIoRetentionCutoffDate(days, todayStr);
    const run = async () => {
      await setIoRetentionDays(days);
      setRetentionDaysState(days);
      if (selectedDate < nextCutoff) {
        setSelectedDate(todayStr);
      }
      await loadData(activeProfileId);
      setBannerMsg(`已设为仅保留近 ${days} 天流水，更早记录已自动清理`);
    };
    const willDropCount = allLogs.filter((l) => l.recordedDate < nextCutoff).length;
    if (Platform.OS !== 'web' && willDropCount > 0) {
      Alert.alert(
        `调整为保留近 ${days} 天？`,
        `将自动清理 ${nextCutoff} 之前的 ${willDropCount} 笔较早记录，节省本地存储空间。`,
        [
          { text: '取消', style: 'cancel' },
          { text: '确认调整', onPress: () => void run() },
        ]
      );
      return;
    }
    await run();
  };

  const handleClearAllIo = () => {
    if (allLogs.length === 0) return;
    setClearConfirmStep(1);
  };

  const handleConfirmClearIo = async () => {
    if (clearingIo) return;
    setClearingIo(true);
    try {
      await clearFluidIoLogs(activeProfileId);
      setClearConfirmStep(0);
      setSelectedDate(todayStr);
      await loadData(activeProfileId);
      setBannerMsg(`已清空「${activeProfileName}」全部住院出入量流水记录`);
    } finally {
      setClearingIo(false);
    }
  };

  const balanceSign = daySummary.liquidBalanceMl > 0 ? '+' : '';
  const balanceColor =
    daySummary.liquidBalanceMl > 500
      ? palette.info
      : daySummary.liquidBalanceMl < -500
        ? palette.low
        : palette.primaryDark;

  const dayTagLabel =
    selectedDate === todayStr
      ? '今天'
      : selectedDate === yesterdayStr
        ? '昨天'
        : null;

  const renderSingleRow = (item: FluidIoLog) => {
    const meta = IO_CATEGORY_META_MAP[item.category];
    const dirLabel =
      item.category === 'solid_food' ? '食' : item.direction === 'intake' ? '入' : '出';
    const tagText = formatEntryTagText(item);
    const hasRedWarn =
      item.urineAppearance === 'reddish' ||
      item.stoolConsistency === 'watery' ||
      item.stoolConsistency === 'bloody';

    return (
      <Pressable
        key={item.id}
        onPress={() => openEditItem(item)}
        style={[
          styles.logRow,
          {
            backgroundColor: palette.cardAlt,
            borderColor: hasRedWarn ? palette.high : palette.border,
            borderLeftColor: hasRedWarn ? palette.high : meta.color,
          },
        ]}>
        <Text style={[styles.logTimeText, { color: palette.textSecondary }]}>
          {item.recordedTime}
        </Text>

        <View style={[styles.dirBadge, { backgroundColor: meta.softBg }]}>
          <Text style={{ fontSize: 10, fontWeight: '900', color: meta.color }}>{dirLabel}</Text>
        </View>

        <View style={{ flex: 1, gap: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
              {meta.shortLabel}
            </Text>
            {tagText ? (
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '600',
                  color: hasRedWarn ? palette.high : palette.textSecondary,
                }}
                numberOfLines={1}>
                {tagText}
              </Text>
            ) : null}
          </View>
          {item.note ? (
            <Text style={{ fontSize: 11, color: palette.textMuted }} numberOfLines={1}>
              {item.note}
            </Text>
          ) : null}
        </View>

        <Text
          style={{
            fontSize: 14,
            fontWeight: '900',
            color: item.direction === 'intake' ? meta.color : palette.text,
            minWidth: 62,
            textAlign: 'right',
          }}>
          {formatIoAmount(item.amount)} {item.unit}
        </Text>

        <View style={styles.rowActions}>
          <Pressable
            hitSlop={6}
            onPress={() => void handleRepeatOnce(item)}
            accessibilityLabel="按当前时间再记一笔"
            style={[
              styles.rowIconBtn,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            <Ionicons name="copy-outline" size={13} color={palette.primaryDark} />
          </Pressable>
          <Pressable
            hitSlop={6}
            onPress={() => handleDeleteLog(item)}
            accessibilityLabel="删除记录"
            style={[
              styles.rowIconBtn,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            <Ionicons name="trash-outline" size={13} color={palette.high} />
          </Pressable>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.background }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 88 + Math.max(0, insets.bottom) },
        ]}
        showsVerticalScrollIndicator={false}>
        {/* Compact Top Row: Profile + Care Logs Link */}
        <View style={styles.topUtilityRow}>
          <View style={{ flex: 1 }}>
            {profiles.length > 0 && (
              <ProfileSwitcher
                profiles={profiles}
                activeProfileId={activeProfileId}
                onProfileChange={(nextId) => {
                  void loadData(nextId);
                }}
              />
            )}
          </View>
          <Pressable
            onPress={() => router.push('/care-logs')}
            style={[
              styles.careLinkChip,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            <Ionicons name="thermometer-outline" size={14} color="#EA580C" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>
              体征/体重 →
            </Text>
          </Pressable>
        </View>

        {bannerMsg ? (
          <View
            style={[
              styles.banner,
              { backgroundColor: palette.primarySurface, borderColor: palette.primary },
            ]}>
            <Ionicons name="checkmark-circle-outline" size={17} color={palette.primary} />
            <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
              {bannerMsg}
            </Text>
          </View>
        ) : null}

        {/* Hero #1: Unified Date Switcher + Compact Daily Summary */}
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.dateHeaderRow}>
            <View style={styles.dateControlGroup}>
              <Pressable
                onPress={() => shiftSelectedDate(-1)}
                disabled={selectedDate <= cutoffDateStr}
                hitSlop={6}
                style={[
                  styles.dateArrowBtn,
                  {
                    backgroundColor: palette.cardAlt,
                    opacity: selectedDate <= cutoffDateStr ? 0.35 : 1,
                  },
                ]}>
                <Ionicons name="chevron-back" size={16} color={palette.text} />
              </Pressable>
              <Pressable
                onPress={() => setDatePickerOpen(true)}
                hitSlop={4}
                accessibilityLabel="点击选择查看日期"
                style={{ alignItems: 'center', paddingHorizontal: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="calendar-outline" size={14} color={palette.primary} />
                  <Text style={{ fontSize: 15, fontWeight: '900', color: palette.text }}>
                    {selectedDate}
                  </Text>
                  {dayTagLabel ? (
                    <View style={[styles.dayTagPill, { backgroundColor: palette.primarySoft }]}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: palette.primaryDark }}>
                        {dayTagLabel}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ fontSize: 10, color: palette.textMuted }}>
                  自然日 00:00–24:00 · {daySummary.entryCount} 笔
                </Text>
              </Pressable>
              <DatePickerModal
                visible={datePickerOpen}
                value={selectedDate}
                minimumDateStr={cutoffDateStr}
                maximumDateStr={todayStr}
                onConfirm={(picked) => setSelectedDate(picked)}
                onClose={() => setDatePickerOpen(false)}
              />
              <Pressable
                onPress={() => shiftSelectedDate(1)}
                disabled={selectedDate >= todayStr}
                hitSlop={6}
                style={[
                  styles.dateArrowBtn,
                  {
                    backgroundColor: palette.cardAlt,
                    opacity: selectedDate >= todayStr ? 0.35 : 1,
                  },
                ]}>
                <Ionicons name="chevron-forward" size={16} color={palette.text} />
              </Pressable>
            </View>

            <Pressable
              onPress={() => void handleCopyDailyReport()}
              style={[
                styles.copyBtn,
                {
                  backgroundColor: copiedReport ? palette.normalSoft : palette.primarySurface,
                  borderColor: copiedReport ? palette.normal : palette.primary,
                },
              ]}>
              <Ionicons
                name={copiedReport ? 'checkmark-circle-outline' : 'copy-outline'}
                size={13}
                color={copiedReport ? palette.normal : palette.primaryDark}
              />
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '800',
                  color: copiedReport ? palette.normal : palette.primaryDark,
                }}>
                {copiedReport ? '已复制' : '查房汇总'}
              </Text>
            </Pressable>
          </View>

          {dailySummaries.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dateChipStrip}>
              {dailySummaries.slice(0, 10).map((s) => {
                const active = s.dateStr === selectedDate;
                return (
                  <Pressable
                    key={s.dateStr}
                    onPress={() => setSelectedDate(s.dateStr)}
                    style={[
                      styles.recentDateChip,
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
                      {s.dateStr === todayStr ? '今天' : s.dateStr.slice(5)} ({s.entryCount})
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {/* Pure Liquid 3-Column KPI Strip */}
          <View
            style={[
              styles.kpiStripBox,
              { backgroundColor: palette.cardAlt, borderColor: palette.border },
            ]}>
            <View style={styles.kpiItem}>
              <Text style={[styles.kpiLabel, { color: palette.textSecondary }]}>纯液入 (ml)</Text>
              <Text style={[styles.kpiVal, { color: '#0284C7' }]}>
                {formatIoAmount(daySummary.totalLiquidIntakeMl)}
              </Text>
              <Text style={[styles.kpiSub, { color: palette.textMuted }]} numberOfLines={1}>
                喝水 {formatIoAmount(daySummary.liquidDrinkMl)}
                {daySummary.liquidIvMl > 0 ? ` · 液 ${formatIoAmount(daySummary.liquidIvMl)}` : ''}
              </Text>
            </View>

            <View style={[styles.kpiDivider, { backgroundColor: palette.border }]} />

            <View style={styles.kpiItem}>
              <Text style={[styles.kpiLabel, { color: palette.textSecondary }]}>纯液出 (ml)</Text>
              <Text style={[styles.kpiVal, { color: '#0D9488' }]}>
                {formatIoAmount(daySummary.totalLiquidOutputMl)}
              </Text>
              <Text style={[styles.kpiSub, { color: palette.textMuted }]} numberOfLines={1}>
                尿 {formatIoAmount(daySummary.urineMl)} ({daySummary.urineCount}次)
                {daySummary.liquidStoolMl > 0
                  ? ` · 稀 ${formatIoAmount(daySummary.liquidStoolMl)}`
                  : ''}
              </Text>
            </View>

            <View style={[styles.kpiDivider, { backgroundColor: palette.border }]} />

            <View style={styles.kpiItem}>
              <Text style={[styles.kpiLabel, { color: palette.textSecondary }]}>液体平衡</Text>
              <Text style={[styles.kpiVal, { color: balanceColor }]}>
                {balanceSign}
                {formatIoAmount(daySummary.liquidBalanceMl)}
              </Text>
              <Text style={[styles.kpiSub, { color: palette.textMuted }]} numberOfLines={1}>
                入液 − 出液 (ml)
              </Text>
            </View>
          </View>

          {/* Independent Stool Stat Pill */}
          <View
            style={[
              styles.compactStatPill,
              { backgroundColor: palette.cardAlt, borderColor: palette.border },
            ]}>
            <Ionicons name="layers-outline" size={14} color="#D97706" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
              大便独立记录（不计入液体平衡）
            </Text>
            <Text style={{ fontSize: 13, fontWeight: '900', color: palette.text, marginLeft: 'auto' }}>
              {daySummary.stoolCount > 0
                ? `${daySummary.stoolWeightG > 0 ? `${formatIoAmount(daySummary.stoolWeightG)}g` : ''}${daySummary.stoolWeightG > 0 && daySummary.stoolMl > 0 ? '+' : ''}${daySummary.stoolMl > 0 ? `${formatIoAmount(daySummary.stoolMl)}ml` : ''} · ${daySummary.stoolCount}次`
                : '0 次'}
            </Text>
          </View>

          {daySummary.hasReddishUrine || daySummary.hasWateryOrBloodyStool ? (
            <View
              style={[
                styles.alertStrip,
                { backgroundColor: palette.highSoft, borderColor: palette.high },
              ]}>
              <Ionicons name="warning" size={15} color={palette.high} />
              <Text style={{ flex: 1, fontSize: 11, fontWeight: '700', color: palette.high }}>
                {[
                  daySummary.hasReddishUrine ? '记录过「尿色偏红」' : null,
                  daySummary.hasWateryOrBloodyStool ? '记录过「水样便/带血便」' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                ，请及时告知医护观察！
              </Text>
            </View>
          ) : null}
        </View>

        {/* Hero #2: Intuitive Records Viewing (Split Intake/Output OR Chronological Timeline) */}
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.recordsHeaderRow}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>
              {dayTagLabel ?? selectedDate} 明细（{dayLogs.length}）
            </Text>

            <View
              style={[
                styles.viewModeSegment,
                { backgroundColor: palette.cardAlt, borderColor: palette.border },
              ]}>
              {(
                [
                  { key: 'split', label: '入出对照' },
                  { key: 'timeline', label: '时间流水' },
                ] as const
              ).map((tab) => {
                const active = viewMode === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => setViewMode(tab.key)}
                    style={[
                      styles.segmentBtn,
                      { backgroundColor: active ? palette.primary : 'transparent' },
                    ]}>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '800',
                          color: active ? '#FFFFFF' : palette.textSecondary,
                        }}>
                        {tab.label}
                      </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {dayLogs.length === 0 ? (
            <View style={[styles.emptyTimelineBox, { borderColor: palette.border }]}>
              <Text style={{ fontSize: 13, color: palette.textMuted, textAlign: 'center' }}>
                {selectedDate} 暂无记录，点击底部「+ 喝水 / + 小便 / + 大便」即可记一笔
              </Text>
            </View>
          ) : viewMode === 'split' ? (
            <View style={{ gap: 10 }}>
              {/* Intake Panel */}
              <View
                style={[
                  styles.splitSectionBox,
                  { backgroundColor: palette.cardAlt, borderColor: palette.border },
                ]}>
                <View style={styles.splitSectionHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <View style={[styles.sectionDot, { backgroundColor: '#0284C7' }]} />
                    <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                      入量记录
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#0284C7' }}>
                    纯液 {formatIoAmount(daySummary.totalLiquidIntakeMl)} ml
                    {daySummary.solidFoodCount > 0
                      ? ` · 食 ${formatIoAmount(daySummary.solidFoodG)} g`
                      : ''}
                  </Text>
                </View>

                {splitGroups.intakeGroups.length === 0 ? (
                  <Text style={{ fontSize: 12, color: palette.textMuted }}>今日暂无入量记录</Text>
                ) : (
                  splitGroups.intakeGroups.map((group) => (
                    <View key={group.category} style={{ gap: 5 }}>
                      <View style={styles.groupSubRow}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: group.meta.color }}>
                          {group.meta.shortLabel}（{group.items.length}笔）
                        </Text>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: palette.textSecondary }}>
                          小计{' '}
                          {group.totalMl > 0
                            ? `${formatIoAmount(group.totalMl)} ml`
                            : `${formatIoAmount(group.totalG)} g`}
                        </Text>
                      </View>
                      <View style={styles.chipEntriesWrap}>
                        {group.items.map((item) => {
                          const extra = item.itemLabel ? ` ${item.itemLabel}` : '';
                          return (
                            <Pressable
                              key={item.id}
                              onPress={() => openEditItem(item)}
                              style={[
                                styles.entryChip,
                                {
                                  backgroundColor: palette.card,
                                  borderColor: `${group.meta.color}66`,
                                },
                              ]}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textMuted }}>
                                {item.recordedTime}
                              </Text>
                              <Text style={{ fontSize: 12, fontWeight: '900', color: group.meta.color }}>
                                {formatIoAmount(item.amount)}
                                {item.unit}
                              </Text>
                              {extra ? (
                                <Text style={{ fontSize: 11, color: palette.textSecondary }} numberOfLines={1}>
                                  {extra}
                                </Text>
                              ) : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ))
                )}
              </View>

              {/* Output Panel */}
              <View
                style={[
                  styles.splitSectionBox,
                  { backgroundColor: palette.cardAlt, borderColor: palette.border },
                ]}>
                <View style={styles.splitSectionHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <View style={[styles.sectionDot, { backgroundColor: '#0D9488' }]} />
                    <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                      出量记录
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#0D9488' }}>
                    纯液 {formatIoAmount(daySummary.totalLiquidOutputMl)} ml
                    {daySummary.stoolWeightG > 0
                      ? ` · 便 ${formatIoAmount(daySummary.stoolWeightG)} g`
                      : ''}
                  </Text>
                </View>

                {splitGroups.outputGroups.length === 0 ? (
                  <Text style={{ fontSize: 12, color: palette.textMuted }}>今日暂无出量记录</Text>
                ) : (
                  splitGroups.outputGroups.map((group) => (
                    <View key={group.category} style={{ gap: 5 }}>
                      <View style={styles.groupSubRow}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: group.meta.color }}>
                          {group.meta.shortLabel}（{group.items.length}次）
                        </Text>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: palette.textSecondary }}>
                          小计{' '}
                          {[
                            group.totalMl > 0 ? `${formatIoAmount(group.totalMl)} ml` : null,
                            group.totalG > 0 ? `${formatIoAmount(group.totalG)} g` : null,
                          ]
                            .filter(Boolean)
                            .join(' + ')}
                        </Text>
                      </View>
                      <View style={styles.chipEntriesWrap}>
                        {group.items.map((item) => {
                          const tagText = formatEntryTagText(item);
                          const warn =
                            item.urineAppearance === 'reddish' ||
                            item.stoolConsistency === 'watery' ||
                            item.stoolConsistency === 'bloody';
                          return (
                            <Pressable
                              key={item.id}
                              onPress={() => openEditItem(item)}
                              style={[
                                styles.entryChip,
                                {
                                  backgroundColor: palette.card,
                                  borderColor: warn ? palette.high : `${group.meta.color}66`,
                                },
                              ]}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textMuted }}>
                                {item.recordedTime}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '900',
                                  color: warn ? palette.high : group.meta.color,
                                }}>
                                {formatIoAmount(item.amount)}
                                {item.unit}
                              </Text>
                              {tagText ? (
                                <Text
                                  style={{
                                    fontSize: 11,
                                    color: warn ? palette.high : palette.textSecondary,
                                  }}
                                  numberOfLines={1}>
                                  {tagText}
                                </Text>
                              ) : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ))
                )}
              </View>

              <Text style={{ fontSize: 11, color: palette.textMuted, textAlign: 'center' }}>
                点击任意条目胶囊可修改或删除 · 切换右上角「时间流水」可快速 +1 复制
              </Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterChipsRow}>
                {FILTER_TABS.map((tab) => {
                  const active = filterTab === tab.key;
                  return (
                    <Pressable
                      key={tab.key}
                      onPress={() => setFilterTab(tab.key)}
                      style={[
                        styles.filterChip,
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
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {filteredDayLogs.length === 0 ? (
                <View style={[styles.emptyTimelineBox, { borderColor: palette.border }]}>
                  <Text style={{ fontSize: 12, color: palette.textMuted }}>
                    当前筛选分类下暂无记录
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 7 }}>{filteredDayLogs.map(renderSingleRow)}</View>
              )}
            </View>
          )}
        </View>

        {/* Multi-day Comparison & Collapsible Chart */}
        {dailySummaries.length > 0 ? (
          <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <View style={styles.recordsHeaderRow}>
              <Text style={[styles.cardTitle, { color: palette.text }]}>
                近期每日对照（{dailySummaries.length}天）
              </Text>
              {dailySummaries.length >= 2 ? (
                <Pressable
                  onPress={() => setShowChart((prev) => !prev)}
                  style={[
                    styles.chartToggleBtn,
                    { backgroundColor: palette.cardAlt, borderColor: palette.border },
                  ]}>
                  <Ionicons
                    name={showChart ? 'chevron-up' : 'bar-chart-outline'}
                    size={13}
                    color={palette.primaryDark}
                  />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primaryDark }}>
                    {showChart ? '收起柱图' : '展开柱图'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {showChart ? <MiniLiquidBalanceChart summaries={dailySummaries} /> : null}

            <View style={{ gap: 6 }}>
              {dailySummaries.slice(0, 14).map((s) => {
                const weightKg = weightByDateMap.get(s.dateStr);
                const sign = s.liquidBalanceMl > 0 ? '+' : '';
                const isSelected = s.dateStr === selectedDate;
                return (
                  <Pressable
                    key={s.dateStr}
                    onPress={() => setSelectedDate(s.dateStr)}
                    style={[
                      styles.historyDayRow,
                      {
                        backgroundColor: isSelected ? palette.primarySurface : palette.cardAlt,
                        borderColor: isSelected ? palette.primary : palette.border,
                      },
                    ]}>
                    <View style={{ width: 68 }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: palette.text }}>
                        {s.dateStr === todayStr ? '今天' : s.dateStr.slice(5)}
                      </Text>
                      <Text style={{ fontSize: 10, color: palette.textMuted }}>
                        {s.entryCount}笔{weightKg !== undefined ? ` · ${weightKg}kg` : ''}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>
                        入 {formatIoAmount(s.totalLiquidIntakeMl)}ml · 出{' '}
                        {formatIoAmount(s.totalLiquidOutputMl)}ml
                      </Text>
                      <Text style={{ fontSize: 10, color: palette.textSecondary }}>
                        {s.solidFoodCount > 0 ? `食 ${formatIoAmount(s.solidFoodG)}g · ` : ''}
                        便 {s.stoolCount}次
                        {s.stoolWeightG > 0 ? `(${formatIoAmount(s.stoolWeightG)}g)` : ''}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: '900',
                        color:
                          s.liquidBalanceMl > 500
                            ? palette.info
                            : s.liquidBalanceMl < -500
                              ? palette.low
                              : palette.primaryDark,
                      }}>
                      {sign}
                      {formatIoAmount(s.liquidBalanceMl)}ml
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Retention & Storage Control Card */}
        <View style={[styles.retentionCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.retentionTopRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: palette.text }}>
                流水保留周期（自动清理更早记录）
              </Text>
              <Text style={{ fontSize: 11, color: palette.textMuted }}>
                当前已存 {allLogs.length} 笔 · 保留 {cutoffDateStr.slice(5)} 至今（近 {retentionDays} 天）
              </Text>
            </View>
            {allLogs.length > 0 ? (
              <Pressable
                onPress={handleClearAllIo}
                style={[styles.clearIoBtn, { backgroundColor: palette.highSoft }]}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: palette.high }}>清空流水</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.retentionChipsRow}>
            {IO_RETENTION_DAY_OPTIONS.map((days) => {
              const active = retentionDays === days;
              return (
                <Pressable
                  key={days}
                  onPress={() => void handleChangeRetentionDays(days)}
                  style={[
                    styles.retentionChip,
                    {
                      backgroundColor: active ? palette.primary : palette.cardAlt,
                      borderColor: active ? palette.primary : palette.border,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: active ? '#FFFFFF' : palette.textSecondary,
                    }}>
                    近 {days} 天{days === DEFAULT_IO_RETENTION_DAYS ? ' (推荐)' : ''}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <MedicalDisclaimer />
      </ScrollView>

      {/* Docked Uniform Quick-Action Bottom Bar */}
      <View
        style={[
          styles.bottomQuickBar,
          {
            backgroundColor: palette.card,
            borderTopColor: palette.border,
            paddingBottom: Math.max(10, insets.bottom + 6),
          },
        ]}>
        {IO_CATEGORY_META_LIST.filter((c) => !c.isSecondary && !c.hiddenInPicker).map((meta) => (
          <Pressable
            key={meta.key}
            onPress={() => openQuickAdd(meta.key)}
            style={({ pressed }) => [
              styles.bottomQuickBtn,
              {
                backgroundColor: meta.softBg,
                borderColor: meta.color,
                opacity: pressed ? 0.85 : 1,
              },
            ]}>
            <Ionicons name={meta.icon} size={15} color={meta.color} />
            <Text
              numberOfLines={1}
              style={{ fontSize: 13, fontWeight: '800', color: meta.color }}>
              +{meta.compactLabel}
            </Text>
          </Pressable>
        ))}
      </View>

      <FluidIoQuickModal
        visible={modalVisible}
        profileId={activeProfileId}
        initialCategory={modalCategory}
        initialDateStr={selectedDate}
        retentionDays={retentionDays}
        editingItem={editingItem}
        onClose={() => setModalVisible(false)}
        onSaved={(saved, wasEdit) => {
          setModalVisible(false);
          setSelectedDate(saved.recordedDate);
          void loadData(activeProfileId);
          setBannerMsg(
            `${wasEdit ? '已更新' : '已记录'} ${saved.recordedDate} ${saved.recordedTime}「${IO_CATEGORY_LABELS[saved.category]} ${formatIoAmount(saved.amount)} ${saved.unit}」`
          );
        }}
        onDeleted={() => {
          setModalVisible(false);
          void loadData(activeProfileId);
          setBannerMsg('已删除该笔出入量记录');
        }}
      />

      {/* Two-step Clear Confirmation Modal (Cross-platform: iOS / Android / Web) */}
      <Modal
        visible={clearConfirmStep > 0}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!clearingIo) setClearConfirmStep(0);
        }}>
        <View style={styles.confirmBackdrop}>
          <View
            style={[
              styles.confirmCard,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            <View style={styles.confirmHeader}>
              <View
                style={[
                  styles.confirmIconWrap,
                  { backgroundColor: clearConfirmStep === 2 ? '#FEE2E2' : palette.highSoft },
                ]}>
                <Ionicons
                  name={clearConfirmStep === 2 ? 'warning' : 'trash-outline'}
                  size={22}
                  color="#DC2626"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.confirmStepTag, { color: '#DC2626' }]}>
                  第 {clearConfirmStep} / 2 步确认
                </Text>
                <Text style={[styles.confirmTitle, { color: palette.text }]}>
                  {clearConfirmStep === 1
                    ? '确定要清空出入量流水吗？'
                    : '最终确认：清空后不可恢复'}
                </Text>
              </View>
            </View>

            {clearConfirmStep === 1 ? (
              <>
                <Text style={[styles.confirmBody, { color: palette.textSecondary }]}>
                  将永久删除「{activeProfileName}」当前的 {allLogs.length}{' '}
                  笔住院出入量记录（不影响检验报告、用药计划和日常体征记录）。
                </Text>
                <View style={styles.confirmBtnRow}>
                  <Pressable
                    onPress={() => setClearConfirmStep(0)}
                    style={[
                      styles.confirmBtn,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>
                      取消
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setClearConfirmStep(2)}
                    style={[
                      styles.confirmBtn,
                      { backgroundColor: '#EA580C', borderColor: '#EA580C' },
                    ]}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                      继续下一步
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View style={styles.confirmDangerBox}>
                  <Text style={styles.confirmDangerText}>
                    此操作不可撤销！确认后将立即清空「{activeProfileName}」的 {allLogs.length}{' '}
                    笔出入量流水且无法找回。
                  </Text>
                </View>
                <View style={styles.confirmBtnRow}>
                  <Pressable
                    disabled={clearingIo}
                    onPress={() => setClearConfirmStep(1)}
                    style={[
                      styles.confirmBtn,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>
                      返回上一步
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={clearingIo}
                    onPress={() => void handleConfirmClearIo()}
                    style={[
                      styles.confirmBtn,
                      {
                        backgroundColor: clearingIo ? '#FCA5A5' : '#DC2626',
                        borderColor: clearingIo ? '#FCA5A5' : '#DC2626',
                      },
                    ]}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                      {clearingIo ? '正在清空...' : '确认清空'}
                    </Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 14, gap: 10 },
  topUtilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  careLinkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  dateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dateControlGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dateArrowBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTagPill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  dateChipStrip: {
    gap: 6,
  },
  recentDateChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  kpiStripBox: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
  },
  kpiItem: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
  },
  kpiDivider: {
    width: 1,
    marginVertical: 2,
  },
  kpiLabel: { fontSize: 11, fontWeight: '700' },
  kpiVal: { fontSize: 19, fontWeight: '900' },
  kpiSub: { fontSize: 10, textAlign: 'center' },
  compactStatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  alertStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    padding: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  recordsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  viewModeSegment: {
    flexDirection: 'row',
    borderRadius: 9,
    borderWidth: 1,
    padding: 2,
    gap: 2,
  },
  segmentBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
  },
  splitSectionBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
    gap: 8,
  },
  splitSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  groupSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chipEntriesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  entryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  filterChipsRow: {
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  emptyTimelineBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 18,
    alignItems: 'center',
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderLeftWidth: 3.5,
  },
  logTimeText: {
    fontSize: 12,
    fontWeight: '800',
    width: 40,
  },
  dirBadge: {
    width: 22,
    height: 22,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rowIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chartToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  chartLegendRow: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 2,
  },
  chartLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  historyDayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  retentionCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  retentionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  clearIoBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  retentionChipsRow: {
    flexDirection: 'row',
    gap: 7,
  },
  retentionChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
  },
  bottomQuickBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  bottomQuickBtn: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 4,
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.52)',
    justifyContent: 'center',
    padding: 20,
  },
  confirmCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  confirmHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  confirmIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmStepTag: {
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 2,
  },
  confirmTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  confirmBody: {
    fontSize: 13,
    lineHeight: 20,
  },
  confirmDangerBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  confirmDangerText: {
    color: '#991B1B',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 20,
  },
  confirmBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
});
