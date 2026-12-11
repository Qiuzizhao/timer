import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(readFileSync('src/updates/AndroidUpdates.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const next = { versionCode: 11, versionName: '1.0.9', size: 100, sha256: 'a'.repeat(64), apkUrl: 'https://updates.qiuzizhao.com/timer/releases/Timer-1.0.9-11.apk', notes: ['更新内容'] };
const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
function fixture(running = false) {
  const slots = [], effects = [], events = new Map(), timers = [], storage = new Map();
  let index = 0, tree, scheduled = false, finish, installCount = 0, downloadCount = 0;
  const native = {
    versionCode: 10, versionName: '1.0.8', cleanup() {},
    download() { downloadCount++; return new Promise(resolve => { finish = resolve; }); },
    async install() { installCount++; return true; }, cancelDownload() {},
  };
  const schedule = () => {
    if (!scheduled) { scheduled = true; Promise.resolve().then(() => { scheduled = false; render(); }); }
  };
  const same = (a, b) => a?.length === b.length && b.every((value, i) => Object.is(value, a[i]));
  const hooks = {
    useState(initial) {
      const slot = index++; if (!(slot in slots)) slots[slot] = initial;
      return [slots[slot], value => {
        const next = typeof value === 'function' ? value(slots[slot]) : value;
        if (!Object.is(next, slots[slot])) { slots[slot] = next; schedule(); }
      }];
    },
    useRef(value) { const slot = index++; return slots[slot] ??= { current: value }; },
    useCallback(fn, deps) {
      const slot = index++;
      if (!same(slots[slot]?.deps, deps)) slots[slot] = { fn, deps };
      return slots[slot].fn;
    },
    useEffect(fn, deps) {
      const slot = index++;
      if (!same(slots[slot]?.deps, deps)) { slots[slot] = { deps }; effects.push(fn); }
    },
  };
  const app = { currentState: 'active', addEventListener(_, fn) { events.set('app-state', fn); return { remove() {} }; } };
  const runtime = {
    NativeModules: { TimerUpdates: native }, Platform: { OS: 'android' }, AppState: app,
    DeviceEventEmitter: { addListener(name, fn) { events.set(name, fn); return { remove() {} }; }, emit(name) { events.get(name)?.(); } },
    NativeEventEmitter: class { addListener() { return { remove() {} }; } },
    StyleSheet: { create: value => value }, ToastAndroid: { show() {} }, Alert: { alert() {} },
  };
  const exports = {};
  const modules = {
    react: hooks,
    'react-native': runtime,
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    '@react-native-async-storage/async-storage': { __esModule: true, default: { async getItem(key) { return storage.get(key) ?? null; }, async setItem(key, value) { storage.set(key, value); } } },
    '@/src/features/daily/timer/TimerProvider': { useTimer: () => ({ running }) },
    '@/src/shared/theme': { useThemeColors: () => ({ primary: '#f00' }) },
    './updateClient': { fetchUpdateManifest: async () => next },
  };
  runInNewContext(source, { exports, require: name => { assert(name in modules, name); return modules[name]; },
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {}, Date });
  function render() { index = 0; tree = exports.AndroidUpdates(); while (effects.length) effects.shift()(); }
  render();
  const visit = (node, text) => {
    if (node == null) return false;
    if (typeof node === 'string') return node.includes(text);
    if (Array.isArray(node)) return node.some(child => visit(child, text));
    return visit(node.props?.children, text);
  };
  function press(text, node) {
    if (!node || typeof node !== 'object') return false;
    if (node.props?.onPress && visit(node, text)) { node.props.onPress(); return true; }
    return [node.props?.children].flat().some(child => press(text, child));
  }
  return {
    async start() { timers.shift()(); await flush(); },
    async finish() { finish(); await flush(); },
    async manual() { exports.checkForAppUpdates(); await flush(); },
    async state(value) { app.currentState = value; events.get('app-state')(value); await flush(); },
    async running(value) { running = value; render(); await flush(); },
    async press(text) { assert(press(text, tree), text); await flush(); },
    visible: () => tree?.props.visible === true,
    downloads: () => downloadCount, installs: () => installCount,
  };
}
{
  const app = fixture(); await app.start();
  assert.equal(app.downloads(), 1, 'discovery automatically starts downloading');
  assert.equal(app.visible(), false, 'automatic downloading does not interrupt the user');
  await app.state('background'); await app.finish();
  assert.equal(app.visible(), false, 'background completion never opens a modal');
  assert.equal(app.installs(), 0, 'completion never starts installation automatically');
  await app.state('active'); assert.equal(app.visible(), true);
  await app.press('稍后'); assert.equal(app.visible(), false);
}
{
  const app = fixture(true); await app.start(); await app.finish();
  assert.equal(app.visible(), false, 'ready updates wait until the timer is stopped');
  await app.running(false); assert.equal(app.visible(), true);
  await app.press('立即安装'); assert.equal(app.installs(), 1);
}
{
  const app = fixture(); await app.start();
  // A manual check shows the existing task and never starts another download.
  // The download continues when its progress sheet is closed.
  await app.manual(); assert.equal(app.visible(), true);
  assert.equal(app.downloads(), 1);
  await app.press('后台下载'); assert.equal(app.visible(), false);
  await app.state('background'); await app.state('active');
  assert.equal(app.downloads(), 1);
  await app.finish(); assert.equal(app.visible(), true);
}
console.log('Background update behavior passed: silent download, deferred prompt, timer protection and explicit installation.');
