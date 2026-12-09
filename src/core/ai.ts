import type { Simulation } from './simulation.ts';
import type { ActorState, Point } from './types.ts';
import { DIFFICULTY_PARAMS, TILE } from './types.ts';
import { findPath, nearestFloor } from './pathfinding.ts';
import { tileAt } from './maps.ts';
import { dist } from './collision.ts';

/**
 * AI 行為：有限狀態機（巡邏 → 發現 → 追逐 → 失去目標 → 搜索 → 返回巡邏）。
 * AI 只使用「看得見」的資訊（sim.canSee），追逐目標是最後看見的位置，
 * 不會直接讀取不可見對手座標。難度只調整反應時間、搜索與協作。
 */
export function updateAI(sim: Simulation, actor: ActorState, dt: number): void {
  const ai = actor.ai;
  if (!ai) return;
  const params = DIFFICULTY_PARAMS[sim.config.difficulty];
  ai.reactionTimer -= dt;
  ai.repathTimer -= dt;
  ai.wanderTimer -= dt;

  if (ai.kind === 'policeAI') policeBrain(sim, actor, dt, params);
  else thiefBrain(sim, actor, dt, params);

  followPath(sim, actor, dt);
}

interface DiffParams {
  reactionSec: number;
  searchSec: number;
  repathSec: number;
  visionTiles: number;
  shareRangeTiles: number;
  wanderSec: number;
}

function visibleFoes(sim: Simulation, actor: ActorState): ActorState[] {
  return sim.actors.filter(
    (o) => o.team !== actor.team && !o.caught && !o.escaped && sim.canSee(actor, o),
  );
}

function nearestOf(foes: ActorState[], x: number, y: number): ActorState | null {
  let best: ActorState | null = null;
  let bestD = Infinity;
  for (const f of foes) {
    const d = dist(x, y, f.x, f.y);
    if (d < bestD) {
      bestD = d;
      best = f;
    }
  }
  return best;
}

function policeBrain(sim: Simulation, actor: ActorState, _dt: number, params: DiffParams): void {
  const ai = actor.ai;
  if (!ai) return;
  const seen = visibleFoes(sim, actor);
  const target = nearestOf(seen, actor.x, actor.y);

  if (target) {
    // 隊友共享目標（協作）：難度決定共享範圍
    let sharedTarget: ActorState | null = target;
    if (params.shareRangeTiles > 0 && ai.fsm !== 'chase') {
      for (const mate of sim.actors) {
        if (mate.id === actor.id || mate.team !== 'police' || !mate.ai) continue;
        if (mate.ai.fsm === 'chase' && mate.ai.lastSeen) {
          const d = dist(actor.x, actor.y, mate.ai.lastSeen.x, mate.ai.lastSeen.y);
          if (d <= params.shareRangeTiles * TILE) {
            sharedTarget = { ...actor, x: mate.ai.lastSeen.x, y: mate.ai.lastSeen.y, team: 'thief' } as ActorState;
            break;
          }
        }
      }
    }
    if (ai.fsm !== 'chase' && ai.reactionTimer > 0) {
      // 反應時間內：記錄所見位置但暫不追逐（難度差異的體現）
      ai.lastSeen = { x: target.x, y: target.y };
      ai.lastSeenAt = sim.elapsed;
      return;
    }
    if (ai.fsm !== 'chase') ai.reactionTimer = params.reactionSec;
    ai.fsm = 'chase';
    ai.lastSeen = { x: sharedTarget.x, y: sharedTarget.y };
    ai.lastSeenAt = sim.elapsed;
    ai.target = { x: sharedTarget.x, y: sharedTarget.y };
    ai.repathTimer = 0;
    return;
  }

  if (ai.fsm === 'chase') {
    // 失去目標：轉入搜索
    ai.fsm = 'search';
    ai.searchTimer = params.searchSec;
    ai.target = ai.lastSeen ? { ...ai.lastSeen } : null;
    ai.wanderTimer = 0;
    return;
  }

  if (ai.fsm === 'search') {
    ai.searchTimer -= _dt;
    if (ai.searchTimer <= 0) {
      ai.fsm = 'patrol';
      ai.patrolTarget = null;
      ai.target = null;
      return;
    }
    // 在最後看見位置附近巡迴搜索
    if (ai.wanderTimer <= 0 || ai.path.length === 0) {
      ai.wanderTimer = 0.8;
      const around = randomFloorNear(sim, ai.lastSeen ?? { x: 2, y: 2 }, 4);
      if (around) setPathTarget(sim, actor, around);
    }
    return;
  }

  // patrol
  if (ai.wanderTimer <= 0 || ai.path.length === 0) {
    ai.wanderTimer = params.wanderSec + sim.rng.range(0, 1.5);
    const spot = randomFloorTile(sim);
    if (spot) setPathTarget(sim, actor, spot);
  }
}

function thiefBrain(sim: Simulation, actor: ActorState, _dt: number, params: DiffParams): void {
  const ai = actor.ai;
  if (!ai) return;
  const seen = visibleFoes(sim, actor);
  const nearestPolice = nearestOf(seen, actor.x, actor.y);
  const policeDist = nearestPolice ? dist(actor.x, actor.y, nearestPolice.x, nearestPolice.y) : Infinity;

  // 逃脫：警察靠近時 fleeing
  if (nearestPolice && policeDist < 4.5 * TILE) {
    ai.fsm = 'flee';
    if (ai.wanderTimer <= 0 || ai.path.length === 0) {
      ai.wanderTimer = 1.2;
      const spot = farthestFloorFrom(sim, nearestPolice.x, nearestPolice.y);
      if (spot) setPathTarget(sim, actor, spot);
    }
    // 逃跑時衝刺與使用道具
    if (policeDist < 3 * TILE && actor.dashCooldown <= 0 && actor.dashTimer <= 0) {
      sim.triggerDash(actor);
    }
    if (actor.item === 'shoes' && policeDist < 3.5 * TILE) {
      sim.useItem(actor);
    }
    return;
  }

  if (ai.fsm === 'flee') {
    ai.fsm = 'patrol';
    ai.path = [];
  }

  const need = sim.config.starsToEscape;
  if (actor.stars < need) {
    // 前往最近星星
    let bestStar: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const s of sim.stars) {
      if (s.taken) continue;
      const d = dist(actor.x, actor.y, s.x, s.y);
      if (d < bestD) {
        bestD = d;
        bestStar = s;
      }
    }
    if (bestStar) {
      ai.fsm = 'toStar';
      ai.target = { x: bestStar.x, y: bestStar.y };
      if (ai.repathTimer <= 0 || ai.path.length === 0) {
        ai.repathTimer = params.repathSec;
        setPathWorld(sim, actor, bestStar);
      }
      // 星星很近且有警察追時衝刺
      if (bestD < 2 * TILE && policeDist < 3 * TILE && actor.dashCooldown <= 0) {
        sim.triggerDash(actor);
      }
      return;
    }
  }

  // 前往逃生點
  if (sim.escapePoint) {
    ai.fsm = 'toEscape';
    ai.target = { x: (sim.escapePoint.x + 0.5) * TILE, y: (sim.escapePoint.y + 0.5) * TILE };
    if (ai.repathTimer <= 0 || ai.path.length === 0) {
      ai.repathTimer = params.repathSec;
      setPathWorld(sim, actor, ai.target);
    }
    return;
  }

  // 沒有星星可撿： wandering
  if (ai.wanderTimer <= 0 || ai.path.length === 0) {
    ai.wanderTimer = params.wanderSec;
    const spot = randomFloorTile(sim);
    if (spot) setPathTarget(sim, actor, spot);
  }
}

function setPathTarget(sim: Simulation, actor: ActorState, tileTarget: Point): void {
  const ai = actor.ai;
  if (!ai) return;
  ai.patrolTarget = tileTarget;
  ai.target = { x: (tileTarget.x + 0.5) * TILE, y: (tileTarget.y + 0.5) * TILE };
  setPathWorld(sim, actor, ai.target);
}

function setPathWorld(sim: Simulation, actor: ActorState, worldTarget: Point): void {
  const ai = actor.ai;
  if (!ai) return;
  const start = {
    x: Math.floor(actor.x / TILE),
    y: Math.floor(actor.y / TILE),
  };
  const goal = nearestFloor(sim.map, {
    x: Math.floor(worldTarget.x / TILE),
    y: Math.floor(worldTarget.y / TILE),
  });
  if (!goal) {
    ai.path = [];
    return;
  }
  ai.path = findPath(sim.map, start, goal);
}

function followPath(sim: Simulation, actor: ActorState, _dt: number): void {
  const ai = actor.ai;
  if (!ai) return;
  // 直接跟隨目前可見目標（追逐中的即時修正）
  if (ai.fsm === 'chase' && ai.target) {
    const seen = visibleFoes(sim, actor);
    const t = nearestOf(seen, actor.x, actor.y);
    if (t) {
      ai.target = { x: t.x, y: t.y };
      ai.lastSeen = { x: t.x, y: t.y };
      ai.lastSeenAt = sim.elapsed;
      steerToward(sim, actor, t.x, t.y);
      return;
    }
  }
  if (ai.path.length === 0) {
    // 路徑耗盡但仍有目標：直接朝目標走（open field）
    if (ai.target) steerToward(sim, actor, ai.target.x, ai.target.y);
    return;
  }
  const wp = ai.path[0] as Point;
  const wx = (wp.x + 0.5) * TILE;
  const wy = (wp.y + 0.5) * TILE;
  if (dist(actor.x, actor.y, wx, wy) < TILE * 0.35) {
    ai.path.shift();
    return;
  }
  steerToward(sim, actor, wx, wy);
}

function steerToward(sim: Simulation, actor: ActorState, x: number, y: number): void {
  const dx = x - actor.x;
  const dy = y - actor.y;
  const len = Math.hypot(dx, dy);
  if (len < 2) {
    actor.moveX = 0;
    actor.moveY = 0;
    return;
  }
  // 簡單避開正前方牆壁
  const ahead = {
    x: actor.x + (dx / len) * TILE * 0.6,
    y: actor.y + (dy / len) * TILE * 0.6,
  };
  const tx = Math.floor(ahead.x / TILE);
  const ty = Math.floor(ahead.y / TILE);
  if (tileAt(sim.map, tx, ty) === 1) {
    // 卡牆時沿路徑走；沒有路徑則停下重算
    if (sim.tick % 30 === 0) setPathWorld(sim, actor, { x, y });
    actor.moveX = 0;
    actor.moveY = 0;
    return;
  }
  actor.moveX = dx / len;
  actor.moveY = dy / len;
}

function randomFloorTile(sim: Simulation): Point | null {
  const spots: Point[] = [];
  for (let y = 1; y < sim.map.rows - 1; y++) {
    for (let x = 1; x < sim.map.cols - 1; x++) {
      if (tileAt(sim.map, x, y) === 0) spots.push({ x, y });
    }
  }
  if (spots.length === 0) return null;
  return sim.rng.pick(spots);
}

function randomFloorNear(sim: Simulation, p: Point, radius: number): Point | null {
  for (let tries = 0; tries < 10; tries++) {
    const x = p.x + sim.rng.int(radius * 2 + 1) - radius;
    const y = p.y + sim.rng.int(radius * 2 + 1) - radius;
    if (tileAt(sim.map, x, y) === 0) return { x, y };
  }
  return null;
}

function farthestFloorFrom(sim: Simulation, x: number, y: number): Point | null {
  let best: Point | null = null;
  let bestD = -1;
  for (let tries = 0; tries < 12; tries++) {
    const spot = randomFloorTile(sim);
    if (!spot) break;
    const d = dist((spot.x + 0.5) * TILE, (spot.y + 0.5) * TILE, x, y);
    if (d > bestD) {
      bestD = d;
      best = spot;
    }
  }
  return best;
}

/** 取得 AI 目前狀態（除錯/測試用） */
export function aiStateOf(actor: ActorState) {
  return actor.ai?.fsm ?? null;
}