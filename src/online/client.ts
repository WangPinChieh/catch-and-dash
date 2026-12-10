import type { LobbyInfo, ServerMessage, SnapshotActor, SnapshotStar, SnapshotEvent, SnapshotEscape, Emote } from '../core/protocol.ts';
import { PROTOCOL_VERSION } from '../core/protocol.ts';
import { randomNickname } from './firebase.ts';

/**
 * 線上多人 WebSocket 客戶端：
 * - 連線、30 秒斷線重連、重複連線處理
 * - 只送操作（30Hz 輸入），不送座標/分數
 * - 快照緩衝供渲染插值
 */

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

export interface OnlineCallbacks {
  onStatus?: (status: ConnectionStatus, detail?: string) => void;
  onLobby?: (lobby: LobbyInfo) => void;
  onSnapshot?: (tick: number, time: number, actors: SnapshotActor[], stars: SnapshotStar[], events: SnapshotEvent[]) => void;
  onEnd?: (winner: string, score: Record<string, number>) => void;
  onEmote?: (from: string, emote: Emote) => void;
  onError?: (code: string, message: string) => void;
}

const MAX_RECONNECT_MS = 30_000;

export class OnlineClient {
  private ws: WebSocket | null = null;
  private wsBase = '';
  private code = '';
  private name = '';
  private ticket = '';
  private playerId = '';
  private callbacks: OnlineCallbacks = {};
  private status: ConnectionStatus = 'idle';
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private seq = 0;
  /** 最新快照（GameScene 由此渲染與插值） */
  latestSnapshot: { tick: number; time: number; actors: SnapshotActor[]; stars: SnapshotStar[]; escape: SnapshotEscape | null; at: number } | null = null;

  constructor() {
    const url = (import.meta.env.VITE_WS_URL as string | undefined) ?? '';
    this.wsBase = url.replace(/\/$/, '');
  }

  get enabled(): boolean {
    return this.wsBase.length > 0;
  }

  /** 已 dispose 的客戶端不可再用（connect 會直接返回）；場景重進時需換新。 */
  get isDisposed(): boolean {
    return this.disposed;
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getPlayerId(): string {
    return this.playerId;
  }

  getRoomCode(): string {
    return this.code;
  }

  private setStatus(s: ConnectionStatus, detail?: string): void {
    this.status = s;
    this.callbacks.onStatus?.(s, detail);
  }

  async createRoom(name?: string): Promise<{ code: string }> {
    const nick = name?.trim() || randomNickname();
    this.name = nick;
    const res = await this.post('/room/create', { name: nick });
    this.code = res.code as string;
    this.playerId = res.playerId as string;
    this.ticket = res.ticket as string;
    this.connect();
    return { code: this.code };
  }

  async joinRoom(code: string, name?: string): Promise<{ code: string }> {
    const nick = name?.trim() || randomNickname();
    this.name = nick;
    const res = await this.post('/room/join', { code: code.toUpperCase(), name: nick });
    this.code = (res.code as string) ?? code.toUpperCase();
    this.playerId = res.playerId as string;
    this.ticket = res.ticket as string;
    this.connect();
    return { code: this.code };
  }

  private async post(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.wsBase) throw new Error('尚未設定線上多人服務（VITE_WS_URL）');
    const res = await fetch(`${this.wsBase}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error((data['message'] as string) ?? `連線失敗（${res.status}）`);
    }
    return data;
  }

  setCallbacks(cb: OnlineCallbacks): void {
    this.callbacks = cb;
  }

  private connect(): void {
    if (this.disposed || !this.wsBase) return;
    // 換房間／重連時先關掉舊連線，否則舊 WS 殘留、伺服器留著幽靈玩家。
    // 舊 socket 的 onclose 稍後才觸發，屆時 this.ws 已換新，會被下方
    // guard 忽略，不會誤清新連線。
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
    this.setStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');
    const url = `${this.wsBase.replace(/^http/, 'ws')}/ws/${this.code}?ticket=${encodeURIComponent(this.ticket)}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.lastDisconnectAt = 0;
      this.setStatus('connected');
      // 伺服器 join 驗證要求 1–16 字暱稱（sanitizeClientMessage）；送空字串會被
      // 拒絕並回傳「非法訊息」（見 DECISIONS D021）。暱稱取自建立/加入房間時
      // 已用過的同一名字；若未設定則現取一個隨機暱稱，保證永遠合法。
      this.send({ t: 'join', v: PROTOCOL_VERSION, code: this.code, name: this.name || randomNickname(), ticket: this.ticket });
    };
    ws.onmessage = (ev) => this.handleMessage(ev.data as string);
    ws.onclose = () => {
      if (this.disposed) return;
      // 只處理「目前這條」連線的關閉：舊 socket 被取代後才觸發 onclose 時，
      // this.ws 已是新連線，不可誤清、不可誤觸重連。
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.lastDisconnectAt === 0) this.lastDisconnectAt = Date.now();
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose 會跟進處理
    };
  }

  /** 斷線重連：30 秒重連窗口 + 指數退避；透過 HTTP 取得一次性新票證。 */
  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer) return;
    if (this.reconnectAttempts >= 8 || Date.now() - this.lastDisconnectAt > MAX_RECONNECT_MS * 4) {
      this.setStatus('disconnected', '無法連線，已返回本機模式');
      return;
    }
    this.reconnectAttempts++;
    this.setStatus('reconnecting');
    const delay = Math.min(8000, 500 * 2 ** (this.reconnectAttempts - 1));
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      try {
        // 重連必須帶暱稱：伺服器 join 驗證要求暱稱 1–16 字，之前沒帶 name，
        // 每次重連都被 400 bad_name 拒絕，斷線後永遠回不來（見 DECISIONS D026）。
        const res = await this.post('/room/join', {
          code: this.code,
          playerId: this.playerId,
          name: this.name || randomNickname(),
        });
        this.ticket = res.ticket as string;
        this.connect();
      } catch {
        this.scheduleReconnect();
      }
    }, delay);
  }

  private lastDisconnectAt = 0;

  private handleMessage(raw: string): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }
    switch (msg.t) {
      case 'joined':
        this.playerId = msg.youId;
        this.callbacks.onLobby?.(msg.room);
        break;
      case 'lobby':
        this.callbacks.onLobby?.(msg.room);
        break;
      case 'snap':
        this.latestSnapshot = { tick: msg.tick, time: msg.time, actors: msg.actors, stars: msg.stars, escape: msg.escape ?? null, at: performance.now() };
        this.callbacks.onSnapshot?.(msg.tick, msg.time, msg.actors, msg.stars, msg.events);
        break;
      case 'end':
        this.callbacks.onEnd?.(msg.winner, msg.score);
        break;
      case 'emote':
        this.callbacks.onEmote?.(msg.from, msg.emote);
        break;
      case 'error':
        this.callbacks.onError?.(msg.code, msg.message);
        break;
      case 'kicked':
        this.callbacks.onError?.('kicked', msg.reason);
        break;
      case 'pong':
        break;
    }
  }

  send(msg: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  sendInput(mx: number, my: number, dash: boolean, item: boolean): void {
    this.send({ t: 'input', v: PROTOCOL_VERSION, seq: this.seq++, mx, my, dash, item });
  }

  sendReady(ready: boolean): void {
    this.send({ t: 'ready', v: PROTOCOL_VERSION, ready });
  }

  start(mode: 'classic' | 'coop' | 'infection', mapId: string): void {
    this.send({ t: 'start', v: PROTOCOL_VERSION, mode, mapId });
  }

  sendEmote(emote: Emote): void {
    this.send({ t: 'emote', v: PROTOCOL_VERSION, emote });
  }

  ping(): void {
    this.send({ t: 'ping', v: PROTOCOL_VERSION, ts: Date.now() });
  }

  leave(): void {
    this.send({ t: 'leave', v: PROTOCOL_VERSION });
  }

  dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    try {
      this.ws?.close();
    } catch { /* ignore */ }
    this.ws = null;
    this.setStatus('idle');
  }
}