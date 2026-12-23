import test from 'node:test';
import assert from 'node:assert/strict';
import { Match, DEFAULT_CONFIG } from '../shared/match.ts';
import type { Level } from '../shared/ai.ts';
import { NO_INPUT } from '../shared/robot.ts';

export function play(a: Level, b: Level, seed: number, series: 'BO1' | 'BO2' | 'BO3' = 'BO1') {
  const m = new Match({ ...DEFAULT_CONFIG, series }, seed); m.addBot(0, a); m.addBot(1, b); let guard = 0;
  while (m.phase !== 'over' && guard++ < 120 * 60 * 9) m.step();
  return m;
}
test('AI 对局能跑完整场并给出结论', () => {
  const m = play('national', 'national', 5, 'BO3'); assert.equal(m.phase, 'over'); assert.ok(m.meta.final); assert.ok(m.meta.results.length >= 2);
  for (const r of m.meta.results) assert.ok(r.shots[0] + r.shots[1] > 20, JSON.stringify(r));
});
test('BO2 固定打满两局', () => { const m = play('champion', 'rookie', 9, 'BO2'); assert.equal(m.meta.results.length, 2); });
test('难度有梯度：全国赛稳赢新队员', () => {
  let w = 0; for (let i = 0; i < 4; i++) { const f = i % 2 as 0 | 1; const m = play(f ? 'rookie' : 'champion', f ? 'champion' : 'rookie', 100 + i); if (m.meta.final!.winner === f) w++; } assert.ok(w >= 3, `${w}/4`);
});
test('真人未连接时按异常离线处理，重连恢复', () => {
  const m = new Match(DEFAULT_CONFIG, 3); m.join(0, 'A'); m.addBot(1, 'rookie'); m.ready(0); while (m.phase !== 'fight') m.step();
  m.leave(0); for (let i = 0; i < 240; i++) m.step(); assert.ok(m.world.robots[0].hp <= 190); m.join(0, 'A'); assert.equal(m.world.robots[0].offline, 0);
});

test('刷新页面重连后，输入序号从头计也能操作', () => {
  const m = new Match({ ...DEFAULT_CONFIG }, 5); m.join(0, '甲'); m.join(1, '乙'); const u = (seq: number) => ({ ...NO_INPUT, seq, mx: 1 });
  m.input(1, [u(4000)]); m.step(); assert.equal(m.snapshot().ack[1], 4000); m.leave(1); m.join(1, '乙'); m.input(1, [u(1)]); m.step(); assert.equal(m.snapshot().ack[1], 1);
});
