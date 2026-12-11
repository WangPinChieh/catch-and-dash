# 關鍵決策記錄（DECISIONS）

## D001：所有素材程序化生成，不用外部素材
**決策**：角色/地圖/道具用 Phaser Graphics 繪製；音效用 WebAudio 合成。
**理由**：徹底避免授權問題與成本；兒童向風格簡單圖形已足夠；repo 可完全原創。
**後果**：美術表現力有限；未來若換素材不影響邏輯（textures.ts 集中管理）。

## D002：核心邏輯獨立為純 TS 模組（src/core）
**決策**：simulation/ai/pathfinding/maps 不 import Phaser/DOM/localStorage。
**理由**：同一份模擬程式碼在瀏覽器（單人）與 Worker（線上權威）執行；
server typecheck 不需 DOM lib；單元測試不需瀏覽器環境。
**代價**：achievements 需定義 `AchievementHost` 最小介面避免依賴 save.ts。

## D003：伺服器權威 + 只送輸入
**決策**：線上模式客戶端只送 input（30Hz），伺服器跑模擬送快照（10Hz）。
**理由**：防作弊（不接受自報座標/分數/勝負）；10Hz 快照對兒童遊戲足夠流暢。
**後果**：需要插值/預測維持手感（GameScene 已做線性插值）。

## D004：快照依視野過濾，隱藏座標絕不下傳
**決策**：RoomDO 推送快照前經 `visibleActorsTo()` 過濾。
**理由**：即使被拆包也拿不到隱藏對手座標；AI 也禁止讀取不可見目標。

## D005：雲端全部選用，未設定即降級
**決策**：Firebase/Worker 未設定環境變數時，`readConfig()`/`VITE_WS_URL` 回 null，
UI 顯示「尚未設定」，單人與本機雙人完全不受影響。
**理由**：零成本部署門檻；GitHub Pages 靜置即可玩；避免兒童用戶碰到設定錯誤。

## D006：獎勵全部非能力型
**決策**：成就只解鎖帽子與標題，無能力加成、無付費、無抽獎。
**理由**：兒童隱私與公平性；避免類gambling機制。

## D007：無自由聊天，僅預定義表情
**決策**：線上模式只能送 `EMOTES`（6 個表情），訊息上限 4KB。
**理由**：兒童安全（無霸凌/外鏈風險）；伺服器易驗證。

## D008：隨機中文暱稱，不收集真實資料
**決策**：預設暱稱自詞庫組合（小老虎、星星糖…）；不收集真實姓名/生日/Email/照片/位置。
**理由**：GDPR-K/COPPA 精神；家長友善。

## D009：一次性房間票證，token 不進 URL
**決策**：HTTP join/create 回 5 分鐘效票證，WS upgrade 時驗証；Firebase token 不出現在 URL/log。
**理由**：避免長效憑證洩漏在 referer/log。

## D010：成本保護內建於伺服器
**決策**：全域房間上限（CoordinatorDO，預設 3）、每局上限 180s、
閒置 60s 清理、每 IP 每 10 分 5 次建立限流、2–8 人上限。
**理由**：Free Plan 安全邊界；所有服務超限為拒絕而非計費。

## D011：Miniflare v3 做伺服器整合測試
**決策**：unit 測試內嵌 miniflare 本機模擬 Worker+DO（SQLite），不需雲端帳號。
**理由**：CI 可跑、本機可跑；正式 WS 端到端留待部署後人工驗證（文件化）。
**踩坑**：Miniflare v5 API 大改（workers[] schema），固定用 v3。

## D012：ESLint 抑制需附理由
**決策**：所有 `eslint-disable` 附註解說明（如 no-control-regex 為安全需求）。
**理由**：避免抑制累積腐化。

## D013：E2E 用 `window.__catchDash` hook
**決策**：main.ts 暴露最小除錯接口（sceneKey/goTo/gameState）。
**理由**：Phaser canvas 無 DOM 選取器；hook 不暴露敏感資訊；
測試可直接驗證場景流與模擬狀態，比截圖比對穩定。
## D014：UI 用獨立攝影機，不用 scrollFactor(0) + 手動縮放換算
**決策**：新增 zoom=1 的 UI 專用攝影機；HUD/倒數/toast/覆蓋層只由它渲染，
主攝影機對世界物件 `ignore()`（Phaser 以 `cameraFilter` 位元遮罩實作，
Container 會展開子物件， destroyed 物件隨物件消失、無洩漏）。
**理由**：縮放攝影機下 `scrollFactor(0)` 物件的螢幕位置為
`(x − scrollX)·zoom + 攝影機原點`，與 `scale.width/zoom` 直覺換算不符，
會造成渲染剔除誤判與點擊熱區偏移（實測跑版根因）；獨立 UI 攝影機
以純螢幕像素定位，任何視窗尺寸/縮放皆一致，輸入也由最上層攝影機
優先命中（InputPlugin 由上而下 hitTest）。

## D015：逃生點位置與解鎖狀態隨快照廣播
**決策**：snap 訊息新增 `escape: { x, y, open }`（tile 座標）。
**理由**：地圖逃生點屬公開資訊（ players 本來就看得見地塊），無作弊風險；
伺服器以「任一小偷星星 ≥ 門檻」計算 open，線上模式客戶才能畫出
正確位置並同步點亮發光效果。

## D016：不拆分 Phaser bundle（評估記錄）
**決策**：維持單一 chunk（gzip ~360KB），不做 dynamic import 拆分。
**理由**：2026-12-10 實測實驗（拋棄式 main.ts 改動後還原）：
拆分後首屏 chunk 僅 3.97KB，但 6 個場景（含選單）全部由 Phaser 渲染，
進入任何畫面前都得完整載入 phaser chunk（1,447.5KB / 330KB gzip），
總下載量與可玩時間不變，還多一個請求 waterfall 與 boot 編排回歸風險。
Firebase SDK 已由 dynamic import 按需載入（esm chunks ~160KB gzip），
無設定時完全不下載。資料見 PROGRESS「評估記錄」章節。

## D017：手機觸控 overlay 對齊 canvas 顯示框，不錨定 viewport
**決策**：`#touch-controls` 跟隨 `#game-container canvas` 的 `getBoundingClientRect()`
定位（resize／orientationchange／ResizeObserver 重對）；浮動搖桿以容器相對座標放置。
**理由**：Phaser `Scale.FIT` 等比縮放必留白（手機橫向左右、直向上下），viewport 錨定
的 DOM 控件會落在留白區、與遊戲畫面脫節。改錨定 canvas 顯示框後，搖桿區（左 55%）、
搖桿提示、動作按鈕都落在遊戲畫面上；不改 scale mode，避免 960×640 世界座標與
HUD 攝影機連動重構。

## D018：canvas 置中只留 Phaser autoCenter，移除 #game-container flex 置中
**決策**：`#game-container` 改為一般區塊（不設 flex 置中）；Phaser
`autoCenter: CENTER_BOTH` 繼續負責置中。
**理由**：Phaser autoCenter 以 `marginLeft/marginTop` 置中 canvas；flex
`justify/align-items: center` 會再把「含 margin 的盒子」置中一次，canvas 被向
右下多推半個留白（玩家實測截圖：橫向左留白約 224px、右僅約 81px；直向上留白
約 436px、下僅約 212px）。兩種機制只能留一種，留框架內建的。

## D019：觸控控件尺寸隨 canvas 等比縮放（設最小值）
**決策**：`--tc-scale = min(1, canvas 寬 / 960)`（由 `syncOverlay` 設定）；
搖桿 128px、按鈕 92px、搖桿頭 56px 皆乘以該比例，CSS `max()` 保底搖桿
72px、按鈕 56px、搖桿頭 36px；JS 搖桿半徑以實際渲染尺寸為準（半徑 = 寬 × 0.375）。
**理由**：固定 px 尺寸以桌面比例設計；手機 canvas 小（直向僅約 287px 高），
128px 搖桿占一半高度、92px 按鈕占三分之一，蓋住大半地圖。等比縮放後直向搖桿
72px、按鈕 56px，地圖可視範圍明顯增加，同時仍大於 44px 最小觸控目標。

## D020：動作按鈕貼著 canvas 右下角，不加 safe-area 偏移
**決策**：`#tc-buttons` 的 `right/bottom` 改為固定 8px，拿掉
`env(safe-area-inset-right/bottom)`。
**理由**：overlay 已是 canvas 顯示框；橫向 canvas 左右留白（約 130px）遠大於
safe-area（約 44px），canvas 本身已在 safe-area 內，再加 env() 是重複計算，
會把按鈕向內多推 44px；直向 canvas 底離 viewport 底約 292px，bottom 的
safe-area 同樣多餘。貼角後按鈕不再蓋住地圖中央，仍完整可見、可點擊。

## D021：WebSocket join 送建立／加入房間時用的暱稱，不送空字串
**決策**：`OnlineClient` 記住 `createRoom`／`joinRoom` 時用的暱稱，WS `join`
訊息送該暱稱；若未設定則現取一個隨機暱稱兜底，保證永遠合法。
**理由**：伺服器 `sanitizeClientMessage` 對 join 要求暱稱 1–16 字（防自由文
字）；客戶端原先送 `name: ''`，被拒絕後伺服器回 `非法訊息` 錯誤，狀態列被
錯誤訊息覆蓋。房間建立（HTTP）用的已是同一暱稱且通過驗證，WS join 重用它
是最直接的修正；兜底隨機暱稱防住重連等未經 create/join 就 connect 的路徑。
補 `protocol.test.ts` join 暱稱驗證單測鎖住此驗證。

## D022：線上加入列依 canvas 顯示框定位，進房後隱藏
**決策**：`#online-join` 的位置與寬度由 `OnlineScene.positionJoinRow()` 依
canvas `getBoundingClientRect()` 設定（列寬 min(560, canvas 寬 × 0.92)、
水平置中於 canvas、垂直中心對遊戲 y 250），resize／orientationchange 重對，
離開場景移除監聽；輸入框 `flex: 1`、按鈕 `white-space: nowrap` 且
`flex-shrink: 0`；收到 lobby 後隱藏加入列；房主按鈕上移（換地圖 height-196、
開始遊戲 height-130），避開返回按鈕（height-60）。
**理由**：`left: 50% + translateX(-50%)` 會把無明確寬度的 fixed flex 容器
shrink-to-fit 壓到半個 viewport 寬，按鈕被擠成直排；`top: 38%` 是 viewport
百分比，對不上 letterbox 後的 canvas，輸入框蓋住置中於 y 290 的玩家名單。
改錨定 canvas 顯示框後，直向／橫向都落在遊戲帶內、不遮名單。進房後加入列
已無作用，隱藏可空出名單空間。房主按鈕原先開始遊戲（height-66）與返回
（height-60）僅差 6px，52px 高按鈕完全重疊，第二位玩家加入即無法分辨；
上移後三顆按鈕間隙 14–18px。

## D023：線上對戰開始的客戶端轉場與伺服器錯誤分流
**決策**：`OnlineScene.onLobby` 收到 `status === 'playing'` 即
`scene.start('game', { mode: lobby.mode, mapId: lobby.mapId, online: true })`，
沿用 `GameScene` 既有的線上模式（`setupOnline`：讀 registry 客戶端、30Hz
送輸入、渲染快照）；伺服器 `start` 處理把「對戰已開始」與「非房主」分開回報
（`already_started`／「對戰已開始」vs `not_host`／「只有房主可以開始」）。
**理由**：伺服器開始後只廣播大廳狀態，客戶端沒有任何程式把 'playing' 轉成
進遊戲場景——`GameScene` 的線上支援（`setupOnline`、快照渲染、HUD 隊伍）
早已寫好，只缺這一跳。缺了它，第一次按開始其實已在伺服器開局，手機卻停
在大廳「沒反應」；再按一次又因 `this.sim` 存在被擋，且錯誤訊息只寫「只有
房主可以開始」，讓人誤以為房主身分遺失（本地 wrangler 雙客戶端實測重現：
第一次開始成功、第二次收到該誤導錯誤）。分流後，誤按第二次會正確顯示
「對戰已開始」。

## D024：線上大廳與對戰生命週期小修（換地圖、倒數、結算、離場、換連線）
**決策**：
- 換地圖按鈕只切換本地 `selectedMap` 並更新按鈕文字，不送 `start()`；按
  開始遊戲時才把所選地圖送出。名單的地圖欄位是伺服器端狀態，要全員同步需
  另加 'map' 訊息（待辦）；目前按鈕文字即為已選地圖的回饋。
- 線上模式倒數為 0（`this.countdown = this.online ? 0 : 3.2`）：伺服器在房主
  按開始時已開局，客戶端倒數期間 `update()` 直接 return、不送輸入，玩家會
  原地罰站 3 秒。
- 線上結算不顯示「再玩一次」：`restart()` 會用同一份線上資料重進場景，但
  伺服器對戰已結束、不再送快照，只會看到靜止的空地圖；回主選單是唯一出口，
  線上重賽流程待辦。
- 線上回主選單先送 `leave()` 再清 callbacks：否則房間留著斷線玩家，房主轉
  移與房間釋放都要等 30 秒重連寬限。
- `connect()` 先關舊 WS，`onclose` 只處理目前這條連線（`this.ws !== ws` 即
  忽略）：換房間／重連時舊 WS 殘留會讓伺服器留著幽靈玩家；且舊 socket 的
  onclose 若在新連線建立後才觸發，會誤清 `this.ws` 並誤觸重連。
- 經典模式 HUD 顯示伺服器分配的隊伍：`setRoleHud` 增加 `mode === 'classic'`
  分支（👮 你是警察／🦊 你是小偷），隊伍只從快照得知，不顯示玩家無法分辨
  自己是哪一隊。

## D026：對戰中斷線重連（重連請求補暱稱、伺服器放行房內玩家重連）
**決策**：客戶端 `scheduleReconnect` 的 `/room/join` 重連請求帶上已存暱稱
（`this.name || randomNickname()`）；伺服器 `handleJoin` 以 playerId 是否已
在房間內判定為重連，重連時跳過「對戰進行中（409 playing）／房間已滿
（409 full）」限制（房間代碼錯誤／過期仍拒絕）；GameScene `setupOnline`
增加 `onStatus`，斷線重連中／已斷線時顯示 toast 提示。
**理由**：手機切換 App、鎖屏都會斷開 WebSocket。原本重連兩處都壞掉：客戶
端重連沒帶 `name`，伺服器 join 驗證要求暱稱 1–16 字，每次重連都被 400
bad_name 拒絕；即使帶了暱稱，伺服器對戰進行中也一律回 409，房內玩家重連
同樣被拒。後果是斷線後按開始遊戲無反應（WS 已死、訊息靜默丟棄），或進遊戲
後畫面凍住且無任何提示。重連的判定以 playerId 已在房間內為準，不以暱稱或
房間狀態為準；新玩家仍受對戰進行中／滿房限制。本地 wrangler 雙客戶端實測
驗證：開局後關閉房主 WS，舊版請求 400、新版請求 200 且同一 playerId、新 WS
收到 joined 與快照。

## D025：線上場景重進時歸零（房主按鈕消失、客戶端已 dispose）
**決策**：`OnlineScene.create()` 開頭一律歸零——`hostSwitch`、
`rosterText`、`statusText`、房間代碼；若客戶端已 dispose（`leave()` 呼叫
過），換一個新的 `OnlineClient` 再寫入 registry；`shutdown()` 同樣清除上述
顯示欄位。另給 `OnlineClient` 增加公開的 `isDisposed` getter 供場景判斷。
**理由**：Phaser 場景實例會被重用（回選單再進線上場景不會重建實例），離場
時顯示清單已被銷毀，但欄位仍留著失效參照。`showHostControls()` 以
`if (this.hostSwitch) return` 防重建，欄位非空就直接返回，房主重進後兩個
房主按鈕（換地圖、開始遊戲）都不重建——玩家回報「兩台加入後房主看不到開始
遊戲按鈕」即為此因。另一個同路徑問題：`leave()` 會 dispose 客戶端，而
`connect()` 遇已 dispose 直接返回，重進後建房／加入房間的 HTTP 雖成功、卻
永遠連不上 WebSocket；換新客戶端才可重連。`rosterText`／`statusText` 同理
留著已銷毀物件的參照，一併清除。

## D027：伺服器主循环 SUBSTEPS 修正（60/SNAPSHOT_HZ，非 1/60×SNAPSHOT_HZ）
**決策**：`server/src/room.ts` 的每次 loop 固定步數改為
`Math.max(1, Math.round(60 / SNAPSHOT_HZ))`（10Hz 快照 → 每次 6 個 1/60
物理步），並補 miniflare 雙 WebSocket 全流程回歸測試：兩人加入 → 房主
開始 → 雙方收到 `status: 'playing'` → 快照 tick 每秒推進約 60 步、
倒數時間扣減。
**理由**：原式 `Math.round(1/60 × SNAPSHOT_HZ)` 把「物理步長 × 快照頻率」
相乘，SNAPSHOT_HZ=10 時算出 0，`loopTick()` 的 `for (i < SUBSTEPS)` 一次
都不跑。玩家實測「兩台手機都加入後，遊戲沒辦法開始」即為此因：大廳轉
playing、客戶端正確進遊戲場景、快照照送（10Hz），但模擬從未 step——
角色凍住、倒數不減、輸入無效。本機 miniflare 重現確認：修復前 2.5 秒
24 個快照全部 tick=0；修復後 tick 每秒 +60、時間正常扣減、輸入移動
有效。回歸測試已驗證：还原舊式測試必失敗（tick 差 0）。

## D028：對戰結束回大廳改用 DO alarm + 狀態推導（setTimeout 會隨 DO 休眠遺失）
**決策**：`server/src/room.ts` 移除「10 秒後回大廳」的 `setTimeout`，改為
三層保障：(1) `finishMatch()` 把結束時間持久化到 meta 表 `ended_at`，並用
`scheduleAlarm()`（取較早時間，避免 setAlarm 覆蓋延遲關鍵清理）排定
DO alarm；(2) `alarm()` 偵測到 `'ended'` 超過 10 秒窗口即 `resetToLobby()`
（清 sim、status 回 `'lobby'`、重設 seq、廣播大廳）；(3) `lobbyInfo()`
對超過窗口的 `'ended'` 直接推導回報 `'lobby'`——即使 alarm 因任何原因
沒跑，重連玩家也能立刻看到可開始的大廳。另修 `start` 處理器：只擋
`sim.status === 'playing'`，上一輪已結束時房主可立即再開新局（舊式
`if (this.sim)` 會回 `already_started`）。
**理由**：Durable Object 休眠（全部玩家鎖屏/切換 App 斷線即可觸發）會
遺失 `setTimeout`/`setInterval` 回呼。玩家實測回報「加入房間後房主看不到
開始按鈕」：對戰結束（或中斷）後計時器遺失，status 卡死 `'ended'`，
客戶端 `onLobby` 僅在 `status === 'lobby'` 時顯示房主的開始按鈕，於是
永遠不出現。本機 miniflare 實測確認 DO 確實會在全線斷線後休眠並清空記憶體
連線表。回归測試（server-integration）：結果窗口內立即重開必成功
（還原舊式必收 `already_started`）；斷線 11 秒後雙人重連，大廳回報
`'lobby'` 且可再開新局。
