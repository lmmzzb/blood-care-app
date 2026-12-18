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
  computeTreatmentCourseStatus,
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
  ReportType,
  ReportValue,
  ReportWithValues,
  TreatmentCourse,
} from '@/types/domain';

export interface ComparisonCell {
  value: number;
  unit: string;
  flag: AbnormalFlag;
  deltaFromPrev: number | null;
  refLow?: number | null;
  refHigh?: number | null;
}

export interface ComparisonRow {
  code: string;
  nameCn: string;
  unit: string;
  refRangeText: string;
  cells: (ComparisonCell | null)[];
}

export interface ReportComparisonMatrix {
  columns: ReportWithValues[];
  rows: ComparisonRow[];
}

export function formatComparisonRefRange(
  refLow: number | null | undefined,
  refHigh: number | null | undefined,
  code: string
): string {
  const low = refLow ?? null;
  const high = refHigh ?? null;
  if (low === null && high === null) return '/';
  if (low === 0 && high === 0) return '/';
  const fmt = (v: number) => formatIndicatorValue(v, code);
  if (low !== null && high !== null) {
    if (low > high) return '/';
    return `${fmt(low)}~${fmt(high)}`;
  }
  if (low === null && high !== null) {
    return high > 0 ? `≤${fmt(high)}` : '/';
  }
  return low !== null ? `≥${fmt(low)}` : '/';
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
    let latestRefLow: number | null = null;
    let latestRefHigh: number | null = null;

    const cells: (ComparisonCell | null)[] = valueMaps.map((valMap) => {
      const val = valMap.get(code);
      if (!val) return null;
      if (!def && val.indicatorName) fallbackName = val.indicatorName;
      if (!fallbackUnit && val.unit) fallbackUnit = val.unit;
      latestRefLow = val.refLow;
      latestRefHigh = val.refHigh;

      const deltaFromPrev = prevValue !== null ? val.value - prevValue : null;
      prevValue = val.value;
      return {
        value: val.value,
        unit: val.unit || fallbackUnit,
        flag: val.flag,
        deltaFromPrev,
        refLow: val.refLow,
        refHigh: val.refHigh,
      };
    });

    return {
      code,
      nameCn: fallbackName,
      unit: fallbackUnit,
      refRangeText: formatComparisonRefRange(latestRefLow, latestRefHigh, code),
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

function formatRowIndicatorLabel(nameCn: string, unit: string): string {
  const cleanUnit = unit.trim();
  if (!cleanUnit) return nameCn;
  if (nameCn.endsWith(')') || nameCn.endsWith('）')) {
    return `${nameCn} ${cleanUnit}`;
  }
  return `${nameCn}(${cleanUnit})`;
}

export function buildVisitSummaryText(params: {
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  events?: HealthEvent[];
  healthLogs?: DailyHealthLog[];
  fluidIoLogs?: FluidIoLog[];
  treatmentCourses?: TreatmentCourse[];
  todayStr?: string;
}): string {
  const todayStr = params.todayStr ?? formatDateStr();
  const sectionNums = ['一', '二', '三', '四', '五', '六'];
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
      const stagePrefix = crs.courseIndexLabel ? `[${crs.courseIndexLabel}] ` : '';
      const spanText =
        status.phase === 'completed'
          ? `共 ${status.totalSpanDays} 天`
          : status.statusLabel;
      lines.push(
        `- ${stagePrefix}${crs.regimenName}（${crs.startDate} ~ ${status.effectiveEndDate}，${spanText}）`
      );
      if (crs.drugs.length > 0) {
        const drugText = crs.drugs
          .map((d) => {
            const offsetPrefix =
              d.startDayOffset > 1
                ? `D${d.startDayOffset}-D${d.startDayOffset + d.days - 1}`
                : '';
            const extraParts = [offsetPrefix, d.dosageNote].filter(Boolean);
            return `${d.name} ${d.days}天${extraParts.length > 0 ? `(${extraParts.join(' · ')})` : ''}`;
          })
          .join(' ｜ ');
        lines.push(`  用药：${drugText}`);
      }
      if (crs.note) {
        lines.push(`  评估/备注：${crs.note}`);
      }
    }
  }

  const sortedReports = [...params.reports].sort(
    (a, b) => b.reportDate.localeCompare(a.reportDate) || b.createdAt.localeCompare(a.createdAt)
  );

  lines.push('');
  lines.push(`${nextSec()}、近期各分类检验结果`);
  if (sortedReports.length === 0) {
    lines.push('- 暂无检验报告记录');
  } else {
    const abnormalOnlyTypes = new Set<ReportType>(['blood_routine', 'biochemistry']);
    const fullPanelTypes = new Set<ReportType>([
      'mrd',
      'gene',
      'chimerism',
      'bone_marrow',
      'drug_level',
      'coagulation',
      'other',
    ]);

    for (const typeKey of REPORT_TYPE_ORDER) {
      const typed = sortedReports
        .filter((r) => normalizeReportType(r.reportType) === typeKey)
        .slice(0, 3);
      if (typed.length === 0) continue;

      const matrix = buildReportComparisonMatrix([...typed].reverse());
      const focusCodes = KEY_CODES_BY_REPORT_TYPE[typeKey];
      const focusSet = new Set(focusCodes);

      let selectedRows: ComparisonRow[];
      if (abnormalOnlyTypes.has(typeKey)) {
        const abnormalRows = matrix.rows.filter((r) =>
          r.cells.some((c) => c !== null && c.flag !== 'normal')
        );
        lines.push(
          `【${REPORT_TYPE_LABELS[typeKey]}】近 ${matrix.columns.length} 次${abnormalRows.length > 0 ? '（仅异常项）' : ''}`
        );
        if (abnormalRows.length === 0) {
          lines.push(`近 ${matrix.columns.length} 次各项指标均在参考范围内`);
          continue;
        }
        selectedRows = abnormalRows;
      } else if (fullPanelTypes.has(typeKey) || focusCodes.length === 0) {
        selectedRows = matrix.rows.slice(0, 20);
        if (selectedRows.length === 0) continue;
        lines.push(`【${REPORT_TYPE_LABELS[typeKey]}】近 ${matrix.columns.length} 次`);
      } else {
        selectedRows = matrix.rows.filter(
          (r) => focusSet.has(r.code) || r.cells.some((c) => c !== null && c.flag !== 'normal')
        );
        if (selectedRows.length === 0) {
          selectedRows = matrix.rows.slice(0, 12);
        }
        if (selectedRows.length === 0) continue;
        lines.push(`【${REPORT_TYPE_LABELS[typeKey]}】近 ${matrix.columns.length} 次`);
      }

      const dateHeaders = matrix.columns.map((c) => c.reportDate.slice(5));
      lines.push(`| 检查项目 | ${dateHeaders.join(' | ')} | 参考范围 |`);

      for (const row of selectedRows) {
        const label = formatRowIndicatorLabel(row.nameCn, row.unit);
        const valueCols = row.cells.map((cell) =>
          cell ? `${formatIndicatorValue(cell.value, row.code)}${flagArrow(cell.flag)}` : '--'
        );
        const refCol =
          typeKey === 'mrd' || typeKey === 'gene'
            ? row.refRangeText || '/'
            : row.refRangeText;
        lines.push(`| ${label} | ${valueCols.join(' | ')} | ${refCol} |`);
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
        `- ${med.name}：${med.dosage} · ${formatMedicationScheduleSummary(med)} · ${med.timesOfDay.join('/')}${mealText}${med.note ? ` · ${med.note}` : ''}`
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
