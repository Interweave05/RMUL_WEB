/** 一场比赛：准备 → 自检 → 5 秒倒计时 → 2 分钟比赛 → 结算，支持 BO1 / BO2 / BO3。服务端与单机共用。 */
import { World, type GameEvent, type Team } from './world.ts';
import { RULESETS, SERIES_ROUNDS, type RuleId, type Series, type Verdict } from './rules.ts';
import { DEFAULT_LOADOUT, NO_INPUT, pack, type Input, type Loadout } from './robot.ts';
import { DEFAULT_VISION, type VisionConfig } from './vision.ts';
import { Bot, botLoadout, LEVELS, type Level } from './ai.ts';
import { clamp } from './math.ts';
import { TICK } from './spec.ts';

export interface MatchConfig { rule: RuleId; series: Series; cards: boolean; realPace: boolean; aimAssist: boolean; fpvOnly: boolean; vision: VisionConfig }
export const DEFAULT_CONFIG: MatchConfig = { rule: '2027', series: 'BO1', cards: true, realPace: false, aimAssist: true, fpvOnly: false, vision: DEFAULT_VISION };

export type Phase = 'prep' | 'check' | 'count' | 'fight' | 'settle' | 'over';
export interface PlayerInfo { name: string; ready: boolean; connected: boolean; bot: Level | null; /** 本站开发者，由服务器按身份码认定 */ dev?: boolean }
export interface RoundResult extends Verdict { hp: [number, number]; dealt: [number, number]; shots: [number, number]; hits: [number, number]; healed: [number, number]; time: number }
export interface Meta {
  cfg: MatchConfig; round: number; score: [number, number]; players: [PlayerInfo, PlayerInfo]; results: RoundResult[];
  /** 整场结果：-1 平局，null 未结束 */
  final: { winner: 0 | 1 | -1; reason: string } | null;
}
/** 每帧快照 */
export interface Snap { T: number; ph: Phase; left: number; t: number; seed: number; r: [number[], number[]]; ack: [number, number]; ev: GameEvent[]; load: [Loadout, Loadout] }

interface Slot { info: PlayerInfo; load: Loadout; queue: Input[]; last: Input; ack: number; bot: Bot | null }

export const cleanName = (s: unknown): string => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14);
export const cleanLoad = (l: Partial<Loadout> | undefined): Loadout => ({
  muzzle: clamp(Number(l?.muzzle) || DEFAULT_LOADOUT.muzzle, 18, 25), heatGuard: l?.heatGuard !== false, powerGuard: l?.powerGuard !== false,
});

export class Match {
  cfg: MatchConfig; world: World; phase: Phase = 'prep'; ticks = 0; phaseTicks = 0; meta: Meta; metaDirty = true;
  slots: [Slot, Slot]; private events: GameEvent[] = []; private seedBase: number;

  constructor(cfg: MatchConfig, seed: number) {
    this.cfg = cfg; this.seedBase = seed >>> 0;
    const mk = (): Slot => ({ info: { name: '', ready: false, connected: false, bot: null }, load: { ...DEFAULT_LOADOUT }, queue: [], last: { ...NO_INPUT }, ack: 0, bot: null });
    this.slots = [mk(), mk()];
    this.meta = { cfg, round: 1, score: [0, 0], players: [this.slots[0].info, this.slots[1].info], results: [], final: null };
    this.world = this.makeWorld();
  }
  private get roundSeed(): number { return (this.seedBase + this.meta.round * 104729) >>> 0; }
  private makeWorld(): World { return new World(RULESETS[this.cfg.rule], [this.slots[0].load, this.slots[1].load], this.roundSeed, this.cfg.cards); }

  join(team: Team, name: string, load?: Partial<Loadout>): void {
    const s = this.slots[team]; s.info.name = cleanName(name) || (team ? '蓝方' : '红方'); s.info.connected = true; if (load && this.phase === 'prep') s.load = cleanLoad(load);
    this.world.robots[team].offline = 0; s.queue = []; s.ack = 0; s.last = { ...NO_INPUT }; this.refreshLoad(); this.metaDirty = true;
  }
  addBot(team: Team, level: Level): void {
    const s = this.slots[team]; s.bot = new Bot(team, level, this.seedBase + team); s.load = botLoadout(level);
    s.info.name = `AI · ${LEVELS[level].name}`; s.info.bot = level; s.info.connected = true; s.info.ready = true; this.refreshLoad(); this.metaDirty = true;
  }
  setLoad(team: Team, load: Partial<Loadout>): void { if (this.phase !== 'prep') return; this.slots[team].load = cleanLoad(load); this.refreshLoad(); }
  private refreshLoad(): void { this.world.load = [this.slots[0].load, this.slots[1].load]; }
  /** 断线：比赛阶段按“异常离线”处理，可重连 */
  leave(team: Team): void { const s = this.slots[team]; s.info.connected = false; s.info.ready = false; s.queue = []; s.last = { ...NO_INPUT }; if (this.phase === 'fight') this.world.robots[team].offline = 1; this.metaDirty = true; }
  ready(team: Team, on = true): void { if (this.phase === 'prep') { this.slots[team].info.ready = on; this.metaDirty = true; } }

  input(team: Team, list: Input[]): void {
    const s = this.slots[team];
    for (const u of list) {
      if (!Number.isFinite(u.seq) || u.seq <= s.ack || (s.queue.length && u.seq <= s.queue[s.queue.length - 1].seq)) continue;
      if (![u.mx, u.my, u.yaw, u.pitch].every(Number.isFinite)) continue;
      s.queue.push(u);
    }
    if (s.queue.length > 40) s.queue.splice(0, s.queue.length - 40);
  }

  private setPhase(p: Phase): void { this.phase = p; this.phaseTicks = 0; this.metaDirty = true; }
  private get phaseTime(): number { return this.phaseTicks * TICK; }
  private limit(): number {
    const R = this.world.rules;
    switch (this.phase) {
      case 'prep': return R.prepTime;
      case 'check': return this.cfg.realPace ? R.selfCheckTime : 5;
      case 'count': return R.countdownTime;
      case 'fight': return R.matchTime;
      case 'settle': return 9;
      default: return 0;
    }
  }

  step(): void {
    this.ticks++; this.phaseTicks++;
    const w = this.world; const inputs = [NO_INPUT, NO_INPUT] as [Input, Input];
    for (const i of [0, 1] as Team[]) {
      const s = this.slots[i];
      if (s.bot) { s.last = s.bot.think(w.robots, w.t, w.rules, s.load, w.live); s.ack = s.last.seq; }
      else {
        if (s.queue.length > 10) { const u = s.queue.shift()!; s.ack = u.seq; } // 积压时追赶，控制延迟
        const u = s.queue.shift(); if (u) { s.last = u; s.ack = u.seq; }
      }
      inputs[i] = s.last;
    }
    w.step(inputs);
    if (w.events.length) { this.events.push(...w.events); w.events = []; }
    switch (this.phase) {
      case 'prep': if (this.slots.every((s) => s.info.connected && s.info.ready) || (this.phaseTime >= this.limit() && this.slots.every((s) => s.info.connected))) this.setPhase('check'); break;
      case 'check': if (this.phaseTime >= this.limit()) this.setPhase('count'); break;
      case 'count': if (this.phaseTime >= this.limit()) { this.setPhase('fight'); w.start(); for (const i of [0, 1] as Team[]) if (!this.slots[i].info.connected) w.robots[i].offline = 1; } break;
      case 'fight': { const v = w.verdict(); if (v) this.finishRound(v); break; }
      case 'settle': if (this.phaseTime >= this.limit()) { if (this.meta.final) this.setPhase('over'); else this.nextRound(); } break;
      default: break;
    }
  }

  private finishRound(v: Verdict): void {
    const [a, b] = this.world.robots; const M = this.meta;
    const hp = v.clause === 1 ? [Math.max(0, a.hp), Math.max(0, b.hp)] : [a.hp, b.hp];
    M.results.push({ ...v, hp: hp as [number, number], dealt: [a.dealt, b.dealt], shots: [a.shots, b.shots], hits: [a.hits, b.hits], healed: [a.healed, b.healed], time: Math.min(this.world.t, this.world.rules.matchTime) });
    if (v.winner !== -1) M.score[v.winner]++;
    this.world.live = false;
    const total = SERIES_ROUNDS[this.cfg.series], need = this.cfg.series === 'BO3' ? 2 : Infinity;
    if (Math.max(...M.score) >= need || M.results.length >= total) M.final = this.decide();
    this.setPhase('settle');
  }
  /** 整场判定。BO3 打平时按 2027 手册 4.4.1 比较局均净胜剩余血量 */
  private decide(): NonNullable<Meta['final']> {
    const M = this.meta, [a, b] = M.score;
    if (a !== b) return { winner: a > b ? 0 : 1, reason: this.cfg.series === 'BO1' ? M.results[0].reason : `大比分 ${a} : ${b}` };
    if (this.cfg.series === 'BO3') {
      const net = M.results.reduce((s, r) => s + r.hp[0] - r.hp[1], 0) / M.results.length;
      if (net !== 0) return { winner: net > 0 ? 0 : 1, reason: `比分相同，局均净胜剩余血量 ${Math.abs(net).toFixed(1)}` };
    }
    return { winner: -1, reason: `大比分 ${a} : ${b}，平局` };
  }
  private nextRound(): void {
    this.meta.round++; for (const s of this.slots) { s.info.ready = !!s.bot; if (s.bot) s.bot = new Bot(s.bot.team, s.bot.level, this.roundSeed); }
    this.world = this.makeWorld(); this.setPhase('prep');
  }
  /** 座位空出来给新的人 */
  vacate(team: Team): void { const s = this.slots[team]; s.info.name = ''; s.info.dev = undefined; s.info.ready = false; s.info.connected = false; s.queue = []; s.last = { ...NO_INPUT }; this.metaDirty = true; }
  /** 同一房间再来一场 */
  rematch(): void {
    this.seedBase = (this.seedBase * 1103515245 + 12345) >>> 0; const M = this.meta; M.round = 0; M.score = [0, 0]; M.results = []; M.final = null; this.nextRound();
  }

  snapshot(): Snap {
    const ev = this.events; this.events = []; const w = this.world;
    return { T: this.ticks, ph: this.phase, left: Math.max(0, this.limit() - this.phaseTime), t: w.t, seed: w.seed, r: [pack(w.robots[0]), pack(w.robots[1])], ack: [this.slots[0].ack, this.slots[1].ack], ev, load: w.load };
  }
}
