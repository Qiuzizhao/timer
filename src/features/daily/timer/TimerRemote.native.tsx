import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { Header, IconButton, Screen } from '@/src/shared/components';
import { colors, radius, spacing } from '@/src/shared/theme';
import { RemoteControls } from './RemoteControls';
import { parseTimerRemoteLink } from './remoteLink';
import { startRemoteSession, type RemoteView } from './remoteSession';

const connectingView: RemoteView = { status: '正在连接', online: false, pending: false, notice: '' };

export function TimerRemoteButton() {
  const [open, setOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [remoteLink, setRemoteLink] = useState<URL | null>(null);
  const [view, setView] = useState(connectingView);
  const session = useRef<ReturnType<typeof startRemoteSession> | null>(null);

  useEffect(() => {
    if (!remoteLink) return;
    const current = startRemoteSession(remoteLink, setView);
    session.current = current;
    return () => {
      current.close();
      session.current = null;
    };
  }, [remoteLink]);

  function close() {
    setOpen(false);
    setScanning(false);
  }

  function pair(link: URL) {
    if (remoteLink?.href !== link.href) {
      setView(connectingView);
      setRemoteLink(link);
    }
    setScanning(false);
  }

  return (
    <>
      <IconButton name="scan-outline" label="扫码遥控" transparent onPress={() => setOpen(true)} />
      {open && (
        <Modal animationType="slide" onRequestClose={close} statusBarTranslucent>
          <SafeAreaProvider>
            {remoteLink && !scanning ? (
              <RemoteControls
                view={view}
                send={(action) => session.current?.send(action)}
                onClose={close}
                onRescan={() => setScanning(true)}
              />
            ) : (
              <Screen>
                <Header
                  title="扫码遥控"
                  action={<IconButton name="close" label="关闭扫码遥控" transparent onPress={close} />}
                />
                <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.fill}>
                  <Scanner onScan={pair} />
                </SafeAreaView>
              </Screen>
            )}
          </SafeAreaProvider>
        </Modal>
      )}
    </>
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
