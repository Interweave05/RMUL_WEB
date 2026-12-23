export const TAU = Math.PI * 2;
export const wrap = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU);
export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerpAngle = (a: number, b: number, t: number) => a + wrap(b - a) * t;
export const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
export type V2 = [number, number];
export type V3 = [number, number, number];
export const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len3 = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** 可由种子+序号直接取值的哈希随机数：预测端与服务端对同一发弹丸得到相同散布 */
export function hash01(seed: number, n: number, k: number): number {
  let h = (seed ^ Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return ((h >>> 0) + 0.5) / 4294967296;
}
/** 标准正态，截断到 ±3σ */
export function gauss(seed: number, n: number, k: number): number {
  const u = hash01(seed, n, k * 2), v = hash01(seed, n, k * 2 + 1);
  return clamp(Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v), -3, 3);
}
export class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  gauss(): number { return Math.sqrt(-2 * Math.log(this.next() + 1e-12)) * Math.cos(TAU * this.next()); }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
}
