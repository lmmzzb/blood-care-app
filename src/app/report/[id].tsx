import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { FlagBadge } from '@/components/FlagBadge';
import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  REPORT_TYPE_BADGE_COLORS,
  REPORT_TYPE_LABELS,
  evaluateIndicatorAlert,
  formatIndicatorValue,
  getIndicatorDef,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  computeEventDayStats,
  deleteReport,
  findNearestEventForDate,
  getAlertRules,
  getCustomIndicators,
  getReportById,
  listEvents,
  normalizeProfileId,
} from '@/db/database';
import type {
  CustomIndicatorDef,
  HealthEvent,
  IndicatorAlertRule,
  IndicatorCategory,
  ReportValue,
  ReportWithValues,
} from '@/types/domain';

export default function ReportDetailScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [report, setReport] = useState<ReportWithValues | null>(null);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [alertRules, setAlertRules] = useState<IndicatorAlertRule[]>([]);
  const [customIndicators, setCustomIndicators] = useState<CustomIndicatorDef[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    const [data, rules, customs] = await Promise.all([
      getReportById(id),
      getAlertRules(),
      getCustomIndicators(),
    ]);
    const eventList = data ? await listEvents(normalizeProfileId(data.profileId)) : [];
    setReport(data);
    setEvents(eventList);
    setAlertRules(rules);
    setCustomIndicators(customs);
    if (data && eventList.length > 0) {
      const nearest = findNearestEventForDate(data.reportDate, eventList);
      setSelectedEventId((prev) =>
        prev && eventList.some((e) => e.id === prev) ? prev : nearest?.event.id ?? eventList[0].id
      );
    } else {
      setSelectedEventId(null);
    }
    setLoading(false);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      loadReport();
    }, [loadReport])
  );

  const grouped = useMemo(() => {
    if (!report) return [];
    const buckets = new Map<IndicatorCategory, ReportValue[]>();
    for (const val of report.values) {
      const cat = getIndicatorDef(val.indicatorCode, customIndicators)?.category ?? 'custom';
      const arr = buckets.get(cat) ?? [];
      arr.push(val);
      buckets.set(cat, arr);
    }
    return CATEGORY_ORDER.filter((c) => buckets.has(c)).map((c) => ({
      category: c,
      title: CATEGORY_LABELS[c],
      items: buckets.get(c) ?? [],
    }));
  }, [report, customIndicators]);

  const handleDelete = () => {
    if (!report) return;
    const runDelete = async () => {
      await deleteReport(report.id);
      router.back();
    };
    if (Platform.OS === 'web') {
      runDelete();
      return;
    }
    Alert.alert('删除报告', '确定删除这份检验记录吗？此操作无法撤销。', [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: runDelete },
    ]);
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: palette.background }]}>
        <ActivityIndicator size="large" color={palette.primary} />
      </View>
    );
  }

  if (!report) {
    return (
      <View style={[styles.center, { backgroundColor: palette.background }]}>
        <Text style={{ color: palette.textSecondary }}>未找到该检验报告</Text>
      </View>
    );
  }

  const ruleMap = useMemo(() => new Map(alertRules.map((r) => [r.code, r])), [alertRules]);

  const abnormalCount = report.values.filter((v) => v.flag !== 'normal').length;
  const criticalCount = report.values.filter(
    (v) => evaluateIndicatorAlert(v.value, v.refLow, v.refHigh, ruleMap.get(v.indicatorCode)).isCritical
  ).length;
  const activeEvent = events.find((e) => e.id === selectedEventId) ?? events[0] ?? null;
  const activeEventStats = activeEvent
    ? computeEventDayStats(activeEvent.eventDate, report.reportDate)
    : null;
  const activeEventLabel =
    activeEvent && activeEventStats
      ? activeEventStats.isToday
        ? `「${activeEvent.title}」当天`
        : activeEventStats.isFuture
          ? `距「${activeEvent.title}」还有 ${activeEventStats.days} 天`
          : `距「${activeEvent.title}」第 ${activeEventStats.days} 天`
      : null;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}>
      {/* Meta Card */}
      <View style={[styles.metaCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.metaTop}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Text style={[styles.metaDate, { color: palette.primary }]}>{report.reportDate}</Text>
              <View
                style={[
                  styles.summaryPill,
                  {
                    backgroundColor:
                      REPORT_TYPE_BADGE_COLORS[normalizeReportType(report.reportType)].bg,
                  },
                ]}>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color: REPORT_TYPE_BADGE_COLORS[normalizeReportType(report.reportType)].text,
                  }}>
                  {REPORT_TYPE_LABELS[normalizeReportType(report.reportType)]}
                </Text>
              </View>
            </View>
            <Text style={[styles.metaHosp, { color: palette.text }]}>{report.hospitalName}</Text>
          </View>
          <View style={styles.metaActions}>
            <Pressable
              onPress={() =>
                router.push({ pathname: '/import-report', params: { editId: report.id } })
              }
              style={[styles.actionBtn, { backgroundColor: palette.primarySurface }]}>
              <Ionicons name="create-outline" size={16} color={palette.primary} />
              <Text style={{ color: palette.primaryDark, fontSize: 12, fontWeight: '700' }}>
                编辑
              </Text>
            </Pressable>
            <Pressable
              onPress={handleDelete}
              style={[styles.actionBtn, { backgroundColor: palette.highSoft }]}>
              <Ionicons name="trash-outline" size={16} color={palette.high} />
              <Text style={{ color: palette.high, fontSize: 12, fontWeight: '700' }}>删除</Text>
            </Pressable>
          </View>
        </View>

        {report.sourceFileName ? (
          <Text style={[styles.metaInfo, { color: palette.textMuted }]}>
            来源文件：{report.sourceFileName}
          </Text>
        ) : null}
        {report.patientNote ? (
          <Text style={[styles.metaNote, { color: palette.textSecondary }]}>
            备注：{report.patientNote}
          </Text>
        ) : null}

        <View style={styles.summaryRow}>
          <View style={[styles.summaryPill, { backgroundColor: palette.cardAlt }]}>
            <Text style={{ color: palette.text, fontSize: 12, fontWeight: '700' }}>
              总指标 {report.values.length} 项
            </Text>
          </View>
          <View
            style={[
              styles.summaryPill,
              { backgroundColor: abnormalCount > 0 ? palette.highSoft : palette.normalSoft },
            ]}>
            <Text
              style={{
                color: abnormalCount > 0 ? palette.high : palette.normal,
                fontSize: 12,
                fontWeight: '700',
              }}>
              {abnormalCount > 0 ? `异常 ${abnormalCount} 项` : '全部正常'}
            </Text>
          </View>
          {criticalCount > 0 ? (
            <View style={[styles.summaryPill, { backgroundColor: '#DC2626' }]}>
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                重点关注 {criticalCount} 项
              </Text>
            </View>
          ) : null}
          {activeEventLabel ? (
            <View style={[styles.summaryPill, { backgroundColor: 'rgba(124, 58, 237, 0.1)' }]}>
              <Text style={{ color: '#7C3AED', fontSize: 12, fontWeight: '700' }}>
                {activeEventLabel}
              </Text>
            </View>
          ) : null}
        </View>

        {events.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.eventSwitchRow}>
            <Text style={{ fontSize: 11, color: palette.textMuted, alignSelf: 'center' }}>
              关联事件：
            </Text>
            {events.map((ev) => {
              const selected = ev.id === activeEvent?.id;
              return (
                <Pressable
                  key={ev.id}
                  onPress={() => setSelectedEventId(ev.id)}
                  style={[
                    styles.eventSwitchChip,
                    {
                      backgroundColor: selected ? 'rgba(124, 58, 237, 0.12)' : palette.cardAlt,
                      borderColor: selected ? '#7C3AED' : palette.border,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '600',
                      color: selected ? '#7C3AED' : palette.textSecondary,
                    }}>
                    {ev.title}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      {/* Categorized Indicators */}
      {grouped.map((group) => (
        <View
          key={group.category}
          style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.groupTitle, { color: palette.text }]}>{group.title}</Text>
          {group.items.map((item, idx) => {
            const evalResult = evaluateIndicatorAlert(
              item.value,
              item.refLow,
              item.refHigh,
              ruleMap.get(item.indicatorCode)
            );
            return (
              <Pressable
                key={item.id}
                onPress={() =>
                  router.push({ pathname: '/(tabs)/trends', params: { code: item.indicatorCode } })
                }
                style={[
                  styles.row,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
                  evalResult.isCritical && styles.criticalRow,
                ]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.indName, { color: palette.text }]}>{item.indicatorName}</Text>
                  <Text style={[styles.indRef, { color: palette.textMuted }]}>
                    {item.indicatorCode} · 参考值{' '}
                    {item.refLow !== null && item.refHigh !== null
                      ? `${item.refLow} ~ ${item.refHigh}`
                      : '未设置'}
                  </Text>
                </View>

                <View style={styles.rowRight}>
                  <View style={styles.valWrap}>
                    <Text
                      style={[
                        styles.indVal,
                        {
                          color: evalResult.isCritical
                            ? '#DC2626'
                            : item.flag === 'high'
                              ? palette.high
                              : item.flag === 'low'
                                ? palette.low
                                : palette.text,
                        },
                      ]}>
                      {formatIndicatorValue(item.value, item.indicatorCode)}
                    </Text>
                    <Text style={[styles.indUnit, { color: palette.textMuted }]}>{item.unit}</Text>
                  </View>
                  <FlagBadge
                    flag={item.flag}
                    critical={evalResult.isCritical}
                    criticalDirection={evalResult.criticalReason}
                    compact
                  />
                  <Ionicons name="trending-up-outline" size={16} color={palette.primary} />
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}

      <MedicalDisclaimer />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  metaCard: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 8 },
  metaTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  metaDate: { fontSize: 13, fontWeight: '700' },
  metaHosp: { fontSize: 18, fontWeight: '800', marginTop: 2 },
  metaActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  metaInfo: { fontSize: 12 },
  metaNote: { fontSize: 13 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  summaryPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  eventSwitchRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  eventSwitchChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  groupCard: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 4 },
  groupTitle: { fontSize: 15, fontWeight: '800', marginBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    gap: 8,
  },
  criticalRow: {
    backgroundColor: 'rgba(220, 38, 38, 0.08)',
    borderLeftWidth: 3,
    borderLeftColor: '#DC2626',
    paddingHorizontal: 8,
    marginHorizontal: -8,
    borderRadius: 8,
  },
  indName: { fontSize: 14, fontWeight: '700' },
  indRef: { fontSize: 11, marginTop: 2 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  valWrap: { alignItems: 'flex-end' },
  indVal: { fontSize: 16, fontWeight: '800' },
  indUnit: { fontSize: 10 },
});
