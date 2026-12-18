import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View, useColorScheme } from 'react-native';

import { AppLaunchSplash } from '@/components/AppLaunchSplash';
import { Text } from '@/components/AppText';
import { AppPalette } from '@/constants/palette';
import {
  getBiometricLockEnabled,
  initDatabase,
  listProfiles,
  setActiveProfileId,
} from '@/db/database';
import { scheduleIosWidgetsSync } from '@/services/iosWidgetsSync';
import { configureNotifications } from '@/services/notifications';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

async function alignProfileFromDeepLink(url: string | null | undefined): Promise<void> {
  if (!url) return;
  try {
    const parsed = Linking.parse(url);
    const rawProfileId = parsed.queryParams?.profileId;
    const requestedId =
      typeof rawProfileId === 'string'
        ? rawProfileId.trim()
        : Array.isArray(rawProfileId) && typeof rawProfileId[0] === 'string'
          ? rawProfileId[0].trim()
          : '';
    if (!requestedId) return;
    const profiles = await listProfiles();
    if (profiles.some((p) => p.id === requestedId)) {
      await setActiveProfileId(requestedId);
    }
  } catch {
    // ignore malformed URLs
  }
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const palette = colorScheme === 'dark' ? AppPalette.dark : AppPalette.light;
  const [locked, setLocked] = useState(false);
  const [unlockHint, setUnlockHint] = useState<string | null>(null);
  const [appReady, setAppReady] = useState(false);
  const [showLaunchSplash, setShowLaunchSplash] = useState(true);
  const lockEnabledRef = useRef(false);
  const authenticatingRef = useRef(false);
  const lastAppStateRef = useRef<string>(AppState.currentState ?? 'active');

  const promptUnlock = useCallback(async () => {
    if (Platform.OS === 'web' || authenticatingRef.current) return;
    authenticatingRef.current = true;
    setUnlockHint(null);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: '验证身份以查看血康助手数据',
        cancelLabel: '取消',
        fallbackLabel: '使用设备密码',
      });
      if (result.success) {
        setLocked(false);
        setUnlockHint(null);
      } else {
        setUnlockHint('身份验证未完成，请点击下方按钮重试。');
      }
    } catch {
      setUnlockHint('未能调起生物识别，请重试或检查系统权限。');
    } finally {
      authenticatingRef.current = false;
    }
  }, []);

  useEffect(() => {
    configureNotifications();
    initDatabase()
      .then(async () => {
        const initialUrl = await Linking.getInitialURL();
        await alignProfileFromDeepLink(initialUrl);
        if (Platform.OS !== 'web') {
          const enabled = await getBiometricLockEnabled();
          lockEnabledRef.current = enabled;
          if (enabled) {
            setLocked(true);
            void promptUnlock();
          }
        }
      })
      .catch((err) => console.warn('DB init error:', err))
      .finally(() => {
        setAppReady(true);
        SplashScreen.hideAsync().catch(() => undefined);
      });
  }, [promptUnlock]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const urlSub = Linking.addEventListener('url', ({ url }) => {
      void alignProfileFromDeepLink(url);
    });
    return () => urlSub.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (nextState) => {
      const prevState = lastAppStateRef.current;
      lastAppStateRef.current = nextState;

      if (nextState === 'background') {
        void getBiometricLockEnabled().then((enabled) => {
          lockEnabledRef.current = enabled;
          if (enabled) {
            setLocked(true);
          }
        });
      } else if (nextState === 'active' && prevState === 'background') {
        scheduleIosWidgetsSync();
        void getBiometricLockEnabled().then((enabled) => {
          lockEnabledRef.current = enabled;
          if (enabled && !authenticatingRef.current) {
            setLocked(true);
            void promptUnlock();
          }
        });
      }
    });
    return () => sub.remove();
  }, [promptUnlock]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StatusBar style={showLaunchSplash || colorScheme === 'dark' ? 'light' : 'dark'} />
      <View style={{ flex: 1 }}>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: palette.card },
            headerTintColor: palette.text,
            headerShadowVisible: false,
            headerTitleStyle: Platform.OS === 'android' ? { fontSize: 17, fontWeight: '700' } : undefined,
            contentStyle: { backgroundColor: palette.background },
          }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="import-report"
            options={{
              title: '导入检验报告',
              presentation: 'modal',
            }}
          />
          <Stack.Screen
            name="report/[id]"
            options={{
              title: '检验报告详情',
            }}
          />
          <Stack.Screen
            name="compare-reports"
            options={{
              title: '多期报告横向对比',
            }}
          />
          <Stack.Screen
            name="recheck-plans"
            options={{
              title: '复查计划管理',
            }}
          />
          <Stack.Screen
            name="care-logs"
            options={{
              title: '体征、排异与输血升白记录',
            }}
          />
          <Stack.Screen
            name="io-logs"
            options={{
              title: '住院出入量记录',
            }}
          />
          <Stack.Screen
            name="treatment-courses"
            options={{
              title: '疗程方案记录',
            }}
          />
          <Stack.Screen
            name="settings"
            options={{
              title: '设置与数据备份',
            }}
          />
        </Stack>

        <AppLaunchSplash
          visible={showLaunchSplash}
          ready={appReady}
          immediateDismiss={locked}
          onFinish={() => setShowLaunchSplash(false)}
        />

        {locked && Platform.OS !== 'web' && (
          <View style={[styles.lockOverlay, { backgroundColor: palette.background }]}>
            <View style={[styles.lockIconCircle, { backgroundColor: palette.primarySurface }]}>
              <Ionicons name="lock-closed" size={34} color={palette.primary} />
            </View>
            <Text style={[styles.lockTitle, { color: palette.text }]}>血康助手已锁定</Text>
            <Text style={[styles.lockSub, { color: palette.textSecondary }]}>
              {unlockHint ?? '请使用面容 ID、指纹或设备锁屏密码解锁个人健康记录'}
            </Text>
            <Pressable
              onPress={() => void promptUnlock()}
              style={[styles.unlockBtn, { backgroundColor: palette.primary }]}>
              <Ionicons name="finger-print-outline" size={20} color="#FFFFFF" />
              <Text style={styles.unlockBtnText}>点击身份验证解锁</Text>
            </Pressable>
          </View>
        )}
      </View>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  lockOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 14,
    zIndex: 999,
  },
  lockIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockTitle: {
    fontSize: 21,
    fontWeight: '800',
  },
  lockSub: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 280,
  },
  unlockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 22,
    paddingVertical: 13,
    borderRadius: 14,
    marginTop: 6,
  },
  unlockBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
});
