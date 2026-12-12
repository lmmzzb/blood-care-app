import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';

import { useAppPalette } from '@/constants/palette';

export function MedicalDisclaimer() {
  const palette = useAppPalette();
  return (
    <View style={[styles.box, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
      <Ionicons name="shield-checkmark-outline" size={16} color={palette.textSecondary} />
      <Text style={[styles.text, { color: palette.textSecondary }]}>
        免责声明：本应用仅用于个人血常规检验数据记录与用药提醒，不构成医疗诊断或用药建议，异常指标请及时咨询医生。
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  text: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
});
