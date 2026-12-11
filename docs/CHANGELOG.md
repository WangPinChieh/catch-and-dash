# 變更日誌（CHANGELOG）

格式參考 [Keep a Changelog](https://keepachangelog.com/zh-Hant/)；版本號採 [SemVer](https://semver.org/lang/zh-Hant/)。

## [Unpublished] - 0.1.0（Phase 1–3 開發完成）

### Added
- 項目骨架：Vite + TypeScript strict + Phaser 3 + ESLint + Vitest + Playwright
- 核心邏輯（純 TS，前端/伺服器共用）：固定步長模擬、8 向 A*、tile 碰撞、
  mulberry32 種子亂數、三張地圖（遊樂園/迷宮/公園，含連通性驗證）、
  FSM AI（巡邏/發現/追逐/搜索/逃脫，三難度）、協定定義與 sanitize
- 單人小偷/警察模式、生存模式、本機雙人對戰
- 6 個 Phaser 場景：Boot/Menu/Tutorial/Character/Online/Game
- HUD、倒數、暫停、結算、一鍵再玩；觸控支援（行動裝置）
- 程序化生成素材（Phaser Graphics）與 WebAudio 合成音效（無外部素材）
- LocalStorage 版本化存檔（音量/難度/造型/統計/成就）；損毀安全重設
- 成就系統：非能力型獎勵（帽子/標題）
- Cloudflare Worker：私人房間（SQLite-backed Durable Objects）、
  伺服器權威模擬、視野過濾快照、一次性票證、Origin allowlist、
  建立限流、全域房間上限（CoordinatorDO）、閒置清理、30s 重連寬限
- Firebase 前端（選用）：匿名登入、隨機中文暱稱、雲端存檔/戰績（全部可降級）
- 測試：91 unit/整合測試（含 miniflare 伺服器整合）+ 31 Playwright E2E（CI 驗證通過，2026-12-10）
- 文件：README、ARCHITECTURE、GAME_DESIGN、DEPLOYMENT、MANUAL_SETUP、
  TEST_REPORT、DECISIONS、PROGRESS、AGENTS、CHANGELOG
- CI：GitHub Actions（lint/typecheck/test/build）+ GitHub Pages 部署 workflow
- 手機操作最佳化：浮動虛擬搖桿（左側 55% 任意位置按下即在該點生成，
  左下角常駐半透明搖桿僅為提示）、動作按鈕加大至 92px、safe-area
  安全區支援（瀏海屏/底部指示條）、直向持機顯示「建議轉橫屏」提示

### Fixed（開發過程發現）
- 加入房間後房主看不到「開始遊戲」按鈕：對戰結束回大廳用 `setTimeout`，
  DO 休眠（玩家鎖屏/切 App 全線斷線）時計時器遺失，status 卡死 `'ended'`
  → 改持久化 `ended_at` + DO alarm 回大廳 + `lobbyInfo()` 超過窗口自動
  推導 `'lobby'`；`start` 只擋進行中的對戰，結果窗口內可立即再開新局
  （見 DECISIONS D028，2026-12 玩家實測回報）
- 線上多人開局後遊戲凍住（「兩台加入後遊戲沒辦法開始」）：RoomDO 的
  `SUBSTEPS` 誤算為 `Math.round(1/60 × 10) = 0`，主循环永不 step，
  模擬完全凍結（快照 tick 恆為 0、倒數不減）→ 改為
  `Math.max(1, Math.round(60 / SNAPSHOT_HZ))`（10Hz → 每次 6 步），
  補 miniflare 雙 WS 全流程回歸測試（tick 推進/時間扣減）（見 DECISIONS D027）
- 感染模式輸入/AI 衝突：人類小偷被感染轉警察後輸入與 AI 同時作用 →
  有 AI 即跳過人類輸入，感染時清除殘留輸入/狀態（2026-12-10）
- 感染 toast 文字錯誤：被感染（轉警察）誤示「加入小偷的一方」→ 修正（2026-12-10）
- E2E headless 首次按鍵偶爾被吞：移動測試先取焦點、無移動重按，
  retries=0 連續 3 次通過（2026-12-10）
- 全 repo 殘留簡體字（註解/測試名稱/UI 文字/文件）→ 繁體中文（2026-12-10）
- 地圖／難度按鈕點了沒反應：CharacterScene 點擊後未寫存檔就 restart，
  init() 從存檔還原舊值蓋回選擇 → 先 persistSave 再 restart，補 E2E 回歸測試
  （2026-12-10，玩家實測回報）
- 第二局起逃生點不出現：Phaser 場景實例重用，GameScene.create() 漏重設
  逃生點欄位，escapeSprite 留著上一局失效參照導致不重建、解鎖狀態不歸零
  → create() 重設逃生點四欄位與 countdownText，debugState() 新增
  escape/escapeView，補「第二局逃生點仍會重建」E2E 回歸測試
  （2026-12-10，玩家實測回報）
- E2E 間歇性偽失敗：goTo() 與 BootScene.create() 競態（過載時目標場景被
  scene.start('menu') 覆蓋）→ loadGame() 加等 sceneKey()==='menu'、放寬場景
  切換等待，retries=0 連續 10 次全量通過（2026-12-10）
- 手機觸控控件跑版：觸控 overlay 以 `position: fixed; inset: 0` 錨定整個 viewport，
  但 Phaser FIT 縮放必留白（手機橫向左右留白、直向上下留白），搖桿提示與動作按鈕
  落在留白區、與遊戲畫面脫節 → overlay 改為跟隨 canvas 實際顯示框（resize／
  轉向／canvas 尺寸變化時重對），浮動搖桿改以容器相對座標放置；補「觸控控件對齊
  遊戲畫面」E2E 回歸測試（2026-12-10，玩家實測回報）
- 手機 canvas 置中偏移仍跑版：Phaser autoCenter 以 `marginLeft/marginTop` 置中
  canvas，`#game-container` 又以 flex 置中，兩種機制疊加使 canvas 向右下偏移
  半個留白（實測截圖：橫向左留白約 224px、右僅約 81px；直向上留白約 436px、
  下僅約 212px）→ 移除 flex 置中、只留 Phaser autoCenter；另觸控控件固定
  128/92px 在手機小畫面（直向 canvas 僅約 287px 高）蓋住大半地圖 → 控件尺寸
  隨 canvas 等比縮放（`--tc-scale = min(1, canvas 寬 / 960)`，保底搖桿 72px、
  按鈕 56px）；補「canvas 置中」E2E 回歸測試（2026-12-10，玩家實測回報）
- 動作按鈕仍擋住地圖：`#tc-buttons` 的 `right/bottom` 各加了 24px＋
  `env(safe-area-inset-*)`，橫向 safe-area-inset-right 又多推 44px，按鈕離
  canvas 右下角約 68px，蓋住地圖中央 → 拿掉 safe-area 偏移、改貼角 8px
  （canvas 本身已在 safe-area 內，橫向留白遠大於 safe-area）；對齊測試加驗
  按鈕貼角（2026-12-10，玩家實測回報）
- 線上房間建立後顯示「⚠️ 非法訊息」：客戶端 WebSocket `join` 訊息送了空暱稱
  `name: ''`，伺服器 `sanitizeClientMessage` 要求暱稱 1–16 字而拒絕 →
  客戶端記住建立／加入房間時用的同一暱稱，WS join 改送該暱稱（未設定時現取
  隨機暱稱兜底）；補 join 暱稱驗證單測（2026-12-10，玩家區網實測回報）
- 線上加入房間列跑版：`#online-join` 以 `left: 50% + translateX(-50%)`
  置中，fixed flex 容器寬度被壓到半個 viewport，加入按鈕被擠成窄長直條、
  文字一字一行；且 `top: 38%` 是 viewport 百分比，對不上 letterbox 後的
  canvas，輸入框蓋住玩家名單 → 加入列改由 `positionJoinRow()` 依 canvas
  顯示框定位（列寬 min(560, canvas 寬 × 0.92)、中心對遊戲 y 250），輸入框
  `flex: 1`、按鈕 `white-space: nowrap + flex-shrink: 0`；進房間後隱藏加入列；
  另修房主按鈕重疊（開始遊戲 y height-66 與返回 y height-60 僅差 6px，
  52px 高按鈕完全重疊 → 換地圖上移至 height-196、開始遊戲至 height-130）
  （2026-12-10，玩家實測回報）
- 線上「開始遊戲」按了沒反應：伺服器收到開始後已開局、廣播大廳狀態
  'playing'，但客戶端 OnlineScene.onLobby 沒有接這個狀態，兩台手機一直
  停在大廳；房主再按一次開始，伺服器因對戰已開始（`this.sim` 存在）而拒絕，
  卻回傳誤導的「只有房主可以開始」→ 大廳收到 'playing' 即進遊戲場景
  （線上模式，沿用 GameScene 既有的 setupOnline）；伺服器開始錯誤分流為
  'already_started'（對戰已開始）與 'not_host'（只有房主可以開始）；
  另修同屏線上流程問題：換地圖按鈕誤呼叫 start()（按一下就直接開局 →
  改為本地切換選擇、按開始才送出）、線上模式倒數 3.2 秒期間不送輸入（伺服器
  已開局，玩家原地罰站 → 線上倒數為 0）、結算「再玩一次」在線上會重進已結束
  的對戰（→ 線上結算只留回主選單）、回主選單未離開房間（→ 線上離場送 leave）、
  換連線時舊 WS 殘留（→ connect() 先關舊 WS，onclose 只處理目前這條連線）；
  經典模式 HUD 顯示伺服器分配的隊伍（👮 你是警察／🦊 你是小偷）
  （2026-12-10，玩家區網雙機實測回報；伺服器錯誤分流已由本地 wrangler
  實測驗證，客戶端轉場待玩家手機實測驗收）
- 兩台加入後房主看不到開始遊戲按鈕：Phaser 場景實例會被重用，回選單再進
  線上場景時顯示清單已被銷毀，但 `hostSwitch` 欄位仍留著失效參照，
  `showHostControls()` 的 `if (this.hostSwitch) return` 直接返回、兩個房主
  按鈕都不重建；另 `leave()` 會 dispose 客戶端，重進後 `connect()` 直接
  返回、連不上線 → `create()` 重進一律歸零（hostSwitch／rosterText／
  statusText／房間代碼），已 dispose 的客戶端換新；`shutdown()` 亦清除上述
  欄位（2026-12-10，玩家區網雙機實測回報）
- 對戰中斷線後回不來，遊戲不開始／不能動：客戶端重連請求補上已存暱稱
  （之前沒帶 `name`，每次重連都被 400 bad_name 拒絕）；伺服器以 playerId
  已在房間內判定為重連，跳過「對戰進行中／房間已滿」限制（房間代碼錯誤／
  過期仍拒絕）；GameScene 對戰中斷線時顯示 toast 提示（2026-12-10，玩家
  區網雙機實測回報；重連已由本地 wrangler 雙客戶端實測驗證，手機實測待驗收）
- 被感染玩家缺少持續提示：感染 toast 淡出後看不到自己已轉警察 →
  HUD 新增持續性角色狀態列（感染/合作模式，結算時清除），並補 E2E
  驗證被捕→感染→HUD 轉警察且持續顯示（2026-12-10）
- amusement/maze 地圖逃生點與出生點落在牆內（連通性測試發現）
- AI 反應時間未依難度初始化，easy/hard 無差異
- Worker `COORDINATOR.getByName()` 不相容 → 改 `get(idFromName())`
- 過長暱稱被整組拒絕 → 改為過濾後截斷（兒童友善）
- **看不到發光的家**：逃生點以 tile 座標當像素座標放置（畫在左上角極小的位置）→
  修正為 `(tile+0.5)×TILE`，並新增解鎖流程視覺：未達星星數為灰暗 🔒，
  達標後發光脈衝 + toast 提示「逃生點開啟了」；生存模式不再顯示/觸發逃生
- **畫面元件跑版**：縮放攝影機下 `scrollFactor(0)` + `scale.width/zoom` 定位
  與 Phaser 實際矩陣變換不符（渲染剔除與點擊熱區都會偏移）→ 新增 UI 專用
  攝影機（zoom=1、不卷動），主攝影機 `ignore()` 世界物件；HUD、倒數、toast、
  暫停/結算覆蓋層與暫停按鈕熱區在任何視窗尺寸下都正確
- 線上模式看不到逃生點：快照訊息新增 `escape`（tile 座標 + open 旗標，屬公開
  資訊、無作弊風險），伺服器依小偷星星數計算 open，客戶端同步點亮
- 生存模式也能觸發逃生過關 → 逃生判定排除 survival 模式
- 殘留簡體字（冷却/赢了/奖励/整张地图/被感染_team 等）→ 繁體中文

### Security
- 無自由聊天（僅預定義表情）；訊息上限 4KB；輸入 clamp
- 金鑰只經環境變數/Worker secrets；建置產物無秘密殘留（有測試把關）
- 不收集兒童敏感資料；匿名登入 + 隨機暱稱