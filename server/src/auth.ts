/**
 * Firebase ID Token 驗證（Worker 端）。
 * 使用 WebCrypto 驗證 RS256 簽章、issuer、audience、expiry、subject。
 * 金鑰來源：Google 公開憑證端點（每 6 小時快取）。
 */

const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Map<string, CryptoKey>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

function b64UrlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 2 ? '==' : s.length % 4 === 3 ? '=' : '';
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const body = pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function loadCerts(): Promise<Map<string, CryptoKey>> {
  if (certCache && certCache.expiresAt > Date.now()) return certCache.certs;
  const res = await fetch(CERTS_URL);
  if (!res.ok) throw new Error(`憑證載入失敗: ${res.status}`);
  const data = (await res.json()) as Record<string, string>;
  const certs = new Map<string, CryptoKey>();
  const maxAge = Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] ?? 3600);
  for (const [kid, pem] of Object.entries(data)) {
    try {
      const key = await crypto.subtle.importKey(
        'spki',
        pemToArrayBuffer(pem),
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      certs.set(kid, key);
    } catch {
      // 忽略無法解析的憑證
    }
  }
  certCache = { certs, expiresAt: Date.now() + Math.min(maxAge, 3600) * 1000 };
  return certs;
}

export interface VerifiedToken {
  uid: string;
  name?: string;
}

/**
 * 驗證 Firebase ID token。
 * @param token JWT
 * @param projectId Firebase 專案 ID（audience）
 * @param apiKey 用於簽章驗證的 Firebase API key（Firebase Auth 預設 aud）
 */
export async function verifyFirebaseToken(token: string, projectId: string, apiKey?: string): Promise<VerifiedToken | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(b64UrlDecode(headerB64))) as Record<string, unknown>;
    payload = JSON.parse(new TextDecoder().decode(b64UrlDecode(payloadB64))) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (header['alg'] !== 'RS256' || typeof header['kid'] !== 'string') return null;
  const certs = await loadCerts();
  const key = certs.get(header['kid']);
  if (!key) return null;
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64UrlDecode(sigB64).buffer as ArrayBuffer,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  if (!valid) return null;

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload['exp'] !== 'number' || payload['exp'] < now - 60) return null;
  if (typeof payload['iat'] !== 'number' || payload['iat'] > now + 300) return null;
  if (payload['iss'] !== `https://securetoken.google.com/${projectId}`) return null;
  const aud = payload['aud'];
  const audOk = aud === projectId || (apiKey !== undefined && aud === apiKey);
  if (!audOk) return null;
  if (typeof payload['sub'] !== 'string' || payload['sub'].length === 0) return null;
  if (payload['firebase'] && (payload['firebase'] as Record<string, unknown>)['sign_in_provider'] !== 'anonymous') {
    // 僅接受匿名登入（兒童安全：不收集真實身分）
    return null;
  }
  return { uid: payload['sub'] };
}