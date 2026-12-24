/** 视觉自瞄：视野、遮挡、锁定、延迟、丢失、参数校验、难度梯度 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { observe } from '../shared/autoaim.ts';
import { DEFAULT_CONFIG } from '../shared/match.ts';
import { MOTIONS, shootRange } from '../shared/range.ts';
import { DEFAULT_LOADOUT, NO_INPUT } from '../shared/robot.ts';
import { RULESETS } from '../shared/rules.ts';
import { AutoAim, cameraOf, cleanVision, DEFAULT_VISION, Vision, VISION_LIMITS, type VisionConfig } from '../shared/vision.ts';
import { World } from '../shared/world.ts';
import { novice } from '../tools/bench_aim.ts';

const DT = 1 / 120;
/** 两车沿 y=1.75 的空地相对而立 */
function scene(cfg: Partial<VisionConfig> = {}, gy = 0) {
  const w = new World(RULESETS['2027'], [DEFAULT_LOADOUT, DEFAULT_LOADOUT], 1, false); const [a, b] = w.robots; Object.assign(a, { x: -1.5, y: 1.75, yaw: gy, gy }); Object.assign(b, { x: 1.5, y: 1.75, yaw: 0, gy: Math.PI });
  const v = new Vision(cameraOf({ ...DEFAULT_VISION, ...cfg }), 1); let t = 0; const run = (sec: number, f = () => {}) => { for (let i = 0; i < Math.round(sec / DT); i++) { t += DT; f(); v.step(a, observe(b, t), true, t); } }; return { a, b, v, run, now: () => t };
}
test('要连续识别几帧并等过处理延迟才锁定，估计值接近真实位置', () => {
  const s = scene(); s.run(0.05); assert.equal(s.v.state, 'none', '延迟 60 毫秒内没有结果'); s.run(0.04); assert.equal(s.v.state, 'detecting'); assert.equal(s.v.track, null); s.run(0.2); const tr = s.v.track!; assert.ok(tr, '已锁定'); assert.ok(Math.hypot(tr.x - 1.5, tr.y - 1.75) < 0.03); assert.ok(s.now() - tr.t >= 0.059, '结果总是旧的');
});
test('视野外、掩体后识别不到；视野参数起作用', () => {
  const out = scene({}, 1.0); out.run(0.5); assert.equal(out.v.state, 'none', '偏 57° 超出 ±50°'); const wide = scene({ fov: 140 }, 1.0); wide.run(0.5); assert.equal(wide.v.state, 'tracking', '±70° 能看到');
  const s = scene(); s.run(0.5); assert.equal(s.v.state, 'tracking'); s.a.gy = Math.PI; s.run(0.2); assert.equal(s.v.state, 'tracking', '短暂丢失时继续预测'); s.run(0.2); assert.equal(s.v.state, 'none', '超时放弃'); const long = scene({ timeout: 1 }); long.run(0.5); long.a.gy = Math.PI; long.run(0.7); assert.equal(long.v.state, 'tracking');
});
test('速度靠估计：匀速时收敛，变向后要一段时间才跟上', () => {
  const s = scene(); let dir = 1; const move = () => { s.b.y += dir * 1.2 * DT; s.b.vy = dir * 1.2; }; s.b.y = 1.2; s.run(0.45, move); assert.ok(Math.abs(s.v.track!.vy - 1.2) < 0.25, `估计 ${s.v.track!.vy.toFixed(2)}`); dir = -1; s.run(0.08, move); assert.ok(s.v.track!.vy > 0, '刚变向时仍以为在往前走'); s.run(0.3, move); assert.ok(s.v.track!.vy < -0.8);
});
test('急停变向比匀速小陀螺难打；延迟调高命中下降', () => {
  const rate = (m: keyof typeof MOTIONS, c = {}) => { let h = 0, n = 0; for (const s of [1, 2]) { const r = shootRange(MOTIONS[m], 3, { ...DEFAULT_VISION, ...c }, s, 10); h += r.hits; n += r.shots; } return h / Math.max(1, n); };
  assert.ok(rate('小陀螺') > 0.8); assert.ok(rate('急停变向') < 0.45); assert.ok(rate('平移', { latency: 0 }) > rate('平移', { latency: 0.2 }) + 0.1); assert.ok(rate('静止', { noise: 0 }) > 0.9);
});
test('参数会被限制在范围内，非法值换成默认', () => {
  assert.deepEqual(cleanVision(undefined), DEFAULT_VISION); assert.deepEqual(cleanVision({ latency: 'x', noise: NaN, fov: null }), DEFAULT_VISION); assert.deepEqual(cleanVision({ latency: -5, noise: 9, fov: 360, timeout: 0, evil: 1 }), { latency: 0, noise: VISION_LIMITS.noise[1], fov: 140, timeout: 0.05 }); assert.deepEqual(DEFAULT_CONFIG.vision, DEFAULT_VISION);
});
describe('难度', { concurrency: true }, () => {
  const wins = (l: Parameters<typeof novice>[0]) => { let k = 0; for (let s = 0; s < 12; s++) { const [a, b] = novice(l, '按住自瞄', s).robots; if (a.hp > b.hp) k++; } return k; };
  test('只会按住自瞄的新手能赢最低档，赢不了最高档的多数对局', () => { const lo = wins('rookie'), hi = wins('champion'); assert.ok(lo >= 11, `最低档 ${lo}/12`); assert.ok(hi <= 6, `最高档 ${hi}/12`); });
});
test('联机延迟高、丢失超时调得短时，仍能正常锁定和判断丢失', () => {
  const s = scene({ timeout: 0.05 }); const v = new Vision(cameraOf({ ...DEFAULT_VISION, timeout: 0.05 }), 2); const lag = 0.2, buf: ReturnType<typeof observe>[] = []; let t = 0;
  const run = (sec: number) => { for (let i = 0; i < Math.round(sec / DT); i++) { t += DT; buf.push(observe(s.b, t)); if (buf[0].t <= t - lag) { while (buf.length > 1 && buf[1].t <= t - lag) buf.shift(); v.step(s.a, buf[0], true, t); } } };
  run(1); assert.equal(v.state, 'tracking', '200 毫秒延迟下能锁定'); s.a.gy = Math.PI; run(0.3); assert.equal(v.state, 'none', '真的看不到时照样丢失');
});

test('对手棱角朝着自己时，自瞄照样开火，不在两块板之间来回跳', () => {
  for (const dist of [1, 1.5, 2]) {
    const w = new World(RULESETS['2027'], [DEFAULT_LOADOUT, DEFAULT_LOADOUT], 5, false); w.start(); const [a, b] = w.robots, auto = new AutoAim(7); let shots = 0, hits = 0, swaps = 0, last = -1; Object.assign(a, { yaw: 0, gy: 0 }); b.gy = Math.PI;
    const place = () => { Object.assign(a, { x: -dist / 2, y: 2.1, vx: 0, vy: 0, heat: 0, ammo: 200 }); Object.assign(b, { x: dist / 2, y: 2.1, yaw: (Math.PI * 5) / 4, vx: 0, vy: 0, w: 0, hp: 200 }); }; place();
    for (let i = 0; i < 600; i++) { const s = auto.step(a, observe(b, w.t), true, w.t, 23.8); if (s) { if (last >= 0 && s.armor !== last) swaps++; last = s.armor; } w.step([{ ...NO_INPUT, yaw: s?.yaw ?? 0, pitch: s?.pitch ?? 0, fire: !!s?.fire }, { ...NO_INPUT, yaw: Math.PI }]); for (const e of w.events.splice(0)) { if (e.e === 'shot' && e.team === 0) shots++; if (e.e === 'hit' && e.ok && e.team === 1) hits++; } place(); }
    assert.ok(shots > 40 && hits > shots * 0.85 && swaps < 6, `${dist} 米：${hits}/${shots}，换板 ${swaps} 次`);
  }
});
