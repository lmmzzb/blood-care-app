import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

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

interface ProfileEditorModalProps {
  visible: boolean;
  editingProfile: MemberProfile | null;
  profileCount: number;
  activeProfileId: string;
  onClose: () => void;
  onSaved: (saved: MemberProfile) => void;
  onDeleted: (deletedId: string, nextActiveId: string) => void;
  onError?: (message: string) => void;
}

const RELATION_PRESETS = ['本人', '配偶', '爸爸', '妈妈', '孩子', '其他'];

function ProfileEditorForm({
  editingProfile,
  profileCount,
  activeProfileId,
  onClose,
  onSaved,
  onDeleted,
  onError,
}: Omit<ProfileEditorModalProps, 'visible'>) {
  const palette = useAppPalette();
  const [name, setName] = useState(editingProfile?.name ?? '');
  const [relation, setRelation] = useState(editingProfile ? editingProfile.relation : '配偶');
  const [avatarColor, setAvatarColor] = useState(
    editingProfile?.avatarColor ||
      PROFILE_AVATAR_COLORS[profileCount % PROFILE_AVATAR_COLORS.length]
  );
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSave = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setNameError('请输入成员姓名或称呼');
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    try {
      const saved = await saveProfile({
        id: editingProfile?.id,
        name: cleanName,
        relation: relation.trim(),
        avatarColor,
      });
      await setActiveProfileId(saved.id);
      onSaved(saved);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '保存成员档案失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!editingProfile || editingProfile.id === DEFAULT_PROFILE_ID || submitting) return;
    setSubmitting(true);
    try {
      await deleteProfile(editingProfile.id);
      const nextId = activeProfileId === editingProfile.id ? DEFAULT_PROFILE_ID : activeProfileId;
      await setActiveProfileId(nextId);
      onDeleted(editingProfile.id, nextId);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '删除成员档案失败');
    } finally {
      setSubmitting(false);
    }
  };

  const canDelete = Boolean(editingProfile && editingProfile.id !== DEFAULT_PROFILE_ID);

  return (
    <KeyboardModalContainer
      onBackdropPress={() => {
        if (!submitting) onClose();
      }}>
      <View style={[styles.modalCard, { backgroundColor: palette.card, maxHeight: '88%' }]}>
        <View style={styles.modalHeader}>
          <Text style={[styles.modalTitle, { color: palette.text }]}>
            {editingProfile ? '编辑家庭成员档案' : '新建家庭成员档案'}
          </Text>
          <Pressable
            onPress={() => {
              if (!submitting) onClose();
            }}
            hitSlop={8}>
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

          {canDelete && confirmDelete ? (
            <View
              style={[
                styles.deleteConfirmBox,
                { backgroundColor: palette.highSoft, borderColor: palette.high },
              ]}>
              <Text style={[styles.deleteConfirmText, { color: palette.high }]}>
                删除该成员将同时清除其名下的报告、用药计划和复查提醒，且不可恢复，确定继续吗？
              </Text>
              <View style={styles.deleteConfirmActions}>
                <Pressable
                  disabled={submitting}
                  onPress={() => setConfirmDelete(false)}
                  style={[
                    styles.smallBtn,
                    { backgroundColor: palette.card, borderColor: palette.border },
                  ]}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: palette.text }}>取消</Text>
                </Pressable>
                <Pressable
                  disabled={submitting}
                  onPress={() => void handleConfirmDelete()}
                  style={[
                    styles.smallBtn,
                    { backgroundColor: palette.high, borderColor: palette.high },
                  ]}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#FFFFFF' }}>
                    {submitting ? '正在删除...' : '确认删除成员'}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <View style={styles.actionRow}>
            {canDelete && !confirmDelete && (
              <Pressable
                disabled={submitting}
                onPress={() => setConfirmDelete(true)}
                style={[styles.deleteBtn, { borderColor: palette.high }]}>
                <Text style={{ color: palette.high, fontWeight: '700', fontSize: 13 }}>
                  删除成员
                </Text>
              </Pressable>
            )}
            <Pressable
              disabled={submitting}
              onPress={() => void handleSave()}
              style={[styles.saveBtn, { backgroundColor: palette.primary }]}>
              <Text style={styles.saveBtnText}>{submitting ? '正在保存...' : '保存档案'}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </KeyboardModalContainer>
  );
}

export function ProfileEditorModal({
  visible,
  editingProfile,
  profileCount,
  activeProfileId,
  onClose,
  onSaved,
  onDeleted,
  onError,
}: ProfileEditorModalProps) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {visible ? (
        <ProfileEditorForm
          key={`${editingProfile?.id ?? 'new'}-${profileCount}`}
          editingProfile={editingProfile}
          profileCount={profileCount}
          activeProfileId={activeProfileId}
          onClose={onClose}
          onSaved={onSaved}
          onDeleted={onDeleted}
          onError={onError}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  deleteConfirmBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
    marginTop: 4,
  },
  deleteConfirmText: { fontSize: 12, fontWeight: '700', lineHeight: 18 },
  deleteConfirmActions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
  smallBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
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
