import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const ANDROID_CHANNEL_ID = 'medication-reminders';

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
