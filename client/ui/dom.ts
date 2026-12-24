import { t } from '../i18n.ts';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: (Node | string)[]): HTMLElementTagNameMap[K] { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }
export function button(label: string, cls: string, on: () => void): HTMLButtonElement { const b = el('button', cls, label); b.type = 'button'; b.onclick = on; return b; }
export function seg<T extends string | number>(label: string, opts: [T, string][], value: T, on: (v: T) => void): HTMLElement {
  const g = el('div', 'seg'); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', label);
  for (const [v, t] of opts) { const b = button(t, '', () => { g.querySelectorAll('button').forEach((q) => q.setAttribute('aria-checked', String(q === b))); on(v); }); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(v === value)); g.append(b); }
  return el('div', 'row', el('span', 'lab', label), g);
}
export function toggle(label: string, hint: string, value: boolean, on: (v: boolean) => void): HTMLElement { const i = el('input'); i.type = 'checkbox'; i.checked = value; i.onchange = () => on(i.checked); const t = el('span', 'txt', el('b', '', label)); if (hint) t.append(el('small', '', hint)); return el('label', 'tog', t, i, el('i', 'sw')); }
/** 滑块加数字框：滑块管常用范围，数字框可以输入更精确或更大的值 */
export function fineSlider(label: string, min: number, max: number, step: number, value: number, hard: [number, number], on: (v: number) => void): HTMLElement {
  const i = el('input'), n = el('input', 'text num'); i.type = 'range'; i.min = String(min); i.max = String(max); i.step = String(step); i.setAttribute('aria-label', label); n.type = 'number'; n.min = String(hard[0]); n.max = String(hard[1]); n.step = String(step); n.setAttribute('aria-label', t('{0}数值', label));
  const fill = (v: number) => { i.value = String(v); i.style.setProperty('--p', `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%`); }; fill(value); n.value = String(value);
  i.oninput = () => { const v = +i.value; n.value = String(v); fill(v); on(v); }; n.oninput = () => { const v = +n.value; if (v >= hard[0] && v <= hard[1]) { fill(v); on(v); } }; n.onchange = () => { const v = Math.min(hard[1], Math.max(hard[0], +n.value || value)); n.value = String(v); fill(v); on(v); };
  return el('div', 'row sl', el('span', 'lab', label), i, n);
}
export function slider(label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, on: (v: number) => void): HTMLElement { const i = el('input'); i.type = 'range'; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(value); i.setAttribute('aria-label', label); const o = el('output', '', fmt(value)); const fill = () => i.style.setProperty('--p', `${((+i.value - min) / (max - min)) * 100}%`); fill(); i.oninput = () => { o.textContent = fmt(+i.value); fill(); on(+i.value); }; return el('div', 'row sl', el('span', 'lab', label), i, o); }
/** 名字，开发者后面带标记 */
export function nameTag(name: string, dev?: boolean): (Node | string)[] { return dev ? [name, el('i', 'dev', t('开发者'))] : [name]; }
