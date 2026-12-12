import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';

import { useAppPalette } from '@/constants/palette';

interface FormLabelProps {
  label: string;
  required?: boolean;
  hint?: string;
}

export function FormLabel({ label, required = false, hint }: FormLabelProps) {
  const palette = useAppPalette();
  return (
    <View style={styles.labelRow}>
      <Text style={[styles.labelText, { color: palette.textSecondary }]}>{label}</Text>
      {required ? (
        <View style={[styles.reqBadge, { backgroundColor: palette.highSoft }]}>
          <Text style={[styles.reqText, { color: palette.high }]}>* 必填</Text>
        </View>
      ) : null}
      {hint ? (
        <Text style={[styles.hintText, { color: palette.textMuted }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

interface FieldErrorTextProps {
  error?: string;
}

export function FieldErrorText({ error }: FieldErrorTextProps) {
  const palette = useAppPalette();
  if (!error) return null;
  return (
    <View style={styles.fieldErrRow}>
      <Ionicons name="alert-circle" size={13} color={palette.high} />
      <Text style={[styles.fieldErrText, { color: palette.high }]}>{error}</Text>
    </View>
  );
}

interface FormErrorSummaryProps {
  errors: string[];
  title?: string;
}

export function FormErrorSummary({ errors, title }: FormErrorSummaryProps) {
  const palette = useAppPalette();
  if (errors.length === 0) return null;
  return (
    <View
      style={[
        styles.summaryBox,
        { backgroundColor: palette.highSoft, borderColor: palette.high },
      ]}>
      <View style={styles.summaryHeader}>
        <Ionicons name="warning-outline" size={16} color={palette.high} />
        <Text style={[styles.summaryTitle, { color: palette.high }]}>
          {title ?? `请先修正以下 ${errors.length} 项输入问题：`}
        </Text>
      </View>
      {errors.map((err, idx) => (
        <Text key={`${idx}_${err}`} style={[styles.summaryItem, { color: palette.text }]}>
          • {err}
        </Text>
      ))}
    </View>
  );
}

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
}

interface SelectDropdownProps<T extends string | number> {
  value: T;
  options: Array<SelectOption<T>>;
  onSelect: (value: T) => void;
  open: boolean;
  onToggleOpen: () => void;
  placeholder?: string;
  hasError?: boolean;
  maxHeight?: number;
}

export function SelectDropdown<T extends string | number>({
  value,
  options,
  onSelect,
  open,
  onToggleOpen,
  placeholder = '请选择',
  hasError = false,
  maxHeight = 200,
}: SelectDropdownProps<T>) {
  const palette = useAppPalette();
  const activeOption = options.find((o) => o.value === value);

  return (
    <View style={styles.dropdownWrap}>
      <Pressable
        onPress={onToggleOpen}
        style={[
          styles.dropdownTrigger,
          {
            backgroundColor: palette.card,
            borderColor: hasError ? palette.high : open ? palette.primary : palette.border,
            borderWidth: hasError || open ? 1.5 : 1,
          },
        ]}>
        <Text
          style={[
            styles.dropdownValue,
            { color: activeOption ? palette.text : palette.textMuted },
          ]}>
          {activeOption ? activeOption.label : placeholder}
        </Text>
        <Ionicons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={open ? palette.primary : palette.textSecondary}
        />
      </Pressable>

      {open ? (
        <ScrollView
          nestedScrollEnabled
          style={[
            styles.dropdownMenu,
            {
              maxHeight,
              backgroundColor: palette.card,
              borderColor: palette.border,
            },
          ]}>
          {options.map((opt, idx) => {
            const selected = opt.value === value;
            return (
              <Pressable
                key={String(opt.value)}
                onPress={() => onSelect(opt.value)}
                style={[
                  styles.dropdownItem,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
                  selected && { backgroundColor: palette.primarySurface },
                ]}>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: selected ? '700' : '500',
                    color: selected ? palette.primaryDark : palette.text,
                  }}>
                  {opt.label}
                </Text>
                {selected ? (
                  <Ionicons name="checkmark" size={16} color={palette.primary} />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  labelText: { fontSize: 12, fontWeight: '700' },
  reqBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
  },
  reqText: { fontSize: 10, fontWeight: '800' },
  hintText: { fontSize: 11 },
  fieldErrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  fieldErrText: { fontSize: 11, fontWeight: '600', flex: 1 },
  summaryBox: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 3,
  },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  summaryTitle: { fontSize: 12, fontWeight: '800' },
  summaryItem: { fontSize: 12, lineHeight: 17 },
  dropdownWrap: { gap: 4 },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dropdownValue: { fontSize: 14, fontWeight: '600' },
  dropdownMenu: {
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
