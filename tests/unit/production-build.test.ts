/**
 * Production Build 測試：實際執行 vite build，
 * 驗證產物存在、資源使用相對路徑（GitHub Pages 子路徑安全）、無絕對路徑殘留。
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const DIST = path.join(ROOT, 'dist');

beforeAll(() => {
  execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'pipe', timeout: 120_000 });
}, 150_000);

describe('Production Build', () => {
  it('建置產物存在（index.html + assets）', () => {
    expect(existsSync(path.join(DIST, 'index.html'))).toBe(true);
    expect(existsSync(path.join(DIST, 'assets'))).toBe(true);
    const assets = readdirSync(path.join(DIST, 'assets'));
    expect(assets.some((f) => f.endsWith('.js'))).toBe(true);
  });

  it('index.html 使用相對路徑（GitHub Pages 子路徑安全）', () => {
    const html = readFileSync(path.join(DIST, 'index.html'), 'utf8');
    // 不可有 src="/assets/..." 或 href="/assets/..." 這種絕對路徑
    expect(html).not.toMatch(/(src|href)="\/assets\//);
  });

  it('建置產物無 sourcemap 洩漏原始碼以外敏感資訊、無 secrets 字樣', () => {
    const assets = readdirSync(path.join(DIST, 'assets'));
    const js = assets.filter((f) => f.endsWith('.js'));
    for (const f of js) {
      const content = readFileSync(path.join(DIST, 'assets', f), 'utf8');
      // 金鑰不得進 Git/建置產物（Firebase apiKey 是公開設定值，允許；但私密服務身分憑證絕不可出現）
      expect(content).not.toContain('PRIVATE_KEY');
      expect(content).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
    }
  });

  it('index.html 宣告繁體中文', () => {
    const html = readFileSync(path.join(DIST, 'index.html'), 'utf8');
    expect(html).toMatch(/zh-Hant/);
  });
});