import type { Input, Loadout } from './robot.ts';
import type { MatchConfig, Meta, Snap } from './match.ts';

export const PROTOCOL = 3;
export type ClientMsg =
  | { k: 'create'; v: number; name: string; load: Loadout; cfg: MatchConfig }
  | { k: 'join'; v: number; code: string; name: string; load: Loadout; token?: string }
  | { k: 'ready'; on: boolean } | { k: 'load'; load: Loadout } | { k: 'in'; i: number[][] } | { k: 'rematch' } | { k: 'ping'; c: number }
  | { k: 'queue'; v: number; name: string; load: Loadout };
export type ServerMsg =
  | { k: 'joined'; code: string; team: 0 | 1 | -1; token: string; lan?: string[]; quick?: boolean }
  | { k: 'queued'; n: number; full: boolean; again?: string }
  | { k: 'meta'; m: Meta; spectators: number } | { k: 's'; s: Snap } | { k: 'pong'; c: number } | { k: 'err'; m: string } | { k: 'rematch'; by: 0 | 1 };

export const encodeInput = (u: Input): number[] => [u.seq, +u.mx.toFixed(3), +u.my.toFixed(3), +u.yaw.toFixed(5), +u.pitch.toFixed(5), (u.fire ? 1 : 0) | (u.spin ? 2 : 0) | (u.boost ? 4 : 0)];
export const decodeInput = (a: number[]): Input => ({ seq: a[0], mx: a[1], my: a[2], yaw: a[3], pitch: a[4], fire: !!(a[5] & 1), spin: !!(a[5] & 2), boost: !!(a[5] & 4) });

/** /stats 返回的在线情况 */
export interface Stats { online: number; playing: number; waiting: number }
