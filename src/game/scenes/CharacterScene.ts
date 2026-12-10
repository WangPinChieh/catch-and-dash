import Phaser from 'phaser';
import { makeButton, makeText, makeTitle, FONT } from '../ui.ts';
import { CHAR_COLORS, CHAR_NAMES, HAT_COLORS } from '../textures.ts';
import { loadSave, persistSave } from '../../save/save.ts';
import { MAPS, MAP_IDS } from '../../core/maps.ts';
import type { Difficulty } from '../../core/types.ts';
import { sound } from '../../audio/sound.ts';

/** 角色、地圖、難度選擇。單人與本機雙人共用。 */
export class CharacterScene extends Phaser.Scene {
  private mode: 'single' | 'versus' = 'single';
  private character = 0;
  private mapId = 'amusement';
  private difficulty: Difficulty = 'normal';
  private hat: string | null = null;
  private previewSprites: Phaser.GameObjects.GameObject[] = [];

  constructor() {
    super('character');
  }

  init(data: { mode?: 'single' | 'versus' }): void {
    this.mode = data.mode ?? 'single';
    const save = loadSave();
    this.character = save.settings.character;
    this.mapId = save.settings.mapId;
    this.difficulty = save.settings.difficulty;
  }

  create(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor('#bde0fe');
    const save = loadSave();
    // 已解鎖的帽子（取第一個）
    this.hat = save.unlocks.find((u) => u in HAT_COLORS) ?? null;

    makeTitle(this, width / 2, 46, this.mode === 'single' ? '🎭 選擇角色' : '👥 本機雙人對戰', 34);

    // 角色選擇
    makeText(this, width / 2, 92, '選一個你喜歡的角色：', 18, '#1d3557');
    const cx = width / 2;
    const startX = cx - 105;
    for (let i = 0; i < CHAR_COLORS.length; i++) {
      const x = startX + i * 70;
      const key = this.charKey(i);
      const img = this.add.image(x, 140, key).setScale(1.6);
      img.setInteractive({ useHandCursor: true });
      img.on('pointerdown', () => {
        this.character = i;
        sound.play('click');
        const save = loadSave();
        save.settings.character = i;
        persistSave(save);
        this.scene.restart({ mode: this.mode });
      });
      if (i === this.character) img.setScale(1.9);
      this.previewSprites.push(img);
      const name = this.add.text(x, 178, CHAR_NAMES[i] ?? '', { fontFamily: FONT, fontSize: '14px', color: '#1d3557' }).setOrigin(0.5);
      this.previewSprites.push(name);
    }

    // 難度
    const diffs: { id: Difficulty; label: string }[] = [
      { id: 'easy', label: '簡單 🌱' },
      { id: 'normal', label: '普通 🌿' },
      { id: 'hard', label: '困難 🌳' },
    ];
    const diffY = this.mode === 'single' ? 232 : 232;
    makeText(this, width / 2, diffY - 26, this.mode === 'single' ? 'AI 難度：' : '', 18, '#1d3557');
    diffs.forEach((d, i) => {
      const x = cx - 160 + i * 160;
      const btn = makeButton({
        scene: this,
        x,
        y: diffY + 10,
        label: d.label,
        width: 140,
        color: this.difficulty === d.id ? 0x2a9d8f : 0x6c757d,
        fontSize: 18,
        onClick: () => {
          this.difficulty = d.id;
          sound.play('click');
          // 先寫入存檔再 restart：restart 會重跑 init() 從存檔還原設定，
          // 不持久化的話選擇會被還原、看起來像「點了沒反應」
          const s = loadSave();
          s.settings.difficulty = d.id;
          persistSave(s);
          this.scene.restart({ mode: this.mode });
        },
      });
      void btn;
    });

    // 地圖
    const mapY = this.mode === 'single' ? 320 : 300;
    makeText(this, width / 2, mapY - 26, '選擇地圖：', 18, '#1d3557');
    MAP_IDS.forEach((id, i) => {
      const x = cx - 180 + i * 180;
      const map = MAPS[id];
      makeButton({
        scene: this,
        x,
        y: mapY + 14,
        label: this.mapId === id ? `✅ ${map?.name ?? id}` : (map?.name ?? id),
        width: 165,
        color: this.mapId === id ? 0x2a9d8f : 0x6c757d,
        fontSize: 16,
        onClick: () => {
          this.mapId = id;
          sound.play('click');
          // 同上：先持久化再 restart，否則 init() 會從存檔還舊地圖
          const s = loadSave();
          s.settings.mapId = id;
          persistSave(s);
          this.scene.restart({ mode: this.mode });
        },
      });
    });

    // 生存模式按鈕（僅單人）
    if (this.mode === 'single') {
      makeButton({
        scene: this,
        x: cx - 120,
        y: height - 120,
        label: '🌟 生存模式',
        color: 0xfb8500,
        width: 200,
        onClick: () => this.start('survival'),
      });
    }

    makeButton({
      scene: this,
      x: cx + (this.mode === 'single' ? 120 : 0),
      y: height - 120,
      label: this.mode === 'single' ? '🚀 開始遊戲' : '🚀 開始對戰',
      color: 0x2a9d8f,
      width: 220,
      onClick: () => this.start(this.mode === 'single' ? 'thief' : 'versus'),
    });
    makeButton({
      scene: this,
      x: cx + (this.mode === 'single' ? 120 : 0),
      y: height - 60,
      label: '← 返回',
      color: 0x6c757d,
      width: 220,
      fontSize: 18,
      onClick: () => this.scene.start('menu'),
    });
  }

  private charKey(i: number): string {
    const suffix = this.hat ? `-${this.hat}` : '';
    // 預覽用小偷造型；實際造型由遊戲模式決定
    return `char-${i}-thief${suffix}`;
  }

  private start(mode: string): void {
    sound.play('click');
    const save = loadSave();
    save.settings.character = this.character;
    save.settings.mapId = this.mapId;
    save.settings.difficulty = this.difficulty;
    persistSave(save);
    if (mode === 'versus') {
      this.scene.start('game', {
        mode: 'versus',
        mapId: this.mapId,
        difficulty: 'normal',
        charIndex: this.character,
        p2char: (this.character + 2) % CHAR_COLORS.length,
      });
    } else {
      this.scene.start('game', { mode, mapId: this.mapId, difficulty: this.difficulty, charIndex: this.character });
    }
  }
}