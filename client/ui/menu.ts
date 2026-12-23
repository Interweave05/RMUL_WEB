import { LEVELS, type Level } from '../../shared/ai.ts';
import type { MatchConfig, Meta } from '../../shared/match.ts';
import type { RemoteSession } from '../session.ts';
import { button, el, seg, slider, toggle } from './dom.ts';
import { saveSettings, type Settings } from './settings.ts';
import { aimPanel, describeVision } from './aimpanel.ts';

export interface MenuHooks { startBot(): void; create(): void; join(code: string): void; apply(): void; leaveRoom(): void; ready(on: boolean): void; loadChanged(): void }
type Tab = 'bot' | 'net' | 'load' | 'set';

/** 弹速越靠近上限，散布越可能让某一发超过 25 m/s */
export function overspeedChance(m: number, shots: number): number { const z = (25 - m) / 0.2; if (z > 3) return 0; const t = 1 / (1 + 0.2316419 * z), p = Math.exp((-z * z) / 2) * 0.39894228 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return 1 - (1 - p) ** shots; }

export class Menu {
  root = el('section', 'menu'); private body = el('div', 'panel'); private tabs = el('nav', 'tabs'); private s: Settings; private h: MenuHooks; private tab: Tab = 'bot'; private error = el('p', 'error'); room: RemoteSession | null = null; private mine = false;
  constructor(s: Settings, h: MenuHooks) {
    this.s = s; this.h = h; this.error.setAttribute('role', 'alert');
    this.root.append(el('header', '', el('h1', '', '步兵对抗赛'), el('p', 'sub', '5 × 5 米场地，两分钟，200 血量。打空对方血条，或在哨响时剩得更多。')), this.tabs, this.body, this.error); this.show('bot');
  }
  private save(): void { saveSettings(this.s); this.h.apply(); }
  show(tab: Tab): void {
    this.tab = tab; this.error.textContent = ''; this.tabs.replaceChildren(); const T: [Tab, string][] = [['bot', '人机'], ['net', '联机'], ['load', '整备'], ['set', '设置']];
    for (const [t, l] of T) { const b = button(l, '', () => this.show(t)); b.setAttribute('aria-current', String(t === tab)); this.tabs.append(b); }
    this.body.replaceChildren(...(tab === 'bot' ? this.bot() : tab === 'net' ? this.net() : tab === 'load' ? this.loadout() : this.settings()));
  }
  fail(m: string): void { this.error.textContent = m; }
  setRoom(r: RemoteSession | null): void { this.room = r; this.mine = false; this.show('net'); }
  refreshRoom(): void { if (this.room && this.tab === 'net') this.show('net'); }

  private cfgRows(): HTMLElement[] {
    const c = this.s.cfg, set = (p: Partial<MatchConfig>) => { this.s.cfg = { ...this.s.cfg, ...p }; this.save(); };
    const tune = button('调参数', 'link tune', () => this.body.replaceChildren(...aimPanel(this.s.cfg.vision, (v) => set({ vision: v }), () => this.show(this.tab)))); tune.hidden = !c.aimAssist;
    return [
      seg('赛制', [['BO1', '单局'], ['BO2', 'BO2 小组赛'], ['BO3', 'BO3 淘汰赛']], c.series, (v) => set({ series: v })),
      seg('规则', [['2027', '2027 命中回血'], ['2026', '2026 不回血']], c.rule, (v) => set({ rule: v })),
      toggle('只用第一视角', '和真实操作间一样，只能看图传', c.fpvOnly, (v) => set({ fpvOnly: v })),
      el('div', 'withlink', toggle('允许自瞄', '按住右键锁定装甲板', c.aimAssist, (v) => { set({ aimAssist: v }); tune.hidden = !v; }), tune),
    ];
  }
  private bot(): HTMLElement[] {
    const list = el('div', 'levels'); list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', '对手难度');
    for (const [id, l] of Object.entries(LEVELS) as [Level, (typeof LEVELS)[Level]][]) { const b = button('', '', () => { this.s.level = id; this.save(); list.querySelectorAll('button').forEach((q) => q.setAttribute('aria-checked', String(q === b))); }); b.append(el('b', '', l.name), el('span', '', l.desc)); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(this.s.level === id)); list.append(b); }
    return [list, seg('出场', [[0, '红方'], [1, '蓝方']], this.s.side, (v) => { this.s.side = v as 0 | 1; this.save(); }), ...this.cfgRows(), button('开始比赛', 'go', () => this.h.startBot())];
  }
  private nameRow(): HTMLElement { const i = el('input', 'text'); i.maxLength = 14; i.placeholder = '操作手名字'; i.value = this.s.name; i.setAttribute('aria-label', '操作手名字'); i.oninput = () => { this.s.name = i.value; saveSettings(this.s); }; return el('div', 'row', el('span', 'lab', '名字'), i); }
  private net(): HTMLElement[] {
    if (this.room) return this.roomView(this.room);
    const code = el('input', 'text code'); code.maxLength = 4; code.placeholder = '房间码'; code.autocapitalize = 'characters'; code.setAttribute('aria-label', '房间码'); code.oninput = () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); }; const go = () => (code.value.length === 4 ? this.h.join(code.value) : this.fail('房间码是 4 位字母或数字')); code.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    return [this.nameRow(), el('div', 'join', code, button('加入房间', 'sec', go)), el('div', 'or', '或者自己开一个'), ...this.cfgRows(), button('创建房间', 'go', () => this.h.create())];
  }
  private roomView(r: RemoteSession): HTMLElement[] {
    const m = r.meta; if (!r.code) return [el('p', 'wait', '正在连接…'), button('取消', 'sec', () => this.h.leaveRoom())];
    const localPage = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname), host = (localPage && r.lan[0]) || location.origin, // 公网域名打开时，邀请链接就用这个域名
      url = `${host}/?room=${r.code}`; const u = el('input', 'text url'); u.readOnly = true; u.value = url; u.setAttribute('aria-label', '邀请链接'); u.onclick = () => u.select();
    const cp = button('复制链接', 'sec', async () => { u.select(); try { await navigator.clipboard.writeText(url); } catch { document.execCommand('copy'); } cp.textContent = '已复制'; setTimeout(() => { cp.textContent = '复制链接'; }, 1600); });
    const seats = el('div', 'seats'); for (const i of [0, 1] as const) { const p = m?.players[i]; const has = p?.connected; seats.append(el('div', `seat t${i}${has ? '' : ' empty'}`, el('b', '', has ? p!.name : '等待对手'), el('span', '', has ? (p!.ready ? '已准备' : '整备中') : '把链接或房间码发过去'))); }
    const rows: HTMLElement[] = [el('div', 'roomcode', el('span', '', '房间码'), el('strong', '', r.code)), el('div', 'join', u, cp), seats]; if (localPage && r.lan.length > 1) rows.push(el('p', 'note', `这台电脑有多个网络地址，对方打不开时换这个：${r.lan.slice(1, 3).map((a) => a.replace('http://', '')).join('、')}`));
    if (m) rows.push(el('p', 'note', m.cfg.aimAssist ? `本房间自瞄：${describeVision(m.cfg.vision)}` : '本房间不允许自瞄'));
    if (r.team >= 0) { this.mine = m?.players[r.team as 0 | 1].ready ?? false; const b = button(this.mine ? '取消准备' : '准备', this.mine ? 'sec' : 'go', () => this.h.ready(!this.mine)); rows.push(b); } else rows.push(el('p', 'note', '座位已满，正在观战'));
    rows.push(button('离开房间', 'link', () => this.h.leaveRoom())); return rows;
  }
  loadout(): HTMLElement[] {
    const l = this.s.load, set = (p: object) => { this.s.load = { ...this.s.load, ...p }; this.save(); this.h.loadChanged(); }; const risk = el('p', 'note'); const upd = () => { const p = overspeedChance(this.s.load.muzzle, 100); risk.textContent = p < 0.001 ? '打 100 发几乎不会超速。' : `打 100 发，有 ${(p * 100).toFixed(p < 0.1 ? 1 : 0)}% 的概率至少一发超过 25 m/s，发射机构会锁 15 秒。`; risk.classList.toggle('bad', p > 0.05); }; upd();
    return [slider('摩擦轮弹速', 20, 24.9, 0.1, l.muzzle, (v) => `${v.toFixed(1)} m/s`, (v) => { set({ muzzle: v }); upd(); }), risk,
      toggle('热量闭环', '热量快到 80 时自动停火。关掉可以多打一发，代价是锁到热量归零', l.heatGuard, (v) => set({ heatGuard: v })), toggle('功率闭环', '限制底盘在 120 W 内。关掉起步更猛，缓冲能量耗尽会断电 5 秒', l.powerGuard, (v) => set({ powerGuard: v })), toggle('自瞄火控', '自瞄时按住左键，只在能打中的瞬间击发', this.s.gate, (v) => { this.s.gate = v; this.save(); })];
  }
  settings(): HTMLElement[] {
    const s = this.s; return [seg('画质', [['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '极致']], s.quality, (v) => { s.quality = v; this.save(); }), toggle('动态分辨率', '掉帧时自动降低渲染分辨率', s.dynamic, (v) => { s.dynamic = v; this.save(); }), slider('视野', 50, 85, 1, s.fov, (v) => `${v}°`, (v) => { s.fov = v; this.save(); }), slider('灵敏度', 0.2, 3, 0.05, s.sens, (v) => v.toFixed(2), (v) => { s.sens = v; this.save(); }), slider('音量', 0, 1, 0.05, s.volume, (v) => `${Math.round(v * 100)}%`, (v) => { s.volume = v; this.save(); }), toggle('完整自检', '按真实流程自检 15 秒，关掉只要 5 秒', s.cfg.realPace, (v) => { s.cfg = { ...s.cfg, realPace: v }; this.save(); }), toggle('裁判语音', '', s.voice, (v) => { s.voice = v; this.save(); }), toggle('图传画面效果', '镜头畸变、噪点和受击干扰', s.link, (v) => { s.link = v; this.save(); })];
  }
}

export function resultCard(m: Meta, team: number, hooks: { again(): void; quit(): void }, waiting: string): HTMLElement {
  const f = m.final!, win = team >= 0 ? (f.winner === -1 ? '平局' : f.winner === team ? '胜利' : '落败') : f.winner === -1 ? '平局' : f.winner ? '蓝方胜' : '红方胜'; const c = el('section', `result ${f.winner === 0 ? 'w0' : f.winner === 1 ? 'w1' : ''}`); c.append(el('h2', '', win), el('p', 'sub', f.reason));
  const t = el('table'); t.append(el('thead', '', el('tr', '', el('th', '', ''), ...m.players.map((p, i) => el('th', `t${i}`, p.name))))); const b = el('tbody'); const sum = (k: 'dealt' | 'shots' | 'hits' | 'healed', i: number) => m.results.reduce((s, r) => s + r[k][i], 0); const row = (l: string, g: (i: 0 | 1) => string) => b.append(el('tr', '', el('td', '', l), el('td', '', g(0)), el('td', '', g(1))));
  m.results.forEach((r, i) => row(m.results.length > 1 ? `第 ${i + 1} 局剩余血量` : '剩余血量', (j) => String(r.hp[j]))); row('造成伤害', (i) => String(sum('dealt', i))); if (m.cfg.rule === '2027') row('命中回血', (i) => String(sum('healed', i))); row('发弹 / 命中', (i) => `${sum('shots', i)} / ${sum('hits', i)}`); row('命中率', (i) => (sum('shots', i) ? `${Math.round((sum('hits', i) / sum('shots', i)) * 100)}%` : '—')); t.append(b); c.append(t);
  const act = el('div', 'acts'); if (team >= 0 || !waiting) act.append(button(waiting || '再来一场', waiting ? 'sec' : 'go', hooks.again)); act.append(button('回主菜单', 'link', hooks.quit)); c.append(act); return c;
}
