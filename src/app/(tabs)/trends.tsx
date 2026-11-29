import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BloodTrendChart, type TrendMilestone } from '@/components/BloodTrendChart';
import { FlagBadge } from '@/components/FlagBadge';
import {
  CBC_INDICATORS,
  KEY_TREND_CODES,
  formatIndicatorValue,
  getIndicatorDef,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  findNearestEventForDate,
  getIndicatorTrend,
  listEvents,
  listMedications,
  listReports,
} from '@/db/database';
import type { HealthEvent, MedicationPlan, TrendPoint } from '@/types/domain';

export default function TrendsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const { code: routeCode } = useLocalSearchParams<{ code?: string }>();
  const [selectedCode, setSelectedCode] = useState<string>(routeCode || 'WBC');
  const [points, setPoints] = useState<TrendPoint[]>([]);
  const [recordedCodes, setRecordedCodes] = useState<string[]>(KEY_TREND_CODES);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [medications, setMedications] = useState<MedicationPlan[]>([]);
  const [showMilestones, setShowMilestones] = useState(true);

  useEffect(() => {
    if (routeCode && getIndicatorDef(routeCode)) {
      setSelectedCode(routeCode);
    }
  }, [routeCode]);

  const loadData = useCallback(async () => {
    const [reports, trendPoints, eventList, medList] = await Promise.all([
      listReports(),
      getIndicatorTrend(selectedCode),
      listEvents(),
      listMedications(),
    ]);
    const present = new Set<string>(KEY_TREND_CODES);
    for (const rep of reports) {
      for (const val of rep.values) {
        present.add(val.indicatorCode);
      }
    }
    const ordered = CBC_INDICATORS.map((d) => d.code).filter((c) => present.has(c));
    setRecordedCodes(ordered.length > 0 ? ordered : KEY_TREND_CODES);
    setPoints(trendPoints);
    setEvents(eventList);
    setMedications(medList);
  }, [selectedCode]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const indicatorDef = getIndicatorDef(selectedCode) ?? CBC_INDICATORS[0];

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
    for (const med of medications) {
      items.push({
        id: `med_${med.id}`,
        date: med.startDate,
        title: med.name.replace(/（示例）$/, ''),
        kind: 'medication',
      });
    }
    return items;
  }, [events, medications]);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}>
      {/* Horizontal Indicator Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsScroll}>
        {recordedCodes.map((code) => {
          const def = getIndicatorDef(code);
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
                {code.replace('_', ' ')}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {milestones.length > 0 && (
        <View style={styles.milestoneToggleRow}>
          <Pressable
            onPress={() => setShowMilestones((prev) => !prev)}
            style={[
              styles.milestoneToggleChip,
              {
                backgroundColor: showMilestones ? 'rgba(124, 58, 237, 0.1)' : palette.card,
                borderColor: showMilestones ? '#7C3AED' : palette.border,
              },
            ]}>
            <Ionicons
              name={showMilestones ? 'flag' : 'flag-outline'}
              size={14}
              color={showMilestones ? '#7C3AED' : palette.textSecondary}
            />
            <Text
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: showMilestones ? '#7C3AED' : palette.textSecondary,
              }}>
              {showMilestones ? '已叠加事件/用药节点（点击节点查看详情）' : '显示事件/用药节点'}
            </Text>
          </Pressable>
        </View>
      )}

      {/* Main Chart */}
      <BloodTrendChart
        indicatorCode={selectedCode}
        indicatorName={indicatorDef.nameCn}
        points={points}
        milestones={showMilestones ? milestones : []}
        events={events}
      />

      {/* Summary Stats */}
      {stats && (
        <View style={styles.statsGrid}>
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
      )}

      {/* Clinical Note */}
      <View style={[styles.infoCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.infoHeader}>
          <Ionicons name="information-circle-outline" size={18} color={palette.primary} />
          <Text style={[styles.infoTitle, { color: palette.text }]}>
            指标说明：{indicatorDef.nameCn} ({indicatorDef.code})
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
            return (
              <Pressable
                key={`${pt.reportId}_${idx}`}
                onPress={() => router.push(`/report/${pt.reportId}`)}
                style={[
                  styles.historyRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
                ]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.historyDate, { color: palette.text }]}>{pt.reportDate}</Text>
                  <Text style={[styles.historyHosp, { color: palette.textMuted }]}>
                    {pt.hospitalName}
                  </Text>
                  {relation ? (
                    <Text style={styles.historyRel}>{relation.label}</Text>
                  ) : null}
                </View>
                <Text style={[styles.historyVal, { color: palette.text }]}>
                  {formatIndicatorValue(pt.value, selectedCode)} {pt.unit}
                </Text>
                <FlagBadge flag={pt.flag} compact />
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  chipsScroll: { gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    gap: 2,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statCard: {
    width: '48.8%',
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
  infoTitle: { fontSize: 14, fontWeight: '700' },
  infoBody: { fontSize: 13, lineHeight: 20 },
  historyCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  historyTitle: { fontSize: 15, fontWeight: '700', marginBottom: 6 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  historyDate: { fontSize: 13, fontWeight: '700' },
  historyHosp: { fontSize: 12, marginTop: 2 },
  historyRel: { fontSize: 11, fontWeight: '600', color: '#7C3AED', marginTop: 2 },
  historyVal: { fontSize: 14, fontWeight: '700' },
  milestoneToggleRow: { flexDirection: 'row' },
  milestoneToggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
});
