import {
  computeFlag,
  getIndicatorDef,
  inferReportTypeFromValues,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import type {
  AISettings,
  BackupPayload,
  CustomIndicatorDef,
  DailyHealthLog,
  DailyIoSummary,
  FluidIoLog,
  HealthEvent,
  IndicatorAlertRule,
  IndicatorCategory,
  IoCategory,
  IoDirection,
  IoRetentionDays,
  IoUnit,
  MedicalInterventionType,
  MedicationDoseChange,
  MedicationDoseStatus,
  MedicationLog,
  MedicationMealTag,
  MedicationPlan,
  MemberProfile,
  RashSeverity,
  RecheckCategory,
  RecheckPlan,
  RecheckReminderConfig,
  ReportRecord,
  ReportType,
  ReportValue,
  ReportValueInput,
  ReportWithValues,
  StoolConsistency,
  TreatmentCourse,
  TreatmentCourseDrug,
  UrineAppearance,
} from '@/types/domain';

export const ALERT_RULE_PRESETS_BY_TYPE: Record<
  Exclude<ReportType, 'other'>,
  IndicatorAlertRule[]
> = {
  blood_routine: [
    { code: 'WBC', minCritical: 1.0, maxCritical: 30.0, enabled: true },
    { code: 'NEUT_ABS', minCritical: 0.5, maxCritical: null, enabled: true },
    { code: 'HGB', minCritical: 60, maxCritical: null, enabled: true },
    { code: 'PLT', minCritical: 20, maxCritical: 600, enabled: true },
    { code: 'CRP', minCritical: null, maxCritical: 50, enabled: true },
  ],
  biochemistry: [
    { code: 'ALT', minCritical: null, maxCritical: 120, enabled: true },
    { code: 'TBIL', minCritical: null, maxCritical: 34.2, enabled: true },
    { code: 'DBIL', minCritical: null, maxCritical: 17.1, enabled: true },
    { code: 'ALB', minCritical: 28, maxCritical: null, enabled: true },
    { code: 'CREA', minCritical: null, maxCritical: 133, enabled: true },
    { code: 'K', minCritical: 3.0, maxCritical: 5.5, enabled: true },
    { code: 'MG', minCritical: 0.6, maxCritical: null, enabled: true },
  ],
  drug_level: [
    { code: 'CSA_C0', minCritical: 80, maxCritical: 350, enabled: true },
    { code: 'FK506_C0', minCritical: 4.0, maxCritical: 18.0, enabled: true },
    { code: 'VORI_C0', minCritical: 1.0, maxCritical: 5.5, enabled: true },
  ],
  infection: [
    { code: 'PROCAL', minCritical: null, maxCritical: 0.5, enabled: true },
    { code: 'CMV_DNA', minCritical: null, maxCritical: 500, enabled: true },
    { code: 'EBV_DNA', minCritical: null, maxCritical: 500, enabled: true },
  ],
  bone_marrow: [
    { code: 'BM_BLAST_PCT', minCritical: null, maxCritical: 5.0, enabled: true },
    { code: 'PB_BLAST_PCT', minCritical: null, maxCritical: 0.5, enabled: true },
    { code: 'BM_MEG_COUNT', minCritical: 3, maxCritical: null, enabled: true },
  ],
  mrd: [
    { code: 'MRD_FLOW', minCritical: null, maxCritical: 0.01, enabled: true },
    { code: 'PB_MRD_FLOW', minCritical: null, maxCritical: 0.01, enabled: true },
  ],
  gene: [
    { code: 'WT1_PCT', minCritical: null, maxCritical: 0.6, enabled: true },
    { code: 'FLT3_ITD', minCritical: null, maxCritical: 0.01, enabled: true },
    { code: 'BCR_ABL_PCT', minCritical: null, maxCritical: 0.1, enabled: true },
  ],
  chimerism: [
    { code: 'CHIMERISM_TOTAL', minCritical: 95.0, maxCritical: null, enabled: true },
    { code: 'CHIMERISM_T', minCritical: 95.0, maxCritical: null, enabled: true },
  ],
  coagulation: [
    { code: 'PT', minCritical: null, maxCritical: 18, enabled: true },
    { code: 'INR', minCritical: null, maxCritical: 2.5, enabled: true },
    { code: 'APTT', minCritical: null, maxCritical: 50, enabled: true },
    { code: 'FIB', minCritical: 1.2, maxCritical: null, enabled: true },
    { code: 'D_DIMER', minCritical: null, maxCritical: 2.0, enabled: true },
  ],
};

export const DEFAULT_PROFILE_ID = 'profile_self';

export const PROFILE_AVATAR_COLORS = [
  '#0F766E',
  '#0284C7',
  '#7C3AED',
  '#D97706',
  '#DB2777',
  '#059669',
];

export function buildDefaultSelfProfile(): MemberProfile {
  return {
    id: DEFAULT_PROFILE_ID,
    name: '本人',
    relation: '自己',
    avatarColor: PROFILE_AVATAR_COLORS[0],
    createdAt: '2025-01-01T00:00:00.000Z',
  };
}

export function normalizeProfileId(profileId?: string | null): string {
  const clean = typeof profileId === 'string' ? profileId.trim() : '';
  return clean || DEFAULT_PROFILE_ID;
}

export function normalizeProfiles(raw: unknown): MemberProfile[] {
  const selfProfile = buildDefaultSelfProfile();
  if (!Array.isArray(raw) || raw.length === 0) {
    return [selfProfile];
  }
  const seen = new Set<string>();
  const result: MemberProfile[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<MemberProfile>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      name,
      relation: typeof obj.relation === 'string' ? obj.relation.trim() : '',
      avatarColor:
        typeof obj.avatarColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(obj.avatarColor.trim())
          ? obj.avatarColor.trim()
          : PROFILE_AVATAR_COLORS[result.length % PROFILE_AVATAR_COLORS.length],
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : new Date().toISOString(),
    });
  }
  if (!seen.has(DEFAULT_PROFILE_ID)) {
    result.unshift(selfProfile);
  }
  return result;
}

const VALID_CUSTOM_CATEGORIES = new Set<IndicatorCategory>([
  'wbc',
  'rbc',
  'plt',
  'inflammation',
  'biochem',
  'electrolyte',
  'drug_level',
  'infection',
  'bone_marrow',
  'mrd',
  'gene',
  'chimerism',
  'coagulation',
  'custom',
]);

export function normalizeCustomIndicators(raw: unknown): CustomIndicatorDef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: CustomIndicatorDef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CustomIndicatorDef>;
    const code = typeof obj.code === 'string' ? obj.code.trim().toUpperCase() : '';
    const nameCn = typeof obj.nameCn === 'string' ? obj.nameCn.trim() : '';
    if (!code || !nameCn || seen.has(code)) continue;
    seen.add(code);
    result.push({
      code,
      nameCn,
      unit: typeof obj.unit === 'string' ? obj.unit.trim() : '',
      refLow:
        typeof obj.refLow === 'number' && Number.isFinite(obj.refLow) ? obj.refLow : null,
      refHigh:
        typeof obj.refHigh === 'number' && Number.isFinite(obj.refHigh) ? obj.refHigh : null,
      category:
        obj.category && VALID_CUSTOM_CATEGORIES.has(obj.category) ? obj.category : 'custom',
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : new Date().toISOString(),
    });
  }
  return result;
}

export function filterByProfile<T extends { profileId?: string }>(
  items: T[],
  profileId?: string
): T[] {
  if (!profileId) return items;
  const target = normalizeProfileId(profileId);
  return items.filter((item) => normalizeProfileId(item.profileId) === target);
}

export const DEFAULT_AI_SETTINGS: AISettings = {
  enabled: false,
  providerName: 'OpenAI 兼容接口',
  apiBaseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  modelName: 'gpt-4o-mini',
};

export function normalizeAISettings(raw: unknown): AISettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AI_SETTINGS };
  }
  const obj = raw as Partial<AISettings>;
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey : DEFAULT_AI_SETTINGS.apiKey;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : Boolean(apiKey.trim()),
    providerName:
      typeof obj.providerName === 'string' && obj.providerName
        ? obj.providerName
        : DEFAULT_AI_SETTINGS.providerName,
    apiBaseUrl:
      typeof obj.apiBaseUrl === 'string' && obj.apiBaseUrl
        ? obj.apiBaseUrl
        : DEFAULT_AI_SETTINGS.apiBaseUrl,
    apiKey,
    modelName:
      typeof obj.modelName === 'string' && obj.modelName
        ? obj.modelName
        : DEFAULT_AI_SETTINGS.modelName,
  };
}

export const DEFAULT_INDICATOR_ALERT_RULES: IndicatorAlertRule[] = [
  { code: 'WBC', minCritical: 1.0, maxCritical: 30.0, enabled: true },
  { code: 'NEUT_ABS', minCritical: 0.5, maxCritical: null, enabled: true },
  { code: 'HGB', minCritical: 60, maxCritical: null, enabled: true },
  { code: 'PLT', minCritical: 20, maxCritical: 600, enabled: true },
  { code: 'CRP', minCritical: null, maxCritical: 50, enabled: false },
];

export const DEFAULT_RECHECK_REMINDER_CONFIG: RecheckReminderConfig = {
  enabled: false,
  intervalDays: 14,
  nextDateStr: null,
  remindTime: '08:30',
  notificationId: null,
};

export function normalizeAlertRules(raw: unknown): IndicatorAlertRule[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_INDICATOR_ALERT_RULES.map((r) => ({ ...r }));
  }
  const seen = new Set<string>();
  const result: IndicatorAlertRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<IndicatorAlertRule>;
    const code = typeof obj.code === 'string' ? obj.code.trim().toUpperCase() : '';
    if (!code || seen.has(code)) continue;
    seen.add(code);
    result.push({
      code,
      minCritical:
        typeof obj.minCritical === 'number' && Number.isFinite(obj.minCritical)
          ? obj.minCritical
          : null,
      maxCritical:
        typeof obj.maxCritical === 'number' && Number.isFinite(obj.maxCritical)
          ? obj.maxCritical
          : null,
      enabled: Boolean(obj.enabled),
    });
  }
  return result;
}

export function normalizeRecheckReminder(raw: unknown): RecheckReminderConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_RECHECK_REMINDER_CONFIG };
  }
  const obj = raw as Partial<RecheckReminderConfig>;
  const intervalDays =
    typeof obj.intervalDays === 'number' && Number.isFinite(obj.intervalDays) && obj.intervalDays >= 1
      ? Math.round(obj.intervalDays)
      : DEFAULT_RECHECK_REMINDER_CONFIG.intervalDays;
  const nextDateStr =
    typeof obj.nextDateStr === 'string' && parseValidDateUtc(obj.nextDateStr) !== null
      ? obj.nextDateStr.trim()
      : null;
  const remindTime =
    typeof obj.remindTime === 'string' && /^\d{2}:\d{2}$/.test(obj.remindTime.trim())
      ? obj.remindTime.trim()
      : DEFAULT_RECHECK_REMINDER_CONFIG.remindTime;
  return {
    enabled: Boolean(obj.enabled),
    intervalDays,
    nextDateStr,
    remindTime,
    notificationId: typeof obj.notificationId === 'string' && obj.notificationId ? obj.notificationId : null,
  };
}

export const RECHECK_CATEGORY_LABELS: Record<RecheckCategory, string> = {
  blood_routine: '血常规',
  biochemistry: '生化/肝肾功',
  drug_level: '血药浓度',
  infection: '病原/病毒',
  bone_marrow: '骨髓/外周血形态',
  mrd: '流式MRD',
  gene: '基因定量',
  chimerism: '嵌合率(STR)',
  visit: '门诊复诊',
  other: '其他检查',
};

export const RECHECK_PRESET_TEMPLATES: Array<{
  title: string;
  category: RecheckCategory;
  mode: 'recurring' | 'once';
  intervalDays: number | null;
  remindTime: string;
  advanceDays: number;
  note: string;
}> = [
  {
    title: '血常规复查',
    category: 'blood_routine',
    mode: 'recurring',
    intervalDays: 14,
    remindTime: '08:30',
    advanceDays: 0,
    note: '重点关注白细胞、中性粒细胞、血红蛋白与血小板',
  },
  {
    title: '肝肾功能/电解质',
    category: 'biochemistry',
    mode: 'recurring',
    intervalDays: 14,
    remindTime: '08:00',
    advanceDays: 1,
    note: '一般需空腹抽血',
  },
  {
    title: '免疫抑制剂血药浓度',
    category: 'drug_level',
    mode: 'recurring',
    intervalDays: 14,
    remindTime: '07:45',
    advanceDays: 1,
    note: '早晨服药前抽血测谷浓度（他克莫司/环孢素）',
  },
  {
    title: 'CMV / EBV 病毒定量',
    category: 'infection',
    mode: 'recurring',
    intervalDays: 14,
    remindTime: '08:30',
    advanceDays: 1,
    note: '伴发热或不适时提前复查',
  },
  {
    title: '骨髓穿刺形态复查',
    category: 'bone_marrow',
    mode: 'recurring',
    intervalDays: 30,
    remindTime: '08:30',
    advanceDays: 3,
    note: '提前确认预约时间，携带近期血常规与凝血结果',
  },
  {
    title: '流式 MRD 残留复查',
    category: 'mrd',
    mode: 'recurring',
    intervalDays: 30,
    remindTime: '08:30',
    advanceDays: 3,
    note: '关注多参数流式微小残留是否维持阴性(<0.01%)',
  },
  {
    title: '基因定量复查(外周血/骨髓)',
    category: 'gene',
    mode: 'recurring',
    intervalDays: 30,
    remindTime: '08:30',
    advanceDays: 1,
    note: '追踪 WT1、FLT3-ITD 等融合或突变基因定量变化',
  },
  {
    title: '供者嵌合率(STR)复查',
    category: 'chimerism',
    mode: 'recurring',
    intervalDays: 30,
    remindTime: '08:30',
    advanceDays: 1,
    note: '监测全血/骨髓及 T 细胞供者嵌合比例',
  },
  {
    title: '血液科门诊复诊',
    category: 'visit',
    mode: 'once',
    intervalDays: null,
    remindTime: '08:30',
    advanceDays: 1,
    note: '带上问诊摘要与在服药物清单',
  },
];

const VALID_RECHECK_CATEGORIES = new Set<RecheckCategory>([
  'blood_routine',
  'biochemistry',
  'drug_level',
  'infection',
  'bone_marrow',
  'mrd',
  'gene',
  'chimerism',
  'visit',
  'other',
]);

export function normalizeRecheckPlans(raw: unknown): RecheckPlan[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: RecheckPlan[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<RecheckPlan>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) continue;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : createId('chk');
    if (seen.has(id)) continue;
    seen.add(id);

    const category: RecheckCategory =
      obj.category && VALID_RECHECK_CATEGORIES.has(obj.category) ? obj.category : 'other';
    const mode = obj.mode === 'once' ? 'once' : 'recurring';
    const intervalDays =
      mode === 'recurring'
        ? typeof obj.intervalDays === 'number' && Number.isFinite(obj.intervalDays) && obj.intervalDays >= 1
          ? Math.round(obj.intervalDays)
          : 14
        : null;
    const nextDateStr =
      typeof obj.nextDateStr === 'string' && parseValidDateUtc(obj.nextDateStr) !== null
        ? obj.nextDateStr.trim()
        : null;
    const remindTime =
      typeof obj.remindTime === 'string' && /^\d{2}:\d{2}$/.test(obj.remindTime.trim())
        ? obj.remindTime.trim()
        : '08:30';
    const advanceDays =
      typeof obj.advanceDays === 'number' && Number.isFinite(obj.advanceDays) && obj.advanceDays >= 0
        ? Math.min(30, Math.round(obj.advanceDays))
        : 0;
    const lastCompletedDateStr =
      typeof obj.lastCompletedDateStr === 'string' && parseValidDateUtc(obj.lastCompletedDateStr) !== null
        ? obj.lastCompletedDateStr.trim()
        : null;

    result.push({
      id,
      profileId: normalizeProfileId(obj.profileId),
      title,
      category,
      mode,
      intervalDays,
      nextDateStr,
      remindTime,
      advanceDays,
      note: typeof obj.note === 'string' ? obj.note.trim() : '',
      lastCompletedDateStr,
      enabled: Boolean(obj.enabled),
      notificationId:
        typeof obj.notificationId === 'string' && obj.notificationId ? obj.notificationId : null,
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : new Date().toISOString(),
    });
  }
  return result;
}

export function migrateLegacyRecheckReminder(
  legacy: RecheckReminderConfig | null | undefined
): RecheckPlan[] {
  if (!legacy || (!legacy.enabled && !legacy.nextDateStr)) return [];
  const norm = normalizeRecheckReminder(legacy);
  return [
    {
      id: 'chk_migrated_blood',
      title: '血常规复查',
      category: 'blood_routine',
      mode: 'recurring',
      intervalDays: norm.intervalDays,
      nextDateStr: norm.nextDateStr,
      remindTime: norm.remindTime,
      advanceDays: 0,
      note: '',
      lastCompletedDateStr: null,
      enabled: norm.enabled,
      notificationId: norm.notificationId,
      createdAt: new Date().toISOString(),
    },
  ];
}

export function computeRecheckTriggerDateStr(
  nextDateStr: string,
  advanceDays: number
): string | null {
  if (parseValidDateUtc(nextDateStr) === null) return null;
  const safeAdvance = Number.isFinite(advanceDays) ? Math.max(0, Math.round(advanceDays)) : 0;
  return addDaysToDateStr(nextDateStr, -safeAdvance);
}

export function completeRecheckPlanCycle(
  plan: RecheckPlan,
  completedDateStr: string = formatDateStr()
): RecheckPlan {
  const validDone =
    parseValidDateUtc(completedDateStr) !== null ? completedDateStr.trim() : formatDateStr();
  if (plan.mode === 'recurring' && plan.intervalDays && plan.intervalDays >= 1) {
    return {
      ...plan,
      lastCompletedDateStr: validDone,
      nextDateStr: addDaysToDateStr(validDone, plan.intervalDays),
      enabled: true,
    };
  }
  return {
    ...plan,
    lastCompletedDateStr: validDone,
    enabled: false,
  };
}

export const WEEKDAY_SHORT_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

export const MEDICATION_MEAL_TAG_LABELS: Record<MedicationMealTag, string> = {
  none: '不限餐食',
  fasting: '空腹服用',
  before_meal: '餐前30分钟',
  with_meal: '随餐/脂餐同服',
  after_meal: '餐后服用',
  bedtime: '睡前服用',
  strict_q12h: '严格q12h准点',
};

export const MEDICAL_INTERVENTION_LABELS: Record<MedicalInterventionType, string> = {
  rbc_transfusion: '输红细胞',
  plt_transfusion: '输单采血小板',
  gcsf: '打升白针(G-CSF)',
  tpo: '升板针/促血小板药',
  bone_marrow_puncture: '骨穿/腰穿鞘注',
};

export const RASH_SEVERITY_LABELS: Record<RashSeverity, string> = {
  none: '无皮疹',
  mild: '轻度皮疹(<25%)',
  moderate: '中度皮疹(25%-50%)',
  severe: '重度皮疹(>50%/水疱)',
};

export const IO_CATEGORY_LABELS: Record<IoCategory, string> = {
  liquid_drink: '喝水/汤奶',
  liquid_iv: '静脉输液',
  solid_food: '固体饮食',
  urine: '小便',
  stool: '大便',
};

export const IO_CATEGORY_DIRECTION: Record<IoCategory, IoDirection> = {
  liquid_drink: 'intake',
  liquid_iv: 'intake',
  solid_food: 'intake',
  urine: 'output',
  stool: 'output',
};

export const IO_CATEGORY_DEFAULT_UNIT: Record<IoCategory, IoUnit> = {
  liquid_drink: 'ml',
  liquid_iv: 'ml',
  solid_food: 'g',
  urine: 'ml',
  stool: 'g',
};

export const URINE_APPEARANCE_LABELS: Record<UrineAppearance, string> = {
  clear: '清亮',
  pale_yellow: '淡黄',
  dark_yellow: '深黄',
  reddish: '偏红注意',
};

export const STOOL_CONSISTENCY_LABELS: Record<StoolConsistency, string> = {
  formed: '成形',
  soft: '软便',
  mushy: '糊状',
  watery: '水样',
  bloody: '带血/暗红',
};

export function getMedicationCyclePhase(
  plan: MedicationPlan,
  dateStr: string
): { isTaking: boolean; phaseDay: number; phaseTotal: number; label: string } | null {
  if (plan.scheduleType !== 'cycle_days') return null;
  const dateUtc = parseValidDateUtc(dateStr);
  const startUtc = parseValidDateUtc(plan.startDate);
  if (dateUtc === null || startUtc === null || dateUtc < startUtc) return null;
  const takeDays = Math.max(1, Math.round(plan.cycleTakeDays ?? 14));
  const restDays = Math.max(1, Math.round(plan.cycleRestDays ?? 14));
  const period = takeDays + restDays;
  const diffDays = Math.round((dateUtc - startUtc) / 86400000);
  const pos = diffDays % period;
  if (pos < takeDays) {
    return {
      isTaking: true,
      phaseDay: pos + 1,
      phaseTotal: takeDays,
      label: `服药期 第${pos + 1}/${takeDays}天`,
    };
  }
  const restDay = pos - takeDays + 1;
  return {
    isTaking: false,
    phaseDay: restDay,
    phaseTotal: restDays,
    label: `休药期 第${restDay}/${restDays}天`,
  };
}

export function isMedicationScheduledOnDate(
  plan: MedicationPlan,
  dateStr: string
): boolean {
  if (!plan.active) return false;
  const dateUtc = parseValidDateUtc(dateStr);
  const startUtc = parseValidDateUtc(plan.startDate);
  if (dateUtc === null || startUtc === null) return false;
  if (dateUtc < startUtc) return false;

  if (plan.endDate) {
    const endUtc = parseValidDateUtc(plan.endDate);
    if (endUtc !== null && dateUtc > endUtc) return false;
  }

  const scheduleType = plan.scheduleType ?? 'daily';
  if (scheduleType === 'daily') return true;

  if (scheduleType === 'interval_days') {
    const interval =
      typeof plan.intervalDays === 'number' && Number.isFinite(plan.intervalDays) && plan.intervalDays >= 1
        ? Math.round(plan.intervalDays)
        : 1;
    const diffDays = Math.round((dateUtc - startUtc) / 86400000);
    return diffDays >= 0 && diffDays % interval === 0;
  }

  if (scheduleType === 'weekdays') {
    const days = Array.isArray(plan.weekdays) ? plan.weekdays : [];
    if (days.length === 0) return false;
    const weekday = new Date(dateUtc).getUTCDay();
    return days.includes(weekday);
  }

  if (scheduleType === 'cycle_days') {
    const phase = getMedicationCyclePhase(plan, dateStr);
    return Boolean(phase?.isTaking);
  }

  return true;
}

export function formatMedicationScheduleSummary(plan: MedicationPlan): string {
  const scheduleType = plan.scheduleType ?? 'daily';
  if (scheduleType === 'interval_days') {
    const interval = plan.intervalDays && plan.intervalDays >= 1 ? Math.round(plan.intervalDays) : 2;
    return `每 ${interval} 天一次`;
  }
  if (scheduleType === 'weekdays') {
    const days = [...(plan.weekdays ?? [])]
      .filter((d) => d >= 0 && d <= 6)
      .sort((a, b) => a - b);
    if (days.length === 0) return '按周服药';
    return `每周 ${days.map((d) => WEEKDAY_SHORT_LABELS[d]).join('、')}`;
  }
  if (scheduleType === 'cycle_days') {
    const takeDays = Math.max(1, Math.round(plan.cycleTakeDays ?? 14));
    const restDays = Math.max(1, Math.round(plan.cycleRestDays ?? 14));
    return `服 ${takeDays} 天 · 停 ${restDays} 天`;
  }
  return '每日服药';
}

export function evaluateBloodDrawHoldWarning(params: {
  medications: MedicationPlan[];
  recheckPlans: RecheckPlan[];
  todayLogs: MedicationLog[];
  todayStr: string;
}): { shouldWarn: boolean; recheckTitle: string; holdMedNames: string[] } {
  const dueDrugLevelPlan = params.recheckPlans.find(
    (p) => p.enabled && p.category === 'drug_level' && p.nextDateStr === params.todayStr
  );
  if (!dueDrugLevelPlan) {
    return { shouldWarn: false, recheckTitle: '', holdMedNames: [] };
  }
  const logMap = new Map(
    params.todayLogs.map((l) => [`${l.planId}_${l.scheduledTime}`, l.status])
  );
  const holdMedNames: string[] = [];
  for (const med of params.medications) {
    if (!med.holdBeforeBloodDraw || !isMedicationScheduledOnDate(med, params.todayStr)) continue;
    const hasPendingMorningSlot = med.timesOfDay.some(
      (t) => t < '12:00' && !logMap.has(`${med.id}_${t}`)
    );
    if (hasPendingMorningSlot) {
      holdMedNames.push(med.name);
    }
  }
  return {
    shouldWarn: holdMedNames.length > 0,
    recheckTitle: dueDrugLevelPlan.title,
    holdMedNames,
  };
}

export interface MedicationStockForecast {
  enabled: boolean;
  remaining: number;
  unit: string;
  dosePerIntake: number;
  dailyDoseOnScheduledDay: number;
  estimatedDaysLeft: number;
  runOutDateStr: string | null;
  alertDateStr: string | null;
  thresholdDays: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
}

export function roundStockQty(val: number): number {
  return Math.round(val * 100) / 100;
}

export function getDoseAmountForTime(plan: MedicationPlan, scheduledTime: string): number {
  const specific = plan.dosePerTime?.[scheduledTime];
  if (typeof specific === 'number' && Number.isFinite(specific) && specific > 0) {
    return roundStockQty(specific);
  }
  if (
    typeof plan.doseAmountPerIntake === 'number' &&
    Number.isFinite(plan.doseAmountPerIntake) &&
    plan.doseAmountPerIntake > 0
  ) {
    return roundStockQty(plan.doseAmountPerIntake);
  }
  return 1;
}

export function getDailyTotalDose(plan: MedicationPlan): number {
  if (!Array.isArray(plan.timesOfDay) || plan.timesOfDay.length === 0) return 0;
  let sum = 0;
  for (const t of plan.timesOfDay) {
    sum += getDoseAmountForTime(plan, t);
  }
  return roundStockQty(sum);
}

export function formatSlotDosageText(plan: MedicationPlan, scheduledTime: string): string {
  const unit = plan.stockUnit?.trim() || '片';
  const specific = plan.dosePerTime?.[scheduledTime];
  if (typeof specific === 'number' && Number.isFinite(specific) && specific > 0) {
    return `${roundStockQty(specific)} ${unit}`;
  }
  if (
    typeof plan.doseAmountPerIntake === 'number' &&
    Number.isFinite(plan.doseAmountPerIntake) &&
    plan.doseAmountPerIntake > 0
  ) {
    return `${roundStockQty(plan.doseAmountPerIntake)} ${unit}`;
  }
  return plan.dosage;
}

export function formatMedicationDosageSummary(plan: MedicationPlan): string {
  const unit = plan.stockUnit?.trim() || '片';
  const hasPerTime =
    plan.dosePerTime &&
    plan.timesOfDay.some(
      (t) => typeof plan.dosePerTime?.[t] === 'number' && (plan.dosePerTime?.[t] ?? 0) > 0
    );
  if (hasPerTime && plan.timesOfDay.length > 0) {
    const amounts = plan.timesOfDay.map((t) => getDoseAmountForTime(plan, t));
    const total = roundStockQty(amounts.reduce((acc, v) => acc + v, 0));
    const allEqual = amounts.every((v) => v === amounts[0]);
    if (allEqual) {
      return `每次 ${amounts[0]} ${unit} · 日共 ${total} ${unit}`;
    }
    const detail = plan.timesOfDay.map((t, i) => `${t} ${amounts[i]}${unit}`).join(' / ');
    return `${detail}（日共 ${total}${unit}）`;
  }
  if (
    typeof plan.doseAmountPerIntake === 'number' &&
    Number.isFinite(plan.doseAmountPerIntake) &&
    plan.doseAmountPerIntake > 0 &&
    plan.timesOfDay.length > 0
  ) {
    const per = roundStockQty(plan.doseAmountPerIntake);
    const total = roundStockQty(per * plan.timesOfDay.length);
    return `每次 ${per} ${unit} · 日共 ${total} ${unit}`;
  }
  return plan.dosage;
}

/**
 * Simulate remaining supply against the medication's schedule starting from baseDateStr.
 * Uses per-time doses summed into daily consumption (`getDailyTotalDose`), falling back to uniform intake.
 */
export function computeMedicationStockForecast(
  plan: MedicationPlan,
  baseDateStr: string = formatDateStr()
): MedicationStockForecast | null {
  if (!plan.stockTrackingEnabled) return null;
  const remaining =
    typeof plan.stockQuantity === 'number' && Number.isFinite(plan.stockQuantity)
      ? Math.max(0, roundStockQty(plan.stockQuantity))
      : null;

  const dailyDoseOnScheduledDay = getDailyTotalDose(plan);
  if (remaining === null || dailyDoseOnScheduledDay <= 0 || plan.timesOfDay.length === 0) {
    return null;
  }

  const dosePerIntake = roundStockQty(dailyDoseOnScheduledDay / plan.timesOfDay.length);
  const unit = plan.stockUnit?.trim() || '片';
  const thresholdDays =
    typeof plan.stockLowThresholdDays === 'number' &&
    Number.isFinite(plan.stockLowThresholdDays) &&
    plan.stockLowThresholdDays >= 0
      ? Math.min(15, Math.round(plan.stockLowThresholdDays))
      : 3;

  if (remaining <= 0) {
    return {
      enabled: true,
      remaining: 0,
      unit,
      dosePerIntake,
      dailyDoseOnScheduledDay,
      estimatedDaysLeft: 0,
      runOutDateStr: baseDateStr,
      alertDateStr: baseDateStr,
      thresholdDays,
      isLowStock: true,
      isOutOfStock: true,
    };
  }

  if (!plan.active || dailyDoseOnScheduledDay <= 0) {
    return {
      enabled: true,
      remaining,
      unit,
      dosePerIntake,
      dailyDoseOnScheduledDay,
      estimatedDaysLeft: Math.ceil(remaining / Math.max(dailyDoseOnScheduledDay, 0.01)),
      runOutDateStr: null,
      alertDateStr: null,
      thresholdDays,
      isLowStock: false,
      isOutOfStock: false,
    };
  }

  let simLeft = remaining;
  let runOutOffset: number | null = null;
  for (let offset = 0; offset < 365; offset++) {
    const checkDate = addDaysToDateStr(baseDateStr, offset);
    if (!checkDate) break;
    if (plan.endDate && checkDate > plan.endDate) break;
    if (isMedicationScheduledOnDate(plan, checkDate)) {
      simLeft = roundStockQty(simLeft - dailyDoseOnScheduledDay);
      if (simLeft <= 0) {
        runOutOffset = offset + 1;
        break;
      }
    }
  }

  if (runOutOffset === null) {
    // Stock outlasts plan endDate or > 365 days
    return {
      enabled: true,
      remaining,
      unit,
      dosePerIntake,
      dailyDoseOnScheduledDay,
      estimatedDaysLeft: 365,
      runOutDateStr: null,
      alertDateStr: null,
      thresholdDays,
      isLowStock: false,
      isOutOfStock: false,
    };
  }

  const runOutDateStr = addDaysToDateStr(baseDateStr, runOutOffset);
  const alertOffset = Math.max(0, runOutOffset - thresholdDays);
  const alertDateStr = addDaysToDateStr(baseDateStr, alertOffset);
  return {
    enabled: true,
    remaining,
    unit,
    dosePerIntake,
    dailyDoseOnScheduledDay,
    estimatedDaysLeft: runOutOffset,
    runOutDateStr,
    alertDateStr,
    thresholdDays,
    isLowStock: runOutOffset <= thresholdDays,
    isOutOfStock: false,
  };
}

export function addDaysToDateStr(dateStr: string, days: number): string | null {
  const utc = parseValidDateUtc(dateStr);
  if (utc === null || !Number.isFinite(days)) return null;
  const next = new Date(utc + Math.round(days) * 86400000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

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

export const DEFAULT_EVENT_ICON = 'sparkles';
export const DEFAULT_EVENT_COLOR = '#7C3AED';

export function getMilestoneHighlightBadge(
  days: number,
  isFuture: boolean,
  isToday: boolean
): string | null {
  if (isToday) return '就是今天';
  if (isFuture) {
    if (days === 1) return '就在明天';
    if (days <= 7) return `倒计时 ${days} 天`;
    return null;
  }
  if (days >= 365 && days % 365 === 0) {
    return `满 ${Math.floor(days / 365)} 周年`;
  }
  if (days === 100) return '百天纪念';
  if (days === 1000) return '千天里程碑';
  if (days > 0 && days % 100 === 0) return `第 ${days} 天纪念`;
  if (days >= 30 && days < 365 && days % 30 === 0) {
    return `满 ${Math.floor(days / 30)} 个月`;
  }
  return null;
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

export function resolveSavedReportType(
  rawType: ReportType | string | undefined,
  values: Array<{ indicatorCode: string }>
): ReportType {
  if (rawType === 'bone_marrow' && values.length > 0) {
    const inferred = inferReportTypeFromValues(values);
    if (inferred === 'mrd' || inferred === 'gene' || inferred === 'chimerism') {
      const hasMarrowSmear = values.some(
        (v) => getIndicatorDef(v.indicatorCode)?.category === 'bone_marrow'
      );
      if (!hasMarrowSmear) {
        return inferred;
      }
    }
    return 'bone_marrow';
  }
  if (
    rawType === 'blood_routine' ||
    rawType === 'biochemistry' ||
    rawType === 'drug_level' ||
    rawType === 'infection' ||
    rawType === 'bone_marrow' ||
    rawType === 'mrd' ||
    rawType === 'gene' ||
    rawType === 'chimerism' ||
    rawType === 'coagulation' ||
    rawType === 'other'
  ) {
    return rawType;
  }
  return values.length > 0 ? inferReportTypeFromValues(values) : normalizeReportType(rawType);
}

export function normalizeDoseHistory(raw: unknown): MedicationDoseChange[] {
  if (!Array.isArray(raw)) return [];
  const result: MedicationDoseChange[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<MedicationDoseChange>;
    if (!obj.dateStr || !obj.nextSummary) continue;
    result.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : createId('dchg'),
      dateStr: obj.dateStr,
      previousSummary: typeof obj.previousSummary === 'string' ? obj.previousSummary : '',
      nextSummary: String(obj.nextSummary),
      reason: typeof obj.reason === 'string' ? obj.reason.trim() : '',
    });
  }
  return result;
}

const VALID_INTERVENTIONS = new Set<MedicalInterventionType>([
  'rbc_transfusion',
  'plt_transfusion',
  'gcsf',
  'tpo',
  'bone_marrow_puncture',
]);

const VALID_RASH = new Set<RashSeverity>(['none', 'mild', 'moderate', 'severe']);

export function normalizeHealthLog(
  input: Omit<DailyHealthLog, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): DailyHealthLog {
  const interventions = Array.isArray(input.interventions)
    ? Array.from(new Set(input.interventions.filter((i) => VALID_INTERVENTIONS.has(i))))
    : [];
  const rashSeverity: RashSeverity =
    input.rashSeverity && VALID_RASH.has(input.rashSeverity) ? input.rashSeverity : 'none';
  return {
    id: input.id?.trim() || createId('hlog'),
    profileId: normalizeProfileId(input.profileId),
    dateStr: input.dateStr.trim(),
    temperature:
      typeof input.temperature === 'number' && Number.isFinite(input.temperature)
        ? Math.round(input.temperature * 10) / 10
        : null,
    weightKg:
      typeof input.weightKg === 'number' && Number.isFinite(input.weightKg)
        ? Math.round(input.weightKg * 10) / 10
        : null,
    diarrheaCount:
      typeof input.diarrheaCount === 'number' &&
      Number.isFinite(input.diarrheaCount) &&
      input.diarrheaCount >= 0
        ? Math.round(input.diarrheaCount)
        : null,
    rashSeverity,
    mucosaPain: Boolean(input.mucosaPain),
    bleedingSign: Boolean(input.bleedingSign),
    nauseaVomiting: Boolean(input.nauseaVomiting),
    interventions,
    interventionNote: input.interventionNote?.trim() ?? '',
    note: input.note?.trim() ?? '',
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}

const VALID_IO_CATEGORIES = new Set<IoCategory>([
  'liquid_drink',
  'liquid_iv',
  'solid_food',
  'urine',
  'stool',
]);

const VALID_URINE_APPEARANCES = new Set<UrineAppearance>([
  'clear',
  'pale_yellow',
  'dark_yellow',
  'reddish',
]);

const VALID_STOOL_CONSISTENCIES = new Set<StoolConsistency>([
  'formed',
  'soft',
  'mushy',
  'watery',
  'bloody',
]);

export function formatTimeStr(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isValidTimeStr(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const match = raw.trim().match(/^(\d{2}):(\d{2})$/);
  if (!match) return false;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

export function normalizeTimeStr(raw?: string | null): string {
  if (isValidTimeStr(raw)) return raw!.trim();
  return formatTimeStr();
}

export function shiftDateTimeMinutes(
  dateStr: string,
  timeStr: string,
  deltaMinutes: number
): { nextDate: string; nextTime: string } {
  const validDate = parseValidDateUtc(dateStr) !== null ? dateStr.trim() : formatDateStr();
  const validTime = isValidTimeStr(timeStr) ? timeStr.trim() : formatTimeStr();
  const [y, m, d] = validDate.split('-').map(Number);
  const [hh, mm] = validTime.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  dt.setMinutes(dt.getMinutes() + deltaMinutes);
  return {
    nextDate: formatDateStr(dt),
    nextTime: formatTimeStr(dt),
  };
}

export const DEFAULT_MEDICATION_TIME_PRESETS = ['08:00', '12:00', '18:00', '20:00', '22:00'];
export const MAX_MEDICATION_TIME_PRESETS = 5;

export function normalizeMedicationTimePresets(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_MEDICATION_TIME_PRESETS];
  }
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!isValidTimeStr(clean) || seen.has(clean)) continue;
    seen.add(clean);
    valid.push(clean);
  }
  if (valid.length === 0) {
    return [...DEFAULT_MEDICATION_TIME_PRESETS];
  }
  return valid.length > MAX_MEDICATION_TIME_PRESETS
    ? valid.slice(valid.length - MAX_MEDICATION_TIME_PRESETS)
    : valid;
}

/**
 * Appends a medication time slot to a max-5 list without chronological sorting.
 * If adding exceeds 5 slots, removes the front-most unselected slot (or index 0 if all are selected).
 */
export function appendMedicationTimeSlot(
  currentOptions: string[],
  newTime: string,
  protectedTimes: string[] = []
): { nextOptions: string[]; removedTime: string | null } {
  const clean = newTime.trim();
  if (!isValidTimeStr(clean)) {
    return { nextOptions: currentOptions, removedTime: null };
  }
  if (currentOptions.includes(clean)) {
    return { nextOptions: currentOptions, removedTime: null };
  }
  const combined = [...currentOptions, clean];
  if (combined.length <= MAX_MEDICATION_TIME_PRESETS) {
    return { nextOptions: combined, removedTime: null };
  }
  const protectedSet = new Set(protectedTimes);
  let removeIdx = combined.findIndex(
    (t, idx) => idx < combined.length - 1 && !protectedSet.has(t)
  );
  if (removeIdx === -1) {
    removeIdx = 0;
  }
  const removedTime = combined[removeIdx];
  const nextOptions = combined.filter((_, idx) => idx !== removeIdx);
  return { nextOptions, removedTime };
}

export function resolveIoUnit(category: IoCategory, requestedUnit?: IoUnit | string | null): IoUnit {
  if (category === 'solid_food') return 'g';
  if (category === 'stool') {
    return requestedUnit === 'ml' ? 'ml' : 'g';
  }
  return 'ml';
}

export function normalizeFluidIoLog(
  input: Omit<FluidIoLog, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): FluidIoLog {
  const category: IoCategory = VALID_IO_CATEGORIES.has(input.category)
    ? input.category
    : 'liquid_drink';
  const direction = IO_CATEGORY_DIRECTION[category];
  const unit = resolveIoUnit(category, input.unit);
  const rawAmount =
    typeof input.amount === 'number' && Number.isFinite(input.amount) && input.amount > 0
      ? Math.round(input.amount * 10) / 10
      : 0;
  const recordedDate =
    typeof input.recordedDate === 'string' && parseValidDateUtc(input.recordedDate) !== null
      ? input.recordedDate.trim()
      : formatDateStr();
  const recordedTime = normalizeTimeStr(input.recordedTime);
  const urineAppearance =
    category === 'urine' &&
    input.urineAppearance &&
    VALID_URINE_APPEARANCES.has(input.urineAppearance)
      ? input.urineAppearance
      : undefined;
  const stoolConsistency =
    category === 'stool' &&
    input.stoolConsistency &&
    VALID_STOOL_CONSISTENCIES.has(input.stoolConsistency)
      ? input.stoolConsistency
      : undefined;

  return {
    id: input.id?.trim() || createId('io'),
    profileId: normalizeProfileId(input.profileId),
    direction,
    category,
    amount: rawAmount,
    unit,
    itemLabel: typeof input.itemLabel === 'string' ? input.itemLabel.trim() : '',
    ...(urineAppearance ? { urineAppearance } : {}),
    ...(stoolConsistency ? { stoolConsistency } : {}),
    recordedDate,
    recordedTime,
    note: typeof input.note === 'string' ? input.note.trim() : '',
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}

export const DEFAULT_IO_RETENTION_DAYS: IoRetentionDays = 7;
export const IO_RETENTION_DAY_OPTIONS: IoRetentionDays[] = [7, 14, 30];
export const MAX_FLUID_IO_LOGS = 500;

export function normalizeIoRetentionDays(raw: unknown): IoRetentionDays {
  const num = typeof raw === 'string' ? Number.parseInt(raw, 10) : typeof raw === 'number' ? raw : NaN;
  if (num === 14 || num === 30) return num;
  return DEFAULT_IO_RETENTION_DAYS;
}

export function getIoRetentionCutoffDate(
  retentionDays: IoRetentionDays = DEFAULT_IO_RETENTION_DAYS,
  todayStr: string = formatDateStr()
): string {
  const safeDays = normalizeIoRetentionDays(retentionDays);
  const validToday = parseValidDateUtc(todayStr) !== null ? todayStr.trim() : formatDateStr();
  return addDaysToDateStr(validToday, -(safeDays - 1)) ?? validToday;
}

export function pruneFluidIoLogs(
  logs: FluidIoLog[],
  retentionDays: IoRetentionDays = DEFAULT_IO_RETENTION_DAYS,
  todayStr: string = formatDateStr()
): FluidIoLog[] {
  const cutoff = getIoRetentionCutoffDate(retentionDays, todayStr);
  return [...logs]
    .filter((item) => item.amount > 0 && item.recordedDate >= cutoff)
    .sort(
      (a, b) =>
        b.recordedDate.localeCompare(a.recordedDate) ||
        b.recordedTime.localeCompare(a.recordedTime) ||
        b.createdAt.localeCompare(a.createdAt)
    )
    .slice(0, MAX_FLUID_IO_LOGS);
}

export function formatIoAmount(amount: number): string {
  const rounded = Math.round(amount * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function summarizeIoLogsForDate(logs: FluidIoLog[], dateStr: string): DailyIoSummary {
  const target = dateStr.trim();
  const summary: DailyIoSummary = {
    dateStr: target,
    liquidDrinkMl: 0,
    liquidIvMl: 0,
    totalLiquidIntakeMl: 0,
    urineMl: 0,
    urineCount: 0,
    liquidStoolMl: 0,
    totalLiquidOutputMl: 0,
    liquidBalanceMl: 0,
    solidFoodG: 0,
    solidFoodCount: 0,
    stoolWeightG: 0,
    stoolMl: 0,
    stoolCount: 0,
    hasReddishUrine: false,
    hasWateryOrBloodyStool: false,
    entryCount: 0,
  };

  for (const item of logs) {
    if (item.recordedDate !== target) continue;
    summary.entryCount++;
    const amt = Number.isFinite(item.amount) && item.amount > 0 ? item.amount : 0;

    switch (item.category) {
      case 'liquid_drink':
        summary.liquidDrinkMl += amt;
        break;
      case 'liquid_iv':
        summary.liquidIvMl += amt;
        break;
      case 'solid_food':
        summary.solidFoodG += amt;
        summary.solidFoodCount++;
        break;
      case 'urine':
        summary.urineMl += amt;
        summary.urineCount++;
        if (item.urineAppearance === 'reddish') {
          summary.hasReddishUrine = true;
        }
        break;
      case 'stool':
        summary.stoolCount++;
        if (item.unit === 'ml') {
          summary.stoolMl += amt;
          summary.liquidStoolMl += amt;
        } else {
          summary.stoolWeightG += amt;
        }
        if (item.stoolConsistency === 'watery' || item.stoolConsistency === 'bloody') {
          summary.hasWateryOrBloodyStool = true;
        }
        break;
    }
  }

  summary.liquidDrinkMl = Math.round(summary.liquidDrinkMl * 10) / 10;
  summary.liquidIvMl = Math.round(summary.liquidIvMl * 10) / 10;
  summary.totalLiquidIntakeMl = Math.round((summary.liquidDrinkMl + summary.liquidIvMl) * 10) / 10;
  summary.urineMl = Math.round(summary.urineMl * 10) / 10;
  summary.liquidStoolMl = Math.round(summary.liquidStoolMl * 10) / 10;
  summary.totalLiquidOutputMl = Math.round((summary.urineMl + summary.liquidStoolMl) * 10) / 10;
  summary.liquidBalanceMl =
    Math.round((summary.totalLiquidIntakeMl - summary.totalLiquidOutputMl) * 10) / 10;
  summary.solidFoodG = Math.round(summary.solidFoodG * 10) / 10;
  summary.stoolWeightG = Math.round(summary.stoolWeightG * 10) / 10;
  summary.stoolMl = Math.round(summary.stoolMl * 10) / 10;

  return summary;
}

export function summarizeIoLogsByDate(logs: FluidIoLog[]): DailyIoSummary[] {
  const dates = Array.from(new Set(logs.map((l) => l.recordedDate))).sort((a, b) =>
    b.localeCompare(a)
  );
  return dates.map((d) => summarizeIoLogsForDate(logs, d));
}

export function buildIoDailyReportText(
  summary: DailyIoSummary,
  dayLogs: FluidIoLog[],
  profileName?: string
): string {
  const sign = summary.liquidBalanceMl > 0 ? '+' : '';
  const lines: string[] = [
    `【住院出入量汇总】${profileName ? `${profileName} · ` : ''}${summary.dateStr}（自然日 00:00-24:00）`,
    '',
    '一、纯液体统计 (ml)',
    `- 液体入量：${formatIoAmount(summary.totalLiquidIntakeMl)} ml（饮水/汤奶 ${formatIoAmount(summary.liquidDrinkMl)} ml${summary.liquidIvMl > 0 ? `，静脉输液 ${formatIoAmount(summary.liquidIvMl)} ml` : ''}）`,
    `- 液体出量：${formatIoAmount(summary.totalLiquidOutputMl)} ml（小便 ${formatIoAmount(summary.urineMl)} ml / ${summary.urineCount} 次${summary.liquidStoolMl > 0 ? `，液态大便 ${formatIoAmount(summary.liquidStoolMl)} ml` : ''}）`,
    `- 液体净平衡：${sign}${formatIoAmount(summary.liquidBalanceMl)} ml（= 纯液体入量 - 纯液体出量，不含称重大便）`,
    '',
    '二、排便独立统计',
    ...(summary.solidFoodCount > 0
      ? [`- 固体饮食：${formatIoAmount(summary.solidFoodG)} g（${summary.solidFoodCount} 次）`]
      : []),
  ];

  const stoolParts: string[] = [];
  if (summary.stoolWeightG > 0) stoolParts.push(`${formatIoAmount(summary.stoolWeightG)} g`);
  if (summary.stoolMl > 0) stoolParts.push(`${formatIoAmount(summary.stoolMl)} ml`);
  lines.push(
    `- 大便排泄：${summary.stoolCount > 0 ? `共 ${summary.stoolCount} 次${stoolParts.length > 0 ? `（${stoolParts.join(' + ')}）` : ''}` : '本日未记录'}`
  );

  if (summary.hasReddishUrine || summary.hasWateryOrBloodyStool) {
    const warns: string[] = [];
    if (summary.hasReddishUrine) warns.push('出现尿色偏红记录');
    if (summary.hasWateryOrBloodyStool) warns.push('出现水样便/带血便记录');
    lines.push(`- 重点观察：${warns.join('、')}`);
  }

  const ordered = [...dayLogs].sort(
    (a, b) =>
      a.recordedTime.localeCompare(b.recordedTime) || a.createdAt.localeCompare(b.createdAt)
  );
  if (ordered.length > 0) {
    lines.push('');
    lines.push(`三、当日流水明细（共 ${ordered.length} 笔）`);
    for (const item of ordered) {
      const cat = IO_CATEGORY_LABELS[item.category];
      const extras: string[] = [];
      if (item.itemLabel) extras.push(item.itemLabel);
      if (item.urineAppearance) extras.push(`尿色${URINE_APPEARANCE_LABELS[item.urineAppearance]}`);
      if (item.stoolConsistency) extras.push(STOOL_CONSISTENCY_LABELS[item.stoolConsistency]);
      if (item.note) extras.push(item.note);
      const extraStr = extras.length > 0 ? `（${extras.join(' · ')}）` : '';
      lines.push(
        `- ${item.recordedTime} [${cat}] ${formatIoAmount(item.amount)} ${item.unit}${extraStr}`
      );
    }
  }

  return lines.join('\n');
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

  const attachments = Array.isArray(input.attachments)
    ? input.attachments.filter((u): u is string => typeof u === 'string' && u.length > 0)
    : [];

  return {
    id: reportId,
    profileId: normalizeProfileId(input.profileId),
    reportType: resolveSavedReportType(input.reportType, normalizedValues),
    reportDate: input.reportDate,
    hospitalName: input.hospitalName.trim() || '未填写医院',
    patientNote: input.patientNote.trim(),
    sourceType: input.sourceType,
    sourceFileName: input.sourceFileName,
    pinned: Boolean(input.pinned),
    treatmentStage: input.treatmentStage?.trim() || '',
    attachments,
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
      profileId: DEFAULT_PROFILE_ID,
      reportType: 'blood_routine',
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
      profileId: DEFAULT_PROFILE_ID,
      reportType: 'blood_routine',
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
      profileId: DEFAULT_PROFILE_ID,
      reportType: 'blood_routine',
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
      profileId: DEFAULT_PROFILE_ID,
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
      profileId: DEFAULT_PROFILE_ID,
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

export function listRestingCycleMedications(
  medications: MedicationPlan[],
  todayStr: string = formatDateStr()
): Array<{ plan: MedicationPlan; phaseLabel: string }> {
  const result: Array<{ plan: MedicationPlan; phaseLabel: string }> = [];
  for (const plan of medications) {
    if (!plan.active || plan.scheduleType !== 'cycle_days') continue;
    const phase = getMedicationCyclePhase(plan, todayStr);
    if (phase && !phase.isTaking) {
      result.push({ plan, phaseLabel: phase.label });
    }
  }
  return result;
}

export interface DuplicateReportCandidateInput {
  editId?: string;
  profileId?: string;
  reportDate: string;
  reportType?: ReportType;
  sourceFileName?: string | null;
  values: Array<{ indicatorCode: string; value: number }>;
}

export interface DuplicateReportMatch {
  existing: ReportWithValues;
  reason: 'exact_values' | 'high_overlap_same_values' | 'same_file';
  overlapCount: number;
  sameValueCount: number;
  overlapRatio: number;
}

const GENERIC_REPORT_FILENAMES = new Set([
  '化验单图片.jpg',
  '文本粘贴解析',
  'image.jpg',
  'image.png',
  'photo.jpg',
  'photo.png',
]);

/**
 * Detect whether a report being imported/saved is likely a duplicate of an existing report
 * for the same member on the same `reportDate`. Allows legitimate same-day re-tests
 * when measured values differ.
 */
export function findDuplicateReportCandidate(
  candidate: DuplicateReportCandidateInput,
  existingReports: ReportWithValues[]
): DuplicateReportMatch | null {
  const targetDate = candidate.reportDate.trim();
  const targetProfileId = normalizeProfileId(candidate.profileId);
  if (!targetDate || candidate.values.length === 0) return null;

  const candMap = new Map<string, number>();
  for (const item of candidate.values) {
    const code = item.indicatorCode.trim().toUpperCase();
    if (!code || Number.isNaN(item.value)) continue;
    candMap.set(code, item.value);
  }
  if (candMap.size === 0) return null;

  const candFile = candidate.sourceFileName?.trim() || '';
  const hasSpecificFileName = Boolean(candFile) && !GENERIC_REPORT_FILENAMES.has(candFile.toLowerCase());

  let bestMatch: DuplicateReportMatch | null = null;

  for (const existing of existingReports) {
    if (candidate.editId && existing.id === candidate.editId) continue;
    if (normalizeProfileId(existing.profileId) !== targetProfileId) continue;
    if (existing.reportDate.trim() !== targetDate) continue;
    if (!existing.values || existing.values.length === 0) continue;

    const existMap = new Map<string, number>();
    for (const v of existing.values) {
      const code = v.indicatorCode.trim().toUpperCase();
      if (!code || Number.isNaN(v.value)) continue;
      existMap.set(code, v.value);
    }
    if (existMap.size === 0) continue;

    let overlapCount = 0;
    let sameValueCount = 0;
    for (const [code, candVal] of candMap.entries()) {
      const existVal = existMap.get(code);
      if (existVal !== undefined) {
        overlapCount++;
        if (Math.abs(candVal - existVal) <= 1e-6) {
          sameValueCount++;
        }
      }
    }
    if (overlapCount === 0) continue;

    const minSize = Math.min(candMap.size, existMap.size);
    const maxSize = Math.max(candMap.size, existMap.size);
    const overlapRatio = overlapCount / minSize;
    const unionSize = candMap.size + existMap.size - overlapCount;
    const jaccardRatio = unionSize > 0 ? overlapCount / unionSize : 0;
    const allOverlapSameValue = sameValueCount === overlapCount;

    let reason: DuplicateReportMatch['reason'] | null = null;
    if (allOverlapSameValue) {
      if (candMap.size === existMap.size && overlapCount === candMap.size) {
        reason = 'exact_values';
      } else if (minSize >= 2 && overlapRatio >= 0.8 && (jaccardRatio >= 0.6 || overlapCount >= 3)) {
        reason = 'high_overlap_same_values';
      } else if (minSize === 1 && maxSize <= 2 && overlapCount === 1) {
        reason = 'exact_values';
      }
    }

    if (
      !reason &&
      hasSpecificFileName &&
      existing.sourceFileName?.trim() === candFile &&
      overlapRatio >= 0.7 &&
      (!candidate.reportType ||
        !existing.reportType ||
        candidate.reportType === existing.reportType)
    ) {
      reason = 'same_file';
    }

    if (!reason) continue;

    const candidateMatch: DuplicateReportMatch = {
      existing,
      reason,
      overlapCount,
      sameValueCount,
      overlapRatio,
    };

    if (
      !bestMatch ||
      candidateMatch.sameValueCount > bestMatch.sameValueCount ||
      (candidateMatch.sameValueCount === bestMatch.sameValueCount &&
        candidateMatch.overlapCount > bestMatch.overlapCount)
    ) {
      bestMatch = candidateMatch;
    }
  }

  return bestMatch;
}

export interface TreatmentRegimenPreset {
  regimenName: string;
  subtitle: string;
  drugs: {
    name: string;
    days: number;
    startDayOffset: number;
    dosageNote?: string;
  }[];
}

export const TREATMENT_REGIMEN_PRESETS: TreatmentRegimenPreset[] = [
  {
    regimenName: 'IA方案',
    subtitle: '伊达比星3天 + 阿糖胞苷7天',
    drugs: [
      { name: '伊达比星', days: 3, startDayOffset: 1 },
      { name: '阿糖胞苷', days: 7, startDayOffset: 1 },
    ],
  },
  {
    regimenName: 'DA方案',
    subtitle: '柔红霉素3天 + 阿糖胞苷7天',
    drugs: [
      { name: '柔红霉素', days: 3, startDayOffset: 1 },
      { name: '阿糖胞苷', days: 7, startDayOffset: 1 },
    ],
  },
  {
    regimenName: 'VA方案',
    subtitle: '阿扎胞苷7天 + 维奈克拉14天',
    drugs: [
      { name: '阿扎胞苷', days: 7, startDayOffset: 1 },
      { name: '维奈克拉', days: 14, startDayOffset: 1 },
    ],
  },
  {
    regimenName: 'HD-AraC（大剂量阿糖胞苷）',
    subtitle: '阿糖胞苷3天（可按医嘱改天数/起止）',
    drugs: [{ name: '阿糖胞苷', days: 3, startDayOffset: 1, dosageNote: '大剂量' }],
  },
  {
    regimenName: 'CAG方案',
    subtitle: '阿克拉霉素4天 + 阿糖胞苷14天 + 升白针14天',
    drugs: [
      { name: '阿克拉霉素', days: 4, startDayOffset: 1 },
      { name: '阿糖胞苷', days: 14, startDayOffset: 1 },
      { name: 'G-CSF(升白针)', days: 14, startDayOffset: 1 },
    ],
  },
  {
    regimenName: 'FLAG方案',
    subtitle: '氟达拉滨5天 + 阿糖胞苷5天 + 升白针5天',
    drugs: [
      { name: '氟达拉滨', days: 5, startDayOffset: 1 },
      { name: '阿糖胞苷', days: 5, startDayOffset: 1 },
      { name: 'G-CSF(升白针)', days: 5, startDayOffset: 1 },
    ],
  },
  {
    regimenName: 'R-CHOP方案',
    subtitle: '美罗华/环磷酰胺/多柔比星/长春新碱1天 + 泼尼松5天',
    drugs: [
      { name: '利妥昔单抗', days: 1, startDayOffset: 1 },
      { name: '环磷酰胺', days: 1, startDayOffset: 1 },
      { name: '多柔比星', days: 1, startDayOffset: 1 },
      { name: '长春新碱', days: 1, startDayOffset: 1 },
      { name: '泼尼松', days: 5, startDayOffset: 1 },
    ],
  },
  {
    regimenName: 'BuCy预处理方案',
    subtitle: '白消安4天(D1-D4) + 环磷酰胺2天(D5-D6)',
    drugs: [
      { name: '白消安', days: 4, startDayOffset: 1 },
      { name: '环磷酰胺', days: 2, startDayOffset: 5 },
    ],
  },
];

export const TREATMENT_COURSE_STAGE_PRESETS = [
  '诱导第1疗程',
  '诱导第2疗程',
  '巩固第1疗程',
  '巩固第2疗程',
  '巩固第3疗程',
  '再诱导疗程',
  '移植预处理',
  '维持治疗疗程',
] as const;

export const COMMON_CHEMO_DRUG_PRESETS = [
  '伊达比星',
  '柔红霉素',
  '阿糖胞苷',
  '阿扎胞苷',
  '地西他滨',
  '维奈克拉',
  '高三尖杉酯碱',
  '阿克拉霉素',
  '依托泊苷',
  '环磷酰胺',
  '氟达拉滨',
  '米托蒽醌',
  '白消安',
  '培门冬酶',
  '泼尼松',
  '地塞米松',
  'G-CSF(升白针)',
] as const;

export function normalizeTreatmentCourseDrugs(raw: unknown): TreatmentCourseDrug[] {
  if (!Array.isArray(raw)) return [];
  const result: TreatmentCourseDrug[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<TreatmentCourseDrug>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const daysRaw =
      typeof obj.days === 'number' && Number.isFinite(obj.days) ? Math.round(obj.days) : 1;
    const offsetRaw =
      typeof obj.startDayOffset === 'number' && Number.isFinite(obj.startDayOffset)
        ? Math.round(obj.startDayOffset)
        : 1;
    const dosageNote = typeof obj.dosageNote === 'string' ? obj.dosageNote.trim() : '';
    result.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : createId('cdrg'),
      name,
      days: Math.max(1, Math.min(365, daysRaw)),
      startDayOffset: Math.max(1, Math.min(365, offsetRaw)),
      ...(dosageNote ? { dosageNote } : {}),
    });
  }
  return result;
}

export function computeAutoCourseEndDate(
  startDate: string,
  drugs: Pick<TreatmentCourseDrug, 'days' | 'startDayOffset'>[]
): string | null {
  if (parseValidDateUtc(startDate) === null) return null;
  let maxEndDay = 1;
  for (const d of drugs) {
    const startOffset = Math.max(1, Math.round(d.startDayOffset || 1));
    const days = Math.max(1, Math.round(d.days || 1));
    const endDay = startOffset + days - 1;
    if (endDay > maxEndDay) maxEndDay = endDay;
  }
  return addDaysToDateStr(startDate.trim(), maxEndDay - 1);
}

export function normalizeTreatmentCourse(
  input: Omit<TreatmentCourse, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): TreatmentCourse {
  const startDate =
    typeof input.startDate === 'string' && parseValidDateUtc(input.startDate) !== null
      ? input.startDate.trim()
      : formatDateStr();
  const drugs = normalizeTreatmentCourseDrugs(input.drugs);
  const rawEnd =
    typeof input.endDate === 'string' && parseValidDateUtc(input.endDate) !== null
      ? input.endDate.trim()
      : null;
  const endDate = rawEnd && rawEnd >= startDate ? rawEnd : null;
  const hospitalName =
    typeof input.hospitalName === 'string' ? input.hospitalName.trim() : '';

  return {
    id: input.id?.trim() || createId('crs'),
    profileId: normalizeProfileId(input.profileId),
    courseIndexLabel:
      typeof input.courseIndexLabel === 'string' ? input.courseIndexLabel.trim() : '',
    regimenName: typeof input.regimenName === 'string' ? input.regimenName.trim() : '',
    startDate,
    endDate,
    drugs,
    ...(hospitalName ? { hospitalName } : {}),
    note: typeof input.note === 'string' ? input.note.trim() : '',
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}

export interface TreatmentCourseStatus {
  effectiveEndDate: string;
  totalSpanDays: number;
  phase: 'upcoming' | 'active' | 'completed';
  currentDayIndex: number | null; // 1-based if active
  daysUntilStart: number | null;
  daysSinceEnd: number | null;
  activeDrugsToday: TreatmentCourseDrug[];
  statusLabel: string;
}

export function computeTreatmentCourseStatus(
  course: Pick<TreatmentCourse, 'startDate' | 'endDate' | 'drugs'>,
  todayStr: string = formatDateStr()
): TreatmentCourseStatus {
  const autoEnd = computeAutoCourseEndDate(course.startDate, course.drugs) ?? course.startDate;
  const effectiveEndDate =
    course.endDate && parseValidDateUtc(course.endDate) !== null && course.endDate >= course.startDate
      ? course.endDate
      : autoEnd;

  const startUtc = parseValidDateUtc(course.startDate);
  const endUtc = parseValidDateUtc(effectiveEndDate);
  const todayUtc = parseValidDateUtc(todayStr);

  const maxDrugEndDay = course.drugs.reduce(
    (max, d) => Math.max(max, Math.max(1, d.startDayOffset) + Math.max(1, d.days) - 1),
    1
  );
  const dateSpanDays =
    startUtc !== null && endUtc !== null && endUtc >= startUtc
      ? Math.round((endUtc - startUtc) / 86400000) + 1
      : 1;
  const totalSpanDays = Math.max(dateSpanDays, maxDrugEndDay);

  if (startUtc === null || endUtc === null || todayUtc === null) {
    return {
      effectiveEndDate,
      totalSpanDays,
      phase: 'completed',
      currentDayIndex: null,
      daysUntilStart: null,
      daysSinceEnd: null,
      activeDrugsToday: [],
      statusLabel: `共 ${totalSpanDays} 天`,
    };
  }

  if (todayUtc < startUtc) {
    const daysUntilStart = Math.round((startUtc - todayUtc) / 86400000);
    return {
      effectiveEndDate,
      totalSpanDays,
      phase: 'upcoming',
      currentDayIndex: null,
      daysUntilStart,
      daysSinceEnd: null,
      activeDrugsToday: [],
      statusLabel: `${daysUntilStart} 天后开始`,
    };
  }

  if (todayUtc <= endUtc) {
    const currentDayIndex = Math.round((todayUtc - startUtc) / 86400000) + 1;
    const activeDrugsToday = course.drugs.filter((d) => {
      const startDay = Math.max(1, d.startDayOffset);
      const endDay = startDay + Math.max(1, d.days) - 1;
      return currentDayIndex >= startDay && currentDayIndex <= endDay;
    });
    return {
      effectiveEndDate,
      totalSpanDays,
      phase: 'active',
      currentDayIndex,
      daysUntilStart: null,
      daysSinceEnd: null,
      activeDrugsToday,
      statusLabel: `进行中 · 第 ${currentDayIndex}/${totalSpanDays} 天`,
    };
  }

  const daysSinceEnd = Math.round((todayUtc - endUtc) / 86400000);
  return {
    effectiveEndDate,
    totalSpanDays,
    phase: 'completed',
    currentDayIndex: null,
    daysUntilStart: null,
    daysSinceEnd,
    activeDrugsToday: [],
    statusLabel: `已完成 · 共 ${totalSpanDays} 天`,
  };
}

export function formatCourseDrugSchedule(
  startDate: string,
  drug: Pick<TreatmentCourseDrug, 'days' | 'startDayOffset'>
): {
  startDay: number;
  endDay: number;
  dayTag: string;
  drugStartDate: string | null;
  drugEndDate: string | null;
  dateRangeShort: string;
} {
  const startDay = Math.max(1, Math.round(drug.startDayOffset || 1));
  const days = Math.max(1, Math.round(drug.days || 1));
  const endDay = startDay + days - 1;
  const dayTag = days === 1 ? `D${startDay}` : `D${startDay}-D${endDay}`;
  const drugStartDate = addDaysToDateStr(startDate, startDay - 1);
  const drugEndDate = addDaysToDateStr(startDate, endDay - 1);
  const dateRangeShort =
    drugStartDate && drugEndDate
      ? drugStartDate === drugEndDate
        ? drugStartDate.slice(5)
        : `${drugStartDate.slice(5)}~${drugEndDate.slice(5)}`
      : '';
  return {
    startDay,
    endDay,
    dayTag,
    drugStartDate,
    drugEndDate,
    dateRangeShort,
  };
}

export interface StorageDriver {
  initDatabase(): Promise<void>;
  seedDemoData(): Promise<void>;
  listProfiles(): Promise<MemberProfile[]>;
  saveProfile(
    input: Omit<MemberProfile, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<MemberProfile>;
  deleteProfile(id: string): Promise<void>;
  getActiveProfileId(): Promise<string>;
  setActiveProfileId(id: string): Promise<void>;
  listReports(profileId?: string): Promise<ReportWithValues[]>;
  saveReportWithValues(
    input: Omit<ReportRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    values: ReportValueInput[]
  ): Promise<ReportWithValues>;
  setReportPinned(id: string, pinned: boolean): Promise<void>;
  deleteReport(id: string): Promise<void>;
  listMedications(profileId?: string): Promise<MedicationPlan[]>;
  saveMedication(
    input: Omit<MedicationPlan, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<MedicationPlan>;
  deleteMedication(id: string): Promise<void>;
  getLogsForDate(dateStr: string): Promise<MedicationLog[]>;
  getLogsForDateRange(startDateStr: string, endDateStr: string): Promise<MedicationLog[]>;
  getAllLogs(): Promise<MedicationLog[]>;
  toggleDoseLog(planId: string, dateStr: string, scheduledTime: string): Promise<boolean>;
  setDoseLogStatus(
    planId: string,
    dateStr: string,
    scheduledTime: string,
    status: MedicationDoseStatus
  ): Promise<void>;
  getAISettings(): Promise<AISettings>;
  saveAISettings(settings: AISettings): Promise<void>;
  getAlertRules(): Promise<IndicatorAlertRule[]>;
  saveAlertRules(rules: IndicatorAlertRule[]): Promise<void>;
  getRecheckPlans(): Promise<RecheckPlan[]>;
  saveRecheckPlans(plans: RecheckPlan[]): Promise<void>;
  getCustomIndicators(): Promise<CustomIndicatorDef[]>;
  saveCustomIndicators(items: CustomIndicatorDef[]): Promise<void>;
  getBiometricLockEnabled(): Promise<boolean>;
  setBiometricLockEnabled(enabled: boolean): Promise<void>;
  listEvents(profileId?: string): Promise<HealthEvent[]>;
  saveEvent(
    input: Omit<HealthEvent, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<HealthEvent>;
  deleteEvent(id: string): Promise<void>;
  listHealthLogs(profileId?: string): Promise<DailyHealthLog[]>;
  saveHealthLog(
    input: Omit<DailyHealthLog, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<DailyHealthLog>;
  deleteHealthLog(id: string): Promise<void>;
  listFluidIoLogs(profileId?: string): Promise<FluidIoLog[]>;
  saveFluidIoLog(
    input: Omit<FluidIoLog, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<FluidIoLog>;
  deleteFluidIoLog(id: string): Promise<void>;
  clearFluidIoLogs(profileId?: string): Promise<void>;
  getIoRetentionDays(): Promise<IoRetentionDays>;
  setIoRetentionDays(days: IoRetentionDays): Promise<void>;
  getIoCardCollapsed(): Promise<boolean>;
  setIoCardCollapsed(collapsed: boolean): Promise<void>;
  getMedicationTimePresets(): Promise<string[]>;
  setMedicationTimePresets(times: string[]): Promise<void>;
  listTreatmentCourses(profileId?: string): Promise<TreatmentCourse[]>;
  saveTreatmentCourse(
    input: Omit<TreatmentCourse, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<TreatmentCourse>;
  deleteTreatmentCourse(id: string): Promise<void>;
  replaceAllFromBackup(payload: BackupPayload): Promise<void>;
  clearAllData(): Promise<void>;
}
