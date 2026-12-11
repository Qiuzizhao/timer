import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { remoteRemainingMs, type RemoteAction, type RemoteView } from './remoteSession';

// Match the light and dark palettes in timer-web/remote/phone.css.
const palette = {
  light: {
    background: '#f8f9fa', face: '#fff', text: '#1a1a1a', secondary: '#555e67', border: '#e4e7eb',
    gold: '#b8860b', track: '#f3e9ce', button: '#946908', buttonText: '#fff',
    online: '#276242', onlineBackground: '#e9f4ec', connectionBackground: '#e9ecef',
  },
  dark: {
    background: '#14171d', face: '#1c2028', text: '#f5f7fa', secondary: '#abb4bf', border: '#353a44',
    gold: '#edba48', track: '#423722', button: '#efbf55', buttonText: '#201807',
    online: '#8bdbad', onlineBackground: '#233a2d', connectionBackground: '#303742',
  },
};

const phaseLabels = {
  ready: ['等待开始', '开始'],
  running: ['运行中', '暂停'],
  paused: ['已暂停', '继续'],
  finished: ['时间到', '重新开始'],
};

export function RemoteControls({ view, send, onClose, onRescan }: {
  view: RemoteView;
  send: (action: RemoteAction) => void;
  onClose: () => void;
  onRescan: () => void;
}) {
  const dark = useColorScheme() === 'dark';
  const colors = dark ? palette.dark : palette.light;
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const dialSize = Math.max(0, Math.min(226, width - left - right - 32));
  // The Android camera dialog keeps the activity's dark status bar icons.
  const lightSystemBars = Platform.OS === 'android' || !dark;
  const [, redraw] = useState(0);
  const { snapshot, deadline } = view;

  useEffect(() => {
    if (deadline === undefined) return;
    const clock = setInterval(() => {
      const now = performance.now();
      redraw(now);
      if (now >= deadline) clearInterval(clock);
    }, 200);
    return () => clearInterval(clock);
  }, [deadline]);

  const remaining = remoteRemainingMs(view);
  const seconds = Math.ceil(remaining / 1000);
  const hours = Math.floor(seconds / 3600);
  const pad = (value: number) => String(value).padStart(2, '0');
  const time = `${hours ? `${pad(hours)}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  const progress = snapshot?.durationMs ? Math.min(1, remaining / snapshot.durationMs) : 0;
  const [phase, action] = snapshot ? phaseLabels[snapshot.phase] : ['', '开始'];
  const running = snapshot?.phase === 'running';
  const disabled = !view.online || view.pending;
  const toggleDisabled = disabled || (!snapshot?.durationMs && !remaining);
  const casting = snapshot?.casting === true;
  const castDisabled = disabled || snapshot?.casting !== false;
  const notice = view.notice || (view.online && snapshot?.casting === undefined
    ? '请更新电脑网页和遥控服务后使用大屏模式。' : '');
  const statusColor = view.online ? colors.online : colors.secondary;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: lightSystemBars ? palette.light.background : colors.background }]}>
      <StatusBar style={lightSystemBars ? 'dark' : 'light'} />
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.page}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.button }]}>◴ 手机遥控</Text>
            <View style={[styles.connection, { backgroundColor: view.online ? colors.onlineBackground : colors.connectionBackground }]}>
              <View style={[styles.dot, { backgroundColor: statusColor }]} />
              <Text accessibilityLiveRegion="polite" style={[styles.connectionText, { color: statusColor }]}>{view.status}</Text>
            </View>
          </View>
          <View style={[styles.dial, { width: dialSize, height: dialSize }]}>
            <ProgressRing progress={progress} colors={colors} />
            <Text style={[styles.caption, { color: colors.secondary }]}>剩余时间</Text>
            <Text
              accessibilityRole="timer"
              accessibilityLabel={`剩余时间 ${snapshot ? time : '等待同步'}`}
              style={[styles.time, hours > 0 && styles.timeWithHours, { color: colors.text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {snapshot ? time : '--:--'}
            </Text>
            <Text accessibilityLiveRegion="polite" style={[styles.caption, { color: colors.secondary }]}>{phase}</Text>
          </View>
          <Text style={[styles.schedule, { color: colors.secondary }]}>
            开始 <Text style={styles.clock}>{snapshot?.startClock?.slice(0, 5) ?? '--:--'}</Text>
            {' · 预计结束 '}<Text style={styles.clock}>{snapshot?.endClock?.slice(0, 5) ?? '--:--'}</Text>
          </Text>
          <View style={styles.actions}>
            <MinuteButton
              amount="−1"
              label="减少一分钟"
              colors={colors}
              disabled={disabled || !snapshot?.canSubtract}
              onPress={() => send('subtract')}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={action}
              accessibilityState={{ disabled: toggleDisabled }}
              disabled={toggleDisabled}
              onPress={() => send(running ? 'pause' : 'start')}
              style={({ pressed }) => [styles.control, styles.toggle, { backgroundColor: colors.button },
                toggleDisabled ? styles.disabled : pressed && styles.pressed]}
            >
              <Text style={[styles.actionText, { color: colors.buttonText }]}>{running ? 'Ⅱ' : '▷'}</Text>
              <Text style={[styles.actionText, { color: colors.buttonText }]}>{action}</Text>
            </Pressable>
            <MinuteButton
              amount="+1"
              label="增加一分钟"
              colors={colors}
              disabled={disabled}
              onPress={() => send('add')}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={casting ? '已进入大屏模式' : '大屏模式'}
            accessibilityState={{ disabled: castDisabled }}
            disabled={castDisabled}
            onPress={() => send('cast')}
            style={({ pressed }) => [styles.castAction, { backgroundColor: colors.face, borderColor: colors.border },
              castDisabled && !casting ? styles.disabled : pressed && styles.pressed]}
          >
            <Text style={[styles.actionText, { color: colors.button }]}>⛶ {casting ? '已进入大屏模式' : '大屏模式'}</Text>
          </Pressable>
          {!!notice && (
            <Text accessibilityLiveRegion="polite" style={[styles.notice, { color: colors.secondary }]}>{notice}</Text>
          )}
          <View style={styles.footer}>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.footerButton}>
              <Text style={[styles.footerText, { color: colors.secondary }]}>返回计时器</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onRescan} style={styles.footerButton}>
              <Text style={[styles.footerText, { color: colors.secondary }]}>重新扫码</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ProgressRing({ progress, colors }: { progress: number; colors: typeof palette.light }) {
  // Paint the shorter arc so the join between the two halves stays solid.
  const showTrack = progress > 0.5;
  const angle = (showTrack ? progress - 1 : progress) * 360;
  const clipSide = showTrack ? styles.left : styles.right;
  const fillSide = showTrack ? styles.right : styles.left;

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.ring, { backgroundColor: showTrack ? colors.gold : colors.track }]}
    >
      <View style={[styles.half, clipSide]}>
        <View style={[styles.disc, clipSide, { transform: [{ rotate: `${angle}deg` }] }]}>
          <View style={[styles.half, fillSide, { backgroundColor: showTrack ? colors.track : colors.gold }]} />
        </View>
      </View>
      <View style={[styles.face, { backgroundColor: colors.face }]} />
    </View>
  );
}

function MinuteButton({ amount, label, colors, disabled, onPress }: {
  amount: string;
  label: string;
  colors: typeof palette.light;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.control, styles.minute, { backgroundColor: colors.face, borderColor: colors.border },
        disabled ? styles.disabled : pressed && styles.pressed]}
    >
      <Text style={[styles.amount, { color: colors.text }]}>{amount}</Text>
      <Text style={[styles.unit, { color: colors.secondary }]}>分钟</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  page: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 408,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 18, fontWeight: '700', includeFontPadding: false, flexShrink: 1 },
  connection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 100,
    paddingHorizontal: 9,
    paddingVertical: 6,
    flexShrink: 1,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  connectionText: { fontSize: 12, fontWeight: '600', includeFontPadding: false, flexShrink: 1 },
  dial: {
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 34,
    marginBottom: 22,
    paddingHorizontal: 14,
    gap: 7,
  },
  ring: { borderRadius: 113, overflow: 'hidden' },
  half: { position: 'absolute', top: 0, bottom: 0, width: '50%', overflow: 'hidden' },
  disc: { position: 'absolute', top: 0, bottom: 0, width: '200%' },
  left: { left: 0 },
  right: { right: 0 },
  face: { position: 'absolute', top: 7, right: 7, bottom: 7, left: 7, borderRadius: 106 },
  caption: { fontSize: 13, minHeight: 16, fontWeight: '500', includeFontPadding: false, textAlign: 'center' },
  time: {
    fontSize: 54, lineHeight: 58, fontWeight: '700', letterSpacing: -2.16,
    fontVariant: ['tabular-nums'], includeFontPadding: false,
  },
  timeWithHours: { fontSize: 37, lineHeight: 40, letterSpacing: -1.48 },
  schedule: { marginBottom: 22, textAlign: 'center', fontSize: 13, lineHeight: 20, includeFontPadding: false },
  clock: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 8 },
  castAction: {
    marginTop: 8,
    minHeight: 44,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
  },
  control: {
    flex: 1,
    minHeight: 60,
    paddingVertical: 7,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 14,
  },
  minute: { gap: 1 },
  toggle: { flex: 1.55, flexDirection: 'row', gap: 4 },
  actionText: { fontSize: 16, fontWeight: '700', includeFontPadding: false },
  amount: { fontSize: 21, lineHeight: 23, fontWeight: '700', includeFontPadding: false },
  unit: { fontSize: 12, fontWeight: '500', includeFontPadding: false },
  disabled: { opacity: 0.48 },
  pressed: { opacity: 0.94 },
  notice: { marginTop: 18, fontSize: 13, textAlign: 'center' },
  footer: { marginTop: 'auto', paddingTop: 20, flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  footerButton: { minHeight: 44, justifyContent: 'center' },
  footerText: { fontSize: 13, fontWeight: '500' },
});
