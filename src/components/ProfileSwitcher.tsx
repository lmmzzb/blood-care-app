import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';

import { Text } from '@/components/AppText';
import { useAppPalette } from '@/constants/palette';
import { PROFILE_AVATAR_COLORS, setActiveProfileId } from '@/db/database';
import type { MemberProfile } from '@/types/domain';

interface ProfileSwitcherProps {
  profiles: MemberProfile[];
  activeProfileId: string;
  onProfileChange: (nextProfileId: string) => void;
  variant?: 'bar' | 'hero_dropdown';
}

export function ProfileSwitcher({
  profiles,
  activeProfileId,
  onProfileChange,
  variant = 'bar',
}: ProfileSwitcherProps) {
  const palette = useAppPalette();
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const triggerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{ top: number; right: number }>({
    top: 120,
    right: 20,
  });

  const handleSelectProfile = async (id: string) => {
    if (id === activeProfileId) return;
    await setActiveProfileId(id);
    onProfileChange(id);
  };

  const openHeroDropdown = () => {
    const node = triggerRef.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && Number.isFinite(x) && Number.isFinite(y)) {
          const rightOffset = Math.max(16, Math.round(windowWidth - (x + width)));
          setMenuAnchor({
            top: Math.round(y + height + 8),
            right: rightOffset,
          });
        }
        setDropdownOpen(true);
      });
      return;
    }
    setDropdownOpen(true);
  };

  if (variant === 'hero_dropdown') {
    const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
    const activeColor = activeProfile?.avatarColor || PROFILE_AVATAR_COLORS[0];
    const activeName = activeProfile?.name ?? '本人';
    const activeInitial = activeName.slice(0, 1);

    return (
      <>
        <View ref={triggerRef} collapsable={false}>
          <Pressable
            onPress={openHeroDropdown}
            hitSlop={6}
            style={({ pressed }) => [
              styles.heroDropdownTrigger,
              dropdownOpen && styles.heroDropdownTriggerOpen,
              pressed && { opacity: 0.85 },
            ]}>
            <View style={[styles.heroTriggerAvatar, { backgroundColor: activeColor }]}>
              <Text style={styles.heroTriggerInitial}>{activeInitial}</Text>
            </View>
            <View style={styles.heroTriggerTextWrap}>
              <Text style={styles.heroTriggerName} numberOfLines={1}>
                {activeName}
              </Text>
              {activeProfile?.relation && activeProfile.relation !== activeName ? (
                <Text style={styles.heroTriggerRelation} numberOfLines={1}>
                  {activeProfile.relation}
                </Text>
              ) : null}
            </View>
            <View style={styles.heroChevronCircle}>
              <Ionicons
                name={dropdownOpen ? 'chevron-up' : 'chevron-down'}
                size={13}
                color="#FFFFFF"
              />
            </View>
          </Pressable>
        </View>

        <Modal
          visible={dropdownOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setDropdownOpen(false)}>
          <View style={styles.dropdownOverlay}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setDropdownOpen(false)}
            />
            <View
              style={[
                styles.dropdownMenuCard,
                {
                  top: menuAnchor.top,
                  right: menuAnchor.right,
                  backgroundColor: palette.card,
                  borderColor: palette.border,
                },
              ]}>
              <View style={[styles.dropdownMenuHeader, { borderBottomColor: palette.border }]}>
                <Ionicons name="people-outline" size={14} color={palette.textSecondary} />
                <Text style={[styles.dropdownMenuHeaderText, { color: palette.textSecondary }]}>
                  切换家庭成员
                </Text>
              </View>

              <ScrollView style={{ maxHeight: 240 }} bounces={false}>
                {profiles.map((prof, idx) => {
                  const active = prof.id === activeProfileId;
                  const color = prof.avatarColor || PROFILE_AVATAR_COLORS[0];
                  return (
                    <Pressable
                      key={prof.id}
                      onPress={() => {
                        setDropdownOpen(false);
                        void handleSelectProfile(prof.id);
                      }}
                      style={({ pressed }) => [
                        styles.dropdownOptionRow,
                        idx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: palette.border,
                        },
                        active && { backgroundColor: `${color}14` },
                        pressed && { opacity: 0.78 },
                      ]}>
                      <View style={[styles.dropdownOptionAvatar, { backgroundColor: color }]}>
                        <Text style={styles.dropdownOptionInitial}>{prof.name.slice(0, 1)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.dropdownOptionName,
                            {
                              color: active ? color : palette.text,
                              fontWeight: active ? '800' : '600',
                            },
                          ]}
                          numberOfLines={1}>
                          {prof.name}
                        </Text>
                        {prof.relation && prof.relation !== prof.name ? (
                          <Text
                            style={[styles.dropdownOptionRelation, { color: palette.textMuted }]}
                            numberOfLines={1}>
                            {prof.relation}
                          </Text>
                        ) : null}
                      </View>
                      {active ? (
                        <View style={[styles.dropdownActiveCheck, { backgroundColor: `${color}1F` }]}>
                          <Ionicons name="checkmark" size={14} color={color} />
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Pressable
                onPress={() => {
                  setDropdownOpen(false);
                  router.push('/settings');
                }}
                style={({ pressed }) => [
                  styles.dropdownEmptyFoot,
                  { borderTopColor: palette.border },
                  pressed && { opacity: 0.75 },
                ]}>
                <Text style={[styles.dropdownEmptyFootText, { color: palette.primaryDark }]}>
                  {profiles.length <= 1
                    ? '如需添加家人档案，可前往「设置」管理 →'
                    : '前往「设置」管理家庭成员 →'}
                </Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      </>
    );
  }

  return (
    <View style={styles.wrapper}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollRow}>
        {profiles.map((prof) => {
          const active = prof.id === activeProfileId;
          const color = prof.avatarColor || PROFILE_AVATAR_COLORS[0];
          return (
            <Pressable
              key={prof.id}
              onPress={() => void handleSelectProfile(prof.id)}
              style={[
                styles.chipOuter,
                {
                  backgroundColor: active ? color : palette.card,
                  borderColor: active ? color : palette.border,
                },
              ]}>
              <View
                style={[
                  styles.avatarDot,
                  { backgroundColor: active ? 'rgba(255,255,255,0.24)' : color },
                ]}>
                <Text style={styles.avatarInitial}>{prof.name.slice(0, 1)}</Text>
              </View>
              <Text
                style={[styles.chipName, { color: active ? '#FFFFFF' : palette.text }]}
                numberOfLines={1}>
                {prof.name}
              </Text>
              {prof.relation && prof.relation !== prof.name ? (
                <Text
                  style={[
                    styles.chipRelation,
                    { color: active ? 'rgba(255,255,255,0.85)' : palette.textMuted },
                  ]}>
                  · {prof.relation}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginBottom: 2 },
  heroDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.34)',
    borderRadius: 999,
    paddingLeft: 5,
    paddingRight: 8,
    paddingVertical: 5,
    maxWidth: 148,
  },
  heroDropdownTriggerOpen: {
    backgroundColor: 'rgba(255,255,255,0.28)',
    borderColor: 'rgba(255,255,255,0.62)',
  },
  heroTriggerAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTriggerInitial: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  heroTriggerTextWrap: { flexShrink: 1, justifyContent: 'center' },
  heroTriggerName: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  heroTriggerRelation: {
    color: 'rgba(255,255,255,0.84)',
    fontSize: 10,
    fontWeight: '600',
    marginTop: -1,
  },
  heroChevronCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.16)',
  },
  dropdownMenuCard: {
    position: 'absolute',
    minWidth: 204,
    maxWidth: 260,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 10,
  },
  dropdownMenuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dropdownMenuHeaderText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  dropdownOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  dropdownOptionAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownOptionInitial: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  dropdownOptionName: { fontSize: 14 },
  dropdownOptionRelation: { fontSize: 11, marginTop: 1 },
  dropdownActiveCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownEmptyFoot: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dropdownEmptyFootText: { fontSize: 11, fontWeight: '700', lineHeight: 16 },
  scrollRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  chipOuter: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingLeft: 5,
    paddingRight: 11,
    paddingVertical: 5,
    gap: 6,
  },
  avatarDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  chipName: { fontSize: 13, fontWeight: '700', maxWidth: 84 },
  chipRelation: { fontSize: 11, fontWeight: '600' },
});
