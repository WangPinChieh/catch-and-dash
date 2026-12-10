import type {
  ActorState,
  GroundItem,
  InputFrame,
  ItemType,
  MapDef,
  Point,
  SimConfig,
  SimEvent,
  StarEntity,
  Team,
  Winner,
} from './types.ts';
import { BALANCE, DIFFICULTY_PARAMS, EMPTY_INPUT, TILE } from './types.ts';
import { RNG } from './rng.ts';
import { getMap, isWallTile, tileAt } from './maps.ts';
import { dist, hasLineOfSight, moveWithCollision } from './collision.ts';
import { updateAI } from './ai.ts';

export type SimStatus = 'playing' | 'ended';

/**
 * 共享遊戲模擬：固定時間步長、可注入亂數種子、無任何 DOM/Phaser 相依。
 * 前端單人模式與 Cloudflare Worker 伺服器權威模擬共用同一份邏輯。
 */
export class Simulation {
  readonly config: SimConfig;
  readonly map: MapDef;
  readonly rng: RNG;
  actors: ActorState[] = [];
  stars: StarEntity[] = [];
  items: GroundItem[] = [];
  escapePoint: Point | null = null;
  timeRemaining: number;
  elapsed = 0;
  tick = 0;
  status: SimStatus = 'playing';
  winner: Winner = null;
  events: SimEvent[] = [];
  /** 生存模式分數 */
  score = 0;
  private inputs = new Map<string, InputFrame>();
  private itemRespawnTimer = BALANCE.itemRespawnSec;
  private nextItemId = 1;
  private survivalSpawnTimer = 0;
  private aiPoliceCount = 0;

  constructor(config: SimConfig) {
    this.config = config;
    this.map = getMap(config.mapId);
    this.rng = new RNG(config.seed);
    this.timeRemaining = config.durationSec;
    this.setup();
  }

  private setup(): void {
    const map = this.map;
    // 隨機逃生點（远離小偷出生點）
    const escapeCandidates = map.escapeSpots.filter(
      (e) => !map.spawnThief.some((s) => Math.abs(s.x - e.x) + Math.abs(s.y - e.y) < 4),
    );
    this.escapePoint = { ...(this.rng.pick(escapeCandidates.length > 0 ? escapeCandidates : map.escapeSpots) as Point) };

    // 角色出生
    const thiefSpawns = [...map.spawnThief];
    const policeSpawns = [...map.spawnPolice];
    this.rng.shuffle(thiefSpawns);
    this.rng.shuffle(policeSpawns);
    let ti = 0;
    let pi = 0;
    for (const cfg of this.config.actors) {
      const spawnPool = cfg.team === 'thief' ? thiefSpawns : policeSpawns;
      const spawn = spawnPool.length > 0
        ? (cfg.team === 'thief' ? nextSpawn(thiefSpawns, ti++) : nextSpawn(policeSpawns, pi++))
        : { x: 2, y: 2 };
      const actor: ActorState = {
        id: cfg.id,
        name: cfg.name,
        team: cfg.team,
        charIndex: cfg.charIndex ?? 0,
        isHuman: cfg.isHuman,
        ai: cfg.aiKind
          ? {
              kind: cfg.aiKind,
              fsm: 'patrol',
              path: [],
              target: null,
              lastSeen: null,
              lastSeenAt: -999,
              reactionTimer: DIFFICULTY_PARAMS[this.config.difficulty].reactionSec,
              repathTimer: 0,
              wanderTimer: 0,
              searchTimer: 0,
              patrolTarget: null,
            }
          : null,
        x: (spawn.x + 0.5) * TILE,
        y: (spawn.y + 0.5) * TILE,
        facingX: 0,
        facingY: 1,
        moveX: 0,
        moveY: 0,
        dashRequested: false,
        useItemRequested: false,
        caught: false,
        escaped: false,
        inJail: false,
        stars: 0,
        item: null,
        slowTimer: 0,
        boostTimer: 0,
        bubbleTimer: 0,
        dashTimer: 0,
        dashCooldown: 0,
        inBush: false,
        invulnTimer: 0,
      };
      this.actors.push(actor);
      if (cfg.aiKind === 'policeAI') this.aiPoliceCount++;
    }

    // 隨機星星位置：離所有出生點至少 4 格的地板
    const spawnTiles = [...map.spawnThief, ...map.spawnPolice, this.escapePoint];
    const candidates: Point[] = [];
    for (let y = 1; y < map.rows - 1; y++) {
      for (let x = 1; x < map.cols - 1; x++) {
        if (tileAt(map, x, y) === 1) continue;
        if (spawnTiles.some((s) => Math.abs(s.x - x) + Math.abs(s.y - y) < 4)) continue;
        if (map.escapeSpots.some((e) => e.x === x && e.y === y)) continue;
        candidates.push({ x, y });
      }
    }
    this.rng.shuffle(candidates);
    for (let i = 0; i < Math.min(BALANCE.starCount, candidates.length); i++) {
      const p = candidates[i] as Point;
      this.stars.push({ id: i, x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE, taken: false });
    }

    // 道具初始放置
    const itemCandidates = candidates.slice(BALANCE.starCount);
    for (let i = 0; i < BALANCE.itemMaxActive && itemCandidates.length > 0; i++) {
      const p = itemCandidates[i] as Point;
      this.items.push(this.makeGroundItem(p));
    }

    this.events.push({ type: 'roundStart', data: { mode: this.config.mode, map: map.id } });
  }

  private makeGroundItem(p: Point): GroundItem {
    const types: ItemType[] = ['banana', 'bubble', 'shoes'];
    return { id: this.nextItemId++, type: this.rng.pick(types), x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE };
  }

  setInput(id: string, input: InputFrame): void {
    this.inputs.set(id, input);
  }

  clearInput(id: string): void {
    this.inputs.delete(id);
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  getActor(id: string): ActorState | undefined {
    return this.actors.find((a) => a.id === id);
  }

  step(dt: number): void {
    if (this.status === 'ended') return;
    this.tick++;
    this.elapsed += dt;
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);

    for (const actor of this.actors) {
      // 輸入與 AI 不可同時驅動同一角色：任何由 AI 驅動的角色（包含感染後
      // 轉為 policeAI 的人類玩家）一律跳過人類輸入，明確交由 AI 接管。
      if (!actor.ai) {
        const input = this.inputs.get(actor.id) ?? EMPTY_INPUT;
        this.applyInput(actor, input, dt);
      }
      if (actor.ai && !actor.caught && !actor.escaped) {
        updateAI(this, actor, dt);
      }
      this.updateTimers(actor, dt);
      this.moveActor(actor, dt);
    }

    this.updateSurvival(dt);
    this.updatePickups();
    this.updateItems(dt);
    this.updateContacts();
    this.checkWinCondition();
  }

  /** 觸發衝刺（AI 使用） */
  triggerDash(actor: ActorState): void {
    if (actor.caught || actor.escaped) return;
    if (actor.dashCooldown <= 0 && actor.dashTimer <= 0) {
      actor.dashTimer = BALANCE.sprintDuration;
      actor.dashCooldown = BALANCE.sprintCooldown;
      this.events.push({ type: 'sprint', actorId: actor.id });
    }
  }

  private applyInput(actor: ActorState, input: InputFrame, _dt: number): void {
    if (actor.caught || actor.escaped) return;
    let mx = input.moveX;
    let my = input.moveY;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    actor.moveX = mx;
    actor.moveY = my;
    if (len > 0.01) {
      actor.facingX = mx / len;
      actor.facingY = my / len;
    }
    if (input.dash && actor.dashCooldown <= 0 && actor.dashTimer <= 0) {
      actor.dashTimer = BALANCE.sprintDuration;
      actor.dashCooldown = BALANCE.sprintCooldown;
      this.events.push({ type: 'sprint', actorId: actor.id });
    }
    if (input.useItem && actor.item) {
      this.useItem(actor);
    }
  }

  /** AI 與玩家共用：使用道具 */
  useItem(actor: ActorState): void {
    const item = actor.item;
    if (!item) return;
    actor.item = null;
    this.events.push({ type: 'itemUsed', actorId: actor.id, data: { item } });
    if (item === 'banana') {
      // 丟在身後
      const bx = actor.x - actor.facingX * TILE * 0.9;
      const by = actor.y - actor.facingY * TILE * 0.9;
      if (!isWallTile(this.map, Math.floor(bx / TILE), Math.floor(by / TILE))) {
        this.items.push({ id: this.nextItemId++, type: 'banana', x: bx, y: by });
      }
    } else if (item === 'bubble') {
      actor.bubbleTimer = BALANCE.bubbleDuration;
    } else if (item === 'shoes') {
      actor.boostTimer = BALANCE.boostDuration;
    }
  }

  private updateTimers(actor: ActorState, dt: number): void {
    actor.slowTimer = Math.max(0, actor.slowTimer - dt);
    actor.boostTimer = Math.max(0, actor.boostTimer - dt);
    actor.bubbleTimer = Math.max(0, actor.bubbleTimer - dt);
    actor.dashCooldown = Math.max(0, actor.dashCooldown - dt);
    actor.invulnTimer = Math.max(0, actor.invulnTimer - dt);
    if (actor.dashTimer > 0) {
      actor.dashTimer -= dt;
      if (actor.dashTimer <= 0) actor.dashTimer = 0;
    }
  }

  private moveActor(actor: ActorState, dt: number): void {
    if (actor.caught || actor.escaped) return;
    let speed = BALANCE.baseSpeed;
    if (actor.dashTimer > 0) speed *= BALANCE.sprintMultiplier;
    if (actor.slowTimer > 0) speed *= BALANCE.slowMultiplier;
    if (actor.boostTimer > 0) speed *= BALANCE.boostMultiplier;
    const dx = actor.moveX * speed * dt;
    const dy = actor.moveY * speed * dt;
    const pos = moveWithCollision(this.map, actor.x, actor.y, dx, dy, BALANCE.actorRadius);
    actor.x = pos.x;
    actor.y = pos.y;
    actor.inBush = tileAt(this.map, Math.floor(actor.x / TILE), Math.floor(actor.y / TILE)) === 2;
  }

  private updateSurvival(dt: number): void {
    if (this.config.mode !== 'survival') return;
    this.survivalSpawnTimer -= dt;
    const max = this.config.maxAIPolice ?? 5;
    const target = Math.min(max, 1 + Math.floor(this.elapsed / 30));
    if (this.survivalSpawnTimer <= 0 && this.aiPoliceCount < target) {
      this.survivalSpawnTimer = 2;
      const spawnPool = this.map.spawnPolice;
      const spawn = spawnPool[this.aiPoliceCount % spawnPool.length] as Point;
      this.actors.push({
        id: `wave-police-${this.aiPoliceCount}`,
        name: '警察',
        team: 'police',
        charIndex: 1,
        isHuman: false,
        ai: {
          kind: 'policeAI',
          fsm: 'patrol',
          path: [],
          target: null,
          lastSeen: null,
          lastSeenAt: -999,
          reactionTimer: DIFFICULTY_PARAMS[this.config.difficulty].reactionSec,
          repathTimer: 0,
          wanderTimer: 0,
          searchTimer: 0,
          patrolTarget: null,
        },
        x: (spawn.x + 0.5) * TILE,
        y: (spawn.y + 0.5) * TILE,
        facingX: 0,
        facingY: 1,
        moveX: 0,
        moveY: 0,
        dashRequested: false,
        useItemRequested: false,
        caught: false,
        escaped: false,
        inJail: false,
        stars: 0,
        item: null,
        slowTimer: 0,
        boostTimer: 0,
        bubbleTimer: 0,
        dashTimer: 0,
        dashCooldown: 0,
        inBush: false,
        invulnTimer: 0,
      });
      this.aiPoliceCount++;
      this.events.push({ type: 'spawn', x: this.actors[this.actors.length - 1]?.x, y: this.actors[this.actors.length - 1]?.y });
    }
  }

  private updatePickups(): void {
    for (const star of this.stars) {
      if (star.taken) continue;
      for (const actor of this.actors) {
        if (actor.team !== 'thief' || actor.caught || actor.escaped) continue;
        if (dist(actor.x, actor.y, star.x, star.y) < BALANCE.actorRadius + 8) {
          star.taken = true;
          actor.stars++;
          this.score++;
          this.events.push({ type: 'starTaken', actorId: actor.id, x: star.x, y: star.y, data: { total: actor.stars } });
          break;
        }
      }
    }
  }

  private updateItems(dt: number): void {
    // 地面道具：拾取與香蕉皮
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (!item) continue;
      if (item.type === 'banana') {
        for (const actor of this.actors) {
          if (actor.caught || actor.escaped) continue;
          if (dist(actor.x, actor.y, item.x, item.y) < BALANCE.actorRadius + 4) {
            if (actor.slowTimer <= 0) {
              actor.slowTimer = BALANCE.slowDuration;
              this.events.push({ type: 'slipped', actorId: actor.id, x: item.x, y: item.y });
            }
            this.items.splice(i, 1);
            break;
          }
        }
        continue;
      }
      // 其他道具：无道具的小偷可拾取
      for (const actor of this.actors) {
        if (actor.caught || actor.escaped || actor.item) continue;
        if (dist(actor.x, actor.y, item.x, item.y) < BALANCE.actorRadius + 6) {
          actor.item = item.type;
          this.events.push({ type: 'itemPickup', actorId: actor.id, data: { item: item.type } });
          this.items.splice(i, 1);
          break;
        }
      }
    }
    // 道具重生計時
    this.itemRespawnTimer -= dt;
    if (this.itemRespawnTimer <= 0) {
      this.itemRespawnTimer = BALANCE.itemRespawnSec;
      if (this.items.length < BALANCE.itemMaxActive) {
        const floorSpots: Point[] = [];
        for (let y = 1; y < this.map.rows - 1; y++) {
          for (let x = 1; x < this.map.cols - 1; x++) {
            if (tileAt(this.map, x, y) === 0) floorSpots.push({ x, y });
          }
        }
        if (floorSpots.length > 0) {
          this.items.push(this.makeGroundItem(this.rng.pick(floorSpots)));
        }
      }
    }
  }

  private updateContacts(): void {
    const captureDist = BALANCE.actorRadius * 2 - 2;
    for (const thief of this.actors) {
      if (thief.team !== 'thief' || thief.caught || thief.escaped || thief.invulnTimer > 0) continue;
      for (const police of this.actors) {
        if (police.team !== 'police' || police.caught || police.escaped) continue;
        if (dist(thief.x, thief.y, police.x, police.y) < captureDist) {
          this.handleCapture(thief, police);
          break;
        }
      }
      // 逃生
      // 生存模式沒有逃生機制（目標是活到時間結束）
      if (this.config.mode !== 'survival' && !thief.caught && !thief.escaped && thief.stars >= this.config.starsToEscape && this.escapePoint) {
        const ex = (this.escapePoint.x + 0.5) * TILE;
        const ey = (this.escapePoint.y + 0.5) * TILE;
        if (dist(thief.x, thief.y, ex, ey) < TILE * 0.7) {
          thief.escaped = true;
          this.events.push({ type: 'escape', actorId: thief.id, x: ex, y: ey });
        }
      }
      // 合作救援：隊友小偷碰觸監牢
      if (this.config.mode === 'coop' && this.map.jail && thief.team === 'thief' && !thief.caught && !thief.escaped) {
        const jx = (this.map.jail.x + 0.5) * TILE;
        const jy = (this.map.jail.y + 0.5) * TILE;
        for (const jailed of this.actors) {
          if (jailed.inJail && dist(thief.x, thief.y, jx, jy) < TILE * 0.8) {
            jailed.inJail = false;
            jailed.caught = false;
            jailed.invulnTimer = 2.5;
            jailed.x = jx;
            jailed.y = jy;
            this.events.push({ type: 'rescued', actorId: jailed.id });
          }
        }
      }
    }
  }

  private handleCapture(thief: ActorState, police: ActorState): void {
    void police;
    if (this.config.mode === 'infection') {
      thief.team = 'police';
      this.events.push({ type: 'infected', actorId: thief.id, x: thief.x, y: thief.y });
      // 移動到最近警察出生點附近
      const spawn = this.map.spawnPolice[0] ?? { x: 2, y: 2 };
      thief.x = (spawn.x + 0.5) * TILE;
      thief.y = (spawn.y + 0.5) * TILE;
      thief.ai = {
        kind: 'policeAI',
        fsm: 'patrol',
        path: [],
        target: null,
        lastSeen: null,
        lastSeenAt: -999,
        reactionTimer: DIFFICULTY_PARAMS[this.config.difficulty].reactionSec,
        repathTimer: 0,
        wanderTimer: 0,
        searchTimer: 0,
        patrolTarget: null,
      };
      // 明確轉為 AI 警察：丟棄其殘留的人類輸入，step() 亦會跳過 AI 角色的輸入，
      // 確保不會同時被人類輸入與 AI 兩邊驅動（UI 可據 isHuman/infected 事件接手顯示）。
      this.inputs.delete(thief.id);
      thief.moveX = 0;
      thief.moveY = 0;
      thief.dashRequested = false;
      thief.stars = 0;
      return;
    }
    if (this.config.mode === 'coop' && this.map.jail) {
      thief.caught = true;
      thief.inJail = true;
      const jx = (this.map.jail.x + 0.5) * TILE;
      const jy = (this.map.jail.y + 0.5) * TILE;
      thief.x = jx;
      thief.y = jy;
      this.events.push({ type: 'caught', actorId: thief.id, x: jx, y: jy });
      return;
    }
    thief.caught = true;
    this.events.push({ type: 'caught', actorId: thief.id, x: thief.x, y: thief.y });
  }

  private checkWinCondition(): void {
    const mode = this.config.mode;
    const thieves = this.actors.filter((a) => a.team === 'thief');
    const anyEscaped = thieves.some((a) => a.escaped);
    const allCaught = thieves.length > 0 && thieves.every((a) => a.caught || a.escaped);
    const timeUp = this.timeRemaining <= 0;

    const end = (winner: Winner) => {
      this.status = 'ended';
      this.winner = winner;
      this.events.push({ type: 'roundEnd', data: { winner: winner ?? 'draw' } });
    };

    if (mode === 'survival') {
      const player = this.actors.find((a) => a.isHuman);
      if (player?.caught) end('police');
      else if (timeUp) end('draw');
      return;
    }

    if (mode === 'thief' || mode === 'police' || mode === 'versus') {
      if (anyEscaped) end('thief');
      else if (allCaught) end('police');
      else if (timeUp) end('police');
      return;
    }

    if (mode === 'classic' || mode === 'coop') {
      if (anyEscaped) end('thief');
      else if (allCaught) end('police');
      else if (timeUp) end('police');
      return;
    }

    if (mode === 'infection') {
      const remainingThieves = this.actors.filter((a) => a.team === 'thief');
      if (remainingThieves.length === 0) end('police');
      else if (timeUp) end('thief');
      return;
    }
  }

  /** 觀察者可否看見目标（视野 + 牆遮挡 + 草叢躲藏）。AI 與客戶端共用。 */
  canSee(observer: ActorState, target: ActorState): boolean {
    if (observer.caught || observer.escaped || target.caught || target.escaped) return false;
    const params = observer.ai ? DIFFICULTY_PARAMS[this.config.difficulty] : null;
    const visionTiles = params ? params.visionTiles : BALANCE.visionRangeTiles;
    const d = dist(observer.x, observer.y, target.x, target.y);
    if (target.inBush && d > BALANCE.bushRevealDistanceTiles * TILE) return false;
    if (d > visionTiles * TILE) return false;
    return hasLineOfSight(this.map, observer.x, observer.y, target.x, target.y);
  }

  /** 依玩家视野過濾可見角色（線上模式快照用；隱藏角色不傳送坐标）。 */
  visibleActorsTo(actorId: string): ActorState[] {
    const me = this.getActor(actorId);
    if (!me) return [];
    return this.actors.filter((a) => {
      if (a.id === actorId) return true;
      if (a.escaped) return false;
      if (a.inJail) return true;
      if (a.team === me.team) return true;
      if (me.bubbleTimer > 0 || a.bubbleTimer > 0) return false;
      return this.canSee(me, a);
    });
  }
}

function nextSpawn(pool: Point[], index: number): Point {
  if (pool.length === 0) return { x: 2, y: 2 };
  return pool[index % pool.length] as Point;
}

export function teamOf(actor: ActorState): Team {
  return actor.team;
}