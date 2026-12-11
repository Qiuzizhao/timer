import assert from 'node:assert/strict';
import { parseUpdateManifest } from '../src/updates/updateManifest.ts';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
const { transpileModule, ModuleKind } = createRequire(import.meta.url)('typescript');
const clientModule = { exports: {} };
runInNewContext(transpileModule(readFileSync(new URL('../src/updates/updateClient.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ModuleKind.CommonJS },
}).outputText, {
  module: clientModule, exports: clientModule.exports, JSON, AbortController, fetch, setTimeout, clearTimeout,
  require: (name) => { assert.equal(name, './updateManifest'); return { parseUpdateManifest }; },
});
const { fetchUpdateManifest, shouldOfferUpdate } = clientModule.exports;
const valid = { packageName: 'com.qiuzizhao.timer', versionName: '1.0.10', versionCode: 15, apkUrl: 'https://updates.qiuzizhao.com/timer/releases/Timer-1.0.10-15.apk', sha256: 'a'.repeat(64), size: 45000000, notes: ['在线更新'] };
assert.deepEqual(parseUpdateManifest(valid), valid);
for (const patch of [{ packageName: 'other' }, { versionCode: 1.5 }, { size: 0 }, { size: 300000000 }, { sha256: 'no' }, { notes: 'wrong' }, { apkUrl: 'http://updates.qiuzizhao.com/timer/releases/a.apk' }, { apkUrl: 'https://other.com/timer/releases/a.apk' }, { apkUrl: 'https://updates.qiuzizhao.com/timer/../a.apk' }, { apkUrl: valid.apkUrl + '?redirect=evil' }, { apkUrl: 'https://user:pass@updates.qiuzizhao.com/timer/releases/a.apk' }]) {
  assert.throws(() => parseUpdateManifest({ ...valid, ...patch }));
}
assert.throws(() => parseUpdateManifest(null));
for (const apkUrl of [
  'https://updates.qiuzizhao.com/issue/releases/Issue.apk',
  'https://updates.qiuzizhao.com/timer/releases/../releases/a.apk',
  valid.apkUrl + '#fragment',
  'https://updates.qiuzizhao.com:8443/timer/releases/a.apk',
]) assert.throws(() => parseUpdateManifest({ ...valid, apkUrl }));
assert.equal(shouldOfferUpdate(valid, 14, false, null), true);
assert.equal(shouldOfferUpdate(valid, 15, true, null), false);
assert.equal(shouldOfferUpdate(valid, 16, true, null), false);
assert.equal(shouldOfferUpdate(valid, 14, false, '15'), false);
assert.equal(shouldOfferUpdate(valid, 14, true, '15'), true);
let request;
assert.deepEqual(await fetchUpdateManifest(async (url, options) => {
  request = { url, options };
  return new Response(JSON.stringify(valid));
}), valid);
assert.match(request.url, /^https:\/\/updates\.qiuzizhao\.com\/timer\/latest\.json\?t=\d+$/);
assert.equal(request.options.headers['Cache-Control'], 'no-cache');
await assert.rejects(fetchUpdateManifest(async () => new Response('', { status: 503 })));
await assert.rejects(fetchUpdateManifest(async () => new Response('<html>unavailable</html>')));
await assert.rejects(fetchUpdateManifest(async () => new Response('x'.repeat(65537))));
await assert.rejects(fetchUpdateManifest(async () => new Response(JSON.stringify({ ...valid, packageName: 'other' }))));
await assert.rejects(fetchUpdateManifest(async (_url, { signal }) => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => reject(new Error('request aborted')), { once: true });
}), 5), /request aborted/);
console.log('Update manifest validation passed: valid release and malformed/unsafe inputs.');
