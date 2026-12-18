import { storageDriver } from '@/db/storageDriver';
import { scheduleIosWidgetsSync } from '@/services/iosWidgetsSync';
import type { BackupPayload, ReportWithValues, TrendPoint } from '@/types/domain';

type ActiveProfileListener = (profileId: string) => void;
const activeProfileListeners = new Set<ActiveProfileListener>();

export function subscribeActiveProfileChange(listener: ActiveProfileListener): () => void {
  activeProfileListeners.add(listener);
  return () => {
    activeProfileListeners.delete(listener);
  };
}

function notifyActiveProfileListeners(profileId: string): void {
  for (const listener of activeProfileListeners) {
    try {
      listener(profileId);
    } catch {
      // ignore listener errors
    }
  }
}

function withWidgetSync<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>
): (...args: TArgs) => Promise<TResult> {
  return async (...args: TArgs) => {
    const result = await fn(...args);
    scheduleIosWidgetsSync();
    return result;
  };
}

export {
  ALERT_RULE_PRESETS_BY_TYPE,
  COMMON_CHEMO_DRUG_PRESETS,
  DEFAULT_AI_SETTINGS,
  DEFAULT_EVENT_COLOR,
  DEFAULT_EVENT_ICON,
  DEFAULT_INDICATOR_ALERT_RULES,
  DEFAULT_IO_RETENTION_DAYS,
  DEFAULT_MEDICATION_TIME_PRESETS,
  DEFAULT_PROFILE_ID,
  DEFAULT_RECHECK_REMINDER_CONFIG,
  IO_CATEGORY_DEFAULT_UNIT,
  IO_CATEGORY_DIRECTION,
  IO_CATEGORY_LABELS,
  IO_RETENTION_DAY_OPTIONS,
  MAX_FLUID_IO_LOGS,
  MAX_MEDICATION_TIME_PRESETS,
  MEDICAL_INTERVENTION_LABELS,
  MEDICATION_MEAL_TAG_LABELS,
  PROFILE_AVATAR_COLORS,
  RASH_SEVERITY_LABELS,
  RECHECK_CATEGORY_LABELS,
  RECHECK_PRESET_TEMPLATES,
  STOOL_CONSISTENCY_LABELS,
  TREATMENT_COURSE_STAGE_PRESETS,
  TREATMENT_REGIMEN_PRESETS,
  URINE_APPEARANCE_LABELS,
  WEEKDAY_SHORT_LABELS,
  addDaysToDateStr,
  appendMedicationTimeSlot,
  buildDefaultSelfProfile,
  buildIoDailyReportText,
  completeRecheckPlanCycle,
  computeAutoCourseEndDate,
  computeEventDayStats,
  computeMedicationStockForecast,
  computeRecheckTriggerDateStr,
  computeTreatmentCourseStatus,
  createId,
  evaluateBloodDrawHoldWarning,
  filterByProfile,
  findDuplicateReportCandidate,
  findNearestEventForDate,
  formatCourseDrugSchedule,
  formatDateStr,
  formatIoAmount,
  formatMedicationDosageSummary,
  formatMedicationScheduleSummary,
  formatSlotDosageText,
  formatTimeStr,
  getDailyTotalDose,
  getDoseAmountForTime,
  getIoRetentionCutoffDate,
  getMedicationCyclePhase,
  getMilestoneHighlightBadge,
  isMedicationScheduledOnDate,
  isValidTimeStr,
  listRestingCycleMedications,
  normalizeIoRetentionDays,
  normalizeMedicationTimePresets,
  normalizeProfileId,
  normalizeTreatmentCourse,
  parseValidDateUtc,
  pruneFluidIoLogs,
  resolveIoUnit,
  resolveSavedReportType,
  roundStockQty,
  shiftDateTimeMinutes,
  summarizeIoLogsByDate,
  summarizeIoLogsForDate,
} from '@/db/shared';
export type {
  DuplicateReportCandidateInput,
  DuplicateReportMatch,
  EventRelationSummary,
  MedicationStockForecast,
  TreatmentRegimenPreset,
} from '@/db/shared';

export const initDatabase = withWidgetSync(storageDriver.initDatabase);
export const seedDemoData = withWidgetSync(storageDriver.seedDemoData);
export const listProfiles = storageDriver.listProfiles;
export const saveProfile = withWidgetSync(storageDriver.saveProfile);
export const deleteProfile = async (id: string): Promise<void> => {
  await storageDriver.deleteProfile(id);
  const currentActive = await storageDriver.getActiveProfileId();
  notifyActiveProfileListeners(currentActive);
  scheduleIosWidgetsSync();
};
export const getActiveProfileId = storageDriver.getActiveProfileId;
export const setActiveProfileId = async (id: string): Promise<void> => {
  await storageDriver.setActiveProfileId(id);
  const resolvedActive = await storageDriver.getActiveProfileId();
  notifyActiveProfileListeners(resolvedActive);
  scheduleIosWidgetsSync();
};
export const listReports = storageDriver.listReports;
export const saveReportWithValues = withWidgetSync(storageDriver.saveReportWithValues);
export const setReportPinned = withWidgetSync(storageDriver.setReportPinned);
export const deleteReport = withWidgetSync(storageDriver.deleteReport);
export const listMedications = storageDriver.listMedications;
export const saveMedication = withWidgetSync(storageDriver.saveMedication);
export const deleteMedication = withWidgetSync(storageDriver.deleteMedication);
export const getLogsForDate = storageDriver.getLogsForDate;
export const getLogsForDateRange = storageDriver.getLogsForDateRange;
export const toggleDoseLog = withWidgetSync(storageDriver.toggleDoseLog);
export const setDoseLogStatus = withWidgetSync(storageDriver.setDoseLogStatus);
export const getAISettings = storageDriver.getAISettings;
export const saveAISettings = storageDriver.saveAISettings;
export const getAlertRules = storageDriver.getAlertRules;
export const saveAlertRules = withWidgetSync(storageDriver.saveAlertRules);
export const getRecheckPlans = storageDriver.getRecheckPlans;
export const saveRecheckPlans = withWidgetSync(storageDriver.saveRecheckPlans);
export const getCustomIndicators = storageDriver.getCustomIndicators;
export const saveCustomIndicators = storageDriver.saveCustomIndicators;
export const getBiometricLockEnabled = storageDriver.getBiometricLockEnabled;
export const setBiometricLockEnabled = storageDriver.setBiometricLockEnabled;
export const listEvents = storageDriver.listEvents;
export const saveEvent = withWidgetSync(storageDriver.saveEvent);
export const deleteEvent = withWidgetSync(storageDriver.deleteEvent);
export const listHealthLogs = storageDriver.listHealthLogs;
export const saveHealthLog = storageDriver.saveHealthLog;
export const deleteHealthLog = storageDriver.deleteHealthLog;
export const listFluidIoLogs = storageDriver.listFluidIoLogs;
export const saveFluidIoLog = storageDriver.saveFluidIoLog;
export const deleteFluidIoLog = storageDriver.deleteFluidIoLog;
export const clearFluidIoLogs = storageDriver.clearFluidIoLogs;
export const getIoRetentionDays = storageDriver.getIoRetentionDays;
export const setIoRetentionDays = storageDriver.setIoRetentionDays;
export const getIoCardCollapsed = storageDriver.getIoCardCollapsed;
export const setIoCardCollapsed = storageDriver.setIoCardCollapsed;
export const getMedicationTimePresets = storageDriver.getMedicationTimePresets;
export const setMedicationTimePresets = storageDriver.setMedicationTimePresets;
export const listTreatmentCourses = storageDriver.listTreatmentCourses;
export const saveTreatmentCourse = storageDriver.saveTreatmentCourse;
export const deleteTreatmentCourse = storageDriver.deleteTreatmentCourse;
export const clearAllData = async (): Promise<void> => {
  await storageDriver.clearAllData();
  const currentActive = await storageDriver.getActiveProfileId();
  notifyActiveProfileListeners(currentActive);
  scheduleIosWidgetsSync();
};

export async function getReportById(id: string): Promise<ReportWithValues | null> {
  const all = await listReports();
  return all.find((r) => r.id === id) ?? null;
}

export async function getIndicatorTrend(
  indicatorCode: string,
  profileId?: string
): Promise<TrendPoint[]> {
  const reports = await listReports(profileId);
  const points: TrendPoint[] = [];

  for (const rep of reports) {
    const match = rep.values.find((v) => v.indicatorCode === indicatorCode);
    if (match) {
      points.push({
        reportId: rep.id,
        reportDate: rep.reportDate,
        hospitalName: rep.hospitalName,
        value: match.value,
        unit: match.unit,
        refLow: match.refLow,
        refHigh: match.refHigh,
        flag: match.flag,
      });
    }
  }

  return points.sort((a, b) => a.reportDate.localeCompare(b.reportDate));
}

export async function exportAllDataJson(): Promise<string> {
  const [
    profiles,
    activeProfileId,
    reports,
    medications,
    medicationLogs,
    events,
    healthLogs,
    fluidIoLogs,
    ioRetentionDays,
    aiSettings,
    alertRules,
    recheckPlans,
    customIndicators,
    treatmentCourses,
  ] = await Promise.all([
    listProfiles(),
    getActiveProfileId(),
    listReports(),
    listMedications(),
    storageDriver.getAllLogs(),
    listEvents(),
    listHealthLogs(),
    listFluidIoLogs(),
    getIoRetentionDays(),
    getAISettings(),
    getAlertRules(),
    getRecheckPlans(),
    getCustomIndicators(),
    listTreatmentCourses(),
  ]);

  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    profiles,
    activeProfileId,
    customIndicators,
    // Strip heavy local image attachments so JSON backups stay compact & portable
    reports: reports.map((r) => ({ ...r, attachments: [] })),
    medications: medications.map((m) => ({
      ...m,
      notificationIds: [],
      stockNotificationId: null,
    })),
    medicationLogs,
    events,
    healthLogs,
    fluidIoLogs,
    ioRetentionDays,
    // Do not leak API Key in exported backups
    aiSettings: { ...aiSettings, apiKey: '' },
    alertRules,
    recheckPlans: recheckPlans.map((p) => ({ ...p, notificationId: null })),
    treatmentCourses,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importAllDataJson(
  rawJson: string
): Promise<{
  reportsCount: number;
  medicationsCount: number;
  eventsCount: number;
  healthLogsCount: number;
  fluidIoLogsCount: number;
  treatmentCoursesCount: number;
}> {
  const payload = JSON.parse(rawJson) as BackupPayload;
  if (!Array.isArray(payload.reports) || !Array.isArray(payload.medications)) {
    throw new Error('备份文件格式无效');
  }
  await storageDriver.replaceAllFromBackup(payload);
  const currentActive = await storageDriver.getActiveProfileId();
  notifyActiveProfileListeners(currentActive);
  scheduleIosWidgetsSync();
  return {
    reportsCount: payload.reports.length,
    medicationsCount: payload.medications.length,
    eventsCount: Array.isArray(payload.events) ? payload.events.length : 0,
    healthLogsCount: Array.isArray(payload.healthLogs) ? payload.healthLogs.length : 0,
    fluidIoLogsCount: Array.isArray(payload.fluidIoLogs) ? payload.fluidIoLogs.length : 0,
    treatmentCoursesCount: Array.isArray(payload.treatmentCourses) ? payload.treatmentCourses.length : 0,
  };
}
