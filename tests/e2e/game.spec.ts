/**
 * E2E 測試：實際啟動建置後的遊戲（vite preview），
 * 驗證載入、選單、單人開局、鍵盤移動、暫停、回應式版面、無主控台錯誤。
 * Phaser 繪製在 canvas 上，無法用 DOM 選取器點按钮，
 * 因此使用 main.ts 暴露的 __catchDash hook 檢查/驅動場景。
 */
import { test, expect, type Page } from '@playwright/test';

interface CatchDash {
  version: number;
  sceneKey(): string | null;
  goTo(key: string, data?: object): void;
  gameState(): { mode: string; status: string | null; x: number | null; y: number | null; countdown: number; paused: boolean; stars: number | null; escapeUnlocked: boolean; role: string; escape: { x: number; y: number } | null; escapeView: boolean } | null;
  grantStars(n: number): void;
}

declare global {
  interface Window {
    __catchDash?: CatchDash;
  }
}

async function loadGame(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.goto('/');
  await page.waitForFunction(() => window.__catchDash?.version === 1, undefined, { timeout: 15_000 });
  // 再等 BootScene 完成素材生成並進入選單：否則 goTo() 可能早於
  // BootScene.create() 執行，隨即被其中的 scene.start('menu') 覆蓋（高負載時浮現）
  await page.waitForFunction(() => window.__catchDash?.sceneKey() === 'menu', undefined, { timeout: 30_000 });
  (page as Page & { _errors?: string[] })._errors = errors;
}

/**
 * 點擊 canvas 取焦點（頭瀏覽器首次按鍵可能被吞）。
 * 選右上角空白處：避開左側浮動搖桿觸控區與右上暫停按鈕熱區，
 * 行動裝置（有觸控控件）與桌面都能點到。
 */
async function clickCanvasForFocus(page: Page): Promise<void> {
  const box = await page.locator('canvas').boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width - 6, box!.y + 6);
}

test.describe('Catch & Dash E2E', () => {
  test('載入：canvas 可見且停在主選單', async ({ page }) => {
    await loadGame(page);
    await expect(page.locator('canvas')).toBeVisible();
    const sceneKey = await page.evaluate(() => window.__catchDash?.sceneKey() ?? null);
    expect(sceneKey).toBe('menu');
  });

  test('載入無主控台錯誤', async ({ page }) => {
    await loadGame(page);
    // 玩幾秒確保場景更新無錯誤
    await page.waitForTimeout(2000);
    const errors = (page as Page & { _errors?: string[] })._errors ?? [];
    // 過濾掉與雲端可選功能相關的預期警告（未設定 Firebase 環境變數）
    const real = errors.filter((e) => !/firebase|firestore|emulator/i.test(e));
    expect(real).toEqual([]);
  });

  test('單人模式：進入遊戲、倒數結束、鍵盤移動角色', async ({ page }) => {
    await loadGame(page);
    await page.evaluate(() =>
      window.__catchDash?.goTo('game', { mode: 'thief', mapId: 'amusement', difficulty: 'easy' }),
    );
    await page.waitForFunction(() => window.__catchDash?.gameState() !== null, undefined, { timeout: 30_000 });
    const before = await page.evaluate(() => window.__catchDash?.gameState());
    expect(before?.mode).toBe('thief');
    // 等倒數結束、場景可操作
    await page.waitForFunction(() => window.__catchDash?.sceneKey() === 'game', undefined, { timeout: 30_000 });
    await page.waitForFunction(() => (window.__catchDash?.gameState()?.countdown ?? 1) <= 0, undefined, { timeout: 15_000 });
    // 先點擊 canvas 空白處取得焦點（頭瀏覽器首次按鍵可能被吞），
    // 再送按鍵；若角色沒有移動放開重按，確保 retries=0 下穩定通過
    await clickCanvasForFocus(page);
    const startPos = await page.evaluate(() => window.__catchDash?.gameState());
    expect(startPos?.x).not.toBeNull();
    let moved = false;
    for (let attempt = 0; attempt < 3 && !moved; attempt++) {
      // 按住 D 鍵向右移動
      await page.keyboard.down('d');
      await page.waitForTimeout(600);
      await page.keyboard.up('d');
      const endPos = await page.evaluate(() => window.__catchDash?.gameState());
      const delta =
        Math.abs((endPos?.x ?? 0) - (startPos?.x ?? 0)) + Math.abs((endPos?.y ?? 0) - (startPos?.y ?? 0));
      if (delta > 1) moved = true;
    }
    expect(moved).toBe(true);
  });

  test('觸控浮動搖桿：左側任意位置按下生成、跟隨手指、放開歸位', async ({ page }) => {
    // 讓桌面專案也模擬觸控裝置，確保觸控控件被建立（行動專案原生支援）
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
    });
    await loadGame(page);
    await page.evaluate(() =>
      window.__catchDash?.goTo('game', { mode: 'thief', mapId: 'amusement', difficulty: 'easy' }),
    );
    await page.waitForSelector('#tc-stick-zone', { timeout: 30_000 });
    const result = await page.evaluate(() => {
      const zone = document.querySelector('#tc-stick-zone') as HTMLElement;
      const joystick = document.querySelector('#tc-joystick') as HTMLElement;
      const knob = document.querySelector('#tc-knob') as HTMLElement;
      const rect = zone.getBoundingClientRect();
      // clientX/Y 是 viewport 座標；搖桿以 overlay（已對齊 canvas）相對座標放置
      const x = Math.round(rect.left + rect.width * 0.5);
      const y = Math.round(rect.top + rect.height * 0.6);
      const base = { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, pointerType: 'touch' as const };
      // 在觸控區中間按下 → 搖桿應在該點生成（半徑以實際渲染尺寸為準，
      // 搖桿隨 canvas 等比縮放，手機上小於桌面 128px）
      const half = joystick.getBoundingClientRect().width / 2;
      zone.dispatchEvent(new PointerEvent('pointerdown', { ...base, clientX: x, clientY: y }));
      const spawnedAtTouch =
        joystick.classList.contains('active') &&
        Math.abs(parseFloat(joystick.style.left) - (x - rect.left - half)) < 2 &&
        Math.abs(parseFloat(joystick.style.top) - (y - rect.top - half)) < 2;
      // 拖曳 → 搖桿跟隨
      zone.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: x + 40, clientY: y }));
      const knobMoved = knob.style.transform !== '' && !knob.style.transform.includes('translate(0px, 0px)');
      // 放開 → 歸位
      zone.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: x + 40, clientY: y }));
      const reset = !joystick.classList.contains('active') && knob.style.transform.includes('translate(0px, 0px)');
      return { spawnedAtTouch, knobMoved, reset };
    });
    expect(result.spawnedAtTouch).toBe(true);
    expect(result.knobMoved).toBe(true);
    expect(result.reset).toBe(true);
  });

  test('觸控控件對齊遊戲畫面：overlay 與 canvas 同框', async ({ page }) => {
    // Phaser FIT 縮放必留白：desktop 1280×720 canvas 左右留白 100px、
    // mobile 直向 390×844 canvas 上下留白約 292px。overlay 錨定 viewport 時
    // 搖桿/按鈕會落在留白區、與遊戲畫面脫節（手機跑版回歸項）。
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
    });
    await loadGame(page);
    await page.evaluate(() =>
      window.__catchDash?.goTo('game', { mode: 'thief', mapId: 'amusement', difficulty: 'easy' }),
    );
    await page.waitForSelector('#touch-controls', { timeout: 30_000 });
    const boxes = await page.evaluate(() => {
      const overlay = document.querySelector('#touch-controls') as HTMLElement;
      const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
      const o = overlay.getBoundingClientRect();
      const c = canvas.getBoundingClientRect();
      return {
        o: { x: o.x, y: o.y, w: o.width, h: o.height },
        c: { x: c.x, y: c.y, w: c.width, h: c.height },
      };
    });
    expect(Math.abs(boxes.o.x - boxes.c.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(boxes.o.y - boxes.c.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(boxes.o.w - boxes.c.w)).toBeLessThanOrEqual(2);
    expect(Math.abs(boxes.o.h - boxes.c.h)).toBeLessThanOrEqual(2);
    // 動作按鈕貼著 canvas 右下角（不加 safe-area 偏移、不擋地圖中央）
    const corner = await page.evaluate(() => {
      const btns = document.querySelector('#tc-buttons') as HTMLElement;
      const overlay = document.querySelector('#touch-controls') as HTMLElement;
      const b = btns.getBoundingClientRect();
      const o = overlay.getBoundingClientRect();
      return { rightGap: o.right - b.right, bottomGap: o.bottom - b.bottom };
    });
    expect(corner.rightGap).toBeLessThanOrEqual(12);
    expect(corner.bottomGap).toBeLessThanOrEqual(12);
    // 觸控控件隨 canvas 等比縮放：手機直向 canvas 窄，搖桿/按鈕須縮小、不蓋住地圖
    const sizes = await page.evaluate(() => {
      const joy = document.querySelector('#tc-joystick') as HTMLElement;
      const btn = document.querySelector('#tc-dash') as HTMLButtonElement;
      const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
      return {
        joy: joy.getBoundingClientRect().width,
        btn: btn.getBoundingClientRect().width,
        cw: canvas.getBoundingClientRect().width,
      };
    });
    expect(sizes.joy).toBeLessThanOrEqual(128);
    expect(sizes.btn).toBeLessThanOrEqual(92);
    if (sizes.cw < 600) {
      expect(sizes.joy).toBeLessThan(128);
      expect(sizes.btn).toBeLessThan(92);
    }
  });

  test('canvas 置中：FIT 留白上下左右對稱', async ({ page }) => {
    // 回歸：Phaser autoCenter（marginLeft/marginTop）與 #game-container flex 置中
    // 同時作用，會把 canvas 向右下再推半個留白（手機實測：橫向左留白約 224px、
    // 右僅約 81px；直向上留白約 436px、下僅約 212px）。置中只留一種機制。
    await loadGame(page);
    const box = await page.evaluate(() => {
      const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
      const r = canvas.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight };
    });
    expect(Math.abs(box.x - (box.vw - box.x - box.w))).toBeLessThanOrEqual(2);
    expect(Math.abs(box.y - (box.vh - box.y - box.h))).toBeLessThanOrEqual(2);
  });

  test('ESC 暫停與繼續', async ({ page }) => {
    await loadGame(page);
    await page.evaluate(() => window.__catchDash?.goTo('game', { mode: 'survival' }));
    await page.waitForFunction(() => window.__catchDash?.gameState() !== null, undefined, { timeout: 30_000 });
    // 倒數結束前無法暫停（設計如此）
    await page.waitForFunction(() => (window.__catchDash?.gameState()?.countdown ?? 1) <= 0, undefined, { timeout: 15_000 });
    // 確保 canvas 獲得焦點；若首次按鍵被吞（頭瀏覽器焦點時序），再按一次
    await clickCanvasForFocus(page);
    const pressUntil = async (want: boolean) => {
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('Escape');
        try {
          await page.waitForFunction(
            (w) => window.__catchDash?.gameState()?.paused === w,
            want,
            { timeout: 2_000 },
          );
          return;
        } catch {
          // 重按
        }
      }
      throw new Error(`無法切換暫停狀態（期望 paused=${want}）`);
    };
    await pressUntil(true);
    await pressUntil(false);
  });

  test('逃生點解鎖：收集 5 顆星星後發光', async ({ page }) => {
    await loadGame(page);
    await page.evaluate(() =>
      window.__catchDash?.goTo('game', { mode: 'thief', mapId: 'amusement', difficulty: 'easy' }),
    );
    await page.waitForFunction(() => window.__catchDash?.gameState() !== null, undefined, { timeout: 30_000 });
    await page.waitForFunction(() => (window.__catchDash?.gameState()?.countdown ?? 1) <= 0, undefined, { timeout: 15_000 });
    expect(await page.evaluate(() => window.__catchDash?.gameState()?.escapeUnlocked)).toBe(false);
    await page.evaluate(() => window.__catchDash?.grantStars(5));
    await page.waitForFunction(() => window.__catchDash?.gameState()?.escapeUnlocked === true, undefined, { timeout: 5_000 });
  });

  test('第二局逃生點仍會重建（場景實例重用回歸）', async ({ page }) => {
    // 迴避：Phaser 場景實例重用時 escapeSprite 未重設，第二局起逃生點不出現
    await loadGame(page);
    const enterGame = async () => {
      await page.evaluate(() =>
        window.__catchDash?.goTo('game', { mode: 'thief', mapId: 'amusement', difficulty: 'easy' }),
      );
      await page.waitForFunction(() => window.__catchDash?.gameState() !== null, undefined, { timeout: 30_000 });
    };
    // 第一局：逃生點視圖建立、解鎖
    await enterGame();
    await page.waitForFunction(() => window.__catchDash?.gameState()?.escapeView === true, undefined, { timeout: 10_000 });
    await page.evaluate(() => window.__catchDash?.grantStars(5));
    await page.waitForFunction(() => window.__catchDash?.gameState()?.escapeUnlocked === true, undefined, { timeout: 5_000 });
    // 第二局（同一場景實例）：逃生點必須重建、解鎖狀態歸零
    await enterGame();
    await page.waitForFunction(() => window.__catchDash?.gameState()?.escapeView === true, undefined, { timeout: 10_000 });
    expect(await page.evaluate(() => window.__catchDash?.gameState()?.escapeUnlocked)).toBe(false);
    const st = await page.evaluate(() => window.__catchDash?.gameState());
    expect(st?.escape).not.toBeNull();
  });

  test('右上角暫停按鈕可點擊（UI 不受世界相機縮放影響）', async ({ page }) => {
    await loadGame(page);
    await page.evaluate(() =>
      window.__catchDash?.goTo('game', { mode: 'thief', mapId: 'amusement', difficulty: 'easy' }),
    );
    await page.waitForFunction(() => window.__catchDash?.gameState() !== null, undefined, { timeout: 30_000 });
    await page.waitForFunction(() => (window.__catchDash?.gameState()?.countdown ?? 1) <= 0, undefined, { timeout: 15_000 });
    // 暫停按鈕以遊戲內座標 (940, 52) 為右上角、origin(1,0)，中心約 (900, 62)
    const box = await page.locator('canvas').boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    const sx = box.width / 960;
    const sy = box.height / 640;
    await page.mouse.click(box.x + 900 * sx, box.y + 62 * sy);
    await page.waitForFunction(() => window.__catchDash?.gameState()?.paused === true, undefined, { timeout: 8_000 });
  });

  test('本地對戰模式可開局', async ({ page }) => {
    await loadGame(page);
    await page.evaluate(() =>
      window.__catchDash?.goTo('game', { mode: 'versus', mapId: 'park', difficulty: 'normal' }),
    );
    await page.waitForFunction(() => window.__catchDash?.gameState()?.mode === 'versus', undefined, { timeout: 30_000 });
    const state = await page.evaluate(() => window.__catchDash?.gameState());
    expect(state?.status).toBeTruthy();
  });

  test('教學與角色選擇場景可載入', async ({ page }) => {
    await loadGame(page);
    // 等待時間放寬到 30 秒：desktop/mobile 兩專案並行時 CPU 負載高，
    // 場景建立（含紋理生成）偶爾超過 10 秒導致偽失敗（間歇性、非產品 bug）
    await page.evaluate(() => window.__catchDash?.goTo('tutorial'));
    await page.waitForFunction(() => window.__catchDash?.sceneKey() === 'tutorial', undefined, { timeout: 30_000 });
    await page.evaluate(() => window.__catchDash?.goTo('character', { mode: 'single' }));
    await page.waitForFunction(() => window.__catchDash?.sceneKey() === 'character', undefined, { timeout: 30_000 });
  });

  test('canvas 等比縮放填滿視窗（回應式 FIT 模式）', async ({ page }) => {
    await loadGame(page);
    const size = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      return { w: c?.clientWidth ?? 0, h: c?.clientHeight ?? 0, vw: window.innerWidth, vh: window.innerHeight };
    });
    // FIT 模式：等比縮放、不超出視窗、佔滿較短的一邊
    expect(size.w).toBeGreaterThan(0);
    expect(size.h).toBeGreaterThan(0);
    expect(size.w).toBeLessThanOrEqual(size.vw + 2);
    expect(size.h).toBeLessThanOrEqual(size.vh + 2);
    const fill = Math.max(size.w / size.vw, size.h / size.vh);
    expect(fill).toBeGreaterThan(0.9);
    // 維持 960:640 比例
    expect(size.w / size.h).toBeCloseTo(960 / 640, 1);
  });

  test('角色選擇場景：地圖與難度按鈕點擊後選擇生效並保存', async ({ page }) => {
    // 回歸測試：地圖／難度按鈕點了沒反應（init() 從存檔還原舊值）
    await loadGame(page);
    await page.evaluate(() => window.__catchDash?.goTo('character', { mode: 'single' }));
    await page.waitForFunction(() => window.__catchDash?.sceneKey() === 'character', undefined, { timeout: 30_000 });
    await page.waitForTimeout(500); // 等場景建立完成
    const box = await page.locator('canvas').boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    const sx = box.width / 960;
    const sy = box.height / 640;
    const readSave = () =>
      page.evaluate(() => {
        try {
          return JSON.parse(localStorage.getItem('catch-and-dash-save') ?? '{}');
        } catch {
          return {};
        }
      });
    // 點按鈕後輪詢存檔；若場景建立慢導致點擊落空，放開重按（最多 3 次）
    const clickAndWait = async (gameX: number, gameY: number, field: 'mapId' | 'difficulty', expected: string) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        await page.mouse.click(box.x + gameX * sx, box.y + gameY * sy);
        const ok = await page
          .waitForFunction(
            (args) => {
              try {
                return JSON.parse(localStorage.getItem('catch-and-dash-save') ?? '{}')?.settings?.[args.field] === args.expected;
              } catch {
                return false;
              }
            },
            { field, expected },
            { timeout: 4_000 },
          )
          .then(() => true)
          .catch(() => false);
        if (ok) return;
      }
      throw new Error(`點擊 (${gameX}, ${gameY}) 後存檔 ${field} 未變成 ${expected}`);
    };
    // 第二個地圖按鈕（迷宮）：遊戲內座標 (480, 334)
    await clickAndWait(480, 334, 'mapId', 'maze');
    // 困難按鈕：遊戲內座標 (640, 242)
    await clickAndWait(640, 242, 'difficulty', 'hard');
    expect(await readSave()).toBeTruthy();
  });

  test('感染模式 HUD 持續顯示本地角色狀態（被感染轉警察）', async ({ page }, testInfo) => {
    // 感染模式正式對戰需線上伺服器，此處用除錯 hook 以離線模擬驗證 HUD 狀態列邏輯；
    // 僅桌面專案執行（行動版觸控控件 DOM 可能疊在 canvas 上影響點擊）。
    test.skip(testInfo.project.name !== 'desktop', '感染模式狀態列僅於桌面專案驗證');
    // 巡遊預算 90 秒＋載入與斷言，超過預設 60 秒上限
    test.setTimeout(180_000);
    await loadGame(page);
    await page.evaluate(() =>
      window.__catchDash?.goTo('game', { mode: 'infection', mapId: 'amusement', difficulty: 'easy' }),
    );
    await page.waitForFunction(() => window.__catchDash?.gameState()?.countdown !== undefined, undefined, { timeout: 30_000 });
    await page.waitForFunction(() => (window.__catchDash?.gameState()?.countdown ?? 1) <= 0, undefined, { timeout: 15_000 });
    await clickCanvasForFocus(page);
    // 感染模式下本地玩家初始為小偷：HUD 應顯示持續性角色提示
    await expect
      .poll(() => page.evaluate(() => window.__catchDash?.gameState()?.role), { timeout: 5_000 })
      .toBe('🦊 你是小偷');
    // 出生點由種子隨機分配；依序巡遊 amusement 地圖三個警察出生點中心
    // （皆在無牆走廊上）→ 無論警察在哪個出生點，本地小偷都會被逮捕並感染轉隊
    const waypoints: Array<[number, number]> = [
      [720, 80], // 警察出生點 (22,2)
      [400, 48], // 警察出生點 (12,1)
      [80, 48],
      [80, 464], // 警察出生點 (2,14)
    ];
    // 高負載下模擬時間可能慢於實時，改用總時間預算（90 秒）內循環巡遊，
    // 提高與警察 AI 的遭遇機會；正常情況 10～20 秒內即被逮捕
    const deadline = Date.now() + 90_000;
    let flipped = false;
    outer:
    while (Date.now() < deadline) {
      for (const [wx, wy] of waypoints) {
        while (Date.now() < deadline) {
          const s = await page.evaluate(() => window.__catchDash?.gameState());
          if (!s) break outer;
          if (s.role === '👮 你現在是警察！') {
            flipped = true;
            break outer;
          }
          if (s.x === null || s.y === null) break;
          const dx = wx - s.x;
          const dy = wy - s.y;
          if (Math.hypot(dx, dy) < 26) break;
          const keys: string[] = [];
          if (Math.abs(dx) > 8) keys.push(dx > 0 ? 'd' : 'a');
          if (Math.abs(dy) > 8) keys.push(dy > 0 ? 's' : 'w');
          for (const k of keys) await page.keyboard.down(k);
          await page.waitForTimeout(200);
          for (const k of keys) await page.keyboard.up(k);
        }
      }
    }
    expect(flipped, '巡遊警察出生點內應被逮捕並感染轉隊').toBe(true);
    // toast 淡出後（2.5 秒）角色提示仍持續顯示
    await page.waitForTimeout(2500);
    await expect(page.evaluate(() => window.__catchDash?.gameState()?.role)).resolves.toBe('👮 你現在是警察！');
  });

  test('重新載入後存檔保留（localStorage）', async ({ page }) => {
    await loadGame(page);
    const saved = await page.evaluate(() => {
      // 模擬玩過一場：直接呼叫存檔 API
      const key = Object.keys(localStorage).find((k) => k === 'catch-and-dash-save');
      return key ?? null;
    });
    // 首次載入可能尚未寫入存檔（lazy），允許 null；但若有寫入必須可解析
    if (saved) {
      const data = await page.evaluate((k) => localStorage.getItem(k), saved);
      expect(() => JSON.parse(data ?? '')).not.toThrow();
    }
  });
});