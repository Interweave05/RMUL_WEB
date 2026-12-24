/** 快捷短语：开赛前和结束后发一句 GLHF、GG 之类的。只能从固定的几句里选 */
import { SAY_GAP, SAYS } from '../../shared/protocol.ts';
import { t, tr } from '../i18n.ts';
import { button, el } from './dom.ts';

/** 横幅停留多久、收回去要多久，毫秒。和 style.css 里的动画对应 */
const STAY = 2600, LEAVE = 260;

export class ChatBox {
  /** 房间面板、局间整备和结算画面共用这一块，哪里要用就挂到哪里，记录不会丢 */ root = el('div', 'chat'); /** 比赛画面里锁着鼠标，改成按数字键 */ bar = el('div', 'saybar');
  /** 大字横幅，盖在所有画面最上面：红方从左边砸进来，蓝方从右边 */ shouts = el('div', 'shouts'); private slab: [HTMLElement | null, HTMLElement | null] = [null, null];
  private lines = el('div', 'lines'); private chips = el('div', 'chips'); private ids: readonly number[] = []; private until = 0; private send: (i: number) => void;
  constructor(send: (i: number) => void) {
    this.send = send; this.shouts.setAttribute('aria-live', 'polite'); this.chips.setAttribute('role', 'group'); this.chips.setAttribute('aria-label', t('快捷短语')); this.root.append(this.chips, this.lines); this.root.hidden = this.bar.hidden = true;
  }
  /** 现在能发哪些，要不要显示按键条。每帧都会调用，没变化就不动 */
  offer(ids: readonly number[], bar: boolean): void {
    const show = bar && ids.length > 0; if (this.bar.hidden === show) this.bar.hidden = !show; if (ids === this.ids) return; this.ids = ids;
    this.chips.replaceChildren(...ids.map((i) => button(tr(SAYS[i]), '', () => this.say(i)))); this.bar.replaceChildren(el('b', '', t('按数字键发消息')), ...ids.map((i, n) => el('span', '', el('kbd', '', String(n + 1)), tr(SAYS[i])))); this.fresh();
  }
  /** 按了第 n 个数字键，返回有没有用上 */
  press(n: number): boolean { if (this.bar.hidden || !(n in this.ids)) return false; this.say(this.ids[n]); return true; }
  add(name: string, team: 0 | 1, i: number): void { const text = tr(SAYS[i]); this.lines.append(el('p', `t${team}`, el('b', '', name), el('span', '', text))); while (this.lines.children.length > 3) this.lines.firstChild!.remove(); this.fresh(); this.shout(name, team, text); }
  clear(): void { this.lines.replaceChildren(); this.shouts.replaceChildren(); this.fresh(); }
  private shout(name: string, team: 0 | 1, text: string): void {
    this.slab[team]?.remove(); const e = el('div', `shout t${team}`, el('div', 'slab', el('small', '', name), el('strong', '', text)));
    // 碎片从斜边往外飞
    for (let k = 0; k < 12; k++) { const s = el('i'), a = (Math.random() - 0.5) * 2.2, d = 60 + Math.random() * 190; s.style.cssText = `--x:${(Math.cos(a) * d * (team ? -1 : 1)).toFixed(0)}px;--y:${(Math.sin(a) * d).toFixed(0)}px;--r:${(Math.random() * 720 - 360).toFixed(0)}deg;top:${(15 + Math.random() * 70).toFixed(0)}%;width:${(5 + Math.random() * 13).toFixed(0)}px`; e.append(s); }
    this.slab[team] = e; this.shouts.append(e); setTimeout(() => e.classList.add('out'), STAY); setTimeout(() => e.remove(), STAY + LEAVE);
  }
  /** 发完停一会儿才能发下一条，期间刚发的那句保持高亮 */
  private say(i: number): void {
    const now = performance.now(); if (now < this.until) return; this.until = now + SAY_GAP; this.send(i); const n = this.ids.indexOf(i), hit = [this.chips.children[n], this.bar.children[n + 1]];
    const busy = (on: boolean) => { for (const e of [this.chips, this.bar]) e.classList.toggle('busy', on); for (const e of hit) e?.classList.toggle('sent', on); }; busy(true); setTimeout(() => busy(false), SAY_GAP);
  }
  private fresh(): void { this.root.hidden = !this.ids.length && !this.lines.children.length; }
}
