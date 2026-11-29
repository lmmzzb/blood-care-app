import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { FlagBadge } from '@/components/FlagBadge';
import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
import { formatIndicatorValue } from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  formatDateStr,
  getLogsForDate,
  listMedications,
  listReports,
  toggleDoseLog,
} from '@/db/database';
import type { MedicationLog, MedicationPlan, ReportWithValues } from '@/types/domain';

interface DoseSlot {
  plan: MedicationPlan;
  time: string;
  taken: boolean;
}

export default function HomeOverviewScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reports, setReports] = useState<ReportWithValues[]>([]);
  const [doseSlots, setDoseSlots] = useState<DoseSlot[]>([]);

  const todayStr = formatDateStr();

  const loadOverview = useCallback(async () => {
    try {
      const [repList, medList, logs] = await Promise.all([
        listReports(),
        listMedications(),
        getLogsForDate(todayStr),
      ]);
      setReports(repList);

      const logSet = new Set(logs.map((l: MedicationLog) => `${l.planId}_${l.scheduledTime}`));
      const slots: DoseSlot[] = [];
      for (const plan of medList.filter((m) => m.active)) {
        for (const t of plan.timesOfDay) {
          slots.push({
            plan,
            time: t,
            taken: logSet.has(`${plan.id}_${t}`),
          });
        }
      }
      slots.sort((a, b) => a.time.localeCompare(b.time));
      setDoseSlots(slots);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [todayStr]);

  useFocusEffect(
    useCallback(() => {
      loadOverview();
    }, [loadOverview])
  );

  const handleToggleDose = async (slot: DoseSlot) => {
    await toggleDoseLog(slot.plan.id, todayStr, slot.time);
    await loadOverview();
  };

  const latestReport = reports[0];
  const abnormalValues = latestReport?.values.filter((v) => v.flag !== 'normal') ?? [];
  const takenCount = doseSlots.filter((s) => s.taken).length;

  const quickActions = [
    {
      label: '导入 PDF',
      sub: '电子检验单',
      icon: 'document-attach-outline' as const,
      color: '#0D9488',
      mode: 'pdf',
    },
    {
      label: '拍照/选图',
      sub: 'AI 识图提取',
      icon: 'camera-outline' as const,
      color: '#0284C7',
      mode: 'image',
    },
    {
      label: '粘贴文本',
      sub: '复制内容识别',
      icon: 'clipboard-outline' as const,
      color: '#7C3AED',
      mode: 'text',
    },
    {
      label: '手动录入',
      sub: '自定义填报',
      icon: 'create-outline' as const,
      color: '#EA580C',
      mode: 'manual',
    },
  ];

  if (loading) {
    return (
      <View style={[styles.centerBox, { backgroundColor: palette.background }]}>
        <ActivityIndicator size="large" color={palette.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadOverview();
          }}
        />
      }>
      {/* Hero banner */}
      <View style={[styles.heroCard, { backgroundColor: palette.primary }]}>
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.heroDate}>{todayStr}</Text>
            <Text style={styles.heroTitle}>个人血常规与用药档案</Text>
          </View>
          <View style={styles.heroCountBox}>
            <Text style={styles.heroCountNum}>{reports.length}</Text>
            <Text style={styles.heroCountLabel}>份检验记录</Text>
          </View>
        </View>
        <Text style={styles.heroSub}>
          支持医院 PDF 自动解析、趋势对比追踪与每日用药打卡提醒
        </Text>
      </View>

      {/* Quick Actions */}
      <Text style={[styles.sectionTitle, { color: palette.text }]}>快速记录检验单</Text>
      <View style={styles.actionsGrid}>
        {quickActions.map((act) => (
          <Pressable
            key={act.mode}
            onPress={() => router.push({ pathname: '/import-report', params: { mode: act.mode } })}
            style={({ pressed }) => [
              styles.actionCard,
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
                opacity: pressed ? 0.8 : 1,
              },
            ]}>
            <View style={[styles.actionIconWrap, { backgroundColor: `${act.color}18` }]}>
              <Ionicons name={act.icon} size={22} color={act.color} />
            </View>
            <Text style={[styles.actionLabel, { color: palette.text }]}>{act.label}</Text>
            <Text style={[styles.actionSub, { color: palette.textMuted }]}>{act.sub}</Text>
          </Pressable>
        ))}
      </View>

      {/* Today's Medication Summary */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>今日用药打卡</Text>
        <Pressable onPress={() => router.push('/(tabs)/medications')}>
          <Text style={[styles.linkText, { color: palette.primary }]}>管理计划 →</Text>
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        {doseSlots.length === 0 ? (
          <View style={styles.emptyInline}>
            <Text style={[styles.emptyInlineText, { color: palette.textSecondary }]}>
              今日暂无启用的用药计划
            </Text>
            <Pressable
              onPress={() => router.push('/(tabs)/medications')}
              style={[styles.smallBtn, { backgroundColor: palette.primarySoft }]}>
              <Text style={[styles.smallBtnText, { color: palette.primaryDark }]}>去添加</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.progressHeader}>
              <Text style={[styles.progressLabel, { color: palette.textSecondary }]}>
                已完成 {takenCount} / {doseSlots.length} 次
              </Text>
              <Text style={[styles.progressPct, { color: palette.primary }]}>
                {Math.round((takenCount / doseSlots.length) * 100)}%
              </Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: palette.cardAlt }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: palette.primary,
                    width: `${Math.round((takenCount / doseSlots.length) * 100)}%`,
                  },
                ]}
              />
            </View>
            <View style={styles.slotList}>
              {doseSlots.map((slot) => (
                <Pressable
                  key={`${slot.plan.id}_${slot.time}`}
                  onPress={() => handleToggleDose(slot)}
                  style={[
                    styles.slotRow,
                    {
                      backgroundColor: slot.taken ? palette.normalSoft : palette.cardAlt,
                      borderColor: slot.taken ? palette.normal : palette.border,
                    },
                  ]}>
                  <Ionicons
                    name={slot.taken ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={slot.taken ? palette.normal : palette.textMuted}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.slotMedName,
                        {
                          color: palette.text,
                          textDecorationLine: slot.taken ? 'line-through' : 'none',
                        },
                      ]}>
                      {slot.plan.name}
                    </Text>
                    <Text style={[styles.slotMeta, { color: palette.textSecondary }]}>
                      {slot.time} · {slot.plan.dosage}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: slot.taken ? palette.normal : palette.primary,
                    }}>
                    {slot.taken ? '已服用' : '点击打卡'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        )}
      </View>

      {/* Latest Report Card */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>最近一次血常规</Text>
        <Pressable onPress={() => router.push('/(tabs)/trends')}>
          <Text style={[styles.linkText, { color: palette.primary }]}>查看趋势图 →</Text>
        </Pressable>
      </View>

      {latestReport ? (
        <Pressable
          onPress={() => router.push(`/report/${latestReport.id}`)}
          style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.reportTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.reportHosp, { color: palette.text }]}>
                {latestReport.hospitalName}
              </Text>
              <Text style={[styles.reportDate, { color: palette.textSecondary }]}>
                检查日期：{latestReport.reportDate} · 共 {latestReport.values.length} 项指标
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={palette.textMuted} />
          </View>

          {abnormalValues.length === 0 ? (
            <View style={[styles.allNormalBox, { backgroundColor: palette.normalSoft }]}>
              <Ionicons name="checkmark-circle-outline" size={18} color={palette.normal} />
              <Text style={{ color: palette.normal, fontWeight: '600', fontSize: 13 }}>
                本次已记录指标均在正常参考范围内
              </Text>
            </View>
          ) : (
            <View style={styles.abnormalWrap}>
              <Text style={[styles.abnormalHint, { color: palette.textSecondary }]}>
                需关注的异常指标（{abnormalValues.length} 项）：
              </Text>
              <View style={styles.abnormalGrid}>
                {abnormalValues.slice(0, 4).map((val) => (
                  <View
                    key={val.id}
                    style={[
                      styles.abnormalItem,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <View style={styles.abnormalItemTop}>
                      <Text style={[styles.abnormalCode, { color: palette.textSecondary }]}>
                        {val.indicatorName}
                      </Text>
                      <FlagBadge flag={val.flag} compact />
                    </View>
                    <Text style={[styles.abnormalVal, { color: palette.text }]}>
                      {formatIndicatorValue(val.value, val.indicatorCode)}{' '}
                      <Text style={{ fontSize: 11, color: palette.textMuted }}>{val.unit}</Text>
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </Pressable>
      ) : (
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.emptyInlineText, { color: palette.textSecondary }]}>
            还没有血常规报告，点击上方「导入 PDF」开始记录吧。
          </Text>
        </View>
      )}

      <MedicalDisclaimer />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  heroCard: {
    borderRadius: 18,
    padding: 18,
    gap: 10,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroDate: { color: 'rgba(255,255,255,0.82)', fontSize: 12, fontWeight: '600' },
  heroTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginTop: 2 },
  heroCountBox: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  heroCountNum: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  heroCountLabel: { color: 'rgba(255,255,255,0.9)', fontSize: 11 },
  heroSub: { color: 'rgba(255,255,255,0.9)', fontSize: 13, lineHeight: 19 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  linkText: { fontSize: 13, fontWeight: '600' },
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  actionCard: {
    width: '48.5%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  actionIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  actionLabel: { fontSize: 15, fontWeight: '700' },
  actionSub: { fontSize: 12 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  emptyInline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  emptyInlineText: { fontSize: 13 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  smallBtnText: { fontSize: 12, fontWeight: '700' },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  progressLabel: { fontSize: 13, fontWeight: '600' },
  progressPct: { fontSize: 14, fontWeight: '800' },
  progressTrack: { height: 7, borderRadius: 999, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 999 },
  slotList: { gap: 8 },
  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  slotMedName: { fontSize: 14, fontWeight: '700' },
  slotMeta: { fontSize: 12, marginTop: 2 },
  reportTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reportHosp: { fontSize: 15, fontWeight: '700' },
  reportDate: { fontSize: 12, marginTop: 3 },
  allNormalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
  },
  abnormalWrap: { gap: 8 },
  abnormalHint: { fontSize: 12, fontWeight: '600' },
  abnormalGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  abnormalItem: {
    width: '48.5%',
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  abnormalItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  abnormalCode: { fontSize: 12, flex: 1 },
  abnormalVal: { fontSize: 16, fontWeight: '800' },
});
