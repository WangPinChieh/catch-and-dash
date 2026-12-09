/** 共享型別定義：前端遊戲與 Cloudflare Worker 伺服器共用。 */

export const TILE = 32;

/** 地格類型：0 地板、1 牆壁、2 草叢（可通過、可躲藏） */
export type TileType = 0 | 1 | 2;

export interface Point {
  x: number;
  y: number;
}

export interface MapDef {
  id: string;
  name: string;
  cols: number;
  rows: number;
  /** y * cols + x */
  tiles: TileType[];
  spawnThief: Point[];
  spawnPolice: Point[];
  starSpots: Point[];
  escapeSpots: Point[];
  itemSpots: Point[];
  /** 合作救援模式的監牢位置（tile 座標） */
  jail?: Point;
}

export type Team = 'thief' | 'police';

export type ItemType = 'banana' | 'bubble' | 'shoes';

export type GameMode =
  | 'thief' // 單人：1 玩家小偷 vs 3 AI 警察
  | 'police' // 單人：玩家警察 vs AI 小偷
  | 'versus' // 本機雙人：小偷 vs 警察
  | 'survival' // 單人生存：收集星星計分，警察逐波增加
  | 'classic' // 線上經典：小偷隊 vs 警察隊
  | 'coop' // 線上合作救援
  | 'infection'; // 線上感染模式

export type Difficulty = 'easy' | 'normal' | 'hard';

export type AIKind = 'policeAI' | 'thiefAI';

export interface AIState {
  kind: AIKind;
  fsm: 'patrol' | 'chase' | 'search' | 'toStar' | 'toEscape' | 'flee';
  /** A* 路徑（tile 座標 waypoints） */
  path: Point[];
  /** AI 目前追逐的世界座標目標 */
  target: Point | null;
  lastSeen: Point | null;
  lastSeenAt: number;
  reactionTimer: number;
  repathTimer: number;
  wanderTimer: number;
  searchTimer: number;
  patrolTarget: Point | null;
}

export interface ActorState {
  id: string;
  name: string;
  team: Team;
  charIndex: number;
  isHuman: boolean;
  ai: AIState | null;
  /** 中心座標（像素） */
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  /** 目前移動輸入（已正規化） */
  moveX: number;
  moveY: number;
  dashRequested: boolean;
  useItemRequested: boolean;
  caught: boolean;
  escaped: boolean;
  inJail: boolean;
  stars: number;
  item: ItemType | null;
  slowTimer: number;
  boostTimer: number;
  bubbleTimer: number;
  dashTimer: number;
  dashCooldown: number;
  inBush: boolean;
  /** 剛被救出後的無敵時間（合作救援模式） */
  invulnTimer: number;
}

export interface GroundItem {
  id: number;
  type: ItemType;
  x: number;
  y: number;
}

export interface StarEntity {
  id: number;
  x: number;
  y: number;
  taken: boolean;
}

export type SimEventType =
  | 'roundStart'
  | 'roundEnd'
  | 'starTaken'
  | 'escape'
  | 'caught'
  | 'rescued'
  | 'infected'
  | 'itemPickup'
  | 'itemUsed'
  | 'slipped'
  | 'sprint'
  | 'spawn';

export interface SimEvent {
  type: SimEventType;
  actorId?: string;
  x?: number;
  y?: number;
  /** 事件額外資訊 */
  data?: Record<string, number | string | boolean>;
}

export interface ActorConfig {
  id: string;
  name: string;
  team: Team;
  isHuman: boolean;
  aiKind?: AIKind;
  charIndex?: number;
}

export interface SimConfig {
  mode: GameMode;
  mapId: string;
  seed: number;
  durationSec: number;
  starsToEscape: number;
  difficulty: Difficulty;
  actors: ActorConfig[];
  /** 生存模式：警察最大生成數量 */
  maxAIPolice?: number;
}

export type Winner = Team | 'draw' | null;

export interface InputFrame {
  moveX: number;
  moveY: number;
  dash: boolean;
  useItem: boolean;
}

export const EMPTY_INPUT: InputFrame = { moveX: 0, moveY: 0, dash: false, useItem: false };

/** 遊戲平衡參數（初始設計值，可透過測試調整） */
export const BALANCE = {
  baseSpeed: 150, // px/s
  sprintMultiplier: 1.5,
  sprintDuration: 1, // s
  sprintCooldown: 8, // s
  slowMultiplier: 0.45,
  slowDuration: 1.5,
  boostMultiplier: 1.45,
  boostDuration: 3,
  bubbleDuration: 3,
  actorRadius: 11,
  visionRangeTiles: 7,
  bushRevealDistanceTiles: 2,
  starCount: 8,
  itemMaxActive: 4,
  itemRespawnSec: 12,
  policeVisionBonusTiles: 0,
} as const;

/** 各難度 AI 參數：只調整反應時間、搜索能力與協作，不使用作弊視野。 */
export const DIFFICULTY_PARAMS: Record<Difficulty, {
  reactionSec: number;
  searchSec: number;
  repathSec: number;
  visionTiles: number;
  /** 追逐時隊友共享目標的範圍（tile），0 表示不共享 */
  shareRangeTiles: number;
  wanderSec: number;
}> = {
  easy: { reactionSec: 1.2, searchSec: 2, repathSec: 0.8, visionTiles: 5, shareRangeTiles: 0, wanderSec: 2.5 },
  normal: { reactionSec: 0.6, searchSec: 4, repathSec: 0.5, visionTiles: 6, shareRangeTiles: 4, wanderSec: 2 },
  hard: { reactionSec: 0.25, searchSec: 6, repathSec: 0.35, visionTiles: 7, shareRangeTiles: 6, wanderSec: 1.5 },
};