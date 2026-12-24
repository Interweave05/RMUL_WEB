/**
 * 视觉自瞄链路：相机采样 -> 处理延迟 -> 跟踪滤波 -> 弹道解算。玩家和 AI 共用。
 * 相机只给出带噪声的位置和朝向；速度、转速由滤波器估计，所以目标急停变向时预测会偏，刚看到目标时也要几帧才能锁定。
 */
import { clamp, wrap, Rng, type V3 } from './math.ts';
import { clearLine } from './field.ts';
import * as S from './spec.ts';
import { solveAim, type Aim, type Track } from './autoaim.ts';
import { armorCenter, armorNormal, type Robot } from './robot.ts';

export interface Camera {
  /** 帧率 */ rate: number;
  /** 从曝光到结果可用的延迟，秒 */ latency: number;
  /** 位置、朝向测量噪声，1σ */ posNoise: number; yawNoise: number;
  /** 水平视场角，弧度 */ fov: number;
  range: number;
  /** 多久看不到就放弃跟踪，秒 */ timeout: number;
  /** 连续识别多少帧才算锁定 */ confirm: number;
}
/** 数值取自本地仿真项目 roboduel/config.py 的 sensor 一节；confirm 是常见视觉方案的做法 */
export const CAMERA: Camera = { rate: 60, latency: 0.06, posNoise: 0.008, yawNoise: 0.008, fov: (100 * Math.PI) / 180, range: 12, timeout: 0.25, confirm: 5 };
/** 玩家可调的部分。联机时整个房间用房主这一套 */
export interface VisionConfig { latency: number; noise: number; fov: number; timeout: number }
export const DEFAULT_VISION: VisionConfig = { latency: CAMERA.latency, noise: CAMERA.posNoise, fov: 100, timeout: CAMERA.timeout };
/** [最小, 最大]：延迟秒，误差米（朝向误差取同样大小的弧度），视场角度，丢失超时秒 */
export const VISION_LIMITS: Record<keyof VisionConfig, [number, number]> = { latency: [0, 0.2], noise: [0, 0.05], fov: [40, 140], timeout: [0.05, 1] };
export function cleanVision(v: unknown): VisionConfig {
  const o = { ...DEFAULT_VISION }, s = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  for (const k of Object.keys(VISION_LIMITS) as (keyof VisionConfig)[]) { const x = s[k]; if (typeof x === 'number' && Number.isFinite(x)) o[k] = clamp(x, ...VISION_LIMITS[k]); } return o;
}
export const cameraOf = (v: VisionConfig): Camera => ({ ...CAMERA, latency: v.latency, posNoise: v.noise, yawNoise: v.noise, fov: (v.fov * Math.PI) / 180, timeout: v.timeout });
/** 装甲板与视线夹角太大时灯条识别不出来 */
const MIN_FACING = 0.4;
/** 目标机动强度（过程噪声），决定滤波器跟得多快：平移 m/s²，旋转 rad/s² */
const ACCEL = 6, ANG_ACCEL = 22;

/** 一维匀速模型卡尔曼滤波 */
class Axis {
  p = 0; v = 0; private a = 0; private b = 0; private c = 0;
  init(p: number, r: number, sv: number): void { this.p = p; this.v = 0; this.a = r * r; this.b = 0; this.c = sv * sv; }
  predict(dt: number, acc: number): void {
    const q = acc * acc; this.p += this.v * dt;
    this.a += 2 * dt * this.b + dt * dt * this.c + (q * dt ** 4) / 4; this.b += dt * this.c + (q * dt ** 3) / 2; this.c += q * dt * dt;
  }
  update(err: number, sigma: number): void {
    const r = Math.max(1e-4, sigma), s = this.a + r * r, k = this.a / s, g = this.b / s; this.p += k * err; this.v += g * err;
    this.c -= g * this.b; this.b *= 1 - k; this.a *= 1 - k;
  }
}

/** 相机此刻能识别到哪几块装甲板。any 为 true 时找到一块就停 */
function platesSeen(me: Robot, en: { x: number; y: number; yaw: number }, cam: Camera, any: boolean): number[] {
  const out: number[] = [];
  const c = Math.cos(me.gy), s = Math.sin(me.gy); const eye: V3 = [me.x + c * S.EYE[0] - s * S.EYE[1], me.y + s * S.EYE[0] + c * S.EYE[1], S.PIVOT_Z + S.EYE[2]];
  for (let k = 0; k < 4; k++) {
    const p = armorCenter(en, k), n = armorNormal(en.yaw, k), dx = p[0] - eye[0], dy = p[1] - eye[1], d = Math.hypot(dx, dy);
    if (d > cam.range || -(dx * n[0] + dy * n[1]) / Math.max(1e-6, d) < MIN_FACING) continue;
    if (Math.abs(wrap(Math.atan2(dy, dx) - me.gy)) < cam.fov / 2 && clearLine(eye, p)) { out.push(k); if (any) break; }
  }
  return out;
}
export const detectable = (me: Robot, en: { x: number; y: number; yaw: number }, cam: Camera): boolean => platesSeen(me, en, cam, true).length > 0;

/** 一帧识别结果，已带误差和延迟。t 是曝光时刻；x、y、yaw 是对手底盘中心和朝向；armors 是看得见的装甲板，yaw 是板面朝外的方向 */
export interface VisionFrame { t: number; x: number; y: number; yaw: number; armors: { id: number; x: number; y: number; z: number; yaw: number }[] }

export type VisionState = 'none' | 'detecting' | 'tracking';
export class Vision {
  state: VisionState = 'none'; private cam: Camera; private rng: Rng; private queue: { due: number; t: number; x: number; y: number; yaw: number; seen: number[] }[] = []; /** 每帧结果可用时调用，给玩家自己写的自瞄程序用 */ onFrame: ((f: VisionFrame) => void) | null = null;
  private ax = new Axis(); private ay = new Axis(); private aw = new Axis(); private t = -1; private frames = 0; private nextFrame = 0; private seen = -1;
  constructor(cam: Camera, seed: number) { this.cam = cam; this.rng = new Rng(seed); }
  reset(): void { this.state = 'none'; this.queue = []; this.t = -1; this.frames = 0; this.nextFrame = 0; this.seen = -1; }

  /** 每个仿真步调用。en 是带时间戳的对手真实位姿，联机时会比 now 旧，这段网络延迟和处理延迟取大不相加 */
  step(me: Robot, en: Track, lit: boolean, now: number): void {
    const C = this.cam; if (en.t < this.seen) this.reset();
    if (en.t > this.seen && en.t + 1e-9 >= this.nextFrame) {
      this.seen = en.t; this.nextFrame = Math.max(this.nextFrame + 1 / C.rate, en.t);
      if (lit && detectable(me, en, C)) this.queue.push({ due: en.t + C.latency, t: en.t, x: en.x + C.posNoise * this.rng.gauss(), y: en.y + C.posNoise * this.rng.gauss(), yaw: en.yaw + C.yawNoise * this.rng.gauss(), seen: this.onFrame ? platesSeen(me, en, C, false) : [] });
    }
    while (this.queue.length && this.queue[0].due <= now + 1e-9) { const m = this.queue.shift()!; this.fuse(m); this.onFrame?.({ t: m.t, x: m.x, y: m.y, yaw: wrap(m.yaw), armors: m.seen.map((id) => { const [x, y, z] = armorCenter(m, id), n = armorNormal(m.yaw, id); return { id, x, y, z, yaw: Math.atan2(n[1], n[0]) }; }) }); }
    // 和最新收到的画面比，不和本机时钟比，否则网络延迟会被误判成丢失
    if (this.state !== 'none' && this.seen - this.t > C.latency + C.timeout) { this.state = 'none'; this.frames = 0; }
  }
  private fuse(m: { t: number; x: number; y: number; yaw: number }): void {
    const C = this.cam;
    if (this.state === 'none') { this.ax.init(m.x, C.posNoise, 1.5); this.ay.init(m.y, C.posNoise, 1.5); this.aw.init(m.yaw, C.yawNoise, 5); this.t = m.t; this.frames = 1; this.state = 'detecting'; return; }
    const dt = m.t - this.t; this.t = m.t; this.ax.predict(dt, ACCEL); this.ay.predict(dt, ACCEL); this.aw.predict(dt, ANG_ACCEL);
    this.ax.update(m.x - this.ax.p, C.posNoise); this.ay.update(m.y - this.ay.p, C.posNoise); this.aw.update(wrap(m.yaw - this.aw.p), C.yawNoise);
    if (++this.frames >= C.confirm) this.state = 'tracking';
  }
  /** 当前跟踪结果，时间戳是最后一帧的曝光时刻 */
  get track(): Track | null { return this.state === 'tracking' ? { t: this.t, x: this.ax.p, y: this.ay.p, vx: this.ax.v, vy: this.ay.v, yaw: wrap(this.aw.p), w: this.aw.v } : null; }
}

/** 玩家的自瞄。相机一直在跑，按住右键才接管云台 */
export class AutoAim {
  vision: Vision; private seed: number; private key = ''; private hook: ((f: VisionFrame) => void) | null = null; private armor = -1;
  constructor(seed = 991, cfg: VisionConfig = DEFAULT_VISION) { this.seed = seed; this.vision = new Vision(cameraOf(cfg), seed); this.key = JSON.stringify(cfg); }
  configure(cfg: VisionConfig): void { const k = JSON.stringify(cfg); if (k !== this.key) { this.key = k; this.vision = new Vision(cameraOf(cfg), this.seed); this.vision.onFrame = this.hook; } }
  onFrame(f: ((f: VisionFrame) => void) | null): void { this.hook = this.vision.onFrame = f; }
  reset(): void { this.vision.reset(); this.armor = -1; }
  step(me: Robot, en: Track, lit: boolean, now: number, muzzle: number): Aim | null { this.vision.step(me, en, lit, now); const tr = this.vision.track, a = tr && solveAim(me, tr, now, muzzle, 1, 0, this.armor); this.armor = a ? a.armor : -1; return a; }
}
