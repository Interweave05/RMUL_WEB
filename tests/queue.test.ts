/** 在线匹配、在线人数，以及打完以后对手离开的几种情况 */
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import { DEFAULT_CONFIG, type Meta } from '../shared/match.ts';
import { DEFAULT_LOADOUT } from '../shared/robot.ts';
import { PROTOCOL, type ClientMsg, type ServerMsg, type Stats } from '../shared/protocol.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), kids: ChildProcess[] = []; after(() => kids.forEach((k) => k.kill('SIGKILL')));
async function until(what: string, f: () => unknown, ms = 5000): Promise<void> { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) assert.fail(`等待超时：${what}`); await wait(15); } }
async function boot(env: Record<string, string> = {}): Promise<number> {
  const port = await new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
  const kid = spawn(process.execPath, ['server/index.ts', '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, DATA_DIR: ':memory:', ...env } }); kids.push(kid); await new Promise<void>((r) => kid.stdout!.once('data', () => r())); return port;
}
class Peer {
  ws: WebSocket; code = ''; team = -9; token = ''; quick = false; meta: Meta | null = null; ph = ''; err = ''; closed = 0; queued: Extract<ServerMsg, { k: 'queued' }> | null = null;
  constructor(port: number, first: ClientMsg) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); this.ws.onopen = () => this.send(first); this.ws.onclose = (e) => { this.closed = e.code; };
    this.ws.onmessage = (e) => { const m = JSON.parse(String(e.data)) as ServerMsg; if (m.k === 'joined') { this.code = m.code; this.team = m.team; this.token = m.token; this.quick = m.quick === true; this.queued = null; } else if (m.k === 'queued') { this.queued = m; this.code = this.ph = ''; } else if (m.k === 'meta') this.meta = m.m; else if (m.k === 's') this.ph = m.s.ph; else if (m.k === 'err') this.err = m.m; };
  }
  send(m: ClientMsg): void { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  ready(): void { this.send({ k: 'ready', on: true }); }
}
const Q = (port: number, name: string) => new Peer(port, { k: 'queue', v: PROTOCOL, name, load: { ...DEFAULT_LOADOUT, muzzle: 22 } });
const J = (port: number, code: string, name: string, token?: string) => new Peer(port, { k: 'join', v: PROTOCOL, code, name, load: DEFAULT_LOADOUT, token });
const C = (port: number) => new Peer(port, { k: 'create', v: PROTOCOL, name: '房主', load: DEFAULT_LOADOUT, cfg: DEFAULT_CONFIG });
const stats = async (port: number, id = ''): Promise<Stats> => (await (await fetch(`http://127.0.0.1:${port}/stats?id=${id}`)).json()) as Stats;

describe('匹配与再战', { concurrency: true }, () => {
describe('在线匹配', { concurrency: true }, () => {
  test('两人配成一局，第三个继续等；在线人数跟着变', async () => {
    const port = await boot(); const a = Q(port, '甲'); await until('排上队', () => a.queued); assert.equal(a.queued!.n, 1); assert.deepEqual(await stats(port), { online: 1, playing: 0, waiting: 1 });
    a.send({ k: 'queue', v: PROTOCOL, name: '甲', load: DEFAULT_LOADOUT }); a.send({ k: 'create', v: PROTOCOL, name: '甲', load: DEFAULT_LOADOUT, cfg: DEFAULT_CONFIG }); await wait(100); assert.equal((await stats(port)).waiting, 1, '重复排队不算两个人'); assert.equal(a.code, '', '排队时不能建房');
    const b = Q(port, '乙'); await until('配对', () => a.code && b.code); assert.equal(a.code, b.code); assert.ok(a.quick && b.quick); assert.deepEqual([a.team, b.team].sort(), [0, 1]); await until('名单', () => a.meta); assert.equal(a.meta!.players[a.team as 0 | 1].name, '甲'); assert.equal(a.meta!.cfg.series, 'BO1');
    const c = Q(port, '丙'); await until('丙排队', () => c.queued); await wait(100); assert.equal(c.code, ''); a.ready(); b.ready(); await until('开打', () => a.ph === 'check'); assert.deepEqual(await stats(port), { online: 3, playing: 2, waiting: 1 });
    c.ws.close(); await until('丙离开', () => c.closed); await wait(50); assert.equal((await stats(port)).waiting, 0, '断线就退出队列'); a.ws.close(); b.ws.close();
  });
  test('对方走了就回到队首；20 秒没准备的请出去', async () => {
    const port = await boot(); const a = Q(port, '甲'), b = Q(port, '乙'); await until('配对', () => a.code && b.code); b.ws.close(); await until('甲回到队列', () => a.queued); assert.match(a.queued!.again!, /离开/);
    const c = Q(port, '丙'); await until('和丙配对', () => a.code && c.code === a.code); a.ready(); await wait(300); assert.equal(a.ph, 'prep', '一方没准备不会开赛'); await until('超时', () => c.err, 26_000); assert.match(c.err, /没有及时准备/); await until('甲继续排队', () => a.queued); assert.match(a.queued!.again!, /没有准备/); assert.equal(a.err, '');
    const d = Q(port, '丁'); await until('和丁配对', () => d.code && d.code === a.code); a.ready(); d.ready(); await until('开打', () => d.ph === 'check'); assert.equal(d.meta!.players[a.team as 0 | 1].name, '甲', '换房后名字还在'); a.ws.close(); d.ws.close();
  });
  test('排队超过 20 秒不会被当成闲置断开；房间满时有空位再配', async () => {
    const port = await boot({ MAX_ROOMS: '1', IDLE_MINUTES: '0.4' }); const h = C(port); await until('占满房间', () => h.code); const a = Q(port, '甲'), b = Q(port, '乙'); await until('都在排队', () => a.queued?.n === 2 && b.queued); assert.equal(a.queued!.full, true); await wait(23_000); assert.equal(a.closed + b.closed, 0); assert.equal(a.code, '');
    await until('闲置房间解散后配上', () => a.code && a.code === b.code, 10_000); a.ws.close(); b.ws.close();
  });
  test('旧版本客户端提示刷新；同一来源不能占满队列', async () => {
    const port = await boot({ MAX_ROOMS_PER_IP: '1' }); const old = new Peer(port, { k: 'queue', v: PROTOCOL - 1, name: 'x', load: DEFAULT_LOADOUT }); await until('提示刷新', () => /刷新/.test(old.err));
    const L = [Q(port, '1'), Q(port, '2')]; await until('配对', () => L.every((p) => p.code)); const x = Q(port, '3'); await until('限制', () => x.err); assert.match(x.err, /匹配的人太多/); for (const p of L) p.ws.close();
  });
  test('/stats 按标签页编号去重，乱写的编号不计', async () => {
    const port = await boot({ MAX_CONN_PER_IP: '3' }); assert.equal((await stats(port, 'aaaaaaaaaaaa')).online, 1); assert.equal((await stats(port, 'aaaaaaaaaaaa')).online, 1); assert.equal((await stats(port, 'bbbbbbbbbbbb')).online, 2); for (const bad of ['x', 'A'.repeat(12), 'a'.repeat(500), '%3Cscript%3E']) assert.equal((await stats(port, bad)).online, 2);
    await stats(port, 'cccccccccccc'); assert.equal((await stats(port, 'dddddddddddd')).online, 3, '一个来源最多算这么多');
  });
});

describe('打完以后对手离开', { concurrency: true }, () => {
  /** 开打后一方掉线，按异常离线扣完血，约 20 秒结束 */
  async function finish(a: Peer, b: Peer): Promise<void> { a.ready(); b.ready(); await until('开赛', () => a.ph === 'fight', 14_000); b.ws.close(); await until('打完', () => a.ph === 'over', 45_000); assert.equal(a.meta!.final!.winner, a.team); }
  test('约战房间：回到等人状态，新来的人能坐下，原来的令牌作废', async () => {
    const port = await boot(); const a = C(port); await until('建房', () => a.code); const b = J(port, a.code, '乙'); await until('加入', () => b.code); const s = J(port, a.code, '观众'); await until('观战', () => s.code); await finish(a, b);
    a.send({ k: 'rematch' }); await until('回到准备', () => a.ph === 'prep'); assert.equal(a.meta!.final, null); assert.equal(a.meta!.round, 1); assert.equal(a.meta!.players[1].name, ''); assert.equal(a.meta!.players[0].ready, false); a.ready(); await wait(300); assert.equal(a.ph, 'prep', '没有对手时不会开赛');
    const c = J(port, a.code, '丙'); await until('丙坐下', () => c.code); assert.equal(c.team, 1); const old = J(port, a.code, '乙', b.token); await until('乙回来', () => old.code); assert.equal(old.team, -1, '座位给了别人，只能观战'); c.ready(); await until('和丙开打', () => a.ph === 'check'); for (const p of [a, c, s, old]) p.ws.close();
  });
  test('匹配房间：不会卡住，自动回到队列', async () => { const port = await boot(); const a = Q(port, '甲'), b = Q(port, '乙'); await until('配对', () => a.code && b.code); await finish(a, b); a.send({ k: 'rematch' }); await until('重新排队', () => a.queued, 6000); assert.equal(a.err, ''); a.ws.close(); });
});
});
