import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useAppPalette } from '@/constants/palette';
import {
  deleteMedication,
  formatDateStr,
  getLogsForDate,
  listMedications,
  saveMedication,
  toggleDoseLog,
} from '@/db/database';
import {
  cancelMedicationReminders,
  scheduleMedicationReminders,
} from '@/services/notifications';
import type { MedicationLog, MedicationPlan } from '@/types/domain';

const PRESET_TIMES = ['07:30', '08:00', '08:30', '12:00', '18:00', '20:00', '22:00'];

export default function MedicationsScreen() {
  const palette = useAppPalette();
  const [tab, setTab] = useState<'today' | 'plans'>('today');
  const [plans, setPlans] = useState<MedicationPlan[]>([]);
  const [logs, setLogs] = useState<MedicationLog[]>([]);
  const [modalVisible, setModalVisible] = useState(false);

  // Modal form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [existingNotifIds, setExistingNotifIds] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [dosage, setDosage] = useState('1片');
  const [frequencyLabel, setFrequencyLabel] = useState('每日两次');
  const [timesOfDay, setTimesOfDay] = useState<string[]>(['08:00', '20:00']);
  const [customTime, setCustomTime] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [note, setNote] = useState('');

  const todayStr = formatDateStr();

  const loadAll = useCallback(async () => {
    const [medList, todayLogs] = await Promise.all([
      listMedications(),
      getLogsForDate(todayStr),
    ]);
    setPlans(medList);
    setLogs(todayLogs);
  }, [todayStr]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const openAddModal = () => {
    setEditingId(null);
    setExistingNotifIds([]);
    setName('');
    setDosage('1片');
    setFrequencyLabel('每日两次');
    setTimesOfDay(['08:00', '20:00']);
    setCustomTime('');
    setReminderEnabled(Platform.OS !== 'web');
    setNote('');
    setModalVisible(true);
  };

  const openEditModal = (plan: MedicationPlan) => {
    setEditingId(plan.id);
    setExistingNotifIds(plan.notificationIds);
    setName(plan.name);
    setDosage(plan.dosage);
    setFrequencyLabel(plan.frequencyLabel);
    setTimesOfDay(plan.timesOfDay);
    setCustomTime('');
    setReminderEnabled(plan.reminderEnabled);
    setNote(plan.note);
    setModalVisible(true);
  };

  const toggleTimeChip = (time: string) => {
    setTimesOfDay((prev) => {
      if (prev.includes(time)) {
        return prev.length > 1 ? prev.filter((t) => t !== time) : prev;
      }
      return [...prev, time].sort();
    });
  };

  const addCustomTime = () => {
    const clean = customTime.trim();
    if (!/^\d{2}:\d{2}$/.test(clean)) {
      Alert.alert('时间格式提示', '请按 HH:mm 格式输入，例如 09:30');
      return;
    }
    const [h, m] = clean.split(':').map(Number);
    if (h > 23 || m > 59) {
      Alert.alert('时间无效', '请输入 00:00 到 23:59 之间的时间');
      return;
    }
    if (!timesOfDay.includes(clean)) {
      setTimesOfDay((prev) => [...prev, clean].sort());
    }
    setCustomTime('');
  };

  const handleSavePlan = async () => {
    if (!name.trim()) {
      Alert.alert('提示', '请填写药品名称');
      return;
    }
    if (timesOfDay.length === 0) {
      Alert.alert('提示', '请至少选择一个服药时间点');
      return;
    }

    await cancelMedicationReminders(existingNotifIds);

    let newNotificationIds: string[] = [];
    if (reminderEnabled && Platform.OS !== 'web') {
      newNotificationIds = await scheduleMedicationReminders({
        medicationName: name.trim(),
        dosage: dosage.trim() || '按医嘱',
        timesOfDay,
      });
    }

    await saveMedication({
      id: editingId ?? undefined,
      name: name.trim(),
      dosage: dosage.trim() || '1次',
      frequencyLabel: frequencyLabel.trim() || `每日 ${timesOfDay.length} 次`,
      timesOfDay,
      reminderEnabled: reminderEnabled && newNotificationIds.length > 0,
      notificationIds: newNotificationIds,
      startDate: todayStr,
      endDate: null,
      note: note.trim(),
      active: true,
    });

    if (reminderEnabled && Platform.OS !== 'web' && newNotificationIds.length === 0) {
      Alert.alert('已保存计划', '未获得系统通知权限，因此定时提醒未生效，可在系统设置中开启通知权限。');
    }

    setModalVisible(false);
    await loadAll();
  };

  const handleToggleActive = async (plan: MedicationPlan) => {
    const nextActive = !plan.active;
    let notificationIds = plan.notificationIds;
    if (!nextActive) {
      await cancelMedicationReminders(plan.notificationIds);
      notificationIds = [];
    } else if (plan.reminderEnabled && Platform.OS !== 'web') {
      notificationIds = await scheduleMedicationReminders({
        medicationName: plan.name,
        dosage: plan.dosage,
        timesOfDay: plan.timesOfDay,
      });
    }
    await saveMedication({ ...plan, active: nextActive, notificationIds });
    await loadAll();
  };

  const handleDeletePlan = (plan: MedicationPlan) => {
    const doDelete = async () => {
      await cancelMedicationReminders(plan.notificationIds);
      await deleteMedication(plan.id);
      await loadAll();
    };
    if (Platform.OS === 'web') {
      doDelete();
      return;
    }
    Alert.alert('删除用药计划', `确定删除「${plan.name}」吗？相关打卡记录也会一并清除。`, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: doDelete },
    ]);
  };

  const logSet = new Set(logs.map((l) => `${l.planId}_${l.scheduledTime}`));
  const todaySlots = plans
    .filter((p) => p.active)
    .flatMap((p) =>
      p.timesOfDay.map((t) => ({
        plan: p,
        time: t,
        taken: logSet.has(`${p.id}_${t}`),
      }))
    )
    .sort((a, b) => a.time.localeCompare(b.time));

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {/* Top Switch + Add Button */}
      <View style={styles.topBar}>
        <View style={[styles.segmentWrap, { backgroundColor: palette.cardAlt }]}>
          <Pressable
            onPress={() => setTab('today')}
            style={[
              styles.segmentBtn,
              tab === 'today' && { backgroundColor: palette.card },
            ]}>
            <Text
              style={[
                styles.segmentText,
                { color: tab === 'today' ? palette.primary : palette.textSecondary },
              ]}>
              今日打卡 ({todaySlots.filter((s) => s.taken).length}/{todaySlots.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('plans')}
            style={[
              styles.segmentBtn,
              tab === 'plans' && { backgroundColor: palette.card },
            ]}>
            <Text
              style={[
                styles.segmentText,
                { color: tab === 'plans' ? palette.primary : palette.textSecondary },
              ]}>
              用药计划 ({plans.length})
            </Text>
          </Pressable>
        </View>

        <Pressable
          onPress={openAddModal}
          style={[styles.addBtn, { backgroundColor: palette.primary }]}>
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.addBtnText}>新增</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {tab === 'today' ? (
          todaySlots.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Ionicons name="medkit-outline" size={38} color={palette.textMuted} />
              <Text style={[styles.emptyTitle, { color: palette.text }]}>今日暂无待服药记录</Text>
              <Text style={[styles.emptySub, { color: palette.textMuted }]}>
                点击右上角「+ 新增」添加医嘱用药，即可每日打卡与定时提醒。
              </Text>
            </View>
          ) : (
            todaySlots.map((slot) => (
              <Pressable
                key={`${slot.plan.id}_${slot.time}`}
                onPress={async () => {
                  await toggleDoseLog(slot.plan.id, todayStr, slot.time);
                  await loadAll();
                }}
                style={[
                  styles.doseCard,
                  {
                    backgroundColor: slot.taken ? palette.normalSoft : palette.card,
                    borderColor: slot.taken ? palette.normal : palette.border,
                  },
                ]}>
                <View style={styles.timeBadge}>
                  <Text style={[styles.timeText, { color: palette.primary }]}>{slot.time}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.medName,
                      {
                        color: palette.text,
                        textDecorationLine: slot.taken ? 'line-through' : 'none',
                      },
                    ]}>
                    {slot.plan.name}
                  </Text>
                  <Text style={[styles.medSub, { color: palette.textSecondary }]}>
                    {slot.plan.dosage} · {slot.plan.frequencyLabel}
                  </Text>
                  {slot.plan.note ? (
                    <Text style={[styles.medNote, { color: palette.textMuted }]}>
                      {slot.plan.note}
                    </Text>
                  ) : null}
                </View>
                <Ionicons
                  name={slot.taken ? 'checkmark-circle' : 'ellipse-outline'}
                  size={28}
                  color={slot.taken ? palette.normal : palette.textMuted}
                />
              </Pressable>
            ))
          )
        ) : plans.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>暂无用药计划</Text>
          </View>
        ) : (
          plans.map((plan) => (
            <View
              key={plan.id}
              style={[
                styles.planCard,
                {
                  backgroundColor: palette.card,
                  borderColor: palette.border,
                  opacity: plan.active ? 1 : 0.65,
                },
              ]}>
              <View style={styles.planTop}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.medName, { color: palette.text }]}>{plan.name}</Text>
                  <Text style={[styles.medSub, { color: palette.textSecondary }]}>
                    {plan.dosage} · {plan.frequencyLabel}
                  </Text>
                </View>
                <Switch
                  value={plan.active}
                  onValueChange={() => handleToggleActive(plan)}
                  trackColor={{ false: palette.border, true: palette.primary }}
                />
              </View>

              <View style={styles.timesRow}>
                {plan.timesOfDay.map((t) => (
                  <View key={t} style={[styles.timeChip, { backgroundColor: palette.primarySurface }]}>
                    <Ionicons name="time-outline" size={13} color={palette.primary} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primaryDark }}>
                      {t}
                    </Text>
                  </View>
                ))}
                {plan.reminderEnabled && (
                  <View style={[styles.timeChip, { backgroundColor: palette.infoSoft }]}>
                    <Ionicons name="notifications-outline" size={13} color={palette.info} />
                    <Text style={{ fontSize: 11, fontWeight: '600', color: palette.info }}>
                      系统提醒已开
                    </Text>
                  </View>
                )}
              </View>

              {plan.note ? (
                <Text style={[styles.medNote, { color: palette.textSecondary }]}>
                  注意事项：{plan.note}
                </Text>
              ) : null}

              <View style={[styles.planActions, { borderTopColor: palette.border }]}>
                <Pressable onPress={() => openEditModal(plan)} style={styles.planActionBtn}>
                  <Ionicons name="create-outline" size={16} color={palette.primary} />
                  <Text style={{ fontSize: 13, color: palette.primary, fontWeight: '600' }}>
                    编辑
                  </Text>
                </Pressable>
                <Pressable onPress={() => handleDeletePlan(plan)} style={styles.planActionBtn}>
                  <Ionicons name="trash-outline" size={16} color={palette.high} />
                  <Text style={{ fontSize: 13, color: palette.high, fontWeight: '600' }}>
                    删除
                  </Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Add / Edit Medication Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>
                {editingId ? '编辑用药计划' : '新增用药计划'}
              </Text>
              <Pressable onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={24} color={palette.textSecondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalBody}>
              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>药品名称 *</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="例如：琥珀酸亚铁片、叶酸片"
                placeholderTextColor={palette.textMuted}
                style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>每次剂量</Text>
                  <TextInput
                    value={dosage}
                    onChangeText={setDosage}
                    placeholder="1片 (0.1g)"
                    placeholderTextColor={palette.textMuted}
                    style={[styles.input, { color: palette.text, borderColor: palette.border }]}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>频次说明</Text>
                  <TextInput
                    value={frequencyLabel}
                    onChangeText={setFrequencyLabel}
                    placeholder="每日两次·饭后"
                    placeholderTextColor={palette.textMuted}
                    style={[styles.input, { color: palette.text, borderColor: palette.border }]}
                  />
                </View>
              </View>

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                服药时间点（可多选）
              </Text>
              <View style={styles.presetGrid}>
                {Array.from(new Set([...PRESET_TIMES, ...timesOfDay]))
                  .sort()
                  .map((t) => {
                    const selected = timesOfDay.includes(t);
                    return (
                      <Pressable
                        key={t}
                        onPress={() => toggleTimeChip(t)}
                        style={[
                          styles.presetChip,
                          {
                            backgroundColor: selected ? palette.primary : palette.cardAlt,
                            borderColor: selected ? palette.primary : palette.border,
                          },
                        ]}>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '600',
                            color: selected ? '#FFFFFF' : palette.text,
                          }}>
                          {t}
                        </Text>
                      </Pressable>
                    );
                  })}
              </View>

              <View style={styles.customTimeRow}>
                <TextInput
                  value={customTime}
                  onChangeText={setCustomTime}
                  placeholder="自定义 HH:mm 如 14:30"
                  placeholderTextColor={palette.textMuted}
                  style={[styles.input, { flex: 1, color: palette.text, borderColor: palette.border }]}
                />
                <Pressable
                  onPress={addCustomTime}
                  style={[styles.addTimeBtn, { backgroundColor: palette.primarySoft }]}>
                  <Text style={{ color: palette.primaryDark, fontWeight: '700', fontSize: 13 }}>
                    添加时间
                  </Text>
                </Pressable>
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchLabel, { color: palette.text }]}>开启每日本地提醒</Text>
                  <Text style={[styles.switchSub, { color: palette.textMuted }]}>
                    {Platform.OS === 'web'
                      ? 'Web 预览不支持系统推送，手机端可用'
                      : '到点将通过手机系统通知提醒服药'}
                  </Text>
                </View>
                <Switch
                  value={reminderEnabled}
                  onValueChange={setReminderEnabled}
                  trackColor={{ false: palette.border, true: palette.primary }}
                />
              </View>

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>医嘱备注</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="例如：饭后半小时温水送服"
                placeholderTextColor={palette.textMuted}
                multiline
                style={[
                  styles.input,
                  { color: palette.text, borderColor: palette.border, minHeight: 68, textAlignVertical: 'top' },
                ]}
              />

              <Pressable
                onPress={handleSavePlan}
                style={[styles.saveBtn, { backgroundColor: palette.primary }]}>
                <Text style={styles.saveBtnText}>保存用药计划</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    paddingBottom: 8,
    gap: 10,
  },
  segmentWrap: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  segmentText: { fontSize: 13, fontWeight: '700' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  content: { padding: 16, paddingTop: 8, gap: 10, paddingBottom: 32 },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 20 },
  doseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  timeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(13, 148, 136, 0.1)',
  },
  timeText: { fontSize: 14, fontWeight: '800' },
  medName: { fontSize: 15, fontWeight: '700' },
  medSub: { fontSize: 12, marginTop: 2 },
  medNote: { fontSize: 12, marginTop: 4 },
  planCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  planTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  timesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  timeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  planActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 18,
    borderTopWidth: 1,
    paddingTop: 10,
  },
  planActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '88%',
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalBody: { gap: 10, paddingBottom: 24 },
  fieldLabel: { fontSize: 12, fontWeight: '700', marginTop: 4 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  twoCol: { flexDirection: 'row', gap: 10 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  customTimeRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  addTimeBtn: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  switchLabel: { fontSize: 14, fontWeight: '700' },
  switchSub: { fontSize: 12, marginTop: 2 },
  saveBtn: {
    marginTop: 10,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
