/**
 * RMUL 步兵对抗赛规则数据。所有数值来自官方手册，注释为手册章节/表号。
 *  - 2026: RMUL 2026 比赛规则手册 V1.0.0 (2025-10-21) 第 4 章、3.3.1
 *  - 2027: RMUL 2027 比赛规则手册 V1.0.0 (2026-10-15) 第 4 章、3.3.1
 */
export type RuleId = '2027' | '2026';

export interface Rules {
  id: RuleId;
  title: string;
  matchTime: number;
  hp: number;
  muzzleLimit: number;
  heatLimit: number;
  /** Q2 = Q0 + heatHardMargin，超过则本局永久锁定 */
  heatHardMargin: number;
  heatPerShot: number;
  cooling: number;
  powerLimit: number;
  bufferEnergy: number;
  powerCutTime: number;
  ammo: number;
  bulletDamage: number;
  ramDamage: number;
  /** 装甲模块最小检测间隔 */
  armorInterval: number;
  /** 17mm 弹丸有效检测法向速度（须大于） */
  minHitSpeed: number;
  /** 造成弹丸伤害后回血比例，2027 新增（4.3.1） */
  healRatio: number;
  /** 热量超限时图传：'dim' 可视度降低 (2026)，'cut' 画面断开 (2027) */
  overheatView: 'dim' | 'cut';
  /** 异常离线每秒扣上限血量比例（表 3-9 / 3-10） */
  offlineDrain: number;
  selfCheckTime: number;
  countdownTime: number;
  prepTime: number;
}

const base = {
  matchTime: 120, // 4 章首段：两分钟比赛阶段
  hp: 200, // 表 4-2
  muzzleLimit: 25, // 表 4-2
  heatLimit: 80, // 表 4-2
  heatHardMargin: 100, // 3.3.1.3
  heatPerShot: 10, // 3.3.1.3
  cooling: 12, // 表 4-2，10Hz 结算
  powerLimit: 120, // 表 4-2
  bufferEnergy: 60, // 3.3.1.4
  powerCutTime: 5, // 3.3.1.4
  ammo: 200, // 表 4-2
  bulletDamage: 20, // 表 3-7 / 3-8
  ramDamage: 2, // 同上
  armorInterval: 0.05, // 3.3.1.1
  minHitSpeed: 12, // 表 3-7，以弹丸对受攻击面的速度法向分量为准（29 页）
  offlineDrain: 0.05,
  selfCheckTime: 15, // 6.4 / 5.4
  countdownTime: 5, // 6.5 / 5.5
  prepTime: 120,
};

export const RULESETS: Record<RuleId, Rules> = {
  '2027': { ...base, id: '2027', title: 'RMUL 2027 V1.0.0', healRatio: 0.5, overheatView: 'cut' },
  '2026': { ...base, id: '2026', title: 'RMUL 2026 V1.0.0', healRatio: 0, overheatView: 'dim' },
};

/** 表 3-8 / 3-9：17mm 初速度超限锁定时长（秒），Infinity 表示本局不再解锁 */
export function overspeedLock(v1: number, v0: number): number {
  const d = v1 - v0;
  if (d <= 0) return 0;
  if (d < 5) return 15;
  if (d < 10) return 20;
  return Infinity;
}

export type Series = 'BO1' | 'BO2' | 'BO3';
export const SERIES_ROUNDS: Record<Series, number> = { BO1: 1, BO2: 2, BO3: 3 };

export interface RoundRecord {
  hp: number;
  /** 首次被扣血时刻（秒），未扣血为 Infinity */
  firstDamaged: number;
  shots: number;
  firstShot: number;
}

export interface Verdict {
  winner: 0 | 1 | -1;
  /** 对应手册 4.4 的条款号 1..6 */
  clause: number;
  reason: string;
}

/** 4.4 单局获胜条件，按条款顺序判定 */
export function judge(a: RoundRecord, b: RoundRecord, maxHp: number): Verdict {
  const w = (first: boolean): 0 | 1 => (first ? 0 : 1);
  if (a.hp <= 0 && b.hp <= 0) return { winner: -1, clause: 6, reason: '双方同时被击毁' };
  if (a.hp <= 0 || b.hp <= 0) return { winner: w(b.hp <= 0), clause: 1, reason: '击毁对方机器人' };
  if (a.hp !== b.hp) return { winner: w(a.hp > b.hp), clause: 2, reason: '时间耗尽，剩余血量更高' };
  const full = a.hp === maxHp;
  // 第 3 条只看“首次被扣血更晚”；双方从未扣血时走第 4、5 条
  if (a.firstDamaged !== b.firstDamaged) {
    return { winner: w(a.firstDamaged > b.firstDamaged), clause: 3, reason: '血量相同，首次被扣血更晚' };
  }
  if (full) {
    if (a.shots !== b.shots) return { winner: w(a.shots > b.shots), clause: 4, reason: '均为满血，总发弹量更高' };
    if (a.firstShot !== b.firstShot) return { winner: w(a.firstShot < b.firstShot), clause: 5, reason: '均为满血且发弹量相同，首次发弹更早' };
  }
  return { winner: -1, clause: 6, reason: '无法判定胜负，平局' };
}
