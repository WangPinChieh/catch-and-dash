import { describe, it, expect } from 'vitest';
import { MAPS, MAP_IDS, getMap, tileAt, isWallTile, checkConnectivity } from '../../src/core/maps.ts';
import { TILE } from '../../src/core/types.ts';

describe('地圖', () => {
  it('至少三張地圖且 id 可查詢', () => {
    expect(MAP_IDS.length).toBeGreaterThanOrEqual(3);
    for (const id of MAP_IDS) {
      expect(getMap(id).id).toBe(id);
    }
  });

  it('每張地圖四周都是牆（封閉场地）', () => {
    for (const id of MAP_IDS) {
      const map = getMap(id);
      for (let x = 0; x < map.cols; x++) {
        expect(isWallTile(map, x, 0)).toBe(true);
        expect(isWallTile(map, x, map.rows - 1)).toBe(true);
      }
      for (let y = 0; y < map.rows; y++) {
        expect(isWallTile(map, 0, y)).toBe(true);
        expect(isWallTile(map, map.cols - 1, y)).toBe(true);
      }
    }
  });

  it('出生点、逃生点都是地板且至少 2 个逃生点', () => {
    for (const id of MAP_IDS) {
      const map = getMap(id);
      for (const p of [...map.spawnThief, ...map.spawnPolice]) {
        expect(tileAt(map, p.x, p.y)).not.toBe(1);
      }
      expect(map.escapeSpots.length).toBeGreaterThanOrEqual(2);
      for (const e of map.escapeSpots) {
        expect(tileAt(map, e.x, e.y)).not.toBe(1);
      }
    }
  });

  it('所有地圖通過連通性檢查（≥90% 可達）', () => {
    for (const id of MAP_IDS) {
      const result = checkConnectivity(getMap(id));
      expect(result.ok, `${id}: ${result.reason}`).toBe(true);
    }
  });

  it('未知地圖 id 拋出明確錯誤（呼叫端需驗證）', () => {
    expect(() => getMap('does-not-exist')).toThrow(/未知地圖/);
  });

  it('tile 座標与世界座標一致', () => {
    const map = MAPS['amusement'];
    if (!map) throw new Error('missing map');
    expect(tileAt(map, 0, 0)).toBe(1);
    expect(isWallTile(map, 0, 0)).toBe(true);
    void TILE;
  });
});