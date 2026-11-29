import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_INDICATOR_ALERT_RULES,
  type StorageDriver,
  buildSeedData,
  createId,
  migrateLegacyRecheckReminder,
  normalizeAlertRules,
  normalizeRecheckPlans,
  normalizeRecheckReminder,
  normalizeReportForSave,
} from '@/db/shared';
import type {
  AISettings,
  BackupPayload,
  HealthEvent,
  IndicatorAlertRule,
  MedicationLog,
  MedicationPlan,
  RecheckPlan,
  RecheckReminderConfig,
  ReportRecord,
  ReportValueInput,
  ReportWithValues,
} from '@/types/domain';

const WEB_STORAGE_KEY = 'blood_care_local_store_v1';

interface WebStore {
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  medicationLogs: MedicationLog[];
  events?: HealthEvent[];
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
  if (!store.settings.has_seeded) {
    const seed = buildSeedData();
    store.reports = seed.reports;
    store.medications = seed.medications;
    store.medicationLogs = seed.logs;
    store.settings.has_seeded = '1';
    writeWebStore(store);
  }
}

export const storageDriver: StorageDriver = {
  initDatabase,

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

  listReports: async (): Promise<ReportWithValues[]> => {
    await initDatabase();
    const store = readWebStore();
    return [...store.reports].sort(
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

  deleteReport: async (id: string): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.reports = store.reports.filter((r) => r.id !== id);
    writeWebStore(store);
  },

  listMedications: async (): Promise<MedicationPlan[]> => {
    await initDatabase();
    const store = readWebStore();
    return [...store.medications].sort(
      (a, b) => Number(b.active) - Number(a.active) || b.createdAt.localeCompare(a.createdAt)
    );
  },

  saveMedication: async (
    input: Omit<MedicationPlan, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<MedicationPlan> => {
    await initDatabase();
    const plan: MedicationPlan = {
      ...input,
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
    if (existingIdx >= 0) {
      store.medicationLogs.splice(existingIdx, 1);
      writeWebStore(store);
      return false;
    }
    store.medicationLogs.push({
      id: createId('log'),
      planId,
      dateStr,
      scheduledTime,
      takenAt: new Date().toISOString(),
      status: 'taken',
    });
    writeWebStore(store);
    return true;
  },

  getAISettings: async (): Promise<AISettings> => {
    await initDatabase();
    const raw = readWebStore().settings.ai_settings;
    if (!raw) return DEFAULT_AI_SETTINGS;
    try {
      return { ...DEFAULT_AI_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return DEFAULT_AI_SETTINGS;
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

  listEvents: async (): Promise<HealthEvent[]> => {
    await initDatabase();
    const events = readWebStore().events ?? [];
    return [...events].sort(
      (a, b) => b.eventDate.localeCompare(a.eventDate) || b.createdAt.localeCompare(a.createdAt)
    );
  },

  saveEvent: async (
    input: Omit<HealthEvent, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<HealthEvent> => {
    await initDatabase();
    const ev: HealthEvent = {
      id: input.id ?? createId('evt'),
      title: input.title.trim(),
      eventDate: input.eventDate.trim(),
      note: input.note.trim(),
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

  replaceAllFromBackup: async (payload: BackupPayload): Promise<void> => {
    await initDatabase();
    const store = readWebStore();
    store.reports = payload.reports;
    store.medications = payload.medications;
    store.medicationLogs = Array.isArray(payload.medicationLogs) ? payload.medicationLogs : [];
    store.events = Array.isArray(payload.events) ? payload.events : [];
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
    store.reports = [];
    store.medications = [];
    store.medicationLogs = [];
    store.events = [];
    writeWebStore(store);
  },
};
