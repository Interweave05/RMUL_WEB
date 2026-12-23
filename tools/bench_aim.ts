/**
 * 自瞄与 AI 难度评测：node tools/bench_aim.ts [hit|win|all] [每组局数] [只测某一档]
 * hit：自瞄对不同运动目标的命中率；win：模拟新手对四档 AI 的胜率。改了自瞄参数或 AI 之后跑一遍。
 */
import { Bot, botLoadout, LEVELS, type Level } from '../shared/ai.ts';
import { observe, solveAim, type Track } from '../shared/autoaim.ts';
import { Rng, wrap } from '../shared/math.ts';
import { MOTIONS, shootRange, type Motion } from '../shared/range.ts';
import { DEFAULT_LOADOUT, NO_INPUT, type Input } from '../shared/robot.ts';
import { RULESETS } from '../shared/rules.ts';
import { AutoAim, DEFAULT_VISION, type VisionConfig } from '../shared/vision.ts';
import { World } from '../shared/world.ts';

const rules = RULESETS['2027'], [what = 'all', count = '40', only = ''] = process.argv.slice(2), N = Number(count), pct = (x: number) => `${Math.round(x * 100)}%`.padStart(4);
export type Pilot = '手动瞄准' | '按住自瞄';
/** 模拟新手：左右平移、不转小陀螺、不管热量。手动时反应 250 毫秒，瞄准误差约 3° */
export function novice(level: Level, pilot: Pilot, seed: number, cfg: VisionConfig = DEFAULT_VISION): World {
  const w = new World(rules, [DEFAULT_LOADOUT, botLoadout(level)], seed * 13 + 3, true); w.start(); const bot = new Bot(1, level, seed), g = new Rng(seed + 1), hist: Track[] = [], auto = new AutoAim(seed + 5, cfg); let ny = 0, np = 0;
  while (w.t < rules.matchTime && w.robots[0].hp > 0 && w.robots[1].hp > 0) {
    const [me, en] = w.robots, u: Input = { ...NO_INPUT, yaw: me.gy, pitch: me.gp }; hist.push(observe(en, w.t)); if (hist.length > 31) hist.shift();
    ny += -ny * 0.01 + g.gauss() * 0.007; np += -np * 0.01 + g.gauss() * 0.005; const seen = hist[0], m = solveAim(me, seen, seen.t, 23.8), a = auto.step(me, observe(en, w.t), en.hp > 0, w.t, 23.8);
    if (pilot === '按住自瞄' && a) { u.yaw = a.yaw; u.pitch = a.pitch; u.fire = a.fire; } else { u.yaw = wrap(m.yaw + ny); u.pitch = m.pitch + np; u.fire = pilot === '手动瞄准' && m.visible; }
    u.my = Math.sin(w.t * 1.7 + seed) > 0 ? 1 : -1; u.mx = m.visible ? 0 : 0.8; w.step([u, bot.think(w.robots, w.t, w.rules, w.load[1], true)]); w.events.length = 0;
  }
  return w;
}

if (import.meta.main) {
  if (what !== 'win') {
    console.log('命中率        理想自瞄  默认参数'); const rate = (f: Motion, d: number, c: VisionConfig | null) => { let h = 0, n = 0; for (const s of [1, 2, 3]) { const r = shootRange(f, d, c, s); h += r.hits; n += r.shots; } return n ? h / n : 0; };
    for (const [k, f] of Object.entries(MOTIONS)) for (const d of [1.6, 3]) console.log(`${d} 米 ${k}`.padEnd(14, '\u3000'), pct(rate(f, d, null)), '    ', pct(rate(f, d, DEFAULT_VISION)));
  }
  if (what !== 'hit') for (const l of (Object.keys(LEVELS) as Level[]).filter((x) => !only || x === only)) console.log(LEVELS[l].name, (['手动瞄准', '按住自瞄'] as Pilot[]).map((p) => { let k = 0; for (let s = 0; s < N; s++) { const r = novice(l, p, s).robots; if (r[0].hp > r[1].hp) k++; } return `${p} ${pct(k / N)}`; }).join('  '));
}
