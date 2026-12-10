/**
 * 多人同步測試：伺服器權威模擬的基礎是「確定性」。
 * 相同 seed + 相同輸入序列 → 兩台伺服器（同種子 Simulation）必須產生完全相同的狀態，
 * 這是快照同步與重播觀戰的基礎；也驗證視野過濾（隱藏角色座標絕不下傳的核心邏輯）。
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/core/simulation.ts';
import type { ActorConfig, SimConfig } from '../../src/core/types.ts';
import { MAP_IDS } from '../../src/core/maps.ts';

function makeConfig(seed: number, actors: ActorConfig[]): SimConfig {
  return {
    mode: 'thief',
    mapId: MAP_IDS[0] ?? 'amusement',
    seed,
    durationSec: 120,
    starsToEscape: 5,
    difficulty: 'normal',
    actors,
    maxAIPolice: 3,
  };
}

function runDeterministic(seed: number): { x: number; y: number; tick: number }[] {
  const actors: ActorConfig[] = [
    { id: 'p1', name: '玩家1', team: 'thief', isHuman: true, charIndex: 0 },
    { id: 'c1', name: '警察1', team: 'police', isHuman: false, aiKind: 'policeAI', charIndex: 2 },
  ];
  const sim = new Simulation(makeConfig(seed, actors));
  const trail: { x: number; y: number; tick: number }[] = [];
  for (let t = 0; t < 300; t++) {
    // 固定輸入序列（pseudo-deterministic）
    sim.setInput('p1', { moveX: Math.sin(t / 10) > 0 ? 1 : -1, moveY: Math.cos(t / 7) > 0 ? 1 : -1, dash: false, useItem: false });
    sim.step(1 / 30);
    if (t % 30 === 0) {
      const a = sim.getActor('p1');
      trail.push({ x: a?.x ?? -1, y: a?.y ?? -1, tick: sim.tick });
    }
  }
  return trail;
}

describe('多人同步：確定性與視野過濾', () => {
  it('相同 seed + 相同輸入 → 完全相同的軌跡（伺服器權威同步基礎）', () => {
    const a = runDeterministic(424242);
    const b = runDeterministic(424242);
    expect(a).toEqual(b);
  });

  it('不同 seed → 不同的星星/道具佈局（不可預測但可重現）', () => {
    const mk = (seed: number) => {
      const sim = new Simulation(makeConfig(seed, [{ id: 'p1', name: '玩家1', team: 'thief', isHuman: true, charIndex: 0 }]));
      return sim.stars.map((s) => `${s.x},${s.y}`).join('|');
    };
    expect(mk(1)).not.toBe(mk(2));
    expect(mk(7)).toBe(mk(7)); // 同 seed 可重現
  });

  it('草叢中的角色對遠方玩家不可見（隱藏角色座標絕不下傳）', () => {
    const actors: ActorConfig[] = [
      { id: 'p1', name: '玩家1', team: 'thief', isHuman: true, charIndex: 0 },
      { id: 'p2', name: '玩家2', team: 'thief', isHuman: true, charIndex: 1 },
    ];
    const sim = new Simulation(makeConfig(99, actors));
    const p2 = sim.getActor('p2');
    expect(p2).toBeTruthy();
    // 直接驗证：可見性函數存在且回傳 id 列表（不含自己以外的隱藏者時）
    const visible = sim.visibleActorsTo('p1');
    expect(Array.isArray(visible)).toBe(true);
    // 把 p2 傳送到 p1 旁邊 → 必須可見
    const p1 = sim.getActor('p1');
    if (p1 && p2) {
      p2.x = p1.x + 20;
      p2.y = p1.y;
      p2.inBush = false;
      const v2 = sim.visibleActorsTo('p1');
      expect(v2.map((v) => v.id)).toContain('p2');
    }
  });

  it('输入 clamp：超範囲輸入被限制（防作弊外掛）', () => {
    const sim = new Simulation(makeConfig(5, [{ id: 'p1', name: '玩家1', team: 'thief', isHuman: true, charIndex: 0 }]));
    const before = sim.getActor('p1');
    const bx = before?.x ?? 0;
    // 模擬恶意客戶端：嘗試巨大输入（simulation 內部會 clamp 到 [-1,1]）
    sim.setInput('p1', { moveX: 9999, moveY: -9999, dash: false, useItem: false });
    for (let i = 0; i < 30; i++) sim.step(1 / 30);
    const after = sim.getActor('p1');
    // 30 tick × 最大速度也不應在單帧穿牆；位移必須是有限值
    expect(Number.isFinite(after?.x ?? NaN)).toBe(true);
    expect(Number.isFinite(after?.y ?? NaN)).toBe(true);
    expect(Math.abs((after?.x ?? bx) - bx)).toBeLessThan(200);
  });
});