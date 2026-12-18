import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';
import { DatePickerField } from '@/components/DateTimePickerField';
import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { useAppPalette } from '@/constants/palette';
import {
  COMMON_CHEMO_DRUG_PRESETS,
  DEFAULT_PROFILE_ID,
  TREATMENT_COURSE_STAGE_PRESETS,
  TREATMENT_REGIMEN_PRESETS,
  type TreatmentRegimenPreset,
  addDaysToDateStr,
  computeAutoCourseEndDate,
  computeTreatmentCourseStatus,
  createId,
  deleteTreatmentCourse,
  formatCourseDrugSchedule,
  formatDateStr,
  getActiveProfileId,
  listProfiles,
  listTreatmentCourses,
  normalizeProfileId,
  parseValidDateUtc,
  saveTreatmentCourse,
  subscribeActiveProfileChange,
} from '@/db/database';
import type { MemberProfile, TreatmentCourse, TreatmentCourseDrug } from '@/types/domain';

const DRUG_BAR_COLORS = ['#0D9488', '#0284C7', '#7C3AED', '#EA580C', '#D97706', '#DB2777'];

interface DrugDraft {
  id: string;
  name: string;
  daysStr: string;
  startDayStr: string;
  dosageNote: string;
}

function makeEmptyDrugDraft(defaultStartDay = 1, defaultDays = 1): DrugDraft {
  return {
    id: createId('cdrg'),
    name: '',
    daysStr: String(defaultDays),
    startDayStr: String(defaultStartDay),
    dosageNote: '',
  };
}

function mapPresetDrugsToDrafts(preset: TreatmentRegimenPreset): DrugDraft[] {
  return preset.drugs.map((d) => ({
    id: createId('cdrg'),
    name: d.name,
    daysStr: String(d.days),
    startDayStr: String(d.startDayOffset),
    dosageNote: d.dosageNote ?? '',
  }));
}

function toDrugDrafts(drugs: TreatmentCourseDrug[]): DrugDraft[] {
  if (drugs.length === 0) return [makeEmptyDrugDraft(1, 3)];
  return drugs.map((d) => ({
    id: d.id,
    name: d.name,
    daysStr: String(d.days),
    startDayStr: String(d.startDayOffset || 1),
    dosageNote: d.dosageNote ?? '',
  }));
}

function parsePositiveInt(raw: string): number | null {
  const clean = raw.trim();
  if (!/^\d+$/.test(clean)) return null;
  const val = Number.parseInt(clean, 10);
  return Number.isFinite(val) && val >= 1 && val <= 365 ? val : null;
}

function sanitizeDigits(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

export default function TreatmentCoursesScreen() {
  const palette = useAppPalette();
  const { openAdd } = useLocalSearchParams<{ openAdd?: string }>();
  const todayStr = formatDateStr();

  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);
  const [courses, setCourses] = useState<TreatmentCourse[]>([]);

  // Auto-dismiss floating toast
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [toastOpacity] = useState(() => new Animated.Value(0));
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (type: 'success' | 'error', text: string) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      toastOpacity.stopAnimation();
      setToast({ type, text });
      toastOpacity.setValue(0);
      Animated.timing(toastOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }).start();
      toastTimerRef.current = setTimeout(() => {
        Animated.timing(toastOpacity, {
          toValue: 0,
          duration: 220,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) {
            setToast(null);
          }
        });
      }, 2400);
    },
    [toastOpacity]
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | undefined>(undefined);
  const [courseIndexLabel, setCourseIndexLabel] = useState('');
  const [regimenName, setRegimenName] = useState('');
  const [startDate, setStartDate] = useState(todayStr);
  const [endDateMode, setEndDateMode] = useState<'auto' | 'manual'>('auto');
  const [manualEndDate, setManualEndDate] = useState('');
  const [drugDrafts, setDrugDrafts] = useState<DrugDraft[]>([makeEmptyDrugDraft(1, 3)]);
  const [hospitalName, setHospitalName] = useState('');
  const [note, setNote] = useState('');
  const [showDrugPicker, setShowDrugPicker] = useState(false);

  const modalScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  type ErrKey = 'regimenName' | 'startDate' | 'endDate' | 'drugs';
  const [formErrors, setFormErrors] = useState<Partial<Record<ErrKey, string>>>({});
  const handledOpenAddRef = useRef(false);

  const initCreateDraft = useCallback(
    (nextCourseNumber: number, preset?: TreatmentRegimenPreset) => {
      setEditingId(null);
      setEditingCreatedAt(undefined);
      setCourseIndexLabel(`第${nextCourseNumber}疗程`);
      setStartDate(todayStr);
      setEndDateMode('auto');
      setManualEndDate('');
      setHospitalName('');
      setNote('');
      setShowDrugPicker(false);
      setFormErrors({});
      if (preset) {
        setRegimenName(preset.regimenName);
        setDrugDrafts(mapPresetDrugsToDrafts(preset));
      } else {
        setRegimenName('');
        setDrugDrafts([makeEmptyDrugDraft(1, 3), makeEmptyDrugDraft(1, 7)]);
      }
      setModalOpen(true);
    },
    [todayStr]
  );

  const loadData = useCallback(
    async (overrideProfileId?: string) => {
      const [profileList, storedActiveId] = await Promise.all([
        listProfiles(),
        getActiveProfileId(),
      ]);
      const profId = normalizeProfileId(overrideProfileId ?? storedActiveId);
      setProfiles(profileList);
      setActiveProfileIdState(profId);
      const list = await listTreatmentCourses(profId);
      setCourses(list);
      if (openAdd === '1' && !handledOpenAddRef.current) {
        handledOpenAddRef.current = true;
        initCreateDraft(list.length + 1);
      }
    },
    [openAdd, initCreateDraft]
  );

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

  const parsedDrugsForPreview = useMemo(() => {
    return drugDrafts.map((d) => ({
      days: parsePositiveInt(d.daysStr) ?? 1,
      startDayOffset: parsePositiveInt(d.startDayStr) ?? 1,
    }));
  }, [drugDrafts]);

  const autoEndDate = useMemo(
    () => computeAutoCourseEndDate(startDate, parsedDrugsForPreview) ?? startDate,
    [startDate, parsedDrugsForPreview]
  );

  const resolvedPreviewEndDate =
    endDateMode === 'manual' &&
    parseValidDateUtc(manualEndDate) !== null &&
    manualEndDate >= startDate
      ? manualEndDate
      : autoEndDate;

  const previewSpanDays = useMemo(() => {
    const sUtc = parseValidDateUtc(startDate);
    const eUtc = parseValidDateUtc(resolvedPreviewEndDate);
    if (sUtc === null || eUtc === null || eUtc < sUtc) return 1;
    return Math.round((eUtc - sUtc) / 86400000) + 1;
  }, [startDate, resolvedPreviewEndDate]);

  const openCreateModal = useCallback(
    (preset?: TreatmentRegimenPreset) => {
      initCreateDraft(courses.length + 1, preset);
    },
    [courses.length, initCreateDraft]
  );

  const openEditModal = (course: TreatmentCourse) => {
    setEditingId(course.id);
    setEditingCreatedAt(course.createdAt);
    setCourseIndexLabel(course.courseIndexLabel);
    setRegimenName(course.regimenName);
    setStartDate(course.startDate);
    const expectedAuto = computeAutoCourseEndDate(course.startDate, course.drugs);
    if (!course.endDate || course.endDate === expectedAuto) {
      setEndDateMode('auto');
      setManualEndDate(course.endDate ?? '');
    } else {
      setEndDateMode('manual');
      setManualEndDate(course.endDate);
    }
    setDrugDrafts(toDrugDrafts(course.drugs));
    setHospitalName(course.hospitalName ?? '');
    setNote(course.note);
    setShowDrugPicker(false);
    setFormErrors({});
    setModalOpen(true);
  };

  const openCloneModal = (course: TreatmentCourse) => {
    setEditingId(null);
    setEditingCreatedAt(undefined);
    setCourseIndexLabel(`第${courses.length + 1}疗程`);
    setRegimenName(course.regimenName);
    setStartDate(todayStr);
    const expectedAuto = computeAutoCourseEndDate(course.startDate, course.drugs);
    if (!course.endDate || course.endDate === expectedAuto) {
      setEndDateMode('auto');
      setManualEndDate('');
    } else {
      const startUtc = parseValidDateUtc(course.startDate);
      const endUtc = parseValidDateUtc(course.endDate);
      const span =
        startUtc !== null && endUtc !== null && endUtc >= startUtc
          ? Math.round((endUtc - startUtc) / 86400000) + 1
          : 1;
      const clonedAuto = computeAutoCourseEndDate(todayStr, course.drugs);
      const nextEnd = addDaysToDateStr(todayStr, span - 1);
      if (clonedAuto && nextEnd && nextEnd !== clonedAuto) {
        setEndDateMode('manual');
        setManualEndDate(nextEnd);
      } else {
        setEndDateMode('auto');
        setManualEndDate('');
      }
    }
    setDrugDrafts(
      course.drugs.map((d) => ({
        id: createId('cdrg'),
        name: d.name,
        daysStr: String(d.days),
        startDayStr: String(d.startDayOffset || 1),
        dosageNote: d.dosageNote ?? '',
      }))
    );
    setHospitalName(course.hospitalName ?? '');
    setNote('');
    setShowDrugPicker(false);
    setFormErrors({});
    setModalOpen(true);
  };

  const applyPresetInModal = (preset: TreatmentRegimenPreset) => {
    setRegimenName(preset.regimenName);
    setDrugDrafts(mapPresetDrugsToDrafts(preset));
    setEndDateMode('auto');
    setManualEndDate('');
    setFormErrors((prev) => ({ ...prev, regimenName: undefined, drugs: undefined }));
  };

  const updateDrugDraft = (id: string, patch: Partial<DrugDraft>) => {
    setDrugDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
    setFormErrors((prev) => ({ ...prev, drugs: undefined }));
  };

  const adjustDrugNumber = (id: string, field: 'daysStr' | 'startDayStr', delta: number) => {
    setDrugDrafts((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d;
        const curr = parsePositiveInt(d[field]) ?? 1;
        const next = Math.max(1, Math.min(365, curr + delta));
        return { ...d, [field]: String(next) };
      })
    );
    setFormErrors((prev) => ({ ...prev, drugs: undefined }));
  };

  const handleQuickAddDrugName = (drugName: string) => {
    setDrugDrafts((prev) => {
      const emptyIdx = prev.findIndex((d) => !d.name.trim());
      if (emptyIdx >= 0) {
        return prev.map((d, idx) => (idx === emptyIdx ? { ...d, name: drugName } : d));
      }
      return [
        ...prev,
        {
          id: createId('cdrg'),
          name: drugName,
          daysStr: '3',
          startDayStr: '1',
          dosageNote: '',
        },
      ];
    });
    setFormErrors((prev) => ({ ...prev, drugs: undefined }));
  };

  const handleSave = async () => {
    const errs: Partial<Record<ErrKey, string>> = {};
    if (!regimenName.trim()) {
      errs.regimenName = '请填写治疗方案名称（如 IA方案、VA方案）';
    }
    if (parseValidDateUtc(startDate) === null) {
      errs.startDate = '请选择有效的疗程开始日期';
    }
    if (endDateMode === 'manual' && manualEndDate.trim()) {
      if (parseValidDateUtc(manualEndDate) === null) {
        errs.endDate = '请选择有效的疗程结束日期';
      } else if (
        parseValidDateUtc(startDate) !== null &&
        manualEndDate.trim() < startDate.trim()
      ) {
        errs.endDate = '结束日期不能早于开始日期';
      }
    }

    const validDrugs: TreatmentCourseDrug[] = [];
    for (let i = 0; i < drugDrafts.length; i++) {
      const d = drugDrafts[i];
      const trimmedName = d.name.trim();
      const hasAnyField = Boolean(trimmedName || d.dosageNote.trim());
      if (!trimmedName) {
        if (drugDrafts.length === 1 || hasAnyField) {
          errs.drugs = `第 ${i + 1} 种药物名称不能为空（或点击右侧垃圾桶移除空行）`;
          break;
        }
        continue;
      }
      const daysVal = parsePositiveInt(d.daysStr);
      const startDayVal = parsePositiveInt(d.startDayStr);
      if (daysVal === null) {
        errs.drugs = `请为「${trimmedName}」填写 1~365 的有效用药天数`;
        break;
      }
      if (startDayVal === null) {
        errs.drugs = `请为「${trimmedName}」填写 1~365 的起始天数（如 D1 填 1）`;
        break;
      }
      validDrugs.push({
        id: d.id,
        name: trimmedName,
        days: daysVal,
        startDayOffset: startDayVal,
        ...(d.dosageNote.trim() ? { dosageNote: d.dosageNote.trim() } : {}),
      });
    }

    if (!errs.drugs && validDrugs.length === 0) {
      errs.drugs = '请至少添加一种方案药物并填写用药天数';
    }

    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      modalScrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    const computedEnd =
      endDateMode === 'manual' &&
      manualEndDate.trim() &&
      parseValidDateUtc(manualEndDate) !== null &&
      manualEndDate.trim() >= startDate.trim()
        ? manualEndDate.trim()
        : computeAutoCourseEndDate(startDate.trim(), validDrugs);

    const saved = await saveTreatmentCourse({
      id: editingId ?? undefined,
      createdAt: editingCreatedAt,
      profileId: activeProfileId,
      courseIndexLabel: courseIndexLabel.trim(),
      regimenName: regimenName.trim(),
      startDate: startDate.trim(),
      endDate: computedEnd,
      drugs: validDrugs,
      hospitalName: hospitalName.trim(),
      note: note.trim(),
    });

    await loadData(activeProfileId);
    setModalOpen(false);
    showToast(
      'success',
      `已保存「${saved.courseIndexLabel ? `${saved.courseIndexLabel} · ` : ''}${saved.regimenName}」`
    );
  };

  const handleDelete = (course: TreatmentCourse) => {
    const runDelete = async () => {
      await deleteTreatmentCourse(course.id);
      await loadData(activeProfileId);
      showToast('success', `已删除疗程「${course.regimenName}」`);
    };
    if (Platform.OS === 'web') {
      void runDelete();
      return;
    }
    Alert.alert(
      '删除疗程记录',
      `确定删除「${course.courseIndexLabel ? `${course.courseIndexLabel} · ` : ''}${course.regimenName}」吗？`,
      [
        { text: '取消', style: 'cancel' },
        { text: '删除', style: 'destructive', onPress: () => void runDelete() },
      ]
    );
  };

  const activeCourse = useMemo(() => {
    return courses.find((c) => computeTreatmentCourseStatus(c, todayStr).phase === 'active') ?? null;
  }, [courses, todayStr]);

  const activeStatus = useMemo(
    () => (activeCourse ? computeTreatmentCourseStatus(activeCourse, todayStr) : null),
    [activeCourse, todayStr]
  );

  const activeCourseSummaryText = useMemo(() => {
    if (!activeCourse || !activeStatus) {
      return courses.length > 0
        ? `最近方案：${courses[0].regimenName} · 联动趋势与摘要`
        : '记录各疗程方案与药物天数';
    }
    const drugNames =
      activeStatus.activeDrugsToday.length > 0
        ? activeStatus.activeDrugsToday.map((d) => d.name).join('、')
        : '间歇观察日';
    return `进行中 D${activeStatus.currentDayIndex}/${activeStatus.totalSpanDays} · 今日 ${drugNames}`;
  }, [activeCourse, activeStatus, courses]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Compact Hero Header */}
        <View style={[styles.heroCard, { backgroundColor: palette.primary }]}>
          <View style={styles.heroTop}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.heroTitle} numberOfLines={1}>
                疗程方案档案
              </Text>
              <Text style={styles.heroSub} numberOfLines={1}>
                共 {courses.length} 个疗程 · 联动趋势图与复诊摘要
              </Text>
            </View>
            {profiles.length > 0 && (
              <ProfileSwitcher
                profiles={profiles}
                activeProfileId={activeProfileId}
                variant="hero_dropdown"
                onProfileChange={(nextId) => {
                  void loadData(nextId);
                }}
              />
            )}
          </View>

          <View style={styles.heroBottomRow}>
            <View style={styles.heroStatusPill}>
              <Ionicons
                name={activeStatus ? 'pulse' : 'sparkles-outline'}
                size={13}
                color="#FFFFFF"
              />
              <Text style={styles.heroStatusText} numberOfLines={1}>
                {activeCourseSummaryText}
              </Text>
            </View>
            <Pressable
              onPress={() => openCreateModal()}
              style={({ pressed }) => [
                styles.heroAddBtn,
                pressed && { opacity: 0.9 },
              ]}>
              <Ionicons name="add" size={16} color={palette.primaryDark} />
              <Text style={[styles.heroAddBtnText, { color: palette.primaryDark }]}>
                记新疗程
              </Text>
            </Pressable>
          </View>
        </View>

        {courses.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            <View style={[styles.emptyIconCircle, { backgroundColor: palette.primarySurface }]}>
              <Ionicons name="flask-outline" size={28} color={palette.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>暂无疗程方案记录</Text>
            <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
              支持分别记录每个疗程使用的具体方案与每种药物的用药天数，例如 IA方案（伊达比星 3 天、阿糖胞苷 7 天）、VA方案或巩固方案等。
            </Text>

            <View style={styles.emptyPresetBlock}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
                一键选用常见方案模板快速开始：
              </Text>
              <View style={styles.presetWrap}>
                {TREATMENT_REGIMEN_PRESETS.slice(0, 4).map((preset) => (
                  <Pressable
                    key={preset.regimenName}
                    onPress={() => openCreateModal(preset)}
                    style={[
                      styles.presetChip,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: palette.primaryDark }}>
                      + {preset.regimenName}
                    </Text>
                    <Text style={{ fontSize: 11, color: palette.textMuted }}>{preset.subtitle}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
        ) : (
          courses.map((course) => {
            const status = computeTreatmentCourseStatus(course, todayStr);
            const accentColor =
              status.phase === 'active'
                ? '#10B981'
                : status.phase === 'upcoming'
                  ? '#F59E0B'
                  : palette.primary;
            const badgeStyle =
              status.phase === 'active'
                ? { bg: '#DCFCE7', text: '#15803D', border: '#86EFAC' }
                : status.phase === 'upcoming'
                  ? { bg: '#FEF3C7', text: '#B45309', border: '#FCD34D' }
                  : { bg: palette.primarySurface, text: palette.primaryDark, border: palette.primarySoft };

            return (
              <View
                key={course.id}
                style={[
                  styles.courseCard,
                  {
                    backgroundColor: palette.card,
                    borderColor: status.phase === 'active' ? accentColor : palette.border,
                    borderLeftColor: accentColor,
                  },
                ]}>
                <View style={styles.courseHeader}>
                  <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                    <View style={styles.courseBadgesRow}>
                      {course.courseIndexLabel ? (
                        <View
                          style={[
                            styles.stagePill,
                            { backgroundColor: palette.cardAlt, borderColor: palette.border },
                          ]}>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: palette.text }}>
                            {course.courseIndexLabel}
                          </Text>
                        </View>
                      ) : null}
                      <View
                        style={[
                          styles.statusPill,
                          { backgroundColor: badgeStyle.bg, borderColor: badgeStyle.border },
                        ]}>
                        <View style={[styles.statusDot, { backgroundColor: badgeStyle.text }]} />
                        <Text style={{ fontSize: 11, fontWeight: '800', color: badgeStyle.text }}>
                          {status.statusLabel}
                        </Text>
                      </View>
                      {course.hospitalName ? (
                        <View
                          style={[
                            styles.stagePill,
                            { backgroundColor: palette.cardAlt, borderColor: palette.border },
                          ]}>
                          <Text
                            style={{ fontSize: 10, fontWeight: '600', color: palette.textSecondary }}
                            numberOfLines={1}>
                            {course.hospitalName}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.courseTitleRow}>
                      <Text style={[styles.regimenTitle, { color: palette.text }]}>
                        {course.regimenName}
                      </Text>
                      <View
                        style={[
                          styles.datePill,
                          { backgroundColor: palette.cardAlt, borderColor: palette.border },
                        ]}>
                        <Ionicons name="calendar-outline" size={12} color={palette.primary} />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textSecondary }}>
                          {course.startDate} 至 {status.effectiveEndDate}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>

                {/* Drug Breakdown with Proportional Duration Bars */}
                <View
                  style={[
                    styles.drugsContainer,
                    { backgroundColor: palette.cardAlt, borderColor: palette.border },
                  ]}>
                  {course.drugs.map((drug, idx) => {
                    const sched = formatCourseDrugSchedule(course.startDate, drug);
                    const barColor = DRUG_BAR_COLORS[idx % DRUG_BAR_COLORS.length];
                    const spanDenom = Math.max(1, status.totalSpanDays);
                    const leftPct = Math.min(92, ((sched.startDay - 1) / spanDenom) * 100);
                    const rawWidthPct = (drug.days / spanDenom) * 100;
                    const widthPct = Math.max(8, Math.min(100 - leftPct, rawWidthPct));

                    return (
                      <View key={drug.id} style={styles.drugTimelineRow}>
                        <View style={styles.drugTimelineHeader}>
                          <View style={styles.drugNameGroup}>
                            <View style={[styles.drugColorDot, { backgroundColor: barColor }]} />
                            <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                              {drug.name}
                            </Text>
                            {drug.dosageNote ? (
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '600',
                                  color: palette.textSecondary,
                                }}>
                                ({drug.dosageNote})
                              </Text>
                            ) : null}
                          </View>
                          <View style={styles.drugScheduleMeta}>
                            <View
                              style={[
                                styles.drugDaysBadge,
                                { backgroundColor: `${barColor}18` },
                              ]}>
                              <Text style={{ fontSize: 11, fontWeight: '800', color: barColor }}>
                                {drug.days} 天
                              </Text>
                            </View>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textSecondary }}>
                              {sched.dayTag}
                              {sched.dateRangeShort ? ` (${sched.dateRangeShort})` : ''}
                            </Text>
                          </View>
                        </View>

                        <View style={[styles.timelineTrack, { backgroundColor: palette.border }]}>
                          <View
                            style={[
                              styles.timelineFill,
                              {
                                backgroundColor: barColor,
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>

                {course.note ? (
                  <View
                    style={[
                      styles.noteBox,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <Ionicons
                      name="document-text-outline"
                      size={14}
                      color={palette.textSecondary}
                      style={{ marginTop: 1 }}
                    />
                    <Text style={{ flex: 1, fontSize: 12, color: palette.textSecondary, lineHeight: 18 }}>
                      {course.note}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.cardActions}>
                  <Pressable
                    onPress={() => openCloneModal(course)}
                    style={[
                      styles.actionPillBtn,
                      { backgroundColor: palette.infoSoft, borderColor: `${palette.info}33` },
                    ]}>
                    <Ionicons name="copy-outline" size={14} color={palette.info} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: palette.info }}>
                      复用开新疗程
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => openEditModal(course)}
                    style={[
                      styles.actionPillBtn,
                      { backgroundColor: palette.primarySurface, borderColor: palette.primarySoft },
                    ]}>
                    <Ionicons name="create-outline" size={14} color={palette.primaryDark} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                      编辑
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleDelete(course)}
                    style={[
                      styles.actionPillBtn,
                      { backgroundColor: palette.highSoft, borderColor: `${palette.high}33` },
                    ]}>
                    <Ionicons name="trash-outline" size={14} color={palette.high} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: palette.high }}>
                      删除
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Auto-dismiss Floating Toast */}
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.toastWrap,
            {
              opacity: toastOpacity,
              backgroundColor: toast.type === 'success' ? '#0F766E' : '#DC2626',
            },
          ]}>
          <Ionicons
            name={toast.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
            size={18}
            color="#FFFFFF"
          />
          <Text style={styles.toastText}>{toast.text}</Text>
        </Animated.View>
      ) : null}

      {/* Add / Edit Treatment Course Modal */}
      <Modal
        visible={modalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setModalOpen(false)}>
        <KeyboardModalContainer onBackdropPress={() => setModalOpen(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                {editingId ? '编辑疗程方案' : '记录治疗疗程方案'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

            <FormErrorSummary
              errors={Object.values(formErrors).filter((v): v is string => Boolean(v))}
            />

            <ScrollView
              ref={modalScrollRef}
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}>
              {/* Regimen Quick Templates */}
              <Text style={[styles.sectionMiniLabel, { color: palette.textSecondary }]}>
                常用化疗/治疗方案一键套用（套用后可自由修改天数与药物）
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalPresets}>
                {TREATMENT_REGIMEN_PRESETS.map((preset) => {
                  const selected = regimenName.trim() === preset.regimenName;
                  return (
                    <Pressable
                      key={preset.regimenName}
                      onPress={() => applyPresetInModal(preset)}
                      style={[
                        styles.regimenPresetChip,
                        {
                          backgroundColor: selected ? palette.primarySurface : palette.cardAlt,
                          borderColor: selected ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '800',
                          color: selected ? palette.primaryDark : palette.text,
                        }}>
                        {preset.regimenName}
                      </Text>
                      <Text style={{ fontSize: 10, color: palette.textMuted }}>
                        {preset.subtitle}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <FormLabel label="疗程序号 / 阶段" hint="选填，如 诱导第1疗程" />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalPresets}>
                {TREATMENT_COURSE_STAGE_PRESETS.map((stg) => {
                  const active = courseIndexLabel.trim() === stg;
                  return (
                    <Pressable
                      key={stg}
                      onPress={() => setCourseIndexLabel(active ? '' : stg)}
                      style={[
                        styles.smallChip,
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
                        {stg}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <TextInput
                value={courseIndexLabel}
                onChangeText={setCourseIndexLabel}
                placeholder="例如：诱导第1疗程、巩固第2疗程、移植预处理"
                placeholderTextColor={palette.textMuted}
                style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              />

              <FormLabel label="治疗方案名称" required />
              <TextInput
                value={regimenName}
                onChangeText={(t) => {
                  setRegimenName(t);
                  setFormErrors((prev) => ({ ...prev, regimenName: undefined }));
                }}
                placeholder="例如：IA方案、VA方案、HD-AraC、FLAG方案"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: formErrors.regimenName ? palette.high : palette.border,
                    borderWidth: formErrors.regimenName ? 1.5 : 1,
                  },
                ]}
              />
              <FieldErrorText error={formErrors.regimenName} />

              <View style={styles.datesTwoCol}>
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <FormLabel label="开始日期 (D1)" required />
                  <DatePickerField
                    value={startDate}
                    onChange={(val) => {
                      setStartDate(val);
                      setFormErrors((prev) => ({ ...prev, startDate: undefined, endDate: undefined }));
                    }}
                    hasError={Boolean(formErrors.startDate)}
                  />
                  <FieldErrorText error={formErrors.startDate} />
                </View>

                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <FormLabel
                    label="结束日期"
                    hint={endDateMode === 'auto' ? '自动推算' : '手动指定'}
                  />
                  <DatePickerField
                    value={resolvedPreviewEndDate}
                    minimumDateStr={parseValidDateUtc(startDate) !== null ? startDate : undefined}
                    allowClear={endDateMode === 'manual'}
                    onChange={(val) => {
                      if (!val) {
                        setEndDateMode('auto');
                        setManualEndDate('');
                      } else {
                        setEndDateMode('manual');
                        setManualEndDate(val);
                      }
                      setFormErrors((prev) => ({ ...prev, endDate: undefined }));
                    }}
                    hasError={Boolean(formErrors.endDate)}
                  />
                  <FieldErrorText error={formErrors.endDate} />
                </View>
              </View>

              <View
                style={[
                  styles.spanPreviewStrip,
                  { backgroundColor: palette.primarySurface, borderColor: palette.primarySoft },
                ]}>
                <Ionicons name="time-outline" size={15} color={palette.primaryDark} />
                <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                  本疗程跨度：{startDate || '--'} 至 {resolvedPreviewEndDate || '--'}（共 {previewSpanDays} 天）
                </Text>
                {endDateMode === 'manual' && (
                  <Pressable
                    onPress={() => {
                      setEndDateMode('auto');
                      setManualEndDate('');
                      setFormErrors((prev) => ({ ...prev, endDate: undefined }));
                    }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: palette.primary }}>
                      按用药推算
                    </Text>
                  </Pressable>
                )}
              </View>

              {/* Per-Drug Duration Editor */}
              <View style={styles.drugsHeaderRow}>
                <FormLabel label="方案药物与用药天数" required />
                <Pressable
                  onPress={() => setShowDrugPicker((p) => !p)}
                  style={[
                    styles.smallChip,
                    {
                      backgroundColor: showDrugPicker ? palette.primarySurface : palette.cardAlt,
                      borderColor: showDrugPicker ? palette.primary : palette.border,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: showDrugPicker ? palette.primaryDark : palette.textSecondary,
                    }}>
                    {showDrugPicker ? '收起常用药' : '+ 选常用化疗药'}
                  </Text>
                </Pressable>
              </View>

              {showDrugPicker && (
                <View style={styles.drugPresetGrid}>
                  {COMMON_CHEMO_DRUG_PRESETS.map((dName) => (
                    <Pressable
                      key={dName}
                      onPress={() => handleQuickAddDrugName(dName)}
                      style={[
                        styles.smallChip,
                        { backgroundColor: palette.cardAlt, borderColor: palette.border },
                      ]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: palette.text }}>
                        + {dName}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}

              <View style={{ gap: 8 }}>
                {drugDrafts.map((draft, idx) => {
                  const previewDays = parsePositiveInt(draft.daysStr) ?? 1;
                  const previewStart = parsePositiveInt(draft.startDayStr) ?? 1;
                  const sched = formatCourseDrugSchedule(startDate, {
                    days: previewDays,
                    startDayOffset: previewStart,
                  });

                  return (
                    <View
                      key={draft.id}
                      style={[
                        styles.drugEditCard,
                        { backgroundColor: palette.cardAlt, borderColor: palette.border },
                      ]}>
                      <View style={styles.drugEditTopRow}>
                        <Text style={{ fontSize: 12, fontWeight: '800', color: palette.primaryDark }}>
                          药物 {idx + 1}
                        </Text>
                        <Text
                          style={{ flex: 1, fontSize: 11, color: palette.textMuted }}
                          numberOfLines={1}>
                          {sched.dayTag}
                          {sched.dateRangeShort ? ` · ${sched.dateRangeShort}` : ''}
                        </Text>
                        {drugDrafts.length > 1 && (
                          <Pressable
                            hitSlop={8}
                            onPress={() =>
                              setDrugDrafts((prev) => prev.filter((item) => item.id !== draft.id))
                            }>
                            <Ionicons name="trash-outline" size={16} color={palette.high} />
                          </Pressable>
                        )}
                      </View>

                      <TextInput
                        value={draft.name}
                        onChangeText={(t) => updateDrugDraft(draft.id, { name: t })}
                        placeholder="药品名称（如 伊达比星、阿糖胞苷）"
                        placeholderTextColor={palette.textMuted}
                        style={[
                          styles.input,
                          {
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderColor: palette.border,
                          },
                        ]}
                      />

                      {/* Full-width inline stepper rows (prevents clipping on narrow screens) */}
                      <View
                        style={[
                          styles.stepperFieldRow,
                          { backgroundColor: palette.card, borderColor: palette.border },
                        ]}>
                        <View style={styles.stepperLabelWrap}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>
                            用药天数
                          </Text>
                          <Text style={{ fontSize: 10, color: palette.textMuted }}>
                            共持续几天
                          </Text>
                        </View>
                        <View style={styles.stepperControls}>
                          <Pressable
                            onPress={() => adjustDrugNumber(draft.id, 'daysStr', -1)}
                            style={[
                              styles.stepperBtn,
                              { backgroundColor: palette.cardAlt, borderColor: palette.border },
                            ]}>
                            <Ionicons name="remove" size={15} color={palette.text} />
                          </Pressable>
                          <TextInput
                            value={draft.daysStr}
                            onChangeText={(t) =>
                              updateDrugDraft(draft.id, { daysStr: sanitizeDigits(t) })
                            }
                            keyboardType="number-pad"
                            maxLength={3}
                            style={[
                              styles.stepperInput,
                              {
                                backgroundColor: palette.cardAlt,
                                color: palette.text,
                                borderColor: palette.border,
                              },
                            ]}
                          />
                          <Pressable
                            onPress={() => adjustDrugNumber(draft.id, 'daysStr', 1)}
                            style={[
                              styles.stepperBtn,
                              { backgroundColor: palette.cardAlt, borderColor: palette.border },
                            ]}>
                            <Ionicons name="add" size={15} color={palette.text} />
                          </Pressable>
                          <Text style={styles.stepperUnitText}>天</Text>
                        </View>
                      </View>

                      <View
                        style={[
                          styles.stepperFieldRow,
                          { backgroundColor: palette.card, borderColor: palette.border },
                        ]}>
                        <View style={styles.stepperLabelWrap}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>
                            起始第几天
                          </Text>
                          <Text style={{ fontSize: 10, color: palette.textMuted }}>
                            D1 表示疗程第1天
                          </Text>
                        </View>
                        <View style={styles.stepperControls}>
                          <Text style={[styles.stepperPrefixText, { color: palette.primaryDark }]}>
                            D
                          </Text>
                          <Pressable
                            onPress={() => adjustDrugNumber(draft.id, 'startDayStr', -1)}
                            style={[
                              styles.stepperBtn,
                              { backgroundColor: palette.cardAlt, borderColor: palette.border },
                            ]}>
                            <Ionicons name="remove" size={15} color={palette.text} />
                          </Pressable>
                          <TextInput
                            value={draft.startDayStr}
                            onChangeText={(t) =>
                              updateDrugDraft(draft.id, { startDayStr: sanitizeDigits(t) })
                            }
                            keyboardType="number-pad"
                            maxLength={3}
                            style={[
                              styles.stepperInput,
                              {
                                backgroundColor: palette.cardAlt,
                                color: palette.text,
                                borderColor: palette.border,
                              },
                            ]}
                          />
                          <Pressable
                            onPress={() => adjustDrugNumber(draft.id, 'startDayStr', 1)}
                            style={[
                              styles.stepperBtn,
                              { backgroundColor: palette.cardAlt, borderColor: palette.border },
                            ]}>
                            <Ionicons name="add" size={15} color={palette.text} />
                          </Pressable>
                        </View>
                      </View>

                      <TextInput
                        value={draft.dosageNote}
                        onChangeText={(t) => updateDrugDraft(draft.id, { dosageNote: t })}
                        placeholder="剂量/用法备注（选填，如 10mg qd、隔日）"
                        placeholderTextColor={palette.textMuted}
                        style={[
                          styles.input,
                          {
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderColor: palette.border,
                            fontSize: 12,
                            paddingVertical: 8,
                          },
                        ]}
                      />
                    </View>
                  );
                })}

                <Pressable
                  onPress={() => setDrugDrafts((prev) => [...prev, makeEmptyDrugDraft(1, 3)])}
                  style={[
                    styles.addDrugRowBtn,
                    { backgroundColor: palette.primarySurface, borderColor: palette.primary },
                  ]}>
                  <Ionicons name="add-circle-outline" size={16} color={palette.primaryDark} />
                  <Text style={{ fontSize: 12, fontWeight: '800', color: palette.primaryDark }}>
                    添加一种方案药物
                  </Text>
                </Pressable>
              </View>
              <FieldErrorText error={formErrors.drugs} />

              <FormLabel label="医院 / 科室" hint="选填" />
              <TextInput
                value={hospitalName}
                onChangeText={setHospitalName}
                placeholder="例如：血液科住院一病区"
                placeholderTextColor={palette.textMuted}
                style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              />

              <FormLabel label="疗程备注 / 反应与疗效" hint="选填" />
              <TextInput
                value={note}
                onChangeText={setNote}
                multiline
                placeholder="例如：第6天出现粒缺发热，后骨穿评估达完全缓解(CR)"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.input,
                  { color: palette.text, borderColor: palette.border, minHeight: 72, textAlignVertical: 'top' },
                ]}
              />

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setModalOpen(false)}
                  style={[styles.modalCancelBtn, { borderColor: palette.border }]}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textSecondary }}>
                    取消
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleSave()}
                  style={[styles.modalSaveBtn, { backgroundColor: palette.primary }]}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                    保存疗程记录
                  </Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardModalContainer>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 14, gap: 10, paddingBottom: 32 },
  heroCard: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  heroSub: {
    color: 'rgba(255,255,255,0.84)',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  heroBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroStatusPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  heroStatusText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  heroAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  heroAddBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 12,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptySub: { fontSize: 13, lineHeight: 20, textAlign: 'center' },
  emptyPresetBlock: { width: '100%', gap: 8, marginTop: 4 },
  presetWrap: { gap: 8 },
  presetChip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
  },
  courseCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 12,
    gap: 8,
  },
  courseHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  courseBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  stagePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  courseTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  regimenTitle: { fontSize: 16, fontWeight: '900' },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
  },
  drugsContainer: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 9,
    gap: 8,
  },
  drugTimelineRow: { gap: 4 },
  drugTimelineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  drugNameGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  drugColorDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  drugScheduleMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  drugDaysBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
  },
  timelineTrack: {
    height: 5,
    borderRadius: 999,
    overflow: 'hidden',
    position: 'relative',
  },
  timelineFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 999,
  },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 2,
  },
  actionPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  toastWrap: {
    position: 'absolute',
    top: 12,
    left: 16,
    right: 16,
    zIndex: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 6,
  },
  toastText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  modalCard: {
    maxHeight: '92%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 22,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  modalBody: { gap: 10, paddingBottom: 20 },
  sectionMiniLabel: { fontSize: 12, fontWeight: '700' },
  horizontalPresets: { gap: 8, paddingVertical: 2 },
  regimenPresetChip: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
    gap: 2,
  },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
    minWidth: 0,
  },
  datesTwoCol: { flexDirection: 'row', gap: 10 },
  spanPreviewStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  drugsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  drugPresetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  drugEditCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  drugEditTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  stepperLabelWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  stepperBtn: {
    width: 32,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInput: {
    width: 52,
    minWidth: 0,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '800',
    paddingHorizontal: 4,
  },
  stepperPrefixText: {
    fontSize: 13,
    fontWeight: '900',
    marginRight: 2,
  },
  stepperUnitText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
    marginLeft: 2,
  },
  addDrugRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  modalSaveBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
});
