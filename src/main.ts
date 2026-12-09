import Phaser from 'phaser';
import { BootScene } from './game/scenes/BootScene.ts';
import { MenuScene } from './game/scenes/MenuScene.ts';
import { TutorialScene } from './game/scenes/TutorialScene.ts';
import { CharacterScene } from './game/scenes/CharacterScene.ts';
import { OnlineScene } from './game/scenes/OnlineScene.ts';
import { GameScene } from './game/scenes/GameScene.ts';
import './style.css';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  backgroundColor: '#8ecae6',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 960,
    height: 640,
  },
  scene: [BootScene, MenuScene, TutorialScene, CharacterScene, OnlineScene, GameScene],
  audio: { noAudio: true }, // 音效由 WebAudio SoundManager 處理
  render: { antialias: true, pixelArt: false },
};

const game = new Phaser.Game(config);

// E2E 測試用最小除錯接口（不暫露敏感信息）
(window as unknown as Record<string, unknown>).__catchDash = {
  version: 1,
  sceneKey: () => game.scene.getScenes(true)[0]?.scene.key ?? null,
  goTo: (key: string, data?: object) => {
    game.scene.stop(game.scene.getScenes(true)[0]?.scene.key ?? '');
    game.scene.start(key, data);
  },
  gameState: () => {
    const gs = game.scene.getScene('game') as { debugState?: () => unknown } | undefined;
    return gs?.debugState?.() ?? null;
  },
  grantStars: (n: number) => {
    const gs = game.scene.getScene('game') as { debugGrantStars?: (n: number) => void } | undefined;
    gs?.debugGrantStars?.(n);
  },
};