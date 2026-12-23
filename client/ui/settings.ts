import { DEFAULT_CONFIG, type MatchConfig } from '../../shared/match.ts';
import { DEFAULT_LOADOUT, type Loadout } from '../../shared/robot.ts';
import type { Level } from '../../shared/ai.ts';
import type { Quality } from '../render/stage.ts';
import type { View } from '../director.ts';
import { cleanVision } from '../../shared/vision.ts';

export interface Settings { name: string; level: Level; side: 0 | 1; cfg: MatchConfig; load: Loadout; quality: Quality; dynamic: boolean; fov: number; sens: number; volume: number; voice: boolean; link: boolean; gate: boolean; view: Extract<View, 'fpv' | 'tps'>; seenKeys: boolean }
const KEY = 'rm-infantry-1v1';
const D: Settings = { name: '', level: 'regional', side: 0, cfg: DEFAULT_CONFIG, load: DEFAULT_LOADOUT, quality: 'high', dynamic: true, fov: 62, sens: 1, volume: 0.8, voice: true, link: true, gate: true, view: 'fpv', seenKeys: false };
export function loadSettings(): Settings { try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>; return { ...D, ...s, cfg: { ...D.cfg, ...s.cfg, vision: cleanVision(s.cfg?.vision) }, load: { ...D.load, ...s.load } }; } catch { return structuredClone(D); } }
export const saveSettings = (s: Settings): void => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 无痕模式下忽略 */ } };
