/**
 * 玩家自己写的自瞄。两种来源：网页里的脚本，或者玩家电脑上的程序（WebSocket，由网页去连）。
 * 代码只在玩家自己的电脑上跑，不经过服务器。程序拿到的是相机识别结果，和内置自瞄同样的误差和延迟，不是对手的真实位置。
 * 给程序什么、收什么，见 public/aim/guide.html，改了字段要同步改那一页。
 */
import { COVER_H, COVER_PARTS, FIELD_HALF } from '../shared/field.ts';
import type { Rules } from '../shared/rules.ts';
import * as S from '../shared/spec.ts';
import { CAMERA, type VisionConfig, type VisionFrame } from '../shared/vision.ts';
import { t } from './i18n.ts';

export interface ProgConfig { use: 'builtin' | 'script' | 'local'; /** 全自动：不用按右键，底盘也可以交给程序 */ auto: boolean; url: string }
export const DEFAULT_PROG: ProgConfig = { use: 'builtin', auto: false, url: 'ws://127.0.0.1:9600' };
export function cleanProg(v: unknown): ProgConfig { const s = (v && typeof v === 'object' ? v : {}) as Partial<ProgConfig>; return { use: s.use === 'script' || s.use === 'local' ? s.use : 'builtin', auto: s.auto === true, url: goodUrl(s.url) ? s.url! : DEFAULT_PROG.url }; }
export const goodUrl = (u: unknown): boolean => { try { return typeof u === 'string' && /^wss?:$/.test(new URL(u).protocol); } catch { return false; } };

/** 程序的一条指令。没给的字段沿用键鼠 */
export interface Cmd { yaw?: number; pitch?: number; fire: boolean; mx?: number; my?: number; spin?: boolean; boost?: boolean }
export function cleanCmd(v: unknown): Cmd {
  const s = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>, num = (k: string, m = Infinity) => (typeof s[k] === 'number' && Number.isFinite(s[k]) ? Math.min(m, Math.max(-m, s[k] as number)) : undefined), bit = (k: string) => (typeof s[k] === 'boolean' ? (s[k] as boolean) : undefined);
  return { yaw: num('yaw', 1e3), pitch: num('pitch', 2), fire: s.fire === true, mx: num('mx', 1), my: num('my', 1), spin: bit('spin'), boost: bit('boost') };
}

/** 开局信息：这一局不会变的参数。角度弧度，长度米，时间秒 */
export const openingInfo = (team: number, auto: boolean, muzzle: number, v: VisionConfig, r: Rules) => ({
  v: 1, team, auto, muzzle, camera: { rate: CAMERA.rate, latency: v.latency, noise: v.noise, fov: (v.fov * Math.PI) / 180, range: CAMERA.range },
  rules: { time: r.matchTime, hp: r.hp, ammo: r.ammo, heatLimit: r.heatLimit, heatPerShot: r.heatPerShot, cooling: r.cooling, fireRate: S.FIRE_RATE, muzzleLimit: r.muzzleLimit, minHitSpeed: r.minHitSpeed },
  robot: { pivotZ: S.PIVOT_Z, muzzle: S.MUZZLE, armorZ: S.ARMOR_Z, armorR: S.ARMOR_R, armorW: S.ARMOR_HW * 2, armorH: S.ARMOR_HH * 2, armorTilt: S.ARMOR_TILT, pitchMin: S.ELEV_MIN, pitchMax: S.ELEV_MAX },
  physics: { gravity: S.GRAVITY, drag: S.BALL_DRAG, spread: S.DISPERSION }, field: { half: FIELD_HALF, coverHeight: COVER_H, covers: COVER_PARTS.map((c) => c.pts) },
});

type Reply = { ready: true } | { cmd: unknown } | { err: string } | { log: string } | { fatal: string };
interface Link { hello(info: object): void; state(s: object): void; close(): void }
export type Status = 'off' | 'starting' | 'ready' | 'error';
/** 指令多久算过期；多久没回就再发一帧；脚本多久没回算死循环（毫秒） */
const STALE = 150, RESEND = 250, HANG = 1500;

export class Program {
  cfg: ProgConfig = DEFAULT_PROG; status: Status = 'off'; error = ''; logs: string[] = []; /** 一问一答的平均用时，毫秒 */ rtt = 0; /** 从发出状态到指令起作用，平均隔了多少比赛时间，秒。帧率低时会变大 */ delay = 1 / 60; onChange: () => void = () => {};
  /** 开局信息，由外面提供 */ info: () => object = () => ({}); frames: VisionFrame[] = [];
  private link: Link | null = null; private made = ''; private cmd: Cmd | null = null; private cmdAt = -1e9; private cmdT = 0; private sentT = 0; private next: { t: number; [k: string]: unknown } | null = null; private sentAt = 0; private waiting = false; private polls = 0; private dead = false; private boot: ReturnType<typeof setTimeout> | undefined; private code: () => string; private now: () => number; private open: (p: Program, code: string, on: (r: Reply) => void) => Link;
  constructor(code: () => string, open: (p: Program, code: string, on: (r: Reply) => void) => Link = openLink, now: () => number = () => performance.now()) { this.code = code; this.open = open; this.now = now; }
  get on(): boolean { return this.cfg.use !== 'builtin'; }
  /** 连上程序。来源、地址、代码都没变就沿用现有的 */
  start(force = false): void {
    const code = this.cfg.use === 'script' ? this.code() : '', key = `${this.cfg.use}|${this.cfg.use === 'local' ? this.cfg.url : code}`; if (!this.on) return this.stop(); if (this.link && key === this.made && !force) return;
    this.stop(); this.made = key; this.set('starting'); let link: Link | null = null; link = this.link = this.open(this, code, (r) => { if (this.link === link || !link) this.reply(r); }); this.arm(); link.hello(this.info());
  }
  /** 脚本最外层就死循环时，3 秒后停掉 */
  private arm(): void { clearTimeout(this.boot); if (this.cfg.use === 'script') this.boot = setTimeout(() => { if (this.status === 'starting') this.kill(t('脚本启动 3 秒没有反应，已经停掉，检查有没有死循环')); }, 3000); }
  private kill(why: string): void { this.link?.close(); this.link = null; this.cmd = null; this.waiting = false; this.set('error', why); }
  stop(): void { clearTimeout(this.boot); this.dead = false; this.link?.close(); this.link = null; this.cmd = null; this.waiting = false; this.frames = []; this.logs = []; this.set('off'); }
  /** 新的一局：把开局信息重新发一遍，脚本会从头执行，之前的跟踪状态清掉 */
  round(): void { this.cmd = null; this.waiting = false; this.frames = []; if (this.status === 'error' && this.cfg.use === 'script') this.start(true); else if (this.link) { if (this.cfg.use === 'script') { this.set('starting'); this.arm(); } this.link.hello(this.info()); } }
  private set(s: Status, error = ''): void { if (s === this.status && error === this.error) return; this.status = s; this.error = error; this.onChange(); }
  private reply(r: Reply): void {
    if ('log' in r) { this.logs.push(r.log.slice(0, 300)); if (this.logs.length > 40) this.logs.shift(); this.onChange(); return; }
    if ('ready' in r) { this.dead = this.waiting = false; this.set('ready'); return; }
    if ('fatal' in r) { this.dead = true; this.cmd = null; this.waiting = false; this.set('error', r.fatal); return; }
    if (this.waiting) { this.waiting = false; this.rtt += (this.now() - this.sentAt - this.rtt) * 0.1; }
    if ('err' in r) { this.cmd = null; this.set('error', r.err); return; } this.cmd = cleanCmd(r.cmd); this.cmdAt = this.now(); this.cmdT = this.sentT; this.set('ready');
  }
  /** 该不该发下一帧：上一帧有了回应就发 */
  private get due(): boolean {
    if (!this.link || this.dead || this.status === 'starting' || this.status === 'off') return false; if (!this.waiting) return true; const age = this.now() - this.sentAt; this.polls++;
    if (this.cfg.use === 'local') return age > RESEND;
    if (age > HANG && this.polls > 60) this.kill(t('脚本 1.5 秒没有返回，已经停掉，检查有没有死循环')); return false;
  }
  /** 每个仿真步都更新，flush 时只发最后一步的，这样指令最新鲜 */
  offer(s: { t: number; [k: string]: unknown }): void { this.next = s; }
  /** 主循环每画一帧调用一次 */
  flush(): void {
    const s = this.next; this.next = null; if (!s || !this.due) return;
    const frames = this.frames; this.frames = []; this.waiting = true; this.polls = 0; this.sentAt = this.now(); this.sentT = s.t; this.link!.state({ ...s, delay: this.delay, frames });
  }
  /** t 时刻该执行的指令，过期就当没有 */
  take(t: number): Cmd | null { const c = this.latest; if (c) this.delay += (Math.min(0.2, Math.max(0, t - this.cmdT)) - this.delay) * 0.02; return c; }
  private get latest(): Cmd | null { return this.cmd && this.now() - this.cmdAt < STALE ? this.cmd : null; }
  /** 比赛画面上的提示。active 表示正该由程序接管 */
  hint(active: boolean): string {
    if (this.status === 'error') return t('自瞄程序出错：{0}', this.error); if (this.status === 'starting') return this.cfg.use === 'local' ? t('没连上本地自瞄程序，正在重试') : t('自瞄脚本启动中');
    if (!active) return ''; const c = this.latest; return !c ? t('自瞄程序没有回应') : c.yaw === undefined && !this.cfg.auto ? t('自瞄程序没有给出目标') : '';
  }
}

const openLink = (p: Program, code: string, on: (r: Reply) => void): Link => (p.cfg.use === 'local' ? new LocalLink(p.cfg.url, on, () => p.info()) : new ScriptLink(code, on));

/** Chrome 147 起，网站连本机程序要先得到用户允许，而且只有 https 或 localhost 页面才能问 */
async function blocked(): Promise<string> {
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return ''; // 本机打开的页面不受限制
  if (!isSecureContext) return t('这个网址不是 https，浏览器不让它连你电脑上的程序');
  try { const p = await navigator.permissions.query({ name: 'loopback-network' as PermissionName }); if (p.state === 'denied') return t('浏览器拒绝了访问本机。点地址栏左边的图标，在网站权限里改成允许，再点连接'); } catch { /* 旧版浏览器没有这项权限 */ } return '';
}
/** 玩家电脑上的程序。程序当服务端，网页去连；断了每 2 秒重试 */
class LocalLink implements Link {
  private ws: WebSocket | null = null; private url: string; private on: (r: Reply) => void; private info: () => object; private gone = false; private timer = 0;
  constructor(url: string, on: (r: Reply) => void, info: () => object) { this.url = url; this.on = on; this.info = info; this.connect(); }
  private connect(): void {
    const again = (why: string) => { this.on({ fatal: why }); if (!this.gone) this.timer = window.setTimeout(() => this.connect(), 2000); }; let ws: WebSocket, ok = false;
    try { ws = this.ws = new WebSocket(this.url); } catch { return again(t('浏览器不允许连这个地址')); }
    ws.onopen = () => { ok = true; this.on({ ready: true }); this.hello(this.info()); };
    ws.onmessage = (e) => { if (typeof e.data !== 'string') return this.on({ err: t('要用文本消息发回 JSON，收到的是二进制') }); let v: unknown; try { v = JSON.parse(e.data); } catch { return this.on({ err: t('发回来的不是 JSON') }); } const log = v && typeof v === 'object' && (v as { log?: unknown }).log; if (log) this.on({ log: String(log) }); else this.on({ cmd: v }); };
    ws.onclose = () => { this.ws = null; if (this.gone) return; if (ok) return again(t('和本地程序的连接断了，正在重连')); void blocked().then((b) => { if (!this.gone) again(b || t('连不上 {0}，正在重试。先确认程序已经启动', this.url)); }); };
  }
  private put(m: object): void { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  hello(info: object): void { this.put({ type: 'hello', ...info }); }
  state(s: object): void { this.put({ type: 'state', ...s }); }
  close(): void { this.gone = true; clearTimeout(this.timer); this.ws?.close(); }
}

/** 脚本跑在隔离页面里的 Worker：读不到本站的数据，也不能联网，所以别人分享的脚本偷不走东西；死循环也卡不住游戏 */
const WORKER = `let P, code = '', aim = null;
const text = (v) => { if (typeof v === 'string') return v; try { return JSON.stringify(v) ?? String(v); } catch { return String(v); } };
const log = (...a) => P.postMessage({ log: a.map(text).join(' ') });
console.log = console.info = console.warn = console.error = log;
const why = (e) => { const m = /(?:<anonymous>|Function):(\\d+):\\d+/.exec(String(e && e.stack)); return (m && m[1] > 2 ? ${JSON.stringify(t('第 # 行，'))}.replace('#', m[1] - 2) : '') + (e && e.message || String(e)); };
onmessage = (e) => { P = e.ports[0]; code = e.data; P.onmessage = (m) => {
  if (m.data.hello) { try { aim = new Function('info', 'log', code + '\\n;return typeof aim === "function" ? aim : null;')(m.data.hello, log); if (aim) P.postMessage({ ready: true }); else P.postMessage({ fatal: ${JSON.stringify(t('没有找到 aim 函数'))} }); } catch (x) { aim = null; P.postMessage({ fatal: why(x) }); } return; }
  if (!aim) return; try { const r = aim(m.data.state) ?? null; P.postMessage({ cmd: r }); } catch (x) { P.postMessage(x && x.name === 'DataCloneError' ? { err: ${JSON.stringify(t('aim 要返回普通对象'))} } : { err: why(x) }); }
}; };`;
const FRAME = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"><script>
onmessage = (e) => { const { code, worker } = e.data, port = e.ports[0]; let bad = '';
  onerror = (m, f, line) => { bad = ${JSON.stringify(t('第 # 行，'))}.replace('#', line) + String(m).replace(/^Uncaught /, '').replace(/Failed to execute .+? on .+?: /, ''); return true; };
  const s = document.createElement('script'); s.textContent = '(function(info,log){' + code + '\\n})'; document.head.append(s); if (bad) return port.postMessage({ fatal: bad });
  try { const w = new Worker(URL.createObjectURL(new Blob([worker], { type: 'text/javascript' }))); w.onerror = (x) => port.postMessage({ fatal: x.message || ${JSON.stringify(t('脚本启动失败'))} }); w.postMessage(code, [port]); } catch (x) { port.postMessage({ fatal: ${JSON.stringify(t('浏览器不支持运行脚本：'))} + x.message }); }
};</script>`;
class ScriptLink implements Link {
  private box = document.createElement('iframe'); private port: MessagePort;
  constructor(code: string, on: (r: Reply) => void) {
    const ch = new MessageChannel(); this.port = ch.port1; ch.port1.onmessage = (e) => on(e.data as Reply); this.box.setAttribute('sandbox', 'allow-scripts'); this.box.hidden = true; this.box.title = t('自瞄脚本'); this.box.srcdoc = FRAME;
    this.box.onload = () => { this.box.onload = null; this.box.contentWindow?.postMessage({ code, worker: WORKER }, '*', [ch.port2]); }; document.body.append(this.box);
  }
  hello(info: object): void { this.port.postMessage({ hello: info }); }
  state(s: object): void { this.port.postMessage({ state: s }); }
  close(): void { this.port.close(); this.box.remove(); }
}
