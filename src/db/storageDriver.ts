import * as SQLite from 'expo-sqlite';

import { computeFlag } from '@/constants/cbcIndicators';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_INDICATOR_ALERT_RULES,
  type StorageDriver,
  buildSeedData,
  createId,
  getDoseAmountForTime,
  migrateLegacyRecheckReminder,
  normalizeAlertRules,
  normalizeRecheckPlans,
  normalizeRecheckReminder,
  normalizeReportForSave,
  roundStockQty,
} from '@/db/shared';
import type {
  AISettings,
  BackupPayload,
  HealthEvent,
  IndicatorAlertRule,
  MedicationDoseStatus,
  MedicationLog,
  MedicationPlan,
  MedicationScheduleType,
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
        `INSERT OR REPLACE INTO medications (id, name, dosage, frequency_label, times_json, schedule_type, interval_days, weekdays_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at, stock_tracking_enabled, stock_quantity, stock_unit, dose_amount_per_intake, stock_low_threshold_days, stock_updated_at, stock_notification_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        med.id,
        med.name,
        med.dosage,
        med.frequencyLabel,
        JSON.stringify(med.timesOfDay),
        med.scheduleType ?? 'daily',
        med.intervalDays ?? null,
        JSON.stringify(med.weekdays ?? []),
        med.reminderEnabled ? 1 : 0,
        JSON.stringify(med.notificationIds),
        med.startDate,
        med.endDate,
        med.note,
        med.active ? 1 : 0,
        med.createdAt,
        med.stockTrackingEnabled ? 1 : 0,
        med.stockQuantity ?? null,
        med.stockUnit ?? '片',
        med.doseAmountPerIntake ?? null,
        med.stockLowThresholdDays ?? 3,
        med.stockUpdatedAt ?? null,
        med.stockNotificationId ?? null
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
        schedule_type TEXT NOT NULL DEFAULT 'daily',
        interval_days INTEGER,
        weekdays_json TEXT NOT NULL DEFAULT '[]',
        reminder_enabled INTEGER NOT NULL DEFAULT 0,
        notification_ids_json TEXT NOT NULL DEFAULT '[]',
        start_date TEXT NOT NULL,
        end_date TEXT,
        note TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        stock_tracking_enabled INTEGER NOT NULL DEFAULT 0,
        stock_quantity REAL,
        stock_unit TEXT NOT NULL DEFAULT '片',
        dose_amount_per_intake REAL,
        stock_low_threshold_days INTEGER NOT NULL DEFAULT 3,
        stock_updated_at TEXT,
        stock_notification_id TEXT,
        dose_per_time_json TEXT NOT NULL DEFAULT '{}'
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

    const medColumns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(medications)`);
    const medColSet = new Set(medColumns.map((c) => c.name));
    if (!medColSet.has('schedule_type')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN schedule_type TEXT NOT NULL DEFAULT 'daily';`
      );
    }
    if (!medColSet.has('interval_days')) {
      await db.execAsync(`ALTER TABLE medications ADD COLUMN interval_days INTEGER;`);
    }
    if (!medColSet.has('weekdays_json')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN weekdays_json TEXT NOT NULL DEFAULT '[]';`
      );
    }
    if (!medColSet.has('stock_tracking_enabled')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN stock_tracking_enabled INTEGER NOT NULL DEFAULT 0;`
      );
    }
    if (!medColSet.has('stock_quantity')) {
      await db.execAsync(`ALTER TABLE medications ADD COLUMN stock_quantity REAL;`);
    }
    if (!medColSet.has('stock_unit')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN stock_unit TEXT NOT NULL DEFAULT '片';`
      );
    }
    if (!medColSet.has('dose_amount_per_intake')) {
      await db.execAsync(`ALTER TABLE medications ADD COLUMN dose_amount_per_intake REAL;`);
    }
    if (!medColSet.has('stock_low_threshold_days')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN stock_low_threshold_days INTEGER NOT NULL DEFAULT 3;`
      );
    }
    if (!medColSet.has('stock_updated_at')) {
      await db.execAsync(`ALTER TABLE medications ADD COLUMN stock_updated_at TEXT;`);
    }
    if (!medColSet.has('stock_notification_id')) {
      await db.execAsync(`ALTER TABLE medications ADD COLUMN stock_notification_id TEXT;`);
    }
    if (!medColSet.has('dose_per_time_json')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN dose_per_time_json TEXT NOT NULL DEFAULT '{}';`
      );
    }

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
      schedule_type: string | null;
      interval_days: number | null;
      weekdays_json: string | null;
      reminder_enabled: number;
      notification_ids_json: string;
      start_date: string;
      end_date: string | null;
      note: string;
      active: number;
      created_at: string;
      stock_tracking_enabled: number | null;
      stock_quantity: number | null;
      stock_unit: string | null;
      dose_amount_per_intake: number | null;
      stock_low_threshold_days: number | null;
      stock_updated_at: string | null;
      stock_notification_id: string | null;
      dose_per_time_json: string | null;
    }>(`SELECT * FROM medications ORDER BY active DESC, created_at DESC`);

    return rows.map((row) => {
      const scheduleType: MedicationScheduleType =
        row.schedule_type === 'interval_days' || row.schedule_type === 'weekdays'
          ? row.schedule_type
          : 'daily';
      let weekdays: number[] = [];
      try {
        const parsed = JSON.parse(row.weekdays_json ?? '[]');
        if (Array.isArray(parsed)) {
          weekdays = parsed.filter((d): d is number => typeof d === 'number' && d >= 0 && d <= 6);
        }
      } catch {
        weekdays = [];
      }
      let dosePerTime: Record<string, number> | undefined;
      try {
        const parsed = JSON.parse(row.dose_per_time_json ?? '{}');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const clean: Record<string, number> = {};
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
              clean[k] = roundStockQty(v);
            }
          }
          if (Object.keys(clean).length > 0) dosePerTime = clean;
        }
      } catch {
        dosePerTime = undefined;
      }
      return {
        id: row.id,
        name: row.name,
        dosage: row.dosage,
        frequencyLabel: row.frequency_label,
        timesOfDay: JSON.parse(row.times_json) as string[],
        dosePerTime,
        scheduleType,
        intervalDays: row.interval_days ?? undefined,
        weekdays,
        reminderEnabled: Boolean(row.reminder_enabled),
        notificationIds: JSON.parse(row.notification_ids_json) as string[],
        startDate: row.start_date,
        endDate: row.end_date,
        note: row.note,
        active: Boolean(row.active),
        createdAt: row.created_at,
        stockTrackingEnabled: Boolean(row.stock_tracking_enabled),
        stockQuantity: row.stock_quantity ?? null,
        stockUnit: row.stock_unit ?? '片',
        doseAmountPerIntake: row.dose_amount_per_intake ?? null,
        stockLowThresholdDays: row.stock_low_threshold_days ?? 3,
        stockUpdatedAt: row.stock_updated_at ?? null,
        stockNotificationId: row.stock_notification_id ?? null,
      };
    });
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
      dosePerTime: Object.keys(dosePerTimeClean).length > 0 ? dosePerTimeClean : undefined,
      scheduleType,
      intervalDays,
      weekdays,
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
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO medications (id, name, dosage, frequency_label, times_json, schedule_type, interval_days, weekdays_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at, stock_tracking_enabled, stock_quantity, stock_unit, dose_amount_per_intake, stock_low_threshold_days, stock_updated_at, stock_notification_id, dose_per_time_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      plan.id,
      plan.name,
      plan.dosage,
      plan.frequencyLabel,
      JSON.stringify(plan.timesOfDay),
      plan.scheduleType ?? 'daily',
      plan.intervalDays ?? null,
      JSON.stringify(plan.weekdays ?? []),
      plan.reminderEnabled ? 1 : 0,
      JSON.stringify(plan.notificationIds),
      plan.startDate,
      plan.endDate,
      plan.note,
      plan.active ? 1 : 0,
      plan.createdAt,
      plan.stockTrackingEnabled ? 1 : 0,
      plan.stockQuantity ?? null,
      plan.stockUnit ?? '片',
      plan.doseAmountPerIntake ?? null,
      plan.stockLowThresholdDays ?? 3,
      plan.stockUpdatedAt ?? null,
      plan.stockNotificationId ?? null,
      JSON.stringify(plan.dosePerTime ?? {})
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

  getLogsForDateRange: async (startDateStr: string, endDateStr: string): Promise<MedicationLog[]> => {
    await initDatabase();
    const db = await getDb();
    const rows = await db.getAllAsync<{
      id: string;
      plan_id: string;
      date_str: string;
      scheduled_time: string;
      taken_at: string;
      status: 'taken' | 'skipped';
    }>(
      `SELECT * FROM medication_logs WHERE date_str >= ? AND date_str <= ?`,
      startDateStr,
      endDateStr
    );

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
    const existing = await db.getFirstAsync<{ id: string; status: 'taken' | 'skipped' }>(
      `SELECT id, status FROM medication_logs WHERE plan_id = ? AND date_str = ? AND scheduled_time = ?`,
      planId,
      dateStr,
      scheduledTime
    );
    const nextTaken = !existing;
    if (existing) {
      await db.runAsync(`DELETE FROM medication_logs WHERE id = ?`, existing.id);
    } else {
      await db.runAsync(
        `INSERT INTO medication_logs (id, plan_id, date_str, scheduled_time, taken_at, status)
         VALUES (?, ?, ?, ?, ?, 'taken')`,
        createId('log'),
        planId,
        dateStr,
        scheduledTime,
        new Date().toISOString()
      );
    }

    const wasTaken = existing?.status === 'taken';
    if (wasTaken !== nextTaken) {
      const medRow = await db.getFirstAsync<{
        times_json: string;
        dose_per_time_json: string | null;
        stock_tracking_enabled: number | null;
        stock_quantity: number | null;
        dose_amount_per_intake: number | null;
        stock_updated_at: string | null;
      }>(
        `SELECT times_json, dose_per_time_json, stock_tracking_enabled, stock_quantity, dose_amount_per_intake, stock_updated_at FROM medications WHERE id = ?`,
        planId
      );
      if (
        medRow?.stock_tracking_enabled &&
        medRow.stock_quantity !== null &&
        (!medRow.stock_updated_at || dateStr >= medRow.stock_updated_at)
      ) {
        let parsedPerTime: Record<string, number> | undefined;
        try {
          parsedPerTime = JSON.parse(medRow.dose_per_time_json ?? '{}') as Record<string, number>;
        } catch {
          parsedPerTime = undefined;
        }
        const intakeDose = getDoseAmountForTime(
          {
            id: planId,
            name: '',
            dosage: '',
            frequencyLabel: '',
            timesOfDay: JSON.parse(medRow.times_json) as string[],
            dosePerTime: parsedPerTime,
            reminderEnabled: false,
            notificationIds: [],
            startDate: '',
            endDate: null,
            note: '',
            active: true,
            createdAt: '',
            doseAmountPerIntake: medRow.dose_amount_per_intake ?? null,
          },
          scheduledTime
        );
        const delta = nextTaken ? -intakeDose : intakeDose;
        const nextQty = Math.max(0, roundStockQty(medRow.stock_quantity + delta));
        await db.runAsync(`UPDATE medications SET stock_quantity = ? WHERE id = ?`, nextQty, planId);
      }
    }
    return nextTaken;
  },

  setDoseLogStatus: async (
    planId: string,
    dateStr: string,
    scheduledTime: string,
    status: MedicationDoseStatus
  ): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    const existing = await db.getFirstAsync<{ status: 'taken' | 'skipped' }>(
      `SELECT status FROM medication_logs WHERE plan_id = ? AND date_str = ? AND scheduled_time = ?`,
      planId,
      dateStr,
      scheduledTime
    );
    const wasTaken = existing?.status === 'taken';
    const isNowTaken = status === 'taken';

    await db.runAsync(
      `DELETE FROM medication_logs WHERE plan_id = ? AND date_str = ? AND scheduled_time = ?`,
      planId,
      dateStr,
      scheduledTime
    );
    if (status !== 'none') {
      await db.runAsync(
        `INSERT INTO medication_logs (id, plan_id, date_str, scheduled_time, taken_at, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        createId('log'),
        planId,
        dateStr,
        scheduledTime,
        new Date().toISOString(),
        status
      );
    }

    if (wasTaken !== isNowTaken) {
      const medRow = await db.getFirstAsync<{
        times_json: string;
        dose_per_time_json: string | null;
        stock_tracking_enabled: number | null;
        stock_quantity: number | null;
        dose_amount_per_intake: number | null;
        stock_updated_at: string | null;
      }>(
        `SELECT times_json, dose_per_time_json, stock_tracking_enabled, stock_quantity, dose_amount_per_intake, stock_updated_at FROM medications WHERE id = ?`,
        planId
      );
      if (
        medRow?.stock_tracking_enabled &&
        medRow.stock_quantity !== null &&
        (!medRow.stock_updated_at || dateStr >= medRow.stock_updated_at)
      ) {
        let parsedPerTime: Record<string, number> | undefined;
        try {
          parsedPerTime = JSON.parse(medRow.dose_per_time_json ?? '{}') as Record<string, number>;
        } catch {
          parsedPerTime = undefined;
        }
        const intakeDose = getDoseAmountForTime(
          {
            id: planId,
            name: '',
            dosage: '',
            frequencyLabel: '',
            timesOfDay: JSON.parse(medRow.times_json) as string[],
            dosePerTime: parsedPerTime,
            reminderEnabled: false,
            notificationIds: [],
            startDate: '',
            endDate: null,
            note: '',
            active: true,
            createdAt: '',
            doseAmountPerIntake: medRow.dose_amount_per_intake ?? null,
          },
          scheduledTime
        );
        const delta = isNowTaken ? -intakeDose : intakeDose;
        const nextQty = Math.max(0, roundStockQty(medRow.stock_quantity + delta));
        await db.runAsync(`UPDATE medications SET stock_quantity = ? WHERE id = ?`, nextQty, planId);
      }
    }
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
          `INSERT INTO medications (id, name, dosage, frequency_label, times_json, schedule_type, interval_days, weekdays_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at, stock_tracking_enabled, stock_quantity, stock_unit, dose_amount_per_intake, stock_low_threshold_days, stock_updated_at, stock_notification_id, dose_per_time_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          med.id,
          med.name,
          med.dosage,
          med.frequencyLabel,
          JSON.stringify(med.timesOfDay ?? []),
          med.scheduleType ?? 'daily',
          med.intervalDays ?? null,
          JSON.stringify(med.weekdays ?? []),
          med.reminderEnabled ? 1 : 0,
          JSON.stringify([]),
          med.startDate,
          med.endDate ?? null,
          med.note ?? '',
          med.active ? 1 : 0,
          med.createdAt ?? new Date().toISOString(),
          med.stockTrackingEnabled ? 1 : 0,
          med.stockQuantity ?? null,
          med.stockUnit ?? '片',
          med.doseAmountPerIntake ?? null,
          med.stockLowThresholdDays ?? 3,
          med.stockUpdatedAt ?? null,
          null,
          JSON.stringify(med.dosePerTime ?? {})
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
