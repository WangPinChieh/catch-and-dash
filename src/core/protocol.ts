/**
 * 共享通訊協定：前端與 Cloudflare Worker 伺服器共用。
 * 所有訊息皆為 JSON，含協定版本與大小限制；客戶端只送「操作」，
 * 不接受客戶端自報座標、分數或勝負。
 */

export const PROTOCOL_VERSION = 1;
export const MAX_MSG_BYTES = 4096;
export const SNAPSHOT_HZ = 10;
export const INPUT_HZ = 30;
export const MAX_ROOM_PLAYERS = 8;
export const MIN_ROOM_PLAYERS = 2;
export const RECONNECT_GRACE_SEC = 30;
export const IDLE_CLEANUP_SEC = 60;
export const MAX_ROUND_SEC = 180;

export const EMOTES = ['👍', '😆', '😮', '🎉', '🏃', '⭐'] as const;
export type Emote = (typeof EMOTES)[number];

/** 客戶端 → 伺服器 */
export type ClientMessage =
  | { t: 'join'; v: number; code: string; name: string; ticket: string }
  | { t: 'ready'; v: number; ready: boolean }
  | { t: 'start'; v: number; mode: OnlineMode; mapId: string }
  | { t: 'input'; v: number; seq: number; mx: number; my: number; dash: boolean; item: boolean }
  | { t: 'emote'; v: number; emote: Emote }
  | { t: 'ping'; v: number; ts: number }
  | { t: 'leave'; v: number };

export type OnlineMode = 'classic' | 'coop' | 'infection';

/** 伺服器 → 客戶端 */
export type ServerMessage =
  | { t: 'joined'; v: number; youId: string; room: LobbyInfo }
  | { t: 'lobby'; v: number; room: LobbyInfo }
  | { t: 'snap'; v: number; tick: number; time: number; actors: SnapshotActor[]; stars: SnapshotStar[]; events: SnapshotEvent[]; escape?: SnapshotEscape | null }
  | { t: 'end'; v: number; winner: string; score: Record<string, number> }
  | { t: 'pong'; v: number; ts: number }
  | { t: 'emote'; from: string; emote: Emote }
  | { t: 'error'; code: string; message: string }
  | { t: 'kicked'; reason: string };

export interface LobbyPlayer {
  id: string;
  name: string;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  team?: 'thief' | 'police';
}

export interface LobbyInfo {
  code: string;
  mode: OnlineMode;
  mapId: string;
  status: 'lobby' | 'playing' | 'ended';
  hostId: string;
  players: LobbyPlayer[];
}

export interface SnapshotActor {
  id: string;
  team: 'thief' | 'police';
  x: number;
  y: number;
  fx: number;
  fy: number;
  stars: number;
  item: string | null;
  caught: boolean;
  escaped: boolean;
  inJail: boolean;
  inBush: boolean;
  dashing: boolean;
  slowed: boolean;
  boosted: boolean;
}

export interface SnapshotStar {
  id: number;
  x: number;
  y: number;
  taken: boolean;
}

/** 逃生點狀態（tile 座標；open=false 時顯示為 locked 灰暗狀態）。 */
export interface SnapshotEscape {
  x: number;
  y: number;
  open: boolean;
}

export interface SnapshotEvent {
  type: string;
  actorId?: string;
  data?: Record<string, unknown>;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** 產生不可預測的 6 位邀請代碼（避免易混淆字元）。 */
export function generateRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length];
  return out;
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

/**
 * 伺服器端輸入驗證：回傳安全後的訊息，非法時回傳 null。
 * 拒絕：錯誤版本、超大訊息、非數值、超範圍座標輸入、自由文字。
 */
export function sanitizeClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const msg = raw as Record<string, unknown>;
  if (msg['v'] !== PROTOCOL_VERSION) return null;
  const t = msg['t'];
  if (typeof t !== 'string') return null;

  switch (t) {
    case 'join': {
      const code = msg['code'];
      const name = msg['name'];
      const ticket = msg['ticket'];
      if (typeof code !== 'string' || !/^[A-Z0-9]{4,8}$/.test(code)) return null;
      if (typeof name !== 'string' || name.length < 1 || name.length > 16) return null;
      if (typeof ticket !== 'string' || ticket.length < 8 || ticket.length > 128) return null;
      return { t: 'join', v: PROTOCOL_VERSION, code: code.toUpperCase(), name, ticket };
    }
    case 'ready':
      return typeof msg['ready'] === 'boolean'
        ? { t: 'ready', v: PROTOCOL_VERSION, ready: msg['ready'] }
        : null;
    case 'start': {
      const mode = msg['mode'];
      const mapId = msg['mapId'];
      if (mode !== 'classic' && mode !== 'coop' && mode !== 'infection') return null;
      if (typeof mapId !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(mapId)) return null;
      return { t: 'start', v: PROTOCOL_VERSION, mode, mapId };
    }
    case 'input': {
      const seq = msg['seq'];
      if (!isNum(seq) || !Number.isInteger(seq) || seq < 0 || seq > 1e9) return null;
      const mx = msg['mx'];
      const my = msg['my'];
      if (!isNum(mx) || !isNum(my)) return null;
      return {
        t: 'input',
        v: PROTOCOL_VERSION,
        seq,
        mx: clamp(mx),
        my: clamp(my),
        dash: msg['dash'] === true,
        item: msg['item'] === true,
      };
    }
    case 'emote': {
      const emote = msg['emote'];
      if (!EMOTES.includes(emote as Emote)) return null;
      return { t: 'emote', v: PROTOCOL_VERSION, emote: emote as Emote };
    }
    case 'ping':
      return isNum(msg['ts']) ? { t: 'ping', v: PROTOCOL_VERSION, ts: msg['ts'] } : null;
    case 'leave':
      return { t: 'leave', v: PROTOCOL_VERSION };
    default:
      return null;
  }
}

/** 訊息大小檢查（Worker 收到 Blob/ArrayBuffer 時）。 */
export function withinSizeLimit(bytes: number): boolean {
  return bytes > 0 && bytes <= MAX_MSG_BYTES;
}
/** 暱稱過濾：移除控制字符與 HTML 特殊字符，截斷 16 字元（server 與前端共用）。 */
export function sanitizeName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  // eslint-disable-next-line no-control-regex -- 過濾控制字符是安全需求
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[<>]/g, '').trim().slice(0, 16);
  if (cleaned.length < 1) return null;
  return cleaned;
}
