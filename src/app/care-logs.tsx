import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';

import { FieldErrorText, FormLabel } from '@/components/FormFeedback';
import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { formatIndicatorValue, normalizeReportType } from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_PROFILE_ID,
  MEDICAL_INTERVENTION_LABELS,
  RASH_SEVERITY_LABELS,
  addDaysToDateStr,
  deleteHealthLog,
  formatDateStr,
  getActiveProfileId,
  listHealthLogs,
  listProfiles,
  listReports,
  normalizeProfileId,
  parseValidDateUtc,
  saveHealthLog,
} from '@/db/database';
import type {
  DailyHealthLog,
  MedicalInterventionType,
  MemberProfile,
  RashSeverity,
  ReportWithValues,
} from '@/types/domain';

const INTERVENTION_OPTIONS: Array<{
  key: MedicalInterventionType;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
}> = [
  { key: 'plt_transfusion', icon: 'water', color: '#D97706' },
  { key: 'rbc_transfusion', icon: 'water-outline', color: '#DC2626' },
  { key: 'gcsf', icon: 'trending-up', color: '#0284C7' },
  { key: 'tpo', icon: 'pulse', color: '#7C3AED' },
  { key: 'bone_marrow_puncture', icon: 'medkit-outline', color: '#0F766E' },
];

const RASH_OPTIONS: RashSeverity[] = ['none', 'mild', 'moderate', 'severe'];

function sanitizeDecimal(text: string): string {
  const cleaned = text.replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) return cleaned;
  return cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
}

export default function CareLogsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const todayStr = formatDateStr();
  const yesterdayStr = addDaysToDateStr(todayStr, -1) ?? todayStr;

  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(DEFAULT_PROFILE_ID);
  const [logs, setLogs] = useState<DailyHealthLog[]>([]);
  const [reports, setReports] = useState<ReportWithValues[]>([]);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | undefined>(undefined);
  const [dateStr, setDateStr] = useState(todayStr);
  const [tempStr, setTempStr] = useState('');
  const [weightStr, setWeightStr] = useState('');
  const [diarrheaStr, setDiarrheaStr] = useState('');
  const [rashSeverity, setRashSeverity] = useState<RashSeverity>('none');
  const [mucosaPain, setMucosaPain] = useState(false);
  const [bleedingSign, setBleedingSign] = useState(false);
  const [nauseaVomiting, setNauseaVomiting] = useState(false);
  const [interventions, setInterventions] = useState<MedicalInterventionType[]>([]);
  const [interventionNote, setInterventionNote] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ dateStr?: string; temp?: string; empty?: string }>({});

  const resetFormToDate = useCallback(
    (targetDate: string, existingLogs: DailyHealthLog[]) => {
      const match = existingLogs.find((l) => l.dateStr === targetDate);
      if (match) {
        setEditingId(match.id);
        setEditingCreatedAt(match.createdAt);
        setDateStr(match.dateStr);
        setTempStr(match.temperature !== null ? String(match.temperature) : '');
        setWeightStr(match.weightKg !== null ? String(match.weightKg) : '');
        setDiarrheaStr(match.diarrheaCount !== null ? String(match.diarrheaCount) : '');
        setRashSeverity(match.rashSeverity ?? 'none');
        setMucosaPain(Boolean(match.mucosaPain));
        setBleedingSign(Boolean(match.bleedingSign));
        setNauseaVomiting(Boolean(match.nauseaVomiting));
        setInterventions(match.interventions ?? []);
        setInterventionNote(match.interventionNote ?? '');
        setNote(match.note ?? '');
      } else {
        setEditingId(null);
        setEditingCreatedAt(undefined);
        setDateStr(targetDate);
        setTempStr('');
        setWeightStr('');
        setDiarrheaStr('');
        setRashSeverity('none');
        setMucosaPain(false);
        setBleedingSign(false);
        setNauseaVomiting(false);
        setInterventions([]);
        setInterventionNote('');
        setNote('');
      }
      setErrors({});
    },
    []
  );

  const loadData = useCallback(
    async (overrideProfileId?: string) => {
      const [profileList, storedActiveId] = await Promise.all([
        listProfiles(),
        getActiveProfileId(),
      ]);
      const profId = normalizeProfileId(overrideProfileId ?? storedActiveId);
      setProfiles(profileList);
      setActiveProfileIdState(profId);

      const [logList, repList] = await Promise.all([
        listHealthLogs(profId),
        listReports(profId),
      ]);
      setLogs(logList);
      setReports(repList);
      resetFormToDate(todayStr, logList);
    },
    [todayStr, resetFormToDate]
  );

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const recentAncInfo = useMemo(() => {
    const latestCbc = reports.find((r) => normalizeReportType(r.reportType) === 'blood_routine');
    if (!latestCbc) return null;
    const ancVal = latestCbc.values.find((v) => v.indicatorCode === 'NEUT_ABS');
    const pltVal = latestCbc.values.find((v) => v.indicatorCode === 'PLT');
    return {
      reportDate: latestCbc.reportDate,
      anc: ancVal?.value ?? null,
      plt: pltVal?.value ?? null,
    };
  }, [reports]);

  const parsedTemp = tempStr.trim() ? Number.parseFloat(tempStr.trim()) : null;
  const isFever = parsedTemp !== null && !Number.isNaN(parsedTemp) && parsedTemp >= 38.0;
  const isLowGradeFever =
    parsedTemp !== null && !Number.isNaN(parsedTemp) && parsedTemp >= 37.3 && parsedTemp < 38.0;

  const toggleIntervention = (item: MedicalInterventionType) => {
    setInterventions((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
    setErrors((p) => ({ ...p, empty: undefined }));
  };

  const handleSave = async () => {
    const nextErrs: { dateStr?: string; temp?: string; empty?: string } = {};
    if (parseValidDateUtc(dateStr) === null) {
      nextErrs.dateStr = '请填写有效的 YYYY-MM-DD 日期';
    }
    const tempVal = tempStr.trim() ? Number.parseFloat(tempStr.trim()) : null;
    if (tempVal !== null && (Number.isNaN(tempVal) || tempVal < 34 || tempVal > 43)) {
      nextErrs.temp = '体温请填写 34.0 ~ 43.0 之间的数值';
    }
    const weightVal = weightStr.trim() ? Number.parseFloat(weightStr.trim()) : null;
    const diarrheaVal = diarrheaStr.trim() ? Number.parseInt(diarrheaStr.trim(), 10) : null;

    const hasAnyContent =
      tempVal !== null ||
      (weightVal !== null && !Number.isNaN(weightVal)) ||
      (diarrheaVal !== null && !Number.isNaN(diarrheaVal)) ||
      rashSeverity !== 'none' ||
      mucosaPain ||
      bleedingSign ||
      nauseaVomiting ||
      interventions.length > 0 ||
      Boolean(interventionNote.trim()) ||
      Boolean(note.trim());

    if (!hasAnyContent) {
      nextErrs.empty = '请至少记录一项体征、症状或输血/升白处置后再保存';
    }

    if (Object.keys(nextErrs).length > 0) {
      setErrors(nextErrs);
      return;
    }

    const saved = await saveHealthLog({
      id: editingId ?? undefined,
      createdAt: editingCreatedAt,
      profileId: activeProfileId,
      dateStr: dateStr.trim(),
      temperature: tempVal,
      weightKg: weightVal !== null && !Number.isNaN(weightVal) ? weightVal : null,
      diarrheaCount: diarrheaVal !== null && !Number.isNaN(diarrheaVal) ? diarrheaVal : null,
      rashSeverity,
      mucosaPain,
      bleedingSign,
      nauseaVomiting,
      interventions,
      interventionNote: interventionNote.trim(),
      note: note.trim(),
    });

    const refreshed = await listHealthLogs(activeProfileId);
    setLogs(refreshed);
    setEditingId(saved.id);
    setEditingCreatedAt(saved.createdAt);
    setBannerMsg(
      saved.interventions.length > 0
        ? `已保存 ${saved.dateStr} 记录，所选处置（${saved.interventions.map((i) => MEDICAL_INTERVENTION_LABELS[i]).join('、')}）已同步标记至趋势图`
        : `已保存 ${saved.dateStr} 体征与症状记录`
    );
  };

  const handleDelete = (item: DailyHealthLog) => {
    const run = async () => {
      await deleteHealthLog(item.id);
      const refreshed = await listHealthLogs(activeProfileId);
      setLogs(refreshed);
      if (editingId === item.id) {
        resetFormToDate(todayStr, refreshed);
      }
      setBannerMsg(`已删除 ${item.dateStr} 的记录`);
    };
    if (Platform.OS === 'web') {
      void run();
      return;
    }
    Alert.alert('删除记录', `确定删除 ${item.dateStr} 的体征与处置记录吗？`, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => void run() },
    ]);
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'android' ? 'height' : undefined}>
      <ScrollView
        style={[styles.container, { backgroundColor: palette.background }]}
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
      {profiles.length > 0 && (
        <ProfileSwitcher
          profiles={profiles}
          activeProfileId={activeProfileId}
          onProfileChange={(nextId) => {
            void loadData(nextId);
          }}
        />
      )}

      <Pressable
        onPress={() => router.push('/io-logs')}
        style={[
          styles.banner,
          { backgroundColor: palette.card, borderColor: palette.border, justifyContent: 'space-between' },
        ]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <Ionicons name="water-outline" size={18} color="#0284C7" />
          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text, flex: 1 }}>
            需要记录住院每日多次喝水、小便、大便？前往「住院出入量记录」
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
      </Pressable>

      {bannerMsg ? (
        <View
          style={[
            styles.banner,
            { backgroundColor: palette.primarySurface, borderColor: palette.primary },
          ]}>
          <Ionicons name="checkmark-circle-outline" size={18} color={palette.primary} />
          <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
            {bannerMsg}
          </Text>
        </View>
      ) : null}

      {/* Neutropenic Fever Emergency Guard */}
      {isFever ? (
        <View style={[styles.feverAlertCard, { backgroundColor: '#FEF2F2', borderColor: '#DC2626' }]}>
          <Ionicons name="warning" size={22} color="#DC2626" />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: '#991B1B' }}>
              发热警示（{parsedTemp}℃）
              {recentAncInfo?.anc !== null && recentAncInfo?.anc !== undefined && recentAncInfo.anc < 1.0
                ? ` · 近期中性粒# 仅 ${formatIndicatorValue(recentAncInfo.anc, 'NEUT_ABS')}`
                : ''}
            </Text>
            <Text style={{ fontSize: 12, color: '#B91C1C', lineHeight: 18 }}>
              化疗抑制期或移植后单次口温 ≥ 38.3℃（或 ≥ 38.0℃ 持续 1 小时）属于血液科急症，切勿自行仅吃退烧药掩盖病情，请立即联系主管医生或前往医院急诊评估血培养与抗感染治疗！
            </Text>
          </View>
        </View>
      ) : isLowGradeFever ? (
        <View style={[styles.feverAlertCard, { backgroundColor: '#FFFBEB', borderColor: '#F59E0B' }]}>
          <Ionicons name="thermometer-outline" size={20} color="#D97706" />
          <Text style={{ flex: 1, fontSize: 12, color: '#92400E', lineHeight: 17 }}>
            当前记录为低热（{parsedTemp}℃），建议每 2~4 小时复测体温、多饮水观察；若升至 ≥ 38.0℃ 或伴寒战请及时就医。
          </Text>
        </View>
      ) : null}

      {/* Entry Form */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.formHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>
              {editingId ? `编辑 ${dateStr} 记录` : '记录体征、排异(GVHD)与输血/升白'}
            </Text>
            <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 2 }}>
              输血与升白针记录将自动投射至趋势图，体征异常自动汇总至问诊摘要
            </Text>
          </View>
          {editingId && (
            <Pressable
              onPress={() => resetFormToDate(todayStr, logs)}
              style={[styles.dateQuickBtn, { backgroundColor: palette.cardAlt }]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primary }}>新建其他日期</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.dateRow}>
          <View style={{ flex: 1 }}>
            <FormLabel label="记录日期" required />
            <TextInput
              value={dateStr}
              onChangeText={(t) => {
                setDateStr(t);
                if (parseValidDateUtc(t) !== null) {
                  const existing = logs.find((l) => l.dateStr === t.trim());
                  if (existing) {
                    resetFormToDate(t.trim(), logs);
                    return;
                  }
                  setEditingId(null);
                  setEditingCreatedAt(undefined);
                }
                setErrors((p) => ({ ...p, dateStr: undefined }));
              }}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={palette.textMuted}
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 6, alignSelf: 'flex-end', paddingBottom: 2 }}>
            <Pressable
              onPress={() => resetFormToDate(todayStr, logs)}
              style={[
                styles.dateQuickBtn,
                {
                  backgroundColor: dateStr === todayStr ? palette.primary : palette.cardAlt,
                },
              ]}>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: dateStr === todayStr ? '#FFFFFF' : palette.textSecondary,
                }}>
                今天
              </Text>
            </Pressable>
            <Pressable
              onPress={() => resetFormToDate(yesterdayStr, logs)}
              style={[
                styles.dateQuickBtn,
                {
                  backgroundColor: dateStr === yesterdayStr ? palette.primary : palette.cardAlt,
                },
              ]}>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: dateStr === yesterdayStr ? '#FFFFFF' : palette.textSecondary,
                }}>
                昨天
              </Text>
            </Pressable>
          </View>
        </View>
        <FieldErrorText error={errors.dateStr} />

        {/* Vitals Row */}
        <View style={styles.threeCol}>
          <View style={{ flex: 1 }}>
            <FormLabel label="最高体温 (℃)" />
            <TextInput
              value={tempStr}
              onChangeText={(t) => {
                setTempStr(sanitizeDecimal(t));
                setErrors((p) => ({ ...p, temp: undefined, empty: undefined }));
              }}
              keyboardType="decimal-pad"
              placeholder="如 36.6"
              placeholderTextColor={palette.textMuted}
              style={[
                styles.input,
                {
                  color: isFever ? '#DC2626' : palette.text,
                  borderColor: isFever ? '#DC2626' : palette.border,
                },
              ]}
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormLabel label="空腹体重 (kg)" />
            <TextInput
              value={weightStr}
              onChangeText={(t) => {
                setWeightStr(sanitizeDecimal(t));
                setErrors((p) => ({ ...p, empty: undefined }));
              }}
              keyboardType="decimal-pad"
              placeholder="如 61.5"
              placeholderTextColor={palette.textMuted}
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormLabel label="腹泻 (次/日)" />
            <TextInput
              value={diarrheaStr}
              onChangeText={(t) => {
                setDiarrheaStr(t.replace(/[^0-9]/g, ''));
                setErrors((p) => ({ ...p, empty: undefined }));
              }}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={palette.textMuted}
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
            />
          </View>
        </View>
        <FieldErrorText error={errors.temp} />

        {/* Medical Interventions (Transfusion / G-CSF / Bone Marrow) */}
        <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
          关键医疗处置（点选后将自动标记在血象趋势图对应日期上）
        </Text>
        <View style={styles.chipWrap}>
          {INTERVENTION_OPTIONS.map((opt) => {
            const active = interventions.includes(opt.key);
            return (
              <Pressable
                key={opt.key}
                onPress={() => toggleIntervention(opt.key)}
                style={[
                  styles.choiceChip,
                  {
                    backgroundColor: active ? `${opt.color}18` : palette.cardAlt,
                    borderColor: active ? opt.color : palette.border,
                  },
                ]}>
                <Ionicons
                  name={opt.icon}
                  size={14}
                  color={active ? opt.color : palette.textSecondary}
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: active ? opt.color : palette.textSecondary,
                  }}>
                  {MEDICAL_INTERVENTION_LABELS[opt.key]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {interventions.length > 0 && (
          <TextInput
            value={interventionNote}
            onChangeText={setInterventionNote}
            placeholder="补充处置剂量，如：输单采血小板 1 治疗量、瑞白 300μg 皮下"
            placeholderTextColor={palette.textMuted}
            style={[styles.input, { color: palette.text, borderColor: palette.border }]}
          />
        )}

        {/* GVHD & Mucositis / Bleeding Signs */}
        <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
          排异反应 (GVHD) 与症状观察
        </Text>
        <View style={styles.chipWrap}>
          {RASH_OPTIONS.map((rKey) => {
            const active = rashSeverity === rKey;
            return (
              <Pressable
                key={rKey}
                onPress={() => {
                  setRashSeverity(rKey);
                  setErrors((p) => ({ ...p, empty: undefined }));
                }}
                style={[
                  styles.choiceChip,
                  {
                    backgroundColor:
                      active && rKey !== 'none'
                        ? palette.highSoft
                        : active
                          ? palette.primarySurface
                          : palette.cardAlt,
                    borderColor:
                      active && rKey !== 'none'
                        ? palette.high
                        : active
                          ? palette.primary
                          : palette.border,
                  },
                ]}>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color:
                      active && rKey !== 'none'
                        ? palette.high
                        : active
                          ? palette.primaryDark
                          : palette.textSecondary,
                  }}>
                  {RASH_SEVERITY_LABELS[rKey]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.chipWrap}>
          <Pressable
            onPress={() => {
              setMucosaPain((p) => !p);
              setErrors((p) => ({ ...p, empty: undefined }));
            }}
            style={[
              styles.choiceChip,
              {
                backgroundColor: mucosaPain ? '#FEF3C7' : palette.cardAlt,
                borderColor: mucosaPain ? '#F59E0B' : palette.border,
              },
            ]}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: mucosaPain ? '#B45309' : palette.textSecondary,
              }}>
              口腔溃疡/咽痛
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setBleedingSign((p) => !p);
              setErrors((p) => ({ ...p, empty: undefined }));
            }}
            style={[
              styles.choiceChip,
              {
                backgroundColor: bleedingSign ? palette.highSoft : palette.cardAlt,
                borderColor: bleedingSign ? palette.high : palette.border,
              },
            ]}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: bleedingSign ? palette.high : palette.textSecondary,
              }}>
              出血点/鼻龈出血
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setNauseaVomiting((p) => !p);
              setErrors((p) => ({ ...p, empty: undefined }));
            }}
            style={[
              styles.choiceChip,
              {
                backgroundColor: nauseaVomiting ? '#EDE9FE' : palette.cardAlt,
                borderColor: nauseaVomiting ? '#7C3AED' : palette.border,
              },
            ]}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: nauseaVomiting ? '#6D28D9' : palette.textSecondary,
              }}>
              恶心/呕吐/纳差
            </Text>
          </Pressable>
        </View>

        <TextInput
          value={note}
          onChangeText={(t) => {
            setNote(t);
            setErrors((p) => ({ ...p, empty: undefined }));
          }}
          placeholder="其他身体感受或出入量备注（如：今日饮水 2200mL、排尿正常）"
          placeholderTextColor={palette.textMuted}
          style={[styles.input, { color: palette.text, borderColor: palette.border }]}
        />
        <FieldErrorText error={errors.empty} />

        <Pressable onPress={() => void handleSave()} style={[styles.saveBtn, { backgroundColor: palette.primary }]}>
          <Text style={styles.saveBtnText}>
            {editingId ? `更新 ${dateStr} 记录` : `保存 ${dateStr} 记录`}
          </Text>
        </Pressable>
      </View>

      {/* Historical Care Logs */}
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: palette.text }}>
          历史体征与处置记录（{logs.length}）
        </Text>
        {logs.length === 0 ? (
          <View style={[styles.emptyBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Text style={{ fontSize: 13, color: palette.textMuted }}>
              暂无日常体征或输血/升白记录，上方保存后将按日期归档展示
            </Text>
          </View>
        ) : (
          logs.map((item) => {
            const itemFever = item.temperature !== null && item.temperature >= 38.0;
            return (
              <Pressable
                key={item.id}
                onPress={() => resetFormToDate(item.dateStr, logs)}
                style={[
                  styles.logCard,
                  {
                    backgroundColor: palette.card,
                    borderColor: itemFever || item.bleedingSign ? '#DC2626' : palette.border,
                  },
                ]}>
                <View style={styles.logTop}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: palette.primary }}>
                    {item.dateStr}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Text style={{ fontSize: 11, color: palette.primary, fontWeight: '600' }}>
                      点击编辑
                    </Text>
                    <Pressable onPress={() => handleDelete(item)} hitSlop={8}>
                      <Ionicons name="trash-outline" size={16} color={palette.high} />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.chipWrap}>
                  {item.temperature !== null && (
                    <View
                      style={[
                        styles.logPill,
                        { backgroundColor: itemFever ? '#FEE2E2' : palette.cardAlt },
                      ]}>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: itemFever ? '#DC2626' : palette.text,
                        }}>
                        体温 {item.temperature}℃{itemFever ? ' ↑' : ''}
                      </Text>
                    </View>
                  )}
                  {item.weightKg !== null && (
                    <View style={[styles.logPill, { backgroundColor: palette.cardAlt }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: palette.text }}>
                        体重 {item.weightKg}kg
                      </Text>
                    </View>
                  )}
                  {item.diarrheaCount !== null && item.diarrheaCount > 0 && (
                    <View style={[styles.logPill, { backgroundColor: '#FEF3C7' }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309' }}>
                        腹泻 {item.diarrheaCount} 次
                      </Text>
                    </View>
                  )}
                  {item.rashSeverity && item.rashSeverity !== 'none' && (
                    <View style={[styles.logPill, { backgroundColor: palette.highSoft }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: palette.high }}>
                        {RASH_SEVERITY_LABELS[item.rashSeverity]}
                      </Text>
                    </View>
                  )}
                  {item.mucosaPain && (
                    <View style={[styles.logPill, { backgroundColor: '#FEF3C7' }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309' }}>
                        口腔溃疡/咽痛
                      </Text>
                    </View>
                  )}
                  {item.bleedingSign && (
                    <View style={[styles.logPill, { backgroundColor: '#FEE2E2' }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>
                        出血体征
                      </Text>
                    </View>
                  )}
                  {item.nauseaVomiting && (
                    <View style={[styles.logPill, { backgroundColor: '#EDE9FE' }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#6D28D9' }}>
                        恶心呕吐
                      </Text>
                    </View>
                  )}
                  {item.interventions.map((iv) => (
                    <View
                      key={iv}
                      style={[styles.logPill, { backgroundColor: palette.primarySurface }]}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: palette.primaryDark }}>
                        ★ {MEDICAL_INTERVENTION_LABELS[iv]}
                      </Text>
                    </View>
                  ))}
                </View>

                {item.interventionNote ? (
                  <Text style={{ fontSize: 12, color: palette.primaryDark, fontWeight: '600' }}>
                    处置说明：{item.interventionNote}
                  </Text>
                ) : null}
                {item.note ? (
                  <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                    备注：{item.note}
                  </Text>
                ) : null}
              </Pressable>
            );
          })
        )}
      </View>

      <MedicalDisclaimer />
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  feverAlertCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
    gap: 10,
  },
  formHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  dateRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  dateQuickBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  threeCol: { flexDirection: 'row', gap: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
  },
  sectionLabel: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  choiceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  saveBtn: {
    marginTop: 4,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  emptyBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
  },
  logCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
    gap: 7,
  },
  logTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  logPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
});
