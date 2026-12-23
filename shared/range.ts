/** 自瞄靶场：按给定参数实际仿真一段时间，统计命中率。评测脚本和参数面板共用 */
import { observe, solveAim, type Track } from './autoaim.ts';
import { DEFAULT_LOADOUT, NO_INPUT, type Input } from './robot.ts';
import { RULESETS } from './rules.ts';
import { AutoAim, DEFAULT_VISION, type VisionConfig } from './vision.ts';
import { World } from './world.ts';

export type Motion = (t: number) => Partial<Input>;
const flip = (t: number, every: number) => (Math.floor(t / every) % 2 ? 1 : -1);
export const MOTIONS = {
  静止: () => ({}), 平移: (t) => ({ my: flip(t, 1.2) }), 急停变向: (t) => ({ my: flip(t, 0.4) }), 小陀螺: () => ({ spin: true }), 小陀螺加平移: (t) => ({ spin: true, my: flip(t, 1.2) }),
} satisfies Record<string, Motion>;

/** 按住自瞄打 seconds 秒。cfg 为 null 表示不经过相机，直接用 30 毫秒前的真值，作为理想自瞄对照 */
export function shootRange(target: Motion, dist: number, cfg: VisionConfig | null, seed = 1, seconds = 20): { shots: number; hits: number } {
  const w = new World(RULESETS['2027'], [DEFAULT_LOADOUT, DEFAULT_LOADOUT], seed, false); w.start();
  const [a, b] = w.robots; Object.assign(a, { x: -dist / 2, y: 1.75, yaw: 0, gy: 0 }); Object.assign(b, { x: dist / 2, y: 1.75, yaw: 0, gy: Math.PI });
  const auto = new AutoAim(seed, cfg ?? DEFAULT_VISION), hist: Track[] = [], v = DEFAULT_LOADOUT.muzzle; let shots = 0, hits = 0;
  while (w.t < seconds) {
    let s;
    if (cfg) s = auto.step(a, observe(b, w.t), true, w.t, v);
    else { hist.push(observe(b, w.t)); while (hist.length > 2 && w.t - hist[1].t > 0.03) hist.shift(); s = solveAim(a, hist[0], w.t, v); }
    w.step([{ ...NO_INPUT, yaw: s?.yaw ?? a.gy, pitch: s?.pitch ?? a.gp, fire: !!s?.fire }, { ...NO_INPUT, yaw: Math.PI, ...target(w.t) }]);
    for (const e of w.events.splice(0)) { if (e.e === 'shot' && e.team === 0) shots++; if (e.e === 'hit' && e.ok && e.team === 1) hits++; }
    a.x = -dist / 2; a.y = 1.75; b.x = dist / 2; a.hp = b.hp = 200; a.ammo = 200; // 只考察横向运动，锁住距离和血量
  }
  return { shots, hits };
}
