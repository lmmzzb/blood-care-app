import { Ionicons } from '@expo/vector-icons';
import { Tabs, useRouter } from 'expo-router';
import React from 'react';
import { Platform, Pressable } from 'react-native';

import { useAppPalette } from '@/constants/palette';

export default function TabsLayout() {
  const palette = useAppPalette();
  const router = useRouter();

  const headerRight = () => (
    <Pressable
      onPress={() => router.push('/settings')}
      style={{ paddingHorizontal: 14, paddingVertical: 6 }}
      accessibilityLabel="设置与备份">
      <Ionicons name="settings-outline" size={22} color={palette.text} />
    </Pressable>
  );

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.textMuted,
        tabBarAllowFontScaling: Platform.OS !== 'android',
        tabBarLabelStyle: Platform.OS === 'android' ? { fontSize: 10.5, fontWeight: '600' } : undefined,
        tabBarStyle: {
          backgroundColor: palette.card,
          borderTopColor: palette.border,
        },
        headerStyle: {
          backgroundColor: palette.card,
        },
        headerTintColor: palette.text,
        headerTitleAllowFontScaling: Platform.OS !== 'android',
        headerTitleStyle: Platform.OS === 'android' ? { fontSize: 17, fontWeight: '700' } : undefined,
        headerShadowVisible: false,
        headerRight,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: '总览',
          headerTitle: '血康助手',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'home' : 'home-outline'}
              size={22}
              color={typeof color === 'string' ? color : palette.primary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: '报告',
          headerTitle: '检查报告',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'document-text' : 'document-text-outline'}
              size={22}
              color={typeof color === 'string' ? color : palette.primary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="trends"
        options={{
          title: '趋势',
          headerTitle: '指标趋势分析',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'analytics' : 'analytics-outline'}
              size={22}
              color={typeof color === 'string' ? color : palette.primary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="medications"
        options={{
          title: '用药',
          headerTitle: '用药与打卡',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'medkit' : 'medkit-outline'}
              size={22}
              color={typeof color === 'string' ? color : palette.primary}
            />
          ),
        }}
      />
    </Tabs>
  );
}
