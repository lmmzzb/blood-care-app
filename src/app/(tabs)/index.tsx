import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';

import { DatePickerField } from '@/components/DateTimePickerField';
import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
import { FluidIoQuickModal } from '@/components/FluidIoQuickModal';
import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';
import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
import {
  type MedicationCelebrationData,
  MedicationCelebrationModal,
} from '@/components/MedicationCelebrationModal';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { IO_CATEGORY_META_LIST } from '@/constants/ioCategories';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_EVENT_COLOR,
  DEFAULT_EVENT_ICON,
  DEFAULT_IO_RETENTION_DAYS,
  DEFAULT_PROFILE_ID,
  MEDICAL_INTERVENTION_LABELS,
  MEDICATION_MEAL_TAG_LABELS,
  type MedicationStockForecast,
  RECHECK_CATEGORY_LABELS,
  completeRecheckPlanCycle,
  computeEventDayStats,
  computeMedicationStockForecast,
  computeTreatmentCourseStatus,
  deleteEvent,
  evaluateBloodDrawHoldWarning,
  filterByProfile,
  formatDateStr,
  formatIoAmount,
  formatMedicationScheduleSummary,
  formatSlotDosageText,
  getActiveProfileId,
  getIoCardCollapsed,
  getIoRetentionDays,
  getLogsForDate,
  getMilestoneHighlightBadge,
  getRecheckPlans,
  isMedicationScheduledOnDate,
  listEvents,
  listFluidIoLogs,
  listHealthLogs,
  listMedications,
  listProfiles,
  listReports,
  listRestingCycleMedications,
  listTreatmentCourses,
  normalizeProfileId,
  parseValidDateUtc,
  saveEvent,
  saveRecheckPlans,
  setDoseLogStatus,
  setIoCardCollapsed,
  subscribeActiveProfileChange,
  summarizeIoLogsForDate,
} from '@/db/database';
import { cancelRecheckReminder, scheduleRecheckReminder } from '@/services/notifications';
import type {
  DailyHealthLog,
  FluidIoLog,
  HealthEvent,
  IoCategory,
  IoRetentionDays,
  MedicationDoseStatus,
  MedicationLog,
  MedicationPlan,
  MemberProfile,
  RecheckPlan,
  TreatmentCourse,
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

function normalizeEventColor(color?: string): string {
  return (color?.trim() || DEFAULT_EVENT_COLOR).toUpperCase();
}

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
  const [reportsCount, setReportsCount] = useState(0);
  const [medications, setMedications] = useState<MedicationPlan[]>([]);
  const [doseSlots, setDoseSlots] = useState<DoseSlot[]>([]);
  const [todayLogsState, setTodayLogsState] = useState<MedicationLog[]>([]);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [healthLogs, setHealthLogs] = useState<DailyHealthLog[]>([]);
  const [fluidIoLogs, setFluidIoLogs] = useState<FluidIoLog[]>([]);
  const [ioRetentionDays, setIoRetentionDaysState] = useState<IoRetentionDays>(
    DEFAULT_IO_RETENTION_DAYS
  );
  const [ioCardCollapsed, setIoCardCollapsedState] = useState(false);
  const [ioModalVisible, setIoModalVisible] = useState(false);
  const [ioModalCategory, setIoModalCategory] = useState<IoCategory>('liquid_drink');
  const [recheckPlans, setRecheckPlans] = useState<RecheckPlan[]>([]);
  const [allRecheckPlans, setAllRecheckPlans] = useState<RecheckPlan[]>([]);
  const [treatmentCourses, setTreatmentCourses] = useState<TreatmentCourse[]>([]);
  const [coursesCollapsed, setCoursesCollapsed] = useState(false);
  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);
  const [celebration, setCelebration] = useState<MedicationCelebrationData | null>(null);
  const [expandedMedTimes, setExpandedMedTimes] = useState<Record<string, boolean>>({});
  const [selectedEventColor, setSelectedEventColor] = useState<'all' | string>('all');
  const prevProfileIdRef = useRef<string>(DEFAULT_PROFILE_ID);

  // Add / Edit Event modal state
  const eventModalScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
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

  const loadOverview = useCallback(
    async (overrideProfileId?: string) => {
      try {
        const [profileList, storedActiveId] = await Promise.all([
          listProfiles(),
          getActiveProfileId(),
        ]);
        const profId = normalizeProfileId(overrideProfileId ?? storedActiveId);
        if (prevProfileIdRef.current !== profId) {
          prevProfileIdRef.current = profId;
          setSelectedEventColor('all');
        }
        setProfiles(profileList);
        setActiveProfileIdState(profId);

        const [repList, medList, logs, eventList, hLogList, ioList, ioCollapsed, ioRetDays, plans, courseList] =
          await Promise.all([
            listReports(profId),
            listMedications(profId),
            getLogsForDate(todayStr),
            listEvents(profId),
            listHealthLogs(profId),
            listFluidIoLogs(profId),
            getIoCardCollapsed(),
            getIoRetentionDays(),
            getRecheckPlans(),
            listTreatmentCourses(profId),
          ]);
        setReportsCount(repList.length);
        setMedications(medList);
        setTodayLogsState(logs);
        setEvents(eventList);
        setHealthLogs(hLogList);
        setFluidIoLogs(ioList);
        setIoCardCollapsedState(ioCollapsed);
        setIoRetentionDaysState(ioRetDays);
        setAllRecheckPlans(plans);
        setRecheckPlans(filterByProfile(plans, profId));
        setTreatmentCourses(courseList);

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
    },
    [todayStr]
  );

  useFocusEffect(
    useCallback(() => {
      void loadOverview();
    }, [loadOverview])
  );

  useEffect(() => {
    return subscribeActiveProfileChange((nextId) => {
      void loadOverview(nextId);
    });
  }, [loadOverview]);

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

  const handleSkipDose = async (slot: DoseSlot) => {
    const nextStatus: MedicationDoseStatus = slot.status === 'skipped' ? 'none' : 'skipped';
    await setDoseLogStatus(slot.plan.id, todayStr, slot.time, nextStatus);
    await loadOverview();
  };

  const handleBatchCompleteHomeTimeGroup = async (timeStr: string, groupSlots: DoseSlot[]) => {
    const pending = groupSlots.filter((s) => s.status === 'none');
    if (pending.length === 0) return;
    const prevTaken = doseSlots.filter((s) => s.status === 'taken').length;
    const totalCount = doseSlots.length;
    for (const slot of pending) {
      await setDoseLogStatus(slot.plan.id, todayStr, slot.time, 'taken');
    }
    await loadOverview();
    setCelebration({
      key: Date.now(),
      medicationName:
        pending.length === 1 ? pending[0].plan.name : `${timeStr} 时段 ${pending.length} 种药物`,
      dosageText:
        pending.length === 1
          ? formatSlotDosageText(pending[0].plan, timeStr)
          : pending.map((s) => s.plan.name).join('、'),
      timeStr,
      takenCount: Math.min(totalCount, prevTaken + pending.length),
      totalCount,
      stockHint: null,
    });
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
      errs.eventDate = '请选择有效的事件日期';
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
    const savedColorHex = normalizeEventColor(eventColor);
    setSelectedEventColor((prev) =>
      prev !== 'all' && prev !== savedColorHex ? 'all' : prev
    );
    setEventModalVisible(false);
    await loadOverview();
  };

  const handleDeleteEvent = () => {
    if (!editingEventId) return;
    const idToDelete = editingEventId;
    const runDelete = async () => {
      await deleteEvent(idToDelete);
      const deletedColorHex = normalizeEventColor(
        events.find((ev) => ev.id === idToDelete)?.color
      );
      const hasOtherSameColor = events.some(
        (ev) => ev.id !== idToDelete && normalizeEventColor(ev.color) === deletedColorHex
      );
      if (!hasOtherSameColor) {
        setSelectedEventColor((prev) => (prev === deletedColorHex ? 'all' : prev));
      }
      setEventModalVisible(false);
      await loadOverview();
    };
    if (Platform.OS === 'web') {
      void runDelete();
      return;
    }
    Alert.alert('删除事件', `确定删除事件「${eventTitle}」吗？`, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => void runDelete() },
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

  const activeRecheckPlans = [...recheckPlans]
    .filter((p) => p.enabled)
    .sort((a, b) =>
      (a.nextDateStr ?? '9999-12-31').localeCompare(b.nextDateStr ?? '9999-12-31')
    );
  const highlightedCourse =
    treatmentCourses.find((c) => computeTreatmentCourseStatus(c, todayStr).phase === 'active') ??
    treatmentCourses[0] ??
    null;
  const highlightedCourseStatus = highlightedCourse
    ? computeTreatmentCourseStatus(highlightedCourse, todayStr)
    : null;
  const takenCount = doseSlots.filter((s) => s.status === 'taken').length;
  const skippedCount = doseSlots.filter((s) => s.status === 'skipped').length;
  const bloodDrawHoldWarning = evaluateBloodDrawHoldWarning({
    medications,
    recheckPlans,
    todayLogs: todayLogsState,
    todayStr,
  });
  const restingCycleMeds = listRestingCycleMedications(medications, todayStr);
  const groupedHomeSlots = (() => {
    const map = new Map<string, DoseSlot[]>();
    for (const s of doseSlots) {
      const arr = map.get(s.time) ?? [];
      arr.push(s);
      map.set(s.time, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([time, items]) => ({ time, items }));
  })();
  const todayCareLog = healthLogs.find((h) => h.dateStr === todayStr) ?? null;
  const todayIoSummary = summarizeIoLogsForDate(fluidIoLogs, todayStr);
  const handleToggleIoCardCollapsed = async () => {
    const next = !ioCardCollapsed;
    setIoCardCollapsedState(next);
    await setIoCardCollapsed(next);
  };
  const openHomeQuickIo = (cat: IoCategory) => {
    setIoModalCategory(cat);
    setIoModalVisible(true);
  };
  const lowStockMedications = medications
    .map((plan) => ({
      plan,
      forecast: computeMedicationStockForecast(plan, todayStr),
    }))
    .filter(
      (item): item is { plan: MedicationPlan; forecast: MedicationStockForecast } =>
        item.forecast !== null && item.forecast.isLowStock
    );

  const activeProfileName = profiles.find((p) => p.id === activeProfileId)?.name ?? '本人';
  const nowHour = new Date().getHours();
  const timeGreeting =
    nowHour < 11 ? '早安' : nowHour < 14 ? '午安' : nowHour < 19 ? '下午好' : '晚上好';
  const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const todayWeekday = weekdayNames[new Date().getDay()];

  const nextRecheckPlan = activeRecheckPlans[0] ?? null;
  const nextRecheckStats = nextRecheckPlan?.nextDateStr
    ? computeEventDayStats(nextRecheckPlan.nextDateStr, todayStr)
    : null;
  const nextRecheckBadgeText = !nextRecheckPlan
    ? '去设置'
    : !nextRecheckStats
      ? '待定'
      : nextRecheckStats.isToday
        ? '就是今天'
        : !nextRecheckStats.isFuture
          ? `逾期 ${nextRecheckStats.days} 天`
          : `${nextRecheckStats.days} 天后`;

  const eventColorCountMap = new Map<string, number>();
  for (const ev of events) {
    const hex = normalizeEventColor(ev.color);
    eventColorCountMap.set(hex, (eventColorCountMap.get(hex) ?? 0) + 1);
  }
  const eventColorFilterOptions: { hex: string; label: string; count: number }[] = [];
  const knownEventColorSet = new Set<string>();
  for (const theme of EVENT_THEME_COLORS) {
    const hex = theme.hex.toUpperCase();
    knownEventColorSet.add(hex);
    const count = eventColorCountMap.get(hex) ?? 0;
    if (count > 0) {
      eventColorFilterOptions.push({ hex, label: theme.label, count });
    }
  }
  for (const [hex, count] of eventColorCountMap.entries()) {
    if (!knownEventColorSet.has(hex)) {
      eventColorFilterOptions.push({ hex, label: hex, count });
    }
  }
  const effectiveEventColor =
    selectedEventColor !== 'all' && eventColorCountMap.has(selectedEventColor)
      ? selectedEventColor
      : 'all';
  const displayedEvents =
    effectiveEventColor === 'all'
      ? events
      : events.filter((ev) => normalizeEventColor(ev.color) === effectiveEventColor);

  const topMilestone = events[0] ?? null;
  const topMilestoneStats = topMilestone ? computeEventDayStats(topMilestone.eventDate, todayStr) : null;
  const encouragementText = (() => {
    if (doseSlots.length > 0 && takenCount >= doseSlots.length) {
      return `今日 ${takenCount} 次用药已全部完成，稳稳守护好自己，继续安心恢复 ✨`;
    }
    if (nextRecheckPlan && nextRecheckStats && (nextRecheckStats.isToday || !nextRecheckStats.isFuture)) {
      return `「${nextRecheckPlan.title}」${nextRecheckStats.isToday ? '就在今天' : `已逾期 ${nextRecheckStats.days} 天`}，按期复查心里更有底～`;
    }
    if (lowStockMedications.length > 0) {
      const firstLow = lowStockMedications[0];
      return `「${firstLow.plan.name}」约还可服 ${firstLow.forecast.estimatedDaysLeft} 天，记得提前补充，别断档哦。`;
    }
    if (topMilestone && topMilestoneStats && !topMilestoneStats.isFuture && topMilestoneStats.days > 0) {
      return `已经稳稳走过「${topMilestone.title}」第 ${topMilestoneStats.days} 天，每一天都在向好生长 💚`;
    }
    if (doseSlots.length > 0) {
      const left = doseSlots.length - takenCount - skippedCount;
      return left > 0
        ? `今天还有 ${left} 次用药安排，规律作息、按时服药，照顾好自己～`
        : '今天的计划都打理得井井有条，祝你今天轻松舒畅！';
    }
    return '每一份记录都在见证你的坚持与恢复，愿你平安顺遂、元气满满。';
  })();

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
            void loadOverview();
          }}
        />
      }>
      {/* Companion Hero Banner */}
      <View style={[styles.heroCard, { backgroundColor: palette.primary }]}>
        <View style={styles.heroTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroDate}>
              {todayStr} · {todayWeekday}
            </Text>
            <Text style={styles.heroTitle} numberOfLines={1}>
              {timeGreeting}，{activeProfileName}
            </Text>
          </View>
          {profiles.length > 0 && (
            <ProfileSwitcher
              profiles={profiles}
              activeProfileId={activeProfileId}
              variant="hero_dropdown"
              onProfileChange={(nextId) => {
                void loadOverview(nextId);
              }}
            />
          )}
        </View>

        <View style={styles.heroQuoteBox}>
          <Text style={styles.heroSub}>{encouragementText}</Text>
        </View>

        <View style={styles.heroMetricsRow}>
          <Pressable
            onPress={() => router.push('/(tabs)/medications')}
            style={styles.heroMetricPill}>
            <Text style={styles.heroMetricLabel}>今日用药</Text>
            <Text style={styles.heroMetricValue}>
              {doseSlots.length === 0 ? '无安排' : `${takenCount}/${doseSlots.length}`}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push('/recheck-plans')}
            style={styles.heroMetricPill}>
            <Text style={styles.heroMetricLabel}>近期复查</Text>
            <Text style={styles.heroMetricValue} numberOfLines={1}>
              {nextRecheckBadgeText}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(tabs)/reports')}
            style={styles.heroMetricPill}>
            <Text style={styles.heroMetricLabel}>检查报告</Text>
            <Text style={styles.heroMetricValue}>{reportsCount} 份</Text>
          </Pressable>
        </View>
      </View>

      {/* Milestone / Event Spotlight Showcase (Prominent Hero Position) */}
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="sparkles" size={18} color="#D97706" />
          <Text style={[styles.sectionTitle, { color: palette.text }]}>里程碑与重要事件</Text>
        </View>
        <Pressable
          onPress={openAddEventModal}
          style={[
            styles.smallAddBtn,
            { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B' },
          ]}>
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
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.milestoneFilterRow}>
            <Pressable
              onPress={() => setSelectedEventColor('all')}
              accessibilityRole="button"
              accessibilityState={{ selected: effectiveEventColor === 'all' }}
              style={({ pressed }) => [
                styles.milestoneFilterChip,
                {
                  backgroundColor:
                    effectiveEventColor === 'all' ? palette.primary : palette.card,
                  borderColor:
                    effectiveEventColor === 'all' ? palette.primary : palette.border,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}>
              <Ionicons
                name="apps"
                size={13}
                color={effectiveEventColor === 'all' ? '#FFFFFF' : palette.textSecondary}
              />
              <Text
                style={[
                  styles.milestoneFilterText,
                  {
                    color:
                      effectiveEventColor === 'all' ? '#FFFFFF' : palette.textSecondary,
                  },
                ]}>
                全部事件 ({events.length})
              </Text>
            </Pressable>

            {eventColorFilterOptions.map((opt) => {
              const active = effectiveEventColor === opt.hex;
              return (
                <Pressable
                  key={opt.hex}
                  onPress={() =>
                    setSelectedEventColor((prev) => (prev === opt.hex ? 'all' : opt.hex))
                  }
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={({ pressed }) => [
                    styles.milestoneFilterChip,
                    {
                      backgroundColor: active ? opt.hex : palette.card,
                      borderColor: active ? opt.hex : palette.border,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}>
                  <View
                    style={[
                      styles.milestoneFilterDot,
                      {
                        backgroundColor: active ? '#FFFFFF' : opt.hex,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.milestoneFilterText,
                      { color: active ? '#FFFFFF' : palette.text },
                    ]}
                    numberOfLines={1}>
                    {opt.label} ({opt.count})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {displayedEvents.map((ev) => {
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

      {/* Today's Medication Summary (Kept with auto-collapsing time groups, skip button & resting cycle notice) */}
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
        {bloodDrawHoldWarning.shouldWarn ? (
          <View
            style={[
              styles.lowStockBox,
              { backgroundColor: '#FFFBEB', borderColor: '#F59E0B', marginBottom: 4 },
            ]}>
            <Ionicons name="warning" size={18} color="#D97706" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400E' }}>
                今日需测「{bloodDrawHoldWarning.recheckTitle}」：晨起暂缓服药！
              </Text>
              <Text style={{ fontSize: 11, color: '#B45309', lineHeight: 16 }}>
                请先空腹抽血，抽血后再补服早上的【{bloodDrawHoldWarning.holdMedNames.join('、')}】
              </Text>
            </View>
          </View>
        ) : null}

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
                {Math.round(((takenCount + skippedCount) / doseSlots.length) * 100)}%
              </Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: palette.cardAlt }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: palette.primary,
                    width: `${Math.round(((takenCount + skippedCount) / doseSlots.length) * 100)}%`,
                  },
                ]}
              />
            </View>

            <View style={styles.slotList}>
              {groupedHomeSlots.map((group) => {
                const pendingInGroup = group.items.filter((i) => i.status === 'none').length;
                const takenInGroup = group.items.filter((i) => i.status === 'taken').length;
                const skippedInGroup = group.items.filter((i) => i.status === 'skipped').length;
                const isGroupCompleted = pendingInGroup === 0;
                const isExpanded = !isGroupCompleted || Boolean(expandedMedTimes[group.time]);

                if (isGroupCompleted && !isExpanded) {
                  return (
                    <Pressable
                      key={group.time}
                      onPress={() =>
                        setExpandedMedTimes((prev) => ({ ...prev, [group.time]: true }))
                      }
                      style={[
                        styles.collapsedGroupRow,
                        {
                          backgroundColor: palette.normalSoft,
                          borderColor: `${palette.normal}66`,
                        },
                      ]}>
                      <Ionicons name="checkmark-circle" size={17} color={palette.normal} />
                      <Text
                        style={{ flex: 1, fontSize: 12, fontWeight: '700', color: palette.text }}
                        numberOfLines={1}>
                        {group.time} 时段 · 已完成 {takenInGroup} 项
                        {skippedInGroup > 0 ? `（跳过 ${skippedInGroup} 项）` : ''}：
                        {group.items.map((s) => s.plan.name).join('、')}
                      </Text>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primaryDark }}>
                        展开
                      </Text>
                    </Pressable>
                  );
                }

                return (
                  <View key={group.time} style={{ gap: 6 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginTop: 2,
                      }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: palette.primaryDark }}>
                        {group.time} 时段（{group.items.length - pendingInGroup}/{group.items.length}）
                      </Text>
                      {pendingInGroup > 1 ? (
                        <Pressable
                          onPress={() =>
                            void handleBatchCompleteHomeTimeGroup(group.time, group.items)
                          }
                          style={styles.batchCheckBtn}>
                          <Ionicons name="checkmark-done" size={13} color={palette.primaryDark} />
                          <Text
                            style={{ fontSize: 11, fontWeight: '700', color: palette.primaryDark }}>
                            本档一键打卡
                          </Text>
                        </Pressable>
                      ) : isGroupCompleted ? (
                        <Pressable
                          onPress={() =>
                            setExpandedMedTimes((prev) => ({ ...prev, [group.time]: false }))
                          }>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textMuted }}>
                            收起 ▲
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {group.items.map((slot) => {
                      const isTaken = slot.status === 'taken';
                      const isSkipped = slot.status === 'skipped';
                      const stockForecast = computeMedicationStockForecast(slot.plan, todayStr);
                      const mealLabel =
                        slot.plan.mealTag && slot.plan.mealTag !== 'none'
                          ? MEDICATION_MEAL_TAG_LABELS[slot.plan.mealTag]
                          : null;
                      const showMorningHoldTag =
                        bloodDrawHoldWarning.shouldWarn &&
                        Boolean(slot.plan.holdBeforeBloodDraw) &&
                        slot.time < '11:30' &&
                        slot.status === 'none';

                      return (
                        <View
                          key={`${slot.plan.id}_${slot.time}`}
                          style={[
                            styles.slotRow,
                            {
                              backgroundColor: isTaken
                                ? palette.normalSoft
                                : isSkipped
                                  ? palette.lowSoft
                                  : palette.cardAlt,
                              borderColor: showMorningHoldTag
                                ? '#F59E0B'
                                : isTaken
                                  ? palette.normal
                                  : isSkipped
                                    ? palette.low
                                    : palette.border,
                            },
                          ]}>
                          <Pressable
                            onPress={() => void handleToggleDose(slot)}
                            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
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
                                isTaken
                                  ? palette.normal
                                  : isSkipped
                                    ? palette.low
                                    : palette.textMuted
                              }
                            />
                            <View style={{ flex: 1 }}>
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 5,
                                  flexWrap: 'wrap',
                                }}>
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
                                {mealLabel ? (
                                  <Text
                                    style={{ fontSize: 10, fontWeight: '700', color: palette.primary }}>
                                    [{mealLabel}]
                                  </Text>
                                ) : null}
                                {showMorningHoldTag ? (
                                  <View
                                    style={{
                                      backgroundColor: '#FEF3C7',
                                      paddingHorizontal: 5,
                                      paddingVertical: 1,
                                      borderRadius: 4,
                                    }}>
                                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>
                                      抽血后再服
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                              <Text style={[styles.slotMeta, { color: palette.textSecondary }]}>
                                {formatSlotDosageText(slot.plan, slot.time)} ·{' '}
                                {formatMedicationScheduleSummary(slot.plan)}
                                {stockForecast
                                  ? ` · 余 ${stockForecast.remaining}${stockForecast.unit}`
                                  : ''}
                              </Text>
                            </View>
                          </Pressable>

                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            {!isTaken && (
                              <Pressable
                                hitSlop={6}
                                onPress={() => void handleSkipDose(slot)}
                                style={[
                                  styles.skipMiniBtn,
                                  {
                                    backgroundColor: isSkipped ? '#FEF3C7' : palette.card,
                                    borderColor: isSkipped ? '#F59E0B' : palette.border,
                                  },
                                ]}>
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontWeight: '700',
                                    color: isSkipped ? '#B45309' : palette.textMuted,
                                  }}>
                                  {isSkipped ? '取消跳过' : '跳过'}
                                </Text>
                              </Pressable>
                            )}
                            <Pressable onPress={() => void handleToggleDose(slot)} hitSlop={6}>
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '700',
                                  color: isTaken
                                    ? palette.normal
                                    : isSkipped
                                      ? palette.textMuted
                                      : palette.primary,
                                }}>
                                {isTaken ? '已服用' : '打卡'}
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                );
              })}
            </View>
          </>
        )}

        {restingCycleMeds.length > 0 && (
          <View
            style={[
              styles.restingCycleStrip,
              { backgroundColor: palette.cardAlt, borderColor: palette.border },
            ]}>
            <Ionicons name="moon-outline" size={14} color={palette.primaryDark} />
            <Text style={{ flex: 1, fontSize: 11, color: palette.textSecondary, lineHeight: 16 }}>
              周期休药中：
              {restingCycleMeds.map((r) => `${r.plan.name}（${r.phaseLabel}）`).join('；')}
            </Text>
          </View>
        )}
      </View>

      {/* Treatment Courses (Chemo / Regimen Schedule) */}
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="flask-outline" size={17} color="#E11D48" />
          <Text style={[styles.sectionTitle, { color: palette.text }]}>
            化疗 / 治疗疗程方案
            {treatmentCourses.length > 0 ? ` (${treatmentCourses.length})` : ''}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {treatmentCourses.length > 0 && (
            <Pressable
              onPress={() => setCoursesCollapsed((prev) => !prev)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textMuted }}>
                {coursesCollapsed ? '展开' : '收起'}
              </Text>
              <Ionicons
                name={coursesCollapsed ? 'chevron-down' : 'chevron-up'}
                size={14}
                color={palette.textMuted}
              />
            </Pressable>
          )}
          <Pressable onPress={() => router.push('/treatment-courses')}>
            <Text style={[styles.linkText, { color: palette.primary }]}>
              {treatmentCourses.length > 0 ? '管理 →' : '记疗程 →'}
            </Text>
          </Pressable>
        </View>
      </View>

      {coursesCollapsed && treatmentCourses.length > 0 ? (
        <Pressable
          onPress={() => setCoursesCollapsed(false)}
          style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontSize: 13, color: palette.textSecondary, flex: 1 }} numberOfLines={1}>
              共 {treatmentCourses.length} 个疗程
              {highlightedCourse && highlightedCourseStatus
                ? ` · ${highlightedCourse.courseIndexLabel ? `${highlightedCourse.courseIndexLabel} ` : ''}${highlightedCourse.regimenName}（${highlightedCourseStatus.statusLabel}）`
                : ''}
            </Text>
            <Ionicons name="chevron-down" size={16} color={palette.textMuted} />
          </View>
        </Pressable>
      ) : (
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          {treatmentCourses.length === 0 ? (
            <View style={styles.emptyInline}>
              <Text style={[styles.emptyInlineText, { color: palette.textSecondary, flex: 1 }]}>
                记录每次疗程方案与不同药物天数（如 IA方案：伊达比星3天、阿糖胞苷7天）
              </Text>
              <Pressable
                onPress={() => router.push({ pathname: '/treatment-courses', params: { openAdd: '1' } })}
                style={[styles.smallBtn, { backgroundColor: palette.primarySoft }]}>
                <Text style={[styles.smallBtnText, { color: palette.primaryDark }]}>去记录</Text>
              </Pressable>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {treatmentCourses.map((course) => {
                const cStatus = computeTreatmentCourseStatus(course, todayStr);
                const isActive = cStatus.phase === 'active';
                return (
                  <Pressable
                    key={course.id}
                    onPress={() => router.push('/treatment-courses')}
                    style={[
                      styles.courseHomeRow,
                      {
                        backgroundColor: isActive ? palette.primarySurface : palette.cardAlt,
                        borderColor: isActive ? palette.primarySoft : palette.border,
                      },
                    ]}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}>
                      <View
                        style={{
                          flex: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}>
                        {course.courseIndexLabel ? (
                          <View
                            style={[
                              styles.recheckCatTag,
                              {
                                backgroundColor: palette.card,
                                borderWidth: 1,
                                borderColor: palette.border,
                              },
                            ]}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: palette.text }}>
                              {course.courseIndexLabel}
                            </Text>
                          </View>
                        ) : null}
                        <Text style={{ fontSize: 14, fontWeight: '800', color: palette.text }}>
                          {course.regimenName}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.recheckCatTag,
                          {
                            backgroundColor: isActive
                              ? '#DCFCE7'
                              : cStatus.phase === 'upcoming'
                                ? '#FEF3C7'
                                : palette.card,
                            borderWidth: isActive || cStatus.phase === 'upcoming' ? 0 : 1,
                            borderColor: palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '800',
                            color: isActive
                              ? '#15803D'
                              : cStatus.phase === 'upcoming'
                                ? '#B45309'
                                : palette.textSecondary,
                          }}>
                          {cStatus.statusLabel}
                        </Text>
                      </View>
                    </View>

                    <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                      {course.startDate} 至 {cStatus.effectiveEndDate} · 共 {cStatus.totalSpanDays} 天
                    </Text>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                      {course.drugs.map((d) => (
                        <View
                          key={d.id}
                          style={[
                            styles.courseDrugMiniPill,
                            { backgroundColor: palette.card, borderColor: palette.border },
                          ]}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: palette.text }}>
                            {d.name} {d.days}天
                          </Text>
                        </View>
                      ))}
                    </View>

                    {course.note ? (
                      <Text
                        style={{ fontSize: 11, color: palette.textMuted }}
                        numberOfLines={1}>
                        备注：{course.note}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}

              <Pressable
                onPress={() =>
                  router.push({ pathname: '/treatment-courses', params: { openAdd: '1' } })
                }
                style={[
                  styles.courseHomeAddLink,
                  { borderColor: palette.border, backgroundColor: palette.cardAlt },
                ]}>
                <Ionicons name="add-circle-outline" size={14} color={palette.primaryDark} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                  记新疗程方案
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      )}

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

      {/* Inpatient Fluid & Food I&O Quick Log */}
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="water-outline" size={17} color="#0284C7" />
          <Text style={[styles.sectionTitle, { color: palette.text }]}>住院出入量记录</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Pressable onPress={() => void handleToggleIoCardCollapsed()}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textMuted }}>
              {ioCardCollapsed ? '展开快记' : '出院收起'}
            </Text>
          </Pressable>
          <Pressable onPress={() => router.push('/io-logs')}>
            <Text style={[styles.linkText, { color: palette.primary }]}>
              {fluidIoLogs.length > 0 ? `流水 (${todayIoSummary.entryCount}) →` : '详情 →'}
            </Text>
          </Pressable>
        </View>
      </View>

      {ioCardCollapsed ? (
        <Pressable
          onPress={() => router.push('/io-logs')}
          style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontSize: 13, color: palette.textSecondary, flex: 1 }}>
              {todayIoSummary.entryCount > 0
                ? `今日已记 ${todayIoSummary.entryCount} 笔 · 纯液体 入 ${formatIoAmount(todayIoSummary.totalLiquidIntakeMl)}ml / 出 ${formatIoAmount(todayIoSummary.totalLiquidOutputMl)}ml`
                : '住院期可随时展开，快捷记录喝水、小便与大便'}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
          </View>
        </Pressable>
      ) : (
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Pressable
            onPress={() => router.push('/io-logs')}
            style={[
              styles.ioSummaryBanner,
              { backgroundColor: palette.cardAlt, borderColor: palette.border },
            ]}>
            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#0284C7' }}>
                  液入 {formatIoAmount(todayIoSummary.totalLiquidIntakeMl)} ml
                </Text>
                <Text style={{ fontSize: 12, color: palette.textMuted }}>·</Text>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#0D9488' }}>
                  液出 {formatIoAmount(todayIoSummary.totalLiquidOutputMl)} ml
                </Text>
                <Text style={{ fontSize: 12, color: palette.textMuted }}>·</Text>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '900',
                    color:
                      todayIoSummary.liquidBalanceMl > 500
                        ? palette.info
                        : todayIoSummary.liquidBalanceMl < -500
                          ? palette.low
                          : palette.primaryDark,
                  }}>
                  平衡 {todayIoSummary.liquidBalanceMl > 0 ? '+' : ''}
                  {formatIoAmount(todayIoSummary.liquidBalanceMl)} ml
                </Text>
              </View>
              <Text style={{ fontSize: 11, color: palette.textSecondary }}>
                今日 {todayIoSummary.entryCount} 笔 · 小便 {todayIoSummary.urineCount} 次 · 大便{' '}
                {todayIoSummary.stoolCount} 次
                {todayIoSummary.stoolWeightG > 0
                  ? `(${formatIoAmount(todayIoSummary.stoolWeightG)}g)`
                  : ''}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
          </Pressable>

          <View style={styles.ioQuickRow}>
            {IO_CATEGORY_META_LIST.filter((c) => !c.isSecondary && !c.hiddenInPicker).map((meta) => (
              <Pressable
                key={meta.key}
                onPress={() => openHomeQuickIo(meta.key)}
                style={[
                  styles.ioQuickPill,
                  { backgroundColor: meta.softBg, borderColor: meta.color },
                ]}>
                <Ionicons name={meta.icon} size={14} color={meta.color} />
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 12, fontWeight: '800', color: meta.color }}>
                  +{meta.compactLabel}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Daily Vitals, GVHD & Transfusion/G-CSF Quick Log (Mounted below Recheck Schedule) */}
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="thermometer-outline" size={17} color="#EA580C" />
          <Text style={[styles.sectionTitle, { color: palette.text }]}>
            体征、排异与输血/升白快记
          </Text>
        </View>
        <Pressable onPress={() => router.push('/care-logs')}>
          <Text style={[styles.linkText, { color: palette.primary }]}>
            {healthLogs.length > 0 ? `记录 (${healthLogs.length}) →` : '去记录 →'}
          </Text>
        </Pressable>
      </View>

      <Pressable
        onPress={() => router.push('/care-logs')}
        style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        {todayCareLog ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                今日已记录
                {todayCareLog.temperature !== null ? ` · 体温 ${todayCareLog.temperature}℃` : ''}
                {todayCareLog.weightKg !== null ? ` · 体重 ${todayCareLog.weightKg}kg` : ''}
                {todayCareLog.diarrheaCount ? ` · 腹泻 ${todayCareLog.diarrheaCount}次` : ''}
              </Text>
              {todayCareLog.interventions.length > 0 ? (
                <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                  处置：{todayCareLog.interventions.map((i) => MEDICAL_INTERVENTION_LABELS[i]).join('、')}
                </Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
          </View>
        ) : (
          <View style={styles.emptyInline}>
            <Text style={[styles.emptyInlineText, { color: palette.textSecondary, flex: 1 }]}>
              随手记录每日体温、体重、腹泻皮疹(GVHD)或输血/打升白针，自动同步趋势图与问诊摘要
            </Text>
            <View style={[styles.smallBtn, { backgroundColor: palette.primarySoft }]}>
              <Text style={[styles.smallBtnText, { color: palette.primaryDark }]}>记一笔</Text>
            </View>
          </View>
        )}
      </Pressable>

      <MedicalDisclaimer />

      <MedicationCelebrationModal data={celebration} onDismiss={() => setCelebration(null)} />

      <FluidIoQuickModal
        visible={ioModalVisible}
        profileId={activeProfileId}
        initialCategory={ioModalCategory}
        initialDateStr={todayStr}
        retentionDays={ioRetentionDays}
        onClose={() => setIoModalVisible(false)}
        onSaved={() => {
          setIoModalVisible(false);
          void loadOverview(activeProfileId);
        }}
      />

      {/* Add / Edit Event Modal */}
      <Modal
        visible={eventModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setEventModalVisible(false)}>
        <KeyboardModalContainer onBackdropPress={() => setEventModalVisible(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                {editingEventId ? '编辑事件记录' : '添加事件记录'}
              </Text>
              <Pressable onPress={() => setEventModalVisible(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

            <FormErrorSummary
              errors={Object.values(eventFormErrors).filter((v): v is string => Boolean(v))}
            />

            <ScrollView
              ref={eventModalScrollRef}
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}>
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
                      : '请选择有效的事件日期'}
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

              <FormLabel label="事件日期" required />
              <View style={styles.dateInputRow}>
                <DatePickerField
                  value={eventDate}
                  onChange={(picked) => {
                    setEventDate(picked);
                    setEventFormErrors((p) => ({ ...p, eventDate: undefined }));
                  }}
                  placeholder="点击选择事件日期"
                  hasError={Boolean(eventFormErrors.eventDate)}
                  style={{ flex: 1 }}
                  accessibilityLabel="选择事件日期"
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
                onFocus={() => {
                  setTimeout(() => {
                    eventModalScrollRef.current?.scrollToEnd({ animated: true });
                  }, 180);
                }}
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
                onPress={() => void handleSaveEvent()}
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
        </KeyboardModalContainer>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  heroCard: {
    borderRadius: 20,
    padding: 16,
    gap: 12,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  heroDate: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '600' },
  heroTitle: { color: '#FFFFFF', fontSize: 21, fontWeight: '800', marginTop: 2 },
  heroQuoteBox: {
    backgroundColor: 'rgba(255,255,255,0.13)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  heroSub: { color: '#FFFFFF', fontSize: 13, fontWeight: '600', lineHeight: 19 },
  heroMetricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  heroMetricPill: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  heroMetricLabel: { color: 'rgba(255,255,255,0.82)', fontSize: 11, fontWeight: '600' },
  heroMetricValue: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  linkText: { fontSize: 13, fontWeight: '600' },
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
  collapsedGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
  },
  batchCheckBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#CCFBF1',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  slotMedName: { fontSize: 14, fontWeight: '700' },
  slotMeta: { fontSize: 12, marginTop: 2 },
  skipMiniBtn: {
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  restingCycleStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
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
  courseDrugMiniPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  courseHomeRow: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
    gap: 6,
  },
  courseHomeAddLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  lowStockBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  ioSummaryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  ioQuickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ioQuickPill: {
    flex: 1,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  smallAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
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
  milestoneFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  milestoneFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  milestoneFilterText: {
    fontSize: 12,
    fontWeight: '700',
    maxWidth: 160,
  },
  milestoneFilterDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  iconPickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconChoiceItem: {
    width: '22.8%',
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
});
