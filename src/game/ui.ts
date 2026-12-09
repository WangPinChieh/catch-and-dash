import type Phaser from 'phaser';

/** 共用 UI 小工具：按鈕、面板、標題文字。 */

export interface ButtonOptions {
  label: string;
  onClick: () => void;
  width?: number;
  color?: number;
  fontSize?: number;
  scene: Phaser.Scene;
  x: number;
  y: number;
}

export function makeButton(opts: ButtonOptions): Phaser.GameObjects.Container {
  const { scene } = opts;
  const w = opts.width ?? 220;
  const h = 52;
  const bg = scene.add.rectangle(0, 0, w, h, opts.color ?? 0x457b9d).setInteractive({ useHandCursor: true });
  bg.setStrokeStyle(3, 0xffffff, 0.9);
  const label = scene.add
    .text(0, 0, opts.label, {
      fontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif',
      fontSize: `${opts.fontSize ?? 22}px`,
      color: '#ffffff',
      fontStyle: 'bold',
    })
    .setOrigin(0.5);
  const container = scene.add.container(opts.x, opts.y, [bg, label]);
  container.setSize(w, h);
  bg.on('pointerover', () => bg.setFillStyle(0x5a9bd5));
  bg.on('pointerout', () => bg.setFillStyle(opts.color ?? 0x457b9d));
  bg.on('pointerdown', () => {
    bg.setScale(0.95);
  });
  bg.on('pointerup', () => {
    bg.setScale(1);
    opts.onClick();
  });
  return container;
}

export function makePanel(scene: Phaser.Scene, x: number, y: number, w: number, h: number, color = 0x1d3557): Phaser.GameObjects.Rectangle {
  const panel = scene.add.rectangle(x, y, w, h, color, 0.95);
  panel.setStrokeStyle(4, 0xf1faee);
  return panel;
}

export function makeTitle(scene: Phaser.Scene, x: number, y: number, text: string, size = 40): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text, {
      fontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif',
      fontSize: `${size}px`,
      color: '#ffffff',
      fontStyle: 'bold',
      stroke: '#1d3557',
      strokeThickness: 6,
    })
    .setOrigin(0.5);
}

export const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';

export function makeText(scene: Phaser.Scene, x: number, y: number, text: string, size = 18, color = '#ffffff'): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text, {
      fontFamily: FONT,
      fontSize: `${size}px`,
      color,
      align: 'center',
      wordWrap: { width: 640 },
    })
    .setOrigin(0.5);
}