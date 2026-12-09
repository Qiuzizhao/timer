export function connectTimerRemote(options: {
  openSocket: () => WebSocket;
  isOnline?: () => boolean;
  hello: () => Record<string, unknown>;
  receive: (message: unknown) => void;
  disconnected: (terminal: boolean, code: number) => void;
}): {
  send: (message: Record<string, unknown>) => boolean;
  reconnect: () => void;
  offline: () => void;
  clockBounds: () => { earliest: number; latest: number } | null;
  relayTime: () => number | null;
  close: () => void;
};
