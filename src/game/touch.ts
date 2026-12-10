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

  const zone = container.querySelector('#tc-stick-zone') as HTMLDivElement;
  const joystick = container.querySelector('#tc-joystick') as HTMLDivElement;
  const knob = container.querySelector('#tc-knob') as HTMLDivElement;
  const radius = 48;
  let activePointer: number | null = null;
  let cx = 0;
  let cy = 0;

  const setKnob = (dx: number, dy: number) => {
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  /** 搖桿底座移到手指按下的位置（浮動式）。 */
  const placeJoystick = (x: number, y: number) => {
    joystick.style.left = `${x - 64}px`;
    joystick.style.top = `${y - 64}px`;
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
    placeJoystick(cx, cy);
    e.preventDefault();
  });

  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activePointer) return;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > radius) {
      dx = (dx / len) * radius;
      dy = (dy / len) * radius;
    }
    setKnob(dx, dy);
    const dead = 8;
    if (Math.hypot(dx, dy) > dead) {
      touchState.mx = dx / radius;
      touchState.my = dy / radius;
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
