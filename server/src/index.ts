/**
 * Catch & Dash 多人房間協調器（Cloudflare Worker）。
 * - 房間建立/加入的 HTTP API（Origin allowlist、建立頻率限制、全域房間上限）
 * - WebSocket 升級轉發至對應 Room Durable Object
 * - Firebase ID token 驗证（选用；未配置時允許本機匿名游玩）
 */
import { RoomDO, type Env } from './room.ts';
import { verifyFirebaseToken } from './auth.ts';

export { RoomDO };

/** 全域房間登記：成本保护（同時進行的房間上限）。 */
export class CoordinatorDO {
  private state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
    this.state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS active (id TEXT PRIMARY KEY, created_at REAL)`);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/reserve' && request.method === 'POST') {
      const count = this.state.storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM active`).toArray();
      if ((count[0]?.n ?? 0) >= 64) {
        return new Response('limit', { status: 503 });
      }
      this.state.storage.sql.exec(`INSERT INTO active (id, created_at) VALUES (?, ?)`, crypto.randomUUID(), Date.now() / 1000);
      return new Response('ok');
    }
    if (url.pathname === '/release' && request.method === 'POST') {
      this.state.storage.sql.exec(
        `DELETE FROM active WHERE id = (SELECT id FROM active ORDER BY created_at LIMIT 1)`,
      );
      return new Response('ok');
    }
    if (url.pathname === '/count') {
      const count = this.state.storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM active`).toArray();
      return Response.json({ active: count[0]?.n ?? 0 });
    }
    return new Response('Not Found', { status: 404 });
  }
}

/** 建立頻率限制（每 IP 每 10 分鐘最多 5 次；Worker 實例内存，best-effort）。 */
const createRates = new Map<string, number[]>();

function rateLimitOk(ip: string): boolean {
  const now = Date.now();
  const times = (createRates.get(ip) ?? []).filter((t) => now - t < 600_000);
  if (times.length >= 5) {
    createRates.set(ip, times);
    return false;
  }
  times.push(now);
  createRates.set(ip, times);
  return true;
}

function originAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get('origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.length === 0) return true;
  return allowed.includes(origin) || allowed.includes('*');
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const headers: Record<string, string> = {
    'access-control-allow-methods': 'POST, OPTIONS, GET',
    'access-control-allow-headers': 'content-type, authorization',
    'vary': 'origin',
  };
  if (allowed.length === 0 || allowed.includes(origin)) {
    headers['access-control-allow-origin'] = origin || '*';
  }
  return headers;
}

async function resolveUid(request: Request, env: Env): Promise<string | null> {
  const auth = request.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return null;
  if (!env.FIREBASE_PROJECT_ID) return null;
  const token = auth.slice(7);
  try {
    const verified = await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID, env.FIREBASE_API_KEY);
    return verified?.uid ?? null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: cors });
    }
    if (!originAllowed(request, env)) {
      return new Response(JSON.stringify({ code: 'origin_denied', message: 'origin 不在允許清單' }), {
        status: 403,
        headers: { 'content-type': 'application/json', ...cors },
      });
    }

    if (url.pathname === '/health') {
      return Response.json({ ok: true, service: 'catch-dash-ws' }, { headers: cors });
    }

    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';

    if (url.pathname === '/room/create' && request.method === 'POST') {
      if (!rateLimitOk(ip)) {
        return Response.json({ code: 'rate_limited', message: '建立房間太頻繁，請稍後再試' }, { status: 429, headers: cors });
      }
      const code = generateCode();
      const uid = await resolveUid(request, env);
      const body = await request.json().catch(() => ({})) as Record<string, unknown>;
      const room = env.ROOM.idFromName(code);
      const stub = env.ROOM.get(room);
      const res = await stub.fetch(
        new Request('https://room/create', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: request.headers.get('origin') ?? '' },
          body: JSON.stringify({ ...body, code, uid }),
        }),
      );
      return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', ...cors } });
    }

    if (url.pathname === '/room/join' && request.method === 'POST') {
      const body = await request.json().catch(() => ({})) as Record<string, unknown>;
      const code = typeof body['code'] === 'string' ? body['code'].toUpperCase().trim() : '';
      if (!/^[A-Z0-9]{4,8}$/.test(code)) {
        return Response.json({ code: 'bad_code', message: '房間代碼格式錯誤' }, { status: 400, headers: cors });
      }
      const uid = await resolveUid(request, env);
      const stub = env.ROOM.get(env.ROOM.idFromName(code));
      const res = await stub.fetch(
        new Request('https://room/join', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: request.headers.get('origin') ?? '' },
          body: JSON.stringify({ ...body, code, uid }),
        }),
      );
      return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', ...cors } });
    }

    // WebSocket 升級：轉發至對應房間 DO
    const wsMatch = url.pathname.match(/^\/ws\/([A-Z0-9]{4,8})$/i);
    if (wsMatch) {
      const code = (wsMatch[1] as string).toUpperCase();
      const stub = env.ROOM.get(env.ROOM.idFromName(code));
      const upgraded = new Request(request);
      return stub.fetch(upgraded);
    }

    return new Response('Not Found', { status: 404, headers: cors });
  },
};

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length] as string;
  return out;
}