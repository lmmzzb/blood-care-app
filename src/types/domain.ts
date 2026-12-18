export type IndicatorCategory =
  | 'wbc'
  | 'rbc'
  | 'plt'
  | 'inflammation'
  | 'biochem'
  | 'electrolyte'
  | 'drug_level'
  | 'infection'
  | 'bone_marrow'
  | 'mrd'
  | 'gene'
  | 'chimerism'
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

export type ReportType =
  | 'blood_routine'
  | 'biochemistry'
  | 'drug_level'
  | 'infection'
  | 'bone_marrow'
  | 'mrd'
  | 'gene'
  | 'chimerism'
  | 'coagulation'
  | 'other';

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
  pinned?: boolean;
  treatmentStage?: string;
  attachments?: string[];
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

export type MedicationScheduleType = 'daily' | 'interval_days' | 'weekdays' | 'cycle_days';
export type MedicationDoseStatus = 'taken' | 'skipped' | 'none';
export type MedicationMealTag =
  | 'none'
  | 'fasting'
  | 'before_meal'
  | 'with_meal'
  | 'after_meal'
  | 'bedtime'
  | 'strict_q12h';

export interface MedicationDoseChange {
  id: string;
  dateStr: string; // YYYY-MM-DD
  previousSummary: string;
  nextSummary: string;
  reason: string;
}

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
  cycleTakeDays?: number; // e.g. 14 days on (for targeted/chemo cycles)
  cycleRestDays?: number; // e.g. 14 days off
  mealTag?: MedicationMealTag;
  holdBeforeBloodDraw?: boolean; // Hold morning dose before blood draw on drug_level recheck day
  doseHistory?: MedicationDoseChange[];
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
  enabled: boolean;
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

export type MedicalInterventionType =
  | 'rbc_transfusion'
  | 'plt_transfusion'
  | 'gcsf'
  | 'tpo'
  | 'bone_marrow_puncture';

export type RashSeverity = 'none' | 'mild' | 'moderate' | 'severe';

export interface DailyHealthLog {
  id: string;
  profileId?: string;
  dateStr: string; // YYYY-MM-DD
  temperature: number | null; // °C
  weightKg: number | null; // kg
  diarrheaCount: number | null; // times/day
  rashSeverity?: RashSeverity;
  mucosaPain?: boolean;
  bleedingSign?: boolean;
  nauseaVomiting?: boolean;
  interventions: MedicalInterventionType[];
  interventionNote: string;
  note: string;
  createdAt: string;
}

export type IoDirection = 'intake' | 'output';

export type IoCategory =
  | 'liquid_drink'
  | 'liquid_iv'
  | 'solid_food'
  | 'urine'
  | 'stool';

export type IoUnit = 'ml' | 'g';

export type UrineAppearance = 'clear' | 'pale_yellow' | 'dark_yellow' | 'reddish';

export type StoolConsistency = 'formed' | 'soft' | 'mushy' | 'watery' | 'bloody';

export type IoRetentionDays = 7 | 14 | 30;

export interface FluidIoLog {
  id: string;
  profileId?: string;
  direction: IoDirection;
  category: IoCategory;
  amount: number;
  unit: IoUnit;
  itemLabel: string;
  urineAppearance?: UrineAppearance;
  stoolConsistency?: StoolConsistency;
  recordedDate: string; // YYYY-MM-DD (natural calendar day)
  recordedTime: string; // HH:mm
  note: string;
  createdAt: string;
}

export interface DailyIoSummary {
  dateStr: string;
  liquidDrinkMl: number;
  liquidIvMl: number;
  totalLiquidIntakeMl: number;
  urineMl: number;
  urineCount: number;
  liquidStoolMl: number;
  totalLiquidOutputMl: number;
  liquidBalanceMl: number;
  solidFoodG: number;
  solidFoodCount: number;
  stoolWeightG: number;
  stoolMl: number;
  stoolCount: number;
  hasReddishUrine: boolean;
  hasWateryOrBloodyStool: boolean;
  entryCount: number;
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
  | 'mrd'
  | 'gene'
  | 'chimerism'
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

export interface TreatmentCourseDrug {
  id: string;
  name: string;
  days: number;
  startDayOffset: number; // 1-based day index within the course (e.g. 1 = D1)
  dosageNote?: string;
}

export interface TreatmentCourse {
  id: string;
  profileId?: string;
  courseIndexLabel: string;
  regimenName: string;
  startDate: string; // YYYY-MM-DD (D1)
  endDate: string | null; // YYYY-MM-DD (nullable: derives from max drug span when omitted)
  drugs: TreatmentCourseDrug[];
  hospitalName?: string;
  note: string;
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
  healthLogs?: DailyHealthLog[];
  fluidIoLogs?: FluidIoLog[];
  ioRetentionDays?: IoRetentionDays;
  aiSettings?: AISettings;
  alertRules?: IndicatorAlertRule[];
  recheckPlans?: RecheckPlan[];
  recheckReminder?: RecheckReminderConfig;
  treatmentCourses?: TreatmentCourse[];
}
