import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { Header, IconButton, Screen } from '@/src/shared/components';
import { colors, radius, spacing } from '@/src/shared/theme';
import { parseTimerRemoteLink } from './remoteLink';
import { remoteRemainingMs, startRemoteSession, type RemoteAction, type RemoteView } from './remoteSession';

const phaseLabels = {
  ready: ['等待开始', '开始'],
  running: ['运行中', '暂停'],
  paused: ['已暂停', '继续'],
  finished: ['时间到', '重新开始'],
};

export function TimerRemoteButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <IconButton name="scan-outline" label="扫码遥控" transparent onPress={() => setOpen(true)} />
      {open && <TimerRemoteModal onClose={() => setOpen(false)} />}
    </>
  );
}

function TimerRemoteModal({ onClose }: { onClose: () => void }) {
  const [remoteLink, setRemoteLink] = useState<URL | null>(null);

  return (
    <Modal animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>
        <Screen>
          <Header
            title={remoteLink ? '手机遥控' : '扫码遥控'}
            action={<IconButton name="close" label="关闭扫码遥控" transparent onPress={onClose} />}
            rightAction={remoteLink && (
              <IconButton name="scan-outline" label="重新扫码" transparent onPress={() => setRemoteLink(null)} />
            )}
          />
          <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.fill}>
            {remoteLink ? <RemoteControls link={remoteLink} /> : <Scanner onScan={setRemoteLink} />}
          </SafeAreaView>
        </Screen>
      </SafeAreaProvider>
    </Modal>
  );
}

function Scanner({ onScan }: { onScan: (link: URL) => void }) {
  const [permission, requestPermission, refreshPermission] = useCameraPermissions();
  const [permissionError, setPermissionError] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [invalidCode, setInvalidCode] = useState(false);
  const accepted = useRef(false);

  useEffect(() => {
    if (permission?.status === 'undetermined') {
      void requestPermission().catch(() => setPermissionError(true));
    }
  }, [permission?.status, requestPermission]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPermission().catch(() => setPermissionError(true));
    });
    return () => listener.remove();
  }, [refreshPermission]);

  if (!permission?.granted) {
    if (!permission && !permissionError) return <Loading />;

    const canAsk = permission?.canAskAgain ?? true;
    return (
      <Notice
        message={permissionError ? '无法获取相机权限，请重试。' : '开启相机权限后即可扫描手机遥控二维码。'}
        button={canAsk ? '允许使用相机' : '打开系统设置'}
        onPress={() => {
          setPermissionError(false);
          const action = canAsk ? requestPermission() : Linking.openSettings();
          void action.catch(() => setPermissionError(true));
        }}
      />
    );
  }

  if (cameraError) {
    return <Notice message="无法打开相机。" button="重试" onPress={() => setCameraError(false)} />;
  }

  return (
    <View style={styles.camera}>
      <CameraView
        style={StyleSheet.absoluteFill}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onMountError={() => setCameraError(true)}
        onBarcodeScanned={({ data }) => {
          if (accepted.current) return;
          const link = parseTimerRemoteLink(data);
          if (!link) {
            setInvalidCode(true);
            return;
          }
          accepted.current = true;
          onScan(link);
        }}
      />
      <View pointerEvents="none" style={styles.guide}>
        <View style={styles.scanFrame} />
        <Text style={styles.scanHint} accessibilityLiveRegion="polite">
          {invalidCode ? '请扫描计时器大屏上的手机遥控二维码' : '将手机遥控二维码放入框内'}
        </Text>
      </View>
    </View>
  );
}

function RemoteControls({ link }: { link: URL }) {
  const [view, setView] = useState<RemoteView>({ status: '正在连接', online: false, pending: false, notice: '' });
  const [, redraw] = useState(0);
  const session = useRef<ReturnType<typeof startRemoteSession> | null>(null);
  const { snapshot, deadline } = view;

  useEffect(() => {
    const current = startRemoteSession(link, setView);
    session.current = current;
    return () => {
      current.close();
      session.current = null;
    };
  }, [link]);

  useEffect(() => {
    if (deadline === undefined) return;
    const clock = setInterval(() => {
      const now = performance.now();
      redraw(now);
      if (now >= deadline) clearInterval(clock);
    }, 200);
    return () => clearInterval(clock);
  }, [deadline]);

  const seconds = Math.ceil(remoteRemainingMs(view) / 1000);
  const minutes = Math.floor(seconds / 60);
  const time = `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const [phase, action] = snapshot ? phaseLabels[snapshot.phase] : ['', '开始'];
  const disabled = !view.online || view.pending;
  const send = (command: RemoteAction) => session.current?.send(command);

  return (
    <ScrollView contentContainerStyle={styles.remote}>
      <Text accessibilityLiveRegion="polite" style={[styles.connection, view.online && styles.connected]}>
        {view.status}
      </Text>
      <View style={styles.dial}>
        <Text style={styles.caption}>大屏剩余时间</Text>
        <Text style={styles.time} numberOfLines={1} adjustsFontSizeToFit>{snapshot ? time : '--:--'}</Text>
        <Text style={styles.caption}>{phase}</Text>
      </View>
      <View style={styles.actions}>
        <RemoteButton label="−1 分钟" disabled={disabled || !snapshot?.canSubtract} onPress={() => send('subtract')} />
        <RemoteButton label={action} primary disabled={disabled || (!snapshot?.durationMs && seconds === 0)}
          onPress={() => send(snapshot?.phase === 'running' ? 'pause' : 'start')} />
        <RemoteButton label="+1 分钟" disabled={disabled} onPress={() => send('add')} />
      </View>
      {!!view.notice && <Text style={styles.noticeText} accessibilityLiveRegion="polite">{view.notice}</Text>}
    </ScrollView>
  );
}

function RemoteButton({ label, disabled, primary, onPress }: {
  label: string;
  disabled: boolean;
  primary?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={[styles.control, primary && styles.primaryControl, disabled && styles.disabled]}>
      <Text style={[styles.controlText, primary && styles.noticeButtonText]}>{label}</Text>
    </Pressable>
  );
}

function Loading() {
  return (
    <View style={styles.notice}>
      <ActivityIndicator color={colors.primary} accessibilityLabel="加载中" />
    </View>
  );
}

function Notice({ message, button, onPress }: { message: string; button: string; onPress: () => void }) {
  return (
    <View style={styles.notice}>
      <Text style={styles.noticeText}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={onPress} style={styles.noticeButton}>
        <Text style={styles.noticeButtonText}>{button}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  camera: { flex: 1, backgroundColor: '#101010' },
  remote: {
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxl,
    gap: spacing.xl,
  },
  connection: {
    color: colors.textSoft,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontWeight: '600',
  },
  connected: { color: '#276242', backgroundColor: colors.successSoft },
  dial: {
    width: 226,
    height: 226,
    borderRadius: 113,
    borderWidth: 6,
    borderColor: colors.primarySoft,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  caption: { color: colors.textSoft, fontSize: 14, minHeight: 20 },
  time: { color: colors.text, fontSize: 52, fontWeight: '700', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', width: '100%', maxWidth: 380, gap: spacing.sm },
  control: {
    flex: 1,
    minHeight: 54,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryControl: { flex: 1.5, backgroundColor: colors.primaryDark, borderColor: 'transparent' },
  controlText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  guide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  scanFrame: {
    width: '75%',
    maxWidth: 280,
    aspectRatio: 1,
    borderWidth: 2,
    borderColor: '#fff',
    borderRadius: radius.xxl,
  },
  scanHint: {
    color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    textAlign: 'center',
  },
  notice: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
  },
  noticeText: { color: colors.textSoft, fontSize: 16, textAlign: 'center' },
  noticeButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: colors.primaryDark,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
  },
  noticeButtonText: { color: '#fff', fontWeight: '600' },
});
