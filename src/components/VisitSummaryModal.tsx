import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Share,
} from 'react-native';

import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';

import { useAppPalette } from '@/constants/palette';
import { buildVisitSummaryText } from '@/services/visitSummary';
import type { DailyHealthLog, HealthEvent, MedicationPlan, ReportWithValues } from '@/types/domain';

interface VisitSummaryModalProps {
  visible: boolean;
  onClose: () => void;
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  events: HealthEvent[];
  healthLogs?: DailyHealthLog[];
}

export function VisitSummaryModal({
  visible,
  onClose,
  reports,
  medications,
  events,
  healthLogs = [],
}: VisitSummaryModalProps) {
  const palette = useAppPalette();
  const [summaryText, setSummaryText] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (visible) {
      setSummaryText(buildVisitSummaryText({ reports, medications, events, healthLogs }));
      setCopied(false);
    }
  }, [visible, reports, medications, events, healthLogs]);

  const handleCopy = async () => {
    await Clipboard.setStringAsync(summaryText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const handleShare = async () => {
    await Share.share({
      message: summaryText,
      title: '血常规复诊摘要',
    }).catch(() => undefined);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardModalContainer onBackdropPress={onClose}>
        <View style={[styles.card, { backgroundColor: palette.card }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: palette.text }]}>一键血液科复诊摘要</Text>
              <Text style={[styles.sub, { color: palette.textSecondary }]}>
                已自动汇总各分类近期检验、输血/升白处置、体征排异观察与在服药物调量记录，可编辑后直接发给主管医生
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityLabel="关闭问诊摘要"
              style={[styles.closeBtn, { backgroundColor: palette.cardAlt }]}>
              <Ionicons name="close" size={20} color={palette.text} />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: 12 }}>
            <TextInput
              value={summaryText}
              onChangeText={setSummaryText}
              multiline
              style={[
                styles.editor,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.cardAlt,
                },
              ]}
            />

            <View style={styles.btnRow}>
              <Pressable
                onPress={handleCopy}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: copied ? palette.normalSoft : palette.primarySoft,
                    borderColor: copied ? palette.normal : palette.primary,
                  },
                ]}>
                <Ionicons
                  name={copied ? 'checkmark-circle-outline' : 'copy-outline'}
                  size={18}
                  color={copied ? palette.normal : palette.primaryDark}
                />
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '700',
                    color: copied ? palette.normal : palette.primaryDark,
                  }}>
                  {copied ? '已复制到剪贴板' : '复制摘要'}
                </Text>
              </Pressable>

              <Pressable
                onPress={handleShare}
                style={[styles.shareBtn, { backgroundColor: palette.primary }]}>
                <Ionicons name="share-outline" size={18} color="#FFFFFF" />
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>系统分享</Text>
              </Pressable>
            </View>

            <Pressable
              onPress={onClose}
              style={[styles.closeFooterBtn, { backgroundColor: palette.cardAlt }]}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textSecondary }}>
                关闭
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardModalContainer>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    gap: 12,
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 18, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  editor: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    minHeight: 210,
    maxHeight: 320,
    fontSize: 13,
    lineHeight: 20,
    textAlignVertical: 'top',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
  },
  shareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    paddingVertical: 12,
  },
  closeFooterBtn: {
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
});
