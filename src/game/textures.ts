import Phaser from 'phaser';

/**
 * 程序化生成所有遊戲素材（糖果、星星、泡泡、卡通角色），
 * 無外部素材、無授權問題，風格一致且可愛。
 */

export const CHAR_COLORS = [0xff8fab, 0xffd166, 0x8ecae6, 0xbdb2ff];
export const CHAR_NAMES = ['粉粉', '黃黃', '藍藍', '紫色'];
export const HAT_COLORS: Record<string, number> = {
  red: 0xe63946,
  blue: 0x457b9d,
  green: 0x2a9d8f,
  yellow: 0xf4a261,
  purple: 0x9b5de5,
  orange: 0xfb8500,
};

function gfx(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
  return scene.add.graphics();
}

export function generateTextures(scene: Phaser.Scene): void {
  const g = gfx(scene);

  // 地板（淺綠草地 + 點點）
  g.clear();
  g.fillStyle(0xa8dadc);
  g.fillRect(0, 0, 32, 32);
  g.fillStyle(0x9ccfd2);
  g.fillCircle(8, 8, 2);
  g.fillCircle(24, 20, 2);
  g.fillCircle(14, 26, 1.5);
  g.generateTexture('tile-floor', 32, 32);

  // 牆壁（糖果粉紅方塊）
  g.clear();
  g.fillStyle(0xf28cb1);
  g.fillRoundedRect(0, 0, 32, 32, 6);
  g.fillStyle(0xf7b3cd);
  g.fillRoundedRect(3, 3, 26, 12, 4);
  g.lineStyle(2, 0xd96ea0);
  g.strokeRoundedRect(1, 1, 30, 30, 6);
  g.generateTexture('tile-wall', 32, 32);

  // 草叢（深綠圓潤）
  g.clear();
  g.fillStyle(0x57cc99);
  g.fillCircle(10, 20, 9);
  g.fillCircle(22, 20, 9);
  g.fillCircle(16, 12, 10);
  g.fillStyle(0x7ad9b0);
  g.fillCircle(13, 12, 5);
  g.generateTexture('tile-bush', 32, 32);

  // 星星
  g.clear();
  g.fillStyle(0xffd60a);
  drawStar(g, 16, 16, 14, 6, 5);
  g.lineStyle(2, 0xe0a800);
  g.strokePath();
  g.fillStyle(0xfff3b0);
  g.fillCircle(13, 13, 3);
  g.generateTexture('star', 32, 32);

  // 逃生點（家/門）
  g.clear();
  g.fillStyle(0x80ed99);
  g.fillRoundedRect(4, 8, 24, 22, 4);
  g.fillStyle(0x38b000);
  g.fillTriangle(2, 10, 16, 0, 30, 10);
  g.fillStyle(0x2b9348);
  g.fillRoundedRect(12, 18, 8, 12, 2);
  g.generateTexture('escape', 32, 32);

  // 監牢
  g.clear();
  g.fillStyle(0x6c757d);
  g.fillRoundedRect(2, 2, 28, 28, 4);
  g.lineStyle(3, 0x495057);
  for (let x = 8; x <= 24; x += 8) {
    g.lineBetween(x, 4, x, 28);
  }
  g.generateTexture('jail', 32, 32);

  // 道具：香蕉皮
  g.clear();
  g.fillStyle(0xffe066);
  g.fillEllipse(16, 18, 22, 10);
  g.fillTriangle(6, 16, 2, 8, 12, 14);
  g.fillTriangle(26, 16, 30, 8, 20, 14);
  g.fillStyle(0xe6b400);
  g.fillCircle(16, 18, 3);
  g.generateTexture('item-banana', 32, 32);

  // 道具：泡泡
  g.clear();
  g.lineStyle(3, 0x90e0ef);
  g.strokeCircle(16, 16, 12);
  g.fillStyle(0xcaf0f8, 0.6);
  g.fillCircle(16, 16, 11);
  g.fillStyle(0xffffff);
  g.fillCircle(11, 11, 3);
  g.generateTexture('item-bubble', 32, 32);

  // 道具：加速鞋
  g.clear();
  g.fillStyle(0xef476f);
  g.fillRoundedRect(4, 12, 20, 12, 5);
  g.fillStyle(0xffffff);
  g.fillRoundedRect(4, 20, 24, 6, 3);
  g.lineStyle(2, 0xffd166);
  g.lineBetween(24, 8, 30, 8);
  g.lineBetween(22, 4, 28, 4);
  g.generateTexture('item-shoes', 32, 32);

  // 角色（依索引 + 隊伍 + 帽子）
  for (let i = 0; i < CHAR_COLORS.length; i++) {
    generateCharacter(g, `char-${i}-thief`, CHAR_COLORS[i] as number, false, null);
    generateCharacter(g, `char-${i}-police`, CHAR_COLORS[i] as number, true, null);
    for (const [hat, color] of Object.entries(HAT_COLORS)) {
      generateCharacter(g, `char-${i}-thief-${hat}`, CHAR_COLORS[i] as number, false, color);
      generateCharacter(g, `char-${i}-police-${hat}`, CHAR_COLORS[i] as number, true, color);
    }
  }

  // 小圖示
  g.clear();
  g.fillStyle(0x457b9d);
  g.fillRoundedRect(2, 6, 20, 12, 4);
  g.fillStyle(0xffd60a);
  drawStar(g, 12, 12, 5, 2, 5);
  g.generateTexture('icon-police', 24, 24);

  g.clear();
  g.fillStyle(0x9b5de5);
  g.fillRoundedRect(2, 6, 20, 12, 4);
  g.fillStyle(0x222222);
  g.fillRoundedRect(5, 10, 14, 5, 2);
  g.generateTexture('icon-thief', 24, 24);

  g.destroy();
}

function generateCharacter(
  g: Phaser.GameObjects.Graphics,
  key: string,
  bodyColor: number,
  isPolice: boolean,
  hatColor: number | null,
): void {
  g.clear();
  // 身體
  g.fillStyle(bodyColor);
  g.fillCircle(16, 22, 13);
  g.lineStyle(2, 0x333333, 0.35);
  g.strokeCircle(16, 22, 13);
  // 眼睛
  g.fillStyle(0xffffff);
  g.fillCircle(11, 20, 4);
  g.fillCircle(21, 20, 4);
  g.fillStyle(0x222222);
  g.fillCircle(12, 20, 2);
  g.fillCircle(22, 20, 2);
  // 嘴巴（微笑）
  g.lineStyle(2, 0x222222);
  g.beginPath();
  g.arc(16, 25, 4, Phaser.Math.DegToRad(20), Phaser.Math.DegToRad(160));
  g.strokePath();

  if (isPolice) {
    // 警察帽
    g.fillStyle(0x1d3557);
    g.fillRoundedRect(7, 4, 18, 7, 3);
    g.fillStyle(0x457b9d);
    g.fillRoundedRect(5, 9, 22, 4, 2);
    g.fillStyle(0xffd60a);
    g.fillCircle(16, 7, 3);
  } else if (hatColor === null) {
    // 小偷條纹帽 + 眼罩
    g.fillStyle(0x333333);
    g.fillRoundedRect(7, 12, 18, 5, 2);
    g.fillStyle(0x444444);
    g.fillRoundedRect(6, 5, 20, 7, 3);
    g.fillStyle(0xcccccc);
    g.fillRect(6, 8, 20, 2);
  } else {
    // 小偷條纹帽
    g.fillStyle(0x333333);
    g.fillRoundedRect(7, 12, 18, 5, 2);
  }
  if (hatColor !== null) {
    // 成就帽子（非能力型獎勵）
    g.fillStyle(hatColor);
    g.fillTriangle(16, 0, 7, 9, 25, 9);
    g.fillStyle(0xffffff);
    g.fillCircle(16, 3, 2);
  }
  g.generateTexture(key, 32, 36);
}

function drawStar(g: Phaser.GameObjects.Graphics, cx: number, cy: number, outer: number, inner: number, points: number): void {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI / points) * i - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fillPath();
}