import { RANK, type Board, type ServerMsg } from '../shared/protocol.ts';

/** 排行榜身份码：第一次用时随机生成，只存在这个浏览器里。清除网站数据就会丢，成绩也就从头开始 */
let key = '';
export function playerKey(): string {
  if (key) return key; const K = 'rm-player'; try { key = localStorage.getItem(K) ?? ''; } catch { /* 存储被禁用时只在这次有效 */ } if (/^[a-z0-9]{32}$/.test(key)) return key;
  key = Array.from(crypto.getRandomValues(new Uint8Array(64)).filter((b) => b < 252).slice(0, 32), (b) => (b % 36).toString(36)).join('').padEnd(32, '0'); try { localStorage.setItem(K, key); } catch { /* 同上 */ } return key;
}
/** 身份码放在请求头里，不进网址，免得留在代理日志里 */
export async function fetchBoard(): Promise<Board | null> {
  try { const r = await fetch('/leaderboard', { headers: { 'x-player': playerKey() }, cache: 'no-store', signal: AbortSignal.timeout(6000) }); return r.ok && r.headers.get('content-type')?.includes('json') ? ((await r.json()) as Board) : null; } catch { return null; }
}
export type RatedMsg = Extract<ServerMsg, { k: 'rated' }>;
/** 结算画面上那一行 */
export function ratedLine(m: RatedMsg, team: 0 | 1): string {
  if ('why' in m) return `${m.why}。`; const d = m.d[team], n = m.n[team]; return `等级分 ${m.r[team]}（${d > 0 ? '+' : ''}${d}）${n < RANK.need ? `，再打 ${RANK.need - n} 局就能上榜` : ''}`;
}
