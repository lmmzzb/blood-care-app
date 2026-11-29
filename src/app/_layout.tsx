import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { AppPalette } from '@/constants/palette';
import { initDatabase } from '@/db/database';
import { configureNotifications } from '@/services/notifications';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const palette = colorScheme === 'dark' ? AppPalette.dark : AppPalette.light;

  useEffect(() => {
    configureNotifications();
    initDatabase()
      .catch((err) => console.warn('DB init error:', err))
      .finally(() => {
        SplashScreen.hideAsync().catch(() => undefined);
      });
  }, []);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: palette.card },
          headerTintColor: palette.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: palette.background },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="import-report"
          options={{
            title: '导入血常规报告',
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
          name="settings"
          options={{
            title: '设置与数据备份',
          }}
        />
      </Stack>
    </ThemeProvider>
  );
}
