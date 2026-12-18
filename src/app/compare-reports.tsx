import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { Text } from '@/components/AppText';

import { VisitSummaryModal } from '@/components/VisitSummaryModal';
import {
  REPORT_TYPE_LABELS,
  REPORT_TYPE_ORDER,
  formatIndicatorValue,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  findNearestEventForDate,
  getActiveProfileId,
  listEvents,
  listFluidIoLogs,
  listHealthLogs,
  listMedications,
  listReports,
  listTreatmentCourses,
} from '@/db/database';
import { buildReportComparisonMatrix } from '@/services/visitSummary';
import type {
  DailyHealthLog,
  FluidIoLog,
  HealthEvent,
  MedicationPlan,
  ReportType,
  ReportWithValues,
  TreatmentCourse,
} from '@/types/domain';

type PresetRange = '3' | '5' | 'abnormal' | 'all';
type CompareTypeFilter = 'all' | ReportType;

const HEADER_HEIGHT = 76;
const ROW_HEIGHT = 60;
const LABEL_COL_WIDTH = 128;
const DATA_COL_WIDTH = 104;

export default function CompareReportsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<ReportWithValues[]>([]);
  const [medications, setMedications] = useState<MedicationPlan[]>([]);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [healthLogs, setHealthLogs] = useState<DailyHealthLog[]>([]);
  const [fluidIoLogs, setFluidIoLogs] = useState<FluidIoLog[]>([]);
  const [treatmentCourses, setTreatmentCourses] = useState<TreatmentCourse[]>([]);
  const [preset, setPreset] = useState<PresetRange>('3');
  const [reportTypeFilter, setReportTypeFilter] = useState<CompareTypeFilter>('blood_routine');
  const [onlyAbnormalRows, setOnlyAbnormalRows] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const profId = await getActiveProfileId();
      const [repList, medList, evtList, hLogs, ioLogs, courses] = await Promise.all([
        listReports(profId),
        listMedications(profId),
        listEvents(profId),
        listHealthLogs(profId),
        listFluidIoLogs(profId),
        listTreatmentCourses(profId),
      ]);
      setReports(repList);
      setMedications(medList);
      setEvents(evtList);
      setHealthLogs(hLogs);
      setFluidIoLogs(ioLogs);
      setTreatmentCourses(courses);
      if (repList.length > 0) {
        const latestType = normalizeReportType(repList[0].reportType);
        setReportTypeFilter((prev) =>
          repList.some((r) => normalizeReportType(r.reportType) === prev) ? prev : latestType
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const typedReports = useMemo(() => {
    if (reportTypeFilter === 'all') return reports;
    return reports.filter((r) => normalizeReportType(r.reportType) === reportTypeFilter);
  }, [reports, reportTypeFilter]);

  const selectedReports = useMemo(() => {
    if (preset === '3') return typedReports.slice(0, 3);
    if (preset === '5') return typedReports.slice(0, 5);
    if (preset === 'abnormal') {
      return typedReports.filter((r) => r.values.some((v) => v.flag !== 'normal')).slice(0, 8);
    }
    return typedReports.slice(0, 10);
  }, [typedReports, preset]);

  const matrix = useMemo(() => {
    const built = buildReportComparisonMatrix(selectedReports);
    if (!onlyAbnormalRows) return built;
    return {
      ...built,
      rows: built.rows.filter((row) =>
        row.cells.some((cell) => cell !== null && cell.flag !== 'normal')
      ),
    };
  }, [selectedReports, onlyAbnormalRows]);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: palette.background }]}>
        <ActivityIndicator size="large" color={palette.primary} />
      </View>
    );
  }

  const presets: Array<{ key: PresetRange; label: string }> = [
    { key: '3', label: '近 3 次' },
    { key: '5', label: '近 5 次' },
    { key: 'abnormal', label: '含异常报告' },
    { key: 'all', label: '全部(最多10份)' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <View style={[styles.toolbar, { borderBottomColor: palette.border }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}>
          {REPORT_TYPE_ORDER.map((typeKey) => {
            const active = reportTypeFilter === typeKey;
            const count = reports.filter((r) => normalizeReportType(r.reportType) === typeKey).length;
            return (
              <Pressable
                key={typeKey}
                onPress={() => setReportTypeFilter(typeKey)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.primarySurface : palette.card,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: active ? palette.primaryDark : palette.textSecondary,
                  }}>
                  {REPORT_TYPE_LABELS[typeKey]} ({count})
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setReportTypeFilter('all')}
            style={[
              styles.chip,
              {
                backgroundColor: reportTypeFilter === 'all' ? palette.primarySurface : palette.card,
                borderColor: reportTypeFilter === 'all' ? palette.primary : palette.border,
              },
            ]}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: reportTypeFilter === 'all' ? palette.primaryDark : palette.textSecondary,
              }}>
              全部混合 ({reports.length})
            </Text>
          </Pressable>
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}>
          {presets.map((p) => {
            const active = preset === p.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => setPreset(p.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.primary : palette.card,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: active ? '#FFFFFF' : palette.textSecondary,
                  }}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.subToolbar}>
          <Pressable
            onPress={() => setOnlyAbnormalRows((p) => !p)}
            style={[
              styles.chip,
              {
                backgroundColor: onlyAbnormalRows ? palette.highSoft : palette.card,
                borderColor: onlyAbnormalRows ? palette.high : palette.border,
              },
            ]}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: onlyAbnormalRows ? palette.high : palette.textSecondary,
              }}>
              仅看存在异常的指标
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setSummaryOpen(true)}
            style={[styles.summaryBtn, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="document-text-outline" size={15} color={palette.primaryDark} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
              生成问诊摘要
            </Text>
          </Pressable>
        </View>
      </View>

      {matrix.columns.length === 0 || matrix.rows.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="git-compare-outline" size={40} color={palette.textMuted} />
          <Text style={[styles.emptyTitle, { color: palette.text }]}>暂无足够对比的检验指标</Text>
          <Text style={[styles.emptySub, { color: palette.textMuted }]}>
            当前分类下暂无报告，至少导入 1 份该分类报告或切换上方报告类型后即可横向对比。
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View
            style={[
              styles.tableCard,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            {/* Fixed Left Indicator Column */}
            <View style={[styles.leftCol, { borderRightColor: palette.border }]}>
              <View
                style={[
                  styles.leftHeaderCell,
                  { backgroundColor: palette.cardAlt, borderBottomColor: palette.border },
                ]}>
                <Text style={[styles.colHeaderTitle, { color: palette.text }]}>指标项目</Text>
                <Text style={[styles.colHeaderSub, { color: palette.textMuted }]}>
                  共 {matrix.rows.length} 项
                </Text>
              </View>

              {matrix.rows.map((row, idx) => (
                <Pressable
                  key={row.code}
                  onPress={() =>
                    router.push({ pathname: '/(tabs)/trends', params: { code: row.code } })
                  }
                  style={[
                    styles.leftBodyCell,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
                  ]}>
                  <Text style={[styles.indName, { color: palette.text }]} numberOfLines={1}>
                    {row.nameCn}
                  </Text>
                  <Text style={[styles.indMeta, { color: palette.textMuted }]} numberOfLines={1}>
                    {row.code} · {row.unit}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Horizontally Scrollable Report Columns */}
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View>
                {/* Header Row */}
                <View style={styles.dataRow}>
                  {matrix.columns.map((col) => {
                    const rel = findNearestEventForDate(col.reportDate, events);
                    return (
                      <Pressable
                        key={col.id}
                        onPress={() => router.push(`/report/${col.id}`)}
                        style={[
                          styles.dataHeaderCell,
                          {
                            backgroundColor: palette.cardAlt,
                            borderBottomColor: palette.border,
                            borderRightColor: palette.border,
                          },
                        ]}>
                        <Text style={[styles.colDate, { color: palette.primary }]}>
                          {col.reportDate.slice(2)}
                        </Text>
                        <Text
                          style={[styles.colHosp, { color: palette.textSecondary }]}
                          numberOfLines={1}>
                          {col.hospitalName}
                        </Text>
                        {rel ? (
                          <Text style={styles.colEvent} numberOfLines={1}>
                            {rel.isToday
                              ? '事件当天'
                              : rel.isFuture
                                ? `前${rel.days}天`
                                : `第${rel.days}天`}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>

                {/* Data Rows */}
                {matrix.rows.map((row, rIdx) => (
                  <View
                    key={row.code}
                    style={[
                      styles.dataRow,
                      rIdx > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
                    ]}>
                    {row.cells.map((cell, cIdx) => {
                      const col = matrix.columns[cIdx];
                      if (!cell) {
                        return (
                          <View
                            key={`${row.code}_${col.id}`}
                            style={[styles.dataCell, { borderRightColor: palette.border }]}>
                            <Text style={{ color: palette.textMuted, fontSize: 13 }}>--</Text>
                          </View>
                        );
                      }

                      const valColor =
                        cell.flag === 'high'
                          ? palette.high
                          : cell.flag === 'low'
                            ? palette.low
                            : palette.text;
                      const arrow = cell.flag === 'high' ? ' ↑' : cell.flag === 'low' ? ' ↓' : '';
                      const delta = cell.deltaFromPrev;
                      const deltaStr =
                        delta === null || delta === 0
                          ? null
                          : `${delta > 0 ? '+' : ''}${formatIndicatorValue(delta, row.code)}`;

                      return (
                        <View
                          key={`${row.code}_${col.id}`}
                          style={[
                            styles.dataCell,
                            {
                              borderRightColor: palette.border,
                              backgroundColor:
                                cell.flag === 'high'
                                  ? 'rgba(239, 68, 68, 0.05)'
                                  : cell.flag === 'low'
                                    ? 'rgba(217, 119, 6, 0.05)'
                                    : 'transparent',
                            },
                          ]}>
                          <Text style={[styles.cellVal, { color: valColor }]}>
                            {formatIndicatorValue(cell.value, row.code)}
                            {arrow}
                          </Text>
                          {deltaStr ? (
                            <Text
                              style={[
                                styles.cellDelta,
                                {
                                  color:
                                    delta! > 0 ? palette.high : palette.primary,
                                },
                              ]}>
                              较前 {deltaStr}
                            </Text>
                          ) : (
                            <Text style={[styles.cellDelta, { color: palette.textMuted }]}>
                              {cIdx === 0 ? '基准' : '无变化'}
                            </Text>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        </ScrollView>
      )}

      <VisitSummaryModal
        visible={summaryOpen}
        onClose={() => setSummaryOpen(false)}
        reports={reports}
        medications={medications}
        events={events}
        healthLogs={healthLogs}
        fluidIoLogs={fluidIoLogs}
        treatmentCourses={treatmentCourses}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  toolbar: { padding: 14, paddingBottom: 10, gap: 10, borderBottomWidth: 1 },
  chipsRow: { gap: 8 },
  subToolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  summaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 20 },
  scrollContent: { padding: 14, paddingBottom: 32 },
  tableCard: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  leftCol: {
    width: LABEL_COL_WIDTH,
    borderRightWidth: 1,
  },
  leftHeaderCell: {
    height: HEADER_HEIGHT,
    paddingHorizontal: 10,
    justifyContent: 'center',
    borderBottomWidth: 1,
  },
  colHeaderTitle: { fontSize: 13, fontWeight: '800' },
  colHeaderSub: { fontSize: 11, marginTop: 2 },
  leftBodyCell: {
    height: ROW_HEIGHT,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  indName: { fontSize: 13, fontWeight: '700' },
  indMeta: { fontSize: 10, marginTop: 2 },
  dataRow: { flexDirection: 'row' },
  dataHeaderCell: {
    width: DATA_COL_WIDTH,
    height: HEADER_HEIGHT,
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderRightWidth: 1,
    gap: 2,
  },
  colDate: { fontSize: 12, fontWeight: '800' },
  colHosp: { fontSize: 10 },
  colEvent: { fontSize: 10, fontWeight: '700', color: '#7C3AED' },
  dataCell: {
    width: DATA_COL_WIDTH,
    height: ROW_HEIGHT,
    paddingHorizontal: 6,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 1,
    gap: 2,
  },
  cellVal: { fontSize: 14, fontWeight: '800' },
  cellDelta: { fontSize: 10, fontWeight: '600' },
});
