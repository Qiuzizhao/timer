import { randomUUID } from 'expo-crypto';
import { AppState } from 'react-native';

import { connectTimerRemote } from '@/timer-web/remote/connection';

export type RemoteAction = 'start' | 'pause' | 'add' | 'subtract' | 'cast';
type Phase = 'ready' | 'running' | 'paused' | 'finished';

type TimerSnapshot = {
  phase: Phase;
  remainingMs: number;
  durationMs: number;
  canSubtract: boolean;
  casting?: boolean;
  startClock?: string;
  endClock?: string;
  endsAtRelayMs: number | null;
};

export type RemoteView = {
  status: string;
  online: boolean;
  pending: boolean;
  notice: string;
  snapshot?: TimerSnapshot;
  deadline?: number;
};

const commandTimeoutMs = 4000;
// React Native accepts request headers as a third argument to the global WebSocket.
const NativeWebSocket = WebSocket as typeof WebSocket & {
  new (url: string, protocols: string[], options: { headers: Record<string, string> }): WebSocket;
};

export function remoteRemainingMs(view: RemoteView) {
  if (view.deadline !== undefined) return Math.max(0, view.deadline - performance.now());
  return view.snapshot?.remainingMs ?? 0;
}

function validSnapshot(value: unknown): value is TimerSnapshot {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<TimerSnapshot>;
  const validMs = (ms: unknown) => typeof ms === 'number' && Number.isSafeInteger(ms) && ms >= 0;
  const validClock = (clock: unknown) => clock === undefined ||
    (typeof clock === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(clock));
  return !!state.phase && ['ready', 'running', 'paused', 'finished'].includes(state.phase) &&
    validMs(state.remainingMs) && validMs(state.durationMs) && typeof state.canSubtract === 'boolean' &&
    (state.casting === undefined || typeof state.casting === 'boolean') &&
    validClock(state.startClock) && validClock(state.endClock) &&
    (state.phase === 'running' ? validMs(state.endsAtRelayMs) : state.endsAtRelayMs === null);
}

export function startRemoteSession(link: URL, update: (view: RemoteView) => void) {
  const pair = link.hash.slice('#pair='.length);
  const room = pair.split('.')[0];
  const key = `${room}.${randomUUID().replace(/-/g, '')}`;
  const endpoint = `${link.origin.replace('https:', 'wss:')}/timer/remote/ws`;
  let foreground = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
  let paired = false;
  let error: unknown;
  let feedback = '';
  let pendingId: string | undefined;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let view: RemoteView = { status: '正在连接', online: false, pending: false, notice: '' };

  function publish(patch: Partial<RemoteView>) {
    view = { ...view, ...patch };
    update(view);
  }

  function clearPending() {
    clearTimeout(pendingTimer);
    pendingId = undefined;
  }

  function waitForComputer(status: string, notice = '') {
    clearPending();
    publish({
      status,
      notice,
      online: false,
      pending: false,
      snapshot: view.snapshot && { ...view.snapshot, remainingMs: remoteRemainingMs(view) },
      deadline: undefined,
    });
  }

  function acknowledge(id: unknown, outcome: unknown) {
    if (!pendingId || id !== pendingId) return;
    clearPending();
    feedback = outcome === 'expired' ? '操作已过期，请重试。' :
      outcome === 'unchanged' ? '电脑上的计时状态已变化，请查看当前时间。' : '';
    publish({ notice: feedback, pending: false });
  }

  const connection = connectTimerRemote({
    openSocket: () => new NativeWebSocket(endpoint, [], { headers: { Origin: link.origin } }),
    isOnline: () => foreground,
    hello: () => paired ? { type: 'phone', key } : { type: 'pair', key: pair, phoneKey: key },
    receive(data) {
      if (!data || typeof data !== 'object') return;
      const message = data as Record<string, unknown>;
      switch (message.type) {
        case 'error':
          error = message.code;
          break;
        case 'ready':
          paired = true;
          waitForComputer(message.host ? '正在同步' : '电脑已断开', message.host ? '' : '等待电脑重新连接…');
          break;
        case 'peer':
          waitForComputer(message.connected ? '正在同步' : '电脑已断开',
            message.connected ? '' : '等待电脑重新连接…');
          break;
        case 'state': {
          if (!validSnapshot(message.state)) return;
          const { endsAtRelayMs } = message.state;
          const now = connection.relayTime();
          if (endsAtRelayMs !== null && now === null) {
            connection.reconnect();
            return;
          }
          acknowledge(message.ack, message.outcome);
          publish({
            status: '电脑已连接',
            online: true,
            notice: feedback,
            snapshot: message.state,
            deadline: endsAtRelayMs === null || now === null ? undefined : performance.now() + endsAtRelayMs - now,
          });
          break;
        }
        case 'result':
          acknowledge(message.id, message.outcome);
          break;
        case 'pong': {
          const end = view.snapshot?.endsAtRelayMs;
          const now = connection.relayTime();
          if (view.online && typeof end === 'number' && now !== null) {
            publish({ deadline: performance.now() + end - now });
          }
          break;
        }
      }
    },
    disconnected(terminal, code) {
      if (!terminal) {
        waitForComputer('连接中断', '正在重新连接电脑…');
        return;
      }
      if (error === 'upgrade') {
        waitForComputer('版本不兼容', '请更新 App 或刷新大屏，再重新扫码。');
      } else {
        const status = error === 'expired' ? '二维码已失效' : code === 4001 ? '连接已替换' : '遥控已结束';
        waitForComputer(status, '请在电脑重新生成二维码。');
      }
    },
  });

  const appState = AppState.addEventListener('change', state => {
    if (state === 'active') {
      // Reconnect using the event even if the cached AppState has not caught up.
      foreground = true;
      connection.reconnect();
    } else if (state === 'background') {
      foreground = false;
      connection.offline();
    }
  });

  return {
    send(action: RemoteAction) {
      if (!view.online || pendingId) return;
      const id = randomUUID();
      const clock = connection.clockBounds();
      if (!clock || !connection.send({ type: 'command', action, id, expiresAt: clock.earliest + commandTimeoutMs })) {
        connection.reconnect();
        return;
      }
      pendingId = id;
      pendingTimer = setTimeout(() => {
        feedback = '上一条操作未确认，请以当前时间为准。';
        connection.reconnect();
      }, commandTimeoutMs);
      feedback = '';
      publish({ notice: '', pending: true });
    },
    close() {
      appState.remove();
      clearPending();
      connection.close();
    },
  };
}
