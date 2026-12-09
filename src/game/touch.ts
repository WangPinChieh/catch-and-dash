/**
 * 手機觸控操作：虛擬搖桿 + 兩個大按鈕（衝刺、道具）。
 * 以 DOM overlay 實作，可靠且易於無障礙操作。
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
    <div id="tc-joystick"><div id="tc-knob"></div></div>
    <div id="tc-buttons">
      <button id="tc-dash" aria-label="衝刺">衝刺</button>
      <button id="tc-item" aria-label="使用道具">道具</button>
    </div>
  `;
  document.body.appendChild(container);

  const joystick = container.querySelector('#tc-joystick') as HTMLDivElement;
  const knob = container.querySelector('#tc-knob') as HTMLDivElement;
  const radius = 48;
  let activePointer: number | null = null;
  let cx = 0;
  let cy = 0;

  const setKnob = (dx: number, dy: number) => {
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  joystick.addEventListener('pointerdown', (e) => {
    activePointer = e.pointerId;
    const rect = joystick.getBoundingClientRect();
    cx = rect.left + rect.width / 2;
    cy = rect.top + rect.height / 2;
    joystick.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  joystick.addEventListener('pointermove', (e) => {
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
    setKnob(0, 0);
  };
  joystick.addEventListener('pointerup', endPointer);
  joystick.addEventListener('pointercancel', endPointer);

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

/** GameScene 每帧讀取后清除一次性输入。 */
export function consumeTouch(): { mx: number; my: number; dash: boolean; useItem: boolean } {
  const snap = { ...touchState };
  touchState.dash = false;
  touchState.useItem = false;
  return snap;
}