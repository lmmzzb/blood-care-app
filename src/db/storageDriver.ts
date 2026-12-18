import * as SQLite from 'expo-sqlite';

import { computeFlag } from '@/constants/cbcIndicators';
import {
  DEFAULT_AI_SETTINGS,
  normalizeAISettings,
  DEFAULT_EVENT_COLOR,
  DEFAULT_EVENT_ICON,
  DEFAULT_INDICATOR_ALERT_RULES,
  DEFAULT_IO_RETENTION_DAYS,
  DEFAULT_MEDICATION_TIME_PRESETS,
  DEFAULT_PROFILE_ID,
  MAX_FLUID_IO_LOGS,
  PROFILE_AVATAR_COLORS,
  type StorageDriver,
  buildDefaultSelfProfile,
  buildSeedData,
  createId,
  getDoseAmountForTime,
  getIoRetentionCutoffDate,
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
  resolveSavedReportType,
  roundStockQty,
} from '@/db/shared';
import { cleanupReportAttachments } from '@/services/reportAttachments';
import type {
  AISettings,
  BackupPayload,
  CustomIndicatorDef,
  DailyHealthLog,
  FluidIoLog,
  HealthEvent,
  IndicatorAlertRule,
  IoCategory,
  IoDirection,
  IoRetentionDays,
  IoUnit,
  MedicationDoseStatus,
  MedicationLog,
  MedicationMealTag,
  MedicationPlan,
  MedicationScheduleType,
  MemberProfile,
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

const DB_NAME = 'blood_care.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let initPromise: Promise<void> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync(DB_NAME);
  }
  return dbPromise;
}

async function upsertFluidIoLogRow(
  db: SQLite.SQLiteDatabase,
  saved: FluidIoLog
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO fluid_io_logs (id, profile_id, direction, category, amount, unit, item_label, urine_appearance, stool_consistency, recorded_date, recorded_time, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    saved.id,
    normalizeProfileId(saved.profileId),
    saved.direction,
    saved.category,
    saved.amount,
    saved.unit,
    saved.itemLabel,
    saved.urineAppearance ?? null,
    saved.stoolConsistency ?? null,
    saved.recordedDate,
    saved.recordedTime,
    saved.note,
    saved.createdAt
  );
}

async function getIoRetentionDaysFromDb(db: SQLite.SQLiteDatabase): Promise<IoRetentionDays> {
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM app_settings WHERE key = 'io_retention_days'`
  );
  return row ? normalizeIoRetentionDays(row.value) : DEFAULT_IO_RETENTION_DAYS;
}

async function pruneExpiredFluidIoLogsInDb(
  db: SQLite.SQLiteDatabase,
  retentionDays: IoRetentionDays
): Promise<void> {
  const cutoff = getIoRetentionCutoffDate(retentionDays);
  await db.runAsync(`DELETE FROM fluid_io_logs WHERE recorded_date < ?`, cutoff);
  await db.runAsync(
    `DELETE FROM fluid_io_logs WHERE id NOT IN (
       SELECT id FROM fluid_io_logs ORDER BY recorded_date DESC, recorded_time DESC, created_at DESC LIMIT ?
     )`,
    MAX_FLUID_IO_LOGS
  );
}

async function seedDemoData(): Promise<void> {
  const seed = buildSeedData();
  const db = await getDb();

  await db.withTransactionAsync(async () => {
    for (const report of seed.reports) {
      await db.runAsync(
        `INSERT OR REPLACE INTO reports (id, profile_id, report_type, report_date, hospital_name, patient_note, source_type, source_file_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        report.id,
        normalizeProfileId(report.profileId),
        resolveSavedReportType(report.reportType, report.values),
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
        `INSERT OR REPLACE INTO medications (id, profile_id, name, dosage, frequency_label, times_json, schedule_type, interval_days, weekdays_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at, stock_tracking_enabled, stock_quantity, stock_unit, dose_amount_per_intake, stock_low_threshold_days, stock_updated_at, stock_notification_id, dose_per_time_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        med.id,
        normalizeProfileId(med.profileId),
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
        med.stockNotificationId ?? null,
        JSON.stringify(med.dosePerTime ?? {})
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

      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        relation TEXT NOT NULL DEFAULT '',
        avatar_color TEXT NOT NULL DEFAULT '#0F766E',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL DEFAULT 'profile_self',
        report_type TEXT NOT NULL DEFAULT 'blood_routine',
        report_date TEXT NOT NULL,
        hospital_name TEXT NOT NULL,
        patient_note TEXT NOT NULL DEFAULT '',
        source_type TEXT NOT NULL DEFAULT 'manual',
        source_file_name TEXT,
        pinned INTEGER NOT NULL DEFAULT 0,
        treatment_stage TEXT NOT NULL DEFAULT '',
        attachments_json TEXT NOT NULL DEFAULT '[]',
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
        profile_id TEXT NOT NULL DEFAULT 'profile_self',
        name TEXT NOT NULL,
        dosage TEXT NOT NULL,
        frequency_label TEXT NOT NULL,
        times_json TEXT NOT NULL,
        schedule_type TEXT NOT NULL DEFAULT 'daily',
        interval_days INTEGER,
        weekdays_json TEXT NOT NULL DEFAULT '[]',
        cycle_take_days INTEGER,
        cycle_rest_days INTEGER,
        meal_tag TEXT NOT NULL DEFAULT 'none',
        hold_before_blood_draw INTEGER NOT NULL DEFAULT 0,
        dose_history_json TEXT NOT NULL DEFAULT '[]',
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
        profile_id TEXT NOT NULL DEFAULT 'profile_self',
        title TEXT NOT NULL,
        event_date TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT 'sparkles',
        color TEXT NOT NULL DEFAULT '#7C3AED',
        pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS daily_health_logs (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL DEFAULT 'profile_self',
        date_str TEXT NOT NULL,
        temperature REAL,
        weight_kg REAL,
        diarrhea_count INTEGER,
        rash_severity TEXT NOT NULL DEFAULT 'none',
        mucosa_pain INTEGER NOT NULL DEFAULT 0,
        bleeding_sign INTEGER NOT NULL DEFAULT 0,
        nausea_vomiting INTEGER NOT NULL DEFAULT 0,
        interventions_json TEXT NOT NULL DEFAULT '[]',
        intervention_note TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_health_logs_date ON daily_health_logs(date_str);

      CREATE TABLE IF NOT EXISTS fluid_io_logs (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL DEFAULT 'profile_self',
        direction TEXT NOT NULL,
        category TEXT NOT NULL,
        amount REAL NOT NULL,
        unit TEXT NOT NULL,
        item_label TEXT NOT NULL DEFAULT '',
        urine_appearance TEXT,
        stool_consistency TEXT,
        recorded_date TEXT NOT NULL,
        recorded_time TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_fluid_io_profile_date ON fluid_io_logs(profile_id, recorded_date);

      CREATE TABLE IF NOT EXISTS treatment_courses (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL DEFAULT 'profile_self',
        course_index_label TEXT NOT NULL DEFAULT '',
        regimen_name TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT,
        drugs_json TEXT NOT NULL DEFAULT '[]',
        hospital_name TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_treatment_courses_profile_date ON treatment_courses(profile_id, start_date);

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
    `);

    const repColumns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(reports)`);
    const repColSet = new Set(repColumns.map((c) => c.name));
    if (!repColSet.has('profile_id')) {
      await db.execAsync(
        `ALTER TABLE reports ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'profile_self';`
      );
    }
    if (!repColSet.has('report_type')) {
      await db.execAsync(
        `ALTER TABLE reports ADD COLUMN report_type TEXT NOT NULL DEFAULT 'blood_routine';`
      );
    }
    if (!repColSet.has('pinned')) {
      await db.execAsync(`ALTER TABLE reports ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;`);
    }
    if (!repColSet.has('treatment_stage')) {
      await db.execAsync(
        `ALTER TABLE reports ADD COLUMN treatment_stage TEXT NOT NULL DEFAULT '';`
      );
    }
    if (!repColSet.has('attachments_json')) {
      await db.execAsync(
        `ALTER TABLE reports ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]';`
      );
    }

    const evtColumns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(health_events)`);
    const evtColSet = new Set(evtColumns.map((c) => c.name));
    if (!evtColSet.has('profile_id')) {
      await db.execAsync(
        `ALTER TABLE health_events ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'profile_self';`
      );
    }
    if (!evtColSet.has('icon')) {
      await db.execAsync(
        `ALTER TABLE health_events ADD COLUMN icon TEXT NOT NULL DEFAULT 'sparkles';`
      );
    }
    if (!evtColSet.has('color')) {
      await db.execAsync(
        `ALTER TABLE health_events ADD COLUMN color TEXT NOT NULL DEFAULT '#7C3AED';`
      );
    }
    if (!evtColSet.has('pinned')) {
      await db.execAsync(
        `ALTER TABLE health_events ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;`
      );
    }

    const medColumns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(medications)`);
    const medColSet = new Set(medColumns.map((c) => c.name));
    if (!medColSet.has('profile_id')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'profile_self';`
      );
    }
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
    if (!medColSet.has('cycle_take_days')) {
      await db.execAsync(`ALTER TABLE medications ADD COLUMN cycle_take_days INTEGER;`);
    }
    if (!medColSet.has('cycle_rest_days')) {
      await db.execAsync(`ALTER TABLE medications ADD COLUMN cycle_rest_days INTEGER;`);
    }
    if (!medColSet.has('meal_tag')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN meal_tag TEXT NOT NULL DEFAULT 'none';`
      );
    }
    if (!medColSet.has('hold_before_blood_draw')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN hold_before_blood_draw INTEGER NOT NULL DEFAULT 0;`
      );
    }
    if (!medColSet.has('dose_history_json')) {
      await db.execAsync(
        `ALTER TABLE medications ADD COLUMN dose_history_json TEXT NOT NULL DEFAULT '[]';`
      );
    }

    const existingSelf = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM profiles WHERE id = ?`,
      DEFAULT_PROFILE_ID
    );
    if (!existingSelf) {
      const def = buildDefaultSelfProfile();
      await db.runAsync(
        `INSERT OR IGNORE INTO profiles (id, name, relation, avatar_color, created_at) VALUES (?, ?, ?, ?, ?)`,
        def.id,
        def.name,
        def.relation,
        def.avatarColor,
        def.createdAt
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

    const retentionDays = await getIoRetentionDaysFromDb(db);
    await pruneExpiredFluidIoLogsInDb(db, retentionDays);
  })();

  return initPromise;
}

async function applyMedicationStockDelta(
  db: SQLite.SQLiteDatabase,
  planId: string,
  scheduledTime: string,
  taken: boolean
): Promise<void> {
  const medRow = await db.getFirstAsync<{
    times_json: string;
    dose_per_time_json: string | null;
    stock_tracking_enabled: number | null;
    stock_quantity: number | null;
    dose_amount_per_intake: number | null;
  }>(
    `SELECT times_json, dose_per_time_json, stock_tracking_enabled, stock_quantity, dose_amount_per_intake FROM medications WHERE id = ?`,
    planId
  );
  if (!medRow?.stock_tracking_enabled || medRow.stock_quantity === null) {
    return;
  }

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
  const delta = taken ? -intakeDose : intakeDose;
  const nextQty = Math.max(0, roundStockQty(medRow.stock_quantity + delta));
  await db.runAsync(`UPDATE medications SET stock_quantity = ? WHERE id = ?`, nextQty, planId);
}

export const storageDriver: StorageDriver = {
  initDatabase,
  seedDemoData: async () => {
    await initDatabase();
    await seedDemoData();
  },

  listProfiles: async (): Promise<MemberProfile[]> => {
    await initDatabase();
    const db = await getDb();
    const rows = await db.getAllAsync<{
      id: string;
      name: string;
      relation: string;
      avatar_color: string;
      created_at: string;
    }>(`SELECT * FROM profiles ORDER BY CASE WHEN id = 'profile_self' THEN 0 ELSE 1 END, created_at ASC`);
    return normalizeProfiles(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        relation: r.relation,
        avatarColor: r.avatar_color,
        createdAt: r.created_at,
      }))
    );
  },

  saveProfile: async (
    input: Omit<MemberProfile, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<MemberProfile> => {
    await initDatabase();
    const db = await getDb();
    const id = input.id?.trim() || createId('prof');
    const existing = await db.getFirstAsync<{ created_at: string }>(
      `SELECT created_at FROM profiles WHERE id = ?`,
      id
    );
    const saved: MemberProfile = {
      id,
      name: input.name.trim() || '新成员',
      relation: input.relation?.trim() || '',
      avatarColor: input.avatarColor?.trim() || PROFILE_AVATAR_COLORS[0],
      createdAt: input.createdAt ?? existing?.created_at ?? new Date().toISOString(),
    };
    await db.runAsync(
      `INSERT OR REPLACE INTO profiles (id, name, relation, avatar_color, created_at) VALUES (?, ?, ?, ?, ?)`,
      saved.id,
      saved.name,
      saved.relation,
      saved.avatarColor,
      saved.createdAt
    );
    return saved;
  },

  deleteProfile: async (id: string): Promise<void> => {
    await initDatabase();
    if (id === DEFAULT_PROFILE_ID) {
      throw new Error('默认「本人」档案不可删除');
    }
    const db = await getDb();
    const attachRows = await db.getAllAsync<{ attachments_json: string | null }>(
      `SELECT attachments_json FROM reports WHERE profile_id = ?`,
      id
    );
    for (const r of attachRows) {
      try {
        cleanupReportAttachments(JSON.parse(r.attachments_json ?? '[]'));
      } catch {
        // ignore invalid json
      }
    }
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `DELETE FROM medication_logs WHERE plan_id IN (SELECT id FROM medications WHERE profile_id = ?)`,
        id
      );
      await db.runAsync(`DELETE FROM medications WHERE profile_id = ?`, id);
      await db.runAsync(`DELETE FROM reports WHERE profile_id = ?`, id);
      await db.runAsync(`DELETE FROM health_events WHERE profile_id = ?`, id);
      await db.runAsync(`DELETE FROM daily_health_logs WHERE profile_id = ?`, id);
      await db.runAsync(`DELETE FROM treatment_courses WHERE profile_id = ?`, id);
      await db.runAsync(`DELETE FROM profiles WHERE id = ?`, id);
      const recheckRow = await db.getFirstAsync<{ value: string }>(
        `SELECT value FROM app_settings WHERE key = 'recheck_plans'`
      );
      if (recheckRow) {
        try {
          const filtered = normalizeRecheckPlans(JSON.parse(recheckRow.value)).filter(
            (p) => normalizeProfileId(p.profileId) !== id
          );
          await db.runAsync(
            `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('recheck_plans', ?)`,
            JSON.stringify(filtered)
          );
        } catch {
          // ignore invalid json
        }
      }
      const activeRow = await db.getFirstAsync<{ value: string }>(
        `SELECT value FROM app_settings WHERE key = 'active_profile_id'`
      );
      if (activeRow?.value === id) {
        await db.runAsync(
          `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('active_profile_id', ?)`,
          DEFAULT_PROFILE_ID
        );
      }
    });
  },

  getActiveProfileId: async (): Promise<string> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'active_profile_id'`
    );
    const candidate = row?.value || DEFAULT_PROFILE_ID;
    const exists = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM profiles WHERE id = ?`,
      candidate
    );
    return exists ? candidate : DEFAULT_PROFILE_ID;
  },

  setActiveProfileId: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    const exists = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM profiles WHERE id = ?`,
      id
    );
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('active_profile_id', ?)`,
      exists ? id : DEFAULT_PROFILE_ID
    );
  },

  listReports: async (profileId?: string): Promise<ReportWithValues[]> => {
    await initDatabase();
    const db = await getDb();
    const targetProfile = profileId ? normalizeProfileId(profileId) : null;
    const reportRows = targetProfile
      ? await db.getAllAsync<{
          id: string;
          profile_id: string | null;
          report_type: string | null;
          report_date: string;
          hospital_name: string;
          patient_note: string;
          source_type: ReportRecord['sourceType'];
          source_file_name: string | null;
          pinned: number | null;
          treatment_stage: string | null;
          attachments_json: string | null;
          created_at: string;
        }>(`SELECT * FROM reports WHERE profile_id = ? ORDER BY report_date DESC, created_at DESC`, targetProfile)
      : await db.getAllAsync<{
          id: string;
          profile_id: string | null;
          report_type: string | null;
          report_date: string;
          hospital_name: string;
          patient_note: string;
          source_type: ReportRecord['sourceType'];
          source_file_name: string | null;
          pinned: number | null;
          treatment_stage: string | null;
          attachments_json: string | null;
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

    return reportRows.map((row) => {
      const values = valuesByReport.get(row.id) ?? [];
      let attachments: string[] = [];
      try {
        const parsed = JSON.parse(row.attachments_json ?? '[]');
        if (Array.isArray(parsed)) {
          attachments = parsed.filter((u): u is string => typeof u === 'string' && u.length > 0);
        }
      } catch {
        attachments = [];
      }
      return {
        id: row.id,
        profileId: normalizeProfileId(row.profile_id),
        reportType: resolveSavedReportType(row.report_type ?? undefined, values),
        reportDate: row.report_date,
        hospitalName: row.hospital_name,
        patientNote: row.patient_note,
        sourceType: row.source_type,
        sourceFileName: row.source_file_name,
        pinned: Boolean(row.pinned),
        treatmentStage: row.treatment_stage ?? '',
        attachments,
        createdAt: row.created_at,
        values,
      };
    });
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
        `INSERT OR REPLACE INTO reports (id, profile_id, report_type, report_date, hospital_name, patient_note, source_type, source_file_name, pinned, treatment_stage, attachments_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        fullReport.id,
        normalizeProfileId(fullReport.profileId),
        resolveSavedReportType(fullReport.reportType, fullReport.values),
        fullReport.reportDate,
        fullReport.hospitalName,
        fullReport.patientNote,
        fullReport.sourceType,
        fullReport.sourceFileName,
        fullReport.pinned ? 1 : 0,
        fullReport.treatmentStage ?? '',
        JSON.stringify(fullReport.attachments ?? []),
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

  setReportPinned: async (id: string, pinned: boolean): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(`UPDATE reports SET pinned = ? WHERE id = ?`, pinned ? 1 : 0, id);
  },

  deleteReport: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    const existing = await db.getFirstAsync<{ attachments_json: string | null }>(
      `SELECT attachments_json FROM reports WHERE id = ?`,
      id
    );
    if (existing?.attachments_json) {
      try {
        cleanupReportAttachments(JSON.parse(existing.attachments_json));
      } catch {
        // ignore invalid json
      }
    }
    await db.runAsync(`DELETE FROM report_values WHERE report_id = ?`, id);
    await db.runAsync(`DELETE FROM reports WHERE id = ?`, id);
  },

  listMedications: async (profileId?: string): Promise<MedicationPlan[]> => {
    await initDatabase();
    const db = await getDb();
    const targetProfile = profileId ? normalizeProfileId(profileId) : null;
    const medSql = targetProfile
      ? `SELECT * FROM medications WHERE profile_id = ? ORDER BY active DESC, created_at DESC`
      : `SELECT * FROM medications ORDER BY active DESC, created_at DESC`;
    const rowArgs = targetProfile ? [targetProfile] : [];
    const rows = await db.getAllAsync<{
      id: string;
      profile_id: string | null;
      name: string;
      dosage: string;
      frequency_label: string;
      times_json: string;
      schedule_type: string | null;
      interval_days: number | null;
      weekdays_json: string | null;
      cycle_take_days: number | null;
      cycle_rest_days: number | null;
      meal_tag: string | null;
      hold_before_blood_draw: number | null;
      dose_history_json: string | null;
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
    }>(medSql, ...rowArgs);

    return rows.map((row) => {
      const scheduleType: MedicationScheduleType =
        row.schedule_type === 'interval_days' ||
        row.schedule_type === 'weekdays' ||
        row.schedule_type === 'cycle_days'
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
      let doseHistory = normalizeDoseHistory([]);
      try {
        doseHistory = normalizeDoseHistory(JSON.parse(row.dose_history_json ?? '[]'));
      } catch {
        doseHistory = [];
      }
      const mealTag: MedicationMealTag =
        row.meal_tag === 'fasting' ||
        row.meal_tag === 'before_meal' ||
        row.meal_tag === 'with_meal' ||
        row.meal_tag === 'after_meal' ||
        row.meal_tag === 'bedtime' ||
        row.meal_tag === 'strict_q12h'
          ? row.meal_tag
          : 'none';

      return {
        id: row.id,
        profileId: normalizeProfileId(row.profile_id),
        name: row.name,
        dosage: row.dosage,
        frequencyLabel: row.frequency_label,
        timesOfDay: JSON.parse(row.times_json) as string[],
        dosePerTime,
        scheduleType,
        intervalDays: row.interval_days ?? undefined,
        weekdays,
        cycleTakeDays: row.cycle_take_days ?? undefined,
        cycleRestDays: row.cycle_rest_days ?? undefined,
        mealTag,
        holdBeforeBloodDraw: Boolean(row.hold_before_blood_draw),
        doseHistory,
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
    const doseHistory = normalizeDoseHistory(input.doseHistory);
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
      doseHistory,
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
      `INSERT OR REPLACE INTO medications (id, profile_id, name, dosage, frequency_label, times_json, schedule_type, interval_days, weekdays_json, cycle_take_days, cycle_rest_days, meal_tag, hold_before_blood_draw, dose_history_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at, stock_tracking_enabled, stock_quantity, stock_unit, dose_amount_per_intake, stock_low_threshold_days, stock_updated_at, stock_notification_id, dose_per_time_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      plan.id,
      normalizeProfileId(plan.profileId),
      plan.name,
      plan.dosage,
      plan.frequencyLabel,
      JSON.stringify(plan.timesOfDay),
      plan.scheduleType ?? 'daily',
      plan.intervalDays ?? null,
      JSON.stringify(plan.weekdays ?? []),
      plan.cycleTakeDays ?? null,
      plan.cycleRestDays ?? null,
      plan.mealTag ?? 'none',
      plan.holdBeforeBloodDraw ? 1 : 0,
      JSON.stringify(plan.doseHistory ?? []),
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
      await applyMedicationStockDelta(db, planId, scheduledTime, nextTaken);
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
      await applyMedicationStockDelta(db, planId, scheduledTime, isNowTaken);
    }
  },

  getAISettings: async (): Promise<AISettings> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'ai_settings'`
    );
    if (!row) return { ...DEFAULT_AI_SETTINGS };
    try {
      return normalizeAISettings(JSON.parse(row.value));
    } catch {
      return { ...DEFAULT_AI_SETTINGS };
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

  getCustomIndicators: async (): Promise<CustomIndicatorDef[]> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'custom_indicators'`
    );
    if (!row) return [];
    try {
      return normalizeCustomIndicators(JSON.parse(row.value));
    } catch {
      return [];
    }
  },

  saveCustomIndicators: async (items: CustomIndicatorDef[]): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('custom_indicators', ?)`,
      JSON.stringify(normalizeCustomIndicators(items))
    );
  },

  getBiometricLockEnabled: async (): Promise<boolean> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'biometric_lock_enabled'`
    );
    return row?.value === '1';
  },

  setBiometricLockEnabled: async (enabled: boolean): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('biometric_lock_enabled', ?)`,
      enabled ? '1' : '0'
    );
  },

  listEvents: async (profileId?: string): Promise<HealthEvent[]> => {
    await initDatabase();
    const db = await getDb();
    const targetProfile = profileId ? normalizeProfileId(profileId) : null;
    const rows = targetProfile
      ? await db.getAllAsync<{
          id: string;
          profile_id: string | null;
          title: string;
          event_date: string;
          note: string;
          icon: string | null;
          color: string | null;
          pinned: number | null;
          created_at: string;
        }>(
          `SELECT * FROM health_events WHERE profile_id = ? ORDER BY pinned DESC, event_date DESC, created_at DESC`,
          targetProfile
        )
      : await db.getAllAsync<{
          id: string;
          profile_id: string | null;
          title: string;
          event_date: string;
          note: string;
          icon: string | null;
          color: string | null;
          pinned: number | null;
          created_at: string;
        }>(`SELECT * FROM health_events ORDER BY pinned DESC, event_date DESC, created_at DESC`);
    return rows.map((r) => ({
      id: r.id,
      profileId: normalizeProfileId(r.profile_id),
      title: r.title,
      eventDate: r.event_date,
      note: r.note,
      icon: r.icon || DEFAULT_EVENT_ICON,
      color: r.color || DEFAULT_EVENT_COLOR,
      pinned: Boolean(r.pinned),
      createdAt: r.created_at,
    }));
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
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO health_events (id, profile_id, title, event_date, note, icon, color, pinned, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ev.id,
      normalizeProfileId(ev.profileId),
      ev.title,
      ev.eventDate,
      ev.note,
      ev.icon ?? DEFAULT_EVENT_ICON,
      ev.color ?? DEFAULT_EVENT_COLOR,
      ev.pinned ? 1 : 0,
      ev.createdAt
    );
    return ev;
  },

  deleteEvent: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(`DELETE FROM health_events WHERE id = ?`, id);
  },

  listHealthLogs: async (profileId?: string): Promise<DailyHealthLog[]> => {
    await initDatabase();
    const db = await getDb();
    const targetProfile = profileId ? normalizeProfileId(profileId) : null;
    const sql = targetProfile
      ? `SELECT * FROM daily_health_logs WHERE profile_id = ? ORDER BY date_str DESC, created_at DESC`
      : `SELECT * FROM daily_health_logs ORDER BY date_str DESC, created_at DESC`;
    const args = targetProfile ? [targetProfile] : [];
    const rows = await db.getAllAsync<{
      id: string;
      profile_id: string | null;
      date_str: string;
      temperature: number | null;
      weight_kg: number | null;
      diarrhea_count: number | null;
      rash_severity: string | null;
      mucosa_pain: number | null;
      bleeding_sign: number | null;
      nausea_vomiting: number | null;
      interventions_json: string | null;
      intervention_note: string | null;
      note: string | null;
      created_at: string;
    }>(sql, ...args);

    return rows.map((r) => {
      let interventions: DailyHealthLog['interventions'] = [];
      try {
        interventions = JSON.parse(r.interventions_json ?? '[]');
      } catch {
        interventions = [];
      }
      return normalizeHealthLog({
        id: r.id,
        profileId: normalizeProfileId(r.profile_id),
        dateStr: r.date_str,
        temperature: r.temperature,
        weightKg: r.weight_kg,
        diarrheaCount: r.diarrhea_count,
        rashSeverity: (r.rash_severity as DailyHealthLog['rashSeverity']) ?? 'none',
        mucosaPain: Boolean(r.mucosa_pain),
        bleedingSign: Boolean(r.bleeding_sign),
        nauseaVomiting: Boolean(r.nausea_vomiting),
        interventions,
        interventionNote: r.intervention_note ?? '',
        note: r.note ?? '',
        createdAt: r.created_at,
      });
    });
  },

  saveHealthLog: async (
    input: Omit<DailyHealthLog, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<DailyHealthLog> => {
    await initDatabase();
    const saved = normalizeHealthLog(input);
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO daily_health_logs (id, profile_id, date_str, temperature, weight_kg, diarrhea_count, rash_severity, mucosa_pain, bleeding_sign, nausea_vomiting, interventions_json, intervention_note, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      saved.id,
      normalizeProfileId(saved.profileId),
      saved.dateStr,
      saved.temperature,
      saved.weightKg,
      saved.diarrheaCount,
      saved.rashSeverity ?? 'none',
      saved.mucosaPain ? 1 : 0,
      saved.bleedingSign ? 1 : 0,
      saved.nauseaVomiting ? 1 : 0,
      JSON.stringify(saved.interventions),
      saved.interventionNote,
      saved.note,
      saved.createdAt
    );
    return saved;
  },

  deleteHealthLog: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(`DELETE FROM daily_health_logs WHERE id = ?`, id);
  },

  listFluidIoLogs: async (profileId?: string): Promise<FluidIoLog[]> => {
    await initDatabase();
    const db = await getDb();
    const targetProfile = profileId ? normalizeProfileId(profileId) : null;
    const sql = targetProfile
      ? `SELECT * FROM fluid_io_logs WHERE profile_id = ? ORDER BY recorded_date DESC, recorded_time DESC, created_at DESC`
      : `SELECT * FROM fluid_io_logs ORDER BY recorded_date DESC, recorded_time DESC, created_at DESC`;
    const args = targetProfile ? [targetProfile] : [];
    const rows = await db.getAllAsync<{
      id: string;
      profile_id: string | null;
      direction: string;
      category: string;
      amount: number;
      unit: string;
      item_label: string | null;
      urine_appearance: string | null;
      stool_consistency: string | null;
      recorded_date: string;
      recorded_time: string;
      note: string | null;
      created_at: string;
    }>(sql, ...args);

    return rows.map((r) =>
      normalizeFluidIoLog({
        id: r.id,
        profileId: normalizeProfileId(r.profile_id),
        direction: r.direction as IoDirection,
        category: r.category as IoCategory,
        amount: r.amount,
        unit: r.unit as IoUnit,
        itemLabel: r.item_label ?? '',
        urineAppearance: (r.urine_appearance as UrineAppearance | null) ?? undefined,
        stoolConsistency: (r.stool_consistency as StoolConsistency | null) ?? undefined,
        recordedDate: r.recorded_date,
        recordedTime: r.recorded_time,
        note: r.note ?? '',
        createdAt: r.created_at,
      })
    );
  },

  saveFluidIoLog: async (
    input: Omit<FluidIoLog, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<FluidIoLog> => {
    await initDatabase();
    const saved = normalizeFluidIoLog(input);
    const db = await getDb();
    await upsertFluidIoLogRow(db, saved);
    const retentionDays = await getIoRetentionDaysFromDb(db);
    await pruneExpiredFluidIoLogsInDb(db, retentionDays);
    return saved;
  },

  deleteFluidIoLog: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(`DELETE FROM fluid_io_logs WHERE id = ?`, id);
  },

  clearFluidIoLogs: async (profileId?: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    if (profileId) {
      await db.runAsync(
        `DELETE FROM fluid_io_logs WHERE profile_id = ?`,
        normalizeProfileId(profileId)
      );
    } else {
      await db.runAsync(`DELETE FROM fluid_io_logs`);
    }
  },

  getIoRetentionDays: async (): Promise<IoRetentionDays> => {
    await initDatabase();
    const db = await getDb();
    return getIoRetentionDaysFromDb(db);
  },

  setIoRetentionDays: async (days: IoRetentionDays): Promise<void> => {
    await initDatabase();
    const normalized = normalizeIoRetentionDays(days);
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('io_retention_days', ?)`,
      String(normalized)
    );
    await pruneExpiredFluidIoLogsInDb(db, normalized);
  },

  getIoCardCollapsed: async (): Promise<boolean> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'io_card_collapsed'`
    );
    return row?.value === '1';
  },

  setIoCardCollapsed: async (collapsed: boolean): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('io_card_collapsed', ?)`,
      collapsed ? '1' : '0'
    );
  },

  getMedicationTimePresets: async (): Promise<string[]> => {
    await initDatabase();
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'medication_time_presets'`
    );
    if (!row?.value) return [...DEFAULT_MEDICATION_TIME_PRESETS];
    try {
      return normalizeMedicationTimePresets(JSON.parse(row.value));
    } catch {
      return [...DEFAULT_MEDICATION_TIME_PRESETS];
    }
  },

  setMedicationTimePresets: async (times: string[]): Promise<void> => {
    await initDatabase();
    const normalized = normalizeMedicationTimePresets(times);
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('medication_time_presets', ?)`,
      JSON.stringify(normalized)
    );
  },

  listTreatmentCourses: async (profileId?: string): Promise<TreatmentCourse[]> => {
    await initDatabase();
    const db = await getDb();
    const targetProfile = profileId ? normalizeProfileId(profileId) : null;
    const sql = targetProfile
      ? `SELECT * FROM treatment_courses WHERE profile_id = ? ORDER BY start_date DESC, created_at DESC`
      : `SELECT * FROM treatment_courses ORDER BY start_date DESC, created_at DESC`;
    const args = targetProfile ? [targetProfile] : [];
    const rows = await db.getAllAsync<{
      id: string;
      profile_id: string | null;
      course_index_label: string | null;
      regimen_name: string;
      start_date: string;
      end_date: string | null;
      drugs_json: string | null;
      hospital_name: string | null;
      note: string | null;
      created_at: string;
    }>(sql, ...args);

    return rows.map((r) => {
      let parsedDrugs: TreatmentCourseDrug[] = [];
      try {
        parsedDrugs = JSON.parse(r.drugs_json ?? '[]') as TreatmentCourseDrug[];
      } catch {
        parsedDrugs = [];
      }
      return normalizeTreatmentCourse({
        id: r.id,
        profileId: normalizeProfileId(r.profile_id),
        courseIndexLabel: r.course_index_label ?? '',
        regimenName: r.regimen_name,
        startDate: r.start_date,
        endDate: r.end_date ?? null,
        drugs: parsedDrugs,
        hospitalName: r.hospital_name ?? '',
        note: r.note ?? '',
        createdAt: r.created_at,
      });
    });
  },

  saveTreatmentCourse: async (
    input: Omit<TreatmentCourse, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): Promise<TreatmentCourse> => {
    await initDatabase();
    const saved = normalizeTreatmentCourse(input);
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO treatment_courses (id, profile_id, course_index_label, regimen_name, start_date, end_date, drugs_json, hospital_name, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      saved.id,
      normalizeProfileId(saved.profileId),
      saved.courseIndexLabel,
      saved.regimenName,
      saved.startDate,
      saved.endDate,
      JSON.stringify(saved.drugs),
      saved.hospitalName ?? '',
      saved.note,
      saved.createdAt
    );
    return saved;
  },

  deleteTreatmentCourse: async (id: string): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.runAsync(`DELETE FROM treatment_courses WHERE id = ?`, id);
  },

  replaceAllFromBackup: async (payload: BackupPayload): Promise<void> => {
    await initDatabase();
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync(`DELETE FROM treatment_courses`);
      await db.runAsync(`DELETE FROM fluid_io_logs`);
      await db.runAsync(`DELETE FROM daily_health_logs`);
      await db.runAsync(`DELETE FROM health_events`);
      await db.runAsync(`DELETE FROM medication_logs`);
      await db.runAsync(`DELETE FROM medications`);
      await db.runAsync(`DELETE FROM report_values`);
      await db.runAsync(`DELETE FROM reports`);
      await db.runAsync(`DELETE FROM profiles`);

      const profiles = normalizeProfiles(payload.profiles);
      for (const prof of profiles) {
        await db.runAsync(
          `INSERT INTO profiles (id, name, relation, avatar_color, created_at) VALUES (?, ?, ?, ?, ?)`,
          prof.id,
          prof.name,
          prof.relation,
          prof.avatarColor,
          prof.createdAt
        );
      }
      const restoredActive =
        payload.activeProfileId && profiles.some((p) => p.id === payload.activeProfileId)
          ? payload.activeProfileId
          : DEFAULT_PROFILE_ID;
      await db.runAsync(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('active_profile_id', ?)`,
        restoredActive
      );

      for (const report of payload.reports) {
        const repType: ReportType = resolveSavedReportType(report.reportType, report.values ?? []);
        await db.runAsync(
          `INSERT INTO reports (id, profile_id, report_type, report_date, hospital_name, patient_note, source_type, source_file_name, pinned, treatment_stage, attachments_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          report.id,
          normalizeProfileId(report.profileId),
          repType,
          report.reportDate,
          report.hospitalName,
          report.patientNote ?? '',
          report.sourceType ?? 'manual',
          report.sourceFileName ?? null,
          report.pinned ? 1 : 0,
          report.treatmentStage ?? '',
          JSON.stringify(Array.isArray(report.attachments) ? report.attachments : []),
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
          `INSERT INTO medications (id, profile_id, name, dosage, frequency_label, times_json, schedule_type, interval_days, weekdays_json, cycle_take_days, cycle_rest_days, meal_tag, hold_before_blood_draw, dose_history_json, reminder_enabled, notification_ids_json, start_date, end_date, note, active, created_at, stock_tracking_enabled, stock_quantity, stock_unit, dose_amount_per_intake, stock_low_threshold_days, stock_updated_at, stock_notification_id, dose_per_time_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          med.id,
          normalizeProfileId(med.profileId),
          med.name,
          med.dosage,
          med.frequencyLabel,
          JSON.stringify(med.timesOfDay ?? []),
          med.scheduleType ?? 'daily',
          med.intervalDays ?? null,
          JSON.stringify(med.weekdays ?? []),
          med.cycleTakeDays ?? null,
          med.cycleRestDays ?? null,
          med.mealTag ?? 'none',
          med.holdBeforeBloodDraw ? 1 : 0,
          JSON.stringify(normalizeDoseHistory(med.doseHistory)),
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
          `INSERT INTO health_events (id, profile_id, title, event_date, note, icon, color, pinned, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ev.id || createId('evt'),
          normalizeProfileId(ev.profileId),
          ev.title,
          ev.eventDate,
          ev.note ?? '',
          ev.icon?.trim() || DEFAULT_EVENT_ICON,
          ev.color?.trim() || DEFAULT_EVENT_COLOR,
          ev.pinned ? 1 : 0,
          ev.createdAt ?? new Date().toISOString()
        );
      }

      for (const hl of payload.healthLogs ?? []) {
        const savedHl = normalizeHealthLog(hl);
        await db.runAsync(
          `INSERT INTO daily_health_logs (id, profile_id, date_str, temperature, weight_kg, diarrhea_count, rash_severity, mucosa_pain, bleeding_sign, nausea_vomiting, interventions_json, intervention_note, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          savedHl.id,
          normalizeProfileId(savedHl.profileId),
          savedHl.dateStr,
          savedHl.temperature,
          savedHl.weightKg,
          savedHl.diarrheaCount,
          savedHl.rashSeverity ?? 'none',
          savedHl.mucosaPain ? 1 : 0,
          savedHl.bleedingSign ? 1 : 0,
          savedHl.nauseaVomiting ? 1 : 0,
          JSON.stringify(savedHl.interventions),
          savedHl.interventionNote,
          savedHl.note,
          savedHl.createdAt
        );
      }

      const restoredRetention =
        payload.ioRetentionDays !== undefined
          ? normalizeIoRetentionDays(payload.ioRetentionDays)
          : await getIoRetentionDaysFromDb(db);
      if (payload.ioRetentionDays !== undefined) {
        await db.runAsync(
          `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('io_retention_days', ?)`,
          String(restoredRetention)
        );
      }

      for (const io of payload.fluidIoLogs ?? []) {
        const savedIo = normalizeFluidIoLog(io);
        if (savedIo.amount > 0) {
          await upsertFluidIoLogRow(db, savedIo);
        }
      }
      await pruneExpiredFluidIoLogsInDb(db, restoredRetention);

      for (const crs of payload.treatmentCourses ?? []) {
        const savedCrs = normalizeTreatmentCourse(crs);
        if (!savedCrs.regimenName) continue;
        await db.runAsync(
          `INSERT INTO treatment_courses (id, profile_id, course_index_label, regimen_name, start_date, end_date, drugs_json, hospital_name, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          savedCrs.id,
          normalizeProfileId(savedCrs.profileId),
          savedCrs.courseIndexLabel,
          savedCrs.regimenName,
          savedCrs.startDate,
          savedCrs.endDate,
          JSON.stringify(savedCrs.drugs),
          savedCrs.hospitalName ?? '',
          savedCrs.note,
          savedCrs.createdAt
        );
      }

      if (Array.isArray(payload.customIndicators)) {
        await db.runAsync(
          `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('custom_indicators', ?)`,
          JSON.stringify(normalizeCustomIndicators(payload.customIndicators))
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
    const attachRows = await db.getAllAsync<{ attachments_json: string | null }>(
      `SELECT attachments_json FROM reports`
    );
    for (const r of attachRows) {
      try {
        cleanupReportAttachments(JSON.parse(r.attachments_json ?? '[]'));
      } catch {
        // ignore invalid json
      }
    }
    await db.withTransactionAsync(async () => {
      await db.runAsync(`DELETE FROM treatment_courses`);
      await db.runAsync(`DELETE FROM fluid_io_logs`);
      await db.runAsync(`DELETE FROM daily_health_logs`);
      await db.runAsync(`DELETE FROM health_events`);
      await db.runAsync(`DELETE FROM medication_logs`);
      await db.runAsync(`DELETE FROM medications`);
      await db.runAsync(`DELETE FROM report_values`);
      await db.runAsync(`DELETE FROM reports`);
      await db.runAsync(`DELETE FROM profiles WHERE id != ?`, DEFAULT_PROFILE_ID);
      await db.runAsync(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('active_profile_id', ?)`,
        DEFAULT_PROFILE_ID
      );
      await db.runAsync(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('recheck_plans', '[]')`
      );
      await db.runAsync(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('custom_indicators', '[]')`
      );
      await db.runAsync(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('medication_time_presets', ?)`,
        JSON.stringify(DEFAULT_MEDICATION_TIME_PRESETS)
      );
    });
  },
};
