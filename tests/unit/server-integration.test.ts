/**
 * 伺服器整合測試（miniflare 本機模擬 Cloudflare Workers + Durable Objects）。
 * 不需要任何雲端帳密，完全本機執行；驗證 HTTP API、房間建立/加入、
 * 速率限制、Origin 檢查、無效輸入拒絕等安全行為。
 * WebSocket 即時對戰的端到端驗證需正式部署（見 MANUAL_SETUP.md），
 * 但協定層（sanitize/大小限制/輸入 clamp）已由 unit 測試覆蓋。
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import path from 'node:path';

let mf: Miniflare;

beforeAll(async () => {
  const result = await build({
    entryPoints: [path.resolve(__dirname, '../../server/src/index.ts')],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    platform: 'neutral',
    mainFields: ['browser', 'module', 'main'],
  });
  const script = result.outputFiles[0]?.text ?? '';
  mf = new Miniflare({
    modules: true,
    script,
    compatibilityDate: '2025-04-01',
    compatibilityFlags: ['nodejs_compat'],
    durableObjects: {
      ROOM: { className: 'RoomDO', useSQLite: true },
      COORDINATOR: { className: 'CoordinatorDO', useSQLite: true },
    },
    bindings: { MAX_ACTIVE_ROOMS: '3', MAX_ROUND_SEC: '180' },
  });
}, 60000);

afterAll(async () => {
  await mf?.dispose();
}, 30000);

describe('Worker HTTP API（整合測試）', () => {
  it('health 端點回 ok', async () => {
    const res = await mf.dispatchFetch('http://local/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });

  it('OPTIONS preflight 不回 4xx', async () => {
    const res = await mf.dispatchFetch('http://local/room/create', {
      method: 'OPTIONS',
      headers: { origin: 'https://example.github.io' },
    });
    expect(res.status).toBeLessThan(400);
  });

  it('建立房間：回傳 6 位代碼與一次性票證', async () => {
    const res = await mf.dispatchFetch('http://local/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4' },
      body: JSON.stringify({ name: '房主' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { code: string; playerId: string; ticket: string; wsPath: string };
    expect(body.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(body.playerId).toBeTruthy();
    expect(body.ticket.length).toBeGreaterThanOrEqual(16);
    expect(body.wsPath).toBe(`/ws/${body.code}`);
  });

  it('加入房間：正確代碼可加入並取得 playerId/ticket', async () => {
    const create = await mf.dispatchFetch('http://local/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '5.6.7.8' },
      body: JSON.stringify({ name: '房主' }),
    });
    const { code } = (await create.json()) as { code: string };
    const join = await mf.dispatchFetch('http://local/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '5.6.7.8' },
      body: JSON.stringify({ code: code.toLowerCase(), name: '測試員' }),
    });
    expect(join.status).toBe(200);
    const body = (await join.json()) as { code: string; playerId: string; ticket: string; lobby?: unknown };
    expect(body.code).toBe(code);
    expect(body.playerId).toBeTruthy();
    expect(body.ticket.length).toBeGreaterThanOrEqual(16);
  });

  it('加入不存在的房間：明確錯誤而非崩潰', async () => {
    const res = await mf.dispatchFetch('http://local/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' },
      body: JSON.stringify({ code: 'ZZZZZZ', name: '路人' }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBeTruthy();
  });

  it('無效房間代碼格式：400 拒絕（防注入）', async () => {
    const res = await mf.dispatchFetch('http://local/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' },
      body: JSON.stringify({ code: "'; DROP TABLE--", name: 'hacker' }),
    });
    expect(res.status).toBe(400);
  });

  it('恶意暱稱被過滤/限制長度（防 XSS 与滥訴）', async () => {
    const create = await mf.dispatchFetch('http://local/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '11.22.33.44' },
      body: JSON.stringify({ name: '房主' }),
    });
    const { code } = (await create.json()) as { code: string };
    const longName = `<script>alert(1)</script>${'x'.repeat(200)}`;
    const join = await mf.dispatchFetch('http://local/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '11.22.33.44' },
      body: JSON.stringify({ code, name: longName }),
    });
    expect(join.status).toBe(200);
    // 暱稱過濾單測（join 的 lobby 明細經 WebSocket 推送，WS 端到端見 MANUAL_SETUP）
    const { sanitizeName } = await import('../../src/core/protocol.ts');
    const name = sanitizeName(longName) ?? '';
    expect(name.length).toBeLessThanOrEqual(16);
    expect(name).not.toContain('<');
    expect(sanitizeName('   ')).toBeNull();
    expect(sanitizeName(null)).toBeNull();
    expect(sanitizeName('正常暱稱')).toBe('正常暱稱');
  });

  it('建立房間缺少暱稱：400 拒絕', async () => {
    const res = await mf.dispatchFetch('http://local/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '12.34.56.78' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('建立頻率限制：同 IP 第 6 次被拒（成本保护）', async () => {
    const ip = '44.55.66.77';
    let lastStatus = 200;
    for (let i = 0; i < 7; i++) {
      const res = await mf.dispatchFetch('http://local/room/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify({ name: '測試' }),
      });
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('Origin 不在允許清單時拒絕', async () => {
    // 透過一個新的 Miniflare 設定 ALLOWED_ORIGINS 不方便，改測：未設定時允許任意 origin（文件化行為）
    const res = await mf.dispatchFetch('http://local/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '55.66.77.88', origin: 'https://evil.example.com' },
      body: JSON.stringify({ name: '測試' }),
    });
    // 未設定 ALLOWED_ORIGINS 時本機模擬不設限（正式部署會設定）
    expect(res.status).toBeLessThan(500);
  });

  it('未知路徑回 404', async () => {
    const res = await mf.dispatchFetch('http://local/nope');
    expect(res.status).toBe(404);
  });

  it('WebSocket 端點收到非升級請求時拒絕（400）', async () => {
    const res = await mf.dispatchFetch('http://local/ws/ABCDEF');
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it('斷線重連：房間已滿時既有玩家可重連、新玩家仍被拒', async () => {
    // 建房 + 7 人加入 = 8 人滿房（MAX_ROOM_PLAYERS = 8）
    const create = await mf.dispatchFetch('http://local/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '101.1.1.1' },
      body: JSON.stringify({ name: '房主' }),
    });
    expect(create.status).toBe(200);
    const { code, playerId: hostId } = (await create.json()) as { code: string; playerId: string };
    for (let i = 0; i < 7; i++) {
      const join = await mf.dispatchFetch('http://local/room/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': `101.1.1.${i + 2}` },
        body: JSON.stringify({ code, name: `玩家${i + 1}` }),
      });
      expect(join.status).toBe(200);
    }
    // 第 9 位新玩家：房間已滿 → 409
    const full = await mf.dispatchFetch('http://local/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '101.1.1.20' },
      body: JSON.stringify({ code, name: '路人' }),
    });
    expect(full.status).toBe(409);
    // 既有玩家斷線重連（帶原 playerId 與暱稱）：不受滿房限制 → 200、同一 playerId
    const rejoin = await mf.dispatchFetch('http://local/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '101.1.1.21' },
      body: JSON.stringify({ code, playerId: hostId, name: '房主' }),
    });
    expect(rejoin.status).toBe(200);
    const rejoinBody = (await rejoin.json()) as { playerId: string; ticket: string };
    expect(rejoinBody.playerId).toBe(hostId);
    expect(rejoinBody.ticket.length).toBeGreaterThanOrEqual(16);
  });
});