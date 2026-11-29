import * as SQLite from 'expo-sqlite';

import { computeFlag } from '@/constants/cbcIndicators';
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
  ReportValue,
  ReportValueInput,
  ReportWithValues,
} from '@/types/domain';

const DB_NAME = 'blood_care.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let initPromise: Promise<void> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync(DB_NAME);
  }
  return dbPromise;
}

async function seedDemoData(): Promise<void> {
  const seed = buildSeedData();
  const db = await getDb();

  await db.withTransactionAsync(async () => {
    for (const report of seed.reports) {
      await db.runAsync(
        `INSERT OR REPLACE INTO reports (id, report_date, hospital_name, patient_note, source_type, source_file_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        report.id,
        report.reportDate,
        report.hospitalName,
        report.patientNote,
        report.sourceType,
        report.sourceFileName,
        report.createdAt
      );
      await db.runAsync(`DELETE FROM report_values WHERE report_id = ?`, report.id);
      for (const val of report.values) {
        await db.runAsync(
          `INSERT INTO report_values (id, report_id, indicator_code, indicator_name, value, unit, ref_low, ref_high, flag)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          val.id,
          report.id,
          val.indicatorCode,
          val.indicatorName,
          val.value,
          val.unit,
          val.refLow,
          val.refHigh,
          val.flag
        );
      }
    }

    for (const med of seed.medications) {
      await db.runAsync(
        `INSERT OR REPLACE INTO medications (id, name, dosage, frequency_label, times_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        med.id,
        med.name,
        med.dosage,
        med.frequencyLabel,
        JSON.stringify(med.timesOfDay),
        med.reminderEnabled ? 1 : 0,
        JSON.stringify(med.notificationIds),
        med.startDate,
        med.endDate,
        med.note,
        med.active ? 1 : 0,
        med.createdAt
      );
    }
  });
}

async function initDatabase(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await getDb();
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY NOT NULL,
        report_date TEXT NOT NULL,
        hospital_name TEXT NOT NULL,
        patient_note TEXT NOT NULL DEFAULT '',
        source_type TEXT NOT NULL DEFAULT 'manual',
        source_file_name TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS report_values (
        id TEXT PRIMARY KEY NOT NULL,
        report_id TEXT NOT NULL,
        indicator_code TEXT NOT NULL,
        indicator_name TEXT NOT NULL,
        value REAL NOT NULL,
        unit TEXT NOT NULL,
        ref_low REAL,
        ref_high REAL,
        flag TEXT NOT NULL DEFAULT 'normal',
        FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_report_values_report_id ON report_values(report_id);
      CREATE INDEX IF NOT EXISTS idx_report_values_code ON report_values(indicator_code);

      CREATE TABLE IF NOT EXISTS medications (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        dosage TEXT NOT NULL,
        frequency_label TEXT NOT NULL,
        times_json TEXT NOT NULL,
        reminder_enabled INTEGER NOT NULL DEFAULT 0,
        notification_ids_json TEXT NOT NULL DEFAULT '[]',
        start_date TEXT NOT NULL,
        end_date TEXT,
        note TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS medication_logs (
        id TEXT PRIMARY KEY NOT NULL,
        plan_id TEXT NOT NULL,
        date_str TEXT NOT NULL,
        scheduled_time TEXT NOT NULL,
        taken_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'taken',
        FOREIGN KEY (plan_id) REFERENCES medications(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_med_logs_date ON medication_logs(date_str);

      CREATE TABLE IF NOT EXISTS health_events (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        event_date TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
    `);

    const seededRow = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'has_seeded'`
    );
    if (!seededRow) {
      await seedDemoData();
      await db.runAsync(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('has_seeded', '1')`
      );
    }
  })();

  return initPromise;
}

export const storageDriver: StorageDriver = {
  initDatabase,
  seedDemoData: async () => {
    await initDatabase();
    await seedDemoData();
  },

  listReports: async (): Promise<ReportWithValues[]> => {
    await initDatabase();
    const db = await getDb();
    const reportRows = await db.getAllAsync<{
      id: string;
      report_date: string;
      hospital_name: string;
      patient_note: string;
      source_type: ReportRecord['sourceType'];
      source_file_name: string | null;
      created_at: string;
    }>(`SELECT * FROM reports ORDER BY report_date DESC, created_at DESC`);

    const valueRows = await db.getAllAsync<{
      id: string;
      report_id: string;
      indicator_code: string;
      indicator_name: string;
      value: number;
      unit: string;
      ref_low: number | null;
      ref_high: number | null;
      flag: ReportValue['flag'];
    }>(`SELECT * FROM report_values`);

    const valuesByReport = new Map<string, ReportValue[]>();
    for (const row of valueRows) {
      const list = valuesByReport.get(row.report_id) ?? [];
      list.push({
        id: row.id,
        reportId: row.report_id,
        indicatorCode: row.indicator_code,
        indicatorName: row.indicator_name,
        value: row.value,
        unit: row.unit,
        refLow: row.ref_low,
        refHigh: row.ref_high,
        flag: row.flag,
      });
      valuesByReport.set(row.report_id, list);
    }

    return reportRows.map((row) => ({
      id: row.id,
      reportDate: row.report_date,
      hospitalName: row.hospital_name,
      patientNote: row.patient_note,
      sourceType: row.source_type,
      sourceFileName: row.source_file_name,
      createdAt: row.created_at,
      values: valuesByReport.get(row.id) ?? [],
    }));
  },

  saveReportWithValues: async (
    input: Omit<ReportRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    values: ReportValueInput[]
  ): Promise<ReportWithValues> => {
    await initDatabase();
    const fullReport = normalizeReportForSave(input, values);
    const db = await getDb();

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR REPLACE INTO reports (id, report_date, hospital_name, patient_note, source_type, source_file_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        fullReport.id,
        fullReport.reportDate,
        fullReport.hospitalName,
        fullReport.patientNote,
        fullReport.sourceType,
        fullReport.sourceFileName,
        fullReport.createdAt
      );
      await db.runAsync(`DELETE FROM report_values WHERE report_id = ?`, fullReport.id);
      for (const val of fullReport.values) {
        await db.runAsync(
          `INSERT INTO report_values (id, report_id, indicator_code, indicator_name, value, unit, ref_low, ref_high, flag)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          val.id,
          fullReport.id,
          val.indicatorCode,
          val.indicatorName,
          val.value,
          val.unit,
          val.refLow,
          val.refHigh,
          val.flag
        );
      }
    });

    return fullReport;
  },

  deleteReport: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(`DELETE FROM report_values WHERE report_id = ?`, id);
    await db.runAsync(`DELETE FROM reports WHERE id = ?`, id);
  },

  listMedications: async (): Promise<MedicationPlan[]> => {
    await initDatabase();
    const db = await getDb();
    const rows = await db.getAllAsync<{
      id: string;
      name: string;
      dosage: string;
      frequency_label: string;
      times_json: string;
      reminder_enabled: number;
      notification_ids_json: string;
      start_date: string;
      end_date: string | null;
      note: string;
      active: number;
      created_at: string;
    }>(`SELECT * FROM medications ORDER BY active DESC, created_at DESC`);

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      dosage: row.dosage,
      frequencyLabel: row.frequency_label,
      timesOfDay: JSON.parse(row.times_json) as string[],
      reminderEnabled: Boolean(row.reminder_enabled),
      notificationIds: JSON.parse(row.notification_ids_json) as string[],
      startDate: row.start_date,
      endDate: row.end_date,
      note: row.note,
      active: Boolean(row.active),
      createdAt: row.created_at,
    }));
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
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO medications (id, name, dosage, frequency_label, times_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      plan.id,
      plan.name,
      plan.dosage,
      plan.frequencyLabel,
      JSON.stringify(plan.timesOfDay),
      plan.reminderEnabled ? 1 : 0,
      JSON.stringify(plan.notificationIds),
      plan.startDate,
      plan.endDate,
      plan.note,
      plan.active ? 1 : 0,
      plan.createdAt
    );
    return plan;
  },

  deleteMedication: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(`DELETE FROM medication_logs WHERE plan_id = ?`, id);
    await db.runAsync(`DELETE FROM medications WHERE id = ?`, id);
  },

  getLogsForDate: async (dateStr: string): Promise<MedicationLog[]> => {
    await initDatabase();
    const db = await getDb();
    const rows = await db.getAllAsync<{
      id: string;
      plan_id: string;
      date_str: string;
      scheduled_time: string;
      taken_at: string;
      status: 'taken' | 'skipped';
    }>(`SELECT * FROM medication_logs WHERE date_str = ?`, dateStr);

    return rows.map((r) => ({
      id: r.id,
      planId: r.plan_id,
      dateStr: r.date_str,
      scheduledTime: r.scheduled_time,
      takenAt: r.taken_at,
      status: r.status,
    }));
  },

  getAllLogs: async (): Promise<MedicationLog[]> => {
    await initDatabase();
    const db = await getDb();
    const rows = await db.getAllAsync<{
      id: string;
      plan_id: string;
      date_str: string;
      scheduled_time: string;
      taken_at: string;
      status: 'taken' | 'skipped';
    }>(`SELECT * FROM medication_logs`);

    return rows.map((r) => ({
      id: r.id,
      planId: r.plan_id,
      dateStr: r.date_str,
      scheduledTime: r.scheduled_time,
      takenAt: r.taken_at,
      status: r.status,
    }));
  },

  toggleDoseLog: async (
    planId: string,
    dateStr: string,
    scheduledTime: string
  ): Promise<boolean> => {
    await initDatabase();
    const db = await getDb();
    const existing = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM medication_logs WHERE plan_id = ? AND date_str = ? AND scheduled_time = ?`,
      planId,
      dateStr,
      scheduledTime
    );
    if (existing) {
      await db.runAsync(`DELETE FROM medication_logs WHERE id = ?`, existing.id);
      return false;
    }
    await db.runAsync(
      `INSERT INTO medication_logs (id, plan_id, date_str, scheduled_time, taken_at, status)
       VALUES (?, ?, ?, ?, ?, 'taken')`,
      createId('log'),
      planId,
      dateStr,
      scheduledTime,
      new Date().toISOString()
    );
    return true;
  },

  getAISettings: async (): Promise<AISettings> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'ai_settings'`
    );
    if (!row) return DEFAULT_AI_SETTINGS;
    try {
      return { ...DEFAULT_AI_SETTINGS, ...JSON.parse(row.value) };
    } catch {
      return DEFAULT_AI_SETTINGS;
    }
  },

  saveAISettings: async (settings: AISettings): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('ai_settings', ?)`,
      JSON.stringify(settings)
    );
  },

  getAlertRules: async (): Promise<IndicatorAlertRule[]> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'alert_rules'`
    );
    if (!row) return DEFAULT_INDICATOR_ALERT_RULES.map((r) => ({ ...r }));
    try {
      return normalizeAlertRules(JSON.parse(row.value));
    } catch {
      return DEFAULT_INDICATOR_ALERT_RULES.map((r) => ({ ...r }));
    }
  },

  saveAlertRules: async (rules: IndicatorAlertRule[]): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('alert_rules', ?)`,
      JSON.stringify(normalizeAlertRules(rules))
    );
  },

  getRecheckPlans: async (): Promise<RecheckPlan[]> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'recheck_plans'`
    );
    if (row) {
      try {
        return normalizeRecheckPlans(JSON.parse(row.value));
      } catch {
        return [];
      }
    }
    const legacyRow = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'recheck_reminder'`
    );
    if (!legacyRow) return [];
    try {
      const legacy = JSON.parse(legacyRow.value) as RecheckReminderConfig;
      const migrated = migrateLegacyRecheckReminder(legacy);
      if (migrated.length > 0) {
        await db.runAsync(
          `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('recheck_plans', ?)`,
          JSON.stringify(migrated)
        );
      }
      return migrated;
    } catch {
      return [];
    }
  },

  saveRecheckPlans: async (plans: RecheckPlan[]): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('recheck_plans', ?)`,
      JSON.stringify(normalizeRecheckPlans(plans))
    );
  },

  listEvents: async (): Promise<HealthEvent[]> => {
    await initDatabase();
    const db = await getDb();
    const rows = await db.getAllAsync<{
      id: string;
      title: string;
      event_date: string;
      note: string;
      created_at: string;
    }>(`SELECT * FROM health_events ORDER BY event_date DESC, created_at DESC`);
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      eventDate: r.event_date,
      note: r.note,
      createdAt: r.created_at,
    }));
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
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO health_events (id, title, event_date, note, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      ev.id,
      ev.title,
      ev.eventDate,
      ev.note,
      ev.createdAt
    );
    return ev;
  },

  deleteEvent: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(`DELETE FROM health_events WHERE id = ?`, id);
  },

  replaceAllFromBackup: async (payload: BackupPayload): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync(`DELETE FROM health_events`);
      await db.runAsync(`DELETE FROM medication_logs`);
      await db.runAsync(`DELETE FROM medications`);
      await db.runAsync(`DELETE FROM report_values`);
      await db.runAsync(`DELETE FROM reports`);

      for (const report of payload.reports) {
        await db.runAsync(
          `INSERT INTO reports (id, report_date, hospital_name, patient_note, source_type, source_file_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          report.id,
          report.reportDate,
          report.hospitalName,
          report.patientNote ?? '',
          report.sourceType ?? 'manual',
          report.sourceFileName ?? null,
          report.createdAt ?? new Date().toISOString()
        );
        for (const val of report.values ?? []) {
          await db.runAsync(
            `INSERT INTO report_values (id, report_id, indicator_code, indicator_name, value, unit, ref_low, ref_high, flag)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            val.id || createId('val'),
            report.id,
            val.indicatorCode,
            val.indicatorName,
            val.value,
            val.unit,
            val.refLow ?? null,
            val.refHigh ?? null,
            val.flag ?? computeFlag(val.value, val.refLow ?? null, val.refHigh ?? null)
          );
        }
      }

      for (const med of payload.medications) {
        await db.runAsync(
          `INSERT INTO medications (id, name, dosage, frequency_label, times_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          med.id,
          med.name,
          med.dosage,
          med.frequencyLabel,
          JSON.stringify(med.timesOfDay ?? []),
          med.reminderEnabled ? 1 : 0,
          JSON.stringify(med.notificationIds ?? []),
          med.startDate,
          med.endDate ?? null,
          med.note ?? '',
          med.active ? 1 : 0,
          med.createdAt ?? new Date().toISOString()
        );
      }

      for (const log of payload.medicationLogs ?? []) {
        await db.runAsync(
          `INSERT INTO medication_logs (id, plan_id, date_str, scheduled_time, taken_at, status)
           VALUES (?, ?, ?, ?, ?, ?)`,
          log.id || createId('log'),
          log.planId,
          log.dateStr,
          log.scheduledTime,
          log.takenAt ?? new Date().toISOString(),
          log.status ?? 'taken'
        );
      }

      for (const ev of payload.events ?? []) {
        await db.runAsync(
          `INSERT INTO health_events (id, title, event_date, note, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          ev.id || createId('evt'),
          ev.title,
          ev.eventDate,
          ev.note ?? '',
          ev.createdAt ?? new Date().toISOString()
        );
      }

      if (Array.isArray(payload.alertRules)) {
        await db.runAsync(
          `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('alert_rules', ?)`,
          JSON.stringify(normalizeAlertRules(payload.alertRules))
        );
      }

      if (Array.isArray(payload.recheckPlans)) {
        const sanitized = normalizeRecheckPlans(payload.recheckPlans).map((p) => ({
          ...p,
          notificationId: null,
        }));
        await db.runAsync(
          `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('recheck_plans', ?)`,
          JSON.stringify(sanitized)
        );
      } else if (payload.recheckReminder) {
        const migrated = migrateLegacyRecheckReminder({
          ...normalizeRecheckReminder(payload.recheckReminder),
          notificationId: null,
        });
        await db.runAsync(
          `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('recheck_plans', ?)`,
          JSON.stringify(migrated)
        );
      }
    });
  },

  clearAllData: async (): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync(`DELETE FROM health_events`);
      await db.runAsync(`DELETE FROM medication_logs`);
      await db.runAsync(`DELETE FROM medications`);
      await db.runAsync(`DELETE FROM report_values`);
      await db.runAsync(`DELETE FROM reports`);
    });
  },
};
