const pairFragment = /^#pair=[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{32,64}$/;

export function parseTimerRemoteLink(data: string): URL | null {
  try {
    const url = new URL(data.trim());
    if (url.protocol === 'https:' && !url.username && !url.password &&
        url.pathname === '/timer/remote/' && /^\?v=\d+$/.test(url.search) &&
        pairFragment.test(url.hash)) {
      return url;
    }
  } catch {
    return null;
  }
  return null;
}
