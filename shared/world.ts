/** 单局世界：两台机器人 + 弹丸 + 裁判系统。固定 120Hz。 */
import { clamp, dot3, lerpAngle, type V3 } from './math.ts';
import { STARTS, traceField } from './field.ts';
import * as S from './spec.ts';
import {
  armorNormal, collideField, collideRobots, integrateBall, poseOf, spawnRobot, stepMotion, stepReferee10Hz, stepWeapon, traceRobot,
  NO_INPUT, type Input, type Loadout, type Pose, type Robot, type Shot,
} from './robot.ts';
import { judge, type RoundRecord, type Rules, type Verdict } from './rules.ts';

export type Team = 0 | 1;
export type GameEvent =
  | { e: 'shot'; id: number; team: Team; t: number; p: V3; v: V3; s: number }
  | { e: 'hit'; id: number; team: Team; armor: number; p: V3; n: V3; t: number; ok: boolean; vn: number }
  | { e: 'hp'; team: Team; d: number; why: 'bullet' | 'ram' | 'heal' | 'card' | 'offline'; armor: number; t: number }
  | { e: 'bump'; p: V3; s: number; t: number }
  | { e: 'lock'; team: Team; why: 'heat' | 'heat2' | 'speed' | 'power'; until: number; t: number }
  | { e: 'card'; team: Team; kind: 'warn' | 'yellow' | 'red'; t: number }
  | { e: 'dead'; team: Team; t: number };

interface Ball { shot: Shot; p: V3; v: V3 }

export class World {
  rules: Rules;
  load: [Loadout, Loadout];
  seed: number;
  tick = 0;
  robots: [Robot, Robot];
  balls: Ball[] = [];
  events: GameEvent[] = [];
  live = false;
  startTick = 0;
  cards: boolean;
  private lastHit = [[-9, -9, -9, -9], [-9, -9, -9, -9]];
  private lastRam = [-9, -9];
  private lastCard = [-99, -99];
  private cardPenalty = [0.15, 0.15];
  private warned = [false, false];
  private lastCollision = -9;

  constructor(rules: Rules, load: [Loadout, Loadout], seed: number, cards = true) {
    this.rules = rules; this.load = load; this.seed = seed; this.cards = cards;
    this.robots = [0, 1].map((i) => spawnRobot(STARTS[i].x, STARTS[i].y, STARTS[i].yaw, rules)) as [Robot, Robot];
  }
  /** 比赛阶段已进行时间（秒），未开始为 0 */
  get t(): number { return this.live ? (this.tick - this.startTick) * S.TICK : 0; }

  start(): void { this.live = true; this.startTick = this.tick; }

  step(inputs: [Input, Input]): void {
    this.tick++;
    const t = this.t, { robots, rules } = this;
    const prev: [Pose, Pose] = [poseOf(robots[0]), poseOf(robots[1])];
    for (const i of [0, 1] as Team[]) {
      const r = robots[i], u = inputs[i] ?? NO_INPUT;
      stepMotion(r, u, t, rules, this.load[i], this.live);
      if (this.live) {
        const before = [r.heatLock, r.speedLock];
        const shot = stepWeapon(r, u, t, rules, this.load[i], i, this.seed);
        if (shot) { this.balls.push({ shot, p: [...shot.p], v: [...shot.v] }); this.events.push({ e: 'shot', id: shot.id, team: i, t, p: shot.p, v: shot.v, s: shot.speed }); }
        if (r.heatLock !== before[0] && r.heatLock) this.events.push({ e: 'lock', team: i, why: r.heatLock === 2 ? 'heat2' : 'heat', until: -1, t });
        if (r.speedLock !== before[1]) this.events.push({ e: 'lock', team: i, why: 'speed', until: r.speedLock, t });
      }
    }
    for (const i of [0, 1] as Team[]) for (const c of collideField(robots[i])) this.ram(i, c.x, c.y, c.speed, t);
    this.updateApproach();
    const c = collideRobots(robots[0], robots[1]);
    if (c) this.robotContact(c.x, c.y, c.speed, t);
    if (this.live) {
      this.stepBalls(prev, t);
      const n = this.tick - this.startTick;
      if (n % 12 === 0) for (const i of [0, 1] as Team[]) {
        const r = robots[i], cut = r.cut;
        stepReferee10Hz(r, t, rules);
        if (r.cut !== cut) this.events.push({ e: 'lock', team: i, why: 'power', until: r.cut, t });
      }
      if (n % 120 === 0) for (const i of [0, 1] as Team[]) if (robots[i].offline && robots[i].hp > 0) this.damage(i, rules.hp * rules.offlineDrain, 'offline', -1, t);
    }
  }

  private stepBalls(prev: [Pose, Pose], t: number): void {
    const keep: Ball[] = [];
    for (const b of this.balls) {
      const p = b.p, q = integrateBall(p, b.v, S.TICK);
      let ft = 2; const f = traceField(p, q, S.BALL_R); if (f) ft = f.t;
      let hit = null as ReturnType<typeof traceRobot>, who: Team = 0;
      for (const i of [0, 1] as Team[]) {
        if (i === b.shot.team && t - b.shot.t < 0.06) continue;
        const h = traceRobot(p, q, prev[i], poseOf(this.robots[i]));
        if (h && h.t < ft && (!hit || h.t < hit.t)) { hit = h; who = i; }
      }
      if (hit) {
        const at: V3 = [p[0] + (q[0] - p[0]) * hit.t, p[1] + (q[1] - p[1]) * hit.t, p[2] + (q[2] - p[2]) * hit.t];
        this.bulletHit(b, who, hit, at, t, lerpAngle(prev[who].yaw, this.robots[who].yaw, hit.t));
        const n = hit.n, vn = dot3(b.v, n); for (let i = 0; i < 3; i++) b.v[i] = (b.v[i] - vn * n[i]) * 0.72 - vn * n[i] * 0.5;
        b.p = [at[0] + n[0] * 0.004, at[1] + n[1] * 0.004, at[2] + n[2] * 0.004];
      } else if (f) {
        const n = f.n, vn = dot3(b.v, n); for (let i = 0; i < 3; i++) b.v[i] = (b.v[i] - vn * n[i]) * 0.72 - vn * n[i] * 0.45;
        b.p = [p[0] + (q[0] - p[0]) * f.t + n[0] * 0.002, p[1] + (q[1] - p[1]) * f.t + n[1] * 0.002, p[2] + (q[2] - p[2]) * f.t + n[2] * 0.002];
      } else b.p = q;
      // 低于有效检测速度后不再影响比赛，后续滚动只由客户端表现
      if (Math.hypot(b.v[0], b.v[1], b.v[2]) > this.rules.minHitSpeed && t - b.shot.t < 2) keep.push(b);
    }
    this.balls = keep;
  }

  private bulletHit(b: Ball, who: Team, h: NonNullable<ReturnType<typeof traceRobot>>, at: V3, t: number, yaw: number): void {
    const r = this.robots[who]; let ok = false, vn = 0;
    if (h.part === 'armor' && h.face) {
      const n = armorNormal(yaw, h.armor); // 用碰到那一刻的朝向：小陀螺一步能转近 5 度
      const a = yaw + (h.armor * Math.PI) / 2; // 装甲板自身速度
      const ax = r.vx - r.w * S.ARMOR_R * Math.sin(a), ay = r.vy + r.w * S.ARMOR_R * Math.cos(a);
      vn = -((b.v[0] - ax) * n[0] + (b.v[1] - ay) * n[1] + b.v[2] * n[2]);
      if (vn > this.rules.minHitSpeed && t - this.lastHit[who][h.armor] >= this.rules.armorInterval - 1e-6 && r.hp > 0 && !r.offline) {
        ok = true; this.lastHit[who][h.armor] = t;
      }
    }
    this.events.push({ e: 'hit', id: b.shot.id, team: who, armor: h.part === 'armor' ? h.armor : -1, p: at, n: h.n, t, ok, vn });
    if (!ok) return;
    this.damage(who, this.rules.bulletDamage, 'bullet', h.armor, t);
    if (b.shot.team !== who) {
      const s = this.robots[b.shot.team]; s.hits++;
      // 2027 4.3.1：对对方造成弹丸伤害，恢复伤害量 50% 的血量
      if (this.rules.healRatio > 0 && s.hp > 0 && !s.offline) {
        const heal = Math.min(this.rules.hp - s.hp, Math.round(this.rules.bulletDamage * this.rules.healRatio));
        if (heal > 0) { s.hp += heal; s.healed += heal; this.events.push({ e: 'hp', team: b.shot.team, d: heal, why: 'heal', armor: -1, t }); }
      }
    }
  }

  private damage(i: Team, amount: number, why: 'bullet' | 'ram' | 'card' | 'offline', armor: number, t: number): void {
    const r = this.robots[i]; if (r.hp <= 0) return;
    let d = Math.round(amount);
    if (why === 'card') d = Math.min(d, r.hp - 1); // 判罚扣血不会致死，血量降为 1
    d = Math.min(d, r.hp); if (d <= 0) return;
    r.hp -= d; if (r.firstDamaged < 0) r.firstDamaged = t;
    if (why === 'bullet' || why === 'card') this.robots[(1 - i) as Team].dealt += d;
    this.events.push({ e: 'hp', team: i, d: -d, why, armor, t });
    if (r.hp <= 0) this.events.push({ e: 'dead', team: i, t });
  }

  private ram(i: Team, x: number, y: number, speed: number, t: number): void {
    if (speed > 0.6) this.events.push({ e: 'bump', p: [x, y, 0.1], s: speed, t });
    if (!this.live || speed < 1.3 || t - this.lastRam[i] < 0.4) return;
    const r = this.robots[i]; if (r.hp <= 0 || r.offline) return;
    const a = Math.atan2(y - r.y, x - r.x) - r.yaw; const k = Math.round(a / (Math.PI / 2));
    if (Math.abs(a - (k * Math.PI) / 2) < 0.27) { this.lastRam[i] = t; this.damage(i, this.rules.ramDamage, 'ram', ((k % 4) + 4) % 4, t); }
  }

  private robotContact(x: number, y: number, speed: number, t: number): void {
    this.ram(0, x, y, speed, t); this.ram(1, x, y, speed, t);
    if (!this.live || !this.cards || speed < 1.8 || t - this.lastCollision < 1) return;
    this.lastCollision = t;
    // R41/R42：主动正面快速冲撞。按各自朝对方的接近速度判定主动方
    const [va, vb] = this.approach;
    const i: Team = va >= vb ? 0 : 1; const main = Math.max(va, vb), other = Math.min(va, vb);
    if (main < 1.7 || other > main * 0.6 || this.robots[i].hp <= 0) return;
    this.penalize(i, t);
  }
  /** 上一 tick 各车朝对方的速度分量 */
  private approach: [number, number] = [0, 0];

  penalize(i: Team, t: number): void {
    const r = this.robots[i];
    if (!this.warned[i]) { this.warned[i] = true; this.events.push({ e: 'card', team: i, kind: 'warn', t }); return; }
    this.cardPenalty[i] = t - this.lastCard[i] < 30 ? this.cardPenalty[i] * 2 : 0.15; this.lastCard[i] = t;
    r.yellow++; r.blind = Math.max(r.blind, t) + 5;
    if (r.yellow >= 3) { this.events.push({ e: 'card', team: i, kind: 'red', t }); r.hp = 0; this.events.push({ e: 'dead', team: i, t }); return; }
    this.events.push({ e: 'card', team: i, kind: 'yellow', t });
    this.damage(i, this.rules.hp * clamp(this.cardPenalty[i], 0, 1), 'card', -1, t);
  }

  private updateApproach(): void {
    const [a, b] = this.robots; const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    this.approach = [(a.vx * dx + a.vy * dy) / l, -(b.vx * dx + b.vy * dy) / l];
  }

  record(i: Team): RoundRecord { const r = this.robots[i]; return { hp: r.hp, firstDamaged: r.firstDamaged < 0 ? Infinity : r.firstDamaged, shots: r.shots, firstShot: r.firstShot < 0 ? Infinity : r.firstShot }; }
  /** 达到结束条件时返回判定结果 */
  verdict(): Verdict | null {
    const [a, b] = this.robots;
    if (a.hp > 0 && b.hp > 0 && this.t < this.rules.matchTime) return null;
    const v = judge(this.record(0), this.record(1), this.rules.hp);
    if (v.clause === 1) { const l = this.robots[v.winner === 0 ? 1 : 0]; if (l.yellow >= 3) v.reason = '对方累计 3 张黄牌被罚下'; }
    return v;
  }
}
