/** 静态文件 + WebSocket 联机服务。`node server/index.ts [--port 5180]`，Node ≥ 22.18 可直接运行 TypeScript。 */
import http from 'node:http';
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

const argPort = process.argv.indexOf('--port');
const PORT = Number(argPort > 0 ? process.argv[argPort + 1] : process.env.PORT) || 5180;
const DIST = resolve(import.meta.dirname, '../dist');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
const GZIP = new Set(['.html', '.js', '.css', '.glb', '.hdr', '.ttf', '.svg', '.json']);

const server = http.createServer((req, res) => {
  let path: string;
  try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (path === '/healthz') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, rooms: rooms.size })); return; }
  let file = normalize(join(DIST, path));
  if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) { res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end('还没有构建：先运行 npm run build'); return; }
  const ext = extname(file); const st = statSync(file); const tag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const head: Record<string, string> = { 'content-type': MIME[ext] ?? 'application/octet-stream', etag: tag, 'cache-control': path.startsWith('/bundle/') ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff' };
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, head).end(); return; }
  if (GZIP.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) { res.writeHead(200, { ...head, 'content-encoding': 'gzip' }); createReadStream(file).pipe(createGzip({ level: 5 })).pipe(res); return; }
  res.writeHead(200, { ...head, 'content-length': String(st.size) }); createReadStream(file).pipe(res);
});

/** 仅对本机打开的页面返回局域网地址，方便复制邀请链接 */
const lanUrls = () => Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i!.address}:${PORT}`);
interface Client { local: boolean; ws: WebSocket; room: Room | null; team: 0 | 1 | -1; alive: boolean; budget: number }
interface Room { code: string; match: Match; players: [Client | null, Client | null]; tokens: [string, string]; spectators: Set<Client>; last: number; acc: number; emptySince: number; again: [boolean, boolean] }
const rooms = new Map<string, Room>();
const send = (c: Client | null, m: ServerMsg) => { if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };
const all = (r: Room, m: ServerMsg) => { const s = JSON.stringify(m); for (const c of [...r.players, ...r.spectators]) if (c && c.ws.readyState === 1 && c.ws.bufferedAmount < 1 << 20) c.ws.send(s); };

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode(): string { for (;;) { const c = Array.from({ length: 4 }, () => ALPHA[randomInt(ALPHA.length)]).join(''); if (!rooms.has(c)) return c; } }
function cleanConfig(c: Partial<MatchConfig> | undefined): MatchConfig {
  return {
    rule: c?.rule && Object.hasOwn(RULESETS, c.rule) ? c.rule : DEFAULT_CONFIG.rule, series: c?.series && Object.hasOwn(SERIES_ROUNDS, c.series) ? c.series : DEFAULT_CONFIG.series,
    cards: c?.cards !== false, realPace: c?.realPace === true, aimAssist: c?.aimAssist !== false, fpvOnly: c?.fpvOnly === true,
  };
}
function seat(c: Client, r: Room, team: 0 | 1, name: string, load: object): void {
  const old = r.players[team]; if (old && old !== c) { old.room = null; old.ws.close(4001, 'replaced'); }
  r.players[team] = c; c.room = r; c.team = team; r.emptySince = 0; r.match.join(team, name, load); send(c, { k: 'joined', code: r.code, team, token: r.tokens[team], lan: c.local ? lanUrls() : undefined });
}
function drop(c: Client): void {
  const r = c.room; if (!r) return; c.room = null; r.spectators.delete(c);
  if (c.team >= 0 && r.players[c.team as 0 | 1] === c) { r.players[c.team as 0 | 1] = null; r.match.leave(c.team as 0 | 1); }
  r.match.metaDirty = true; if (!r.players[0] && !r.players[1]) r.emptySince = Date.now();
}

function handle(c: Client, m: ClientMsg): void {
  const r = c.room;
  switch (m.k) {
    case 'create': {
      if (r) return; if (m.v !== PROTOCOL) return send(c, { k: 'err', m: '客户端版本不一致，请刷新页面' }); if (rooms.size >= 200) return send(c, { k: 'err', m: '服务器房间已满' });
      const room: Room = { code: newCode(), match: new Match(cleanConfig(m.cfg), randomInt(1 << 30)), players: [null, null], tokens: [randomBytes(9).toString('base64url'), randomBytes(9).toString('base64url')], spectators: new Set(), last: performance.now(), acc: 0, emptySince: 0, again: [false, false] };
      rooms.set(room.code, room); seat(c, room, 0, m.name, m.load); return;
    }
    case 'join': {
      if (r) return; if (m.v !== PROTOCOL) return send(c, { k: 'err', m: '客户端版本不一致，请刷新页面' });
      const room = rooms.get(String(m.code).toUpperCase()); if (!room) return send(c, { k: 'err', m: '没有找到这个房间，检查房间码' });
      const back = room.tokens.indexOf(String(m.token ?? '')); // 凭令牌重连原座位
      if (back >= 0) return seat(c, room, back as 0 | 1, m.name, m.load);
      const free = room.match.phase === 'prep' ? room.players.findIndex((p, i) => !p && !(room.match.meta.players[i].name && room.match.meta.round > 1)) : -1;
      if (free >= 0) return seat(c, room, free as 0 | 1, m.name, m.load);
      room.spectators.add(c); c.room = room; c.team = -1; send(c, { k: 'joined', code: room.code, team: -1, token: '' }); room.match.metaDirty = true; return;
    }
    case 'ready': if (r && c.team >= 0) r.match.ready(c.team as 0 | 1, m.on === true); return;
    case 'load': if (r && c.team >= 0) r.match.setLoad(c.team as 0 | 1, m.load); return;
    case 'in': if (r && c.team >= 0 && Array.isArray(m.i)) r.match.input(c.team as 0 | 1, m.i.slice(0, 40).filter(Array.isArray).map(decodeInput)); return;
    case 'rematch': if (r && c.team >= 0 && r.match.phase === 'over') { r.again[c.team as 0 | 1] = true; all(r, { k: 'rematch', by: c.team as 0 | 1 }); if (r.again[0] && r.again[1]) { r.again = [false, false]; r.match.rematch(); } } return;
    case 'ping': send(c, { k: 'pong', c: m.c }); return;
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
const clients = new Set<Client>();
wss.on('connection', (ws, req) => {
  ws.on('error', () => ws.terminate());
  (ws as unknown as { _socket?: { setNoDelay(b: boolean): void } })._socket?.setNoDelay(true);
  const local = /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress ?? ''); const c: Client = { local, ws, room: null, team: -1, alive: true, budget: 600 }; clients.add(c);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', (raw) => { if (--c.budget < 0) return ws.close(4002, 'rate'); let m: unknown; try { m = JSON.parse(String(raw)); } catch { return; } if (m && typeof m === 'object' && 'k' in m) { try { handle(c, m as ClientMsg); } catch (e) { console.error('消息处理失败', e); } } });
  ws.on('close', () => { clients.delete(c); drop(c); });
});
setInterval(() => { for (const c of clients) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 5000).unref();
setInterval(() => { for (const c of clients) c.budget = Math.min(600, c.budget + 300); }, 1000).unref();

/** 60Hz 主循环，每次补足 120Hz 物理步，随后广播快照 */
function loop(): void {
  const now = performance.now();
  for (const r of rooms.values()) {
    if (r.emptySince && Date.now() - r.emptySince > 60_000) { rooms.delete(r.code); for (const s of r.spectators) { s.room = null; send(s, { k: 'err', m: '房间已解散' }); } continue; }
    r.acc = Math.min(r.acc + (now - r.last) / 1000, 0.25); r.last = now; let n = 0;
    while (r.acc >= TICK) { r.match.step(); r.acc -= TICK; n++; }
    if (!n) continue;
    if (r.match.metaDirty) { r.match.metaDirty = false; all(r, { k: 'meta', m: r.match.meta, spectators: r.spectators.size }); }
    all(r, { k: 's', s: r.match.snapshot() });
  }
}
setInterval(loop, 1000 / 60);

server.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `端口 ${PORT} 已被占用，换一个：node server/index.ts --port 5190` : e); process.exit(1); });
server.listen(PORT, () => {
  const lan = lanUrls();
  console.log(`\n  RMUL 步兵对抗赛 1V1\n  本机    http://localhost:${PORT}${lan.map((u) => `\n  局域网  ${u}`).join('')}\n\n  把局域网地址发给同一网络下的对手，再把房间码告诉对方即可。\n`);
});
