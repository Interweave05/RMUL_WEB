import { clamp, wrap } from '../shared/math.ts';
import * as S from '../shared/spec.ts';
import type { Aim, Track } from '../shared/autoaim.ts';
import { AutoAim } from '../shared/vision.ts';
import { Program } from './program.ts';
import { NO_INPUT, type Input, type Robot } from '../shared/robot.ts';
import type { Rules } from '../shared/rules.ts';
import { CS_YAW } from './ui/settings.ts';

/** 视角目标最多领先云台这么多。再大云台会从另一边绕过去，甩枪就反了 */
const LEAD = 2.9;

/** 键鼠采样 + 自瞄。角度目标是世界系，与云台 IMU 闭环一致 */
export class Controls {
  keys = new Set<string>(); fire = false; aimHeld = false; spin = false; locked = false; /** CS2 灵敏度 */ sens = 1.25; /** 浏览器是否给了不带系统加速的原始输入 */ raw = true; yaw = 0; pitch = 0; gate = true; assist = true; lastAim: Aim | null = null; enabled = false; readonly auto = new AutoAim();
  /** 玩家自己写的自瞄。target 每换一个对手加一，foeHp 由主循环写入；aiming 表示云台正由自瞄控制；last 是最近一步的操作 */
  readonly program: Program; target = 0; foeHp = 200; aiming = false; last: Input = NO_INPUT;
  onKey: (code: string) => void = () => {}; onLock: (on: boolean) => void = () => {}; private canvas: HTMLElement; private synced = false; private turn = 0;
  constructor(canvas: HTMLElement, program = new Program(() => '')) {
    this.canvas = canvas; this.program = program; this.auto.onFrame((f) => { if (this.program.on) this.program.frames.push(f); });
    addEventListener('keydown', (e) => { if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return; if (e.code === 'Tab' || (e.code === 'Space' && this.enabled)) e.preventDefault(); if (e.repeat) return; this.keys.add(e.code); if (this.enabled && (e.code === 'KeyF' || e.code === 'Space')) this.spin = !this.spin; this.onKey(e.code); });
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
  reset(): void { this.synced = false; this.turn = 0; this.spin = false; this.fire = this.aimHeld = false; this.newTarget(); this.program.round(); }
  /** 换了目标：之前的跟踪作废 */
  newTarget(): void { this.target++; this.auto.reset(); }
  /** 正在用自己写的程序。房间不允许自瞄时不启用 */
  get own(): boolean { return this.assist && this.program.on; }
  /** 全自动：不用锁鼠标也不用按右键 */
  get hands(): boolean { return !(this.own && this.program.cfg.auto); }
  /** 由仿真循环以 120Hz 调用 */
  sample(me: Robot, enemy: Track, enemyAlive: boolean, t: number, muzzle: number, rules: Rules): Input {
    if (!this.synced) { this.yaw = me.gy; this.pitch = me.gp; this.synced = true; }
    if (this.turn) { this.yaw = wrap(me.gy + clamp(wrap(this.yaw - me.gy) + this.turn, -LEAD, LEAD)); this.turn = 0; }
    const k = this.keys; let mx = 0, my = 0; if (this.enabled) { mx = +k.has('KeyW') - +k.has('KeyS'); my = +k.has('KeyA') - +k.has('KeyD'); }
    let fire = this.enabled && this.fire; this.lastAim = null; this.aiming = false;
    if (this.own) return (this.last = this.byProgram(me, enemy, enemyAlive, t, muzzle, rules, mx, my, fire));
    const a = this.assist ? this.auto.step(me, enemy, enemyAlive, t, muzzle) : null; // 相机一直在识别，按住右键才接管云台
    if (this.assist && this.enabled && this.aimHeld) {
      if (a) { this.lastAim = a; this.aiming = true; this.yaw = a.yaw; this.pitch = clamp(a.pitch, S.ELEV_MIN, S.ELEV_MAX); }
      if (this.gate) fire = fire && !!a?.fire; // 火控开着时，没锁定也不开火。想手动打就松开右键
    }
    return (this.last = { seq: 0, mx, my, yaw: this.yaw, pitch: this.pitch, fire, spin: this.enabled && this.spin, boost: this.enabled && (k.has('ShiftLeft') || k.has('ShiftRight')) });
  }
  /** 把识别结果交给玩家的程序，用它最近一条指令。程序慢了或断了就退回键鼠 */
  private byProgram(me: Robot, enemy: Track, alive: boolean, t: number, muzzle: number, rules: Rules, mx: number, my: number, fire: boolean): Input {
    const P = this.program, k = this.keys, auto = P.cfg.auto, active = this.enabled && (auto || this.aimHeld); this.auto.vision.step(me, enemy, alive, t);
    if (!this.enabled) P.frames.length = 0;
    else P.offer({
      t, left: Math.max(0, rules.matchTime - t), active, muzzle, fire,
      me: { x: me.x, y: me.y, yaw: me.yaw, vx: me.vx, vy: me.vy, w: me.w, gimbalYaw: me.gy, gimbalPitch: me.gp, hp: me.hp, heat: me.heat, ammo: me.ammo, cap: me.cap, locked: me.heatLock > 0 || me.speedLock > t, powered: me.cut <= t }, enemy: { id: this.target, hp: this.foeHp },
    });
    const c = active ? P.take(t) : null; let spin = this.enabled && this.spin, boost = this.enabled && (k.has('ShiftLeft') || k.has('ShiftRight'));
    if (c?.yaw !== undefined) { this.yaw = c.yaw; this.aiming = true; } if (c?.pitch !== undefined) this.pitch = clamp(c.pitch, S.ELEV_MIN, S.ELEV_MAX);
    if (auto && c) { fire = fire || c.fire; mx = c.mx ?? mx; my = c.my ?? my; spin = c.spin ?? spin; boost = c.boost ?? boost; } else if (active && !auto && this.gate) fire = fire && !!c?.fire;
    return { seq: 0, mx, my, yaw: this.yaw, pitch: this.pitch, fire, spin, boost, prog: c !== null };
  }
}
