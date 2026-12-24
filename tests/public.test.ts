/** 公网部署：来源识别、限流、跨站、闲置回收、平滑重启 */
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { brotliDecompressSync } from 'node:zlib';
import { WebSocket } from 'ws';
import { DEFAULT_CONFIG } from '../shared/match.ts';
import { DEFAULT_LOADOUT } from '../shared/robot.ts';
import { PROTOCOL, type ServerMsg } from '../shared/protocol.ts';
import { clientIp, ipKey, Limiter } from '../server/guard.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); const kids: ChildProcess[] = []; after(() => kids.forEach((k) => k.kill('SIGKILL')));
async function until(what: string, f: () => unknown, ms = 15_000): Promise<void> { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) assert.fail(`等待超时：${what}`); await wait(15); } }
async function boot(env: Record<string, string> = {}): Promise<{ port: number; kid: ChildProcess; exited: () => number | null }> {
  const port = await new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
  const kid = spawn(process.execPath, ['server/index.ts', '--port', String(port)], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, DATA_DIR: ':memory:', ...env } }); kids.push(kid); let at: number | null = null; kid.on('exit', () => { at = Date.now(); });
  await new Promise<void>((r) => kid.stdout!.once('data', () => r())); return { port, kid, exited: () => at };
}
interface Conn { ws: WebSocket; joined: Extract<ServerMsg, { k: 'joined' }> | null; err: string; status: number; closed: number; ph: string }
/** 连接并发送第一条消息，等到有结果为止 */
async function dial(port: number, first: object | null, headers: Record<string, string> = {}): Promise<Conn> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers }), c: Conn = { ws, joined: null, err: '', status: 0, closed: 0, ph: '' };
  ws.on('open', () => { c.status = 101; if (first) ws.send(JSON.stringify(first)); }); ws.on('unexpected-response', (_q, r) => { c.status = r.statusCode ?? -1; ws.terminate(); }); ws.on('error', () => {}); ws.on('close', (n) => { c.closed = n; });
  ws.on('message', (d) => { const m = JSON.parse(String(d)) as ServerMsg; if (m.k === 'joined') c.joined = m; else if (m.k === 'err') c.err = m.m; else if (m.k === 's') c.ph = m.s.ph; });
  await until('服务器回应', () => (first ? c.joined || c.err : c.status) || (c.status && c.status !== 101)); return c;
}
const create = { k: 'create', v: PROTOCOL, name: '甲', load: DEFAULT_LOADOUT, cfg: DEFAULT_CONFIG }, join = (code: string, token?: string) => ({ k: 'join', v: PROTOCOL, code, name: '乙', load: DEFAULT_LOADOUT, token });
const from = (ip: string, more = {}) => ({ host: 'play.example.com', 'x-forwarded-for': ip, ...more });

test('真实 IP 从右边取，左边伪造的不算；IPv6 按 /64 归并', () => {
  const req = (xff: string | undefined, peer = '10.0.0.2') => ({ headers: { 'x-forwarded-for': xff }, socket: { remoteAddress: peer } }) as unknown as http.IncomingMessage;
  assert.equal(clientIp(req('1.1.1.1, 203.0.113.9'), 1), '203.0.113.9'); assert.equal(clientIp(req('1.1.1.1, 203.0.113.9'), 0), '10.0.0.2'); assert.equal(clientIp(req(undefined), 1), '10.0.0.2'); assert.equal(clientIp(req(undefined, '::ffff:127.0.0.1'), 0), '127.0.0.1');
  assert.equal(ipKey('2001:db8:1:2:aaaa::1'), ipKey('2001:db8:1:2:bbbb:cccc:dddd:eeee')); assert.notEqual(ipKey('2001:db8:1:2::1'), ipKey('2001:db8:1:3::1')); assert.equal(ipKey('203.0.113.9'), '203.0.113.9');
});
test('令牌桶：用完要等，恢复后清理记录', () => {
  const l = new Limiter(2, 1); assert.ok(l.take('a', 0) && l.take('a', 0)); assert.ok(!l.take('a', 0)); assert.ok(l.take('b', 0)); assert.ok(l.take('a', 1000)); assert.ok(!l.take('a', 1000)); l.sweep(9000); assert.equal(l.size, 0);
});

describe('公网', { concurrency: true }, () => {
  test('只有本机直接打开才返回局域网地址', async () => {
    const { port } = await boot(); const a = await dial(port, create); assert.ok(Array.isArray(a.joined!.lan));
    assert.equal((await dial(port, create, { 'x-forwarded-for': '203.0.113.9' })).joined!.lan, undefined, '经过代理'); assert.equal((await dial(port, create, { host: 'play.example.com' })).joined!.lan, undefined, '用域名访问');
    const p = await boot({ TRUST_PROXY: '1' }); assert.equal((await dial(p.port, create)).joined!.lan, undefined, '公网模式');
  });
  test('一个来源占不满服务器，伪造 X-Forwarded-For 也不行', async () => {
    const { port } = await boot({ TRUST_PROXY: '1', MAX_ROOMS: '5', MAX_ROOMS_PER_IP: '3' }); const bad = '198.51.100.7';
    for (let i = 0; i < 3; i++) assert.ok((await dial(port, create, from(`9.9.9.${i}, ${bad}`))).joined); assert.match((await dial(port, create, from(`8.8.8.8, ${bad}`))).err, /开的房间太多/);
    assert.ok((await dial(port, create, from('203.0.113.1'))).joined, '别人照常建房'); assert.ok((await dial(port, create, from('203.0.113.2'))).joined); assert.match((await dial(port, create, from('203.0.113.3'))).err, /房间已满/);
  });
  test('反复建房会被限速', async () => {
    const { port } = await boot({ TRUST_PROXY: '1', MAX_ROOMS_PER_IP: '99' }); let ok = 0, err = ''; for (let i = 0; i < 12 && !err; i++) { const c = await dial(port, create, from('198.51.100.8')); if (c.joined) ok++; else err = c.err; } assert.ok(ok >= 10 && ok <= 11, `建成 ${ok} 间`); assert.match(err, /太频繁/);
  });
  test('猜房间码会被限速，但凭令牌重连不受影响', async () => {
    const { port } = await boot({ TRUST_PROXY: '1' }); const ip = '198.51.100.9'; const a = await dial(port, create, from(ip)); const { code, token } = a.joined!;
    for (let i = 0; i < 10; i++) assert.match((await dial(port, join('ZZZ' + (i % 8 + 2)), from(ip))).err, /没有找到/); assert.match((await dial(port, join(code), from(ip))).err, /尝试次数太多/, '猜对了也不放行');
    assert.equal((await dial(port, join(code, token), from(ip))).joined!.team, 0); assert.equal((await dial(port, join(code), from('203.0.113.5'))).joined!.team, 1, '其他人正常加入');
  });
  test('拒绝别的网站借用、限制单个来源的连接数和观战人数', async () => {
    const { port } = await boot({ TRUST_PROXY: '1', MAX_CONN_PER_IP: '4', MAX_SPECTATORS: '1', ALLOWED_ORIGINS: 'https://ok.example' });
    const st = async (o: string, ip = '203.0.113.20') => { const c = await dial(port, null, from(ip, { origin: o })); c.ws.terminate(); return c.status; };
    assert.equal(await st('https://evil.example'), 403); assert.equal(await st('null'), 403); assert.equal(await st('https://play.example.com'), 101); assert.equal(await st('https://ok.example'), 101);
    const a = await dial(port, create, from('203.0.113.30')); for (let i = 31; i < 33; i++) assert.ok((await dial(port, join(a.joined!.code), from(`203.0.113.${i}`))).joined); assert.match((await dial(port, join(a.joined!.code), from('203.0.113.33'))).err, /观战人数已满/);
    const L = await Promise.all([1, 2, 3, 4].map(() => dial(port, null, from('203.0.113.40')))); assert.ok(L.every((c) => c.status === 101)); assert.equal((await dial(port, null, from('203.0.113.40'))).status, 429);
  });
  test('闲置房间自动解散', async () => { const { port } = await boot({ IDLE_MINUTES: '0.02' }); const a = await dial(port, create); await until('解散', () => a.err, 8000); assert.match(a.err, /闲置/); });
  test('平滑重启：不接新房间，正在打的继续，到时限退出', async () => {
    const { port, kid, exited } = await boot({ DRAIN_SECONDS: '4' }); const idle = await dial(port, create), a = await dial(port, create), b = await dial(port, join(a.joined!.code)); for (const c of [a, b]) c.ws.send('{"k":"ready","on":true}'); await until('开赛', () => a.ph === 'fight', 14_000);
    const t = Date.now(); kid.kill('SIGTERM'); await until('空房间解散', () => idle.err, 2000); assert.match(idle.err, /正在更新/); assert.match((await dial(port, create)).err, /正在更新/); await wait(1500); assert.equal(a.closed, 0, '比赛没有中断'); assert.equal(a.ph, 'fight');
    await until('退出', exited, 6000); assert.ok(exited()! - t >= 3500, '等到了时限');
  });
  test('空闲时收到 SIGTERM 立即退出', async () => { const { kid, exited } = await boot({ DRAIN_SECONDS: '60' }); await wait(200); kid.kill('SIGTERM'); await until('退出', exited, 2000); });
  test('静态文件：缺失返回 404，只读方法，预压缩内容正确', { skip: !existsSync('dist/index.html') }, async () => {
    const { port } = await boot(); const get = (path: string, o: http.RequestOptions = {}) => new Promise<{ s: number; h: http.IncomingHttpHeaders; b: Buffer }>((r) => { http.request({ port, path, ...o }, (q) => { const l: Buffer[] = []; q.on('data', (d) => l.push(d)); q.on('end', () => r({ s: q.statusCode!, h: q.headers, b: Buffer.concat(l) })); }).end(); });
    assert.equal((await get('/wp-login.php')).s, 404); assert.equal((await get('/', { method: 'POST' })).s, 405); assert.equal((await get('/?room=ABCD')).s, 200); assert.equal((await get('/..%2f..%2fpackage.json')).s, 403); const hd = await get('/', { method: 'HEAD' }); assert.equal(hd.s, 200); assert.equal(hd.b.length, 0);
    const raw = readFileSync('dist/assets/robot_lo.glb'); if (existsSync('dist/assets/robot_lo.glb.br')) { const q = await get('/assets/robot_lo.glb', { headers: { 'accept-encoding': 'gzip, br' } }); assert.equal(q.h['content-encoding'], 'br'); assert.ok(brotliDecompressSync(q.b).equals(raw)); assert.equal((await get('/assets/robot_lo.glb', { headers: { 'accept-encoding': 'br', 'if-none-match': q.h.etag! } })).s, 304); }
    assert.ok((await get('/assets/robot_lo.glb')).b.equals(raw), '不支持压缩的客户端拿到原文件');
    const lic = await get('/licenses.txt'); assert.equal(lic.h['content-type'], 'text/plain; charset=utf-8', '许可证要能直接在浏览器里看，不是下载'); assert.ok(lic.b.toString().includes('Copyright (c) 2021, Qiayuan Liao'));
  });
});
