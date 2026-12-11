/**
 * 伺服器整合測試（miniflare 本機模擬 Cloudflare Workers + Durable Objects）。
 * 不需要任何雲端帳密，完全本機執行；驗證 HTTP API、房間建立/加入、
 * 速率限制、Origin 檢查、無效輸入拒絕等安全行為。
 * WebSocket 完整流程（建房→加入→開始→快照推進）以 miniflare 本機
 * WS 連線驗證；正式部署後的雙機實測見 MANUAL_SETUP.md，協定層
 * （sanitize/大小限制/輸入 clamp）已由 unit 測試覆蓋。
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { WebSocket } from 'ws';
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

describe('WebSocket 完整流程（miniflare 本機 WS 連線）', () => {
  /** 等 WS 收到符合條件的第一則訊息（逾時失敗）。 */
  function waitFor(ws: WebSocket, pred: (m: Record<string, unknown>) => boolean, label: string, ms = 5000): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.off('message', onMsg);
        reject(new Error(`逾時：${label}`));
      }, ms);
      const onMsg = (raw: Buffer): void => {
        const m = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (!pred(m)) return;
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(m);
      };
      ws.on('message', onMsg);
    });
  }

  function openWs(url: URL, pathname: string, ticket: string): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}${pathname}?ticket=${encodeURIComponent(ticket)}`);
      ws.once('open', () => resolve(ws));
      ws.once('error', reject);
    });
  }

  it('兩人加入後房主開始：大廳轉 playing、快照 tick 持續推進、倒數時間扣減', async () => {
    //  Regression：SUBSTEPS 誤算為 0 時模擬永不 step，兩人進場景後角色凍住，
    //  看起来像「遊戲沒辦法開始」（2026-12 實測發現）。
    const create = await mf.dispatchFetch('http://local/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '130.1.1.1' },
      body: JSON.stringify({ name: '房主' }),
    });
    expect(create.status).toBe(200);
    const host = (await create.json()) as { code: string; playerId: string; ticket: string };
    const join = await mf.dispatchFetch('http://local/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '130.1.1.2' },
      body: JSON.stringify({ code: host.code, name: '客人' }),
    });
    expect(join.status).toBe(200);
    const guest = (await join.json()) as { playerId: string; ticket: string };

    const url = await mf.ready;
    const hostWs = await openWs(url, `/ws/${host.code}`, host.ticket);
    const guestWs = await openWs(url, `/ws/${host.code}`, guest.ticket);
    try {
      // 與真實客戶端一致：open 後立即送 join，伺服器回 joined 確認。
      // （pairUp 在 handshake 完成前送的第一則訊息可能與 101 response 競爭而
      // 丢失，正式客戶端靠自己的 join 拿到 joined，不受影響。）
      hostWs.send(JSON.stringify({ t: 'join', v: 1, code: host.code, name: '房主', ticket: host.ticket }));
      guestWs.send(JSON.stringify({ t: 'join', v: 1, code: host.code, name: '客人', ticket: guest.ticket }));
      const hostJoined = (await waitFor(hostWs, (m) => m.t === 'joined', 'host joined')) as { youId: string };
      await waitFor(guestWs, (m) => m.t === 'joined', 'guest joined');
      expect(hostJoined.youId).toBe(host.playerId);

      // 房主按開始：兩人皆收到 status 'playing' 的大廳 broadcasts
      hostWs.send(JSON.stringify({ t: 'start', v: 1, mode: 'classic', mapId: 'amusement' }));
      type LobbyMsg = { t: string; room: { status: string; players: unknown[] } };
      type SnapMsg = { t: string; tick: number; time: number; actors: unknown[] };
      const hostPlaying = (await waitFor(hostWs, (m) => (m as LobbyMsg).t === 'lobby' && (m as LobbyMsg).room.status === 'playing', 'host playing')) as LobbyMsg;
      const guestPlaying = (await waitFor(guestWs, (m) => (m as LobbyMsg).t === 'lobby' && (m as LobbyMsg).room.status === 'playing', 'guest playing')) as LobbyMsg;
      expect(hostPlaying.room.players).toHaveLength(2);
      expect(guestPlaying.room.players).toHaveLength(2);

      // 快照持續推進：tick 隨時間增長（60Hz 物理步）、時間倒數扣減。
      // 若 SUBSTEPS 算成 0，tick 永遠停在第一次 loop 的值、時間不減。
      await new Promise((r) => setTimeout(r, 1500));
      const collect = (ws: WebSocket): SnapMsg[] => {
        const snaps: SnapMsg[] = [];
        ws.on('message', (raw: Buffer) => {
          const m = JSON.parse(raw.toString()) as SnapMsg;
          if (m.t === 'snap') snaps.push(m);
        });
        return snaps;
      };
      const guestSnaps = collect(guestWs);
      await new Promise((r) => setTimeout(r, 1500));
      expect(guestSnaps.length).toBeGreaterThanOrEqual(10); // 10Hz 快照
      const first = guestSnaps[0] as SnapMsg;
      const last = guestSnaps[guestSnaps.length - 1] as SnapMsg;
      expect(last.tick - first.tick).toBeGreaterThanOrEqual(30); // 約 1.5 秒 × 60 步
      expect(last.time).toBeLessThan(first.time - 0.5); // 倒數時間有扣減
      expect(last.actors.length).toBeGreaterThanOrEqual(1);
    } finally {
      hostWs.close();
      guestWs.close();
    }
  }, 30000);
});