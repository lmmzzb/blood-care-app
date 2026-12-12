import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';

import { FlagBadge } from '@/components/FlagBadge';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { VisitSummaryModal } from '@/components/VisitSummaryModal';
import {
  CORE_CBC_FOUR_CODES,
  KEY_CODES_BY_REPORT_TYPE,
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
  listHealthLogs,
  listMedications,
  listProfiles,
  listReports,
  normalizeProfileId,
  setReportPinned,
} from '@/db/database';
import type {
  DailyHealthLog,
  HealthEvent,
  IndicatorAlertRule,
  MedicationPlan,
  MemberProfile,
  ReportSourceType,
  ReportType,
  ReportValue,
  ReportWithValues,
} from '@/types/domain';

const SOURCE_LABELS: Record<ReportSourceType, string> = {
  pdf: 'PDF',
  image: '识图',
  text: '文本',
  manual: '手录',
  sample: '示例',
};

const CORE_SHORT_NAMES: Record<string, string> = {
  WBC: '白细胞',
  NEUT_ABS: '中性粒#',
  HGB: '血红蛋白',
  PLT: '血小板',
};

const QUICK_IMPORT_OPTIONS: Array<{
  mode: 'pdf' | 'image' | 'text' | 'manual';
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
}> = [
  { mode: 'pdf', label: 'PDF导入', icon: 'document-attach', color: '#0D9488' },
  { mode: 'image', label: '拍照/识图', icon: 'camera', color: '#0284C7' },
  { mode: 'text', label: '粘贴文本', icon: 'clipboard', color: '#7C3AED' },
  { mode: 'manual', label: '手动录入', icon: 'create', color: '#EA580C' },
];

interface ReportMonthSection {
  monthKey: string; // YYYY-MM
  title: string; // YYYY年MM月
  totalCount: number;
  pinnedCount: number;
  criticalCount: number;
  collapsed: boolean;
  data: ReportWithValues[];
}

export default function ReportsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const [reports, setReports] = useState<ReportWithValues[]>([]);
  const [medications, setMedications] = useState<MedicationPlan[]>([]);
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [healthLogs, setHealthLogs] = useState<DailyHealthLog[]>([]);
  const [alertRules, setAlertRules] = useState<IndicatorAlertRule[]>([]);
  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);

  const [typeFilter, setTypeFilter] = useState<'all' | ReportType>('all');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [onlyAbnormal, setOnlyAbnormal] = useState(false);
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [spotlightCollapsed, setSpotlightCollapsed] = useState(false);
  const [manualCollapsedMonths, setManualCollapsedMonths] = useState<Record<string, boolean>>({});
  const [summaryOpen, setSummaryOpen] = useState(false);

  const loadReports = useCallback(async (overrideProfileId?: string) => {
    const [profileList, storedActiveId] = await Promise.all([
      listProfiles(),
      getActiveProfileId(),
    ]);
    const profId = normalizeProfileId(overrideProfileId ?? storedActiveId);
    setProfiles(profileList);
    setActiveProfileIdState(profId);

    const [data, medList, eventList, hLogs, rules] = await Promise.all([
      listReports(profId),
      listMedications(profId),
      listEvents(profId),
      listHealthLogs(profId),
      getAlertRules(),
    ]);
    setReports(data);
    setMedications(medList);
    setEvents(eventList);
    setHealthLogs(hLogs);
    setAlertRules(rules);
  }, []);

  const ruleMap = useMemo(() => new Map(alertRules.map((r) => [r.code, r])), [alertRules]);

  useFocusEffect(
    useCallback(() => {
      loadReports();
    }, [loadReports])
  );

  const typeCounts = useMemo(() => {
    const counts: Record<ReportType, number> = {
      blood_routine: 0,
      biochemistry: 0,
      drug_level: 0,
      infection: 0,
      bone_marrow: 0,
      mrd: 0,
      gene: 0,
      chimerism: 0,
      coagulation: 0,
      other: 0,
    };
    for (const r of reports) {
      counts[normalizeReportType(r.reportType)]++;
    }
    return counts;
  }, [reports]);

  const recordedStages = useMemo(() => {
    const set = new Set<string>();
    for (const r of reports) {
      if (r.treatmentStage?.trim()) {
        set.add(r.treatmentStage.trim());
      }
    }
    return Array.from(set);
  }, [reports]);

  const pinnedTotal = useMemo(() => reports.filter((r) => r.pinned).length, [reports]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reports.filter((rep) => {
      if (typeFilter !== 'all' && normalizeReportType(rep.reportType) !== typeFilter) {
        return false;
      }
      if (stageFilter !== 'all' && (rep.treatmentStage?.trim() || '') !== stageFilter) {
        return false;
      }
      if (onlyPinned && !rep.pinned) {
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
        (rep.treatmentStage?.toLowerCase().includes(q) ?? false) ||
        (rep.sourceFileName?.toLowerCase().includes(q) ?? false) ||
        rep.values.some(
          (v) =>
            v.indicatorName.toLowerCase().includes(q) || v.indicatorCode.toLowerCase().includes(q)
        )
      );
    });
  }, [reports, typeFilter, stageFilter, onlyPinned, query, onlyAbnormal, ruleMap]);

  // Lock spotlight onto the latest CBC when viewing 'all' so a normal coagulation sheet never hides low PLT/ANC
  const spotlightReport = useMemo(() => {
    if (reports.length === 0) return null;
    if (typeFilter === 'all') {
      return reports.find((r) => normalizeReportType(r.reportType) === 'blood_routine') ?? reports[0];
    }
    return reports.find((r) => normalizeReportType(r.reportType) === typeFilter) ?? null;
  }, [reports, typeFilter]);

  const prevSameTypeReport = useMemo(() => {
    if (!spotlightReport) return null;
    const sType = normalizeReportType(spotlightReport.reportType);
    return (
      reports.find(
        (r) => r.id !== spotlightReport.id && normalizeReportType(r.reportType) === sType && r.reportDate <= spotlightReport.reportDate
      ) ?? null
    );
  }, [reports, spotlightReport]);

  const forceExpandAll = Boolean(
    query.trim() || onlyPinned || stageFilter !== 'all' || (typeFilter !== 'all' && typeFilter !== 'blood_routine')
  );

  const sections = useMemo<ReportMonthSection[]>(() => {
    const groups = new Map<string, ReportWithValues[]>();
    for (const rep of filtered) {
      const monthKey = rep.reportDate.slice(0, 7) || '未知月份';
      const list = groups.get(monthKey) ?? [];
      list.push(rep);
      groups.set(monthKey, list);
    }

    const keys = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
    return keys.map((monthKey, idx) => {
      const items = groups.get(monthKey) ?? [];
      const [y, m] = monthKey.split('-');
      const title = y && m ? `${y}年${m}月` : monthKey;
      const defaultCollapsed = !forceExpandAll && idx >= 2;
      const isCollapsed =
        manualCollapsedMonths[monthKey] !== undefined
          ? manualCollapsedMonths[monthKey]
          : defaultCollapsed;
      const pinnedCount = items.filter((r) => r.pinned).length;
      const criticalCount = items.filter((r) =>
        r.values.some(
          (v) => evaluateIndicatorAlert(v.value, v.refLow, v.refHigh, ruleMap.get(v.indicatorCode)).isCritical
        )
      ).length;

      return {
        monthKey,
        title,
        totalCount: items.length,
        pinnedCount,
        criticalCount,
        collapsed: isCollapsed,
        data: isCollapsed ? [] : items,
      };
    });
  }, [filtered, forceExpandAll, manualCollapsedMonths, ruleMap]);

  const toggleMonthSection = (monthKey: string, currentCollapsed: boolean) => {
    setManualCollapsedMonths((prev) => ({
      ...prev,
      [monthKey]: !currentCollapsed,
    }));
  };

  const handleToggleCardPin = async (item: ReportWithValues) => {
    const nextPinned = !item.pinned;
    await setReportPinned(item.id, nextPinned);
    setReports((prev) =>
      prev.map((r) => (r.id === item.id ? { ...r, pinned: nextPinned } : r))
    );
  };

  const openImport = (mode: 'pdf' | 'image' | 'text' | 'manual') => {
    router.push({
      pathname: '/import-report',
      params:
        typeFilter !== 'all'
          ? { mode, reportType: typeFilter }
          : { mode },
    });
  };

  const renderCardIndicators = (item: ReportWithValues, repType: ReportType) => {
    const valByCode = new Map<string, ReportValue>(item.values.map((v) => [v.indicatorCode, v]));

    // Blood routine: fixed 4-column hematology strip (WBC / ANC / HGB / PLT)
    if (repType === 'blood_routine' && CORE_CBC_FOUR_CODES.some((c) => valByCode.has(c))) {
      return (
        <View style={styles.coreFourStrip}>
          {CORE_CBC_FOUR_CODES.map((code) => {
            const val = valByCode.get(code);
            if (!val) {
              return (
                <View key={code} style={[styles.coreCell, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
                  <Text style={[styles.coreCellLabel, { color: palette.textMuted }]}>
                    {CORE_SHORT_NAMES[code]}
                  </Text>
                  <Text style={[styles.coreCellVal, { color: palette.textMuted }]}>--</Text>
                </View>
              );
            }
            const ev = evaluateIndicatorAlert(val.value, val.refLow, val.refHigh, ruleMap.get(code));
            const arrow = val.flag === 'high' ? '↑' : val.flag === 'low' ? '↓' : '';
            return (
              <View
                key={code}
                style={[
                  styles.coreCell,
                  {
                    backgroundColor: ev.isCritical
                      ? 'rgba(220, 38, 38, 0.1)'
                      : val.flag === 'high'
                        ? palette.highSoft
                        : val.flag === 'low'
                          ? palette.lowSoft
                          : palette.cardAlt,
                    borderColor: ev.isCritical ? '#DC2626' : palette.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.coreCellLabel,
                    { color: ev.isCritical ? '#DC2626' : palette.textSecondary },
                  ]}
                  numberOfLines={1}>
                  {CORE_SHORT_NAMES[code]}
                </Text>
                <Text
                  style={[
                    styles.coreCellVal,
                    {
                      color: ev.isCritical
                        ? '#DC2626'
                        : val.flag === 'high'
                          ? palette.high
                          : val.flag === 'low'
                            ? palette.low
                            : palette.text,
                    },
                  ]}
                  numberOfLines={1}>
                  {formatIndicatorValue(val.value, code)}
                  {arrow}
                </Text>
              </View>
            );
          })}
        </View>
      );
    }

    // Specialized panels: prioritize key codes of this report type + critical/abnormal items
    const keySet = new Set(KEY_CODES_BY_REPORT_TYPE[repType]);
    const prioritized = [...item.values].sort((a, b) => {
      const aCrit = Number(
        evaluateIndicatorAlert(a.value, a.refLow, a.refHigh, ruleMap.get(a.indicatorCode)).isCritical
      );
      const bCrit = Number(
        evaluateIndicatorAlert(b.value, b.refLow, b.refHigh, ruleMap.get(b.indicatorCode)).isCritical
      );
      if (bCrit !== aCrit) return bCrit - aCrit;
      const aAbn = Number(a.flag !== 'normal');
      const bAbn = Number(b.flag !== 'normal');
      if (bAbn !== aAbn) return bAbn - aAbn;
      return Number(keySet.has(b.indicatorCode)) - Number(keySet.has(a.indicatorCode));
    });

    const displaySlice = prioritized.slice(0, 4);
    const abnTotal = item.values.filter((v) => v.flag !== 'normal').length;

    return (
      <View style={[styles.cardFooter, { borderTopColor: palette.border }]}>
        <View style={styles.abnBadgeRow}>
          {displaySlice.map((a) => {
            const evalResult = evaluateIndicatorAlert(
              a.value,
              a.refLow,
              a.refHigh,
              ruleMap.get(a.indicatorCode)
            );
            const arrow = a.flag === 'high' ? '↑' : a.flag === 'low' ? '↓' : '';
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
                        : a.flag === 'low'
                          ? palette.lowSoft
                          : palette.cardAlt,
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
                        : a.flag === 'low'
                          ? palette.low
                          : palette.textSecondary,
                  }}>
                  {a.indicatorName.slice(0, 6)} {formatIndicatorValue(a.value, a.indicatorCode)}
                  {a.unit === '%' ? '%' : ''} {arrow}
                </Text>
              </View>
            );
          })}
        </View>
        {abnTotal === 0 ? (
          <FlagBadge flag="normal" compact />
        ) : item.values.length > 4 ? (
          <Text style={{ fontSize: 11, color: palette.textMuted }}>共{item.values.length}项</Text>
        ) : null}
      </View>
    );
  };

  const listHeader = (
    <View style={styles.headerStack}>
      {profiles.length > 0 && (
        <ProfileSwitcher
          profiles={profiles}
          activeProfileId={activeProfileId}
          onProfileChange={(nextId) => {
            void loadReports(nextId);
          }}
        />
      )}

      {/* Compact Single-Row Quick Import Strip */}
      <View style={[styles.compactImportBar, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.compactImportTop}>
          <Text style={[styles.importTitle, { color: palette.text }]}>录入检查报告</Text>
          <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primaryDark }}>
            累计 {reports.length} 份{pinnedTotal > 0 ? ` · 星标 ${pinnedTotal}` : ''}
          </Text>
        </View>
        <View style={styles.compactImportBtns}>
          {QUICK_IMPORT_OPTIONS.map((opt) => (
            <Pressable
              key={opt.mode}
              onPress={() => openImport(opt.mode)}
              style={({ pressed }) => [
                styles.compactImportChip,
                {
                  backgroundColor: `${opt.color}12`,
                  borderColor: `${opt.color}38`,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}>
              <Ionicons name={opt.icon} size={14} color={opt.color} />
              <Text style={{ fontSize: 11, fontWeight: '800', color: opt.color }} numberOfLines={1}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Clinical Tools Strip (Compare / Care Logs / Visit Summary) */}
      <View style={styles.toolsRow}>
        <Pressable
          onPress={() => router.push('/compare-reports')}
          style={[styles.toolCompactBtn, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Ionicons name="git-compare-outline" size={15} color={palette.primary} />
          <Text style={[styles.toolBtnTitle, { color: palette.text }]}>多期对比</Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/care-logs')}
          style={[styles.toolCompactBtn, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Ionicons name="thermometer-outline" size={15} color="#EA580C" />
          <Text style={[styles.toolBtnTitle, { color: palette.text }]}>体征/输血</Text>
        </Pressable>

        <Pressable
          onPress={() => setSummaryOpen(true)}
          style={[
            styles.toolCompactBtn,
            { backgroundColor: palette.primarySurface, borderColor: palette.primarySoft },
          ]}>
          <Ionicons name="clipboard-outline" size={15} color={palette.primaryDark} />
          <Text style={[styles.toolBtnTitle, { color: palette.primaryDark }]}>问诊摘要</Text>
        </Pressable>
      </View>

      {/* Collapsible Smart Latest Spotlight */}
      {spotlightReport ? (
        <View
          style={[
            styles.spotlightBox,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}>
          <View style={styles.spotlightHeader}>
            <Pressable
              onPress={() => router.push(`/report/${spotlightReport.id}`)}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: palette.text }}>
                最新{REPORT_TYPE_LABELS[normalizeReportType(spotlightReport.reportType)]}：
                {spotlightReport.reportDate}
              </Text>
              <Text style={{ fontSize: 11, color: palette.textMuted }} numberOfLines={1}>
                {spotlightReport.hospitalName}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setSpotlightCollapsed((p) => !p)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primary }}>
                {spotlightCollapsed ? '展开' : '收起'}
              </Text>
              <Ionicons
                name={spotlightCollapsed ? 'chevron-down' : 'chevron-up'}
                size={14}
                color={palette.primary}
              />
            </Pressable>
          </View>

          {!spotlightCollapsed && (
            <Pressable onPress={() => router.push(`/report/${spotlightReport.id}`)}>
              {normalizeReportType(spotlightReport.reportType) === 'blood_routine' ? (
                <View style={styles.coreFourStrip}>
                  {CORE_CBC_FOUR_CODES.map((code) => {
                    const curr = spotlightReport.values.find((v) => v.indicatorCode === code);
                    const prevVal = prevSameTypeReport?.values.find((v) => v.indicatorCode === code);
                    const delta = curr && prevVal ? curr.value - prevVal.value : null;
                    const ev = curr
                      ? evaluateIndicatorAlert(curr.value, curr.refLow, curr.refHigh, ruleMap.get(code))
                      : null;
                    return (
                      <View
                        key={code}
                        style={[
                          styles.coreCell,
                          {
                            backgroundColor: ev?.isCritical
                              ? 'rgba(220, 38, 38, 0.1)'
                              : palette.cardAlt,
                            borderColor: ev?.isCritical ? '#DC2626' : palette.border,
                          },
                        ]}>
                        <Text style={[styles.coreCellLabel, { color: palette.textSecondary }]}>
                          {CORE_SHORT_NAMES[code]}
                        </Text>
                        <Text
                          style={[
                            styles.coreCellVal,
                            { color: ev?.isCritical ? '#DC2626' : palette.text },
                          ]}>
                          {curr ? formatIndicatorValue(curr.value, code) : '--'}
                        </Text>
                        {delta !== null && delta !== 0 ? (
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '700',
                              color: delta > 0 ? '#059669' : '#D97706',
                            }}>
                            较前{delta > 0 ? '+' : ''}
                            {formatIndicatorValue(delta, code)}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : (
                renderCardIndicators(spotlightReport, normalizeReportType(spotlightReport.reportType))
              )}
            </Pressable>
          )}
        </View>
      ) : null}

      {/* Search + Classification & Stage Filters */}
      <View style={styles.filterBlock}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}>
          <Ionicons name="search-outline" size={17} color={palette.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜日期、医院、指标(如MRD/环孢素/PLT)、阶段或备注..."
            placeholderTextColor={palette.textMuted}
            style={[styles.searchInput, { color: palette.text }]}
          />
          {query ? (
            <Pressable onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.typeChipsRow}>
          <Pressable
            onPress={() => setTypeFilter('all')}
            style={[
              styles.filterChip,
              {
                backgroundColor: typeFilter === 'all' ? palette.primary : palette.card,
                borderColor: typeFilter === 'all' ? palette.primary : palette.border,
              },
            ]}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: typeFilter === 'all' ? '#FFFFFF' : palette.textSecondary,
              }}>
              全部 ({reports.length})
            </Text>
          </Pressable>
          {REPORT_TYPE_ORDER.map((t) => {
            const active = typeFilter === t;
            const count = typeCounts[t];
            if (count === 0 && t === 'other') return null;
            return (
              <Pressable
                key={t}
                onPress={() => setTypeFilter(t)}
                style={[
                  styles.filterChip,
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
                  {REPORT_TYPE_LABELS[t]} ({count})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {recordedStages.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.typeChipsRow}>
            <Pressable
              onPress={() => setStageFilter('all')}
              style={[
                styles.stageChip,
                {
                  backgroundColor: stageFilter === 'all' ? palette.primarySurface : palette.card,
                  borderColor: stageFilter === 'all' ? palette.primary : palette.border,
                },
              ]}>
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: stageFilter === 'all' ? palette.primaryDark : palette.textMuted,
                }}>
                全部阶段
              </Text>
            </Pressable>
            {recordedStages.map((stg) => {
              const active = stageFilter === stg;
              return (
                <Pressable
                  key={stg}
                  onPress={() => setStageFilter(active ? 'all' : stg)}
                  style={[
                    styles.stageChip,
                    {
                      backgroundColor: active ? palette.primarySurface : palette.card,
                      borderColor: active ? palette.primary : palette.border,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: active ? palette.primaryDark : palette.textSecondary,
                    }}>
                    {stg}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        <View style={styles.listHeaderRow}>
          <Text style={[styles.listSectionTitle, { color: palette.text }]}>
            报告时间轴（{filtered.length}）
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Pressable
              onPress={() => setOnlyPinned((prev) => !prev)}
              style={[
                styles.abnFilterPill,
                {
                  backgroundColor: onlyPinned ? '#FEF3C7' : palette.card,
                  borderColor: onlyPinned ? '#F59E0B' : palette.border,
                },
              ]}>
              <Ionicons
                name={onlyPinned ? 'star' : 'star-outline'}
                size={13}
                color={onlyPinned ? '#D97706' : palette.textSecondary}
              />
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: onlyPinned ? '#B45309' : palette.textSecondary,
                }}>
                星标大查{pinnedTotal > 0 ? `(${pinnedTotal})` : ''}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setOnlyAbnormal((prev) => !prev)}
              style={[
                styles.abnFilterPill,
                {
                  backgroundColor: onlyAbnormal ? palette.highSoft : palette.card,
                  borderColor: onlyAbnormal ? palette.high : palette.border,
                },
              ]}>
              <Ionicons
                name={onlyAbnormal ? 'alert-circle' : 'alert-circle-outline'}
                size={13}
                color={onlyAbnormal ? palette.high : palette.textSecondary}
              />
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: onlyAbnormal ? palette.high : palette.textSecondary,
                }}>
                仅异常
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={listHeader}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={
          <View style={[styles.emptyBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Ionicons name="document-text-outline" size={38} color={palette.textMuted} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>暂无匹配的检查报告</Text>
            <Text style={[styles.emptySub, { color: palette.textMuted }]}>
              {reports.length === 0
                ? '点击上方「PDF导入 / 拍照识图 / 粘贴文本 / 手动录入」开始建立检查档案'
                : '尝试切换上方的报告分类、取消「星标大查 / 仅异常」或清除搜索词'}
            </Text>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Pressable
            onPress={() => toggleMonthSection(section.monthKey, section.collapsed)}
            style={[
              styles.monthHeader,
              { backgroundColor: palette.cardAlt, borderColor: palette.border },
            ]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Ionicons
                name={section.collapsed ? 'chevron-forward' : 'chevron-down'}
                size={15}
                color={palette.primary}
              />
              <Text style={{ fontSize: 13, fontWeight: '800', color: palette.text }}>
                {section.title}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '600', color: palette.textSecondary }}>
                {section.totalCount} 份
              </Text>
              {section.pinnedCount > 0 && (
                <View style={styles.monthTagStar}>
                  <Ionicons name="star" size={10} color="#B45309" />
                  <Text style={{ fontSize: 10, fontWeight: '700', color: '#B45309' }}>
                    {section.pinnedCount}
                  </Text>
                </View>
              )}
              {section.criticalCount > 0 && (
                <View style={styles.monthTagCrit}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: '#DC2626' }}>
                    警戒 {section.criticalCount}
                  </Text>
                </View>
              )}
            </View>
            <Text style={{ fontSize: 11, color: palette.primary, fontWeight: '600' }}>
              {section.collapsed ? '点击展开' : '收起'}
            </Text>
          </Pressable>
        )}
        renderItem={({ item }) => {
          const hasCritical = item.values.some(
            (v) =>
              evaluateIndicatorAlert(v.value, v.refLow, v.refHigh, ruleMap.get(v.indicatorCode))
                .isCritical
          );
          const eventRel = findNearestEventForDate(item.reportDate, events);
          const repType = normalizeReportType(item.reportType);
          const badgeColors = REPORT_TYPE_BADGE_COLORS[repType];
          const attachCount = item.attachments?.length ?? 0;

          return (
            <Pressable
              onPress={() => router.push(`/report/${item.id}`)}
              style={({ pressed }) => [
                styles.reportCard,
                {
                  backgroundColor: palette.card,
                  borderColor: hasCritical
                    ? '#DC2626'
                    : item.pinned
                      ? '#F59E0B'
                      : palette.border,
                  borderLeftColor: hasCritical ? '#DC2626' : badgeColors.text,
                  borderWidth: hasCritical ? 1.5 : 1,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}>
              <View style={styles.cardTopRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                  <Text style={[styles.dateText, { color: palette.primary }]}>{item.reportDate}</Text>
                  <View style={[styles.typeTag, { backgroundColor: badgeColors.bg }]}>
                    <Text style={[styles.typeTagText, { color: badgeColors.text }]}>
                      {REPORT_TYPE_LABELS[repType]}
                    </Text>
                  </View>
                  {item.treatmentStage ? (
                    <View style={[styles.sourceTag, { backgroundColor: palette.primarySurface }]}>
                      <Text style={{ fontSize: 10, fontWeight: '700', color: palette.primaryDark }}>
                        {item.treatmentStage}
                      </Text>
                    </View>
                  ) : null}
                  {eventRel ? (
                    <View style={styles.eventRelBadge}>
                      <Text style={styles.eventRelText}>{eventRel.label}</Text>
                    </View>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {attachCount > 0 && (
                    <View style={[styles.sourceTag, { backgroundColor: palette.cardAlt, flexDirection: 'row', alignItems: 'center', gap: 3 }]}>
                      <Ionicons name="image-outline" size={11} color={palette.textSecondary} />
                      <Text style={[styles.sourceTagText, { color: palette.textSecondary }]}>
                        {attachCount}
                      </Text>
                    </View>
                  )}
                  <Text style={{ fontSize: 10, color: palette.textMuted }}>
                    {SOURCE_LABELS[item.sourceType]}
                  </Text>
                  <Pressable
                    hitSlop={8}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      void handleToggleCardPin(item);
                    }}
                    style={{ padding: 2 }}>
                    <Ionicons
                      name={item.pinned ? 'star' : 'star-outline'}
                      size={17}
                      color={item.pinned ? '#D97706' : palette.textMuted}
                    />
                  </Pressable>
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text style={[styles.hospText, { color: palette.text, flex: 1 }]} numberOfLines={1}>
                  {item.hospitalName}
                </Text>
                {item.patientNote ? (
                  <Text style={[styles.noteText, { color: palette.textSecondary, maxWidth: '52%' }]} numberOfLines={1}>
                    {item.patientNote}
                  </Text>
                ) : null}
              </View>

              {renderCardIndicators(item, repType)}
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
        healthLogs={healthLogs}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { padding: 14, gap: 8, paddingBottom: 32 },
  headerStack: { gap: 10, marginBottom: 4 },
  compactImportBar: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  compactImportTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  importTitle: { fontSize: 13, fontWeight: '800' },
  compactImportBtns: {
    flexDirection: 'row',
    gap: 6,
  },
  compactImportChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  toolsRow: { flexDirection: 'row', gap: 8 },
  toolCompactBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 11,
    borderWidth: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
  },
  toolBtnTitle: { fontSize: 12, fontWeight: '800' },
  spotlightBox: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  spotlightHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  filterBlock: { gap: 8 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 38,
    gap: 6,
  },
  searchInput: { flex: 1, fontSize: 13 },
  typeChipsRow: { gap: 6, paddingVertical: 1 },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  stageChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  listHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  listSectionTitle: { fontSize: 14, fontWeight: '800' },
  abnFilterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  monthHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 4,
  },
  monthTagStar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  monthTagCrit: {
    backgroundColor: 'rgba(220, 38, 38, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  emptyBox: {
    padding: 28,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  emptySub: { fontSize: 12, textAlign: 'center', lineHeight: 18 },
  reportCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 12,
    gap: 7,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  dateText: { fontSize: 13, fontWeight: '800' },
  eventRelBadge: {
    backgroundColor: 'rgba(124, 58, 237, 0.1)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  eventRelText: { fontSize: 10, fontWeight: '700', color: '#7C3AED' },
  typeTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  typeTagText: { fontSize: 10, fontWeight: '800' },
  sourceTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999 },
  sourceTagText: { fontSize: 10, fontWeight: '700' },
  hospText: { fontSize: 14, fontWeight: '800' },
  noteText: { fontSize: 11 },
  coreFourStrip: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  coreCell: {
    flex: 1,
    borderRadius: 9,
    borderWidth: 1,
    paddingVertical: 5,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 1,
  },
  coreCellLabel: { fontSize: 10, fontWeight: '600' },
  coreCellVal: { fontSize: 13, fontWeight: '800' },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: 1,
    gap: 6,
  },
  abnBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
    flex: 1,
  },
  abnPill: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999 },
});
