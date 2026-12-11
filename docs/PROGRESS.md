# 開發進度（PROGRESS）

## 里程碑

| 階段 | 內容 | 狀態 |
|------|------|------|
| Phase 0 | 環境勘查、repo 初始化、組態檔 | ✅ |
| Phase 1 | 核心邏輯 + 單人/本機雙人 + 存檔 + 素材 + 音效 + 測試 | ✅ |
| Phase 2 | 生存模式、迷宮/公園地圖、成就獎勵、可用性設計 | ✅（T205 兒童實測除外） |
| Phase 3 | Worker/DO 私人房間、協定、安全、成本保護、整合測試 | ✅（正式部署待人工） |
| Phase 4 | Firebase 前端整合、降級策略、Rules 準備 | ✅（Emulator 實測待人工，無 Java） |
| Phase 5 | 文件、CI、E2E、建置驗證、commit | ✅ |

## 測試/品質現況（實際執行結果）

- `npx tsc --noEmit`（前端 + server）✅
- `npx eslint .` ✅ 0 errors
- `npx vitest run` ✅ 93 tests / 12 files（本機執行；伺服器 SUBSTEPS 修正與「對戰結束後回大廳」修正各自新增 miniflare 雙 WS 回歸測試後重跑無破壞）
- `npx playwright test` ✅ 27 tests（desktop 14 + mobile 13；感染 HUD 項僅桌面執行，
  mobile 略過 1 項）。修復 goTo/BootScene 競態後曾 retries=0 連續 10 次通過；
  再新增第二局逃生點與觸控浮動搖桿回歸項後，retries=0 連續 2 次全量通過
  27 passed + 1 skipped（2026-12-10）
- 觸控對齊修復後新增「overlay 與 canvas 同框」E2E 回歸項（兩專案各一，共 +2），
  CI 驗證通過（run 48508277005，2026-12-10；VM 沙盒瀏覽器無法連本地預覽伺服器，
  E2E 未能在 VM 執行）
- 玩家實測截圖回報 canvas 置中偏移仍跑版：Phaser autoCenter 與 flex 置中疊加
  使 canvas 向右下偏移半個留白，另觸控控件固定尺寸在手機小畫面蓋住地圖 →
  移除 flex 置中、控件尺寸隨 canvas 等比縮放，並新增「canvas 置中」E2E 回歸項
  （兩專案各一，共 +2），CI 驗證通過（run 48510076102，2026-12-10），總計
  31 passed + 1 skipped
- 動作按鈕貼角調整：拿掉 safe-area 偏移、改貼 canvas 右下角 8px，對齊測試
  加驗按鈕貼角，CI 驗證通過（run 48512754793，2026-12-10），31 passed + 1 skipped
- 玩家區網實測回報線上房間「非法訊息」與加入列跑版：WS join 送空暱稱被伺服器
  拒絕 → 客戶端改送建立／加入房間時的暱稱（補 join 暱稱驗證單測）；加入列改由
  positionJoinRow() 依 canvas 顯示框定位、進房後隱藏；另修房主按鈕重疊
  （開始遊戲與返回僅差 6px → 換地圖 height-196、開始遊戲 height-130），
  CI 驗證通過（run 48519645517，2026-12-10；check + e2e 皆 success，
  31 passed + 1 skipped），待玩家手機實測驗收（2026-12-10）
- 玩家區網雙機實測回報線上「開始遊戲」按了沒反應：伺服器已開局但客戶端大廳
  沒有接 'playing' 轉場，手機停在大廳；再按一次拿到誤導的「只有房主可以開始」
  → 大廳收到 'playing' 即進遊戲場景（線上模式）；伺服器開始錯誤分流為
  already_started／not_host（本地 wrangler 雙客戶端實測驗證）；同批修換地圖
  按鈕誤觸開局、線上倒數歸零、線上結算無再玩一次、離場送 leave、換連線關舊
  WS，CI 驗證通過（run 48534703380，2026-12-10；check + e2e 皆 success，
  90 單元測試、E2E 31 passed + 1 skipped），待玩家手機實測驗收（2026-12-10）
- 玩家區網雙機實測回報兩台加入後房主看不到開始遊戲按鈕：場景實例重用，
  `hostSwitch` 欄位留著已銷毀按鈕的參照，`showHostControls()` 直接返回不重建；
  另 `leave()` 會 dispose 客戶端，重進後連不上線 → `create()` 重進一律歸零
  （hostSwitch／rosterText／statusText／房間代碼），已 dispose 的客戶端換新，
  CI 驗證通過（run 48542597024，2026-12-10；check + e2e 皆 success，
  90 單元測試、E2E 31 passed + 1 skipped），待玩家手機實測驗收（2026-12-10）
- 玩家區網雙機實測回報遊戲不開始、不能動：手機切換 App、鎖屏斷開 WebSocket
  後重連兩處都壞掉——客戶端重連請求沒帶暱稱（400 bad_name）、伺服器對戰
  進行中一律拒絕重連（409 playing）→ 客戶端重連帶上已存暱稱、伺服器以
  playerId 已在房間內判定為重連並放行、GameScene 斷線時顯示 toast 提示；
  本地 wrangler 雙客戶端實測驗證（舊版請求 400、新版 200 且同一 playerId、
  新 WS 收到 joined 與快照），CI 驗證通過（run 48544619476，2026-12-10；check + e2e 皆 success，
  91 單元測試、E2E 31 passed + 1 skipped），待玩家手機實測驗收（2026-12-10）
- `npm run build` ✅（gzip ~360KB；拆分評估見下方評估記錄）

## 成本估算（設計值，非實測帳單）

| 項目 | 估算 | 免費額度 |
|------|------|----------|
| Worker 請求（10 人房間 3 分鐘） | ~1800 請求/局 | 100k/日 |
| DO 請求（10Hz 快照 × 8 人 × 180s） | ~14k/局上限 | 10k/日（SQLite DO）→ 已用「每局 180s + 3 房間上限」壓縮 |
| Firestore 寫入（結算 + 存檔） | <50/局 | 50k/日 |
| 前端流量 | Pages 靜態 | 無限（頻寬未計費） |

> 注意：8 人滿員 3 分鐘單局可能逼近 DO 免費額度；正式上線前需以
> MANUAL_SETUP 的驗證清單實測（T502）。超限行為為「拒絕」，不會計費。

## 待辦（不可由 AI 完成）

見 `MANUAL_SETUP.md`：Cloudflare/Firebase/GitHub 帳號操作、正式部署驗證、
兒童可用性測試、額度實測。

## 已知問題

1. Firebase Emulator 需 Java（本機無，文件化）
2. 線上模式插值參數（10Hz）尚未經真人多裝置實測微調

## 已解決（原已知問題）

- ~~頭瀏覽器 E2E 首次按鍵偶爾被吞~~（2026-12-10 修復）：移動測試改為
  等待 `sceneKey()==='game'` 與倒數結束、先點擊 canvas 取得焦點、
  無移動則放開重按（最多 3 次）；`--retries=0` 連續 3 次全通過。
- ~~地圖／難度按鈕點了沒反應~~（2026-12-10 修復，玩家實測回報）：
  `CharacterScene` 點擊後未寫存檔就 restart，`init()` 從存檔還原舊值導致
  選擇被蓋回 → 改為先 persistSave 再 restart，並補 E2E 回歸測試。
- ~~手機操作不適~~（2026-12-10 調整，玩家主要於手機遊玩）：固定角落搖桿
  改為浮動搖桿（左側 55% 任意位置按下即在該點生成）、按鈕加大至 92px、
  支援 safe-area（瀏海/底部指示條）、直向持機顯示轉橫屏提示。
- ~~第二局起逃生點不出現~~（2026-12-10 修復，玩家實測回報）：Phaser 場景
  實例重用（回選單再開局不重建實例），`GameScene.create()` 漏重設逃生點欄位，
  `escapeSprite` 留著上一局失效參照 → 逃生點不重建、解鎖狀態不歸零；
  已於 create() 重設逃生點四欄位與 countdownText，並補第二局重建 E2E 回歸測試。
- ~~E2E 間歇性偽失敗~~（2026-12-10 修復）：`goTo()` 與 `BootScene.create()` 競態
  （過載時目標場景被 `scene.start('menu')` 覆蓋）→ `loadGame()` 加等
  `sceneKey()==='menu'`、放寬場景切換等待，`--retries=0` 連續 10 次全量通過。
- ~~被感染玩家缺少持續提示~~（2026-12-10 修復，PI_FOLLOWUP_NITS 第 3 項）：
  感染 toast 淡出後玩家看不到自己已轉警察 → HUD 左側新增持續性角色狀態
  列（感染模式顯示現在隊伍、合作模式顯示監牢/逃脫狀態，結算時清除），
  並以新增 E2E 項實際驗證「被逮捕→感染→HUD 轉警察且持續顯示」。

## 評估記錄：Phaser bundle dynamic import 拆分（2026-12-10）

實測實驗（拋棄式修改 main.ts 量測後還原，未提交）：

| 方案 | 首屏 chunk | 可玩前總下載量 |
|------|-----------|----------------|
| 現行（單一 chunk） | 1,548KB raw / 361KB gzip | 361KB gzip |
| dynamic import 拆分 | 3.97KB raw（1.8KB gzip）載入畫面 | phaser 獨立 chunk 1,447.5KB / 330KB gzip + 場景 chunks ~50KB，總量不變 |

**結論：不拆分**（詳見 DECISIONS D016）。6 個場景（含選單）全部由 Phaser
渲染，任何 UI 出現前都得完整載入 Phaser；拆分只把同樣的位元組移到第二個
請求，總下載量與「可玩時間」不會下降（還多一個 waterfall），且會引入
E2E 時序與 boot 編排回歸風險。Firebase SDK 已由 dynamic import 拆分
（啟用雲端功能時才載入，esm chunks ~160KB gzip）。