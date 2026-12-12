import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useColorScheme,
} from 'react-native';

import { Text } from '@/components/AppText';

interface AppLaunchSplashProps {
  visible: boolean;
  ready: boolean;
  immediateDismiss?: boolean;
  onFinish: () => void;
}

/**
 * Branded post-native launch transition overlay.
 * Keeps the emblem pixel-aligned with the native storyboard so handoff is seamless.
 */
export function AppLaunchSplash({
  visible,
  ready,
  immediateDismiss = false,
  onFinish,
}: AppLaunchSplashProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const useNative = Platform.OS !== 'web';

  const containerOpacity = useRef(new Animated.Value(1)).current;
  const logoScale = useRef(new Animated.Value(1)).current;
  const ringScale = useRef(new Animated.Value(0.86)).current;
  const ringOpacity = useRef(new Animated.Value(0)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslateY = useRef(new Animated.Value(8)).current;
  const dismissingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(
    (fast = false) => {
      if (dismissingRef.current) return;
      dismissingRef.current = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      Animated.parallel([
        Animated.timing(containerOpacity, {
          toValue: 0,
          duration: fast ? 180 : 320,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: useNative,
        }),
        Animated.timing(logoScale, {
          toValue: fast ? 1 : 1.05,
          duration: fast ? 180 : 320,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: useNative,
        }),
      ]).start(() => {
        onFinish();
      });
    },
    [containerOpacity, logoScale, onFinish, useNative]
  );

  useEffect(() => {
    if (!visible) return;

    Animated.parallel([
      Animated.timing(ringOpacity, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.quad),
        useNativeDriver: useNative,
      }),
      Animated.spring(ringScale, {
        toValue: 1.06,
        tension: 44,
        friction: 9,
        useNativeDriver: useNative,
      }),
      Animated.timing(textOpacity, {
        toValue: 1,
        duration: 420,
        delay: 80,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: useNative,
      }),
      Animated.timing(textTranslateY, {
        toValue: 0,
        duration: 420,
        delay: 80,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: useNative,
      }),
    ]).start();
  }, [ringOpacity, ringScale, textOpacity, textTranslateY, useNative, visible]);

  useEffect(() => {
    if (!visible || !ready) return;
    if (immediateDismiss) {
      dismiss(true);
      return;
    }
    timerRef.current = setTimeout(() => {
      dismiss(false);
    }, 950);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [dismiss, immediateDismiss, ready, visible]);

  if (!visible) return null;

  const bgColor = isDark ? '#0F172A' : '#0D9488';
  const ringBorderColor = isDark ? 'rgba(20, 184, 166, 0.28)' : 'rgba(255, 255, 255, 0.24)';
  const ringFillColor = isDark ? 'rgba(20, 184, 166, 0.10)' : 'rgba(255, 255, 255, 0.08)';
  const badgeBg = isDark ? 'rgba(20, 184, 166, 0.16)' : 'rgba(255, 255, 255, 0.16)';

  return (
    <Animated.View
      style={[
        styles.overlay,
        { backgroundColor: bgColor, opacity: containerOpacity },
      ]}>
      <Pressable style={styles.pressable} onPress={() => dismiss(true)}>
        <View style={styles.centerAnchor}>
          <Animated.View
            style={[
              styles.glowRing,
              {
                borderColor: ringBorderColor,
                backgroundColor: ringFillColor,
                opacity: ringOpacity,
                transform: [{ scale: ringScale }],
              },
            ]}
          />
          <Animated.View style={{ transform: [{ scale: logoScale }] }}>
            <Image
              source={require('../../assets/images/splash-icon.png')}
              style={styles.logo}
              resizeMode="contain"
            />
          </Animated.View>

          <Animated.View
            style={[
              styles.titleBlock,
              {
                opacity: textOpacity,
                transform: [{ translateY: textTranslateY }],
              },
            ]}>
            <Text style={styles.appTitle}>血康助手</Text>
            <Text style={styles.appSubtitle}>个人血液检验 · 用药与复查管理</Text>
          </Animated.View>
        </View>

        <Animated.View
          style={[
            styles.footerBadge,
            { backgroundColor: badgeBg, opacity: textOpacity },
          ]}>
          <Ionicons name="shield-checkmark" size={14} color="#FFFFFF" />
          <Text style={styles.footerText}>本地优先存储 · 守护健康隐私</Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 950,
  },
  pressable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowRing: {
    position: 'absolute',
    width: 148,
    height: 148,
    borderRadius: 74,
    borderWidth: 1.5,
  },
  logo: {
    width: 160,
    height: 160,
  },
  titleBlock: {
    position: 'absolute',
    top: 186,
    width: 280,
    alignItems: 'center',
    gap: 6,
  },
  appTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 1.5,
  },
  appSubtitle: {
    fontSize: 13.5,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.86)',
    letterSpacing: 0.4,
  },
  footerBadge: {
    position: 'absolute',
    bottom: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.92)',
  },
});
