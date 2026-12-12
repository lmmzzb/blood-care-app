import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';

import { useAppPalette } from '@/constants/palette';
import type { AbnormalFlag } from '@/types/domain';

interface FlagBadgeProps {
  flag: AbnormalFlag;
  compact?: boolean;
  critical?: boolean;
  criticalDirection?: 'low' | 'high' | null;
}

export function FlagBadge({
  flag,
  compact = false,
  critical = false,
  criticalDirection = null,
}: FlagBadgeProps) {
  const palette = useAppPalette();

  const dir = criticalDirection ?? (flag === 'high' ? 'high' : flag === 'low' ? 'low' : null);
  const arrow = dir === 'high' ? '↑' : dir === 'low' ? '↓' : '!';

  const config = critical
    ? {
        label: compact ? `警戒${arrow}` : `重点关注 ${arrow}`,
        bg: '#DC2626',
        color: '#FFFFFF',
      }
    : flag === 'high'
      ? { label: compact ? '↑' : '偏高 ↑', bg: palette.highSoft, color: palette.high }
      : flag === 'low'
        ? { label: compact ? '↓' : '偏低 ↓', bg: palette.lowSoft, color: palette.low }
        : { label: compact ? '正常' : '正常', bg: palette.normalSoft, color: palette.normal };

  return (
    <View style={[styles.badge, { backgroundColor: config.bg }]}>
      <Text style={[styles.text, { color: config.color }]}>{config.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
  },
});
