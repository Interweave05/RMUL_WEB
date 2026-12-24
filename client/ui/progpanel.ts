/** “自己写的自瞄”面板：选来源、写脚本、连本地程序。代码只存在这个浏览器里 */
import EXAMPLE_EN from '../aim-example.en.js?raw';
import EXAMPLE_ZH from '../aim-example.js?raw';
import { goodUrl, Program, type ProgConfig } from '../program.ts';
import { button, el, seg, toggle } from './dom.ts';
import { lang, LANGS, t } from '../i18n.ts';

/** 示例只有注释的语言不同 */
const KEY = 'rm-aim-script', EXAMPLE = lang === 'zh' ? EXAMPLE_ZH : EXAMPLE_EN, FILE = LANGS[lang].file;
export const scriptCode = (): string => { try { return localStorage.getItem(KEY) ?? EXAMPLE; } catch { return EXAMPLE; } };
const store = (code: string): boolean => { try { if (code === EXAMPLE) localStorage.removeItem(KEY); else localStorage.setItem(KEY, code); return true; } catch { return false; } };
export const describeProg = (c: ProgConfig): string => `${c.use === 'script' ? t('网页脚本') : t('本地程序')}${c.auto ? t('，全自动') : ''}`;

export function progPanel(p: Program, set: (c: Partial<ProgConfig>) => void, back: () => void): HTMLElement[] {
  const body = el('div', 'prog'), st = el('p', 'note'), logs = el('pre', 'logs'); st.setAttribute('role', 'status');
  const show = () => {
    if (!body.isConnected) return; const local = p.cfg.use === 'local', bad = p.status === 'error'; st.classList.toggle('bad', bad); st.classList.toggle('ok', p.status === 'ready');
    st.textContent = bad ? t('{0}。', p.error) : p.status === 'starting' ? (local ? t('正在连接。浏览器问能不能访问本机时，选允许。') : t('正在启动…')) : p.status === 'ready' ? (local ? t('已连上本地程序，可以去打了。') : t('脚本能运行，可以去打了。')) : t('还没有运行。'); logs.hidden = !p.logs.length; logs.textContent = p.logs.slice(-8).join('\n');
  };
  p.onChange = show;
  const script = (): HTMLElement[] => {
    const src = el('textarea', 'src'); src.value = scriptCode(); src.spellcheck = false; src.wrap = 'off'; src.setAttribute('aria-label', t('自瞄脚本')); const save = () => { if (!store(src.value)) { st.textContent = t('浏览器不让保存，关掉页面后代码会丢，记得保存到文件。'); } }; src.oninput = save;
    src.onkeydown = (e) => { if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); src.setRangeText('  ', src.selectionStart, src.selectionEnd, 'end'); save(); } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); p.start(true); } };
    const f = el('input'); f.type = 'file'; f.accept = '.js,.mjs,.txt,text/javascript'; f.hidden = true; f.onchange = async () => { const x = f.files?.[0]; f.value = ''; if (!x) return; if (x.size > 1 << 20) { st.textContent = t('文件超过 1 MB，没有载入。'); return; } src.value = await x.text(); save(); p.start(true); };
    let sure = false; const reset = button(t('恢复示例'), 'link', () => { if (!sure) { sure = true; reset.textContent = t('再点一次，丢掉现在的代码'); setTimeout(() => { sure = false; reset.textContent = t('恢复示例'); }, 3000); return; } sure = false; reset.textContent = t('恢复示例'); src.value = EXAMPLE; save(); p.start(true); });
    const down = button(t('保存到文件'), 'link', () => { const a = el('a'); a.href = URL.createObjectURL(new Blob([src.value], { type: 'text/javascript' })); a.download = 'aim.js'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });
    return [src, button(t('运行'), 'go', () => p.start(true)), el('div', 'links', button(t('从文件载入'), 'link', () => f.click()), down, reset), f];
  };
  const local = (): HTMLElement[] => {
    const u = el('input', 'text url'); u.value = p.cfg.url; u.spellcheck = false; u.setAttribute('aria-label', t('本地程序地址')); const go = () => { const v = u.value.trim(); if (!goodUrl(v)) { st.classList.add('bad'); st.textContent = t('地址要以 ws:// 开头，比如 ws://127.0.0.1:9600。'); return; } set({ url: v }); p.start(true); }; u.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    const py = el('a', '', t('下载 Python 示例')); py.href = `/aim/example${FILE}.py`; py.download = 'example.py';
    return [el('div', 'join', u, button(t('连接'), 'sec', go)), el('p', 'note', t('先在你的电脑上启动程序，再点连接。请用 Chrome 或 Edge，Safari 连不了本机程序。')), py];
  };
  const fill = () => {
    const on = p.on; body.replaceChildren(...(on ? [toggle(t('全自动'), t('不用按右键，走位和小陀螺也可以交给程序'), p.cfg.auto, (v) => { set({ auto: v }); p.round(); }), ...(p.cfg.use === 'script' ? script() : local()), st, logs] : [el('p', 'note', t('现在用的是游戏自带的自瞄。'))])); show();
  };
  const guide = el('a', '', t('接口说明')); guide.href = `/aim/guide${FILE}.html`; guide.target = '_blank'; guide.rel = 'noopener';
  setTimeout(() => { fill(); if (p.on) p.start(); });
  return [
    el('div', 'subhead', el('b', '', t('自己写的自瞄')), button(t('返回'), 'link', () => { p.onChange = () => {}; back(); })),
    seg<ProgConfig['use']>(t('来源'), [['builtin', t('自带')], ['script', t('网页脚本')], ['local', t('本地程序')]], p.cfg.use, (v) => { set({ use: v }); p.start(); fill(); }), body,
    el('p', 'note', t('代码只在你的电脑上运行，不会上传。程序拿到的识别结果和自带自瞄一样，也有误差和延迟。用了自己的程序，排行榜上会标“自接自瞄”。')), guide,
  ];
}
