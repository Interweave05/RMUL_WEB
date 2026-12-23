import { clamp, wrap, Rng } from '../shared/math.ts';
import * as S from '../shared/spec.ts';
import { solveAim, type Aim, type Track } from '../shared/autoaim.ts';
import type { Input, Robot } from '../shared/robot.ts';
import type { Rules } from '../shared/rules.ts';

/** 键鼠采样 + 自瞄。角度目标是世界系，与云台 IMU 闭环一致 */
export class Controls {
  keys = new Set<string>(); fire = false; aimHeld = false; spin = false; locked = false; sens = 1; yaw = 0; pitch = 0; gate = true; assist = true; lastAim: Aim | null = null; enabled = false;
  onKey: (code: string) => void = () => {}; onLock: (on: boolean) => void = () => {}; private canvas: HTMLElement; private synced = false; private nx = 0; private ny = 0; private rng = new Rng(991); private hist: Track[] = [];
  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    addEventListener('keydown', (e) => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if (e.code === 'Tab' || (e.code === 'Space' && this.enabled)) e.preventDefault(); if (e.repeat) return; this.keys.add(e.code); if (this.enabled && (e.code === 'KeyF' || e.code === 'Space')) this.spin = !this.spin; this.onKey(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.fire = this.aimHeld = false; });
    addEventListener('mousemove', (e) => { if (!this.locked || !this.enabled) return; const k = 0.0021 * this.sens; this.yaw = wrap(this.yaw - e.movementX * k); this.pitch = clamp(this.pitch - e.movementY * k, S.ELEV_MIN, S.ELEV_MAX); });
    addEventListener('mousedown', (e) => { if (!this.locked) return; if (e.button === 0) this.fire = true; if (e.button === 2) this.aimHeld = true; }); addEventListener('mouseup', (e) => { if (e.button === 0) this.fire = false; if (e.button === 2) this.aimHeld = false; }); addEventListener('contextmenu', (e) => { if (this.enabled) e.preventDefault(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.canvas; if (!this.locked) { this.fire = this.aimHeld = false; } this.onLock(this.locked); });
  }
  lock(): void { const p = this.canvas.requestPointerLock?.({ unadjustedMovement: true } as never) as unknown as Promise<void> | undefined; p?.catch?.(() => { (this.canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); }); }
  release(): void { if (document.pointerLockElement) document.exitPointerLock(); }
  reset(): void { this.synced = false; this.spin = false; this.fire = this.aimHeld = false; this.hist = []; }
  /** 由仿真循环以 120Hz 调用 */
  sample(me: Robot, enemy: Track, enemyAlive: boolean, t: number, muzzle: number, rules: Rules): Input {
    if (!this.synced) { this.yaw = me.gy; this.pitch = me.gp; this.synced = true; }
    const k = this.keys; let mx = 0, my = 0; if (this.enabled) { mx = +k.has('KeyW') - +k.has('KeyS'); my = +k.has('KeyA') - +k.has('KeyD'); }
    let fire = this.enabled && this.fire; this.lastAim = null; const last = this.hist[this.hist.length - 1]; if (!last || enemy.t !== last.t) this.hist.push(enemy); while (this.hist.length > 2 && t - this.hist[1].t > 0.03) this.hist.shift(); if (last && enemy.t < last.t) this.hist = [enemy];
    if (this.enabled && this.assist && this.aimHeld && enemyAlive) {
      const a = solveAim(me, this.hist[0], t, muzzle); const off = Math.abs(wrap(a.yaw - me.gy)); this.nx += -this.nx * 0.03 + 0.0009 * this.rng.gauss(); this.ny += -this.ny * 0.03 + 0.0007 * this.rng.gauss();
      if (off < 0.7 && a.visible) { this.lastAim = a; this.yaw = wrap(a.yaw + this.nx); this.pitch = clamp(a.pitch + this.ny, S.ELEV_MIN, S.ELEV_MAX); if (this.gate) fire = fire && a.fire; }
    }
    void rules; return { seq: 0, mx, my, yaw: this.yaw, pitch: this.pitch, fire, spin: this.enabled && this.spin, boost: this.enabled && (k.has('ShiftLeft') || k.has('ShiftRight')) };
  }
}
