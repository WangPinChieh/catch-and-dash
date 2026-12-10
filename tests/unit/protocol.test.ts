import { describe, it, expect } from 'vitest';
import {
  PROTOCOL_VERSION,
  MAX_MSG_BYTES,
  MAX_ROOM_PLAYERS,
  EMOTES,
  generateRoomCode,
  sanitizeClientMessage,
  withinSizeLimit,
} from '../../src/core/protocol.ts';

describe('協定與安全', () => {
  it('房間代碼：6 位、不含混淆字元、隨機分佈', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      seen.add(code);
    }
    // 500 個代碼應有大量_unique
    expect(seen.size).toBeGreaterThan(450);
  });

  it('sanitizeClientMessage：合法 input 通過並 clamp', () => {
    const ok = sanitizeClientMessage({ t: 'input', v: PROTOCOL_VERSION, seq: 1, mx: 0.5, my: -2, dash: true, item: false });
    expect(ok).not.toBeNull();
    if (ok?.t === 'input') {
      expect(ok.mx).toBe(0.5);
      expect(ok.my).toBe(-1); // clamp
    }
  });

  it('sanitizeClientMessage：拒絕錯誤版本', () => {
    const bad = sanitizeClientMessage({ t: 'input', v: 999, seq: 1, mx: 0, my: 0 });
    expect(bad).toBeNull();
  });

  it('sanitizeClientMessage：拒絕未知型態与恶意型態', () => {
    expect(sanitizeClientMessage({ t: 'hack', v: 1 })).toBeNull();
    expect(sanitizeClientMessage(null)).toBeNull();
    expect(sanitizeClientMessage('string')).toBeNull();
    expect(sanitizeClientMessage({ t: 'input', v: 1 })).toBeNull(); // 缺 seq
    // 拒絕注入大物件
    const huge = { t: 'input', v: 1, seq: 1, mx: 0, my: 0, evil: 'x'.repeat(100000) };
    // 超大對象應被大小限制擋下或被 sanitize 忽略额外字段
    const bytes = new TextEncoder().encode(JSON.stringify(huge)).length;
    expect(withinSizeLimit(bytes)).toBe(false);
  });

  it('sanitizeClientMessage：seq 必須是合理範圍的非負整數', () => {
    const bad1 = sanitizeClientMessage({ t: 'input', v: 1, seq: -5, mx: 0, my: 0 });
    expect(bad1).toBeNull();
    const bad2 = sanitizeClientMessage({ t: 'input', v: 1, seq: 1.5, mx: 0, my: 0 });
    expect(bad2).toBeNull();
  });

  it('sanitizeClientMessage：只允許預定义 emote（無自由文字聊天）', () => {
    const ok = sanitizeClientMessage({ t: 'emote', v: 1, emote: EMOTES[0] });
    expect(ok).not.toBeNull();
    const bad = sanitizeClientMessage({ t: 'emote', v: 1, emote: 'Hello world free text' });
    expect(bad).toBeNull();
  });

  it('sanitizeClientMessage：join 需 1–16 字暱稱，空暱稱拒絕（見 DECISIONS D021）', () => {
    const base = { t: 'join', v: PROTOCOL_VERSION, code: 'A1B2C3', ticket: 'x'.repeat(16) };
    // 客戶端曾送 name:''，伺服器回「非法訊息」；此測試鎖住該驗證。
    expect(sanitizeClientMessage({ ...base, name: '' })).toBeNull();
    expect(sanitizeClientMessage({ ...base, name: '快樂小貓' })).not.toBeNull();
    expect(sanitizeClientMessage({ ...base, name: 'x'.repeat(17) })).toBeNull();
  });

  it('訊息大小限制：>4KB 拒絕', () => {
    expect(withinSizeLimit(MAX_MSG_BYTES)).toBe(true);
    expect(withinSizeLimit(MAX_MSG_BYTES + 1)).toBe(false);
    const big = JSON.stringify({ t: 'input', v: 1, seq: 1, mx: 0, my: 0, pad: 'a'.repeat(MAX_MSG_BYTES) });
    expect(withinSizeLimit(new TextEncoder().encode(big).length)).toBe(false);
  });

  it('房間人數上限存在且合理', () => {
    expect(MAX_ROOM_PLAYERS).toBeGreaterThanOrEqual(2);
    expect(MAX_ROOM_PLAYERS).toBeLessThanOrEqual(8);
  });
});