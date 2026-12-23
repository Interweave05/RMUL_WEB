/** 打靶训练：靶车位置和动作、成绩统计、甩枪偏差 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { observe } from '../shared/autoaim.ts';
import { clearance, clearLine } from '../shared/field.ts';
import { wrap } from '../shared/math.ts';
import { DEFAULT_LOADOUT, NO_INPUT, type Input } from '../shared/robot.ts';
import { RULESETS } from '../shared/rules.ts';
import { ARMOR_Z, PIVOT_Z } from '../shared/spec.ts';
import { cleanTrain, DEFAULT_TRAIN, DISTS, DRILLS, SPEEDS, Training, type Drill, type TrainConfig } from '../shared/training.ts';
import { AutoAim } from '../shared/vision.ts';

const make = (cfg: Partial<TrainConfig> = {}, seed = 5) => new Training(RULESETS['2027'], { ...DEFAULT_TRAIN, ...cfg }, DEFAULT_LOADOUT, seed), drills = Object.keys(DRILLS) as Drill[];
const bearing = (T: Training) => Math.atan2(T.dummy.y - T.me.y, T.dummy.x - T.me.x);
/** 一直按住自瞄打 sec 秒 */
function auto(T: Training, sec: number, each: () => void = () => {}, born: () => void = () => {}): void {
  const A = new AutoAim(); T.onSpawn = () => { A.reset(); born(); };
  for (let i = 0; i < sec * 120; i++) { const a = A.step(T.me, observe(T.dummy, T.world.t), T.dummy.hp > 0, T.world.t, 23.8); T.step({ ...NO_INPUT, yaw: a?.yaw ?? T.me.gy + Math.max(-0.1, Math.min(0.1, wrap(bearing(T) - T.me.gy))), pitch: a?.pitch ?? 0, fire: !!a?.fire }, !!a); each(); }
}

describe('打靶训练', () => {
  test('每种动作、每个距离都出现在看得见的空地上，距离对得上', () => {
    for (const drill of drills) for (const dist of DISTS) for (let seed = 1; seed <= 6; seed++) {
      const T = make({ drill, dist }, seed), { me, dummy: d } = T, tag = `${drill} ${dist} #${seed}`; assert.ok(Math.abs(Math.hypot(d.x - me.x, d.y - me.y) - dist) <= 0.31, tag); assert.ok(clearance(d.x, d.y) > 0.4, tag); assert.ok(clearLine([me.x, me.y, PIVOT_Z], [d.x, d.y, ARMOR_Z]), tag);
      assert.ok(Math.abs(wrap(bearing(T) - me.gy)) < 0.9, `${tag} 在画面里`);
    }
  });
  test('玩家站在场地任何地方都能刷出靶车', () => {
    for (let x = -2; x <= 2; x += 0.5) for (let y = -2; y <= 2; y += 0.5) { if (clearance(x, y) < 0.35) continue; for (const drill of ['flick', 'strafe'] as Drill[]) { const T = make({ drill, dist: 3.5 }); Object.assign(T.me, { x, y }); T.reset(); assert.ok(clearance(T.dummy.x, T.dummy.y) > 0.4 && Math.hypot(T.dummy.x - x, T.dummy.y - y) > 0.85, `${x},${y}`); } }
  });
  test('动作符合名字：静止不动，小陀螺原地转，平移按设定速度来回', () => {
    const look = (cfg: Partial<TrainConfig>) => { const T = make(cfg), x = T.dummy.x, y = T.dummy.y; let far = 0, v = 0, w = 0, turns = 0, s = 0; for (let i = 0; i < 8 * 120; i++) { T.step(NO_INPUT, false); const d = T.dummy; far = Math.max(far, Math.hypot(d.x - x, d.y - y)); v = Math.max(v, Math.hypot(d.vx, d.vy)); w = Math.max(w, Math.abs(d.w)); const c = Math.sign(Math.round((d.vx * Math.sin(d.gy) - d.vy * Math.cos(d.gy)) * 2)); if (c && c !== s) { turns += s ? 1 : 0; s = c; } } return { far, v, w, turns }; };
    const still = look({ drill: 'still' }), spin = look({ drill: 'spin' }); assert.ok(still.far < 0.02 && still.w < 0.1); assert.ok(spin.far < 0.08 && spin.w > 7, JSON.stringify(spin));
    for (const speed of SPEEDS) { const r = look({ drill: 'strafe', speed }); assert.ok(Math.abs(r.v - speed * 3) < 0.25, `${speed} 档最快 ${r.v}`); assert.ok(r.far > 0.4 && r.far < 1.7 && r.turns >= 2, JSON.stringify(r)); } assert.ok(look({ drill: 'spinmove' }).w > 6);
  });
  test('靶车不开火；玩家不掉血、不缺弹；热量开关有效', () => {
    const T = make({ drill: 'real' }); let foe = 0; const push = { ...NO_INPUT, yaw: T.me.gy, mx: 1, fire: true }; for (let i = 0; i < 12 * 120; i++) for (const e of T.step(push, false)) if ('team' in e && ((e.e === 'shot' && e.team === 1) || (e.e === 'hp' && e.team === 0))) foe++;
    assert.equal(foe, 0); assert.equal(T.me.hp, 200); assert.equal(T.me.ammo, 200); assert.equal(T.me.heat, 0); assert.ok(T.stats.hand.shots > 100);
    T.configure({ ...T.cfg, heat: true }); assert.equal(T.stats.hand.shots, 0, '换设置后重新计'); for (let i = 0; i < 2 * 120; i++) T.step(push, false); assert.ok(T.me.heat > 50); T.reset(); assert.equal(T.me.heat, 0);
  });
  test('击毁后换新靶，空档里打出去的不算', () => {
    const T = make({ drill: 'still' }); let spawns = 0; auto(T, 20, () => { const s = T.stats; assert.ok(s.auto.hits <= s.auto.shots); }, () => { assert.equal(T.dummy.hp, 200); spawns++; });
    const s = T.stats; assert.ok(s.kills >= 7, `击毁 ${s.kills}`); assert.ok(s.killTime! > 0.7 && s.killTime! < 1.3); assert.ok(s.auto.hits / s.auto.shots > 0.93, `${s.auto.hits}/${s.auto.shots}`); assert.ok(s.recent! >= 0.85); assert.equal(s.hand.shots, 0); assert.ok(spawns === s.kills || spawns === s.kills - 1, `换靶 ${spawns}`);
  });
  test('快的比慢的难打', () => { const rate = (speed: number) => { const T = make({ drill: 'strafe', speed }); auto(T, 25); const a = T.stats.auto; return a.hits / a.shots; }; const slow = rate(SPEEDS[0]), fast = rate(SPEEDS[2]); assert.ok(slow > fast + 0.2, `${slow} ${fast}`); });
  test('跳靶量出甩过头还是不够', () => {
    const run = (over: number) => {
      const T = make(); let t0 = 0, base = 0, turn = 0; const aim = () => { t0 = T.world.t; base = T.me.gy; turn = wrap(bearing(T) - base); }; T.onSpawn = aim; aim();
      for (let i = 0; i < 25 * 120; i++) { const d = T.world.t - t0, k = d < 0.3 ? (d / 0.3) * (1 + over) : d < 0.6 ? 1 + over : 1; const u: Input = { ...NO_INPUT, yaw: base + turn * k, pitch: Math.atan2(-0.23, Math.hypot(T.dummy.x - T.me.x, T.dummy.y - T.me.y) - 0.5) + 0.01, fire: (d > 0.45 && d < 0.5) || d > 0.75 }; T.step(u, false); } return T.stats;
    };
    const far = run(0.1), good = run(0), near = run(-0.1); assert.ok(far.over! > 1 && near.over! < -1 && Math.abs(good.over!) < 0.15, `${far.over} ${good.over} ${near.over}`); assert.ok(good.flicks > 20 && good.flickTime! < far.flickTime!); assert.equal(good.kills, 0);
    const spray = make(); for (let i = 0; i < 5 * 120; i++) spray.step({ ...NO_INPUT, yaw: spray.me.gy, fire: true }, false); assert.equal(spray.stats.over, null, '没甩过去就乱打的不算');
  });
  test('存档里的坏数据回到默认值', () => { assert.deepEqual(cleanTrain(null), DEFAULT_TRAIN); assert.deepEqual(cleanTrain({ drill: '__proto__', dist: 9, speed: 'x', heat: 1 }), DEFAULT_TRAIN); assert.equal(cleanTrain({ drill: 'spin' }).drill, 'spin'); });
});
