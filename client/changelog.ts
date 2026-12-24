/**
 * 更新日志。发新版时在最上面加一条，n 比上一条大 1，只写玩家看得到的变化，中英文都要写。
 * 浏览器记住看到第几条、上次什么时候来，回来时把没看过的列出来。只存在本机，不上传。
 */
import { lang, t } from './i18n.ts';

interface Text { title: string; items: string[] }
export interface Entry extends Text { n: number; date: string; /** 其他语言的说法，每条都要写 */ en: Text }
/** 当前语言的标题和内容 */
export const entryText = (e: Entry): Text => (lang === 'zh' ? e : e[lang]);
export const CHANGELOG: Entry[] = [
  { n: 12, date: '2026-12-25', title: '快捷短语更显眼', items: ['发出的短语会变成大字横幅，红方从左边、蓝方从右边砸进来，还有音效。', '比赛画面里的发送栏放大了，数字键更好认，刚发的那句会高亮。'],
    en: { title: 'Bolder quick chat', items: ['Phrases now slam in as big banners with sound, Red from the left and Blue from the right.', 'The chat bar on the match screen is larger with clearer number keys, and the phrase you just sent lights up.'] } },
  { n: 11, date: '2026-12-25', title: '开发者标记', items: ['名字后面带“开发者”的是本站开发者，这个标记只能由服务器添加，改昵称冒充不了。', '“排行”页最下面能看到自己的编号，联系管理员时报这个。'],
    en: { title: 'Developer badge', items: ['“Developer” after a name marks a developer of this site. Only the server can add it, so nobody gets it by changing their name.', 'Your ID is at the bottom of the Ranks page. Mention it when you contact an admin.'] } },
  { n: 10, date: '2026-12-25', title: '请使用文明昵称', items: ['昵称违规的玩家会被警告，两个排行榜的成绩都会清空，换一个文明的昵称才能继续匹配。'],
    en: { title: 'Please use respectful names', items: ['Players with offensive names get a warning and lose their record on both leaderboards. They need a respectful name to keep matching.'] } },
  { n: 9, date: '2026-12-24', title: '两个排行榜、快捷短语、英文界面', items: ['排行榜按用不用自瞄分成两个，分数各算各的。以前的成绩都在“使用自瞄”榜里，“不使用自瞄”榜从零开始。', '联机时，开赛前和结束后可以发 GLHF、GG 之类的短语。比赛画面里按数字键，菜单里点按钮。', '界面支持英文，第一次来会按浏览器的语言显示，在主菜单右上角或“设置”里切换。'],
    en: { title: 'Two leaderboards, quick chat, English', items: ['The leaderboard is now split by auto-aim, each with its own rating. Past results are all on the “Auto-aim on” board. “Auto-aim off” starts from zero.', 'Online, you can send phrases like GLHF and GG before and after a match. Press a number key on the match screen, or click a button in the menus.', 'The interface is now available in English. It follows your browser language on your first visit. Switch at the top right of the main menu or in Settings.'] } },
  { n: 8, date: '2026-12-24', title: '装甲板判定修正', items: ['修好了点射打中却不计伤的问题：每次重新按下开火，第二发常常白打，手瞄点射最多会丢近三成伤害。', '角度太斜，或者贴得太近、枪口压不到装甲板时，画面会直接说明原因。按规则手册，弹丸垂直于板面的速度超过 12 m/s 才计伤。', '云台能多低头 2 度，贴近时更容易打到；对着小陀螺打，少量该算没算的命中也修好了。', '自瞄在对手斜对着你时不再舍不得开火。'],
    en: { title: 'Armor hit detection fixed', items: ['Fixed shots that hit armor without dealing damage: every time you pressed fire again, the second shot was often wasted. Short bursts could lose almost 30% of their damage.', 'When the angle is too steep, or you are too close to lower the barrel onto the armor, the screen now tells you why. By the rulebook, a projectile only counts if its speed perpendicular to the plate is above 12 m/s.', 'The gimbal can look 2° further down, so close targets are easier to hit. A few missed detections on spinning targets are fixed too.', 'Auto-aim no longer holds fire when the opponent stands at an angle to you.'] } },
  { n: 7, date: '2026-12-24', title: '匹配可以选用不用自瞄', items: ['在线匹配前先选“使用”或“不使用”自瞄，只会匹配到选择相同的人。', '选了不使用，双方都不能用自瞄，自己接入的也不行。', '另一边有人在等时，排队页会提示，可以直接换过去。'],
    en: { title: 'Choose auto-aim on or off before matching', items: ['Pick On or Off before a quick match. You only meet players who picked the same.', 'With Off, neither side can use auto-aim, including your own program.', 'If someone is waiting on the other side, the queue page tells you and you can switch over.'] } },
  { n: 6, date: '2026-12-24', title: '排行榜', items: ['在线匹配开始计等级分，打满 5 局上榜，中途退出算输。', '成绩跟着浏览器走，清除网站数据后从头开始。', '名字旁标“自接自瞄”的，用的是自己接入的自瞄算法。', '游戏开源了，源码链接在“致谢”里。'],
    en: { title: 'Leaderboard', items: ['Quick matches now count towards a rating. Play 5 matches to get listed. Leaving early counts as a loss.', 'Your record belongs to this browser. Clearing site data starts you over.', '“Own auto-aim” next to a name means that player uses an algorithm they plugged in themselves.', 'The game is open source. The link is under Credits.'] } },
  { n: 5, date: '2026-12-24', title: '用自己写的自瞄', items: ['可以在网页里写 JavaScript 脚本，也可以连自己电脑上的程序，语言不限。代码只在你的电脑上运行，不会上传。', '打开“全自动”后，走位和小陀螺也能交给程序。', '入口在“整备”和“训练”里，附示例和接口说明。'],
    en: { title: 'Bring your own auto-aim', items: ['Write a JavaScript script on the page, or connect a program on your computer in any language. Code only runs on your computer and is never uploaded.', 'Turn on Full auto to let the program drive and spin as well.', 'Find it under Setup or Training, with an example and API docs.'] } },
  { n: 4, date: '2026-12-24', title: '更新日志', items: ['隔一段时间再来，主菜单会告诉你这段时间更新了什么。以前的更新也能在这里翻到。'],
    en: { title: 'Changelog', items: ['When you come back after a while, the main menu tells you what changed. Older updates are listed here too.'] } },
  { n: 3, date: '2026-12-23', title: '在线匹配和打靶训练', items: ['在线匹配：排队时可以先打人机或练靶，找到对手自动切过去。', '打靶训练：六种靶车动作，手动和自瞄分开统计命中率。', '灵敏度和 CS2 用同一套算法，直接填你在 CS2 里的数值。', '修好了联机打完后“再来一场”卡住的问题。'],
    en: { title: 'Quick match and target practice', items: ['Quick match: play against AI or practice while you queue. You are moved over when an opponent is found.', 'Target practice: six target drills, with separate accuracy for manual and auto-aim.', 'Sensitivity uses the same formula as CS2. Just enter your CS2 value.', 'Fixed “Rematch” getting stuck after an online match.'] } },
  { n: 2, date: '2026-12-23', title: '自瞄更接近真车', items: ['自瞄有了识别延迟、误差和视野限制，对手急停变向时容易打空。四项参数可以自己调。', '高难度 AI 会变向躲自瞄，四档难度重新调过。'],
    en: { title: 'More realistic auto-aim', items: ['Auto-aim now has detection delay, error and a limited field of view, so it can miss when the opponent changes direction sharply. You can tune all four values.', 'Harder AIs change direction to dodge auto-aim. All four levels are rebalanced.'] } },
  { n: 1, date: '2026-12-23', title: '第一版', items: ['按 2027 赛季规则的 1V1 步兵对抗，可以打四档难度的人机，也可以发链接和朋友联机。'],
    en: { title: 'First release', items: ['1v1 infantry duels under the 2027 season rules. Fight four levels of AI, or send a link to play with a friend.'] } },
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
  get heading(): string { return this.days ? t('你离开的 {0} 天里更新了', this.days) : t('上次来之后更新了'); }
}
export function openNews(known: boolean): News { let s: Storage | null = null; try { s = localStorage; } catch { /* 存储被禁用 */ } const n = new News(s, known); document.addEventListener('visibilitychange', () => { if (document.hidden) n.touch(); }); addEventListener('pagehide', () => n.touch()); return n; }
