import type { Meta, Phase } from '../../shared/match.ts';
import type { Rules } from '../../shared/rules.ts';
import type { Robot } from '../../shared/robot.ts';
import { COVER_PARTS } from '../../shared/field.ts';
import { CAP_MAX, FOOTPRINT } from '../../shared/spec.ts';
import { clamp, wrap } from '../../shared/math.ts';
import { el } from './dom.ts';
import { t } from '../i18n.ts';

const ARC = (r: number, a0: number, a1: number) => { const p = (a: number) => `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 + r * Math.sin(a)).toFixed(2)}`; return `M ${p(a0)} A ${r} ${r} 0 0 ${a1 > a0 ? 1 : 0} ${p(a1)}`; };
const H = `
<div class="top"><div class="side t0"><div class="who"><b data-r="n0" data-dev="${t('开发者')}"></b><i data-r="p0" class="pips"></i></div><div class="bar"><u data-r="g0"></u><s data-r="b0"></s></div><strong data-r="h0">200</strong></div>
<div class="clock"><strong data-r="clk">2:00</strong><span data-r="ph"></span></div>
<div class="side t1"><strong data-r="h1">200</strong><div class="bar"><u data-r="g1"></u><s data-r="b1"></s></div><div class="who"><i data-r="p1" class="pips"></i><b data-r="n1" data-dev="${t('开发者')}"></b></div></div></div>
<div class="feed" data-r="feed" aria-live="polite"></div>
<div class="banner" data-r="ban"><strong></strong><span></span></div>
<div class="own" data-r="own">
<svg class="ring" viewBox="0 0 200 200" data-r="ring"><path class="tr" d="${ARC(74, -0.72, 0.72)}"/><path class="heat" data-r="heat" pathLength="100" d="${ARC(74, 0.72, -0.72)}"/><path class="tr" d="${ARC(74, Math.PI + 0.72, Math.PI - 0.72)}"/><path class="cap" data-r="cap" pathLength="100" d="${ARC(74, Math.PI - 0.72, Math.PI + 0.72)}"/><g class="hurt" data-r="hurt"></g></svg>
<span class="hn" data-r="hn"></span><span class="cn" data-r="cn"></span>
<div class="cross" data-r="cross"><i></i><i></i><i></i><i></i><em></em></div><div class="dist" data-r="dist"></div><div class="lock" data-r="lock"></div><div class="aimst" data-r="aimst"></div><div class="mark" data-r="mark"></div><div class="nums" data-r="nums"></div>
<div class="bl"><canvas width="300" height="300" data-r="map"></canvas><div class="chs"><canvas width="140" height="140" data-r="chs"></canvas><span data-r="spin">${t('跟随')}</span></div></div>
<div class="bc"><div class="pw"><span>${t('功率')}</span><div class="meter"><s data-r="pw"></s><i></i></div><b data-r="pwn"></b></div><div class="pw"><span>${t('缓冲')}</span><div class="meter buf"><s data-r="buf"></s></div><b data-r="bufn"></b></div></div>
<div class="br"><strong data-r="ammo">200</strong><span>${t('允许发弹量')}</span><p data-r="spd"></p></div>
<div class="warn" data-r="warn"></div></div>
<div class="veil" data-r="veil"><strong></strong><span></span></div><div class="card" data-r="card"></div>`;

export class Hud {
  root = el('div', 'hud'); private r: Record<string, HTMLElement> = {}; private cache = new Map<string, string>(); private ghost = [200, 200]; private markT = 0; private hurts: { a: number; t: number; e: SVGPathElement }[] = []; lastSpeed = 0;
  constructor() { this.root.innerHTML = H; this.root.querySelectorAll<HTMLElement>('[data-r]').forEach((e) => { this.r[e.dataset.r!] = e; }); this.root.hidden = true; }
  private txt(k: string, v: string): void { if (this.cache.get(k) !== v) { this.cache.set(k, v); this.r[k].textContent = v; } }
  private sty(k: string, p: string, v: string): void { const key = `${k}/${p}`; if (this.cache.get(key) !== v) { this.cache.set(key, v); this.r[k].style.setProperty(p, v); } }
  private cls(k: string, c: string, on: boolean): void { const key = `${k}.${c}`; if (this.cache.get(key) !== String(on)) { this.cache.set(key, String(on)); this.r[k].classList.toggle(c, on); } }

  feed(text: string, kind: 'info' | 'bad' | 'good' = 'info'): void { const e = el('div', kind, text); this.r.feed.prepend(e); while (this.r.feed.children.length > 4) this.r.feed.lastChild!.remove(); setTimeout(() => e.classList.add('out'), 3600); setTimeout(() => e.remove(), 4200); }
  banner(title: string, sub: string, ms: number, cls = ''): void { const b = this.r.ban; b.children[0].textContent = title; b.children[1].textContent = sub; b.className = `banner on ${cls}`; clearTimeout(Number(b.dataset.t)); if (ms) b.dataset.t = String(window.setTimeout(() => { b.className = 'banner'; }, ms)); }
  hideBanner(): void { this.r.ban.className = 'banner'; }
  number(text: string, cls: string): void { const e = el('b', cls, text); e.style.left = `${(Math.random() - 0.5) * 70}px`; this.r.nums.append(e); setTimeout(() => e.remove(), 900); }
  mark(): void { this.markT = 0.2; }
  hurt(angle: number): void { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', ARC(92, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3)); this.r.hurt.append(p); this.hurts.push({ a: angle, t: 1, e: p }); }

  board(m: Meta, robots: [Robot, Robot], ph: Phase, left: number, rules: Rules, training = ''): void {
    for (const i of [0, 1] as const) { const hp = Math.max(0, robots[i].hp); this.txt(`n${i}`, m.players[i].name || t('等待对手')); this.cls(`n${i}`, 'isdev', !!m.players[i].dev); this.txt(`h${i}`, String(Math.round(hp))); this.sty(`b${i}`, 'width', `${(hp / rules.hp) * 100}%`); this.ghost[i] += hp > this.ghost[i] ? hp - this.ghost[i] : Math.max(hp - this.ghost[i], -1.6); this.sty(`g${i}`, 'width', `${(this.ghost[i] / rules.hp) * 100}%`); const n = m.cfg.series === 'BO1' ? '' : '●'.repeat(m.score[i]) + '○'.repeat(Math.max(0, (m.cfg.series === 'BO3' ? 2 : 2) - m.score[i])); this.txt(`p${i}`, n); }
    const s = Math.ceil(left - 1e-3); this.txt('clk', training ? t('训练') : ph === 'fight' ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ph === 'count' ? String(s) : ph === 'check' ? t('自检') : ph === 'prep' ? t('准备') : t('结束')); this.cls('clk', 'word', !!training || (ph !== 'fight' && ph !== 'count')); this.cls('clk', 'low', ph === 'fight' && left < 15); this.txt('ph', training || (m.cfg.series === 'BO1' ? rules.title.split(' V')[0] : t('第 {0} 局，{1}', m.round, m.cfg.series)));
  }
  own(me: Robot, now: number, rules: Rules, o: { cross: { x: number; y: number; dist: number; enemy: boolean } | null; lock: { x: number; y: number; s: number; fire: boolean } | null; aim: string; spin: boolean; boost: boolean; dt: number; w: number; h: number; heatGuard: boolean }): void {
    const heat = me.heat / rules.heatLimit; this.sty('heat', 'stroke-dasharray', `${clamp(heat, 0, 1) * 100} 100`); this.cls('heat', 'hot', heat > 0.74); this.txt('hn', String(Math.ceil(me.heat))); this.sty('cap', 'stroke-dasharray', `${(me.cap / CAP_MAX) * 100} 100`); this.txt('cn', `${Math.round((me.cap / CAP_MAX) * 100)}%`); this.cls('cap', 'use', o.boost);
    if (o.cross) { this.sty('cross', 'transform', `translate(${(o.cross.x * 0.5 * o.w).toFixed(1)}px,${(-o.cross.y * 0.5 * o.h).toFixed(1)}px)`); this.sty('dist', 'transform', `translate(${(o.cross.x * 0.5 * o.w).toFixed(1)}px,${(-o.cross.y * 0.5 * o.h).toFixed(1)}px)`); this.txt('dist', `${o.cross.dist.toFixed(1)} m`); } this.cls('cross', 'on', !!o.cross?.enemy); this.cls('cross', 'gone', !o.cross);
    this.txt('aimst', o.aim); this.cls('lock', 'on', !!o.lock); if (o.lock) { this.sty('lock', 'transform', `translate(${(o.lock.x * 0.5 * o.w).toFixed(1)}px,${(-o.lock.y * 0.5 * o.h).toFixed(1)}px) scale(${o.lock.s.toFixed(2)})`); this.cls('lock', 'fire', o.lock.fire); }
    this.markT -= o.dt; this.cls('mark', 'on', this.markT > 0); this.txt('ammo', String(me.ammo)); this.txt('spd', this.lastSpeed ? t('上一发 {0} m/s', this.lastSpeed.toFixed(1)) : t('弹速上限 {0} m/s', rules.muzzleLimit)); this.cls('spd', 'bad', this.lastSpeed > rules.muzzleLimit);
    this.sty('pw', 'width', `${clamp(me.power / 200, 0, 1) * 100}%`); this.cls('pw', 'over', me.power > rules.powerLimit + 3); this.txt('pwn', `${Math.round(me.power)} W`); this.sty('buf', 'width', `${(me.buffer / rules.bufferEnergy) * 100}%`); this.cls('buf', 'over', me.buffer < 15); this.txt('bufn', `${Math.round(me.buffer)} J`); this.txt('spin', o.spin ? t('小陀螺') : t('跟随')); this.cls('spin', 'on', o.spin);
    const w = me.cut > now ? t('底盘断电 {0} 秒', (me.cut - now).toFixed(1)) : me.speedLock > now ? (me.speedLock > 1e5 ? t('弹速严重超限，本局锁定发射机构') : t('弹速超限，发射机构锁定 {0} 秒', (me.speedLock - now).toFixed(1))) : me.heatLock === 2 ? t('热量严重超限，本局锁定发射机构') : me.heatLock === 1 ? t('热量超限，归零后解锁') : me.ammo <= 0 ? t('允许发弹量已用完') : ''; this.txt('warn', w);
    this.hurts = this.hurts.filter((q) => { q.t -= o.dt * 0.9; if (q.t <= 0) { q.e.remove(); return false; } q.e.style.opacity = String(q.t); q.e.setAttribute('transform', `rotate(${((-wrap(q.a - me.gy) * 180) / Math.PI).toFixed(1)} 100 100)`); return true; });
    this.chassis(me);
  }
  veil(title: string, sub: string, kind = ''): void { this.cls('veil', 'on', !!title); if (title) { const v = this.r.veil; if (v.children[0].textContent !== title) v.children[0].textContent = title; if (v.children[1].textContent !== sub) v.children[1].textContent = sub; this.cls('veil', 'cut', kind === 'cut'); } }
  card(text: string): void { this.txt('card', text); this.cls('card', 'on', !!text); }
  showOwn(on: boolean): void { this.cls('own', 'off', !on); }
  private chassis(me: Robot): void { const c = (this.r.chs as HTMLCanvasElement).getContext('2d')!; c.clearRect(0, 0, 140, 140); c.save(); c.translate(70, 70); const a = -(me.yaw - me.gy); c.rotate(a - Math.PI / 2); c.lineWidth = 4; c.strokeStyle = 'rgba(243,241,234,.75)'; c.beginPath(); FOOTPRINT.forEach(([x, y], i) => (i ? c.lineTo(x * 150, -y * 150) : c.moveTo(x * 150, -y * 150))); c.closePath(); c.stroke(); c.lineWidth = 8; c.strokeStyle = '#f2c230'; for (let k = 0; k < 4; k++) { c.rotate(Math.PI / 2); c.beginPath(); c.moveTo(46, -10); c.lineTo(46, 10); c.stroke(); } c.restore(); c.fillStyle = '#f3f1ea'; c.fillRect(67, 18, 6, 52); c.beginPath(); c.arc(70, 70, 11, 0, 7); c.fill(); }
  map(robots: [Robot, Robot], me: number, see: boolean): void {
    const c = (this.r.map as HTMLCanvasElement).getContext('2d')!, S = 300 / 5.3, X = (x: number) => 150 + x * S, Y = (y: number) => 150 - y * S; c.clearRect(0, 0, 300, 300); c.fillStyle = 'rgba(18,20,23,.62)'; c.fillRect(X(-2.5), Y(2.5), 5 * S, 5 * S); c.strokeStyle = 'rgba(243,241,234,.5)'; c.lineWidth = 3; c.strokeRect(X(-2.5), Y(2.5), 5 * S, 5 * S); c.strokeStyle = '#f2c230'; c.beginPath(); c.moveTo(X(-1.5), Y(2.5)); c.lineTo(X(-1.5), Y(1.5)); c.lineTo(X(-2.5), Y(1.5)); c.moveTo(X(1.5), Y(-2.5)); c.lineTo(X(1.5), Y(-1.5)); c.lineTo(X(2.5), Y(-1.5)); c.stroke(); c.fillStyle = 'rgba(243,241,234,.62)'; for (const p of COVER_PARTS) { c.beginPath(); p.pts.forEach((q, i) => (i ? c.lineTo(X(q[0]), Y(q[1])) : c.moveTo(X(q[0]), Y(q[1])))); c.fill(); }
    for (const i of [0, 1]) { if (me >= 0 && i !== me && !see) continue; const r = robots[i]; c.save(); c.translate(X(r.x), Y(r.y)); c.rotate(-r.gy); c.fillStyle = i ? '#4d9bff' : '#ff5a3c'; if (i === me) { c.globalAlpha = 0.22; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 70, -0.5, 0.5); c.fill(); c.globalAlpha = 1; } c.beginPath(); c.arc(0, 0, 13, 0, 7); c.fill(); c.fillRect(0, -3.5, 27, 7); c.restore(); }
  }
  reset(): void { this.ghost = [200, 200]; this.lastSpeed = 0; this.hurts.forEach((h) => h.e.remove()); this.hurts = []; this.r.nums.replaceChildren(); this.hideBanner(); this.veil('', ''); this.card(''); }
}
