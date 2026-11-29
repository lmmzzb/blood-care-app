import { storageDriver } from '@/db/storageDriver';
import type { BackupPayload, ReportWithValues, TrendPoint } from '@/types/domain';

export {
  DEFAULT_AI_SETTINGS,
  computeEventDayStats,
  createId,
  findNearestEventForDate,
  formatDateStr,
  parseValidDateUtc,
} from '@/db/shared';
export type { EventRelationSummary } from '@/db/shared';

export const initDatabase = storageDriver.initDatabase;
export const seedDemoData = storageDriver.seedDemoData;
export const listReports = storageDriver.listReports;
export const saveReportWithValues = storageDriver.saveReportWithValues;
export const deleteReport = storageDriver.deleteReport;
export const listMedications = storageDriver.listMedications;
export const saveMedication = storageDriver.saveMedication;
export const deleteMedication = storageDriver.deleteMedication;
export const getLogsForDate = storageDriver.getLogsForDate;
export const toggleDoseLog = storageDriver.toggleDoseLog;
export const getAISettings = storageDriver.getAISettings;
export const saveAISettings = storageDriver.saveAISettings;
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
  const [reports, medications, medicationLogs, events, aiSettings] = await Promise.all([
    listReports(),
    listMedications(),
    storageDriver.getAllLogs(),
    listEvents(),
    getAISettings(),
  ]);

  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    reports,
    medications,
    medicationLogs,
    events,
    // Do not leak API Key in exported backups
    aiSettings: { ...aiSettings, apiKey: '' },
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
