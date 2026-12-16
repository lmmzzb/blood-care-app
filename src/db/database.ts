import { storageDriver } from '@/db/storageDriver';
import type { BackupPayload, ReportWithValues, TrendPoint } from '@/types/domain';

export {
  ALERT_RULE_PRESETS_BY_TYPE,
  DEFAULT_AI_SETTINGS,
  DEFAULT_EVENT_COLOR,
  DEFAULT_EVENT_ICON,
  DEFAULT_INDICATOR_ALERT_RULES,
  DEFAULT_PROFILE_ID,
  DEFAULT_RECHECK_REMINDER_CONFIG,
  MEDICAL_INTERVENTION_LABELS,
  MEDICATION_MEAL_TAG_LABELS,
  PROFILE_AVATAR_COLORS,
  RASH_SEVERITY_LABELS,
  RECHECK_CATEGORY_LABELS,
  RECHECK_PRESET_TEMPLATES,
  WEEKDAY_SHORT_LABELS,
  addDaysToDateStr,
  buildDefaultSelfProfile,
  completeRecheckPlanCycle,
  computeEventDayStats,
  computeMedicationStockForecast,
  computeRecheckTriggerDateStr,
  createId,
  evaluateBloodDrawHoldWarning,
  filterByProfile,
  findDuplicateReportCandidate,
  findNearestEventForDate,
  formatDateStr,
  formatMedicationDosageSummary,
  formatMedicationScheduleSummary,
  formatSlotDosageText,
  getDailyTotalDose,
  getDoseAmountForTime,
  getMedicationCyclePhase,
  getMilestoneHighlightBadge,
  isMedicationScheduledOnDate,
  listRestingCycleMedications,
  normalizeProfileId,
  parseValidDateUtc,
  resolveSavedReportType,
  roundStockQty,
} from '@/db/shared';
export type {
  DuplicateReportCandidateInput,
  DuplicateReportMatch,
  EventRelationSummary,
  MedicationStockForecast,
} from '@/db/shared';

export const initDatabase = storageDriver.initDatabase;
export const seedDemoData = storageDriver.seedDemoData;
export const listProfiles = storageDriver.listProfiles;
export const saveProfile = storageDriver.saveProfile;
export const deleteProfile = storageDriver.deleteProfile;
export const getActiveProfileId = storageDriver.getActiveProfileId;
export const setActiveProfileId = storageDriver.setActiveProfileId;
export const listReports = storageDriver.listReports;
export const saveReportWithValues = storageDriver.saveReportWithValues;
export const setReportPinned = storageDriver.setReportPinned;
export const deleteReport = storageDriver.deleteReport;
export const listMedications = storageDriver.listMedications;
export const saveMedication = storageDriver.saveMedication;
export const deleteMedication = storageDriver.deleteMedication;
export const getLogsForDate = storageDriver.getLogsForDate;
export const getLogsForDateRange = storageDriver.getLogsForDateRange;
export const toggleDoseLog = storageDriver.toggleDoseLog;
export const setDoseLogStatus = storageDriver.setDoseLogStatus;
export const getAISettings = storageDriver.getAISettings;
export const saveAISettings = storageDriver.saveAISettings;
export const getAlertRules = storageDriver.getAlertRules;
export const saveAlertRules = storageDriver.saveAlertRules;
export const getRecheckPlans = storageDriver.getRecheckPlans;
export const saveRecheckPlans = storageDriver.saveRecheckPlans;
export const getCustomIndicators = storageDriver.getCustomIndicators;
export const saveCustomIndicators = storageDriver.saveCustomIndicators;
export const getBiometricLockEnabled = storageDriver.getBiometricLockEnabled;
export const setBiometricLockEnabled = storageDriver.setBiometricLockEnabled;
export const listEvents = storageDriver.listEvents;
export const saveEvent = storageDriver.saveEvent;
export const deleteEvent = storageDriver.deleteEvent;
export const listHealthLogs = storageDriver.listHealthLogs;
export const saveHealthLog = storageDriver.saveHealthLog;
export const deleteHealthLog = storageDriver.deleteHealthLog;
export const clearAllData = storageDriver.clearAllData;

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
    aiSettings,
    alertRules,
    recheckPlans,
    customIndicators,
  ] = await Promise.all([
    listProfiles(),
    getActiveProfileId(),
    listReports(),
    listMedications(),
    storageDriver.getAllLogs(),
    listEvents(),
    listHealthLogs(),
    getAISettings(),
    getAlertRules(),
    getRecheckPlans(),
    getCustomIndicators(),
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
    // Do not leak API Key in exported backups
    aiSettings: { ...aiSettings, apiKey: '' },
    alertRules,
    recheckPlans: recheckPlans.map((p) => ({ ...p, notificationId: null })),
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
}> {
  const payload = JSON.parse(rawJson) as BackupPayload;
  if (!Array.isArray(payload.reports) || !Array.isArray(payload.medications)) {
    throw new Error('备份文件格式无效');
  }
  await storageDriver.replaceAllFromBackup(payload);
  return {
    reportsCount: payload.reports.length,
    medicationsCount: payload.medications.length,
    eventsCount: Array.isArray(payload.events) ? payload.events.length : 0,
    healthLogsCount: Array.isArray(payload.healthLogs) ? payload.healthLogs.length : 0,
  };
}
