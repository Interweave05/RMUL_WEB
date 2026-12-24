/** 机器人规格：几何来自仿真项目的 rm_description 拼装与 URDF，动力学按 M3508/GM6020 量级建模 */
import type { V2, V3 } from './math.ts';

export const BASE_Z = 0.12;
export const YAW_Z = 0.162;
export const PITCH_Z = 0.09;
export const PIVOT_Z = BASE_Z + YAW_Z + PITCH_Z; // 0.372
export const MUZZLE: V3 = [0.335, 0, 0.024];
/** 图传镜头，pitch 坐标系 */
export const EYE: V3 = [0.108, -0.036, 0.108];
export const ELEV_MAX = 0.6;
/** 云台最多低头 26°，取自 rm_description 的俯仰关节限位。贴得太近时枪口压不到装甲板 */
export const ELEV_MIN = -0.457;

export const MASS = 16;
export const INERTIA = 0.52;
export const WHEEL_R = 0.0765;
export const WHEEL_D = 0.196;
const k = WHEEL_D * Math.SQRT1_2;
/** [x, y, 滚动方向角]，与仿真 scene.py 的轮组布局一致 */
export const WHEELS: [number, number, number][] = [
  [k, k, (3 * Math.PI) / 4], [k, -k, Math.PI / 4], [-k, k, (-3 * Math.PI) / 4], [-k, -k, -Math.PI / 4],
];

/** 小装甲模块：受击面中心半径、高度、15° 上仰、半宽/半高 */
export const ARMOR_R = 0.275;
export const ARMOR_Z = 0.135;
export const ARMOR_TILT = (15 * Math.PI) / 180;
export const ARMOR_HW = 0.0675;
export const ARMOR_HH = 0.0625;

/** 底盘水平碰撞轮廓（八边形） */
const a = 0.288, b = 0.072;
export const FOOTPRINT: V2[] = [[a, -b], [a, b], [b, a], [-b, a], [-a, b], [-a, -b], [-b, -a], [b, -a]];

export const BALL_R = 0.0085;
export const BALL_DRAG = 0.021; // 1/m
export const GRAVITY = 9.81;
export const DISPERSION = 0.0024; // rad, 1σ
export const SPEED_SIGMA = 0.2; // m/s, 1σ
export const FIRE_RATE = 12; // 拨盘最大弹频，发/秒

export const TICK = 1 / 120;
export const CAP_MAX = 1200; // 超级电容可用能量 J
