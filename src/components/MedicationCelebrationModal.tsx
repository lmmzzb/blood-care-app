import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { Text } from '@/components/AppText';

import { useAppPalette } from '@/constants/palette';

export interface MedicationCelebrationData {
  key: number;
  medicationName: string;
  dosageText: string;
  timeStr: string;
  takenCount: number;
  totalCount: number;
  stockHint?: string | null;
}

interface MedicationCelebrationModalProps {
  data: MedicationCelebrationData | null;
  onDismiss: () => void;
}

const FULL_DAY_MESSAGES = [
  '每一次按时服药，都在为身体积攒踏实的力量。今天也照顾好了自己，安心休息吧～',
  '全天用药已稳稳完成！规律作息与按时服药，是康复路上最可靠的伙伴。',
  '今天的健康打卡满分收官，愿你安心舒畅、每天都更轻松一点。',
];

const DOSE_MESSAGES = [
  '每一次坚持都算数，正在一点点朝更好的状态迈进～',
  '稳稳守护健康每一步！记得喝杯温水，放松心情。',
  '规律服药做得真好，身体会记住你的每一份认真照顾。',
];

const PARTICLE_SPECS: Array<{
  angleDeg: number;
  dist: number;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  size: number;
}> = [
  { angleDeg: -140, dist: 64, icon: 'sparkles', size: 15 },
  { angleDeg: -90, dist: 72, icon: 'heart', size: 14 },
  { angleDeg: -40, dist: 64, icon: 'leaf', size: 15 },
  { angleDeg: 35, dist: 60, icon: 'sparkles', size: 13 },
  { angleDeg: 145, dist: 60, icon: 'sunny', size: 14 },
  { angleDeg: 175, dist: 68, icon: 'leaf', size: 13 },
];

export function MedicationCelebrationModal({
  data,
  onDismiss,
}: MedicationCelebrationModalProps) {
  const palette = useAppPalette();
  const useNative = Platform.OS !== 'web';

  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(0.84)).current;
  const iconScale = useRef(new Animated.Value(0.4)).current;
  const haloOne = useRef(new Animated.Value(0)).current;
  const haloTwo = useRef(new Animated.Value(0)).current;
  const particleProgress = useRef(new Animated.Value(0)).current;
  const progressBar = useRef(new Animated.Value(1)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closingRef = useRef(false);

  const handleClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    Animated.parallel([
      Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.quad),
        useNativeDriver: useNative,
      }),
      Animated.timing(cardScale, {
        toValue: 0.92,
        duration: 210,
        easing: Easing.out(Easing.quad),
        useNativeDriver: useNative,
      }),
    ]).start(() => {
      closingRef.current = false;
      onDismiss();
    });
  };

  useEffect(() => {
    if (!data) return;
    closingRef.current = false;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    overlayOpacity.setValue(0);
    cardScale.setValue(0.84);
    iconScale.setValue(0.45);
    haloOne.setValue(0);
    haloTwo.setValue(0);
    particleProgress.setValue(0);
    progressBar.setValue(1);

    const isAllDone = data.totalCount > 0 && data.takenCount >= data.totalCount;
    const autoCloseMs = isAllDone ? 2600 : 2100;

    Animated.parallel([
      Animated.timing(overlayOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: useNative,
      }),
      Animated.spring(cardScale, {
        toValue: 1,
        friction: 7,
        tension: 75,
        useNativeDriver: useNative,
      }),
      Animated.spring(iconScale, {
        toValue: 1,
        friction: 5,
        tension: 90,
        useNativeDriver: useNative,
      }),
      Animated.timing(haloOne, {
        toValue: 1,
        duration: 950,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: useNative,
      }),
      Animated.sequence([
        Animated.delay(140),
        Animated.timing(haloTwo, {
          toValue: 1,
          duration: 1050,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: useNative,
        }),
      ]),
      Animated.timing(particleProgress, {
        toValue: 1,
        duration: 900,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: useNative,
      }),
      Animated.timing(progressBar, {
        toValue: 0,
        duration: autoCloseMs,
        easing: Easing.linear,
        useNativeDriver: useNative,
      }),
    ]).start();

    timerRef.current = setTimeout(() => {
      handleClose();
    }, autoCloseMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [data?.key]);

  if (!data) return null;

  const isAllDone = data.totalCount > 0 && data.takenCount >= data.totalCount;
  const accent = isAllDone ? '#059669' : '#0D9488';
  const warmGold = '#D97706';
  const softBg = isAllDone ? '#ECFDF5' : palette.primarySurface;
  const msgPool = isAllDone ? FULL_DAY_MESSAGES : DOSE_MESSAGES;
  const encouragement = msgPool[data.key % msgPool.length];

  const halo1Scale = haloOne.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1.85] });
  const halo1Opacity = haloOne.interpolate({
    inputRange: [0, 0.2, 1],
    outputRange: [0, 0.5, 0],
  });
  const halo2Scale = haloTwo.interpolate({ inputRange: [0, 1], outputRange: [0.75, 2.1] });
  const halo2Opacity = haloTwo.interpolate({
    inputRange: [0, 0.25, 1],
    outputRange: [0, 0.35, 0],
  });

  return (
    <Modal visible transparent animationType="none" onRequestClose={handleClose}>
      <Pressable onPress={handleClose} style={styles.backdropPress}>
        <Animated.View style={[styles.backdrop, { opacity: overlayOpacity }]} />

        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: palette.card,
              borderColor: isAllDone ? '#A7F3D0' : palette.primarySoft,
              opacity: overlayOpacity,
              transform: [{ scale: cardScale }],
            },
          ]}>
          {/* Top Progress Tag */}
          <View style={[styles.topPill, { backgroundColor: softBg }]}>
            <Ionicons
              name={isAllDone ? 'sparkles' : 'checkmark-done'}
              size={13}
              color={isAllDone ? warmGold : accent}
            />
            <Text style={[styles.topPillText, { color: isAllDone ? '#047857' : palette.primaryDark }]}>
              {isAllDone
                ? `今日全部完成 · ${data.takenCount}/${data.totalCount}`
                : `${data.timeStr} 已打卡 · 今日 ${data.takenCount}/${data.totalCount}`}
            </Text>
          </View>

          {/* Animated Center Emblem with Halos & Botanical Particles */}
          <View style={styles.emblemStage}>
            <Animated.View
              style={[
                styles.haloRing,
                {
                  borderColor: isAllDone ? '#34D399' : '#2DD4BF',
                  opacity: halo1Opacity,
                  transform: [{ scale: halo1Scale }],
                },
              ]}
            />
            <Animated.View
              style={[
                styles.haloRing,
                {
                  borderColor: isAllDone ? '#FBBF24' : '#5EEAD4',
                  opacity: halo2Opacity,
                  transform: [{ scale: halo2Scale }],
                },
              ]}
            />

            {PARTICLE_SPECS.map((pt, idx) => {
              const rad = (pt.angleDeg * Math.PI) / 180;
              const tx = particleProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [0, Math.cos(rad) * pt.dist],
              });
              const ty = particleProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [0, Math.sin(rad) * pt.dist],
              });
              const ptOpacity = particleProgress.interpolate({
                inputRange: [0, 0.25, 0.85, 1],
                outputRange: [0, 0.95, 0.75, 0],
              });
              const ptScale = particleProgress.interpolate({
                inputRange: [0, 0.5, 1],
                outputRange: [0.4, 1.05, 0.8],
              });
              const particleColor =
                idx % 2 === 0 ? (isAllDone ? '#F59E0B' : '#14B8A6') : '#10B981';

              return (
                <Animated.View
                  key={`${pt.icon}_${idx}`}
                  style={[
                    styles.particle,
                    {
                      opacity: ptOpacity,
                      transform: [{ translateX: tx }, { translateY: ty }, { scale: ptScale }],
                    },
                  ]}>
                  <Ionicons name={pt.icon} size={pt.size} color={particleColor} />
                </Animated.View>
              );
            })}

            <Animated.View
              style={[
                styles.centerCircle,
                {
                  backgroundColor: accent,
                  transform: [{ scale: iconScale }],
                },
              ]}>
              <Ionicons
                name={isAllDone ? 'heart' : 'checkmark'}
                size={36}
                color="#FFFFFF"
              />
            </Animated.View>
          </View>

          {/* Emotional Title & Encouragement */}
          <Text style={[styles.title, { color: palette.text }]}>
            {isAllDone ? '今日用药已全部完成 ✨' : '按时服药，真棒！'}
          </Text>

          <Text style={[styles.medInfo, { color: accent }]}>
            {data.medicationName}
            {data.dosageText ? ` · ${data.dosageText}` : ''}
          </Text>

          <Text style={[styles.message, { color: palette.textSecondary }]}>{encouragement}</Text>

          {data.stockHint ? (
            <View style={[styles.stockPill, { backgroundColor: palette.cardAlt }]}>
              <Ionicons name="cube-outline" size={13} color={palette.textSecondary} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: palette.textSecondary }}>
                {data.stockHint}
              </Text>
            </View>
          ) : null}

          <View style={[styles.timerTrack, { backgroundColor: palette.cardAlt }]}>
            <Animated.View
              style={[
                styles.timerFill,
                {
                  backgroundColor: accent,
                  transform: [{ scaleX: progressBar }],
                },
              ]}
            />
          </View>
          <Text style={[styles.tapHint, { color: palette.textMuted }]}>轻触任意处继续</Text>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdropPress: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.36)',
  },
  card: {
    width: '100%',
    maxWidth: 330,
    borderRadius: 28,
    borderWidth: 1.5,
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 16,
    alignItems: 'center',
    gap: 10,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 10,
  },
  topPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  topPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emblemStage: {
    width: 120,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  haloRing: {
    position: 'absolute',
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 2.5,
  },
  particle: {
    position: 'absolute',
  },
  centerCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0D9488',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 5,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
  medInfo: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  message: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  stockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 2,
  },
  timerTrack: {
    width: '62%',
    height: 3,
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 6,
  },
  timerFill: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
  },
  tapHint: {
    fontSize: 11,
    fontWeight: '500',
  },
});
