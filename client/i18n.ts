/**
 * 多语言。界面文字拿中文原文当键：t('还剩 {0} 局', n)，词典里没有就显示中文。
 * 加一种语言：照 lang/en.ts 写一份词典，在 LANGS 里登记。tests/i18n.test.ts 会检查有没有漏翻、占位符对不对。
 * 换语言要刷新页面，所以模块最外层的常量也可以直接用 t()。
 */
import { EN } from './lang/en.ts';

export type Lang = 'zh' | 'en';
/** name 用这种语言自己的写法；file 是说明页等静态文件的后缀 */
export const LANGS: Record<Lang, { name: string; tag: string; file: string; dict: Record<string, string> | null }> = {
  zh: { name: '中文', tag: 'zh-CN', file: '', dict: null },
  en: { name: 'English', tag: 'en', file: '.en', dict: EN },
};
const KEY = 'rm-lang', isLang = (v: unknown): v is Lang => typeof v === 'string' && Object.hasOwn(LANGS, v);
/** 网址里的 ?lang= 优先，其次是上次选的，再按浏览器的语言偏好挑第一个有的，都没有就用英文 */
export function pickLang(query: string | null, saved: string | null, prefs: readonly string[]): Lang {
  if (isLang(query)) return query; if (isLang(saved)) return saved; for (const p of prefs) { const l = p.toLowerCase().split('-')[0]; if (isLang(l)) return l; } return 'en';
}
/** 测试里没有浏览器，或者只有几样假的 */
const web = typeof location !== 'undefined' && typeof document !== 'undefined' && !!document.documentElement;
function detect(): Lang {
  if (!web) return 'zh';
  let saved: string | null = null; try { saved = localStorage.getItem(KEY); } catch { /* 存储被禁用 */ } const q = new URLSearchParams(location.search).get('lang'), l = pickLang(q, saved, navigator.languages ?? [navigator.language]);
  if (isLang(q) && q !== saved) try { localStorage.setItem(KEY, q); } catch { /* 同上 */ } return l;
}
export let lang: Lang = detect();
/** 只给测试用；页面上换语言用 changeLang */
export const setLang = (l: Lang): void => { lang = l; };
export function changeLang(l: Lang): void {
  try { localStorage.setItem(KEY, l); } catch { /* 存不了就只靠网址 */ } const u = new URL(location.href); u.searchParams.delete('lang'); let ok = false; try { ok = localStorage.getItem(KEY) === l; } catch { /* 同上 */ } if (!ok) u.searchParams.set('lang', l); if (u.href === location.href) location.reload(); else location.replace(u);
}

/** 填占位符。{0} 直接填，{0|round|rounds} 按数字是不是 1 选单复数 */
const fill = (s: string, a: readonly (string | number)[]): string => s.replace(/\{(\d)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, i: string, one?: string, many?: string) => (one === undefined ? String(a[+i]) : +a[+i] === 1 ? one : many!));
export function t(zh: string, ...a: (string | number)[]): string { return fill(LANGS[lang].dict?.[zh] ?? zh, a); }

/** 服务器和共用代码发来的都是中文成品，带数字的按这几个模板认 */
export const TEMPLATES = ['大比分 {0} : {1}', '大比分 {0} : {1}，平局', '比分相同，局均净胜剩余血量 {0}'];
const RE = TEMPLATES.map((k): [string, RegExp] => [k, new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '([\\d.]+)')}$`)]);
/** 翻译现成的中文句子，不认识的原样返回 */
export function tr(text: string): string {
  const d = LANGS[lang].dict; if (!d || !text) return text; if (Object.hasOwn(d, text)) return d[text]; for (const [k, re] of RE) { const m = re.exec(text); if (m) return t(k, ...m.slice(1)); } return text;
}
/** 日期，不是今年的带上年份 */
export function dateText(date: string, year = new Date().getFullYear()): string {
  const [y, m, d] = date.split('-').map(Number); if (lang === 'zh') return `${y === year ? '' : `${y} 年 `}${m} 月 ${d} 日`;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LANGS[lang].tag, { timeZone: 'UTC', month: 'long', day: 'numeric', year: y === year ? undefined : 'numeric' });
}
if (web) { document.documentElement.lang = LANGS[lang].tag; document.title = t('步兵对抗赛 1V1'); }
