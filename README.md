# Catch & Dash 🏃💨

兒童向 2D 俯視角追逐遊戲（警察抓小偷），目標用戶為小朋友與親友。
純前端 + 選用雲端，**每月營運成本目標 NT$0**。

## 遊戲模式

| 模式 | 說明 | 需求 |
|------|------|------|
| 🎮 單人（小偷） | 1 玩家 vs 3 AI 警察，收集 5 顆星星後逃回發光的家 | 無需網路 |
| 🎮 單人（警察） | 1 玩家 vs AI 小偷，時間結束前抓住他 | 無需網路 |
| 🏃 生存模式 | 波次增加 AI 警察壓力，撐最久 | 無需網路 |
| 👥 本機雙人 | 同裝置 WASD vs 方向鍵對戰 | 無需網路 |
| 👥 線上多人 | 2–8 人私人房間（Cloudflare Workers + Durable Objects） | 選用部署 |

## 技術棧

- **前端**：Phaser 3 + TypeScript + Vite（GitHub Pages 部署）
- **後端（選用）**：Cloudflare Workers Free + SQLite-backed Durable Objects + WebSocket
- **雲端存檔（選用）**：Firebase Spark（匿名登入 + Firestore）
- **素材**：全部程序化生成（Phaser Graphics）＋ WebAudio 合成音效，**無外部素材授權問題**
- **測試**：Vitest（單元 + 整合 90 tests）+ Playwright（E2E，desktop + mobile）

## 快速開始（本機）

```bash
npm install
npm run dev        # 開發伺服器 http://localhost:5173
```

## 常用指令

```bash
npm run lint         # ESLint
npm run typecheck    # TypeScript 型別檢查（前端）
npm run test         # Vitest 單元/整合測試
npm run build        # 建置到 dist/
npm run test:e2e     # Playwright E2E（需先 npx playwright install chromium）
npm run test:all     # lint + typecheck + test + build + e2e
```

伺服器（選用）：

```bash
cd server
npm install
npx wrangler dev     # 本機模擬 Worker + Durable Objects
```

## 隱私與安全

- 不收集真實姓名、生日、Email、照片、位置
- 線上模式無自由文字聊天（僅預定義表情符號）
- 所有獎勵為非能力型（帽子/標題），無付費、無廣告、無抽獎
- 金鑰一律走環境變數 / Worker secrets，絕不進 Git
- 雲端功能全部選用：未設定時自動降級本機模式，不影響單人遊玩

## 文件

| 文件 | 內容 |
|------|------|
| [TASKS.md](TASKS.md) | 任務規格與追蹤（主要文件） |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 系統架構 |
| [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) | 遊戲設計與數值 |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | 部署手冊 |
| [docs/MANUAL_SETUP.md](docs/MANUAL_SETUP.md) | 需人工處理的事項（帳密/部署驗證） |
| [docs/TEST_REPORT.md](docs/TEST_REPORT.md) | 測試報告 |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 關鍵決策記錄（ADR） |
| [docs/PROGRESS.md](docs/PROGRESS.md) | 開發進度 |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | 變更日誌 |
| [docs/AGENTS.md](docs/AGENTS.md) | AI 協作開發約定 |

## 授權

個人/親友用途。所有程式與素材為本專案原創或程序化生成。