/** 多语言：漏翻、占位符对不上、写了界面文字却没走 t() 的，都在这里拦下 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSync } from 'vite';
import { dateText, LANGS, pickLang, setLang, t, TEMPLATES, tr } from '../client/i18n.ts';
import { SAYS } from '../shared/protocol.ts';

afterEach(() => setLang('zh'));
const HAN = /[\u4e00-\u9fff]/, slots = (s: string) => [...new Set([...s.matchAll(/\{(\d)/g)].map((m) => m[1]))].sort().join();
interface Str { text: string; file: string; line: number; /** 是哪个函数的参数 */ call: string; /** 作为对象的键 */ key: boolean }
/** 源码里所有带汉字的字符串，拼接的变量换成 {0} {1} */
function strings(file: string): Str[] {
  const src = readFileSync(file, 'utf8'), out: Str[] = []; type N = { type: string; start: number; [k: string]: unknown };
  const add = (n: N, text: string, call: string, key: boolean) => { if (HAN.test(text)) out.push({ text, file, line: src.slice(0, n.start).split('\n').length, call, key }); };
  const walk = (n: N, call: string, key = false): void => {
    if (n.type === 'Literal' && typeof n.value === 'string') add(n, n.value, call, key);
    if (n.type === 'TemplateLiteral') add(n, (n.quasis as { value: { cooked: string } }[]).map((q, i) => q.value.cooked + (i < (n.expressions as N[]).length ? `{${i}}` : '')).join(''), call, key);
    const callee = n.type === 'CallExpression' ? (n.callee as N) : null, name = callee ? src.slice(callee.start, callee.end as number) : '';
    for (const [k, v] of Object.entries(n)) { if (k === 'quasis') continue; const first = name && k === 'arguments'; (Array.isArray(v) ? v : [v]).forEach((x, i) => { if (x && typeof x === 'object' && typeof (x as N).type === 'string') walk(x as N, /^console\./.test(name) || call === 'log' ? 'log' : first && i === 0 ? name : '', n.type === 'Property' && k === 'key'); }); }
  };
  walk(parseSync(file, src).program as unknown as N, ''); return out;
}
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.ts$/.test(e.name) ? [join(d, e.name)] : []));
const at = (s: Str) => `${s.file}:${s.line} ${s.text.slice(0, 40)}`, dicts = Object.entries(LANGS).filter(([, l]) => l.dict) as [string, { dict: Record<string, string> }][];

/** 不用翻译的：字体预载要用到的字，和拿来当索引的靶车动作名 */
const SKIP = new Set(['步兵对抗赛红蓝方自检中准备', '平移', '急停变向', '小陀螺']);
const used = files('client').filter((f) => !f.startsWith(join('client', 'lang')) && !f.endsWith('changelog.ts') && !f.endsWith('i18n.ts')).flatMap(strings);
const keys = [...used, ...strings('client/changelog.ts'), ...strings('client/i18n.ts')].filter((s) => s.call === 't' || s.call === 'tr').map((s) => s.text);
/** 共用代码和服务器里会显示给玩家的文字 */
const shown = [...files('shared'), 'server/ranks.ts', 'server/index.ts'].flatMap(strings).filter((s) => s.call !== 'log' && !/npm run build/.test(s.text));

test('页面代码里的中文都走 t()，拼接的句子写成占位符', () => {
  const bad = used.filter((s) => s.call !== 't' && s.call !== 'tr' && !SKIP.has(s.text) && !/uniform |void main/.test(s.text)); assert.deepEqual(bad.map(at), []);
});
for (const [id, l] of dicts) test(`${id} 词典：没有漏翻和多余的，占位符一致，译文里没有剩下的中文`, () => {
  const need = new Set([...keys, ...shown.map((s) => s.text), ...SAYS, ...TEMPLATES, ...SKIP]); need.delete('步兵对抗赛红蓝方自检中准备');
  assert.deepEqual([...need].filter((k) => !Object.hasOwn(l.dict, k)), [], '漏翻'); assert.deepEqual(Object.keys(l.dict).filter((k) => HAN.test(k) && !need.has(k)), [], '已经不用的');
  for (const [k, v] of Object.entries(l.dict)) { assert.equal(slots(v), slots(k), `占位符不一致：${k}`); assert.ok(v && !HAN.test(v), k); assert.ok(!/[，。：（）、]/.test(v), `译文里有中文标点：${k}`); }
});
test('共用代码和服务器里带变量的句子都登记了模板', () => { const has = shown.filter((s) => /\{\d\}/.test(s.text)); assert.ok(has.length >= 3); assert.deepEqual(has.filter((s) => !TEMPLATES.includes(s.text)).map(at), []); });
test('按语言取文字、填占位符、选单复数；不认识的原样显示', () => {
  assert.equal(t('{0} 米', 3), '3 米'); assert.equal(tr('大比分 2 : 1'), '大比分 2 : 1'); setLang('en'); assert.equal(t('{0} 米', 3), '3 m'); assert.equal(t('你离开的 {0} 天里更新了', 1), 'New in the 1 day you were away'); assert.equal(t('你离开的 {0} 天里更新了', 4), 'New in the 4 days you were away');
  assert.equal(tr('大比分 2 : 1'), 'Score 2 : 1'); assert.equal(tr('大比分 1 : 1，平局'), 'Score 1 : 1, draw'); assert.equal(tr('比分相同，局均净胜剩余血量 12.5'), 'Tied score, 12.5 more HP left per round on average'); assert.equal(tr('没见过的话'), '没见过的话'); assert.equal(tr(''), ''); assert.equal(t('{0} 对 {1}', '$&', 'constructor'), '$& vs constructor'); assert.equal(tr('constructor'), 'constructor');
});
test('选语言：网址、上次的选择、浏览器偏好依次来，都不认识就用英文', () => {
  assert.equal(pickLang('en', 'zh', ['zh-CN']), 'en'); assert.equal(pickLang('xx', 'zh', ['en']), 'zh'); assert.equal(pickLang(null, null, ['zh-TW', 'en']), 'zh'); assert.equal(pickLang(null, null, ['ja-JP', 'zh-CN']), 'zh'); assert.equal(pickLang(null, null, ['de-DE']), 'en'); assert.equal(pickLang('__proto__', 'toString', []), 'en');
});
test('日期按语言写', () => { assert.equal(dateText('2026-12-04', 2026), '12 月 4 日'); setLang('en'); assert.equal(dateText('2026-12-04', 2026), 'December 4'); assert.equal(dateText('2026-12-04', 2027), 'December 4, 2026'); });
test('两种语言的示例代码只有注释不同；接口说明页字段一致', () => {
  const js = (f: string) => readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/\s*\/\/.*$/, '')).join('\n'); assert.equal(js('client/aim-example.en.js'), js('client/aim-example.js')); assert.ok(!HAN.test(readFileSync('client/aim-example.en.js', 'utf8')));
  const py = (f: string) => readFileSync(f, 'utf8').replace(/"""[\s\S]*?"""/g, '').split('\n').map((l) => (/^\s*print\(/.test(l) ? 'print' : l.replace(/\s*#(?!!).*$/, ''))).join('\n'); assert.equal(py('public/aim/example.en.py'), py('public/aim/example.py')); assert.ok(!HAN.test(readFileSync('public/aim/example.en.py', 'utf8')));
  const code = (f: string) => [...readFileSync(f, 'utf8').matchAll(/<td>(.*?)<\/td>/g)].flatMap((m) => [...m[1].matchAll(/<code>(.*?)<\/code>/g)].map((c) => c[1])); const zh = code('public/aim/guide.html'), en = code('public/aim/guide.en.html'); assert.ok(zh.length > 50); assert.deepEqual(en, zh); assert.ok(!HAN.test(readFileSync('public/aim/guide.en.html', 'utf8')));
});
