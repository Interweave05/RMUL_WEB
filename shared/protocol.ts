import type { Input, Loadout } from './robot.ts';
import type { MatchConfig, Meta, Snap } from './match.ts';

export const PROTOCOL = 3;
export type ClientMsg =
  | { k: 'create'; v: number; name: string; load: Loadout; cfg: MatchConfig }
  | { k: 'join'; v: number; code: string; name: string; load: Loadout; token?: string; key?: string }
  | { k: 'ready'; on: boolean } | { k: 'load'; load: Loadout } | { k: 'in'; i: number[][] } | { k: 'rematch' } | { k: 'ping'; c: number }
  /** key 是浏览器自己生成的身份码，用来算排行榜；旧版页面不带，照样能打，只是不计分 */
  | { k: 'queue'; v: number; name: string; load: Loadout; key?: string };
export type ServerMsg =
  | { k: 'joined'; code: string; team: 0 | 1 | -1; token: string; lan?: string[]; quick?: boolean }
  | { k: 'queued'; n: number; full: boolean; again?: string }
  | { k: 'meta'; m: Meta; spectators: number } | { k: 's'; s: Snap } | { k: 'pong'; c: number } | { k: 'err'; m: string } | { k: 'rematch'; by: 0 | 1 }
  /** 匹配对局打完后的等级分：变化、现在的分、累计局数，按红蓝排列；不计分时给原因 */
  | { k: 'rated'; d: [number, number]; r: [number, number]; n: [number, number] } | { k: 'rated'; why: string };

export const encodeInput = (u: Input): number[] => [u.seq, +u.mx.toFixed(3), +u.my.toFixed(3), +u.yaw.toFixed(5), +u.pitch.toFixed(5), (u.fire ? 1 : 0) | (u.spin ? 2 : 0) | (u.boost ? 4 : 0) | (u.prog ? 8 : 0)];
export const decodeInput = (a: number[]): Input => ({ seq: a[0], mx: a[1], my: a[2], yaw: a[3], pitch: a[4], fire: !!(a[5] & 1), spin: !!(a[5] & 2), boost: !!(a[5] & 4), prog: !!(a[5] & 8) });

/** /stats 返回的在线情况 */
export interface Stats { online: number; playing: number; waiting: number }

/** 排行榜规则：打满几局上榜；多少天没打先不显示 */
export const RANK = { need: 5, days: 30 };
/** /leaderboard 返回的排行榜。rank 为 0 表示还没上榜；prog 表示最近一局用了自己写的自瞄程序 */
export interface BoardRow { rank: number; name: string; rating: number; games: number; wins: number; prog: boolean; me?: boolean }
export interface Board { total: number; top: BoardRow[]; me: BoardRow | null }
