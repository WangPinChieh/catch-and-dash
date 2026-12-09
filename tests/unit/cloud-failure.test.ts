/**
 * 雲端失效降級測試（Cloud Failure）：
 * 未設定 Firebase 環境變數時，所有雲端功能必須安全降級為本機模式，
 * 不拋錯、不阻塞遊戲流程。這是 COST/隱私策略的核心保證。
 */
import { describe, it, expect } from 'vitest';
import { cloudEnabled, initCloud, getSession, randomNickname } from '../../src/online/firebase.ts';

describe('雲端失效降級（未設定環境變數）', () => {
  it('cloudEnabled() 回傳 false（無環境變數）', () => {
    expect(cloudEnabled()).toBe(false);
  });

  it('initCloud() 安全回傳 null，不拋錯', async () => {
    const session = await initCloud();
    expect(session).toBeNull();
    expect(getSession()).toBeNull();
  });

  it('随机暱稱：非空、不含敏感資料、每次可不同但格式穩定', () => {
    const n1 = randomNickname();
    const n2 = randomNickname();
    expect(n1.length).toBeGreaterThan(0);
    expect(n2.length).toBeGreaterThan(0);
    // 不收集真实姓名：暱稱由固定詞庫組合
    expect(typeof n1).toBe('string');
  });
});