import { describe, it, expect } from 'vitest';
import { RNG } from '../../src/core/rng.ts';

describe('RNG（可重現的種子隨機）', () => {
  it('相同種子產生相同序列', () => {
    const a = new RNG(42);
    const b = new RNG(42);
    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('不同種子產生不同序列', () => {
    const a = new RNG(1);
    const b = new RNG(2);
    expect(a.next()).not.toBe(b.next());
  });

  it('next() 在 [0,1) 範圍内', () => {
    const r = new RNG(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('range/int 邊界正確', () => {
    const r = new RNG(9);
    for (let i = 0; i < 200; i++) {
      const v = r.range(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThan(7);
      const n = r.int(5);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(5);
    }
  });

  it('shuffle 不丟失元素且可重现', () => {
    const arr = [1, 2, 3, 4, 5, 6, 7, 8];
    const copy = [...arr];
    new RNG(5).shuffle(arr);
    expect([...arr].sort()).toEqual(copy);
    const arr2 = [1, 2, 3, 4, 5, 6, 7, 8];
    new RNG(5).shuffle(arr2);
    expect(arr).toEqual(arr2);
  });

  it('pick 只返回列表中的元素', () => {
    const r = new RNG(3);
    const list = ['a', 'b', 'c'];
    for (let i = 0; i < 100; i++) {
      expect(list).toContain(r.pick(list));
    }
  });
});