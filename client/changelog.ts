/**
 * 更新日志。发新版时在最上面加一条，n 比上一条大 1，只写玩家看得到的变化。
 * 浏览器记住看到第几条、上次什么时候来，回来时把没看过的列出来。只存在本机，不上传。
 */
export interface Entry { n: number; date: string; title: string; items: string[] }
export const CHANGELOG: Entry[] = [
  { n: 6, date: '2026-12-24', title: '排行榜', items: ['在线匹配开始计等级分，打满 5 局上榜，中途退出算输。', '成绩跟着浏览器走，清除网站数据后从头开始。', '名字旁标“自接自瞄”的，用的是自己接入的自瞄算法。', '游戏开源了，源码链接在“致谢”里。'] },
  { n: 5, date: '2026-12-24', title: '用自己写的自瞄', items: ['可以在网页里写 JavaScript 脚本，也可以连自己电脑上的程序，语言不限。代码只在你的电脑上运行，不会上传。', '打开“全自动”后，走位和小陀螺也能交给程序。', '入口在“整备”和“训练”里，附示例和接口说明。'] },
  { n: 4, date: '2026-12-24', title: '更新日志', items: ['隔一段时间再来，主菜单会告诉你这段时间更新了什么。以前的更新也能在这里翻到。'] },
  { n: 3, date: '2026-12-23', title: '在线匹配和打靶训练', items: ['在线匹配：排队时可以先打人机或练靶，找到对手自动切过去。', '打靶训练：六种靶车动作，手动和自瞄分开统计命中率。', '灵敏度和 CS2 用同一套算法，直接填你在 CS2 里的数值。', '修好了联机打完后“再来一场”卡住的问题。'] },
  { n: 2, date: '2026-12-23', title: '自瞄更接近真车', items: ['自瞄有了识别延迟、误差和视野限制，对手急停变向时容易打空。四项参数可以自己调。', '高难度 AI 会变向躲自瞄，四档难度重新调过。'] },
  { n: 1, date: '2026-12-23', title: '第一版', items: ['按 2027 赛季规则的 1V1 步兵对抗，可以打四档难度的人机，也可以发链接和朋友联机。'] },
];
/** 更新日志上线前就来过的人，看到的最后一版 */
const BEFORE = 3, KEY = 'rm-news', DAY = 86_400_000;
type Store = Pick<Storage, 'getItem' | 'setItem'>;

export class News {
  /** 上次来之后新出的，新的在前；第一次来的人没有 */ readonly fresh: Entry[]; /** 离开了几天，按日期算；不知道时为 0 */ readonly days: number; private seen: number; private store: Store | null;
  /** known：这个浏览器以前来过，但还没有记录 */
  constructor(store: Store | null, known: boolean, now = Date.now(), all = CHANGELOG) {
    this.store = store; const top = all[0].n; let old: { seen?: unknown; at?: unknown } = {}; try { old = (JSON.parse(store?.getItem(KEY) ?? '{}') as typeof old) ?? {}; } catch { /* 坏了就当没有 */ }
    this.seen = typeof old.seen === 'number' ? old.seen : known ? BEFORE : top; this.fresh = all.filter((e) => e.n > this.seen);
    const day = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; }; this.days = typeof old.at === 'number' ? Math.max(0, day(now) - day(old.at)) : 0; this.touch(now);
  }
  /** 记下最近一次在看页面的时间 */
  touch(now = Date.now()): void { try { this.store?.setItem(KEY, JSON.stringify({ seen: this.seen, at: now })); } catch { /* 存不了就算了 */ } }
  /** 看过了，下次不再提示 */
  read(): void { this.seen = Math.max(this.seen, ...this.fresh.map((e) => e.n)); this.touch(); }
  get heading(): string { return this.days ? `你离开的 ${this.days} 天里更新了` : '上次来之后更新了'; }
}
export const dayText = (date: string, year = new Date().getFullYear()): string => { const [y, m, d] = date.split('-').map(Number); return `${y === year ? '' : `${y} 年 `}${m} 月 ${d} 日`; };
export function openNews(known: boolean): News { let s: Storage | null = null; try { s = localStorage; } catch { /* 存储被禁用 */ } const n = new News(s, known); document.addEventListener('visibilitychange', () => { if (document.hidden) n.touch(); }); addEventListener('pagehide', () => n.touch()); return n; }
