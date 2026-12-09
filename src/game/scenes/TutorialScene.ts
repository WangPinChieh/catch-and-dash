import Phaser from 'phaser';
import { makeButton, makeText, makeTitle, FONT } from '../ui.ts';
import { sound } from '../../audio/sound.ts';

/** 操作說明：圖文並用、適合小朋友閱讀。 */
export class TutorialScene extends Phaser.Scene {
  constructor() {
    super('tutorial');
  }

  create(): void {
    const { width } = this.scale;
    this.cameras.main.setBackgroundColor('#a8dadc');

    makeTitle(this, width / 2, 50, '📖 怎麼玩？', 36);

    const lines: { icon: string; text: string }[] = [
      { icon: '🎯', text: '你是小偷：收集 5 顆星星，再跑到發光的家就能過關！' },
      { icon: '👮', text: '你是警察：碰到小偷就把他抓住，別讓他逃走！' },
      { icon: '🏃', text: '按空白鍵（或按「衝刺」按鈕）可以跑得快一點，但要休息一下下。' },
      { icon: '🍌', text: '香蕉皮會讓人滑倒變慢；泡泡會擋住視線；加速鞋跑得更快！' },
      { icon: '🌿', text: '躲進草叢，警察就不容易看到你。' },
      { icon: '⏱️', text: '時間結束前如果没人逃出去，就是警察贏！' },
    ];

    let y = 110;
    for (const line of lines) {
      const t = this.add.text(width / 2, y, `${line.icon}  ${line.text}`, {
        fontFamily: FONT,
        fontSize: '18px',
        color: '#1d3557',
        align: 'center',
        wordWrap: { width: Math.min(640, width - 40) },
      });
      t.setOrigin(0.5, 0);
      y += 62;
    }

    makeText(this, width / 2, y + 6, '—— 電腦操作 ——', 18, '#1d3557');
    makeText(
      this,
      width / 2,
      y + 44,
      '玩家1：W A S D 移動、空白鍵 衝刺、E 使用道具\n玩家2（本機雙人对戰）：方向鍵 移動、Enter 衝刺、右 Shift 使用道具\n手機：左下角摇杆移動，右下角兩顆大按鈕',
      16,
      '#333',
    );

    makeButton({
      scene: this,
      x: width / 2,
      y: this.scale.height - 50,
      label: '← 返回主選單',
      width: 200,
      onClick: () => {
        sound.play('click');
        this.scene.start('menu');
      },
    });
  }
}