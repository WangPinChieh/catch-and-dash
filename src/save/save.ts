import type { Difficulty } from '../core/types.ts';
import { checkAchievements } from '../core/achievements.ts';

/** 版本化 LocalStorage 存檔；損毀資料安全重設。 */

export const SAVE_KEY = 'catch-and-dash-save';
export const SAVE_VERSION = 1;

export interface SaveSettings {
  volume: number;
  muted: boolean;
  difficulty: Difficulty;
  mapId: string;
  character: number;
}

export interface SaveStats {
  matches: number;
  wins: number;
  losses: number;
  escapes: number;
  bestSurvival: number;
  totalStars: number;
  dashUses: number;
}

export interface SaveData {
  version: number;
  settings: SaveSettings;
  stats: SaveStats;
  /** 成就 id -> 達成時間戳 */
  achievements: Record<string, number>;
  /** 已解鎖造型（帽子/服裝）id */
  unlocks: string[];
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    settings: { volume: 0.7, muted: false, difficulty: 'normal', mapId: 'amusement', character: 0 },
    stats: { matches: 0, wins: 0, losses: 0, escapes: 0, bestSurvival: 0, totalStars: 0, dashUses: 0 },
    achievements: {},
    unlocks: [],
  };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    if (typeof parsed !== 'object' || parsed === null) return defaultSave();
    if (parsed.version !== SAVE_VERSION) {
      // 版本不符：保留可迁移字段，其余重设（目前只有 v1）
      return defaultSave();
    }
    const base = defaultSave();
    return {
      version: SAVE_VERSION,
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      stats: { ...base.stats, ...(parsed.stats ?? {}) },
      achievements: typeof parsed.achievements === 'object' && parsed.achievements !== null ? parsed.achievements : {},
      unlocks: Array.isArray(parsed.unlocks) ? parsed.unlocks.filter((u): u is string => typeof u === 'string') : [],
    };
  } catch {
    // 損毀資料：安全重設
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch { /* ignore */ }
    return defaultSave();
  }
}

export function persistSave(data: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch { /* 存儲已滿或隱私模式：忽略 */ }
}

export function resetSave(): SaveData {
  const fresh = defaultSave();
  persistSave(fresh);
  return fresh;
}

/** 记录一局结果并回传新完成的成就。 */
export function recordMatch(
  data: SaveData,
  result: { won: boolean; escaped: boolean; stars: number; survivalScore?: number; dashUses?: number },
): string[] {
  data.stats.matches++;
  data.stats.totalStars += result.stars;
  if (result.won) data.stats.wins++;
  else data.stats.losses++;
  if (result.escaped) data.stats.escapes++;
  if (result.survivalScore !== undefined) {
    data.stats.bestSurvival = Math.max(data.stats.bestSurvival, result.survivalScore);
  }
  data.stats.dashUses += result.dashUses ?? 0;
  const newly = checkAchievements(data, result);
  persistSave(data);
  return newly;
}