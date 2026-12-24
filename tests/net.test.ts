/** 联机：真起服务器，真连 WebSocket */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import { Bot, type Level } from '../shared/ai.ts';
import { DEFAULT_CONFIG, type MatchConfig, type Meta, type Snap } from '../shared/match.ts';
import { DEFAULT_LOADOUT, unpack, type Robot } from '../shared/robot.ts';
import { RULESETS } from '../shared/rules.ts';
import { encodeInput, PROTOCOL, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';

let srv: ChildProcess, port = 0;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, f: () => unknown, ms = 15_000): Promise<void> { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) assert.fail(`等待超时：${what}`); await wait(15); } }

class Peer {
  ws: WebSocket; code = ''; team = -9; token = ''; meta: Meta | null = null; spectators = 0; snap: Snap | null = null; snaps = 0; err = ''; closed = 0; bot: Bot | null = null; seq = 0; events: Snap['ev'] = [];
  constructor(first: ClientMsg) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); this.ws.onopen = () => this.send(first); this.ws.onclose = (e) => { this.closed = e.code; };
    this.ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as ServerMsg;
      if (m.k === 'joined') { this.code = m.code; this.team = m.team; this.token = m.token; } else if (m.k === 'meta') { this.meta = m.m; this.spectators = m.spectators; } else if (m.k === 'err') this.err = m.m;
      else if (m.k === 's') { this.snap = m.s; this.snaps++; this.events.push(...m.s.ev); if (this.bot && this.team >= 0) { const r = [unpack(m.s.r[0]), unpack(m.s.r[1])] as [Robot, Robot]; const out: number[][] = []; for (let i = 0; i < 2; i++) { const u = this.bot.think(r, m.s.t + i / 120, RULESETS['2027'], DEFAULT_LOADOUT, m.s.ph === 'fight'); u.seq = ++this.seq; out.push(encodeInput(u)); } this.send({ k: 'in', i: out }); } }
    };
  }
  send(m: ClientMsg): void { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  get ph(): string { return this.snap?.ph ?? ''; }
  get robots(): [Robot, Robot] { return [unpack(this.snap!.r[0]), unpack(this.snap!.r[1])]; }
}
const create = (cfg: Partial<MatchConfig> = {}) => new Peer({ k: 'create', v: PROTOCOL, name: '甲', load: DEFAULT_LOADOUT, cfg: { ...DEFAULT_CONFIG, ...cfg } });
const join = (code: string, name = '乙', token?: string) => new Peer({ k: 'join', v: PROTOCOL, code, name, load: DEFAULT_LOADOUT, token });

before(async () => {
  port = await new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
  srv = spawn(process.execPath, ['server/index.ts', '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, DATA_DIR: ':memory:' } });
  await new Promise<void>((r) => srv.stdout!.once('data', () => r()));
});
after(() => { srv.kill(); });

/** 建房 + 加入 + 双方准备，等到开打 */
async function duel(la: Level, lb: Level): Promise<[Peer, Peer]> {
  const a = create(); await until('建房', () => a.code); const b = join(a.code); await until('加入', () => b.code); a.bot = new Bot(0, la, 1); b.bot = new Bot(1, lb, 2);
  a.send({ k: 'ready', on: true }); b.send({ k: 'ready', on: true }); await until('开赛', () => a.ph === 'fight', 14_000); return [a, b];
}

describe('联机', { concurrency: true }, () => {
  test('建房、加入、观战、准备、对打', async () => {
    const a = create(); await until('建房', () => a.code); assert.equal(a.team, 0); assert.match(a.code, /^[A-Z2-9]{4}$/);
    const b = join(a.code.toLowerCase()); await until('加入', () => b.code); assert.equal(b.team, 1);
    const c = join(a.code, '丙'); await until('观战', () => c.code); assert.equal(c.team, -1); assert.equal(c.token, '');
    await until('名单同步', () => a.meta?.players[1].name === '乙' && a.meta.players[1].connected && a.spectators === 1);
    c.send({ k: 'ready', on: true }); a.send({ k: 'ready', on: true }); await wait(300); assert.equal(a.ph, 'prep', '一方没准备时不能开赛');
    a.bot = new Bot(0, 'national', 1); b.bot = new Bot(1, 'national', 2); b.send({ k: 'ready', on: true }); await until('开赛', () => a.ph === 'fight', 14_000);
    await until('有命中', () => a.robots[0].hits + a.robots[1].hits >= 2, 40_000);
    assert.ok(a.events.some((e) => e.e === 'shot' && e.team === 1), '甲能看到乙开火'); assert.ok(c.snaps > 100, '观战者持续收到画面'); assert.ok(Math.abs(a.snap!.T - c.snap!.T) < 12); for (const p of [a, b, c]) p.ws.close();
  });
  test('断线每秒扣 5% 血，凭令牌重连后能继续操作', async () => {
    const [a, b] = await duel('rookie', 'rookie'); a.bot = b.bot = null; await wait(400); const token = b.token, hp0 = a.robots[1].hp; b.ws.close(); await until('显示离线', () => !a.meta!.players[1].connected); await wait(2300); assert.equal(a.ph, 'fight');
    const lost = hp0 - a.robots[1].hp; assert.ok(lost >= 10 && lost <= 40, `离线 2.3 秒扣了 ${lost}`);
    const thief = join(a.code, '丁'); await until('外人加入', () => thief.code); assert.equal(thief.team, -1, '没有令牌不能占座'); thief.ws.close();
    const b2 = join(a.code, '乙', token); await until('重连', () => b2.code); assert.equal(b2.team, 1, '凭令牌坐回原位'); await until('恢复在线', () => a.meta!.players[1].connected); const hp1 = a.robots[1].hp;
    b2.bot = new Bot(1, 'rookie', 3); await until('重连后能操作', () => { const s = b2.snap; return s && s.ack[1] > 60 && s.ack[1] <= b2.seq; }, 4000); assert.ok(a.robots[1].hp >= hp1 - 20, '重连后不再持续扣血'); a.ws.close(); b2.ws.close();
  });
  test('打完一场，双方同意才再来', async () => {
    const [a, b] = await duel('champion', 'rookie'); await until('打完', () => a.ph === 'over', 150_000); assert.ok(a.meta!.final);
    a.send({ k: 'rematch' }); await wait(200); assert.equal(a.ph, 'over', '要双方同意'); b.send({ k: 'rematch' }); await until('双方同意后直接开打，不用再点准备', () => a.ph === 'check' && b.ph === 'check', 3000); assert.equal(a.meta!.final, null); assert.deepEqual(a.meta!.score, [0, 0]); await until('第二场开赛', () => a.ph === 'fight', 14_000); assert.equal(a.robots[1].hp, 200); a.ws.close(); b.ws.close();
  });
  test('异常输入不影响服务器', async () => {
    const x = join('ZZZZ'); await until('提示房间不存在', () => x.err); assert.match(x.err, /没有找到/);
    const old = new Peer({ k: 'create', v: 0, name: 'x', load: DEFAULT_LOADOUT, cfg: DEFAULT_CONFIG }); await until('提示版本不一致', () => old.err);
    const a = create({ series: 'BO9' as never, rule: '__proto__' as never, vision: { latency: 9, noise: 'x', fov: 90, timeout: 0.5 } as never }); await until('建房', () => a.meta); assert.equal(a.meta!.cfg.series, 'BO1'); assert.equal(a.meta!.cfg.rule, '2027'); assert.deepEqual(a.meta!.cfg.vision, { latency: 0.2, noise: 0.008, fov: 90, timeout: 0.5 }, '自瞄参数由服务器校验后发给双方');
    for (const bad of ['{', '[]', 'null', '{"k":"in","i":[[1,null,"x"],[2,9e99,0,0,0,1],"s"]}', '{"k":"in","i":5}', '{"k":"load","load":{"muzzle":99}}', '{"k":"load","load":null}', '{"k":"nope"}']) a.ws.send(bad);
    await wait(150); const n = a.snaps; await wait(200); assert.ok(a.snaps > n, '仍在正常推送'); assert.ok(a.snap!.load[0].muzzle <= 25, `弹速被限制，现为 ${a.snap!.load[0].muzzle}`);
    const spam = create(); await until('建房', () => spam.code); for (let i = 0; i < 900; i++) spam.ws.send('{"k":"ping","c":1}'); await until('刷消息会被断开', () => spam.closed === 4002, 3000);
    const h = await fetch(`http://127.0.0.1:${port}/healthz`); assert.equal(((await h.json()) as { ok: boolean }).ok, true);
    const t = await fetch(`http://127.0.0.1:${port}/..%2f..%2fpackage.json`); assert.ok(!(await t.text()).includes('"dependencies"'), '不能读到目录外的文件');
    a.ws.close();
  });
});
