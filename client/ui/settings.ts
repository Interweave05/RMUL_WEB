import { DEFAULT_CONFIG, type MatchConfig } from '../../shared/match.ts';
import { DEFAULT_LOADOUT, type Loadout } from '../../shared/robot.ts';
import type { Level } from '../../shared/ai.ts';
import type { Quality } from '../render/stage.ts';
import type { View } from '../director.ts';
import { cleanVision } from '../../shared/vision.ts';
import { cleanProg, DEFAULT_PROG, type ProgConfig } from '../program.ts';
import { cleanTrain, DEFAULT_TRAIN, type TrainConfig } from '../../shared/training.ts';

export interface Settings { name: string; level: Level; side: 0 | 1; cfg: MatchConfig; load: Loadout; train: TrainConfig; prog: ProgConfig; /** 在线匹配要不要用自瞄 */ quickAim: boolean; quality: Quality; dynamic: boolean; fov: number; csSens: number; volume: number; voice: boolean; link: boolean; gate: boolean; view: Extract<View, 'fpv' | 'tps'>; seenKeys: boolean }
const KEY = 'rm-infantry-1v1';
const D: Settings = { name: '', level: 'regional', side: 0, cfg: DEFAULT_CONFIG, load: DEFAULT_LOADOUT, train: DEFAULT_TRAIN, prog: DEFAULT_PROG, quickAim: true, quality: 'high', dynamic: true, fov: 62, csSens: 1.25, volume: 0.8, voice: true, link: true, gate: true, view: 'fpv', seenKeys: false };
/** CS2 的算法：鼠标每个计数转 0.022° × 灵敏度，不随视野和分辨率变 */
export const CS_YAW = 0.022, SENS_MIN = 0.05, SENS_MAX = 20;
/** 转一整圈鼠标要移动多少厘米 */
export const turnCm = (sens: number, dpi = 800): number => (360 / (CS_YAW * sens * dpi)) * 2.54;
/** 这个浏览器以前有没有来过 */
export const cameBefore = (): boolean => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } };
export function loadSettings(): Settings { try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>; return { ...D, ...s, cfg: { ...D.cfg, ...s.cfg, vision: cleanVision(s.cfg?.vision) }, load: { ...D.load, ...s.load }, train: cleanTrain(s.train), prog: cleanProg(s.prog), quickAim: s.quickAim !== false }; } catch { return structuredClone(D); } }
export const saveSettings = (s: Settings): void => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 无痕模式下忽略 */ } };
