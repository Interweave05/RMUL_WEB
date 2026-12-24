import '@fontsource/zcool-qingke-huangyou/400.css';
import '@fontsource/league-gothic/400.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import './style.css';
import * as THREE from 'three';
import { t, tr } from './i18n.ts';
import { Stage } from './render/stage.ts';
import { Audio } from './audio.ts';
import { Controls } from './input.ts';
import { Director, findKill, Replay, type View } from './director.ts';
import { LocalSession, posePair, RemoteSession, TrainSession, type Frame, type Session, type Team } from './session.ts';
import { Hud } from './ui/hud.ts';
import { Menu, resultCard } from './ui/menu.ts';
import { button, el } from './ui/dom.ts';
import { TrainHud } from './ui/trainhud.ts';
import { ChatBox } from './ui/chat.ts';
import { cameBefore, loadSettings, saveSettings, SENS_MAX, SENS_MIN } from './ui/settings.ts';
import { watchStats } from './presence.ts';
import { ratedLine } from './ranks.ts';
import { openNews } from './changelog.ts';
import { openingInfo, Program } from './program.ts';
import { scriptCode } from './ui/progpanel.ts';
import { clearLine } from '../shared/field.ts';
import { NO_INPUT, type Pose, type Robot } from '../shared/robot.ts';
import type { Meta, Phase } from '../shared/match.ts';
import { RULESETS } from '../shared/rules.ts';
import { sayable, SAYS } from '../shared/protocol.ts';
import { DRILLS, type Drill } from '../shared/training.ts';
import type { GameEvent } from '../shared/world.ts';
import { ARMOR_Z, ELEV_MIN, EYE, PIVOT_Z } from '../shared/spec.ts';
import { HIT_SPEED } from '../shared/autoaim.ts';
import type { V3 } from '../shared/math.ts';

const ui = document.getElementById('ui')!, canvas = document.getElementById('view') as HTMLCanvasElement; canvas.tabIndex = -1;
const news = openNews(cameBefore()); const S = loadSettings(); const TEAM = [t('红方'), t('蓝方')];
const loadBar = el('i'); const loading = el('div', 'load', el('h1', '', t('步兵对抗赛')), el('div', '', loadBar), el('p', '', t('正在布置场地'))); ui.append(loading);

const audio = new Audio(), director = new Director(), hud = new Hud(), controls = new Controls(canvas, new Program(scriptCode)); let stage: Stage;
const board = new TrainHud(); hud.root.append(board.root); let boardAt = 0;
let session: Session | null = null, demo = true, view: View = 'cine', specView = 0, modal: HTMLElement | null = null, frame: Frame | null = null, prevPose: [Pose, Pose] | null = null, phase: Phase | null = null, phaseSeed = -1, replay: Replay | null = null, replayAt = 0, excite = 0, clock = 0, lastSec = -1, marks = new Set<number>(), blindTold = 0, showFps = false;
/** 正在排队的连接。排队时照常可以看菜单、打人机，找到对手才切过去 */
let seeking: RemoteSession | null = null, unlocked = 0; const TITLE = document.title;
const query = new URLSearchParams(location.search), setUrl = (code = '') => history.replaceState(null, '', location.pathname + (code && `?room=${code}`));

const click = button(t('点这里开始操作'), 'click', () => controls.lock()); click.hidden = true;
const specbar = el('div', 'specbar', t('观战中，按 V 切换机位')); specbar.hidden = true;
const fps = el('div', 'fps'); fps.hidden = true; const chip = el('div', 'seek'); chip.hidden = true;
const keys = el('div', 'keys'); for (const [k, what] of [['W A S D', t('移动')], [t('鼠标'), t('云台')], [t('左键'), t('发射')], [t('右键'), t('按住自瞄')], [t('F / 空格'), t('小陀螺')], ['Shift', t('超级电容加速')], ['V', t('第一 / 第三视角')], ['Esc', t('暂停')]]) keys.append(el('kbd', '', k), el('span', '', what));

const chat = new ChatBox((i) => { if (session instanceof RemoteSession) session.say(i); }), QUIET: readonly number[] = [];
const program = controls.program; program.info = () => openingInfo(Math.max(0, session?.team ?? 0), S.prog.auto, S.load.muzzle, session && !demo && session.meta ? session.meta.cfg.vision : S.cfg.vision, session?.rules ?? RULESETS['2027']);
const menu = new Menu(S, {
  program, news, chat: chat.root,
  startBot: () => { audio.start(); if (session?.remote) { setUrl(); menu.room = seeking; } begin(new LocalSession(S.cfg, { name: S.name || t('你'), load: S.load, team: S.side }, [S.level, S.level]), false); session!.ready(true); enterMatch(); },
  startTrain: () => {
    audio.start(); if (session?.remote) { setUrl(); menu.room = seeking; } const train = new TrainSession(S.cfg, S.train, { name: S.name || t('你'), load: S.load }, () => controls.aiming);
    train.core.onSpawn = () => { controls.newTarget(); stage.robots[1].reset(); }; begin(train, false); enterMatch();
  },
  trainChanged: () => { if (!(session instanceof TrainSession)) return; if (session.core.cfg !== S.train) session.core.configure(S.train); session.setVision(S.cfg.vision); },
  queue: () => { audio.start(); online({ queue: true, aim: S.quickAim }); }, rawInput: () => controls.raw,
  create: () => { audio.start(); online({ cfg: S.cfg }); }, join: (code) => { audio.start(); online({ code }); },
  apply: applySettings, leaveRoom: () => { if (seeking && menu.room === seeking) { stopSeeking(); menu.setRoom(null); return; } setUrl(); toMenu(); menu.show('net'); }, ready: (on) => session?.ready(on), loadChanged: () => { if (!demo) session?.setLoad(S.load); },
});

function applySettings(): void { director.fov = S.fov; controls.sens = S.csSens; controls.gate = S.gate; program.cfg = S.prog; audio.setVolume(S.volume); audio.voice = S.voice; if (stage) { stage.dynamic = S.dynamic; if (stage.quality !== S.quality) stage.setQuality(S.quality); } }
function begin(s: Session, isDemo: boolean): void {
  session?.close(); session = s; demo = isDemo; frame = null; prevPose = null; phase = null; phaseSeed = -1; replay = null; replayAt = 0; chat.clear(); closeModal(); controls.reset(); if (isDemo) program.stop(); else program.start(); stage.fx.clear(); stage.robots.forEach((r) => r.reset()); hud.reset(); s.onMeta = onMeta; s.onNote = (note) => hud.feed(note, 'bad'); if (s.meta) onMeta(s.meta);
}
function startDemo(): void { const d = new LocalSession({ ...S.cfg, series: 'BO1', cards: false }, null, ['national', 'national']); d.skipToFight(3); begin(d, true); view = 'cine'; hud.root.hidden = true; }
function toMenu(): void { controls.enabled = false; controls.release(); menu.room = seeking; startDemo(); showMenu(); menu.refresh(); }
function showMenu(): void { menu.root.hidden = false; keys.hidden = false; hud.root.hidden = true; specbar.hidden = true; }
function quit(): void { setUrl(); toMenu(); }
function enterMatch(): void { menu.root.hidden = true; keys.hidden = true; hud.root.hidden = false; view = session!.team < 0 ? 'cine' : session!.meta?.cfg.fpvOnly ? 'fpv' : S.view; specbar.hidden = session!.team >= 0; canvas.focus({ preventScroll: true }); if (session!.team >= 0) controls.lock(); }
function stopSeeking(): void { seeking?.close(); seeking = null; }
function enterRoom(r: RemoteSession): void { begin(r, false); view = 'cine'; showMenu(); menu.setRoom(r); }
/** 比赛打完又回到等人状态：收起结算，回到房间面板 */
function backToRoom(r: RemoteSession): void { closeModal(); controls.release(); view = 'cine'; showMenu(); menu.setRoom(r); }
function online(opt: { cfg: typeof S.cfg } | { code: string } | { queue: true; aim: boolean }): void {
  stopSeeking(); if ('queue' in opt && !demo) quit(); const r = new RemoteSession(S.name || t('操作手'), S.load, opt);
  r.onRoom = () => { menu.refreshRoom(); if (r === session && modal && phase === 'over') showResult(); };
  r.onJoined = () => {
    if (r === seeking) { seeking = null; enterRoom(r); audio.beep(true); audio.say(t('找到对手')); if (document.hidden) document.title = t('找到对手了，{0}', TITLE); }
    setUrl(r.code); menu.refreshRoom(); if (r.quick && !document.hidden) r.ready(true); if (r.team < 0) hud.feed(t('座位已满，进入观战'));
  };
  r.onSay = (by, i) => {
    const mine = by === r.team, name = mine ? t('你') : r.meta?.players[by].name ?? ''; chat.add(name, by, i); if (!mine) audio.chat(); if (!hud.root.hidden && !chat.shown) hud.feed(t('{0}：{1}', name, tr(SAYS[i])));
  };
  r.onQueued = (back) => { if (r === session) { session = null; seeking = r; quit(); menu.setRoom(r, back); } else menu.refreshRoom(); };
  r.onError = (m) => {
    if (r === seeking) { stopSeeking(); if (menu.room === r) menu.setRoom(null); if (demo) { menu.show('net'); menu.fail(m); } else hud.feed(m, 'bad'); }
    else if (r === session) { if (r.quick) setUrl(); toMenu(); menu.show('net'); menu.fail(m); }
  };
  if ('queue' in opt) { seeking = r; menu.setRoom(r); } else enterRoom(r);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) return; document.title = TITLE; if (session instanceof RemoteSession && session.quick && (!phase || phase === 'prep')) session.ready(true); });
function onMeta(m: Meta): void { if (session && session.team >= 0) updatePrepNote(m, session.team as 0 | 1); controls.assist = m.cfg.aimAssist; controls.auto.configure(m.cfg.vision); menu.refreshRoom(); if (m.final && phase === 'over') showResult(); }

// ---------------------------------------------------------------- 弹窗
function openModal(e: HTMLElement): void { closeModal(); modal = el('div', 'modal', e); ui.append(modal); (e.querySelector<HTMLElement>('.go') ?? e.querySelector('button'))?.focus(); }
function closeModal(): void { modal?.remove(); modal = null; }
function pause(): void {
  if (!session || demo || modal) return; if (session instanceof TrainSession) return pauseTraining(session); if (!session.remote) session.paused = true; const sh = el('div', 'sheet', el('h2', '', session.remote ? t('菜单') : t('已暂停'))); const go = button(session.team >= 0 ? t('继续') : t('返回'), 'go', () => { closeModal(); session!.paused = false; if (session!.team >= 0) controls.lock(); }); sh.append(go, ...menu.settings(), button(session.remote && phase === 'fight' ? t('退出比赛，按异常离线处理') : t('退出到主菜单'), 'link', quit)); openModal(sh);
}
/** 训练中按 Esc：换靶车动作、距离、灵敏度和自瞄参数，改完立即生效 */
function pauseTraining(ses: TrainSession): void {
  ses.paused = true; const sh = el('div', 'sheet tr'); const fill = (): void => sh.replaceChildren(el('h2', '', t('训练暂停')), button(t('继续'), 'go', () => { closeModal(); ses.paused = false; controls.lock(); }), ...menu.trainRows((e) => sh.replaceChildren(...e), fill), ...menu.sensRows(), button(t('退出到主菜单'), 'link', quit)); fill(); openModal(sh);
}
function showResult(): void {
  const m = session?.meta; if (!m?.final || demo) return; controls.release(); const r = session instanceof RemoteSession && session.team >= 0 ? session : null, me = (r?.team ?? 0) as 0 | 1, foe = (1 - me) as 0 | 1;
  openModal(resultCard(m, session!.team, { again: () => { session!.rematch(); if (!session!.remote) { closeModal(); session!.ready(true); controls.lock(); } }, next: () => online({ queue: true, aim: S.quickAim }), quit }, { voted: !!r?.again[me], asked: !!r?.again[foe], gone: !!r && !m.players[foe].connected, quick: !!r?.quick, rated: r?.rated ? ratedLine(r.rated, me, m.cfg.aimAssist) : '', chat: chat.root }));
}
/** 局间整备 */
function showPrep(): void {
  if (!session?.meta || demo || session.team < 0 || session.meta.round === 1) return; controls.release(); const m = session.meta, me = session.team as 0 | 1; const sh = el('div', 'sheet', el('h2', '', t('第 {0} 局', m.round)), el('p', 'sub', t('大比分 {0} : {1}。可以调整弹速和闭环再上场。', m.score[0], m.score[1])), ...menu.loadout()); const b = button(t('准备'), 'go', () => { session!.ready(true); b.textContent = t('等待对方准备'); b.className = 'sec'; controls.lock(); }); prepNote = el('p', 'note bad'); prepNote.setAttribute('role', 'status'); sh.append(b, prepNote, chat.root, button(session.remote ? t('退出比赛') : t('退出到主菜单'), 'link', quit)); updatePrepNote(m, me); openModal(sh);
}
let prepNote: HTMLElement | null = null;
function updatePrepNote(m: Meta, me: 0 | 1): void { if (!prepNote) return; const o = m.players[1 - me]; prepNote.textContent = o.connected ? '' : t('{0}掉线了，回来后才能开始下一局', o.name); prepNote.hidden = o.connected; }

/** 快捷短语：对打的两个人都在、又不在交火时可以发。看得到鼠标时点按钮，比赛画面里按数字键 */
function talk(): void {
  const r = session instanceof RemoteSession && !demo && session.team >= 0 ? session : null, on = !!r?.meta && phase !== null && r.meta.players.every((p) => p.connected);
  chat.offer(on ? sayable(phase!) : QUIET, on && !modal && !hud.root.hidden && phase !== 'prep' && phase !== 'over');
}

controls.onLock = (on) => { if (on) { if (modal && phase !== 'over' && phase !== 'prep') { closeModal(); if (session) session.paused = false; } } else if (session && !demo && session.team >= 0 && !modal && phase === 'fight' && controls.hands && !query.has('debug')) pause(); };
controls.onKey = (c) => {
  if (c === 'F3') { showFps = !showFps; fps.hidden = !showFps; } if (demo || !session) return; if (c.startsWith('Digit') && chat.press(Number(c.slice(5)) - 1)) return;
  if (session instanceof TrainSession && !modal) {
    const d = (Object.keys(DRILLS) as Drill[])[Number(c.replace('Digit', '')) - 1]; if (c.startsWith('Digit') && d) { S.train = { ...S.train, drill: d }; saveSettings(S); session.core.configure(S.train); hud.feed(tr(DRILLS[d].name)); }
    if (c === 'BracketLeft' || c === 'BracketRight') { S.csSens = Math.min(SENS_MAX, Math.max(SENS_MIN, Math.round((S.csSens + (c === 'BracketLeft' ? -0.05 : 0.05)) * 1000) / 1000)); saveSettings(S); applySettings(); hud.feed(t('灵敏度 {0}', S.csSens)); }
    if (c === 'KeyR') { session.core.reset(); hud.feed(t('成绩已清零')); }
  }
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
  if (demo || !session) return; const me = session.team; const who = (n: number) => (n === me ? t('你') : me < 0 ? TEAM[n] : t('对方'));
  switch (ev.e) {
    case 'shot': if (ev.team === me) hud.lastSpeed = ev.s; break;
    case 'hit': if (me >= 0 && ev.team !== me) { if (ev.ok) { slant = 0; landed = clock + 1.2; } else if (ev.armor >= 0 && ev.vn > 0 && ev.vn <= HIT_SPEED) slant = clock + 1.2; } if (!ev.ok) break; excite = Math.min(1, excite + 0.18); if (ev.team === me) { const r = frame!.robots[me]; director.shake(0.8); hud.hurt(Math.atan2(ev.p[1] - r.y, ev.p[0] - r.x)); hitFx = 1; } else if (me >= 0) { hud.mark(); audio.confirm(); } break;
    case 'hp': if (ev.team === me) { if (ev.why === 'heal') hud.number(`+${ev.d}`, 'heal'); else hud.number(String(ev.d), 'loss'); if (ev.why === 'ram') hud.feed(t('装甲受撞击，扣 2 血'), 'bad'); } else if (me >= 0 && ev.why === 'bullet') hud.number(String(-ev.d), ''); break;
    case 'lock': if (ev.team === me) { audio.warn(); if (ev.why === 'power') audio.say(t('底盘断电')); else if (ev.why === 'heat') audio.say(t('热量超限')); else if (ev.why === 'speed') audio.say(t('弹速超限')); } else { const w = who(ev.team); hud.feed(ev.why === 'power' ? t('{0}底盘断电 5 秒', w) : ev.why === 'speed' ? t('{0}弹速超限，发射机构锁定', w) : t('{0}热量超限，发射机构锁定', w), me < 0 ? 'info' : 'good'); }; break;
    case 'card': { const card = (w: string) => (ev.kind === 'warn' ? t('{0}主动冲撞，口头警告', w) : ev.kind === 'yellow' ? t('{0}冲撞犯规，黄牌', w) : t('{0}累计 3 张黄牌，红牌罚下', w)); hud.feed(card(who(ev.team)), ev.team === me ? 'bad' : 'info'); audio.say(card(TEAM[ev.team])); break; }
    default:
  }
}
let hitFx = 0, /** 刚才有弹丸因为太斜没计伤，提示显示到什么时候 */ slant = 0, /** 刚打出过伤害，这段时间不提示“太近了” */ landed = 0;
/** 打不出伤害时说明原因，手瞄和自瞄都用。没有就返回空 */
function whyNot(me: Robot, en: Robot): string {
  if (me.hp <= 0 || en.hp <= 0) return ''; const a = controls.lastAim, near = Math.hypot(en.x - me.x, en.y - me.y) < 0.8 && Math.cos(Math.atan2(en.y - me.y, en.x - me.x) - me.gy) > 0.8;
  if (clock < slant || (controls.aimHeld && a && !a.fire && a.visible && a.hitSpeed <= HIT_SPEED)) return t('角度太斜，打中装甲板也不计伤');
  return near && clock >= landed && me.gp < ELEV_MIN + 0.02 && (controls.fire || controls.aimHeld) ? t('太近了，枪口压不到装甲板') : '';
}
function onPhase(p: Phase, f: Frame): void {
  const was = phase; phase = p; lastSec = -1; const m = session!.meta!; marks = new Set();
  // 开赛、中途加入观战、刷新页面后重连，都从这里进入比赛画面
  if (!demo && hud.root.hidden && (p !== 'prep' || m.round > 1)) enterMatch();
  // 双方都同意再来一场时，服务器会跳过准备直接进自检
  if (p === 'prep' || (p === 'check' && was !== 'prep')) { stage.fx.clear(); stage.robots.forEach((r) => r.reset()); hud.reset(); controls.reset(); replay = null; }
  if (p === 'prep' && !demo) { if (m.round === 1 && session instanceof RemoteSession && !hud.root.hidden) backToRoom(session); else showPrep(); }
  if (demo) { if (p === 'over') startDemo(); return; }
  if (p === 'check') { closeModal(); controls.reset(); if (session!.team >= 0 && !controls.locked) { controls.lock(); } audio.say(t('裁判系统自检')); hud.banner(t('裁判系统自检'), t('{0} 对 {1}', m.players[0].name, m.players[1].name), 2600); }
  if (p === 'count') { audio.say(''); } if (p === 'fight') chat.clear();
  if (p === 'fight' && session instanceof TrainSession) hud.banner(tr(DRILLS[S.train.drill].name), tr(DRILLS[S.train.drill].desc), 1800);
  else if (p === 'fight') { audio.beep(true); audio.say(t('比赛开始')); hud.banner(t('开始'), '', 900); }
  if (p === 'settle') { const r = m.results[m.results.length - 1]; const show = () => { const wn = r.winner === -1 ? '' : TEAM[r.winner]; hud.banner(wn ? t('{0}胜', wn) : t('平局'), tr(r.reason), 0, r.winner === 0 ? 'w0' : r.winner === 1 ? 'w1' : ''); audio.say(wn ? t('{0}获胜', wn) : t('本局平局')); }; audio.beep(true); excite = 1; if (r.clause === 1) { replayAt = clock + 0.85; pendingShow = show; } else show(); }
  if (p === 'over') { hud.hideBanner(); showResult(); }
  void f;
}
let pendingShow: (() => void) | null = null;

function hudFrame(f: Frame, dt: number): void {
  const s = session!, m = s.meta!; const rules = s.rules; const tr = s instanceof TrainSession ? s : null; hud.board(m, f.robots, f.ph, f.left, rules, tr ? t('不限时') : ''); board.root.hidden = !tr; hud.root.classList.toggle('training', !!tr); if (tr && clock - boardAt > 0.12) { boardAt = clock; board.update(tr.core.cfg, tr.core.stats, S.csSens); } const i: Team = s.team !== -1 ? s.team : specView ? ((specView - 1) as 0 | 1) : -1; const me = i === -1 ? null : f.robots[i]; const fighting = f.ph === 'fight' || f.ph === 'count';
  hud.showOwn(!!me && fighting && !replay); if (f.ph === 'count') { const n = Math.ceil(f.left); if (n !== lastSec && n > 0) { lastSec = n; hud.banner(String(n), '', 900, 'num'); audio.beep(); } }
  if (f.ph === 'fight') { const n = Math.ceil(f.left); for (const [k, left] of [[60, t('还剩一分钟')], [30, t('还剩三十秒')], [10, t('还剩十秒')]] as [number, string][]) if (n === k && !marks.has(k)) { marks.add(k); hud.feed(left); audio.say(left); } if (n <= 5 && n !== lastSec && n > 0) { lastSec = n; audio.beep(); } }
  if (!me || i === -1) { hud.map(f.robots, -1, true); hud.veil('', ''); hud.card(''); return; }
  const en = f.robots[i === 0 ? 1 : 0]; const eye: V3 = [me.x, me.y, PIVOT_Z + EYE[2]]; const facing = Math.cos(Math.atan2(en.y - me.y, en.x - me.x) - me.gy) > 0.5; hud.map(f.robots, i, !!tr || (facing && clearLine(eye, [en.x, en.y, 0.45])));
  const load = S.load; const cross = director.impact(stage, me, en, s.team >= 0 ? load.muzzle : 23.8); const a = controls.lastAim; let lock = null; if (a && s.team >= 0) { const v = new THREE.Vector3(a.point[0], a.point[1], ARMOR_Z).project(stage.camera); lock = { x: v.x, y: v.y, s: Math.min(2.4, 1.9 / Math.max(0.6, Math.hypot(a.point[0] - me.x, a.point[1] - me.y))), fire: a.fire }; }
  const vs = controls.auto.vision.state, aim = s.team < 0 ? '' : !controls.assist ? (controls.aimHeld && me.hp > 0 ? t('这局不能用自瞄') : '') : controls.own ? (me.hp > 0 && en.hp > 0 ? program.hint(!controls.hands || controls.aimHeld) : '') : !controls.aimHeld || me.hp <= 0 || en.hp <= 0 || vs === 'tracking' ? '' : ((a) => (controls.gate && controls.fire ? t('{0}，火控停火', a) : a))(vs === 'detecting' ? t('识别中') : t('没看到装甲板'));
  hud.own(me, f.t, rules, { cross, lock, aim: (s.team >= 0 && f.ph === 'fight' && whyNot(me, en)) || aim, spin: s.team >= 0 ? controls.last.spin : Math.abs(me.w) > 5, boost: controls.last.boost && me.cap > 20, dt, w: innerWidth, h: innerHeight, heatGuard: load.heatGuard });
  const over = me.heatLock > 0 && me.hp > 0 && f.ph === 'fight' && s.team >= 0; hud.veil(over ? (rules.overheatView === 'cut' ? t('图传画面断开') : t('热量超限')) : '', over ? (me.heatLock === 2 ? t('本局不再解锁') : t('热量 {0}，约 {1} 秒后恢复', Math.ceil(me.heat), (me.heat / rules.cooling).toFixed(1))) : '', rules.overheatView);
  const blind = s.team >= 0 && me.blind > f.t && f.ph === 'fight'; hud.card(blind ? t('黄牌\n操作界面遮挡 {0} 秒', (me.blind - f.t).toFixed(0)) : ''); if (blind && blindTold !== me.yellow) { blindTold = me.yellow; }
}

// ---------------------------------------------------------------- 主循环
let last = performance.now();
function step(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now; clock += dt; const s = session; if (!s || !stage) return;
  controls.enabled = !demo && s.team >= 0 && (phase === 'fight') && !modal;
  // 没有点击动作时浏览器不给锁鼠标，自检阶段就把按钮亮出来
  unlocked = !demo && s.team >= 0 && controls.hands && !modal && !controls.locked && (phase === 'check' || phase === 'count' || phase === 'fight') ? unlocked + dt : 0; click.hidden = unlocked < 0.5; const alive = (r: Robot) => r.hp > 0;
  controls.foeHp = frame && s.team >= 0 ? frame.robots[1 - s.team].hp : s.rules.hp;
  const f = s.update(dt, (me, enemy, t) => (demo ? NO_INPUT : controls.sample(me, enemy, frame ? alive(frame.robots[1 - s.team]) : true, t, S.load.muzzle, s.rules))); program.flush(); if (!f) { stage.render(dt); return; } frame = f;
  if (f.ph !== phase || (s.meta && s.meta.round !== phaseSeed && f.ph === 'prep')) { phaseSeed = s.meta?.round ?? 0; onPhase(f.ph, f); } if (s !== session) return;
  const evs = s.takeEvents(); for (const ev of evs) { if (!replay) visual(ev, 0, demo && !audio.ctx); announce(ev); }
  if (replayAt && clock >= replayAt) { replayAt = 0; replay = findKill(s.timeline); if (replay) { stage.fx.forget(); stage.robots.forEach((r) => r.reset()); for (const q of s.timeline.log) if (q.ev.e === 'shot' && q.T > replay.T0 - 14 && q.T <= replay.T0) stage.fx.spawn(q.ev.id, q.ev.team, q.ev.p, q.ev.v); } else { pendingShow?.(); pendingShow = null; } }
  let show = f, vdt = s.paused ? 0 : dt;
  if (replay) { replay.advance(dt); show = s.timeline.sample(replay.T); vdt = dt * replay.speed; for (const q of s.timeline.log) if (q.T > replay.lastT && q.T <= replay.T) visual(q.ev, 0); if (replay.done) { replay = null; pendingShow?.(); pendingShow = null; } }
  const maxHp = s.rules.hp, wake = demo || show.ph !== 'check' ? 1 : Math.min(1, Math.max(0, (5 - show.left) / 1.4));
  show.robots.forEach((r, i) => stage.robots[i].update(r, maxHp, vdt, clock, wake)); const poses = posePair(show.robots); stage.fx.update(vdt, show.robots, prevPose ?? poses, clock); prevPose = poses;
  talk();
  // 镜头
  const v: View = replay ? 'cine' : show.ph === 'check' && !demo && s.team >= 0 ? 'intro' : show.ph === 'prep' || show.ph === 'over' ? 'cine' : show.ph === 'settle' && show.robots[Math.max(0, s.team)].hp <= 0 ? 'cine' : view; const fi = (s.team >= 0 ? s.team : Math.max(0, specView - 1)) as 0 | 1;
  if (replay) director.replay(stage, replay, show); else if (v === 'intro') director.intro(stage, show, fi, 1 - show.left / (s.meta?.cfg.realPace ? 15 : 5)); else if (v === 'fpv') director.fpv(stage, fi, show.robots[fi], dt); else if (v === 'tps') director.tps(stage, show.robots[fi], dt); else director.cine(stage, show, dt, clock);
  excite *= Math.exp(-dt * 0.5); stage.arena.update(clock, excite); hitFx *= Math.exp(-dt * 8);
  const me = s.team !== -1 ? show.robots[s.team] : null, over = !demo && !replay && show.ph === 'fight' && me !== null && me.heatLock > 0 && me.hp > 0, L = stage.post.link; L.set('uTime', clock % 100); L.set('uFpv', v === 'fpv' && !replay && S.link ? 1 : 0); L.set('uHit', hitFx); L.set('uCut', over && s.rules.overheatView === 'cut' ? 1 : 0); L.set('uDim', over && s.rules.overheatView === 'dim' ? 1 : 0); L.set('uGray', me && !replay && me.hp <= 0 && (v === 'fpv' || v === 'tps') ? 0.9 : 0);
  const mt = s.meta; if (mt) stage.arena.board.draw({ names: [mt.players[0].name || t('等待对手'), mt.players[1].name || t('等待对手')], hp: [Math.max(0, Math.round(f.robots[0].hp)), Math.max(0, Math.round(f.robots[1].hp))], max: maxHp, clock: s instanceof TrainSession ? t('训练中') : f.ph === 'fight' ? `${Math.floor(Math.ceil(f.left) / 60)}:${String(Math.ceil(f.left) % 60).padStart(2, '0')}` : f.ph === 'count' ? String(Math.ceil(f.left)) : f.ph === 'check' ? t('自检中') : f.ph === 'prep' ? t('准备中') : t('本局结束'), title: t('{0} 赛季 步兵对抗赛', mt.cfg.rule), score: mt.score, sub: mt.cfg.series === 'BO1' ? t('单局决胜') : t('第 {0} 局  {1}', mt.round, mt.cfg.series), urgent: f.ph === 'fight' && f.left < 15 });
  if (audio.ctx) { const c = stage.camera, d = new THREE.Vector3(); c.getWorldDirection(d); audio.listener(c.position, d); show.robots.forEach((r, i) => audio.robot(i, r.x, r.y, Math.hypot(r.vx, r.vy) * (vdt / Math.max(dt, 1e-4)), r.w, show.ph === 'fight' ? 1 : show.ph === 'count' ? 1 - show.left / 5 : 0, r.hp > 0)); audio.crowd(demo ? 0 : excite); }
  if (!demo) hudFrame(f, dt); stage.render(dt); if (showFps) { const q = stage.stats; fps.textContent = `${(1000 / q.ms).toFixed(0)} fps  ${q.ms.toFixed(1)} ms  ×${q.scale.toFixed(2)}  ${q.calls} calls  ${(q.tris / 1e6).toFixed(2)}M tris${s.remote ? `  ping ${s.ping.toFixed(0)} ms` : ''}`; }
}
function loop(now: number): void { try { step(now); } catch (e) { console.error(e); } requestAnimationFrame(loop); }

async function boot(): Promise<void> {
  const probe = document.createElement('canvas').getContext('webgl2'); if (!probe) throw new Error(t('这个浏览器没有开启 WebGL2，换用新版 Chrome、Edge 或 Safari 试试'));
  await Promise.all([document.fonts.load("40px 'League Gothic'", '0123'), document.fonts.load("40px 'ZCOOL QingKe HuangYou'", '步兵对抗赛红蓝方自检中准备')]).catch(() => {});
  stage = new Stage(canvas); stage.quality = S.quality; await stage.load((p) => { loadBar.style.width = `${p * 100}%`; }); applySettings();
  stage.fx.hooks = { impact: (p, n, sp, kind) => { if (kind !== 'robot') { if (sp > 6) stage.fx.sparks(p, n, sp > 14 ? 5 : 2, sp * 0.12, 0.9); audio.tick(p, sp); } } };
  hud.root.hidden = true; ui.append(hud.root, menu.root, keys, click, specbar, chat.bar, chip, fps); startDemo(); watchStats((q) => menu.setStats(q), () => !!seeking || !!session?.remote);
  setInterval(() => { menu.tick(); chip.hidden = !seeking || menu.onNet; chip.classList.toggle('beside', session instanceof TrainSession); if (seeking) chip.textContent = t('匹配中 {0}', seeking.waited); }, 250); loading.classList.add('out'); setTimeout(() => loading.remove(), 600); last = performance.now(); requestAnimationFrame(loop);
  const room = query.get('room'); if (room) { menu.show('net'); const i = menu.root.querySelector<HTMLInputElement>('.code'); if (i) i.value = room.toUpperCase().slice(0, 4); if (/^[A-Z0-9]{4}$/i.test(room)) { online({ code: room.toUpperCase() }); } }
  document.fonts.ready.then(() => stage.arena.board.refresh()).catch(() => {});
}
if (query.has('debug')) Object.assign(window, { rm: { get stage() { return stage; }, get session() { return session; }, get frame() { return frame; }, controls, director, hud, menu, step, get phase() { return phase; }, get replay() { return replay; }, audio } });
boot().catch((e: unknown) => { console.error(e); loading.classList.add('err'); loading.querySelector('p')!.textContent = t('启动失败：{0}', e instanceof Error ? e.message : String(e)); });
