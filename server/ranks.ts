/**
 * 排行榜：只记在线匹配的对局，存在一个 SQLite 文件里。没有账号，浏览器自己生成一串随机身份码，这里只存它的哈希。
 * DATA_DIR 指定存放目录，设成 :memory: 时不落盘。目录写不了就关掉排行榜，不影响打比赛。
 */
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RANK, type Board, type BoardRow } from '../shared/protocol.ts';

const NEED = RANK.need, START = 1000, TOP = 100;
const DAY = 86_400_000;
export const cleanKey = (k: unknown): string => (typeof k === 'string' && /^[a-z0-9]{32}$/.test(k) ? k : '');
export const idOf = (key: string): string => (key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : '');
export const dataDir = (): string => process.env.DATA_DIR || resolve(import.meta.dirname, '../data');

/** Elo。score 是甲方得分：胜 1、平 0.5、负 0。前 10 局变化大一些，好尽快到合适的位置 */
export function elo(a: number, b: number, score: number, ga: number, gb: number): [number, number] {
  const e = 1 / (1 + 10 ** ((b - a) / 400)), k = (n: number) => (n < 10 ? 40 : 20); return [k(ga) * (score - e), k(gb) * (e - score)];
}

export interface Side { id: string; name: string; /** 这局有没有用自己写的自瞄程序 */ prog: boolean }
interface Row { id: string; name: string; rating: number; games: number; wins: number; prog: number; hidden: number; last: number }
export type Rated = { why: string } | { d: [number, number]; r: [number, number]; n: [number, number] };

export class Ranks {
  readonly db: DatabaseSync; private cache: { at: number; rows: Row[]; total: number } | null = null;
  constructor(dir: string) {
    if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'ranks.db'));
    this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY;
      CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, name TEXT NOT NULL, rating REAL NOT NULL, games INTEGER NOT NULL, wins INTEGER NOT NULL, prog INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL) STRICT;
      CREATE INDEX IF NOT EXISTS by_rating ON players(rating DESC);
      CREATE TABLE IF NOT EXISTS games(at INTEGER NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, winner INTEGER NOT NULL, da REAL NOT NULL, db REAL NOT NULL) STRICT;`);
  }
  private get(id: string): Row | undefined { return this.db.prepare('SELECT * FROM players WHERE id=?').get(id) as unknown as Row | undefined; }
  /** 记一局。winner -1 为平局 */
  record(p: [Side, Side], winner: 0 | 1 | -1, now = Date.now()): Rated {
    if (!p[0].id || !p[1].id) return { why: '有一方是旧版页面，这局不计分' };
    if (p[0].id === p[1].id) return { why: '两边是同一个浏览器，这局不计分' };
    const old = p.map((s) => this.get(s.id)), r = old.map((o) => o?.rating ?? START), g = old.map((o) => o?.games ?? 0);
    const d = elo(r[0], r[1], winner === -1 ? 0.5 : winner === 0 ? 1 : 0, g[0], g[1]);
    const put = this.db.prepare(`INSERT INTO players(id,name,rating,games,wins,prog,last) VALUES(?,?,?,1,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, rating=excluded.rating, games=games+1, wins=wins+excluded.wins, prog=excluded.prog, last=excluded.last`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const i of [0, 1]) put.run(p[i].id, p[i].name, r[i] + d[i], winner === i ? 1 : 0, p[i].prog ? 1 : 0, now);
      this.db.prepare('INSERT INTO games VALUES(?,?,?,?,?,?)').run(now, p[0].id, p[1].id, winner, d[0], d[1]); this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    this.cache = null; const n: [number, number] = [g[0] + 1, g[1] + 1], after = [r[0] + d[0], r[1] + d[1]].map(Math.round) as [number, number];
    return { r: after, d: [after[0] - Math.round(r[0]), after[1] - Math.round(r[1])], n };
  }
  /** 前 100 名，加上查询者自己的名次。榜单缓存 3 秒 */
  board(key: string, now = Date.now()): Board {
    const since = now - RANK.days * DAY, on = 'games>=? AND hidden=0 AND last>?';
    if (!this.cache || Math.abs(now - this.cache.at) > 3000) {
      this.cache = { at: now, rows: this.db.prepare(`SELECT * FROM players WHERE ${on} ORDER BY rating DESC, last DESC LIMIT ?`).all(NEED, since, TOP) as unknown as Row[], total: (this.db.prepare(`SELECT count(*) n FROM players WHERE ${on}`).get(NEED, since) as { n: number }).n };
    }
    const id = idOf(key), show = (q: Row, rank: number): BoardRow => ({ rank, name: q.name, rating: Math.round(q.rating), games: q.games, wins: q.wins, prog: !!q.prog });
    const top = this.cache.rows.map((q, i): BoardRow => (q.id === id ? { ...show(q, i + 1), me: true } : show(q, i + 1))); let me = top.find((q) => q.me) ?? null;
    if (!me && id) {
      const q = this.get(id); if (q) { const listed = q.games >= NEED && !q.hidden && q.last > since; me = { ...show(q, listed ? (this.db.prepare(`SELECT count(*) n FROM players WHERE ${on} AND rating>?`).get(NEED, since, q.rating) as { n: number }).n + 1 : 0), me: true }; }
    }
    return { total: this.cache.total, top, me };
  }
}
export function openRanks(): Ranks | null {
  try { return new Ranks(dataDir()); } catch (e) { console.error(`排行榜没有启用，打不开数据目录 ${dataDir()}：${(e as Error).message}`); return null; }
}
