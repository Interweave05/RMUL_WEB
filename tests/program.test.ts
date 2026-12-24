/** 玩家自己写的自瞄：指令校验、接管规则、超时退回键鼠，以及自带示例的命中率 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { observe } from '../shared/autoaim.ts';
import { DEFAULT_LOADOUT, NO_INPUT, type Input } from '../shared/robot.ts';
import { MOTIONS, type Motion } from '../shared/range.ts';
import { RULESETS } from '../shared/rules.ts';
import { DEFAULT_VISION } from '../shared/vision.ts';
import { World } from '../shared/world.ts';

const listen = () => {}; Object.assign(globalThis, { addEventListener: listen, document: { addEventListener: listen, pointerLockElement: null } });
const { Controls } = await import('../client/input.ts'); const { cleanCmd, cleanProg, openingInfo, Program } = await import('../client/program.ts');
type Reply = Parameters<Parameters<ConstructorParameters<typeof Program>[1] & object>[2]>[0]; type State = { t: number; active: boolean; frames: { t: number; armors: { id: number }[] }[]; me: { hp: number }; enemy: { id: number; hp: number } };

/** 两车相距 3 米。每 per 个仿真步算一帧画面，程序的回答在下一帧开始时才到，和浏览器里一样 */
function scene(answer: (s: State, info: object) => Reply | null, auto = false, per = 2) {
  const w = new World(RULESETS['2027'], [DEFAULT_LOADOUT, DEFAULT_LOADOUT], 3, false); w.start(); const [a, b] = w.robots; let clock = 0, on: (r: Reply) => void = () => {}, info: object = {}; const mail: Reply[] = [], states: State[] = [], hellos: object[] = [];
  const p = new Program(() => 'x', (_p, _c, f) => { on = f; return { hello: (i) => { info = i; hellos.push(i); mail.push({ ready: true }); }, state: (s) => { states.push(s as State); const r = answer(s as State, info); if (r) mail.push(r); }, close: () => {} }; }, () => clock * 1000);
  p.cfg = { ...p.cfg, use: 'script', auto }; p.info = () => openingInfo(0, auto, 23.8, DEFAULT_VISION, RULESETS['2027']); const c = new Controls({} as HTMLElement, p); c.enabled = c.locked = true; p.start();
  const place = () => { Object.assign(a, { x: -1.5, y: 1.75, hp: 200, ammo: 200, heat: 0 }); Object.assign(b, { x: 1.5, hp: 200 }); }; Object.assign(a, { yaw: 0, gy: 0 }); Object.assign(b, { y: 1.75, yaw: 0, gy: Math.PI }); place(); let shots = 0, hits = 0;
  const run = (sec: number, m: Motion = () => ({}), each: (u: Input) => void = () => {}) => { for (let i = 0; i < Math.round(sec * 120); i++) { if (i % per === 0) for (const r of mail.splice(0)) on(r); clock += 1 / 120; const u = c.sample(a, observe(b, w.t), true, w.t, 23.8, w.rules); each(u); w.step([u, { ...NO_INPUT, yaw: Math.PI, ...m(w.t) }]); for (const e of w.events.splice(0)) { if (e.e === 'shot' && e.team === 0) shots++; if (e.e === 'hit' && e.ok && e.team === 1) hits++; } place(); if (i % per === per - 1) p.flush(); } };
  return { c, p, a, b, run, states, hellos, get rate() { return hits / shots; }, get shots() { return shots; } };
}

test('指令校验：乱写的字段丢掉，超范围的截断；设置里的坏地址换回默认', () => {
  assert.deepEqual(cleanCmd({ yaw: 'x', pitch: NaN, fire: 1, mx: 9, my: -9, spin: 'y' }), { yaw: undefined, pitch: undefined, fire: false, mx: 1, my: -1, spin: undefined, boost: undefined }); for (const v of [null, 3, 'a', []]) assert.equal(cleanCmd(v).fire, false);
  assert.deepEqual(cleanProg({ use: 'evil', url: 'http://x' }), { use: 'builtin', auto: false, url: 'ws://127.0.0.1:9600' }); assert.equal(cleanProg({ use: 'local', url: 'ws://127.0.0.1:1234' }).url, 'ws://127.0.0.1:1234');
});
test('按住右键才接管，火控照样管用；全自动时走位也归程序', () => {
  const cmd = { cmd: { yaw: 0.3, pitch: 0.1, fire: false, mx: 1, spin: true } }; const s = scene(() => cmd); let last: Input = NO_INPUT; const see = (u: Input) => { last = u; }; s.c.fire = true;
  s.run(0.3, undefined, see); assert.deepEqual([last.fire, last.prog, s.c.aiming], [true, false, false], '没按右键就是手动'); s.c.aimHeld = true; s.run(0.3, undefined, see); assert.deepEqual([last.yaw, last.pitch, last.fire, last.mx, last.spin, last.prog, s.c.aiming], [0.3, 0.1, false, 0, false, true, true]);
  const f = scene(() => cmd, true); f.run(0.3, undefined, see); assert.deepEqual([last.yaw, last.mx, last.spin, last.fire, last.prog], [0.3, 1, true, false, true]); f.c.assist = false; f.run(0.1, undefined, see); assert.equal(last.prog, undefined, '房间不允许自瞄时不启用'); assert.equal(last.mx, 0);
});
test('程序不回应就退回键鼠，恢复后继续；脚本死循环会被停掉', () => {
  let mute = false; const s = scene(() => (mute ? null : { cmd: { yaw: 0.2, mx: 1 } }), true); let last: Input = NO_INPUT; const see = (u: Input) => { last = u; }; s.run(0.3, undefined, see); assert.equal(last.mx, 1); mute = true; s.run(0.4, undefined, see); assert.deepEqual([last.mx, last.prog], [0, false], '150 毫秒没有新指令就不再走'); assert.match(s.p.hint(true), /没有回应/); s.run(1.6); assert.equal(s.p.status, 'error'); assert.match(s.p.error, /死循环/); mute = false; s.c.reset(); s.run(0.3, undefined, see); assert.equal(last.mx, 1, '下一局重新启动');
  const e = scene(() => ({ err: '第 3 行，x is not defined' })); e.run(0.2); assert.match(e.p.hint(false), /第 3 行/);
});
test('交给程序的是相机结果：带延迟，看不见时没有；换靶时目标编号变', () => {
  const s = scene(() => ({ cmd: null })); s.run(0.5); const f = s.states.flatMap((x) => x.frames.map((q) => x.t - q.t)); assert.ok(f.length > 20 && Math.min(...f) >= DEFAULT_VISION.latency - 1e-6, `${Math.min(...f)}`); assert.ok(s.states.at(-1)!.frames.every((q) => q.armors.length >= 1 && q.armors.length <= 2)); const id = s.states.at(-1)!.enemy.id; s.c.newTarget(); s.run(0.1); assert.equal(s.states.at(-1)!.enemy.id, id + 1); assert.equal(s.hellos.length, 1);
  s.a.gy = s.a.yaw = Math.PI; s.c.yaw = Math.PI; s.run(0.2); assert.equal(s.states.at(-1)!.frames.length, 0, '背对时看不见');
});
test('示例脚本的命中率不比自带自瞄差多少', () => {
  const code = readFileSync(new URL('../client/aim-example.js', import.meta.url), 'utf8');
  for (const name of ['静止', '平移', '急停变向', '小陀螺', '小陀螺加平移'] as const) {
    const shoot = (own: boolean, per: number) => { let aim: ((s: State) => unknown) | null = null; const s = scene((q, info) => { aim ??= new Function('info', 'log', `${code}\n;return aim`)(info, () => {}) as (s: State) => unknown; return { cmd: aim(q) }; }, false, per); if (!own) s.p.cfg = { ...s.p.cfg, use: 'builtin' }; s.c.aimHeld = s.c.fire = true; s.run(20, MOTIONS[name]); return s; }; for (const per of [1, 2, 4]) { const mine = shoot(true, per), base = shoot(false, per);
    if (process.env.SHOW) console.log(name, 120 / per, '帧', `示例 ${(mine.rate * 100).toFixed(0)}% (${mine.shots} 发)  自带 ${(base.rate * 100).toFixed(0)}% (${base.shots} 发)`); assert.ok(mine.shots > base.shots * 0.4 && mine.rate > base.rate - 0.15, `${name} ${mine.rate} ${base.rate}`); }
  }
});
