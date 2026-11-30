import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { FlagBadge } from '@/components/FlagBadge';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { VisitSummaryModal } from '@/components/VisitSummaryModal';
import {
  REPORT_TYPE_BADGE_COLORS,
  REPORT_TYPE_LABELS,
  REPORT_TYPE_ORDER,
  evaluateIndicatorAlert,
  formatIndicatorValue,
  normalizeReportType,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_PROFILE_ID,
  findNearestEventForDate,
  getActiveProfileId,
  getAlertRules,
  listEvents,
  listMedications,
  listProfiles,
  listReports,
  normalizeProfileId,
} from '@/db/database';
import type {
  HealthEvent,
  IndicatorAlertRule,
  MedicationPlan,
  MemberProfile,
  ReportSourceType,
  ReportType,
  ReportWithValues,
} from '@/types/domain';

const SOURCE_LABELS: Record<ReportSourceType, string> = {
  pdf: 'PDF 导入',
  image: '图片识别',
  text: '文本解析',
  manual: '手动录入',
  sample: '示例数据',
};

export default function ReportsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const [reports, setReports] = useState<ReportWithValues[]>([]);
  const [medications, setMedications] = useState<MedicationPlan[]>([]);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [alertRules, setAlertRules] = useState<IndicatorAlertRule[]>([]);
  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);
  const [typeFilter, setTypeFilter] = useState<'all' | ReportType>('all');
  const [query, setQuery] = useState('');
  const [onlyAbnormal, setOnlyAbnormal] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const loadReports = useCallback(async (overrideProfileId?: string) => {
    const [profileList, storedActiveId] = await Promise.all([
      listProfiles(),
      getActiveProfileId(),
    ]);
    const profId = normalizeProfileId(overrideProfileId ?? storedActiveId);
    setProfiles(profileList);
    setActiveProfileIdState(profId);

    const [data, medList, eventList, rules] = await Promise.all([
      listReports(profId),
      listMedications(profId),
      listEvents(profId),
      getAlertRules(),
    ]);
    setReports(data);
    setMedications(medList);
    setEvents(eventList);
    setAlertRules(rules);
  }, []);

  const ruleMap = useMemo(() => new Map(alertRules.map((r) => [r.code, r])), [alertRules]);

  useFocusEffect(
    useCallback(() => {
      loadReports();
    }, [loadReports])
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reports.filter((rep) => {
      if (typeFilter !== 'all' && normalizeReportType(rep.reportType) !== typeFilter) {
        return false;
      }
      const hasAttention = rep.values.some((v) => {
        const ev = evaluateIndicatorAlert(v.value, v.refLow, v.refHigh, ruleMap.get(v.indicatorCode));
        return ev.isCritical || v.flag !== 'normal';
      });
      if (onlyAbnormal && !hasAttention) return false;
      if (!q) return true;
      return (
        rep.hospitalName.toLowerCase().includes(q) ||
        rep.reportDate.includes(q) ||
        rep.patientNote.toLowerCase().includes(q) ||
        (rep.sourceFileName?.toLowerCase().includes(q) ?? false) ||
        rep.values.some(
          (v) =>
            v.indicatorName.toLowerCase().includes(q) || v.indicatorCode.toLowerCase().includes(q)
        )
      );
    });
  }, [reports, typeFilter, query, onlyAbnormal, ruleMap]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <View style={styles.toolbar}>
        {profiles.length > 0 && (
          <ProfileSwitcher
            profiles={profiles}
            activeProfileId={activeProfileId}
            onProfileChange={(nextId) => {
              void loadReports(nextId);
            }}
          />
        )}
        <View
          style={[
            styles.searchBox,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}>
          <Ionicons name="search-outline" size={18} color={palette.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜索医院、日期、指标或备注..."
            placeholderTextColor={palette.textMuted}
            style={[styles.searchInput, { color: palette.text }]}
          />
          {query ? (
            <Pressable onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={[
            { key: 'all' as const, label: `全部 (${reports.length})` },
            ...REPORT_TYPE_ORDER.map((t) => ({
              key: t,
              label: `${REPORT_TYPE_LABELS[t]} (${reports.filter((r) => normalizeReportType(r.reportType) === t).length})`,
            })),
          ]}
          keyExtractor={(item) => item.key}
          contentContainerStyle={{ gap: 6 }}
          renderItem={({ item: tab }) => {
            const active = typeFilter === tab.key;
            return (
              <Pressable
                onPress={() => setTypeFilter(tab.key)}
                style={[
                  styles.filterChip,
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
                  {tab.label}
                </Text>
              </Pressable>
            );
          }}
        />

        <View style={styles.filterRow}>
          <Pressable
            onPress={() => setOnlyAbnormal((prev) => !prev)}
            style={[
              styles.filterChip,
              {
                backgroundColor: onlyAbnormal ? palette.highSoft : palette.card,
                borderColor: onlyAbnormal ? palette.high : palette.border,
              },
            ]}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: onlyAbnormal ? palette.high : palette.textSecondary,
              }}>
              仅看异常
            </Text>
          </Pressable>

          <View style={styles.toolbarActions}>
            <Pressable
              onPress={() => router.push('/compare-reports')}
              style={[styles.secondaryBtn, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Ionicons name="git-compare-outline" size={15} color={palette.primary} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>多期对比</Text>
            </Pressable>

            <Pressable
              onPress={() => setSummaryOpen(true)}
              style={[styles.secondaryBtn, { backgroundColor: palette.primarySurface, borderColor: palette.primary }]}>
              <Ionicons name="clipboard-outline" size={15} color={palette.primaryDark} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>问诊摘要</Text>
            </Pressable>

            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/import-report',
                  params:
                    typeFilter !== 'all'
                      ? { mode: 'pdf', reportType: typeFilter }
                      : { mode: 'pdf' },
                })
              }
              style={[styles.addBtn, { backgroundColor: palette.primary }]}>
              <Ionicons name="add" size={16} color="#FFFFFF" />
              <Text style={styles.addBtnText}>导入</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={[styles.emptyBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Ionicons name="document-text-outline" size={40} color={palette.textMuted} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>暂无匹配的检验报告</Text>
            <Text style={[styles.emptySub, { color: palette.textMuted }]}>
              点击右上角「导入/新建报告」添加您的化验单。
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const evaluated = item.values.map((v) => ({
            val: v,
            evalResult: evaluateIndicatorAlert(
              v.value,
              v.refLow,
              v.refHigh,
              ruleMap.get(v.indicatorCode)
            ),
          }));
          const attentionItems = evaluated
            .filter((x) => x.evalResult.isCritical || x.val.flag !== 'normal')
            .sort((a, b) => Number(b.evalResult.isCritical) - Number(a.evalResult.isCritical));
          const hasCritical = attentionItems.some((x) => x.evalResult.isCritical);
          const eventRel = findNearestEventForDate(item.reportDate, events);
          return (
            <Pressable
              onPress={() => router.push(`/report/${item.id}`)}
              style={({ pressed }) => [
                styles.reportCard,
                {
                  backgroundColor: palette.card,
                  borderColor: hasCritical ? '#DC2626' : palette.border,
                  borderWidth: hasCritical ? 1.5 : 1,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}>
              <View style={styles.cardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.dateText, { color: palette.primary }]}>
                    {item.reportDate}
                  </Text>
                  <Text style={[styles.hospText, { color: palette.text }]}>
                    {item.hospitalName}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={[
                      styles.sourceTag,
                      {
                        backgroundColor:
                          REPORT_TYPE_BADGE_COLORS[normalizeReportType(item.reportType)].bg,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.sourceTagText,
                        {
                          color:
                            REPORT_TYPE_BADGE_COLORS[normalizeReportType(item.reportType)].text,
                        },
                      ]}>
                      {REPORT_TYPE_LABELS[normalizeReportType(item.reportType)]}
                    </Text>
                  </View>
                  <View style={[styles.sourceTag, { backgroundColor: palette.cardAlt }]}>
                    <Text style={[styles.sourceTagText, { color: palette.textSecondary }]}>
                      {SOURCE_LABELS[item.sourceType]}
                    </Text>
                  </View>
                </View>
              </View>

              {eventRel ? (
                <View style={styles.eventRelRow}>
                  <Ionicons name="calendar-outline" size={13} color="#7C3AED" />
                  <Text style={styles.eventRelText}>{eventRel.label}</Text>
                </View>
              ) : null}

              {item.patientNote ? (
                <Text style={[styles.noteText, { color: palette.textSecondary }]} numberOfLines={2}>
                  备注：{item.patientNote}
                </Text>
              ) : null}

              <View style={styles.cardFooter}>
                <Text style={[styles.countText, { color: palette.textMuted }]}>
                  共 {item.values.length} 项指标
                </Text>
                {attentionItems.length === 0 ? (
                  <FlagBadge flag="normal" />
                ) : (
                  <View style={styles.abnBadgeRow}>
                    {attentionItems.slice(0, 2).map(({ val: a, evalResult }) => {
                      const dir =
                        evalResult.criticalReason ??
                        (a.flag === 'high' ? 'high' : a.flag === 'low' ? 'low' : null);
                      const arrow = dir === 'high' ? '↑' : dir === 'low' ? '↓' : '!';
                      return (
                        <View
                          key={a.id}
                          style={[
                            styles.abnPill,
                            {
                              backgroundColor: evalResult.isCritical
                                ? '#DC2626'
                                : a.flag === 'high'
                                  ? palette.highSoft
                                  : palette.lowSoft,
                            },
                          ]}>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: evalResult.isCritical
                                ? '#FFFFFF'
                                : a.flag === 'high'
                                  ? palette.high
                                  : palette.low,
                            }}>
                            {evalResult.isCritical ? '警戒 ' : ''}
                            {a.indicatorCode} {formatIndicatorValue(a.value, a.indicatorCode)} {arrow}
                          </Text>
                        </View>
                      );
                    })}
                    {attentionItems.length > 2 && (
                      <Text style={{ fontSize: 11, color: palette.textMuted }}>
                        +{attentionItems.length - 2} 项
                      </Text>
                    )}
                  </View>
                )}
              </View>
            </Pressable>
          );
        }}
      />

      <VisitSummaryModal
        visible={summaryOpen}
        onClose={() => setSummaryOpen(false)}
        reports={reports}
        medications={medications}
        events={events}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: { padding: 16, paddingBottom: 8, gap: 10 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 42,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14 },
  filterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  addBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  listContent: { padding: 16, paddingTop: 6, gap: 12, paddingBottom: 32 },
  emptyBox: {
    padding: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
    marginTop: 20,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center' },
  reportCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
    gap: 8,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  dateText: { fontSize: 12, fontWeight: '700' },
  hospText: { fontSize: 16, fontWeight: '700', marginTop: 2 },
  sourceTag: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  sourceTagText: { fontSize: 11, fontWeight: '600' },
  eventRelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  eventRelText: { fontSize: 12, fontWeight: '600', color: '#7C3AED' },
  noteText: { fontSize: 13 },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    gap: 8,
  },
  countText: { fontSize: 12 },
  abnBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' },
  abnPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
});
