(() => {
  window.setupTimerRemote = function ({ version, readTimer, applyCommand }) {
    if (version !== 3 || !window.isSecureContext || !window.connectTimerRemote || !/^https?:$/.test(location.protocol)) return;
    const button = document.getElementById('remoteToggle');
    const dialog = document.getElementById('remoteDialog');
    const status = document.getElementById('remoteStatus');
    const expiry = document.getElementById('remoteExpiry');
    const qr = document.getElementById('remoteQr');
    const renew = document.getElementById('remoteRenew');
    const endButton = document.getElementById('remoteEnd');
    const processed = new Map();
    let connection;
    let key;
    let paired = false;
    let phoneOnline = false;
    let codeTimer;
    let lastState;
    let error;
    let needsRefresh = false;

    function show(text, canRenew = false) {
      status.textContent = text;
      qr.hidden = true;
      qr.removeAttribute('src');
      expiry.hidden = true;
      renew.hidden = !canRenew;
      clearInterval(codeTimer);
    }

    function sync(result, force = false) {
      if (!phoneOnline) return;
      const { deadline, ...state } = readTimer();
      const identity = JSON.stringify([
        state.phase, deadline ?? state.remainingMs, state.durationMs, state.canSubtract, state.casting,
        state.startClock, state.endClock
      ]);
      if (!result && !force && identity === lastState) return;
      const now = state.phase === 'running' ? connection.relayTime() : null;
      if (state.phase === 'running' && now === null) {
        connection.reconnect();
        return;
      }
      state.endsAtRelayMs = now === null ? null : now + state.remainingMs;
      if (connection.send({ type: 'state', state, ...result })) lastState = identity;
    }

    function showCode(message) {
      show('请用手机相机扫描二维码。', true);
      if (!message.qr || !message.expiresIn) {
        show('二维码已过期，请重新生成。', true);
        return;
      }
      qr.src = 'data:image/svg+xml;base64,' + message.qr;
      qr.hidden = false;
      expiry.hidden = false;
      const expires = Date.now() + message.expiresIn * 1000;
      function update() {
        const seconds = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
        if (!seconds) show('二维码已过期，请重新生成。', true);
        else expiry.textContent = `二维码 ${seconds} 秒后失效`;
      }
      codeTimer = setInterval(update, 1000);
      update();
    }

    function setPeer(connected) {
      phoneOnline = connected;
      button.dataset.connected = String(connected);
      if (connected) paired = true;
      if (paired) show(connected ? '手机已连接，可以操作这台电脑上的计时器。' : '手机连接中断，正在等待重连。');
      if (connected) sync(undefined, true);
    }

    function stop(text, refresh = false) {
      connection?.close();
      connection = null;
      key = null;
      paired = false;
      phoneOnline = false;
      lastState = null;
      error = null;
      needsRefresh = refresh;
      renew.textContent = refresh ? '刷新网页' : '重新生成';
      processed.clear();
      button.dataset.connected = 'false';
      endButton.hidden = true;
      show(text, true);
    }

    function connect() {
      show('正在连接遥控服务…');
      endButton.hidden = false;
      connection = window.connectTimerRemote({
        hello: () => key ? { type: 'host', key } : { type: 'create' },
        receive(message) {
          if (message.type === 'error') {
            error = message.code;
          } else if (message.type === 'ready') {
            key = message.key;
            paired = message.phone !== 'waiting';
            setPeer(message.phone === 'connected');
          } else if (message.type === 'code') {
            showCode(message);
          } else if (message.type === 'peer') {
            setPeer(message.connected);
          } else if (message.type === 'command') {
            let outcome = processed.get(message.id);
            if (!outcome) {
              const clock = connection.clockBounds();
              if (!clock || clock.latest >= message.expiresAt) outcome = 'expired';
              else outcome = applyCommand(message.action) ? 'applied' : 'unchanged';
              processed.set(message.id, outcome);
              if (processed.size > 128) processed.delete(processed.keys().next().value);
            }
            sync({ ack: message.id, outcome });
          }
        },
        disconnected(terminal) {
          if (terminal) {
            const notices = {
              busy: '配对会话已满，请结束暂时不用的遥控会话，或稍后再试。',
              upgrade: '网页版本已更新，请刷新后再试。',
            };
            stop(notices[error] || '遥控已结束，请重新生成二维码。', error === 'upgrade');
            return;
          }
          phoneOnline = false;
          button.dataset.connected = 'false';
          show('连接中断，正在重新连接…');
        }
      });
    }

    button.hidden = false;
    button.addEventListener('click', () => {
      dialog.showModal();
      if (!connection && !needsRefresh) connect();
    });
    renew.addEventListener('click', () => {
      if (needsRefresh) location.reload();
      else if (connection) connection.send({ type: 'renew' });
      else connect();
    });
    endButton.addEventListener('click', () => {
      connection?.send({ type: 'end' });
      stop('遥控已结束。');
      dialog.close();
    });
    window.addEventListener('pagehide', event => {
      if (!event.persisted) {
        connection?.send({ type: 'end' });
        connection?.close();
      }
    });
    return { sync };
  };
})();
