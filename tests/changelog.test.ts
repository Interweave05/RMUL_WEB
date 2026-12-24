/** 更新日志：条目写法，以及回访的人能看到离开期间的更新 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHANGELOG, News, type Entry } from '../client/changelog.ts';
import { dateText } from '../client/i18n.ts';

const store = (v?: string) => { const m = new Map<string, string>(v === undefined ? [] : [['rm-news', v]]); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, x: string) => { m.set(k, x); } }; };
const at = (d: number, h = 12) => new Date(2026, 11, d, h).getTime(), E = (n: number): Entry => ({ n, date: '2026-12-01', title: `t${n}`, items: ['x'], en: { title: `t${n}`, items: ['x'] } }), ns = (x: News) => x.fresh.map((e) => e.n);

test('条目从新到旧，编号连续，日期有效，没有空内容', () => {
  CHANGELOG.forEach((e, i) => { assert.equal(e.n, CHANGELOG.length - i, '新的一条要加在最上面，编号加 1'); assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(!Number.isNaN(Date.parse(e.date))); assert.ok(i === 0 || e.date <= CHANGELOG[i - 1].date, `${e.title} 的日期比后一条晚`); assert.ok(e.title && e.items.length && e.items.every(Boolean)); assert.ok(e.en.title && e.en.items.every(Boolean)); assert.equal(e.en.items.length, e.items.length, `${e.title} 的英文条数不对`); assert.ok(!/[\u4e00-\u9fff]/.test(JSON.stringify(e.en))); });
});
test('回来时列出没看过的和离开的天数，看过就不再提示', () => {
  const s = store(), v1 = [E(2), E(1)], v2 = [E(4), E(3), ...v1]; assert.deepEqual(ns(new News(s, false, at(1), v1)), [], '第一次来不提示'); const b = new News(s, true, at(5, 1), v2); assert.deepEqual(ns(b), [4, 3]); assert.equal(b.heading, '你离开的 4 天里更新了');
  const c = new News(s, true, at(5, 9), v2); assert.deepEqual(ns(c), [4, 3], '没点开就继续提示'); assert.equal(c.heading, '上次来之后更新了', '同一天'); c.read(); assert.deepEqual(ns(new News(s, true, at(6), v2)), []); assert.deepEqual(ns(new News(s, true, at(7), [E(5), ...v2])), [5]);
});
test('日志上线前的老玩家能看到最近几条；记录坏了或存不了也不出错', () => {
  assert.deepEqual(ns(new News(store(), true, at(1))).slice(-3), [6, 5, 4]); for (const bad of ['{', 'null', '5', '{"seen":"x","at":"y"}']) assert.equal(new News(store(bad), true, at(1)).days, 0); const n = new News({ getItem: () => null, setItem: () => { throw new Error('满了'); } }, true, at(1)); n.read(); assert.ok(n.fresh.length); assert.equal(new News(null, false, at(1)).fresh.length, 0);
});
test('不是今年的日期带上年份', () => { assert.equal(dateText('2026-12-04', 2026), '12 月 4 日'); assert.equal(dateText('2026-12-04', 2027), '2026 年 12 月 4 日'); });
