/**
 * Room Durable Object：每間私人房間一個實例（SQLite-backed）。
 * 伺服器權威模擬：客戶端只送操作，座標/分數/勝負由伺服器計算。
 * 快照依玩家視野過濾，隱藏角色座標絕不下傳。
 */
import { Simulation } from '../../src/core/simulation.ts';
import type { ActorConfig, SimEvent } from '../../src/core/types.ts';
import { MAP_IDS } from '../../src/core/maps.ts';
import {
  generateRoomCode,
  IDLE_CLEANUP_SEC,
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  RECONNECT_GRACE_SEC,
  SNAPSHOT_HZ,
  sanitizeClientMessage,
  sanitizeName,
  withinSizeLimit,
} from '../../src/core/protocol.ts';
import type { ClientMessage, LobbyInfo, SnapshotActor } from '../../src/core/protocol.ts';

export interface Env {
  ROOM: DurableObjectNamespace;
  COORDINATOR: DurableObjectNamespace;
  MAX_ACTIVE_ROOMS: string;
  MAX_ROUND_SEC?: string;
  ALLOWED_ORIGINS?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_API_KEY?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
}

interface Conn {
  id: string;
  name: string;
  uid: string | null;
  ws: WebSocket;
  lastSeq: number;
  lastInputAt: number;
  msgTimes: number[];
  disconnectedAt: number | null;
}

const TICK = 1 / 60;
// 每次 loop 的固定步數：loop 每 1/SNAPSHOT_HZ 秒跑一次，需補满 60/SNAPSHOT_HZ 個
// 1/60 物理步（10Hz → 6 步）。之前誤寫 Math.round(1/60 * SNAPSHOT_HZ) = 0，
// loopTick 的 for 迴圈一次都不跑，模擬永不推進：兩人都進遊戲場景但角色
// 凍住、倒數不減，看起來像「遊戲沒辦法開始」。
const SUBSTEPS = Math.max(1, Math.round(60 / SNAPSHOT_HZ));
const ROOM_TTL_SEC = 24 * 3600;
// 對戰結束後的結果展示時間：超過此窗口，status 'ended' 自動視為 'lobby'。
// 必須持久化結束時間並用 DO alarm 重啟，不能用 setTimeout：DO 休眠時
// setTimeout 會遺失，status 卡死 'ended'，房主永遠看不到「開始遊戲」按鈕
// （見 DECISIONS D028）。
const ROUND_END_RESET_MS = 10_000;
const ROUND_END_RESET_SEC = ROUND_END_RESET_MS / 1000;

export class RoomDO {
  private state: DurableObjectState;
  private env: Env;
  private conns = new Map<string, Conn>();
  private sim: Simulation | null = null;
  private loopTimer: ReturnType<typeof setInterval> | null = null;
  private matchId = '';

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, name TEXT, uid TEXT, is_host INTEGER DEFAULT 0, created_at REAL);
      CREATE TABLE IF NOT EXISTS tickets (ticket TEXT PRIMARY KEY, player_id TEXT, expires_at REAL, used INTEGER DEFAULT 0);
    `);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const corsHeaders = this.corsHeaders(request);
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // WebSocket 升級
    const upgradeHeader = request.headers.get('upgrade');
    if (upgradeHeader && upgradeHeader.toLowerCase() === 'websocket') {
      return this.handleWs(request, url, corsHeaders);
    }

    if (request.method === 'POST' && url.pathname === '/create') {
      return this.handleCreate(request, corsHeaders);
    }
    if (request.method === 'POST' && url.pathname === '/join') {
      return this.handleJoin(request, url, corsHeaders);
    }
    return new Response('Not Found', { status: 404, headers: corsHeaders });
  }

  private corsHeaders(request: Request): Record<string, string> {
    const origin = request.headers.get('origin') ?? '';
    const allowed = (this.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const headers: Record<string, string> = {
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization',
      'vary': 'origin',
    };
    if (allowed.length === 0 || allowed.includes(origin) || allowed.includes('*')) {
      headers['access-control-allow-origin'] = origin || '*';
    }
    return headers;
  }

  private isOriginAllowed(request: Request): boolean {
    const origin = request.headers.get('origin') ?? '';
    const allowed = (this.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (allowed.length === 0) return true; // 未設定時允許本機測試
    return allowed.includes(origin) || allowed.includes('*');
  }

  // ===== HTTP：建立 / 加入房間 =====

  private async handleCreate(request: Request, cors: Record<string, string>): Promise<Response> {
    if (!this.isOriginAllowed(request)) {
      return json({ code: 'origin_denied', message: 'origin 不在允許清單' }, 403, cors);
    }
    let body: { name?: string; uid?: string };
    try {
      body = (await request.json()) as { name?: string; uid?: string };
    } catch {
      return json({ code: 'bad_request', message: 'invalid json' }, 400, cors);
    }
    const name = sanitizeName(body.name);
    if (!name) return json({ code: 'bad_name', message: '暱稱需 1–16 字元' }, 400, cors);

    // 全域房間上限（成本保護）：向Coordinator 登記
    const coordinator = this.env.COORDINATOR.get(this.env.COORDINATOR.idFromName('global'));
    const reserve = await coordinator.fetch(new Request('https://coordinator/reserve', { method: 'POST' }));
    if (!reserve.ok) {
      return json({ code: 'room_limit', message: '目前房間已額滿，請稍後再試' }, 503, cors);
    }

    // 房間代碼由 Worker 傳入（DO id 命名需要）；本機測試時可省略
    const bodyCode = (body as Record<string, unknown>)['code'];
    const code = typeof bodyCode === 'string' && /^[A-Z0-9]{6}$/.test(bodyCode) ? bodyCode : generateRoomCode();
    const playerId = crypto.randomUUID();
    const now = Date.now() / 1000;
    this.state.storage.sql.exec(
      `INSERT OR REPLACE INTO meta (key, value) VALUES ('code', ?), ('status', 'lobby'), ('host', ?), ('created', ?), ('expires', ?)`,
      code, playerId, now, now + ROOM_TTL_SEC,
    );
    this.state.storage.sql.exec(`INSERT INTO players (id, name, uid, is_host, created_at) VALUES (?, ?, ?, 1, ?)`, playerId, name, body.uid ?? null, now);
    const ticket = this.issueTicket(playerId, 300);
    return json({ code, playerId, ticket, wsPath: `/ws/${code}` }, 200, cors);
  }

  private async handleJoin(request: Request, _url: URL, cors: Record<string, string>): Promise<Response> {
    if (!this.isOriginAllowed(request)) {
      return json({ code: 'origin_denied', message: 'origin 不在允許清單' }, 403, cors);
    }
    let body: { code?: string; name?: string; playerId?: string; uid?: string };
    try {
      body = (await request.json()) as Record<string, string>;
    } catch {
      return json({ code: 'bad_request', message: 'invalid json' }, 400, cors);
    }
    const code = (body.code ?? '').toUpperCase().trim();
    const name = sanitizeName(body.name);
    if (!name) return json({ code: 'bad_name', message: '暱稱需 1–16 字元' }, 400, cors);
    const rows = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'code'`).toArray();
    if (rows.length === 0 || rows[0]?.value !== code) {
      return json({ code: 'not_found', message: ' room 代碼錯誤或已失效' }, 404, cors);
    }
    const expires = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'expires'`).toArray();
    if (expires.length > 0 && Number(expires[0]?.value) < Date.now() / 1000) {
      return json({ code: 'expired', message: '房間已過期' }, 410, cors);
    }
    // 斷線重連：playerId 已在房間內，不是新玩家。重連不受「對戰進行中／房間
    // 已滿」限制——否則手機切換 App、鎖屏導致 WS 斷線後，對戰中永遠回不來
    // （見 DECISIONS D026）。房間代碼錯誤／過期仍拒絕。
    const requestedId =
      typeof body.playerId === 'string' && /^[0-9a-f-]{36}$/.test(body.playerId) ? body.playerId : null;
    const isReconnect =
      requestedId !== null &&
      this.state.storage.sql.exec(`SELECT id FROM players WHERE id = ?`, requestedId).toArray().length > 0;
    const status = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'status'`).toArray();
    if (!isReconnect && status.length > 0 && status[0]?.value === 'playing') {
      return json({ code: 'playing', message: '對戰進行中，無法加入' }, 409, cors);
    }
    const count = this.state.storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM players`).toArray();
    if (!isReconnect && (count[0]?.n ?? 0) >= MAX_ROOM_PLAYERS) {
      return json({ code: 'full', message: `房間已滿（最多 ${MAX_ROOM_PLAYERS} 人）` }, 409, cors);
    }
    const playerId = requestedId ?? crypto.randomUUID();
    const now = Date.now() / 1000;
    this.state.storage.sql.exec(`INSERT OR REPLACE INTO players (id, name, uid, is_host, created_at) VALUES (?, ?, ?, 0, ?)`, playerId, name, body.uid ?? null, now);
    const ticket = this.issueTicket(playerId, 300);
    return json({ code, playerId, ticket, wsPath: `/ws/${code}` }, 200, cors);
  }

  private issueTicket(playerId: string, ttlSec: number): string {
    const ticket = `${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().replace(/-/g, '')}`.slice(0, 64);
    this.state.storage.sql.exec(
      `INSERT INTO tickets (ticket, player_id, expires_at, used) VALUES (?, ?, ?, 0)`,
      ticket, playerId, Date.now() / 1000 + ttlSec,
    );
    // 清理旧票證
    this.state.storage.sql.exec(`DELETE FROM tickets WHERE expires_at < ?`, Date.now() / 1000 - 600);
    return ticket;
  }

  // ===== WebSocket =====

  private async handleWs(request: Request, url: URL, cors: Record<string, string>): Promise<Response> {
    if (!this.isOriginAllowed(request)) {
      return new Response('origin denied', { status: 403 });
    }
    const ticket = url.searchParams.get('ticket') ?? '';
    if (ticket.length < 16) return new Response('bad ticket', { status: 401 });
    const rows = this.state.storage.sql.exec<{ player_id: string; expires_at: number; used: number }>(
      `SELECT player_id, expires_at, used FROM tickets WHERE ticket = ?`, ticket,
    ).toArray();
    const row = rows[0];
    if (!row || row.used === 1 || row.expires_at < Date.now() / 1000) {
      return new Response('ticket invalid or expired', { status: 401 });
    }
    this.state.storage.sql.exec(`UPDATE tickets SET used = 1 WHERE ticket = ?`, ticket);
    const playerId = row.player_id;
    const playerRows = this.state.storage.sql.exec<{ name: string; uid: string | null; is_host: number }>(
      `SELECT name, uid, is_host FROM players WHERE id = ?`, playerId,
    ).toArray();
    const player = playerRows[0];
    if (!player) return new Response('player not found', { status: 401 });

    const upgradeHeader = request.headers.get('upgrade');
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Not a websocket', { status: 400, headers: cors });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    if (!client || !server) return new Response('WebSocket pair error', { status: 500, headers: cors });
    this.pairUp(playerId, player.name, player.uid, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  private pairUp(playerId: string, name: string, uid: string | null, server: WebSocket): void {
    this.state.acceptWebSocket(server, [playerId]);
    const conn: Conn = {
      id: playerId,
      name,
      uid,
      ws: server,
      lastSeq: -1,
      lastInputAt: Date.now() / 1000,
      msgTimes: [],
      disconnectedAt: null,
    };
    const existing = this.conns.get(playerId);
    if (existing) {
      // 重複連線：關閉舊連線
      try { existing.ws.close(4000, 'replaced'); } catch { /* ignore */ }
    }
    this.conns.set(playerId, conn);
    this.state.storage.sql.exec(`UPDATE players SET uid = COALESCE(?, uid) WHERE id = ?`, uid, playerId);
    server.send(JSON.stringify({ t: 'joined', v: 1, youId: playerId, room: this.lobbyInfo() }));
    this.broadcastLobby();
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    if (!withinSizeLimit(new TextEncoder().encode(message).length)) {
      this.send(ws, { t: 'error', code: 'too_large', message: '訊息過大' });
      return;
    }
    const conn = this.connByWs(ws);
    if (!conn) return;

    // 速率限制：每秒最多 60 則
    const now = Date.now() / 1000;
    conn.msgTimes = conn.msgTimes.filter((t) => now - t < 1);
    if (conn.msgTimes.length >= 60) return; // 靜默丟棄
    conn.msgTimes.push(now);

    let raw: unknown;
    try {
      raw = JSON.parse(message);
    } catch {
      this.send(ws, { t: 'error', code: 'bad_json', message: 'JSON 格式錯誤' });
      return;
    }
    const msg = sanitizeClientMessage(raw);
    if (!msg) {
      this.send(ws, { t: 'error', code: 'invalid', message: '非法訊息' });
      return;
    }
    this.handleMessage(conn, msg);
  }

  private handleMessage(conn: Conn, msg: ClientMessage): void {
    switch (msg.t) {
      case 'join': {
        // WS 已由 ticket 驗證身分；這裡的 join 僅確認
        this.send(conn.ws, { t: 'joined', v: 1, youId: conn.id, room: this.lobbyInfo() });
        break;
      }
      case 'ready': {
        this.broadcastLobby();
        break;
      }
      case 'start': {
        // 只擋「進行中」的對戰：上一輪已結束（sim 'ended'）但回大廳的 alarm
        // 還沒跑時，房主仍應能直接開新局（見 DECISIONS D028）。
        if (this.sim && this.sim.status === 'playing') {
          // 對戰已開始：與「非房主」分開回報。之前兩種情況共用 not_host，
          // 房主第一次按開始已開局（客戶端卻因缺少 playing 轉場而停在大廳），
          // 再按一次會拿到誤導的「只有房主可以開始」（見 DECISIONS D023）。
          this.send(conn.ws, { t: 'error', code: 'already_started', message: '對戰已開始' });
          return;
        }
        if (!this.isHost(conn.id)) {
          this.send(conn.ws, { t: 'error', code: 'not_host', message: '只有房主可以開始' });
          return;
        }
        const players = [...this.conns.values()];
        if (players.length < MIN_ROOM_PLAYERS) {
          this.send(conn.ws, { t: 'error', code: 'not_enough', message: `至少需要 ${MIN_ROOM_PLAYERS} 位玩家` });
          return;
        }
        if (!MAP_IDS.includes(msg.mapId)) {
          this.send(conn.ws, { t: 'error', code: 'bad_map', message: '未知地圖' });
          return;
        }
        this.startMatch(msg.mode, msg.mapId, players.map((p) => ({ id: p.id, name: p.name })));
        break;
      }
      case 'input': {
        if (!this.sim || this.sim.status !== 'playing') return;
        // 序號防重放：僅接受遞增
        if (msg.seq <= conn.lastSeq) return;
        conn.lastSeq = msg.seq;
        conn.lastInputAt = Date.now() / 1000;
        this.sim.setInput(conn.id, { moveX: msg.mx, moveY: msg.my, dash: msg.dash, useItem: msg.item });
        break;
      }
      case 'emote': {
        for (const c of this.conns.values()) {
          if (c.id !== conn.id) this.send(c.ws, { t: 'emote', from: conn.name, emote: msg.emote });
        }
        break;
      }
      case 'ping': {
        this.send(conn.ws, { t: 'pong', v: 1, ts: msg.ts });
        break;
      }
      case 'leave': {
        this.removePlayer(conn.id);
        break;
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const conn = this.connByWs(ws);
    if (!conn) return;
    conn.disconnectedAt = Date.now() / 1000;
    this.broadcastLobby();
    // 30 秒重連窗口由 alarm 檢查；逾時才移除
    this.state.storage.setAlarm((Date.now() / 1000 + RECONNECT_GRACE_SEC + 5) * 1000);
  }

  async webSocketError(): Promise<void> {
    // 由 close 流程處理
  }

  async alarm(): Promise<void> {
    const now = Date.now() / 1000;
    // 回大廳保底：'ended' 超過展示窗口就重置。之前用 setTimeout，DO 休眠
    // （全部玩家鎖屏/切換 App 斷線）時計時器遺失，status 卡死 'ended'，
    // reconnect 後房主看不到開始按鈕（見 DECISIONS D028）。
    const stRow = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'status'`).toArray();
    const edRow = this.state.storage.sql.exec<{ value: number }>(`SELECT value FROM meta WHERE key = 'ended_at'`).toArray();
    if (stRow[0]?.value === 'ended' && now - Number(edRow[0]?.value ?? Number.NaN) >= ROUND_END_RESET_SEC) {
      this.resetToLobby();
    }
    for (const [id, conn] of this.conns) {
      if (conn.disconnectedAt !== null && now - conn.disconnectedAt > RECONNECT_GRACE_SEC) {
        this.removePlayer(id);
      } else if (conn.disconnectedAt === null && this.sim && now - conn.lastInputAt > IDLE_CLEANUP_SEC) {
        // 對戰中閒置 60 秒：踢除（成本保護）
        try { conn.ws.close(4001, 'idle'); } catch { /* ignore */ }
        this.removePlayer(id);
      }
    }
    const alive = [...this.conns.values()].filter((c) => c.disconnectedAt === null).length;
    if (alive === 0) {
      if (this.sim && this.sim.status === 'playing') this.finishMatch('interrupted');
      await this.releaseRoom();
      return;
    }
    // 房間過期檢查
    const expires = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'expires'`).toArray();
    if (expires.length > 0 && Number(expires[0]?.value) < now) {
      if (this.sim) this.finishMatch('expired');
      await this.releaseRoom();
      return;
    }
    if (this.conns.size > 0) {
      this.state.storage.setAlarm((now + 30) * 1000);
    }
  }

  private async releaseRoom(): Promise<void> {
    this.stopLoop();
    try {
      const coordinator = this.env.COORDINATOR.get(this.env.COORDINATOR.idFromName('global'));
      await coordinator.fetch(new Request('https://coordinator/release', { method: 'POST' }));
    } catch { /* best effort */ }
    try {
      this.state.storage.deleteAll();
      // finishMatch 可能已排了回大廳 alarm；房間既已釋放，取消它免得空跑
      // 二次 release（Coordinator 的房間計數被多扣）。
      await this.state.storage.deleteAlarm();
    } catch { /* ignore */ }
  }

  /**
   * 排定 alarm：setAlarm 會覆蓋舊的 alarm，取較早時間，避免延遲關鍵清理。
   */
  private async scheduleAlarm(atMs: number): Promise<void> {
    const current = await this.state.storage.getAlarm();
    if (current === null || atMs < current) {
      await this.state.storage.setAlarm(atMs);
    }
  }

  /**
   * 'ended' 超過結果展示窗口 → 回大廳。同步更新記憶體與持久化狀態，
   * 並廣播新的大廳快照（客戶端據此重新顯示房主的開始按鈕）。
   */
  private resetToLobby(): void {
    this.sim = null;
    this.state.storage.sql.exec(`INSERT OR REPLACE INTO meta (key, value) VALUES ('status', 'lobby'), ('ended_at', 0)`);
    for (const c of this.conns.values()) {
      c.lastSeq = -1;
    }
    this.broadcastLobby();
  }

  // ===== 比賽 =====

  private startMatch(mode: 'classic' | 'coop' | 'infection', mapId: string, players: { id: string; name: string }[]): void {
    // 隊伍分配：輪流分配，小偷最多 ceil(n/2)
    const actors: ActorConfig[] = players.map((p, i) => ({
      id: p.id,
      name: p.name,
      team: i % 2 === 0 ? 'thief' : 'police',
      isHuman: true,
      charIndex: i % 4,
    }));
    if (mode === 'infection') {
      for (const a of actors) a.team = 'thief';
    }
    const seed = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
    this.sim = new Simulation({
      mode,
      mapId,
      seed,
      durationSec: Math.min(180, Number(this.env.MAX_ROUND_SEC ?? 180)),
      starsToEscape: 5,
      difficulty: 'normal',
      actors,
    });
    this.matchId = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
    this.state.storage.sql.exec(`INSERT OR REPLACE INTO meta (key, value) VALUES ('status', 'playing'), ('ended_at', 0)`);
    this.startLoop();
    this.broadcastLobby();
  }

  private startLoop(): void {
    this.stopLoop();
    this.loopTimer = setInterval(() => this.loopTick(), 1000 / SNAPSHOT_HZ);
  }

  private stopLoop(): void {
    if (this.loopTimer !== null) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
  }

  private loopTick(): void {
    if (!this.sim) return;
    for (let i = 0; i < SUBSTEPS && this.sim.status === 'playing'; i++) {
      this.sim.step(TICK);
    }
    const events = this.sim.drainEvents();
    this.broadcastSnapshot(events);
    if (this.sim.status === 'ended') {
      this.finishMatch(this.sim.winner ?? 'draw');
    }
  }

  private broadcastSnapshot(events: SimEvent[]): void {
    if (!this.sim) return;
    for (const conn of this.conns.values()) {
      if (conn.disconnectedAt !== null) continue;
      const visible = this.sim.visibleActorsTo(conn.id);
      const actors: SnapshotActor[] = visible.map((a) => ({
        id: a.id,
        team: a.team,
        x: a.x,
        y: a.y,
        fx: a.facingX,
        fy: a.facingY,
        stars: a.stars,
        item: a.item,
        caught: a.caught,
        escaped: a.escaped,
        inJail: a.inJail,
        inBush: a.inBush,
        dashing: a.dashTimer > 0,
        slowed: a.slowTimer > 0,
        boosted: a.boostTimer > 0,
      }));
      const stars = this.sim.stars.map((s) => ({ id: s.id, x: s.x, y: s.y, taken: s.taken }));
      // 逃生點為公開資訊（非作弊風險）：所有玩家都看得到位置與是否開啟
      const sim = this.sim;
      const ep = sim.escapePoint;
      const starsToEscape = sim.config.starsToEscape;
      const escape = ep
        ? { x: ep.x, y: ep.y, open: sim.actors.some((a) => a.team === 'thief' && a.stars >= starsToEscape) }
        : null;
      // 事件僅含可見角色資訊
      const visibleIds = new Set(visible.map((a) => a.id));
      const safeEvents = events
        .filter((e) => !e.actorId || visibleIds.has(e.actorId) || e.x === undefined)
        .map((e) => ({ type: e.type, actorId: e.actorId, data: e.data }));
      this.send(conn.ws, { t: 'snap', v: 1, tick: this.sim.tick, time: this.sim.timeRemaining, actors, stars, events: safeEvents, escape });
    }
  }

  private finishMatch(winner: string): void {
    if (!this.sim) return;
    const sim = this.sim;
    this.stopLoop();
    const score: Record<string, number> = {};
    for (const a of sim.actors) score[a.id] = a.stars;
    for (const conn of this.conns.values()) {
      if (conn.disconnectedAt === null) {
        this.send(conn.ws, { t: 'end', v: 1, winner, score });
      }
    }
    this.state.storage.sql.exec(`UPDATE meta SET value = 'ended' WHERE key = 'status'`);
    // 持久化結束時間：回大廳的重置靠 alarm + lobbyInfo() 推導，不靠計時器
    // （DO 休眠會弄丟 setTimeout，見 DECISIONS D028）。
    this.state.storage.sql.exec(`INSERT OR REPLACE INTO meta (key, value) VALUES ('ended_at', ?)`, Date.now() / 1000);
    void this.scheduleAlarm(Date.now() + ROUND_END_RESET_MS);
    // 權威戰績寫入（best-effort，不阻塞）
    if (this.env.FIREBASE_SERVICE_ACCOUNT_JSON && this.env.FIREBASE_SERVICE_ACCOUNT_JSON.length > 0) {
      const players = sim.actors.map((a) => {
        const conn = this.conns.get(a.id);
        return { uid: conn?.uid ?? `anon:${a.id}`, name: a.name, team: a.team, score: a.stars, won: winner === a.team };
      }).filter((p) => !p.uid.startsWith('anon:'));
      if (players.length > 0) {
        void import('./firestore.ts').then((m) =>
          m.writeMatchResult(
            { matchId: this.matchId, mode: sim.config.mode, winner, durationSec: Math.round(sim.elapsed), players },
            this.env.FIREBASE_SERVICE_ACCOUNT_JSON as string,
          ),
        ).catch(() => undefined);
      }
    }
  }

  // ===== 工具 =====

  private isHost(playerId: string): boolean {
    const rows = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'host'`).toArray();
    return rows[0]?.value === playerId;
  }

  private removePlayer(playerId: string): void {
    const conn = this.conns.get(playerId);
    if (!conn) return;
    this.conns.delete(playerId);
    this.sim?.clearInput(playerId);
    // 房主離開：轉移給在線玩家或解散
    if (this.isHost(playerId)) {
      const next = [...this.conns.values()].find((c) => c.disconnectedAt === null);
      if (next) {
        this.state.storage.sql.exec(`UPDATE meta SET value = ? WHERE key = 'host'`, next.id);
      } else if (!this.sim) {
        void this.releaseRoom();
        return;
      }
    }
    if (this.sim && this.sim.status === 'playing' && !this.sim.getActor(playerId)) {
      // 玩家已在模擬中移除
    }
    this.broadcastLobby();
    if ([...this.conns.values()].filter((c) => c.disconnectedAt === null).length === 0) {
      if (this.sim && this.sim.status === 'playing') this.finishMatch('interrupted');
      void this.releaseRoom();
    }
  }

  private connByWs(ws: WebSocket): Conn | undefined {
    for (const c of this.conns.values()) {
      if (c.ws === ws) return c;
    }
    return undefined;
  }

  private lobbyInfo(): LobbyInfo {
    const hostRow = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'host'`).toArray();
    const hostId = hostRow[0]?.value ?? '';
    const statusRow = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'status'`).toArray();
    const mapRow = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'map'`).toArray();
    // 'ended' 超過展示窗口時直接回報 'lobby'：即使回大廳的 alarm 因任何原因
    // 沒跑（例如 DO 休眠弄丟計時器），reconnect 的玩家也能立刻看到
    // 可開始的大廳，房主的開始按鈕不會消失（見 DECISIONS D028）。
    let status = (statusRow[0]?.value as LobbyInfo['status']) ?? 'lobby';
    if (status === 'ended') {
      const edRow = this.state.storage.sql.exec<{ value: number }>(`SELECT value FROM meta WHERE key = 'ended_at'`).toArray();
      if (Date.now() / 1000 - Number(edRow[0]?.value ?? Number.NaN) >= ROUND_END_RESET_SEC) {
        status = 'lobby';
      }
    }
    return {
      code: this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'code'`).toArray()[0]?.value ?? '',
      mode: (this.sim?.config.mode as LobbyInfo['mode']) ?? 'classic',
      mapId: mapRow[0]?.value ?? 'amusement',
      status,
      hostId,
      players: [...this.conns.values()].map((c) => ({
        id: c.id,
        name: c.name,
        ready: false,
        isHost: c.id === hostId,
        connected: c.disconnectedAt === null,
        team: this.sim?.getActor(c.id)?.team,
      })),
    };
  }

  private broadcastLobby(): void {
    const info = this.lobbyInfo();
    for (const c of this.conns.values()) {
      if (c.disconnectedAt === null) this.send(c.ws, { t: 'lobby', v: 1, room: info });
    }
  }

  private send(ws: WebSocket, msg: unknown): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // 連線已断開，由 close 流程處理
    }
  }
}

function json(data: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...cors } });
}


