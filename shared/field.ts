/** 场地几何（1:1）：2026 手册图 4-2..4-4，2027 手册图 4-4..4-6，两赛季尺寸相同。z 轴向上，单位米。 */
import type { V2, V3 } from './math.ts';

export const FIELD_HALF = 2.5;
export const BORDER_W = 0.3;
export const BORDER_H = 0.25;
export const COVER_H = 0.42;
export const STAGE_HALF = 3.6;
export const HALL_Z = -0.34;

const PROFILE: V2[] = [[-0.6, 0.05], [-0.45, 0.2], [-0.325, 0.075], [0.475, 0.075], [0.6, -0.05], [0.45, -0.2], [0.325, -0.075], [-0.475, -0.075]];
const PARTS = [[7, 6, 3, 2], [0, 7, 2, 1], [6, 5, 4, 3]].map((ids) => ids.map((i) => PROFILE[i]));
const C = Math.SQRT1_2;
const rot = ([x, y]: V2): V2 => [C * x - C * y, C * x + C * y];
const tip = rot(PROFILE[4]);
/** 图 4-3：第一块掩体右上尖角距左边 2066、距上边 2050 */
export const COVER_CENTER: V2 = [2.066 - 2.5 - tip[0], 2.5 - 2.05 - tip[1]];
export const COVERS: V2[] = [COVER_CENTER, [-COVER_CENTER[0], -COVER_CENTER[1]]];

export interface Convex { pts: V2[]; nrm: V2[]; cx: number; cy: number }
export function makeConvex(points: V2[]): Convex {
  let area = 0;
  for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const pts = area > 0 ? points : [...points].reverse();
  const nrm = pts.map((a, i): V2 => { const b = pts[(i + 1) % pts.length]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [dy / l, -dx / l]; });
  return { pts, nrm, cx: pts.reduce((s, p) => s + p[0], 0) / pts.length, cy: pts.reduce((s, p) => s + p[1], 0) / pts.length };
}
/** 每块掩体拆成 3 个凸多边形 */
export const COVER_PARTS: Convex[] = COVERS.flatMap((c) => PARTS.map((part) => makeConvex(part.map((p): V2 => { const r = rot(p); return [r[0] + c[0], r[1] + c[1]]; }))));

/** 启动区：红方左上、蓝方右下；0 = 红，1 = 蓝 */
export const STARTS: { x: number; y: number; yaw: number }[] = [
  { x: -2, y: 2, yaw: -Math.PI / 4 },
  { x: 2, y: -2, yaw: (3 * Math.PI) / 4 },
];

export interface Hit { t: number; n: V3; kind: 'floor' | 'wall' | 'cover' }

/** 线段（球心轨迹，半径 r）与场地求交，返回最早命中 */
export function traceField(p: V3, q: V3, r: number): Hit | null {
  let best: Hit | null = null;
  const d: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const take = (t: number, n: V3, kind: Hit['kind']) => { if (t >= 0 && t <= 1 && (!best || t < best.t)) best = { t, n, kind }; };
  // 水平面：场内地面、围挡顶面、舞台、展厅地面
  if (d[2] < 0) {
    const flat = (z: number, inside: (x: number, y: number) => boolean) => {
      const t = (z + r - p[2]) / d[2];
      if (t >= -1e-6 && t <= 1 && inside(p[0] + d[0] * t, p[1] + d[1] * t)) take(Math.max(0, t), [0, 0, 1], 'floor');
    };
    const m = (x: number, y: number) => Math.max(Math.abs(x), Math.abs(y));
    flat(0, (x, y) => m(x, y) <= FIELD_HALF);
    flat(BORDER_H, (x, y) => { const k = m(x, y); return k > FIELD_HALF && k <= FIELD_HALF + BORDER_W; });
    flat(-0.004, (x, y) => { const k = m(x, y); return k > FIELD_HALF + BORDER_W && k <= STAGE_HALF; });
    flat(HALL_Z, (x, y) => m(x, y) > STAGE_HALF);
  }
  // 围挡内侧面 / 外侧面
  for (let a = 0; a < 2; a++) {
    for (const s of [-1, 1]) {
      if (d[a] * s > 0) {
        const t = (s * FIELD_HALF - s * r - p[a]) / d[a];
        if (t >= 0 && t <= 1 && p[2] + d[2] * t < BORDER_H && Math.abs(p[1 - a] + d[1 - a] * t) <= FIELD_HALF) { const n: V3 = [0, 0, 0]; n[a] = -s; take(t, n, 'wall'); }
      } else if (d[a] * s < 0) {
        const t = (s * (FIELD_HALF + BORDER_W) + s * r - p[a]) / d[a];
        if (t >= 0 && t <= 1 && p[2] + d[2] * t < BORDER_H && Math.abs(p[1 - a] + d[1 - a] * t) <= FIELD_HALF + BORDER_W) { const n: V3 = [0, 0, 0]; n[a] = s; take(t, n, 'wall'); }
      }
    }
  }
  for (const c of COVER_PARTS) { const h = traceConvex(p, d, c, COVER_H, r); if (h) take(h.t, h.n, 'cover'); }
  return best;
}

function traceConvex(p: V3, d: V3, c: Convex, height: number, r: number): { t: number; n: V3 } | null {
  let t0 = 0, t1 = 1; let n: V3 | null = null;
  for (let i = 0; i < c.pts.length; i++) {
    const nx = c.nrm[i][0], ny = c.nrm[i][1];
    const dist = (p[0] - c.pts[i][0]) * nx + (p[1] - c.pts[i][1]) * ny - r;
    const v = d[0] * nx + d[1] * ny;
    if (Math.abs(v) < 1e-12) { if (dist > 0) return null; continue; }
    const t = -dist / v;
    if (v < 0) { if (t > t0) { t0 = t; n = [nx, ny, 0]; } } else if (t < t1) t1 = t;
    if (t0 > t1) return null;
  }
  const top = p[2] - height - r;
  if (Math.abs(d[2]) < 1e-12) { if (top > 0) return null; } else {
    const t = -top / d[2];
    if (d[2] < 0) { if (t > t0) { t0 = t; n = [0, 0, 1]; } } else if (t < t1) t1 = t;
    if (t0 > t1) return null;
  }
  return n ? { t: t0, n } : null;
}

/** 视线检测（零半径）。被掩体遮挡返回 false */
export function clearLine(a: V3, b: V3, r = 0): boolean {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (const c of COVER_PARTS) if (traceConvex(a, d, c, COVER_H, r)) return false;
  return true;
}

/** 点到最近障碍（掩体、围挡）的距离，AI 寻路用 */
export function clearance(x: number, y: number): number {
  let best = FIELD_HALF - Math.max(Math.abs(x), Math.abs(y));
  for (const c of COVER_PARTS) {
    let inside = true, dist = Infinity;
    for (let i = 0; i < c.pts.length; i++) {
      const a = c.pts[i], b = c.pts[(i + 1) % c.pts.length];
      if ((x - a[0]) * c.nrm[i][0] + (y - a[1]) * c.nrm[i][1] > 0) inside = false;
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const u = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey)));
      dist = Math.min(dist, Math.hypot(x - a[0] - ex * u, y - a[1] - ey * u));
    }
    best = Math.min(best, inside ? -dist : dist);
  }
  return best;
}
