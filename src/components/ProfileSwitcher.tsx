import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';

import { Text, TextInput } from '@/components/AppText';

import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
import { KeyboardModalContainer } from '@/components/KeyboardModalContainer';
import { useAppPalette } from '@/constants/palette';
import {
  DEFAULT_PROFILE_ID,
  PROFILE_AVATAR_COLORS,
  deleteProfile,
  saveProfile,
  setActiveProfileId,
} from '@/db/database';
import type { MemberProfile } from '@/types/domain';

interface ProfileSwitcherProps {
  profiles: MemberProfile[];
  activeProfileId: string;
  onProfileChange: (nextProfileId: string) => void;
  variant?: 'bar' | 'hero_dropdown';
}

const RELATION_PRESETS = ['本人', '配偶', '爸爸', '妈妈', '孩子', '其他'];

export function ProfileSwitcher({
  profiles,
  activeProfileId,
  onProfileChange,
  variant = 'bar',
}: ProfileSwitcherProps) {
  const palette = useAppPalette();
  const { width: windowWidth } = useWindowDimensions();
  const triggerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{ top: number; right: number }>({
    top: 120,
    right: 20,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [avatarColor, setAvatarColor] = useState(PROFILE_AVATAR_COLORS[0]);
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setRelation('配偶');
    setAvatarColor(PROFILE_AVATAR_COLORS[profiles.length % PROFILE_AVATAR_COLORS.length]);
    setNameError(undefined);
    setModalOpen(true);
  };

  const openEditModal = (prof: MemberProfile) => {
    setEditingId(prof.id);
    setName(prof.name);
    setRelation(prof.relation);
    setAvatarColor(prof.avatarColor || PROFILE_AVATAR_COLORS[0]);
    setNameError(undefined);
    setModalOpen(true);
  };

  const handleSelectProfile = async (id: string) => {
    if (id === activeProfileId) return;
    await setActiveProfileId(id);
    onProfileChange(id);
  };

  const handleSave = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setNameError('请输入成员姓名或称呼');
      return;
    }
    const saved = await saveProfile({
      id: editingId ?? undefined,
      name: cleanName,
      relation: relation.trim(),
      avatarColor,
    });
    await setActiveProfileId(saved.id);
    setModalOpen(false);
    onProfileChange(saved.id);
  };

  const handleDelete = () => {
    if (!editingId || editingId === DEFAULT_PROFILE_ID) return;
    const runDelete = async () => {
      await deleteProfile(editingId);
      const nextId = activeProfileId === editingId ? DEFAULT_PROFILE_ID : activeProfileId;
      setModalOpen(false);
      onProfileChange(nextId);
    };
    if (Platform.OS === 'web') {
      void runDelete();
      return;
    }
    Alert.alert(
      '删除成员档案',
      '删除该成员将同时清除其名下的报告、用药计划和复查提醒，且不可恢复，确定继续吗？',
      [
        { text: '取消', style: 'cancel' },
        { text: '确认删除', style: 'destructive', onPress: () => void runDelete() },
      ]
    );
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
                        idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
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

              {profiles.length <= 1 ? (
                <View style={[styles.dropdownEmptyFoot, { borderTopColor: palette.border }]}>
                  <Text style={[styles.dropdownEmptyFootText, { color: palette.textMuted }]}>
                    如需添加家人档案，可前往报告或用药页管理
                  </Text>
                </View>
              ) : null}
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
            <View
              key={prof.id}
              style={[
                styles.chipOuter,
                {
                  backgroundColor: active ? color : palette.card,
                  borderColor: active ? color : palette.border,
                },
              ]}>
              <Pressable
                onPress={() => void handleSelectProfile(prof.id)}
                onLongPress={() => openEditModal(prof)}
                style={styles.chipMain}>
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
              {active && (
                <Pressable
                  onPress={() => openEditModal(prof)}
                  hitSlop={6}
                  style={styles.editIconBtn}>
                  <Ionicons name="create-outline" size={13} color="rgba(255,255,255,0.9)" />
                </Pressable>
              )}
            </View>
          );
        })}

        <Pressable
          onPress={openCreateModal}
          style={[
            styles.addBtn,
            { backgroundColor: palette.primarySurface, borderColor: palette.primary },
          ]}>
          <Ionicons name="person-add-outline" size={14} color={palette.primary} />
          <Text style={[styles.addBtnText, { color: palette.primaryDark }]}>新增成员</Text>
        </Pressable>
      </ScrollView>

      <Modal
        visible={modalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setModalOpen(false)}>
        <KeyboardModalContainer onBackdropPress={() => setModalOpen(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.card, maxHeight: '88%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                {editingId ? '编辑家庭成员档案' : '新建家庭成员档案'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}>
            <FormLabel label="成员姓名 / 称呼" required />
            <TextInput
              value={name}
              onChangeText={(t) => {
                setName(t);
                setNameError(undefined);
              }}
              placeholder="例如：妈妈、宝宝、爸爸"
              placeholderTextColor={palette.textMuted}
              style={[
                styles.input,
                {
                  color: palette.text,
                  borderColor: nameError ? palette.high : palette.border,
                  borderWidth: nameError ? 1.5 : 1,
                },
              ]}
            />
            <FieldErrorText error={nameError} />

            <FormLabel label="家庭关系（可选）" />
            <View style={styles.presetRow}>
              {RELATION_PRESETS.map((rel) => {
                const selected = relation === rel;
                return (
                  <Pressable
                    key={rel}
                    onPress={() => setRelation(rel)}
                    style={[
                      styles.presetChip,
                      {
                        backgroundColor: selected ? palette.primary : palette.cardAlt,
                        borderColor: selected ? palette.primary : palette.border,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: selected ? '#FFFFFF' : palette.textSecondary,
                      }}>
                      {rel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              value={relation}
              onChangeText={setRelation}
              placeholder="自定义关系备注"
              placeholderTextColor={palette.textMuted}
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
            />

            <FormLabel label="标识颜色" />
            <View style={styles.colorRow}>
              {PROFILE_AVATAR_COLORS.map((hex) => {
                const selected = avatarColor === hex;
                return (
                  <Pressable
                    key={hex}
                    onPress={() => setAvatarColor(hex)}
                    style={[
                      styles.colorDot,
                      { backgroundColor: hex },
                      selected && { borderWidth: 3, borderColor: palette.text },
                    ]}>
                    {selected && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                  </Pressable>
                );
              })}
            </View>

            <FormErrorSummary errors={nameError ? [nameError] : []} />

            <View style={styles.actionRow}>
              {editingId && editingId !== DEFAULT_PROFILE_ID && (
                <Pressable
                  onPress={handleDelete}
                  style={[styles.deleteBtn, { borderColor: palette.high }]}>
                  <Text style={{ color: palette.high, fontWeight: '700', fontSize: 13 }}>删除成员</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => void handleSave()}
                style={[styles.saveBtn, { backgroundColor: palette.primary }]}>
                <Text style={styles.saveBtnText}>保存档案</Text>
              </Pressable>
            </View>
            </ScrollView>
          </View>
        </KeyboardModalContainer>
      </Modal>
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
  heroTriggerRelation: { color: 'rgba(255,255,255,0.84)', fontSize: 10, fontWeight: '600', marginTop: -1 },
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
    minWidth: 196,
    maxWidth: 252,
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
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dropdownEmptyFootText: { fontSize: 11, lineHeight: 15 },
  scrollRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  chipOuter: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingLeft: 5,
    paddingRight: 10,
    paddingVertical: 5,
    gap: 4,
  },
  chipMain: { flexDirection: 'row', alignItems: 'center', gap: 6 },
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
  editIconBtn: { marginLeft: 2, paddingLeft: 2 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  addBtnText: { fontSize: 12, fontWeight: '700' },
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 28,
    gap: 10,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  colorRow: { flexDirection: 'row', gap: 10, marginTop: 2 },
  colorDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  deleteBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: { flex: 1, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  saveBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
