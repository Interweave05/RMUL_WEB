import type { Input, Loadout } from './robot.ts';
import type { MatchConfig, Meta, Phase, Snap } from './match.ts';

export const PROTOCOL = 3;
export type ClientMsg =
  | { k: 'create'; v: number; name: string; load: Loadout; cfg: MatchConfig; key?: string }
  | { k: 'join'; v: number; code: string; name: string; load: Loadout; token?: string; key?: string }
  | { k: 'ready'; on: boolean } | { k: 'load'; load: Loadout } | { k: 'in'; i: number[][] } | { k: 'rematch' } | { k: 'ping'; c: number } | { k: 'say'; i: number }
  /** key 是浏览器自己生成的身份码，用来算排行榜；旧版页面不带，照样能打，只是不计分 */
  | { k: 'queue'; v: number; name: string; load: Loadout; key?: string; /** 要不要用自瞄，只和选了一样的人配；旧版页面不带，当成要用 */ aim?: boolean };
export type ServerMsg =
  | { k: 'joined'; code: string; team: 0 | 1 | -1; token: string; lan?: string[]; quick?: boolean }
  /** n 是同一种排队的人数，other 是另一种的人数 */
  | { k: 'queued'; n: number; other?: number; full: boolean; again?: string }
  | { k: 'meta'; m: Meta; spectators: number } | { k: 's'; s: Snap } | { k: 'pong'; c: number } | { k: 'err'; m: string } | { k: 'rematch'; by: 0 | 1 }
  /** 有人发了快捷短语，i 是 SAYS 里的编号 */
  | { k: 'say'; by: 0 | 1; i: number }
  /** 匹配对局打完后的等级分：变化、现在的分、累计局数，按红蓝排列；不计分时给原因 */
  | { k: 'rated'; d: [number, number]; r: [number, number]; n: [number, number] } | { k: 'rated'; why: string };

export const encodeInput = (u: Input): number[] => [u.seq, +u.mx.toFixed(3), +u.my.toFixed(3), +u.yaw.toFixed(5), +u.pitch.toFixed(5), (u.fire ? 1 : 0) | (u.spin ? 2 : 0) | (u.boost ? 4 : 0) | (u.prog ? 8 : 0)];
export const decodeInput = (a: number[]): Input => ({ seq: a[0], mx: a[1], my: a[2], yaw: a[3], pitch: a[4], fire: !!(a[5] & 1), spin: !!(a[5] & 2), boost: !!(a[5] & 4), prog: !!(a[5] & 8) });

/** 快捷短语。联网只传编号，不能打字，所以发不了脏话，每个人看到的也是自己的语言。新的加在最后，已有的顺序不能动 */
export const SAYS = ['GLHF', '你好', '我准备好了', '等我一下', 'GG', '打得漂亮', '谢谢', '再来一场？', '我先走了'];
const BEFORE = [0, 1, 2, 3], AFTER = [4, 5, 6, 7, 8], NONE: number[] = [];
/** 这个阶段能发哪些：开赛前和结束后各一组，交火时不能发 */
export const sayable = (ph: Phase): readonly number[] => (ph === 'fight' ? NONE : ph === 'settle' || ph === 'over' ? AFTER : BEFORE);
/** 每 5 秒最多发几条。页面上发一条停一会儿，正常点不会撞上 */
export const SAY_MAX = 3, SAY_GAP = 1700;

/** /stats 返回的在线情况 */
export interface Stats { online: number; playing: number; waiting: number }

/** 排行榜规则：打满几局上榜；多少天没打先不显示 */
export const RANK = { need: 5, days: 30 };
/** /leaderboard 返回的排行榜，?aim=0 是不使用自瞄的榜，不带参数是使用自瞄的榜。rank 为 0 表示还没上榜；prog 表示最近一局用了自己写的自瞄程序 */
export interface BoardRow { rank: number; name: string; rating: number; games: number; wins: number; prog: boolean; me?: boolean; /** 本站开发者 */ dev?: boolean }
export interface Board { total: number; top: BoardRow[]; me: BoardRow | null; /** 查询者因为昵称违规被警告过，这里是那个昵称。换名字打过一局计分的就不再带 */ warn?: string; /** 查询者自己的编号，只发给本人，联系管理员时用 */ id?: string }
