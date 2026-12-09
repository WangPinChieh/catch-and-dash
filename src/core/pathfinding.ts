import type { MapDef, Point } from './types.ts';
import { isWallTile } from './maps.ts';

/**
 * A* 尋路（8 向、禁止穿牆角）。回傳 tile 路徑（含終點，不含起點）。
 * 目標或起點是牆時，退回最近的可達地板格。
 */
export function findPath(map: MapDef, start: Point, goal: Point): Point[] {
  const cols = map.cols;
  if (isWallTile(map, goal.x, goal.y)) return [];
  if (isWallTile(map, start.x, start.y)) return [];
  if (start.x === goal.x && start.y === goal.y) return [];

  const key = (x: number, y: number) => y * cols + x;
  const open: number[] = [key(start.x, start.y)];
  const gScore = new Map<number, number>();
  const fScore = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();
  gScore.set(key(start.x, start.y), 0);
  fScore.set(key(start.x, start.y), heuristic(start, goal));

  const goalKey = key(goal.x, goal.y);
  let guard = 0;
  while (open.length > 0 && guard++ < 4000) {
    // 取 f 最小
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if ((fScore.get(open[i] as number) ?? Infinity) < (fScore.get(open[bestIdx] as number) ?? Infinity)) {
        bestIdx = i;
      }
    }
    const current = open.splice(bestIdx, 1)[0] as number;
    if (current === goalKey) return reconstruct(cameFrom, current, cols);
    closed.add(current);
    const cx = current % cols;
    const cy = Math.floor(current / cols);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (isWallTile(map, nx, ny)) continue;
        // 禁止斜向穿過牆角
        if (dx !== 0 && dy !== 0 && (isWallTile(map, cx + dx, cy) || isWallTile(map, cx, cy + dy))) continue;
        const nk = key(nx, ny);
        if (closed.has(nk)) continue;
        const moveCost = dx !== 0 && dy !== 0 ? 1.4142 : 1;
        const tentative = (gScore.get(current) ?? Infinity) + moveCost;
        if (tentative < (gScore.get(nk) ?? Infinity)) {
          cameFrom.set(nk, current);
          gScore.set(nk, tentative);
          fScore.set(nk, tentative + heuristic({ x: nx, y: ny }, goal));
          if (!open.includes(nk)) open.push(nk);
        }
      }
    }
  }
  return [];
}

function heuristic(a: Point, b: Point): number {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
}

function reconstruct(cameFrom: Map<number, number>, current: number, cols: number): Point[] {
  const path: Point[] = [];
  while (cameFrom.has(current)) {
    path.push({ x: current % cols, y: Math.floor(current / cols) });
    current = cameFrom.get(current) as number;
  }
  path.reverse();
  return path;
}

/** 尋找距離某點最近的地板格（BFS 半徑 expands）。 */
export function nearestFloor(map: MapDef, p: Point): Point | null {
  if (!isWallTile(map, p.x, p.y)) return p;
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = p.x + dx;
        const ny = p.y + dy;
        if (!isWallTile(map, nx, ny)) return { x: nx, y: ny };
      }
    }
  }
  return null;
}