import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { FieldErrorText, FormErrorSummary, FormLabel } from '@/components/FormFeedback';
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
}

const RELATION_PRESETS = ['本人', '配偶', '爸爸', '妈妈', '孩子', '其他'];

export function ProfileSwitcher({
  profiles,
  activeProfileId,
  onProfileChange,
}: ProfileSwitcherProps) {
  const palette = useAppPalette();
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

      <Modal visible={modalOpen} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                {editingId ? '编辑家庭成员档案' : '新建家庭成员档案'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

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
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginBottom: 2 },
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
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
