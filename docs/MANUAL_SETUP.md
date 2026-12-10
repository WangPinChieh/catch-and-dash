# 人工處理事項（MANUAL_SETUP）

以下事項**需要真人帳號/憑證/實體操作**，AI 無法（亦不應）代為完成。
未完成前，相關功能維持「降級本機模式」，不影響單人與本機雙人遊玩。

## 狀態總覽

| 項目 | 狀態 | 阻塞原因 |
|------|------|----------|
| 前端建置與測試 | ✅ 已完成（本機驗證） | — |
| Worker 程式碼 + 本機整合測試 | ✅ 已完成（miniflare） | — |
| **正式部署 Worker 到 Cloudflare** | ⏳ 待人工 | 需 Cloudflare 帳號 + `wrangler login` 瀏覽器授權 |
| **Firebase 專案與 Emulator 測試** | ⏳ 待人工 | 需 Firebase 帳號；且本機無 Java（Emulator 需 JDK 11+） |
| **GitHub Pages 首次部署** | ⏳ 待人工 | 需 GitHub repo + Pages 設定 |
| **WebSocket 端到端驗證** | ⏳ 待部署後（區網本機已驗證，見第 6 節） | 需正式 Worker 網址 + 真實瀏覽器雙開測試 |
| **兒童可用性測試（T205）** | ⏳ 待人工 | 需真實小朋友 + 家長陪同觀察 |
| **免費額度實測（T502）** | ⏳ 待部署後 | 需正式環境 2/4/8 人長時間測試 |

## 1. Cloudflare Worker 部署

```bash
cd server
npm install
npx wrangler login          # 瀏覽器授權（需 Cloudflare 帳號，Free Plan）
npx wrangler deploy
npx wrangler secret put ALLOWED_ORIGINS   # 填 GitHub Pages 網址
```

驗證：`curl https://<worker-url>/health` 應回 `{"ok":true}`。

## 2. Firebase 設定

1. https://console.firebase.google.com 建立專案（**確認方案為 Spark，不連結 billing**）
2. Authentication → Sign-in method → 啟用 **Anonymous**
3. Firestore Database → 建立（production mode 即可，Rules 見下）
4. 部署 Rules 與 indexes：
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase use <project-id>
   firebase deploy --only firestore:rules,firestore:indexes
   ```
5. Auth → Settings → Authorized domains 加入 `<user>.github.io`
6. 前端 `.env` 填入 `VITE_FIREBASE_*`（見 `.env.example`）

### Emulator 本機測試（需 Java）

```bash
# 本機無 Java 時：brew install openjdk@21（macOS）
firebase emulators:start --only auth,firestore
# 測試案例見 firebase/emulator/ 說明；重點：
# - 跨帳號存取必須被 Rules 拒絕
# - 偽造 token 必須 401
# - 重複結算必須冪等（rewardGrants/{matchId_uid} 去重）
```

## 3. GitHub Pages

1. 建立 GitHub repo 並推送
2. Settings → Pages → Source: **GitHub Actions**
3. （若啟用雲端）Settings → Secrets and variables → Actions → Variables 加：
   `VITE_FIREBASE_API_KEY`、`VITE_FIREBASE_PROJECT_ID`、`VITE_WS_URL`
4. 推送 main → 自動部署

## 4. 部署後驗證清單（人工執行）

- [ ] 兩台裝置開同一房間代碼，確認快照同步、無自由聊天
- [ ] 斷線 30s 內重連成功；超過則顯示明確結果
- [ ] 8 人房間壓力測試（可用 wrangler dev + 多開瀏覽器）
- [ ] 確認 Worker Dashboard 配額使用量（應遠低於免費額度）
- [ ]  Firebase 匿名帳號建立、存檔跨裝置同步
- [ ] 清除瀏覽器資料後匿名帳號遺失的提示已顯示（T402 要求）

## 5. 已知環境限制（本機開發時）

- **無 Java** → Firebase Emulator 無法在本機執行（安裝 JDK 後即可）
- **無 Cloudflare/Firebase 憑證** → 正式部署與端到端驗證待人工
- npm install-scripts 警告（esbuild 等 postinstall）：若建置異常，
  執行 `npm install-scripts approve esbuild` 或重裝

## 6. 區網本機多人對戰（免部署、免帳號）

兩台手機連同一 Wi-Fi，不用 Cloudflare 帳號、不用 Firebase，就能在本機開私人房間對戰。
檔案與資料都先存在本機：房間狀態在 Mac 上跑的本地 Durable Object，存檔在瀏覽器
localStorage；關掉 wrangler dev 即消失，不會同步到雲端。

```bash
# 終端機 1：啟動本地 Worker（監聽區網）
cd server
npm install
npx wrangler dev --ip 0.0.0.0 --port 8787

# 終端機 2：查 Mac 區網 IP，啟動前端並指向本地 Worker
ipconfig getifaddr en0   # 例如 192.168.1.100
VITE_WS_URL=http://192.168.1.100:8787 npm run dev
```

兩台手機開 `http://192.168.1.100:5173` →「🌐 線上私人房間」：
手機 A 按「建立新房間」，記下 6 位代碼；手機 B 輸入代碼加入；房主按開始。

注意：
- `VITE_WS_URL` 要在啟動 vite 前設定（Vite 啟動時寫入前端，改了要重開 dev server）。
- 不用設 `ALLOWED_ORIGINS`：未設定時本地 Worker 允許任何來源；Firebase 未設定時
  允許匿名遊玩（見 `server/src/index.ts`）。
- `wrangler dev` 會在本機產生 `server/.wrangler/`（已加入 .gitignore 與 ESLint 忽略）。
- 若手機連不上，先確認 Mac 防火牆允許 node 的傳入連線。
- 驗證（2026-12-10，VM 實測）：`/health` 回 `{"ok":true}`；`/room/create` 與
  `/room/join` 皆成功；WebSocket 連入後收到 `joined` 大廳快照。