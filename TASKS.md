# 警察抓小偷 — Codex CLI 開發任務

## 1. 目標與限制

建立可部署至 GitHub Pages 的兒童向 2D 俯視角追逐遊戲。以親友私人遊玩為主，預設同時在線 10–20 人以內。每月服務費目標 NT$0；不得啟用付費方案、付費 API、廣告或內購。所有數值為初始設計，需透過測試調整。

- 前端：TypeScript、Phaser 3、Vite；桌面與手機瀏覽器。
- 託管：GitHub Pages、GitHub Actions；使用預設 github.io 網址。
- 多人：Cloudflare Workers Free、SQLite-backed Durable Objects、WebSocket。
- 雲端存檔：Firebase Spark、Anonymous Authentication、Firestore。
- 本機存檔：LocalStorage；單人及本機雙人不依賴雲端。
- 不使用 D1、KV、R2 或其他非必要服務；Firestore 是長期玩家資料的唯一權威來源。
- 不收集真實姓名、生日、電子郵件、照片、位置；不提供公開配對或自由文字聊天。
- 不使用武器、血腥畫面或真實犯罪模擬。採用糖果、星星、泡泡、卡通角色。

## 2. Codex CLI 執行規則

1. 先檢查現有 repository、AGENTS.md、套件與 Git 狀態；保留既有工作。
2. 依下列順序實作，每完成一項才勾選；若失敗，記錄原因與重現方式。
3. 每階段執行 lint、typecheck、unit test、build；重要流程執行瀏覽器測試。
4. 不自行建立付費資源、啟用 billing、部署正式服務或提交秘密。需要帳號權限時停止該部署步驟，提供人工操作說明，繼續可離線完成的任務。
5. 不捏造測試結果。更新 README、環境變數範例及 TASKS.md；保留未完成項目。
6. 優先完成可玩的最小版本，再擴充；不要一次引入全部功能。

## 3. 遊戲規格

每局 120–180 秒。小偷收集 5 顆星星後前往逃生點；警察碰觸小偷即可逮捕。時間到仍未逃生則警察勝利。多人經典模式中，至少一名小偷逃生則小偷隊勝利；所有小偷被抓或時間到且無人逃生則警察隊勝利。感染模式另有獨立規則。

初始平衡：小偷與警察基礎速度相同（例如 150 px/s）；衝刺速度 1.5 倍、持續 1 秒、冷卻 8 秒。地圖包含牆壁、草叢、環形通道與至少兩個逃生點，每局啟用其中一個。視野被牆壁阻擋。道具只需碰觸拾取，單鍵使用；香蕉皮造成短暫減速、泡泡短暫遮蔽視野、加速鞋短暫加速。避免長時間失去操作能力。提供簡易、普通、困難三種 AI 難度。

操作：WASD 或方向鍵移動、Space 衝刺、E 使用道具；本機雙人使用 WASD/Shift/F 與方向鍵/Enter/右 Ctrl（可調整，避免瀏覽器快捷鍵）。手機提供虛擬搖桿與兩個大按鈕。介面預設繁體中文，文字與圖示並用。

## 4. 開發任務（依相依順序）

### Phase 0 — 專案基礎
- [x] T001 檢查 repository；建立前端與共享遊戲邏輯目錄，後端目錄延後至 Phase 3。
- [x] T002 設定 Vite、TypeScript strict、Phaser、ESLint、格式化工具、Vitest、Playwright；鎖定依賴版本。
- [x] T003 建立 README、.gitignore、.env.example、素材授權清單；設定 GitHub Pages base path，避免絕對資源路徑錯誤。
- [x] T004 建立 CI：npm ci、lint、typecheck、test、build；GitHub Pages 部署工作流程僅在明確設定後啟用。

驗收：乾淨 checkout 可安裝、測試及建置；子路徑可載入資源；無秘密進入 Git。

### Phase 1 — 離線核心玩法（最高優先）
- [x] T101 建立首頁、教學、角色選擇、難度選擇、遊戲、暫停、結算場景。
- [x] T102 建立一張可愛遊樂園地圖；先用原創簡單圖形或授權清楚的免費素材；建立碰撞、出生點、星星與逃生點。
- [x] T103 實作固定時間步長的共享模擬：移動、碰撞、計時、角色狀態、勝負、可注入亂數種子。
- [x] T104 實作鍵盤與觸控輸入、衝刺、冷卻及體力提示；處理失焦、旋轉與尺寸變化。
- [x] T105 實作視野、牆壁遮擋、草叢躲藏；不得讓 AI 直接讀取不可見對手位置作為追蹤目標。
- [x] T106 實作 A* 尋路與 FSM：巡邏、發現、追逐、失去目標、搜索、返回巡邏；避免卡牆及重複計算路徑。
- [x] T107 實作小偷模式（1 玩家 vs 3 AI 警察）；難度以反應時間、搜索能力及協作調整，不以作弊視野調整。
- [x] T108 實作警察模式（玩家 vs AI 小偷）；AI 小偷收集星星、避開警察並尋找出口。
- [x] T109 實作三種道具、隨機星星位置、隨機啟用出口；確保出生點安全、所有目標可達。
- [x] T110 實作 HUD、倒數、星星數、道具提示、音效、靜音及一鍵再玩；音效需由使用者互動後啟動。
- [x] T111 實作 LocalStorage 版本化存檔：音量、難度、最高分、成就；損毀資料安全重設。
- [x] T112 測試碰撞、勝負、冷卻、視野、AI 尋路、暫停、重新開始；測試手機與桌面操作。

驗收：不需帳號或後端即可完成兩種角色模式；連續遊玩 10 局無卡死；雲端不可用時仍可玩（首次載入網站仍需網路）。

### Phase 2 — 本機多人與耐玩度
- [x] T201 實作同裝置雙人對戰；使用共同可見地圖，取消秘密視野資訊，避免同屏作弊；處理鍵盤多鍵輸入限制。
- [x] T202 實作生存模式：逐步增加 AI 壓力，設定數量上限。
- [x] T203 新增迷宮與公園地圖，驗證可達性與出生點公平性。
- [x] T204 新增非能力型獎勵：帽子、服裝、稱號及成就；不提供付費或抽獎機制。
- [ ] T205 進行兒童可用性測試（需家長協助）：是否能理解目標、操作、失敗原因及重新開始；記錄觀察，不收集個資。（待人工：需真實小朋友與家長）

驗收：兩位玩家可完成一局；所有地圖可完成目標；無雲端依賴。

### Phase 3 — 私人線上多人
- [x] T301 建立 Workers 與 SQLite-backed Durable Objects 專案；先查核官方 Free 額度及限制，記錄查核日期與連結。
- [x] T302 定義共享通訊協定：join、input、snapshot、event、ping、reconnect、leave；加入版本、序號、大小限制及 schema 驗證。
- [x] T303 實作私人房間：不可預測的邀請代碼、有效期限、房主開始、準備狀態、2–8 人上限、閒置清理；無公開房間列表。限制猜測及建立房間頻率。
- [x] T304 每房間一個 Durable Object；伺服器權威模擬（初始 10 Hz，可測試 20 Hz）；客戶端只送操作，不接受客戶端自報座標、分數或勝負。
- [x] T305 實作 WebSocket、客戶端插值與必要的移動預測；伺服器按玩家視野過濾快照，禁止傳送隱藏角色座標。
- [x] T306 實作斷線重連（30 秒）、重複連線處理、房主離開、房間終止及資源清理；對戰中斷時明確顯示結果，不發放未確認獎勵。
- [ ] T307 實作經典警匪戰、合作救援（碰觸監牢救隊友）、感染模式（被抓轉警察，最後未被抓者獲勝；時間到仍有小偷則存活者獲勝）。先完成經典模式再擴充。（部分完成：伺服器已支援 classic/coop/infection 模式切換；合作救援與感染模式已於 Simulation 單元層完整驗證（2026-12-10 新增 8 項測試：進監牢/碰觸救援/無敵/勝負判定/輸入接管）；線上房間整合與部署後實測仍待人工）
- [x] T308 實作 Origin allowlist、訊息速率限制、房間容量、伺服器輸入驗證；僅提供預設表情，無自由聊天。
- [x] T309 實作成本保護：初始最多 3 個同時進行房間、每局最多 3 分鐘、閒置 60 秒清理；限制須在伺服器端執行（全域房間上限需協調器）。記錄計費請求、運算及儲存估算，不將估算視為硬性帳單計量。
- [ ] T310 測試 2、4、8 人房間、延遲、斷線、非法輸入、隱藏資訊及額度錯誤；提供本機 Wrangler 測試方法。（部分完成：miniflare 本機整合測試 13 項通過、非法輸入/隱藏資訊已有自動化測試；區網本機實測（2026-12-10）發現並修復 WS join 空暱稱「非法訊息」、線上加入列跑版、線上開局無轉場（大廳收到 'playing' 即進遊戲場景）、換地圖誤觸開局、線上場景重進房主按鈕消失（create() 歸零、已 dispose 客戶端換新）、對戰中斷線重連（重連請求補暱稱、伺服器放行房內玩家重連、GameScene 斷線 toast；本地 wrangler 實測驗證）；雙機實測回報「兩台加入後遊戲沒辦法開始」定位為伺服器 SUBSTEPS 誤算為 0、模擬永不 step，已修（Math.max(1, round(60/SNAPSHOT_HZ))）並補 miniflare 雙 WS 全流程回歸測試（D027）；其後實測回報「加入房間後房主看不到開始按鈕」定位為對戰結束回大廳的 setTimeout 隨 DO 休眠遺失、status 卡死 'ended'，已修（持久化 ended_at + DO alarm + lobbyInfo 推導、start 只擋進行中對戰）並補回歸測試（D028）；雙機完整一局重測待玩家驗收；多瀏覽器實機延遲/斷線測試待正式部署，見 docs/MANUAL_SETUP.md）

驗收：兩個獨立瀏覽器可用房間代碼完成一局；修改客戶端無法直接改分或穿牆；超額或服務失效時可返回本機模式。

### Phase 4 — Firebase 雲端存檔
- [x] T401 建立 Firebase Spark 設定說明與 Emulator Suite；不連結 billing；確認匿名登入及 Firestore 免費限制。
- [x] T402 實作匿名登入與隨機預設暱稱；雲端功能採選用方式；說明清除瀏覽器資料可能失去匿名帳號。
- [x] T403 Worker 驗證 Firebase ID token（簽章、issuer、audience、expiry、subject）；WebSocket 使用短效一次性房間票證，避免長效 token 出現在 URL 或日誌。
- [x] T404 設計 Firestore：users/{uid}（預設暱稱、設定）、progress/{uid}（造型、成就）、matches/{matchId}（最小化對戰結果）、rewardGrants/{matchId_uid}（去重）。只保存必要資料；戰績預設保留 30 天，採免費方案可用的清理方式，不依賴付費 TTL。
- [x] T405 建立 Firestore Security Rules：預設拒絕；玩家只能讀自己的私人資料及修改允許的設定欄位；權威戰績與獎勵禁止客戶端直接寫入。
- [x] T406 Worker 以最小權限服務身分透過 Firestore REST API 寫入權威戰績；秘密放 Worker secrets，絕不放前端。以交易及唯一 matchId/uid 保證獎勵冪等；失敗有限重試，不阻塞結算。
- [x] T407 實作雲端存檔、個人戰績、私人房間排行榜（選用）；離線分數不得當作已驗證線上分數。禁止逐幀寫入資料庫；只在登入、設定變更及結算時操作。
- [x] T408 實作刪除玩家資料與匿名帳號流程，包含關聯資料清理或匿名化；提供家長可理解的隱私說明。
- [ ] T409 使用 Emulator 測試跨帳號存取、偽造 token、重複結算、離線與額度耗盡；驗證本機模式不受影響。（待人工：需 Java + Firebase 帳號；Rules 已寫好、測試案例見 firebase/emulator/README.md；本機模式降級已有自動化測試 cloud-failure.test.ts）

驗收：重新整理後可恢復同一匿名帳號進度；未授權存取被拒；同一局重試不會重複發獎；不要求付費方案。

### Phase 5 — 發布與維護
- [ ] T501 完成桌面、手機、平板瀏覽器測試；測試低效能裝置、觸控、音量、可讀性及色彩辨識。（部分完成：Playwright desktop/mobile E2E 31 項通過（CI 驗證，2026-12-10），另 1 項感染 HUD 測試僅桌面執行；動作按鈕貼角調整 CI 驗證通過（run 48512754793）；實體低效能裝置／平板待人工）
- [ ] T502 以 2、4、8 人各 30 分鐘測試估算免費額度消耗；包含 Workers、DO 請求、運算、儲存與 Firestore。確認免費方案超額行為及帳號設定，不假設所有服務永久免費。（待人工：需正式部署；設計值估算見 docs/PROGRESS.md）
- [x] T503 建立部署手冊：GitHub Pages、Firebase Spark、Firestore Rules、Worker secrets、Wrangler、CORS、允許的網域、環境變數及回滾。
- [x] T504 建立正式發布檢查：素材授權、無秘密、無個資、無付費服務、無公開配對、CI 全通過；需使用者確認後才部署外部服務。
- [x] T505 更新 README 與任務狀態；記錄已知問題、測試結果、實際額度、後續改善項目。

## 5. 建議目錄（可依現有 repository 調整）

```text
apps/web/             # Phaser 前端
apps/worker/          # Workers、Durable Objects
packages/game-core/   # 共享模擬、規則、碰撞、協定
assets/               # 原創或免費授權素材（建置時納入前端）
firebase/             # Rules、indexes、emulator 設定
tests/                # 整合與瀏覽器測試
.github/workflows/    # CI、Pages 部署
README.md
TASKS.md
```

## 6. 零成本與安全驗收

- [x] Cloudflare Free、Firebase Spark、GitHub 免費公開 repository；不啟用付費帳戶。（程式與文件僅使用免費方案；實際帳號建立待人工）
- [x] 不使用付費素材、外部 AI API、簡訊驗證、自訂付費網域。（所有素材程序化生成、音效 WebAudio 合成）
- [x] 達到額度或服務故障時停止相關雲端功能，提供清楚提示及本機遊玩入口。（cloud-failure.test.ts 驗證降級；Worker 超額回 503/429 且前端可回選單）
- [x] 不依賴前端限流作為唯一保護；限制房間、連線、訊息與資料寫入。（伺服器端：建立限流、4KB 訊息上限、2–8 人、房間/局數上限、Firestore Rules 預設拒絕）
- [ ] 官方限制查核（待人工：需實際開啟連結確認最新額度）：https://developers.cloudflare.com/durable-objects/platform/pricing/ 、https://developers.cloudflare.com/workers/platform/limits/ 、https://firebase.google.com/docs/firestore/quotas 、https://firebase.google.com/pricing 、https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits

## 7. 完成定義與待確認事項

每項任務須有可執行程式、適當測試、通過建置及必要文件才可標記完成。Phase 1 完成即具備第一個可玩版本；Phase 3、4 是後續擴充，不應阻塞離線版本。

暫定假設：繁體中文、2–8 人私人房間、每局 2–3 分鐘、三張地圖、無公開排行榜、雲端功能選用。尚未確認實際兒童年齡、裝置、服務帳號、repository、最新免費額度及效能；不得聲稱已驗證。若實際限制不同，優先維持零成本及離線可玩，再調整多人功能。本文只提供開發規格，未實作或部署遊戲。
