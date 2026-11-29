import { computeFlag } from '@/constants/cbcIndicators';
import type {
  AISettings,
  BackupPayload,
  HealthEvent,
  MedicationLog,
  MedicationPlan,
  ReportRecord,
  ReportValue,
  ReportValueInput,
  ReportWithValues,
} from '@/types/domain';

export const DEFAULT_AI_SETTINGS: AISettings = {
  providerName: 'OpenAI 兼容接口',
  apiBaseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  modelName: 'gpt-4o-mini',
};

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function formatDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseValidDateUtc(dateStr: string): number | null {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utc;
}

export function computeEventDayStats(
  eventDate: string,
  baseDateStr: string = formatDateStr()
): { days: number; isFuture: boolean; isToday: boolean; summaryText: string; approxText: string | null } | null {
  const eventUtc = parseValidDateUtc(eventDate);
  const baseUtc = parseValidDateUtc(baseDateStr);
  if (eventUtc === null || baseUtc === null) return null;

  const diffDays = Math.round((baseUtc - eventUtc) / 86400000);
  const absDays = Math.abs(diffDays);
  const isToday = diffDays === 0;
  const isFuture = diffDays < 0;

  let approxText: string | null = null;
  if (absDays >= 365) {
    const years = Math.floor(absDays / 365);
    const months = Math.floor((absDays % 365) / 30);
    approxText = months > 0 ? `约 ${years} 年 ${months} 个月` : `约 ${years} 年`;
  } else if (absDays >= 60) {
    const months = Math.floor(absDays / 30);
    approxText = `约 ${months} 个月`;
  }

  const summaryText = isToday
    ? '就是今天'
    : isFuture
      ? `还有 ${absDays} 天`
      : `已过去 ${absDays} 天`;

  return { days: absDays, isFuture, isToday, summaryText, approxText };
}

export interface EventRelationSummary {
  event: HealthEvent;
  days: number;
  isFuture: boolean;
  isToday: boolean;
  label: string;
}

/**
 * Pick the most relevant HealthEvent for a given report date:
 * prefers the closest event on or before `targetDateStr`; if none exist prior, falls back to the closest future event.
 */
export function findNearestEventForDate(
  targetDateStr: string,
  events: HealthEvent[]
): EventRelationSummary | null {
  const targetUtc = parseValidDateUtc(targetDateStr);
  if (targetUtc === null || events.length === 0) return null;

  let bestPrior: { ev: HealthEvent; diff: number } | null = null;
  let bestFuture: { ev: HealthEvent; diff: number } | null = null;

  for (const ev of events) {
    const evUtc = parseValidDateUtc(ev.eventDate);
    if (evUtc === null) continue;
    const diff = Math.round((targetUtc - evUtc) / 86400000);
    if (diff >= 0) {
      if (!bestPrior || diff < bestPrior.diff) {
        bestPrior = { ev, diff };
      }
    } else {
      const absDiff = Math.abs(diff);
      if (!bestFuture || absDiff < bestFuture.diff) {
        bestFuture = { ev, diff: absDiff };
      }
    }
  }

  const chosen = bestPrior
    ? { ev: bestPrior.ev, days: bestPrior.diff, isFuture: false }
    : bestFuture
      ? { ev: bestFuture.ev, days: bestFuture.diff, isFuture: true }
      : null;
  if (!chosen) return null;

  const isToday = chosen.days === 0;
  const label = isToday
    ? `「${chosen.ev.title}」当天`
    : chosen.isFuture
      ? `距「${chosen.ev.title}」还有 ${chosen.days} 天`
      : `距「${chosen.ev.title}」第 ${chosen.days} 天`;

  return {
    event: chosen.ev,
    days: chosen.days,
    isFuture: chosen.isFuture,
    isToday,
    label,
  };
}

export function normalizeReportForSave(
  input: Omit<ReportRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  values: ReportValueInput[]
): ReportWithValues {
  const reportId = input.id ?? createId('rep');
  const createdAt = input.createdAt ?? new Date().toISOString();

  const normalizedValues: ReportValue[] = values.map((v, idx) => ({
    id: `${reportId}_v_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    reportId,
    indicatorCode: v.indicatorCode,
    indicatorName: v.indicatorName,
    value: v.value,
    unit: v.unit,
    refLow: v.refLow,
    refHigh: v.refHigh,
    flag: computeFlag(v.value, v.refLow, v.refHigh),
  }));

  return {
    id: reportId,
    reportDate: input.reportDate,
    hospitalName: input.hospitalName.trim() || '未填写医院',
    patientNote: input.patientNote.trim(),
    sourceType: input.sourceType,
    sourceFileName: input.sourceFileName,
    createdAt,
    values: normalizedValues,
  };
}

export function buildSeedData(): {
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  logs: MedicationLog[];
} {
  const today = new Date();
  const dateOffset = (daysAgo: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - daysAgo);
    return formatDateStr(d);
  };

  const makeValues = (
    reportId: string,
    items: Array<{
      code: string;
      name: string;
      value: number;
      unit: string;
      refLow: number;
      refHigh: number;
    }>
  ): ReportValue[] =>
    items.map((item, idx) => ({
      id: `${reportId}_v${idx}`,
      reportId,
      indicatorCode: item.code,
      indicatorName: item.name,
      value: item.value,
      unit: item.unit,
      refLow: item.refLow,
      refHigh: item.refHigh,
      flag: computeFlag(item.value, item.refLow, item.refHigh),
    }));

  const reports: ReportWithValues[] = [
    {
      id: 'rep_demo_3',
      reportDate: dateOffset(3),
      hospitalName: '协和医院门诊检验科（示例）',
      patientNote: '复查血常规，精神状态好转',
      sourceType: 'sample',
      sourceFileName: '血常规复查_示例.pdf',
      createdAt: new Date().toISOString(),
      values: makeValues('rep_demo_3', [
        { code: 'WBC', name: '白细胞计数', value: 7.42, unit: '10^9/L', refLow: 3.5, refHigh: 9.5 },
        { code: 'NEUT_PCT', name: '中性粒细胞百分比', value: 62.4, unit: '%', refLow: 40, refHigh: 75 },
        { code: 'LYMPH_PCT', name: '淋巴细胞百分比', value: 28.1, unit: '%', refLow: 20, refHigh: 50 },
        { code: 'NEUT_ABS', name: '中性粒细胞绝对值', value: 4.63, unit: '10^9/L', refLow: 1.8, refHigh: 6.3 },
        { code: 'RBC', name: '红细胞计数', value: 4.32, unit: '10^12/L', refLow: 3.8, refHigh: 5.8 },
        { code: 'HGB', name: '血红蛋白', value: 121, unit: 'g/L', refLow: 115, refHigh: 175 },
        { code: 'PLT', name: '血小板计数', value: 218, unit: '10^9/L', refLow: 125, refHigh: 350 },
        { code: 'CRP', name: 'C反应蛋白', value: 4.2, unit: 'mg/L', refLow: 0, refHigh: 10 },
      ]),
    },
    {
      id: 'rep_demo_2',
      reportDate: dateOffset(18),
      hospitalName: '市人民医院检验中心（示例）',
      patientNote: '用药两周后复查',
      sourceType: 'sample',
      sourceFileName: '血常规_第2次.pdf',
      createdAt: new Date(Date.now() - 86400000 * 18).toISOString(),
      values: makeValues('rep_demo_2', [
        { code: 'WBC', name: '白细胞计数', value: 10.15, unit: '10^9/L', refLow: 3.5, refHigh: 9.5 },
        { code: 'NEUT_PCT', name: '中性粒细胞百分比', value: 76.8, unit: '%', refLow: 40, refHigh: 75 },
        { code: 'LYMPH_PCT', name: '淋巴细胞百分比', value: 17.5, unit: '%', refLow: 20, refHigh: 50 },
        { code: 'NEUT_ABS', name: '中性粒细胞绝对值', value: 7.8, unit: '10^9/L', refLow: 1.8, refHigh: 6.3 },
        { code: 'RBC', name: '红细胞计数', value: 4.05, unit: '10^12/L', refLow: 3.8, refHigh: 5.8 },
        { code: 'HGB', name: '血红蛋白', value: 112, unit: 'g/L', refLow: 115, refHigh: 175 },
        { code: 'PLT', name: '血小板计数', value: 164, unit: '10^9/L', refLow: 125, refHigh: 350 },
        { code: 'CRP', name: 'C反应蛋白', value: 14.8, unit: 'mg/L', refLow: 0, refHigh: 10 },
      ]),
    },
    {
      id: 'rep_demo_1',
      reportDate: dateOffset(42),
      hospitalName: '市人民医院急诊检验（示例）',
      patientNote: '发热初诊血常规',
      sourceType: 'sample',
      sourceFileName: '初诊血常规.pdf',
      createdAt: new Date(Date.now() - 86400000 * 42).toISOString(),
      values: makeValues('rep_demo_1', [
        { code: 'WBC', name: '白细胞计数', value: 12.6, unit: '10^9/L', refLow: 3.5, refHigh: 9.5 },
        { code: 'NEUT_PCT', name: '中性粒细胞百分比', value: 81.2, unit: '%', refLow: 40, refHigh: 75 },
        { code: 'LYMPH_PCT', name: '淋巴细胞百分比', value: 13.4, unit: '%', refLow: 20, refHigh: 50 },
        { code: 'NEUT_ABS', name: '中性粒细胞绝对值', value: 10.23, unit: '10^9/L', refLow: 1.8, refHigh: 6.3 },
        { code: 'RBC', name: '红细胞计数', value: 3.92, unit: '10^12/L', refLow: 3.8, refHigh: 5.8 },
        { code: 'HGB', name: '血红蛋白', value: 108, unit: 'g/L', refLow: 115, refHigh: 175 },
        { code: 'PLT', name: '血小板计数', value: 118, unit: '10^9/L', refLow: 125, refHigh: 350 },
        { code: 'CRP', name: 'C反应蛋白', value: 26.5, unit: 'mg/L', refLow: 0, refHigh: 10 },
      ]),
    },
  ];

  const medications: MedicationPlan[] = [
    {
      id: 'med_demo_1',
      name: '琥珀酸亚铁片（示例）',
      dosage: '1片 (0.1g)',
      frequencyLabel: '每日两次 · 饭后服用',
      timesOfDay: ['08:30', '20:00'],
      reminderEnabled: false,
      notificationIds: [],
      startDate: dateOffset(18),
      endDate: null,
      note: '避免与浓茶、牛奶同服，可配合维生素C促进吸收',
      active: true,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'med_demo_2',
      name: '维生素C片（示例）',
      dosage: '1片 (100mg)',
      frequencyLabel: '每日一次 · 随早餐',
      timesOfDay: ['08:30'],
      reminderEnabled: false,
      notificationIds: [],
      startDate: dateOffset(18),
      endDate: null,
      note: '辅助铁剂吸收',
      active: true,
      createdAt: new Date().toISOString(),
    },
  ];

  return { reports, medications, logs: [] };
}

export interface StorageDriver {
  initDatabase(): Promise<void>;
  seedDemoData(): Promise<void>;
  listReports(): Promise<ReportWithValues[]>;
  saveReportWithValues(
    input: Omit<ReportRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    values: ReportValueInput[]
  ): Promise<ReportWithValues>;
  deleteReport(id: string): Promise<void>;
  listMedications(): Promise<MedicationPlan[]>;
  saveMedication(
    input: Omit<MedicationPlan, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<MedicationPlan>;
  deleteMedication(id: string): Promise<void>;
  getLogsForDate(dateStr: string): Promise<MedicationLog[]>;
  getAllLogs(): Promise<MedicationLog[]>;
  toggleDoseLog(planId: string, dateStr: string, scheduledTime: string): Promise<boolean>;
  getAISettings(): Promise<AISettings>;
  saveAISettings(settings: AISettings): Promise<void>;
  listEvents(): Promise<HealthEvent[]>;
  saveEvent(
    input: Omit<HealthEvent, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<HealthEvent>;
  deleteEvent(id: string): Promise<void>;
  replaceAllFromBackup(payload: BackupPayload): Promise<void>;
  clearAllData(): Promise<void>;
}
