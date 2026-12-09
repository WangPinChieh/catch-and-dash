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
  it('房间代碼：6 位、不含混淆字元、隨機分佈', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      seen.add(code);
    }
    // 500 个代碼應有大量_unique
    expect(seen.size).toBeGreaterThan(450);
  });

  it('sanitizeClientMessage：合法 input 通过并 clamp', () => {
    const ok = sanitizeClientMessage({ t: 'input', v: PROTOCOL_VERSION, seq: 1, mx: 0.5, my: -2, dash: true, item: false });
    expect(ok).not.toBeNull();
    if (ok?.t === 'input') {
      expect(ok.mx).toBe(0.5);
      expect(ok.my).toBe(-1); // clamp
    }
  });

  it('sanitizeClientMessage：拒绝错误版本', () => {
    const bad = sanitizeClientMessage({ t: 'input', v: 999, seq: 1, mx: 0, my: 0 });
    expect(bad).toBeNull();
  });

  it('sanitizeClientMessage：拒绝未知型态与恶意型态', () => {
    expect(sanitizeClientMessage({ t: 'hack', v: 1 })).toBeNull();
    expect(sanitizeClientMessage(null)).toBeNull();
    expect(sanitizeClientMessage('string')).toBeNull();
    expect(sanitizeClientMessage({ t: 'input', v: 1 })).toBeNull(); // 缺 seq
    // 拒绝注入大物件
    const huge = { t: 'input', v: 1, seq: 1, mx: 0, my: 0, evil: 'x'.repeat(100000) };
    // 超大对象应被大小限制挡下或被 sanitize 忽略额外字段
    const bytes = new TextEncoder().encode(JSON.stringify(huge)).length;
    expect(withinSizeLimit(bytes)).toBe(false);
  });

  it('sanitizeClientMessage：seq 必须是合理范围的非负整数', () => {
    const bad1 = sanitizeClientMessage({ t: 'input', v: 1, seq: -5, mx: 0, my: 0 });
    expect(bad1).toBeNull();
    const bad2 = sanitizeClientMessage({ t: 'input', v: 1, seq: 1.5, mx: 0, my: 0 });
    expect(bad2).toBeNull();
  });

  it('sanitizeClientMessage：只允许预定义 emote（无自由文字聊天）', () => {
    const ok = sanitizeClientMessage({ t: 'emote', v: 1, emote: EMOTES[0] });
    expect(ok).not.toBeNull();
    const bad = sanitizeClientMessage({ t: 'emote', v: 1, emote: 'Hello world free text' });
    expect(bad).toBeNull();
  });

  it('訊息大小限制：>4KB 拒绝', () => {
    expect(withinSizeLimit(MAX_MSG_BYTES)).toBe(true);
    expect(withinSizeLimit(MAX_MSG_BYTES + 1)).toBe(false);
    const big = JSON.stringify({ t: 'input', v: 1, seq: 1, mx: 0, my: 0, pad: 'a'.repeat(MAX_MSG_BYTES) });
    expect(withinSizeLimit(new TextEncoder().encode(big).length)).toBe(false);
  });

  it('房间人数上限存在且合理', () => {
    expect(MAX_ROOM_PLAYERS).toBeGreaterThanOrEqual(2);
    expect(MAX_ROOM_PLAYERS).toBeLessThanOrEqual(8);
  });
});