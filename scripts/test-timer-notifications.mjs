import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const { outputText } = ts.transpileModule(await readFile('src/features/daily/timer/notifications.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});

function loadNotifications(platform, permissions) {
  const channels = new Map();
  const scheduled = new Map([['timer-end', {}], ['unrelated', {}]]);
  const notifications = {
    AndroidImportance: { DEFAULT: 3, HIGH: 4 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationHandler() {},
    async setNotificationChannelAsync(id, config) { channels.set(id, config); },
    getPermissionsAsync: () => permissions,
    async getAllScheduledNotificationsAsync() {
      return Array.from(scheduled.keys(), identifier => ({ identifier }));
    },
    async cancelScheduledNotificationAsync(id) { scheduled.delete(id); },
    async scheduleNotificationAsync(request) { scheduled.set(request.identifier, request); },
  };
  const imports = {
    'react-native': { Platform: { OS: platform } },
    'expo-notifications': notifications,
    './foreground': { hasNativeTimerForeground: platform === 'android' },
  };
  const exports = {};
  runInNewContext(outputText, { exports, require: (name) => imports[name] });
  exports.configureNotificationHandling();
  return { ...exports, channels, scheduled };
}

const endsAt = new Date(Date.now() + 300_000);
const id = `timer-end-${endsAt.getTime()}`;

for (const platform of ['android', 'ios']) {
  const timer = loadNotifications(platform, Promise.resolve({ granted: true }));
  await timer.scheduleEndNotification(endsAt, true);
  assert.equal(timer.scheduled.get(id).content.sound, 'default');
  assert.equal(timer.scheduled.has('timer-end'), false, 'a new timer clears the legacy schedule');
  assert.equal(timer.scheduled.has('unrelated'), true);

  await timer.scheduleEndNotification(endsAt, false);
  assert.equal(timer.scheduled.get(id).content.sound, false, 'muting updates the current alarm');
  assert.equal(timer.scheduled.get(id).trigger.channelId, 'timer-silent');
  if (platform === 'android') {
    assert.equal(timer.channels.get('timer-silent').sound, null);
    assert.equal(timer.channels.get('timer-silent').enableVibrate, false);
  }

  const later = new Date(endsAt.getTime() + 60_000);
  await timer.scheduleEndNotification(later, true);
  assert.equal(timer.scheduled.has(id), false, 'moving the deadline cancels the old alarm');
  assert.equal(timer.scheduled.get(`timer-end-${later.getTime()}`).content.sound, 'default');
  await timer.cancelEndNotification();
  assert.deepEqual([...timer.scheduled.keys()], ['unrelated']);
}

let grantPermissions;
const permissions = new Promise(resolve => { grantPermissions = resolve; });
const timer = loadNotifications('android', permissions);
const audible = timer.scheduleEndNotification(endsAt, true);
const silent = timer.scheduleEndNotification(endsAt, false);
await timer.cancelEndNotification();
grantPermissions({ granted: true });
await Promise.all([audible, silent]);
assert.deepEqual([...timer.scheduled.keys()], ['unrelated'], 'pausing during authorization must leave no alarm');

console.log('timer notification checks passed');
