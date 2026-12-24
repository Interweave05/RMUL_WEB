/** 会话：LocalSession 在浏览器内跑完整裁判内核；RemoteSession 对己方做预测校正、对敌方做插值 */
import { DEFAULT_CONFIG, Match, type MatchConfig, type Meta, type Phase, type Snap } from '../shared/match.ts';
import { collideField, collideRobots, poseOf, stepMotion, stepReferee10Hz, stepWeapon, unpack, type Input, type Loadout, type Pose, type Robot } from '../shared/robot.ts';
import { RULESETS, type Rules } from '../shared/rules.ts';
import { lerp, lerpAngle, wrap } from '../shared/math.ts';
import { TICK } from '../shared/spec.ts';
import { encodeInput, PROTOCOL, SAYS, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';
import type { GameEvent } from '../shared/world.ts';
import { LEVELS, type Level } from '../shared/ai.ts';
import type { Track } from '../shared/autoaim.ts';
import { Training, type TrainConfig } from '../shared/training.ts';
import type { VisionConfig } from '../shared/vision.ts';
import { playerKey, type RatedMsg } from './ranks.ts';
import { t, tr } from './i18n.ts';

export type Team = 0 | 1 | -1;
export interface Frame { robots: [Robot, Robot]; ph: Phase; left: number; t: number; T: number }
interface Node { T: number; robots: [Robot, Robot]; ph: Phase; left: number; t: number }
export type InputFn = (me: Robot, enemy: Track, t: number) => Input;

function mix(a: Robot, b: Robot, k: number): Robot {
  const r = { ...(k < 0.5 ? a : b) }; if (Math.hypot(a.x - b.x, a.y - b.y) > 0.6) return { ...b };
  r.x = lerp(a.x, b.x, k); r.y = lerp(a.y, b.y, k); r.yaw = lerpAngle(a.yaw, b.yaw, k); r.gy = lerpAngle(a.gy, b.gy, k); r.gp = lerp(a.gp, b.gp, k); r.vx = lerp(a.vx, b.vx, k); r.vy = lerp(a.vy, b.vy, k); r.w = lerp(a.w, b.w, k); r.gyv = lerp(a.gyv, b.gyv, k); return r;
}
export class Timeline {
  nodes: Node[] = []; log: { T: number; ev: GameEvent }[] = [];
  push(n: Node, ev: GameEvent[]): void { if (this.nodes.length && n.T <= this.nodes[this.nodes.length - 1].T) return; this.nodes.push(n); for (const e of ev) this.log.push({ T: n.T, ev: e }); const cut = n.T - 1300; if (this.nodes.length > 1700) this.nodes = this.nodes.filter((q) => q.T >= cut); if (this.log.length > 900) this.log = this.log.filter((q) => q.T >= cut); }
  get last(): Node | undefined { return this.nodes[this.nodes.length - 1]; }
  sample(T: number): Frame {
    const N = this.nodes; let lo = 0, hi = N.length - 1; if (T >= N[hi].T) { const n = N[hi]; return { ...n, robots: [{ ...n.robots[0] }, { ...n.robots[1] }], T }; } if (T <= N[0].T) { const n = N[0]; return { ...n, robots: [{ ...n.robots[0] }, { ...n.robots[1] }], T }; }
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (N[m].T <= T) lo = m; else hi = m; } const a = N[lo], b = N[hi], k = (T - a.T) / (b.T - a.T);
    return { robots: [mix(a.robots[0], b.robots[0], k), mix(a.robots[1], b.robots[1], k)], ph: a.ph, left: lerp(a.left, b.left, a.ph === b.ph ? k : 0), t: lerp(a.t, b.t, a.t <= b.t ? k : 0), T };
  }
}
export abstract class Session {
  team: Team = -1; meta: Meta | null = null; timeline = new Timeline(); events: GameEvent[] = []; onMeta: (m: Meta) => void = () => {}; onNote: (s: string) => void = () => {}; ping = 0; paused = false;
  abstract readonly remote: boolean;
  abstract update(dt: number, input: InputFn): Frame | null;
  abstract ready(on: boolean): void; abstract setLoad(l: Loadout): void; abstract rematch(): void; abstract close(): void;
  takeEvents(): GameEvent[] { const e = this.events; this.events = []; return e; }
  get rules(): Rules { return RULESETS[this.meta?.cfg.rule ?? '2027']; }
}
const track = (r: Robot, t: number): Track => ({ t, x: r.x, y: r.y, vx: r.vx, vy: r.vy, yaw: r.yaw, w: r.w });

export class LocalSession extends Session {
  readonly remote = false; match: Match; private acc = 0; private seq = 0;
  constructor(cfg: MatchConfig, me: { name: string; load: Loadout; team: 0 | 1 } | null, bots: [Level, Level]) {
    super(); this.match = new Match(cfg, (Math.random() * 2 ** 31) | 0); this.team = me ? me.team : -1;
    for (const i of [0, 1] as const) if (me && i === me.team) this.match.join(i, me.name, me.load); else { this.match.addBot(i, bots[i]); this.match.slots[i].info.name = `AI · ${tr(LEVELS[bots[i]].name)}`; } this.meta = this.match.meta;
  }
  update(dt: number, input: InputFn): Frame | null {
    if (!this.paused) this.acc = Math.min(this.acc + dt, 0.12); const m = this.match;
    while (this.acc >= TICK || !this.timeline.last) {
      this.acc = Math.max(0, this.acc - TICK);
      if (this.team >= 0) { const w = m.world, me = this.team as 0 | 1, e = (1 - me) as 0 | 1; const u = input(w.robots[me], track(w.robots[e], w.t), w.t); u.seq = ++this.seq; m.input(me, [u]); }
      m.step(); const s: Snap = { T: m.ticks, ph: m.phase, left: 0, t: 0, seed: 0, r: [[], []], ack: [0, 0], ev: [], load: m.world.load }; const full = m.snapshot(); s.left = full.left; s.t = full.t;
      this.timeline.push({ T: m.ticks, robots: [{ ...m.world.robots[0] }, { ...m.world.robots[1] }], ph: m.phase, left: s.left, t: s.t }, full.ev); this.events.push(...full.ev);
      if (m.metaDirty) { m.metaDirty = false; this.meta = m.meta; this.onMeta(m.meta); }
    }
    return this.timeline.sample(m.ticks - 1 + this.acc / TICK);
  }
  /** 菜单背景用：直接快进到开打之后 */
  skipToFight(sec: number): void { const m = this.match; let n = 0; while (!(m.phase === 'fight' && m.world.t >= sec) && n++ < 9000) m.step(); m.snapshot(); }
  ready(on: boolean): void { if (this.team >= 0) this.match.ready(this.team as 0 | 1, on); }
  setLoad(l: Loadout): void { if (this.team >= 0) this.match.setLoad(this.team as 0 | 1, l); }
  rematch(): void { this.match.rematch(); this.timeline = new Timeline(); }
  close(): void {}
}

/** 打靶训练：没有准备、倒计时和结算，一直处于比赛阶段 */
export class TrainSession extends Session {
  readonly remote = false; core: Training; private acc = 0; private aiming: () => boolean;
  constructor(cfg: MatchConfig, train: TrainConfig, me: { name: string; load: Loadout }, aiming: () => boolean) {
    super(); this.team = 0; this.aiming = aiming; this.core = new Training(RULESETS[cfg.rule], train, me.load, (Math.random() * 2 ** 31) | 0);
    const who = (name: string) => ({ name, ready: true, connected: true, bot: null }); this.meta = { cfg: { ...DEFAULT_CONFIG, rule: cfg.rule, vision: cfg.vision }, round: 1, score: [0, 0], players: [who(me.name), who(t('靶车'))], results: [], final: null };
  }
  override get rules(): Rules { return this.core.rules; }
  setVision(v: VisionConfig): void { this.meta!.cfg.vision = v; this.onMeta(this.meta!); }
  update(dt: number, input: InputFn): Frame | null {
    if (!this.paused) this.acc = Math.min(this.acc + dt, 0.12); const c = this.core, w = c.world;
    while (this.acc >= TICK || !this.timeline.last) {
      this.acc = Math.max(0, this.acc - TICK); const ev = c.step(input(c.me, track(c.dummy, w.t), w.t), this.aiming()); this.events.push(...ev);
      this.timeline.push({ T: w.tick, robots: [{ ...c.me }, { ...c.dummy }], ph: 'fight', left: 999, t: w.t }, ev);
    }
    return this.timeline.sample(w.tick - 1 + this.acc / TICK);
  }
  ready(): void {} setLoad(l: Loadout): void { this.core.setLoad(l); } rematch(): void { this.core.reset(); } close(): void {}
}

/** 座位令牌按标签页保存：刷新页面后凭它坐回原位 */
function seatToken(code: string, set?: string): string { try { const k = `rm-seat-${code.toUpperCase()}`; if (set) sessionStorage.setItem(k, set); return set ?? sessionStorage.getItem(k) ?? ''; } catch { return set ?? ''; } }

export class RemoteSession extends Session {
  readonly remote = true; code = ''; lan: string[] = []; spectators = 0; again: [boolean, boolean] = [false, false]; onJoined: () => void = () => {}; onError: (m: string) => void = () => {}; onRoom: () => void = () => {}; /** 有人发了快捷短语 */ onSay: (by: 0 | 1, i: number) => void = () => {};
  /** 在线匹配：queued 不为空表示正在排队。back 表示是从散掉的房间退回队列的 */
  queued: { n: number; other: number; full: boolean } | null = null; /** 排队时选的是不是用自瞄 */ aim = true; quick = false; /** 这局的等级分变化，打完才有 */ rated: RatedMsg | null = null; readonly since = Date.now(); onQueued: (back: string) => void = () => {}; status: 'connecting' | 'open' | 'retry' | 'closed' = 'connecting';
  private ws!: WebSocket; private hello: () => ClientMsg; private token = ''; private seq = 0; private pending: Input[] = []; private me: Robot | null = null; private tMe = 0; private acc = 0; private out: number[][] = []; private snap: Snap | null = null; private clock = 0; private clockSet = false; private jitter = 2; private err = { x: 0, y: 0, yaw: 0 }; private prev: Robot | null = null; private round = -1; private fired = -1; private delayed: { T: number; ev: GameEvent }[] = []; private pingTimer = 0; private retries = 0; private gone = false; private name: string; private load: Loadout;
  constructor(name: string, load: Loadout, join: { code: string } | { cfg: MatchConfig } | { queue: true; aim: boolean }) {
    super(); this.name = name; this.load = load; if ('queue' in join) this.aim = join.aim; if ('code' in join) this.token = seatToken(join.code);
    this.hello = () => ('queue' in join && !this.code ? { k: 'queue', v: PROTOCOL, name, load: this.load, key: playerKey(), aim: this.aim } : 'code' in join || this.code ? { k: 'join', v: PROTOCOL, code: this.code || (join as { code: string }).code, name, load: this.load, token: this.token || undefined, key: playerKey() } : { k: 'create', v: PROTOCOL, name, load, cfg: (join as { cfg: MatchConfig }).cfg, key: playerKey() }); this.connect();
  }
  private connect(): void {
    const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`));
    ws.onopen = () => { this.status = 'open'; this.send(this.hello()); this.onRoom(); };
    ws.onmessage = (e) => this.handle(JSON.parse(e.data as string) as ServerMsg);
    ws.onclose = (e) => {
      if (this.gone) return; if (e.code === 4001) { this.status = 'closed'; this.onError(t('这个座位在别处重新连接了')); return; }
      if (((this.code && this.team >= 0) || this.queued) && this.retries++ < 20) { this.status = 'retry'; if (!this.queued) this.onNote(t('连接中断，正在重连。比赛中按异常离线每秒扣 5% 血量')); setTimeout(() => !this.gone && this.connect(), Math.min(3000, 300 * this.retries)); } else { this.status = 'closed'; this.onError(this.code ? t('与服务器的连接已断开') : t('连不上联机服务。用 npm start 启动游戏后再试')); }
      this.onRoom();
    };
  }
  private send(m: ClientMsg): void { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  private handle(m: ServerMsg): void {
    switch (m.k) {
      case 'joined': this.code = m.code; this.team = m.team; this.token = m.token; if (m.token) seatToken(m.code, m.token); this.lan = m.lan ?? []; this.quick = m.quick === true; this.queued = null; if (this.retries) this.onNote(t('已重新连接')); this.retries = 0; this.pending = []; this.me = null; this.seq += 1000; this.onJoined(); break;
      case 'queued': { const back = !!this.code; if (back) this.forget(); this.queued = { n: m.n, other: m.other ?? 0, full: m.full }; this.retries = 0; this.onQueued(back ? (m.again ? tr(m.again) : t('继续找对手')) : ''); break; }
      case 'meta': this.meta = m.m; this.spectators = m.spectators; if (!m.m.final) this.rated = null; if (!m.m.final || m.m.players.some((p) => !p.connected)) this.again = [false, false]; this.onMeta(m.m); break;
      case 's': this.onSnap(m.s); break;
      case 'pong': this.ping += (performance.now() - m.c - this.ping) * (this.ping ? 0.2 : 1); break;
      case 'rematch': this.again[m.by] = true; this.onRoom(); break;
      case 'rated': this.rated = m; this.onRoom(); break;
      case 'say': if (SAYS[m.i]) this.onSay(m.by, m.i); break;
      case 'err': this.onError(tr(m.m)); break;
    }
  }
  /** 房间散了、回到队列：清掉上一个房间的状态 */
  private forget(): void { this.code = this.token = ''; this.rated = null; this.team = -1; this.quick = false; this.meta = this.snap = this.me = this.prev = null; this.timeline = new Timeline(); this.events = []; this.delayed = []; this.pending = []; this.out = []; this.again = [false, false]; this.clockSet = false; this.round = this.fired = -1; }
  private onSnap(s: Snap): void {
    const robots = [unpack(s.r[0]), unpack(s.r[1])] as [Robot, Robot]; const now = performance.now() / 1000 / TICK; const offset = s.T - now;
    if (!this.clockSet || Math.abs(offset - this.clock) > 60) { this.clock = offset; this.clockSet = true; } else { const d = offset - this.clock; this.clock += d * (d > 0 ? 0.1 : 0.01); this.jitter += (Math.min(14, Math.max(0, -d)) - this.jitter) * 0.03; }
    if (s.seed !== this.round) { this.round = s.seed; this.fired = -1; this.delayed = []; if (this.timeline.last && this.timeline.last.T > s.T) this.timeline = new Timeline(); }
    this.timeline.push({ T: s.T, robots, ph: s.ph, left: s.left, t: s.t }, s.ev); this.snap = s;
    for (const ev of s.ev) { if (ev.e === 'shot') { if (ev.team === this.team) { if ((ev.id - ev.team) / 2 <= this.fired) continue; this.fired = (ev.id - ev.team) / 2; this.events.push(ev); } else this.delayed.push({ T: s.T, ev }); } else this.events.push(ev); }
    if (this.team >= 0) this.reconcile(robots, s);
  }
  private stepSelf(r: Robot, u: Input, t: number, enemy: Robot, live: boolean): GameEvent | null {
    const team = this.team as 0 | 1, load = this.snap!.load[team], rules = this.rules; stepMotion(r, u, t, rules, load, live); let ev: GameEvent | null = null;
    if (live) { const s = stepWeapon(r, u, t, rules, load, team, this.snap!.seed); if (s) ev = { e: 'shot', id: s.id, team, t, p: s.p, v: s.v, s: s.speed }; }
    collideField(r); collideRobots(r, { ...enemy }); if (live && Math.round(t / TICK) % 12 === 0) stepReferee10Hz(r, t, rules); return ev;
  }
  private reconcile(robots: [Robot, Robot], s: Snap): void {
    const team = this.team as 0 | 1, en = robots[(1 - team) as 0 | 1], r = { ...robots[team] }; this.pending = this.pending.filter((u) => u.seq > s.ack[team]); const live = s.ph === 'fight'; let t = s.t; const e = { ...en };
    for (const u of this.pending) { t += live ? TICK : 0; e.x += e.vx * TICK; e.y += e.vy * TICK; this.stepSelf(r, u, t, e, live); }
    if (this.me) { const dx = this.me.x - r.x, dy = this.me.y - r.y; if (Math.hypot(dx, dy) < 0.5) { this.err.x += dx; this.err.y += dy; this.err.yaw += wrap(this.me.yaw - r.yaw); } else this.err = { x: 0, y: 0, yaw: 0 }; }
    this.me = r; this.tMe = t; this.prev = null;
  }
  update(dt: number, input: InputFn): Frame | null {
    if (!this.snap || !this.timeline.last) return null; const now = performance.now(); if (now - this.pingTimer > 1000) { this.pingTimer = now; this.send({ k: 'ping', c: now }); }
    const live = this.snap.ph === 'fight'; const lastT = this.timeline.last; const serverNow = now / 1000 / TICK + this.clock; const delay = 5 + this.jitter * 1.6; const f = this.timeline.sample(Math.min(serverNow - delay, lastT.T + 6));
    while (this.delayed.length && this.delayed[0].T <= f.T) this.events.push(this.delayed.shift()!.ev);
    f.ph = lastT.ph; f.left = Math.max(0, lastT.left - Math.max(0, serverNow - lastT.T) * TICK);
    if (this.team >= 0 && this.me) {
      const team = this.team as 0 | 1, en = lastT.robots[(1 - team) as 0 | 1]; this.acc = Math.min(this.acc + dt, 0.1); let sent = false;
      while (this.acc >= TICK) {
        this.acc -= TICK; this.prev = { ...this.me }; const t = this.tMe + (live ? TICK : 0); const u = input(this.me, track(en, lastT.t), t); u.seq = ++this.seq;
        this.pending.push(u); if (this.pending.length > 120) this.pending.shift(); this.out.push(encodeInput(u)); sent = true; const age = Math.min(0.15, t - lastT.t); const e = { ...en, x: en.x + en.vx * age, y: en.y + en.vy * age };
        const ev = this.stepSelf(this.me, u, t, e, live && this.status === 'open'); this.tMe = t; if (ev && ev.e === 'shot') { const n = (ev.id - ev.team) / 2; if (n > this.fired) { this.fired = n; this.events.push(ev); } }
      }
      if (sent && this.out.length >= 2) { this.send({ k: 'in', i: this.out.splice(0) }); }
      const k = Math.exp(-dt * 14); this.err.x *= k; this.err.y *= k; this.err.yaw *= k; const v = this.prev ? mix(this.prev, this.me, this.acc / TICK) : { ...this.me }; v.x += this.err.x; v.y += this.err.y; v.yaw += this.err.yaw; const srv = lastT.robots[team]; v.hp = srv.hp; v.dealt = srv.dealt; v.hits = srv.hits; v.blind = srv.blind; v.yellow = srv.yellow; v.healed = srv.healed; f.robots[team] = v; f.robots[(1 - team) as 0 | 1].hp = en.hp; f.t = this.tMe;
    } else for (const i of [0, 1] as const) f.robots[i].hp = lastT.robots[i].hp;
    return f;
  }
  ready(on: boolean): void { this.send({ k: 'ready', on }); }
  setLoad(l: Loadout): void { this.load = l; this.send({ k: 'load', load: l }); }
  rematch(): void { this.send({ k: 'rematch' }); }
  say(i: number): void { this.send({ k: 'say', i }); }
  close(): void { this.gone = true; this.ws.close(1000); }
  /** 已经排了多久，m:ss */
  get waited(): string { const n = Math.floor((Date.now() - this.since) / 1000); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; }
  get displayName(): string { return this.name; }
}
export const posePair = (r: [Robot, Robot]): [Pose, Pose] => [poseOf(r[0]), poseOf(r[1])];
