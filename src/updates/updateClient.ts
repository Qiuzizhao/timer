import { parseUpdateManifest, type UpdateManifest } from './updateManifest';

export const UPDATE_MANIFEST_URL = 'https://updates.qiuzizhao.com/timer/latest.json';

export async function fetchUpdateManifest(fetchImpl: typeof fetch = fetch, timeoutMs = 12000): Promise<UpdateManifest> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${UPDATE_MANIFEST_URL}?t=${Date.now()}`, {
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) throw new Error('暂时无法连接更新服务，请稍后重试');
    const text = await response.text();
    if (text.length > 65536) throw new Error('更新信息过大，请稍后重试');
    return parseUpdateManifest(JSON.parse(text));
  } finally {
    clearTimeout(timeout);
  }
}

export function shouldOfferUpdate(next: UpdateManifest, installedCode: number, manual: boolean, skippedCode: string | null) {
  return next.versionCode > installedCode && (manual || String(next.versionCode) !== skippedCode);
}
