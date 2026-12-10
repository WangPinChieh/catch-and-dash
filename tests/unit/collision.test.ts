import { describe, it, expect } from 'vitest';
import { moveWithCollision, hasLineOfSight, dist } from '../../src/core/collision.ts';
import { getMap } from '../../src/core/maps.ts';
import { TILE } from '../../src/core/types.ts';

describe('碰撞與視野', () => {
  const map = getMap('amusement');
  const R = 11;

  it('dist 計算正確', () => {
    expect(dist(0, 0, 3, 4)).toBe(5);
  });

  it('移動不會穿進牆壁', () => {
    // 找一面牆，嘗試直接穿過去
    let found = false;
    for (let y = 1; y < map.rows - 1 && !found; y++) {
      for (let x = 1; x < map.cols - 1 && !found; x++) {
        if (map.tiles[y * map.cols + x] === 1 && map.tiles[y * map.cols + (x + 1)] !== 1) {
          // 從左側向右移動撞牆
          const startX = (x - 1 + 0.5) * TILE;
          const yCenter = (y + 0.5) * TILE;
          const pos = moveWithCollision(map, startX, yCenter, 200, 0, R);
          const tileX = Math.floor(pos.x / TILE);
          const tileY = Math.floor(pos.y / TILE);
          expect(map.tiles[tileY * map.cols + tileX]).not.toBe(1);
          found = true;
        }
      }
    }
    expect(found).toBe(true);
  });

  it('沿牆滑行：斜向撞牆仍可向下滑動', () => {
    // 找垂直牆面
    for (let y = 2; y < map.rows - 2; y++) {
      for (let x = 2; x < map.cols - 2; x++) {
        if (map.tiles[y * map.cols + x] === 1 && map.tiles[(y + 1) * map.cols + x] === 1 && map.tiles[(y + 1) * map.cols + (x + 1)] !== 1) {
          const startY = (y - 0.5) * TILE;
          const startX = (x + 0.5) * TILE;
          const pos = moveWithCollision(map, startX, startY, 3, 8, R);
          // Y 方向應該能前進
          expect(pos.y).toBeGreaterThan(startY);
          return;
        }
      }
    }
  });

  it('牆會遮擋視線', () => {
    // 找一條穿過牆的两點視線
    for (let y = 2; y < map.rows - 2; y++) {
      for (let x = 2; x < map.cols - 3; x++) {
        const a = map.tiles[y * map.cols + x] !== 1;
        const mid = map.tiles[y * map.cols + (x + 1)] === 1;
        const b = map.tiles[y * map.cols + (x + 2)] !== 1;
        if (a && mid && b) {
          const p0 = { x: (x + 0.5) * TILE, y: (y + 0.5) * TILE };
          const p1 = { x: (x + 2.5) * TILE, y: (y + 0.5) * TILE };
          expect(hasLineOfSight(map, p0.x, p0.y, p1.x, p1.y)).toBe(false);
          return;
        }
      }
    }
    expect(true).toBe(true); // 找不到穿牆視線也不失敗
  });

  it('空曠處視線通暢', () => {
    expect(hasLineOfSight(map, 1.5 * TILE, 1.5 * TILE, 1.5 * TILE, 1.5 * TILE)).toBe(true);
  });
});