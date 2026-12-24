/** 键鼠操作：CS2 灵敏度、自瞄火控。浏览器接口用最小的替身 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observe } from '../shared/autoaim.ts';
import { DEFAULT_LOADOUT, NO_INPUT, type Input } from '../shared/robot.ts';
import { RULESETS } from '../shared/rules.ts';
import { World } from '../shared/world.ts';

const on: Record<string, (e: unknown) => void> = {}; const listen = (k: string, f: (e: unknown) => void) => { on[k] = f; };
Object.assign(globalThis, { addEventListener: listen, document: { addEventListener: listen, pointerLockElement: null } });
const { Controls } = await import('../client/input.ts');

/** 两车相距 3 米。gy 是玩家云台朝向，0 正对对手 */
function scene(gy = 0) {
  const w = new World(RULESETS['2027'], [DEFAULT_LOADOUT, DEFAULT_LOADOUT], 1, false); w.start(); const [a, b] = w.robots; Object.assign(a, { x: -1.5, y: 1.75, yaw: gy, gy }); Object.assign(b, { x: 1.5, y: 1.75, yaw: 0, gy: Math.PI });
  const c = new Controls({} as HTMLElement); c.enabled = c.locked = true; let u: Input = NO_INPUT;
  return { c, a, b, run(sec: number, each: (u: Input) => void = () => {}) { for (let i = 0; i < Math.round(sec * 120); i++) { u = c.sample(a, observe(b, w.t), b.hp > 0, w.t, 23.8, w.rules); each(u); w.step([u, { ...NO_INPUT, yaw: Math.PI }]); w.events = []; b.hp = 200; } return u; } };
}
const fired = (s: ReturnType<typeof scene>, sec: number) => { let n = 0; s.run(sec, (u) => { if (u.fire) n++; }); return n; };

test('火控开着：没看到或还在识别时不开火，锁定后能打中才开火', () => {
  const back = scene(Math.PI); back.c.aimHeld = back.c.fire = true; assert.equal(fired(back, 1), 0, '背对对手'); assert.equal(back.a.shots, 0);
  const s = scene(); s.c.aimHeld = s.c.fire = true; assert.equal(fired(s, 0.08), 0, '刚看到，还没锁定'); assert.ok(fired(s, 1) > 0); assert.ok(s.a.shots > 0 && s.a.hits >= s.a.shots - 2, `${s.a.hits}/${s.a.shots}`);
});
test('松开右键、关掉火控、房间不允许自瞄时，左键照常开火', () => {
  for (const set of [{ aimHeld: false }, { aimHeld: true, gate: false }, { aimHeld: true, assist: false }]) { const s = scene(Math.PI); Object.assign(s.c, { fire: true }, set); assert.equal(fired(s, 0.5), 60, JSON.stringify(set)); assert.ok(s.a.shots >= 5); }
});
test('不允许自瞄的对局，按住右键不会动云台，也不影响手动开火', () => { const s = scene(0.3); Object.assign(s.c, { assist: false, aimHeld: true, fire: true }); const u = s.run(1); assert.ok(Math.abs(u.yaw - 0.3) < 1e-9 && !s.c.aiming && u.fire); });
test('灵敏度和 CS2 一致：1.25 时 3273 个计数转 90°，猛甩不会反向', () => {
  const s = scene(); s.c.sens = 1.25; s.run(0.05); on.mousemove({ movementX: -3273, movementY: 0 }); s.run(1); assert.ok(Math.abs(s.a.gy - Math.PI / 2) < 0.002, `${s.a.gy}`);
  on.mousemove({ movementX: 7273, movementY: 0 }); let low = 9; s.run(0.05, () => { low = Math.min(low, s.a.gyv); }); assert.ok(low < 0 && s.a.gyv < 0, '一次甩 200° 仍然往右转');
});
