export type IndicatorCategory =
  | 'wbc'
  | 'rbc'
  | 'plt'
  | 'inflammation'
  | 'biochem'
  | 'coagulation'
  | 'custom';

export interface MemberProfile {
  id: string;
  name: string;
  relation: string;
  avatarColor: string;
  createdAt: string;
}

export interface CustomIndicatorDef {
  code: string;
  nameCn: string;
  unit: string;
  refLow: number | null;
  refHigh: number | null;
  category?: IndicatorCategory;
  createdAt: string;
}

export type AbnormalFlag = 'normal' | 'high' | 'low';

export type ReportSourceType = 'pdf' | 'image' | 'text' | 'manual' | 'sample';

export type ReportType = 'blood_routine' | 'biochemistry' | 'coagulation' | 'other';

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
  profileId?: string;
  reportType?: ReportType;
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

export type MedicationScheduleType = 'daily' | 'interval_days' | 'weekdays';
export type MedicationDoseStatus = 'taken' | 'skipped' | 'none';

export interface MedicationPlan {
  id: string;
  profileId?: string;
  name: string;
  dosage: string;
  frequencyLabel: string;
  timesOfDay: string[]; // e.g. ["08:00", "22:00"]
  dosePerTime?: Record<string, number>; // e.g. { "08:00": 2, "22:00": 4 }
  scheduleType?: MedicationScheduleType; // defaults to 'daily'
  intervalDays?: number; // e.g. 2 means every 2 days starting from startDate
  weekdays?: number[]; // 0 (Sun) .. 6 (Sat), e.g. [1, 3, 5]
  reminderEnabled: boolean;
  notificationIds: string[];
  startDate: string; // YYYY-MM-DD
  endDate: string | null;
  note: string;
  active: boolean;
  createdAt: string;
  stockTrackingEnabled?: boolean;
  stockQuantity?: number | null;
  stockUnit?: string;
  doseAmountPerIntake?: number | null;
  stockLowThresholdDays?: number;
  stockUpdatedAt?: string | null; // YYYY-MM-DD baseline date for auto-deduction
  stockNotificationId?: string | null;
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
  profileId?: string;
  title: string;
  eventDate: string; // YYYY-MM-DD
  note: string;
  icon?: string;
  color?: string;
  pinned?: boolean;
  createdAt: string;
}

export interface IndicatorAlertRule {
  code: string;
  minCritical: number | null;
  maxCritical: number | null;
  enabled: boolean;
}

export interface RecheckReminderConfig {
  enabled: boolean;
  intervalDays: number;
  nextDateStr: string | null; // YYYY-MM-DD
  remindTime: string; // HH:mm
  notificationId: string | null;
}

export type RecheckCategory =
  | 'blood_routine'
  | 'biochemistry'
  | 'drug_level'
  | 'infection'
  | 'bone_marrow'
  | 'visit'
  | 'other';

export type RecheckMode = 'recurring' | 'once';

export interface RecheckPlan {
  id: string;
  profileId?: string;
  title: string;
  category: RecheckCategory;
  mode: RecheckMode;
  intervalDays: number | null;
  nextDateStr: string | null; // YYYY-MM-DD
  remindTime: string; // HH:mm
  advanceDays: number; // 0 = on the day, 1 = 1 day before, etc.
  note: string;
  lastCompletedDateStr: string | null;
  enabled: boolean;
  notificationId: string | null;
  createdAt: string;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  profiles?: MemberProfile[];
  activeProfileId?: string;
  customIndicators?: CustomIndicatorDef[];
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  medicationLogs: MedicationLog[];
  events?: HealthEvent[];
  aiSettings?: AISettings;
  alertRules?: IndicatorAlertRule[];
  recheckPlans?: RecheckPlan[];
  recheckReminder?: RecheckReminderConfig;
}
