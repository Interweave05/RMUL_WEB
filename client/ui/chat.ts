/** 快捷短语：开赛前和结束后发一句 GLHF、GG 之类的。只能从固定的几句里选 */
import { SAY_GAP, SAYS } from '../../shared/protocol.ts';
import { t, tr } from '../i18n.ts';
import { button, el } from './dom.ts';

export class ChatBox {
  /** 房间面板、局间整备和结算画面共用这一块，哪里要用就挂到哪里，记录不会丢 */ root = el('div', 'chat'); /** 比赛画面里锁着鼠标，改成按数字键 */ bar = el('div', 'saybar');
  private lines = el('div', 'lines'); private chips = el('div', 'chips'); private ids: readonly number[] = []; private until = 0; private send: (i: number) => void;
  constructor(send: (i: number) => void) {
    this.send = send; this.lines.setAttribute('role', 'log'); this.chips.setAttribute('role', 'group'); this.chips.setAttribute('aria-label', t('快捷短语')); this.root.append(this.lines, this.chips); this.root.hidden = this.bar.hidden = true;
  }
  /** 现在能发哪些，要不要显示按键条。每帧都会调用，没变化就不动 */
  offer(ids: readonly number[], bar: boolean): void {
    const show = bar && ids.length > 0; if (this.bar.hidden === show) this.bar.hidden = !show; if (ids === this.ids) return; this.ids = ids;
    this.chips.replaceChildren(...ids.map((i) => button(tr(SAYS[i]), '', () => this.say(i)))); this.bar.replaceChildren(...ids.map((i, n) => el('span', '', el('kbd', '', String(n + 1)), tr(SAYS[i])))); this.fresh();
  }
  /** 按了第 n 个数字键，返回有没有用上 */
  press(n: number): boolean { if (this.bar.hidden || !(n in this.ids)) return false; this.say(this.ids[n]); return true; }
  add(name: string, team: 0 | 1, i: number): void { this.lines.append(el('p', `t${team}`, el('b', '', name), el('span', '', tr(SAYS[i])))); while (this.lines.children.length > 3) this.lines.firstChild!.remove(); this.fresh(); }
  clear(): void { this.lines.replaceChildren(); this.fresh(); }
  private say(i: number): void {
    const now = performance.now(); if (now < this.until) return; this.until = now + SAY_GAP; this.send(i); const busy = (on: boolean) => { for (const e of [this.chips, this.bar]) e.classList.toggle('busy', on); }; busy(true); setTimeout(() => busy(false), SAY_GAP);
  }
  /** 这一块现在看不看得见。菜单收起来以后它可能还挂在里面 */
  get shown(): boolean { return this.root.isConnected && !this.root.closest('[hidden]'); }
  private fresh(): void { this.root.hidden = !this.ids.length && !this.lines.children.length; }
}
