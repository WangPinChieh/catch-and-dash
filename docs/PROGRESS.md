# 開發進度（PROGRESS）

## 里程碑

| 階段 | 內容 | 狀態 |
|------|------|------|
| Phase 0 | 環境勘查、repo 初始化、組態檔 | ✅ |
| Phase 1 | 核心邏輯 + 單人/本機双人 + 存檔 + 素材 + 音效 + 测试 | ✅ |
| Phase 2 | 生存模式、迷宮/公園地圖、成就奖励、可用性設計 | ✅（T205 儿童实测除外） |
| Phase 3 | Worker/DO 私人房間、協定、安全、成本保護、整合測試 | ✅（正式部署待人工） |
| Phase 4 | Firebase 前端整合、降級策略、Rules 準備 | ✅（Emulator 實測待人工，無 Java） |
| Phase 5 | 文件、CI、E2E、建置驗證、commit | ✅ |

## 測試/品質現況（實際執行結果）

- `npx tsc --noEmit`（前端 + server）✅
- `npx eslint .` ✅ 0 errors
- `npx vitest run` ✅ 80 tests / 12 files
- `npx playwright test` ✅ 16 tests（desktop + mobile，retries=0）
- `npm run build` ✅（gzip ~360KB）

## 成本估算（設計值，非實測帳單）

| 項目 | 估算 | 免費額度 |
|------|------|----------|
| Worker 請求（10 人房間 3 分鐘） | ~1800 請求/局 | 100k/日 |
| DO 請求（10Hz 快照 × 8 人 × 180s） | ~14k/局上限 | 10k/日（SQLite DO）→ 已用「每局 180s + 3 房間上限」压缩 |
| Firestore 寫入（結算 + 存檔） | <50/局 | 50k/日 |
| 前端流量 | Pages 靜態 | 無限（頻寬未計費） |

> 注意：8 人滿員 3 分鐘單局可能逼近 DO 免費額度；正式上線前需以
> MANUAL_SETUP 的驗證清單實測（T502）。超限行為為「拒絕」，不會計費。

## 待辦（不可由 AI 完成）

見 `MANUAL_SETUP.md`：Cloudflare/Firebase/GitHub 帳號操作、正式部署驗證、
儿童可用性測試、額度實測。

## 已知問題

1. 頭瀏覽器 E2E 首次按鍵偶爾被吞（已用重試收斂；不影響真人操作）
2. Firebase Emulator 需 Java（本機無，文件化）
3. 線上模式插值參數（10Hz）尚未經真人多裝置實測微調
4. gzip 360KB 偏大（Phaser 本体）；可評估 dynamic import 拆分（非阻塞）