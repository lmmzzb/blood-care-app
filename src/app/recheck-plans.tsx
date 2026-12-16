import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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

import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_PROFILE_ID,
  RECHECK_CATEGORY_LABELS,
  RECHECK_PRESET_TEMPLATES,
  addDaysToDateStr,
  completeRecheckPlanCycle,
  computeEventDayStats,
  computeRecheckTriggerDateStr,
  createId,
  filterByProfile,
  formatDateStr,
  getActiveProfileId,
  getRecheckPlans,
  listProfiles,
  listReports,
  normalizeProfileId,
  parseValidDateUtc,
  saveRecheckPlans,
  subscribeActiveProfileChange,
} from '@/db/database';
import { cancelRecheckReminder, scheduleRecheckReminder } from '@/services/notifications';
import type { MemberProfile, RecheckCategory, RecheckMode, RecheckPlan } from '@/types/domain';

const CATEGORY_OPTIONS: RecheckCategory[] = [
  'blood_routine',
  'biochemistry',
  'drug_level',
  'infection',
  'bone_marrow',
  'mrd',
  'gene',
  'chimerism',
  'visit',
  'other',
];

const CATEGORY_COLORS: Record<RecheckCategory, { bg: string; text: string }> = {
  blood_routine: { bg: '#CCFBF1', text: '#0F766E' },
  biochemistry: { bg: '#E0F2FE', text: '#0369A1' },
  drug_level: { bg: '#EDE9FE', text: '#6D28D9' },
  infection: { bg: '#FEF3C7', text: '#B45309' },
  bone_marrow: { bg: '#FEE2E2', text: '#B91C1C' },
  mrd: { bg: '#FFEDD5', text: '#C2410C' },
  gene: { bg: '#E0E7FF', text: '#4338CA' },
  chimerism: { bg: '#D1FAE5', text: '#047857' },
  visit: { bg: '#DCFCE7', text: '#15803D' },
  other: { bg: '#F1F5F9', text: '#475569' },
};

const INTERVAL_PRESETS = [7, 14, 30, 60, 90];
const ADVANCE_PRESETS = [
  { label: '当天提醒', days: 0 },
  { label: '提前 1 天', days: 1 },
  { label: '提前 3 天', days: 3 },
  { label: '提前 7 天', days: 7 },
];

export function sortRecheckPlansByUrgency(plans: RecheckPlan[]): RecheckPlan[] {
  return [...plans].sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    const da = a.nextDateStr ?? '9999-12-31';
    const db = b.nextDateStr ?? '9999-12-31';
    return da.localeCompare(db) || a.title.localeCompare(b.title);
  });
}

export default function RecheckPlansScreen() {
  const palette = useAppPalette();
  const [allPlans, setAllPlans] = useState<RecheckPlan[]>([]);
  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);
  const [latestReportDate, setLatestReportDate] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | undefined>(undefined);
  const [editingNotifId, setEditingNotifId] = useState<string | null>(null);
  const [editingLastDone, setEditingLastDone] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<RecheckCategory>('blood_routine');
  const [mode, setMode] = useState<RecheckMode>('recurring');
  const [intervalStr, setIntervalStr] = useState('14');
  const [nextDateStr, setNextDateStr] = useState('');
  const [remindTime, setRemindTime] = useState('08:30');
  const [advanceDays, setAdvanceDays] = useState(0);
  const [note, setNote] = useState('');
  const [enabled, setEnabled] = useState(true);

  const modalScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  type RecheckErrKey = 'title' | 'intervalDays' | 'nextDateStr' | 'remindTime';
  const [formErrors, setFormErrors] = useState<Partial<Record<RecheckErrKey, string>>>({});

  const todayStr = formatDateStr();

  const loadData = useCallback(async (overrideProfileId?: string) => {
    const [profileList, storedActiveId] = await Promise.all([
      listProfiles(),
      getActiveProfileId(),
    ]);
    const profId = normalizeProfileId(overrideProfileId ?? storedActiveId);
    setProfiles(profileList);
    setActiveProfileIdState(profId);

    const [planList, reports] = await Promise.all([getRecheckPlans(), listReports(profId)]);
    setAllPlans(planList);
    setLatestReportDate(reports[0]?.reportDate ?? null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  useEffect(() => {
    return subscribeActiveProfileChange((nextId) => {
      void loadData(nextId);
    });
  }, [loadData]);

  const plans = useMemo(
    () => filterByProfile(allPlans, activeProfileId),
    [allPlans, activeProfileId]
  );
  const sortedPlans = useMemo(() => sortRecheckPlansByUrgency(plans), [plans]);
  const enabledCount = plans.filter((p) => p.enabled).length;

  const openAddModal = () => {
    const defaultDays = 14;
    const baseDate = latestReportDate ?? todayStr;
    setEditingId(null);
    setEditingCreatedAt(undefined);
    setEditingNotifId(null);
    setEditingLastDone(null);
    setTitle('');
    setCategory('blood_routine');
    setMode('recurring');
    setIntervalStr(String(defaultDays));
    setNextDateStr(addDaysToDateStr(baseDate, defaultDays) ?? todayStr);
    setRemindTime('08:30');
    setAdvanceDays(0);
    setNote('');
    setEnabled(true);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEditModal = (plan: RecheckPlan) => {
    setEditingId(plan.id);
    setEditingCreatedAt(plan.createdAt);
    setEditingNotifId(plan.notificationId);
    setEditingLastDone(plan.lastCompletedDateStr);
    setTitle(plan.title);
    setCategory(plan.category);
    setMode(plan.mode);
    setIntervalStr(String(plan.intervalDays ?? 14));
    setNextDateStr(plan.nextDateStr ?? todayStr);
    setRemindTime(plan.remindTime);
    setAdvanceDays(plan.advanceDays);
    setNote(plan.note);
    setEnabled(plan.enabled);
    setFormErrors({});
    setModalOpen(true);
  };

  const applyTemplate = (tpl: (typeof RECHECK_PRESET_TEMPLATES)[number]) => {
    const days = tpl.intervalDays ?? 14;
    const base = tpl.category === 'blood_routine' && latestReportDate ? latestReportDate : todayStr;
    setTitle(tpl.title);
    setCategory(tpl.category);
    setMode(tpl.mode);
    setIntervalStr(String(days));
    setNextDateStr(addDaysToDateStr(base, days) ?? todayStr);
    setRemindTime(tpl.remindTime);
    setAdvanceDays(tpl.advanceDays);
    setNote(tpl.note);
    setFormErrors({});
  };

  const handleSavePlan = async () => {
    const nextErrors: Partial<Record<RecheckErrKey, string>> = {};
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      nextErrors.title = '请填写检查项目名称（例如：血常规、他克莫司血药浓度）';
    }

    let intervalDays: number | null = null;
    if (mode === 'recurring') {
      const parsedDays = Number.parseInt(intervalStr.trim(), 10);
      if (Number.isNaN(parsedDays) || parsedDays < 1 || parsedDays > 365) {
        nextErrors.intervalDays = '复查周期请填写 1 ~ 365 之间的整数天数';
      } else {
        intervalDays = parsedDays;
      }
    }

    const cleanDate = nextDateStr.trim();
    if (enabled && parseValidDateUtc(cleanDate) === null) {
      nextErrors.nextDateStr = '请按 YYYY-MM-DD 格式填写有效的复查日期';
    } else if (!enabled && cleanDate && parseValidDateUtc(cleanDate) === null) {
      nextErrors.nextDateStr = '复查日期格式无效，请按 YYYY-MM-DD 填写或清空';
    }

    const cleanTime = remindTime.trim();
    const timeMatch = cleanTime.match(/^(\d{2}):(\d{2})$/);
    if (
      !timeMatch ||
      Number.parseInt(timeMatch[1], 10) > 23 ||
      Number.parseInt(timeMatch[2], 10) > 59
    ) {
      nextErrors.remindTime = '请按 HH:mm 格式填写有效提醒时间（如 08:30）';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      modalScrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setFormErrors({});

    await cancelRecheckReminder(editingNotifId);

    const validNextDate = parseValidDateUtc(cleanDate) !== null ? cleanDate : null;
    let newNotifId: string | null = null;
    if (enabled && validNextDate) {
      newNotifId = await scheduleRecheckReminder({
        title: cleanTitle,
        dateStr: validNextDate,
        timeStr: cleanTime,
        advanceDays,
        note: note.trim(),
      });
    }

    const nextPlan: RecheckPlan = {
      id: editingId ?? createId('chk'),
      profileId: activeProfileId,
      title: cleanTitle,
      category,
      mode,
      intervalDays,
      nextDateStr: validNextDate,
      remindTime: cleanTime,
      advanceDays,
      note: note.trim(),
      lastCompletedDateStr: editingLastDone,
      enabled,
      notificationId: newNotifId,
      createdAt: editingCreatedAt ?? new Date().toISOString(),
    };

    const nextList = editingId
      ? allPlans.map((p) => (p.id === editingId ? nextPlan : p))
      : [nextPlan, ...allPlans];
    await saveRecheckPlans(nextList);
    setAllPlans(nextList);
    setModalOpen(false);
    setBannerMsg(
      enabled && validNextDate
        ? `已保存「${cleanTitle}」，下次复查日期 ${validNextDate}`
        : `已保存复查项目「${cleanTitle}」`
    );
  };

  const handleToggleEnabled = async (plan: RecheckPlan, nextEnabled: boolean) => {
    await cancelRecheckReminder(plan.notificationId);
    let newNotifId: string | null = null;
    if (nextEnabled && plan.nextDateStr) {
      newNotifId = await scheduleRecheckReminder({
        title: plan.title,
        dateStr: plan.nextDateStr,
        timeStr: plan.remindTime,
        advanceDays: plan.advanceDays,
        note: plan.note,
      });
    }
    const nextList = allPlans.map((p) =>
      p.id === plan.id ? { ...p, enabled: nextEnabled, notificationId: newNotifId } : p
    );
    await saveRecheckPlans(nextList);
    setAllPlans(nextList);
  };

  const handleCompleteCycle = async (plan: RecheckPlan) => {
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
    const finalized: RecheckPlan = { ...updated, notificationId: newNotifId };
    const nextList = allPlans.map((p) => (p.id === plan.id ? finalized : p));
    await saveRecheckPlans(nextList);
    setAllPlans(nextList);
    setBannerMsg(
      finalized.mode === 'recurring' && finalized.nextDateStr
        ? `「${finalized.title}」已完成今日打卡，下次自动顺延至 ${finalized.nextDateStr}`
        : `单次复查「${finalized.title}」已标记完成`
    );
  };

  const handleDeletePlan = (plan: RecheckPlan) => {
    const runDelete = async () => {
      await cancelRecheckReminder(plan.notificationId);
      const nextList = allPlans.filter((p) => p.id !== plan.id);
      await saveRecheckPlans(nextList);
      setAllPlans(nextList);
      setBannerMsg(`已删除复查项目「${plan.title}」`);
    };
    if (Platform.OS === 'web') {
      void runDelete();
      return;
    }
    Alert.alert('删除复查项目', `确定删除「${plan.title}」吗？`, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => void runDelete() },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        {profiles.length > 0 && (
          <ProfileSwitcher
            profiles={profiles}
            activeProfileId={activeProfileId}
            onProfileChange={(nextId) => {
              void loadData(nextId);
            }}
          />
        )}
        {bannerMsg ? (
          <View
            style={[
              styles.banner,
              { backgroundColor: palette.primarySurface, borderColor: palette.primary },
            ]}>
            <Ionicons name="checkmark-circle-outline" size={18} color={palette.primary} />
            <Text style={{ flex: 1, fontSize: 13, color: palette.primaryDark, fontWeight: '600' }}>
              {bannerMsg}
            </Text>
          </View>
        ) : null}

        <View style={[styles.introCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.introTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.introTitle, { color: palette.text }]}>
                多项目复查日程（{enabledCount} 项进行中）
              </Text>
              <Text style={[styles.introSub, { color: palette.textSecondary }]}>
                不同检查可分别设置周期复查或单次预约、提前提醒天数及抽血注意事项。
              </Text>
            </View>
            <Pressable
              onPress={openAddModal}
              style={[styles.addBtn, { backgroundColor: palette.primary }]}>
              <Ionicons name="add" size={18} color="#FFFFFF" />
              <Text style={styles.addBtnText}>新增项目</Text>
            </Pressable>
          </View>
        </View>

        {sortedPlans.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Ionicons name="calendar-clear-outline" size={40} color={palette.textMuted} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>还没有设置复查项目</Text>
            <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
              点击右上角「新增项目」，一键选用血常规、肝肾功、血药浓度、骨穿或门诊复诊模板。
            </Text>
            <Pressable
              onPress={openAddModal}
              style={[styles.primaryBtn, { backgroundColor: palette.primary, paddingHorizontal: 20 }]}>
              <Text style={styles.primaryBtnText}>+ 添加第一项复查计划</Text>
            </Pressable>
          </View>
        ) : (
          sortedPlans.map((plan) => {
            const catStyle = CATEGORY_COLORS[plan.category] ?? CATEGORY_COLORS.other;
            const stats =
              plan.nextDateStr !== null ? computeEventDayStats(plan.nextDateStr, todayStr) : null;
            const isOverdue = Boolean(stats && !stats.isFuture && !stats.isToday);
            const triggerDate =
              plan.nextDateStr !== null
                ? computeRecheckTriggerDateStr(plan.nextDateStr, plan.advanceDays)
                : null;

            return (
              <View
                key={plan.id}
                style={[
                  styles.planCard,
                  {
                    backgroundColor: palette.card,
                    borderColor: plan.enabled && isOverdue ? palette.high : palette.border,
                    opacity: plan.enabled ? 1 : 0.72,
                  },
                ]}>
                <View style={styles.planTop}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={styles.badgeRow}>
                      <View style={[styles.catBadge, { backgroundColor: catStyle.bg }]}>
                        <Text style={[styles.catBadgeText, { color: catStyle.text }]}>
                          {RECHECK_CATEGORY_LABELS[plan.category]}
                        </Text>
                      </View>
                      <View style={[styles.modeBadge, { backgroundColor: palette.cardAlt }]}>
                        <Text style={{ fontSize: 11, fontWeight: '600', color: palette.textSecondary }}>
                          {plan.mode === 'recurring'
                            ? `每 ${plan.intervalDays ?? 14} 天`
                            : '单次预约'}
                        </Text>
                      </View>
                      {plan.enabled && stats ? (
                        <View
                          style={[
                            styles.modeBadge,
                            {
                              backgroundColor: isOverdue
                                ? palette.highSoft
                                : stats.isToday
                                  ? palette.normalSoft
                                  : palette.infoSoft,
                            },
                          ]}>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: isOverdue
                                ? palette.high
                                : stats.isToday
                                  ? palette.normal
                                  : palette.info,
                            }}>
                            {stats.isToday
                              ? '就是今天'
                              : isOverdue
                                ? `已逾期 ${stats.days} 天`
                                : `还有 ${stats.days} 天`}
                          </Text>
                        </View>
                      ) : !plan.enabled ? (
                        <View style={[styles.modeBadge, { backgroundColor: palette.cardAlt }]}>
                          <Text style={{ fontSize: 11, fontWeight: '600', color: palette.textMuted }}>
                            已停用/已完成
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <Text style={[styles.planTitle, { color: palette.text }]}>{plan.title}</Text>
                    <Text style={[styles.planMeta, { color: palette.textSecondary }]}>
                      下次复查：{plan.nextDateStr ?? '未设置'} ·{' '}
                      {plan.advanceDays > 0
                        ? `提前 ${plan.advanceDays} 天（${triggerDate ?? '--'} ${plan.remindTime}）提醒`
                        : `当天 ${plan.remindTime} 提醒`}
                    </Text>
                    {plan.lastCompletedDateStr ? (
                      <Text style={{ fontSize: 11, color: palette.textMuted }}>
                        上次完成：{plan.lastCompletedDateStr}
                      </Text>
                    ) : null}
                  </View>

                  <Switch
                    value={plan.enabled}
                    onValueChange={(val) => void handleToggleEnabled(plan, val)}
                    trackColor={{ false: palette.border, true: palette.primarySoft }}
                    thumbColor={plan.enabled ? palette.primary : '#F8FAFC'}
                  />
                </View>

                {plan.note ? (
                  <View style={[styles.noteStrip, { backgroundColor: palette.lowSoft }]}>
                    <Ionicons name="information-circle-outline" size={14} color={palette.low} />
                    <Text style={{ flex: 1, fontSize: 12, color: palette.text }}>{plan.note}</Text>
                  </View>
                ) : null}

                <View style={styles.planActions}>
                  {plan.enabled ? (
                    <Pressable
                      onPress={() => void handleCompleteCycle(plan)}
                      style={[
                        styles.planActionBtn,
                        { backgroundColor: palette.normalSoft, borderColor: palette.normal },
                      ]}>
                      <Ionicons name="checkmark-done-outline" size={15} color={palette.normal} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.normal }}>
                        {plan.mode === 'recurring' ? '完成并顺延' : '标记完成'}
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => openEditModal(plan)}
                    style={[
                      styles.planActionBtn,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <Ionicons name="create-outline" size={15} color={palette.textSecondary} />
                    <Text style={{ fontSize: 12, fontWeight: '600', color: palette.textSecondary }}>
                      编辑
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleDeletePlan(plan)}
                    style={[
                      styles.planActionBtn,
                      { backgroundColor: palette.highSoft, borderColor: palette.highSoft },
                    ]}>
                    <Ionicons name="trash-outline" size={15} color={palette.high} />
                    <Text style={{ fontSize: 12, fontWeight: '600', color: palette.high }}>
                      删除
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Add / Edit Recheck Plan Modal */}
      <Modal
        visible={modalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setModalOpen(false)}>
        <KeyboardModalContainer onBackdropPress={() => setModalOpen(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                {editingId ? '编辑复查项目' : '新增复查项目'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={22} color={palette.textSecondary} />
              </Pressable>
            </View>

            <FormErrorSummary
              errors={Object.values(formErrors).filter((v): v is string => Boolean(v))}
            />

            <ScrollView
              ref={modalScrollRef}
              style={styles.modalBody}
              contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}>
              {!editingId ? (
                <View style={{ gap: 6 }}>
                  <Text style={[styles.label, { color: palette.textSecondary }]}>常用检查模板</Text>
                  <View style={styles.chipWrap}>
                    {RECHECK_PRESET_TEMPLATES.map((tpl) => (
                      <Pressable
                        key={tpl.title}
                        onPress={() => applyTemplate(tpl)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor:
                              title === tpl.title ? palette.primarySurface : palette.cardAlt,
                            borderColor: title === tpl.title ? palette.primary : palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '600',
                            color: title === tpl.title ? palette.primaryDark : palette.text,
                          }}>
                          {tpl.title}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              <FormLabel label="检查名称" required />
              <TextInput
                value={title}
                onChangeText={(t) => {
                  setTitle(t);
                  setFormErrors((prev) => ({ ...prev, title: undefined }));
                }}
                placeholder="例如：血常规、他克莫司血药浓度、骨穿"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: formErrors.title ? palette.high : palette.border,
                    borderWidth: formErrors.title ? 1.5 : 1,
                  },
                ]}
              />
              <FieldErrorText error={formErrors.title} />

              <Text style={[styles.label, { color: palette.textSecondary }]}>检查分类</Text>
              <View style={styles.chipWrap}>
                {CATEGORY_OPTIONS.map((cat) => {
                  const active = category === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setCategory(cat)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? palette.primarySurface : palette.cardAlt,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '600',
                          color: active ? palette.primaryDark : palette.textSecondary,
                        }}>
                        {RECHECK_CATEGORY_LABELS[cat]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.label, { color: palette.textSecondary }]}>复查类型</Text>
              <View style={styles.modeSwitchRow}>
                {(['recurring', 'once'] as const).map((m) => {
                  const active = mode === m;
                  return (
                    <Pressable
                      key={m}
                      onPress={() => setMode(m)}
                      style={[
                        styles.modeBtn,
                        {
                          backgroundColor: active ? palette.primary : palette.cardAlt,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '700',
                          color: active ? '#FFFFFF' : palette.textSecondary,
                        }}>
                        {m === 'recurring' ? '周期性复查' : '单次预约复查'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {mode === 'recurring' ? (
                <>
                  <FormLabel label="复查周期（天）" required />
                  <View style={styles.chipWrap}>
                    {INTERVAL_PRESETS.map((days) => {
                      const active = intervalStr.trim() === String(days);
                      return (
                        <Pressable
                          key={days}
                          onPress={() => {
                            setIntervalStr(String(days));
                            setFormErrors((prev) => ({ ...prev, intervalDays: undefined }));
                            const base =
                              category === 'blood_routine' && latestReportDate
                                ? latestReportDate
                                : todayStr;
                            const next = addDaysToDateStr(base, days);
                            if (next) {
                              setNextDateStr(next);
                              setFormErrors((prev) => ({ ...prev, nextDateStr: undefined }));
                            }
                          }}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? palette.primarySurface : palette.cardAlt,
                              borderColor: active ? palette.primary : palette.border,
                            },
                          ]}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: active ? palette.primaryDark : palette.text,
                            }}>
                            {days} 天
                          </Text>
                        </Pressable>
                      );
                    })}
                    <TextInput
                      value={intervalStr}
                      onChangeText={(t) => {
                        setIntervalStr(t.replace(/[^0-9]/g, ''));
                        setFormErrors((prev) => ({ ...prev, intervalDays: undefined }));
                      }}
                      keyboardType="number-pad"
                      placeholder="天数"
                      placeholderTextColor={palette.textMuted}
                      style={[
                        styles.intervalInput,
                        {
                          color: palette.text,
                          borderColor: formErrors.intervalDays ? palette.high : palette.border,
                          borderWidth: formErrors.intervalDays ? 1.5 : 1,
                          backgroundColor: palette.cardAlt,
                        },
                      ]}
                    />
                  </View>
                  <FieldErrorText error={formErrors.intervalDays} />
                </>
              ) : null}

              <FormLabel
                label={mode === 'recurring' ? '下次复查日期' : '预约复查日期'}
                required={enabled}
                hint="(YYYY-MM-DD)"
              />
              <TextInput
                value={nextDateStr}
                onChangeText={(t) => {
                  setNextDateStr(t);
                  setFormErrors((prev) => ({ ...prev, nextDateStr: undefined }));
                }}
                placeholder="2026-12-13"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: formErrors.nextDateStr ? palette.high : palette.border,
                    borderWidth: formErrors.nextDateStr ? 1.5 : 1,
                  },
                ]}
              />
              <FieldErrorText error={formErrors.nextDateStr} />

              {mode === 'recurring' ? (
                <View style={styles.chipWrap}>
                  <Pressable
                    onPress={() => {
                      const days = Number.parseInt(intervalStr.trim(), 10) || 14;
                      const next = addDaysToDateStr(todayStr, days);
                      if (next) setNextDateStr(next);
                    }}
                    style={[
                      styles.chip,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: palette.textSecondary }}>
                      从今天推算
                    </Text>
                  </Pressable>
                  {latestReportDate ? (
                    <Pressable
                      onPress={() => {
                        const days = Number.parseInt(intervalStr.trim(), 10) || 14;
                        const next = addDaysToDateStr(latestReportDate, days);
                        if (next) setNextDateStr(next);
                      }}
                      style={[
                        styles.chip,
                        { backgroundColor: palette.cardAlt, borderColor: palette.border },
                      ]}>
                      <Text style={{ fontSize: 11, fontWeight: '600', color: palette.textSecondary }}>
                        从最新血常规 ({latestReportDate}) 推算
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              <Text style={[styles.label, { color: palette.textSecondary }]}>提前提醒时机</Text>
              <View style={styles.chipWrap}>
                {ADVANCE_PRESETS.map((opt) => {
                  const active = advanceDays === opt.days;
                  return (
                    <Pressable
                      key={opt.days}
                      onPress={() => setAdvanceDays(opt.days)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? palette.infoSoft : palette.cardAlt,
                          borderColor: active ? palette.info : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '600',
                          color: active ? palette.info : palette.textSecondary,
                        }}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <FormLabel label="提醒时间" required hint="(HH:mm)" />
              <TextInput
                value={remindTime}
                onChangeText={(t) => {
                  setRemindTime(t);
                  setFormErrors((prev) => ({ ...prev, remindTime: undefined }));
                }}
                placeholder="08:30"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: formErrors.remindTime ? palette.high : palette.border,
                    borderWidth: formErrors.remindTime ? 1.5 : 1,
                  },
                ]}
              />
              <FieldErrorText error={formErrors.remindTime} />

              <Text style={[styles.label, { color: palette.textSecondary }]}>
                抽血 / 就诊注意事项（可选）
              </Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="如：空腹抽血、早药前测血药谷浓度、携带出院小结"
                placeholderTextColor={palette.textMuted}
                style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              />

              <View style={styles.switchRow}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: palette.text }}>
                  开启此项复查提醒
                </Text>
                <Switch
                  value={enabled}
                  onValueChange={setEnabled}
                  trackColor={{ false: palette.border, true: palette.primarySoft }}
                  thumbColor={enabled ? palette.primary : '#F8FAFC'}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                onPress={() => setModalOpen(false)}
                style={[styles.footerBtn, { backgroundColor: palette.cardAlt }]}>
                <Text style={{ color: palette.textSecondary, fontWeight: '700' }}>取消</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSavePlan()}
                style={[styles.footerBtn, { backgroundColor: palette.primary }]}>
                <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>保存复查项目</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardModalContainer>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  introCard: { borderRadius: 16, borderWidth: 1, padding: 14 },
  introTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  introTitle: { fontSize: 15, fontWeight: '800' },
  introSub: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  addBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  primaryBtn: { paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  planCard: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  planTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  catBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  catBadgeText: { fontSize: 11, fontWeight: '700' },
  modeBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  planTitle: { fontSize: 16, fontWeight: '800', marginTop: 2 },
  planMeta: { fontSize: 12, lineHeight: 18 },
  noteStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  planActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  planActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    maxHeight: '90%',
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  modalBody: { maxHeight: 480 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  modeSwitchRow: { flexDirection: 'row', gap: 8 },
  modeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  intervalInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 12,
    minWidth: 64,
    textAlign: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  modalFooter: { flexDirection: 'row', gap: 10, marginTop: 4 },
  footerBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
});
