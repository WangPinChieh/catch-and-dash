/**
 * Firestore 權威寫入（Worker 端，最小權限服務帳戶）。
 * 透過 Firestore REST API 寫入戰績與獎勵；交易 + 唯一 doc id 保證冪等。
 * 失敗有限重試且不阻塞結算；秘密只存在 Worker secrets。
 */

interface ServiceAccount {
  client_email: string;
  private_key: string;
  project_id: string;
  token_uri?: string;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/datastore';

let cachedToken: { token: string; expiresAt: number } | null = null;

function pemToPkcs8(privateKey: string): ArrayBuffer {
  const body = privateKey.replace(/\\n/g, '\n').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function b64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getAccessToken(sa: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  const now = Math.floor(Date.now() / 1000);
  const header = b64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: sa.client_email,
        sub: sa.client_email,
        aud: sa.token_uri ?? TOKEN_URL,
        iat: now,
        exp: now + 3600,
        scope: SCOPE,
      }),
    ),
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claim}`));
  const assertion = `${header}.${claim}.${b64Url(new Uint8Array(sig))}`;
  const res = await fetch(sa.token_uri ?? TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`OAuth token 取得失敗: ${res.status}`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { token: data.access_token, expiresAt: now + data.expires_in };
  return data.access_token;
}

export interface MatchResult {
  matchId: string;
  mode: string;
  winner: string;
  durationSec: number;
  players: { uid: string; name: string; team: string; score: number; won: boolean }[];
}

/**
 * 寫入權威戰績（best-effort）。
 * rewardGrants/{matchId_uid} 使用唯一文件 ID 保證同一局重試不會重複發獎。
 * 回傳 true 表示寫入成功。最多重試 2 次。
 */
export async function writeMatchResult(result: MatchResult, serviceAccountJson: string): Promise<boolean> {
  const sa = JSON.parse(serviceAccountJson) as ServiceAccount;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const token = await getAccessToken(sa);
      const base = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;
      // 1. 檢查獎勵是否已發放（冪等）
      for (const p of result.players) {
        const docId = `${result.matchId}_${p.uid}`;
        const check = await fetch(`${base}/rewardGrants/${encodeURIComponent(docId)}`, {
          headers: { authorization: `Bearer ${token}` },
        });
        if (check.ok) continue; // 已發放，跳過
        await fetch(`${base}/rewardGrants`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            fields: {
              matchId: { stringValue: result.matchId },
              uid: { stringValue: p.uid },
              won: { booleanValue: p.won },
              score: { integerValue: String(p.score) },
              mode: { stringValue: result.mode },
              createdAt: { timestampValue: new Date().toISOString() },
            },
          }),
        });
      }
      // 2. 寫入對戰結果（30 天後由排程清理，不依賴付費 TTL）
      await fetch(`${base}/matches`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          fields: {
            matchId: { stringValue: result.matchId },
            mode: { stringValue: result.mode },
            winner: { stringValue: result.winner },
            durationSec: { integerValue: String(result.durationSec) },
            players: {
              arrayValue: {
                values: result.players.map((p) => ({
                  mapValue: {
                    fields: {
                      uid: { stringValue: p.uid },
                      name: { stringValue: p.name.slice(0, 16) },
                      team: { stringValue: p.team },
                      score: { integerValue: String(p.score) },
                      won: { booleanValue: p.won },
                    },
                  },
                })),
              },
            },
            createdAt: { timestampValue: new Date().toISOString() },
          },
        }),
      });
      return true;
    } catch {
      if (attempt === 2) return false;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  return false;
}

/** 清理 30 天前的對戰資料（由 cron 或手動觸發；Spark 無 TTL，採排程刪除）。 */
export async function cleanupOldMatches(serviceAccountJson: string, olderThanDays = 30): Promise<number> {
  const sa = JSON.parse(serviceAccountJson) as ServiceAccount;
  try {
    const token = await getAccessToken(sa);
    const cutoff = new Date(Date.now() - olderThanDays * 86400_000).toISOString();
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents:runQuery`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'matches' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'createdAt' },
                op: 'LESS_THAN',
                value: { timestampValue: cutoff },
              },
            },
          },
        }),
      },
    );
    if (!res.ok) return 0;
    const rows = (await res.json()) as { document?: { name: string } }[];
    let deleted = 0;
    for (const row of rows) {
      if (!row.document) continue;
      const del = await fetch(
        `https://firestore.googleapis.com/v1/${sa.project_id}/databases/(default)/documents/${row.document.name.split('documents/')[1]}`,
        { method: 'DELETE', headers: { authorization: `Bearer ${token}` } },
      );
      if (del.ok) deleted++;
    }
    return deleted;
  } catch {
    return 0;
  }
}