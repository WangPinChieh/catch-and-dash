# Pi Agent 修復任務（Muse 審查後交辦，2026-12-10）

> 來源：Muse 審查 `TASKS.md`、`docs/PROGRESS.md`、`docs/TEST_REPORT.md`、
> `src/core/simulation.ts`、`tests/unit/simulation.test.ts`、
> `src/game/scenes/GameScene.ts`（前 120 行）後的交辦清單。
> 只能做下面列出的事；不在清單內的一律不做、不自行擴充範圍。

## 背景：遊戲完整程度結論

- Phase 0–4 程式碼面已完成：Phaser 3 + TypeScript + Vite 前端、共享模擬
  （固定步長、A*、FSM AI、三張地圖）、單人小偷／警察、生存、本機雙人、
  Worker + Durable Objects 私人房間、Firebase 選用存檔、81 單元／整合測試
  （文件自述）+ Playwright E2E、CI／Pages workflow、完整文件。
- 未完成且 **pi 不能做**（需真人帳號／實體）：T205 兒童實測、T310 正式部署後
  多瀏覽器延遲／斷線實測、T409 Firebase Emulator（本機無 Java）、T501 實體
  低效能裝置／平板、T502 正式額度實測、官方免費額度連結人工查核、
  Cloudflare／Firebase／GitHub Pages 正式部署。這些留在 `docs/MANUAL_SETUP.md`，
  不要碰、不要假裝已驗證。
- 下面是 pi 可以在本機完成、能用測試驗證的缺口，依優先順序做。

## 任務 1（高）：補 coop 模式測試，驗證感染模式的人類玩家處理

1. `tests/unit/simulation.test.ts` 目前只有 infection 測試，**沒有任何 coop 測試**。
   補測試覆蓋 `src/core/simulation.ts` 現有 coop 邏輯：被抓進監牢（`inJail`）、
   隊友碰觸監牢救援（`rescued` 事件、2.5 秒無敵、回到監牢位置）、救援後
   勝負判定（`classic`／`coop` 模式）。
2. 檢查 infection 模式：人類小偷被感染後 `handleCapture` 會把 `thief.ai` 設為
   `policeAI`，但 `isHuman` 仍為 true。`step()` 會同時跑人類輸入與 `updateAI`，
   確認這是否造成輸入／AI 衝突；若有衝突就修掉（被感染的人類玩家應明確轉為
   AI 警察或由 UI 接手，不可兩邊同時驅動），並補測試。
3. 確認 `checkWinCondition` 在 infection 模式下「最後一名小偷被感染即警察勝、
   時間到仍有小偷即小偷勝」的測試已存在且通過；不足就補。

## 任務 2（高）：文件數字不一致，先跑測試再對齊

- `README.md` 寫 80 tests／16 E2E；`docs/TEST_REPORT.md` 寫 81 tests／20 E2E；
  `docs/PROGRESS.md` 寫 80 tests／16 E2E。三份文件互相矛盾。
- 先在本機實際執行 `npm run test` 與 `npm run test:e2e`（需先 `npx playwright install chromium`），
  以實際通過數字為準，同步修正 README／TEST_REPORT／PROGRESS 三處，
  並在 TEST_REPORT 註明執行日期與環境。**不可捏造數字，不可為過測試而刪測試或降標準**
  （見 `docs/AGENTS.md`）。

## 任務 3（中）：修掉殘留簡體字

- `src/core/simulation.ts` 註解仍有簡體：`随機逃生點（远離…）`、`无道具`、
  `觀察者可否看見目标（视野 + 牆遮挡 + 草叢躲藏）` 等。
- `tests/unit/simulation.test.ts` 測試名稱仍有大量簡體：`相同种子`、`星星数`、
  `警察碰触`、`时间耗尽`、`冲刺期间`、`视野：墙后看不到`、`效能` 等。
- 全 repo 掃一次（含註解、測試名稱、UI 文字），把簡體字改為繁體中文
  （`docs/AGENTS.md` 規則 8：UI 文字全繁體中文）。只改文字，不改邏輯；
  改完跑測試確認無破壞。

## 任務 4（中）：修 E2E 首次按鍵偶爾被吞（PROGRESS 已知問題 1）

- `docs/PROGRESS.md` 已知問題：headless E2E 首次按鍵偶爾被吞，之前只用重試收斂。
- 在 `tests/e2e/game.spec.ts` 的移動測試中，於倒數結束、場景取得焦點後再送按鍵
  （例如等待 `__catchDash.sceneKey()` 與可操作狀態、或先送一次無害按鍵喚醒焦點），
  讓該測試在不開重試（retries=0）的情況下穩定通過；連跑 3 次驗證。

## 任務 5（低）：Phaser bundle 偏大，評估 dynamic import 拆分

- `docs/PROGRESS.md` 已知問題 4：gzip ~360KB 偏大（Phaser 本體）。
- 評估以 dynamic import 拆分 Phaser／GameScene 載入（首屏先顯示選單／載入畫面，
  進遊戲時再載入 Phaser）。若拆分後 `npm run build` 與 E2E 皆通過且體積明顯
  下降就保留；若風險高於效益，改為在 PROGRESS 記錄評估結論與數據，不硬拆。

## 驗證（每做完一項都要跑，做完全部再跑一次）

```bash
npm run lint && npm run typecheck && npm run test && npm run build
npm run test:e2e
cd server && npx tsc --noEmit
```

全部通過後，同步更新 `TASKS.md`（只勾真正完成的項，T307 註明驗證範圍）、
`docs/CHANGELOG.md`、`docs/TEST_REPORT.md`、`docs/PROGRESS.md`
（見 `docs/AGENTS.md` 文件同步義務）。

## 硬性規則（來自 docs/AGENTS.md，不可違反）

- 不可捏造測試結果；不可刪測試或降標準來過測試。
- 不可用 placeholder／假資料；做不到的就標記待人工，不要假裝完成。
- 金鑰不進 Git；不啟用任何付費服務；不部署正式服務；不 force push。
- `src/core/` 不可 import Phaser／DOM／localStorage；線上模式客戶端絕不自報座標／分數／勝負；AI 不可讀取不可見對手座標。
- 兒童隱私：不收集真實姓名／生日／Email／照片／位置；無自由聊天。
- Conventional Commits；UI 文字全繁體中文。

## 模型／環境提醒

- 本機模型為 Unsloth 的 Qwen4-35B-A3B-GGUF（地端），不要改用線上 API。
- 若某項任務在本機環境跑不起來（例如缺 Java、缺部署帳號），停下該項、
  記錄原因與重現方式到 `docs/PROGRESS.md`，繼續做其他項。
