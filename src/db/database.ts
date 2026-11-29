import { storageDriver } from '@/db/storageDriver';
import type { BackupPayload, ReportWithValues, TrendPoint } from '@/types/domain';

export {
  DEFAULT_AI_SETTINGS,
  DEFAULT_INDICATOR_ALERT_RULES,
  DEFAULT_RECHECK_REMINDER_CONFIG,
  RECHECK_CATEGORY_LABELS,
  RECHECK_PRESET_TEMPLATES,
  WEEKDAY_SHORT_LABELS,
  addDaysToDateStr,
  completeRecheckPlanCycle,
  computeEventDayStats,
  computeMedicationStockForecast,
  computeRecheckTriggerDateStr,
  createId,
  findNearestEventForDate,
  formatDateStr,
  formatMedicationDosageSummary,
  formatMedicationScheduleSummary,
  formatSlotDosageText,
  getDailyTotalDose,
  getDoseAmountForTime,
  isMedicationScheduledOnDate,
  parseValidDateUtc,
  roundStockQty,
} from '@/db/shared';
export type { EventRelationSummary, MedicationStockForecast } from '@/db/shared';

export const initDatabase = storageDriver.initDatabase;
export const seedDemoData = storageDriver.seedDemoData;
export const listReports = storageDriver.listReports;
export const saveReportWithValues = storageDriver.saveReportWithValues;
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
export const listEvents = storageDriver.listEvents;
export const saveEvent = storageDriver.saveEvent;
export const deleteEvent = storageDriver.deleteEvent;
export const clearAllData = storageDriver.clearAllData;

export async function getReportById(id: string): Promise<ReportWithValues | null> {
  const all = await listReports();
  return all.find((r) => r.id === id) ?? null;
}

export async function getIndicatorTrend(indicatorCode: string): Promise<TrendPoint[]> {
  const reports = await listReports();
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
  const [reports, medications, medicationLogs, events, aiSettings, alertRules, recheckPlans] =
    await Promise.all([
      listReports(),
      listMedications(),
      storageDriver.getAllLogs(),
      listEvents(),
      getAISettings(),
      getAlertRules(),
      getRecheckPlans(),
    ]);

  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    reports,
    medications: medications.map((m) => ({
      ...m,
      notificationIds: [],
      stockNotificationId: null,
    })),
    medicationLogs,
    events,
    // Do not leak API Key in exported backups
    aiSettings: { ...aiSettings, apiKey: '' },
    alertRules,
    recheckPlans: recheckPlans.map((p) => ({ ...p, notificationId: null })),
  };
  return JSON.stringify(payload, null, 2);
}

export async function importAllDataJson(
  rawJson: string
): Promise<{ reportsCount: number; medicationsCount: number; eventsCount: number }> {
  const payload = JSON.parse(rawJson) as BackupPayload;
  if (!Array.isArray(payload.reports) || !Array.isArray(payload.medications)) {
    throw new Error('备份文件格式无效');
  }
  await storageDriver.replaceAllFromBackup(payload);
  return {
    reportsCount: payload.reports.length,
    medicationsCount: payload.medications.length,
    eventsCount: Array.isArray(payload.events) ? payload.events.length : 0,
  };
}
