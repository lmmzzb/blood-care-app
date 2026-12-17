import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { useAppPalette } from '@/constants/palette';
import { formatDateStr, isValidTimeStr, parseValidDateUtc } from '@/db/database';
import { triggerPickerTickHaptic } from '@/services/haptics';

const WEEKDAY_HEADERS = ['日', '一', '二', '三', '四', '五', '六'] as const;
const WEEKDAY_FULL_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const MONTH_LABELS = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
] as const;
const TIME_QUICK_PRESETS = ['07:30', '08:00', '12:00', '18:00', '20:00', '22:00'] as const;
const HOURS_LIST = Array.from({ length: 24 }, (_, idx) => idx);
const MINUTES_LIST = Array.from({ length: 60 }, (_, idx) => idx);
const WHEEL_ITEM_HEIGHT = 44;
const WHEEL_VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = WHEEL_ITEM_HEIGHT * WHEEL_VISIBLE_ROWS;
const WHEEL_PADDING_V = WHEEL_ITEM_HEIGHT * 2;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function clampDateStr(dateStr: string, minStr?: string, maxStr?: string): string {
  let out = dateStr;
  if (minStr && parseValidDateUtc(minStr) !== null && out < minStr) {
    out = minStr;
  }
  if (maxStr && parseValidDateUtc(maxStr) !== null && out > maxStr) {
    out = maxStr;
  }
  return out;
}

function resolveInitialDateStr(value: string, minStr?: string, maxStr?: string): string {
  const base = parseValidDateUtc(value) !== null ? value.trim() : formatDateStr();
  return clampDateStr(base, minStr, maxStr);
}

function formatChineseDateDisplay(dateStr: string): string {
  if (parseValidDateUtc(dateStr) === null) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const weekday = WEEKDAY_FULL_LABELS[dt.getDay()] ?? '';
  return `${y}年${m}月${d}日 ${weekday}`;
}

function resolveInitialHourMinute(value: string): { hour: number; minute: number } {
  if (isValidTimeStr(value)) {
    const [hh, mm] = value.trim().split(':').map(Number);
    return { hour: hh, minute: mm };
  }
  const now = new Date();
  return { hour: now.getHours(), minute: now.getMinutes() };
}

function parseHourMinuteStr(str?: string): { hour: number; minute: number } | null {
  if (!str || !isValidTimeStr(str)) return null;
  const [hh, mm] = str.trim().split(':').map(Number);
  return { hour: hh, minute: mm };
}

function clampHourMinuteToMax(
  hour: number,
  minute: number,
  maxHM: { hour: number; minute: number } | null
): { hour: number; minute: number } {
  if (!maxHM) return { hour, minute };
  if (hour > maxHM.hour || (hour === maxHM.hour && minute > maxHM.minute)) {
    return { hour: maxHM.hour, minute: maxHM.minute };
  }
  return { hour, minute };
}

function buildCalendarCells(year: number, monthIndex: number): (number | null)[] {
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(day);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export interface DatePickerModalProps {
  visible: boolean;
  value: string;
  minimumDateStr?: string;
  maximumDateStr?: string;
  allowClear?: boolean;
  onConfirm: (dateStr: string) => void;
  onClose: () => void;
}

export function DatePickerModal(props: DatePickerModalProps) {
  if (!props.visible) return null;
  return <DatePickerModalBody {...props} />;
}

function DatePickerModalBody({
  value,
  minimumDateStr,
  maximumDateStr,
  allowClear = false,
  onConfirm,
  onClose,
}: DatePickerModalProps) {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';

  const validMinStr =
    minimumDateStr && parseValidDateUtc(minimumDateStr) !== null ? minimumDateStr.trim() : undefined;
  const validMaxStr =
    maximumDateStr && parseValidDateUtc(maximumDateStr) !== null ? maximumDateStr.trim() : undefined;

  const [initialDateStr] = useState<string>(() =>
    resolveInitialDateStr(value, validMinStr, validMaxStr)
  );
  const [draftDateStr, setDraftDateStr] = useState<string>(initialDateStr);

  const initParts = initialDateStr.split('-').map(Number);
  const [viewYear, setViewYear] = useState<number>(initParts[0]);
  const [viewMonth, setViewMonth] = useState<number>(initParts[1] - 1);
  const [showYearMonthPicker, setShowYearMonthPicker] = useState(false);

  const todayStr = formatDateStr();
  const todayInRange =
    (!validMinStr || todayStr >= validMinStr) && (!validMaxStr || todayStr <= validMaxStr);
  const cells = buildCalendarCells(viewYear, viewMonth);

  const minYear = validMinStr ? Number(validMinStr.slice(0, 4)) : Math.min(1940, viewYear - 20);
  const maxYear = validMaxStr
    ? Number(validMaxStr.slice(0, 4))
    : Math.max(Number(todayStr.slice(0, 4)) + 15, viewYear + 10);
  const yearsList: number[] = [];
  for (let y = maxYear; y >= minYear; y -= 1) {
    yearsList.push(y);
  }

  const handleShiftMonth = (delta: number) => {
    const shifted = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(shifted.getFullYear());
    setViewMonth(shifted.getMonth());
    triggerPickerTickHaptic();
  };

  return (
    <Modal
      visible
      transparent
      animationType={isWeb ? 'fade' : 'slide'}
      onRequestClose={onClose}>
      <View style={isWeb ? styles.centerOverlay : styles.sheetOverlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            isWeb ? styles.dialogCard : styles.sheetCard,
            {
              backgroundColor: palette.card,
              borderColor: palette.border,
              paddingBottom: isWeb ? 16 : Math.max(18, insets.bottom + 12),
            },
          ]}>
          {!isWeb ? (
            <View style={styles.sheetHandleWrap}>
              <View style={[styles.sheetHandle, { backgroundColor: palette.border }]} />
            </View>
          ) : null}

          <View style={styles.modalHeaderRow}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: palette.text }}>选择日期</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <View
                  style={[
                    styles.selectedBadge,
                    { backgroundColor: palette.primarySurface, borderColor: palette.primarySoft },
                  ]}>
                  <Ionicons name="calendar-outline" size={13} color={palette.primaryDark} />
                  <Text style={{ fontSize: 12, fontWeight: '800', color: palette.primaryDark }}>
                    {formatChineseDateDisplay(draftDateStr)}
                  </Text>
                </View>
                {draftDateStr === todayStr ? (
                  <View style={[styles.todayTag, { backgroundColor: palette.primarySoft }]}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: palette.primaryDark }}>
                      今天
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable
                disabled={!todayInRange}
                onPress={() => {
                  triggerPickerTickHaptic();
                  setDraftDateStr(todayStr);
                  const parts = todayStr.split('-').map(Number);
                  setViewYear(parts[0]);
                  setViewMonth(parts[1] - 1);
                  setShowYearMonthPicker(false);
                }}
                style={[
                  styles.headerPillBtn,
                  {
                    backgroundColor: palette.primarySurface,
                    borderColor: palette.primarySoft,
                    opacity: todayInRange ? 1 : 0.4,
                  },
                ]}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                  回到今天
                </Text>
              </Pressable>
              {allowClear ? (
                <Pressable
                  onPress={() => {
                    onConfirm('');
                    onClose();
                  }}
                  style={[
                    styles.headerPillBtn,
                    { backgroundColor: palette.cardAlt, borderColor: palette.border },
                  ]}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
                    清空
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {/* Month Navigation */}
          <View style={styles.calNavRow}>
            <Pressable
              onPress={() => handleShiftMonth(-1)}
              hitSlop={6}
              accessibilityLabel="上个月"
              style={[styles.navIconBtn, { backgroundColor: palette.cardAlt }]}>
              <Ionicons name="chevron-back" size={18} color={palette.text} />
            </Pressable>

            <Pressable
              onPress={() => setShowYearMonthPicker((prev) => !prev)}
              style={[
                styles.yearMonthToggleBtn,
                {
                  backgroundColor: showYearMonthPicker ? palette.primarySurface : palette.cardAlt,
                  borderColor: showYearMonthPicker ? palette.primary : palette.border,
                },
              ]}>
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: '800',
                  color: showYearMonthPicker ? palette.primaryDark : palette.text,
                }}>
                {viewYear}年 {viewMonth + 1}月
              </Text>
              <Ionicons
                name={showYearMonthPicker ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={palette.primary}
              />
            </Pressable>

            <Pressable
              onPress={() => handleShiftMonth(1)}
              hitSlop={6}
              accessibilityLabel="下个月"
              style={[styles.navIconBtn, { backgroundColor: palette.cardAlt }]}>
              <Ionicons name="chevron-forward" size={18} color={palette.text} />
            </Pressable>
          </View>

          {showYearMonthPicker ? (
            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
                选择年份
              </Text>
              <ScrollView
                style={[
                  styles.yearScrollBox,
                  { borderColor: palette.border, backgroundColor: palette.cardAlt },
                ]}
                contentContainerStyle={styles.yearGrid}
                showsVerticalScrollIndicator>
                {yearsList.map((yr) => {
                  const active = yr === viewYear;
                  return (
                    <Pressable
                      key={yr}
                      onPress={() => setViewYear(yr)}
                      style={[
                        styles.yearCell,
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
                        {yr}年
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
                选择月份
              </Text>
              <View style={styles.monthGrid}>
                {MONTH_LABELS.map((label, mIdx) => {
                  const active = mIdx === viewMonth;
                  return (
                    <Pressable
                      key={label}
                      onPress={() => {
                        setViewMonth(mIdx);
                        setShowYearMonthPicker(false);
                      }}
                      style={[
                        styles.monthCell,
                        {
                          backgroundColor: active ? palette.primary : palette.cardAlt,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '700',
                          color: active ? '#FFFFFF' : palette.text,
                        }}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              <View style={styles.weekRow}>
                {WEEKDAY_HEADERS.map((w, idx) => (
                  <View key={w} style={styles.weekCell}>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: idx === 0 || idx === 6 ? palette.primaryDark : palette.textMuted,
                      }}>
                      {w}
                    </Text>
                  </View>
                ))}
              </View>

              <View style={styles.daysGrid}>
                {cells.map((day, idx) => {
                  if (day === null) {
                    return <View key={`empty_${idx}`} style={styles.dayCellWrap} />;
                  }
                  const cellDateStr = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`;
                  const disabled =
                    (validMinStr !== undefined && cellDateStr < validMinStr) ||
                    (validMaxStr !== undefined && cellDateStr > validMaxStr);
                  const isSelected = cellDateStr === draftDateStr;
                  const isToday = cellDateStr === todayStr;

                  return (
                    <View key={cellDateStr} style={styles.dayCellWrap}>
                      <Pressable
                        disabled={disabled}
                        onPress={() => {
                          if (cellDateStr !== draftDateStr) {
                            triggerPickerTickHaptic();
                          }
                          setDraftDateStr(cellDateStr);
                        }}
                        style={[
                          styles.dayBtn,
                          isSelected && { backgroundColor: palette.primary },
                          !isSelected &&
                            isToday && {
                              borderWidth: 1.5,
                              borderColor: palette.primary,
                              backgroundColor: palette.primarySurface,
                            },
                          disabled && { opacity: 0.25 },
                        ]}>
                        <Text
                          style={{
                            fontSize: 14,
                            fontWeight: isSelected || isToday ? '800' : '500',
                            color: isSelected
                              ? '#FFFFFF'
                              : isToday
                                ? palette.primaryDark
                                : palette.text,
                          }}>
                          {day}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* Balanced Action Buttons */}
          <View style={[styles.actionBar, { borderTopColor: palette.border }]}>
            <Pressable
              onPress={onClose}
              style={[
                styles.actionCancelBtn,
                { backgroundColor: palette.cardAlt, borderColor: palette.border },
              ]}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textSecondary }}>
                取消
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                onConfirm(draftDateStr);
                onClose();
              }}
              style={[styles.actionConfirmBtn, { backgroundColor: palette.primary }]}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>确定</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

interface WheelColumnProps {
  items: number[];
  selectedValue: number;
  maxAllowedValue?: number | null;
  onSelectValue: (val: number) => void;
  scrollRef: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
}

function WheelColumn({
  items,
  selectedValue,
  maxAllowedValue = null,
  onSelectValue,
  scrollRef,
}: WheelColumnProps) {
  const palette = useAppPalette();
  const isMomentumRef = useRef(false);
  const didInitLayoutRef = useRef(false);
  const suppressWebScrollUntilRef = useRef(0);
  const suppressTickUntilRef = useRef(0);
  const lastTickIdxRef = useRef(Math.max(0, items.indexOf(selectedValue)));
  const lastTickAtRef = useRef(0);
  const dragTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const webScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    lastTickIdxRef.current = Math.max(0, items.indexOf(selectedValue));
  }, [items, selectedValue]);

  useEffect(() => {
    return () => {
      if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
      if (webScrollTimerRef.current) clearTimeout(webScrollTimerRef.current);
    };
  }, []);

  const maxIdx =
    maxAllowedValue !== null && maxAllowedValue !== undefined
      ? Math.max(0, Math.min(items.length - 1, maxAllowedValue))
      : items.length - 1;

  const commitOffset = (offsetY: number) => {
    const rawIdx = Math.round(offsetY / WHEEL_ITEM_HEIGHT);
    const clampedIdx = Math.max(0, Math.min(maxIdx, rawIdx));
    const val = items[clampedIdx];
    if (val !== undefined) {
      onSelectValue(val);
    }
    if (rawIdx !== clampedIdx || Math.abs(offsetY - clampedIdx * WHEEL_ITEM_HEIGHT) > 2) {
      suppressTickUntilRef.current = Date.now() + 260;
      scrollRef.current?.scrollTo({ y: clampedIdx * WHEEL_ITEM_HEIGHT, animated: true });
    }
  };

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const now = Date.now();

    if (now >= suppressTickUntilRef.current) {
      const liveIdx = Math.max(0, Math.min(maxIdx, Math.round(y / WHEEL_ITEM_HEIGHT)));
      if (liveIdx !== lastTickIdxRef.current) {
        lastTickIdxRef.current = liveIdx;
        if (now - lastTickAtRef.current >= 25) {
          lastTickAtRef.current = now;
          triggerPickerTickHaptic();
        }
      }
    }

    if (Platform.OS !== 'web') return;
    if (now < suppressWebScrollUntilRef.current) return;
    if (webScrollTimerRef.current) clearTimeout(webScrollTimerRef.current);
    webScrollTimerRef.current = setTimeout(() => {
      commitOffset(y);
    }, 120);
  };

  return (
    <ScrollView
      ref={scrollRef}
      showsVerticalScrollIndicator={false}
      nestedScrollEnabled
      snapToInterval={WHEEL_ITEM_HEIGHT}
      decelerationRate="fast"
      scrollEventThrottle={16}
      contentContainerStyle={{ paddingVertical: WHEEL_PADDING_V }}
      onLayout={() => {
        if (didInitLayoutRef.current) return;
        didInitLayoutRef.current = true;
        const idx = Math.max(0, items.indexOf(selectedValue));
        lastTickIdxRef.current = idx;
        suppressTickUntilRef.current = Date.now() + 250;
        suppressWebScrollUntilRef.current = Date.now() + 250;
        requestAnimationFrame(() => {
          scrollRef.current?.scrollTo({ y: idx * WHEEL_ITEM_HEIGHT, animated: false });
        });
      }}
      onScroll={handleScroll}
      onMomentumScrollBegin={() => {
        isMomentumRef.current = true;
        if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
      }}
      onMomentumScrollEnd={(e) => {
        isMomentumRef.current = false;
        commitOffset(e.nativeEvent.contentOffset.y);
      }}
      onScrollEndDrag={(e) => {
        const y = e.nativeEvent.contentOffset.y;
        if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
        dragTimerRef.current = setTimeout(() => {
          if (!isMomentumRef.current) {
            commitOffset(y);
          }
        }, 70);
      }}
      style={styles.wheelScroll}>
      {items.map((itemVal, idx) => {
        const selected = itemVal === selectedValue;
        const disabled = maxAllowedValue !== null && maxAllowedValue !== undefined && itemVal > maxAllowedValue;
        return (
          <Pressable
            key={itemVal}
            disabled={disabled}
            onPress={() => {
              if (itemVal !== selectedValue) {
                triggerPickerTickHaptic();
              }
              lastTickIdxRef.current = idx;
              suppressTickUntilRef.current = Date.now() + 450;
              suppressWebScrollUntilRef.current = Date.now() + 450;
              onSelectValue(itemVal);
              scrollRef.current?.scrollTo({ y: idx * WHEEL_ITEM_HEIGHT, animated: true });
            }}
            style={[styles.wheelItem, disabled && { opacity: 0.25 }]}>
            <Text
              style={{
                fontSize: selected ? 22 : 16,
                fontWeight: selected ? '800' : '500',
                color: selected ? palette.primaryDark : palette.textMuted,
              }}>
              {pad2(itemVal)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export interface TimePickerModalProps {
  visible: boolean;
  value: string;
  maximumTimeStr?: string;
  onConfirm: (timeStr: string) => void;
  onClose: () => void;
}

export function TimePickerModal(props: TimePickerModalProps) {
  if (!props.visible) return null;
  return <TimePickerModalBody {...props} />;
}

function TimePickerModalBody({
  value,
  maximumTimeStr,
  onConfirm,
  onClose,
}: TimePickerModalProps) {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';

  const maxHM = useMemo(() => parseHourMinuteStr(maximumTimeStr), [maximumTimeStr]);

  const [init] = useState(() => {
    const raw = resolveInitialHourMinute(value);
    return clampHourMinuteToMax(raw.hour, raw.minute, parseHourMinuteStr(maximumTimeStr));
  });
  const [draftHour, setDraftHour] = useState<number>(init.hour);
  const [draftMinute, setDraftMinute] = useState<number>(init.minute);

  const hourScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const minuteScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const applyHourMinute = (hh: number, mm: number) => {
    const clamped = clampHourMinuteToMax(hh, mm, maxHM);
    triggerPickerTickHaptic();
    setDraftHour(clamped.hour);
    setDraftMinute(clamped.minute);
    hourScrollRef.current?.scrollTo({
      y: clamped.hour * WHEEL_ITEM_HEIGHT,
      animated: false,
    });
    minuteScrollRef.current?.scrollTo({
      y: clamped.minute * WHEEL_ITEM_HEIGHT,
      animated: false,
    });
  };

  const handleSelectHour = (nextHour: number) => {
    const clamped = clampHourMinuteToMax(nextHour, draftMinute, maxHM);
    setDraftHour(clamped.hour);
    if (clamped.minute !== draftMinute) {
      setDraftMinute(clamped.minute);
      minuteScrollRef.current?.scrollTo({
        y: clamped.minute * WHEEL_ITEM_HEIGHT,
        animated: Platform.OS !== 'web',
      });
    }
  };

  const maxMinuteForDraftHour =
    maxHM !== null && draftHour === maxHM.hour ? maxHM.minute : null;

  return (
    <Modal
      visible
      transparent
      animationType={isWeb ? 'fade' : 'slide'}
      onRequestClose={onClose}>
      <View style={isWeb ? styles.centerOverlay : styles.sheetOverlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            isWeb ? styles.dialogCard : styles.sheetCard,
            {
              backgroundColor: palette.card,
              borderColor: palette.border,
              paddingBottom: isWeb ? 16 : Math.max(18, insets.bottom + 12),
            },
          ]}>
          {!isWeb ? (
            <View style={styles.sheetHandleWrap}>
              <View style={[styles.sheetHandle, { backgroundColor: palette.border }]} />
            </View>
          ) : null}

          <View style={styles.modalHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: palette.text }}>选择时间</Text>
              <View
                style={[
                  styles.selectedBadge,
                  { backgroundColor: palette.primarySurface, borderColor: palette.primarySoft },
                ]}>
                <Ionicons name="time-outline" size={13} color={palette.primaryDark} />
                <Text style={{ fontSize: 13, fontWeight: '800', color: palette.primaryDark }}>
                  {pad2(draftHour)}:{pad2(draftMinute)}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={() => {
                const now = new Date();
                applyHourMinute(now.getHours(), now.getMinutes());
              }}
              style={[
                styles.headerPillBtn,
                { backgroundColor: palette.primarySurface, borderColor: palette.primarySoft },
              ]}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                回到此刻
              </Text>
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickTimeStrip}>
            {TIME_QUICK_PRESETS.map((preset) => {
              const [hh, mm] = preset.split(':').map(Number);
              const disabled =
                maxHM !== null && (hh > maxHM.hour || (hh === maxHM.hour && mm > maxHM.minute));
              const active = `${pad2(draftHour)}:${pad2(draftMinute)}` === preset;
              return (
                <Pressable
                  key={preset}
                  disabled={disabled}
                  onPress={() => applyHourMinute(hh, mm)}
                  style={[
                    styles.quickTimeChip,
                    {
                      backgroundColor: active ? palette.primary : palette.cardAlt,
                      borderColor: active ? palette.primary : palette.border,
                      opacity: disabled ? 0.32 : 1,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: active ? '#FFFFFF' : palette.textSecondary,
                    }}>
                    {preset}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Column Labels */}
          <View style={styles.wheelLabelsRow}>
            <Text style={[styles.wheelColLabel, { color: palette.textMuted }]}>小时</Text>
            <View style={{ width: 20 }} />
            <Text style={[styles.wheelColLabel, { color: palette.textMuted }]}>分钟</Text>
          </View>

          {/* Dual Wheel Picker with Center Highlight Band */}
          <View style={styles.wheelBox}>
            <View
              pointerEvents="none"
              style={[
                styles.wheelHighlightBand,
                {
                  backgroundColor: palette.primarySurface,
                  borderColor: palette.primarySoft,
                },
              ]}
            />

            <View style={styles.wheelColumnsRow}>
              <WheelColumn
                items={HOURS_LIST}
                selectedValue={draftHour}
                maxAllowedValue={maxHM ? maxHM.hour : null}
                onSelectValue={handleSelectHour}
                scrollRef={hourScrollRef}
              />

              <View pointerEvents="none" style={styles.wheelColonWrap}>
                <Text style={{ fontSize: 22, fontWeight: '900', color: palette.primaryDark }}>
                  :
                </Text>
              </View>

              <WheelColumn
                items={MINUTES_LIST}
                selectedValue={draftMinute}
                maxAllowedValue={maxMinuteForDraftHour}
                onSelectValue={setDraftMinute}
                scrollRef={minuteScrollRef}
              />
            </View>
          </View>

          {/* Balanced Action Buttons */}
          <View style={[styles.actionBar, { borderTopColor: palette.border }]}>
            <Pressable
              onPress={onClose}
              style={[
                styles.actionCancelBtn,
                { backgroundColor: palette.cardAlt, borderColor: palette.border },
              ]}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textSecondary }}>
                取消
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                onConfirm(`${pad2(draftHour)}:${pad2(draftMinute)}`);
                onClose();
              }}
              style={[styles.actionConfirmBtn, { backgroundColor: palette.primary }]}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>确定</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export interface DatePickerFieldProps {
  value: string;
  onChange: (dateStr: string) => void;
  placeholder?: string;
  minimumDateStr?: string;
  maximumDateStr?: string;
  allowClear?: boolean;
  hasError?: boolean;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function DatePickerField({
  value,
  onChange,
  placeholder = '选择日期',
  minimumDateStr,
  maximumDateStr,
  allowClear = false,
  hasError = false,
  disabled = false,
  compact = false,
  style,
  accessibilityLabel,
}: DatePickerFieldProps) {
  const palette = useAppPalette();
  const [open, setOpen] = useState(false);

  const trimmed = value.trim();
  const hasValue = trimmed.length > 0;
  const showClear = allowClear && hasValue && !disabled;

  return (
    <View
      style={[
        styles.fieldBox,
        {
          backgroundColor: palette.card,
          borderColor: hasError ? palette.high : open ? palette.primary : palette.border,
          borderWidth: hasError || open ? 1.5 : 1,
          opacity: disabled ? 0.55 : 1,
        },
        style,
      ]}>
      <Pressable
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? placeholder}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={styles.fieldTrigger}>
        <Ionicons
          name="calendar-outline"
          size={compact ? 14 : 16}
          color={hasError ? palette.high : hasValue ? palette.primary : palette.textMuted}
        />
        <Text
          numberOfLines={1}
          style={[
            styles.fieldValueText,
            {
              fontSize: compact ? 13 : 14,
              color: hasValue ? palette.text : palette.textMuted,
              fontWeight: hasValue ? '600' : '400',
            },
          ]}>
          {hasValue ? trimmed : placeholder}
        </Text>
      </Pressable>

      {showClear ? (
        <Pressable
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="清除日期"
          onPress={() => onChange('')}
          style={styles.clearIconBtn}>
          <Ionicons name="close-circle" size={16} color={palette.textMuted} />
        </Pressable>
      ) : null}

      <DatePickerModal
        visible={open}
        value={trimmed}
        minimumDateStr={minimumDateStr}
        maximumDateStr={maximumDateStr}
        allowClear={allowClear}
        onConfirm={onChange}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}

export interface TimePickerFieldProps {
  value: string;
  onChange: (timeStr: string) => void;
  maximumTimeStr?: string;
  placeholder?: string;
  hasError?: boolean;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function TimePickerField({
  value,
  onChange,
  maximumTimeStr,
  placeholder = '选择时间',
  hasError = false,
  disabled = false,
  compact = false,
  style,
  accessibilityLabel,
}: TimePickerFieldProps) {
  const palette = useAppPalette();
  const [open, setOpen] = useState(false);

  const trimmed = value.trim();
  const hasValue = trimmed.length > 0;

  return (
    <View
      style={[
        styles.fieldBox,
        {
          backgroundColor: palette.card,
          borderColor: hasError ? palette.high : open ? palette.primary : palette.border,
          borderWidth: hasError || open ? 1.5 : 1,
          opacity: disabled ? 0.55 : 1,
        },
        style,
      ]}>
      <Pressable
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? placeholder}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={styles.fieldTrigger}>
        <Ionicons
          name="time-outline"
          size={compact ? 14 : 16}
          color={hasError ? palette.high : hasValue ? palette.primary : palette.textMuted}
        />
        <Text
          numberOfLines={1}
          style={[
            styles.fieldValueText,
            {
              fontSize: compact ? 13 : 14,
              color: hasValue ? palette.text : palette.textMuted,
              fontWeight: hasValue ? '700' : '400',
            },
          ]}>
          {hasValue ? trimmed : placeholder}
        </Text>
      </Pressable>

      <TimePickerModal
        visible={open}
        value={trimmed}
        maximumTimeStr={maximumTimeStr}
        onConfirm={onChange}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fieldBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    minHeight: 42,
    paddingHorizontal: 10,
    gap: 6,
  },
  fieldTrigger: {
    flex: 1,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fieldValueText: {
    flex: 1,
  },
  clearIconBtn: {
    paddingLeft: 2,
    paddingVertical: 4,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 8,
    gap: 12,
  },
  sheetHandleWrap: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  centerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 390,
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  selectedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  todayTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  headerPillBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  calNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  navIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearMonthToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  yearScrollBox: {
    maxHeight: 140,
    borderRadius: 14,
    borderWidth: 1,
    padding: 8,
  },
  yearGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  yearCell: {
    width: '23%',
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  monthCell: {
    width: '23%',
    paddingVertical: 9,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekCell: {
    width: '14.2857%',
    alignItems: 'center',
    paddingVertical: 4,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCellWrap: {
    width: '14.2857%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickTimeStrip: {
    gap: 6,
    paddingVertical: 2,
  },
  quickTimeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  wheelLabelsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  wheelColLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  wheelBox: {
    height: WHEEL_HEIGHT,
    justifyContent: 'center',
    position: 'relative',
  },
  wheelHighlightBand: {
    position: 'absolute',
    left: 12,
    right: 12,
    top: WHEEL_PADDING_V,
    height: WHEEL_ITEM_HEIGHT,
    borderRadius: 14,
    borderWidth: 1,
  },
  wheelColumnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: WHEEL_HEIGHT,
    paddingHorizontal: 16,
  },
  wheelScroll: {
    flex: 1,
    height: WHEEL_HEIGHT,
  },
  wheelItem: {
    height: WHEEL_ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelColonWrap: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  actionCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  actionConfirmBtn: {
    flex: 1.5,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
});
