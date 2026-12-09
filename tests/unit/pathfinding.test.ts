import { describe, it, expect } from 'vitest';
import { findPath, nearestFloor } from '../../src/core/pathfinding.ts';
import { getMap } from '../../src/core/maps.ts';
import { isWallTile } from '../../src/core/maps.ts';

describe('A* 尋路', () => {
  const map = getMap('amusement');

  it('找到相連地板之間的路徑且全程無牆', () => {
    const a = map.spawnThief[0];
    const b = map.spawnPolice[0];
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    if (!a || !b) return;
    const path = findPath(map, a, b);
    expect(path.length).toBeGreaterThan(0);
    for (const p of path) {
      expect(isWallTile(map, p.x, p.y)).toBe(false);
    }
    // 路徑連續（每步相鄰）
    let prev = a;
    for (const p of path) {
      const d = Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
      expect(d).toBeLessThanOrEqual(Math.SQRT2 + 0.01);
      prev = p;
    }
  });

  it('目標是牆時回傳空路徑', () => {
    const path = findPath(map, map.spawnThief[0] ?? { x: 1, y: 1 }, { x: 0, y: 0 });
    expect(path).toEqual([]);
  });

  it('起點與終點相同回傳空路徑', () => {
    const p = map.spawnThief[0] ?? { x: 1, y: 1 };
    expect(findPath(map, p, p)).toEqual([]);
  });

  it('nearestFloor 找到附近地板', () => {
    const f = nearestFloor(map, { x: 0, y: 0 });
    expect(f).not.toBeNull();
    if (f) expect(isWallTile(map, f.x, f.y)).toBe(false);
  });
});