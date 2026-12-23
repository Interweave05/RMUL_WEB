/** 镜头：第一视角图传、第三人称、转播机位、开场、击毁子弹时间 */
import * as THREE from 'three';
import type { Stage } from './render/stage.ts';
import type { Frame, Timeline } from './session.ts';
import { integrateBall, muzzlePose, traceRobot, poseOf, type Robot } from '../shared/robot.ts';
import { traceField } from '../shared/field.ts';
import { lerp, smooth, type V3 } from '../shared/math.ts';
import { TICK } from '../shared/spec.ts';
import type { GameEvent } from '../shared/world.ts';

export type View = 'fpv' | 'tps' | 'cine' | 'intro';
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class Replay {
  T: number; T0: number; Tshot: number; Thit: number; T1: number; path: V3[] = []; victim: 0 | 1; done = false; lastT: number; dir: V3; side: number; hit: V3;
  constructor(shot: Extract<GameEvent, { e: 'shot' }>, Tshot: number, hit: Extract<GameEvent, { e: 'hit' }>, Thit: number) {
    this.Tshot = Tshot; this.Thit = Thit; this.T0 = Tshot - 62; this.T1 = Thit + 95; this.T = this.lastT = this.T0; this.victim = hit.team; this.hit = hit.p; let p: V3 = [...shot.p]; const v: V3 = [...shot.v]; const n = Math.max(1, Math.round((Thit - Tshot) * 4)); this.path.push(p); for (let i = 0; i < n; i++) { p = integrateBall(p, v, TICK / 4); this.path.push(p); } const l = Math.hypot(shot.v[0], shot.v[1]); this.dir = [shot.v[0] / l, shot.v[1] / l, 0]; this.side = hit.p[0] * -this.dir[1] + hit.p[1] * this.dir[0] > 0 ? -1 : 1;
  }
  get speed(): number { const T = this.T; if (T < this.Tshot - 6) return 0.34; if (T < this.Thit + 1.5) return Math.min(0.06, (this.Thit - this.Tshot) / 2.1 / 120); return lerp(0.10, 0.5, smooth((T - this.Thit) / 60)); }
  advance(dt: number): void { this.lastT = this.T; this.T += (dt / TICK) * this.speed; if (this.T >= this.T1) this.done = true; }
  ball(T: number): V3 { const i = Math.max(0, Math.min(this.path.length - 1, (T - this.Tshot) * 4)); const a = Math.floor(i), b = Math.min(this.path.length - 1, a + 1), k = i - a; return [0, 1, 2].map((j) => lerp(this.path[a][j], this.path[b][j], k)) as V3; }
}
/** 从时间线里找出致命一发 */
export function findKill(tl: Timeline): Replay | null {
  const L = tl.log; let i = L.length - 1; while (i >= 0 && L[i].ev.e !== 'dead') i--; if (i < 0) return null; const dead = L[i].ev as Extract<GameEvent, { e: 'dead' }>;
  let j = i; while (j >= 0 && !(L[j].ev.e === 'hit' && (L[j].ev as { ok: boolean }).ok && (L[j].ev as { team: number }).team === dead.team)) j--; if (j < 0 || L[i].T - L[j].T > 2) return null; const hit = L[j].ev as Extract<GameEvent, { e: 'hit' }>; const s = L.find((q) => q.ev.e === 'shot' && q.ev.id === hit.id && L[j].T - q.T < 120); return s ? new Replay(s.ev as Extract<GameEvent, { e: 'shot' }>, s.T, hit, L[j].T) : null;
}

export class Director {
  fov = 62; private cineT = 0; private cineI = 0; private cur = { p: v3(0, -5, 2), q: v3(0, 0, 0.2), f: 40 }; private shakeK = 0; private tp = v3(0, 0, 0);
  shake(k: number): void { this.shakeK = Math.min(1, this.shakeK + k); }
  private set(st: Stage, p: THREE.Vector3, q: THREE.Vector3, f: number, up = v3(0, 0, 1)): void { const c = st.camera; c.up.copy(up); c.position.copy(p); c.lookAt(q); const ff = c.aspect < 1.5 ? f * Math.min(1.35, 1.5 / c.aspect) : f; if (Math.abs(c.fov - ff) > 0.01) { c.fov = ff; c.updateProjectionMatrix(); } }

  fpv(st: Stage, i: 0 | 1, r: Robot, dt: number): void {
    const e = st.robots[i].eye.getWorldPosition(this.tp), m = muzzlePose(r); this.shakeK *= Math.exp(-dt * 9); const s = this.shakeK * 0.012, n = performance.now();
    const d = v3(...m.d), up = v3(...m.up); d.addScaledVector(up, Math.sin(n * 0.09) * s).addScaledVector(v3(...m.side), Math.sin(n * 0.071 + 2) * s); this.set(st, e, e.clone().add(d), this.fov, up);
  }
  tps(st: Stage, r: Robot, dt: number): void {
    const m = muzzlePose(r), c = Math.cos(r.gy), s = Math.sin(r.gy); this.shakeK *= Math.exp(-dt * 9); const back = 0.98 - Math.max(0, r.gp) * 0.5, side = -0.36, h = 0.78 - r.gp * 0.7; const p = v3(r.x - c * back - s * side, r.y - s * back + c * side, h); p.x += (Math.random() - 0.5) * this.shakeK * 0.02; p.z += (Math.random() - 0.5) * this.shakeK * 0.02; this.set(st, p, v3(r.x + m.d[0] * 4, r.y + m.d[1] * 4, 0.40 + m.d[2] * 4), this.fov * 0.94);
  }
  /** 自动转播：机位轮换，始终框住两台车 */
  cine(st: Stage, f: Frame, dt: number, time: number): void {
    this.cineT -= dt; if (this.cineT <= 0) { this.cineI = (this.cineI + 1) % 6; this.cineT = [9, 6.5, 8, 6.5, 8, 7][this.cineI]; this.cur.f = -1; }
    const [a, b] = f.robots, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, gap = Math.hypot(a.x - b.x, a.y - b.y); let p: THREE.Vector3, q = v3(mx, my, 0.16), fv = 34;
    const chase = (r: Robot, o: Robot, sd: number) => { const dx = o.x - r.x, dy = o.y - r.y, l = Math.hypot(dx, dy) || 1; p = v3(r.x - (dx / l) * 0.95 - (dy / l) * 0.42 * sd, r.y - (dy / l) * 0.95 + (dx / l) * 0.42 * sd, 0.52); q = v3(r.x + dx * 0.45, r.y + dy * 0.45, 0.24); fv = 46; };
    switch (this.cineI) {
      case 0: { const an = time * 0.11; p = v3(mx + Math.cos(an) * 3.5, my + Math.sin(an) * 3.5, 1.35); fv = 34 + gap * 3; break; }
      case 1: chase(a, b, 1); break;
      case 2: p = v3(-2.75 + Math.sin(time * 0.2) * 0.4, -2.75, 0.55); fv = 30 + gap * 2; break;
      case 3: chase(b, a, -1); break;
      case 4: p = v3(mx * 0.4 + Math.sin(time * 0.13) * 0.5, -3.5, 3.5); fv = 44; q = v3(mx * 0.6, my * 0.6, 0); break;
      default: p = v3(2.85, 1.4 + Math.sin(time * 0.17) * 1.1, 0.42); fv = 34 + gap * 2;
    }
    p = p!; if (this.cur.f < 0) { this.cur.p.copy(p); this.cur.q.copy(q); this.cur.f = fv; } const k = 1 - Math.exp(-dt * 2.6); this.cur.p.lerp(p, k); this.cur.q.lerp(q, 1 - Math.exp(-dt * 4)); this.cur.f += (fv - this.cur.f) * k; this.set(st, this.cur.p, this.cur.q, this.cur.f);
  }
  /** 自检阶段：先环绕己方，再推向对手。u: 0..1 */
  intro(st: Stage, f: Frame, me: 0 | 1, u: number): void {
    const first = u < 0.52, r = f.robots[first ? me : 1 - me], k = first ? u / 0.52 : (u - 0.52) / 0.48; const base = r.yaw + (first ? -0.95 : 0.75), an = base + (first ? 1 : -1) * k * 0.75, R = first ? lerp(1.15, 0.92, k) : lerp(0.86, 1.2, k); const p = v3(r.x + Math.cos(an) * R, r.y + Math.sin(an) * R, first ? lerp(0.2, 0.42, k) : lerp(0.5, 0.26, k)); this.cineT = 0; this.set(st, p, v3(r.x, r.y, first ? lerp(0.16, 0.26, k) : lerp(0.28, 0.2, k)), 42);
  }
  replay(st: Stage, rp: Replay, f: Frame): void {
    const b = rp.ball(Math.min(rp.T, rp.Thit)), d = rp.dir, s = rp.side; const pre = smooth((rp.T - rp.Tshot + 8) / 8), post = smooth((rp.T - rp.Thit) / 40); const v = f.robots[rp.victim];
    // 击发前跟着射手的枪口走；机位被掩体或围挡挡住就换到另一侧
    const mz = muzzlePose(f.robots[1 - rp.victim]), live = rp.T < rp.Tshot, muz = live ? mz.p : rp.path[0], md = live ? mz.d : d;
    const at = (sd: number) => v3(muz[0] - md[0] * 0.34 - md[1] * sd * 0.62, muz[1] - md[1] * 0.34 + md[0] * sd * 0.62, muz[2] + 0.12); let pa = at(s); if (traceField(muz, [pa.x, pa.y, pa.z], 0.04)) { const alt = at(-s); if (!traceField(muz, [alt.x, alt.y, alt.z], 0.04)) pa = alt; else pa.lerp(v3(...muz), 0.5); }
    const qa = v3(muz[0] + md[0] * 0.12, muz[1] + md[1] * 0.12, muz[2] - 0.04); const pb = v3(b[0] - d[0] * 0.26 - d[1] * s * 0.12, b[1] - d[1] * 0.26 + d[0] * s * 0.12, b[2] + 0.06), qb = v3(b[0] + d[0] * 0.6, b[1] + d[1] * 0.6, b[2] - 0.02); const ang = post * 0.9; const px = -d[0] * Math.cos(ang) - d[1] * s * Math.sin(ang), py = -d[1] * Math.cos(ang) + d[0] * s * Math.sin(ang); const pc = v3(v.x + px * 1.15, v.y + py * 1.15, 0.5), qc = v3(v.x, v.y, 0.18); const p = pa.lerp(pb, pre).lerp(pc, post), q = qa.lerp(qb, pre).lerp(qc, post); this.set(st, p, q, lerp(lerp(40, 46, pre), 40, post));
  }
  /** 当前云台指向的弹着点（屏幕归一化坐标），供准星使用 */
  impact(st: Stage, me: Robot, enemy: Robot, speed: number): { x: number; y: number; dist: number; enemy: boolean } | null {
    const m = muzzlePose(me); let p: V3 = m.p; const v: V3 = [m.d[0] * speed + me.vx, m.d[1] * speed + me.vy, m.d[2] * speed]; let on = false, d = 0;
    for (let i = 0; i < 90; i++) { const q = integrateBall(p, v, TICK); const f = traceField(p, q, 0), h = traceRobot(p, q, poseOf(enemy), poseOf(enemy)); if (h && (!f || h.t < f.t)) { on = true; p = [p[0] + (q[0] - p[0]) * h.t, p[1] + (q[1] - p[1]) * h.t, p[2] + (q[2] - p[2]) * h.t]; break; } if (f) { p = [p[0] + (q[0] - p[0]) * f.t, p[1] + (q[1] - p[1]) * f.t, p[2] + (q[2] - p[2]) * f.t]; break; } p = q; if (Math.hypot(p[0] - me.x, p[1] - me.y) > 9) break; }
    d = Math.hypot(p[0] - m.p[0], p[1] - m.p[1], p[2] - m.p[2]); const c = st.camera; c.updateMatrixWorld(); const s = v3(...p).project(c); if (s.z > 1) return null; return { x: s.x, y: s.y, dist: d, enemy: on };
  }
}
