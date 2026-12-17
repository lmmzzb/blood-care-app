import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import type { Widget } from 'expo-widgets';
import { Platform } from 'react-native';

import {
  KEY_CODES_BY_REPORT_TYPE,
  REPORT_TYPE_LABELS,
  evaluateIndicatorAlert,
  formatIndicatorValue,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import {
  addDaysToDateStr,
  computeEventDayStats,
  computeMedicationStockForecast,
  evaluateBloodDrawHoldWarning,
  filterByProfile,
  formatDateStr,
  formatSlotDosageText,
  getMilestoneHighlightBadge,
  isMedicationScheduledOnDate,
  normalizeProfileId,
} from '@/db/shared';
import { storageDriver } from '@/db/storageDriver';
import type {
  HealthEvent,
  IndicatorAlertRule,
  MedicationLog,
  MedicationPlan,
  MemberProfile,
  RecheckPlan,
  ReportWithValues,
} from '@/types/domain';
import type {
  LatestReportWidgetProps,
  MedicationWidgetProps,
  ProfileMedicationWidgetData,
  ProfileRecheckMilestoneWidgetData,
  ProfileReportWidgetData,
  RecheckMilestoneWidgetProps,
  WidgetDoseItem,
  WidgetIndicatorItem,
  WidgetProfileConfig,
} from '@/widgets/types';

const TIMELINE_DAYS = 7;

/**
 * Strip `null`, `undefined`, and non-finite numbers recursively before passing
 * objects to `expo-widgets` (`UserDefaults` on iOS throws `NSInvalidArgumentException` on `NSNull`).
 */
function stripNullishForPlist<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== null && item !== undefined)
      .map((item) => stripNullishForPlist(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || v === undefined) continue;
      if (typeof v === 'number' && !Number.isFinite(v)) continue;
      out[k] = stripNullishForPlist(v);
    }
    return out as T;
  }
  return value;
}

const SHORT_INDICATOR_NAMES: Record<string, string> = {
  WBC: '白细胞',
  NEUT_ABS: '中性粒#',
  HGB: '血红蛋白',
  PLT: '血小板',
  NEUT_PCT: '中性粒%',
  LYMPH_PCT: '淋巴%',
  RBC: '红细胞',
};

interface LoadedWidgets {
  medicationWidget: Widget<MedicationWidgetProps, WidgetProfileConfig>;
  recheckMilestoneWidget: Widget<RecheckMilestoneWidgetProps, WidgetProfileConfig>;
  latestReportWidget: Widget<LatestReportWidgetProps, WidgetProfileConfig>;
}

let cachedWidgets: LoadedWidgets | null = null;
let loadAttempted = false;
let widgetRuntimeAvailable: boolean | null = null;
let loggedUnavailableNotice = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<void> | null = null;
let syncPendingAgain = false;

/**
 * Check native module availability before `require()`ing widget modules:
 * Metro's `guardedLoadModule` intercepts module-eval throws via `ErrorUtils.reportFatalError`,
 * so a surrounding `try/catch` around `require()` cannot prevent a RedBox in Expo Go.
 */
function isWidgetRuntimeAvailable(): boolean {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return false;
  if (widgetRuntimeAvailable !== null) return widgetRuntimeAvailable;

  try {
    if (isRunningInExpoGo()) {
      widgetRuntimeAvailable = false;
    } else {
      const hasExpoWidgets = requireOptionalNativeModule('ExpoWidgets') != null;
      const hasExpoUi = requireOptionalNativeModule('ExpoUI') != null;
      widgetRuntimeAvailable = hasExpoWidgets && hasExpoUi;
    }
  } catch {
    widgetRuntimeAvailable = false;
  }

  if (!widgetRuntimeAvailable && __DEV__ && !loggedUnavailableNotice) {
    loggedUnavailableNotice = true;
    console.info(
      '[iosWidgetsSync] ExpoWidgets/ExpoUI unavailable in current runtime; skipping desktop widget sync.'
    );
  }

  return widgetRuntimeAvailable;
}

function getLoadedWidgets(): LoadedWidgets | null {
  if (!isWidgetRuntimeAvailable()) return null;
  if (loadAttempted) return cachedWidgets;
  loadAttempted = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const medMod = require('@/widgets/MedicationWidget');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const recheckMod = require('@/widgets/RecheckMilestoneWidget');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const reportMod = require('@/widgets/LatestReportWidget');
    cachedWidgets = {
      medicationWidget: medMod.default,
      recheckMilestoneWidget: recheckMod.default,
      latestReportWidget: reportMod.default,
    };
    return cachedWidgets;
  } catch (err) {
    if (__DEV__) {
      console.warn('[iosWidgetsSync] ExpoWidgets unavailable in current runtime:', err);
    }
    return null;
  }
}

function buildMidnightDate(baseDate: Date, dayOffset: number): Date {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + dayOffset, 0, 0, 5);
  return d;
}

function buildMedicationDataForProfile(params: {
  profile: MemberProfile;
  medications: MedicationPlan[];
  recheckPlans: RecheckPlan[];
  logsForDate: MedicationLog[];
  dateStr: string;
}): ProfileMedicationWidgetData {
  const { profile, medications, recheckPlans, logsForDate, dateStr } = params;
  const memberMeds = filterByProfile(medications, profile.id);
  const memberRechecks = filterByProfile(recheckPlans, profile.id);
  const memberPlanIds = new Set(memberMeds.map((m) => m.id));
  const memberLogs = logsForDate.filter((l) => memberPlanIds.has(l.planId));

  const logMap = new Map<string, MedicationLog['status']>(
    memberLogs.map((l) => [`${l.planId}_${l.scheduledTime}`, l.status])
  );

  const slots: {
    plan: MedicationPlan;
    time: string;
    status: 'taken' | 'skipped' | 'none';
  }[] = [];

  for (const plan of memberMeds.filter((m) => isMedicationScheduledOnDate(m, dateStr))) {
    for (const time of plan.timesOfDay) {
      slots.push({
        plan,
        time,
        status: logMap.get(`${plan.id}_${time}`) ?? 'none',
      });
    }
  }
  slots.sort((a, b) => a.time.localeCompare(b.time) || a.plan.name.localeCompare(b.plan.name));

  const takenCount = slots.filter((s) => s.status === 'taken').length;
  const skippedCount = slots.filter((s) => s.status === 'skipped').length;
  const pendingSlots = slots.filter((s) => s.status === 'none');
  const nextPending = pendingSlots[0] ?? null;

  const holdWarning = evaluateBloodDrawHoldWarning({
    medications: memberMeds,
    recheckPlans: memberRechecks,
    todayLogs: memberLogs,
    todayStr: dateStr,
  });

  const lowStocks = memberMeds
    .map((plan) => ({
      plan,
      forecast: computeMedicationStockForecast(plan, dateStr),
    }))
    .filter((entry) => entry.forecast !== null && entry.forecast.isLowStock);

  const orderedSlots = [...pendingSlots, ...slots.filter((s) => s.status !== 'none')];
  const items: WidgetDoseItem[] = orderedSlots.slice(0, 4).map((slot) => ({
    time: slot.time,
    name: slot.plan.name,
    dosageText: formatSlotDosageText(slot.plan, slot.time),
    status: slot.status,
  }));

  const firstLow = lowStocks[0];
  const lowStockText = firstLow?.forecast
    ? firstLow.forecast.isOutOfStock
      ? `「${firstLow.plan.name}」余药已用完`
      : `「${firstLow.plan.name}」约剩 ${firstLow.forecast.estimatedDaysLeft} 天`
    : undefined;

  return stripNullishForPlist<ProfileMedicationWidgetData>({
    profileId: profile.id,
    profileName: profile.name,
    profileRelation: profile.relation ?? '',
    profileColor: profile.avatarColor || '#0D9488',
    dateStr,
    totalCount: slots.length,
    takenCount,
    skippedCount,
    pendingCount: pendingSlots.length,
    ...(nextPending?.time ? { nextDoseTime: nextPending.time } : {}),
    ...(nextPending?.plan.name ? { nextDoseName: nextPending.plan.name } : {}),
    ...(nextPending ? { nextDoseDosage: formatSlotDosageText(nextPending.plan, nextPending.time) } : {}),
    ...(holdWarning.shouldWarn && holdWarning.recheckTitle
      ? { holdWarningTitle: holdWarning.recheckTitle }
      : {}),
    lowStockCount: lowStocks.length,
    ...(lowStockText ? { lowStockText } : {}),
    items,
  });
}

function buildRecheckMilestoneDataForProfile(params: {
  profile: MemberProfile;
  recheckPlans: RecheckPlan[];
  events: HealthEvent[];
  dateStr: string;
}): ProfileRecheckMilestoneWidgetData {
  const { profile, recheckPlans, events, dateStr } = params;
  const memberRechecks = filterByProfile(recheckPlans, profile.id)
    .filter((p) => p.enabled)
    .sort((a, b) =>
      (a.nextDateStr ?? '9999-12-31').localeCompare(b.nextDateStr ?? '9999-12-31')
    );
  const nextRecheck = memberRechecks[0] ?? null;
  const recheckStats = nextRecheck?.nextDateStr
    ? computeEventDayStats(nextRecheck.nextDateStr, dateStr)
    : null;

  const recheckBadgeText = !nextRecheck
    ? '未安排'
    : !recheckStats
      ? '待定'
      : recheckStats.isToday
        ? '就是今天'
        : !recheckStats.isFuture
          ? `逾期 ${recheckStats.days} 天`
          : `${recheckStats.days} 天后`;

  const recheckSubText = !nextRecheck
    ? '轻点添加复查计划'
    : nextRecheck.nextDateStr
      ? `${nextRecheck.nextDateStr} ${nextRecheck.remindTime}`
      : '请设置复查日期';

  const memberEvents = filterByProfile(events, profile.id);
  const topMilestone = memberEvents[0] ?? null;
  const milestoneStats = topMilestone
    ? computeEventDayStats(topMilestone.eventDate, dateStr)
    : null;

  const milestoneCountText = !topMilestone
    ? '未记录'
    : !milestoneStats
      ? '--'
      : milestoneStats.isToday
        ? '就是今天'
        : milestoneStats.isFuture
          ? `还有 ${milestoneStats.days} 天`
          : `第 ${milestoneStats.days} 天`;

  const milestoneBadgeText =
    topMilestone && milestoneStats
      ? getMilestoneHighlightBadge(
          milestoneStats.days,
          milestoneStats.isFuture,
          milestoneStats.isToday
        )
      : null;

  return stripNullishForPlist<ProfileRecheckMilestoneWidgetData>({
    profileId: profile.id,
    profileName: profile.name,
    profileRelation: profile.relation ?? '',
    profileColor: profile.avatarColor || '#0D9488',
    dateStr,
    ...(nextRecheck?.title ? { recheckTitle: nextRecheck.title } : {}),
    ...(nextRecheck?.nextDateStr ? { recheckDateStr: nextRecheck.nextDateStr } : {}),
    ...(nextRecheck?.remindTime ? { recheckTimeStr: nextRecheck.remindTime } : {}),
    ...(recheckStats?.days !== undefined && recheckStats?.days !== null
      ? { recheckDays: recheckStats.days }
      : {}),
    recheckIsToday: Boolean(recheckStats?.isToday),
    recheckIsFuture: Boolean(recheckStats?.isFuture),
    recheckBadgeText,
    recheckSubText,
    ...(topMilestone?.title ? { milestoneTitle: topMilestone.title } : {}),
    ...(topMilestone?.eventDate ? { milestoneDateStr: topMilestone.eventDate } : {}),
    ...(milestoneStats?.days !== undefined && milestoneStats?.days !== null
      ? { milestoneDays: milestoneStats.days }
      : {}),
    milestoneIsToday: Boolean(milestoneStats?.isToday),
    milestoneIsFuture: Boolean(milestoneStats?.isFuture),
    milestoneCountText,
    ...(milestoneBadgeText ? { milestoneBadgeText } : {}),
    milestoneColor: topMilestone?.color ?? '#D97706',
  });
}

function buildReportDataForProfile(params: {
  profile: MemberProfile;
  reports: ReportWithValues[];
  alertRules: IndicatorAlertRule[];
}): ProfileReportWidgetData {
  const { profile, reports, alertRules } = params;
  const memberReports = filterByProfile(reports, profile.id);
  const latestReport = memberReports[0] ?? null;

  if (!latestReport) {
    return stripNullishForPlist<ProfileReportWidgetData>({
      profileId: profile.id,
      profileName: profile.name,
      profileRelation: profile.relation ?? '',
      profileColor: profile.avatarColor || '#0D9488',
      reportTypeLabel: '暂无报告',
      hospitalName: '',
      totalValueCount: 0,
      abnormalCount: 0,
      criticalCount: 0,
      indicators: [],
    });
  }

  const ruleMap = new Map(alertRules.map((r) => [r.code, r]));
  const reportType = normalizeReportType(latestReport.reportType);
  const reportTypeLabel = REPORT_TYPE_LABELS[reportType] ?? '检验报告';

  let abnormalCount = 0;
  let criticalCount = 0;
  const evaluated = latestReport.values.map((v) => {
    const alertEval = evaluateIndicatorAlert(
      v.value,
      v.refLow,
      v.refHigh,
      ruleMap.get(v.indicatorCode)
    );
    if (v.flag !== 'normal') abnormalCount++;
    if (alertEval.isCritical) criticalCount++;
    return { val: v, isCritical: alertEval.isCritical };
  });

  const byCode = new Map(evaluated.map((item) => [item.val.indicatorCode, item]));
  const picked: typeof evaluated = [];
  const seenCodes = new Set<string>();

  for (const code of KEY_CODES_BY_REPORT_TYPE[reportType] ?? []) {
    const found = byCode.get(code);
    if (found && !seenCodes.has(code)) {
      seenCodes.add(code);
      picked.push(found);
    }
  }
  for (const item of evaluated) {
    if (item.isCritical && !seenCodes.has(item.val.indicatorCode)) {
      seenCodes.add(item.val.indicatorCode);
      picked.push(item);
    }
  }
  for (const item of evaluated) {
    if (item.val.flag !== 'normal' && !seenCodes.has(item.val.indicatorCode)) {
      seenCodes.add(item.val.indicatorCode);
      picked.push(item);
    }
  }
  for (const item of evaluated) {
    if (!seenCodes.has(item.val.indicatorCode)) {
      seenCodes.add(item.val.indicatorCode);
      picked.push(item);
    }
  }

  const indicators: WidgetIndicatorItem[] = picked.slice(0, 6).map(({ val, isCritical }) => ({
    code: val.indicatorCode,
    name: SHORT_INDICATOR_NAMES[val.indicatorCode] ?? val.indicatorName,
    valueText: formatIndicatorValue(val.value, val.indicatorCode),
    unit: val.unit,
    flag: val.flag,
    isCritical,
  }));

  return stripNullishForPlist<ProfileReportWidgetData>({
    profileId: profile.id,
    profileName: profile.name,
    profileRelation: profile.relation ?? '',
    profileColor: profile.avatarColor || '#0D9488',
    ...(latestReport.id ? { reportId: latestReport.id } : {}),
    ...(latestReport.reportDate ? { reportDate: latestReport.reportDate } : {}),
    reportTypeLabel,
    hospitalName: latestReport.hospitalName ?? '',
    totalValueCount: latestReport.values.length,
    abnormalCount,
    criticalCount,
    indicators,
  });
}

export async function syncIosWidgetsNow(): Promise<void> {
  if (!isWidgetRuntimeAvailable()) return;

  if (syncInFlight) {
    syncPendingAgain = true;
    await syncInFlight;
    return;
  }

  const runSync = async () => {
    const widgets = getLoadedWidgets();
    if (!widgets) return;

    try {
      const now = new Date();
      const todayStr = formatDateStr(now);

      const [
        profiles,
        rawActiveId,
        allReports,
        allMedications,
        allEvents,
        allRecheckPlans,
        alertRules,
        todayLogs,
      ] = await Promise.all([
        storageDriver.listProfiles(),
        storageDriver.getActiveProfileId(),
        storageDriver.listReports(),
        storageDriver.listMedications(),
        storageDriver.listEvents(),
        storageDriver.getRecheckPlans(),
        storageDriver.getAlertRules(),
        storageDriver.getLogsForDate(todayStr),
      ]);

      const normalizedActive = normalizeProfileId(rawActiveId);
      const activeProfileId = profiles.some((p) => p.id === normalizedActive)
        ? normalizedActive
        : (profiles[0]?.id ?? normalizedActive);

      const medicationTimeline: { date: Date; props: MedicationWidgetProps }[] = [];
      const recheckTimeline: { date: Date; props: RecheckMilestoneWidgetProps }[] = [];

      const timelineDays = Platform.OS === 'ios' ? TIMELINE_DAYS : 1;
      for (let dayOffset = 0; dayOffset < timelineDays; dayOffset++) {
        const entryDate = dayOffset === 0 ? now : buildMidnightDate(now, dayOffset);
        const dateStr =
          dayOffset === 0 ? todayStr : (addDaysToDateStr(todayStr, dayOffset) ?? todayStr);
        const logsForDay = dayOffset === 0 ? todayLogs : [];

        const medByProfile: Record<string, ProfileMedicationWidgetData> = {};
        const recheckByProfile: Record<string, ProfileRecheckMilestoneWidgetData> = {};

        for (const prof of profiles) {
          medByProfile[prof.id] = buildMedicationDataForProfile({
            profile: prof,
            medications: allMedications,
            recheckPlans: allRecheckPlans,
            logsForDate: logsForDay,
            dateStr,
          });
          recheckByProfile[prof.id] = buildRecheckMilestoneDataForProfile({
            profile: prof,
            recheckPlans: allRecheckPlans,
            events: allEvents,
            dateStr,
          });
        }

        medicationTimeline.push({
          date: entryDate,
          props: {
            activeProfileId,
            byProfileId: medByProfile,
          },
        });
        recheckTimeline.push({
          date: entryDate,
          props: {
            activeProfileId,
            byProfileId: recheckByProfile,
          },
        });
      }

      const reportByProfile: Record<string, ProfileReportWidgetData> = {};
      for (const prof of profiles) {
        reportByProfile[prof.id] = buildReportDataForProfile({
          profile: prof,
          reports: allReports,
          alertRules,
        });
      }

      if (Platform.OS === 'android') {
        if (medicationTimeline[0]) {
          widgets.medicationWidget.updateSnapshot(stripNullishForPlist(medicationTimeline[0].props));
        }
        if (recheckTimeline[0]) {
          widgets.recheckMilestoneWidget.updateSnapshot(stripNullishForPlist(recheckTimeline[0].props));
        }
      } else {
        widgets.medicationWidget.updateTimeline(stripNullishForPlist(medicationTimeline));
        widgets.recheckMilestoneWidget.updateTimeline(stripNullishForPlist(recheckTimeline));
      }
      widgets.latestReportWidget.updateSnapshot(
        stripNullishForPlist({
          activeProfileId,
          byProfileId: reportByProfile,
        })
      );
    } catch (err) {
      if (__DEV__) {
        console.warn('[iosWidgetsSync] Failed to push widget snapshot:', err);
      }
    }
  };

  syncInFlight = runSync().finally(() => {
    syncInFlight = null;
    if (syncPendingAgain) {
      syncPendingAgain = false;
      void syncIosWidgetsNow();
    }
  });

  await syncInFlight;
}

export function scheduleIosWidgetsSync(delayMs: number = 80): void {
  if (!isWidgetRuntimeAvailable()) return;
  if (syncTimer) {
    clearTimeout(syncTimer);
  }
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncIosWidgetsNow();
  }, delayMs);
}
