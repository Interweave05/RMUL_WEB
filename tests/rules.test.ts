import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, overspeedLock, RULESETS } from '../shared/rules.ts';
import { World, type GameEvent } from '../shared/world.ts';
import { DEFAULT_LOADOUT, NO_INPUT, type Input } from '../shared/robot.ts';
import { COVERS, clearLine, traceField } from '../shared/field.ts';
import { solveAim, observe } from '../shared/autoaim.ts';
import * as S from '../shared/spec.ts';

const rec = (hp: number, firstDamaged = Infinity, shots = 0, firstShot = Infinity) => ({ hp, firstDamaged, shots, firstShot });
const near = (a: number, b: number, e: number, m?: string) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} !~ ${b}`);
const make = (id: '2027' | '2026' = '2027', load = {}) => { const w = new World(RULESETS[id], [{ ...DEFAULT_LOADOUT, ...load }, { ...DEFAULT_LOADOUT, ...load }], 42); w.start(); return w; };
const inp = (o: Partial<Input>): Input => ({ ...NO_INPUT, ...o });
/** 双方面对面放置在掩体之间的空地 */
function duel(id: '2027' | '2026' = '2027', load = {}) { const w = make(id, load); const [a, b] = w.robots; Object.assign(a, { x: 0, y: 1.6, yaw: -Math.PI / 2, gy: -Math.PI / 2 }); Object.assign(b, { x: 0, y: -0.9, yaw: Math.PI / 2, gy: Math.PI / 2 }); return w; }
function shoot(w: World, sec: number, spin = false): GameEvent[] {
  const ev: GameEvent[] = [];
  for (let i = 0; i < sec / S.TICK; i++) { const [a, b] = w.robots; const s = solveAim(a, observe(b, w.t), w.t, w.load[0].muzzle); w.step([inp({ yaw: s.yaw, pitch: s.pitch, fire: s.fire }), inp({ yaw: b.gy, spin })]); ev.push(...w.events); w.events = []; }
  return ev;
}

test('4.4 获胜条件逐条判定', () => {
  assert.deepEqual([judge(rec(0), rec(20), 200).winner, judge(rec(0), rec(20), 200).clause], [1, 1]);
  assert.deepEqual([judge(rec(120, 5), rec(100, 9), 200).winner, judge(rec(120, 5), rec(100, 9), 200).clause], [0, 2]);
  assert.deepEqual([judge(rec(100, 5), rec(100, 9), 200).winner, judge(rec(100, 5), rec(100, 9), 200).clause], [1, 3]);
  assert.deepEqual([judge(rec(200, Infinity, 9), rec(200, Infinity, 4), 200).winner, judge(rec(200, Infinity, 9), rec(200, Infinity, 4), 200).clause], [0, 4]);
  assert.deepEqual([judge(rec(200, Infinity, 9, 3), rec(200, Infinity, 9, 2), 200).winner, judge(rec(200, Infinity, 9, 3), rec(200, Infinity, 9, 2), 200).clause], [1, 5]);
  assert.equal(judge(rec(200), rec(200), 200).winner, -1);
});

test('17mm 初速度超限锁定时间表', () => {
  assert.deepEqual([24.9, 25, 25.1, 29.9, 30, 34.9, 35].map((v) => overspeedLock(v, 25)), [0, 0, 15, 15, 20, 20, Infinity]);
});

test('掩体与手册尺寸一致', () => {
  const [a, b] = COVERS; near(a[0], -0.8936, 1e-3); near(a[1], 0.0611, 1e-3); near(a[0], -b[0], 1e-9);
  const dx = b[0] - a[0], dy = b[1] - a[1]; near(Math.abs(dx - dy) * Math.SQRT1_2 - 0.15, 1.2, 0.01, '两掩体长边净距'); 
  assert.equal(clearLine([-2, 1.17, 0.2], [0, -0.83, 0.2]), false); assert.equal(clearLine([-2, 1.17, 0.5], [0, -0.83, 0.5]), true);
  const h = traceField([0, 0, 0.1], [0, 0, -0.1], 0.0085); assert.equal(h?.kind, 'floor');
});

test('热量：8 发到 80，关闭热量闭环后第 9 发触发锁定，冷却到 0 才解锁', () => {
  const w = duel('2027', { heatGuard: false }); w.robots[1].x = 2; w.robots[1].y = 2; // 目标移开，只看热量
  let locked = -1, unlocked = -1;
  for (let i = 0; i < 12 / S.TICK; i++) { w.step([inp({ yaw: Math.PI, fire: locked < 0 }), inp({})]); const r = w.robots[0]; if (r.heatLock && locked < 0) { locked = w.t; assert.ok(r.heat > 80 && r.heat <= 90, `触发时 ${r.heat}`); assert.equal(r.shots, 9); } if (locked > 0 && !r.heatLock && unlocked < 0) { unlocked = w.t; assert.equal(r.heat, 0); } }
  near(unlocked - locked, 82.8 / 12, 0.3, '按 12/s 冷却到 0');
  const g = duel(); for (let i = 0; i < 2 / S.TICK; i++) { g.step([inp({ yaw: Math.PI, fire: true }), inp({})]); assert.equal(g.robots[0].heatLock, 0); assert.ok(g.robots[0].heat <= 80); }
});

test('命中 20 血；2027 命中方回血 10，2026 不回', () => {
  for (const id of ['2027', '2026'] as const) {
    const w = duel(id); w.robots[0].hp = 100; const ev = shoot(w, 0.6);
    const n = ev.filter((e) => e.e === 'hit' && e.ok).length; assert.ok(n >= 4, `命中 ${n}`);
    assert.equal(w.robots[1].hp, 200 - 20 * n); assert.equal(w.robots[0].hp, 100 + (id === '2027' ? 10 * n : 0));
    for (const e of ev) if (e.e === 'hit' && e.ok) assert.ok(e.vn > 12);
  }
  const w = duel('2027'); const ev = shoot(w, 0.4); assert.equal(w.robots[0].hp, 200, '不超过上限血量'); assert.ok(ev.length);
});

test('掩体能挡住弹丸', () => {
  const w = make(); const [a, b] = w.robots; Object.assign(a, { x: -1.75, y: 0.92 }); Object.assign(b, { x: -0.1, y: -0.75 });
  const yaw = Math.atan2(b.y - a.y, b.x - a.x); a.gy = yaw; for (let i = 0; i < 80; i++) w.step([inp({ yaw, pitch: -0.05, fire: true }), inp({})]);
  assert.ok(a.shots >= 5); assert.equal(b.hp, 200);
});

test('底盘：功率闭环不断电、速度合理；关闭闭环会耗尽缓冲并断电 5 秒', () => {
  const run = (guard: boolean) => { const w = make('2027', { powerGuard: guard }); const r = w.robots[0]; let vmax = 0, cut = false, dir = 1, p = 0; for (let i = 0; i < 10 / S.TICK; i++) { if (i % 90 === 0) dir = -dir; Object.assign(r, { x: 0, y: 0 }); w.step([inp({ mx: dir, yaw: 0 }), inp({})]); vmax = Math.max(vmax, Math.hypot(r.vx, r.vy)); p = Math.max(p, r.power); cut ||= r.cut > w.t; } return { vmax, cut, p }; };
  const g = run(true), n = run(false); assert.equal(g.cut, false); assert.equal(n.cut, true); assert.ok(g.vmax > 1 && g.vmax < 3.3, `v=${g.vmax}`);
});

test('底盘不会穿进围挡或掩体', () => {
  const w = make(); let worst = 0;
  for (let i = 0; i < 20 / S.TICK; i++) { const a = Math.floor(i / 90) * 2.4; w.step([inp({ mx: Math.cos(a), my: Math.sin(a), yaw: a, boost: true, spin: i % 700 > 400 }), inp({ mx: 1, yaw: w.robots[1].gy })]); const r = w.robots[0]; worst = Math.max(worst, Math.abs(r.x), Math.abs(r.y)); }
  assert.ok(worst < 2.26, `最远 ${worst}`);
});

test('自瞄能打中匀速小陀螺', () => {
  const w = duel(); const ev = shoot(w, 6, true); const shots = w.robots[0].shots, ok = ev.filter((e) => e.e === 'hit' && e.ok).length;
  assert.ok(shots >= 8 && ok / shots > 0.5, `${ok}/${shots}`);
});

test('异常离线每秒扣 5% 上限血量且不受弹丸伤害', () => {
  const w = duel(); w.robots[1].offline = 1; const ev = shoot(w, 3.02); assert.equal(w.robots[1].hp, 200 - 30); assert.ok(!ev.some((e) => e.e === 'hit' && e.ok));
});

test('自瞄从贴脸到全场距离都打得准，且不会抬头', () => {
  for (const d of [0.6, 0.72, 0.85, 1.2, 2, 3, 3.8]) {
    const w = make(); const [a, b] = w.robots; Object.assign(a, { x: -1.9, y: 1.9, yaw: 0, gy: 0 }); Object.assign(b, { x: -1.9 + d, y: 1.9, yaw: 0, gy: Math.PI }); let top = -9;
    const ev: GameEvent[] = []; for (let i = 0; i < 1.5 / S.TICK; i++) { const s = solveAim(a, observe(b, w.t), w.t, w.load[0].muzzle); top = Math.max(top, s.pitch); w.step([inp({ yaw: s.yaw, pitch: s.pitch, fire: s.fire }), inp({ yaw: Math.PI })]); ev.push(...w.events.splice(0)); }
    const ok = ev.filter((e) => e.e === 'hit' && e.ok).length, n = a.shots; assert.ok(top < 0.05, `${d} m 仰角 ${top.toFixed(2)}`); if (d > 0.7) assert.ok(n >= 4 && ok / n >= 0.6, `${d} m 命中 ${ok}/${n}`); else assert.equal(n, 0, '俯角 26° 压不到贴脸的装甲，不该空打');
  }
});

/** 从 dist 米外的枪口高度，对准最正的那块装甲板中心打一发。turn 是板子水平方向斜了多少度，limit 表示受云台俯仰限位约束 */
function one(dist: number, turn: number, o: { limit?: boolean; w?: number; back?: number } = {}): (GameEvent & { e: 'hit' }) & { yaw0: number; yaw1: number } | undefined {
  const w = make(); const [a, b] = w.robots, th = Math.PI + (turn * Math.PI) / 180; const T = [dist + S.ARMOR_R * Math.cos(th), S.ARMOR_R * Math.sin(th)], L = Math.hypot(T[0], T[1]), yaw = Math.atan2(T[1], T[0]); let p = Math.atan2(S.ARMOR_Z - S.PIVOT_Z + 4.9 * (L / 23.8) ** 2, L) - Math.asin(S.MUZZLE[2] / L); if (o.limit) p = Math.max(p, S.ELEV_MIN);
  const flat = Math.cos(p) * S.MUZZLE[0] - Math.sin(p) * S.MUZZLE[2], from: [number, number, number] = [flat * Math.cos(yaw) - 1.5, 2 + flat * Math.sin(yaw), S.PIVOT_Z + Math.sin(p) * S.MUZZLE[0] + Math.cos(p) * S.MUZZLE[2]]; Object.assign(a, { x: -1.5, y: 2, gy: yaw }); Object.assign(b, { x: dist - 1.5, y: 2, yaw: th, w: o.w ?? 0, gy: th }); // 云台和车头同向，底盘跟随就不会把车转走
  w.balls = [{ shot: { id: 9, team: 0, t: 0, p: from, v: [0, 0, 0], speed: 23.8 } as never, p: from, v: [23.8 * Math.cos(p) * Math.cos(yaw), 23.8 * Math.cos(p) * Math.sin(yaw), 23.8 * Math.sin(p)] }];
  if (o.back) { const c = w.balls[0]; c.p = c.p.map((x, i) => x - (c.v[i] / 23.8) * o.back!) as [number, number, number]; }
  for (let i = 0; i < 40; i++) { const yaw0 = b.yaw; w.step([NO_INPUT, inp({ yaw: th, spin: !!o.w })]); const e = w.events.find((q) => q.e === 'hit'); if (e) return { ...e, yaw0, yaw1: b.yaw } as never; }
}
test('3.3.1.1 装甲板按法向速度判定：斜到一定角度就不计伤，和弹速、距离有关', () => {
  // 车转过 t 度时，弹道和板面法线的夹角还要加上枪口到板子的偏角，3 米处转 50 度约合 54 度
  for (const t of [0, 30, 45, 50, -50]) assert.ok(one(3, t)?.ok, `3 米斜 ${t} 度应该计伤`); for (const t of [62, 70, -62]) { const h = one(3, t)!; assert.ok(h.armor >= 0 && !h.ok && h.vn <= 12 && h.vn > 0, `3 米斜 ${t} 度法向速度 ${h.vn}`); }
  for (const t of [0, 20, 50]) { const h = one(1.2, t)!, L = 1.2 - S.ARMOR_R; near(h.vn, 23.8 * Math.cos(((t + (Math.atan2(S.ARMOR_R * Math.sin((t * Math.PI) / 180), L) * 180) / Math.PI) * Math.PI) / 180), 1.6, `斜 ${t} 度的法向速度`); }
});
test('贴得太近：正面压不下枪口，棱角对着时两块板都太斜；拉开一点就能打中', () => {
  const h = one(0.6, 0, { limit: true })!; assert.equal(h.armor, -1, '从板子上方飞过，打在车身上'); assert.ok(one(0.6, 0)?.ok, '如果枪口压得下去就能打中，说明只是限位的原因'); assert.ok(one(0.68, 0, { limit: true })?.ok); assert.ok(!one(0.66, 45)!.ok && one(0.66, 45)!.vn < 12); assert.ok(one(0.85, 45, { limit: true })?.ok);
});
test('小陀螺：法向按弹丸碰到那一刻的板面朝向算，不是这一步结束时的', () => {
  // 弹丸起点一点点往后挪，碰到板子的时刻就在同一个物理步里一点点变；一步能转近 5 度，法向速度应该跟着连续变化
  const v: number[] = []; for (let back = 0; back < 0.19; back += 0.02) { const h = one(0.9, 30, { w: 10, back })!; assert.equal(h.armor, 0); v.push(h.vn); }
  assert.ok(new Set(v.map((x) => x.toFixed(1))).size >= 7, v.map((x) => x.toFixed(2)).join(' ')); assert.ok(Math.max(...v) - Math.min(...v) > 1);
});
test('点射和连发的间隔一样，停过再打也不会有一发撞上 50ms 检测间隔白打', () => {
  const w = make(), [a, b] = w.robots; const yaw = 0, pitch = Math.atan2(S.ARMOR_Z - S.PIVOT_Z + 0.05, 2.2 - S.ARMOR_R); const at: number[] = []; let hit = 0, ok = 0;
  for (let i = 0; i < 120 * 12; i++) {
    Object.assign(a, { x: -1.1, y: 2, vx: 0, vy: 0, heat: 0, heatLock: 0, speedLock: 0, gy: yaw, gp: pitch }); Object.assign(b, { x: 1.1, y: 2, vx: 0, vy: 0, w: 0, yaw: Math.PI, gy: Math.PI, hp: 200 });
    // 每 0.6 秒按住 0.3 秒，按下的时刻错开
    w.step([inp({ yaw, pitch, fire: (i + Math.floor(i / 72)) % 72 < 36 }), inp({ yaw: Math.PI })]); for (const e of w.events) { if (e.e === 'shot' && e.team === 0) at.push(e.t); if (e.e === 'hit' && e.team === 1 && e.armor >= 0 && e.vn > 12) { hit++; if (e.ok) ok++; } } w.events = [];
  }
  const gaps = at.slice(1).map((t, i) => t - at[i]); assert.ok(at.length > 60 && Math.min(...gaps) > 0.074, `最短间隔 ${Math.min(...gaps)}`); assert.ok(hit > 60, `只打中 ${hit}`); assert.equal(ok, hit);
});
