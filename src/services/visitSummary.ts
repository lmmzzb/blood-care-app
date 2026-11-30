import {
  CBC_INDICATORS,
  KEY_CODES_BY_REPORT_TYPE,
  REPORT_TYPE_LABELS,
  REPORT_TYPE_ORDER,
  formatIndicatorValue,
  getIndicatorDef,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import { computeEventDayStats, formatDateStr } from '@/db/shared';
import type {
  AbnormalFlag,
  HealthEvent,
  MedicationPlan,
  ReportValue,
  ReportWithValues,
} from '@/types/domain';

const CORE_SUMMARY_CODES = [
  'WBC',
  'NEUT_ABS',
  'NEUT_PCT',
  'LYMPH_PCT',
  'RBC',
  'HGB',
  'PLT',
  'CRP',
];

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
  todayStr?: string;
}): string {
  const todayStr = params.todayStr ?? formatDateStr();
  const lines: string[] = [`【个人血常规与用药复诊摘要】（生成日期：${todayStr}）`];

  if (params.events.length > 0) {
    lines.push('');
    lines.push('一、重要节点记录');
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
  lines.push('二、近期检验报告核心指标');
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
        `【${REPORT_TYPE_LABELS[typeKey]}】最近一次：${latest.reportDate} ${latest.hospitalName}（共 ${latest.values.length} 项，异常 ${latestAbnormals.length} 项）`
      );

      if (latestAbnormals.length > 0) {
        const abnSummary = latestAbnormals
          .map(
            (v) =>
              `${v.indicatorName} ${formatIndicatorValue(v.value, v.indicatorCode)}${flagArrow(v.flag)} ${v.unit}`
          )
          .join('；');
        lines.push(`异常提示：${abnSummary}`);
      } else {
        lines.push('异常提示：本次已记录指标均在参考范围内');
      }

      const matrix = buildReportComparisonMatrix([...typed].reverse());
      const focusCodes = KEY_CODES_BY_REPORT_TYPE[typeKey];
      const coreRows =
        focusCodes.length > 0
          ? matrix.rows.filter((r) => focusCodes.includes(r.code))
          : matrix.rows.slice(0, 8);
      if (coreRows.length > 0) {
        lines.push(
          `近 ${matrix.columns.length} 次变化（${matrix.columns.map((c) => c.reportDate.slice(5)).join(' → ')}）：`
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

  const activeMeds = params.medications.filter((m) => m.active);
  lines.push('');
  lines.push('三、当前在服药物');
  if (activeMeds.length === 0) {
    lines.push('- 暂无启用中的用药计划');
  } else {
    for (const med of activeMeds) {
      lines.push(
        `- ${med.name}：${med.dosage} · ${med.frequencyLabel}（${med.timesOfDay.join(' / ')}）${med.note ? ` · ${med.note}` : ''}`
      );
    }
  }

  return lines.join('\n');
}
