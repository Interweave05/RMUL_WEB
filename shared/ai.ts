/** 人机操作手：带观测延迟与瞄准误差的自瞄 + 基于热量/血量/掩体的走位决策 */
import { clamp, wrap, Rng, type V2, type V3 } from './math.ts';
import { clearance, clearLine, FIELD_HALF } from './field.ts';
import * as S from './spec.ts';
import { solveAim, observe } from './autoaim.ts';
import { CAMERA, Vision, type Camera } from './vision.ts';
import type { Input, Loadout, Robot } from './robot.ts';
import type { Rules } from './rules.ts';

export type Level = 'rookie' | 'regional' | 'national' | 'champion';
export const LEVELS: Record<Level, { name: string; desc: string; latency: number; noise: number; drift: number; lead: number; speed: number; spin: number; cover: number; replan: number; juke: number; range: number; tol: number; muzzle: number }> = {
  rookie: { name: '新队员', desc: '不转小陀螺，瞄得慢，常打空', latency: 0.24, noise: 4, drift: 0.05, lead: 0.3, speed: 0.6, spin: 0, cover: 0.1, replan: 1.6, juke: 0, range: 2.1, tol: 2.6, muzzle: 22 },
  regional: { name: '校内赛', desc: '会走位，被打才转小陀螺', latency: 0.13, noise: 2.5, drift: 0.02, lead: 0.75, speed: 0.8, spin: 0.5, cover: 0.45, replan: 1.0, juke: 0.35, range: 2.1, tol: 1.6, muzzle: 23 },
  national: { name: '区域赛', desc: '变向躲自瞄，会用掩体散热', latency: 0.08, noise: 1.5, drift: 0.008, lead: 1, speed: 0.95, spin: 0.85, cover: 0.8, replan: 0.7, juke: 0.85, range: 2.4, tol: 1.15, muzzle: 23.8 },
  champion: { name: '全国赛', desc: '小陀螺加随机变向，拉开距离换血', latency: CAMERA.latency, noise: 1, drift: 0.002, lead: 1, speed: 1, spin: 1, cover: 1, replan: 0.5, juke: 1, range: 2.6, tol: 0.95, muzzle: 24.2 },
};
/** 四档的视觉水平：延迟、测量噪声倍数；最高档和玩家默认的自瞄完全一样 */
const cameraFor = (l: Level): Camera => ({ ...CAMERA, latency: LEVELS[l].latency, posNoise: CAMERA.posNoise * LEVELS[l].noise, yawNoise: CAMERA.yawNoise * LEVELS[l].noise });
export const botLoadout = (l: Level): Loadout => ({ muzzle: LEVELS[l].muzzle, heatGuard: true, powerGuard: true });

// ---------------------------------------------------------------- 栅格 A*
const CELL = 0.1, N = Math.round((2 * FIELD_HALF) / CELL);
const cellOf = (v: number) => clamp(Math.floor((v + FIELD_HALF) / CELL), 0, N - 1);
const posOf = (i: number) => -FIELD_HALF + (i + 0.5) * CELL;
let grid: Float32Array | null = null;
function costGrid(): Float32Array {
  if (grid) return grid;
  grid = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = clearance(posOf(i), posOf(j)); grid[j * N + i] = c < 0.3 ? Infinity : c < 0.42 ? 2.2 : 1; }
  return grid;
}
export function findPath(a: V2, b: V2): V2[] | null {
  const g = costGrid(); const s = cellOf(a[1]) * N + cellOf(a[0]), e = cellOf(b[1]) * N + cellOf(b[0]);
  if (!Number.isFinite(g[e])) return null;
  const cost = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1), open: [number, number][] = [[0, s]]; cost[s] = 0;
  const h = (c: number) => Math.hypot((c % N) - (e % N), Math.floor(c / N) - Math.floor(e / N));
  while (open.length) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [, c] = open.splice(bi, 1)[0];
    if (c === e) break;
    const cx = c % N, cy = Math.floor(c / N);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const n = y * N + x; const w = Number.isFinite(g[n]) ? g[n] : Number.isFinite(g[c]) ? Infinity : 6; // 已卡在障碍边缘时允许脱出
      const k = cost[c] + Math.hypot(dx, dy) * w; if (k < cost[n]) { cost[n] = k; from[n] = c; open.push([k + h(n), n]); }
    }
  }
  if (e !== s && from[e] < 0) return null;
  const cells: V2[] = []; for (let c = e; c !== s && c >= 0; c = from[c]) cells.push([posOf(c % N), posOf(Math.floor(c / N))]);
  return cells.reverse();
}

export class Bot {
  team: 0 | 1; level: Level; rng: Rng;
  private vision: Vision; private guess = 0; private guessAt = -1;
  private path: V2[] = []; private goal: V2 | null = null;
  private nextPlan = 0; private nx = 0; private ny = 0; private hurtAt = -9; private lastHp = -1; private burst = false;
  private seq = 0; private scan = 0; private side = 1; private flipAt = 0;
  mode: 'attack' | 'recover' | 'push' | 'hold' = 'attack';

  constructor(team: 0 | 1, level: Level, seed: number) { this.team = team; this.level = level; this.rng = new Rng(seed * 31 + team + 5); this.vision = new Vision(cameraFor(level), seed * 17 + team + 3); }

  think(robots: [Robot, Robot], t: number, rules: Rules, load: Loadout, live: boolean): Input {
    const me = robots[this.team], en = robots[(1 - this.team) as 0 | 1], L = LEVELS[this.level], dt = S.TICK;
    const out: Input = { seq: ++this.seq, mx: 0, my: 0, yaw: me.gy, pitch: me.gp, fire: false, spin: false, boost: false };
    if (!live || me.hp <= 0) return out;
    if (this.lastHp >= 0 && me.hp < this.lastHp) this.hurtAt = t; this.lastHp = me.hp;

    this.vision.step(me, observe(en, t), en.hp > 0 && !en.offline, t); const tr = this.vision.track;

    // 操作误差：Ornstein-Uhlenbeck 漂移
    const k = 3.2 * dt, sg = L.drift * Math.sqrt(2 * k);
    this.nx += -this.nx * k + sg * this.rng.gauss(); this.ny += -this.ny * k + sg * 0.5 * this.rng.gauss();
    const aim = tr && solveAim(me, tr, t, load.muzzle, L.lead);
    const dist = Math.hypot(en.x - me.x, en.y - me.y);
    if (aim) { out.yaw = wrap(aim.yaw + this.nx); out.pitch = aim.pitch + this.ny; }
    else { // 没锁定：按小地图和经验把云台转向对手大概的方位，等相机看到
      if (t - this.guessAt > 0.35) { this.guessAt = t; this.guess = Math.atan2(en.y - me.y, en.x - me.x) + 0.12 * this.rng.gauss(); }
      out.yaw = wrap(me.gy + clamp(wrap(this.guess - me.gy), -0.12, 0.12)); out.pitch = -0.08;
    }
    if (this.level === 'rookie') { this.scan += dt; out.yaw = wrap(me.gy + clamp(wrap(out.yaw - me.gy), -0.05, 0.05)); }

    // 火控：先攒够热量余量再打一轮，避免一发一发漏
    const room = Math.floor((rules.heatLimit - me.heat) / rules.heatPerShot + 1e-6);
    const need = this.level === 'champion' ? 3 : this.level === 'national' ? 4 : 2;
    if (room >= need) this.burst = true; if (room < 1) this.burst = false;
    const err = aim ? Math.hypot(wrap(aim.yaw - me.gy), aim.pitch - me.gp) : 9, tol = (S.ARMOR_HW * L.tol) / Math.max(0.5, dist);
    out.fire = !!aim && en.hp > 0 && aim.visible && this.burst && aim.facing > (L.tol > 1.5 ? 0.45 : 0.66) && err < tol;

    // 决策
    const left = rules.matchTime - t, lead = me.hp - en.hp;
    const blocked = me.heatLock > 0 || me.speedLock > t;
    if (left < 25 && lead < 0) this.mode = 'push';
    else if (left < 18 && lead > 0 && L.cover > 0.5) this.mode = 'hold';
    else if (blocked || (me.heat > rules.heatLimit * 0.78 && this.rng.next() < L.cover)) this.mode = 'recover';
    else if (me.heat < rules.heatLimit * (this.level === 'champion' ? 0.45 : 0.35)) this.mode = 'attack';
    if (t >= this.nextPlan) { this.nextPlan = t + L.replan * this.rng.range(0.7, 1.3); this.plan(me, en, L); }
    const exposed = clearLine([en.x, en.y, S.PIVOT_Z], [me.x, me.y, S.ARMOR_Z]);
    this.follow(me, en, out, L, dist, exposed && this.mode !== 'hold' ? L.juke : 0, t);
    if (L.spin >= 0.85) out.spin = exposed && dist < 3.8; else if (L.spin > 0) out.spin = t - this.hurtAt < 1.6;
    out.boost = L.speed >= 0.95 && me.cap > 260 && (this.mode === 'push' || (this.mode === 'recover' && exposed));
    return out;
  }

  private plan(me: Robot, en: Robot, L: (typeof LEVELS)[Level]): void {
    let best = -Infinity, goal: V2 | null = null;
    const hide = this.mode === 'recover' || this.mode === 'hold';
    const want = this.mode === 'push' ? 1.5 : L.range;
    const muz: V3 = [en.x, en.y, S.PIVOT_Z + 0.024];
    for (let i = 0; i < 44; i++) {
      const p: V2 = i < 26 ? [me.x + this.rng.gauss() * 0.8, me.y + this.rng.gauss() * 0.8] : [this.rng.range(-2.1, 2.1), this.rng.range(-2.1, 2.1)];
      if (clearance(p[0], p[1]) < 0.36) continue;
      const d = Math.hypot(p[0] - en.x, p[1] - en.y), go = Math.hypot(p[0] - me.x, p[1] - me.y);
      if (d < 0.95) continue;
      const see = clearLine([p[0], p[1], S.PIVOT_Z + 0.024], [en.x, en.y, S.ARMOR_Z], S.BALL_R), seen = clearLine(muz, [p[0], p[1], S.ARMOR_Z], S.BALL_R);
      let s = -go * 0.45 + this.rng.next() * 0.5;
      if (hide) s += (seen ? -2.4 : 1.2) * (0.3 + L.cover) - Math.abs(d - 2.4) * 0.15;
      else { s += (see ? 2 : -0.4) - Math.abs(d - want) * 0.75; if (go > 0.35 && go < 1.3) s += 0.35; }
      if (s > best) { best = s; goal = p; }
    }
    if (goal) { this.goal = goal; this.path = findPath([me.x, me.y], goal) ?? []; }
  }

  private follow(me: Robot, en: Robot, out: Input, L: (typeof LEVELS)[Level], dist: number, juke: number, t: number): void {
    while (this.path.length && Math.hypot(this.path[0][0] - me.x, this.path[0][1] - me.y) < 0.16) this.path.shift();
    let wx = 0, wy = 0;
    if (this.path.length && this.goal) {
      const p = this.path[Math.min(1, this.path.length - 1)]; const dx = p[0] - me.x, dy = p[1] - me.y, l = Math.hypot(dx, dy) || 1;
      const rest = Math.hypot(this.goal[0] - me.x, this.goal[1] - me.y); const sp = L.speed * clamp(rest * 2.4, 0.2, 1);
      wx = (dx / l) * sp; wy = (dy / l) * sp;
    }
    // 被瞄着时垂直于视线随机变向：自瞄按匀速预测，变向那一刻最容易打空
    if (juke > 0) {
      const lx = -(en.y - me.y) / dist, ly = (en.x - me.x) / dist, blocked = clearance(me.x + lx * this.side * 0.32, me.y + ly * this.side * 0.32) < 0.36;
      if (t >= this.flipAt || (blocked && this.flipAt - t < 0.3)) { this.side = -this.side; this.flipAt = t + this.rng.range(0.35, 0.75); }
      const keep = clamp((dist - L.range) * 0.8, -0.5, 0.5) * juke; wx = wx * (1 - 0.7 * juke) + lx * this.side * juke + ((en.x - me.x) / dist) * keep; wy = wy * (1 - 0.7 * juke) + ly * this.side * juke + ((en.y - me.y) / dist) * keep;
    }
    if (dist < 0.95) { const f = (0.95 - dist) * 5; wx += ((me.x - en.x) / dist) * f; wy += ((me.y - en.y) / dist) * f; } // 避免冲撞犯规
    const c = Math.cos(me.gy), s = Math.sin(me.gy); out.mx = clamp(wx * c + wy * s, -1, 1); out.my = clamp(-wx * s + wy * c, -1, 1);
  }
}
