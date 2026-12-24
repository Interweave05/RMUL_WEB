/** 训练时右侧的成绩面板 */
import { DRILLS, type TrainConfig, type TrainStats, type Tally } from '../../shared/training.ts';
import { el } from './dom.ts';
import { t, tr } from '../i18n.ts';

const pct = (t: Tally) => (t.shots ? `${Math.round((t.hits / t.shots) * 100)}%` : '—');
export class TrainHud {
  root = el('aside', 'train'); private name = el('b'); private sub = el('span'); private big = el('strong'); private rows = el('dl'); private last = '';
  constructor() { this.root.hidden = true; this.root.append(el('header', '', this.name, this.sub), el('div', 'now', this.big, el('span', '', t('最近 20 发命中率'))), this.rows, el('p', '', ...[t('1–6 动作'), t('[ ] 灵敏度'), t('R 清零')].map((t) => el('span', '', t)))); }
  update(c: TrainConfig, s: TrainStats, sens: number): void {
    const over = s.over, sec = (v: number | null) => (v === null ? '—' : t('{0} 秒', v.toFixed(2)));
    const rows: [string, string][] = [[t('手动'), s.hand.shots ? `${s.hand.hits} / ${s.hand.shots}　${pct(s.hand)}` : '—'], [t('自瞄'), s.auto.shots ? `${s.auto.hits} / ${s.auto.shots}　${pct(s.auto)}` : '—'],
      ...(c.drill === 'flick' ? ([[t('命中'), t('{0} 次', s.flicks)], [t('平均用时'), sec(s.flickTime)], [t('首发偏差'), over === null ? '—' : Math.abs(over) < 0.3 ? t('基本准') : `${over > 0 ? t('甩过') : t('不够')} ${Math.abs(over).toFixed(1)}°`]] as [string, string][]) : ([[t('击毁'), t('{0} 台', s.kills)], [t('平均用时'), sec(s.killTime)]] as [string, string][])), [t('灵敏度'), String(sens)]];
    const key = JSON.stringify([c, rows, s.recent]); if (key === this.last) return; this.last = key;
    this.name.textContent = tr(DRILLS[c.drill].name); this.sub.textContent = t('{0} 米', c.dist); this.big.textContent = s.recent === null ? '—' : `${Math.round(s.recent * 100)}%`; this.rows.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v)]));
  }
}
