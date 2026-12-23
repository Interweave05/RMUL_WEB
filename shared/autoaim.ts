/**
 * 自瞄解算：输入带时间戳的敌方位姿观测，输出云台目标角与火控建议。
 * 匀速平移 + 匀速旋转模型，选择弹丸到达时最正对射手的装甲板，补偿重力与空气阻力。
 */
import { clamp, wrap, type V3 } from './math.ts';
import { clearLine } from './field.ts';
import * as S from './spec.ts';
import { armorCenter, armorNormal, type Robot } from './robot.ts';

export interface Track { t: number; x: number; y: number; vx: number; vy: number; yaw: number; w: number }
export const observe = (r: Robot, t: number): Track => ({ t, x: r.x, y: r.y, vx: r.vx, vy: r.vy, yaw: r.yaw, w: r.w });

/** 从云台俯仰轴求仰角。枪管轴线相对转轴上移 MUZZLE[2]，用几何关系直接扣除，贴脸距离也稳定。dist/dh 均相对转轴。 */
export function elevationFor(dist: number, dh: number, speed: number): { e: number; time: number } {
  const L = Math.hypot(dist, dh), path = Math.max(0.02, L - S.MUZZLE[0]), time = (Math.exp(S.BALL_DRAG * path) - 1) / (S.BALL_DRAG * speed);
  const drop = 0.5 * S.GRAVITY * time * time * (1 - (S.BALL_DRAG * path) / 3);
  return { e: Math.atan2(dh + drop, dist) - Math.asin(Math.min(0.5, S.MUZZLE[2] / Math.max(0.05, L))), time };
}

export interface Aim { yaw: number; pitch: number; armor: number; point: V3; time: number; fire: boolean; visible: boolean; facing: number }

/** speed：弹速；leadScale：1 为完整提前量，0 为直瞄 */
export function solveAim(me: Robot, tr: Track, now: number, speed: number, leadScale = 1, extraLatency = 0): Aim {
  const age = clamp(now - tr.t, 0, 0.3) + extraLatency;
  let time = Math.max(0, Math.hypot(tr.x - me.x, tr.y - me.y) - S.ARMOR_R - S.MUZZLE[0]) / speed, yaw = 0, pitch = 0, k = 0, point: V3 = [0, 0, 0], facing = 0;
  for (let it = 0; it < 4; it++) {
    const T = (age + time) * leadScale;
    const e = { x: tr.x + tr.vx * T, y: tr.y + tr.vy * T, yaw: tr.yaw + tr.w * T };
    const back = Math.atan2(me.y - e.y, me.x - e.x);
    k = ((Math.round(wrap(back - e.yaw) / (Math.PI / 2)) % 4) + 4) % 4;
    point = armorCenter(e, k); const n = armorNormal(e.yaw, k);
    // 射手自身速度的牵连补偿
    const px = point[0] - me.vx * time, py = point[1] - me.vy * time; const s = elevationFor(Math.hypot(px - me.x, py - me.y), S.ARMOR_Z - S.PIVOT_Z, speed);
    yaw = Math.atan2(py - me.y, px - me.x); pitch = s.e; time = s.time;
    facing = -(Math.cos(yaw) * n[0] + Math.sin(yaw) * n[1]);
  }
  const muzzle: V3 = [me.x + Math.cos(me.gy) * S.MUZZLE[0], me.y + Math.sin(me.gy) * S.MUZZLE[0], S.PIVOT_Z + S.MUZZLE[2]];
  const visible = clearLine(muzzle, point, S.BALL_R);
  const dist = Math.hypot(point[0] - me.x, point[1] - me.y);
  const tolY = Math.max(0.006, ((S.ARMOR_HW * 0.8) * Math.max(0.3, facing)) / dist), tolP = Math.max(0.006, (S.ARMOR_HH * 0.8) / dist);
  const fire = visible && facing > 0.62 && Math.abs(wrap(yaw - me.gy)) < tolY && Math.abs(pitch - me.gp) < tolP;
  return { yaw, pitch, armor: k, point, time, fire, visible, facing };
}
