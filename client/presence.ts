import type { Stats } from '../shared/protocol.ts';

/** 在线人数：每个标签页用一个随机编号报到，不含任何个人信息。编号跟着标签页走，刷新不会多算一个人 */
const id = ((): string => {
  const KEY = 'rm-tab'; let v = ''; try { v = sessionStorage.getItem(KEY) ?? ''; } catch { /* 存储被禁用时每次用新的 */ } if (/^[a-z0-9]{12}$/.test(v)) return v;
  v = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join(''); try { sessionStorage.setItem(KEY, v); } catch { /* 同上 */ } return v; // 局域网 http 页面没有 randomUUID
})();
export function watchStats(on: (s: Stats | null) => void, busy: () => boolean): void {
  const poll = async (): Promise<void> => {
    if (document.hidden && !busy()) return; // 切到后台又没在打，就不算在线
    try { const r = await fetch(`/stats?id=${id}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) }); on(r.ok && r.headers.get('content-type')?.includes('json') ? ((await r.json()) as Stats) : null); } catch { on(null); }
  };
  void poll(); setInterval(poll, 15_000); document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(); });
}
