import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { Text } from '@/components/AppText';

import { BloodTrendChart, type TrendMilestone } from '@/components/BloodTrendChart';
import { FlagBadge } from '@/components/FlagBadge';
import {
  CBC_INDICATORS,
  CORE_BIOCHEM_FOUR_CODES,
  CORE_CBC_FOUR_CODES,
  KEY_CODES_BY_REPORT_TYPE,
  KEY_TREND_CODES,
  REPORT_TYPE_LABELS,
  evaluateIndicatorAlert,
  formatIndicatorValue,
  getCoreFourTrendConfig,
  getIndicatorDef,
  mapIndicatorCategoryToReportType,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  MEDICAL_INTERVENTION_LABELS,
  findNearestEventForDate,
  getActiveProfileId,
  getAlertRules,
  getCustomIndicators,
  getIndicatorTrend,
  listEvents,
  listHealthLogs,
  listMedications,
  listReports,
  listTreatmentCourses,
  normalizeProfileId,
  subscribeActiveProfileChange,
} from '@/db/database';
import type {
  CustomIndicatorDef,
  DailyHealthLog,
  HealthEvent,
  IndicatorAlertRule,
  MedicationPlan,
  ReportType,
  TreatmentCourse,
  TrendPoint,
} from '@/types/domain';

type TrendCategoryTab =
  | 'blood_routine'
  | 'biochemistry'
  | 'drug_level'
  | 'infection'
  | 'bone_marrow'
  | 'mrd'
  | 'gene'
  | 'chimerism'
  | 'coagulation'
  | 'custom';

const TREND_CATEGORY_TABS: Array<{ key: TrendCategoryTab; label: string }> = [
  { key: 'blood_routine', label: REPORT_TYPE_LABELS.blood_routine },
  { key: 'biochemistry', label: REPORT_TYPE_LABELS.biochemistry },
  { key: 'drug_level', label: REPORT_TYPE_LABELS.drug_level },
  { key: 'infection', label: REPORT_TYPE_LABELS.infection },
  { key: 'bone_marrow', label: REPORT_TYPE_LABELS.bone_marrow },
  { key: 'mrd', label: REPORT_TYPE_LABELS.mrd },
  { key: 'gene', label: REPORT_TYPE_LABELS.gene },
  { key: 'chimerism', label: REPORT_TYPE_LABELS.chimerism },
  { key: 'coagulation', label: REPORT_TYPE_LABELS.coagulation },
  { key: 'custom', label: '自定义指标' },
];

export default function TrendsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const { code: routeCode } = useLocalSearchParams<{ code?: string }>();
  const [viewMode, setViewMode] = useState<'single' | 'core_four'>('single');
  const [selectedCategory, setSelectedCategory] = useState<TrendCategoryTab>('blood_routine');
  const [selectedCode, setSelectedCode] = useState<string>(routeCode || 'WBC');
  const [points, setPoints] = useState<TrendPoint[]>([]);
  const [coreFourPointsMap, setCoreFourPointsMap] = useState<Record<string, TrendPoint[]>>({});
  const [recordedCodes, setRecordedCodes] = useState<string[]>(KEY_TREND_CODES);
  const [customIndicators, setCustomIndicators] = useState<CustomIndicatorDef[]>([]);
  const [alertRules, setAlertRules] = useState<IndicatorAlertRule[]>([]);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [medications, setMedications] = useState<MedicationPlan[]>([]);
  const [healthLogs, setHealthLogs] = useState<DailyHealthLog[]>([]);
  const [treatmentCourses, setTreatmentCourses] = useState<TreatmentCourse[]>([]);
  const [showMilestones, setShowMilestones] = useState(true);

  useEffect(() => {
    if (routeCode) {
      setViewMode('single');
      setSelectedCode(routeCode);
      const def = getIndicatorDef(routeCode, customIndicators);
      const mapped: ReportType = mapIndicatorCategoryToReportType(def?.category);
      setSelectedCategory(mapped === 'other' ? 'custom' : mapped);
    }
  }, [routeCode, customIndicators]);

  const loadData = useCallback(
    async () => {
      const storedActiveId = await getActiveProfileId();
      const profId = normalizeProfileId(storedActiveId);

      const [reports, trendPoints, eventList, medList, hLogList, courseList, customs, rules] =
        await Promise.all([
          listReports(profId),
          getIndicatorTrend(selectedCode, profId),
          listEvents(profId),
          listMedications(profId),
          listHealthLogs(profId),
          listTreatmentCourses(profId),
          getCustomIndicators(),
          getAlertRules(),
        ]);

      const coreFourCodes = [...CORE_CBC_FOUR_CODES, ...CORE_BIOCHEM_FOUR_CODES];
      const coreMap: Record<string, TrendPoint[]> = {};
      for (const cCode of coreFourCodes) {
        const pts: TrendPoint[] = [];
        for (const rep of reports) {
          const match = rep.values.find((v) => v.indicatorCode === cCode);
          if (match) {
            pts.push({
              reportId: rep.id,
              reportDate: rep.reportDate,
              hospitalName: rep.hospitalName,
              value: match.value,
              unit: match.unit,
              refLow: match.refLow,
              refHigh: match.refHigh,
              flag: match.flag,
            });
          }
        }
        coreMap[cCode] = pts.sort((a, b) => a.reportDate.localeCompare(b.reportDate));
      }

      const present = new Set<string>([
        ...KEY_CODES_BY_REPORT_TYPE.blood_routine,
        ...KEY_CODES_BY_REPORT_TYPE.biochemistry,
        ...KEY_CODES_BY_REPORT_TYPE.drug_level,
        ...KEY_CODES_BY_REPORT_TYPE.infection,
        ...KEY_CODES_BY_REPORT_TYPE.bone_marrow,
        ...KEY_CODES_BY_REPORT_TYPE.mrd,
        ...KEY_CODES_BY_REPORT_TYPE.gene,
        ...KEY_CODES_BY_REPORT_TYPE.chimerism,
        ...KEY_CODES_BY_REPORT_TYPE.coagulation,
        ...customs.map((c) => c.code),
      ]);
      for (const rep of reports) {
        for (const val of rep.values) {
          present.add(val.indicatorCode);
        }
      }
      const orderedBuiltin = CBC_INDICATORS.map((d) => d.code).filter((c) => present.has(c));
      const extraCustomCodes = Array.from(present).filter((c) => !orderedBuiltin.includes(c));
      const ordered = [...orderedBuiltin, ...extraCustomCodes];

      setCustomIndicators(customs);
      setAlertRules(rules);
      setRecordedCodes(ordered.length > 0 ? ordered : KEY_TREND_CODES);
      setPoints(trendPoints);
      setCoreFourPointsMap(coreMap);
      setEvents(eventList);
      setMedications(medList);
      setHealthLogs(hLogList);
      setTreatmentCourses(courseList);
    },
    [selectedCode]
  );

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  useEffect(() => {
    return subscribeActiveProfileChange(() => {
      void loadData();
    });
  }, [loadData]);

  const ruleMap = useMemo(() => new Map(alertRules.map((r) => [r.code, r])), [alertRules]);

  const codesForCategory = useMemo(() => {
    return recordedCodes.filter((code) => {
      const def = getIndicatorDef(code, customIndicators);
      const mapped: ReportType = mapIndicatorCategoryToReportType(def?.category);
      const tabKey: TrendCategoryTab = mapped === 'other' ? 'custom' : mapped;
      return tabKey === selectedCategory;
    });
  }, [recordedCodes, customIndicators, selectedCategory]);

  const activeCoreFourConfig = useMemo(
    () => getCoreFourTrendConfig(selectedCategory),
    [selectedCategory]
  );
  const isCoreFourActive = viewMode === 'core_four' && activeCoreFourConfig !== null;

  const handleSelectCategory = (nextCat: TrendCategoryTab) => {
    if (!getCoreFourTrendConfig(nextCat)) {
      setViewMode('single');
    }
    setSelectedCategory(nextCat);
    const matching = recordedCodes.filter((code) => {
      const def = getIndicatorDef(code, customIndicators);
      const mapped: ReportType = mapIndicatorCategoryToReportType(def?.category);
      return (mapped === 'other' ? 'custom' : mapped) === nextCat;
    });
    if (matching.length > 0 && !matching.includes(selectedCode)) {
      setSelectedCode(matching[0]);
    }
  };

  const indicatorDef = getIndicatorDef(selectedCode, customIndicators) ?? CBC_INDICATORS[0];

  const stats = useMemo(() => {
    if (points.length === 0) return null;
    const latest = points[points.length - 1];
    const prev = points.length >= 2 ? points[points.length - 2] : null;
    const vals = points.map((p) => p.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const diff = prev ? latest.value - prev.value : null;
    return { latest, min, max, diff };
  }, [points]);

  const milestones = useMemo<TrendMilestone[]>(() => {
    const items: TrendMilestone[] = [];
    for (const ev of events) {
      items.push({ id: `evt_${ev.id}`, date: ev.eventDate, title: ev.title, kind: 'event' });
    }
    for (const hl of healthLogs) {
      if (hl.interventions.length > 0) {
        const names = hl.interventions.map((i) => MEDICAL_INTERVENTION_LABELS[i]).join('+');
        items.push({
          id: `iv_${hl.id}`,
          date: hl.dateStr,
          title: hl.interventionNote ? `${names} (${hl.interventionNote})` : names,
          kind: 'intervention',
        });
      }
    }
    for (const med of medications) {
      const cleanMedName = med.name.replace(/（示例）$/, '');
      items.push({
        id: `med_${med.id}`,
        date: med.startDate,
        title: cleanMedName,
        kind: 'medication',
      });
      for (const chg of med.doseHistory ?? []) {
        items.push({
          id: `dchg_${chg.id}`,
          date: chg.dateStr,
          title: `${cleanMedName} 调量：${chg.nextSummary}${chg.reason ? ` (${chg.reason})` : ''}`,
          kind: 'dose_change',
        });
      }
    }
    for (const crs of treatmentCourses) {
      const drugSummary = crs.drugs.map((d) => `${d.name}${d.days}天`).join('+');
      const prefix = crs.courseIndexLabel ? `${crs.courseIndexLabel}·` : '';
      items.push({
        id: `crs_${crs.id}`,
        date: crs.startDate,
        title: `${prefix}${crs.regimenName}${drugSummary ? `(${drugSummary})` : ''}`,
        kind: 'course',
      });
    }
    return items;
  }, [events, healthLogs, medications, treatmentCourses]);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}>
      {/* Report Category Switch */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsScroll}>
        {TREND_CATEGORY_TABS.map((cat) => {
          const active = selectedCategory === cat.key;
          return (
            <Pressable
              key={cat.key}
              onPress={() => handleSelectCategory(cat.key)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? palette.primarySurface : palette.cardAlt,
                  borderColor: active ? palette.primary : palette.border,
                  paddingVertical: 6,
                },
              ]}>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '800',
                  color: active ? palette.primaryDark : palette.textSecondary,
                }}>
                {cat.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* View Mode Switch + Care Log Shortcut */}
      <View style={styles.modeHeaderRow}>
        <View style={[styles.segmentWrap, { backgroundColor: palette.cardAlt }]}>
          <Pressable
            onPress={() => setViewMode('single')}
            style={[styles.segmentBtn, !isCoreFourActive && { backgroundColor: palette.card }]}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '800',
                color: !isCoreFourActive ? palette.primary : palette.textSecondary,
              }}>
              单指标详图
            </Text>
          </Pressable>
          {activeCoreFourConfig ? (
            <Pressable
              onPress={() => setViewMode('core_four')}
              style={[
                styles.segmentBtn,
                isCoreFourActive && { backgroundColor: palette.card },
              ]}>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '800',
                  color: isCoreFourActive ? palette.primary : palette.textSecondary,
                }}>
                {activeCoreFourConfig.modeLabel}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <Pressable
          onPress={() => router.push('/care-logs')}
          style={[
            styles.careShortcutBtn,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}>
          <Ionicons name="water-outline" size={14} color="#EA580C" />
          <Text style={{ fontSize: 11, fontWeight: '700', color: palette.text }}>记输血/升白</Text>
        </Pressable>
      </View>

      {!isCoreFourActive && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}>
          {codesForCategory.length === 0 ? (
            <View style={[styles.chip, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
              <Text style={{ fontSize: 12, color: palette.textMuted }}>
                当前分类暂无记录，可在导入报告时选择对应指标
              </Text>
            </View>
          ) : (
            codesForCategory.map((code) => {
              const def = getIndicatorDef(code, customIndicators);
              const active = code === selectedCode;
              return (
                <Pressable
                  key={code}
                  onPress={() => setSelectedCode(code)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? palette.primary : palette.card,
                      borderColor: active ? palette.primary : palette.border,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: active ? '#FFFFFF' : palette.text,
                    }}>
                    {def?.nameCn ?? code}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      color: active ? 'rgba(255,255,255,0.85)' : palette.textMuted,
                    }}>
                    {code.replace(/_/g, ' ')}
                  </Text>
                </Pressable>
              );
            })
          )}
        </ScrollView>
      )}

      {milestones.length > 0 && (
        <View style={styles.milestoneToggleRow}>
          <Pressable
            onPress={() => setShowMilestones((prev) => !prev)}
            style={[
              styles.milestoneToggleChip,
              {
                backgroundColor: showMilestones ? 'rgba(124, 58, 237, 0.08)' : palette.card,
                borderColor: showMilestones ? '#7C3AED' : palette.border,
              },
            ]}>
            <Ionicons
              name={showMilestones ? 'flag' : 'flag-outline'}
              size={13}
              color={showMilestones ? '#7C3AED' : palette.textSecondary}
            />
            <Text
              style={{
                fontSize: 11,
                fontWeight: '700',
                color: showMilestones ? '#7C3AED' : palette.textSecondary,
              }}>
              {showMilestones
                ? '已叠加输血/升白(橙)·疗程(红)·里程碑(紫)·调药(青)节点'
                : '显示输血/疗程/里程碑/用药节点'}
            </Text>
          </Pressable>
        </View>
      )}

      {isCoreFourActive ? (
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            {activeCoreFourConfig.description}
          </Text>
          {activeCoreFourConfig.codes.map((code) => {
            const def = getIndicatorDef(code, customIndicators);
            return (
              <BloodTrendChart
                key={code}
                indicatorCode={code}
                indicatorName={def?.nameCn ?? code}
                points={coreFourPointsMap[code] ?? []}
                milestones={showMilestones ? milestones : []}
                events={events}
                alertRule={ruleMap.get(code)}
                compact
                onPressCompact={() => {
                  setSelectedCode(code);
                  setViewMode('single');
                }}
              />
            );
          })}
        </View>
      ) : (
        <>

          {/* Main Chart */}
          <BloodTrendChart
            indicatorCode={selectedCode}
            indicatorName={indicatorDef.nameCn}
            points={points}
            milestones={showMilestones ? milestones : []}
            events={events}
            alertRule={ruleMap.get(selectedCode)}
          />

          {/* Summary Stats */}
          {stats && (
            <View style={styles.statsGrid}>
              <View style={styles.statsRow}>
                <View style={[styles.statCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
                  <Text style={[styles.statLabel, { color: palette.textMuted }]}>最新数值</Text>
                  <Text style={[styles.statValue, { color: palette.text }]}>
                    {formatIndicatorValue(stats.latest.value, selectedCode)}
                  </Text>
                  <Text style={[styles.statUnit, { color: palette.textSecondary }]}>
                    {stats.latest.unit}
                  </Text>
                </View>
                <View style={[styles.statCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
                  <Text style={[styles.statLabel, { color: palette.textMuted }]}>历史最高</Text>
                  <Text style={[styles.statValue, { color: palette.text }]}>
                    {formatIndicatorValue(stats.max, selectedCode)}
                  </Text>
                  <Text style={[styles.statUnit, { color: palette.textSecondary }]}>
                    {stats.latest.unit}
                  </Text>
                </View>
              </View>
              <View style={styles.statsRow}>
                <View style={[styles.statCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
                  <Text style={[styles.statLabel, { color: palette.textMuted }]}>历史最低</Text>
                  <Text style={[styles.statValue, { color: palette.text }]}>
                    {formatIndicatorValue(stats.min, selectedCode)}
                  </Text>
                  <Text style={[styles.statUnit, { color: palette.textSecondary }]}>
                    {stats.latest.unit}
                  </Text>
                </View>
                <View style={[styles.statCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
                  <Text style={[styles.statLabel, { color: palette.textMuted }]}>较上次变化</Text>
                  <Text
                    style={[
                      styles.statValue,
                      {
                        color:
                          stats.diff === null
                            ? palette.textMuted
                            : stats.diff > 0
                              ? palette.high
                              : stats.diff < 0
                                ? palette.primary
                                : palette.text,
                      },
                    ]}>
                    {stats.diff === null
                      ? '--'
                      : `${stats.diff > 0 ? '+' : ''}${formatIndicatorValue(stats.diff, selectedCode)}`}
                  </Text>
                  <Text style={[styles.statUnit, { color: palette.textSecondary }]}>
                    {stats.diff === null ? '仅1条记录' : stats.latest.unit}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* Clinical Note */}
          <View style={[styles.infoCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <View style={styles.infoHeader}>
              <Ionicons name="information-circle-outline" size={18} color={palette.primary} />
              <Text style={[styles.infoTitle, { color: palette.text }]}>
                临床随访提示：{indicatorDef.nameCn} ({indicatorDef.code})
              </Text>
            </View>
            <Text style={[styles.infoBody, { color: palette.textSecondary }]}>
              {indicatorDef.description}
            </Text>
          </View>

          {/* Historical List */}
          {points.length > 0 && (
            <View style={[styles.historyCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Text style={[styles.historyTitle, { color: palette.text }]}>历史检测记录</Text>
              {[...points].reverse().map((pt, idx) => {
                const relation = findNearestEventForDate(pt.reportDate, events);
                const ptEval = evaluateIndicatorAlert(
                  pt.value,
                  pt.refLow,
                  pt.refHigh,
                  ruleMap.get(selectedCode)
                );
                return (
                  <Pressable
                    key={`${pt.reportId}_${idx}`}
                    onPress={() => router.push(`/report/${pt.reportId}`)}
                    style={[
                      styles.historyRow,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
                    ]}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.historyDate, { color: palette.text }]}>
                        {pt.reportDate}
                      </Text>
                      <Text style={[styles.historyHosp, { color: palette.textMuted }]}>
                        {pt.hospitalName}
                      </Text>
                      {relation ? <Text style={styles.historyRel}>{relation.label}</Text> : null}
                    </View>
                    <Text
                      style={[
                        styles.historyVal,
                        { color: ptEval.isCritical ? '#DC2626' : palette.text },
                      ]}>
                      {formatIndicatorValue(pt.value, selectedCode)} {pt.unit}
                    </Text>
                    <FlagBadge
                      flag={pt.flag}
                      critical={ptEval.isCritical}
                      criticalDirection={ptEval.criticalReason}
                      compact
                    />
                  </Pressable>
                );
              })}
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  modeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  segmentWrap: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 11,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  careShortcutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
  },
  chipsScroll: { gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    gap: 2,
  },
  milestoneToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  milestoneToggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  statsGrid: {
    gap: 8,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 2,
  },
  statLabel: { fontSize: 12 },
  statValue: { fontSize: 20, fontWeight: '800', marginTop: 2 },
  statUnit: { fontSize: 11 },
  infoCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  infoHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  infoTitle: { flex: 1, fontSize: 14, fontWeight: '700' },
  infoBody: { fontSize: 13, lineHeight: 20 },
  historyCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  historyTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 8,
  },
  historyDate: { fontSize: 14, fontWeight: '700' },
  historyHosp: { fontSize: 12, marginTop: 1 },
  historyRel: { fontSize: 11, fontWeight: '600', color: '#7C3AED', marginTop: 2 },
  historyVal: { fontSize: 15, fontWeight: '800' },
});
