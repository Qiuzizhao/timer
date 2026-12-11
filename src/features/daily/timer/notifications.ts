import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { hasNativeTimerForeground } from './foreground';

const TIMER_CHANNEL_ID = 'timer';
const SILENT_TIMER_CHANNEL_ID = 'timer-silent';
const LEGACY_END_NOTIFICATION_ID = 'timer-end';
const END_NOTIFICATION_PREFIX = 'timer-end-';
// Let the live timer alert first. The Android service cancels its own backup only after playback starts.
const END_NOTIFICATION_DELAY_MS = Platform.OS === 'android' ? 1500 : 400;

let handlerConfigured = false;
let channelsReady = Promise.resolve();
let permissionRequest: Promise<boolean> | undefined;
let notificationRevision = 0;
let notificationQueue = Promise.resolve();
let scheduledEndId: string | undefined;
let clearedPreviousSchedules = false;

export function configureNotificationHandling() {
  if (Platform.OS === 'web' || handlerConfigured) return;
  handlerConfigured = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      // If the Android service didn't cancel this backup, allow it to alert.
      shouldShowBanner: hasNativeTimerForeground,
      shouldShowList: hasNativeTimerForeground,
      shouldPlaySound: hasNativeTimerForeground,
      shouldSetBadge: false,
    }),
  });

  if (Platform.OS === 'android') {
    channelsReady = Promise.all([
      Notifications.setNotificationChannelAsync(TIMER_CHANNEL_ID, {
        name: '计时器',
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [0, 250, 250, 250],
        enableVibrate: true,
      }),
      // Android channel audio persists independently of each notification's sound option.
      Notifications.setNotificationChannelAsync(SILENT_TIMER_CHANNEL_ID, {
        name: '计时器（静音）',
        importance: Notifications.AndroidImportance.DEFAULT,
        sound: null,
        enableVibrate: false,
      }),
    ]).then(() => undefined).catch(() => undefined);
  }
}

async function requestNotificationPermissions() {
  await channelsReady;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

function ensureNotificationPermissions() {
  permissionRequest ??= requestNotificationPermissions().catch(() => false).finally(() => {
    permissionRequest = undefined;
  });
  return permissionRequest;
}

async function cancelScheduledEnd() {
  try {
    if (!clearedPreviousSchedules) {
      // Clear timer reminders left by a previous app process when a new timer takes over.
      const requests = await Notifications.getAllScheduledNotificationsAsync();
      for (const { identifier } of requests) {
        if (identifier === LEGACY_END_NOTIFICATION_ID || identifier.startsWith(END_NOTIFICATION_PREFIX)) {
          await Notifications.cancelScheduledNotificationAsync(identifier);
        }
      }
      clearedPreviousSchedules = true;
    }
    if (scheduledEndId) {
      await Notifications.cancelScheduledNotificationAsync(scheduledEndId);
      scheduledEndId = undefined;
    }
  } catch {
    // A later update can retry the cancellation.
  }
}

export async function cancelEndNotification() {
  if (Platform.OS === 'web') return;
  ++notificationRevision;
  notificationQueue = notificationQueue.then(cancelScheduledEnd);
  await notificationQueue;
}

export async function scheduleEndNotification(endsAt: Date, soundEnabled: boolean) {
  if (Platform.OS === 'web') return;
  const revision = ++notificationRevision;
  // Serialize native writes, but let pause/reset cancel while permission is pending.
  notificationQueue = notificationQueue.then(cancelScheduledEnd);
  if (!await ensureNotificationPermissions() || revision !== notificationRevision) return;

  notificationQueue = notificationQueue.then(async () => {
    if (revision !== notificationRevision || Date.now() >= endsAt.getTime()) return;
    try {
      // The deadline in the identifier keeps an old service from cancelling a new timer's reminder.
      scheduledEndId = END_NOTIFICATION_PREFIX + endsAt.getTime();
      await Notifications.scheduleNotificationAsync({
        identifier: scheduledEndId,
        content: {
          title: '计时结束',
          body: '计时器时间到了',
          sound: soundEnabled ? 'default' : false,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(endsAt.getTime() + END_NOTIFICATION_DELAY_MS),
          channelId: soundEnabled ? TIMER_CHANNEL_ID : SILENT_TIMER_CHANNEL_ID,
        },
      });
    } catch {
      // The live timer can still alert if scheduling fails.
    }
  });
  await notificationQueue;
}
