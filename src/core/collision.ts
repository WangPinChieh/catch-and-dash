import type { MapDef } from './types.ts';
import { TILE } from './types.ts';
import { isWallTile, tileAt } from './maps.ts';

/**
 * 圓形角色 vs 牆壁的移動碰撞：分軸移動，碰撞時沿牆滑行。
 * 角色以半徑 r 的圓表示，碰撞檢查取角色包圍盒覆蓋的地格。
 */
export function moveWithCollision(
  map: MapDef,
  x: number,
  y: number,
  dx: number,
  dy: number,
  radius: number,
): { x: number; y: number } {
  let nx = x + dx;
  let ny = y + dy;

  // X 軸
  if (dx !== 0) {
    if (collides(map, nx, y, radius)) {
      nx = resolveAxis(map, x, nx, y, radius, true);
    }
  }
  // Y 軸
  if (dy !== 0) {
    if (collides(map, nx, ny, radius)) {
      ny = resolveAxis(map, y, ny, nx, radius, false);
    }
  }
  return { x: nx, y: ny };
}

function collides(map: MapDef, cx: number, cy: number, r: number): boolean {
  const minTx = Math.floor((cx - r) / TILE);
  const maxTx = Math.floor((cx + r) / TILE);
  const minTy = Math.floor((cy - r) / TILE);
  const maxTy = Math.floor((cy + r) / TILE);
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (!isWallTile(map, tx, ty)) continue;
      // 圓與 AABB 最接近點距離
      const closestX = Math.max(tx * TILE, Math.min(cx, (tx + 1) * TILE));
      const closestY = Math.max(ty * TILE, Math.min(cy, (ty + 1) * TILE));
      const ddx = cx - closestX;
      const ddy = cy - closestY;
      if (ddx * ddx + ddy * ddy < r * r) return true;
    }
  }
  return false;
}

/** 沿牆面貼齊：把座標推到不碰撞的位置。 */
function resolveAxis(
  map: MapDef,
  from: number,
  to: number,
  other: number,
  r: number,
  xAxis: boolean,
): number {
  const step = 0.5;
  const dir = Math.sign(to - from);
  let pos = to;
  while (dir !== 0 && Math.abs(pos - from) > step) {
    pos -= dir * step;
    if (!collides(map, xAxis ? pos : other, xAxis ? other : pos, r)) return pos;
  }
  return from;
}

/** 兩點之間視線是否被牆阻擋（网格 DDA）。 */
export function hasLineOfSight(map: MapDef, x0: number, y0: number, x1: number, y1: number): boolean {
  const t0x = x0 / TILE;
  const t0y = y0 / TILE;
  const t1x = x1 / TILE;
  const t1y = y1 / TILE;
  let tx = Math.floor(t0x);
  let ty = Math.floor(t0y);
  const ex = Math.floor(t1x);
  const ey = Math.floor(t1y);
  if (tx === ex && ty === ey) return true;
  const dx = t1x - t0x;
  const dy = t1y - t0y;
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const deltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const deltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let maxX: number;
  let maxY: number;
  if (dx > 0) maxX = ((tx + 1 - t0x) / dx);
  else maxX = ((tx - t0x) / dx);
  if (dy > 0) maxY = ((ty + 1 - t0y) / dy);
  else maxY = ((ty - t0y) / dy);
  if (!isFinite(maxX)) maxX = Infinity;
  if (!isFinite(maxY)) maxY = Infinity;
  let guard = 0;
  while ((tx !== ex || ty !== ey) && guard++ < 200) {
    if (maxX < maxY) {
      tx += stepX;
      maxX += deltaX;
    } else {
      ty += stepY;
      maxY += deltaY;
    }
    if (tx === ex && ty === ey) break;
    if (tileAt(map, tx, ty) === 1) return false;
  }
  return true;
}

/** 兩點距離（像素）。 */
export function dist(x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  return Math.sqrt(dx * dx + dy * dy);
}