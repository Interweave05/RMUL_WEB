/** 排行榜：等级分计算、防互刷、上榜条件，以及打完一局真的记进去 */
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket } from 'ws';
import { elo, idOf, MASK, Ranks, type Rated, type Side } from '../server/ranks.ts';
import { DEFAULT_CONFIG, type Meta } from '../shared/match.ts';
import { DEFAULT_LOADOUT } from '../shared/robot.ts';
import { decodeInput, encodeInput, PROTOCOL, RANK, type Board, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';

const kids: ChildProcess[] = [], dirs: string[] = []; after(() => { kids.forEach((k) => k.kill('SIGKILL')); dirs.forEach((d) => rmSync(d, { recursive: true, force: true })); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); async function until(what: string, f: () => unknown, ms = 5000): Promise<void> { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) assert.fail(`等待超时：${what}`); await wait(15); } }
const key = (c: string) => c.repeat(32), side = (c: string, prog = false): Side => ({ id: idOf(key(c)), name: `选手${c}`, prog }), T0 = Date.UTC(2026, 0, 1), DAY = 86_400_000;
const good = (r: Rated) => { assert.ok(!('why' in r), 'why' in r ? r.why : ''); return r as Exclude<Rated, { why: string }>; };

test('Elo：同分各 ±20，强者赢弱者只加一点，前 10 局变化更大', () => {
  assert.deepEqual(elo(1000, 1000, 1, 0, 0), [20, -20]); assert.deepEqual(elo(1000, 1000, 0.5, 0, 0), [0, 0]); assert.deepEqual(elo(1000, 1000, 1, 10, 0), [10, -20]);
  const [a, b] = elo(1400, 1000, 1, 20, 20); assert.ok(a > 0 && a < 2 && Math.abs(a + b) < 1e-9); assert.ok(elo(1400, 1000, 0, 20, 20)[1] > 18);
});
test('打满局数才上榜；自己没上榜也能看到分数；自写自瞄有标注', () => {
  const k = new Ranks(':memory:').of(true); for (let i = 0; i < RANK.need; i++) { assert.equal(k.board(key('a'), T0 + i * 10_000).top.length, 0); const r = good(k.record([side('a', true), side(String(i))], 0, T0 + i * 10_000)); assert.equal(r.n[0], i + 1); assert.ok(r.d[0] > 0 && r.d[1] < 0); }
  const b = k.board(key('a'), T0 + DAY); assert.equal(b.total, 1); assert.deepEqual([b.top[0].name, b.top[0].wins, b.top[0].prog, b.top[0].me, b.top[0].rank], ['选手a', RANK.need, true, true, 1]); assert.equal(b.me!.rank, 1);
  const low = k.board(key('0'), T0 + DAY); assert.equal(low.top[0].me, undefined); assert.deepEqual([low.me!.rank, low.me!.games, low.me!.prog], [0, 1, false]); assert.equal(k.board('', T0 + DAY).me, null); assert.equal(k.board(key('z'), T0 + DAY).me, null);
  assert.ok(!JSON.stringify(b).includes(idOf(key('a'))), '榜单里不能带出编号'); assert.equal(k.board('', T0 + 40 * DAY).total, 0, '太久没打先不显示');
});
test('自己打自己、没带身份码不计；和同一个人打多少局都计', () => {
  const k = new Ranks(':memory:').of(true); assert.ok('why' in k.record([side('a'), side('a')], 0, T0)); assert.ok('why' in k.record([side('a'), { id: '', name: 'x', prog: false }], 0, T0));
  for (let i = 0; i < 30; i++) good(k.record(i % 2 ? [side('a'), side('b')] : [side('b'), side('a')], 0, T0 + i)); assert.deepEqual([k.board(key('a'), T0 + 99).me!.games, k.board(key('b'), T0 + 99).me!.wins], [30, 15]);
});
test('两个榜分开算；分榜以前的数据留在“使用自瞄”榜；隐藏对两个榜都有效', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rm-ranks-')); dirs.push(dir); const old = new DatabaseSync(join(dir, 'ranks.db'));
  // 分榜以前的表结构
  old.exec(`CREATE TABLE players(id TEXT PRIMARY KEY, name TEXT NOT NULL, rating REAL NOT NULL, games INTEGER NOT NULL, wins INTEGER NOT NULL, prog INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL) STRICT; CREATE INDEX by_rating ON players(rating DESC);
    CREATE TABLE games(at INTEGER NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, winner INTEGER NOT NULL, da REAL NOT NULL, db REAL NOT NULL) STRICT;`);
  const put = old.prepare('INSERT INTO players VALUES(?,?,?,?,?,?,?,?)'); put.run(idOf(key('a')), '老玩家', 1234.4, 20, 15, 1, 0, T0); put.run(idOf(key('b')), '被隐藏', 1500, 30, 30, 0, 1, T0); old.close();
  const k = new Ranks(dir), on = k.of(true), off = k.of(false); assert.deepEqual(on.board(key('a'), T0 + 1).top, [{ rank: 1, name: '老玩家', rating: 1234, games: 20, wins: 15, prog: true, me: true }]); assert.equal(off.board(key('a'), T0 + 1).me, null, '另一个榜从零开始');
  for (let i = 0; i < RANK.need; i++) good(off.record([side('a'), side('b')], 0, T0 + i)); const b = off.board(key('b'), T0 + 9); assert.deepEqual(b.top.map((q) => q.name), ['选手a'], '在旧榜被隐藏的人，新榜也不显示'); assert.deepEqual([b.me!.rank, b.me!.games], [0, RANK.need]);
  assert.equal(on.board(key('a'), T0 + 9_000).me!.rating, 1234, '打另一边不影响这边'); assert.equal(on.board(key('a'), T0 + 9_000).me!.games, 20);
  assert.equal(k.hide(idOf(key('a')), true), 2); for (const l of [on, off]) assert.equal(l.board('', T0 + 20_000).top.length, 0); assert.equal(k.hide(idOf(key('b')), false), 2); assert.equal(on.board('', T0 + 30_000).top[0].name, '被隐藏'); assert.equal(k.hide('nope', true), 0); k.db.close();
  const again = new Ranks(dir); assert.equal(again.of(false).board(key('a'), T0 + 40_000).me!.games, RANK.need, '重新打开后还在'); again.db.close();
});
test('昵称违规：两个榜都清零并记警告，昵称不能再用，对手的分不动；清错了能撤销', () => {
  const k = new Ranks(':memory:'), on = k.of(true), off = k.of(false), id = idOf(key('a')), me = (n: string): Side => ({ ...side('a', true), name: n }); for (let i = 0; i < 6; i++) { good(on.record([me('坏 Name'), side('b')], 0, T0 + i)); if (i < 5) good(off.record([me('坏 Name'), side('c')], 0, T0 + i)); }
  const foe = on.board(key('b'), T0 + 50).me!.rating, had = on.board(key('a'), T0 + 50).me!.rating; assert.equal(k.banned('坏 Name'), false); assert.equal(k.warning(id), undefined); assert.equal(k.clear(id, '坏 Name', T0 + 100), 1);
  for (const l of [on, off]) { const b = l.board(key('a'), T0 + 9000); assert.equal(b.me, null); assert.ok(b.top.every((q) => q.name !== '坏 Name')); } assert.equal(on.board(key('b'), T0 + 9000).me!.rating, foe); assert.equal(k.warning(id), '坏 Name');
  for (const n of ['坏 Name', '坏name', ' 坏　ＮＡＭＥ ', '坏\u200bname', '<坏name>']) assert.equal(k.banned(n), true, n); for (const n of ['坏name1', '好名字', '', '操作手']) assert.equal(k.banned(n), false, n);
  const u = k.undo(id)!; assert.deepEqual([u.name, u.back, u.kept], ['坏 Name', 2, 0]); assert.equal(on.board(key('a'), T0 + 18_000).me!.rating, had); assert.equal(on.board(key('a'), T0 + 18_000).me!.games, 6); assert.equal(k.banned('坏 Name'), false); assert.equal(k.warning(id), undefined); assert.equal(k.undo(id), null);
  k.clear(id, '坏 Name', T0 + 20_000); const r = good(on.record([me('好名字'), side('b')], 0, T0 + 21_000)); assert.equal(r.n[0], 1, '换了名字从头开始'); assert.ok(r.r[0] > 1000 && r.r[0] <= 1020 + 1); assert.equal(k.warning(id), undefined, '换名字打过之后不再提示'); assert.equal(k.banned('坏 Name'), true);
  assert.equal(k.clear(id, '又坏了', T0 + 30_000), 2, '第二次警告'); const v = k.undo(id)!; assert.deepEqual([v.back, v.kept], [1, 0]); good(on.record([me('好名字'), side('b')], 0, T0 + 40_000)); const w = k.undo(id)!; assert.deepEqual([w.name, w.back, w.kept], ['坏 Name', 1, 1], '清空后又打过的榜不覆盖'); assert.equal(on.board(key('a'), T0 + 50_000).me!.games, 2);
  k.clear(id, '操作手', T0 + 60_000); assert.equal(k.banned('操作手'), false, '默认昵称不会被封，不然没填名字的人都打不了'); k.db.close();
});
test('自写程序的标记不影响其他按键位', () => { const u = { seq: 5, mx: 1, my: 0, yaw: 0.5, pitch: 0.1, fire: true, spin: false, boost: true }; assert.equal(decodeInput(encodeInput(u)).prog, false); assert.deepEqual(decodeInput(encodeInput({ ...u, prog: true })), { ...u, prog: true }); });

describe('服务器', { concurrency: true }, () => {
  async function boot(dir: string): Promise<{ port: number; kid: ChildProcess }> {
    const port = await new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
    const kid = spawn(process.execPath, ['server/index.ts', '--port', String(port)], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, TRUST_PROXY: '1', DATA_DIR: dir } }); kids.push(kid); await new Promise<void>((r) => kid.stdout!.once('data', () => r())); return { port, kid };
  }
  class Peer {
    ws: WebSocket; code = ''; team = -1; ph = ''; err = ''; rated: Extract<ServerMsg, { k: 'rated' }> | null = null; private seq = 0;
    constructor(port: number, ip: string, name: string, k: string, aim?: boolean) {
      this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { 'x-forwarded-for': ip } }); this.ws.on('open', () => this.send({ k: 'queue', v: PROTOCOL, name, load: DEFAULT_LOADOUT, key: k, aim })); this.ws.on('error', () => {});
      this.ws.on('message', (raw) => { const m = JSON.parse(String(raw)) as ServerMsg; if (m.k === 'joined') { this.code = m.code; this.team = m.team; this.send({ k: 'ready', on: true }); } else if (m.k === 's') this.ph = m.s.ph; else if (m.k === 'rated') this.rated = m; else if (m.k === 'err') this.err = m.m; });
    }
    send(m: ClientMsg): void { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
    fire(): void { this.send({ k: 'in', i: [encodeInput({ seq: ++this.seq, mx: 0, my: 0, yaw: 0, pitch: 0, fire: true, spin: false, boost: false })] }); }
    prog(): void { this.send({ k: 'in', i: [encodeInput({ seq: ++this.seq, mx: 0, my: 0, yaw: 0, pitch: 0, fire: false, spin: false, boost: false, prog: true })] }); }
  }
  const board = async (port: number, k = '', aim = true): Promise<Board> => (await (await fetch(`http://127.0.0.1:${port}/leaderboard${aim ? '' : '?aim=0'}`, { headers: k ? { 'x-player': k } : {} })).json()) as Board;
  test('中途退出算输，重启后还在；管理工具能隐藏', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rm-ranks-')); dirs.push(dir); const s = await boot(dir), a = new Peer(s.port, '1.1.1.1', '甲', key('a')), b = new Peer(s.port, '2.2.2.2', '乙', key('b'));
    await until('开赛', () => a.ph === 'fight' && b.ph === 'fight', 14_000); a.prog(); await wait(200); b.ws.close(); await until('计分', () => a.rated, 40_000); const r = a.rated as { d: [number, number]; r: [number, number]; n: [number, number] }; assert.equal(r.d[a.team], 20); assert.equal(r.r[1 - a.team], 980); assert.equal(r.n[a.team], 1);
    assert.deepEqual((await board(s.port)).top, []); const me = (await board(s.port, key('a'))).me!; assert.deepEqual([me.rating, me.wins, me.prog, me.name], [1020, 1, true, '甲']); assert.equal((await board(s.port, key('b'))).me!.rating, 980); a.ws.close(); s.kid.kill('SIGKILL');
    const s2 = await boot(dir); assert.equal((await board(s2.port, key('a'))).me!.rating, 1020, '重启后成绩还在');
    const run = (...x: string[]) => spawnSync(process.execPath, ['server/ranksadmin.ts', ...x], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' }); assert.match(run('list').stdout, /甲/); assert.match(run('hide', idOf(key('a'))).stdout, /已隐藏/); assert.equal(run('hide', 'nope').status, 1);
  });
  test('同一个网络：正常对打照常计分，有一方一枪没开的不计', async () => {
    const s = await boot(':memory:'), pairs: { L: Peer[] }[] = []; for (const [x, y, ip] of [['c', 'd', '3.3.3.3'], ['e', 'f', '4.4.4.4']]) { const L = [x, y].map((k) => new Peer(s.port, ip, `选手${k}`, key(k))); await until('配对', () => L[0].code && L[0].code === L[1].code); pairs.push({ L }); }
    await until('四个人都开赛', () => pairs.every((p) => p.L.every((q) => q.ph === 'fight')), 16_000); for (const p of [...pairs[0].L, pairs[1].L[0]]) p.fire(); await wait(400); for (const p of pairs) p.L[1].ws.close(); await until('结果', () => pairs.every((p) => p.L[0].rated), 40_000);
    const [real, idle] = pairs.map((p) => p.L[0]), r = real.rated as { d: [number, number] }; assert.equal(r.d[real.team], 20, JSON.stringify(r)); assert.equal((await board(s.port, key('d'))).me!.rating, 980); assert.match((idle.rated as { why: string }).why, /一枪没开/); assert.equal((await board(s.port, key('e'))).me, null); real.ws.close(); idle.ws.close();
  });
  test('选了不用自瞄的对局记到另一个榜', async () => {
    const s = await boot(':memory:'), a = new Peer(s.port, '5.5.5.5', '甲', key('g'), false), b = new Peer(s.port, '6.6.6.6', '乙', key('h'), false); await until('开赛', () => a.ph === 'fight' && b.ph === 'fight', 16_000); b.ws.close(); await until('计分', () => a.rated, 40_000);
    assert.equal((await board(s.port, key('g'), false)).me!.rating, 1020); assert.equal((await board(s.port, key('h'), false)).me!.rating, 980); assert.equal((await board(s.port, key('g'))).me, null, '不进使用自瞄的榜'); a.ws.close();
  });
  test('管理员清空后：几秒内生效，同名不能再匹配，换名字可以；已经在打的那局不把违规昵称带回榜上', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rm-ranks-')); dirs.push(dir); const k = new Ranks(dir), bad = { ...side('m'), name: '脏话' }; for (let i = 0; i < 5; i++) { k.of(true).record([bad, side('n')], 0, Date.now()); k.of(false).record([{ ...bad, name: '正常名字' }, side('n')], 0, Date.now()); } k.of(true).record([{ ...side('o'), name: '重名' }, { ...side('p'), name: '重名' }], 0, Date.now()); k.db.close();
    const s = await boot(dir), run = (...x: string[]) => { const r = spawnSync(process.execPath, ['server/ranksadmin.ts', ...x], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; }; assert.equal((await board(s.port)).top[0].name, '脏话');
    const a = new Peer(s.port, '7.7.7.7', '脏话', key('m')), b = new Peer(s.port, '8.8.8.8', '乙', key('q')); await until('开赛', () => a.ph === 'fight' && b.ph === 'fight', 16_000);
    assert.match(run('find', '脏').out, /脏话/); assert.match(run('clear', idOf(key('m'))).out, /昵称不一样/); assert.equal(run('clear', '重名').code, 1); assert.equal(run('clear', '没这个人').code, 1); const c = run('clear', '脏话'); assert.equal(c.code, 0, c.out); assert.match(c.out, /第 1 次警告/); assert.match(run('warns').out, /脏话/);
    await wait(3200); assert.deepEqual((await board(s.port)).top.map((q) => q.name), ['选手n'], '只清他一个人'); const mine = await board(s.port, key('m')); assert.equal(mine.me, null); assert.equal(mine.warn, '脏话'); assert.equal((await board(s.port, key('n'))).warn, undefined, '别人看不到'); assert.equal((await board(s.port, key('m'), false)).me, null, '另一个榜也清了');
    b.ws.close(); await until('这局照常计分', () => a.rated, 40_000); a.ws.close(); const d = new DatabaseSync(join(dir, 'ranks.db')); assert.equal((d.prepare('SELECT name FROM players WHERE id=?').get(idOf(key('m'))) as { name: string }).name, MASK); d.close();
    const again = new Peer(s.port, '7.7.7.7', ' 脏话 ', key('m')), copy = new Peer(s.port, '9.9.9.9', '脏话', key('r')); await until('都被拦下', () => again.err && copy.err); assert.match(again.err, /你的昵称违规/); assert.match(copy.err, /^这个昵称违规/); assert.equal(again.team, -1);
    const fine = new Peer(s.port, '7.7.7.7', '好名字', key('m')); await wait(500); assert.equal(fine.err, ''); assert.match(run('undo', idOf(key('m'))).out, /已撤销/); assert.equal(run('undo', idOf(key('m'))).code, 1); for (const p of [again, copy, fine]) p.ws.close();
  });
  test('开发者标记：按编号认人，排行榜和房间里都显示，改同样的昵称冒充不了；编号只发给本人', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rm-ranks-')); dirs.push(dir); const k = new Ranks(dir); for (let i = 0; i < 5; i++) k.of(true).record([{ ...side('d'), name: '同名' }, { ...side('e'), name: '同名' }], 0, Date.now()); k.db.close(); const s = await boot(dir), id = idOf(key('d'));
    const mine = await board(s.port, key('d')); assert.equal(mine.id, id); assert.equal((await board(s.port)).id, undefined); assert.ok(!JSON.stringify(await board(s.port, key('e'))).includes(id), '看不到别人的编号'); assert.equal(mine.top[0].dev, undefined);
    const run = (...x: string[]) => spawnSync(process.execPath, ['server/ranksadmin.ts', ...x], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' }).status; assert.equal(run('dev', '同名'), 1, '只认编号'); assert.equal(run('undev', id), 1); assert.equal(run('dev', id), 0); await wait(3200); assert.deepEqual((await board(s.port)).top.map((q) => !!q.dev), [true, false]);
    const metas = new Map<string, Meta>(), open = (n: string, first: ClientMsg) => { const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`), p = { ws, code: '' }; ws.on('error', () => {}); ws.on('open', () => ws.send(JSON.stringify(first))); ws.on('message', (raw) => { const m = JSON.parse(String(raw)) as ServerMsg; if (m.k === 'joined') p.code = m.code; else if (m.k === 'meta') metas.set(n, m.m); }); return p; };
    const base = { v: PROTOCOL, name: '同名', load: DEFAULT_LOADOUT }, a = open('a', { k: 'create', ...base, cfg: DEFAULT_CONFIG, key: key('d') }); await until('建房', () => a.code); const b = open('b', { k: 'join', ...base, code: a.code, key: key('e') }); const devs = () => metas.get('b')?.players.map((p) => !!p.dev);
    await until('两人都在', () => metas.get('b')?.players.every((p) => p.connected)); assert.deepEqual(devs(), [true, false]); a.ws.close(); await until('房主离开', () => metas.get('b')!.players[0].connected === false); const c = open('c', { k: 'join', ...base, code: a.code }); await until('别人坐到他的位置', () => c.code && metas.get('b')!.players[0].connected); assert.deepEqual(devs(), [false, false], '标记不留给后来的人');
    assert.equal(run('undev', id), 0); await wait(3200); assert.equal((await board(s.port)).top[0].dev, undefined); for (const p of [b, c]) p.ws.close();
  });
  test('数据目录写不了时照常能玩，排行榜返回 503', async () => { const s = await boot('/dev/null/x'); assert.equal((await fetch(`http://127.0.0.1:${s.port}/leaderboard`)).status, 503); assert.equal((await fetch(`http://127.0.0.1:${s.port}/healthz`)).status, 200); assert.ok(!existsSync('/dev/null/x')); });
});
