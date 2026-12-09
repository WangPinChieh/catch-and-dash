# 部署手冊（DEPLOYMENT）

> 目標成本：**NT$0/月**。全部使用免費方案，且不啟用付費升級。
> 三個獨立部署目標：GitHub Pages（前端，必做）、Cloudflare Workers（線上多人，選用）、Firebase Spark（雲端存檔，選用）。

## 0. 前置檢查（正式發布檢查清單）

- [ ] `npm run test:all` 全綠
- [ ] 無秘密进入 Git（`git log -p | grep -i "key\|secret\|token"` 抽查；金鑰只經環境變數/secrets）
- [ ] 無外部素材授權問題（所有素材程序化生成）
- [ ] 無付費服務啟用（Cloudflare Free、Firebase Spark、GitHub Free）
- [ ] 無公開配對（只有私人房間代碼）
- [ ] CI 全通過

## 1. GitHub Pages（前端）

```bash
npm run build   # 产出 dist/，vite base='./' 相對路徑，子路徑安全
```

### 方式 A：GitHub Actions（推薦，已附 workflow）

1. 推送 repo 到 GitHub（公開或私有均可）
2. Repo Settings → Pages → Source 選 **GitHub Actions**
3. 推送 main 分支即自動部署（`.github/workflows/deploy-pages.yml`）
4. 網址：`https://<user>.github.io/catch-and-dash/`

### 方式 B：手動

```bash
npm run build
npx gh-pages -d dist   # 或手動上传 dist/ 到 gh-pages 分支
```

## 2. Cloudflare Workers（線上多人，選用）

### 一次性設定（需人工，見 MANUAL_SETUP.md）

```bash
cd server
npm install
npx wrangler login
npx wrangler deploy            # 部署 Worker（Free Plan 即可）
```

### 設定 secrets（絕不進 Git）

```bash
cd server
npx wrangler secret put ALLOWED_ORIGINS
# 值：https://<user>.github.io,http://localhost:5173

npx wrangler secret put FIREBASE_PROJECT_ID       # 若启用云端存檔
npx wrangler secret put FIREBASE_API_KEY
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON  # 最小權限服務帳戶 JSON
```

### 前端接上 Worker

在 GitHub repo Settings → Variables（或本機 `.env`）設定：

```
VITE_WS_URL=wss://catch-dash-ws.<你的子網域>.workers.dev
```

重新部署前端後，「線上多人」按鈕即可使用。
**未設定時遊戲自動降級本機模式，不影響其他功能。**

### 本機測試 Worker

```bash
cd server && npx wrangler dev   # 本機模擬 DO + SQLite
# 或跑整合測試（不需帳號）：
npm run test   # 根目錄，含 miniflare 伺服器整合測試
```

## 3. Firebase Spark（雲端存檔，選用）

詳細步驟見 `MANUAL_SETUP.md`。摘要：

1. 建立 Firebase 專案（Spark 免費方案，**不連結 billing**）
2. 啟用 Anonymous Authentication + Firestore
3. 部署 Security Rules：`firebase deploy --only firestore:rules`
4. 前端環境變數（`.env`，VITE_ 前綴）：

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_PROJECT_ID=...
```

5. GitHub Actions 部署時在 repo Variables 設定同名變數

## 4. 回滾

- **前端**：GitHub Actions → 選舊 workflow run → Re-run，或 Pages 設定切回舊分支
- **Worker**：`npx wrangler rollback`（保留歷史版本）
- **Firebase**：Rules 版本可於 Console 还原

## 5. 成本監控

| 服務 | 免費額度（查核日 2026-06） | 超限行為 |
|------|---------------------------|----------|
| Cloudflare Workers Free | 100k 請求/日 | 直接拒绝（不會计费） |
| Workers Free DO | 10k 請求/日（SQLite DO） | 拒绝請求 |
| Firebase Spark | Firestore 50k 讀/寫/日、1GiB 儲存 | 拒绝寫入（不會计费） |

**所有服務超限均為「拒绝」而非「計費」，只要不主动升级付费方案，帳單恒為 NT$0。**
估算與實測記錄見 `docs/PROGRESS.md` 與 `MANUAL_SETUP.md`。

## 6. CORS / 網域

- Worker 以 `ALLOWED_ORIGINS` secret 控制（含 GitHub Pages 網址與本機 dev）
- Firebase Auth domain 需加入 Authorized domains（Console 手動，見 MANUAL_SETUP.md）