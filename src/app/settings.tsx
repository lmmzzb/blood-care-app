import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { MedicalDisclaimer } from '@/components/MedicalDisclaimer';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_AI_SETTINGS,
  clearAllData,
  getAISettings,
  importAllDataJson,
  saveAISettings,
  seedDemoData,
} from '@/db/database';
import { shareDataBackup } from '@/services/backup';
import type { AISettings } from '@/types/domain';

const AI_PRESETS: Array<AISettings> = [
  {
    providerName: 'OpenAI 视觉/文本',
    apiBaseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    modelName: 'gpt-4o-mini',
  },
  {
    providerName: '通义千问 Qwen-VL',
    apiBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: '',
    modelName: 'qwen-vl-max-latest',
  },
  {
    providerName: 'DeepSeek (纯文本PDF)',
    apiBaseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    modelName: 'deepseek-chat',
  },
];

export default function SettingsScreen() {
  const palette = useAppPalette();
  const [settings, setSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [showKey, setShowKey] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    getAISettings().then(setSettings);
  }, []);

  const handleSaveAI = async () => {
    await saveAISettings(settings);
    setMessage('AI 接口配置已保存到本地数据库。');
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
      setMessage(
        `备份恢复成功：已导入 ${summary.reportsCount} 份报告、${summary.medicationsCount} 个用药计划${summary.eventsCount > 0 ? `和 ${summary.eventsCount} 条事件记录` : ''}。`
      );
    } catch (err) {
      Alert.alert('恢复失败', err instanceof Error ? err.message : '文件格式无效');
    }
  };

  const handleRestoreDemo = async () => {
    await seedDemoData();
    setMessage('已重新加载 3 份示例血常规报告与 2 个示例用药计划。');
  };

  const handleClearAll = () => {
    const doClear = async () => {
      await clearAllData();
      setMessage('已清空全部本地报告和用药记录。');
    };
    if (Platform.OS === 'web') {
      doClear();
      return;
    }
    Alert.alert('清空本地数据', '确定清空所有血常规报告和用药记录吗？建议先导出备份。', [
      { text: '取消', style: 'cancel' },
      { text: '确认清空', style: 'destructive', onPress: doClear },
    ]);
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}>
      {message ? (
        <View style={[styles.banner, { backgroundColor: palette.primarySurface, borderColor: palette.primary }]}>
          <Ionicons name="checkmark-circle-outline" size={18} color={palette.primary} />
          <Text style={{ flex: 1, fontSize: 13, color: palette.primaryDark, fontWeight: '600' }}>
            {message}
          </Text>
        </View>
      ) : null}

      {/* AI OCR / LLM Configuration */}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Text style={[styles.cardTitle, { color: palette.text }]}>AI 识别接口配置（可选）</Text>
        <Text style={[styles.cardSub, { color: palette.textSecondary }]}>
          电子文本 PDF 可离线直接提取；若医院报告为扫描件或照片，配置兼容 OpenAI 格式的视觉大模型即可自动识别。密钥仅保存在本机。
        </Text>

        <View style={styles.presetRow}>
          {AI_PRESETS.map((preset) => (
            <Pressable
              key={preset.providerName}
              onPress={() =>
                setSettings((prev) => ({
                  ...preset,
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
  cardTitle: { fontSize: 16, fontWeight: '800' },
  cardSub: { fontSize: 12, lineHeight: 18 },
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
});
