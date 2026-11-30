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
  Text,
  TextInput,
  View,
} from 'react-native';

import { FlagBadge } from '@/components/FlagBadge';
import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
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

const EVENT_PRESETS = ['手术日期', '宝宝出生', '开始治疗', '上次复查'];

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

  // Add / Edit Event modal state
  const [eventModalVisible, setEventModalVisible] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editingEventCreatedAt, setEditingEventCreatedAt] = useState<string | undefined>(undefined);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(formatDateStr());
  const [eventNote, setEventNote] = useState('');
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
    await loadOverview();
  };

  const openAddEventModal = () => {
    setEditingEventId(null);
    setEditingEventCreatedAt(undefined);
    setEventTitle('');
    setEventDate(todayStr);
    setEventNote('');
    setEventFormErrors({});
    setEventModalVisible(true);
  };

  const openEditEventModal = (ev: HealthEvent) => {
    setEditingEventId(ev.id);
    setEditingEventCreatedAt(ev.createdAt);
    setEventTitle(ev.title);
    setEventDate(ev.eventDate);
    setEventNote(ev.note);
    setEventFormErrors({});
    setEventModalVisible(true);
  };

  const handleSaveEvent = async () => {
    const errs: { title?: string; eventDate?: string } = {};
    if (!eventTitle.trim()) {
      errs.title = '请填写事件名称，例如「手术」或「出生」';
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

      {/* Milestone / Event Days Counter */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>事件记录</Text>
        <Pressable
          onPress={openAddEventModal}
          style={[styles.smallAddBtn, { backgroundColor: palette.primarySoft }]}>
          <Ionicons name="add" size={15} color={palette.primaryDark} />
          <Text style={[styles.smallBtnText, { color: palette.primaryDark }]}>添加事件</Text>
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        {events.length === 0 ? (
          <View style={styles.emptyInline}>
            <Text style={[styles.emptyInlineText, { color: palette.textSecondary, flex: 1 }]}>
              添加重要日子（如出生、手术、开始治疗），自动记录距离今天的天数
            </Text>
            <Pressable
              onPress={openAddEventModal}
              style={[styles.smallBtn, { backgroundColor: palette.primarySoft }]}>
              <Text style={[styles.smallBtnText, { color: palette.primaryDark }]}>去添加</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.slotList}>
            {events.map((ev) => {
              const stats = computeEventDayStats(ev.eventDate, todayStr);
              const badgeBg = stats?.isToday
                ? palette.normalSoft
                : stats?.isFuture
                  ? palette.infoSoft
                  : palette.primarySurface;
              const badgeColor = stats?.isToday
                ? palette.normal
                : stats?.isFuture
                  ? palette.info
                  : palette.primaryDark;

              return (
                <Pressable
                  key={ev.id}
                  onPress={() => openEditEventModal(ev)}
                  style={[
                    styles.eventRow,
                    { backgroundColor: palette.cardAlt, borderColor: palette.border },
                  ]}>
                  <View style={[styles.eventIconWrap, { backgroundColor: palette.primarySoft }]}>
                    <Ionicons name="calendar-outline" size={18} color={palette.primaryDark} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.slotMedName, { color: palette.text }]}>{ev.title}</Text>
                    <Text style={[styles.slotMeta, { color: palette.textSecondary }]}>
                      {ev.eventDate}
                      {stats?.approxText ? ` · ${stats.approxText}` : ''}
                    </Text>
                    {ev.note ? (
                      <Text style={[styles.eventNote, { color: palette.textMuted }]} numberOfLines={1}>
                        {ev.note}
                      </Text>
                    ) : null}
                  </View>
                  <View style={[styles.eventDaysPill, { backgroundColor: badgeBg }]}>
                    {stats ? (
                      stats.isToday ? (
                        <Text style={[styles.eventDaysNum, { color: badgeColor, fontSize: 13 }]}>
                          就是今天
                        </Text>
                      ) : (
                        <>
                          <Text style={[styles.eventDaysPrefix, { color: badgeColor }]}>
                            {stats.isFuture ? '还有' : '已过去'}
                          </Text>
                          <Text style={[styles.eventDaysNum, { color: badgeColor }]}>
                            {stats.days} 天
                          </Text>
                        </>
                      )
                    ) : (
                      <Text style={[styles.eventDaysPrefix, { color: palette.textMuted }]}>--</Text>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      {/* Today's Medication Summary */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>今日用药打卡</Text>
        <Pressable onPress={() => router.push('/(tabs)/medications')}>
          <Text style={[styles.linkText, { color: palette.primary }]}>管理计划 →</Text>
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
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
              {!editingEventId && (
                <>
                  <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>快捷填充</Text>
                  <View style={styles.presetRow}>
                    {EVENT_PRESETS.map((preset) => (
                      <Pressable
                        key={preset}
                        onPress={() => {
                          setEventTitle(preset);
                          setEventFormErrors((p) => ({ ...p, title: undefined }));
                        }}
                        style={[
                          styles.presetChip,
                          {
                            backgroundColor:
                              eventTitle === preset ? palette.primarySoft : palette.cardAlt,
                            borderColor:
                              eventTitle === preset ? palette.primary : palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '600',
                            color: eventTitle === preset ? palette.primaryDark : palette.text,
                          }}>
                          {preset}
                        </Text>
                      </Pressable>
                    ))}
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
                placeholder="例如：距离手术、宝宝出生、首次化疗"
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

              <View
                style={[
                  styles.previewBanner,
                  { backgroundColor: palette.cardAlt, borderColor: palette.border },
                ]}>
                <Ionicons name="time-outline" size={16} color={palette.primary} />
                <Text style={{ fontSize: 13, fontWeight: '600', color: palette.text }}>
                  {previewStats
                    ? `距离今天：${previewStats.summaryText}${previewStats.approxText ? `（${previewStats.approxText}）` : ''}`
                    : '请输入有效的 YYYY-MM-DD 日期'}
                </Text>
              </View>

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>备注（可选）</Text>
              <TextInput
                value={eventNote}
                onChangeText={setEventNote}
                placeholder="例如：深圳大学总医院门诊"
                placeholderTextColor={palette.textMuted}
                style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              />

              <Pressable
                onPress={handleSaveEvent}
                style={[styles.modalSaveBtn, { backgroundColor: palette.primary }]}>
                <Text style={styles.modalSaveBtnText}>
                  {editingEventId ? '保存修改' : '添加事件'}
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
