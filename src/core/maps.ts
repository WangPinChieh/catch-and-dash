import type { MapDef, Point, TileType } from './types.ts';
import { TILE } from './types.ts';

/**
 * 地圖以程式化方式產生：外圍牆 + 內部牆方塊 + 草叢，
 * 確保環形通道可通過。特殊點（出生點、逃生點）在執行期由
 * 模擬器從可達地板格中隨機挑選，達到「隨機位置 + 安全出生」目標。
 */

interface RectSpec {
  x: number;
  y: number;
  w: number;
  h: number;
}

type BushSpec = RectSpec;

interface MapBuilder {
  id: string;
  name: string;
  cols: number;
  rows: number;
  walls: RectSpec[];
  bushes: BushSpec[];
  /** 預選出生點候選（tile 座標，需為地板） */
  spawnThief: Point[];
  spawnPolice: Point[];
  escapeSpots: Point[];
  jail?: Point;
}

function build(spec: MapBuilder): MapDef {
  const { cols, rows } = spec;
  const tiles: TileType[] = new Array(cols * rows).fill(0);
  const set = (x: number, y: number, t: TileType) => {
    if (x >= 0 && y >= 0 && x < cols && y < rows) tiles[y * cols + x] = t;
  };
  // 外牆
  for (let x = 0; x < cols; x++) {
    set(x, 0, 1);
    set(x, rows - 1, 1);
  }
  for (let y = 0; y < rows; y++) {
    set(0, y, 1);
    set(cols - 1, y, 1);
  }
  for (const w of spec.walls) {
    for (let y = w.y; y < w.y + w.h; y++) for (let x = w.x; x < w.x + w.w; x++) set(x, y, 1);
  }
  for (const b of spec.bushes) {
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
      if (tiles[y * cols + x] === 0) set(x, y, 2);
    }
  }
  return {
    id: spec.id,
    name: spec.name,
    cols,
    rows,
    starSpots: [],
    tiles,
    spawnThief: spec.spawnThief,
    spawnPolice: spec.spawnPolice,
    escapeSpots: spec.escapeSpots,
    itemSpots: [],
    jail: spec.jail,
  };
}

/** 遊樂園：中央四個鞦韆區方塊 + 草叢，環形通道寬 2 格。 */
const amusement = build({
  id: 'amusement',
  name: '糖果遊樂園',
  cols: 25,
  rows: 17,
  walls: [
    { x: 6, y: 4, w: 5, h: 3 },
    { x: 14, y: 4, w: 5, h: 3 },
    { x: 6, y: 10, w: 5, h: 3 },
    { x: 14, y: 10, w: 5, h: 3 },
    { x: 11, y: 7, w: 3, h: 3 },
  ],
  bushes: [
    { x: 3, y: 7, w: 2, h: 3 },
    { x: 20, y: 7, w: 2, h: 3 },
    { x: 11, y: 2, w: 3, h: 1 },
    { x: 11, y: 14, w: 3, h: 1 },
    { x: 7, y: 8, w: 2, h: 1 },
    { x: 16, y: 8, w: 2, h: 1 },
  ],
  spawnThief: [
    { x: 2, y: 2 },
    { x: 22, y: 14 },
  ],
  spawnPolice: [
    { x: 22, y: 2 },
    { x: 2, y: 14 },
    { x: 12, y: 1 },
  ],
  escapeSpots: [
    { x: 12, y: 6 },
    { x: 2, y: 8 },
    { x: 22, y: 8 },
    { x: 12, y: 2 },
  ],
  jail: { x: 12, y: 15 },
});

/** 迷宮：較窄通道與較多死角。 */
const maze = build({
  id: 'maze',
  name: '星星迷宮',
  cols: 25,
  rows: 17,
  walls: [
    { x: 4, y: 2, w: 1, h: 6 },
    { x: 4, y: 10, w: 1, h: 5 },
    { x: 8, y: 4, w: 1, h: 9 },
    { x: 8, y: 2, w: 1, h: 1 },
    { x: 12, y: 2, w: 1, h: 5 },
    { x: 12, y: 9, w: 1, h: 6 },
    { x: 16, y: 4, w: 1, h: 9 },
    { x: 20, y: 2, w: 1, h: 6 },
    { x: 20, y: 10, w: 1, h: 5 },
    { x: 5, y: 8, w: 2, h: 1 },
    { x: 13, y: 7, w: 2, h: 1 },
    { x: 17, y: 2, w: 2, h: 1 },
    { x: 9, y: 14, w: 2, h: 1 },
    { x: 21, y: 8, w: 2, h: 1 },
  ],
  bushes: [
    { x: 2, y: 7, w: 1, h: 3 },
    { x: 23, y: 7, w: 1, h: 3 },
    { x: 10, y: 2, w: 1, h: 2 },
    { x: 14, y: 13, w: 1, h: 2 },
    { x: 6, y: 12, w: 1, h: 3 },
    { x: 18, y: 12, w: 1, h: 3 },
  ],
  spawnThief: [
    { x: 2, y: 2 },
    { x: 22, y: 14 },
  ],
  spawnPolice: [
    { x: 22, y: 2 },
    { x: 2, y: 14 },
    { x: 10, y: 8 },
  ],
  escapeSpots: [
    { x: 2, y: 8 },
    { x: 22, y: 9 },
    { x: 12, y: 15 },
  ],
  jail: { x: 12, y: 1 },
});

/** 公園：開闊草地、樹木方塊與草叢藏身處。 */
const park = build({
  id: 'park',
  name: '陽光公園',
  cols: 25,
  rows: 17,
  walls: [
    { x: 5, y: 3, w: 2, h: 2 },
    { x: 18, y: 3, w: 2, h: 2 },
    { x: 5, y: 12, w: 2, h: 2 },
    { x: 18, y: 12, w: 2, h: 2 },
    { x: 11, y: 5, w: 3, h: 2 },
    { x: 11, y: 10, w: 3, h: 2 },
    { x: 2, y: 7, w: 2, h: 3 },
    { x: 21, y: 7, w: 2, h: 3 },
  ],
  bushes: [
    { x: 8, y: 7, w: 3, h: 3 },
    { x: 14, y: 7, w: 3, h: 3 },
    { x: 3, y: 2, w: 2, h: 2 },
    { x: 20, y: 2, w: 2, h: 2 },
    { x: 3, y: 13, w: 2, h: 2 },
    { x: 20, y: 13, w: 2, h: 2 },
    { x: 11, y: 2, w: 3, h: 1 },
    { x: 11, y: 14, w: 3, h: 1 },
  ],
  spawnThief: [
    { x: 2, y: 2 },
    { x: 22, y: 2 },
  ],
  spawnPolice: [
    { x: 12, y: 8 },
    { x: 2, y: 15 },
    { x: 22, y: 15 },
  ],
  escapeSpots: [
    { x: 12, y: 1 },
    { x: 12, y: 15 },
    { x: 1, y: 8 },
  ],
  jail: { x: 12, y: 8 },
});

export const MAPS: Record<string, MapDef> = {
  [amusement.id]: amusement,
  [maze.id]: maze,
  [park.id]: park,
};

export const MAP_IDS = Object.keys(MAPS);

export function getMap(id: string): MapDef {
  const map = MAPS[id];
  if (!map) throw new Error(`未知地圖: ${id}`);
  return map;
}

export function tileAt(map: MapDef, tx: number, ty: number): TileType {
  if (tx < 0 || ty < 0 || tx >= map.cols || ty >= map.rows) return 1;
  return map.tiles[ty * map.cols + tx] as TileType;
}

export function tileAtWorld(map: MapDef, x: number, y: number): TileType {
  return tileAt(map, Math.floor(x / TILE), Math.floor(y / TILE));
}

export function isWall(map: MapDef, x: number, y: number): boolean {
  return tileAtWorld(map, x, y) === 1;
}

export function isWallTile(map: MapDef, tx: number, ty: number): boolean {
  return tileAt(map, tx, ty) === 1;
}

/**
 * BFS 檢查地圖連通性：從任一出生點出發，
 * 所有逃生點、星星候選位都必須可達。
 */
export function checkConnectivity(map: MapDef): { ok: boolean; reason: string } {
  const start = map.spawnThief[0] ?? { x: 1, y: 1 };
  const key = (p: Point) => `${p.x},${p.y}`;
  const seen = new Set<string>();
  const queue: Point[] = [start];
  seen.add(key(start));
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (queue.length > 0) {
    const cur = queue.shift() as Point;
    for (const [dx, dy] of dirs) {
      const nx = cur.x + (dx ?? 0);
      const ny = cur.y + (dy ?? 0);
      if (isWallTile(map, nx, ny)) continue;
      const k = `${nx},${ny}`;
      if (!seen.has(k)) {
        seen.add(k);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  const targets: Point[] = [...map.spawnPolice, ...map.escapeSpots];
  if (map.jail) targets.push(map.jail);
  for (const t of targets) {
    if (!seen.has(key(t))) {
      return { ok: false, reason: `目標點 (${t.x},${t.y}) 不可達` };
    }
    if (isWallTile(map, t.x, t.y)) {
      return { ok: false, reason: `目標點 (${t.x},${t.y}) 是牆` };
    }
  }
  // 檢查可通行地板比例，避免迷宮過度阻塞
  let floor = 0;
  let reachable = 0;
  for (let y = 0; y < map.rows; y++) {
    for (let x = 0; x < map.cols; x++) {
      if (!isWallTile(map, x, y)) {
        floor++;
        if (seen.has(`${x},${y}`)) reachable++;
      }
    }
  }
  if (reachable < floor * 0.9) {
    return { ok: false, reason: `只有 ${reachable}/${floor} 地板可達` };
  }
  return { ok: true, reason: 'ok' };
}