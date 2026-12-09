# 系統架構（ARCHITECTURE）

## 總覽

```
┌─────────────────────────── 瀏覽器（前端）───────────────────────────┐
│  Phaser 3 場景層（Boot/Menu/Tutorial/Character/Online/Game）        │
│       │                                                            │
│  src/game/         UI、觸控、程序化素材、音效（WebAudio 合成）      │
│  src/core/         純 TS 遊戲邏輯（無 DOM 依賴）                    │
│    simulation.ts   固定步長權威模擬（移动/碰撞/星星/道具/勝負）      │
│    ai.ts           FSM AI（巡邏→發現→追逐→搜索→return）             │
│    pathfinding.ts  8 向 A*                                          │
│    collision.ts    tile 碰撞                                        │
│    maps.ts         3 張地圖定義 + 連通性驗證                        │
│    protocol.ts     線上協定（訊息型別、sanitize、大小/速率限制）     │
│    rng.ts          mulberry32 可注入種子亂數                        │
│    achievements.ts 成就檢查（AchievementHost 最小介面）             │
│  src/save/         LocalStorage 版本化存檔                          │
│  src/online/       Firebase（選用）+ WebSocket client               │
└─────────────────────────────────────────────────────────────────────┘
            │ 本機：Simulation 直接在浏览器跑
            │ 線上：只送輸入（30Hz），伺服器 authoritative
            ▼
┌─────────────── Cloudflare Workers（選用，Free Plan）────────────────┐
│  index.ts        HTTP API：/health /room/create /room/join、WS 升級  │
│                  Origin allowlist、每 IP 建立限流（5 次/10 分）      │
│  room.ts (RoomDO) 每房間一個 SQLite DO： lobby、權威模擬 10Hz 快照、 │
│                  依玩家視野過濾快照、30s 重連寬限、60s 閒置清理      │
│  CoordinatorDO    全域房間上限（成本保護，預設 3 間）                │
│  auth.ts          Firebase ID token 驗證（RS256、issuer/aud 檢查）   │
│  firestore.ts     最小權限寫入權威戰績（Worker secrets）             │
└──────────────────────────────────────────────────────────────────────┘
            ▼
┌─────────────── Firebase Spark（選用）───────────────────────────────┐
│  匿名登入 + Firestore：users/ progress/ matches/ rewardGrants/       │
│  全部選用：未設定 VITE_FIREBASE_* 時遊戲完全降級本機模式             │
└──────────────────────────────────────────────────────────────────────┘
```

## 關鍵設計

### 1. 核心邏輯與渲染分離
`src/core/` 是純 TypeScript，不 import Phaser/DOM/localStorage，
因此**同一份模擬程式碼**可在前端（單人）與 Worker（線上權威）執行，
也是 server typecheck 不需 DOM lib 的原因。

### 2. 伺服器權威（線上模式）
- 客戶端只送 `input`（moveX/moveY/dash/useItem，30Hz，clamp 到 [-1,1]）
- 伺服器跑 Simulation 並每 100ms（10Hz）推送快照
- 座標、分數、勝負**絕不接受客戶端自報**
- 快照依每个玩家的視野過濾（`visibleActorsTo`），隱藏角色座標絕不下傳

### 3. 可重現性
所有隨機性經 `rng.ts`（mulberry32，種子注入）；相同 seed + 輸入序列
產生完全相同結果（見 `tests/unit/multiplayer-sync.test.ts`）。

### 4. 降級策略
| 服務 | 未設定時 |
|------|----------|
| Firebase | `cloudEnabled()===false`，存檔走 LocalStorage，雲端按鈕顯示「尚未設定」 |
| Worker WS | 線上多人按鈕顯示「尚未設定」，單人/本機双人不受影響 |

### 5. 安全邊界
- 無自由聊天：僅 `EMOTES` 預定義表情；訊息上限 4KB
- 一次性房間票證（WebSocket upgrade 用），長效 token 不出現在 URL
- 房間代碼 6 字元（A-Z2-9，去掉易混淆字元）；猜測/建立有限流
- AI 不得讀取不可見對手座標（FSM 只用 `canSee` 结果）

## 目錄結構

```
src/core/       共享遊戲邏輯（前端 + 伺服器）
src/game/       Phaser 場景、UI、素材、觸控
src/audio/      WebAudio 合成音效
src/save/       LocalStorage 存檔
src/online/     Firebase + WS client
server/src/     Cloudflare Worker（index/room/auth/firestore）
tests/unit/     Vitest 单元 + 整合（含 miniflare 伺服器整合測試）
tests/e2e/      Playwright E2E（desktop + mobile）
firebase/       Emulator 設定與 Security Rules
docs/           專案文件
```