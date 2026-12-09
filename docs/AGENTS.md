# AI 協作開發約定（AGENTS）

本 repo 採用「AI 主要開發、人類審查部署」模式。以下約定供所有 AI 助手（及未來人類 contributor）遵守。

## 硬性規則

1. **不可捏造測試結果**：TEST_REPORT/PROGRESS 只記錄實際執行通過的內容。
2. **不可為過測試而刪測試或降標準**：測試失敗先修產品碼，真的測錯才改測試並在 commit message 說明。
3. **不可用 placeholder/假資料**：功能要嘛實作、要嘛明確標記「待人工」並寫入 MANUAL_SETUP.md。
4. **金鑰不進 Git**：一律環境變數（前端 `VITE_*`）或 `wrangler secret`（後端）。
   `.env` 已在 .gitignore；只有 `.env.example` 入庫。
5. **不啟用付費服務**：Cloudflare Free / Firebase Spark / GitHub Free。
   任何需要升級的動作都要停下並標記為人工事項。
6. **兒童隱私**：不收集真實姓名/生日/Email/照片/位置；無自由聊天；
   獎勵非能力型；無廣告/內購/抽獎。
7. **Conventional Commits**：`feat:` / `fix:` / `test:` / `docs:` / `chore:`；
   不可 force push 到 main。
8. **UI 文字全繁體中文**：新增文字需檢查簡體字誤用。

## 每次變更的最低驗證

```bash
npm run lint && npm run typecheck && npm run test && npm run build
# 涉及 UI/流程時加：
cd server && npx tsc --noEmit
npm run test:e2e
```

## 架構紅線

- `src/core/` 不可 import Phaser/DOM/localStorage（server 共用）
- 線上模式：客戶端絕不自報座標/分數/勝負；快照必經視野過濾
- AI 不可讀取不可見對手座標
- 成就/雲端存檔全部選用；無環境變數時必須完全降級且不出錯

## 文件同步義務

新功能/行為變更需同步更新：TASKS.md（勾選）、CHANGELOG.md、
DECISIONS.md（新決策）、TEST_REPORT.md（新測試）、PROGRESS.md（狀態）。

## 人機分工

- AI：程式碼、測試、本機驗證、文件、CI
- 人類：雲端帳號操作、正式部署、兒童實測、額度實測、發布核准