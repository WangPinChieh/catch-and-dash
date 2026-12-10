# Pi Agent 後續小修清單（Muse 二次審查後交辦，2026-12-10）

> 前情：`docs/PI_FIX_BRIEF.md` 的 5 項任務已於 2026-12-10 完成並通過 Muse
> 二次審查（89 單元／整合測試＋20 E2E，文件數字已對齊）。
> 這份只處理二次審查發現的殘留小問題，全部是文件或小幅 UI，不動核心邏輯。
> 不在清單內的一律不做。

## 1. TASKS.md T501 數字漏改

- 位置：`TASKS.md`，T501 項括號內。
- 現況：仍寫「Playwright desktop/mobile E2E 16 項通過」，與其他文件（20 項）矛盾。
- 改為：「Playwright desktop/mobile E2E 20 項通過；實體低效能裝置／平板待人工」。
- 順便全文件掃一次，確認沒有其他地方還殘留舊數字 80／16。

## 2. 文件殘留簡體字／英文混雜（上次只清了 src／tests，docs 漏了）

逐一修正以下三處，並全 repo 再掃一次常見簡體字（例如 游戏／目标／视野／覆盖／
远／无／种子／按钮／头发／头发以外的簡體常用字），有漏的全部改為繁體中文：

- `docs/TEST_REPORT.md`「單元測試覆蓋明細」表頭：`覆盖` → `覆蓋`。
- `docs/DECISIONS.md` D003 理由：`10Hz 快照對兒童游戏足夠流暢` →
  `10Hz 快照對兒童遊戲足夠流暢`。
- `docs/CHANGELOG.md`「看不到發光的家」條目：`（畫在左上角tiny處）` →
  `（畫在左上角極小的位置）`，不要中英夾雜。
- 只改文字，不改邏輯；改完跑 `npm run test` 確認無破壞（文件改動不應影響測試，
  但仍要跑一次以防誤觸程式碼）。

## 3. 被感染玩家缺少持續提示（小幅 UI）

- 現況：`src/game/scenes/GameScene.ts` 的 `infected` 事件只有一句短暫 toast
  （「😈 被感染！你加入了警察的一方！」），toast 消失後，被感染的本地玩家
  在 HUD 上看不到自己現在是警察，第一次玩可能會愣住（不知道按鍵為何不再
  驅動角色——伺服器端已正確改由 AI 接管，見 `simulation.ts` 的 `step()`）。
- 做法（最小改動）：在 HUD 增加一個持續性的角色狀態標示，於本地玩家隊伍
  改變時更新（感染轉警察時顯示你是警察，救援／逃脫等狀態改變時同步更新），
  該局結束或回到選單時清除。沿用現有 HUD 風格與繁體中文，不要新增場景、
  不要改模擬邏輯、不要改協定。
- 驗證：`npm run build` 通過；用 `npm run dev` 實際開一局感染模式（或以現有
  E2E 方式）目視確認提示出現且持續顯示；若 E2E 難以覆蓋，至少在
  `docs/TEST_REPORT.md` 如實註明驗證方式，不可捏造測試結果。

## 驗證

```bash
npm run lint && npm run typecheck && npm run test && npm run build
```

做完後同步更新 `docs/CHANGELOG.md`（Fixed 區加一條）與 `docs/PROGRESS.md`
（已知問題／已解決區），測試數字若有變動一併同步 README／TEST_REPORT／PROGRESS。

## 硬性規則（來自 docs/AGENTS.md，不可違反）

- 不可捏造測試結果；不可刪測試或降標準來過測試。
- UI 文字全繁體中文；金鑰不進 Git；不啟用付費服務；不部署正式服務。
- Conventional Commits。

## 模型／環境提醒

- 本機模型為 Unsloth 的 Qwen4-35B-A3B-GGUF（地端），不要改用線上 API。
- 若第 3 項在 E2E 驗證上有困難，停下該驗證方式、記錄原因，改用人工目視
  驗證並如實記錄，不要假裝有自動化測試覆蓋。
