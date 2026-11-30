import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { addDaysToDateStr, formatDateStr, isMedicationScheduledOnDate } from '@/db/shared';
import type { MedicationPlan, MedicationScheduleType } from '@/types/domain';

const ANDROID_CHANNEL_ID = 'medication-reminders';
const RECHECK_CHANNEL_ID = 'recheck-reminders';

let handlerConfigured = false;

export function configureNotifications(): void {
  if (Platform.OS === 'web' || handlerConfigured) return;
  handlerConfigured = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function ensureNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  configureNotifications();

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
      name: '用药提醒',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#0D9488',
    });
    await Notifications.setNotificationChannelAsync(RECHECK_CHANNEL_ID, {
      name: '复查提醒',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#0284C7',
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  if (existing.status === 'granted') return true;

  const requested = await Notifications.requestPermissionsAsync();
  return requested.status === 'granted';
}

export async function scheduleMedicationReminders(params: {
  medicationName: string;
  dosage: string;
  timesOfDay: string[];
  scheduleType?: MedicationScheduleType;
  intervalDays?: number;
  weekdays?: number[];
  cycleTakeDays?: number;
  cycleRestDays?: number;
  startDate?: string;
  endDate?: string | null;
}): Promise<string[]> {
  if (Platform.OS === 'web') return [];

  const granted = await ensureNotificationPermissions();
  if (!granted) return [];

  const scheduleType: MedicationScheduleType = params.scheduleType ?? 'daily';
  const ids: string[] = [];

  if (scheduleType === 'weekdays') {
    const validDays = [...(params.weekdays ?? [])].filter((d) => d >= 0 && d <= 6);
    for (const day of validDays) {
      for (const timeStr of params.timesOfDay) {
        const [hStr, mStr] = timeStr.split(':');
        const hour = Number.parseInt(hStr, 10);
        const minute = Number.parseInt(mStr, 10);
        if (Number.isNaN(hour) || Number.isNaN(minute)) continue;

        const id = await Notifications.scheduleNotificationAsync({
          content: {
            title: `用药提醒：${params.medicationName}`,
            body: `请按计划服用 ${params.dosage}（计划时间 ${timeStr}）`,
            sound: 'default',
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
            channelId: ANDROID_CHANNEL_ID,
            weekday: day + 1, // expo-notifications uses 1 = Sunday .. 7 = Saturday
            hour,
            minute,
          },
        });
        ids.push(id);
      }
    }
    return ids;
  }

  if (
    ((scheduleType === 'interval_days' && params.intervalDays && params.intervalDays >= 2) ||
      scheduleType === 'cycle_days') &&
    params.startDate
  ) {
    const todayStr = formatDateStr();
    const mockPlan: MedicationPlan = {
      id: 'tmp',
      name: params.medicationName,
      dosage: params.dosage,
      frequencyLabel: '',
      timesOfDay: params.timesOfDay,
      scheduleType,
      intervalDays: params.intervalDays,
      weekdays: [],
      cycleTakeDays: params.cycleTakeDays,
      cycleRestDays: params.cycleRestDays,
      reminderEnabled: true,
      notificationIds: [],
      startDate: params.startDate,
      endDate: params.endDate ?? null,
      note: '',
      active: true,
      createdAt: '',
    };

    const maxDatesToSchedule = 16;
    for (let offset = 0; offset < 45 && ids.length < maxDatesToSchedule; offset++) {
      const targetDateStr = addDaysToDateStr(todayStr, offset);
      if (!targetDateStr || !isMedicationScheduledOnDate(mockPlan, targetDateStr)) continue;
      const [yStr, moStr, dStr] = targetDateStr.split('-');
      const year = Number(yStr);
      const month = Number(moStr);
      const day = Number(dStr);

      for (const timeStr of params.timesOfDay) {
        if (ids.length >= maxDatesToSchedule) break;
        const [hStr, mStr] = timeStr.split(':');
        const hour = Number.parseInt(hStr, 10);
        const minute = Number.parseInt(mStr, 10);
        if (Number.isNaN(hour) || Number.isNaN(minute)) continue;
        const targetDate = new Date(year, month - 1, day, hour, minute, 0, 0);
        if (targetDate.getTime() <= Date.now()) continue;

        const id = await Notifications.scheduleNotificationAsync({
          content: {
            title: `用药提醒：${params.medicationName}`,
            body: `今日应服 ${params.dosage}（计划时间 ${timeStr}）`,
            sound: 'default',
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: targetDate,
            channelId: Platform.OS === 'android' ? ANDROID_CHANNEL_ID : undefined,
          },
        });
        ids.push(id);
      }
    }
    return ids;
  }

  for (const timeStr of params.timesOfDay) {
    const [hStr, mStr] = timeStr.split(':');
    const hour = Number.parseInt(hStr, 10);
    const minute = Number.parseInt(mStr, 10);
    if (Number.isNaN(hour) || Number.isNaN(minute)) continue;

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: `用药提醒：${params.medicationName}`,
        body: `请按计划服用 ${params.dosage}（计划时间 ${timeStr}）`,
        sound: 'default',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        channelId: ANDROID_CHANNEL_ID,
        hour,
        minute,
      },
    });
    ids.push(id);
  }

  return ids;
}

export async function cancelMedicationReminders(notificationIds: string[]): Promise<void> {
  if (Platform.OS === 'web' || notificationIds.length === 0) return;
  await Promise.all(
    notificationIds.map((id) =>
      Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined)
    )
  );
}

export async function scheduleMedicationStockReminder(params: {
  medicationName: string;
  alertDateStr: string;
  daysLeftAtAlert: number;
  stockUnit: string;
  timeStr?: string;
}): Promise<string | null> {
  if (Platform.OS === 'web') return null;

  const dateMatch = params.alertDateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = (params.timeStr ?? '09:00').trim().match(/^(\d{2}):(\d{2})$/);
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour > 23 || minute > 59) return null;

  const target = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    target.getFullYear() !== year ||
    target.getMonth() !== month - 1 ||
    target.getDate() !== day ||
    target.getTime() <= Date.now()
  ) {
    return null;
  }

  const granted = await ensureNotificationPermissions();
  if (!granted) return null;

  const cleanName = params.medicationName.trim() || '药品';
  const daysText = params.daysLeftAtAlert > 0 ? `约 ${params.daysLeftAtAlert} 天` : '即将';

  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: `备药提醒：「${cleanName}」余量不足`,
      body: `按当前用量推算，「${cleanName}」剩余用量仅够服用${daysText}，请及时复诊开药或补充库存。`,
      sound: 'default',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: target,
      channelId: Platform.OS === 'android' ? ANDROID_CHANNEL_ID : undefined,
    },
  });
  return id;
}

export async function scheduleRecheckReminder(params: {
  title: string;
  dateStr: string;
  timeStr?: string;
  advanceDays?: number;
  note?: string;
}): Promise<string | null> {
  if (Platform.OS === 'web') return null;

  const dateMatch = params.dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = (params.timeStr ?? '08:30').trim().match(/^(\d{2}):(\d{2})$/);
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour > 23 || minute > 59) return null;

  const target = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    target.getFullYear() !== year ||
    target.getMonth() !== month - 1 ||
    target.getDate() !== day
  ) {
    return null;
  }

  const adv =
    typeof params.advanceDays === 'number' && Number.isFinite(params.advanceDays)
      ? Math.max(0, Math.round(params.advanceDays))
      : 0;
  if (adv > 0) {
    target.setDate(target.getDate() - adv);
  }
  if (target.getTime() <= Date.now()) {
    return null;
  }

  const granted = await ensureNotificationPermissions();
  if (!granted) return null;

  const cleanTitle = params.title.trim() || '定期复查';
  const cleanNote = params.note?.trim() ?? '';
  const bodyPrefix =
    adv > 0
      ? `${params.dateStr}（${adv} 天后）计划复查「${cleanTitle}」`
      : `今天（${params.dateStr}）计划复查「${cleanTitle}」`;
  const body = cleanNote ? `${bodyPrefix}，注意：${cleanNote}` : `${bodyPrefix}，请按时安排检查。`;

  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: adv > 0 ? `复查提前提醒：${cleanTitle}` : `复查提醒：${cleanTitle}`,
      body,
      sound: 'default',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: target,
      channelId: Platform.OS === 'android' ? RECHECK_CHANNEL_ID : undefined,
    },
  });
  return id;
}

export async function cancelRecheckReminder(
  notificationId: string | null | undefined
): Promise<void> {
  if (Platform.OS === 'web' || !notificationId) return;
  await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => undefined);
}
