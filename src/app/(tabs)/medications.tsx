import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';

import { DatePickerField, TimePickerModal } from '@/components/DateTimePickerField';
import {
  FieldErrorText,
  FormErrorSummary,
  FormLabel,
  SelectDropdown,
} from '@/components/FormFeedback';
import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';
import {
  type MedicationCelebrationData,
  MedicationCelebrationModal,
} from '@/components/MedicationCelebrationModal';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_MEDICATION_TIME_PRESETS,
  DEFAULT_PROFILE_ID,
  MAX_MEDICATION_TIME_PRESETS,
  MEDICATION_MEAL_TAG_LABELS,
  WEEKDAY_SHORT_LABELS,
  appendMedicationTimeSlot,
  computeMedicationStockForecast,
  computeTreatmentCourseStatus,
  createId,
  deleteMedication,
  evaluateBloodDrawHoldWarning,
  filterByProfile,
  formatDateStr,
  formatMedicationDosageSummary,
  formatMedicationScheduleSummary,
  formatSlotDosageText,
  getActiveProfileId,
  getDailyTotalDose,
  getDoseAmountForTime,
  getLogsForDate,
  getLogsForDateRange,
  getMedicationCyclePhase,
  getMedicationTimePresets,
  getRecheckPlans,
  isMedicationScheduledOnDate,
  listMedications,
  listTreatmentCourses,
  normalizeMedicationTimePresets,
  normalizeProfileId,
  parseValidDateUtc,
  roundStockQty,
  saveMedication,
  setDoseLogStatus,
  setMedicationTimePresets,
  subscribeActiveProfileChange,
} from '@/db/database';
import {
  cancelMedicationReminders,
  scheduleMedicationReminders,
  scheduleMedicationStockReminder,
} from '@/services/notifications';
import type {
  MedicationDoseChange,
  MedicationDoseStatus,
  MedicationLog,
  MedicationMealTag,
  MedicationPlan,
  MedicationScheduleType,
  RecheckPlan,
  TreatmentCourse,
} from '@/types/domain';

const MEAL_TAG_OPTIONS: MedicationMealTag[] = [
  'none',
  'strict_q12h',
  'fasting',
  'before_meal',
  'with_meal',
  'after_meal',
  'bedtime',
];

const CYCLE_PRESETS: Array<{ label: string; take: number; rest: number }> = [
  { label: '服14停14(维奈克拉)', take: 14, rest: 14 },
  { label: '服21停7', take: 21, rest: 7 },
  { label: '服5停23', take: 5, rest: 23 },
  { label: '服7停7', take: 7, rest: 7 },
];

const DAILY_COUNT_PRESETS = [1, 2, 3, 4, 5];
const STOCK_UNIT_PRESETS = ['颗', '片', '粒', '袋', '支'];
const MAX_STOCK_ALERT_DAYS = 15;
const STOCK_THRESHOLD_DAY_OPTIONS = Array.from(
  { length: MAX_STOCK_ALERT_DAYS + 1 },
  (_, day) => ({
    value: String(day),
    label: day === 0 ? '用完当天提醒 (0 天)' : `提前 ${day} 天`,
  })
);

interface DoseEntry {
  plan: MedicationPlan;
  time: string;
  status: MedicationDoseStatus;
  historicalOnly?: boolean;
}

function getMonthBounds(year: number, monthIndexZeroBased: number) {
  const daysInMonth = new Date(year, monthIndexZeroBased + 1, 0).getDate();
  const firstWeekday = new Date(year, monthIndexZeroBased, 1).getDay();
  const monthStr = String(monthIndexZeroBased + 1).padStart(2, '0');
  const monthStart = `${year}-${monthStr}-01`;
  const monthEnd = `${year}-${monthStr}-${String(daysInMonth).padStart(2, '0')}`;
  return { daysInMonth, firstWeekday, monthStr, monthStart, monthEnd };
}

function buildDoseEntriesForDate(
  plans: MedicationPlan[],
  dateLogs: MedicationLog[],
  dateStr: string
): DoseEntry[] {
  const logMap = new Map<string, MedicationLog>(
    dateLogs.map((l) => [`${l.planId}_${l.scheduledTime}`, l])
  );
  const planMap = new Map<string, MedicationPlan>(plans.map((p) => [p.id, p]));
  const seenKeys = new Set<string>();
  const entries: DoseEntry[] = [];

  for (const plan of plans.filter((p) => isMedicationScheduledOnDate(p, dateStr))) {
    for (const time of plan.timesOfDay) {
      const key = `${plan.id}_${time}`;
      seenKeys.add(key);
      entries.push({
        plan,
        time,
        status: logMap.get(key)?.status ?? 'none',
      });
    }
  }

  for (const log of dateLogs) {
    const key = `${log.planId}_${log.scheduledTime}`;
    if (seenKeys.has(key)) continue;
    const plan = planMap.get(log.planId);
    if (!plan) continue;
    entries.push({
      plan,
      time: log.scheduledTime,
      status: log.status,
      historicalOnly: true,
    });
  }

  return entries.sort((a, b) => a.time.localeCompare(b.time));
}

function sanitizePositiveIntInput(text: string): string {
  return text.replace(/[^0-9]/g, '');
}

function sanitizeDecimalInput(text: string): string {
  const cleaned = text.replace(/[^0-9.]/g, '');
  const firstDot = cleaned.indexOf('.');
  if (firstDot === -1) return cleaned;
  return cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, '');
}

export default function MedicationsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const [tab, setTab] = useState<'today' | 'calendar' | 'plans'>('today');
  const [plans, setPlans] = useState<MedicationPlan[]>([]);
  const [recheckPlans, setRecheckPlans] = useState<RecheckPlan[]>([]);
  const [treatmentCourses, setTreatmentCourses] = useState<TreatmentCourse[]>([]);
  const [todayLogs, setTodayLogs] = useState<MedicationLog[]>([]);
  const [monthLogs, setMonthLogs] = useState<MedicationLog[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);
  const [celebration, setCelebration] = useState<MedicationCelebrationData | null>(null);
  const [expandedHistoryPlanIds, setExpandedHistoryPlanIds] = useState<Record<string, boolean>>({});

  const todayStr = formatDateStr();
  const nowDate = new Date();
  const [calYear, setCalYear] = useState(nowDate.getFullYear());
  const [calMonth, setCalMonth] = useState(nowDate.getMonth());
  const [selectedDateStr, setSelectedDateStr] = useState(todayStr);

  // Add / Edit Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [existingCreatedAt, setExistingCreatedAt] = useState<string | undefined>(undefined);
  const [existingActive, setExistingActive] = useState(true);
  const [existingNotifIds, setExistingNotifIds] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [dailyCountStr, setDailyCountStr] = useState('2');
  const [stockUnit, setStockUnit] = useState('片');
  const [scheduleType, setScheduleType] = useState<MedicationScheduleType>('daily');
  const [intervalDaysStr, setIntervalDaysStr] = useState('2');
  const [weekdays, setWeekdays] = useState<number[]>([1, 3, 5]);
  const [cycleTakeDaysStr, setCycleTakeDaysStr] = useState('14');
  const [cycleRestDaysStr, setCycleRestDaysStr] = useState('14');
  const [mealTag, setMealTag] = useState<MedicationMealTag>('none');
  const [holdBeforeBloodDraw, setHoldBeforeBloodDraw] = useState(false);
  const [existingDoseHistory, setExistingDoseHistory] = useState<MedicationDoseChange[]>([]);
  const [existingDosageSummary, setExistingDosageSummary] = useState('');
  const [doseChangeReason, setDoseChangeReason] = useState('');
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState('');
  const [savedTimePresets, setSavedTimePresets] = useState<string[]>(
    DEFAULT_MEDICATION_TIME_PRESETS
  );
  const [timeChipOptions, setTimeChipOptions] = useState<string[]>(
    DEFAULT_MEDICATION_TIME_PRESETS
  );
  const [timesOfDay, setTimesOfDay] = useState<string[]>(['08:00', '20:00']);
  const [doseStrByTime, setDoseStrByTime] = useState<Record<string, string>>({
    '08:00': '1',
    '20:00': '1',
  });
  const [customTimePickerOpen, setCustomTimePickerOpen] = useState(false);
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [note, setNote] = useState('');

  // Dynamic stock tracking fields (consumption comes automatically from timesOfDay + doseStrByTime)
  const [stockTrackingEnabled, setStockTrackingEnabled] = useState(false);
  const [stockQuantityStr, setStockQuantityStr] = useState('42');
  const [stockThresholdDaysStr, setStockThresholdDaysStr] = useState('3');
  const [stockThresholdDropdownOpen, setStockThresholdDropdownOpen] = useState(false);
  const [existingStockNotifId, setExistingStockNotifId] = useState<string | null>(null);

  // Quick stock adjust/refill modal state
  const [stockModalPlan, setStockModalPlan] = useState<MedicationPlan | null>(null);
  const [adjustQtyStr, setAdjustQtyStr] = useState('');
  const [adjustThresholdStr, setAdjustThresholdStr] = useState('3');
  const [adjustThresholdDropdownOpen, setAdjustThresholdDropdownOpen] = useState(false);
  const [stockErrors, setStockErrors] = useState<{ qty?: string; threshold?: string }>({});

  // Main form validation errors
  const medModalScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  type MedErrorKey =
    | 'name'
    | 'intervalDays'
    | 'weekdays'
    | 'cycleDays'
    | 'dailyCount'
    | 'timesOfDay'
    | 'dosePerTime'
    | 'startDate'
    | 'endDate'
    | 'stockQuantity'
    | 'stockThresholdDays';
  const [formErrors, setFormErrors] = useState<Partial<Record<MedErrorKey, string>>>({});
  const [invalidDoseTimes, setInvalidDoseTimes] = useState<string[]>([]);

  const clearFormError = (key: MedErrorKey) => {
    setFormErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const { daysInMonth, firstWeekday, monthStr, monthStart, monthEnd } = useMemo(
    () => getMonthBounds(calYear, calMonth),
    [calYear, calMonth]
  );

  const loadAll = useCallback(
    async () => {
      const storedActiveId = await getActiveProfileId();
      const profId = normalizeProfileId(storedActiveId);
      setActiveProfileIdState(profId);

      const [medList, tLogs, mLogs, rPlans, courseList, medTimePresets] = await Promise.all([
        listMedications(profId),
        getLogsForDate(todayStr),
        getLogsForDateRange(monthStart, monthEnd),
        getRecheckPlans(),
        listTreatmentCourses(profId),
        getMedicationTimePresets(),
      ]);
      setPlans(medList);
      setTodayLogs(tLogs);
      setMonthLogs(mLogs);
      setRecheckPlans(filterByProfile(rPlans, profId));
      setTreatmentCourses(courseList);
      setSavedTimePresets(normalizeMedicationTimePresets(medTimePresets));
    },
    [todayStr, monthStart, monthEnd]
  );

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  useEffect(() => {
    return subscribeActiveProfileChange(() => {
      void loadAll();
    });
  }, [loadAll]);

  const openAddModal = () => {
    setEditingId(null);
    setExistingCreatedAt(undefined);
    setExistingActive(true);
    setExistingNotifIds([]);
    setName('');
    setDailyCountStr('2');
    setStockUnit('片');
    setScheduleType('daily');
    setIntervalDaysStr('2');
    setWeekdays([1, 3, 5]);
    setCycleTakeDaysStr('14');
    setCycleRestDaysStr('14');
    setMealTag('none');
    setHoldBeforeBloodDraw(false);
    setExistingDoseHistory([]);
    setExistingDosageSummary('');
    setDoseChangeReason('');
    const baseOptions = normalizeMedicationTimePresets(savedTimePresets);
    const defaultSelected =
      baseOptions.includes('08:00') && baseOptions.includes('20:00')
        ? ['08:00', '20:00']
        : baseOptions.slice(0, Math.min(2, baseOptions.length));
    const defaultDoses: Record<string, string> = {};
    for (const t of defaultSelected) {
      defaultDoses[t] = '1';
    }
    setStartDate(todayStr);
    setEndDate('');
    setTimeChipOptions(baseOptions);
    setTimesOfDay(defaultSelected);
    setDoseStrByTime(defaultDoses);
    setCustomTimePickerOpen(false);
    setReminderEnabled(Platform.OS !== 'web');
    setNote('');
    setStockTrackingEnabled(false);
    setStockQuantityStr('42');
    setStockThresholdDaysStr('3');
    setStockThresholdDropdownOpen(false);
    setExistingStockNotifId(null);
    setFormErrors({});
    setInvalidDoseTimes([]);
    setModalVisible(true);
  };

  const openEditModal = (plan: MedicationPlan) => {
    const initialDoses: Record<string, string> = {};
    for (const t of plan.timesOfDay) {
      initialDoses[t] = String(getDoseAmountForTime(plan, t));
    }
    setEditingId(plan.id);
    setExistingCreatedAt(plan.createdAt);
    setExistingActive(plan.active);
    setExistingNotifIds(plan.notificationIds);
    setName(plan.name);
    setDailyCountStr(String(Math.max(1, plan.timesOfDay.length)));
    setStockUnit(plan.stockUnit?.trim() || '片');
    setScheduleType(plan.scheduleType ?? 'daily');
    setIntervalDaysStr(String(plan.intervalDays ?? 2));
    setWeekdays(plan.weekdays && plan.weekdays.length > 0 ? plan.weekdays : [1, 3, 5]);
    setCycleTakeDaysStr(String(plan.cycleTakeDays ?? 14));
    setCycleRestDaysStr(String(plan.cycleRestDays ?? 14));
    setMealTag(plan.mealTag ?? 'none');
    setHoldBeforeBloodDraw(Boolean(plan.holdBeforeBloodDraw));
    setExistingDoseHistory(plan.doseHistory ?? []);
    setExistingDosageSummary(`${formatMedicationDosageSummary(plan)}（${formatMedicationScheduleSummary(plan)}）`);
    setDoseChangeReason('');
    let mergedOptions = normalizeMedicationTimePresets(savedTimePresets);
    for (const t of plan.timesOfDay) {
      mergedOptions = appendMedicationTimeSlot(mergedOptions, t, plan.timesOfDay).nextOptions;
    }
    setStartDate(plan.startDate);
    setEndDate(plan.endDate ?? '');
    setTimeChipOptions(mergedOptions);
    setTimesOfDay([...plan.timesOfDay]);
    setDoseStrByTime(initialDoses);
    setCustomTimePickerOpen(false);
    setReminderEnabled(plan.reminderEnabled);
    setNote(plan.note);
    setStockTrackingEnabled(Boolean(plan.stockTrackingEnabled));
    setStockQuantityStr(
      plan.stockQuantity !== null && plan.stockQuantity !== undefined
        ? String(plan.stockQuantity)
        : ''
    );
    setStockThresholdDaysStr(
      String(Math.min(MAX_STOCK_ALERT_DAYS, Math.max(0, plan.stockLowThresholdDays ?? 3)))
    );
    setStockThresholdDropdownOpen(false);
    setExistingStockNotifId(plan.stockNotificationId ?? null);
    setFormErrors({});
    setInvalidDoseTimes([]);
    setModalVisible(true);
  };

  const openStockAdjustModal = (plan: MedicationPlan) => {
    setStockModalPlan(plan);
    setAdjustQtyStr(
      plan.stockQuantity !== null && plan.stockQuantity !== undefined
        ? String(plan.stockQuantity)
        : '0'
    );
    setAdjustThresholdStr(
      String(Math.min(MAX_STOCK_ALERT_DAYS, Math.max(0, plan.stockLowThresholdDays ?? 3)))
    );
    setAdjustThresholdDropdownOpen(false);
    setStockErrors({});
  };

  const toggleTimeChip = (time: string) => {
    setTimesOfDay((prev) => {
      if (prev.includes(time)) {
        if (prev.length <= 1) return prev;
        return prev.filter((t) => t !== time);
      }
      setDoseStrByTime((dPrev) => {
        if (dPrev[time]) return dPrev;
        const firstExisting = prev[0] ? dPrev[prev[0]] : undefined;
        return { ...dPrev, [time]: firstExisting || '1' };
      });
      return [...prev, time];
    });
  };

  const toggleWeekdayChip = (day: number) => {
    setWeekdays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const handleAddPickedTime = (pickedTime: string) => {
    const clean = pickedTime.trim();
    if (!/^\d{2}:\d{2}$/.test(clean)) return;

    const { nextOptions, removedTime } = appendMedicationTimeSlot(
      timeChipOptions,
      clean,
      timesOfDay
    );
    setTimeChipOptions(nextOptions);
    setTimesOfDay((prev) => {
      const withoutRemoved = removedTime ? prev.filter((t) => t !== removedTime) : prev;
      return withoutRemoved.includes(clean) ? withoutRemoved : [...withoutRemoved, clean];
    });
    setDoseStrByTime((dPrev) => {
      const nextMap = { ...dPrev };
      if (removedTime) {
        delete nextMap[removedTime];
      }
      if (!nextMap[clean]) {
        const firstExisting = timesOfDay[0] ? dPrev[timesOfDay[0]] : undefined;
        nextMap[clean] = firstExisting || '1';
      }
      return nextMap;
    });
    clearFormError('timesOfDay');
  };

  const maxAllowedDailyCount = Math.max(MAX_MEDICATION_TIME_PRESETS, timesOfDay.length);
  const targetDailyCount = Number.parseInt(dailyCountStr.trim(), 10);
  const isTargetCountValid =
    !Number.isNaN(targetDailyCount) &&
    targetDailyCount >= 1 &&
    targetDailyCount <= maxAllowedDailyCount;

  const parsedDosePerTimePreview = useMemo(() => {
    const map: Record<string, number> = {};
    let allValid = timesOfDay.length > 0;
    let total = 0;
    for (const t of timesOfDay) {
      const val = Number.parseFloat((doseStrByTime[t] ?? '').trim());
      if (Number.isNaN(val) || val <= 0) {
        allValid = false;
      } else {
        const rounded = roundStockQty(val);
        map[t] = rounded;
        total += rounded;
      }
    }
    return { map, allValid, total: roundStockQty(total) };
  }, [timesOfDay, doseStrByTime]);

  const handleSavePlan = async () => {
    const nextErrors: Partial<Record<MedErrorKey, string>> = {};
    const badDoseTimes: string[] = [];

    if (!name.trim()) {
      nextErrors.name = '请填写药品名称';
    }
    if (scheduleType === 'interval_days') {
      const iv = Number.parseInt(intervalDaysStr.trim(), 10);
      if (Number.isNaN(iv) || iv < 1 || iv > 90) {
        nextErrors.intervalDays = '间隔天数请填写 1 ~ 90 的整数';
      }
    }
    if (scheduleType === 'weekdays' && weekdays.length === 0) {
      nextErrors.weekdays = '请至少选择一个星期几';
    }
    if (scheduleType === 'cycle_days') {
      const tk = Number.parseInt(cycleTakeDaysStr.trim(), 10);
      const rs = Number.parseInt(cycleRestDaysStr.trim(), 10);
      if (Number.isNaN(tk) || tk < 1 || tk > 180 || Number.isNaN(rs) || rs < 1 || rs > 180) {
        nextErrors.cycleDays = '周期服药天数与停药天数均需填写 1 ~ 180 的整数';
      }
    }
    if (!isTargetCountValid) {
      nextErrors.dailyCount = `服药次数请填写 1 ~ ${maxAllowedDailyCount} 的纯数字`;
    } else if (timesOfDay.length !== targetDailyCount) {
      nextErrors.timesOfDay =
        timesOfDay.length < targetDailyCount
          ? `还需再选 ${targetDailyCount - timesOfDay.length} 个服药时间点（当前 ${timesOfDay.length}/${targetDailyCount}）`
          : `已选 ${timesOfDay.length} 个时间点，超出设定的 ${targetDailyCount} 次，请取消多余时间`;
    }

    for (const t of timesOfDay) {
      const val = Number.parseFloat((doseStrByTime[t] ?? '').trim());
      if (Number.isNaN(val) || val <= 0) {
        badDoseTimes.push(t);
      }
    }
    if (badDoseTimes.length > 0) {
      nextErrors.dosePerTime = `请为时间点 ${badDoseTimes.join('、')} 填写大于 0 的服药数量`;
    }

    if (parseValidDateUtc(startDate) === null) {
      nextErrors.startDate = '请选择有效的开始日期';
    }
    const cleanEnd = endDate.trim();
    if (cleanEnd) {
      if (parseValidDateUtc(cleanEnd) === null) {
        nextErrors.endDate = '停药日期无效，请重新选择或清空';
      } else if (parseValidDateUtc(startDate) !== null && cleanEnd < startDate.trim()) {
        nextErrors.endDate = '停药日期不能早于开始日期';
      }
    }

    let parsedStockQty: number | null = null;
    let parsedThresholdDays = 3;
    if (stockTrackingEnabled) {
      const qty = Number.parseFloat(stockQuantityStr.trim());
      const thresh = Number.parseInt(stockThresholdDaysStr.trim(), 10);
      if (Number.isNaN(qty) || qty < 0) {
        nextErrors.stockQuantity = '当前剩余数量请填写大于或等于 0 的数字';
      } else {
        parsedStockQty = roundStockQty(qty);
      }
      if (Number.isNaN(thresh) || thresh < 0 || thresh > MAX_STOCK_ALERT_DAYS) {
        nextErrors.stockThresholdDays = `提前提醒天数请选择 0 ~ ${MAX_STOCK_ALERT_DAYS} 天`;
      } else {
        parsedThresholdDays = thresh;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      setInvalidDoseTimes(badDoseTimes);
      medModalScrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    setFormErrors({});
    setInvalidDoseTimes([]);

    const parsedInterval =
      scheduleType === 'interval_days'
        ? Number.parseInt(intervalDaysStr.trim(), 10)
        : undefined;
    const parsedCycleTake =
      scheduleType === 'cycle_days'
        ? Number.parseInt(cycleTakeDaysStr.trim(), 10)
        : undefined;
    const parsedCycleRest =
      scheduleType === 'cycle_days'
        ? Number.parseInt(cycleRestDaysStr.trim(), 10)
        : undefined;

    await cancelMedicationReminders([
      ...existingNotifIds,
      ...(existingStockNotifId ? [existingStockNotifId] : []),
    ]);

    const activeState = editingId ? existingActive : true;
    let newNotificationIds: string[] = [];
    if (activeState && reminderEnabled && Platform.OS !== 'web') {
      newNotificationIds = await scheduleMedicationReminders({
        medicationName: name.trim(),
        dosage: formatMedicationDosageSummary({
          id: 'tmp',
          name: name.trim(),
          dosage: '',
          frequencyLabel: '',
          timesOfDay,
          dosePerTime: parsedDosePerTimePreview.map,
          stockUnit: stockUnit.trim() || '片',
          reminderEnabled: false,
          notificationIds: [],
          startDate: startDate.trim(),
          endDate: null,
          note: '',
          active: true,
          createdAt: '',
        }),
        timesOfDay,
        scheduleType,
        intervalDays: parsedInterval,
        weekdays,
        cycleTakeDays: parsedCycleTake,
        cycleRestDays: parsedCycleRest,
        startDate: startDate.trim(),
        endDate: cleanEnd || null,
      });
    }

    const cleanUnit = stockUnit.trim() || '片';
    const avgDosePerIntake = roundStockQty(parsedDosePerTimePreview.total / timesOfDay.length);
    const autoFrequencyLabel =
      scheduleType === 'interval_days'
        ? `每 ${parsedInterval ?? 2} 天 · 每次用药日 ${targetDailyCount} 次`
        : scheduleType === 'weekdays'
          ? `每周 ${weekdays.map((d) => WEEKDAY_SHORT_LABELS[d]).join('、')} · ${targetDailyCount} 次`
          : scheduleType === 'cycle_days'
            ? `服 ${parsedCycleTake ?? 14} 天停 ${parsedCycleRest ?? 14} 天 · 服药日 ${targetDailyCount} 次`
            : `每日 ${targetDailyCount} 次`;

    const draftPlanForSummary: MedicationPlan = {
      id: editingId ?? 'draft',
      name: name.trim(),
      dosage: '',
      frequencyLabel: autoFrequencyLabel,
      timesOfDay,
      dosePerTime: parsedDosePerTimePreview.map,
      scheduleType,
      intervalDays: parsedInterval,
      weekdays: scheduleType === 'weekdays' ? weekdays : [],
      cycleTakeDays: parsedCycleTake,
      cycleRestDays: parsedCycleRest,
      mealTag,
      holdBeforeBloodDraw,
      reminderEnabled,
      notificationIds: [],
      startDate: startDate.trim(),
      endDate: cleanEnd || null,
      note: note.trim(),
      active: activeState,
      createdAt: existingCreatedAt ?? new Date().toISOString(),
      stockTrackingEnabled,
      stockQuantity: parsedStockQty,
      stockUnit: cleanUnit,
      doseAmountPerIntake: avgDosePerIntake,
      stockLowThresholdDays: parsedThresholdDays,
      stockUpdatedAt: stockTrackingEnabled ? todayStr : null,
      stockNotificationId: null,
    };

    const autoDosageLabel = formatMedicationDosageSummary(draftPlanForSummary);
    draftPlanForSummary.dosage = autoDosageLabel;

    const nextCombinedSummary = `${autoDosageLabel}（${formatMedicationScheduleSummary(draftPlanForSummary)}）`;
    const nextDoseHistory: MedicationDoseChange[] = [...existingDoseHistory];
    if (
      editingId &&
      existingDosageSummary &&
      (existingDosageSummary !== nextCombinedSummary || doseChangeReason.trim())
    ) {
      nextDoseHistory.unshift({
        id: createId('dchg'),
        dateStr: todayStr,
        previousSummary: existingDosageSummary,
        nextSummary: nextCombinedSummary,
        reason: doseChangeReason.trim(),
      });
    }

    let newStockNotificationId: string | null = null;
    if (activeState && stockTrackingEnabled && Platform.OS !== 'web') {
      const forecast = computeMedicationStockForecast(draftPlanForSummary, todayStr);
      if (forecast && forecast.alertDateStr && !forecast.isOutOfStock) {
        newStockNotificationId = await scheduleMedicationStockReminder({
          medicationName: draftPlanForSummary.name,
          alertDateStr: forecast.alertDateStr,
          daysLeftAtAlert: Math.min(forecast.estimatedDaysLeft, forecast.thresholdDays),
          stockUnit: forecast.unit,
          timeStr: timesOfDay[0] ?? '09:00',
        });
      }
    }

    await saveMedication({
      id: editingId ?? undefined,
      profileId: activeProfileId,
      createdAt: existingCreatedAt,
      name: name.trim(),
      dosage: autoDosageLabel,
      frequencyLabel: autoFrequencyLabel,
      timesOfDay,
      dosePerTime: parsedDosePerTimePreview.map,
      scheduleType,
      intervalDays: parsedInterval,
      weekdays: scheduleType === 'weekdays' ? weekdays : [],
      cycleTakeDays: parsedCycleTake,
      cycleRestDays: parsedCycleRest,
      mealTag,
      holdBeforeBloodDraw,
      doseHistory: nextDoseHistory,
      reminderEnabled:
        reminderEnabled &&
        (Platform.OS === 'web' ? true : !activeState || newNotificationIds.length > 0),
      notificationIds: newNotificationIds,
      startDate: startDate.trim(),
      endDate: cleanEnd || null,
      note: note.trim(),
      active: activeState,
      stockTrackingEnabled,
      stockQuantity: parsedStockQty,
      stockUnit: cleanUnit,
      doseAmountPerIntake: avgDosePerIntake,
      stockLowThresholdDays: parsedThresholdDays,
      stockUpdatedAt: stockTrackingEnabled ? todayStr : null,
      stockNotificationId: newStockNotificationId,
    });

    const nextPresets = normalizeMedicationTimePresets(timeChipOptions);
    await setMedicationTimePresets(nextPresets);
    setSavedTimePresets(nextPresets);

    if (activeState && reminderEnabled && Platform.OS !== 'web' && newNotificationIds.length === 0) {
      Alert.alert('已保存计划', '未获得系统通知权限或近期暂无应服日期，因此系统定时提醒未调度。');
    }

    setModalVisible(false);
    await loadAll();
  };

  const handleSaveQuickStock = async () => {
    if (!stockModalPlan) return;
    const qty = Number.parseFloat(adjustQtyStr.trim());
    const thresh = Number.parseInt(adjustThresholdStr.trim(), 10);
    const nextStockErrs: { qty?: string; threshold?: string } = {};
    if (Number.isNaN(qty) || qty < 0) {
      nextStockErrs.qty = '剩余数量请填写大于或等于 0 的数字';
    }
    if (Number.isNaN(thresh) || thresh < 0 || thresh > MAX_STOCK_ALERT_DAYS) {
      nextStockErrs.threshold = `提前提醒天数请选择 0 ~ ${MAX_STOCK_ALERT_DAYS} 天`;
    }
    if (Object.keys(nextStockErrs).length > 0) {
      setStockErrors(nextStockErrs);
      return;
    }
    setStockErrors({});

    if (stockModalPlan.stockNotificationId) {
      await cancelMedicationReminders([stockModalPlan.stockNotificationId]);
    }

    const dailyTotal = Math.max(0.01, getDailyTotalDose(stockModalPlan));
    const fallbackPerIntake =
      stockModalPlan.timesOfDay.length > 0
        ? roundStockQty(dailyTotal / stockModalPlan.timesOfDay.length)
        : 1;

    const updatedCandidate: MedicationPlan = {
      ...stockModalPlan,
      stockTrackingEnabled: true,
      stockQuantity: roundStockQty(qty),
      stockUnit: stockModalPlan.stockUnit?.trim() || '片',
      doseAmountPerIntake: stockModalPlan.doseAmountPerIntake ?? fallbackPerIntake,
      stockLowThresholdDays: thresh,
      stockUpdatedAt: todayStr,
      stockNotificationId: null,
    };

    let newStockNotifId: string | null = null;
    if (updatedCandidate.active && Platform.OS !== 'web') {
      const forecast = computeMedicationStockForecast(updatedCandidate, todayStr);
      if (forecast && forecast.alertDateStr && !forecast.isOutOfStock) {
        newStockNotifId = await scheduleMedicationStockReminder({
          medicationName: updatedCandidate.name,
          alertDateStr: forecast.alertDateStr,
          daysLeftAtAlert: Math.min(forecast.estimatedDaysLeft, forecast.thresholdDays),
          stockUnit: forecast.unit,
          timeStr: updatedCandidate.timesOfDay[0] ?? '09:00',
        });
      }
    }

    await saveMedication({ ...updatedCandidate, stockNotificationId: newStockNotifId });
    setStockModalPlan(null);
    await loadAll();
  };

  const handleToggleActive = async (plan: MedicationPlan) => {
    const nextActive = !plan.active;
    let notificationIds = plan.notificationIds;
    let stockNotificationId = plan.stockNotificationId ?? null;
    if (!nextActive) {
      await cancelMedicationReminders([
        ...plan.notificationIds,
        ...(plan.stockNotificationId ? [plan.stockNotificationId] : []),
      ]);
      notificationIds = [];
      stockNotificationId = null;
    } else {
      if (plan.reminderEnabled && Platform.OS !== 'web') {
        notificationIds = await scheduleMedicationReminders({
          medicationName: plan.name,
          dosage: formatMedicationDosageSummary(plan),
          timesOfDay: plan.timesOfDay,
          scheduleType: plan.scheduleType,
          intervalDays: plan.intervalDays,
          weekdays: plan.weekdays,
          cycleTakeDays: plan.cycleTakeDays,
          cycleRestDays: plan.cycleRestDays,
          startDate: plan.startDate,
          endDate: plan.endDate,
        });
      }
      if (plan.stockTrackingEnabled && Platform.OS !== 'web') {
        const forecast = computeMedicationStockForecast({ ...plan, active: true }, todayStr);
        if (forecast && forecast.alertDateStr && !forecast.isOutOfStock) {
          stockNotificationId = await scheduleMedicationStockReminder({
            medicationName: plan.name,
            alertDateStr: forecast.alertDateStr,
            daysLeftAtAlert: Math.min(forecast.estimatedDaysLeft, forecast.thresholdDays),
            stockUnit: forecast.unit,
            timeStr: plan.timesOfDay[0] ?? '09:00',
          });
        }
      }
    }
    await saveMedication({ ...plan, active: nextActive, notificationIds, stockNotificationId });
    await loadAll();
  };

  const handleDeletePlan = (plan: MedicationPlan) => {
    const doDelete = async () => {
      await cancelMedicationReminders([
        ...plan.notificationIds,
        ...(plan.stockNotificationId ? [plan.stockNotificationId] : []),
      ]);
      await deleteMedication(plan.id);
      await loadAll();
    };
    if (Platform.OS === 'web') {
      void doDelete();
      return;
    }
    Alert.alert('删除用药计划', `确定删除「${plan.name}」吗？相关打卡记录也会一并清除。`, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => void doDelete() },
    ]);
  };

  const handleSetDoseStatus = async (
    planId: string,
    dateStr: string,
    scheduledTime: string,
    status: MedicationDoseStatus
  ) => {
    await setDoseLogStatus(planId, dateStr, scheduledTime, status);
    await loadAll();
    if (status === 'taken') {
      const updatedPlans = await listMedications(activeProfileId);
      const targetPlan = updatedPlans.find((p) => p.id === planId);
      if (targetPlan) {
        const logsForTargetDate =
          dateStr === todayStr
            ? await getLogsForDate(dateStr)
            : await getLogsForDateRange(dateStr, dateStr);
        const entriesForDate = buildDoseEntriesForDate(updatedPlans, logsForTargetDate, dateStr);
        const takenCount = entriesForDate.filter((e) => e.status === 'taken').length;
        const stockForecast = computeMedicationStockForecast(targetPlan, todayStr);
        setCelebration({
          key: Date.now(),
          medicationName: targetPlan.name,
          dosageText: formatSlotDosageText(targetPlan, scheduledTime),
          timeStr: dateStr === todayStr ? scheduledTime : `${dateStr.slice(5)} ${scheduledTime}`,
          takenCount,
          totalCount: entriesForDate.length,
          stockHint: stockForecast
            ? stockForecast.isOutOfStock
              ? `余药已为 0 ${stockForecast.unit}，记得补充哦`
              : `剩余 ${stockForecast.remaining} ${stockForecast.unit} · 约可用 ${stockForecast.estimatedDaysLeft} 天`
            : null,
        });
      }
    }
  };

  const shiftMonth = (delta: number) => {
    const target = new Date(calYear, calMonth + delta, 1);
    const nextY = target.getFullYear();
    const nextM = target.getMonth();
    setCalYear(nextY);
    setCalMonth(nextM);
    const nextMonthStr = String(nextM + 1).padStart(2, '0');
    if (todayStr.startsWith(`${nextY}-${nextMonthStr}`)) {
      setSelectedDateStr(todayStr);
    } else {
      setSelectedDateStr(`${nextY}-${nextMonthStr}-01`);
    }
  };

  const handleBatchCompleteSlotGroup = async (timeStr: string, entries: DoseEntry[]) => {
    const pending = entries.filter((e) => e.status === 'none');
    if (pending.length === 0) return;
    for (const entry of pending) {
      await setDoseLogStatus(entry.plan.id, todayStr, entry.time, 'taken');
    }
    await loadAll();
    const updatedPlans = await listMedications(activeProfileId);
    const updatedLogs = await getLogsForDate(todayStr);
    const refreshedEntries = buildDoseEntriesForDate(updatedPlans, updatedLogs, todayStr);
    setCelebration({
      key: Date.now(),
      medicationName:
        pending.length === 1
          ? pending[0].plan.name
          : `${timeStr} 时段 ${pending.length} 种药物`,
      dosageText:
        pending.length === 1
          ? formatSlotDosageText(pending[0].plan, timeStr)
          : pending.map((p) => p.plan.name).join('、'),
      timeStr,
      takenCount: refreshedEntries.filter((e) => e.status === 'taken').length,
      totalCount: refreshedEntries.length,
      stockHint: null,
    });
  };

  const todaySlots = useMemo(
    () => buildDoseEntriesForDate(plans, todayLogs, todayStr),
    [plans, todayLogs, todayStr]
  );

  const groupedTodaySlots = useMemo(() => {
    const map = new Map<string, DoseEntry[]>();
    for (const slot of todaySlots) {
      const list = map.get(slot.time) ?? [];
      list.push(slot);
      map.set(slot.time, list);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([time, items]) => ({ time, items }));
  }, [todaySlots]);

  const activeCourseEntry = (() => {
    for (const c of treatmentCourses) {
      const status = computeTreatmentCourseStatus(c, todayStr);
      if (status.phase === 'active') return { course: c, status };
    }
    return null;
  })();

  const bloodDrawHoldWarning = useMemo(
    () =>
      evaluateBloodDrawHoldWarning({
        medications: plans,
        recheckPlans,
        todayLogs,
        todayStr,
      }),
    [plans, recheckPlans, todayLogs, todayStr]
  );

  const monthLogsByDate = useMemo(() => {
    const map = new Map<string, MedicationLog[]>();
    for (const log of monthLogs) {
      const arr = map.get(log.dateStr) ?? [];
      arr.push(log);
      map.set(log.dateStr, arr);
    }
    return map;
  }, [monthLogs]);

  const calendarCells = useMemo(() => {
    const cells: Array<{
      key: string;
      dayNum: number | null;
      dateStr: string | null;
      dotColor: string | null;
    }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ key: `pad_${i}`, dayNum: null, dateStr: null, dotColor: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${calYear}-${monthStr}-${String(day).padStart(2, '0')}`;
      const entries = buildDoseEntriesForDate(plans, monthLogsByDate.get(dateStr) ?? [], dateStr);
      let dotColor: string | null = null;
      if (entries.length > 0) {
        if (dateStr > todayStr) {
          dotColor = palette.info;
        } else {
          const taken = entries.filter((e) => e.status === 'taken').length;
          const skipped = entries.filter((e) => e.status === 'skipped').length;
          const handled = taken + skipped;
          if (taken > 0 && handled >= entries.length) {
            dotColor = palette.normal;
          } else if (handled > 0) {
            dotColor = palette.low;
          } else {
            dotColor = palette.high;
          }
        }
      }
      cells.push({ key: dateStr, dayNum: day, dateStr, dotColor });
    }
    return cells;
  }, [firstWeekday, daysInMonth, calYear, monthStr, plans, monthLogsByDate, todayStr, palette]);

  const selectedDateEntries = useMemo(() => {
    const logsForSelected = monthLogsByDate.get(selectedDateStr) ?? [];
    return buildDoseEntriesForDate(plans, logsForSelected, selectedDateStr);
  }, [plans, monthLogsByDate, selectedDateStr]);

  const selectedWeekdayLabel = useMemo(() => {
    const utc = parseValidDateUtc(selectedDateStr);
    if (utc === null) return '';
    return `周${WEEKDAY_SHORT_LABELS[new Date(utc).getUTCDay()]}`;
  }, [selectedDateStr]);

  const profilePlanIdSet = useMemo(() => new Set(plans.map((p) => p.id)), [plans]);
  const monthTakenCount = monthLogs.filter(
    (l) => l.status === 'taken' && profilePlanIdSet.has(l.planId)
  ).length;
  const monthSkippedCount = monthLogs.filter(
    (l) => l.status === 'skipped' && profilePlanIdSet.has(l.planId)
  ).length;

  const modalStockForecast = useMemo(() => {
    if (!stockTrackingEnabled || !parsedDosePerTimePreview.allValid) return null;
    const qty = Number.parseFloat(stockQuantityStr.trim());
    const thresh = Number.parseInt(stockThresholdDaysStr.trim(), 10);
    if (Number.isNaN(qty) || qty < 0) return null;
    const iv = Number.parseInt(intervalDaysStr.trim(), 10);
    return computeMedicationStockForecast(
      {
        id: 'preview',
        name: name.trim() || '药品',
        dosage: '',
        frequencyLabel: '',
        timesOfDay,
        dosePerTime: parsedDosePerTimePreview.map,
        scheduleType,
        intervalDays: scheduleType === 'interval_days' && !Number.isNaN(iv) ? iv : undefined,
        weekdays,
        cycleTakeDays:
          scheduleType === 'cycle_days'
            ? Number.parseInt(cycleTakeDaysStr.trim(), 10) || 14
            : undefined,
        cycleRestDays:
          scheduleType === 'cycle_days'
            ? Number.parseInt(cycleRestDaysStr.trim(), 10) || 14
            : undefined,
        reminderEnabled: false,
        notificationIds: [],
        startDate: parseValidDateUtc(startDate) !== null ? startDate.trim() : todayStr,
        endDate: endDate.trim() && parseValidDateUtc(endDate) !== null ? endDate.trim() : null,
        note: '',
        active: true,
        createdAt: '',
        stockTrackingEnabled: true,
        stockQuantity: qty,
        stockUnit: stockUnit.trim() || '片',
        doseAmountPerIntake:
          timesOfDay.length > 0 ? roundStockQty(parsedDosePerTimePreview.total / timesOfDay.length) : 1,
        stockLowThresholdDays: Number.isNaN(thresh) ? 3 : Math.max(0, thresh),
      },
      todayStr
    );
  }, [
    stockTrackingEnabled,
    stockQuantityStr,
    stockThresholdDaysStr,
    stockUnit,
    intervalDaysStr,
    name,
    timesOfDay,
    parsedDosePerTimePreview,
    scheduleType,
    weekdays,
    cycleTakeDaysStr,
    cycleRestDaysStr,
    startDate,
    endDate,
    todayStr,
  ]);

  const adjustModalForecast = useMemo(() => {
    if (!stockModalPlan) return null;
    const qty = Number.parseFloat(adjustQtyStr.trim());
    const thresh = Number.parseInt(adjustThresholdStr.trim(), 10);
    if (Number.isNaN(qty) || qty < 0) return null;
    return computeMedicationStockForecast(
      {
        ...stockModalPlan,
        active: true,
        stockTrackingEnabled: true,
        stockQuantity: qty,
        stockLowThresholdDays: Number.isNaN(thresh) ? 3 : Math.max(0, thresh),
      },
      todayStr
    );
  }, [stockModalPlan, adjustQtyStr, adjustThresholdStr, todayStr]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {/* Top 3-Segment Switch + Add Button */}
      <View style={styles.topBar}>
        <View style={[styles.segmentWrap, { backgroundColor: palette.cardAlt }]}>
          <Pressable
            onPress={() => setTab('today')}
            style={[styles.segmentBtn, tab === 'today' && { backgroundColor: palette.card }]}>
            <Text
              style={[
                styles.segmentText,
                { color: tab === 'today' ? palette.primary : palette.textSecondary },
              ]}>
              今日 ({todaySlots.filter((s) => s.status === 'taken').length}/{todaySlots.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('calendar')}
            style={[styles.segmentBtn, tab === 'calendar' && { backgroundColor: palette.card }]}>
            <Text
              style={[
                styles.segmentText,
                { color: tab === 'calendar' ? palette.primary : palette.textSecondary },
              ]}>
              服药日历
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('plans')}
            style={[styles.segmentBtn, tab === 'plans' && { backgroundColor: palette.card }]}>
            <Text
              style={[
                styles.segmentText,
                { color: tab === 'plans' ? palette.primary : palette.textSecondary },
              ]}>
              计划 ({plans.length})
            </Text>
          </Pressable>
        </View>

        <Pressable
          onPress={openAddModal}
          style={[styles.addBtn, { backgroundColor: palette.primary }]}>
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.addBtnText}>新增</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {tab === 'today' ? (
          <>
            {activeCourseEntry ? (
              <Pressable
                onPress={() => router.push('/treatment-courses')}
                style={[
                  styles.courseShortcutBanner,
                  { backgroundColor: palette.primarySurface, borderColor: palette.primarySoft },
                ]}>
                <Ionicons name="flask-outline" size={18} color={palette.primaryDark} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: palette.primaryDark }}>
                    当前疗程：{activeCourseEntry.course.courseIndexLabel
                      ? `${activeCourseEntry.course.courseIndexLabel} · `
                      : ''}
                    {activeCourseEntry.course.regimenName}（{activeCourseEntry.status.statusLabel}）
                  </Text>
                  <Text style={{ fontSize: 11, color: palette.textSecondary }} numberOfLines={1}>
                    {activeCourseEntry.status.activeDrugsToday.length > 0
                      ? `今日方案用药：${activeCourseEntry.status.activeDrugsToday.map((d) => `${d.name}(共${d.days}天)`).join('、')}`
                      : '查看疗程药物与时间安排'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={palette.primaryDark} />
              </Pressable>
            ) : null}

            {bloodDrawHoldWarning.shouldWarn ? (
              <View
                style={[
                  styles.holdWarnBanner,
                  { backgroundColor: '#FFFBEB', borderColor: '#F59E0B' },
                ]}>
                <Ionicons name="warning" size={20} color="#D97706" />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#92400E' }}>
                    今日需测「{bloodDrawHoldWarning.recheckTitle}」：晨起暂缓服药！
                  </Text>
                  <Text style={{ fontSize: 12, color: '#B45309', lineHeight: 17 }}>
                    请先空腹完成静脉抽血，抽完血后再补服早上的【
                    {bloodDrawHoldWarning.holdMedNames.join('、')}】，切勿抽血前误服。
                  </Text>
                </View>
              </View>
            ) : null}

            {groupedTodaySlots.length === 0 ? (
              <View
                style={[
                  styles.emptyCard,
                  { backgroundColor: palette.card, borderColor: palette.border },
                ]}>
                <Ionicons name="medkit-outline" size={38} color={palette.textMuted} />
                <Text style={[styles.emptyTitle, { color: palette.text }]}>今日暂无应服药记录</Text>
                <Text style={[styles.emptySub, { color: palette.textMuted }]}>
                  点击右上角「+ 新增」添加每日、隔 N 天、每周固定日或靶向药「服X天停Y天」计划。
                </Text>
              </View>
            ) : (
              groupedTodaySlots.map((group) => {
                const pendingCount = group.items.filter((i) => i.status === 'none').length;
                const takenInGroup = group.items.filter((i) => i.status === 'taken').length;
                const periodLabel =
                  group.time < '10:30'
                    ? '晨间档'
                    : group.time < '14:30'
                      ? '午间档'
                      : group.time < '19:30'
                        ? '傍晚档'
                        : '晚间/睡前档';
                return (
                  <View
                    key={group.time}
                    style={[
                      styles.slotGroupCard,
                      { backgroundColor: palette.card, borderColor: palette.border },
                    ]}>
                    <View style={[styles.slotGroupHeader, { borderBottomColor: palette.border }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View style={styles.timeBadge}>
                          <Text style={[styles.timeText, { color: palette.primary }]}>
                            {group.time}
                          </Text>
                        </View>
                        <View>
                          <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                            {periodLabel}（{takenInGroup}/{group.items.length}）
                          </Text>
                        </View>
                      </View>
                      {pendingCount > 0 ? (
                        <Pressable
                          onPress={() => void handleBatchCompleteSlotGroup(group.time, group.items)}
                          style={[
                            styles.batchCheckBtn,
                            { backgroundColor: palette.primarySurface, borderColor: palette.primary },
                          ]}>
                          <Ionicons name="checkmark-done" size={14} color={palette.primaryDark} />
                          <Text
                            style={{ fontSize: 11, fontWeight: '800', color: palette.primaryDark }}>
                            一键打卡 ({pendingCount})
                          </Text>
                        </Pressable>
                      ) : (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Ionicons name="checkmark-circle" size={15} color={palette.normal} />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: palette.normal }}>
                            本时段已齐
                          </Text>
                        </View>
                      )}
                    </View>

                    <View style={{ gap: 8 }}>
                      {group.items.map((slot) => {
                        const isTaken = slot.status === 'taken';
                        const isSkipped = slot.status === 'skipped';
                        const forecast = computeMedicationStockForecast(slot.plan, todayStr);
                        const mealLabel =
                          slot.plan.mealTag && slot.plan.mealTag !== 'none'
                            ? MEDICATION_MEAL_TAG_LABELS[slot.plan.mealTag]
                            : null;
                        const isHoldMorning =
                          Boolean(slot.plan.holdBeforeBloodDraw) &&
                          slot.time < '12:00' &&
                          bloodDrawHoldWarning.shouldWarn &&
                          !isTaken;

                        return (
                          <Pressable
                            key={`${slot.plan.id}_${slot.time}`}
                            onPress={() =>
                              void handleSetDoseStatus(
                                slot.plan.id,
                                todayStr,
                                slot.time,
                                isTaken ? 'none' : 'taken'
                              )
                            }
                            style={[
                              styles.doseCard,
                              {
                                backgroundColor: isTaken
                                  ? palette.normalSoft
                                  : isSkipped
                                    ? palette.lowSoft
                                    : isHoldMorning
                                      ? '#FFFBEB'
                                      : palette.cardAlt,
                                borderColor: isTaken
                                  ? palette.normal
                                  : isSkipped
                                    ? palette.low
                                    : isHoldMorning
                                      ? '#F59E0B'
                                      : palette.border,
                              },
                            ]}>
                            <View style={{ flex: 1 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text
                                  style={[
                                    styles.medName,
                                    {
                                      color: palette.text,
                                      textDecorationLine: isTaken ? 'line-through' : 'none',
                                    },
                                  ]}>
                                  {slot.plan.name}
                                </Text>
                                {mealLabel ? (
                                  <View style={[styles.mealTagPill, { backgroundColor: palette.primarySurface }]}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: palette.primaryDark }}>
                                      {mealLabel}
                                    </Text>
                                  </View>
                                ) : null}
                                {isHoldMorning ? (
                                  <View style={[styles.mealTagPill, { backgroundColor: '#FEF3C7' }]}>
                                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>
                                      抽血后再服
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                              <Text style={[styles.medSub, { color: palette.textSecondary }]}>
                                本顿 {formatSlotDosageText(slot.plan, slot.time)} ·{' '}
                                {formatMedicationScheduleSummary(slot.plan)}
                              </Text>
                              {forecast ? (
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontWeight: '700',
                                    marginTop: 2,
                                    color: forecast.isLowStock ? palette.high : palette.primaryDark,
                                  }}>
                                  余 {forecast.remaining} {forecast.unit}（约可用 {forecast.estimatedDaysLeft} 天）
                                </Text>
                              ) : null}
                              {slot.plan.note ? (
                                <Text style={[styles.medNote, { color: palette.textMuted }]}>
                                  {slot.plan.note}
                                </Text>
                              ) : null}
                            </View>
                            <Pressable
                              onPress={() =>
                                void handleSetDoseStatus(
                                  slot.plan.id,
                                  todayStr,
                                  slot.time,
                                  isSkipped ? 'none' : 'skipped'
                                )
                              }
                              style={[
                                styles.skipBtn,
                                {
                                  backgroundColor: isSkipped ? palette.low : palette.card,
                                  borderColor: isSkipped ? palette.low : palette.border,
                                },
                              ]}>
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '700',
                                  color: isSkipped ? '#FFFFFF' : palette.textSecondary,
                                }}>
                                {isSkipped ? '已跳过' : '跳过'}
                              </Text>
                            </Pressable>
                            <Ionicons
                              name={
                                isTaken
                                  ? 'checkmark-circle'
                                  : isSkipped
                                    ? 'remove-circle-outline'
                                    : 'ellipse-outline'
                              }
                              size={25}
                              color={
                                isTaken ? palette.normal : isSkipped ? palette.low : palette.textMuted
                              }
                            />
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              })
            )}
          </>
        ) : tab === 'calendar' ? (
          <>
            <View
              style={[
                styles.calendarCard,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}>
              <View style={styles.calHeader}>
                <Pressable onPress={() => shiftMonth(-1)} style={styles.calNavBtn}>
                  <Ionicons name="chevron-back" size={18} color={palette.text} />
                </Pressable>
                <View style={styles.calTitleWrap}>
                  <Text style={[styles.calTitle, { color: palette.text }]}>
                    {calYear} 年 {calMonth + 1} 月
                  </Text>
                  <Text style={{ fontSize: 11, color: palette.textSecondary }}>
                    已服 {monthTakenCount} 次 · 跳过 {monthSkippedCount} 次
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    const now = new Date();
                    setCalYear(now.getFullYear());
                    setCalMonth(now.getMonth());
                    setSelectedDateStr(todayStr);
                  }}
                  style={[styles.todayChip, { backgroundColor: palette.primarySoft }]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primaryDark }}>
                    今天
                  </Text>
                </Pressable>
                <Pressable onPress={() => shiftMonth(1)} style={styles.calNavBtn}>
                  <Ionicons name="chevron-forward" size={18} color={palette.text} />
                </Pressable>
              </View>

              <View style={styles.weekRow}>
                {WEEKDAY_SHORT_LABELS.map((w) => (
                  <View key={w} style={styles.weekCell}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textMuted }}>
                      {w}
                    </Text>
                  </View>
                ))}
              </View>

              <View style={styles.daysGrid}>
                {calendarCells.map((cell) => {
                  if (!cell.dateStr || cell.dayNum === null) {
                    return <View key={cell.key} style={styles.dayCell} />;
                  }
                  const isSelected = cell.dateStr === selectedDateStr;
                  const isToday = cell.dateStr === todayStr;
                  return (
                    <Pressable
                      key={cell.key}
                      onPress={() => setSelectedDateStr(cell.dateStr!)}
                      style={[
                        styles.dayCell,
                        isSelected && {
                          backgroundColor: palette.primary,
                          borderRadius: 10,
                        },
                        !isSelected &&
                          isToday && {
                            borderWidth: 1,
                            borderColor: palette.primary,
                            borderRadius: 10,
                          },
                      ]}>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: isSelected || isToday ? '800' : '500',
                          color: isSelected
                            ? '#FFFFFF'
                            : isToday
                              ? palette.primary
                              : palette.text,
                        }}>
                        {cell.dayNum}
                      </Text>
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor: cell.dotColor
                              ? isSelected
                                ? '#FFFFFF'
                                : cell.dotColor
                              : 'transparent',
                          },
                        ]}
                      />
                    </Pressable>
                  );
                })}
              </View>

              <View style={[styles.legendRow, { borderTopColor: palette.border }]}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: palette.normal }]} />
                  <Text style={[styles.legendText, { color: palette.textSecondary }]}>已完成</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: palette.low }]} />
                  <Text style={[styles.legendText, { color: palette.textSecondary }]}>部分/跳过</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: palette.high }]} />
                  <Text style={[styles.legendText, { color: palette.textSecondary }]}>未打卡</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: palette.info }]} />
                  <Text style={[styles.legendText, { color: palette.textSecondary }]}>未来计划</Text>
                </View>
              </View>
            </View>

            <View
              style={[
                styles.planCard,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}>
              <View style={styles.selectedHeader}>
                <Text style={[styles.medName, { color: palette.text }]}>
                  {selectedDateStr}（{selectedWeekdayLabel}）
                </Text>
                <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                  共 {selectedDateEntries.length} 项
                </Text>
              </View>

              {selectedDateEntries.length === 0 ? (
                <Text style={{ fontSize: 13, color: palette.textMuted, paddingVertical: 8 }}>
                  当天暂无排期用药记录
                </Text>
              ) : (
                selectedDateEntries.map((entry) => {
                  const isTaken = entry.status === 'taken';
                  const isSkipped = entry.status === 'skipped';
                  return (
                    <View
                      key={`${entry.plan.id}_${entry.time}`}
                      style={[
                        styles.histRow,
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
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>
                          {entry.time} · {entry.plan.name}
                        </Text>
                        <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                          本顿 {formatSlotDosageText(entry.plan, entry.time)}
                          {entry.historicalOnly ? ' · 历史打卡记录' : ''}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() =>
                          void handleSetDoseStatus(
                            entry.plan.id,
                            selectedDateStr,
                            entry.time,
                            isTaken ? 'none' : 'taken'
                          )
                        }
                        style={[
                          styles.histActionBtn,
                          {
                            backgroundColor: isTaken ? palette.normal : palette.card,
                            borderColor: isTaken ? palette.normal : palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: isTaken ? '#FFFFFF' : palette.normal,
                          }}>
                          {isTaken ? '已服用' : selectedDateStr < todayStr ? '补卡' : '服用'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          void handleSetDoseStatus(
                            entry.plan.id,
                            selectedDateStr,
                            entry.time,
                            isSkipped ? 'none' : 'skipped'
                          )
                        }
                        style={[
                          styles.histActionBtn,
                          {
                            backgroundColor: isSkipped ? palette.low : palette.card,
                            borderColor: isSkipped ? palette.low : palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: isSkipped ? '#FFFFFF' : palette.low,
                          }}>
                          {isSkipped ? '已跳过' : '跳过'}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })
              )}
            </View>
          </>
        ) : (
          <>
            <Pressable
              onPress={() => router.push('/treatment-courses')}
              style={[
                styles.courseShortcutBanner,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}>
              <Ionicons name="flask-outline" size={18} color="#E11D48" />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                  化疗 / 治疗疗程方案记录（{treatmentCourses.length} 个疗程）
                </Text>
                <Text style={{ fontSize: 11, color: palette.textSecondary }} numberOfLines={1}>
                  {treatmentCourses[0]
                    ? `最近：${treatmentCourses[0].regimenName}（${treatmentCourses[0].drugs.map((d) => `${d.name}${d.days}天`).join('、')}）`
                    : '记录每个疗程的不同方案与药物天数（如 IA方案 3+7 天）'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
            </Pressable>

            {plans.length === 0 ? (
              <View
                style={[
                  styles.emptyCard,
                  { backgroundColor: palette.card, borderColor: palette.border },
                ]}>
                <Text style={[styles.emptyTitle, { color: palette.text }]}>暂无长期口服/周期用药计划</Text>
              </View>
            ) : (
              plans.map((plan) => {
            const stockForecast = computeMedicationStockForecast(plan, todayStr);
            const cyclePhase = getMedicationCyclePhase(plan, todayStr);
            const mealLabel =
              plan.mealTag && plan.mealTag !== 'none'
                ? MEDICATION_MEAL_TAG_LABELS[plan.mealTag]
                : null;
            const historyList = plan.doseHistory ?? [];
            const historyOpen = Boolean(expandedHistoryPlanIds[plan.id]);
            return (
              <View
                key={plan.id}
                style={[
                  styles.planCard,
                  {
                    backgroundColor: palette.card,
                    borderColor:
                      stockForecast && stockForecast.isLowStock ? palette.high : palette.border,
                    opacity: plan.active ? 1 : 0.65,
                  },
                ]}>
                <View style={styles.planTop}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={[styles.medName, { color: palette.text }]}>{plan.name}</Text>
                      {mealLabel ? (
                        <View style={[styles.mealTagPill, { backgroundColor: palette.primarySurface }]}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: palette.primaryDark }}>
                            {mealLabel}
                          </Text>
                        </View>
                      ) : null}
                      {plan.holdBeforeBloodDraw ? (
                        <View style={[styles.mealTagPill, { backgroundColor: '#FEF3C7' }]}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: '#B45309' }}>
                            测浓度日抽血前暂缓
                          </Text>
                        </View>
                      ) : null}
                      {cyclePhase ? (
                        <View
                          style={[
                            styles.mealTagPill,
                            {
                              backgroundColor: cyclePhase.isTaking ? '#CCFBF1' : '#F1F5F9',
                            },
                          ]}>
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '800',
                              color: cyclePhase.isTaking ? '#0F766E' : '#475569',
                            }}>
                            {cyclePhase.label}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={[styles.medSub, { color: palette.textSecondary }]}>
                      {formatMedicationDosageSummary(plan)} · {plan.frequencyLabel}
                    </Text>
                    <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 2 }}>
                      {formatMedicationScheduleSummary(plan)} · 起 {plan.startDate}
                      {plan.endDate ? ` 止 ${plan.endDate}` : ''}
                    </Text>
                  </View>
                  <Switch
                    value={plan.active}
                    onValueChange={() => void handleToggleActive(plan)}
                    trackColor={{ false: palette.border, true: palette.primary }}
                  />
                </View>

                <View style={styles.timesRow}>
                  {plan.timesOfDay.map((t) => (
                    <View key={t} style={[styles.timeChip, { backgroundColor: palette.primarySurface }]}>
                      <Ionicons name="time-outline" size={13} color={palette.primary} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                        {t} · {formatSlotDosageText(plan, t)}
                      </Text>
                    </View>
                  ))}
                  {plan.reminderEnabled && (
                    <View style={[styles.timeChip, { backgroundColor: palette.infoSoft }]}>
                      <Ionicons name="notifications-outline" size={13} color={palette.info} />
                      <Text style={{ fontSize: 11, fontWeight: '600', color: palette.info }}>
                        系统提醒已开
                      </Text>
                    </View>
                  )}
                </View>

                {stockForecast ? (
                  <View
                    style={[
                      styles.stockBox,
                      {
                        backgroundColor: stockForecast.isLowStock
                          ? palette.highSoft
                          : palette.primarySurface,
                        borderColor: stockForecast.isLowStock ? palette.high : palette.primarySoft,
                      },
                    ]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '800',
                          color: stockForecast.isLowStock ? palette.high : palette.primaryDark,
                        }}>
                        余药监测：剩余 {stockForecast.remaining} {stockForecast.unit}
                        {stockForecast.isOutOfStock
                          ? '（已用完）'
                          : ` · 约可用 ${stockForecast.estimatedDaysLeft} 天`}
                      </Text>
                      <Text style={{ fontSize: 11, color: palette.textSecondary }}>
                        日耗 {stockForecast.dailyDoseOnScheduledDay} {stockForecast.unit}/服药日
                        {stockForecast.runOutDateStr
                          ? ` · 约 ${stockForecast.runOutDateStr} 用完`
                          : ''}
                        {` · 提前 ${stockForecast.thresholdDays} 天预警`}
                      </Text>
                    </View>
                  </View>
                ) : null}

                {plan.note ? (
                  <Text style={[styles.medNote, { color: palette.textSecondary }]}>
                    注意事项：{plan.note}
                  </Text>
                ) : null}

                {historyList.length > 0 && (
                  <View style={{ gap: 6 }}>
                    <Pressable
                      onPress={() =>
                        setExpandedHistoryPlanIds((prev) => ({
                          ...prev,
                          [plan.id]: !prev[plan.id],
                        }))
                      }
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Ionicons name="git-commit-outline" size={14} color={palette.primary} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primary }}>
                        {historyOpen
                          ? `收起调药历史（${historyList.length} 次）`
                          : `查看调药历史（${historyList.length} 次减量/调量记录）`}
                      </Text>
                    </Pressable>
                    {historyOpen && (
                      <View
                        style={[
                          styles.stockBox,
                          { backgroundColor: palette.cardAlt, borderColor: palette.border, gap: 6 },
                        ]}>
                        {historyList.map((chg) => (
                          <View key={chg.id} style={{ gap: 1 }}>
                            <Text style={{ fontSize: 11, fontWeight: '800', color: palette.text }}>
                              {chg.dateStr}：{chg.previousSummary} → {chg.nextSummary}
                            </Text>
                            {chg.reason ? (
                              <Text style={{ fontSize: 11, color: palette.textSecondary }}>
                                医嘱原因：{chg.reason}
                              </Text>
                            ) : null}
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                )}

                <View style={[styles.planActions, { borderTopColor: palette.border }]}>
                  <Pressable onPress={() => openStockAdjustModal(plan)} style={styles.planActionBtn}>
                    <Ionicons name="cube-outline" size={16} color={palette.info} />
                    <Text style={{ fontSize: 13, color: palette.info, fontWeight: '600' }}>
                      {stockForecast ? '补药/校准' : '设余量监测'}
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => openEditModal(plan)} style={styles.planActionBtn}>
                    <Ionicons name="create-outline" size={16} color={palette.primary} />
                    <Text style={{ fontSize: 13, color: palette.primary, fontWeight: '600' }}>
                      编辑
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => handleDeletePlan(plan)} style={styles.planActionBtn}>
                    <Ionicons name="trash-outline" size={16} color={palette.high} />
                    <Text style={{ fontSize: 13, color: palette.high, fontWeight: '600' }}>
                      删除
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
          </>
        )}
      </ScrollView>

      {/* Add / Edit Medication Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setModalVisible(false)}>
        <KeyboardModalContainer onBackdropPress={() => setModalVisible(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                {editingId ? '编辑用药计划' : '新增用药计划'}
              </Text>
              <Pressable onPress={() => setModalVisible(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

            <FormErrorSummary errors={Object.values(formErrors).filter((v): v is string => Boolean(v))} />

            <ScrollView
              ref={medModalScrollRef}
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}>
              <FormLabel label="药品名称" required />
              <TextInput
                value={name}
                onChangeText={(t) => {
                  setName(t);
                  clearFormError('name');
                }}
                placeholder="例如：琥珀酸亚铁片、他克莫司、复方磺胺"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: formErrors.name ? palette.high : palette.border,
                    borderWidth: formErrors.name ? 1.5 : 1,
                  },
                ]}
              />
              <FieldErrorText error={formErrors.name} />

              {/* Schedule Type Picker */}
              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>服药周期模式</Text>
              <View style={styles.modeRow}>
                {(
                  [
                    { key: 'daily', label: '每日' },
                    { key: 'interval_days', label: '隔 N 天' },
                    { key: 'weekdays', label: '每周固定日' },
                    { key: 'cycle_days', label: '周期服停' },
                  ] as const
                ).map((item) => {
                  const active = scheduleType === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => setScheduleType(item.key)}
                      style={[
                        styles.modeBtn,
                        {
                          backgroundColor: active ? palette.primary : palette.cardAlt,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: active ? '#FFFFFF' : palette.textSecondary,
                        }}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {scheduleType === 'cycle_days' ? (
                <View style={{ gap: 6 }}>
                  <View style={styles.presetGrid}>
                    {CYCLE_PRESETS.map((cp) => {
                      const active =
                        cycleTakeDaysStr === String(cp.take) && cycleRestDaysStr === String(cp.rest);
                      return (
                        <Pressable
                          key={cp.label}
                          onPress={() => {
                            setCycleTakeDaysStr(String(cp.take));
                            setCycleRestDaysStr(String(cp.rest));
                            clearFormError('cycleDays');
                          }}
                          style={[
                            styles.weekdayChip,
                            {
                              backgroundColor: active ? palette.primarySurface : palette.cardAlt,
                              borderColor: active ? palette.primary : palette.border,
                            },
                          ]}>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: active ? palette.primaryDark : palette.textSecondary,
                            }}>
                            {cp.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={styles.intervalBox}>
                    <Text style={{ fontSize: 13, color: palette.text }}>连续服</Text>
                    <TextInput
                      value={cycleTakeDaysStr}
                      onChangeText={(t) => {
                        setCycleTakeDaysStr(sanitizePositiveIntInput(t));
                        clearFormError('cycleDays');
                      }}
                      keyboardType="number-pad"
                      style={[
                        styles.intervalInput,
                        { color: palette.text, borderColor: palette.border },
                      ]}
                    />
                    <Text style={{ fontSize: 13, color: palette.text }}>天，停药休整</Text>
                    <TextInput
                      value={cycleRestDaysStr}
                      onChangeText={(t) => {
                        setCycleRestDaysStr(sanitizePositiveIntInput(t));
                        clearFormError('cycleDays');
                      }}
                      keyboardType="number-pad"
                      style={[
                        styles.intervalInput,
                        { color: palette.text, borderColor: palette.border },
                      ]}
                    />
                    <Text style={{ fontSize: 13, color: palette.text }}>天（循环）</Text>
                  </View>
                  <FieldErrorText error={formErrors.cycleDays} />
                </View>
              ) : null}

              {scheduleType === 'interval_days' ? (
                <View>
                  <View style={styles.intervalBox}>
                    <Text style={{ fontSize: 13, color: palette.text }}>每隔</Text>
                    <TextInput
                      value={intervalDaysStr}
                      onChangeText={(t) => {
                        setIntervalDaysStr(sanitizePositiveIntInput(t));
                        clearFormError('intervalDays');
                      }}
                      keyboardType="number-pad"
                      style={[
                        styles.intervalInput,
                        {
                          color: palette.text,
                          borderColor: formErrors.intervalDays ? palette.high : palette.border,
                          borderWidth: formErrors.intervalDays ? 1.5 : 1,
                        },
                      ]}
                    />
                    <Text style={{ fontSize: 13, color: palette.text }}>
                      天服用一次（如 2 = 隔日一次，自开始日期起算）
                    </Text>
                  </View>
                  <FieldErrorText error={formErrors.intervalDays} />
                </View>
              ) : null}

              {scheduleType === 'weekdays' ? (
                <View>
                  <View style={styles.presetGrid}>
                    {WEEKDAY_SHORT_LABELS.map((label, idx) => {
                      const selected = weekdays.includes(idx);
                      return (
                        <Pressable
                          key={label}
                          onPress={() => {
                            toggleWeekdayChip(idx);
                            clearFormError('weekdays');
                          }}
                          style={[
                            styles.weekdayChip,
                            {
                              backgroundColor: selected ? palette.primary : palette.cardAlt,
                              borderColor: selected ? palette.primary : palette.border,
                            },
                          ]}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: selected ? '#FFFFFF' : palette.text,
                            }}>
                            周{label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <FieldErrorText error={formErrors.weekdays} />
                </View>
              ) : null}

              {/* Numeric Daily Count + Unit */}
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <FormLabel
                    label={scheduleType === 'daily' ? '每日几次' : '每个服药日几次'}
                    required
                    hint="(仅数字)"
                  />
                  <TextInput
                    value={dailyCountStr}
                    onChangeText={(t) => {
                      setDailyCountStr(sanitizePositiveIntInput(t));
                      clearFormError('dailyCount');
                      clearFormError('timesOfDay');
                    }}
                    keyboardType="number-pad"
                    placeholder="如 2 或 3"
                    placeholderTextColor={palette.textMuted}
                    style={[
                      styles.input,
                      {
                        color: palette.text,
                        borderColor: formErrors.dailyCount ? palette.high : palette.border,
                        borderWidth: formErrors.dailyCount ? 1.5 : 1,
                      },
                    ]}
                  />
                  <FieldErrorText error={formErrors.dailyCount} />
                </View>
                <View style={{ flex: 1 }}>
                  <FormLabel label="剂量单位" />
                  <TextInput
                    value={stockUnit}
                    onChangeText={setStockUnit}
                    placeholder="颗 / 片 / 粒"
                    placeholderTextColor={palette.textMuted}
                    style={[styles.input, { color: palette.text, borderColor: palette.border }]}
                  />
                </View>
              </View>

              <View style={styles.twoCol}>
                <View style={[styles.presetGrid, { flex: 1 }]}>
                  {DAILY_COUNT_PRESETS.map((n) => {
                    const active = dailyCountStr.trim() === String(n);
                    return (
                      <Pressable
                        key={`cnt_${n}`}
                        onPress={() => {
                          setDailyCountStr(String(n));
                          clearFormError('dailyCount');
                          clearFormError('timesOfDay');
                        }}
                        style={[
                          styles.weekdayChip,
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
                          {n} 次
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={[styles.presetGrid, { flex: 1 }]}>
                  {STOCK_UNIT_PRESETS.map((u) => {
                    const active = stockUnit === u;
                    return (
                      <Pressable
                        key={`unit_${u}`}
                        onPress={() => setStockUnit(u)}
                        style={[
                          styles.weekdayChip,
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
                          {u}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Time Count Match Prompt */}
              <FormLabel
                label={`选择服药时间点（需选齐 ${isTargetCountValid ? targetDailyCount : '?'} 个）`}
                required
              />
              <View
                style={[
                  styles.countHintBox,
                  {
                    backgroundColor: !isTargetCountValid
                      ? palette.highSoft
                      : timesOfDay.length === targetDailyCount
                        ? palette.normalSoft
                        : timesOfDay.length < targetDailyCount
                          ? palette.lowSoft
                          : palette.highSoft,
                    borderColor: !isTargetCountValid
                      ? palette.high
                      : timesOfDay.length === targetDailyCount
                        ? palette.normal
                        : timesOfDay.length < targetDailyCount
                          ? palette.low
                          : palette.high,
                  },
                ]}>
                <Ionicons
                  name={
                    isTargetCountValid && timesOfDay.length === targetDailyCount
                      ? 'checkmark-circle-outline'
                      : 'information-circle-outline'
                  }
                  size={16}
                  color={
                    !isTargetCountValid
                      ? palette.high
                      : timesOfDay.length === targetDailyCount
                        ? palette.normal
                        : timesOfDay.length < targetDailyCount
                          ? palette.low
                          : palette.high
                  }
                />
                <Text
                  style={{
                    flex: 1,
                    fontSize: 12,
                    fontWeight: '700',
                    color: !isTargetCountValid
                      ? palette.high
                      : timesOfDay.length === targetDailyCount
                        ? palette.normal
                        : timesOfDay.length < targetDailyCount
                          ? palette.low
                          : palette.high,
                  }}>
                  {!isTargetCountValid
                    ? `请先在上方输入有效的服药次数（1 ~ ${maxAllowedDailyCount} 的纯数字）`
                    : timesOfDay.length === targetDailyCount
                      ? `已选齐 ${targetDailyCount} / ${targetDailyCount} 个服药时间点`
                      : timesOfDay.length < targetDailyCount
                        ? `当前已选 ${timesOfDay.length} / ${targetDailyCount} 个，还需选择 ${targetDailyCount - timesOfDay.length} 个时间点`
                        : `当前已选 ${timesOfDay.length} / ${targetDailyCount} 个，超出 ${timesOfDay.length - targetDailyCount} 个，请取消多余时间或调大次数`}
                </Text>
              </View>

              <View style={styles.presetGrid}>
                {timeChipOptions.map((t) => {
                  const selected = timesOfDay.includes(t);
                  return (
                    <Pressable
                      key={t}
                      onPress={() => {
                        toggleTimeChip(t);
                        clearFormError('timesOfDay');
                      }}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: selected ? palette.primary : palette.cardAlt,
                          borderColor: selected ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '600',
                          color: selected ? '#FFFFFF' : palette.text,
                        }}>
                        {t}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <FieldErrorText error={formErrors.timesOfDay} />

              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  setCustomTimePickerOpen(true);
                }}
                style={[
                  styles.addCustomTimeTrigger,
                  {
                    backgroundColor: palette.primarySurface,
                    borderColor: palette.primary,
                  },
                ]}>
                <Ionicons name="time-outline" size={16} color={palette.primaryDark} />
                <Text style={{ color: palette.primaryDark, fontWeight: '700', fontSize: 13 }}>
                  + 选择其他服药时间
                </Text>
              </Pressable>
              <TimePickerModal
                visible={customTimePickerOpen}
                value={timesOfDay[timesOfDay.length - 1] ?? '09:00'}
                onConfirm={handleAddPickedTime}
                onClose={() => setCustomTimePickerOpen(false)}
              />

              {/* Per-Time Dosage Configuration */}
              <FormLabel label="各时段每次用量" required hint="（可早晚不同，如 08:00 2片、22:00 4片）" />
              <View
                style={[
                  styles.perTimeCard,
                  {
                    backgroundColor: palette.cardAlt,
                    borderColor: formErrors.dosePerTime ? palette.high : palette.border,
                    borderWidth: formErrors.dosePerTime ? 1.5 : 1,
                  },
                ]}>
                {timesOfDay.map((t) => {
                  const bad = invalidDoseTimes.includes(t);
                  return (
                    <View key={`dose_${t}`} style={styles.perTimeRow}>
                      <View style={[styles.timeBadge, { paddingVertical: 4 }]}>
                        <Text style={[styles.timeText, { color: palette.primary, fontSize: 13 }]}>
                          {t}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 13, color: palette.textSecondary }}>服用</Text>
                      <TextInput
                        value={doseStrByTime[t] ?? ''}
                        onChangeText={(txt) => {
                          setDoseStrByTime((prev) => ({
                            ...prev,
                            [t]: sanitizeDecimalInput(txt),
                          }));
                          setInvalidDoseTimes((prev) => prev.filter((item) => item !== t));
                          clearFormError('dosePerTime');
                        }}
                        keyboardType="decimal-pad"
                        placeholder="1"
                        placeholderTextColor={palette.textMuted}
                        style={[
                          styles.perTimeInput,
                          {
                            color: palette.text,
                            borderColor: bad ? palette.high : palette.border,
                            borderWidth: bad ? 1.5 : 1,
                            backgroundColor: palette.card,
                          },
                        ]}
                      />
                      <Text style={{ fontSize: 13, fontWeight: '700', color: palette.text }}>
                        {stockUnit.trim() || '片'}
                      </Text>
                    </View>
                  );
                })}
                <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                  动态合计：每个服药日共 {parsedDosePerTimePreview.allValid ? parsedDosePerTimePreview.total : '--'}{' '}
                  {stockUnit.trim() || '片'}
                </Text>
              </View>
              <FieldErrorText error={formErrors.dosePerTime} />

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <FormLabel label="开始日期" required />
                  <DatePickerField
                    value={startDate}
                    onChange={(picked) => {
                      setStartDate(picked);
                      clearFormError('startDate');
                    }}
                    placeholder="选择开始日期"
                    hasError={Boolean(formErrors.startDate)}
                    compact
                    accessibilityLabel="选择开始日期"
                  />
                  <FieldErrorText error={formErrors.startDate} />
                </View>
                <View style={{ flex: 1 }}>
                  <FormLabel label="停药日期" hint="(可选)" />
                  <DatePickerField
                    value={endDate}
                    onChange={(picked) => {
                      setEndDate(picked);
                      clearFormError('endDate');
                    }}
                    allowClear
                    minimumDateStr={parseValidDateUtc(startDate) !== null ? startDate.trim() : undefined}
                    placeholder="留空长期"
                    hasError={Boolean(formErrors.endDate)}
                    compact
                    accessibilityLabel="选择停药日期"
                  />
                  <FieldErrorText error={formErrors.endDate} />
                </View>
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchLabel, { color: palette.text }]}>开启本地定时提醒</Text>
                  <Text style={[styles.switchSub, { color: palette.textMuted }]}>
                    {Platform.OS === 'web'
                      ? 'Web 预览不支持系统推送，手机端可用'
                      : scheduleType === 'weekdays'
                        ? '将按所选星期几每周固定时间调度本地提醒'
                        : scheduleType === 'interval_days'
                          ? '将为未来 45 天内应服日期生成最多 12 条近期提醒'
                          : '到点将通过手机系统通知提醒服药'}
                  </Text>
                </View>
                <Switch
                  value={reminderEnabled}
                  onValueChange={setReminderEnabled}
                  trackColor={{ false: palette.border, true: palette.primary }}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchLabel, { color: palette.text }]}>
                    开启药量余量监测与缺药提醒
                  </Text>
                  <Text style={[styles.switchSub, { color: palette.textMuted }]}>
                    自动按上方每日总用量（{parsedDosePerTimePreview.total} {stockUnit.trim() || '片'}/日）扣减并预警
                  </Text>
                </View>
                <Switch
                  value={stockTrackingEnabled}
                  onValueChange={setStockTrackingEnabled}
                  trackColor={{ false: palette.border, true: palette.primary }}
                />
              </View>

              {stockTrackingEnabled ? (
                <View
                  style={[
                    styles.stockFormCard,
                    { backgroundColor: palette.cardAlt, borderColor: palette.border },
                  ]}>
                  <FormLabel
                    label={`当前剩余数量（${stockUnit.trim() || '片'}）`}
                    required
                  />
                  <TextInput
                    value={stockQuantityStr}
                    onChangeText={(txt) => {
                      setStockQuantityStr(sanitizeDecimalInput(txt));
                      clearFormError('stockQuantity');
                    }}
                    keyboardType="decimal-pad"
                    placeholder="如 42"
                    placeholderTextColor={palette.textMuted}
                    style={[
                      styles.input,
                      {
                        color: palette.text,
                        borderColor: formErrors.stockQuantity ? palette.high : palette.border,
                        borderWidth: formErrors.stockQuantity ? 1.5 : 1,
                        backgroundColor: palette.card,
                      },
                    ]}
                  />
                  <FieldErrorText error={formErrors.stockQuantity} />

                  <FormLabel label="用完前提前提醒（天）" required hint="（最多支持提前 15 天）" />
                  <SelectDropdown
                    value={stockThresholdDaysStr}
                    options={STOCK_THRESHOLD_DAY_OPTIONS}
                    open={stockThresholdDropdownOpen}
                    onToggleOpen={() => setStockThresholdDropdownOpen((prev) => !prev)}
                    onSelect={(val) => {
                      setStockThresholdDaysStr(val);
                      setStockThresholdDropdownOpen(false);
                      clearFormError('stockThresholdDays');
                    }}
                    hasError={Boolean(formErrors.stockThresholdDays)}
                  />
                  <FieldErrorText error={formErrors.stockThresholdDays} />

                  {modalStockForecast ? (
                    <Text style={{ fontSize: 12, color: palette.primaryDark, fontWeight: '600', lineHeight: 18 }}>
                      按日耗 {modalStockForecast.dailyDoseOnScheduledDay} {modalStockForecast.unit}/服药日计算：
                      {modalStockForecast.runOutDateStr
                        ? ` 预计可用 ${modalStockForecast.estimatedDaysLeft} 天（${modalStockForecast.runOutDateStr} 用完），将在 ${modalStockForecast.alertDateStr ?? '--'} 提前预警`
                        : ' 余量充足（超过计划周期）'}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Hematology Meal Tag & Blood-Draw Hold Guard */}
              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                服药要求标签（如免疫抑制剂准点 q12h、泊沙康唑随脂餐等）
              </Text>
              <View style={styles.presetGrid}>
                {MEAL_TAG_OPTIONS.map((tagKey) => {
                  const active = mealTag === tagKey;
                  return (
                    <Pressable
                      key={tagKey}
                      onPress={() => setMealTag(tagKey)}
                      style={[
                        styles.weekdayChip,
                        {
                          backgroundColor: active ? palette.primarySurface : palette.cardAlt,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: active ? palette.primaryDark : palette.textSecondary,
                        }}>
                        {MEDICATION_MEAL_TAG_LABELS[tagKey]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchLabel, { color: palette.text }]}>
                    测血药浓度当日晨起暂缓服药
                  </Text>
                  <Text style={[styles.switchSub, { color: palette.textMuted }]}>
                    适合环孢素、他克莫司、伏立康唑等谷浓度检测药；复查日早晨将醒目提示先空腹抽血再吃药
                  </Text>
                </View>
                <Switch
                  value={holdBeforeBloodDraw}
                  onValueChange={setHoldBeforeBloodDraw}
                  trackColor={{ false: palette.border, true: '#F59E0B' }}
                />
              </View>

              {editingId ? (
                <View style={{ gap: 4, marginTop: 4 }}>
                  <Text style={[styles.fieldLabel, { color: palette.primaryDark }]}>
                    本次调药记录备注（选填，修改剂量后将自动记入调药历史与趋势图）
                  </Text>
                  <TextInput
                    value={doseChangeReason}
                    onChangeText={setDoseChangeReason}
                    placeholder="如：环孢素C0偏高至290，医嘱晚间减半粒；或甲泼尼龙每周阶梯减量"
                    placeholderTextColor={palette.textMuted}
                    style={[styles.input, { color: palette.text, borderColor: palette.primarySoft }]}
                  />
                </View>
              ) : null}

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>医嘱备注</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="例如：饭后半小时温水送服"
                placeholderTextColor={palette.textMuted}
                multiline
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    borderColor: palette.border,
                    minHeight: 64,
                    textAlignVertical: 'top',
                  },
                ]}
              />

              <Pressable
                onPress={() => void handleSavePlan()}
                style={[styles.saveBtn, { backgroundColor: palette.primary }]}>
                <Text style={styles.saveBtnText}>保存用药计划</Text>
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardModalContainer>
      </Modal>

      {/* Quick Stock Refill / Calibrate Modal */}
      <Modal
        visible={stockModalPlan !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setStockModalPlan(null)}>
        <KeyboardModalContainer
          overlayStyle={styles.stockModalOverlay}
          onBackdropPress={() => setStockModalPlan(null)}>
          <View style={[styles.stockModalCard, { backgroundColor: palette.card, maxHeight: '88%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                补充 / 校准药量 · {stockModalPlan?.name ?? ''}
              </Text>
              <Pressable onPress={() => setStockModalPlan(null)} hitSlop={8}>
                <Ionicons name="close" size={22} color={palette.textSecondary} />
              </Pressable>
            </View>

            <FormErrorSummary
              errors={Object.values(stockErrors).filter((v): v is string => Boolean(v))}
            />

            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}>
              {stockModalPlan ? (
                <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                  自动按当前方案日用量计算（{getDailyTotalDose(stockModalPlan)}{' '}
                  {stockModalPlan.stockUnit?.trim() || '片'}/服药日）
                </Text>
              ) : null}

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                快捷加药（在当前剩余数量上累加）
              </Text>
              <View style={styles.presetGrid}>
                {([7, 14, 30] as const).map((days) => {
                  const dailyTotal = stockModalPlan ? Math.max(1, getDailyTotalDose(stockModalPlan)) : 1;
                  const addAmt = roundStockQty(days * dailyTotal);
                  const unit = stockModalPlan?.stockUnit?.trim() || '片';
                  return (
                    <Pressable
                      key={days}
                      onPress={() => {
                        const curr = Number.parseFloat(adjustQtyStr.trim()) || 0;
                        setAdjustQtyStr(String(roundStockQty(curr + addAmt)));
                      }}
                      style={[
                        styles.weekdayChip,
                        { backgroundColor: palette.primarySurface, borderColor: palette.primary },
                      ]}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                        +{days}天 (+{addAmt}
                        {unit})
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <FormLabel
                    label={`当前剩余数量 (${stockModalPlan?.stockUnit?.trim() || '片'})`}
                    required
                  />
                  <TextInput
                    value={adjustQtyStr}
                    onChangeText={(txt) => {
                      setAdjustQtyStr(sanitizeDecimalInput(txt));
                      setStockErrors((prev) => ({ ...prev, qty: undefined }));
                    }}
                    keyboardType="decimal-pad"
                    style={[
                      styles.input,
                      {
                        color: palette.text,
                        borderColor: stockErrors.qty ? palette.high : palette.border,
                        borderWidth: stockErrors.qty ? 1.5 : 1,
                      },
                    ]}
                  />
                  <FieldErrorText error={stockErrors.qty} />
                </View>
                <View style={{ flex: 1 }}>
                  <FormLabel label="用完前提前提醒" required hint="（最多 15 天）" />
                  <SelectDropdown
                    value={adjustThresholdStr}
                    options={STOCK_THRESHOLD_DAY_OPTIONS}
                    open={adjustThresholdDropdownOpen}
                    onToggleOpen={() => setAdjustThresholdDropdownOpen((prev) => !prev)}
                    onSelect={(val) => {
                      setAdjustThresholdStr(val);
                      setAdjustThresholdDropdownOpen(false);
                      setStockErrors((prev) => ({ ...prev, threshold: undefined }));
                    }}
                    hasError={Boolean(stockErrors.threshold)}
                    maxHeight={170}
                  />
                  <FieldErrorText error={stockErrors.threshold} />
                </View>
              </View>

              {adjustModalForecast ? (
                <View
                  style={[
                    styles.stockFormCard,
                    { backgroundColor: palette.primarySurface, borderColor: palette.primarySoft },
                  ]}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                    {adjustModalForecast.isOutOfStock
                      ? '当前余量为 0，请补充药量'
                      : adjustModalForecast.runOutDateStr
                        ? `预计可用 ${adjustModalForecast.estimatedDaysLeft} 天（约 ${adjustModalForecast.runOutDateStr} 用完），提前 ${adjustModalForecast.thresholdDays} 天于 ${adjustModalForecast.alertDateStr ?? '--'} 预警`
                        : '余量充足，超出当前计划周期'}
                  </Text>
                </View>
              ) : null}

              <Pressable
                onPress={() => void handleSaveQuickStock()}
                style={[styles.saveBtn, { backgroundColor: palette.primary }]}>
                <Text style={styles.saveBtnText}>保存最新药量并更新提醒</Text>
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardModalContainer>
      </Modal>

      <MedicationCelebrationModal data={celebration} onDismiss={() => setCelebration(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    paddingBottom: 8,
    gap: 10,
  },
  segmentWrap: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  segmentText: { fontSize: 12, fontWeight: '700' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 12,
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  content: { padding: 16, paddingTop: 8, gap: 10, paddingBottom: 32 },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 20 },
  holdWarnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  courseShortcutBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  slotGroupCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  slotGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  batchCheckBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  mealTagPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  doseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  skipBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  timeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(13, 148, 136, 0.1)',
  },
  timeText: { fontSize: 14, fontWeight: '800' },
  medName: { fontSize: 15, fontWeight: '700' },
  medSub: { fontSize: 12, marginTop: 2 },
  medNote: { fontSize: 12, marginTop: 4 },
  calendarCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  calNavBtn: { padding: 6 },
  calTitleWrap: { flex: 1, alignItems: 'center' },
  calTitle: { fontSize: 16, fontWeight: '800' },
  todayChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  weekRow: { flexDirection: 'row' },
  weekCell: { width: '14.285%', alignItems: 'center', paddingVertical: 4 },
  daysGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: '14.285%',
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, fontWeight: '600' },
  selectedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  histActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  planCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  planTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  timesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  timeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  planActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 18,
    borderTopWidth: 1,
    paddingTop: 10,
  },
  planActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '90%',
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
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  twoCol: { flexDirection: 'row', gap: 10 },
  modeRow: { flexDirection: 'row', gap: 8 },
  modeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  intervalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  intervalInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    fontWeight: '700',
    minWidth: 52,
    textAlign: 'center',
  },
  weekdayChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  countHintBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  perTimeCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  perTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  perTimeInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    fontWeight: '700',
    minWidth: 66,
    textAlign: 'center',
  },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  addCustomTimeTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  switchLabel: { fontSize: 14, fontWeight: '700' },
  switchSub: { fontSize: 12, marginTop: 2 },
  saveBtn: {
    marginTop: 10,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  stockBox: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  stockFormCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  stockModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 18,
  },
  stockModalCard: {
    borderRadius: 20,
    padding: 18,
  },
});
