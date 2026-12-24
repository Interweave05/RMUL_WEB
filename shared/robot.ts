/** 单台机器人的可序列化状态与运动/发射推进。服务端与客户端预测共用同一份代码。 */
import { clamp, gauss, wrap, type V2, type V3 } from './math.ts';
import { COVER_H, COVER_PARTS, FIELD_HALF, type Convex } from './field.ts';
import * as S from './spec.ts';
import { overspeedLock, type Rules } from './rules.ts';

export interface Input {
  seq: number;
  mx: number; my: number; // 云台坐标系：前 +x，左 +y
  yaw: number; pitch: number; // 云台世界系目标角
  fire: boolean; spin: boolean; boost: boolean;
  /** 这一步由玩家自己写的自瞄程序控制。只用来在排行榜上标注，不影响仿真 */ prog?: boolean;
}
export const NO_INPUT: Input = { seq: 0, mx: 0, my: 0, yaw: 0, pitch: 0, fire: false, spin: false, boost: false };

export interface Loadout {
  /** 摩擦轮设定弹速 m/s。越接近 25 越容易超速被锁 */
  muzzle: number;
  heatGuard: boolean;
  powerGuard: boolean;
}
export const DEFAULT_LOADOUT: Loadout = { muzzle: 23.8, heatGuard: true, powerGuard: true };

/** 全部为数值，便于直接序列化与回放 */
export interface Robot {
  x: number; y: number; yaw: number; vx: number; vy: number; w: number;
  gy: number; gp: number; gyv: number; gpv: number;
  hp: number; heat: number; heatLock: number; speedLock: number; ammo: number; shots: number; nextFire: number;
  buffer: number; cap: number; cut: number; power: number; energyAcc: number;
  yellow: number; blind: number; offline: number;
  firstDamaged: number; firstShot: number; dealt: number; hits: number; healed: number;
}
export const FIELDS: (keyof Robot)[] = ['x', 'y', 'yaw', 'vx', 'vy', 'w', 'gy', 'gp', 'gyv', 'gpv', 'hp', 'heat', 'heatLock', 'speedLock', 'ammo', 'shots', 'nextFire',
  'buffer', 'cap', 'cut', 'power', 'energyAcc', 'yellow', 'blind', 'offline', 'firstDamaged', 'firstShot', 'dealt', 'hits', 'healed'];

export function spawnRobot(x: number, y: number, yaw: number, rules: Rules): Robot {
  return {
    x, y, yaw, vx: 0, vy: 0, w: 0, gy: yaw, gp: 0, gyv: 0, gpv: 0,
    hp: rules.hp, heat: 0, heatLock: 0, speedLock: 0, ammo: rules.ammo, shots: 0, nextFire: 0,
    buffer: rules.bufferEnergy, cap: S.CAP_MAX, cut: 0, power: 0, energyAcc: 0,
    yellow: 0, blind: 0, offline: 0, firstDamaged: -1, firstShot: -1, dealt: 0, hits: 0, healed: 0,
  };
}
export const pack = (r: Robot): number[] => FIELDS.map((f) => Math.round(r[f] * 1e5) / 1e5);
export function unpack(a: number[]): Robot { const r = {} as Robot; for (let i = 0; i < FIELDS.length; i++) r[FIELDS[i]] = a[i]; return r; }

const KP = 1.25, TAU_MAX = 4.2, MU = 0.9;
const K_COPPER = 2.2, K_CORE = 0.0078, P_IDLE = 4;
export const SPEED = 3.0, SPEED_BOOST = 4.0;

/** 小陀螺转速随时间缓变，与实际战队的“变速小陀螺”一致 */
export const spinRate = (t: number) => 9.6 + 2.0 * Math.sin(t * 2.1);

/** 底盘、功率、云台推进一个 tick。t 为本局时间（秒） */
export function stepMotion(r: Robot, u: Input, t: number, rules: Rules, load: Loadout, live: boolean): void {
  const dt = S.TICK;
  const alive = r.hp > 0 && !r.offline;
  const driving = alive && live && r.cut <= t;
  let vtx = 0, vty = 0, wt = 0;
  if (driving) {
    let mx = clamp(u.mx, -1, 1), my = clamp(u.my, -1, 1);
    const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
    const boosting = u.boost && r.cap > 20;
    const top = (boosting || !load.powerGuard ? SPEED_BOOST : SPEED) * (u.spin && load.powerGuard ? 0.72 : 1);
    const c = Math.cos(r.gy), s = Math.sin(r.gy);
    vtx = (mx * c - my * s) * top; vty = (mx * s + my * c) * top;
    if (u.spin) wt = spinRate(t);
    else {
      // 底盘跟随云台：四面对称，取最近的 90° 朝向
      const e = wrap(r.gy - r.yaw); const q = e - (Math.PI / 2) * Math.round(e / (Math.PI / 2));
      wt = clamp(q * 9 + clamp(r.gyv, -6, 6) * 0.9, -8, 8);
    }
  }
  const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
  const bx = r.vx * c + r.vy * s, by = -r.vx * s + r.vy * c; // 车体系速度
  const tx = vtx * c + vty * s, ty = -vtx * s + vty * c;
  const tq = [0, 0, 0, 0], om = [0, 0, 0, 0];
  let A = 0, B = 0, core = P_IDLE;
  const grip = (MU * S.MASS * S.GRAVITY / 4) * S.WHEEL_R;
  for (let i = 0; i < 4; i++) {
    const [px, py, a] = S.WHEELS[i]; const dx = Math.cos(a), dy = Math.sin(a); const arm = px * dy - py * dx;
    om[i] = (bx * dx + by * dy + r.w * arm) / S.WHEEL_R;
    if (driving) {
      const target = (tx * dx + ty * dy + wt * arm) / S.WHEEL_R;
      tq[i] = clamp(KP * (target - om[i]) + 0.12 * Math.sign(target), -TAU_MAX, TAU_MAX);
      tq[i] = clamp(tq[i], -grip, grip);
    } else tq[i] = clamp(-0.02 * om[i], -0.3, 0.3);
    A += K_COPPER * tq[i] * tq[i]; B += tq[i] * om[i]; core += K_CORE * om[i] * om[i];
  }
  // 功率闭环：裁判口径功率 ≤ 上限 + 可动用的缓冲；超级电容另供
  let capPower = 0;
  if (driving) {
    const wantCap = u.boost && r.cap > 0 ? Math.min(180, r.cap / dt) : 0;
    const ref = load.powerGuard ? rules.powerLimit + Math.max(0, r.buffer - 14) * 4 : 1e9;
    const budget = ref + wantCap;
    let k = 1;
    if (A + B + core > budget) { const cc = core - budget; k = A > 1e-9 ? clamp((-B + Math.sqrt(Math.max(0, B * B - 4 * A * cc))) / (2 * A), 0, 1) : 1; }
    for (let i = 0; i < 4; i++) tq[i] *= k;
    const total = Math.max(0, A * k * k + B * k + core);
    capPower = clamp(total - rules.powerLimit, 0, wantCap);
    r.power = total - capPower;
    r.cap -= capPower * dt;
    if (r.power < rules.powerLimit - 6 && r.cap < S.CAP_MAX) { const ch = Math.min(rules.powerLimit - 4 - r.power, 80); r.cap = Math.min(S.CAP_MAX, r.cap + ch * 0.88 * dt); r.power += ch; }
  } else r.power = 0;
  r.energyAcc += r.power * dt;

  let fx = 0, fy = 0, tz = 0;
  for (let i = 0; i < 4; i++) { const [px, py, a] = S.WHEELS[i]; const dx = Math.cos(a), dy = Math.sin(a); const f = tq[i] / S.WHEEL_R; fx += f * dx; fy += f * dy; tz += f * (px * dy - py * dx); }
  const sp = Math.hypot(bx, by); const roll = driving ? 5 : 26;
  if (sp > 1e-4) { const k = Math.min(roll, (sp * S.MASS) / dt) / sp; fx -= bx * k; fy -= by * k; }
  tz -= clamp(r.w * S.INERTIA / dt, -(driving ? 0.3 : 3), driving ? 0.3 : 3);
  r.vx += ((fx * c - fy * s) / S.MASS) * dt; r.vy += ((fx * s + fy * c) / S.MASS) * dt; r.w += (tz / S.INERTIA) * dt;
  r.x += r.vx * dt; r.y += r.vy * dt; r.yaw = wrap(r.yaw + r.w * dt);

  // 云台：二阶伺服，IMU 世界系稳定；断电后俯仰下垂
  const wn = 46, z = 0.86;
  if (alive) {
    const ty_ = live ? u.yaw : r.gy, tp = live ? clamp(u.pitch, S.ELEV_MIN, S.ELEV_MAX) : r.gp;
    const ay = clamp(wn * wn * wrap(ty_ - r.gy) - 2 * z * wn * r.gyv, -520, 520);
    const ap = clamp(wn * wn * (tp - r.gp) - 2 * z * wn * r.gpv, -420, 420);
    r.gyv = clamp(r.gyv + ay * dt, -18, 18); r.gpv = clamp(r.gpv + ap * dt, -14, 14);
  } else {
    r.gyv += (r.w - r.gyv) * 4 * dt; r.gpv += ((-0.34 - r.gp) * 30 - r.gpv * 5) * dt;
  }
  r.gy = wrap(r.gy + r.gyv * dt); r.gp = clamp(r.gp + r.gpv * dt, S.ELEV_MIN, S.ELEV_MAX);
}

/** 裁判系统 10Hz 结算：热量冷却、缓冲能量 */
export function stepReferee10Hz(r: Robot, t: number, rules: Rules): void {
  r.heat = Math.max(0, r.heat - rules.cooling / 10);
  if (r.heat <= 0 && r.heatLock === 1) r.heatLock = 0;
  const p = r.energyAcc / 0.1; r.energyAcc = 0;
  if (r.cut > t) { r.buffer = Math.min(rules.bufferEnergy, r.buffer + rules.powerLimit * 0.1); return; }
  r.buffer = Math.min(rules.bufferEnergy, r.buffer - (p - rules.powerLimit) * 0.1);
  if (r.buffer <= 0) { r.buffer = 0; r.cut = t + rules.powerCutTime; }
}

export interface Shot { id: number; team: 0 | 1; t: number; p: V3; v: V3; speed: number }

export const canFire = (r: Robot, t: number) => r.hp > 0 && !r.offline && r.heatLock === 0 && r.speedLock <= t && r.ammo > 0;

export function muzzlePose(r: Robot): { p: V3; d: V3; side: V3; up: V3 } {
  const cy = Math.cos(r.gy), sy = Math.sin(r.gy), ce = Math.cos(r.gp), se = Math.sin(r.gp);
  const d: V3 = [cy * ce, sy * ce, se], up: V3 = [-cy * se, -sy * se, ce], side: V3 = [-sy, cy, 0];
  const [mx, , mz] = S.MUZZLE;
  return { d, up, side, p: [r.x + d[0] * mx + up[0] * mz, r.y + d[1] * mx + up[1] * mz, S.PIVOT_Z + d[2] * mx + up[2] * mz] };
}

/** 发射机构：弹频、热量、弹速超限。返回射出的弹丸 */
export function stepWeapon(r: Robot, u: Input, t: number, rules: Rules, load: Loadout, team: 0 | 1, seed: number): Shot | null {
  if (!u.fire || t < r.nextFire || !canFire(r, t)) return null;
  if (load.heatGuard && r.heat + rules.heatPerShot > rules.heatLimit) return null;
  const n = r.shots;
  const speed = load.muzzle + S.SPEED_SIGMA * gauss(seed + team * 7919, n, 0);
  const ey = S.DISPERSION * gauss(seed + team * 7919, n, 1), ep = S.DISPERSION * gauss(seed + team * 7919, n, 2);
  const m = muzzlePose(r);
  const d: V3 = [0, 1, 2].map((i) => m.d[i] + m.side[i] * ey + m.up[i] * ep) as V3;
  const l = Math.hypot(d[0], d[1], d[2]);
  // 炮口随车体与云台运动的牵连速度
  const lever = Math.cos(r.gp) * S.MUZZLE[0];
  const v: V3 = [d[0] / l * speed + r.vx + m.side[0] * r.gyv * lever, d[1] / l * speed + r.vy + m.side[1] * r.gyv * lever, d[2] / l * speed + r.gpv * lever];
  r.shots++; r.ammo--;
  // 连发时接着上一发的节拍，停过再打就从这一发重新计。不能让头两发挨得更近，否则会撞上装甲模块 50ms 的检测间隔，第二发白打
  r.nextFire = (t - r.nextFire < S.TICK * 1.5 ? r.nextFire : t) + 1 / S.FIRE_RATE;
  if (r.firstShot < 0) r.firstShot = t;
  r.heat += rules.heatPerShot;
  if (r.heat >= rules.heatLimit + rules.heatHardMargin) r.heatLock = 2;
  else if (r.heat > rules.heatLimit) r.heatLock = Math.max(r.heatLock, 1);
  const lock = overspeedLock(speed, rules.muzzleLimit);
  if (lock > 0) r.speedLock = Math.max(r.speedLock, Number.isFinite(lock) ? t + lock : 1e6);
  return { id: n * 2 + team, team, t, p: m.p, v, speed };
}

// ---------------------------------------------------------------- 碰撞
function footprint(r: Robot): Convex {
  const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
  const pts = S.FOOTPRINT.map(([x, y]): V2 => [r.x + x * c - y * s, r.y + x * s + y * c]);
  const nrm = pts.map((a, i): V2 => { const b = pts[(i + 1) % pts.length]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [dy / l, -dx / l]; });
  return { pts, nrm, cx: r.x, cy: r.y };
}
interface Contact { nx: number; ny: number; depth: number; px: number; py: number }
/** SAT，法线由 b 指向 a */
function collide(a: Convex, b: Convex): Contact | null {
  let depth = Infinity, nx = 0, ny = 0;
  for (const [src, sgn] of [[a, -1], [b, 1]] as [Convex, number][]) {
    for (const n of src.nrm) {
      let amin = Infinity, bmax = -Infinity; const ax = n[0] * sgn, ay = n[1] * sgn;
      for (const p of a.pts) amin = Math.min(amin, p[0] * ax + p[1] * ay);
      for (const p of b.pts) bmax = Math.max(bmax, p[0] * ax + p[1] * ay);
      const o = bmax - amin; if (o <= 0) return null;
      if (o < depth) { depth = o; nx = ax; ny = ay; }
    }
  }
  // 接触点：双方相互侵入顶点的平均
  let sx = 0, sy = 0, k = 0;
  const inside = (p: V2, c: Convex) => c.pts.every((q, i) => (p[0] - q[0]) * c.nrm[i][0] + (p[1] - q[1]) * c.nrm[i][1] <= 1e-6);
  for (const p of a.pts) if (inside(p, b)) { sx += p[0]; sy += p[1]; k++; }
  for (const p of b.pts) if (inside(p, a)) { sx += p[0]; sy += p[1]; k++; }
  if (!k) { sx = (a.cx + b.cx) / 2; sy = (a.cy + b.cy) / 2; k = 1; }
  return { nx, ny, depth, px: sx / k, py: sy / k };
}
/** 返回接近速度（冲击强度） */
function resolve(a: Robot, b: Robot | null, c: Contact): number {
  const rax = c.px - a.x, ray = c.py - a.y;
  let vx = a.vx - a.w * ray, vy = a.vy + a.w * rax; let inv = 1 / S.MASS; const ca = rax * c.ny - ray * c.nx; inv += (ca * ca) / S.INERTIA;
  let rbx = 0, rby = 0, cb = 0;
  if (b) { rbx = c.px - b.x; rby = c.py - b.y; vx -= b.vx - b.w * rby; vy -= b.vy + b.w * rbx; cb = rbx * c.ny - rby * c.nx; inv += 1 / S.MASS + (cb * cb) / S.INERTIA; }
  const vn = vx * c.nx + vy * c.ny;
  const push = Math.max(0, c.depth - 0.001) * (b ? 0.4 : 0.8);
  a.x += c.nx * push; a.y += c.ny * push; if (b) { b.x -= c.nx * push; b.y -= c.ny * push; }
  if (vn >= 0) return 0;
  const j = (-(1 + (vn < -0.5 ? 0.18 : 0)) * vn) / inv;
  const tx = -c.ny, ty = c.nx, vt = vx * tx + vy * ty; const jt = clamp(-vt * S.MASS * 0.3, -0.28 * j, 0.28 * j);
  const ix = c.nx * j + tx * jt, iy = c.ny * j + ty * jt;
  a.vx += ix / S.MASS; a.vy += iy / S.MASS; a.w += (rax * iy - ray * ix) / S.INERTIA;
  if (b) { b.vx -= ix / S.MASS; b.vy -= iy / S.MASS; b.w -= (rbx * iy - rby * ix) / S.INERTIA; }
  return -vn;
}

export interface Impact { x: number; y: number; nx: number; ny: number; speed: number }
export function collideField(r: Robot): Impact[] {
  const out: Impact[] = [];
  for (let it = 0; it < 2; it++) {
    const f = footprint(r);
    for (let axis = 0; axis < 2; axis++) {
      for (const s of [-1, 1]) {
        let depth = 0, sx = 0, sy = 0, k = 0;
        for (const p of f.pts) { const o = p[axis] * s - FIELD_HALF; if (o > 0) { depth = Math.max(depth, o); sx += p[0] * o; sy += p[1] * o; k += o; } }
        if (k > 0) { const n: V2 = [0, 0]; n[axis] = -s; const v = resolve(r, null, { nx: n[0], ny: n[1], depth, px: sx / k, py: sy / k }); if (v > 0.3) out.push({ x: sx / k, y: sy / k, nx: n[0], ny: n[1], speed: v }); }
      }
    }
    for (const part of COVER_PARTS) {
      if (Math.hypot(part.cx - r.x, part.cy - r.y) > 1.1) continue;
      const c = collide(footprint(r), part);
      if (c) { const v = resolve(r, null, c); if (v > 0.3) out.push({ x: c.px, y: c.py, nx: c.nx, ny: c.ny, speed: v }); }
    }
    // 炮管顶到掩体：把车推开并带偏云台
    const m = muzzlePose(r);
    if (m.p[2] < COVER_H + 0.02) for (const part of COVER_PARTS) {
      let best = -Infinity, n: V2 = [0, 0];
      for (let i = 0; i < part.pts.length; i++) { const d = (m.p[0] - part.pts[i][0]) * part.nrm[i][0] + (m.p[1] - part.pts[i][1]) * part.nrm[i][1] - 0.02; if (d > best) { best = d; n = part.nrm[i]; } }
      if (best < 0) {
        const vn = r.vx * n[0] + r.vy * n[1]; if (vn < 0) { r.vx -= n[0] * vn; r.vy -= n[1] * vn; }
        r.x -= n[0] * best * 0.5; r.y -= n[1] * best * 0.5;
        const torque = m.side[0] * n[0] + m.side[1] * n[1]; r.gy = wrap(r.gy + torque * -best * 0.8);
      }
    }
  }
  return out;
}
export function collideRobots(a: Robot, b: Robot): Impact | null {
  if (Math.hypot(a.x - b.x, a.y - b.y) > 0.62) return null;
  const c = collide(footprint(a), footprint(b));
  if (!c) return null;
  const v = resolve(a, b, c);
  return { x: c.px, y: c.py, nx: c.nx, ny: c.ny, speed: v };
}

// ---------------------------------------------------------------- 弹丸命中代理体
export interface Pose { x: number; y: number; yaw: number; gy: number; gp: number }
export const poseOf = (r: Robot): Pose => ({ x: r.x, y: r.y, yaw: r.yaw, gy: r.gy, gp: r.gp });
export function armorCenter(p: { x: number; y: number; yaw: number }, k: number): V3 { const a = p.yaw + (k * Math.PI) / 2; return [p.x + S.ARMOR_R * Math.cos(a), p.y + S.ARMOR_R * Math.sin(a), S.ARMOR_Z]; }
export function armorNormal(yaw: number, k: number): V3 { const a = yaw + (k * Math.PI) / 2, c = Math.cos(S.ARMOR_TILT); return [Math.cos(a) * c, Math.sin(a) * c, Math.sin(S.ARMOR_TILT)]; }

/** 世界点 → 局部坐标（绕 z 转 yaw，再绕 y 抬 tilt），以 o 为原点 */
function toLocal(q: V3, ox: number, oy: number, oz: number, yaw: number, elev: number): V3 {
  const c = Math.cos(yaw), s = Math.sin(yaw), dx = q[0] - ox, dy = q[1] - oy, dz = q[2] - oz;
  const fx = dx * c + dy * s, fy = -dx * s + dy * c, ce = Math.cos(elev), se = Math.sin(elev);
  return [fx * ce + dz * se, fy, -fx * se + dz * ce];
}
function slab(a: V3, b: V3, lo: V3, hi: V3): { t: number; axis: number; sign: number } | null {
  let t0 = 0, t1 = 1, axis = -1, sign = 0;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-12) { if (a[i] < lo[i] || a[i] > hi[i]) return null; continue; }
    const ta = (lo[i] - a[i]) / d, tb = (hi[i] - a[i]) / d; const n = Math.min(ta, tb), f = Math.max(ta, tb);
    if (n > t0) { t0 = n; axis = i; sign = d > 0 ? -1 : 1; }
    if (f < t1) t1 = f;
    if (t0 > t1) return null;
  }
  return axis < 0 ? null : { t: t0, axis, sign };
}
export interface BodyHit { t: number; part: 'armor' | 'body' | 'gimbal'; armor: number; face: boolean; n: V3 }

/** 弹丸本 tick 的线段（p→q）对运动中的机器人（姿态 A→B）求交 */
export function traceRobot(p: V3, q: V3, A: Pose, B: Pose, r = S.BALL_R): BodyHit | null {
  if (Math.min(Math.hypot(p[0] - A.x, p[1] - A.y), Math.hypot(q[0] - B.x, q[1] - B.y)) > 0.75) return null;
  let best: BodyHit | null = null;
  const world = (axis: number, sign: number, yaw: number, elev: number): V3 => {
    const l: V3 = [0, 0, 0]; l[axis] = sign; const ce = Math.cos(elev), se = Math.sin(elev); const f = l[0] * ce - l[2] * se, z = l[0] * se + l[2] * ce; const c = Math.cos(yaw), s = Math.sin(yaw);
    return [f * c - l[1] * s, f * s + l[1] * c, z];
  };
  for (let k = 0; k < 4; k++) {
    const ca = armorCenter(A, k), cb = armorCenter(B, k), ya = A.yaw + (k * Math.PI) / 2, yb = B.yaw + (k * Math.PI) / 2;
    const h = slab(toLocal(p, ca[0], ca[1], ca[2], ya, S.ARMOR_TILT), toLocal(q, cb[0], cb[1], cb[2], yb, S.ARMOR_TILT),
      [-0.024 - r, -S.ARMOR_HW - r, -S.ARMOR_HH - r], [r, S.ARMOR_HW + r, S.ARMOR_HH + r]);
    if (h && (!best || h.t < best.t)) best = { t: h.t, part: 'armor', armor: k, face: h.axis === 0 && h.sign > 0, n: world(h.axis, h.sign, yb, S.ARMOR_TILT) };
  }
  const boxes: [V3, V3, boolean][] = [
    [[-0.2, -0.15, 0.03], [0.17, 0.15, 0.255], false], [[-0.15, -0.21, 0.03], [0.15, 0.21, 0.135], false],
    [[-0.05, -0.05, 0.25], [0.05, 0.05, 0.36], false],
    [[-0.1, -0.062, -0.012], [0.106, 0.062, 0.16], true], [[0.1, -0.024, 0], [0.335, 0.024, 0.052], true],
  ];
  for (const [lo, hi, gimbal] of boxes) {
    const l: V3 = [lo[0] - r, lo[1] - r, lo[2] - r], u: V3 = [hi[0] + r, hi[1] + r, hi[2] + r];
    const a = gimbal ? toLocal(p, A.x, A.y, S.PIVOT_Z, A.gy, A.gp) : toLocal(p, A.x, A.y, 0, A.yaw, 0);
    const b = gimbal ? toLocal(q, B.x, B.y, S.PIVOT_Z, B.gy, B.gp) : toLocal(q, B.x, B.y, 0, B.yaw, 0);
    const h = slab(a, b, l, u);
    if (h && (!best || h.t < best.t)) best = { t: h.t, part: gimbal ? 'gimbal' : 'body', armor: -1, face: false, n: world(h.axis, h.sign, gimbal ? B.gy : B.yaw, gimbal ? B.gp : 0) };
  }
  return best;
}

export function integrateBall(p: V3, v: V3, dt: number): V3 {
  const sp = Math.hypot(v[0], v[1], v[2]);
  v[0] -= S.BALL_DRAG * sp * v[0] * dt; v[1] -= S.BALL_DRAG * sp * v[1] * dt; v[2] -= (S.GRAVITY + S.BALL_DRAG * sp * v[2]) * dt;
  return [p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt];
}
