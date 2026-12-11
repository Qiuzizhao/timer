import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, DeviceEventEmitter, Modal, NativeEventEmitter, NativeModules, Platform, Pressable, ScrollView, StyleSheet, Text, ToastAndroid, View } from 'react-native';

import { useTimer } from '@/src/features/daily/timer/TimerProvider';
import { useThemeColors } from '@/src/shared/theme';
import { fetchUpdateManifest } from './updateClient';
import type { UpdateManifest } from './updateManifest';

const native = Platform.OS === 'android' ? NativeModules.TimerUpdates : null;
export const androidInstalledVersion: { versionName: string; versionCode: number } | null = native
  ? { versionName: native.versionName, versionCode: native.versionCode } : null;
export function checkForAppUpdates() { DeviceEventEmitter.emit('TimerCheckForUpdates'); }
const skippedKey = '@timer/update-skipped-version';
let lastAutomaticCheck = 0;
const errorMessage = (error: unknown) => error && typeof error === 'object' && 'message' in error
  ? String(error.message) : '请稍后重试';

export function AndroidUpdates() {
  const { running } = useTimer();
  const runningRef = useRef(running);
  runningRef.current = running;
  const themeColors = useThemeColors();
  const [update, setUpdate] = useState<UpdateManifest | null>(null);
  const [phase, setPhase] = useState<'downloading' | 'ready' | 'failed'>('downloading');
  const [percent, setPercent] = useState(0);
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const [permissionNeeded, setPermissionNeeded] = useState(false);
  const checking = useRef(false);
  const busy = useRef(false);
  const installing = useRef(false);
  const cancelled = useRef(false);
  const ready = useRef<UpdateManifest | null>(null);
  const mounted = useRef(true);

  const showReady = useCallback(async (next: UpdateManifest, manual = false) => {
    const skipped = manual ? null : await AsyncStorage.getItem(skippedKey).catch(() => null);
    if (!mounted.current || AppState.currentState !== 'active') return;
    if (!manual && (runningRef.current || skipped === String(next.versionCode))) return;
    setExpanded(false);
    setVisible(true);
  }, []);

  const download = useCallback((next: UpdateManifest, manual: boolean) => {
    if (busy.current) return;
    busy.current = true;
    cancelled.current = false;
    ready.current = null;
    setUpdate(next);
    setPhase('downloading');
    setError('');
    setPercent(0);
    setPermissionNeeded(false);
    setExpanded(false);
    if (manual) setVisible(true);
    // Android owns the download. Closing this sheet or leaving the App keeps it running.
    void native.download(next.apkUrl, next.sha256, next.size, next.versionCode)
      .then(async () => {
        if (!mounted.current || cancelled.current) return;
        ready.current = next;
        setPhase('ready');
        await showReady(next, manual);
      })
      .catch((failure: unknown) => {
        if (!mounted.current) return;
        setPhase('failed');
        setError(errorMessage(failure));
        // Retry on the next foreground check. Automatic failures stay silent.
        lastAutomaticCheck = cancelled.current ? Date.now() : 0;
      })
      .finally(() => { busy.current = false; });
  }, [showReady]);

  const check = useCallback(async (manual: boolean) => {
    if (!native || installing.current) return;
    if (busy.current) {
      if (manual) setVisible(true);
      return;
    }
    if (checking.current) return;
    if (!manual && Date.now() - lastAutomaticCheck < 6 * 60 * 60 * 1000) return;
    checking.current = true;
    if (manual) ToastAndroid.show('正在检查更新…', ToastAndroid.SHORT);
    try {
      const next = await fetchUpdateManifest();
      if (!mounted.current) return;
      lastAutomaticCheck = Date.now();
      if (next.versionCode <= native.versionCode) {
        ready.current = null;
        if (manual) Alert.alert('检查更新', `当前已是最新版本 ${native.versionName}（${native.versionCode}）`);
        return;
      }
      // A completed download is checked and reused natively, including after an App restart.
      download(next, manual);
    } catch (failure) {
      if (manual && mounted.current) Alert.alert('检查更新失败', errorMessage(failure));
    } finally { checking.current = false; }
  }, [download]);

  useEffect(() => {
    if (!native) return;
    mounted.current = true;
    native.cleanup();
    const subscription = DeviceEventEmitter.addListener('TimerCheckForUpdates', () => void check(true));
    const progress = new NativeEventEmitter(native).addListener('TimerUpdateProgress', ({ received, total }) => {
      if (mounted.current) setPercent(total ? Math.min(100, Math.floor(received / total * 100)) : 0);
    });
    const timer = setTimeout(() => void check(false), 2000);
    const foreground = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      if (ready.current) void showReady(ready.current);
      void check(false);
    });
    return () => {
      mounted.current = false;
      clearTimeout(timer);
      subscription.remove();
      progress.remove();
      foreground.remove();
    };
  }, [check, showReady]);

  useEffect(() => {
    if (!running && ready.current) void showReady(ready.current);
  }, [running, showReady]);

  const install = async () => {
    if (!update || installing.current || phase !== 'ready' || AppState.currentState !== 'active') return;
    installing.current = true;
    try { setPermissionNeeded(!await native.install(update.versionCode)); }
    catch (failure) { Alert.alert('安装更新失败', errorMessage(failure)); }
    finally { installing.current = false; }
  };
  const dismiss = () => {
    setVisible(false);
    if (phase === 'ready' && update) {
      void AsyncStorage.setItem(skippedKey, String(update.versionCode)).catch(() => undefined);
    }
  };
  const cancel = () => {
    cancelled.current = true;
    native.cancelDownload();
    setVisible(false);
  };
  if (!native || !update) return null;
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={dismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{phase === 'ready' ? '安装包已下载' : phase === 'downloading' ? '正在后台下载' : '下载未完成'}</Text>
          <Text style={styles.subtitle}>v{update.versionName} · {(update.size / 1024 / 1024).toFixed(1)} MB</Text>
          {phase === 'downloading' && (
            <View style={styles.progress}>
              <ActivityIndicator size="small" color={themeColors.primary} />
              <Text style={styles.status}>已下载 {percent}% · 可以继续使用 App</Text>
            </View>
          )}
          {phase === 'failed' && <Text style={styles.status}>{error}</Text>}
          {phase === 'ready' && permissionNeeded && <Text style={styles.status}>允许 Timer 安装应用后，返回继续安装。</Text>}
          {!!update.notes.length && (
            <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={styles.detailsButton}>
              <Text style={styles.details}>{expanded ? '收起更新内容 ∧' : '查看更新内容 ∨'}</Text>
            </Pressable>
          )}
          {expanded && (
            <ScrollView style={styles.notes} contentContainerStyle={styles.notesContent}>
              {update.notes.map((note, index) => <Text key={index} style={styles.note}>• {note}</Text>)}
            </ScrollView>
          )}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={phase === 'downloading' ? cancel : dismiss} style={styles.button}>
              <Text style={styles.secondaryText}>{phase === 'downloading' ? '取消下载' : '稍后'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => {
              if (phase === 'downloading') dismiss();
              else if (phase === 'ready') void install();
              else download(update, true);
            }} style={[styles.button, { backgroundColor: themeColors.primary }]}>
              <Text style={styles.primaryText}>{phase === 'downloading' ? '后台下载' : phase === 'failed' ? '重试' : permissionNeeded ? '继续安装' : '立即安装'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', backgroundColor: '#0007', padding: 28 },
  card: { padding: 18, borderRadius: 16, backgroundColor: '#fff', maxWidth: 340, maxHeight: '70%', width: '100%', alignSelf: 'center' },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: '#171a21' },
  subtitle: { fontSize: 12, lineHeight: 18, marginTop: 4, color: '#677184' },
  detailsButton: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  details: { fontSize: 12, color: '#677184' },
  notes: { flexShrink: 1, maxHeight: 112 }, notesContent: { paddingBottom: 4 },
  note: { fontSize: 13, lineHeight: 20, marginBottom: 6, color: '#303949' },
  status: { fontSize: 12, lineHeight: 18, color: '#677184' },
  progress: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 10 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 },
  button: { paddingHorizontal: 16, minHeight: 40, justifyContent: 'center', borderRadius: 10 },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  secondaryText: { color: '#555e67', fontSize: 14 },
});
