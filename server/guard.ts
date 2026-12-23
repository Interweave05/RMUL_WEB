/** 公网部署用的来源识别与限流。单机、局域网使用时默认值不会碍事。 */
import type { IncomingMessage } from 'node:http';

const num = (k: string, d: number) => { const v = Number(process.env[k]); return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d; };
export const CONFIG = {
  host: process.env.HOST || undefined,
  /** 前面有几层自己的反向代理。0 表示不信任 X-Forwarded-For */
  trustProxy: num('TRUST_PROXY', 0),
  maxRooms: num('MAX_ROOMS', 50), roomsPerIp: num('MAX_ROOMS_PER_IP', 10), connPerIp: num('MAX_CONN_PER_IP', 40), spectators: num('MAX_SPECTATORS', 8),
  idleMinutes: num('IDLE_MINUTES', 15), drainSeconds: num('DRAIN_SECONDS', 0),
  /** 额外允许的网页来源，逗号分隔；同源始终允许 */
  origins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
};

const one = (h: string | string[] | undefined) => (Array.isArray(h) ? h.join(',') : h ?? '');
const FORWARDED = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded', 'cf-connecting-ip'];
export const viaProxy = (req: IncomingMessage) => FORWARDED.some((h) => req.headers[h] !== undefined);
const loopback = (ip: string) => ip === '::1' || ip.startsWith('127.');
const peer = (req: IncomingMessage) => (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');

/** 客户端真实 IP。从右往左数第 trustProxy 个才是自己的代理写的，更左边的可以伪造 */
export function clientIp(req: IncomingMessage, trust = CONFIG.trustProxy): string {
  if (trust > 0) { const l = one(req.headers['x-forwarded-for']).split(',').map((s) => s.trim()).filter(Boolean); const ip = l[l.length - trust]; if (ip) return ip.replace(/^::ffff:/, ''); }
  return peer(req);
}
/** 限流用的键：IPv6 一户通常拿到整个 /64，按前缀算 */
export function ipKey(ip: string): string {
  if (!ip.includes(':')) return ip; const [a, b = ''] = ip.split('::'); const l = a.split(':').filter(Boolean), r = b.split(':').filter(Boolean);
  const full = ip.includes('::') ? [...l, ...Array<string>(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r] : l; return `${full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
const hostname = (h: string) => h.replace(/:\d+$/, '').toLowerCase();
/** 是不是在这台电脑上直接打开的页面：只有这时才返回局域网地址 */
export const isLocal = (req: IncomingMessage) => CONFIG.trustProxy === 0 && loopback(peer(req)) && !viaProxy(req) && ['localhost', '127.0.0.1', '[::1]'].includes(hostname(one(req.headers.host)));

const bare = (h: string) => h.toLowerCase().replace(/:(80|443)$/, '');
/** 浏览器会带 Origin：必须和访问的域名一致，防止别的网站借用这台服务器 */
export function originOk(req: IncomingMessage): boolean {
  const o = one(req.headers.origin); if (!o) return true; if (CONFIG.origins.includes(o)) return true;
  let host: string; try { host = new URL(o).host; } catch { return false; }
  const want = (CONFIG.trustProxy > 0 && one(req.headers['x-forwarded-host']).split(',')[0].trim()) || one(req.headers.host); return bare(host) === bare(want);
}

/** 令牌桶：最多攒 cap 次，每秒恢复 rate 次 */
export class Limiter {
  private m = new Map<string, { n: number; t: number }>(); private cap: number; private rate: number;
  constructor(cap: number, rate: number) { this.cap = cap; this.rate = rate; }
  private at(k: string, now: number): { n: number; t: number } { const e = this.m.get(k) ?? { n: this.cap, t: now }; e.n = Math.min(this.cap, e.n + ((now - e.t) / 1000) * this.rate); e.t = now; return e; }
  ok(k: string, now = Date.now()): boolean { return this.at(k, now).n >= 1; }
  take(k: string, now = Date.now()): boolean { const e = this.at(k, now); this.m.set(k, e); if (e.n < 1) return false; e.n--; return true; }
  sweep(now = Date.now()): void { for (const k of this.m.keys()) if (this.at(k, now).n >= this.cap) this.m.delete(k); }
  get size(): number { return this.m.size; }
}
