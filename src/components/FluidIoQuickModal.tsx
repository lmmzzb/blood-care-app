import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';
import { DatePickerField, TimePickerField } from '@/components/DateTimePickerField';
import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';
import { IO_CATEGORY_META_LIST, IO_CATEGORY_META_MAP } from '@/constants/ioCategories';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_IO_RETENTION_DAYS,
  IO_CATEGORY_DIRECTION,
  STOOL_CONSISTENCY_LABELS,
  URINE_APPEARANCE_LABELS,
  addDaysToDateStr,
  deleteFluidIoLog,
  formatDateStr,
  formatIoAmount,
  formatTimeStr,
  getIoRetentionCutoffDate,
  isValidTimeStr,
  parseValidDateUtc,
  resolveIoUnit,
  saveFluidIoLog,
  shiftDateTimeMinutes,
} from '@/db/database';
import type {
  FluidIoLog,
  IoCategory,
  IoRetentionDays,
  IoUnit,
  StoolConsistency,
  UrineAppearance,
} from '@/types/domain';

const URINE_OPTIONS: UrineAppearance[] = ['clear', 'pale_yellow', 'dark_yellow', 'reddish'];
const STOOL_OPTIONS: StoolConsistency[] = ['formed', 'soft', 'mushy', 'watery', 'bloody'];

function sanitizeDecimal(text: string): string {
  const cleaned = text.replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) return cleaned;
  return cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
}

interface FluidIoQuickModalProps {
  visible: boolean;
  profileId: string;
  initialCategory?: IoCategory;
  initialDateStr?: string;
  retentionDays?: IoRetentionDays;
  editingItem?: FluidIoLog | null;
  onClose: () => void;
  onSaved: (saved: FluidIoLog, wasEdit: boolean) => void;
  onDeleted?: (deletedId: string) => void;
}

export function FluidIoQuickModal({
  visible,
  profileId,
  initialCategory = 'liquid_drink',
  initialDateStr,
  retentionDays = DEFAULT_IO_RETENTION_DAYS,
  editingItem = null,
  onClose,
  onSaved,
  onDeleted,
}: FluidIoQuickModalProps) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardModalContainer onBackdropPress={onClose}>
        {visible ? (
          <FluidIoQuickModalBody
            profileId={profileId}
            initialCategory={initialCategory}
            initialDateStr={initialDateStr}
            retentionDays={retentionDays}
            editingItem={editingItem}
            onClose={onClose}
            onSaved={onSaved}
            onDeleted={onDeleted}
          />
        ) : null}
      </KeyboardModalContainer>
    </Modal>
  );
}

function FluidIoQuickModalBody({
  profileId,
  initialCategory = 'liquid_drink',
  initialDateStr,
  retentionDays = DEFAULT_IO_RETENTION_DAYS,
  editingItem = null,
  onClose,
  onSaved,
  onDeleted,
}: Omit<FluidIoQuickModalProps, 'visible'>) {
  const palette = useAppPalette();
  const todayStr = formatDateStr();
  const yesterdayStr = addDaysToDateStr(todayStr, -1) ?? todayStr;

  const initCategory: IoCategory = editingItem?.category ?? initialCategory;
  const [category, setCategory] = useState<IoCategory>(initCategory);
  const [unit, setUnit] = useState<IoUnit>(() =>
    editingItem
      ? resolveIoUnit(editingItem.category, editingItem.unit)
      : IO_CATEGORY_META_MAP[initCategory].defaultUnit
  );
  const [amountStr, setAmountStr] = useState(() =>
    editingItem ? formatIoAmount(editingItem.amount) : ''
  );
  const [itemLabel, setItemLabel] = useState(() => editingItem?.itemLabel ?? '');
  const [urineAppearance, setUrineAppearance] = useState<UrineAppearance>(
    editingItem?.urineAppearance ?? 'pale_yellow'
  );
  const [stoolConsistency, setStoolConsistency] = useState<StoolConsistency>(
    editingItem?.stoolConsistency ?? 'soft'
  );
  const [recordedDate, setRecordedDate] = useState(
    () => editingItem?.recordedDate ?? (initialDateStr || todayStr)
  );
  const [recordedTime, setRecordedTime] = useState(
    () => editingItem?.recordedTime ?? formatTimeStr()
  );
  const [note, setNote] = useState(() => editingItem?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ amount?: string; date?: string; time?: string }>({});

  const meta = IO_CATEGORY_META_MAP[category];
  const primaryCategories = IO_CATEGORY_META_LIST.filter((c) => !c.isSecondary && !c.hiddenInPicker);
  const secondaryCategories = IO_CATEGORY_META_LIST.filter((c) => c.isSecondary && !c.hiddenInPicker);

  const handleSelectCategory = (nextCat: IoCategory) => {
    setCategory(nextCat);
    setUnit(resolveIoUnit(nextCat, IO_CATEGORY_META_MAP[nextCat].defaultUnit));
    setErrors((p) => ({ ...p, amount: undefined }));
  };

  const handleNudgeAmount = (delta: number) => {
    const current = Number.parseFloat(amountStr) || 0;
    const next = Math.max(0, Math.round((current + delta) * 10) / 10);
    setAmountStr(next > 0 ? formatIoAmount(next) : '');
    setErrors((p) => ({ ...p, amount: undefined }));
  };

  const handleResetToNow = () => {
    setRecordedDate(formatDateStr());
    setRecordedTime(formatTimeStr());
    setErrors((p) => ({ ...p, date: undefined, time: undefined }));
  };

  const handleShiftSelectedTime = (deltaMinutes: number) => {
    const nowDate = formatDateStr();
    const nowTime = formatTimeStr();
    const cutoffDate = getIoRetentionCutoffDate(retentionDays, nowDate);
    const shifted = shiftDateTimeMinutes(recordedDate, recordedTime, deltaMinutes);

    let nextDate = shifted.nextDate;
    let nextTime = shifted.nextTime;
    if (nextDate > nowDate || (nextDate === nowDate && nextTime > nowTime)) {
      nextDate = nowDate;
      nextTime = nowTime;
    } else if (nextDate < cutoffDate) {
      nextDate = cutoffDate;
      nextTime = '00:00';
    }

    setRecordedDate(nextDate);
    setRecordedTime(nextTime);
    setErrors((p) => ({ ...p, date: undefined, time: undefined }));
  };

  const handleSave = async () => {
    if (saving) return;
    const nowDate = formatDateStr();
    const nowTime = formatTimeStr();
    const nextErrors: { amount?: string; date?: string; time?: string } = {};
    const parsedAmount = Number.parseFloat(amountStr.trim());
    if (!amountStr.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = `请填写大于 0 的${meta.shortLabel}数值（${unit}）`;
    } else if (parsedAmount > 10000) {
      nextErrors.amount = '单笔数值过大（上限 10000），请核对后再保存';
    }
    if (parseValidDateUtc(recordedDate) === null) {
      nextErrors.date = '请选择有效的日期';
    } else {
      const cutoffDate = getIoRetentionCutoffDate(retentionDays, nowDate);
      if (recordedDate.trim() > nowDate) {
        nextErrors.date = '不能记录未来的出入量日期';
      } else if (recordedDate.trim() < cutoffDate) {
        nextErrors.date = `当前仅保留近 ${retentionDays} 天记录（最早 ${cutoffDate}）`;
      }
    }
    if (!isValidTimeStr(recordedTime)) {
      nextErrors.time = '请选择有效的时间';
    } else if (recordedDate.trim() === nowDate && recordedTime.trim() > nowTime) {
      nextErrors.time = '不能记录未来的出入量时间（不可晚于当前时刻）';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSaving(true);
    try {
      const saved = await saveFluidIoLog({
        id: editingItem?.id,
        createdAt: editingItem?.createdAt,
        profileId,
        direction: IO_CATEGORY_DIRECTION[category],
        category,
        amount: parsedAmount,
        unit: resolveIoUnit(category, unit),
        itemLabel: itemLabel.trim(),
        urineAppearance: category === 'urine' ? urineAppearance : undefined,
        stoolConsistency: category === 'stool' ? stoolConsistency : undefined,
        recordedDate: recordedDate.trim(),
        recordedTime: recordedTime.trim(),
        note: note.trim(),
      });
      onSaved(saved, Boolean(editingItem));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!editingItem) return;
    const id = editingItem.id;
    const run = async () => {
      await deleteFluidIoLog(id);
      onDeleted?.(id);
    };
    if (Platform.OS === 'web') {
      void run();
      return;
    }
    Alert.alert(
      '删除记录',
      `确定删除 ${editingItem.recordedTime} 这笔「${meta.shortLabel} ${formatIoAmount(editingItem.amount)} ${editingItem.unit}」记录吗？`,
      [
        { text: '取消', style: 'cancel' },
        { text: '删除', style: 'destructive', onPress: () => void run() },
      ]
    );
  };

  return (
        <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
          <View style={styles.modalHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <View style={[styles.headerBadge, { backgroundColor: meta.softBg }]}>
                <Ionicons name={meta.icon} size={18} color={meta.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: palette.text }]}>
                  {editingItem ? '编辑出入量记录' : '快记一笔出入量'}
                </Text>
                <Text style={{ fontSize: 11, color: palette.textSecondary }} numberOfLines={1}>
                  {meta.scopeHint}
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="关闭出入量弹窗">
              <Ionicons name="close" size={24} color={palette.textSecondary} />
            </Pressable>
          </View>

          <FormErrorSummary
            errors={Object.values(errors).filter((v): v is string => Boolean(v))}
          />

          <ScrollView
            contentContainerStyle={styles.modalBody}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}>
            {/* Primary 3 Categories */}
            <View style={styles.catRow}>
              {primaryCategories.map((item) => {
                const active = category === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => handleSelectCategory(item.key)}
                    style={[
                      styles.catPrimaryChip,
                      {
                        backgroundColor: active ? item.softBg : palette.cardAlt,
                        borderColor: active ? item.color : palette.border,
                      },
                    ]}>
                    <Ionicons
                      name={item.icon}
                      size={16}
                      color={active ? item.color : palette.textSecondary}
                    />
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 13,
                        fontWeight: '800',
                        color: active ? item.color : palette.text,
                      }}>
                      {item.compactLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Secondary Optional Categories */}
            <View style={styles.secondaryCatRow}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textMuted }}>
                选记：
              </Text>
              {secondaryCategories.map((item) => {
                const active = category === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => handleSelectCategory(item.key)}
                    style={[
                      styles.catSecondaryChip,
                      {
                        backgroundColor: active ? item.softBg : palette.cardAlt,
                        borderColor: active ? item.color : palette.border,
                      },
                    ]}>
                    <Ionicons
                      name={item.icon}
                      size={13}
                      color={active ? item.color : palette.textSecondary}
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: active ? item.color : palette.textSecondary,
                      }}>
                      {item.shortLabel} ({item.defaultUnit})
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Amount Input & Unit Switcher (for stool) */}
            <View style={styles.amountHeaderRow}>
              <FormLabel label={`计量数值 (${unit})`} required />
              {category === 'stool' ? (
                <View style={styles.unitToggleWrap}>
                  {(['g', 'ml'] as const).map((u) => {
                    const active = unit === u;
                    return (
                      <Pressable
                        key={u}
                        onPress={() => setUnit(u)}
                        style={[
                          styles.unitToggleBtn,
                          {
                            backgroundColor: active ? meta.color : palette.cardAlt,
                            borderColor: active ? meta.color : palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: active ? '#FFFFFF' : palette.textSecondary,
                          }}>
                          {u === 'g' ? '克 (g·称重)' : '毫升 (ml·水样便)'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>

            <View style={styles.amountInputRow}>
              <View
                style={[
                  styles.amountBox,
                  {
                    backgroundColor: palette.cardAlt,
                    borderColor: errors.amount ? palette.high : meta.color,
                  },
                ]}>
                <TextInput
                  value={amountStr}
                  onChangeText={(t) => {
                    setAmountStr(sanitizeDecimal(t));
                    setErrors((p) => ({ ...p, amount: undefined }));
                  }}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={palette.textMuted}
                  style={[styles.amountInput, { color: palette.text }]}
                />
                <Text style={[styles.unitBadge, { color: meta.color }]}>{unit}</Text>
              </View>

              <View style={styles.nudgeCol}>
                <Pressable
                  onPress={() => handleNudgeAmount(50)}
                  style={[styles.nudgeBtn, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: palette.text }}>+50</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleNudgeAmount(-50)}
                  style={[styles.nudgeBtn, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: palette.textSecondary }}>
                    -50
                  </Text>
                </Pressable>
              </View>
            </View>
            <FieldErrorText error={errors.amount} />

            {/* One-tap Amount Presets */}
            <View style={styles.presetGrid}>
              {meta.presets.map((val) => {
                const isSelected = Number.parseFloat(amountStr) === val;
                return (
                  <Pressable
                    key={val}
                    onPress={() => {
                      setAmountStr(String(val));
                      setErrors((p) => ({ ...p, amount: undefined }));
                    }}
                    style={[
                      styles.amountPresetChip,
                      {
                        backgroundColor: isSelected ? meta.color : palette.cardAlt,
                        borderColor: isSelected ? meta.color : palette.border,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: '800',
                        color: isSelected ? '#FFFFFF' : palette.text,
                      }}>
                      {val} {unit}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Urine Appearance or Stool Consistency */}
            {category === 'urine' ? (
              <View style={{ gap: 6 }}>
                <FormLabel label="尿液颜色观察（可选）" />
                <View style={styles.chipWrap}>
                  {URINE_OPTIONS.map((uKey) => {
                    const active = urineAppearance === uKey;
                    const isRed = uKey === 'reddish';
                    return (
                      <Pressable
                        key={uKey}
                        onPress={() => setUrineAppearance(uKey)}
                        style={[
                          styles.tagChip,
                          {
                            backgroundColor: active
                              ? isRed
                                ? palette.highSoft
                                : meta.softBg
                              : palette.cardAlt,
                            borderColor: active
                              ? isRed
                                ? palette.high
                                : meta.color
                              : palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: active
                              ? isRed
                                ? palette.high
                                : meta.color
                              : palette.textSecondary,
                          }}>
                          {URINE_APPEARANCE_LABELS[uKey]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {category === 'stool' ? (
              <View style={{ gap: 6 }}>
                <FormLabel label="大便性状（可选）" />
                <View style={styles.chipWrap}>
                  {STOOL_OPTIONS.map((sKey) => {
                    const active = stoolConsistency === sKey;
                    const isAlert = sKey === 'watery' || sKey === 'bloody';
                    return (
                      <Pressable
                        key={sKey}
                        onPress={() => setStoolConsistency(sKey)}
                        style={[
                          styles.tagChip,
                          {
                            backgroundColor: active
                              ? isAlert
                                ? palette.highSoft
                                : meta.softBg
                              : palette.cardAlt,
                            borderColor: active
                              ? isAlert
                                ? palette.high
                                : meta.color
                              : palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: active
                              ? isAlert
                                ? palette.high
                                : meta.color
                              : palette.textSecondary,
                          }}>
                          {STOOL_CONSISTENCY_LABELS[sKey]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Quick Item Label */}
            <View style={{ gap: 6 }}>
              <FormLabel label="内容标签（点选或手填，可选）" />
              <View style={styles.chipWrap}>
                {meta.suggestions.map((sug) => {
                  const active = itemLabel === sug;
                  return (
                    <Pressable
                      key={sug}
                      onPress={() => setItemLabel(active ? '' : sug)}
                      style={[
                        styles.tagChip,
                        {
                          backgroundColor: active ? meta.softBg : palette.cardAlt,
                          borderColor: active ? meta.color : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: active ? meta.color : palette.textSecondary,
                        }}>
                        {sug}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                value={itemLabel}
                onChangeText={setItemLabel}
                placeholder={`如：${meta.suggestions[0] ?? '补充名称'}`}
                placeholderTextColor={palette.textMuted}
                style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              />
            </View>

            {/* Date & Time */}
            <View style={styles.dateTimeSection}>
              <View style={styles.quickTimeHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>
                    发生日期与时间
                  </Text>
                  <Text style={{ fontSize: 10.5, color: palette.textMuted }}>
                    加减按钮基于下方当前所选时间微调
                  </Text>
                </View>
                <Pressable
                  onPress={handleResetToNow}
                  style={[
                    styles.resetNowBtn,
                    { backgroundColor: palette.primarySurface, borderColor: palette.primary },
                  ]}>
                  <Ionicons name="time-outline" size={13} color={palette.primaryDark} />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: palette.primaryDark }}>
                    回到此刻
                  </Text>
                </Pressable>
              </View>

              {/* Row 1: Date picker + Today / Yesterday */}
              <View style={styles.dateTimeControlRow}>
                <DatePickerField
                  value={recordedDate}
                  onChange={(picked) => {
                    const nowDate = formatDateStr();
                    const nowTime = formatTimeStr();
                    setRecordedDate(picked);
                    if (picked === nowDate && recordedTime.trim() > nowTime) {
                      setRecordedTime(nowTime);
                    }
                    setErrors((p) => ({ ...p, date: undefined, time: undefined }));
                  }}
                  minimumDateStr={getIoRetentionCutoffDate(retentionDays, todayStr)}
                  maximumDateStr={todayStr}
                  placeholder="选择日期"
                  hasError={Boolean(errors.date)}
                  compact
                  style={{ flex: 1, minHeight: 38, height: 38 }}
                  accessibilityLabel="选择记录日期"
                />
                {(
                  [
                    { label: '今天', val: todayStr },
                    { label: '昨天', val: yesterdayStr },
                  ] as const
                ).map((dOpt) => {
                  const active = recordedDate.trim() === dOpt.val;
                  return (
                    <Pressable
                      key={dOpt.label}
                      onPress={() => {
                        const nowTime = formatTimeStr();
                        setRecordedDate(dOpt.val);
                        if (dOpt.val === todayStr && recordedTime.trim() > nowTime) {
                          setRecordedTime(nowTime);
                        }
                        setErrors((p) => ({ ...p, date: undefined, time: undefined }));
                      }}
                      style={[
                        styles.dateQuickBtn,
                        {
                          backgroundColor: active ? palette.primary : palette.cardAlt,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '800',
                          color: active ? '#FFFFFF' : palette.textSecondary,
                        }}>
                        {dOpt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Row 2: Time picker + relative steppers */}
              <View style={styles.dateTimeControlRow}>
                <TimePickerField
                  value={recordedTime}
                  maximumTimeStr={recordedDate.trim() === todayStr ? formatTimeStr() : undefined}
                  onChange={(picked) => {
                    const nowDate = formatDateStr();
                    const nowTime = formatTimeStr();
                    setRecordedTime(picked);
                    if (recordedDate.trim() === nowDate && picked > nowTime) {
                      setErrors((p) => ({
                        ...p,
                        time: '不能记录未来的出入量时间（不可晚于当前时刻）',
                      }));
                    } else {
                      setErrors((p) => ({ ...p, time: undefined }));
                    }
                  }}
                  compact
                  placeholder="时间"
                  hasError={Boolean(errors.time)}
                  style={{ width: 92, minHeight: 38, height: 38 }}
                  accessibilityLabel="选择记录时间"
                />
                <View style={styles.timeStepperGroup}>
                  {(
                    [
                      { label: '-1小时', delta: -60 },
                      { label: '-15分', delta: -15 },
                      { label: '+15分', delta: 15 },
                    ] as const
                  ).map((opt) => {
                    const atCurrentLimit =
                      opt.delta > 0 &&
                      recordedDate.trim() >= todayStr &&
                      recordedTime.trim() >= formatTimeStr();
                    return (
                      <Pressable
                        key={opt.label}
                        disabled={atCurrentLimit}
                        onPress={() => handleShiftSelectedTime(opt.delta)}
                        style={[
                          styles.timeStepperBtn,
                          {
                            backgroundColor: palette.cardAlt,
                            borderColor: palette.border,
                            opacity: atCurrentLimit ? 0.4 : 1,
                          },
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <FieldErrorText error={errors.date || errors.time} />
            </View>

            {/* Optional Note */}
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="备注（可选，例如：伴轻微腹痛、水化输液中）"
              placeholderTextColor={palette.textMuted}
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
            />

            <Pressable
              disabled={saving}
              onPress={() => void handleSave()}
              style={[
                styles.saveBtn,
                { backgroundColor: meta.color, opacity: saving ? 0.7 : 1 },
              ]}>
              <Text style={styles.saveBtnText}>
                {saving
                  ? '保存中...'
                  : editingItem
                    ? '保存修改'
                    : `保存 ${meta.shortLabel} 记录`}
              </Text>
            </Pressable>

            {editingItem ? (
              <Pressable
                onPress={handleDelete}
                style={[styles.deleteBtn, { backgroundColor: palette.highSoft }]}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: palette.high }}>
                  删除这笔记录
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
  );
}

const styles = StyleSheet.create({
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '90%',
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8,
  },
  headerBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  modalBody: { gap: 10, paddingBottom: 24 },
  catRow: {
    flexDirection: 'row',
    gap: 8,
  },
  catPrimaryChip: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  secondaryCatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  catSecondaryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  amountHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  unitToggleWrap: {
    flexDirection: 'row',
    gap: 6,
  },
  unitToggleBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  amountInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'stretch',
  },
  amountBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  amountInput: {
    flex: 1,
    fontSize: 26,
    fontWeight: '900',
    paddingVertical: 4,
  },
  unitBadge: {
    fontSize: 16,
    fontWeight: '800',
    marginLeft: 6,
  },
  nudgeCol: {
    flexDirection: 'row',
    gap: 6,
  },
  nudgeBtn: {
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  amountPresetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
  },
  dateTimeSection: {
    gap: 8,
    marginTop: 2,
  },
  quickTimeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  resetNowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  dateTimeControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dateQuickBtn: {
    height: 38,
    minWidth: 54,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeStepperGroup: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  timeStepperBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  saveBtn: {
    marginTop: 4,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  deleteBtn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
});
