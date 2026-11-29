export type IndicatorCategory = 'wbc' | 'rbc' | 'plt' | 'inflammation';

export type AbnormalFlag = 'normal' | 'high' | 'low';

export type ReportSourceType = 'pdf' | 'image' | 'text' | 'manual' | 'sample';

export interface IndicatorDefinition {
  code: string;
  nameCn: string;
  nameEn: string;
  aliases: string[];
  unit: string;
  refLow: number;
  refHigh: number;
  category: IndicatorCategory;
  precision: number;
  description: string;
}

export interface ReportValueInput {
  indicatorCode: string;
  indicatorName: string;
  value: number;
  unit: string;
  refLow: number | null;
  refHigh: number | null;
  flag: AbnormalFlag;
}

export interface ReportValue extends ReportValueInput {
  id: string;
  reportId: string;
}

export interface ReportRecord {
  id: string;
  reportDate: string; // YYYY-MM-DD
  hospitalName: string;
  patientNote: string;
  sourceType: ReportSourceType;
  sourceFileName: string | null;
  createdAt: string;
}

export interface ReportWithValues extends ReportRecord {
  values: ReportValue[];
}

export interface TrendPoint {
  reportId: string;
  reportDate: string;
  hospitalName: string;
  value: number;
  unit: string;
  refLow: number | null;
  refHigh: number | null;
  flag: AbnormalFlag;
}

export interface MedicationPlan {
  id: string;
  name: string;
  dosage: string;
  frequencyLabel: string;
  timesOfDay: string[]; // e.g. ["08:00", "20:00"]
  reminderEnabled: boolean;
  notificationIds: string[];
  startDate: string; // YYYY-MM-DD
  endDate: string | null;
  note: string;
  active: boolean;
  createdAt: string;
}

export interface MedicationLog {
  id: string;
  planId: string;
  dateStr: string; // YYYY-MM-DD
  scheduledTime: string; // HH:mm
  takenAt: string;
  status: 'taken' | 'skipped';
}

export interface AISettings {
  providerName: string;
  apiBaseUrl: string;
  apiKey: string;
  modelName: string;
}

export interface HealthEvent {
  id: string;
  title: string;
  eventDate: string; // YYYY-MM-DD
  note: string;
  createdAt: string;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  medicationLogs: MedicationLog[];
  events?: HealthEvent[];
  aiSettings?: AISettings;
}
