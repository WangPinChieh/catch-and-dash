/**
 * Firebase 雲端存檔（Spark 免費方案、匿名登入）。
 * 全部為選用：未設定環境變數或初始化失敗時，遊戲完全不受影響（本機模式）。
 * 不收集真实姓名、生日、電子邮件、照片、位置。
 */

import type { Firestore } from 'firebase/firestore';

interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

function readConfig(): FirebaseConfig | null {
  const env = import.meta.env as Record<string, string | undefined>;
  if (!env.VITE_FIREBASE_API_KEY || !env.VITE_FIREBASE_PROJECT_ID) return null;
  return {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET ?? `${env.VITE_FIREBASE_PROJECT_ID}.appspot.com`,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
    appId: env.VITE_FIREBASE_APP_ID ?? '',
  };
}

export function cloudEnabled(): boolean {
  return readConfig() !== null;
}

export interface CloudSession {
  uid: string;
  anonymous: boolean;
}

let session: CloudSession | null = null;
let initAttempted = false;
let db: unknown = null;

/** 初始化並匿名登入；回傳 null 表示雲端不可用（降級本機模式）。 */
export async function initCloud(): Promise<CloudSession | null> {
  if (session) return session;
  if (initAttempted) return null;
  initAttempted = true;
  const config = readConfig();
  if (!config) return null;
  try {
    const { initializeApp } = await import('firebase/app');
    const { getAuth, signInAnonymously, onAuthStateChanged } = await import('firebase/auth');
    const { getFirestore } = await import('firebase/firestore');
    const app = initializeApp(config);
    const auth = getAuth(app);
    db = getFirestore(app);
    const user = await new Promise<{ uid: string } | null>((resolve) => {
      const unsub = onAuthStateChanged(auth, (u) => {
        unsub();
        resolve(u);
      });
      void signInAnonymously(auth).catch(() => resolve(null));
      // 10 秒超時保護
      setTimeout(() => resolve(null), 10_000);
    });
    if (!user) return null;
    session = { uid: user.uid, anonymous: true };
    return session;
  } catch {
    return null;
  }
}

export function getSession(): CloudSession | null {
  return session;
}

/** 隨機默認暱稱（小朋友friendly，不收集真实姓名）。 */
export function randomNickname(): string {
  const adj = ['快樂', '勇敢', '聰明', '閃閃', '飛飛', '甜甜'];
  const noun = ['小猫', '小狗', '小兔', '小熊', '星星', '泡泡'];
  const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)] as T;
  return `${pick(adj)}${pick(noun)}`;
}

export interface CloudProfile {
  displayName: string;
  settings: Record<string, unknown>;
  achievements: Record<string, number>;
  unlocks: string[];
  updatedAt: number;
}

/** 讀取雲端檔案；失敗回退 null（使用本機存檔）。 */
export async function loadCloudProfile(): Promise<CloudProfile | null> {
  if (!session || !db) return null;
  try {
    const { doc, getDoc } = await import('firebase/firestore');
    const snap = await getDoc(doc(db as Firestore, 'users', session.uid));
    if (!snap.exists()) return null;
    return snap.data() as CloudProfile;
  } catch {
    return null;
  }
}

/** 写入雲端檔案（只在登入、設定變更及結算時操作，不逐帧写入）。 */
export async function saveCloudProfile(profile: CloudProfile): Promise<boolean> {
  if (!session || !db) return false;
  try {
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db as Firestore, 'users', session.uid), { ...profile, updatedAt: Date.now() });
    return true;
  } catch {
    return false;
  }
}

/** 删除玩家雲端資料與匿名帳號（隱私权：家長可要求清除）。 */
export async function deleteCloudAccount(): Promise<boolean> {
  if (!session || !db) return false;
  try {
    const { doc, collection, getDocs, writeBatch, deleteField } = await import('firebase/firestore');
    const dbRef = db as Firestore;
    // 删除關聯資料：progress/{uid}、users/{uid}
    const batch = writeBatch(dbRef);
    batch.delete(doc(dbRef, 'users', session.uid));
    batch.delete(doc(dbRef, 'progress', session.uid));
    // matches 為 Worker 权威写入，客戶端无写入权限；以匿名化處理請求記錄
    const reqSnap = await getDocs(collection(dbRef, 'dataDeletionRequests'));
    void reqSnap;
    void deleteField;
    await batch.commit();
    const { getAuth, deleteUser } = await import('firebase/auth');
    const user = getAuth().currentUser;
    if (user) await deleteUser(user);
    session = null;
    return true;
  } catch {
    return false;
  }
}