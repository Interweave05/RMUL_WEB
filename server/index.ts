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
import { decodeInput, PROTOCOL, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';
import { TICK } from '../shared/spec.ts';
import { cleanVision } from '../shared/vision.ts';
import { clientIp, CONFIG, ipKey, isLocal, Limiter, originOk, viaProxy } from './guard.ts';

const argPort = process.argv.indexOf('--port');
const PORT = Number(argPort > 0 ? process.argv[argPort + 1] : process.env.PORT) || 5180;
const DIST = resolve(import.meta.dirname, '../dist');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
const GZIP = new Set(['.html', '.js', '.css', '.glb', '.hdr', '.ttf', '.svg', '.json']);
let draining = false;

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }).end(); return; }
  let path: string;
  try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (path === '/healthz') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ ok: true, rooms: rooms.size, draining })); return; }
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
interface Client { local: boolean; ip: string; since: number; ws: WebSocket; room: Room | null; team: 0 | 1 | -1; alive: boolean; budget: number }
interface Room { code: string; match: Match; players: [Client | null, Client | null]; tokens: [string, string]; spectators: Set<Client>; last: number; acc: number; emptySince: number; again: [boolean, boolean]; ip: string; idleSince: number }
const rooms = new Map<string, Room>();
/** 每个来源：建房 10 次后每 6 秒恢复一次；猜错房间码同样限速 */
const creates = new Limiter(10, 1 / 6), misses = new Limiter(10, 1 / 6);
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
  r.players[team] = c; c.room = r; c.team = team; r.emptySince = 0; r.match.join(team, name, load); send(c, { k: 'joined', code: r.code, team, token: r.tokens[team], lan: c.local ? lanUrls() : undefined });
}
function drop(c: Client): void {
  const r = c.room; if (!r) return; c.room = null; c.since = Date.now(); r.spectators.delete(c);
  if (c.team >= 0 && r.players[c.team as 0 | 1] === c) { r.players[c.team as 0 | 1] = null; r.match.leave(c.team as 0 | 1); }
  r.match.metaDirty = true; if (!r.players[0] && !r.players[1]) r.emptySince = Date.now();
}

/** 解散房间并告诉里面的人原因 */
function dissolve(r: Room, why: string): void { rooms.delete(r.code); for (const c of [...r.players, ...r.spectators]) if (c) { c.room = null; c.since = Date.now(); send(c, { k: 'err', m: why }); } }

function handle(c: Client, m: ClientMsg): void {
  const r = c.room;
  switch (m.k) {
    case 'create': {
      if (r) return; if (m.v !== PROTOCOL) return send(c, { k: 'err', m: '客户端版本不一致，请刷新页面' }); if (draining) return send(c, { k: 'err', m: '服务器正在更新，过几分钟再开房间' });
      if (rooms.size >= CONFIG.maxRooms) return send(c, { k: 'err', m: '服务器房间已满，过一会儿再试' }); let own = 0; for (const x of rooms.values()) if (x.ip === c.ip) own++;
      if (own >= CONFIG.roomsPerIp) return send(c, { k: 'err', m: '你的网络开的房间太多了，先用完已有的' }); if (!creates.take(c.ip)) return send(c, { k: 'err', m: '建房太频繁，过一会儿再试' });
      const room: Room = { code: newCode(), match: new Match(cleanConfig(m.cfg), randomInt(1 << 30)), players: [null, null], tokens: [randomBytes(9).toString('base64url'), randomBytes(9).toString('base64url')], spectators: new Set(), last: performance.now(), acc: 0, emptySince: 0, again: [false, false], ip: c.ip, idleSince: Date.now() };
      rooms.set(room.code, room); seat(c, room, 0, m.name, m.load); return;
    }
    case 'join': {
      if (r) return; if (m.v !== PROTOCOL) return send(c, { k: 'err', m: '客户端版本不一致，请刷新页面' });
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
    case 'in': if (r && c.team >= 0 && Array.isArray(m.i)) r.match.input(c.team as 0 | 1, m.i.slice(0, 40).filter(Array.isArray).map(decodeInput)); return;
    case 'rematch': if (r && c.team >= 0 && r.match.phase === 'over') { r.again[c.team as 0 | 1] = true; all(r, { k: 'rematch', by: c.team as 0 | 1 }); if (r.again[0] && r.again[1]) { r.again = [false, false]; r.match.rematch(); } } return;
    case 'ping': send(c, { k: 'pong', c: m.c }); return;
  }
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const clients = new Set<Client>(); let warned = false;
server.on('upgrade', (req, socket, head) => {
  const deny = (status: string) => { socket.on('error', () => {}); socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
  if (!warned && CONFIG.trustProxy === 0 && viaProxy(req)) { warned = true; console.warn('检测到反向代理，但没有设置 TRUST_PROXY=1：所有玩家会被当成同一个来源限流。'); }
  if ((req.url ?? '').split('?')[0] !== '/ws') return deny('404 Not Found'); if (!originOk(req)) return deny('403 Forbidden');
  const ip = ipKey(clientIp(req)); let n = 0; for (const c of clients) if (c.ip === ip) n++; if (n >= CONFIG.connPerIp) return deny('429 Too Many Requests');
  wss.handleUpgrade(req, socket, head, (ws) => accept(ws, req, ip));
});
function accept(ws: WebSocket, req: IncomingMessage, ip: string): void {
  ws.on('error', () => ws.terminate());
  (ws as unknown as { _socket?: { setNoDelay(b: boolean): void } })._socket?.setNoDelay(true);
  const c: Client = { local: isLocal(req), ip, since: Date.now(), ws, room: null, team: -1, alive: true, budget: 600 }; clients.add(c);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', (raw) => { if (--c.budget < 0) return ws.close(4002, 'rate'); let m: unknown; try { m = JSON.parse(String(raw)); } catch { return; } if (m && typeof m === 'object' && 'k' in m) { try { handle(c, m as ClientMsg); } catch (e) { console.error('消息处理失败', e); } } });
  ws.on('close', () => { clients.delete(c); drop(c); });
}
setInterval(() => { for (const c of clients) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 5000).unref();
/** 连上却一直不进房间的断开；闲置房间解散；清理限流记录 */
setInterval(() => {
  const now = Date.now(); for (const c of clients) if (!c.room && now - c.since > 20_000) c.ws.close(4003, 'idle');
  for (const r of rooms.values()) { const p = r.match.phase; if (p !== 'prep' && p !== 'over') r.idleSince = now; else if (now - r.idleSince > CONFIG.idleMinutes * 60_000) dissolve(r, '房间闲置太久，已解散'); }
  creates.sweep(now); misses.sweep(now);
}, 2000).unref();
setInterval(() => { for (const c of clients) c.budget = Math.min(600, c.budget + 300); }, 1000).unref();

/** 60Hz 主循环，每次补足 120Hz 物理步，随后广播快照 */
function tick(r: Room, now: number): void {
  r.acc = Math.min(r.acc + (now - r.last) / 1000, 0.25); r.last = now; let n = 0;
  while (r.acc >= TICK) { r.match.step(); r.acc -= TICK; n++; }
  if (!n) return;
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
  if (draining || CONFIG.drainSeconds === 0) process.exit(0); draining = true; const end = Date.now() + CONFIG.drainSeconds * 1000; console.log(`准备退出，还有 ${rooms.size} 个房间`);
  setInterval(() => { for (const r of rooms.values()) if (r.match.phase === 'over' || (r.match.phase === 'prep' && r.match.meta.round === 1)) dissolve(r, '服务器正在更新，过几分钟再来'); if (!rooms.size || Date.now() > end) setTimeout(() => process.exit(0), 300); }, 250);
});
server.listen(PORT, CONFIG.host, () => {
  if (CONFIG.trustProxy > 0) { console.log(`联机服务已启动，端口 ${PORT}，信任 ${CONFIG.trustProxy} 层代理，最多 ${CONFIG.maxRooms} 个房间`); return; }
  const lan = lanUrls();
  console.log(`\n  RMUL 步兵对抗赛 1V1\n  本机    http://localhost:${PORT}${lan.map((u) => `\n  局域网  ${u}`).join('')}\n\n  把局域网地址发给同一网络下的对手，再把房间码告诉对方即可。\n`);
});
