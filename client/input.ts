import { clamp, wrap } from '../shared/math.ts';
import * as S from '../shared/spec.ts';
import type { Aim, Track } from '../shared/autoaim.ts';
import { AutoAim } from '../shared/vision.ts';
import type { Input, Robot } from '../shared/robot.ts';
import type { Rules } from '../shared/rules.ts';
import { CS_YAW } from './ui/settings.ts';

/** 视角目标最多领先云台这么多。再大云台会从另一边绕过去，甩枪就反了 */
const LEAD = 2.9;

/** 键鼠采样 + 自瞄。角度目标是世界系，与云台 IMU 闭环一致 */
export class Controls {
  keys = new Set<string>(); fire = false; aimHeld = false; spin = false; locked = false; /** CS2 灵敏度 */ sens = 1.25; /** 浏览器是否给了不带系统加速的原始输入 */ raw = true; yaw = 0; pitch = 0; gate = true; assist = true; lastAim: Aim | null = null; enabled = false; readonly auto = new AutoAim();
  onKey: (code: string) => void = () => {}; onLock: (on: boolean) => void = () => {}; private canvas: HTMLElement; private synced = false; private turn = 0;
  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    addEventListener('keydown', (e) => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if (e.code === 'Tab' || (e.code === 'Space' && this.enabled)) e.preventDefault(); if (e.repeat) return; this.keys.add(e.code); if (this.enabled && (e.code === 'KeyF' || e.code === 'Space')) this.spin = !this.spin; this.onKey(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.fire = this.aimHeld = false; });
    addEventListener('mousemove', (e) => { if (!this.locked || !this.enabled) return; const k = ((CS_YAW * Math.PI) / 180) * this.sens; this.turn -= e.movementX * k; this.pitch = clamp(this.pitch - e.movementY * k, S.ELEV_MIN, S.ELEV_MAX); });
    addEventListener('mousedown', (e) => { if (!this.locked) return; if (e.button === 0) this.fire = true; if (e.button === 2) this.aimHeld = true; }); addEventListener('mouseup', (e) => { if (e.button === 0) this.fire = false; if (e.button === 2) this.aimHeld = false; }); addEventListener('contextmenu', (e) => { if (this.enabled) e.preventDefault(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.canvas; if (!this.locked) { this.fire = this.aimHeld = false; } this.onLock(this.locked); });
  }
  /** 优先要原始输入。只有浏览器明说不支持时才退回带系统加速的普通锁定 */
  lock(): void {
    const p = this.canvas.requestPointerLock?.({ unadjustedMovement: true } as never) as unknown as Promise<void> | undefined; if (!p?.then) { this.raw = false; return; }
    p.then(() => { this.raw = true; }, (e: DOMException) => { if (e?.name !== 'NotSupportedError') return; this.raw = false; (this.canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); });
  }
  release(): void { if (document.pointerLockElement) document.exitPointerLock(); }
  reset(): void { this.synced = false; this.turn = 0; this.spin = false; this.fire = this.aimHeld = false; this.auto.reset(); }
  /** 由仿真循环以 120Hz 调用 */
  sample(me: Robot, enemy: Track, enemyAlive: boolean, t: number, muzzle: number, rules: Rules): Input {
    if (!this.synced) { this.yaw = me.gy; this.pitch = me.gp; this.synced = true; }
    if (this.turn) { this.yaw = wrap(me.gy + clamp(wrap(this.yaw - me.gy) + this.turn, -LEAD, LEAD)); this.turn = 0; }
    const k = this.keys; let mx = 0, my = 0; if (this.enabled) { mx = +k.has('KeyW') - +k.has('KeyS'); my = +k.has('KeyA') - +k.has('KeyD'); }
    let fire = this.enabled && this.fire; this.lastAim = null;
    const a = this.assist ? this.auto.step(me, enemy, enemyAlive, t, muzzle) : null; // 相机一直在识别，按住右键才接管云台
    if (this.assist && this.enabled && this.aimHeld) {
      if (a) { this.lastAim = a; this.yaw = a.yaw; this.pitch = clamp(a.pitch, S.ELEV_MIN, S.ELEV_MAX); }
      if (this.gate) fire = fire && !!a?.fire; // 火控开着时，没锁定也不开火。想手动打就松开右键
    }
    void rules; return { seq: 0, mx, my, yaw: this.yaw, pitch: this.pitch, fire, spin: this.enabled && this.spin, boost: this.enabled && (k.has('ShiftLeft') || k.has('ShiftRight')) };
  }
}
