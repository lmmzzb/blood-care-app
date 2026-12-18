import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  Share,
} from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { Text, TextInput } from '@/components/AppText';

import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';

import { useAppPalette } from '@/constants/palette';
import { buildVisitSummaryText } from '@/services/visitSummary';
import {
  type SummaryVisualBlock,
  buildSummaryImageBridgeHtml,
  shareVisitSummaryPng,
} from '@/services/visitSummaryImage';
import type {
  DailyHealthLog,
  FluidIoLog,
  HealthEvent,
  MedicationPlan,
  ReportWithValues,
  TreatmentCourse,
} from '@/types/domain';

interface WebViewHandle {
  injectJavaScript: (script: string) => void;
}

interface NativeWebViewProps {
  ref?: React.Ref<WebViewHandle | null>;
  originWhitelist?: string[];
  javaScriptEnabled?: boolean;
  source: { html: string };
  onLoadEnd?: () => void;
  onMessage?: (event: WebViewMessageEvent) => void;
}

const TypedWebView = WebView as unknown as React.ComponentType<NativeWebViewProps>;

interface PendingImageRender {
  id: number;
  blocks: SummaryVisualBlock[];
  generatedAtText: string;
}

interface VisitSummaryModalProps {
  visible: boolean;
  onClose: () => void;
  reports: ReportWithValues[];
  medications: MedicationPlan[];
  events: HealthEvent[];
  healthLogs?: DailyHealthLog[];
  fluidIoLogs?: FluidIoLog[];
  treatmentCourses?: TreatmentCourse[];
}

export function VisitSummaryModal({
  visible,
  onClose,
  reports,
  medications,
  events,
  healthLogs = [],
  fluidIoLogs = [],
  treatmentCourses = [],
}: VisitSummaryModalProps) {
  const palette = useAppPalette();
  const [summaryText, setSummaryText] = useState('');
  const [copied, setCopied] = useState(false);
  const [sharingImage, setSharingImage] = useState(false);
  const [pendingRender, setPendingRender] = useState<PendingImageRender | null>(null);
  const webViewRef = useRef<WebViewHandle | null>(null);
  const renderResolverRef = useRef<{
    id: number;
    resolve: (base64: string) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const bridgeHtml = useMemo(() => buildSummaryImageBridgeHtml(), []);

  useEffect(() => {
    if (visible) {
      setSummaryText(
        buildVisitSummaryText({
          reports,
          medications,
          events,
          healthLogs,
          fluidIoLogs,
          treatmentCourses,
        })
      );
      setCopied(false);
      setSharingImage(false);
    } else if (renderResolverRef.current) {
      clearTimeout(renderResolverRef.current.timer);
      renderResolverRef.current.reject(new Error('已关闭摘要窗口'));
      renderResolverRef.current = null;
      setPendingRender(null);
    }
  }, [visible, reports, medications, events, healthLogs, fluidIoLogs, treatmentCourses]);

  useEffect(() => {
    return () => {
      if (renderResolverRef.current) {
        clearTimeout(renderResolverRef.current.timer);
        renderResolverRef.current = null;
      }
    };
  }, []);

  const renderNativePngBase64 = useCallback(
    (blocks: SummaryVisualBlock[], generatedAtText: string): Promise<string> => {
      return new Promise((resolve, reject) => {
        if (renderResolverRef.current) {
          clearTimeout(renderResolverRef.current.timer);
          renderResolverRef.current.reject(new Error('并发渲染已取消'));
          renderResolverRef.current = null;
        }
        const id = Date.now() + Math.floor(Math.random() * 1000);
        const timer = setTimeout(() => {
          if (renderResolverRef.current?.id === id) {
            renderResolverRef.current = null;
            setPendingRender(null);
            reject(new Error('生成复诊摘要长图超时，请稍后重试'));
          }
        }, 10000);

        renderResolverRef.current = { id, resolve, reject, timer };
        setPendingRender({ id, blocks, generatedAtText });
      });
    },
    []
  );

  const handleBridgeLoadEnd = () => {
    if (!pendingRender) return;
    webViewRef.current?.injectJavaScript(
      `window.__renderSummaryImage(${JSON.stringify(pendingRender.id)}, ${JSON.stringify(pendingRender.blocks)}, ${JSON.stringify(pendingRender.generatedAtText)}); true;`
    );
  };

  const handleBridgeMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type: 'result' | 'error';
        id: number;
        base64?: string;
        error?: string;
      };
      const pending = renderResolverRef.current;
      if (!pending || pending.id !== msg.id) return;

      clearTimeout(pending.timer);
      renderResolverRef.current = null;
      setPendingRender(null);

      if (msg.type === 'result' && msg.base64) {
        pending.resolve(msg.base64);
      } else {
        pending.reject(new Error(msg.error || '生成图片失败'));
      }
    } catch {
      // Ignore unrelated WebView messages
    }
  };

  const handleCopy = async () => {
    await Clipboard.setStringAsync(summaryText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const handleShareImage = async () => {
    if (sharingImage) return;
    setSharingImage(true);
    try {
      await shareVisitSummaryPng({
        summaryText,
        renderNativeBase64: Platform.OS === 'web' ? undefined : renderNativePngBase64,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成或分享图片失败';
      if (Platform.OS !== 'web' && msg !== '已关闭摘要窗口' && msg !== '并发渲染已取消') {
        Alert.alert('长图分享失败', msg);
      }
    } finally {
      setSharingImage(false);
    }
  };

  const handleShareText = async () => {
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
                onPress={() => void handleShareImage()}
                disabled={sharingImage}
                style={[
                  styles.shareBtn,
                  { backgroundColor: palette.primary, opacity: sharingImage ? 0.75 : 1 },
                ]}>
                {sharingImage ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="image-outline" size={18} color="#FFFFFF" />
                )}
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                  {sharingImage
                    ? '生成长图中...'
                    : Platform.OS === 'web'
                      ? '导出长图'
                      : '长图分享'}
                </Text>
              </Pressable>
            </View>

            <View style={styles.footerRow}>
              <Pressable
                onPress={() => void handleShareText()}
                style={[
                  styles.textShareFooterBtn,
                  { backgroundColor: palette.cardAlt, borderColor: palette.border },
                ]}>
                <Ionicons name="document-text-outline" size={16} color={palette.textSecondary} />
                <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textSecondary }}>
                  纯文本分享
                </Text>
              </Pressable>

              <Pressable
                onPress={onClose}
                style={[styles.closeFooterBtn, { backgroundColor: palette.cardAlt }]}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textSecondary }}>
                  关闭
                </Text>
              </Pressable>
            </View>
          </ScrollView>

          {Platform.OS !== 'web' && pendingRender ? (
            <View style={styles.hiddenBridge} pointerEvents="none">
              <TypedWebView
                ref={webViewRef}
                originWhitelist={['*']}
                javaScriptEnabled
                source={{ html: bridgeHtml }}
                onLoadEnd={handleBridgeLoadEnd}
                onMessage={handleBridgeMessage}
              />
            </View>
          ) : null}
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
  footerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  textShareFooterBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 11,
  },
  closeFooterBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hiddenBridge: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0.01,
    overflow: 'hidden',
  },
});
