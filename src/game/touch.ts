/**
 * 手機觸控操作：浮動虛擬搖桿 + 兩個大按鈕（衝刺、道具）。
 * 以 DOM overlay 實作，可靠且易於無障礙操作。
 *
 * 搖桿為浮動式：在畫面左側 55% 任意位置按下就在該點生成搖桿，
 * 跟隨手指拖曳；左下角常駐半透明搖桿僅為位置提示。
 * 右側按鈕為獨立元素，多點觸控互不干擾（邊走邊按衝刺）。
 */

export interface TouchState {
  mx: number;
  my: number;
  dash: boolean;
  useItem: boolean;
}

export const touchState: TouchState = { mx: 0, my: 0, dash: false, useItem: false };

let container: HTMLDivElement | null = null;

/** 對齊 canvas 的監聽清理函式（resize/orientationchange/ResizeObserver）。 */
let overlayCleanup: (() => void) | null = null;

export function isTouchDevice(): boolean {
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

export function showTouchControls(): void {
  if (container) return;
  container = document.createElement('div');
  container.id = 'touch-controls';
  container.innerHTML = `
    <div id="tc-stick-zone" aria-hidden="true"></div>
    <div id="tc-joystick"><div id="tc-knob"></div></div>
    <div id="tc-buttons">
      <button id="tc-dash" aria-label="衝刺">衝刺</button>
      <button id="tc-item" aria-label="使用道具">道具</button>
    </div>
  `;
  document.body.appendChild(container);
  const el = container;

  /**
   * 觸控 overlay 對齊遊戲畫面：Phaser 以 Scale.FIT 等比縮放，canvas 在手機上
   * 必有留白（直向：上下大留白；橫向：左右留白）。overlay 若錨定整個 viewport，
   * 搖桿提示與動作按鈕會落在留白區、與遊戲畫面脫節（手機跑版）。
   * 改為跟著 canvas 的實際顯示框走，resize／轉向／canvas 尺寸變化時重對。
   */
  const syncOverlay = () => {
    const canvas = document.querySelector('#game-container canvas');
    if (!canvas) return;
    const r = canvas.getBoundingClientRect();
    el.style.left = `${r.left}px`;
    el.style.top = `${r.top}px`;
    el.style.width = `${r.width}px`;
    el.style.height = `${r.height}px`;
    // 觸控控件隨 canvas 等比縮放：手機上 canvas 小，固定 128/92px 會蓋住地圖。
    // 上限 1（桌面不放大）；下限由 CSS max() 保證可點擊尺寸。
    el.style.setProperty('--tc-scale', String(Math.min(1, r.width / 960)));
  };
  syncOverlay();
  requestAnimationFrame(syncOverlay);
  const observer = new ResizeObserver(syncOverlay);
  const canvas = document.querySelector('#game-container canvas');
  if (canvas) observer.observe(canvas);
  window.addEventListener('resize', syncOverlay);
  window.addEventListener('orientationchange', syncOverlay);
  overlayCleanup = () => {
    observer.disconnect();
    window.removeEventListener('resize', syncOverlay);
    window.removeEventListener('orientationchange', syncOverlay);
  };

  const zone = container.querySelector('#tc-stick-zone') as HTMLDivElement;
  const joystick = container.querySelector('#tc-joystick') as HTMLDivElement;
  const knob = container.querySelector('#tc-knob') as HTMLDivElement;
  let joyRadius = 48;
  let activePointer: number | null = null;
  let cx = 0;
  let cy = 0;

  const setKnob = (dx: number, dy: number) => {
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  /** 搖桿底座移到手指按下的位置（浮動式）。 */
  const placeJoystick = (x: number, y: number) => {
    // 搖桿尺寸隨 canvas 等比縮放（見 --tc-scale），半徑以實際渲染尺寸為準
    const half = joystick.getBoundingClientRect().width / 2;
    joyRadius = half * 0.75;
    joystick.style.left = `${x - half}px`;
    joystick.style.top = `${y - half}px`;
    joystick.style.bottom = 'auto';
    joystick.classList.add('active');
  };

  const resetJoystick = () => {
    joystick.classList.remove('active');
    joystick.style.left = '';
    joystick.style.top = '';
    joystick.style.bottom = '';
    setKnob(0, 0);
  };

  zone.addEventListener('pointerdown', (e) => {
    if (activePointer !== null) return; // already steering
    activePointer = e.pointerId;
    cx = e.clientX;
    cy = e.clientY;
    try {
      zone.setPointerCapture(e.pointerId);
    } catch {
      // 合成事件（測試）或舊瀏覽器可能不支援捕獲，不影響功能
    }
    // 搖桿以容器相對座標放置（overlay 已對齊 canvas 顯示框；
    // clientX/Y 是 viewport 座標，須扣掉 overlay 原點）
    const r = el.getBoundingClientRect();
    placeJoystick(e.clientX - r.left, e.clientY - r.top);
    e.preventDefault();
  });

  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activePointer) return;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > joyRadius) {
      dx = (dx / len) * joyRadius;
      dy = (dy / len) * joyRadius;
    }
    setKnob(dx, dy);
    const dead = 8;
    if (Math.hypot(dx, dy) > dead) {
      touchState.mx = dx / joyRadius;
      touchState.my = dy / joyRadius;
    } else {
      touchState.mx = 0;
      touchState.my = 0;
    }
    e.preventDefault();
  });

  const endPointer = (e: PointerEvent) => {
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    touchState.mx = 0;
    touchState.my = 0;
    resetJoystick();
  };
  zone.addEventListener('pointerup', endPointer);
  zone.addEventListener('pointercancel', endPointer);

  const dashBtn = container.querySelector('#tc-dash') as HTMLButtonElement;
  const itemBtn = container.querySelector('#tc-item') as HTMLButtonElement;
  dashBtn.addEventListener('pointerdown', (e) => {
    touchState.dash = true;
    e.preventDefault();
  });
  itemBtn.addEventListener('pointerdown', (e) => {
    touchState.useItem = true;
    e.preventDefault();
  });
}

export function hideTouchControls(): void {
  overlayCleanup?.();
  overlayCleanup = null;
  if (container) {
    container.remove();
    container = null;
  }
  touchState.mx = 0;
  touchState.my = 0;
  touchState.dash = false;
  touchState.useItem = false;
}

/** GameScene 每幀讀取後清除一次性輸入。 */
export function consumeTouch(): { mx: number; my: number; dash: boolean; useItem: boolean } {
  const snap = { ...touchState };
  touchState.dash = false;
  touchState.useItem = false;
  return snap;
}
