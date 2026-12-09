import Phaser from 'phaser';
import { generateTextures } from '../textures.ts';
import { sound } from '../../audio/sound.ts';
import { loadSave } from '../../save/save.ts';

/** 生成素材、載入存檔、解鎖音效，然後進入主選單。 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  create(): void {
    generateTextures(this);
    const save = loadSave();
    sound.setMuted(save.settings.muted);
    sound.setVolume(save.settings.volume);
    // 使用者第一次互動後解鎖音效（瀏覽器政策）
    const unlock = () => {
      sound.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    this.scene.start('menu');
  }
}