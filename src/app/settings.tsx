import { Ionicons } from '@expo/vector-icons';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as LocalAuthentication from 'expo-local-authentication';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';

import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
import { ProfileEditorModal } from '@/components/ProfileEditorModal';
import {
  CBC_INDICATORS,
  REPORT_TYPE_BADGE_COLORS,
  REPORT_TYPE_LABELS,
  customIndicatorToDefinition,
  getIndicatorDef,
  mapIndicatorCategoryToReportType,
} from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import {
  ALERT_RULE_PRESETS_BY_TYPE,
  DEFAULT_AI_SETTINGS,
  DEFAULT_INDICATOR_ALERT_RULES,
  DEFAULT_PROFILE_ID,
  PROFILE_AVATAR_COLORS,
  clearAllData,
  getAISettings,
  getActiveProfileId,
  getAlertRules,
  getBiometricLockEnabled,
  getCustomIndicators,
  getRecheckPlans,
  importAllDataJson,
  listProfiles,
  saveAISettings,
  saveAlertRules,
  seedDemoData,
  setActiveProfileId,
  setBiometricLockEnabled,
} from '@/db/database';
import { shareDataBackup } from '@/services/backup';
import type {
  AISettings,
  CustomIndicatorDef,
  IndicatorAlertRule,
  MemberProfile,
  RecheckPlan,
  ReportType,
} from '@/types/domain';

interface AlertRuleDraft {
  code: string;
  minStr: string;
  maxStr: string;
  enabled: boolean;
}

function toAlertRuleDrafts(rules: IndicatorAlertRule[]): AlertRuleDraft[] {
  return rules.map((r) => ({
    code: r.code,
    minStr: r.minCritical !== null ? String(r.minCritical) : '',
    maxStr: r.maxCritical !== null ? String(r.maxCritical) : '',
    enabled: r.enabled,
  }));
}

const AI_PRESETS: AISettings[] = [
  {
    enabled: true,
    providerName: 'OpenAI 视觉/文本',
    apiBaseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    modelName: 'gpt-4o-mini',
  },
  {
    enabled: true,
    providerName: '通义千问 Qwen-VL',
    apiBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: '',
    modelName: 'qwen-vl-max-latest',
  },
  {
    enabled: true,
    providerName: 'DeepSeek (纯文本PDF)',
    apiBaseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    modelName: 'deepseek-chat',
  },
];

export default function SettingsScreen() {
  const palette = useAppPalette();
  const router = useRouter();
  const [settings, setSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [showKey, setShowKey] = useState(false);
  const [ruleDrafts, setRuleDrafts] = useState<AlertRuleDraft[]>([]);
  const [customIndicators, setCustomIndicators] = useState<CustomIndicatorDef[]>([]);
  const [showIndicatorPicker, setShowIndicatorPicker] = useState(false);
  const [rulePickerType, setRulePickerType] = useState<'all' | ReportType>('all');
  const [recheckPlans, setRecheckPlans] = useState<RecheckPlan[]>([]);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(true);
  const [profiles, setProfiles] = useState<MemberProfile[]>([]);
  const [activeProfileId, setActiveProfileState] = useState<string>(DEFAULT_PROFILE_ID);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<MemberProfile | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [clearConfirmStep, setClearConfirmStep] = useState<0 | 1 | 2>(0);
  const [clearingAll, setClearingAll] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [toastOpacity] = useState(() => new Animated.Value(0));
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (type: 'success' | 'error', text: string) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      toastOpacity.stopAnimation();
      setToast({ type, text });
      toastOpacity.setValue(0);
      Animated.timing(toastOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }).start();
      toastTimerRef.current = setTimeout(() => {
        Animated.timing(toastOpacity, {
          toValue: 0,
          duration: 220,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) {
            setToast(null);
          }
        });
      }, 2600);
    },
    [toastOpacity]
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadSettingsData = useCallback(() => {
    Promise.all([
      getAISettings(),
      getAlertRules(),
      getRecheckPlans(),
      getCustomIndicators(),
      getBiometricLockEnabled(),
      listProfiles(),
      getActiveProfileId(),
    ]).then(([ai, rules, plans, customs, bioEnabled, profs, actId]) => {
      setSettings(ai);
      setRuleDrafts(toAlertRuleDrafts(rules));
      setRecheckPlans(plans);
      setCustomIndicators(customs);
      setBiometricEnabled(bioEnabled);
      setProfiles(profs);
      setActiveProfileState(actId);
    });
    if (Platform.OS !== 'web') {
      Promise.all([
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync(),
      ])
        .then(([hasHw, enrolled]) => setBiometricAvailable(hasHw && enrolled))
        .catch(() => setBiometricAvailable(false));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSettingsData();
    }, [loadSettingsData])
  );

  const handleSwitchActiveProfile = async (prof: MemberProfile) => {
    if (prof.id === activeProfileId) return;
    try {
      await setActiveProfileId(prof.id);
      setActiveProfileState(prof.id);
      showToast('success', `已切换当前成员为「${prof.name}」`);
    } catch (err) {
      showToast('error', `切换成员失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleToggleBiometric = async (nextVal: boolean) => {
    if (Platform.OS === 'web') return;
    if (!nextVal) {
      await setBiometricLockEnabled(false);
      setBiometricEnabled(false);
      setMessage('已关闭应用面容 / 指纹安全锁。');
      return;
    }

    const [hasHw, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    if (!hasHw || !enrolled) {
      setBiometricAvailable(false);
      Alert.alert(
        '暂不可用',
        '当前设备尚未录入面容 ID 或指纹信息，请先在手机「系统设置」中完成录入后再开启。'
      );
      return;
    }

    const auth = await LocalAuthentication.authenticateAsync({
      promptMessage: '验证面容 / 指纹以启用应用安全锁',
      cancelLabel: '取消',
      fallbackLabel: '使用设备密码',
    });
    if (!auth.success) {
      setMessage('身份验证未通过，安全锁未开启。');
      return;
    }

    await setBiometricLockEnabled(true);
    setBiometricEnabled(true);
    setMessage('已开启应用安全锁，每次打开或从后台返回时将需要身份验证。');
  };

  const handleSaveAI = async () => {
    await saveAISettings(settings);
    setMessage(
      settings.enabled
        ? 'AI 接口配置已保存（当前导入报告将优先走外部 AI 接口）。'
        : '配置已保存（当前外部 AI 已关闭，导入报告将走本地开源 OCR）。'
    );
  };

  const handleToggleAIEnabled = async (nextEnabled: boolean) => {
    const nextSettings: AISettings = { ...settings, enabled: nextEnabled };
    setSettings(nextSettings);
    await saveAISettings(nextSettings);
    if (nextEnabled) {
      setMessage(
        nextSettings.apiKey.trim()
          ? '已开启外部 AI 识别：导入报告将优先调用下方配置的 AI 接口。'
          : '已开启外部 AI 识别，请确保下方已填写并保存有效的 API Key。'
      );
    } else {
      setMessage('已关闭外部 AI 识别：照片与扫描件 PDF 将切换为本地开源 OCR 离线识别。');
    }
  };

  const handleSaveAlertRules = async () => {
    try {
      const parsed: IndicatorAlertRule[] = [];
      for (const draft of ruleDrafts) {
        const def = getIndicatorDef(draft.code, customIndicators);
        const label = def ? def.nameCn : draft.code;
        const minTrim = draft.minStr.trim();
        const maxTrim = draft.maxStr.trim();
        const minVal = minTrim ? Number.parseFloat(minTrim) : null;
        const maxVal = maxTrim ? Number.parseFloat(maxTrim) : null;
        if ((minTrim && Number.isNaN(minVal)) || (maxTrim && Number.isNaN(maxVal))) {
          showToast('error', `保存失败：指标「${label}」的警戒数值格式无效，请输入数字`);
          return;
        }
        if (minVal !== null && maxVal !== null && minVal > maxVal) {
          showToast('error', `保存失败：指标「${label}」的警戒下限不能高于上限`);
          return;
        }
        parsed.push({
          code: draft.code,
          minCritical: minVal,
          maxCritical: maxVal,
          enabled: draft.enabled,
        });
      }
      await saveAlertRules(parsed);
      setRuleDrafts(toAlertRuleDrafts(parsed));
      const enabledCount = parsed.filter((r) => r.enabled).length;
      setMessage(`个人指标警戒线已保存（已启用 ${enabledCount} 项规则）。`);
      showToast('success', `保存成功：已更新警戒阈值（启用 ${enabledCount} 项规则）`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : '写入本地存储失败';
      showToast('error', `保存失败：${reason}`);
    }
  };

  const handleAddRuleCode = (code: string) => {
    if (ruleDrafts.some((d) => d.code === code)) {
      setShowIndicatorPicker(false);
      return;
    }
    const def = getIndicatorDef(code, customIndicators);
    setRuleDrafts((prev) => [
      ...prev,
      {
        code,
        minStr: def?.refLow !== null && def?.refLow !== undefined ? String(def.refLow) : '',
        maxStr: def?.refHigh !== null && def?.refHigh !== undefined ? String(def.refHigh) : '',
        enabled: true,
      },
    ]);
    setShowIndicatorPicker(false);
  };

  const handleAppendRulePreset = (typeKey: Exclude<ReportType, 'other'>) => {
    const presetList = ALERT_RULE_PRESETS_BY_TYPE[typeKey];
    setRuleDrafts((prev) => {
      const existing = new Set(prev.map((d) => d.code));
      const added = toAlertRuleDrafts(presetList.filter((r) => !existing.has(r.code)));
      return [...prev, ...added];
    });
    setMessage(`已追加「${REPORT_TYPE_LABELS[typeKey]}」常见警戒阈值，请按需微调后点击保存。`);
  };

  const handleExportBackup = async () => {
    try {
      await shareDataBackup();
      setMessage('数据备份已导出。');
    } catch (err) {
      Alert.alert('导出失败', err instanceof Error ? err.message : '未知错误');
    }
  };

  const handleImportBackup = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;

      const asset = picked.assets[0];
      let text = '';
      if (Platform.OS === 'web') {
        if (asset.file) {
          text = await asset.file.text();
        } else {
          const resp = await fetch(asset.uri);
          text = await resp.text();
        }
      } else {
        text = await new File(asset.uri).text();
      }

      const summary = await importAllDataJson(text);
      const [rules, plans] = await Promise.all([getAlertRules(), getRecheckPlans()]);
      setRuleDrafts(toAlertRuleDrafts(rules));
      setRecheckPlans(plans);
      setMessage(
        `备份恢复成功：已导入 ${summary.reportsCount} 份报告、${summary.medicationsCount} 个用药计划${summary.treatmentCoursesCount > 0 ? `、${summary.treatmentCoursesCount} 个疗程方案` : ''}${summary.eventsCount > 0 ? `、${summary.eventsCount} 条事件记录` : ''}${summary.fluidIoLogsCount > 0 ? `和 ${summary.fluidIoLogsCount} 笔出入量流水` : ''}。`
      );
    } catch (err) {
      Alert.alert('恢复失败', err instanceof Error ? err.message : '文件格式无效');
    }
  };

  const handleRestoreDemo = async () => {
    await seedDemoData();
    setMessage('已重新加载 3 份示例检验报告与 2 个示例用药计划。');
  };

  const handleClearAll = () => {
    setClearConfirmStep(1);
  };

  const handleConfirmClearAll = async () => {
    if (clearingAll) return;
    setClearingAll(true);
    try {
      await clearAllData();
      setClearConfirmStep(0);
      loadSettingsData();
      setMessage('已清空全部本地检验报告、用药计划、日常记录与非默认家庭成员。');
      showToast('success', '已清空全部本地数据');
    } catch (err) {
      const reason = err instanceof Error ? err.message : '清空数据失败';
      showToast('error', `清空失败：${reason}`);
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'android' ? 'height' : undefined}>
      <ScrollView
        style={[styles.container, { backgroundColor: palette.background }]}
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
      {message ? (
        <View style={[styles.banner, { backgroundColor: palette.primarySurface, borderColor: palette.primary }]}>
          <Ionicons name="checkmark-circle-outline" size={18} color={palette.primary} />
          <Text style={{ flex: 1, fontSize: 13, color: palette.primaryDark, fontWeight: '600' }}>
            {message}
          </Text>
        </View>
      ) : null}

      {/* Family Member Profile Management */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>家庭成员管理</Text>
            <Text style={[styles.cardSub, { color: palette.textSecondary, marginTop: 2 }]}>
              统一在此新增、编辑或切换家庭成员档案；首页与报告、趋势、用药页仅用于切换查看。
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setEditingProfile(null);
              setProfileModalOpen(true);
            }}
            style={[
              styles.outlineBtn,
              { borderColor: palette.primary, backgroundColor: palette.primarySurface },
            ]}>
            <Ionicons name="person-add-outline" size={14} color={palette.primaryDark} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
              新增成员
            </Text>
          </Pressable>
        </View>

        <View style={{ gap: 8 }}>
          {profiles.map((prof) => {
            const isActive = prof.id === activeProfileId;
            const color = prof.avatarColor || PROFILE_AVATAR_COLORS[0];
            return (
              <View
                key={prof.id}
                style={[
                  styles.memberRow,
                  {
                    backgroundColor: isActive ? `${color}12` : palette.cardAlt,
                    borderColor: isActive ? color : palette.border,
                  },
                ]}>
                <Pressable
                  onPress={() => void handleSwitchActiveProfile(prof)}
                  style={styles.memberMain}>
                  <View style={[styles.memberAvatar, { backgroundColor: color }]}>
                    <Text style={styles.memberAvatarText}>{prof.name.slice(0, 1)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>
                        {prof.name}
                      </Text>
                      {prof.relation && prof.relation !== prof.name ? (
                        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                          · {prof.relation}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={{ fontSize: 11, color: isActive ? color : palette.textMuted, marginTop: 2 }}>
                      {isActive ? '当前查看成员' : '点击设为当前查看成员'}
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setEditingProfile(prof);
                    setProfileModalOpen(true);
                  }}
                  style={[
                    styles.memberEditBtn,
                    { borderColor: palette.border, backgroundColor: palette.card },
                  ]}>
                  <Ionicons name="create-outline" size={14} color={palette.textSecondary} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
                    编辑
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      </View>

      {/* AI OCR / LLM Configuration */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>报告识别引擎与 AI 接口</Text>
            <Text style={[styles.cardSub, { color: palette.textSecondary, marginTop: 2 }]}>
              开启后优先调用下方外部 AI 大模型；关闭则完全走本地开源 OCR（端侧离线，无需 API Key）。
            </Text>
          </View>
          <View
            style={[
              styles.engineBadge,
              {
                backgroundColor: settings.enabled ? palette.infoSoft : palette.primarySurface,
                borderColor: settings.enabled ? palette.info : palette.primary,
              },
            ]}>
            <Text
              style={{
                fontSize: 11,
                fontWeight: '800',
                color: settings.enabled ? palette.info : palette.primaryDark,
              }}>
              {settings.enabled ? 'AI 模式' : '本地 OCR'}
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.toggleBox,
            {
              backgroundColor: palette.cardAlt,
              borderColor: settings.enabled ? palette.info : palette.primary,
            },
          ]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>
              开启外部 AI 接口识别
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 17, color: palette.textSecondary }}>
              {settings.enabled
                ? '已开启：图片、扫描件 PDF 与文本将优先发送到下方配置的 AI 接口识别。'
                : '已关闭：图片与扫描件 PDF 将使用本地开源 OCR（@react-native-ocr/core）+ 本地规则解析。'}
            </Text>
          </View>
          <Switch
            value={settings.enabled}
            onValueChange={handleToggleAIEnabled}
            trackColor={{ false: palette.border, true: palette.primarySoft }}
            thumbColor={settings.enabled ? palette.primary : '#F8FAFC'}
          />
        </View>

        <View style={styles.presetRow}>
          {AI_PRESETS.map((preset) => (
            <Pressable
              key={preset.providerName}
              onPress={() =>
                setSettings((prev) => ({
                  ...preset,
                  enabled: prev.enabled,
                  apiKey: prev.apiKey,
                }))
              }
              style={[styles.presetChip, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: palette.text }}>
                {preset.providerName}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.label, { color: palette.textSecondary }]}>API Base URL</Text>
        <TextInput
          value={settings.apiBaseUrl}
          onChangeText={(v) => setSettings((p) => ({ ...p, apiBaseUrl: v }))}
          placeholder="https://api.openai.com/v1"
          placeholderTextColor={palette.textMuted}
          autoCapitalize="none"
          style={[styles.input, { color: palette.text, borderColor: palette.border }]}
        />

        <Text style={[styles.label, { color: palette.textSecondary }]}>模型名称 (Model)</Text>
        <TextInput
          value={settings.modelName}
          onChangeText={(v) => setSettings((p) => ({ ...p, modelName: v }))}
          placeholder="gpt-4o-mini / qwen-vl-max-latest"
          placeholderTextColor={palette.textMuted}
          autoCapitalize="none"
          style={[styles.input, { color: palette.text, borderColor: palette.border }]}
        />

        <Text style={[styles.label, { color: palette.textSecondary }]}>API Key</Text>
        <View style={[styles.keyRow, { borderColor: palette.border }]}>
          <TextInput
            value={settings.apiKey}
            onChangeText={(v) => setSettings((p) => ({ ...p, apiKey: v }))}
            placeholder="sk-..."
            placeholderTextColor={palette.textMuted}
            secureTextEntry={!showKey}
            autoCapitalize="none"
            style={[styles.keyInput, { color: palette.text }]}
          />
          <Pressable onPress={() => setShowKey((p) => !p)} style={{ padding: 8 }}>
            <Ionicons
              name={showKey ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={palette.textMuted}
            />
          </Pressable>
        </View>

        <Pressable onPress={handleSaveAI} style={[styles.primaryBtn, { backgroundColor: palette.primary }]}>
          <Text style={styles.primaryBtnText}>保存 AI 配置</Text>
        </Pressable>
      </View>

      {/* Personal Critical Indicator Alert Rules */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>重点指标警戒阈值</Text>
            <Text style={[styles.cardSub, { color: palette.textSecondary, marginTop: 2 }]}>
              除医院标准参考范围外，达到或超出个人警戒下限/上限时，将在首页、列表和详情中标红重点提示。
            </Text>
          </View>
        </View>

        {ruleDrafts.map((draft, idx) => {
          const def = getIndicatorDef(draft.code, customIndicators);
          const rType = mapIndicatorCategoryToReportType(def?.category);
          const badgeColors = REPORT_TYPE_BADGE_COLORS[rType];
          return (
            <View
              key={draft.code}
              style={[
                styles.ruleRow,
                {
                  backgroundColor: palette.cardAlt,
                  borderColor: draft.enabled ? '#DC2626' : palette.border,
                },
              ]}>
              <View style={styles.ruleTop}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={[styles.ruleName, { color: palette.text }]}>
                      {def?.nameCn ?? draft.code}
                    </Text>
                    <View
                      style={{
                        backgroundColor: badgeColors.bg,
                        paddingHorizontal: 6,
                        paddingVertical: 1,
                        borderRadius: 999,
                      }}>
                      <Text style={{ fontSize: 10, fontWeight: '700', color: badgeColors.text }}>
                        {REPORT_TYPE_LABELS[rType]}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 11, color: palette.textMuted }}>
                    {draft.code}
                    {def?.unit ? ` · ${def.unit}` : ''}
                    {def ? `（常规 ${def.refLow} ~ ${def.refHigh}）` : ''}
                  </Text>
                </View>
                <Switch
                  value={draft.enabled}
                  onValueChange={(val) =>
                    setRuleDrafts((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, enabled: val } : item))
                    )
                  }
                  trackColor={{ false: palette.border, true: '#FCA5A5' }}
                  thumbColor={draft.enabled ? '#DC2626' : '#F8FAFC'}
                />
                <Pressable
                  onPress={() =>
                    setRuleDrafts((prev) => prev.filter((_, i) => i !== idx))
                  }
                  style={{ padding: 4 }}>
                  <Ionicons name="trash-outline" size={17} color={palette.textMuted} />
                </Pressable>
              </View>

              <View style={styles.ruleInputRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.ruleInputLabel, { color: palette.textSecondary }]}>
                    警戒下限 (≤ 触发)
                  </Text>
                  <TextInput
                    value={draft.minStr}
                    onChangeText={(v) =>
                      setRuleDrafts((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, minStr: v } : item))
                      )
                    }
                    placeholder="留空不限"
                    placeholderTextColor={palette.textMuted}
                    keyboardType="decimal-pad"
                    style={[
                      styles.smallInput,
                      { color: palette.text, borderColor: palette.border, backgroundColor: palette.card },
                    ]}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.ruleInputLabel, { color: palette.textSecondary }]}>
                    警戒上限 (≥ 触发)
                  </Text>
                  <TextInput
                    value={draft.maxStr}
                    onChangeText={(v) =>
                      setRuleDrafts((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, maxStr: v } : item))
                      )
                    }
                    placeholder="留空不限"
                    placeholderTextColor={palette.textMuted}
                    keyboardType="decimal-pad"
                    style={[
                      styles.smallInput,
                      { color: palette.text, borderColor: palette.border, backgroundColor: palette.card },
                    ]}
                  />
                </View>
              </View>
            </View>
          );
        })}

        <View style={styles.presetRow}>
          <Pressable
            onPress={() => setRuleDrafts(toAlertRuleDrafts(DEFAULT_INDICATOR_ALERT_RULES))}
            style={[styles.presetChip, { borderColor: palette.border, backgroundColor: palette.cardAlt }]}>
            <Text style={{ fontSize: 11, fontWeight: '600', color: palette.textSecondary }}>
              恢复默认血象警戒
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleAppendRulePreset('biochemistry')}
            style={[styles.presetChip, { borderColor: '#0284C7', backgroundColor: '#E0F2FE' }]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#0369A1' }}>
              + 肝肾电解质预设
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleAppendRulePreset('drug_level')}
            style={[styles.presetChip, { borderColor: '#6D28D9', backgroundColor: '#EDE9FE' }]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#6D28D9' }}>
              + 血药浓度预设
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleAppendRulePreset('infection')}
            style={[styles.presetChip, { borderColor: '#B45309', backgroundColor: '#FEF3C7' }]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309' }}>
              + 病原/病毒预设
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleAppendRulePreset('bone_marrow')}
            style={[styles.presetChip, { borderColor: '#B91C1C', backgroundColor: '#FEE2E2' }]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#B91C1C' }}>
              + 骨髓形态预设
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleAppendRulePreset('mrd')}
            style={[styles.presetChip, { borderColor: '#C2410C', backgroundColor: '#FFEDD5' }]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#C2410C' }}>
              + 流式MRD预设
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleAppendRulePreset('gene')}
            style={[styles.presetChip, { borderColor: '#4338CA', backgroundColor: '#E0E7FF' }]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#4338CA' }}>
              + 基因定量预设
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleAppendRulePreset('chimerism')}
            style={[styles.presetChip, { borderColor: '#047857', backgroundColor: '#D1FAE5' }]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#047857' }}>
              + 嵌合率预设
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleAppendRulePreset('coagulation')}
            style={[styles.presetChip, { borderColor: '#BE185D', backgroundColor: '#FCE7F3' }]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#BE185D' }}>
              + 凝血预设
            </Text>
          </Pressable>
        </View>

        <View style={styles.inlineActionRow}>
          <Pressable
            onPress={() => setShowIndicatorPicker((p) => !p)}
            style={[styles.outlineBtn, { borderColor: palette.primary, backgroundColor: palette.primarySurface }]}>
            <Ionicons name="add" size={16} color={palette.primaryDark} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
              {showIndicatorPicker ? '收起指标列表' : '按分类添加单项指标'}
            </Text>
          </Pressable>
        </View>

        {showIndicatorPicker ? (
          <View style={{ gap: 8 }}>
            <View style={styles.presetRow}>
              {(
                [
                  { key: 'all', label: '全部' },
                  { key: 'blood_routine', label: '血常规' },
                  { key: 'biochemistry', label: '肝肾电解质' },
                  { key: 'drug_level', label: '血药浓度' },
                  { key: 'infection', label: '病原/病毒' },
                  { key: 'bone_marrow', label: '骨髓/外周血形态' },
                  { key: 'mrd', label: '流式MRD' },
                  { key: 'gene', label: '基因定量' },
                  { key: 'chimerism', label: '嵌合率(STR)' },
                  { key: 'coagulation', label: '凝血功能' },
                  { key: 'other', label: '自定义' },
                ] as const
              ).map((tab) => {
                const active = rulePickerType === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => setRulePickerType(tab.key)}
                    style={[
                      styles.presetChip,
                      {
                        backgroundColor: active ? palette.primary : palette.card,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: active ? '#FFFFFF' : palette.textSecondary,
                      }}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.presetRow}>
              {[...CBC_INDICATORS, ...customIndicators.map(customIndicatorToDefinition)]
                .filter((ind) => {
                  if (ruleDrafts.some((d) => d.code === ind.code)) return false;
                  if (rulePickerType === 'all') return true;
                  return mapIndicatorCategoryToReportType(ind.category) === rulePickerType;
                })
                .map((ind) => (
                  <Pressable
                    key={ind.code}
                    onPress={() => handleAddRuleCode(ind.code)}
                    style={[
                      styles.presetChip,
                      { backgroundColor: palette.cardAlt, borderColor: palette.border },
                    ]}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: palette.text }}>
                      + {ind.nameCn} ({ind.code})
                    </Text>
                  </Pressable>
                ))}
            </View>
          </View>
        ) : null}

        <Pressable
          onPress={handleSaveAlertRules}
          style={[styles.primaryBtn, { backgroundColor: '#DC2626' }]}>
          <Text style={styles.primaryBtnText}>保存警戒阈值配置</Text>
        </Pressable>
      </View>

      {/* Multi-Item Periodic Recheck Plans */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Text style={[styles.cardTitle, { color: palette.text }]}>多项目定期复查管理</Text>
        <Text style={[styles.cardSub, { color: palette.textSecondary }]}>
          支持分别配置血常规、肝肾功、血药浓度、病毒定量、骨穿/MRD、门诊复诊等检查项目的复查周期、提前提醒天数及注意事项。
        </Text>

        <View style={[styles.ruleRow, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: palette.text }}>
            当前已配置 {recheckPlans.length} 项（进行中 {recheckPlans.filter((p) => p.enabled).length} 项）
          </Text>
          {recheckPlans.filter((p) => p.enabled).length > 0 ? (
            <Text style={{ fontSize: 12, color: palette.textSecondary }}>
              进行中：
              {recheckPlans
                .filter((p) => p.enabled)
                .map((p) => `${p.title}${p.nextDateStr ? `(${p.nextDateStr})` : ''}`)
                .join('、')}
            </Text>
          ) : null}
        </View>

        <Pressable
          onPress={() => router.push('/recheck-plans')}
          style={[styles.menuBtn, { borderColor: palette.primary, backgroundColor: palette.primarySurface }]}>
          <Ionicons name="calendar-outline" size={19} color={palette.primaryDark} />
          <Text style={[styles.menuBtnText, { color: palette.primaryDark }]}>
            管理各检查项目复查计划
          </Text>
          <Ionicons name="chevron-forward" size={16} color={palette.primaryDark} />
        </Pressable>
      </View>

      {Platform.OS !== 'web' && (
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.ruleTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: palette.text }]}>
                隐私安全锁（面容 ID / 指纹）
              </Text>
              <Text style={[styles.cardSub, { color: palette.textSecondary, marginTop: 2 }]}>
                开启后，启动应用或从后台返回时需要通过生物识别或设备锁屏密码验证才可查看检验与用药档案。
              </Text>
              {Platform.OS === 'ios' &&
                Constants.executionEnvironment === ExecutionEnvironment.StoreClient && (
                  <Text style={{ fontSize: 11, color: palette.info, marginTop: 4 }}>
                    提示：当前运行在 iOS Expo Go 中，受容器系统权限限制会回退为锁屏密码；使用 Development Build 或正式安装包即可直接启用 Face ID。
                  </Text>
                )}
              {!biometricAvailable && (
                <Text style={{ fontSize: 11, color: palette.high, marginTop: 4 }}>
                  检测到本机尚未开启或录入面容 / 指纹，请先前往系统设置启用。
                </Text>
              )}
            </View>
            <Switch
              value={biometricEnabled}
              onValueChange={(val) => void handleToggleBiometric(val)}
              trackColor={{ false: palette.border, true: palette.primarySoft }}
              thumbColor={biometricEnabled ? palette.primary : '#F8FAFC'}
            />
          </View>
        </View>
      )}

      {/* Local Data & Backup */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Text style={[styles.cardTitle, { color: palette.text }]}>数据备份与本地存储</Text>
        <Text style={[styles.cardSub, { color: palette.textSecondary }]}>
          所有化验单和用药记录均存储在手机本地 SQLite 数据库中，更换手机前建议导出 JSON 备份。
        </Text>

        <Pressable
          onPress={handleExportBackup}
          style={[styles.menuBtn, { borderColor: palette.border, backgroundColor: palette.cardAlt }]}>
          <Ionicons name="share-outline" size={19} color={palette.primary} />
          <Text style={[styles.menuBtnText, { color: palette.text }]}>导出全部数据备份 (JSON)</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
        </Pressable>

        <Pressable
          onPress={handleImportBackup}
          style={[styles.menuBtn, { borderColor: palette.border, backgroundColor: palette.cardAlt }]}>
          <Ionicons name="download-outline" size={19} color={palette.info} />
          <Text style={[styles.menuBtnText, { color: palette.text }]}>从 JSON 备份文件恢复</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
        </Pressable>

        <Pressable
          onPress={handleRestoreDemo}
          style={[styles.menuBtn, { borderColor: palette.border, backgroundColor: palette.cardAlt }]}>
          <Ionicons name="sparkles-outline" size={19} color={palette.low} />
          <Text style={[styles.menuBtnText, { color: palette.text }]}>加载演示血常规数据</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
        </Pressable>

        <Pressable
          onPress={handleClearAll}
          style={[styles.menuBtn, { borderColor: palette.highSoft, backgroundColor: palette.highSoft }]}>
          <Ionicons name="trash-outline" size={19} color={palette.high} />
          <Text style={[styles.menuBtnText, { color: palette.high }]}>清空全部本地数据</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.high} />
        </Pressable>
      </View>

      <MedicalDisclaimer />
    </ScrollView>
    </KeyboardAvoidingView>

    <ProfileEditorModal
      visible={profileModalOpen}
      editingProfile={editingProfile}
      profileCount={profiles.length}
      activeProfileId={activeProfileId}
      onClose={() => setProfileModalOpen(false)}
      onSaved={(saved) => {
        setProfileModalOpen(false);
        loadSettingsData();
        showToast(
          'success',
          editingProfile ? `已更新成员「${saved.name}」` : `已新增成员「${saved.name}」并设为当前`
        );
      }}
      onDeleted={(_deletedId, nextActiveId) => {
        setProfileModalOpen(false);
        setActiveProfileState(nextActiveId);
        loadSettingsData();
        showToast('success', '已删除该家庭成员档案');
      }}
      onError={(msg) => showToast('error', msg)}
    />

    <Modal
      visible={clearConfirmStep > 0}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!clearingAll) setClearConfirmStep(0);
      }}>
      <View style={styles.confirmBackdrop}>
        <View style={[styles.confirmCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.confirmHeader}>
            <View
              style={[
                styles.confirmIconWrap,
                { backgroundColor: clearConfirmStep === 2 ? '#FEE2E2' : palette.highSoft },
              ]}>
              <Ionicons
                name={clearConfirmStep === 2 ? 'warning' : 'trash-outline'}
                size={22}
                color="#DC2626"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.confirmStepTag, { color: '#DC2626' }]}>
                第 {clearConfirmStep} / 2 步确认
              </Text>
              <Text style={[styles.confirmTitle, { color: palette.text }]}>
                {clearConfirmStep === 1 ? '确定要清空全部本地数据吗？' : '最终确认：删除后不可恢复'}
              </Text>
            </View>
          </View>

          {clearConfirmStep === 1 ? (
            <>
              <Text style={[styles.confirmBody, { color: palette.textSecondary }]}>
                将永久删除本地全部检验报告与附件图片、用药计划与打卡记录、日常健康记录、里程碑事件及新增家庭成员档案，建议先导出 JSON 备份。
              </Text>
              <Pressable
                onPress={() => {
                  setClearConfirmStep(0);
                  void handleExportBackup();
                }}
                style={[
                  styles.confirmBackupBtn,
                  { backgroundColor: palette.primarySurface, borderColor: palette.primary },
                ]}>
                <Ionicons name="share-outline" size={16} color={palette.primaryDark} />
                <Text style={{ fontSize: 13, fontWeight: '700', color: palette.primaryDark }}>
                  先导出 JSON 备份
                </Text>
              </Pressable>
              <View style={styles.confirmBtnRow}>
                <Pressable
                  onPress={() => setClearConfirmStep(0)}
                  style={[styles.confirmBtn, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>取消</Text>
                </Pressable>
                <Pressable
                  onPress={() => setClearConfirmStep(2)}
                  style={[styles.confirmBtn, { backgroundColor: '#EA580C', borderColor: '#EA580C' }]}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>继续下一步</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={styles.confirmDangerBox}>
                <Text style={styles.confirmDangerText}>
                  此操作不可撤销！确认后将立即彻底清除全部本地健康记录与附件文件，且无法从本设备找回。
                </Text>
              </View>
              <View style={styles.confirmBtnRow}>
                <Pressable
                  disabled={clearingAll}
                  onPress={() => setClearConfirmStep(1)}
                  style={[styles.confirmBtn, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>返回上一步</Text>
                </Pressable>
                <Pressable
                  disabled={clearingAll}
                  onPress={() => void handleConfirmClearAll()}
                  style={[
                    styles.confirmBtn,
                    {
                      backgroundColor: clearingAll ? '#FCA5A5' : '#DC2626',
                      borderColor: clearingAll ? '#FCA5A5' : '#DC2626',
                    },
                  ]}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                    {clearingAll ? '正在清空...' : '确认永久清空'}
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>

    {toast ? (
      <Animated.View
        pointerEvents="none"
        style={[
          styles.toastWrap,
          {
            opacity: toastOpacity,
            backgroundColor: toast.type === 'success' ? '#0F766E' : '#DC2626',
          },
        ]}>
        <Ionicons
          name={toast.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
          size={18}
          color="#FFFFFF"
        />
        <Text style={styles.toastText}>{toast.text}</Text>
      </Animated.View>
    ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  card: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 10 },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  cardSub: { fontSize: 12, lineHeight: 18 },
  engineBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  toggleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  ruleRow: { borderRadius: 12, borderWidth: 1, padding: 12, gap: 10 },
  ruleTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ruleName: { fontSize: 14, fontWeight: '700' },
  ruleInputRow: { flexDirection: 'row', gap: 10 },
  ruleInputLabel: { fontSize: 11, fontWeight: '600' },
  smallInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  },
  inlineActionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  intervalInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 12,
    minWidth: 64,
    textAlign: 'center',
  },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingLeft: 12,
  },
  keyInput: { flex: 1, paddingVertical: 10, fontSize: 14 },
  primaryBtn: { paddingVertical: 12, borderRadius: 10, alignItems: 'center', marginTop: 4 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  menuBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  menuBtnText: { flex: 1, fontSize: 14, fontWeight: '600' },
  toastWrap: {
    position: 'absolute',
    top: 12,
    left: 16,
    right: 16,
    zIndex: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 6,
  },
  toastText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.52)',
    justifyContent: 'center',
    padding: 20,
  },
  confirmCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  confirmHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  confirmIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmStepTag: {
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 2,
  },
  confirmTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  confirmBody: {
    fontSize: 13,
    lineHeight: 20,
  },
  confirmBackupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  confirmDangerBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  confirmDangerText: {
    color: '#991B1B',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 20,
  },
  confirmBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  memberMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  memberAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  memberEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
});
