import Phaser from 'phaser';
import { makeButton, makeText, makeTitle, FONT } from '../ui.ts';
import { loadSave } from '../../save/save.ts';
import { ACHIEVEMENTS } from '../../core/achievements.ts';
import { cloudEnabled, initCloud, loadCloudProfile, randomNickname, saveCloudProfile } from '../../online/firebase.ts';
import { sound } from '../../audio/sound.ts';

/** 主選單：單人遊戲、本機雙人、線上多人、操作說明、成就。 */
export class MenuScene extends Phaser.Scene {
  private nickname = '';

  constructor() {
    super('menu');
  }

  create(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor('#8ecae6');
    this.add.rectangle(width / 2, height / 2, width, height, 0x8ecae6);

    // 背景裝飾星星
    for (let i = 0; i < 12; i++) {
      const star = this.add.image(Phaser.Math.Between(20, width - 20), Phaser.Math.Between(20, height - 20), 'star');
      star.setAlpha(0.25).setScale(Phaser.Math.FloatBetween(0.5, 1.2));
      this.tweens.add({
        targets: star,
        y: star.y - 14,
        yoyo: true,
        repeat: -1,
        duration: 1200 + i * 130,
        ease: 'Sine.inOut',
      });
    }

    makeTitle(this, width / 2, 70, ' Catch & Dash ', 46);
    makeText(this, width / 2, 118, '警察抓小偷 · 糖果遊樂園追逐戰', 20, '#1d3557');

    // 顯示玩家暱稱（可點擊隨機）
    this.nickname = loadNickname();
    this.nickText = makeText(this, width / 2, 158, `暱稱：${this.nickname}（點擊更換）`, 16, '#333');
    this.nickText.setInteractive({ useHandCursor: true });
    this.nickText.on('pointerdown', () => {
      this.nickname = randomNickname();
      saveNickname(this.nickname);
      this.nickText?.setText(`暱稱：${this.nickname}（點擊更換）`);
    });

    const cx = width / 2;
    let y = 220;
    const gap = 66;
    makeButton({ scene: this, x: cx, y, label: '🎮 單人遊戲', onClick: () => this.go('character') });
    y += gap;
    makeButton({ scene: this, x: cx, y, label: '👥 本機雙人', onClick: () => this.go('versus') });
    y += gap;
    makeButton({ scene: this, x: cx, y, label: '🌐 線上多人', color: cloudReady() ? 0x2a9d8f : 0x999999, onClick: () => this.go('online') });
    y += gap;
    makeButton({ scene: this, x: cx, y, label: '📖 操作說明', color: 0x8338ec, onClick: () => this.scene.start('tutorial') });
    y += gap;
    makeButton({ scene: this, x: cx, y, label: '🏆 成就', color: 0xfb8500, onClick: () => this.showAchievements() });

    // 雲端存檔狀態
    const status = cloudEnabled() ? '☁️ 雲端存檔：已啟用' : '☁️ 雲端存檔：未設定（本機存檔）';
    makeText(this, cx, height - 24, status, 14, '#1d3557');

    void initCloud().then(async (session) => {
      if (!session) return;
      const profile = await loadCloudProfile();
      if (profile?.displayName) {
        this.nickname = profile.displayName;
        saveNickname(this.nickname);
        this.nickText?.setText(`暱稱：${this.nickname}（點擊更換）`);
      } else {
        await saveCloudProfile({
          displayName: this.nickname,
          settings: {},
          achievements: loadSave().achievements,
          unlocks: loadSave().unlocks,
          updatedAt: Date.now(),
        });
      }
    });
  }

  private nickText: Phaser.GameObjects.Text | null = null;

  private go(target: string): void {
    sound.play('click');
    if (target === 'character') {
      this.scene.start('character', { mode: 'single' });
    } else if (target === 'versus') {
      this.scene.start('character', { mode: 'versus' });
    } else {
      this.scene.start('online');
    }
  }

  private showAchievements(): void {
    sound.play('click');
    const save = loadSave();
    const { width, height } = this.scale;
    const panel = this.add.rectangle(width / 2, height / 2, Math.min(680, width - 40), height - 60, 0x1d3557, 0.97);
    panel.setStrokeStyle(4, 0xf1faee);
    panel.setInteractive();
    const texts: Phaser.GameObjects.GameObject[] = [panel];
    texts.push(makeTitle(this, width / 2, 60, '🏆 成就與獎勵', 30));
    let y = 100;
    for (const a of ACHIEVEMENTS) {
      const done = save.achievements[a.id] !== undefined;
      const t = this.add.text(width / 2, y, `${done ? '✅' : '⬜'} ${a.title} — ${a.description}`, {
        fontFamily: FONT,
        fontSize: '17px',
        color: done ? '#95d5b2' : '#adb5bd',
      });
      t.setOrigin(0.5, 0);
      texts.push(t);
      y += 34;
    }
    const close = makeButton({
      scene: this,
      x: width / 2,
      y: height - 70,
      label: '關閉',
      width: 160,
      onClick: () => {
        for (const t of texts) t.destroy();
        close.destroy();
      },
    });
  }
}

function cloudReady(): boolean {
  return cloudEnabled();
}

export function loadNickname(): string {
  try {
    return localStorage.getItem('catch-and-dash-name') ?? randomNickname();
  } catch {
    return randomNickname();
  }
}

export function saveNickname(name: string): void {
  try {
    localStorage.setItem('catch-and-dash-name', name);
  } catch { /* ignore */ }
}