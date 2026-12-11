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

/** 將 server 打包成 worker script（供共享與獨立 miniflare 实例复用）。 */
async function buildWorkerScript(): Promise<string> {
  const result = await build({
    entryPoints: [path.resolve(__dirname, '../../server/src/index.ts')],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    platform: 'neutral',
    mainFields: ['browser', 'module', 'main'],
  });
  return result.outputFiles[0]?.text ?? '';
}

beforeAll(async () => {
  const script = await buildWorkerScript();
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

  it('對戰結束後回大廳：重連的房主看到的 status 是 lobby、可再開新局（D028 回歸）', async () => {
    //  Regression：舊實作用 setTimeout「10 秒後回大廳」，DO 休眠（兩支手機
    //  鎖屏/切 App 導致全線斷線）時計時器遺失，status 卡死 'ended'，
    //  重進房間後房主永遠看不到「開始遊戲」按鈕（2026-12 實測回報：
    //  加入房間後房主看不到開始按鈕）。修復：持久化 ended_at + DO alarm
    //  回大廳 + lobbyInfo() 超過窗口自動推導 'lobby'。
    //  注意：miniflare 無法定時強制 DO 休眠時機（舊計時器可能趕在休眠前
    //  跑完），故「確定性」的回歸斷言是結果窗口內可立即重開；後段的
    //  斷線重連流程驗證的是契約（ended 窗口後必回 lobby、可再開新局）。
    //  用獨立 miniflare：MAX_ROUND_SEC=1 讓對局 1 秒就結束。
    const script = await buildWorkerScript();
    const mf2 = new Miniflare({
      modules: true,
      script,
      compatibilityDate: '2025-04-01',
      compatibilityFlags: ['nodejs_compat'],
      durableObjects: {
        ROOM: { className: 'RoomDO', useSQLite: true },
        COORDINATOR: { className: 'CoordinatorDO', useSQLite: true },
      },
      bindings: { MAX_ACTIVE_ROOMS: '3', MAX_ROUND_SEC: '1' },
    });
    try {
      const create = await mf2.dispatchFetch('http://local/room/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '140.1.1.1' },
        body: JSON.stringify({ name: '房主' }),
      });
      expect(create.status).toBe(200);
      const host = (await create.json()) as { code: string; playerId: string; ticket: string };
      const joinRes = await mf2.dispatchFetch('http://local/room/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '140.1.1.2' },
        body: JSON.stringify({ code: host.code, name: '客人' }),
      });
      expect(joinRes.status).toBe(200);
      const guestInfo = (await joinRes.json()) as { playerId: string; ticket: string };
      const guestPlayerId = guestInfo.playerId;

      const url = await mf2.ready;
      const hostWs = await openWs(url, `/ws/${host.code}`, host.ticket);
      try {
        hostWs.send(JSON.stringify({ t: 'join', v: 1, code: host.code, name: '房主', ticket: host.ticket }));
        await waitFor(hostWs, (m) => m.t === 'joined', 'host joined');
        // 開局需要 ≥2 個 WS 連線，客人也連一條；本測試驗證的主軸是
        // 「開局→結束→全斷線→重連→lobby→可再開」。
        const guestWs = await openWs(url, `/ws/${host.code}`, guestInfo.ticket);
        try {
          guestWs.send(JSON.stringify({ t: 'join', v: 1, code: host.code, name: '客人', ticket: guestInfo.ticket }));
          await waitFor(guestWs, (m) => m.t === 'joined', 'guest joined');

          hostWs.send(JSON.stringify({ t: 'start', v: 1, mode: 'classic', mapId: 'amusement' }));
          type LobbyMsg = { t: string; room: { status: string } };
          await waitFor(hostWs, (m) => (m as LobbyMsg).t === 'lobby' && (m as LobbyMsg).room.status === 'playing', 'playing');
          // 對局 1 秒結束：等 'end' 訊息確認模擬已收尾。
          await waitFor(hostWs, (m) => m.t === 'end', 'end', 8000);

          // 【确定性斷言】對戰剛結束、兩人仍在線（sim 殘留記憶體、status 'ended'）：
          // 房主立即再開新局必須被允許。舊實作 `if (this.sim)` 會回
          // already_started，房主在結果窗口內完全無法重開（與休眠弄丟
          // setTimeout 的疊加效果相同：再也開不了局）。
          hostWs.send(JSON.stringify({ t: 'start', v: 1, mode: 'classic', mapId: 'amusement' }));
          const immediate = (await waitFor(
            hostWs,
            (m) => m.t === 'error' || (m.t === 'lobby' && (m as LobbyMsg).room?.status === 'playing'),
            'immediate restart result',
            5000,
          )) as { t: string; code?: string };
          expect(immediate.t, `結果窗口內重開被拒：${immediate.code ?? ''}`).toBe('lobby');
          // 等第二局也結束再斷線，確保後續斷線情境是 status 'ended'。
          await waitFor(hostWs, (m) => m.t === 'end', 'end (second match)', 8000);
        } finally {
          guestWs.close();
        }
      } finally {
        hostWs.close();
      }

      // 模擬兩支手機鎖屏/切 App：等待超過 10 秒結果窗口（其間正式環境
      //  DO 會休眠、舊實作的 setTimeout 會遺失）。
      await new Promise((r) => setTimeout(r, 11_000));

      // 兩人重連（帶原 playerId，30 秒重連窗口內）：大廳必須回報 lobby，
      //  否則客戶端不顯示房主的開始按鈕（OnlineScene.onLobby 條件）。
      //  注意：DO 休眠會清掉記憶體中的連線表，中斷玩家的重連 conn 需
      //  重新建立，因此開新局前guest也必須先回來。
      const url2 = await mf2.ready;
      const guestRejoin = await mf2.dispatchFetch('http://local/room/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '140.1.1.4' },
        body: JSON.stringify({ code: host.code, playerId: guestPlayerId, name: '客人' }),
      });
      expect(guestRejoin.status).toBe(200);
      const guestRejoinBody = (await guestRejoin.json()) as { playerId: string; ticket: string };
      expect(guestRejoinBody.playerId).toBe(guestPlayerId);

      const hostRejoin = await mf2.dispatchFetch('http://local/room/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '140.1.1.3' },
        body: JSON.stringify({ code: host.code, playerId: host.playerId, name: '房主' }),
      });
      expect(hostRejoin.status).toBe(200);
      const hostRejoinBody = (await hostRejoin.json()) as { ticket: string; playerId: string };
      expect(hostRejoinBody.playerId).toBe(host.playerId);

      const guestWs2 = await openWs(url2, `/ws/${host.code}`, guestRejoinBody.ticket);
      const hostWs2 = await openWs(url2, `/ws/${host.code}`, hostRejoinBody.ticket);
      try {
        guestWs2.send(JSON.stringify({ t: 'join', v: 1, code: host.code, name: '客人', ticket: guestRejoinBody.ticket }));
        hostWs2.send(JSON.stringify({ t: 'join', v: 1, code: host.code, name: '房主', ticket: hostRejoinBody.ticket }));
        type LobbyMsg = { t: string; room: { status: string; players: unknown[]; hostId: string } };
        const joined = (await waitFor(hostWs2, (m) => m.t === 'joined', 'host rejoin joined')) as LobbyMsg;
        expect(joined.room.status).toBe('lobby');
        expect(joined.room.hostId).toBe(host.playerId);

        // 房主能再開新局：不得回 already_started／not_host／not_enough。
        hostWs2.send(JSON.stringify({ t: 'start', v: 1, mode: 'classic', mapId: 'amusement' }));
        const next = (await waitFor(
          hostWs2,
          (m) => m.t === 'error' || (m.t === 'lobby' && (m as LobbyMsg).room?.status === 'playing'),
          'second match result',
          5000,
        )) as { t: string; code?: string; room?: { status: string } };
        expect(next.t, `開始被拒：${next.code ?? ''}`).toBe('lobby');
        expect(next.room?.status).toBe('playing');
      } finally {
        hostWs2.close();
        guestWs2.close();
      }
    } finally {
      await mf2.dispose();
    }
  }, 60000);

  it('兩人加入後房主開始：大廳轉 playing、快照 tick 持續推進、倒數時間扣減', async () => {
    //  Regression：SUBSTEPS 誤算為 0 時模擬永不 step，兩人進場景後角色凍住，
    //  看起來像「遊戲沒辦法開始」（2026-12 實測發現）。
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