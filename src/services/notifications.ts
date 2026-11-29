import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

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
}): Promise<string[]> {
  if (Platform.OS === 'web') return [];

  const granted = await ensureNotificationPermissions();
  if (!granted) return [];

  const ids: string[] = [];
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
