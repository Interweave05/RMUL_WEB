import { LEVELS, type Level } from '../../shared/ai.ts';
import type { MatchConfig, Meta } from '../../shared/match.ts';
import type { RemoteSession } from '../session.ts';
import { RANK, type Board, type BoardRow, type Stats } from '../../shared/protocol.ts';
import { DISTS, DRILLS, SPEEDS, type Drill, type TrainConfig } from '../../shared/training.ts';
import { button, el, fineSlider, seg, slider, toggle } from './dom.ts';
import { saveSettings, SENS_MAX, SENS_MIN, turnCm, type Settings } from './settings.ts';
import { aimPanel, describeVision } from './aimpanel.ts';
import { fetchBoard } from '../ranks.ts';
import { describeProg, progPanel } from './progpanel.ts';
import type { Program } from '../program.ts';
import { CHANGELOG, dayText, type News } from '../changelog.ts';

export interface MenuHooks { program: Program; news: News; startBot(): void; startTrain(): void; trainChanged(): void; queue(): void; rawInput(): boolean; create(): void; join(code: string): void; apply(): void; leaveRoom(): void; ready(on: boolean): void; loadChanged(): void }
/** 改过代码后架站给别人玩，按 AGPL 要把这里换成自己公开源码的地址 */
const SOURCE = 'https://github.com/KevinXu07/rmul-1v1';
type Tab = 'bot' | 'net' | 'rank' | 'train' | 'load' | 'set' | 'thanks' | 'log';
/** 带说明的单选列表：难度和靶车动作共用 */
function choices<T extends string>(label: string, all: Record<T, { name: string; desc: string }>, value: T, on: (v: T) => void): HTMLElement {
  const list = el('div', 'levels'); list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', label);
  for (const id of Object.keys(all) as T[]) { const b = button('', '', () => { list.querySelectorAll('button').forEach((q) => q.setAttribute('aria-checked', String(q === b))); on(id); }); b.append(el('b', '', all[id].name), el('span', '', all[id].desc)); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(value === id)); list.append(b); }
  return list;
}

/** 弹速越靠近上限，散布越可能让某一发超过 25 m/s */
export function overspeedChance(m: number, shots: number): number { const z = (25 - m) / 0.2; if (z > 3) return 0; const t = 1 / (1 + 0.2316419 * z), p = Math.exp((-z * z) / 2) * 0.39894228 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return 1 - (1 - p) ** shots; }

export class Menu {
  root = el('section', 'menu'); private body = el('div', 'panel'); private tabs = el('nav', 'tabs'); private s: Settings; private h: MenuHooks; private tab: Tab = 'bot'; private error = el('p', 'error'); private online = el('p', 'online'); private news = el('div', 'news'); private timer: HTMLElement | null = null; private why = ''; room: RemoteSession | null = null; private mine = false;
  constructor(s: Settings, h: MenuHooks) {
    this.s = s; this.h = h; this.error.setAttribute('role', 'alert');
    this.root.append(el('header', '', el('h1', '', '步兵对抗赛'), el('p', 'sub', '5 × 5 米场地，两分钟，200 血量。打空对方血条，或在哨响时剩得更多。'), this.online), this.news, this.tabs, this.body, this.error, el('div', 'foot', button('更新日志', 'link', () => this.show('log')), button('致谢', 'link', () => this.show('thanks')))); this.newsBar(); this.show('bot');
  }
  private save(): void { saveSettings(this.s); this.h.apply(); }
  show(tab: Tab): void {
    this.tab = tab; this.timer = null; this.error.textContent = ''; this.tabs.replaceChildren(); const T: [Tab, string][] = [['bot', '人机'], ['net', '联机'], ['rank', '排行'], ['train', '训练'], ['load', '整备'], ['set', '设置']];
    for (const [t, l] of T) { const b = button(l, '', () => this.show(t)); b.setAttribute('aria-current', String(t === tab)); this.tabs.append(b); }
    this.body.replaceChildren(...(tab === 'bot' ? this.bot() : tab === 'net' ? this.net() : tab === 'rank' ? this.rank() : tab === 'train' ? this.train() : tab === 'load' ? [...this.loadout(), this.progLink((e) => this.body.replaceChildren(...e), () => this.show('load'))] : tab === 'set' ? this.settings() : tab === 'log' ? this.log() : this.thanks()));
  }
  fail(m: string): void { this.error.textContent = m; }
  setRoom(r: RemoteSession | null, why = ''): void { this.room = r; this.why = why; this.mine = false; this.show('net'); }
  refresh(): void { this.show(this.tab); }
  get onNet(): boolean { return this.tab === 'net' && !this.root.hidden; }
  setStats(s: Stats | null): void { this.online.textContent = !s ? '' : [`在线 ${s.online} 人`, s.playing ? `${s.playing} 人在对战` : '', s.waiting ? `${s.waiting} 人在匹配` : ''].filter(Boolean).join('，'); }
  /** 每秒刷新一次已等时间 */
  tick(): void { if (this.timer && this.room) this.timer.textContent = this.room.waited; }
  refreshRoom(): void { if (this.room && this.tab === 'net') this.show('net'); }

  private cfgRows(): HTMLElement[] {
    const c = this.s.cfg, set = (p: Partial<MatchConfig>) => { this.s.cfg = { ...this.s.cfg, ...p }; this.save(); };
    const tune = button('调参数', 'link tune', () => this.body.replaceChildren(...aimPanel(this.s.cfg.vision, (v) => set({ vision: v }), () => (this.tab === 'net' ? this.body.replaceChildren(...this.newRoom()) : this.show(this.tab))))); tune.hidden = !c.aimAssist;
    return [
      seg('赛制', [['BO1', '单局'], ['BO2', 'BO2 小组赛'], ['BO3', 'BO3 淘汰赛']], c.series, (v) => set({ series: v })),
      seg('规则', [['2027', '2027 命中回血'], ['2026', '2026 不回血']], c.rule, (v) => set({ rule: v })),
      toggle('只用第一视角', '和真实操作间一样，只能看图传', c.fpvOnly, (v) => set({ fpvOnly: v })),
      el('div', 'withlink', toggle('允许自瞄', '按住右键锁定装甲板', c.aimAssist, (v) => { set({ aimAssist: v }); tune.hidden = !v; }), tune),
    ];
  }
  private bot(): HTMLElement[] {
    return [choices<Level>('对手难度', LEVELS, this.s.level, (v) => { this.s.level = v; this.save(); }), seg('出场', [[0, '红方'], [1, '蓝方']], this.s.side, (v) => { this.s.side = v as 0 | 1; this.save(); }), ...this.cfgRows(), button('开始比赛', 'go', () => this.h.startBot())];
  }
  private train(): HTMLElement[] { return [...this.trainRows((e) => this.body.replaceChildren(...e), () => this.show('train')), button('开始训练', 'go', () => this.h.startTrain())]; }
  /** 训练选项，菜单和训练中的暂停面板共用。swap 用来把整块内容换成自瞄参数页 */
  trainRows(swap: (e: HTMLElement[]) => void, back: () => void): HTMLElement[] {
    const c = () => this.s.train, set = (p: Partial<TrainConfig>) => { this.s.train = { ...c(), ...p }; this.save(); this.h.trainChanged(); }; const speed = seg('靶车速度', SPEEDS.map((v, i): [number, string] => [v, ['慢', '中', '快'][i]]), c().speed, (v) => set({ speed: v })); speed.hidden = !DRILLS[c().drill].moves;
    return [
      choices<Drill>('靶车动作', DRILLS, c().drill, (v) => { set({ drill: v }); speed.hidden = !DRILLS[v].moves; }), seg('距离', DISTS.map((d): [number, string] => [d, `${d} 米`]), c().dist, (v) => set({ dist: v })), speed,
      toggle('计算枪口热量', '关掉可以一直打，打开和正式比赛一样', c().heat, (v) => set({ heat: v })),
      button('调自瞄参数', 'link tunes', () => swap(aimPanel(this.s.cfg.vision, (v) => { this.s.cfg = { ...this.s.cfg, vision: v }; this.save(); this.h.trainChanged(); }, back))),
      this.progLink(swap, back),
    ];
  }
  private progLink(swap: (e: HTMLElement[]) => void, back: () => void): HTMLElement {
    const p = this.s.prog; return button(p.use === 'builtin' ? '用自己写的自瞄' : `自己写的自瞄：${describeProg(p)}`, 'link tunes', () => swap(progPanel(this.h.program, (c) => { this.s.prog = { ...this.s.prog, ...c }; this.save(); }, back)));
  }
  private nameRow(): HTMLElement { const i = el('input', 'text'); i.maxLength = 14; i.placeholder = '操作手名字'; i.value = this.s.name; i.setAttribute('aria-label', '操作手名字'); i.oninput = () => { this.s.name = i.value; saveSettings(this.s); }; return el('div', 'row', el('span', 'lab', '名字'), i); }
  private net(): HTMLElement[] {
    if (this.room) return this.room.queued ? this.queueView(this.room) : this.roomView(this.room);
    const code = el('input', 'text code'); code.maxLength = 4; code.placeholder = '房间码'; code.autocapitalize = 'characters'; code.setAttribute('aria-label', '房间码'); code.oninput = () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); }; const go = () => (code.value.length === 4 ? this.h.join(code.value) : this.fail('房间码是 4 位字母或数字')); code.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    return [this.nameRow(), button('在线匹配', 'go', () => this.h.queue()), el('p', 'note', '和正在排队的人打一局，计入排行榜。固定为单局、2027 规则、允许自瞄。'), ...(this.s.prog.use === 'builtin' ? [] : [el('p', 'note', `现在用自己写的自瞄（${describeProg(this.s.prog)}）。要换回自带的，去“整备”里改。`)]), el('div', 'or', '和朋友打'), el('div', 'join', code, button('加入房间', 'sec', go)), button('创建房间', 'sec wide', () => this.body.replaceChildren(...this.newRoom()))];
  }
  private rank(): HTMLElement[] {
    const box = el('div', 'board', el('p', 'note', '正在读取…')); void fetchBoard().then((b) => { if (box.isConnected) box.replaceChildren(...this.boardView(b)); }); return [box];
  }
  private boardView(b: Board | null): HTMLElement[] {
    if (!b) return [el('p', 'note', '读取不到排行榜，可能是服务器没有启用，或者网络断了。'), button('重新读取', 'sec', () => this.show('rank'))];
    const line = (q: BoardRow) => { const name = el('div', '', el('span', '', q.name)); if (q.prog) { const t = el('i', '', '自接自瞄'); t.dataset.tip = '这位玩家用的是自己接入的自瞄算法，不是游戏自带的'; name.append(t); } return el('tr', q.me ? 'me' : '', el('td', '', q.rank ? String(q.rank) : '—'), el('td', '', name), el('td', '', String(q.rating)), el('td', '', String(q.games)), el('td', '', `${Math.round((q.wins / q.games) * 100)}%`)); };
    const out: HTMLElement[] = [], left = RANK.need - (b.me?.games ?? 0);
    if (b.me && !b.me.rank) out.push(el('p', 'note', left > 0 ? `你现在 ${b.me.rating} 分，再打 ${left} 局在线匹配就能上榜。` : `你现在 ${b.me.rating} 分，暂时没有显示在榜上。`)); else if (!b.me) out.push(el('p', 'note', `你还没有计分的对局，打满 ${RANK.need} 局在线匹配就能上榜。`));
    if (b.top.length) { const body = el('tbody', '', ...b.top.map(line)); if (b.me?.rank && b.me.rank > b.top.length) body.append(line(b.me)); out.push(el('table', '', el('thead', '', el('tr', '', ...['', '名字', '等级分', '局数', '胜率'].map((t) => el('th', '', t)))), body)); } else out.push(el('p', 'empty', '还没有人上榜'));
    if (b.top.some((q) => q.prog)) out.push(el('p', 'note', '标“自接自瞄”的玩家，最近一局用的是自己接入的自瞄算法，不是游戏自带的。')); // 手机上没有悬停，这里也写一遍
    out.push(el('p', 'note', `只算在线匹配，中途退出算输。${RANK.days} 天没打会先从榜上隐藏。成绩跟着这个浏览器走，清除网站数据后要从头开始。`)); return out;
  }
  private newRoom(): HTMLElement[] { return [el('div', 'subhead', el('b', '', '创建房间'), button('返回', 'link', () => this.show('net'))), ...this.cfgRows(), button('创建房间', 'go', () => this.h.create())]; }
  private queueView(r: RemoteSession): HTMLElement[] {
    const q = r.queued!; this.timer = el('strong', '', r.waited); const rows: HTMLElement[] = [el('div', 'roomcode', el('span', '', '匹配中'), this.timer)]; if (this.why) rows.push(el('p', 'note', `${this.why}。`));
    rows.push(el('p', 'note', r.status === 'retry' ? '连接断了，正在重连。' : q.full ? '服务器房间满了，有空位就开打。' : q.n > 1 ? `有 ${q.n} 人在排队。` : '现在只有你在排队，来人就开打。'), button('边打人机边等', 'sec', () => this.show('bot')), el('p', 'note', '也可以去练靶。找到对手会自动切过去，人机那局作废。'), button('取消匹配', 'link', () => this.h.leaveRoom())); return rows;
  }
  private roomView(r: RemoteSession): HTMLElement[] {
    const m = r.meta; if (!r.code) return [el('p', 'wait', '正在连接…'), button('取消', 'sec', () => this.h.leaveRoom())];
    const localPage = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname), host = (localPage && r.lan[0]) || location.origin, // 公网域名打开时，邀请链接就用这个域名
      url = `${host}/?room=${r.code}`; const u = el('input', 'text url'); u.readOnly = true; u.value = url; u.setAttribute('aria-label', '邀请链接'); u.onclick = () => u.select();
    const cp = button('复制链接', 'sec', async () => { u.select(); try { await navigator.clipboard.writeText(url); } catch { document.execCommand('copy'); } cp.textContent = '已复制'; setTimeout(() => { cp.textContent = '复制链接'; }, 1600); });
    const seats = el('div', 'seats'); for (const i of [0, 1] as const) { const p = m?.players[i]; const has = p?.connected; seats.append(el('div', `seat t${i}${has ? '' : ' empty'}`, el('b', '', has ? p!.name : '等待对手'), el('span', '', has ? (p!.ready ? '已准备' : '整备中') : '把链接或房间码发过去'))); }
    if (r.quick) { const on = r.team >= 0 && m?.players[r.team as 0 | 1].ready; return [el('div', 'subhead', el('b', '', '找到对手')), seats, on ? el('p', 'note', '你已准备，等对方准备好就开打。') : button('准备', 'go', () => this.h.ready(true)), button('退出匹配', 'link', () => this.h.leaveRoom())]; }
    const rows: HTMLElement[] = [el('div', 'roomcode', el('span', '', '房间码'), el('strong', '', r.code)), el('div', 'join', u, cp), seats]; if (localPage && r.lan.length > 1) rows.push(el('p', 'note', `这台电脑有多个网络地址，对方打不开时换这个：${r.lan.slice(1, 3).map((a) => a.replace('http://', '')).join('、')}`));
    if (m) rows.push(el('p', 'note', m.cfg.aimAssist ? `本房间自瞄：${describeVision(m.cfg.vision)}` : '本房间不允许自瞄'));
    if (r.team >= 0) { this.mine = m?.players[r.team as 0 | 1].ready ?? false; const b = button(this.mine ? '取消准备' : '准备', this.mine ? 'sec' : 'go', () => this.h.ready(!this.mine)); rows.push(b); } else if (m?.players.some((p) => !p.connected && !p.name)) rows.push(button('坐下来打', 'go', () => this.h.join(r.code))); else rows.push(el('p', 'note', '座位已满，正在观战'));
    rows.push(button('离开房间', 'link', () => this.h.leaveRoom())); return rows;
  }
  loadout(): HTMLElement[] {
    const l = this.s.load, set = (p: object) => { this.s.load = { ...this.s.load, ...p }; this.save(); this.h.loadChanged(); }; const risk = el('p', 'note'); const upd = () => { const p = overspeedChance(this.s.load.muzzle, 100); risk.textContent = p < 0.001 ? '打 100 发几乎不会超速。' : `打 100 发，有 ${(p * 100).toFixed(p < 0.1 ? 1 : 0)}% 的概率至少一发超过 25 m/s，发射机构会锁 15 秒。`; risk.classList.toggle('bad', p > 0.05); }; upd();
    return [slider('摩擦轮弹速', 20, 24.9, 0.1, l.muzzle, (v) => `${v.toFixed(1)} m/s`, (v) => { set({ muzzle: v }); upd(); }), risk,
      toggle('热量闭环', '热量快到 80 时自动停火。关掉可以多打一发，代价是锁到热量归零', l.heatGuard, (v) => set({ heatGuard: v })), toggle('功率闭环', '限制底盘在 120 W 内。关掉起步更猛，缓冲能量耗尽会断电 5 秒', l.powerGuard, (v) => set({ powerGuard: v })), toggle('自瞄火控', '自瞄时按住左键，只在能打中的瞬间击发', this.s.gate, (v) => { this.s.gate = v; this.save(); })];
  }
  sensRows(): HTMLElement[] {
    const s = this.s, n = el('p', 'note'); const upd = () => { n.textContent = `和 CS2 用同一套算法，直接填你在 CS2 里的数值。800 DPI 时转一圈要移动 ${turnCm(s.csSens).toFixed(1)} 厘米。${this.h.rawInput() ? '' : '这个浏览器不提供原始鼠标输入，手感会带上系统的鼠标加速。'}`; }; upd();
    return [fineSlider('灵敏度', 0.1, 8, 0.01, s.csSens, [SENS_MIN, SENS_MAX], (v) => { s.csSens = v; this.save(); upd(); }), n];
  }
  /** 回访的人在主菜单上直接看到离开期间更新了什么 */
  private newsBar(): void {
    const n = this.h.news; this.news.hidden = !n.fresh.length; if (this.news.hidden) return;
    const b = button('', '', () => this.show('log')); b.append(el('b', '', n.heading), el('span', '', `${n.fresh.slice(0, 4).map((e) => e.title).join('、')}${n.fresh.length > 4 ? ` 等 ${n.fresh.length} 项` : ''}`)); this.news.replaceChildren(b, button('知道了', 'link', () => { n.read(); this.news.hidden = true; }));
  }
  private log(): HTMLElement[] {
    const n = this.h.news, fresh = new Set(n.fresh.map((e) => e.n)), out: HTMLElement[] = []; let last = ''; n.read(); this.news.hidden = true;
    for (const e of CHANGELOG) {
      if (e.date !== last) { last = e.date; out.push(el('h2', 'day', dayText(e.date))); } const t = el('b', '', e.title); if (fresh.has(e.n)) t.append(el('i', '', '新')); out.push(el('div', 'entry', t, el('ul', '', ...e.items.map((s) => el('li', '', s)))));
    }
    return out;
  }
  /** 机器人模型是 BSD 许可证，分发时要带上版权声明和许可证全文 */
  private thanks(): HTMLElement[] {
    const link = (t: string, href: string) => { const a = el('a', '', t); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; }, item = (t: string, ...p: (Node | string)[]) => el('div', 'credit', el('b', '', t), el('p', '', ...p));
    return [
      item('源代码', '本游戏按 ', link('AGPL-3.0', `${SOURCE}/blob/main/LICENSE`), ' 许可证开源，', link('在 GitHub 上查看源码', SOURCE), '。'),
      item('机器人模型', '外形来自广东工业大学 DynamicX 战队的开源项目 ', link('rm_description', 'https://github.com/rm-controls/rm_description'), '，作者 Qiayuan Liao，BSD 3-Clause 许可证。装甲板、枪管、灯条和全部材质是本游戏另做的。'),
      item('画面', link('three.js', 'https://github.com/mrdoob/three.js'), '、', link('postprocessing', 'https://github.com/pmndrs/postprocessing'), '、', link('n8ao', 'https://github.com/N8python/n8ao')),
      item('字体', '站酷庆科黄油体、League Gothic、Barlow Semi Condensed'),
      item('规则', '数值来自 RoboMaster 高校联盟赛比赛规则手册。'),
      el('p', 'note', '这是玩家自制的非官方游戏，和大疆、RoboMaster 组委会无关。以上作者和团队没有参与本游戏，也没有为它背书。'),
      link('查看第三方许可证全文', '/licenses.txt'),
    ];
  }
  settings(): HTMLElement[] {
    const s = this.s; return [seg('画质', [['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '极致']], s.quality, (v) => { s.quality = v; this.save(); }), toggle('动态分辨率', '掉帧时自动降低渲染分辨率', s.dynamic, (v) => { s.dynamic = v; this.save(); }), slider('视野', 50, 85, 1, s.fov, (v) => `${v}°`, (v) => { s.fov = v; this.save(); }), ...this.sensRows(), slider('音量', 0, 1, 0.05, s.volume, (v) => `${Math.round(v * 100)}%`, (v) => { s.volume = v; this.save(); }), toggle('完整自检', '按真实流程自检 15 秒，关掉只要 5 秒', s.cfg.realPace, (v) => { s.cfg = { ...s.cfg, realPace: v }; this.save(); }), toggle('裁判语音', '', s.voice, (v) => { s.voice = v; this.save(); }), toggle('图传画面效果', '镜头畸变、噪点和受击干扰', s.link, (v) => { s.link = v; this.save(); })];
  }
}

/** 结算时另一方的状态：voted 我已同意，asked 对方已同意，gone 对方走了，quick 是匹配来的 */
export interface AfterState { voted: boolean; asked: boolean; gone: boolean; quick: boolean; /** 等级分变化，没有就留空 */ rated: string }

export function resultCard(m: Meta, team: number, hooks: { again(): void; next(): void; quit(): void }, st: AfterState): HTMLElement {
  const f = m.final!, win = team >= 0 ? (f.winner === -1 ? '平局' : f.winner === team ? '胜利' : '落败') : f.winner === -1 ? '平局' : f.winner ? '蓝方胜' : '红方胜'; const c = el('section', `result ${f.winner === 0 ? 'w0' : f.winner === 1 ? 'w1' : ''}`); c.append(el('h2', '', win), el('p', 'sub', f.reason));
  const t = el('table'); t.append(el('thead', '', el('tr', '', el('th', '', ''), ...m.players.map((p, i) => el('th', `t${i}`, p.name))))); const b = el('tbody'); const sum = (k: 'dealt' | 'shots' | 'hits' | 'healed', i: number) => m.results.reduce((s, r) => s + r[k][i], 0); const row = (l: string, g: (i: 0 | 1) => string) => b.append(el('tr', '', el('td', '', l), el('td', '', g(0)), el('td', '', g(1))));
  m.results.forEach((r, i) => row(m.results.length > 1 ? `第 ${i + 1} 局剩余血量` : '剩余血量', (j) => String(r.hp[j]))); row('造成伤害', (i) => String(sum('dealt', i))); if (m.cfg.rule === '2027') row('命中回血', (i) => String(sum('healed', i))); row('发弹 / 命中', (i) => `${sum('shots', i)} / ${sum('hits', i)}`); row('命中率', (i) => (sum('shots', i) ? `${Math.round((sum('hits', i) / sum('shots', i)) * 100)}%` : '—')); t.append(b); c.append(t);
  const act = el('div', 'acts'), foe = team >= 0 ? m.players[1 - team].name : '', say = (s: string) => { const p = el('p', 'note', s); p.setAttribute('role', 'status'); c.append(p); };
  if (st.rated) c.append(el('p', 'rated', st.rated));
  if (team >= 0) {
    if (st.gone) { say(`${foe}已经离开。`); act.append(st.quick ? button('换个对手', 'go', hooks.next) : button('回房间等人', 'go', hooks.again)); }
    else if (st.voted) say(`等${foe}同意，同意后马上开打。`);
    else { if (st.asked) say(`${foe}想再来一场。`); act.append(button(st.asked ? '同意，再来一场' : '再来一场', 'go', hooks.again)); }
    if (st.quick && !st.gone) act.append(button('换个对手', 'sec', hooks.next));
  }
  act.append(button('回主菜单', 'link', hooks.quit)); c.append(act); return c;
}
