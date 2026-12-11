import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, DeviceEventEmitter, Modal, NativeEventEmitter, NativeModules, Platform, Pressable, ScrollView, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { useThemeColors } from '@/src/shared/theme';
import type { UpdateManifest } from './updateManifest';
import { fetchUpdateManifest, shouldOfferUpdate } from './updateClient';
import { useTimer } from '@/src/features/daily/timer/TimerProvider';

const native = Platform.OS === 'android' ? NativeModules.TimerUpdates : null;
export const androidInstalledVersion: { versionName: string; versionCode: number } | null = native ? { versionName: native.versionName, versionCode: native.versionCode } : null;
export function checkForAppUpdates() { DeviceEventEmitter.emit('TimerCheckForUpdates'); }
const skippedKey = '@timer/update-skipped-version';
let lastAutomaticCheck = 0;
const errorMessage = (error: unknown) => error && typeof error === 'object' && 'message' in error ? String(error.message) : '请稍后重试';

export function AndroidUpdates() {
  const { running } = useTimer();
  const runningRef = useRef(running);
  runningRef.current = running;
  const themeColors = useThemeColors();
  const [update, setUpdate] = useState<UpdateManifest | null>(null);
  const [phase, setPhase] = useState<'available' | 'downloading' | 'ready'>('available');
  const [percent, setPercent] = useState(0);
  const [visible, setVisible] = useState(false);
  const [permissionNeeded, setPermissionNeeded] = useState(false);
  const checking = useRef(false);
  const busy = useRef(false);
  const installing = useRef(false);
  const cancelRequested = useRef(false);
  const check = useCallback(async (manual: boolean) => {
    if (!native || checking.current || busy.current || installing.current) return;
    if (!manual && runningRef.current) return;
    if (!manual && Date.now() - lastAutomaticCheck < 6 * 60 * 60 * 1000) return;
    checking.current = true;
    if (manual) ToastAndroid.show('正在检查更新…', ToastAndroid.SHORT);
    try {
      const next = await fetchUpdateManifest();
      lastAutomaticCheck = Date.now();
      if (next.versionCode <= native.versionCode) {
        if (manual) Alert.alert('检查更新', `当前已是最新版本 ${native.versionName}（${native.versionCode}）`);
        return;
      }
      const skipped = manual ? null : await AsyncStorage.getItem(skippedKey);
      if (!manual && (runningRef.current || AppState.currentState !== 'active')) return;
      if (!shouldOfferUpdate(next, native.versionCode, manual, skipped)) return;
      setUpdate(next); setPhase('available'); setPermissionNeeded(false); setVisible(true);
    } catch (error) {
      if (manual) Alert.alert('检查更新失败', errorMessage(error));
    } finally { checking.current = false; }
  }, []);
  useEffect(() => {
    if (!native) return;
    const subscription = DeviceEventEmitter.addListener('TimerCheckForUpdates', () => void check(true));
    const progress = new NativeEventEmitter(native).addListener('TimerUpdateProgress', ({ received, total }) => {
      setPercent(total ? Math.min(100, Math.floor(received / total * 100)) : 0);
    });
    const timer = setTimeout(() => void check(false), 2000);
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') void check(false);
    });
    return () => { clearTimeout(timer); subscription.remove(); progress.remove(); foreground.remove(); };
  }, [check]);
  const install = async () => {
    if (!update || installing.current || cancelRequested.current) return;
    installing.current = true;
    try { setPermissionNeeded(!await native.install(update.versionCode)); }
    catch (error) { Alert.alert('安装更新失败', errorMessage(error)); }
    finally { installing.current = false; }
  };
  const download = async () => {
    if (!update || busy.current) return;
    busy.current = true; cancelRequested.current = false; setPhase('downloading'); setPercent(0);
    try {
      await native.download(update.apkUrl, update.sha256, update.size, update.versionCode);
      if (cancelRequested.current) return;
      setPhase('ready'); await install();
    } catch (error) {
      if ((error as { code?: string })?.code !== 'CANCELLED') Alert.alert('下载更新失败', errorMessage(error));
      setPhase('available');
    } finally { busy.current = false; }
  };
  const dismiss = () => {
    if (phase === 'downloading') { cancelRequested.current = true; native.cancelDownload(); setVisible(false); return; }
    setVisible(false);
    if (update) void AsyncStorage.setItem(skippedKey, String(update.versionCode)).catch(() => undefined);
  };
  if (!native || !update) return null;
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={dismiss}>
      <View style={styles.backdrop}><View style={styles.card}>
        <Text style={styles.title}>发现新版本 {update.versionName}</Text>
        <Text style={styles.subtitle}>{(update.size / 1024 / 1024).toFixed(1)} MB</Text>
        <ScrollView style={styles.notes} contentContainerStyle={styles.notesContent}>
          {update.notes.map((note, index) => <Text key={index} style={styles.note}>• {note}</Text>)}
        </ScrollView>
        {phase === 'downloading' ? <View style={styles.progress}><ActivityIndicator /><Text>正在下载 {percent}%</Text></View> : null}
        {phase === 'ready' ? <Text style={styles.note}>{permissionNeeded ? '请允许 Timer 安装应用，返回后点击“继续安装”。' : '下载完成，可以安装更新。'}</Text> : null}
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={dismiss} style={styles.button}><Text>{phase === 'downloading' ? '取消下载' : '稍后'}</Text></Pressable>
          {phase !== 'downloading' ? <Pressable accessibilityRole="button" onPress={() => void (phase === 'ready' ? install() : download())} style={[styles.button, { backgroundColor: themeColors.primary }]}><Text style={styles.primaryText}>{phase === 'ready' ? '继续安装' : '立即更新'}</Text></Pressable> : null}
        </View>
      </View></View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', backgroundColor: '#0008', padding: 24 },
  card: { padding: 24, borderRadius: 20, backgroundColor: '#fff', maxWidth: 480, maxHeight: '90%', width: '100%', alignSelf: 'center' },
  notes: { flexShrink: 1 }, notesContent: { paddingBottom: 4 },
  title: { fontSize: 20, fontWeight: '700', color: '#171a21' }, subtitle: { marginTop: 8, marginBottom: 16, color: '#677184' },
  note: { fontSize: 15, lineHeight: 23, marginBottom: 10, color: '#303949' }, progress: { flexDirection: 'row', gap: 12, marginVertical: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 12 }, button: { paddingHorizontal: 20, paddingVertical: 13, borderRadius: 12 },
  primaryText: { color: '#fff', fontWeight: '600' },
});
