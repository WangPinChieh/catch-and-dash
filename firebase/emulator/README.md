# Firebase Emulator 測試指南

> 需要 JDK 11+（本機開發環境無 Java，故未執行；見 docs/MANUAL_SETUP.md）。

## 啟動

```bash
npm install -g firebase-tools
firebase login
firebase use --add   # 選你的 Firebase 專案（Spark）
firebase emulators:start --only auth,firestore
# UI：http://localhost:4000
```

## 必測案例（T409）

| # | 案例 | 預期 |
|---|------|------|
| 1 | 使用者 A 嘗試讀 users/{B_uid} | Rules 拒绝（PERMISSION_DENIED） |
| 2 | 使用者 A 寫 matches/{anyId} | 拒绝（僅 Worker 可寫） |
| 3 | 使用者 A 寫 rewardGrants/{anyId} | 拒绝 |
| 4 | 伪造/过期 ID token 打 Worker | 401（Worker 驗證 RS256/issuer/aud/exp） |
| 5 | 同一 matchId 重複結算 | rewardGrants/{matchId_uid} 冪等，不重複發獎 |
| 6 | 离线（關 Emulator）開遊戲 | 本機模式正常，無錯誤提示堆疊 |
| 7 | 額度耗盡模擬（大量寫入） | Firestore 拒绝寫入；遊戲可續玩，結算顯示「未同步」 |
| 8 | 清除瀏覽器 localStorage + IndexedDB | 匿名帳號遺失提示已顯示（T402） |

## 连接 Emulator（前端开发）

```ts
// 开发时用：
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
connectAuthEmulator(getAuth(), 'http://127.0.0.1:9099');
connectFirestoreEmulator(getFirestore(), '127.0.0.1', 8080);
```

## 部署 Rules

```bash
firebase deploy --only firestore:rules
```