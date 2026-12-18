import {
  CBC_INDICATORS,
  KEY_CODES_BY_REPORT_TYPE,
  REPORT_TYPE_LABELS,
  REPORT_TYPE_ORDER,
  formatIndicatorValue,
  getIndicatorDef,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import {
  MEDICAL_INTERVENTION_LABELS,
  MEDICATION_MEAL_TAG_LABELS,
  RASH_SEVERITY_LABELS,
  addDaysToDateStr,
  computeEventDayStats,
  computeTreatmentCourseStatus,
  formatCourseDrugSchedule,
  formatDateStr,
  formatIoAmount,
  formatMedicationScheduleSummary,
  summarizeIoLogsByDate,
} from '@/db/shared';
import type {
  AbnormalFlag,
  DailyHealthLog,
  FluidIoLog,
  HealthEvent,
  MedicationPlan,
  ReportValue,
  ReportWithValues,
  TreatmentCourse,
} from '@/types/domain';

export interface ComparisonCell {
  value: number;
  unit: string;
  flag: AbnormalFlag;
  deltaFromPrev: number | null;
}

export interface ComparisonRow {
  code: string;
  nameCn: string;
  unit: string;
  cells: Array<ComparisonCell | null>;
}

export interface ReportComparisonMatrix {
  columns: ReportWithValues[];
  rows: ComparisonRow[];
}

export function buildReportComparisonMatrix(
  reports: ReportWithValues[]
): ReportComparisonMatrix {
  const columns = [...reports].sort(
    (a, b) => a.reportDate.localeCompare(b.reportDate) || a.createdAt.localeCompare(b.createdAt)
  );

  const presentCodes = new Set<string>();
  const valueMaps = columns.map((rep) => {
    const m = new Map<string, ReportValue>();
    for (const val of rep.values) {
      m.set(val.indicatorCode, val);
      presentCodes.add(val.indicatorCode);
    }
    return m;
  });

  const orderedCodes: string[] = [];
  for (const def of CBC_INDICATORS) {
    if (presentCodes.has(def.code)) {
      orderedCodes.push(def.code);
      presentCodes.delete(def.code);
    }
  }
  for (const extra of presentCodes) {
    orderedCodes.push(extra);
  }

  const rows: ComparisonRow[] = orderedCodes.map((code) => {
    const def = getIndicatorDef(code);
    let fallbackName = def?.nameCn ?? code;
    let fallbackUnit = def?.unit ?? '';
    let prevValue: number | null = null;

    const cells: Array<ComparisonCell | null> = valueMaps.map((valMap) => {
      const val = valMap.get(code);
      if (!val) return null;
      if (!def && val.indicatorName) fallbackName = val.indicatorName;
      if (!fallbackUnit && val.unit) fallbackUnit = val.unit;

      const deltaFromPrev = prevValue !== null ? val.value - prevValue : null;
      prevValue = val.value;
      return {
        value: val.value,
        unit: val.unit || fallbackUnit,
        flag: val.flag,
        deltaFromPrev,
      };
    });

    return {
      code,
      nameCn: fallbackName,
      unit: fallbackUnit,
      cells,
    };
  });

  return { columns, rows };
}

function flagArrow(flag: AbnormalFlag): string {
  if (flag === 'high') return '↑';
  if (flag === 'low') return '↓';
  return '';
}

export function buildVisitSummaryText(params: {
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  events: HealthEvent[];
  healthLogs?: DailyHealthLog[];
  fluidIoLogs?: FluidIoLog[];
  treatmentCourses?: TreatmentCourse[];
  todayStr?: string;
}): string {
  const todayStr = params.todayStr ?? formatDateStr();
  const sectionNums = ['一', '二', '三', '四', '五', '六', '七'];
  let secIdx = 0;
  const nextSec = () => sectionNums[secIdx++] ?? String(secIdx);
  const lines: string[] = [`【血液科随访复诊摘要】（生成日期：${todayStr}）`];

  const courses = [...(params.treatmentCourses ?? [])].sort(
    (a, b) => b.startDate.localeCompare(a.startDate) || b.createdAt.localeCompare(a.createdAt)
  );
  if (courses.length > 0) {
    lines.push('');
    lines.push(`${nextSec()}、近期化疗 / 治疗疗程方案`);
    for (const crs of courses.slice(0, 6)) {
      const status = computeTreatmentCourseStatus(crs, todayStr);
      const drugText = crs.drugs
        .map((d) => {
          const sched = formatCourseDrugSchedule(crs.startDate, d);
          return `${d.name} ${d.days}天(${sched.dayTag}${d.dosageNote ? `·${d.dosageNote}` : ''})`;
        })
        .join('、');
      const stagePrefix = crs.courseIndexLabel ? `[${crs.courseIndexLabel}] ` : '';
      lines.push(
        `- ${stagePrefix}${crs.regimenName}（${crs.startDate} ~ ${status.effectiveEndDate}，${status.statusLabel}）${drugText ? `：${drugText}` : ''}${crs.note ? ` · ${crs.note}` : ''}`
      );
    }
  }

  if (params.events.length > 0) {
    lines.push('');
    lines.push(`${nextSec()}、治疗阶段与重要节点`);
    for (const ev of params.events) {
      const stats = computeEventDayStats(ev.eventDate, todayStr);
      const dayText = stats ? `（${stats.summaryText}）` : '';
      lines.push(`- ${ev.title}：${ev.eventDate}${dayText}${ev.note ? ` · ${ev.note}` : ''}`);
    }
  }

  const sortedReports = [...params.reports].sort(
    (a, b) => b.reportDate.localeCompare(a.reportDate) || b.createdAt.localeCompare(a.createdAt)
  );

  lines.push('');
  lines.push(`${nextSec()}、近期各分类检验核心指标`);
  if (sortedReports.length === 0) {
    lines.push('- 暂无检验报告记录');
  } else {
    for (const typeKey of REPORT_TYPE_ORDER) {
      const typed = sortedReports
        .filter((r) => normalizeReportType(r.reportType) === typeKey)
        .slice(0, 3);
      if (typed.length === 0) continue;

      const latest = typed[0];
      const latestAbnormals = latest.values.filter((v) => v.flag !== 'normal');
      lines.push(
        `【${REPORT_TYPE_LABELS[typeKey]}】最新：${latest.reportDate} ${latest.hospitalName}${latest.treatmentStage ? ` [${latest.treatmentStage}]` : ''}（共 ${latest.values.length} 项，异常 ${latestAbnormals.length} 项）`
      );

      if (latestAbnormals.length > 0) {
        const abnSummary = latestAbnormals
          .map(
            (v) =>
              `${v.indicatorName} ${formatIndicatorValue(v.value, v.indicatorCode)}${flagArrow(v.flag)} ${v.unit}`
          )
          .join('；');
        lines.push(`异常项：${abnSummary}`);
      } else {
        lines.push('异常项：本次已记录指标均在参考范围内');
      }

      const matrix = buildReportComparisonMatrix([...typed].reverse());
      const focusCodes = KEY_CODES_BY_REPORT_TYPE[typeKey];
      const coreRows =
        focusCodes.length > 0
          ? matrix.rows.filter((r) => focusCodes.includes(r.code))
          : matrix.rows.slice(0, 8);
      if (coreRows.length > 0) {
        lines.push(
          `近 ${matrix.columns.length} 次趋势（${matrix.columns.map((c) => c.reportDate.slice(5)).join(' → ')}）：`
        );
        for (const row of coreRows) {
          const series = row.cells
            .map((cell) =>
              cell ? `${formatIndicatorValue(cell.value, row.code)}${flagArrow(cell.flag)}` : '--'
            )
            .join(' → ');
          lines.push(`- ${row.nameCn}(${row.code}): ${series} ${row.unit}`.trim());
        }
      }
    }
  }

  const healthLogs = [...(params.healthLogs ?? [])].sort((a, b) =>
    b.dateStr.localeCompare(a.dateStr)
  );
  const cutoff30d = addDaysToDateStr(todayStr, -30) ?? '0000-00-00';
  const cutoff14d = addDaysToDateStr(todayStr, -14) ?? '0000-00-00';

  const recentInterventions = healthLogs.filter(
    (h) => h.dateStr >= cutoff30d && h.interventions.length > 0
  );
  if (recentInterventions.length > 0) {
    lines.push('');
    lines.push(`${nextSec()}、近 30 天输血与升白/升板处置`);
    for (const item of recentInterventions) {
      const names = item.interventions.map((i) => MEDICAL_INTERVENTION_LABELS[i]).join('、');
      lines.push(
        `- ${item.dateStr}：${names}${item.interventionNote ? `（${item.interventionNote}）` : ''}`
      );
    }
  }

  const recentSymptoms = healthLogs.filter(
    (h) =>
      h.dateStr >= cutoff14d &&
      ((h.temperature !== null && h.temperature >= 37.3) ||
        (h.diarrheaCount !== null && h.diarrheaCount > 0) ||
        (h.rashSeverity && h.rashSeverity !== 'none') ||
        h.mucosaPain ||
        h.bleedingSign ||
        h.nauseaVomiting ||
        h.weightKg !== null)
  );
  if (recentSymptoms.length > 0) {
    lines.push('');
    lines.push(`${nextSec()}、近 14 天体征与排异(GVHD)症状观察`);
    for (const item of recentSymptoms.slice(0, 8)) {
      const parts: string[] = [];
      if (item.temperature !== null) parts.push(`体温 ${item.temperature}℃`);
      if (item.weightKg !== null) parts.push(`体重 ${item.weightKg}kg`);
      if (item.diarrheaCount) parts.push(`腹泻 ${item.diarrheaCount} 次/日`);
      if (item.rashSeverity && item.rashSeverity !== 'none') {
        parts.push(RASH_SEVERITY_LABELS[item.rashSeverity]);
      }
      if (item.mucosaPain) parts.push('口腔溃疡/黏膜痛');
      if (item.bleedingSign) parts.push('出血体征');
      if (item.nauseaVomiting) parts.push('恶心呕吐');
      if (item.note) parts.push(item.note);
      lines.push(`- ${item.dateStr}：${parts.join('，')}`);
    }
  }

  const recentIoSummaries = summarizeIoLogsByDate(
    (params.fluidIoLogs ?? []).filter((l) => l.recordedDate >= cutoff14d)
  ).slice(0, 7);
  if (recentIoSummaries.length > 0) {
    lines.push('');
    lines.push(`${nextSec()}、近 7 日住院出入量汇总（自然日，液体/饮食分开）`);
    for (const io of recentIoSummaries) {
      const sign = io.liquidBalanceMl > 0 ? '+' : '';
      const extraParts: string[] = [];
      if (io.solidFoodCount > 0) extraParts.push(`固体饮食 ${formatIoAmount(io.solidFoodG)}g`);
      if (io.stoolCount > 0) {
        const stoolAmt = [
          io.stoolWeightG > 0 ? `${formatIoAmount(io.stoolWeightG)}g` : null,
          io.stoolMl > 0 ? `${formatIoAmount(io.stoolMl)}ml` : null,
        ]
          .filter(Boolean)
          .join('+');
        extraParts.push(`大便 ${io.stoolCount}次${stoolAmt ? `(${stoolAmt})` : ''}`);
      }
      lines.push(
        `- ${io.dateStr}：纯液体入 ${formatIoAmount(io.totalLiquidIntakeMl)}ml / 出 ${formatIoAmount(io.totalLiquidOutputMl)}ml(尿${io.urineCount}次)，净平衡 ${sign}${formatIoAmount(io.liquidBalanceMl)}ml${extraParts.length > 0 ? `；${extraParts.join('，')}` : ''}`
      );
    }
  }

  const activeMeds = params.medications.filter((m) => m.active);
  lines.push('');
  lines.push(`${nextSec()}、当前在服药物与近期调量`);
  if (activeMeds.length === 0) {
    lines.push('- 暂无启用中的用药计划');
  } else {
    for (const med of activeMeds) {
      const mealText =
        med.mealTag && med.mealTag !== 'none' ? ` · ${MEDICATION_MEAL_TAG_LABELS[med.mealTag]}` : '';
      lines.push(
        `- ${med.name}：${med.dosage} · ${formatMedicationScheduleSummary(med)}（${med.timesOfDay.join(' / ')}）${mealText}${med.note ? ` · ${med.note}` : ''}`
      );
      const latestChange = med.doseHistory?.[0];
      if (latestChange) {
        lines.push(
          `  ↳ 近期调量(${latestChange.dateStr})：由「${latestChange.previousSummary}」调为「${latestChange.nextSummary}」${latestChange.reason ? `（${latestChange.reason}）` : ''}`
        );
      }
    }
  }

  return lines.join('\n');
}
