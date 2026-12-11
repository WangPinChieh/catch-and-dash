# 測試報告（TEST_REPORT）

> 最後更新：2026-12-10（本報告只記錄**實際執行通過**的結果，不捏造）。

## 執行環境

- Node v26.13.1、npm 11.20.0、macOS（本機開發環境）
- 前端：Chromium（Playwright headless shell 159）desktop 1280×720 + mobile 390×844（觸控模擬）

## 測試總覽

| 類別 | 工具 | 數量 | 結果 |
|------|------|------|------|
| 單元（core/save/protocol/AI/存檔/同步/降級） | Vitest | 74 | ✅ 全通過 |
| 伺服器整合（miniflare） | Vitest + Miniflare 3 | 15 | ✅ 全通過 |
| 建置驗證（production-build） | Vitest | 4 | ✅ 全通過 |
| **合計** | | **93 tests / 12 files** | ✅ |
| E2E（desktop + mobile） | Playwright | 31（desktop 16 + mobile 15；感染 HUD 項僅桌面執行、行動版略過） | ✅ 31 通過（CI run 48512754793，2026-12-10） |

## 單元測試覆蓋明細

| 檔案 | 測試數 | 覆蓋 |
|------|--------|------|
| rng.test.ts | 6 | mulberry32 確定性、分佈、種子隔絕 |
| maps.test.ts | 6 | 三張地圖連通性、出生點/星星/逃生點合法、tile 存取 |
| collision.test.ts | 5 | tile 碰撞、牆阻擋、邊界 |
| pathfinding.test.ts | 4 | A* 可達、不可達回傳、避牆、最短路徑合理性 |
| simulation.test.ts | 23 | 移動、衝刺冷卻、星星收集、道具、勝負、逃脫、生存模式無逃生、時間結束；合作救援（進監牢/隊友碰觸救援/無敵/逃脫勝利）、感染模式（被抓轉警察、輸入接管、時間到勝負）、經典模式全捕獲 |
| ai.test.ts | 5 | FSM 轉換、反應時間難度差異、草叢躲藏、不可見不追蹤 |
| protocol.test.ts | 8 | 房間代碼格式、訊息 sanitize、大小限制、輸入 clamp、版本檢查 |
| save.test.ts | 9 | 存檔讀寫、版本遷移、損毀重設、成就觸發 |
| multiplayer-sync.test.ts | 4 | 確定性同步、seed 可重現、視野過濾、惡意輸入 |
| cloud-failure.test.ts | 3 | 無環境變數時安全降級 |
| server-integration.test.ts | 15 | Worker HTTP API、房間建立/加入、限流、Origin、暱稱過濾、404/400、雙 WS 全流程（開局快照推進、對戰結束後回大廳可再開新局） |
| production-build.test.ts | 4 | 產物存在、相對路徑、無秘密殘留、zh-Hant |

## 伺服器整合測試（miniflare，不需雲端帳號）

驗證項目：
- `/health` 回 ok；OPTIONS preflight 正常
- 建立房間回傳 6 位代碼 + 一次性票證 + wsPath
- 加入房間（代碼大小寫-insensitive）、不存在代碼 404、注入字元代碼 400
- 惡意/過長暱稱被過濾（去 `<`、截斷 16 字元）
- 每 IP 每 10 分鐘第 6 次建立房間 → 429
- 非升級請求打 WS 端點 → 4xx

## E2E 測試明細（Playwright，desktop + mobile 各跑一次）

1. 載入：canvas 可見、停在主選單（`__catchDash.sceneKey()==='menu'`）
2. 載入無主控台錯誤（過濾未設定 Firebase 的預期警告）
3. 單人模式：開局 → 倒數結束 → 按住 D 鍵角色實際移動（座標變化）
4. ESC 暫停與繼續（倒數中不可暫停為設計行為）
5. 本機對戰模式可開局
6. 教學、角色選擇場景可載入
7. canvas 等比縮放（FIT）：不超出視窗、佔滿較短邊、維持 960:640
8. localStorage 存檔可解析
9. 逃生點解鎖：收集 5 顆星星後逃生點點亮（`escapeUnlocked`）
10. 右上角暫停按鈕可點擊（驗證 UI 相機定位/熱區正確，不受世界縮放影響）
11. 角色選擇場景：地圖／難度按鈕點擊後選擇生效並寫入存檔（回歸「點了沒反應」，desktop + mobile 各跑一次）
12. 感染模式 HUD 持續顯示本地角色狀態（**僅 desktop 專案執行**）：以除錯 hook
    開離線感染模式局，驗證 HUD 先顯示「🦊 你是小偷」；本地小偷實際走向警察
    出生點被逮捕、感染轉警察後，HUD 轉為「👮 你現在是警察！」，且在 toast
    淡出 2.5 秒後仍持續顯示。行動版因觸控控件 DOM 疊在 canvas 上可能影響
    點擊而不執行此項（故 mobile 為 13 項、總計 27 passed + 1 skipped）。
13. 第二局逃生點仍會重建（場景實例重用回歸）：第一局解鎖逃生點後再進
    第二局，驗證 `escapeView` 重建、`escapeUnlocked` 歸零
14. 觸控浮動搖桿：左側任意位置按下生成搖桿、拖曳跟隨、放開歸位
    （桌面專案以 addInitScript 模擬觸控裝置後兩專案各跑一次；Pixel 5 模擬
    另驗證直屏提示顯示、搖桿區 55% 寬、按鈕 92px）
15. 觸控控件對齊遊戲畫面：overlay 與 canvas 同框（**2026-12-10 新增，CI 驗證通過**）：
    兩專案各跑一次，驗證 `#touch-controls` 的 bounding rect 與 canvas 顯示框
    一致（誤差 ≤2px），避免 FIT 留白時搖桿／按鈕落在留白區；另驗證搖桿／按鈕
    尺寸隨 canvas 等比縮放（不超過設計尺寸 128/92px，手機直向 canvas 窄時
    小於設計尺寸）；另驗證動作按鈕貼著 canvas 右下角（右／下間隙 ≤12px，
    CI 驗證通過，run 48512754793）。與第 16 項合計，CI 驗證 31 passed +
    1 skipped（run 48510076102，貼角項後續由 run 48512754793 驗證）。
16. canvas 置中：FIT 留白上下左右對稱（**2026-12-10 新增，CI 驗證通過**）：
    兩專案各跑一次，驗證 canvas bounding rect 在視窗內左右留白對稱、上下
    留白對稱（誤差 ≤2px）。回歸第 17 項 bug（雙重居中使 canvas 向右下偏移）。

## 測試過程中發現並修復的真實 bug

1. **地圖 bug**：amusement 逃生點 `(12,8)` 落在中央牆內 → 改 `(12,6)`；maze 逃生點 `(22,8)` → `(22,9)`；移除牆上出生點。`checkConnectivity` 三張地圖全 ok。
2. **AI 難度 bug**：`reactionTimer` 初始化為 0 導致 easy/hard 無差異 → 初始化為難度值；AI 在反應期間只記錄最後可見位置、不追逐。
3. **Worker DO API bug**：`COORDINATOR.getByName()` 在 workerd 不可用 → 改 `get(idFromName('global'))`。
4. **暱稱過濾 bug**：過長暱稱被整組拒絕（對小朋友不友善）→ 改為過濾控制字符/`<`/`>` 後截斷 16 字元。
5. **逃生點不可見 bug**：GameScene 直接用 tile 座標當像素座標放置逃生點（畫在左上角極小位置）→ 改 `(tile+0.5)×TILE`，並新增解鎖前 🔒 灰暗 / 解鎖後發光脈衝視覺。
6. **HUD 跑版 bug**：縮放相機下以 `scale.width / zoom` 定位 UI 與 Phaser 實際矩陣變換不符（且 `scrollFactor(0)` 物件會被錯誤剔除、點擊熱區偏移）→ 新增 UI 專用相機（zoom=1），主相機 `ignore()` 世界物件。
7. **生存模式誤判 bug**：生存模式也能觸發逃生過關 → 逃生判定排除 survival。
8. **線上模式無逃生點 bug**：客戶端無從得知逃生點位置/鎖定狀態 → 快照訊息新增 `escape` 欄位（公開資訊）。
9. **感染模式輸入/AI 衝突 bug**（2026-12-10）：人類小偷被感染轉警察後，人類輸入與 AI 移動同時作用導致移動異常 → `step()` 改為有 AI 即跳過人類輸入，感染時清除殘留輸入/狀態；新增單元測試驗證。
10. **感染 toast 文字錯誤 bug**（2026-12-10）：被感染（轉警察）時顯示「你加入小偷的一方了」→ 修正為加入警察一方；非本地玩家顯示「有人被感染了」。
11. **E2E 首次按鍵被吞**（2026-12-10）：headless 首次按鍵偶爾被吞只靠重試收斂 → 移動測試改為等場景可操作、先點 canvas 取焦點、無移動重按；retries=0 連續 3 次通過。
12. **被感染玩家缺少持續提示**（2026-12-10）：感染 toast 淡出後，被感染轉警察的玩家在 HUD 上看不到自己目前身分 → HUD 新增持續性角色狀態列（感染/合作模式顯示現在隊伍與狀態，結算時清除），並新增 E2E 驗證（見上方明細第 12 項）。
13. **E2E 間歇性偽失敗**（2026-12-10）：`loadGame()` 只等 `__catchDash` hook 就緒，
    但 `goTo()` 可能早於 `BootScene.create()`（含紋理生成）執行，隨后被其中的
    `scene.start('menu')` 覆蓋目標場景；高負載時浮現、任何測試都可能中 →
    `loadGame()` 加等 `sceneKey() === 'menu'`；另將場景切換等待 10s→30s、
    感染巡遊改 90 秒時間預算循環（該項 test 上限 180s）。此後 `--retries=0`
    連續 10 次全量通過（23 passed + 1 skipped）。
14. **第二局起逃生點不出現 bug**（2026-12-10，玩家實測回報）：Phaser 場景
    實例重用（回選單再開局不會重建实例），`create()` 重設了視圖 Map 卻漏了
    逃生點四個欄位 → 第二局起 `escapeSprite` 仍是上一局已失效的舊參照，
    逃生點不重建、`escapeUnlocked` 也不歸零 → 於 `create()` 重設逃生點欄位
    與 `countdownText`；`debugState()` 新增 `escape`／`escapeView`，並補「第二局
    逃生點仍會重建」E2E 回歸測試。
15. **地圖／難度按鈕點了沒反應 bug**（2026-12-10，玩家實測回報）：`CharacterScene` 按鈕點擊後只改記憶體變數就 `scene.restart()`，但 restart 會重跑 `init()` 從存檔還原舊值，且點擊時未寫入存檔 → 選擇永遠被還原、看起來像沒反應（角色按鈕因先 persistSave 而正常）。修正：地圖／難度點擊先寫存檔再 restart；新增 E2E 回歸測試（見上方明細第 11 項）。
16. **手機觸控控件跑版**（2026-12-10，玩家實測回報）：觸控 overlay 以
    `position: fixed; inset: 0` 錨定整個 viewport，但 Phaser FIT 縮放必留白
    （手機橫向左右留白、直向上下留白），搖桿提示與動作按鈕落在留白區、與遊戲
    畫面脫節 → overlay 改為跟隨 canvas 實際顯示框，浮動搖桿改以容器相對座標
    放置；並補 E2E 對齊回歸測試（見上方明細第 15 項，CI 驗證通過，run 48510076102）。
17. **手機 canvas 置中偏移仍跑版**（2026-12-10，玩家實測截圖回報）：Phaser
    autoCenter 以 `marginLeft/marginTop` 置中 canvas，`#game-container` 又以
    flex 置中，兩種機制疊加使 canvas 向右下偏移半個留白（橫向左留白約 224px、
    右僅約 81px；直向上留白約 436px、下僅約 212px）→ 移除 flex 置中、只留
    Phaser autoCenter；另觸控控件固定 128/92px 在手機小畫面蓋住大半地圖 →
    控件尺寸隨 canvas 等比縮放（設最小值，見 DECISIONS D019）；補「canvas
    置中」E2E 回歸測試（見上方明細第 16 項，CI 驗證通過，run 48510076102）。
18. **線上房間建立後顯示「非法訊息」**（2026-12-10，玩家區網實測回報）：
    客戶端 WebSocket `join` 訊息送了空暱稱 `name: ''`，伺服器
    `sanitizeClientMessage` 要求暱稱 1–16 字而拒絕，回傳錯誤訊息覆蓋狀態列
    （房間本身已建立、名單正常顯示）。修正：客戶端記住建立／加入房間時用
    的同一暱稱，WS join 改送該暱稱（未設定時現取隨機暱稱兜底）；補
    `protocol.test.ts` join 暱稱驗證單測（空暱稱拒絕、合法暱稱通過、17 字
    拒絕），Vitest 89 → 90 通過。
19. **線上加入房間列跑版**（2026-12-10，玩家實測截圖回報）：`#online-join`
    以 `left: 50% + translateX(-50%)` 置中，fixed flex 容器寬度被壓到半個
    viewport，加入按鈕被擠成窄長直條、文字一字一行；且 `top: 38%` 是
    viewport 百分比，對不上 letterbox 後的 canvas，輸入框蓋住玩家名單
    （名單置中於 y 290）。修正：加入列改由 `positionJoinRow()` 依 canvas
    顯示框定位（列寬 min(560, canvas 寬 × 0.92)、中心對遊戲 y 250，
    resize／orientationchange 重對），輸入框 `flex: 1`、按鈕
    `white-space: nowrap + flex-shrink: 0`；進房間後隱藏加入列；另修房主
    按鈕重疊（開始遊戲 y height-66 與返回 y height-60 僅差 6px，52px 高按鈕
    完全重疊 → 換地圖上移至 height-196、開始遊戲至 height-130）。
    回歸測試：join 暱稱驗證單測（見第 18 項）；OnlineScene DOM 定位無 E2E
    （需 VITE_WS_URL 與本機 Worker，CI 無此環境），CI 驗證通過
    （run 48519645517，2026-12-10；check + e2e 皆 success，31 passed + 1 skipped），
    待玩家手機實測驗收。
20. **線上「開始遊戲」按了沒反應**（2026-12-10，玩家區網雙機實測回報）：
    伺服器收到開始後已開局（sim 建立、快照開始推送），廣播大廳狀態
    'playing'，但客戶端 `OnlineScene.onLobby` 沒有接這個狀態，兩台手機一直
    停在大廳；房主再按一次開始，伺服器因 `this.sim` 存在而拒絕，卻回傳誤導的
    「只有房主可以開始」（`if (this.sim || !isHost)` 兩種情況共用同一錯誤）。
    修正：大廳收到 'playing' 即 `scene.start('game', { mode, mapId, online: true })`，
    沿用 `GameScene` 既有的線上模式（`setupOnline`、30Hz 輸入、快照渲染）；
    伺服器開始錯誤分流為 `already_started`（對戰已開始）與 `not_host`。
    驗證：本地 wrangler dev 雙客戶端實測——第一次開始成功（快照推送）、第二
    次開始分流前回 `not_host`「只有房主可以開始」（重現），分流後回
    `already_started`「對戰已開始」（驗證通過，實測腳本為拋棄式、未入庫）。
    客戶端轉場無 E2E（需 VITE_WS_URL 與本機 Worker，CI 無此環境）；CI 驗證
    通過（run 48534703380，2026-12-10；check + e2e 皆 success，90 單元測試、
    E2E 31 passed + 1 skipped），待玩家手機實測驗收。同批修復（見 DECISIONS D024）：換地圖按鈕誤呼叫 `start()`
    （按一下就直接開局 → 改本地切換選擇）、線上倒數 3.2 秒不送輸入（→ 線上
    倒數為 0）、線上結算「再玩一次」會重進已結束的對戰（→ 線上結算只留回主
    選單）、回主選單未離開房間（→ 線上離場送 `leave`）、換連線時舊 WS 殘留
    （→ `connect()` 先關舊 WS，`onclose` 只處理目前這條連線）、經典模式 HUD
    顯示伺服器分配的隊伍。
21. **線上換地圖按鈕一點就開局**（2026-12-10，修第 20 項時程式碼審查發現）：
    房主 `換地圖` 按鈕的 onClick 在切換 `selectedMap` 後直接呼叫
    `client.start()`，按一下就開始對戰（且地圖切到下一個）；待第 20 項的轉場
    修復後，此行為會立刻被玩家撞見。修正：只切換本地選擇並更新按鈕文字，按
    開始遊戲時才把所選地圖送出；名單的地圖欄位是伺服器端狀態，要全員同步需
    另加 'map' 訊息（待辦）。
22. **兩台加入後房主看不到開始遊戲按鈕**（2026-12-10，玩家區網雙機實測回報）：
    Phaser 場景實例會被重用：回選單再進線上場景時顯示清單已被銷毀，但
    `hostSwitch` 欄位仍留著失效參照，`showHostControls()` 的
    `if (this.hostSwitch) return` 直接返回，換地圖與開始遊戲兩個房主按鈕都
    不重建。另一個同路徑問題：`leave()` 會 dispose 客戶端，而 `connect()`
    遇已 dispose 直接返回，重進後建房／加入房間的 HTTP 雖成功、卻永遠連不上
    WebSocket。修正：`create()` 重進一律歸零（hostSwitch／rosterText／
    statusText／房間代碼），已 dispose 的客戶端換新（`OnlineClient` 增加
    公開 `isDisposed`）；`shutdown()` 亦清除上述顯示欄位。
    驗證：lint、typecheck、Vitest 90/90、build、server tsc 皆通過；線上場景
    重進無 E2E（需 VITE_WS_URL 與本機 Worker，CI 無此環境）；CI 驗證通過
    （run 48542597024，2026-12-10；check + e2e 皆 success，90 單元測試、
    E2E 31 passed + 1 skipped），待玩家手機實測驗收。
23. **對戰中斷線後回不來，遊戲不開始／不能動**（2026-12-10，玩家區網雙機
    實測回報）：手機切換 App、鎖屏會斷開 WebSocket，但重連流程兩處都壞掉——
    (1) 客戶端 `scheduleReconnect` 的 `/room/join` 重連請求沒帶 `name`，
    伺服器 join 驗證要求暱稱 1–16 字，每次重連都被 400 bad_name 拒絕；
    (2) 伺服器 `handleJoin` 對戰進行中一律回 409 `playing`，連已在房間內的
    玩家重連也被拒。後果：斷線後按開始遊戲無反應（WS 已死、訊息靜默丟棄），
    或進遊戲後畫面凍住且無任何提示。修正：客戶端重連帶上已存暱稱
    （`this.name || randomNickname()`）；伺服器以 playerId 已在房間內為準，
    判定為重連時跳過「對戰進行中／房間已滿」限制（房間代碼錯誤／過期仍拒絕）；
    GameScene `setupOnline` 增加 `onStatus`，斷線重連中／已斷線時顯示 toast
    提示。驗證：新增 miniflare 整合測試（滿房 8 人時既有玩家重連 200、新玩家
    409），Vitest 90 → 91；本地 wrangler dev 雙客戶端實測：開局後關閉房主 WS，
    舊版重連請求 400 bad_name、新版請求 200 且同一 playerId、新 WS 連線收到
    joined 與快照（17 個、無錯誤）；lint、typecheck、build、server tsc 皆通過。
    CI 驗證通過（run 48544619476，2026-12-10；check + e2e 皆 success，91 單元測試、
    E2E 31 passed + 1 skipped），待玩家手機實測驗收。


## 未執行（需人工/正式環境，見 MANUAL_SETUP.md）

- Firebase Emulator 測試（本機無 Java；安裝 JDK 後可執行）
- 正式 Worker 部署後的 WebSocket 端到端、延遲、斷線重連實測
- 2/4/8 人 30 分鐘額度實測（T502）
- 兒童可用性測試（T205，需真實小朋友與家長）
- 低效能實體裝置測試（T501 實體部分）

## 重現指令

```bash
npm install
npm run lint && npm run typecheck     # 靜態檢查
npm run test                          # 90 unit/整合測試
npm run build                         #  production build
npx playwright install chromium       # 首次
npm run test:e2e                      # 31 E2E（CI 驗證通過；+1 desktop-only 項在 mobile 略過）
```