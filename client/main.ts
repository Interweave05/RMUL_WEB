import '@fontsource/zcool-qingke-huangyou/400.css';
import '@fontsource/league-gothic/400.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import './style.css';
import * as THREE from 'three';
import { Stage } from './render/stage.ts';
import { Audio } from './audio.ts';
import { Controls } from './input.ts';
import { Director, findKill, Replay, type View } from './director.ts';
import { LocalSession, posePair, RemoteSession, type Frame, type Session, type Team } from './session.ts';
import { Hud } from './ui/hud.ts';
import { Menu, resultCard } from './ui/menu.ts';
import { button, el } from './ui/dom.ts';
import { loadSettings } from './ui/settings.ts';
import { clearLine } from '../shared/field.ts';
import { NO_INPUT, type Pose, type Robot } from '../shared/robot.ts';
import type { Meta, Phase } from '../shared/match.ts';
import type { GameEvent } from '../shared/world.ts';
import { ARMOR_Z, EYE, PIVOT_Z } from '../shared/spec.ts';
import type { V3 } from '../shared/math.ts';

const ui = document.getElementById('ui')!, canvas = document.getElementById('view') as HTMLCanvasElement; canvas.tabIndex = -1;
const S = loadSettings(); const TEAM = ['红方', '蓝方'];
const loadBar = el('i'); const loading = el('div', 'load', el('h1', '', '步兵对抗赛'), el('div', '', loadBar), el('p', '', '正在布置场地')); ui.append(loading);

const audio = new Audio(), director = new Director(), hud = new Hud(), controls = new Controls(canvas); let stage: Stage;
let session: Session | null = null, demo = true, view: View = 'cine', specView = 0, modal: HTMLElement | null = null, frame: Frame | null = null, prevPose: [Pose, Pose] | null = null, phase: Phase | null = null, phaseSeed = -1, replay: Replay | null = null, replayAt = 0, excite = 0, clock = 0, lastSec = -1, marks = new Set<number>(), blindTold = 0, showFps = false;
const query = new URLSearchParams(location.search);

const click = button('点这里开始操作', 'click', () => controls.lock()); click.hidden = true;
const specbar = el('div', 'specbar', '观战中，按 V 切换机位'); specbar.hidden = true;
const fps = el('div', 'fps'); fps.hidden = true;
const keys = el('div', 'keys'); for (const [k, t] of [['W A S D', '平移'], ['鼠标', '云台'], ['左键', '发射'], ['右键', '按住自瞄'], ['F / 空格', '小陀螺'], ['Shift', '超级电容加速'], ['V', '第一 / 第三视角'], ['Esc', '暂停']]) keys.append(el('kbd', '', k), el('span', '', t));

const menu = new Menu(S, {
  startBot: () => { audio.start(); begin(new LocalSession(S.cfg, { name: S.name || '你', load: S.load, team: S.side }, [S.level, S.level]), false); session!.ready(true); enterMatch(); },
  create: () => { audio.start(); online({ cfg: S.cfg }); }, join: (code) => { audio.start(); online({ code }); },
  apply: applySettings, leaveRoom: () => { history.replaceState(null, '', location.pathname); toMenu(); menu.show('net'); }, ready: (on) => session?.ready(on), loadChanged: () => { if (!demo) session?.setLoad(S.load); },
});

function applySettings(): void { director.fov = S.fov; controls.sens = S.sens; controls.gate = S.gate; audio.setVolume(S.volume); audio.voice = S.voice; if (stage) { stage.dynamic = S.dynamic; if (stage.quality !== S.quality) stage.setQuality(S.quality); } }
function begin(s: Session, isDemo: boolean): void {
  session?.close(); session = s; demo = isDemo; frame = null; prevPose = null; phase = null; phaseSeed = -1; replay = null; replayAt = 0; closeModal(); controls.reset(); stage.fx.clear(); stage.robots.forEach((r) => r.reset()); hud.reset(); s.onMeta = onMeta; s.onNote = (t) => hud.feed(t, 'bad'); if (s.meta) onMeta(s.meta);
}
function startDemo(): void { const d = new LocalSession({ ...S.cfg, series: 'BO1', cards: false }, null, ['national', 'national']); d.skipToFight(3); begin(d, true); view = 'cine'; hud.root.hidden = true; }
function toMenu(): void { controls.enabled = false; controls.release(); menu.room = null; startDemo(); menu.root.hidden = false; keys.hidden = false; click.hidden = true; specbar.hidden = true; }
function enterMatch(): void { menu.root.hidden = true; keys.hidden = true; hud.root.hidden = false; view = session!.team < 0 ? 'cine' : session!.meta?.cfg.fpvOnly ? 'fpv' : S.view; specbar.hidden = session!.team >= 0; canvas.focus({ preventScroll: true }); if (session!.team >= 0) controls.lock(); }
function online(opt: { cfg: typeof S.cfg } | { code: string }): void {
  const r = new RemoteSession(S.name || '操作手', S.load, opt); begin(r, false); view = 'cine'; hud.root.hidden = true; menu.setRoom(r); r.onRoom = () => { menu.refreshRoom(); if (modal?.classList.contains('modal') && phase === 'over') showResult(); };
  r.onJoined = () => { history.replaceState(null, '', `${location.pathname}?room=${r.code}`); menu.refreshRoom(); if (r.team < 0) { hud.feed('座位已满，进入观战'); } };
  r.onError = (m) => { if (r !== session) return; toMenu(); menu.show('net'); menu.fail(m); };
}
function onMeta(m: Meta): void { if (session && session.team >= 0) updatePrepNote(m, session.team as 0 | 1); controls.assist = m.cfg.aimAssist; controls.auto.configure(m.cfg.vision); menu.refreshRoom(); if (m.final && phase === 'over') showResult(); }

// ---------------------------------------------------------------- 弹窗
function openModal(e: HTMLElement): void { closeModal(); modal = el('div', 'modal', e); ui.append(modal); (e.querySelector('button') as HTMLElement | null)?.focus(); }
function closeModal(): void { modal?.remove(); modal = null; }
function pause(): void {
  if (!session || demo || modal) return; if (!session.remote) session.paused = true; const sh = el('div', 'sheet', el('h2', '', session.remote ? '菜单' : '已暂停')); const go = button(session.team >= 0 ? '继续' : '返回', 'go', () => { closeModal(); session!.paused = false; if (session!.team >= 0) controls.lock(); }); sh.append(go, ...menu.settings(), button(session.remote && phase === 'fight' ? '退出比赛，按异常离线处理' : '退出到主菜单', 'link', () => { history.replaceState(null, '', location.pathname); toMenu(); })); openModal(sh);
}
function showResult(): void {
  const m = session?.meta; if (!m?.final || demo) return; controls.release(); const r = session instanceof RemoteSession ? session : null; const mine = r && r.team >= 0 ? r.again[r.team as 0 | 1] : false; const other = r && r.team >= 0 ? r.again[(1 - r.team) as 0 | 1] : false;
  openModal(resultCard(m, session!.team, { again: () => { session!.rematch(); if (!session!.remote) { closeModal(); session!.ready(true); controls.lock(); } }, quit: () => { history.replaceState(null, '', location.pathname); toMenu(); } }, mine ? '等对方同意再来一场' : ''));
  if (other && !mine) hud.feed('对方想再来一场');
}
/** 局间整备 */
function showPrep(): void {
  if (!session?.meta || demo || session.team < 0 || session.meta.round === 1) return; controls.release(); const m = session.meta, me = session.team as 0 | 1; const sh = el('div', 'sheet', el('h2', '', `第 ${m.round} 局`), el('p', 'sub', `大比分 ${m.score[0]} : ${m.score[1]}。可以调整弹速和闭环再上场。`), ...menu.loadout()); const b = button('准备', 'go', () => { session!.ready(true); b.textContent = '等待对方准备'; b.className = 'sec'; controls.lock(); }); prepNote = el('p', 'note bad'); prepNote.setAttribute('role', 'status'); sh.append(b, prepNote, button(session.remote ? '退出比赛' : '退出到主菜单', 'link', () => { history.replaceState(null, '', location.pathname); toMenu(); })); updatePrepNote(m, me); openModal(sh);
}
let prepNote: HTMLElement | null = null;
function updatePrepNote(m: Meta, me: 0 | 1): void { if (!prepNote) return; const o = m.players[1 - me]; prepNote.textContent = o.connected ? '' : `${o.name}掉线了，回来后才能开始下一局`; prepNote.hidden = o.connected; }

controls.onLock = (on) => { if (on) { click.hidden = true; if (modal && phase !== 'over' && phase !== 'prep') { closeModal(); if (session) session.paused = false; } } else if (session && !demo && session.team >= 0 && !modal && phase === 'fight' && !query.has('debug')) pause(); };
controls.onKey = (c) => {
  if (c === 'F3') { showFps = !showFps; fps.hidden = !showFps; } if (demo || !session) return;
  if (c === 'KeyV') { if (session.team < 0) { specView = (specView + 1) % 3; view = specView ? 'fpv' : 'cine'; } else if (!session.meta?.cfg.fpvOnly) { S.view = S.view === 'fpv' ? 'tps' : 'fpv'; view = S.view; } }
  if (c === 'Escape' && !controls.locked && hud.root.hidden === false) { if (modal && phase !== 'over' && phase !== 'prep') { closeModal(); session.paused = false; } else if (!modal) pause(); }
  if ((c === 'Enter' || c === 'Space') && replay) replay.done = true;
};
canvas.addEventListener('click', () => { if (!demo && session && session.team >= 0 && !modal && !hud.root.hidden) controls.lock(); });

// ---------------------------------------------------------------- 事件 → 画面与声音
const RED = new THREE.Color(1, 0.35, 0.2), BLUE = new THREE.Color(0.35, 0.6, 1), WARM = new THREE.Color(1, 0.8, 0.55);
function visual(ev: GameEvent, late: number, muted = false): void {
  switch (ev.e) {
    case 'shot': if (stage.fx.spawn(ev.id, ev.team, ev.p, ev.v, late)) { stage.robots[ev.team].fired(); if (!muted) audio.shot(ev.p, ev.team === (session?.team ?? -1) && view === 'fpv' && !replay); } break;
    case 'hit': stage.fx.confirmHit(ev.id, ev.p, ev.n); if (ev.ok) { stage.robots[ev.team].hitArmor(ev.armor); stage.fx.sparks(ev.p, ev.n, 14, 3.4, 0.35); stage.fx.flash(ev.p, 0.17, ev.team ? BLUE : RED, 1.1); if (!muted) audio.armor(ev.p, ev.team === session?.team && !replay); } else { stage.fx.sparks(ev.p, ev.n, 5, 2.4, 0.8); if (!muted) audio.tick(ev.p, 14); } break;
    case 'bump': stage.fx.sparks(ev.p, [0, 0, 1], Math.min(14, Math.round(ev.s * 6)), 1.8, 1); audio.bump(ev.p, ev.s); break;
    case 'dead': { const r = frame?.robots[ev.team]; if (r) { const p: V3 = [r.x, r.y, 0.25]; stage.fx.flash(p, 0.7, WARM, 3); stage.fx.sparks(p, [0, 0, 1], 40, 3.2, 1); audio.down(p); } break; }
    default:
  }
}
function announce(ev: GameEvent): void {
  if (demo || !session) return; const me = session.team; const who = (t: number) => (t === me ? '你' : me < 0 ? TEAM[t] : '对方');
  switch (ev.e) {
    case 'shot': if (ev.team === me) hud.lastSpeed = ev.s; break;
    case 'hit': if (!ev.ok) break; excite = Math.min(1, excite + 0.18); if (ev.team === me) { const r = frame!.robots[me]; director.shake(0.8); hud.hurt(Math.atan2(ev.p[1] - r.y, ev.p[0] - r.x)); hitFx = 1; } else if (me >= 0) { hud.mark(); audio.confirm(); } break;
    case 'hp': if (ev.team === me) { if (ev.why === 'heal') hud.number(`+${ev.d}`, 'heal'); else hud.number(String(ev.d), 'loss'); if (ev.why === 'ram') hud.feed('装甲受撞击，扣 2 血', 'bad'); } else if (me >= 0 && ev.why === 'bullet') hud.number(String(-ev.d), ''); break;
    case 'lock': if (ev.team === me) { audio.warn(); if (ev.why === 'power') audio.say('底盘断电'); else if (ev.why === 'heat') audio.say('热量超限'); else if (ev.why === 'speed') audio.say('弹速超限'); } else hud.feed(`${who(ev.team)}${ev.why === 'power' ? '底盘断电 5 秒' : ev.why === 'speed' ? '弹速超限，发射机构锁定' : '热量超限，发射机构锁定'}`, me < 0 ? 'info' : 'good'); break;
    case 'card': { const t = ev.kind === 'warn' ? '主动冲撞，口头警告' : ev.kind === 'yellow' ? '冲撞犯规，黄牌' : '累计 3 张黄牌，红牌罚下'; hud.feed(`${who(ev.team)}${t}`, ev.team === me ? 'bad' : 'info'); audio.say(`${TEAM[ev.team]}${t}`); break; }
    default:
  }
}
let hitFx = 0;
function onPhase(p: Phase, f: Frame): void {
  phase = p; lastSec = -1; const m = session!.meta!; marks = new Set();
  // 开赛、中途加入观战、刷新页面后重连，都从这里进入比赛画面
  if (!demo && hud.root.hidden && (p !== 'prep' || m.round > 1)) enterMatch();
  if (p === 'prep') { stage.fx.clear(); stage.robots.forEach((r) => r.reset()); hud.reset(); controls.reset(); replay = null; if (!demo) showPrep(); }
  if (demo) { if (p === 'over') startDemo(); return; }
  if (p === 'check') { closeModal(); controls.reset(); if (session!.team >= 0 && !controls.locked) { controls.lock(); } audio.say('裁判系统自检'); hud.banner('裁判系统自检', `${m.players[0].name} 对 ${m.players[1].name}`, 2600); }
  if (p === 'count') { audio.say(''); }
  if (p === 'fight') { audio.beep(true); audio.say('比赛开始'); hud.banner('开始', '', 900); if (session!.team >= 0 && !controls.locked) click.hidden = false; }
  if (p === 'settle') { const r = m.results[m.results.length - 1]; const show = () => { const wn = r.winner === -1 ? '' : TEAM[r.winner]; hud.banner(wn ? `${wn}胜` : '平局', r.reason, 0, r.winner === 0 ? 'w0' : r.winner === 1 ? 'w1' : ''); audio.say(wn ? `${wn}获胜` : '本局平局'); }; audio.beep(true); excite = 1; click.hidden = true; if (r.clause === 1) { replayAt = clock + 0.85; pendingShow = show; } else show(); }
  if (p === 'over') { hud.hideBanner(); showResult(); }
  void f;
}
let pendingShow: (() => void) | null = null;

function hudFrame(f: Frame, dt: number): void {
  const s = session!, m = s.meta!; const rules = s.rules; hud.board(m, f.robots, f.ph, f.left, rules); const i: Team = s.team !== -1 ? s.team : specView ? ((specView - 1) as 0 | 1) : -1; const me = i === -1 ? null : f.robots[i]; const fighting = f.ph === 'fight' || f.ph === 'count';
  hud.showOwn(!!me && fighting && !replay); if (f.ph === 'count') { const n = Math.ceil(f.left); if (n !== lastSec && n > 0) { lastSec = n; hud.banner(String(n), '', 900, 'num'); audio.beep(); } }
  if (f.ph === 'fight') { const n = Math.ceil(f.left); for (const [k, t] of [[60, '还剩一分钟'], [30, '还剩三十秒'], [10, '还剩十秒']] as [number, string][]) if (n === k && !marks.has(k)) { marks.add(k); hud.feed(t); audio.say(t); } if (n <= 5 && n !== lastSec && n > 0) { lastSec = n; audio.beep(); } }
  if (!me || i === -1) { hud.map(f.robots, -1, true); hud.veil('', ''); hud.card(''); return; }
  const en = f.robots[i === 0 ? 1 : 0]; const eye: V3 = [me.x, me.y, PIVOT_Z + EYE[2]]; const facing = Math.cos(Math.atan2(en.y - me.y, en.x - me.x) - me.gy) > 0.5; hud.map(f.robots, i, facing && clearLine(eye, [en.x, en.y, 0.45]));
  const load = S.load; const cross = director.impact(stage, me, en, s.team >= 0 ? load.muzzle : 23.8); const a = controls.lastAim; let lock = null; if (a && s.team >= 0) { const v = new THREE.Vector3(a.point[0], a.point[1], ARMOR_Z).project(stage.camera); lock = { x: v.x, y: v.y, s: Math.min(2.4, 1.9 / Math.max(0.6, Math.hypot(a.point[0] - me.x, a.point[1] - me.y))), fire: a.fire }; }
  const vs = controls.auto.vision.state, aim = s.team < 0 || !controls.assist || !controls.aimHeld || me.hp <= 0 || en.hp <= 0 || vs === 'tracking' ? '' : vs === 'detecting' ? '识别中' : '没看到装甲板';
  hud.own(me, f.t, rules, { cross, lock, aim, spin: s.team >= 0 ? controls.spin : Math.abs(me.w) > 5, boost: controls.keys.has('ShiftLeft') && me.cap > 20, dt, w: innerWidth, h: innerHeight, heatGuard: load.heatGuard });
  const over = me.heatLock > 0 && me.hp > 0 && f.ph === 'fight' && s.team >= 0; hud.veil(over ? (rules.overheatView === 'cut' ? '图传画面断开' : '热量超限') : '', over ? (me.heatLock === 2 ? '本局不再解锁' : `热量 ${Math.ceil(me.heat)}，约 ${(me.heat / rules.cooling).toFixed(1)} 秒后恢复`) : '', rules.overheatView);
  const blind = s.team >= 0 && me.blind > f.t && f.ph === 'fight'; hud.card(blind ? `黄牌\n操作界面遮挡 ${(me.blind - f.t).toFixed(0)} 秒` : ''); if (blind && blindTold !== me.yellow) { blindTold = me.yellow; }
}

// ---------------------------------------------------------------- 主循环
let last = performance.now();
function step(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now; clock += dt; const s = session; if (!s || !stage) return;
  controls.enabled = !demo && s.team >= 0 && (phase === 'fight') && !modal; const alive = (r: Robot) => r.hp > 0;
  const f = s.update(dt, (me, enemy, t) => (demo ? NO_INPUT : controls.sample(me, enemy, frame ? alive(frame.robots[1 - s.team]) : true, t, S.load.muzzle, s.rules))); if (!f) { stage.render(dt); return; } frame = f;
  if (f.ph !== phase || (s.meta && s.meta.round !== phaseSeed && f.ph === 'prep')) { phaseSeed = s.meta?.round ?? 0; onPhase(f.ph, f); } if (s !== session) return;
  const evs = s.takeEvents(); for (const ev of evs) { if (!replay) visual(ev, 0, demo && !audio.ctx); announce(ev); }
  if (replayAt && clock >= replayAt) { replayAt = 0; replay = findKill(s.timeline); if (replay) { stage.fx.forget(); stage.robots.forEach((r) => r.reset()); for (const q of s.timeline.log) if (q.ev.e === 'shot' && q.T > replay.T0 - 14 && q.T <= replay.T0) stage.fx.spawn(q.ev.id, q.ev.team, q.ev.p, q.ev.v); } else { pendingShow?.(); pendingShow = null; } }
  let show = f, vdt = s.paused ? 0 : dt;
  if (replay) { replay.advance(dt); show = s.timeline.sample(replay.T); vdt = dt * replay.speed; for (const q of s.timeline.log) if (q.T > replay.lastT && q.T <= replay.T) visual(q.ev, 0); if (replay.done) { replay = null; pendingShow?.(); pendingShow = null; } }
  const maxHp = s.rules.hp, wake = demo || show.ph !== 'check' ? 1 : Math.min(1, Math.max(0, (5 - show.left) / 1.4));
  show.robots.forEach((r, i) => stage.robots[i].update(r, maxHp, vdt, clock, wake)); const poses = posePair(show.robots); stage.fx.update(vdt, show.robots, prevPose ?? poses, clock); prevPose = poses;
  // 镜头
  const v: View = replay ? 'cine' : show.ph === 'check' && !demo && s.team >= 0 ? 'intro' : show.ph === 'prep' || show.ph === 'over' ? 'cine' : show.ph === 'settle' && show.robots[Math.max(0, s.team)].hp <= 0 ? 'cine' : view; const fi = (s.team >= 0 ? s.team : Math.max(0, specView - 1)) as 0 | 1;
  if (replay) director.replay(stage, replay, show); else if (v === 'intro') director.intro(stage, show, fi, 1 - show.left / (s.meta?.cfg.realPace ? 15 : 5)); else if (v === 'fpv') director.fpv(stage, fi, show.robots[fi], dt); else if (v === 'tps') director.tps(stage, show.robots[fi], dt); else director.cine(stage, show, dt, clock);
  excite *= Math.exp(-dt * 0.5); stage.arena.update(clock, excite); hitFx *= Math.exp(-dt * 8);
  const me = s.team !== -1 ? show.robots[s.team] : null, over = !demo && !replay && show.ph === 'fight' && me !== null && me.heatLock > 0 && me.hp > 0, L = stage.post.link; L.set('uTime', clock % 100); L.set('uFpv', v === 'fpv' && !replay && S.link ? 1 : 0); L.set('uHit', hitFx); L.set('uCut', over && s.rules.overheatView === 'cut' ? 1 : 0); L.set('uDim', over && s.rules.overheatView === 'dim' ? 1 : 0); L.set('uGray', me && !replay && me.hp <= 0 && (v === 'fpv' || v === 'tps') ? 0.9 : 0);
  const mt = s.meta; if (mt) stage.arena.board.draw({ names: [mt.players[0].name || '等待对手', mt.players[1].name || '等待对手'], hp: [Math.max(0, Math.round(f.robots[0].hp)), Math.max(0, Math.round(f.robots[1].hp))], max: maxHp, clock: f.ph === 'fight' ? `${Math.floor(Math.ceil(f.left) / 60)}:${String(Math.ceil(f.left) % 60).padStart(2, '0')}` : f.ph === 'count' ? String(Math.ceil(f.left)) : f.ph === 'check' ? '自检中' : f.ph === 'prep' ? '准备中' : '本局结束', title: `${mt.cfg.rule} 赛季 步兵对抗赛`, score: mt.score, sub: mt.cfg.series === 'BO1' ? '单局决胜' : `第 ${mt.round} 局  ${mt.cfg.series}`, urgent: f.ph === 'fight' && f.left < 15 });
  if (audio.ctx) { const c = stage.camera, d = new THREE.Vector3(); c.getWorldDirection(d); audio.listener(c.position, d); show.robots.forEach((r, i) => audio.robot(i, r.x, r.y, Math.hypot(r.vx, r.vy) * (vdt / Math.max(dt, 1e-4)), r.w, show.ph === 'fight' ? 1 : show.ph === 'count' ? 1 - show.left / 5 : 0, r.hp > 0)); audio.crowd(demo ? 0 : excite); }
  if (!demo) hudFrame(f, dt); stage.render(dt); if (showFps) { const q = stage.stats; fps.textContent = `${(1000 / q.ms).toFixed(0)} fps  ${q.ms.toFixed(1)} ms  ×${q.scale.toFixed(2)}  ${q.calls} calls  ${(q.tris / 1e6).toFixed(2)}M tris${s.remote ? `  ping ${s.ping.toFixed(0)} ms` : ''}`; }
}
function loop(now: number): void { try { step(now); } catch (e) { console.error(e); } requestAnimationFrame(loop); }

async function boot(): Promise<void> {
  const probe = document.createElement('canvas').getContext('webgl2'); if (!probe) throw new Error('这个浏览器没有开启 WebGL2，换用新版 Chrome、Edge 或 Safari 试试');
  await Promise.all([document.fonts.load("40px 'League Gothic'", '0123'), document.fonts.load("40px 'ZCOOL QingKe HuangYou'", '步兵对抗赛红蓝方自检中准备')]).catch(() => {});
  stage = new Stage(canvas); stage.quality = S.quality; await stage.load((p) => { loadBar.style.width = `${p * 100}%`; }); applySettings();
  stage.fx.hooks = { impact: (p, n, sp, kind) => { if (kind !== 'robot') { if (sp > 6) stage.fx.sparks(p, n, sp > 14 ? 5 : 2, sp * 0.12, 0.9); audio.tick(p, sp); } } };
  hud.root.hidden = true; ui.append(hud.root, menu.root, keys, click, specbar, fps); startDemo(); loading.classList.add('out'); setTimeout(() => loading.remove(), 600); last = performance.now(); requestAnimationFrame(loop);
  const room = query.get('room'); if (room) { menu.show('net'); const i = menu.root.querySelector<HTMLInputElement>('.code'); if (i) i.value = room.toUpperCase().slice(0, 4); if (/^[A-Z0-9]{4}$/i.test(room)) { online({ code: room.toUpperCase() }); } }
  document.fonts.ready.then(() => stage.arena.board.refresh()).catch(() => {});
}
if (query.has('debug')) Object.assign(window, { rm: { get stage() { return stage; }, get session() { return session; }, get frame() { return frame; }, controls, director, hud, menu, step, get phase() { return phase; }, get replay() { return replay; }, audio } });
boot().catch((e: unknown) => { console.error(e); loading.classList.add('err'); loading.querySelector('p')!.textContent = `启动失败：${e instanceof Error ? e.message : String(e)}`; });
