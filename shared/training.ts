/** 打靶训练：靶车按选定动作走，不还手、不限时。物理、弹道、命中判定和正式比赛完全一样 */
import { clamp, wrap, Rng, type V2 } from './math.ts';
import { Bot, botLoadout } from './ai.ts';
import { clearance, clearLine } from './field.ts';
import * as S from './spec.ts';
import { NO_INPUT, spawnRobot, type Input, type Loadout, type Robot } from './robot.ts';
import type { Rules } from './rules.ts';
import { World, type GameEvent } from './world.ts';

export type Drill = 'flick' | 'still' | 'strafe' | 'spin' | 'spinmove' | 'real';
export const DRILLS: Record<Drill, { name: string; desc: string; moves: boolean }> = {
  flick: { name: '跳靶', desc: '打中就换位置，用来找灵敏度', moves: false },
  still: { name: '静止', desc: '停着不动，看弹着点和散布', moves: false },
  strafe: { name: '平移', desc: '左右匀速来回，练跟枪', moves: true },
  spin: { name: '小陀螺', desc: '原地旋转，练等装甲板', moves: false },
  spinmove: { name: '陀螺平移', desc: '边转边走，调自瞄用', moves: true },
  real: { name: '实战走位', desc: '全国赛 AI 的走位，只躲不开火', moves: true },
};
export interface TrainConfig { drill: Drill; dist: number; speed: number; heat: boolean }
export const DISTS = [1.5, 2.5, 3.5], SPEEDS = [0.3, 0.5, 0.7];
export const DEFAULT_TRAIN: TrainConfig = { drill: 'flick', dist: 2.5, speed: 0.5, heat: false };
export function cleanTrain(v: unknown): TrainConfig {
  const c = { ...DEFAULT_TRAIN, ...(v && typeof v === 'object' ? (v as Partial<TrainConfig>) : {}) };
  return { drill: Object.hasOwn(DRILLS, c.drill) ? c.drill : DEFAULT_TRAIN.drill, dist: DISTS.includes(c.dist) ? c.dist : DEFAULT_TRAIN.dist, speed: SPEEDS.includes(c.speed) ? c.speed : DEFAULT_TRAIN.speed, heat: c.heat === true };
}

export interface Tally { shots: number; hits: number }
export interface TrainStats {
  /** 按开火那一刻自瞄有没有锁定分开算 */
  hand: Tally; auto: Tally;
  /** 最近 20 发的命中率，还没落地的不算；一发没打时为 null */
  recent: number | null;
  /** 击毁数，以及从开第一枪到击毁的平均用时（秒） */
  kills: number; killTime: number | null;
  /** 跳靶：命中数、最近 10 次从出现到命中的平均用时、手动甩枪第一枪的平均偏差（度，正数是甩过头） */
  flicks: number; flickTime: number | null; over: number | null;
}
interface Round { id: number; t: number; aim: boolean; hit: boolean }
interface Home { x: number; y: number; yaw: number; lo: number; hi: number }
const mean = (a: number[]): number | null => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const keep = (a: number[], x: number): void => { a.push(x); if (a.length > 10) a.shift(); };
/** 车身中心离障碍至少这么远 */
const ROOM = 0.42, /** 离准星这么多弧度以内，默认视野下看得见 */ VIEW = 0.7, ME = 0, DUMMY = 1;

export class Training {
  world: World; cfg: TrainConfig; rules: Rules; onSpawn: () => void = () => {};
  private base: Rules; private rng: Rng; private bot: Bot | null = null; private home: Home = { x: 0, y: 0, yaw: 0, lo: 0, hi: 0 }; private dir = 1;
  private log: Round[] = []; private hand: Tally = { shots: 0, hits: 0 }; private auto: Tally = { shots: 0, hits: 0 }; private kills = 0; private killTimes: number[] = []; private flicks = 0; private flickTimes: number[] = []; private overs: number[] = [];
  private bornAt = 0; private firstShot = -1; private turn = 0; /** 到这个时刻换新靶，-1 表示不用换 */ private nextAt = -1;

  constructor(rules: Rules, cfg: TrainConfig, load: Loadout, seed: number) {
    this.base = rules; this.cfg = cfg; this.rng = new Rng(seed); this.rules = this.tuned(); this.world = new World(this.rules, [load, botLoadout('champion')], seed, false); this.world.start(); this.spawn();
  }
  private tuned(): Rules { return this.cfg.heat ? this.base : { ...this.base, heatPerShot: 0 }; }
  get me(): Robot { return this.world.robots[ME]; }
  get dummy(): Robot { return this.world.robots[DUMMY]; }

  configure(cfg: TrainConfig): void { this.cfg = cfg; this.rules = this.world.rules = this.tuned(); this.reset(); }
  setLoad(load: Loadout): void { this.world.load[ME] = load; }
  /** 成绩清零，换新靶，解除自己身上的锁定 */
  reset(): void {
    this.log = []; this.hand = { shots: 0, hits: 0 }; this.auto = { shots: 0, hits: 0 }; this.kills = this.flicks = 0; this.killTimes = []; this.flickTimes = []; this.overs = [];
    Object.assign(this.me, { heat: 0, heatLock: 0, speedLock: 0, cut: 0, buffer: this.rules.bufferEnergy }); this.spawn();
  }

  step(u: Input, aiming: boolean): GameEvent[] {
    const w = this.world; if (this.nextAt >= 0 && w.t >= this.nextAt) this.spawn();
    w.step([u, this.drive()]); const me = this.me, t = w.t; me.hp = this.rules.hp; me.ammo = this.rules.ammo;
    const ev = w.events.filter((e) => !(e.e === 'hp' && e.team === ME)); w.events = [];
    for (const e of ev) {
      if (e.e === 'shot') this.shot(e.id, t, aiming);
      else if (e.e === 'hit' && e.ok && e.team === DUMMY) this.hit(e.id, t);
      else if (e.e === 'dead' && e.team === DUMMY) { this.kills++; if (this.firstShot >= 0) keep(this.killTimes, t - this.firstShot); this.swap(t, 0.9); }
    }
    if (this.cfg.drill === 'flick') this.dummy.hp = this.rules.hp;
    return ev;
  }
  private bearing(): number { return Math.atan2(this.dummy.y - this.me.y, this.dummy.x - this.me.x); }
  private shot(id: number, t: number, aim: boolean): void {
    if (this.nextAt >= 0) return; // 靶车已经没了，不算成绩
    (aim ? this.auto : this.hand).shots++; this.log.push({ id, t, aim, hit: false }); if (this.log.length > 60) this.log.shift(); if (this.firstShot >= 0) return; this.firstShot = t;
    // 甩到一大半才算一次有效的甩枪，按着左键不放扫过去的不算
    if (this.cfg.drill === 'flick' && !aim && Math.abs(this.turn) > 0.1) { const left = wrap(this.bearing() - this.me.gy); if (Math.abs(left) < Math.abs(this.turn) * 0.5) keep(this.overs, (-Math.sign(this.turn) * left * 180) / Math.PI); }
  }
  private hit(id: number, t: number): void {
    const r = this.log.find((q) => q.id === id); if (r && !r.hit) { r.hit = true; (r.aim ? this.auto : this.hand).hits++; }
    if (this.cfg.drill === 'flick' && this.nextAt < 0) { this.flicks++; if (t - this.bornAt < 5) keep(this.flickTimes, t - this.bornAt); this.swap(t, 0.25); }
  }
  /** 过一会儿换新靶。还在半路上的弹丸打不到东西，从成绩里去掉 */
  private swap(t: number, wait: number): void {
    this.nextAt = t + wait; const fly = Math.hypot(this.dummy.x - this.me.x, this.dummy.y - this.me.y) / 20 + 0.02;
    this.log = this.log.filter((r) => { if (r.hit || t - r.t > fly) return true; (r.aim ? this.auto : this.hand).shots--; return false; });
  }
  get stats(): TrainStats {
    const t = this.world.t, done = this.log.filter((r) => r.hit || t - r.t > 0.3).slice(-20);
    return { hand: { ...this.hand }, auto: { ...this.auto }, recent: done.length ? done.filter((r) => r.hit).length / done.length : null, kills: this.kills, killTime: mean(this.killTimes), flicks: this.flicks, flickTime: mean(this.flickTimes), over: mean(this.overs) };
  }

  private visible(x: number, y: number): boolean { return clearance(x, y) >= ROOM && clearLine([this.me.x, this.me.y, S.PIVOT_Z], [x, y, S.ARMOR_Z], 0.2); }
  /** 在视线内挑一个离玩家大约 dist 米的位置，尽量落在当前画面里。跳靶要甩一段角度，平移要左右都有空间 */
  private spawn(): void {
    const w = this.world, me = this.me, { drill, dist } = this.cfg, old: V2 = [this.dummy.x, this.dummy.y]; let best = Infinity;
    for (let i = 0; i < 400; i++) {
      const a = this.rng.range(-Math.PI, Math.PI), d = dist + this.rng.range(-0.3, 0.3), x = me.x + Math.cos(a) * d, y = me.y + Math.sin(a) * d; if (d < 1 || !this.visible(x, y)) continue;
      const yaw = Math.atan2(me.y - y, me.x - x), h: Home = { x, y, yaw, lo: 0, hi: 0 }, q = Math.abs(wrap(a - me.gy)); let s = this.rng.next() + Math.max(0, q - VIEW) * 4;
      if (drill === 'flick') s += (q < 0.2 ? 4 : 0) + (Math.hypot(x - old[0], y - old[1]) < 0.7 ? 3 : 0);
      if (drill === 'strafe' || drill === 'spinmove') { for (const k of [-1, 1]) { let r = 0; while (r < 1.4 && this.visible(x - Math.sin(yaw) * k * (r + 0.05), y + Math.cos(yaw) * k * (r + 0.05))) r += 0.05; if (k < 0) h.lo = -r; else h.hi = r; } s += Math.max(0, 2.2 - (h.hi - h.lo)) * 3; }
      if (s < best) { best = s; this.home = h; }
    }
    if (best === Infinity) { const c = this.fallback(); this.home = { ...c, yaw: Math.atan2(me.y - c.y, me.x - c.x), lo: 0, hi: 0 }; }
    const h = this.home; w.robots[DUMMY] = spawnRobot(h.x, h.y, h.yaw, this.rules); this.bot = drill === 'real' ? new Bot(DUMMY, 'champion', (this.rng.next() * 1e9) | 0) : null; this.dir = this.rng.next() < 0.5 ? -1 : 1;
    this.bornAt = w.t; this.firstShot = this.nextAt = -1; this.turn = wrap(this.bearing() - me.gy); this.onSpawn();
  }
  /** 站得太偏、周围都被挡住时，不管距离，找最宽敞的地方 */
  private fallback(): { x: number; y: number } {
    let best = { x: 0, y: 0 }, top = -Infinity; for (let i = 0; i < 200; i++) { const x = this.rng.range(-2.05, 2.05), y = this.rng.range(-2.05, 2.05), d = Math.hypot(x - this.me.x, y - this.me.y); if (d < 0.9 || clearance(x, y) < ROOM) continue; const s = (this.visible(x, y) ? 5 : 0) - Math.abs(d - this.cfg.dist); if (s > top) { top = s; best = { x, y }; } } return best;
  }

  private drive(): Input {
    const w = this.world, r = this.dummy, h = this.home, { drill, speed } = this.cfg; if (r.hp <= 0) return NO_INPUT;
    if (this.bot) { const u = this.bot.think(w.robots, w.t, { ...this.rules, matchTime: Infinity }, w.load[DUMMY], true); return { ...u, fire: false, boost: false, mx: u.mx * speed, my: u.my * speed }; }
    const ex = h.x - r.x, ey = h.y - r.y, c = Math.cos(h.yaw), s = Math.sin(h.yaw), hold = (e: number) => clamp(e * 2.5, -0.6, 0.6); let my = hold(-ex * s + ey * c);
    if (DRILLS[drill].moves) { // 沿横向来回，提前量按刹车距离算
      const at = -(-ex * s + ey * c), v = -r.vx * s + r.vy * c, end = this.dir > 0 ? h.hi : -h.lo; if (at * this.dir + (v * this.dir > 0 ? v * v * 0.08 : 0) >= end) this.dir = -this.dir; my = this.dir * speed;
    }
    return { ...NO_INPUT, yaw: h.yaw, pitch: -0.05, mx: hold(ex * c + ey * s), my, spin: drill === 'spin' || drill === 'spinmove' };
  }
}
