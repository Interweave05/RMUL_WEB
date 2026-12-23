/** 自瞄参数面板：四个滑块，加上按当前参数实时仿真出来的命中率 */
import { MOTIONS, shootRange } from '../../shared/range.ts';
import { DEFAULT_VISION, VISION_LIMITS, type VisionConfig } from '../../shared/vision.ts';
import { button, el, slider } from './dom.ts';

const ms = (v: number) => `${Math.round(v * 1000)} ms`;
export const describeVision = (v: VisionConfig): string => `延迟 ${ms(v.latency)}，误差 ${Math.round(v.noise * 1000)} mm，视野 ${Math.round(v.fov)}°，丢失超时 ${ms(v.timeout)}`;
const SHOW: (keyof typeof MOTIONS)[] = ['平移', '急停变向', '小陀螺'];
let job = 0;

export function aimPanel(v: VisionConfig, on: (v: VisionConfig) => void, back: () => void): HTMLElement[] {
  let cur = { ...v }; const cells = SHOW.map(() => el('strong', '', '…')), box = el('div', 'range', ...SHOW.map((n, i) => el('div', '', cells[i], el('span', '', n)))); let timer = 0;
  /** 分成小段算，不卡界面；参数又变了就作废重来 */
  const run = async () => {
    const id = ++job, sum = SHOW.map(() => ({ h: 0, n: 0 })); box.classList.add('busy');
    for (let s = 1; s <= 5; s++) for (let i = 0; i < SHOW.length; i++) { await new Promise((r) => setTimeout(r, 12)); if (id !== job || !box.isConnected) return; const q = shootRange(MOTIONS[SHOW[i]], 3, cur, s * 7, 10); sum[i].h += q.hits; sum[i].n += q.shots; if (s > 1) cells[i].textContent = sum[i].n ? `${Math.round((sum[i].h / sum[i].n) * 100)}%` : '不开火'; }
    box.classList.remove('busy');
  };
  const set = (p: Partial<VisionConfig>) => { cur = { ...cur, ...p }; on(cur); clearTimeout(timer); timer = window.setTimeout(run, 260); }; timer = window.setTimeout(run, 60);
  const row = (k: keyof VisionConfig, label: string, step: number, scale: number, fmt: (x: number) => string) => slider(label, VISION_LIMITS[k][0] * scale, VISION_LIMITS[k][1] * scale, step, Math.round(cur[k] * scale), (x) => fmt(x / scale), (x) => set({ [k]: x / scale }));
  return [
    el('div', 'subhead', el('b', '', '自瞄参数'), button('返回', 'link', back)),
    row('latency', '识别延迟', 5, 1000, ms), el('p', 'note', '从相机曝光到算出结果的时间。越大，对手变向时越容易打空'),
    row('noise', '识别误差', 1, 1000, (x) => `${Math.round(x * 1000)} mm`), el('p', 'note', '位置误差，朝向误差按每毫米 0.06° 一起变'),
    row('fov', '相机视野', 5, 1, (x) => `${Math.round(x)}°`), el('p', 'note', '对手在这个水平范围内才能识别到'),
    row('timeout', '丢失超时', 50, 1000, ms), el('p', 'note', '对手躲进掩体后，还按预测跟踪多久'),
    el('p', 'lab', '3 米外的命中率，按当前参数仿真'), box,
    button('恢复默认', 'sec', () => { cur = { ...DEFAULT_VISION }; on(cur); back(); }),
  ];
}
