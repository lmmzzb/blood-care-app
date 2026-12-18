import {
  DEFAULT_AI_SETTINGS,
  normalizeAISettings,
  DEFAULT_EVENT_COLOR,
  DEFAULT_EVENT_ICON,
  DEFAULT_INDICATOR_ALERT_RULES,
  DEFAULT_MEDICATION_TIME_PRESETS,
  DEFAULT_PROFILE_ID,
  PROFILE_AVATAR_COLORS,
  type StorageDriver,
  buildDefaultSelfProfile,
  buildSeedData,
  createId,
  filterByProfile,
  getDoseAmountForTime,
  migrateLegacyRecheckReminder,
  normalizeAlertRules,
  normalizeCustomIndicators,
  normalizeDoseHistory,
  normalizeFluidIoLog,
  normalizeHealthLog,
  normalizeIoRetentionDays,
  normalizeMedicationTimePresets,
  normalizeProfileId,
  normalizeProfiles,
  normalizeRecheckPlans,
  normalizeRecheckReminder,
  normalizeReportForSave,
  normalizeTreatmentCourse,
  pruneFluidIoLogs,
  resolveSavedReportType,
  roundStockQty,
} from '@/db/shared';
import type {
  AISettings,
  BackupPayload,
  CustomIndicatorDef,
  DailyHealthLog,
  FluidIoLog,
  HealthEvent,
  IndicatorAlertRule,
  IoRetentionDays,
  MedicationDoseStatus,
  MedicationLog,
  MedicationPlan,
  MedicationScheduleType,
  MemberProfile,
  RecheckPlan,
  RecheckReminderConfig,
  ReportRecord,
  ReportValueInput,
  ReportWithValues,
  TreatmentCourse,
} from '@/types/domain';

const WEB_STORAGE_KEY = 'blood_care_local_store_v1';

interface WebStore {
  profiles?: MemberProfile[];
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  medicationLogs: MedicationLog[];
  events?: HealthEvent[];
  healthLogs?: DailyHealthLog[];
  fluidIoLogs?: FluidIoLog[];
  treatmentCourses?: TreatmentCourse[];
  settings: Record<string, string>;
}

function readWebStore(): WebStore {
  if (typeof localStorage === 'undefined') {
    return { reports: [], medications: [], medicationLogs: [], settings: {} };
  }
  const raw = localStorage.getItem(WEB_STORAGE_KEY);
  if (!raw) {
    return { reports: [], medications: [], medicationLogs: [], settings: {} };
  }
  try {
    return JSON.parse(raw) as WebStore;
  } catch {
    return { reports: [], medications: [], medicationLogs: [], settings: {} };
  }
}

function writeWebStore(store: WebStore): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(store));
  }
}

async function initDatabase(): Promise<void> {
  const store = readWebStore();
  let changed = false;
  const profiles = normalizeProfiles(store.profiles);
  if (!Array.isArray(store.profiles) || store.profiles.length === 0) {
    store.profiles = profiles;
    changed = true;
  }
  if (!store.settings.active_profile_id) {
    store.settings.active_profile_id = profiles[0]?.id ?? DEFAULT_PROFILE_ID;
    changed = true;
  }
  if (!store.settings.has_seeded) {
    const seed = buildSeedData();
    store.reports = seed.reports;
    store.medications = seed.medications;
    store.medicationLogs = seed.logs;
    store.settings.has_seeded = '1';
    changed = true;
  }
  if (Array.isArray(store.fluidIoLogs) && store.fluidIoLogs.length > 0) {
    const retention = normalizeIoRetentionDays(store.settings.io_retention_days);
    const pruned = pruneFluidIoLogs(
      store.fluidIoLogs.map((item) => normalizeFluidIoLog(item)),
      retention
    );
    if (pruned.length !== store.fluidIoLogs.length) {
      store.fluidIoLogs = pruned;
      changed = true;
    }
  }
  if (changed) {
    writeWebStore(store);
  }
}

function applyWebMedicationStockDelta(
  store: WebStore,
  planId: string,
  scheduledTime: string,
  taken: boolean
): void {
  const med = store.medications.find((m) => m.id === planId);
  if (!med?.stockTrackingEnabled || typeof med.stockQuantity !== 'number') {
    return;
  }
  const intakeDose = getDoseAmountForTime(med, scheduledTime);
  const delta = taken ? -intakeDose : intakeDose;
  med.stockQuantity = Math.max(0, roundStockQty(med.stockQuantity + delta));
}

export const storageDriver: StorageDriver = {
  initDatabase,

  listProfiles: async (): Promise<MemberProfile[]> => {
    await initDatabase();
    const store = readWebStore();
    return normalizeProfiles(store.profiles);
  },

  saveProfile: async (
    input: Omit<MemberProfile, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<MemberProfile> => {
    await initDatabase();
    const store = readWebStore();
    const list = normalizeProfiles(store.profiles);
    const id = input.id?.trim() || createId('prof');
    const existingIdx = list.findIndex((p) => p.id === id);
    const saved: MemberProfile = {
      id,
      name: input.name.trim() || '新成员',
      relation: input.relation?.trim() || '',
      avatarColor:
        input.avatarColor?.trim() || PROFILE_AVATAR_COLORS[list.length % PROFILE_AVATAR_COLORS.length],
      createdAt:
        input.createdAt ?? (existingIdx >= 0 ? list[existingIdx].createdAt : new Date().toISOString()),
    };
    if (existingIdx >= 0) {
      list[existingIdx] = saved;
    } else {
      list.push(saved);
    }
    store.profiles = list;
    writeWebStore(store);
    return saved;
  },

  deleteProfile: async (id: string): Promise<void> => {
    await initDatabase();
    if (id === DEFAULT_PROFILE_ID) {
      throw new Error('默认「本人」档案不可删除');
    }
    const store = readWebStore();
    const profiles = normalizeProfiles(store.profiles).filter((p) => p.id !== id);
    store.profiles = profiles.length > 0 ? profiles : [buildDefaultSelfProfile()];
    const deletedPlanIds = new Set(
      store.medications
        .filter((m) => normalizeProfileId(m.profileId) === id)
        .map((m) => m.id)
    );
    store.reports = store.reports.filter((r) => normalizeProfileId(r.profileId) !== id);
    store.medications = store.medications.filter((m) => normalizeProfileId(m.profileId) !== id);
    store.medicationLogs = store.medicationLogs.filter((l) => !deletedPlanIds.has(l.planId));
    store.events = (store.events ?? []).filter((e) => normalizeProfileId(e.profileId) !== id);
    store.healthLogs = (store.healthLogs ?? []).filter(
      (h) => normalizeProfileId(h.profileId) !== id
    );
    store.treatmentCourses = (store.treatmentCourses ?? []).filter(
      (c) => normalizeProfileId(c.profileId) !== id
    );
    if (store.settings.recheck_plans) {
      try {
        const plans = normalizeRecheckPlans(JSON.parse(store.settings.recheck_plans)).filter(
          (p) => normalizeProfileId(p.profileId) !== id
        );
        store.settings.recheck_plans = JSON.stringify(plans);
      } catch {
        // ignore invalid json
      }
    }
    if (store.settings.active_profile_id === id) {
      store.settings.active_profile_id = DEFAULT_PROFILE_ID;
    }
    writeWebStore(store);
  },

  getActiveProfileId: async (): Promise<string> => {
    await initDatabase();
    const store = readWebStore();
    const profiles = normalizeProfiles(store.profiles);
    const activeId = store.settings.active_profile_id || DEFAULT_PROFILE_ID;
    return profiles.some((p) => p.id === activeId) ? activeId : DEFAULT_PROFILE_ID;
  },

  setActiveProfileId: async (id: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    const profiles = normalizeProfiles(store.profiles);
    const nextId = profiles.some((p) => p.id === id) ? id : DEFAULT_PROFILE_ID;
    store.settings.active_profile_id = nextId;
    writeWebStore(store);
  },

  seedDemoData: async () => {
    const seed = buildSeedData();
    const store = readWebStore();
    const existingIds = new Set(store.reports.map((r) => r.id));
    for (const r of seed.reports) {
      if (!existingIds.has(r.id)) store.reports.push(r);
    }
    const existingMedIds = new Set(store.medications.map((m) => m.id));
    for (const m of seed.medications) {
      if (!existingMedIds.has(m.id)) store.medications.push(m);
    }
    store.settings.has_seeded = '1';
    writeWebStore(store);
  },

  listReports: async (profileId?: string): Promise<ReportWithValues[]> => {
    await initDatabase();
    const store = readWebStore();
    const normalized = store.reports.map((r) => ({
      ...r,
      profileId: normalizeProfileId(r.profileId),
      reportType: resolveSavedReportType(r.reportType, r.values ?? []),
      pinned: Boolean(r.pinned),
      treatmentStage: r.treatmentStage ?? '',
      attachments: Array.isArray(r.attachments) ? r.attachments : [],
    }));
    return filterByProfile(normalized, profileId).sort(
      (a, b) => b.reportDate.localeCompare(a.reportDate) || b.createdAt.localeCompare(a.createdAt)
    );
  },

  saveReportWithValues: async (
    input: Omit<ReportRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    values: ReportValueInput[]
  ): Promise<ReportWithValues> => {
    await initDatabase();
    const fullReport = normalizeReportForSave(input, values);
    const store = readWebStore();
    const idx = store.reports.findIndex((r) => r.id === fullReport.id);
    if (idx >= 0) {
      store.reports[idx] = fullReport;
    } else {
      store.reports.unshift(fullReport);
    }
    writeWebStore(store);
    return fullReport;
  },

  setReportPinned: async (id: string, pinned: boolean): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    const target = store.reports.find((r) => r.id === id);
    if (target) {
      target.pinned = Boolean(pinned);
      writeWebStore(store);
    }
  },

  deleteReport: async (id: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.reports = store.reports.filter((r) => r.id !== id);
    writeWebStore(store);
  },

  listMedications: async (profileId?: string): Promise<MedicationPlan[]> => {
    await initDatabase();
    const store = readWebStore();
    const normalized = store.medications.map((m) => ({
      ...m,
      profileId: normalizeProfileId(m.profileId),
      scheduleType: (m.scheduleType ?? 'daily') as MedicationScheduleType,
      weekdays: Array.isArray(m.weekdays) ? m.weekdays : [],
      mealTag: m.mealTag ?? 'none',
      holdBeforeBloodDraw: Boolean(m.holdBeforeBloodDraw),
      doseHistory: normalizeDoseHistory(m.doseHistory),
    }));
    return filterByProfile(normalized, profileId).sort(
      (a, b) => Number(b.active) - Number(a.active) || b.createdAt.localeCompare(a.createdAt)
    );
  },

  saveMedication: async (
    input: Omit<MedicationPlan, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<MedicationPlan> => {
    await initDatabase();
    const scheduleType: MedicationScheduleType = input.scheduleType ?? 'daily';
    const intervalDays =
      scheduleType === 'interval_days'
        ? Math.max(1, Math.round(input.intervalDays ?? 2))
        : undefined;
    const weekdays =
      scheduleType === 'weekdays'
        ? [...(input.weekdays ?? [])].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b)
        : [];
    const cycleTakeDays =
      scheduleType === 'cycle_days'
        ? Math.max(1, Math.round(input.cycleTakeDays ?? 14))
        : undefined;
    const cycleRestDays =
      scheduleType === 'cycle_days'
        ? Math.max(1, Math.round(input.cycleRestDays ?? 14))
        : undefined;
    const dosePerTimeClean: Record<string, number> = {};
    if (input.dosePerTime) {
      for (const t of input.timesOfDay) {
        const val = input.dosePerTime[t];
        if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
          dosePerTimeClean[t] = roundStockQty(val);
        }
      }
    }
    const plan: MedicationPlan = {
      ...input,
      profileId: normalizeProfileId(input.profileId),
      dosePerTime: Object.keys(dosePerTimeClean).length > 0 ? dosePerTimeClean : undefined,
      scheduleType,
      intervalDays,
      weekdays,
      cycleTakeDays,
      cycleRestDays,
      mealTag: input.mealTag ?? 'none',
      holdBeforeBloodDraw: Boolean(input.holdBeforeBloodDraw),
      doseHistory: normalizeDoseHistory(input.doseHistory),
      stockTrackingEnabled: Boolean(input.stockTrackingEnabled),
      stockQuantity:
        typeof input.stockQuantity === 'number' && Number.isFinite(input.stockQuantity)
          ? Math.max(0, roundStockQty(input.stockQuantity))
          : null,
      stockUnit: input.stockUnit?.trim() || '片',
      doseAmountPerIntake:
        typeof input.doseAmountPerIntake === 'number' &&
        Number.isFinite(input.doseAmountPerIntake) &&
        input.doseAmountPerIntake > 0
          ? roundStockQty(input.doseAmountPerIntake)
          : null,
      stockLowThresholdDays:
        typeof input.stockLowThresholdDays === 'number' &&
        Number.isFinite(input.stockLowThresholdDays) &&
        input.stockLowThresholdDays >= 0
          ? Math.min(15, Math.round(input.stockLowThresholdDays))
          : 3,
      stockUpdatedAt: input.stockUpdatedAt ?? null,
      stockNotificationId: input.stockNotificationId ?? null,
      id: input.id ?? createId('med'),
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    const store = readWebStore();
    const idx = store.medications.findIndex((m) => m.id === plan.id);
    if (idx >= 0) {
      store.medications[idx] = plan;
    } else {
      store.medications.unshift(plan);
    }
    writeWebStore(store);
    return plan;
  },

  deleteMedication: async (id: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.medications = store.medications.filter((m) => m.id !== id);
    store.medicationLogs = store.medicationLogs.filter((l) => l.planId !== id);
    writeWebStore(store);
  },

  getLogsForDate: async (dateStr: string): Promise<MedicationLog[]> => {
    await initDatabase();
    return readWebStore().medicationLogs.filter((l) => l.dateStr === dateStr);
  },

  getLogsForDateRange: async (startDateStr: string, endDateStr: string): Promise<MedicationLog[]> => {
    await initDatabase();
    return readWebStore().medicationLogs.filter(
      (l) => l.dateStr >= startDateStr && l.dateStr <= endDateStr
    );
  },

  getAllLogs: async (): Promise<MedicationLog[]> => {
    await initDatabase();
    return readWebStore().medicationLogs;
  },

  toggleDoseLog: async (
    planId: string,
    dateStr: string,
    scheduledTime: string
  ): Promise<boolean> => {
    await initDatabase();
    const store = readWebStore();
    const existingIdx = store.medicationLogs.findIndex(
      (l) => l.planId === planId && l.dateStr === dateStr && l.scheduledTime === scheduledTime
    );
    const existing = existingIdx >= 0 ? store.medicationLogs[existingIdx] : null;
    const nextTaken = !existing;
    if (existingIdx >= 0) {
      store.medicationLogs.splice(existingIdx, 1);
    } else {
      store.medicationLogs.push({
        id: createId('log'),
        planId,
        dateStr,
        scheduledTime,
        takenAt: new Date().toISOString(),
        status: 'taken',
      });
    }

    const wasTaken = existing?.status === 'taken';
    if (wasTaken !== nextTaken) {
      applyWebMedicationStockDelta(store, planId, scheduledTime, nextTaken);
    }

    writeWebStore(store);
    return nextTaken;
  },

  setDoseLogStatus: async (
    planId: string,
    dateStr: string,
    scheduledTime: string,
    status: MedicationDoseStatus
  ): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    const existing = store.medicationLogs.find(
      (l) => l.planId === planId && l.dateStr === dateStr && l.scheduledTime === scheduledTime
    );
    const wasTaken = existing?.status === 'taken';
    const isNowTaken = status === 'taken';

    store.medicationLogs = store.medicationLogs.filter(
      (l) => !(l.planId === planId && l.dateStr === dateStr && l.scheduledTime === scheduledTime)
    );
    if (status !== 'none') {
      store.medicationLogs.push({
        id: createId('log'),
        planId,
        dateStr,
        scheduledTime,
        takenAt: new Date().toISOString(),
        status,
      });
    }

    if (wasTaken !== isNowTaken) {
      applyWebMedicationStockDelta(store, planId, scheduledTime, isNowTaken);
    }

    writeWebStore(store);
  },

  getAISettings: async (): Promise<AISettings> => {
    await initDatabase();
    const raw = readWebStore().settings.ai_settings;
    if (!raw) return { ...DEFAULT_AI_SETTINGS };
    try {
      return normalizeAISettings(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_AI_SETTINGS };
    }
  },

  saveAISettings: async (settings: AISettings): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.settings.ai_settings = JSON.stringify(settings);
    writeWebStore(store);
  },

  getAlertRules: async (): Promise<IndicatorAlertRule[]> => {
    await initDatabase();
    const raw = readWebStore().settings.alert_rules;
    if (!raw) return DEFAULT_INDICATOR_ALERT_RULES.map((r) => ({ ...r }));
    try {
      return normalizeAlertRules(JSON.parse(raw));
    } catch {
      return DEFAULT_INDICATOR_ALERT_RULES.map((r) => ({ ...r }));
    }
  },

  saveAlertRules: async (rules: IndicatorAlertRule[]): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.settings.alert_rules = JSON.stringify(normalizeAlertRules(rules));
    writeWebStore(store);
  },

  getRecheckPlans: async (): Promise<RecheckPlan[]> => {
    await initDatabase();
    const store = readWebStore();
    const raw = store.settings.recheck_plans;
    if (raw) {
      try {
        return normalizeRecheckPlans(JSON.parse(raw));
      } catch {
        return [];
      }
    }
    const legacyRaw = store.settings.recheck_reminder;
    if (!legacyRaw) return [];
    try {
      const legacy = JSON.parse(legacyRaw) as RecheckReminderConfig;
      const migrated = migrateLegacyRecheckReminder(legacy);
      if (migrated.length > 0) {
        store.settings.recheck_plans = JSON.stringify(migrated);
        writeWebStore(store);
      }
      return migrated;
    } catch {
      return [];
    }
  },

  saveRecheckPlans: async (plans: RecheckPlan[]): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.settings.recheck_plans = JSON.stringify(normalizeRecheckPlans(plans));
    writeWebStore(store);
  },

  getCustomIndicators: async (): Promise<CustomIndicatorDef[]> => {
    await initDatabase();
    const raw = readWebStore().settings.custom_indicators;
    if (!raw) return [];
    try {
      return normalizeCustomIndicators(JSON.parse(raw));
    } catch {
      return [];
    }
  },

  saveCustomIndicators: async (items: CustomIndicatorDef[]): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.settings.custom_indicators = JSON.stringify(normalizeCustomIndicators(items));
    writeWebStore(store);
  },

  getBiometricLockEnabled: async (): Promise<boolean> => {
    await initDatabase();
    return readWebStore().settings.biometric_lock_enabled === '1';
  },

  setBiometricLockEnabled: async (enabled: boolean): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.settings.biometric_lock_enabled = enabled ? '1' : '0';
    writeWebStore(store);
  },

  listEvents: async (profileId?: string): Promise<HealthEvent[]> => {
    await initDatabase();
    const events = (readWebStore().events ?? []).map((e) => ({
      ...e,
      profileId: normalizeProfileId(e.profileId),
      icon: e.icon || DEFAULT_EVENT_ICON,
      color: e.color || DEFAULT_EVENT_COLOR,
      pinned: Boolean(e.pinned),
    }));
    return filterByProfile(events, profileId).sort(
      (a, b) =>
        Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
        b.eventDate.localeCompare(a.eventDate) ||
        b.createdAt.localeCompare(a.createdAt)
    );
  },

  saveEvent: async (
    input: Omit<HealthEvent, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<HealthEvent> => {
    await initDatabase();
    const ev: HealthEvent = {
      id: input.id ?? createId('evt'),
      profileId: normalizeProfileId(input.profileId),
      title: input.title.trim(),
      eventDate: input.eventDate.trim(),
      note: input.note.trim(),
      icon: input.icon?.trim() || DEFAULT_EVENT_ICON,
      color: input.color?.trim() || DEFAULT_EVENT_COLOR,
      pinned: Boolean(input.pinned),
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    const store = readWebStore();
    const list = store.events ?? [];
    const idx = list.findIndex((item) => item.id === ev.id);
    if (idx >= 0) {
      list[idx] = ev;
    } else {
      list.unshift(ev);
    }
    store.events = list;
    writeWebStore(store);
    return ev;
  },

  deleteEvent: async (id: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.events = (store.events ?? []).filter((e) => e.id !== id);
    writeWebStore(store);
  },

  listHealthLogs: async (profileId?: string): Promise<DailyHealthLog[]> => {
    await initDatabase();
    const logs = (readWebStore().healthLogs ?? []).map((h) => normalizeHealthLog(h));
    return filterByProfile(logs, profileId).sort(
      (a, b) => b.dateStr.localeCompare(a.dateStr) || b.createdAt.localeCompare(a.createdAt)
    );
  },

  saveHealthLog: async (
    input: Omit<DailyHealthLog, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<DailyHealthLog> => {
    await initDatabase();
    const saved = normalizeHealthLog(input);
    const store = readWebStore();
    const list = store.healthLogs ?? [];
    const idx = list.findIndex((item) => item.id === saved.id);
    if (idx >= 0) {
      list[idx] = saved;
    } else {
      list.unshift(saved);
    }
    store.healthLogs = list;
    writeWebStore(store);
    return saved;
  },

  deleteHealthLog: async (id: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.healthLogs = (store.healthLogs ?? []).filter((h) => h.id !== id);
    writeWebStore(store);
  },

  listFluidIoLogs: async (profileId?: string): Promise<FluidIoLog[]> => {
    await initDatabase();
    const logs = (readWebStore().fluidIoLogs ?? []).map((item) => normalizeFluidIoLog(item));
    return filterByProfile(logs, profileId).sort(
      (a, b) =>
        b.recordedDate.localeCompare(a.recordedDate) ||
        b.recordedTime.localeCompare(a.recordedTime) ||
        b.createdAt.localeCompare(a.createdAt)
    );
  },

  saveFluidIoLog: async (
    input: Omit<FluidIoLog, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<FluidIoLog> => {
    await initDatabase();
    const saved = normalizeFluidIoLog(input);
    const store = readWebStore();
    const list = store.fluidIoLogs ?? [];
    const idx = list.findIndex((item) => item.id === saved.id);
    if (idx >= 0) {
      list[idx] = saved;
    } else {
      list.unshift(saved);
    }
    const retention = normalizeIoRetentionDays(store.settings.io_retention_days);
    store.fluidIoLogs = pruneFluidIoLogs(list, retention);
    writeWebStore(store);
    return saved;
  },

  deleteFluidIoLog: async (id: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.fluidIoLogs = (store.fluidIoLogs ?? []).filter((item) => item.id !== id);
    writeWebStore(store);
  },

  clearFluidIoLogs: async (profileId?: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    if (profileId) {
      const target = normalizeProfileId(profileId);
      store.fluidIoLogs = (store.fluidIoLogs ?? []).filter(
        (item) => normalizeProfileId(item.profileId) !== target
      );
    } else {
      store.fluidIoLogs = [];
    }
    writeWebStore(store);
  },

  getIoRetentionDays: async (): Promise<IoRetentionDays> => {
    await initDatabase();
    return normalizeIoRetentionDays(readWebStore().settings.io_retention_days);
  },

  setIoRetentionDays: async (days: IoRetentionDays): Promise<void> => {
    await initDatabase();
    const normalized = normalizeIoRetentionDays(days);
    const store = readWebStore();
    store.settings.io_retention_days = String(normalized);
    if (Array.isArray(store.fluidIoLogs)) {
      store.fluidIoLogs = pruneFluidIoLogs(
        store.fluidIoLogs.map((item) => normalizeFluidIoLog(item)),
        normalized
      );
    }
    writeWebStore(store);
  },

  getIoCardCollapsed: async (): Promise<boolean> => {
    await initDatabase();
    return readWebStore().settings.io_card_collapsed === '1';
  },

  setIoCardCollapsed: async (collapsed: boolean): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.settings.io_card_collapsed = collapsed ? '1' : '0';
    writeWebStore(store);
  },

  getMedicationTimePresets: async (): Promise<string[]> => {
    await initDatabase();
    const raw = readWebStore().settings.medication_time_presets;
    if (!raw) return [...DEFAULT_MEDICATION_TIME_PRESETS];
    try {
      return normalizeMedicationTimePresets(JSON.parse(raw));
    } catch {
      return [...DEFAULT_MEDICATION_TIME_PRESETS];
    }
  },

  setMedicationTimePresets: async (times: string[]): Promise<void> => {
    await initDatabase();
    const normalized = normalizeMedicationTimePresets(times);
    const store = readWebStore();
    store.settings.medication_time_presets = JSON.stringify(normalized);
    writeWebStore(store);
  },

  listTreatmentCourses: async (profileId?: string): Promise<TreatmentCourse[]> => {
    await initDatabase();
    const courses = (readWebStore().treatmentCourses ?? []).map((c) => normalizeTreatmentCourse(c));
    return filterByProfile(courses, profileId).sort(
      (a, b) => b.startDate.localeCompare(a.startDate) || b.createdAt.localeCompare(a.createdAt)
    );
  },

  saveTreatmentCourse: async (
    input: Omit<TreatmentCourse, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<TreatmentCourse> => {
    await initDatabase();
    const saved = normalizeTreatmentCourse(input);
    const store = readWebStore();
    const list = store.treatmentCourses ?? [];
    const idx = list.findIndex((item) => item.id === saved.id);
    if (idx >= 0) {
      list[idx] = saved;
    } else {
      list.unshift(saved);
    }
    store.treatmentCourses = list;
    writeWebStore(store);
    return saved;
  },

  deleteTreatmentCourse: async (id: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.treatmentCourses = (store.treatmentCourses ?? []).filter((c) => c.id !== id);
    writeWebStore(store);
  },

  replaceAllFromBackup: async (payload: BackupPayload): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    const profiles = normalizeProfiles(payload.profiles);
    store.profiles = profiles;
    const restoredActive =
      payload.activeProfileId && profiles.some((p) => p.id === payload.activeProfileId)
        ? payload.activeProfileId
        : DEFAULT_PROFILE_ID;
    store.settings.active_profile_id = restoredActive;
    store.reports = payload.reports.map((r) => ({
      ...r,
      profileId: normalizeProfileId(r.profileId),
      reportType: resolveSavedReportType(r.reportType, r.values ?? []),
      pinned: Boolean(r.pinned),
      treatmentStage: r.treatmentStage ?? '',
      attachments: Array.isArray(r.attachments) ? r.attachments : [],
    }));
    store.medications = payload.medications.map((m) => ({
      ...m,
      profileId: normalizeProfileId(m.profileId),
      doseHistory: normalizeDoseHistory(m.doseHistory),
    }));
    store.medicationLogs = Array.isArray(payload.medicationLogs) ? payload.medicationLogs : [];
    store.events = Array.isArray(payload.events)
      ? payload.events.map((e) => ({
          ...e,
          profileId: normalizeProfileId(e.profileId),
          icon: e.icon || DEFAULT_EVENT_ICON,
          color: e.color || DEFAULT_EVENT_COLOR,
          pinned: Boolean(e.pinned),
        }))
      : [];
    store.healthLogs = Array.isArray(payload.healthLogs)
      ? payload.healthLogs.map((h) => normalizeHealthLog(h))
      : [];
    const restoredRetention =
      payload.ioRetentionDays !== undefined
        ? normalizeIoRetentionDays(payload.ioRetentionDays)
        : normalizeIoRetentionDays(store.settings.io_retention_days);
    if (payload.ioRetentionDays !== undefined) {
      store.settings.io_retention_days = String(restoredRetention);
    }
    store.fluidIoLogs = Array.isArray(payload.fluidIoLogs)
      ? pruneFluidIoLogs(
          payload.fluidIoLogs.map((item) => normalizeFluidIoLog(item)),
          restoredRetention
        )
      : [];
    store.treatmentCourses = Array.isArray(payload.treatmentCourses)
      ? payload.treatmentCourses
          .map((c) => normalizeTreatmentCourse(c))
          .filter((c) => Boolean(c.regimenName))
      : [];
    if (Array.isArray(payload.customIndicators)) {
      store.settings.custom_indicators = JSON.stringify(
        normalizeCustomIndicators(payload.customIndicators)
      );
    }
    if (Array.isArray(payload.alertRules)) {
      store.settings.alert_rules = JSON.stringify(normalizeAlertRules(payload.alertRules));
    }
    if (Array.isArray(payload.recheckPlans)) {
      store.settings.recheck_plans = JSON.stringify(
        normalizeRecheckPlans(payload.recheckPlans).map((p) => ({
          ...p,
          notificationId: null,
        }))
      );
    } else if (payload.recheckReminder) {
      const migrated = migrateLegacyRecheckReminder({
        ...normalizeRecheckReminder(payload.recheckReminder),
        notificationId: null,
      });
      store.settings.recheck_plans = JSON.stringify(migrated);
    }
    writeWebStore(store);
  },

  clearAllData: async (): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.profiles = [buildDefaultSelfProfile()];
    store.settings.active_profile_id = DEFAULT_PROFILE_ID;
    store.settings.recheck_plans = JSON.stringify([]);
    store.settings.custom_indicators = JSON.stringify([]);
    store.settings.medication_time_presets = JSON.stringify(DEFAULT_MEDICATION_TIME_PRESETS);
    store.reports = [];
    store.medications = [];
    store.medicationLogs = [];
    store.events = [];
    store.healthLogs = [];
    store.fluidIoLogs = [];
    store.treatmentCourses = [];
    writeWebStore(store);
  },
};
