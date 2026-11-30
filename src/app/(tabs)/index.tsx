import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { FlagBadge } from '@/components/FlagBadge';
import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
import {
  type MedicationCelebrationData,
  MedicationCelebrationModal,
} from '@/components/MedicationCelebrationModal';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { VisitSummaryModal } from '@/components/VisitSummaryModal';
import {
  REPORT_TYPE_BADGE_COLORS,
  REPORT_TYPE_LABELS,
  evaluateIndicatorAlert,
  formatIndicatorValue,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_EVENT_COLOR,
  DEFAULT_EVENT_ICON,
  DEFAULT_PROFILE_ID,
  type MedicationStockForecast,
  RECHECK_CATEGORY_LABELS,
  completeRecheckPlanCycle,
  computeEventDayStats,
  computeMedicationStockForecast,
  deleteEvent,
  filterByProfile,
  formatDateStr,
  formatMedicationScheduleSummary,
  formatSlotDosageText,
  getActiveProfileId,
  getAlertRules,
  getLogsForDate,
  getMilestoneHighlightBadge,
  getRecheckPlans,
  isMedicationScheduledOnDate,
  listEvents,
  listMedications,
  listProfiles,
  listReports,
  normalizeProfileId,
  parseValidDateUtc,
  saveEvent,
  saveRecheckPlans,
  setDoseLogStatus,
} from '@/db/database';
import { cancelRecheckReminder, scheduleRecheckReminder } from '@/services/notifications';
import type {
  HealthEvent,
  IndicatorAlertRule,
  MedicationDoseStatus,
  MedicationLog,
  MedicationPlan,
  MemberProfile,
  RecheckPlan,
  ReportWithValues,
} from '@/types/domain';

type EventIconName = React.ComponentProps<typeof Ionicons>['name'];

const EVENT_ICON_OPTIONS: Array<{ name: EventIconName; label: string }> = [
  { name: 'heart', label: '感恩康复' },
  { name: 'sunny', label: '希望新生' },
  { name: 'trophy', label: '结疗通关' },
  { name: 'sparkles', label: '高光时刻' },
  { name: 'leaf', label: '休养恢复' },
  { name: 'ribbon', label: '勇敢纪念' },
  { name: 'medkit', label: '手术治疗' },
  { name: 'pulse', label: '移植出仓' },
  { name: 'happy', label: '宝宝喜事' },
  { name: 'fitness', label: '停药健身' },
  { name: 'star', label: '重要复查' },
  { name: 'calendar', label: '日程节点' },
];

const EVENT_THEME_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#D97706', label: '暖阳金' },
  { hex: '#059669', label: '希望绿' },
  { hex: '#DB2777', label: '温柔粉' },
  { hex: '#7C3AED', label: '守护紫' },
  { hex: '#0284C7', label: '晴空蓝' },
  { hex: '#EA580C', label: '活力橙' },
];

const EVENT_PRESETS: Array<{ title: string; icon: EventIconName; color: string }> = [
  { title: '结疗纪念', icon: 'trophy', color: '#D97706' },
  { title: '移植出仓', icon: 'pulse', color: '#7C3AED' },
  { title: '彻底停药', icon: 'leaf', color: '#059669' },
  { title: '手术日期', icon: 'medkit', color: '#0284C7' },
  { title: '开始治疗', icon: 'ribbon', color: '#EA580C' },
  { title: '宝宝出生', icon: 'happy', color: '#DB2777' },
  { title: '下次大复查', icon: 'star', color: '#0284C7' },
];

interface DoseSlot {
  plan: MedicationPlan;
  time: string;
  status: MedicationDoseStatus;
}

export default function HomeOverviewScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reports, setReports] = useState<ReportWithValues[]>([]);
  const [medications, setMedications] = useState<MedicationPlan[]>([]);
  const [doseSlots, setDoseSlots] = useState<DoseSlot[]>([]);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [alertRules, setAlertRules] = useState<IndicatorAlertRule[]>([]);
  const [recheckPlans, setRecheckPlans] = useState<RecheckPlan[]>([]);
  const [allRecheckPlans, setAllRecheckPlans] = useState<RecheckPlan[]>([]);
  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [celebration, setCelebration] = useState<MedicationCelebrationData | null>(null);

  // Add / Edit Event modal state
  const [eventModalVisible, setEventModalVisible] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editingEventCreatedAt, setEditingEventCreatedAt] = useState<string | undefined>(undefined);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(formatDateStr());
  const [eventNote, setEventNote] = useState('');
  const [eventIcon, setEventIcon] = useState<EventIconName>(DEFAULT_EVENT_ICON as EventIconName);
  const [eventColor, setEventColor] = useState<string>(DEFAULT_EVENT_COLOR);
  const [eventPinned, setEventPinned] = useState(false);
  const [eventFormErrors, setEventFormErrors] = useState<{ title?: string; eventDate?: string }>({});

  const todayStr = formatDateStr();

  const loadOverview = useCallback(async (overrideProfileId?: string) => {
    try {
      const [profileList, storedActiveId] = await Promise.all([
        listProfiles(),
        getActiveProfileId(),
      ]);
      const profId = normalizeProfileId(overrideProfileId ?? storedActiveId);
      setProfiles(profileList);
      setActiveProfileIdState(profId);

      const [repList, medList, logs, eventList, rules, plans] = await Promise.all([
        listReports(profId),
        listMedications(profId),
        getLogsForDate(todayStr),
        listEvents(profId),
        getAlertRules(),
        getRecheckPlans(),
      ]);
      setReports(repList);
      setMedications(medList);
      setEvents(eventList);
      setAlertRules(rules);
      setAllRecheckPlans(plans);
      setRecheckPlans(filterByProfile(plans, profId));

      const logMap = new Map(
        logs.map((l: MedicationLog) => [`${l.planId}_${l.scheduledTime}`, l.status])
      );
      const slots: DoseSlot[] = [];
      for (const plan of medList.filter((m) => isMedicationScheduledOnDate(m, todayStr))) {
        for (const t of plan.timesOfDay) {
          slots.push({
            plan,
            time: t,
            status: logMap.get(`${plan.id}_${t}`) ?? 'none',
          });
        }
      }
      slots.sort((a, b) => a.time.localeCompare(b.time));
      setDoseSlots(slots);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [todayStr]);

  useFocusEffect(
    useCallback(() => {
      loadOverview();
    }, [loadOverview])
  );

  const handleToggleDose = async (slot: DoseSlot) => {
    const nextStatus: MedicationDoseStatus = slot.status === 'taken' ? 'none' : 'taken';
    await setDoseLogStatus(slot.plan.id, todayStr, slot.time, nextStatus);
    const prevTaken = doseSlots.filter((s) => s.status === 'taken').length;
    const totalCount = doseSlots.length;
    await loadOverview();
    if (nextStatus === 'taken') {
      const updatedPlan = (await listMedications(activeProfileId)).find(
        (m) => m.id === slot.plan.id
      );
      const stockForecast = updatedPlan
        ? computeMedicationStockForecast(updatedPlan, todayStr)
        : null;
      setCelebration({
        key: Date.now(),
        medicationName: slot.plan.name,
        dosageText: formatSlotDosageText(slot.plan, slot.time),
        timeStr: slot.time,
        takenCount: Math.min(totalCount, prevTaken + 1),
        totalCount,
        stockHint: stockForecast
          ? stockForecast.isOutOfStock
            ? `余药已为 0 ${stockForecast.unit}，记得补充哦`
            : `剩余 ${stockForecast.remaining} ${stockForecast.unit} · 约可用 ${stockForecast.estimatedDaysLeft} 天`
          : null,
      });
    }
  };

  const openAddEventModal = () => {
    setEditingEventId(null);
    setEditingEventCreatedAt(undefined);
    setEventTitle('');
    setEventDate(todayStr);
    setEventNote('');
    setEventIcon('heart');
    setEventColor('#D97706');
    setEventPinned(events.length === 0);
    setEventFormErrors({});
    setEventModalVisible(true);
  };

  const openEditEventModal = (ev: HealthEvent) => {
    setEditingEventId(ev.id);
    setEditingEventCreatedAt(ev.createdAt);
    setEventTitle(ev.title);
    setEventDate(ev.eventDate);
    setEventNote(ev.note);
    setEventIcon((ev.icon as EventIconName) || (DEFAULT_EVENT_ICON as EventIconName));
    setEventColor(ev.color || DEFAULT_EVENT_COLOR);
    setEventPinned(Boolean(ev.pinned));
    setEventFormErrors({});
    setEventModalVisible(true);
  };

  const handleSaveEvent = async () => {
    const errs: { title?: string; eventDate?: string } = {};
    if (!eventTitle.trim()) {
      errs.title = '请填写事件名称，例如「结疗纪念」或「宝宝出生」';
    }
    if (parseValidDateUtc(eventDate) === null) {
      errs.eventDate = '请按 YYYY-MM-DD 格式填写有效日期，例如 2026-08-11';
    }
    if (Object.keys(errs).length > 0) {
      setEventFormErrors(errs);
      return;
    }
    setEventFormErrors({});
    await saveEvent({
      id: editingEventId ?? undefined,
      profileId: activeProfileId,
      createdAt: editingEventCreatedAt,
      title: eventTitle.trim(),
      eventDate: eventDate.trim(),
      note: eventNote.trim(),
      icon: eventIcon,
      color: eventColor,
      pinned: eventPinned,
    });
    setEventModalVisible(false);
    await loadOverview();
  };

  const handleDeleteEvent = () => {
    if (!editingEventId) return;
    const idToDelete = editingEventId;
    const runDelete = async () => {
      await deleteEvent(idToDelete);
      setEventModalVisible(false);
      await loadOverview();
    };
    if (Platform.OS === 'web') {
      runDelete();
      return;
    }
    Alert.alert('删除事件', `确定删除事件「${eventTitle}」吗？`, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: runDelete },
    ]);
  };

  const handleCompleteRecheckPlan = async (plan: RecheckPlan) => {
    await cancelRecheckReminder(plan.notificationId);
    const updated = completeRecheckPlanCycle(plan, todayStr);
    let newNotifId: string | null = null;
    if (updated.enabled && updated.nextDateStr) {
      newNotifId = await scheduleRecheckReminder({
        title: updated.title,
        dateStr: updated.nextDateStr,
        timeStr: updated.remindTime,
        advanceDays: updated.advanceDays,
        note: updated.note,
      });
    }
    const nextAllList = allRecheckPlans.map((p) =>
      p.id === plan.id ? { ...updated, notificationId: newNotifId } : p
    );
    await saveRecheckPlans(nextAllList);
    setAllRecheckPlans(nextAllList);
    setRecheckPlans(filterByProfile(nextAllList, activeProfileId));
  };

  const previewStats = computeEventDayStats(eventDate, todayStr);

  const latestReport = reports[0];
  const ruleMap = new Map(alertRules.map((r) => [r.code, r]));
  const evaluatedLatestValues =
    latestReport?.values.map((val) => ({
      val,
      evalResult: evaluateIndicatorAlert(
        val.value,
        val.refLow,
        val.refHigh,
        ruleMap.get(val.indicatorCode)
      ),
    })) ?? [];
  const attentionValues = evaluatedLatestValues
    .filter((item) => item.evalResult.isCritical || item.val.flag !== 'normal')
    .sort((a, b) => Number(b.evalResult.isCritical) - Number(a.evalResult.isCritical));
  const criticalCount = evaluatedLatestValues.filter((item) => item.evalResult.isCritical).length;
  const activeRecheckPlans = [...recheckPlans]
    .filter((p) => p.enabled)
    .sort((a, b) =>
      (a.nextDateStr ?? '9999-12-31').localeCompare(b.nextDateStr ?? '9999-12-31')
    );
  const takenCount = doseSlots.filter((s) => s.status === 'taken').length;
  const skippedCount = doseSlots.filter((s) => s.status === 'skipped').length;
  const lowStockMedications = medications
    .map((plan) => ({
      plan,
      forecast: computeMedicationStockForecast(plan, todayStr),
    }))
    .filter(
      (item): item is { plan: MedicationPlan; forecast: MedicationStockForecast } =>
        item.forecast !== null && item.forecast.isLowStock
    );

  const quickActions = [
    {
      label: '导入 PDF',
      sub: '电子检验单',
      icon: 'document-attach-outline' as const,
      color: '#0D9488',
      mode: 'pdf',
    },
    {
      label: '拍照/选图',
      sub: 'AI 识图提取',
      icon: 'camera-outline' as const,
      color: '#0284C7',
      mode: 'image',
    },
    {
      label: '粘贴文本',
      sub: '复制内容识别',
      icon: 'clipboard-outline' as const,
      color: '#7C3AED',
      mode: 'text',
    },
    {
      label: '手动录入',
      sub: '自定义填报',
      icon: 'create-outline' as const,
      color: '#EA580C',
      mode: 'manual',
    },
  ];

  if (loading) {
    return (
      <View style={[styles.centerBox, { backgroundColor: palette.background }]}>
        <ActivityIndicator size="large" color={palette.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadOverview();
          }}
        />
      }>
      {profiles.length > 0 && (
        <ProfileSwitcher
          profiles={profiles}
          activeProfileId={activeProfileId}
          onProfileChange={(nextId) => {
            void loadOverview(nextId);
          }}
        />
      )}

      {/* Hero banner */}
      <View style={[styles.heroCard, { backgroundColor: palette.primary }]}>
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.heroDate}>{todayStr}</Text>
            <Text style={styles.heroTitle}>
              {profiles.find((p) => p.id === activeProfileId)?.name ?? '本人'} · 健康检验与用药档案
            </Text>
          </View>
          <View style={styles.heroCountBox}>
            <Text style={styles.heroCountNum}>{reports.length}</Text>
            <Text style={styles.heroCountLabel}>份检验记录</Text>
          </View>
        </View>
        <Text style={styles.heroSub}>
          支持血常规、肝肾功、凝血报告分类解析、趋势追踪与每日用药打卡
        </Text>
      </View>

      {/* Milestone / Event Spotlight Showcase (Prominent Hero Position) */}
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="sparkles" size={18} color="#D97706" />
          <Text style={[styles.sectionTitle, { color: palette.text }]}>里程碑与重要事件</Text>
        </View>
        <Pressable
          onPress={openAddEventModal}
          style={[styles.smallAddBtn, { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B' }]}>
          <Ionicons name="add" size={15} color="#B45309" />
          <Text style={[styles.smallBtnText, { color: '#B45309' }]}>记录里程碑</Text>
        </Pressable>
      </View>

      {events.length === 0 ? (
        <Pressable
          onPress={openAddEventModal}
          style={[
            styles.milestoneEmptyCard,
            { backgroundColor: '#FFFBEB', borderColor: '#FCD34D' },
          ]}>
          <View style={[styles.milestoneEmptyIcon, { backgroundColor: '#FDE68A' }]}>
            <Ionicons name="heart" size={24} color="#D97706" />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: '#92400E' }}>
              点亮你的第一个康复 / 生活里程碑
            </Text>
            <Text style={{ fontSize: 12, color: '#B45309', lineHeight: 17 }}>
              记下结疗日、出仓日、停药日、宝宝出生或重要纪念日，每次打开都能看见走过的每一步。
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#D97706" />
        </Pressable>
      ) : (
        <View style={{ gap: 10 }}>
          {events.map((ev) => {
            const stats = computeEventDayStats(ev.eventDate, todayStr);
            const accent = ev.color || DEFAULT_EVENT_COLOR;
            const iconName = (ev.icon as EventIconName) || (DEFAULT_EVENT_ICON as EventIconName);
            const milestoneBadge = stats
              ? getMilestoneHighlightBadge(stats.days, stats.isFuture, stats.isToday)
              : null;

            return (
              <Pressable
                key={ev.id}
                onPress={() => openEditEventModal(ev)}
                style={({ pressed }) => [
                  styles.milestoneSpotlightCard,
                  {
                    backgroundColor: palette.card,
                    borderColor: `${accent}55`,
                    borderLeftColor: accent,
                    opacity: pressed ? 0.9 : 1,
                  },
                ]}>
                <View style={[styles.milestoneGlowBg, { backgroundColor: `${accent}12` }]} />
                <View style={[styles.milestoneIconWrap, { backgroundColor: accent }]}>
                  <Ionicons name={iconName} size={23} color="#FFFFFF" />
                </View>

                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={[styles.milestoneTitle, { color: palette.text }]} numberOfLines={1}>
                      {ev.title}
                    </Text>
                    {ev.pinned ? (
                      <View style={[styles.milestoneTag, { backgroundColor: `${accent}20` }]}>
                        <Ionicons name="pin" size={10} color={accent} />
                        <Text style={{ fontSize: 10, fontWeight: '800', color: accent }}>置顶</Text>
                      </View>
                    ) : null}
                    {milestoneBadge ? (
                      <View style={[styles.milestoneTag, { backgroundColor: '#FEF3C7' }]}>
                        <Ionicons name="sparkles" size={10} color="#B45309" />
                        <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>
                          {milestoneBadge}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <Text style={[styles.milestoneMeta, { color: palette.textSecondary }]}>
                    {ev.eventDate}
                    {stats?.approxText ? ` · ${stats.approxText}` : ''}
                  </Text>
                  {ev.note ? (
                    <Text style={[styles.milestoneNote, { color: palette.textMuted }]} numberOfLines={2}>
                      {ev.note}
                    </Text>
                  ) : null}
                </View>

                <View
                  style={[
                    styles.milestoneDayCounterBox,
                    { backgroundColor: `${accent}16`, borderColor: `${accent}40` },
                  ]}>
                  {stats ? (
                    stats.isToday ? (
                      <Text style={[styles.milestoneDayNum, { color: accent, fontSize: 14 }]}>
                        就是今天
                      </Text>
                    ) : (
                      <>
                        <Text style={[styles.milestoneDayPrefix, { color: accent }]}>
                          {stats.isFuture ? '距离还有' : '已经走过'}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 2 }}>
                          <Text style={[styles.milestoneDayNum, { color: accent }]}>
                            {stats.days}
                          </Text>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: accent }}>天</Text>
                        </View>
                      </>
                    )
                  ) : (
                    <Text style={{ fontSize: 12, color: palette.textMuted }}>--</Text>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Today's Medication Summary (Elevated Top Position) */}
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="medkit" size={17} color={palette.primary} />
          <Text style={[styles.sectionTitle, { color: palette.text }]}>今日用药计划与打卡</Text>
        </View>
        <Pressable onPress={() => router.push('/(tabs)/medications')}>
          <Text style={[styles.linkText, { color: palette.primary }]}>管理计划 →</Text>
        </Pressable>
      </View>

      <View
        style={[
          styles.card,
          {
            backgroundColor: palette.card,
            borderColor: doseSlots.length > 0 ? palette.primarySoft : palette.border,
            borderWidth: doseSlots.length > 0 ? 1.5 : 1,
          },
        ]}>
        {lowStockMedications.length > 0 ? (
          <Pressable
            onPress={() => router.push('/(tabs)/medications')}
            style={[
              styles.lowStockBox,
              { backgroundColor: palette.highSoft, borderColor: palette.high },
            ]}>
            <Ionicons name="alert-circle-outline" size={18} color={palette.high} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: palette.high }}>
                余药即将不足（{lowStockMedications.length} 项）
              </Text>
              {lowStockMedications.map(({ plan, forecast }) => (
                <Text key={plan.id} style={{ fontSize: 12, color: palette.text }}>
                  「{plan.name}」
                  {forecast.isOutOfStock
                    ? `余量已为 0 ${forecast.unit}，请及时补充`
                    : `余 ${forecast.remaining} ${forecast.unit}（约可用 ${forecast.estimatedDaysLeft} 天，${forecast.runOutDateStr ?? ''} 用完）`}
                </Text>
              ))}
            </View>
            <Ionicons name="chevron-forward" size={15} color={palette.high} />
          </Pressable>
        ) : null}

        {doseSlots.length === 0 ? (
          <View style={styles.emptyInline}>
            <Text style={[styles.emptyInlineText, { color: palette.textSecondary }]}>
              今日暂无按计划应服用的药物
            </Text>
            <Pressable
              onPress={() => router.push('/(tabs)/medications')}
              style={[styles.smallBtn, { backgroundColor: palette.primarySoft }]}>
              <Text style={[styles.smallBtnText, { color: palette.primaryDark }]}>去添加</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.progressHeader}>
              <Text style={[styles.progressLabel, { color: palette.textSecondary }]}>
                已服用 {takenCount} / {doseSlots.length} 次
                {skippedCount > 0 ? `（跳过 ${skippedCount} 次）` : ''}
              </Text>
              <Text style={[styles.progressPct, { color: palette.primary }]}>
                {Math.round((takenCount / doseSlots.length) * 100)}%
              </Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: palette.cardAlt }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: palette.primary,
                    width: `${Math.round((takenCount / doseSlots.length) * 100)}%`,
                  },
                ]}
              />
            </View>
            <View style={styles.slotList}>
              {doseSlots.map((slot) => {
                const isTaken = slot.status === 'taken';
                const isSkipped = slot.status === 'skipped';
                const stockForecast = computeMedicationStockForecast(slot.plan, todayStr);
                return (
                  <Pressable
                    key={`${slot.plan.id}_${slot.time}`}
                    onPress={() => handleToggleDose(slot)}
                    style={[
                      styles.slotRow,
                      {
                        backgroundColor: isTaken
                          ? palette.normalSoft
                          : isSkipped
                            ? palette.lowSoft
                            : palette.cardAlt,
                        borderColor: isTaken
                          ? palette.normal
                          : isSkipped
                            ? palette.low
                            : palette.border,
                      },
                    ]}>
                    <Ionicons
                      name={
                        isTaken
                          ? 'checkmark-circle'
                          : isSkipped
                            ? 'remove-circle-outline'
                            : 'ellipse-outline'
                      }
                      size={22}
                      color={
                        isTaken ? palette.normal : isSkipped ? palette.low : palette.textMuted
                      }
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.slotMedName,
                          {
                            color: palette.text,
                            textDecorationLine: isTaken ? 'line-through' : 'none',
                          },
                        ]}>
                        {slot.plan.name}
                      </Text>
                      <Text style={[styles.slotMeta, { color: palette.textSecondary }]}>
                        {slot.time} · {formatSlotDosageText(slot.plan, slot.time)} ·{' '}
                        {formatMedicationScheduleSummary(slot.plan)}
                        {stockForecast ? ` · 余 ${stockForecast.remaining}${stockForecast.unit}` : ''}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '600',
                        color: isTaken
                          ? palette.normal
                          : isSkipped
                            ? palette.low
                            : palette.primary,
                      }}>
                      {isTaken ? '已服用' : isSkipped ? '已跳过' : '点击打卡'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </View>

      {/* Multi-item Recheck Schedule */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>定期复查计划</Text>
        <Pressable onPress={() => router.push('/recheck-plans')}>
          <Text style={[styles.linkText, { color: palette.primary }]}>
            {activeRecheckPlans.length > 0 ? `管理 (${activeRecheckPlans.length}) →` : '管理计划 →'}
          </Text>
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        {activeRecheckPlans.length === 0 ? (
          <View style={styles.emptyInline}>
            <Text style={[styles.emptyInlineText, { color: palette.textSecondary, flex: 1 }]}>
              可分项目设置血常规、肝肾功、血药浓度、骨穿或门诊等不同周期复查提醒
            </Text>
            <Pressable
              onPress={() => router.push('/recheck-plans')}
              style={[styles.smallBtn, { backgroundColor: palette.primarySoft }]}>
              <Text style={[styles.smallBtnText, { color: palette.primaryDark }]}>去设置</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.slotList}>
            {activeRecheckPlans.slice(0, 3).map((plan) => {
              const stats = plan.nextDateStr
                ? computeEventDayStats(plan.nextDateStr, todayStr)
                : null;
              const isOverdue = Boolean(stats && !stats.isFuture && !stats.isToday);
              return (
                <View
                  key={plan.id}
                  style={[
                    styles.recheckRow,
                    {
                      backgroundColor: isOverdue ? palette.highSoft : palette.cardAlt,
                      borderColor: isOverdue ? palette.high : palette.border,
                    },
                  ]}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.recheckRowTop}>
                      <View style={[styles.recheckCatTag, { backgroundColor: palette.primarySoft }]}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: palette.primaryDark }}>
                          {RECHECK_CATEGORY_LABELS[plan.category]}
                        </Text>
                      </View>
                      <Text style={[styles.slotMedName, { color: palette.text }]} numberOfLines={1}>
                        {plan.title}
                      </Text>
                    </View>
                    <Text style={[styles.slotMeta, { color: palette.textSecondary }]}>
                      {plan.nextDateStr ?? '未定日期'} ·{' '}
                      {stats
                        ? stats.isToday
                          ? '今天复查'
                          : isOverdue
                            ? `逾期 ${stats.days} 天`
                            : `还有 ${stats.days} 天`
                        : '--'}
                      {plan.mode === 'recurring' && plan.intervalDays
                        ? ` · 每 ${plan.intervalDays} 天`
                        : ' · 单次'}
                    </Text>
                    {plan.note ? (
                      <Text style={{ fontSize: 11, color: palette.low }} numberOfLines={1}>
                        注意：{plan.note}
                      </Text>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => void handleCompleteRecheckPlan(plan)}
                    style={[
                      styles.recheckDoneBtn,
                      { backgroundColor: palette.normalSoft, borderColor: palette.normal },
                    ]}>
                    <Ionicons name="checkmark" size={14} color={palette.normal} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: palette.normal }}>
                      {plan.mode === 'recurring' ? '完成顺延' : '完成'}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
            {activeRecheckPlans.length > 3 ? (
              <Pressable
                onPress={() => router.push('/recheck-plans')}
                style={{ alignItems: 'center', paddingTop: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primary }}>
                  查看全部 {activeRecheckPlans.length} 项复查计划 →
                </Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </View>

      {/* Quick Actions */}
      <Text style={[styles.sectionTitle, { color: palette.text }]}>快速记录检验单</Text>
      <View style={styles.actionsGrid}>
        {quickActions.map((act) => (
          <Pressable
            key={act.mode}
            onPress={() => router.push({ pathname: '/import-report', params: { mode: act.mode } })}
            style={({ pressed }) => [
              styles.actionCard,
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
                opacity: pressed ? 0.8 : 1,
              },
            ]}>
            <View style={[styles.actionIconWrap, { backgroundColor: `${act.color}18` }]}>
              <Ionicons name={act.icon} size={22} color={act.color} />
            </View>
            <Text style={[styles.actionLabel, { color: palette.text }]}>{act.label}</Text>
            <Text style={[styles.actionSub, { color: palette.textMuted }]}>{act.sub}</Text>
          </Pressable>
        ))}
      </View>

      {/* Latest Report Card */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>最近一次检验报告</Text>
        <Pressable onPress={() => router.push('/(tabs)/trends')}>
          <Text style={[styles.linkText, { color: palette.primary }]}>查看趋势图 →</Text>
        </Pressable>
      </View>

      <View style={styles.visitToolsRow}>
        <Pressable
          onPress={() => router.push('/compare-reports')}
          style={[styles.visitToolBtn, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Ionicons name="git-compare-outline" size={16} color={palette.primary} />
          <Text style={[styles.visitToolText, { color: palette.text }]}>多期报告对比</Text>
        </Pressable>
        <Pressable
          onPress={() => setSummaryOpen(true)}
          style={[
            styles.visitToolBtn,
            { backgroundColor: palette.primarySurface, borderColor: palette.primary },
          ]}>
          <Ionicons name="document-text-outline" size={16} color={palette.primaryDark} />
          <Text style={[styles.visitToolText, { color: palette.primaryDark }]}>一键问诊摘要</Text>
        </Pressable>
      </View>

      {latestReport ? (
        <Pressable
          onPress={() => router.push(`/report/${latestReport.id}`)}
          style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.reportTop}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Text style={[styles.reportHosp, { color: palette.text }]}>
                  {latestReport.hospitalName}
                </Text>
                <View
                  style={{
                    backgroundColor:
                      REPORT_TYPE_BADGE_COLORS[normalizeReportType(latestReport.reportType)].bg,
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                    borderRadius: 999,
                  }}>
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '700',
                      color:
                        REPORT_TYPE_BADGE_COLORS[normalizeReportType(latestReport.reportType)].text,
                    }}>
                    {REPORT_TYPE_LABELS[normalizeReportType(latestReport.reportType)]}
                  </Text>
                </View>
              </View>
              <Text style={[styles.reportDate, { color: palette.textSecondary }]}>
                检查日期：{latestReport.reportDate} · 共 {latestReport.values.length} 项指标
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={palette.textMuted} />
          </View>

          {attentionValues.length === 0 ? (
            <View style={[styles.allNormalBox, { backgroundColor: palette.normalSoft }]}>
              <Ionicons name="checkmark-circle-outline" size={18} color={palette.normal} />
              <Text style={{ color: palette.normal, fontWeight: '600', fontSize: 13 }}>
                本次已记录指标均在正常参考范围内
              </Text>
            </View>
          ) : (
            <View style={styles.abnormalWrap}>
              <View style={styles.abnormalHeaderRow}>
                <Text style={[styles.abnormalHint, { color: palette.textSecondary }]}>
                  需关注指标（{attentionValues.length} 项）：
                </Text>
                {criticalCount > 0 ? (
                  <View style={styles.criticalPill}>
                    <Ionicons name="warning-outline" size={12} color="#FFFFFF" />
                    <Text style={styles.criticalPillText}>触发个人警戒线 {criticalCount} 项</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.abnormalGrid}>
                {attentionValues.slice(0, 4).map(({ val, evalResult }) => (
                  <View
                    key={val.id}
                    style={[
                      styles.abnormalItem,
                      {
                        backgroundColor: evalResult.isCritical
                          ? 'rgba(220, 38, 38, 0.08)'
                          : palette.cardAlt,
                        borderColor: evalResult.isCritical ? '#DC2626' : palette.border,
                        borderWidth: evalResult.isCritical ? 1.5 : 1,
                      },
                    ]}>
                    <View style={styles.abnormalItemTop}>
                      <Text style={[styles.abnormalCode, { color: palette.textSecondary }]}>
                        {val.indicatorName}
                      </Text>
                      <FlagBadge
                        flag={val.flag}
                        critical={evalResult.isCritical}
                        criticalDirection={evalResult.criticalReason}
                        compact
                      />
                    </View>
                    <Text
                      style={[
                        styles.abnormalVal,
                        { color: evalResult.isCritical ? '#DC2626' : palette.text },
                      ]}>
                      {formatIndicatorValue(val.value, val.indicatorCode)}{' '}
                      <Text style={{ fontSize: 11, color: palette.textMuted }}>{val.unit}</Text>
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </Pressable>
      ) : (
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.emptyInlineText, { color: palette.textSecondary }]}>
            还没有血常规报告，点击上方「导入 PDF」开始记录吧。
          </Text>
        </View>
      )}

      <MedicalDisclaimer />

      <VisitSummaryModal
        visible={summaryOpen}
        onClose={() => setSummaryOpen(false)}
        reports={reports}
        medications={medications}
        events={events}
      />

      <MedicationCelebrationModal data={celebration} onDismiss={() => setCelebration(null)} />

      {/* Add / Edit Event Modal */}
      <Modal visible={eventModalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                {editingEventId ? '编辑事件记录' : '添加事件记录'}
              </Text>
              <Pressable onPress={() => setEventModalVisible(false)}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

            <FormErrorSummary
              errors={Object.values(eventFormErrors).filter((v): v is string => Boolean(v))}
            />

            <ScrollView contentContainerStyle={styles.modalBody}>
              {/* Live Milestone Preview */}
              <View
                style={[
                  styles.milestoneSpotlightCard,
                  {
                    backgroundColor: palette.cardAlt,
                    borderColor: `${eventColor}55`,
                    borderLeftColor: eventColor,
                  },
                ]}>
                <View style={[styles.milestoneIconWrap, { backgroundColor: eventColor }]}>
                  <Ionicons name={eventIcon} size={22} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.milestoneTitle, { color: palette.text }]} numberOfLines={1}>
                    {eventTitle.trim() || '里程碑预览'}
                  </Text>
                  <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                    {previewStats
                      ? `${eventDate} · ${previewStats.summaryText}${previewStats.approxText ? ` (${previewStats.approxText})` : ''}`
                      : '请输入有效的 YYYY-MM-DD 日期'}
                  </Text>
                </View>
              </View>

              {!editingEventId && (
                <>
                  <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                    常用节点一键填充（自动匹配图标与配色）
                  </Text>
                  <View style={styles.presetRow}>
                    {EVENT_PRESETS.map((preset) => {
                      const active = eventTitle === preset.title;
                      return (
                        <Pressable
                          key={preset.title}
                          onPress={() => {
                            setEventTitle(preset.title);
                            setEventIcon(preset.icon);
                            setEventColor(preset.color);
                            setEventFormErrors((p) => ({ ...p, title: undefined }));
                          }}
                          style={[
                            styles.presetChip,
                            {
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 5,
                              backgroundColor: active ? `${preset.color}18` : palette.cardAlt,
                              borderColor: active ? preset.color : palette.border,
                            },
                          ]}>
                          <Ionicons name={preset.icon} size={13} color={preset.color} />
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: active ? preset.color : palette.text,
                            }}>
                            {preset.title}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}

              <FormLabel label="事件名称" required />
              <TextInput
                value={eventTitle}
                onChangeText={(t) => {
                  setEventTitle(t);
                  setEventFormErrors((p) => ({ ...p, title: undefined }));
                }}
                placeholder="例如：结疗纪念、彻底停药、宝宝出生"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: eventFormErrors.title ? palette.high : palette.border,
                    borderWidth: eventFormErrors.title ? 1.5 : 1,
                  },
                ]}
              />
              <FieldErrorText error={eventFormErrors.title} />

              <FormLabel label="选择事件图标" />
              <View style={styles.iconPickerGrid}>
                {EVENT_ICON_OPTIONS.map((opt) => {
                  const selected = eventIcon === opt.name;
                  return (
                    <Pressable
                      key={opt.name}
                      onPress={() => setEventIcon(opt.name)}
                      style={[
                        styles.iconChoiceItem,
                        {
                          backgroundColor: selected ? `${eventColor}18` : palette.cardAlt,
                          borderColor: selected ? eventColor : palette.border,
                        },
                      ]}>
                      <Ionicons
                        name={opt.name}
                        size={20}
                        color={selected ? eventColor : palette.textSecondary}
                      />
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: selected ? '800' : '600',
                          color: selected ? eventColor : palette.textSecondary,
                        }}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <FormLabel label="卡片主题颜色" />
              <View style={styles.colorSwatchesRow}>
                {EVENT_THEME_COLORS.map((c) => {
                  const selected = eventColor === c.hex;
                  return (
                    <Pressable
                      key={c.hex}
                      onPress={() => setEventColor(c.hex)}
                      style={[
                        styles.colorSwatchPill,
                        {
                          backgroundColor: selected ? `${c.hex}18` : palette.cardAlt,
                          borderColor: selected ? c.hex : palette.border,
                        },
                      ]}>
                      <View style={[styles.colorSwatchDot, { backgroundColor: c.hex }]} />
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: selected ? '800' : '600',
                          color: selected ? c.hex : palette.textSecondary,
                        }}>
                        {c.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <FormLabel label="事件日期" required hint="(YYYY-MM-DD)" />
              <View style={styles.dateInputRow}>
                <TextInput
                  value={eventDate}
                  onChangeText={(t) => {
                    setEventDate(t);
                    setEventFormErrors((p) => ({ ...p, eventDate: undefined }));
                  }}
                  placeholder="2026-08-11"
                  placeholderTextColor={palette.textMuted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      color: palette.text,
                      borderColor: eventFormErrors.eventDate ? palette.high : palette.border,
                      borderWidth: eventFormErrors.eventDate ? 1.5 : 1,
                    },
                  ]}
                />
                <Pressable
                  onPress={() => {
                    setEventDate(todayStr);
                    setEventFormErrors((p) => ({ ...p, eventDate: undefined }));
                  }}
                  style={[styles.todayChipBtn, { backgroundColor: palette.primarySoft }]}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                    设为今天
                  </Text>
                </Pressable>
              </View>
              <FieldErrorText error={eventFormErrors.eventDate} />

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>感想 / 备注（可选）</Text>
              <TextInput
                value={eventNote}
                onChangeText={setEventNote}
                placeholder="写一句鼓励自己的话，或记录医院/治疗阶段"
                placeholderTextColor={palette.textMuted}
                style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              />

              <View
                style={[
                  styles.pinToggleRow,
                  { backgroundColor: palette.cardAlt, borderColor: palette.border },
                ]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: palette.text }}>
                    置顶显示在最上方
                  </Text>
                  <Text style={{ fontSize: 11, color: palette.textMuted }}>
                    打开应用第一眼即可看到这个纪念日
                  </Text>
                </View>
                <Switch
                  value={eventPinned}
                  onValueChange={setEventPinned}
                  trackColor={{ false: palette.border, true: `${eventColor}66` }}
                  thumbColor={eventPinned ? eventColor : '#F8FAFC'}
                />
              </View>

              <Pressable
                onPress={handleSaveEvent}
                style={[styles.modalSaveBtn, { backgroundColor: eventColor }]}>
                <Text style={styles.modalSaveBtnText}>
                  {editingEventId ? '保存修改' : '添加里程碑'}
                </Text>
              </Pressable>

              {editingEventId ? (
                <Pressable
                  onPress={handleDeleteEvent}
                  style={[styles.modalDeleteBtn, { backgroundColor: palette.highSoft }]}>
                  <Text style={{ color: palette.high, fontSize: 14, fontWeight: '700' }}>
                    删除此事件
                  </Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  heroCard: {
    borderRadius: 18,
    padding: 18,
    gap: 10,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroDate: { color: 'rgba(255,255,255,0.82)', fontSize: 12, fontWeight: '600' },
  heroTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginTop: 2 },
  heroCountBox: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  heroCountNum: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  heroCountLabel: { color: 'rgba(255,255,255,0.9)', fontSize: 11 },
  heroSub: { color: 'rgba(255,255,255,0.9)', fontSize: 13, lineHeight: 19 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  linkText: { fontSize: 13, fontWeight: '600' },
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  actionCard: {
    width: '48.5%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  actionIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  actionLabel: { fontSize: 15, fontWeight: '700' },
  actionSub: { fontSize: 12 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  emptyInline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  emptyInlineText: { fontSize: 13 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  smallBtnText: { fontSize: 12, fontWeight: '700' },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  progressLabel: { fontSize: 13, fontWeight: '600' },
  progressPct: { fontSize: 14, fontWeight: '800' },
  progressTrack: { height: 7, borderRadius: 999, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 999 },
  slotList: { gap: 8 },
  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  slotMedName: { fontSize: 14, fontWeight: '700' },
  slotMeta: { fontSize: 12, marginTop: 2 },
  reportTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reportHosp: { fontSize: 15, fontWeight: '700' },
  reportDate: { fontSize: 12, marginTop: 3 },
  allNormalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
  },
  abnormalWrap: { gap: 8 },
  abnormalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  abnormalHint: { fontSize: 12, fontWeight: '600' },
  criticalPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DC2626',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  criticalPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  recheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  recheckRowTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  recheckCatTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  recheckDoneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  lowStockBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  abnormalGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  abnormalItem: {
    width: '48.5%',
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  abnormalItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  abnormalCode: { fontSize: 12, flex: 1 },
  abnormalVal: { fontSize: 16, fontWeight: '800' },
  smallAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  eventIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventNote: { fontSize: 11, marginTop: 2 },
  eventDaysPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'center',
    minWidth: 74,
  },
  eventDaysPrefix: { fontSize: 10, fontWeight: '600' },
  eventDaysNum: { fontSize: 15, fontWeight: '800' },
  milestoneEmptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  milestoneEmptyIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  milestoneSpotlightCard: {
    position: 'relative',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1.2,
    borderLeftWidth: 5,
    padding: 14,
  },
  milestoneGlowBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  milestoneIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  milestoneTitle: { fontSize: 16, fontWeight: '800' },
  milestoneTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  milestoneMeta: { fontSize: 12, fontWeight: '600' },
  milestoneNote: { fontSize: 12, lineHeight: 16 },
  milestoneDayCounterBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: 78,
  },
  milestoneDayPrefix: { fontSize: 10, fontWeight: '700' },
  milestoneDayNum: { fontSize: 22, fontWeight: '900' },
  iconPickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconChoiceItem: {
    width: '23%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.2,
  },
  colorSwatchesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  colorSwatchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  colorSwatchDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  pinToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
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
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalBody: { gap: 10, paddingBottom: 24 },
  fieldLabel: { fontSize: 12, fontWeight: '700', marginTop: 4 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  dateInputRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  todayChipBtn: { paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  previewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  modalSaveBtn: {
    marginTop: 8,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalSaveBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  modalDeleteBtn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  visitToolsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  visitToolBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  visitToolText: { fontSize: 13, fontWeight: '700' },
});
