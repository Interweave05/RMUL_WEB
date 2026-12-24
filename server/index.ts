/** 静态文件 + WebSocket 联机服务。`node server/index.ts [--port 5180]`，Node ≥ 22.18 可直接运行 TypeScript。 */
import http, { type IncomingMessage } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { createGzip } from 'node:zlib';
import { WebSocketServer, type WebSocket } from 'ws';
import { Match, DEFAULT_CONFIG, type MatchConfig } from '../shared/match.ts';
import { RULESETS, SERIES_ROUNDS } from '../shared/rules.ts';
import { decodeInput, PROTOCOL, SAY_MAX, sayable, type ClientMsg, type ServerMsg, type Stats } from '../shared/protocol.ts';
import { TICK } from '../shared/spec.ts';
import type { Loadout } from '../shared/robot.ts';
import { cleanVision } from '../shared/vision.ts';
import { cleanKey, idOf, MASK, openRanks, type Rated, type Side } from './ranks.ts';
import { clientIp, CONFIG, ipKey, isLocal, Limiter, originOk, viaProxy } from './guard.ts';

const argPort = process.argv.indexOf('--port');
const PORT = Number(argPort > 0 ? process.argv[argPort + 1] : process.env.PORT) || 5180;
const DIST = resolve(import.meta.dirname, '../dist');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };
const GZIP = new Set(['.html', '.js', '.css', '.glb', '.hdr', '.ttf', '.svg', '.json', '.txt']);
let draining = false; const ranks = openRanks();
/** 昵称有没有被管理员判过违规、这个人有没有被警告。数据库出错时放行，不影响打比赛 */
const banned = (name: string): boolean => { try { return ranks?.banned(name) ?? false; } catch (e) { console.error('昵称检查失败', e); return false; } };
const isDev = (id: string): boolean => { try { return !!id && (ranks?.isDev(id) ?? false); } catch { return false; } };
const warned = (id: string): boolean => { try { return !!id && (ranks?.warns(id) ?? 0) > 0; } catch { return false; } };

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }).end(); return; }
  let path: string;
  try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (path === '/healthz') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ ok: true, rooms: rooms.size, draining })); return; }
  if (path === '/stats') { seen(new URL(req.url ?? '/', 'http://x').searchParams.get('id') ?? '', ipKey(clientIp(req))); res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(stats())); return; }
  if (path === '/leaderboard') {
    const key = cleanKey(req.headers['x-player']); let b: string; try { if (!ranks) throw new Error('off'); b = JSON.stringify({ ...ranks.of(new URL(req.url ?? '/', 'http://x').searchParams.get('aim') !== '0').board(key), warn: ranks.warning(idOf(key)), id: idOf(key) || undefined }); } catch (e) { if (ranks) console.error('排行榜读取失败', e); res.writeHead(503, { 'cache-control': 'no-store' }).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'x-player' }).end(b); return;
  }
  let file = normalize(join(DIST, path));
  if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) { if (extname(path)) { res.writeHead(404).end(); return; } file = join(DIST, 'index.html'); }
  if (!existsSync(file)) { res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end('还没有构建：先运行 npm run build'); return; }
  // 有预压缩文件（npm run build:public 生成）就直接发，否则现压 gzip
  const ext = extname(file), accept = String(req.headers['accept-encoding'] ?? ''); let enc = '', src = file;
  if (GZIP.has(ext)) { if (/\bbr\b/.test(accept) && existsSync(`${file}.br`)) { enc = 'br'; src = `${file}.br`; } else if (/\bgzip\b/.test(accept)) { enc = 'gzip'; if (existsSync(`${file}.gz`)) src = `${file}.gz`; } }
  const st = statSync(file), tag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}${enc && `-${enc}`}"`;
  const head: Record<string, string> = { 'content-type': MIME[ext] ?? 'application/octet-stream', etag: tag, vary: 'accept-encoding', 'cache-control': path.startsWith('/bundle/') ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN', 'referrer-policy': 'same-origin' };
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, head).end(); return; }
  const live = enc === 'gzip' && src === file; if (enc) head['content-encoding'] = enc; if (!live) head['content-length'] = String(statSync(src).size);
  res.writeHead(200, head); if (req.method === 'HEAD') { res.end(); return; }
  const rs = createReadStream(src); rs.on('error', () => res.destroy()); res.on('close', () => rs.destroy()); if (live) rs.pipe(createGzip({ level: 5 })).pipe(res); else rs.pipe(res);
});

/** 仅对本机打开的页面返回局域网地址，方便复制邀请链接 */
const lanUrls = () => Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i!.address}:${PORT}`);
interface Client { name: string; local: boolean; ip: string; since: number; ws: WebSocket; room: Room | null; team: 0 | 1 | -1; alive: boolean; budget: number; /** 排行榜编号，没带身份码时为空 */ id: string; /** 最近几条快捷短语的时间 */ said: number[] }
interface Room { code: string; match: Match; players: [Client | null, Client | null]; tokens: [string, string]; spectators: Set<Client>; last: number; acc: number; emptySince: number; again: [boolean, boolean]; ip: string; idleSince: number; quick: number; /** 匹配房间计分用：开打时两边是谁、有没有用自写程序、这局记过没有。中途断线也按这里记 */ rank: { id: [string, string]; ip: [string, string]; prog: [boolean, boolean]; done: boolean } }
const rooms = new Map<string, Room>();
/** 每个来源：建房 10 次后每 6 秒恢复一次；猜错房间码同样限速 */
const creates = new Limiter(10, 1 / 6), misses = new Limiter(10, 1 / 6);
/** 在线人数：打开着的页面每 15 秒报一次随机编号，45 秒没动静就算离开。不记录其他信息 */
const presence = new Map<string, { t: number; ip: string }>();
function seen(id: string, ip: string): void { if (!/^[a-z0-9]{12}$/.test(id)) return; if (!presence.has(id)) { let n = 0; for (const p of presence.values()) if (p.ip === ip) n++; if (n >= CONFIG.connPerIp || presence.size >= 5000) return; } presence.set(id, { t: Date.now(), ip }); }
function stats(): Stats { let playing = 0; for (const r of rooms.values()) if (r.match.phase !== 'prep' && r.match.phase !== 'over') for (const p of r.players) if (p) playing++; return { online: Math.max(presence.size, clients.size), playing, waiting: queue.length }; }
/** 在线匹配队列，先到先配。用自瞄和不用自瞄的分开配 */
interface Waiting { c: Client; load: Loadout; aim: boolean }
const queue: Waiting[] = [];
const send = (c: Client | null, m: ServerMsg) => { if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };
const all = (r: Room, m: ServerMsg) => { const s = JSON.stringify(m); for (const c of [...r.players, ...r.spectators]) if (c && c.ws.readyState === 1 && c.ws.bufferedAmount < 1 << 20) c.ws.send(s); };

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode(): string { for (;;) { const c = Array.from({ length: 4 }, () => ALPHA[randomInt(ALPHA.length)]).join(''); if (!rooms.has(c)) return c; } }
function cleanConfig(c: Partial<MatchConfig> | undefined): MatchConfig {
  return {
    rule: c?.rule && Object.hasOwn(RULESETS, c.rule) ? c.rule : DEFAULT_CONFIG.rule, series: c?.series && Object.hasOwn(SERIES_ROUNDS, c.series) ? c.series : DEFAULT_CONFIG.series,
    cards: c?.cards !== false, realPace: c?.realPace === true, aimAssist: c?.aimAssist !== false, fpvOnly: c?.fpvOnly === true, vision: cleanVision(c?.vision),
  };
}
function seat(c: Client, r: Room, team: 0 | 1, name: string, load: object): void {
  const old = r.players[team]; if (old && old !== c) { old.room = null; old.ws.close(4001, 'replaced'); }
  r.players[team] = c; if (r.match.phase === 'prep') { r.rank.id[team] = c.id; r.rank.ip[team] = c.ip; } c.room = r; c.team = team; r.emptySince = 0; r.match.join(team, name, load); r.match.meta.players[team].dev = isDev(c.id) || undefined; send(c, { k: 'joined', code: r.code, team, token: r.tokens[team], lan: c.local ? lanUrls() : undefined, quick: r.quick > 0 || undefined });
}
function openRoom(cfg: MatchConfig, ip: string, quick = 0): Room {
  const token = () => randomBytes(9).toString('base64url'); const r: Room = { code: newCode(), match: new Match(cfg, randomInt(1 << 30)), players: [null, null], tokens: [token(), token()], spectators: new Set(), last: performance.now(), acc: 0, emptySince: 0, again: [false, false], ip, idleSince: Date.now(), quick, rank: { id: ['', ''], ip: ['', ''], prog: [false, false], done: false } }; rooms.set(r.code, r); return r;
}
function drop(c: Client): void {
  const q = queue.findIndex((w) => w.c === c); if (q >= 0) { queue.splice(q, 1); tellQueue(); }
  const r = c.room; if (!r) return; c.room = null; c.since = Date.now(); r.spectators.delete(c);
  if (c.team >= 0 && r.players[c.team as 0 | 1] === c) { r.players[c.team as 0 | 1] = null; r.match.leave(c.team as 0 | 1); }
  r.again = [false, false]; r.match.metaDirty = true; if (!r.players[0] && !r.players[1]) r.emptySince = Date.now();
}

/** 解散房间并告诉里面的人原因 */
function dissolve(r: Room, why: string): void { rooms.delete(r.code); for (const c of [...r.players, ...r.spectators]) if (c) { c.room = null; c.since = Date.now(); send(c, { k: 'err', m: why }); } }

const tell = (w: Waiting, full: boolean, again?: string): void => { const n = queue.filter((x) => x.aim === w.aim).length; send(w.c, { k: 'queued', n, other: queue.length - n, full, again }); };
const tellQueue = (): void => { const full = rooms.size >= CONFIG.maxRooms; for (const w of queue) tell(w, full); };
/** 等得最久、又有同类对手的那一对 */
function nextPair(): [Waiting, Waiting] | null { for (let i = 0; i < queue.length; i++) { const m = queue.find((x, j) => j > i && x.aim === queue[i].aim); if (m) return [queue[i], m]; } return null; }
/** 两两配对。除了能不能用自瞄，规则都是默认配置，红蓝随机 */
function pair(): void {
  let made = false;
  for (let two; rooms.size < CONFIG.maxRooms && (two = nextPair()); ) { for (const w of two) queue.splice(queue.indexOf(w), 1); if (randomInt(2)) two.reverse(); const r = openRoom({ ...DEFAULT_CONFIG, aimAssist: two[0].aim }, '', Date.now()); two.forEach((w, i) => seat(w.c, r, i as 0 | 1, w.c.name, w.load)); made = true; }
  if (made) tellQueue();
}
/** 匹配到的房间散了：留下的人回到队首继续找。超时没准备的（多半没在看页面）请出队列，免得一直耽误别人 */
const QUICK_READY = 20_000;
function requeue(r: Room, why: string, timeout = false): void {
  if (draining) return dissolve(r, '服务器正在更新，过几分钟再来匹配');
  rooms.delete(r.code); for (const s of r.spectators) { s.room = null; s.since = Date.now(); send(s, { k: 'err', m: '房间已解散' }); }
  for (const i of [0, 1] as const) {
    const c = r.players[i]; if (!c) continue; c.room = null; c.team = -1; c.since = Date.now();
    if (timeout && !r.match.meta.players[i].ready) { send(c, { k: 'err', m: '没有及时准备，已退出匹配' }); continue; }
    const w = { c, load: r.match.slots[i].load, aim: r.match.cfg.aimAssist }; queue.unshift(w); tell(w, false, why);
  }
  pair();
}

function handle(c: Client, m: ClientMsg): void {
  const r = c.room;
  if (m.k === 'create' || m.k === 'join' || m.k === 'queue') { if (r || queue.some((w) => w.c === c)) return; if (m.v !== PROTOCOL) return send(c, { k: 'err', m: '客户端版本不一致，请刷新页面' }); c.id = idOf(cleanKey(m.key)); }
  switch (m.k) {
    case 'queue': {
      if (draining) return send(c, { k: 'err', m: '服务器正在更新，过几分钟再来匹配' }); let n = 0; for (const x of clients) if (x.ip === c.ip && x !== c && (x.room?.quick || queue.some((w) => w.c === x))) n++;
      if (n >= CONFIG.roomsPerIp * 2) return send(c, { k: 'err', m: '你的网络里匹配的人太多了，过一会儿再试' }); c.name = String(m.name ?? '').slice(0, 40);
      if (banned(c.name)) return send(c, { k: 'err', m: warned(c.id) ? '你的昵称违规，已警告并清空你的排行榜成绩。换一个文明的昵称再来匹配' : '这个昵称违规，换一个文明的昵称再来匹配' }); queue.push({ c, load: m.load, aim: m.aim !== false }); pair(); tellQueue(); return;
    }
    case 'create': {
      if (draining) return send(c, { k: 'err', m: '服务器正在更新，过几分钟再开房间' });
      if (rooms.size >= CONFIG.maxRooms) return send(c, { k: 'err', m: '服务器房间已满，过一会儿再试' }); let own = 0; for (const x of rooms.values()) if (x.ip === c.ip) own++;
      if (own >= CONFIG.roomsPerIp) return send(c, { k: 'err', m: '你的网络开的房间太多了，先用完已有的' }); if (!creates.take(c.ip)) return send(c, { k: 'err', m: '建房太频繁，过一会儿再试' });
      const room = openRoom(cleanConfig(m.cfg), c.ip); seat(c, room, 0, m.name, m.load); return;
    }
    case 'join': {
      const room = rooms.get(String(m.code).toUpperCase()), back = room ? room.tokens.indexOf(String(m.token ?? '')) : -1;
      if (room && back >= 0) return seat(c, room, back as 0 | 1, m.name, m.load); // 凭令牌重连原座位，不受限速影响
      if (!misses.ok(c.ip)) return send(c, { k: 'err', m: '尝试次数太多，过一会儿再试' }); if (!room) { misses.take(c.ip); return send(c, { k: 'err', m: '没有找到这个房间，检查房间码' }); }
      const free = room.match.phase === 'prep' ? room.players.findIndex((p, i) => !p && !(room.match.meta.players[i].name && room.match.meta.round > 1)) : -1;
      if (free >= 0) return seat(c, room, free as 0 | 1, m.name, m.load);
      if (room.spectators.size >= CONFIG.spectators) return send(c, { k: 'err', m: '观战人数已满' });
      room.spectators.add(c); c.room = room; c.team = -1; send(c, { k: 'joined', code: room.code, team: -1, token: '' }); room.match.metaDirty = true; return;
    }
    case 'ready': if (r && c.team >= 0) r.match.ready(c.team as 0 | 1, m.on === true); return;
    case 'load': if (r && c.team >= 0) r.match.setLoad(c.team as 0 | 1, m.load); return;
    case 'in': if (r && c.team >= 0 && Array.isArray(m.i)) { const l = m.i.slice(0, 40).filter(Array.isArray).map(decodeInput); r.match.input(c.team as 0 | 1, l); if (r.match.phase === 'fight' && l.some((u) => u.prog)) r.rank.prog[c.team as 0 | 1] = true; } return;
    case 'rematch': {
      if (!r || c.team < 0 || r.match.phase !== 'over') return; const me = c.team as 0 | 1, other = (1 - me) as 0 | 1;
      if (!r.players[other]) { r.again = [false, false]; r.tokens[other] = randomBytes(9).toString('base64url'); r.match.rematch(); r.match.vacate(other); return; } // 对方走了：房间回到等人状态，原来的座位作废
      r.again[me] = true; all(r, { k: 'rematch', by: me }); if (r.again[other]) { r.again = [false, false]; r.rank.prog = [false, false]; r.rank.done = false; r.match.rematch(); r.match.ready(0); r.match.ready(1); } return; // 双方同意就直接开打
    }
    case 'say': {
      if (!r || c.team < 0 || !sayable(r.match.phase).includes(m.i)) return; const now = Date.now(); c.said = c.said.filter((x) => now - x < 5000); if (c.said.length >= SAY_MAX) return;
      c.said.push(now); all(r, { k: 'say', by: c.team as 0 | 1, i: m.i }); return;
    }
    case 'ping': send(c, { k: 'pong', c: m.c }); return;
  }
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const clients = new Set<Client>(); let proxyTold = false;
server.on('upgrade', (req, socket, head) => {
  const deny = (status: string) => { socket.on('error', () => {}); socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
  if (!proxyTold && CONFIG.trustProxy === 0 && viaProxy(req)) { proxyTold = true; console.warn('检测到反向代理，但没有设置 TRUST_PROXY=1：所有玩家会被当成同一个来源限流。'); }
  if ((req.url ?? '').split('?')[0] !== '/ws') return deny('404 Not Found'); if (!originOk(req)) return deny('403 Forbidden');
  const ip = ipKey(clientIp(req)); let n = 0; for (const c of clients) if (c.ip === ip) n++; if (n >= CONFIG.connPerIp) return deny('429 Too Many Requests');
  wss.handleUpgrade(req, socket, head, (ws) => accept(ws, req, ip));
});
function accept(ws: WebSocket, req: IncomingMessage, ip: string): void {
  ws.on('error', () => ws.terminate());
  (ws as unknown as { _socket?: { setNoDelay(b: boolean): void } })._socket?.setNoDelay(true);
  const c: Client = { name: '', local: isLocal(req), ip, since: Date.now(), ws, room: null, team: -1, alive: true, budget: 600, id: '', said: [] }; clients.add(c);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', (raw) => { if (--c.budget < 0) return ws.close(4002, 'rate'); let m: unknown; try { m = JSON.parse(String(raw)); } catch { return; } if (m && typeof m === 'object' && 'k' in m) { try { handle(c, m as ClientMsg); } catch (e) { console.error('消息处理失败', e); } } });
  ws.on('close', () => { clients.delete(c); drop(c); });
}
setInterval(() => { for (const c of clients) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 5000).unref();
/** 连上却一直不进房间的断开；闲置房间解散；清理限流记录 */
setInterval(() => {
  const now = Date.now(); for (const c of clients) if (!c.room && now - c.since > 20_000 && !queue.some((w) => w.c === c)) c.ws.close(4003, 'idle');
  for (const [k, p] of presence) if (now - p.t > 45_000) presence.delete(k);
  for (const r of rooms.values()) if (r.quick && r.match.phase === 'prep') { if (!r.players[0] || !r.players[1]) requeue(r, '对方离开了，继续找对手'); else if (now - r.quick > QUICK_READY) requeue(r, '对方没有准备，继续找对手', true); }
  pair();
  for (const r of rooms.values()) { const p = r.match.phase; if (p !== 'prep' && p !== 'over') r.idleSince = now; else if (now - r.idleSince > CONFIG.idleMinutes * 60_000) dissolve(r, '房间闲置太久，已解散'); }
  creates.sweep(now); misses.sweep(now);
}, 2000).unref();
setInterval(() => { for (const c of clients) c.budget = Math.min(600, c.budget + 300); }, 1000).unref();

/**
 * 匹配对局分出胜负后记一次等级分，两边都掉线的不计。
 * 同校、同一个手机基站的人常常共用一个出口 IP，所以同网络照常计分；只有同网络又有一方一枪没开时不计，防止开小号站着送分。
 */
function score(r: Room): void {
  const k = r.rank, f = r.match.meta.final; if (!r.quick || !f || k.done || !ranks) return; k.done = true; if (!r.players[0] && !r.players[1]) return; let res: Rated;
  const idle = [0, 1].some((i) => r.match.meta.results.every((q) => q.shots[i] === 0));
  if (idle && k.ip[0] === k.ip[1]) res = { why: '两边在同一个网络，而且有一方一枪没开，这局不计分' };
  else try { res = ranks.of(r.match.cfg.aimAssist).record([0, 1].map((i) => ({ id: k.id[i], name: banned(r.match.meta.players[i].name) ? MASK : r.match.meta.players[i].name, prog: k.prog[i] })) as [Side, Side], f.winner); } catch (e) { console.error('计分失败', e); res = { why: '服务器记录出错，这局没有计分' }; }
  for (const c of r.players) send(c, { k: 'rated', ...res });
}
/** 60Hz 主循环，每次补足 120Hz 物理步，随后广播快照 */
function tick(r: Room, now: number): void {
  r.acc = Math.min(r.acc + (now - r.last) / 1000, 0.25); r.last = now; let n = 0;
  while (r.acc >= TICK) { r.match.step(); r.acc -= TICK; n++; }
  if (!n) return; score(r);
  if (r.match.metaDirty) { r.match.metaDirty = false; all(r, { k: 'meta', m: r.match.meta, spectators: r.spectators.size }); }
  all(r, { k: 's', s: r.match.snapshot() });
}
function loop(): void {
  const now = performance.now();
  for (const r of rooms.values()) {
    if (r.emptySince && Date.now() - r.emptySince > 60_000) { dissolve(r, '房间已解散'); continue; }
    try { tick(r, now); } catch (e) { console.error(`房间 ${r.code} 出错，已解散`, e); dissolve(r, '这个房间出了故障，请重新开一个'); } // 一间出错不连累其他房间
  }
}
setInterval(loop, 1000 / 60);

server.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `端口 ${PORT} 已被占用，换一个：node server/index.ts --port 5190` : e); process.exit(1); });
/** 平滑重启：收到 SIGTERM 后不再接新房间，等正在打的比赛结束（最多 DRAIN_SECONDS）再退出 */
process.on('SIGTERM', () => {
  if (draining || CONFIG.drainSeconds === 0) process.exit(0); draining = true; for (const w of queue.splice(0)) send(w.c, { k: 'err', m: '服务器正在更新，过几分钟再来匹配' }); const end = Date.now() + CONFIG.drainSeconds * 1000; console.log(`准备退出，还有 ${rooms.size} 个房间`);
  setInterval(() => { for (const r of rooms.values()) if (r.match.phase === 'over' || (r.match.phase === 'prep' && r.match.meta.round === 1)) dissolve(r, '服务器正在更新，过几分钟再来'); if (!rooms.size || Date.now() > end) setTimeout(() => process.exit(0), 300); }, 250);
});
server.listen(PORT, CONFIG.host, () => {
  if (CONFIG.trustProxy > 0) { console.log(`联机服务已启动，端口 ${PORT}，信任 ${CONFIG.trustProxy} 层代理，最多 ${CONFIG.maxRooms} 个房间`); return; }
  const lan = lanUrls();
  console.log(`\n  RMUL 步兵对抗赛 1V1\n  本机    http://localhost:${PORT}${lan.map((u) => `\n  局域网  ${u}`).join('')}\n\n  把局域网地址发给同一网络下的对手，再把房间码告诉对方即可。\n`);
});
