import { describe, it, expect, beforeEach } from 'vitest';
import { loadSave, persistSave, resetSave, recordMatch, defaultSave, SAVE_KEY } from '../../src/save/save.ts';
import { ACHIEVEMENTS, checkAchievements } from '../../src/core/achievements.ts';

// localStorage mock（node 环境）
const store = new Map<string, string>();
const mockStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
};
Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true, writable: true });

describe('存檔系統', () => {
  beforeEach(() => {
    store.clear();
  });

  it('無存檔時返回默認值', () => {
    const save = loadSave();
    expect(save.version).toBe(defaultSave().version);
    expect(save.stats.matches).toBe(0);
    expect(save.achievements).toEqual({});
  });

  it('持久化与讀取', () => {
    const save = defaultSave();
    save.settings.difficulty = 'hard';
    save.settings.character = 2;
    save.stats.matches = 3;
    persistSave(save);
    const loaded = loadSave();
    expect(loaded.settings.difficulty).toBe('hard');
    expect(loaded.settings.character).toBe(2);
    expect(loaded.stats.matches).toBe(3);
  });

  it('損坏的存檔自動重建（不崩潰、不丟整個存儲）', () => {
    store.set(SAVE_KEY, '{ not valid json !!!');
    const save = loadSave();
    expect(save.stats.matches).toBe(0);
    // 重建後可正常持久化
    persistSave(save);
    expect(loadSave().version).toBe(save.version);
  });

  it('版本不符的存檔會被重設', () => {
    const bad = { ...defaultSave(), version: 999 };
    store.set(SAVE_KEY, JSON.stringify(bad));
    const save = loadSave();
    expect(save.version).toBe(defaultSave().version);
  });

  it('重置存檔清除資料', () => {
    const save = defaultSave();
    save.settings.difficulty = 'hard';
    save.stats.matches = 9;
    persistSave(save);
    resetSave();
    const fresh = loadSave();
    expect(fresh.settings.difficulty).toBe('normal');
    expect(fresh.stats.matches).toBe(0);
  });

  it('recordMatch 累計統計並返回新成就', () => {
    const save = defaultSave();
    const unlocked = recordMatch(save, { won: true, escaped: true, stars: 5, survivalScore: 0, dashUses: 1 });
    expect(save.stats.matches).toBe(1);
    expect(save.stats.wins).toBe(1);
    expect(save.stats.escapes).toBe(1);
    expect(unlocked.length).toBeGreaterThan(0);
    expect(unlocked.every((id) => ACHIEVEMENTS.some((a) => a.id === id))).toBe(true);
  });
});

describe('成就系統', () => {
  beforeEach(() => {
    store.clear();
  });

  it('首次游玩、首次獲勝、首次逃生成就', () => {
    const host = defaultSave();
    host.stats.matches = 1; // recordMatch 會先累計場次再檢查成就
    const r1 = checkAchievements(host, { won: true, escaped: true, stars: 5, survivalScore: 0, dashUses: 0 });
    expect(r1).toContain('first-play');
    expect(r1).toContain('first-win');
    expect(r1).toContain('first-escape');
    // 不重複解鎖
    const host2 = defaultSave();
    host2.stats.matches = 1;
    host2.stats.wins = 1;
    host2.stats.escapes = 1;
    host2.achievements = { 'first-play': 1, 'first-win': 1, 'first-escape': 1 };
    const r2 = checkAchievements(host2, { won: true, escaped: true, stars: 5, survivalScore: 0, dashUses: 0 });
    expect(r2.filter((id) => ['first-play', 'first-win', 'first-escape'].includes(id))).toEqual([]);
  });

  it('星星收藏家与十場/五勝成就', () => {
    const host = defaultSave();
    host.stats.matches = 10;
    const r = checkAchievements(host, { won: true, escaped: false, stars: 5, survivalScore: 0, dashUses: 0 });
    expect(r).toContain('ten-matches');
    const host2 = defaultSave();
    host2.stats.matches = 4;
    host2.stats.wins = 5;
    host2.achievements = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, 1]).slice(0, 5));
    const r2 = checkAchievements(host2, { won: true, escaped: true, stars: 5, survivalScore: 0, dashUses: 0 });
    expect(r2).toContain('five-wins');
  });

  it('成就為一次性解鎖且記錄時間戳', () => {
    const host = defaultSave();
    host.stats.matches = 1;
    const ids = checkAchievements(host, { won: false, escaped: false, stars: 2, survivalScore: 0, dashUses: 0 });
    expect(ids).toContain('first-play');
    host.achievements['first-play'] = Date.now();
    const again = checkAchievements(host, { won: false, escaped: false, stars: 2, survivalScore: 0, dashUses: 0 });
    expect(again).not.toContain('first-play');
  });
});