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
  parseSummaryVisualBlocks,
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

function estimateDisplayWidth(text: string): number {
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    width += text.charCodeAt(i) > 127 ? 12.2 : 6.8;
  }
  return width;
}

function computePreviewTableColWidths(rows: string[][]): number[] {
  if (rows.length === 0) return [];
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const widths: number[] = [];
  for (let c = 0; c < colCount; c += 1) {
    let maxW = 0;
    for (const row of rows) {
      const cell = row[c] ?? '';
      maxW = Math.max(maxW, estimateDisplayWidth(cell));
    }
    if (c === 0) {
      widths.push(Math.min(156, Math.max(106, Math.ceil(maxW) + 18)));
    } else if (c === colCount - 1) {
      widths.push(Math.min(130, Math.max(76, Math.ceil(maxW) + 16)));
    } else {
      widths.push(Math.min(112, Math.max(66, Math.ceil(maxW) + 16)));
    }
  }
  return widths;
}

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
  const [editedSummaryText, setEditedSummaryText] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'edit'>('preview');
  const [copied, setCopied] = useState(false);
  const [sharingImage, setSharingImage] = useState(false);
  const [pendingRender, setPendingRender] = useState<PendingImageRender | null>(null);
  const webViewRef = useRef<WebViewHandle | null>(null);
  const generatedSummaryText = useMemo(
    () =>
      visible
        ? buildVisitSummaryText({
            reports,
            medications,
            events,
            healthLogs,
            fluidIoLogs,
            treatmentCourses,
          })
        : '',
    [visible, reports, medications, events, healthLogs, fluidIoLogs, treatmentCourses]
  );
  const summaryText = editedSummaryText ?? generatedSummaryText;
  const previewBlocks = useMemo(() => parseSummaryVisualBlocks(summaryText), [summaryText]);
  const renderResolverRef = useRef<{
    id: number;
    resolve: (base64: string) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const bridgeHtml = useMemo(() => buildSummaryImageBridgeHtml(), []);

  const handleClose = useCallback(() => {
    if (renderResolverRef.current) {
      clearTimeout(renderResolverRef.current.timer);
      renderResolverRef.current.reject(new Error('已关闭摘要窗口'));
      renderResolverRef.current = null;
    }
    setPendingRender(null);
    setEditedSummaryText(null);
    setCopied(false);
    setSharingImage(false);
    setViewMode('preview');
    onClose();
  }, [onClose]);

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
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <KeyboardModalContainer onBackdropPress={handleClose}>
        <View style={[styles.card, { backgroundColor: palette.card }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: palette.text }]}>一键血液科复诊摘要</Text>
              <Text style={[styles.sub, { color: palette.textSecondary }]}>
                已整理各分类近3次检验结果表格、治疗疗程、处置观察与在服药物，支持排版预览与编辑后导出
              </Text>
            </View>
            <Pressable
              onPress={handleClose}
              hitSlop={10}
              accessibilityLabel="关闭问诊摘要"
              style={[styles.closeBtn, { backgroundColor: palette.cardAlt }]}>
              <Ionicons name="close" size={20} color={palette.text} />
            </Pressable>
          </View>

          <View style={styles.modeRow}>
            <View
              style={[
                styles.modeTabs,
                { backgroundColor: palette.cardAlt, borderColor: palette.border },
              ]}>
              <Pressable
                onPress={() => setViewMode('preview')}
                style={[
                  styles.modeTab,
                  viewMode === 'preview'
                    ? { backgroundColor: palette.card, borderColor: palette.border, borderWidth: 1 }
                    : null,
                ]}>
                <Ionicons
                  name="grid-outline"
                  size={13}
                  color={viewMode === 'preview' ? palette.primaryDark : palette.textSecondary}
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: viewMode === 'preview' ? palette.primaryDark : palette.textSecondary,
                  }}>
                  排版预览
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setViewMode('edit')}
                style={[
                  styles.modeTab,
                  viewMode === 'edit'
                    ? { backgroundColor: palette.card, borderColor: palette.border, borderWidth: 1 }
                    : null,
                ]}>
                <Ionicons
                  name="create-outline"
                  size={13}
                  color={viewMode === 'edit' ? palette.primaryDark : palette.textSecondary}
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: viewMode === 'edit' ? palette.primaryDark : palette.textSecondary,
                  }}>
                  编辑文本
                </Text>
              </Pressable>
            </View>

            {editedSummaryText !== null ? (
              <Pressable onPress={() => setEditedSummaryText(null)} hitSlop={8}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: palette.primaryDark }}>
                  恢复自动生成
                </Text>
              </Pressable>
            ) : (
              <Text style={{ fontSize: 11, color: palette.textMuted }}>
                长图导出将同步当前内容
              </Text>
            )}
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: 12 }}>
            {viewMode === 'edit' ? (
              <TextInput
                value={summaryText}
                onChangeText={setEditedSummaryText}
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
            ) : (
              <View
                style={[
                  styles.previewBox,
                  { backgroundColor: palette.background, borderColor: palette.border },
                ]}>
                {previewBlocks.map((block, idx) => {
                  if (block.kind === 'spacer') {
                    return <View key={`sp-${idx}`} style={{ height: 4 }} />;
                  }
                  if (block.kind === 'section') {
                    return (
                      <View
                        key={`sec-${idx}`}
                        style={[
                          styles.sectionBar,
                          {
                            backgroundColor: palette.primarySurface,
                            borderLeftColor: palette.primary,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 13.5,
                            fontWeight: '800',
                            color: palette.primaryDark,
                          }}>
                          {block.text}
                        </Text>
                      </View>
                    );
                  }
                  if (block.kind === 'category') {
                    return (
                      <Text
                        key={`cat-${idx}`}
                        style={[styles.categoryHeader, { color: palette.text }]}>
                        {block.text}
                      </Text>
                    );
                  }
                  if (block.kind === 'table' && block.rows && block.rows.length > 0) {
                    const colWidths = computePreviewTableColWidths(block.rows);
                    const colCount = colWidths.length;
                    return (
                      <ScrollView
                        key={`tbl-${idx}`}
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ minWidth: '100%' }}>
                        <View
                          style={[
                            styles.tableWrap,
                            { borderColor: palette.border, backgroundColor: palette.card },
                          ]}>
                          {block.rows.map((row, rIdx) => {
                            const isHeader = rIdx === 0;
                            const isLastRow = rIdx === (block.rows?.length ?? 1) - 1;
                            return (
                              <View
                                key={`r-${rIdx}`}
                                style={[
                                  styles.tableRow,
                                  {
                                    borderBottomWidth: isLastRow ? 0 : 1,
                                    borderBottomColor: palette.border,
                                  },
                                ]}>
                                {Array.from({ length: colCount }).map((_, cIdx) => {
                                  const cell = row[cIdx] ?? '';
                                  const isFirstCol = cIdx === 0;
                                  const isRefCol = cIdx === colCount - 1;
                                  const isHigh =
                                    !isHeader && !isFirstCol && !isRefCol && cell.includes('↑');
                                  const isLow =
                                    !isHeader && !isFirstCol && !isRefCol && cell.includes('↓');
                                  const isMuted = !isHeader && (cell === '--' || cell === '/');

                                  let cellBg: string = palette.card;
                                  if (isHeader) {
                                    cellBg = palette.primarySurface;
                                  } else if (isHigh) {
                                    cellBg = palette.highSoft;
                                  } else if (isLow) {
                                    cellBg = palette.infoSoft;
                                  } else if (rIdx % 2 === 0) {
                                    cellBg = palette.cardAlt;
                                  }

                                  let cellColor: string = palette.text;
                                  if (isHeader) {
                                    cellColor = palette.primaryDark;
                                  } else if (isHigh) {
                                    cellColor = palette.high;
                                  } else if (isLow) {
                                    cellColor = palette.info;
                                  } else if (isMuted) {
                                    cellColor = palette.textMuted;
                                  } else if (isRefCol) {
                                    cellColor = palette.textSecondary;
                                  }

                                  return (
                                    <View
                                      key={`c-${cIdx}`}
                                      style={[
                                        styles.tableCell,
                                        {
                                          width: colWidths[cIdx],
                                          backgroundColor: cellBg,
                                          borderRightWidth: cIdx < colCount - 1 ? 1 : 0,
                                          borderRightColor: palette.border,
                                        },
                                      ]}>
                                      <Text
                                        numberOfLines={2}
                                        style={{
                                          fontSize: isHeader ? 11.5 : 12,
                                          fontWeight:
                                            isHeader || isHigh || isLow
                                              ? '700'
                                              : isFirstCol
                                                ? '600'
                                                : '500',
                                          color: cellColor,
                                          textAlign: isFirstCol ? 'left' : 'center',
                                          lineHeight: 16,
                                        }}>
                                        {cell}
                                      </Text>
                                    </View>
                                  );
                                })}
                              </View>
                            );
                          })}
                        </View>
                      </ScrollView>
                    );
                  }
                  if (block.kind === 'abnormal') {
                    return (
                      <View
                        key={`abn-${idx}`}
                        style={[
                          styles.statusBox,
                          { backgroundColor: palette.highSoft, borderColor: palette.high },
                        ]}>
                        <Text style={{ fontSize: 12, lineHeight: 17, color: palette.high }}>
                          {block.text}
                        </Text>
                      </View>
                    );
                  }
                  if (block.kind === 'normal') {
                    return (
                      <View
                        key={`nor-${idx}`}
                        style={[
                          styles.statusBox,
                          { backgroundColor: palette.normalSoft, borderColor: palette.normal },
                        ]}>
                        <Text style={{ fontSize: 12, lineHeight: 17, color: palette.normal }}>
                          {block.text}
                        </Text>
                      </View>
                    );
                  }
                  if (block.kind === 'sub') {
                    return (
                      <Text
                        key={`sub-${idx}`}
                        style={[styles.subLine, { color: palette.textSecondary, paddingLeft: 14 }]}>
                        {block.text}
                      </Text>
                    );
                  }
                  if (block.kind === 'course') {
                    const courseBody = block.text.replace(/^[·•]\s*/, '');
                    return (
                      <View
                        key={`crs-${idx}`}
                        style={[styles.bulletRow, idx > 0 ? { marginTop: 2 } : null]}>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '800',
                            color: palette.primary,
                            lineHeight: 19,
                          }}>
                          •
                        </Text>
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 13,
                            fontWeight: '700',
                            lineHeight: 19,
                            color: palette.text,
                          }}>
                          {courseBody}
                        </Text>
                      </View>
                    );
                  }
                  if (block.kind === 'bullet') {
                    const bulletBody = block.text.replace(/^[·•]\s*/, '');
                    return (
                      <View key={`bul-${idx}`} style={styles.bulletRow}>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '800',
                            color: palette.primary,
                            lineHeight: 18,
                          }}>
                          •
                        </Text>
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 12.5,
                            lineHeight: 18,
                            color: palette.text,
                          }}>
                          {bulletBody}
                        </Text>
                      </View>
                    );
                  }
                  return (
                    <Text
                      key={`body-${idx}`}
                      style={{ fontSize: 12, lineHeight: 17, color: palette.textSecondary }}>
                      {block.text}
                    </Text>
                  );
                })}
              </View>
            )}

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
                onPress={handleClose}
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
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modeTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  modeTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 7,
  },
  sectionBar: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 2,
  },
  categoryHeader: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 3,
  },
  tableWrap: {
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  tableCell: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    justifyContent: 'center',
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingLeft: 2,
  },
  subLine: {
    fontSize: 12,
    lineHeight: 17,
    paddingLeft: 12,
  },
  statusBox: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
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
