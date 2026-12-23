/** 训练时右侧的成绩面板 */
import { DRILLS, type TrainConfig, type TrainStats, type Tally } from '../../shared/training.ts';
import { el } from './dom.ts';

const pct = (t: Tally) => (t.shots ? `${Math.round((t.hits / t.shots) * 100)}%` : '—');
export class TrainHud {
  root = el('aside', 'train'); private name = el('b'); private sub = el('span'); private big = el('strong'); private rows = el('dl'); private last = '';
  constructor() { this.root.hidden = true; this.root.append(el('header', '', this.name, this.sub), el('div', 'now', this.big, el('span', '', '最近 20 发命中率')), this.rows, el('p', '', ...['1–6 动作', '[ ] 灵敏度', 'R 清零'].map((t) => el('span', '', t)))); }
  update(c: TrainConfig, s: TrainStats, sens: number): void {
    const over = s.over, sec = (v: number | null) => (v === null ? '—' : `${v.toFixed(2)} 秒`);
    const rows: [string, string][] = [['手动', s.hand.shots ? `${s.hand.hits} / ${s.hand.shots}　${pct(s.hand)}` : '—'], ['自瞄', s.auto.shots ? `${s.auto.hits} / ${s.auto.shots}　${pct(s.auto)}` : '—'],
      ...(c.drill === 'flick' ? ([['命中', `${s.flicks} 次`], ['平均用时', sec(s.flickTime)], ['首发偏差', over === null ? '—' : Math.abs(over) < 0.3 ? '基本准' : `${over > 0 ? '甩过' : '不够'} ${Math.abs(over).toFixed(1)}°`]] as [string, string][]) : ([['击毁', `${s.kills} 台`], ['平均用时', sec(s.killTime)]] as [string, string][])), ['灵敏度', String(sens)]];
    const key = JSON.stringify([c, rows, s.recent]); if (key === this.last) return; this.last = key;
    this.name.textContent = DRILLS[c.drill].name; this.sub.textContent = `${c.dist} 米`; this.big.textContent = s.recent === null ? '—' : `${Math.round(s.recent * 100)}%`; this.rows.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v)]));
  }
}
