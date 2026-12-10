import Phaser from 'phaser';
import { Simulation } from '../../core/simulation.ts';
import { getMap } from '../../core/maps.ts';
import { TILE } from '../../core/types.ts';
import type { GameMode, SimConfig } from '../../core/types.ts';
import type { SimEvent } from '../../core/types.ts';
import { makeButton, makePanel, makeText, makeTitle, FONT } from '../ui.ts';
import { CHAR_COLORS, HAT_COLORS } from '../textures.ts';
import { loadSave, persistSave, recordMatch } from '../../save/save.ts';
import { sound } from '../../audio/sound.ts';
import { isTouchDevice, showTouchControls, hideTouchControls, consumeTouch } from '../touch.ts';
import type { OnlineClient } from '../../online/client.ts';
import { initCloud, loadCloudProfile, saveCloudProfile } from '../../online/firebase.ts';
import { ACHIEVEMENTS } from '../../core/achievements.ts';
import type { SnapshotActor, SnapshotStar, SnapshotEscape } from '../../core/protocol.ts';

interface ActorView {
  sprite: Phaser.GameObjects.Image;
  nameText: Phaser.GameObjects.Text;
  dashText: Phaser.GameObjects.Text;
}

/**
 * 遊戲主場景：離線模式直接跑本機 Simulation；
 * 線上模式由伺服器快照驅動渲染、只上傳輸入。
 */
export class GameScene extends Phaser.Scene {
  private mode: GameMode = 'thief';
  private mapId = 'amusement';
  private difficulty: 'easy' | 'normal' | 'hard' = 'normal';
  private charIndex = 0;
  private p2char = 2;
  private online = false;
  private client: OnlineClient | null = null;

  private sim: Simulation | null = null;
  private localId = 'p1';
  private paused = false;
  private countdown = 0;
  private accumulator = 0;
  private inputTimer = 0;

  private actorViews = new Map<string, ActorView>();
  private starViews = new Map<number, Phaser.GameObjects.Image>();
  private itemViews = new Map<number, Phaser.GameObjects.Image>();
  private escapeSprite: Phaser.GameObjects.Image | null = null;
  private escapeGlow: Phaser.GameObjects.Arc | null = null;
  private escapeLockText: Phaser.GameObjects.Text | null = null;
  private escapeUnlocked = false;
  /** UI 專用相機（zoom=1、不卷動）：HUD 與覆蓋層不受世界相機縮放影響。 */
  private uiCam: Phaser.Cameras.Scene2D.Camera | null = null;

  private hudTimer: Phaser.GameObjects.Text | null = null;
  private hudStars: Phaser.GameObjects.Text | null = null;
  private hudItem: Phaser.GameObjects.Text | null = null;
  private hudDash: Phaser.GameObjects.Text | null = null;
  private hudScore: Phaser.GameObjects.Text | null = null;
  private hudRole: Phaser.GameObjects.Text | null = null;
  private overlay: Phaser.GameObjects.Container | null = null;

  private keys!: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
    dash: Phaser.Input.Keyboard.Key;
    item: Phaser.Input.Keyboard.Key;
    p2up: Phaser.Input.Keyboard.Key;
    p2down: Phaser.Input.Keyboard.Key;
    p2left: Phaser.Input.Keyboard.Key;
    p2right: Phaser.Input.Keyboard.Key;
    p2dash: Phaser.Input.Keyboard.Key;
    p2item: Phaser.Input.Keyboard.Key;
  };
  private dashUsesThisRound = 0;

  constructor() {
    super('game');
  }

  init(data: {
    mode?: GameMode;
    mapId?: string;
    difficulty?: 'easy' | 'normal' | 'hard';
    charIndex?: number;
    p2char?: number;
    online?: boolean;
  }): void {
    this.mode = data.mode ?? 'thief';
    this.mapId = data.mapId ?? 'amusement';
    this.difficulty = data.difficulty ?? 'normal';
    this.charIndex = data.charIndex ?? 0;
    this.p2char = data.p2char ?? 2;
    this.online = data.online ?? false;
    this.paused = false;
    this.accumulator = 0;
    this.inputTimer = 0;
    this.dashUsesThisRound = 0;
  }

  create(): void {
    const { width, height } = this.scale;
    this.actorViews.clear();
    this.starViews.clear();
    this.itemViews.clear();
    this.overlay = null;
    // 場景實例會被重複使用（回選單再開局不會重建实例）：
    // 逃生點狀態必須重設，否則第二局起 escapeSprite 仍是上一局已失效的
    // 舊參照，逃生點不會重新建立、也不會再解鎖點亮
    this.escapeSprite = null;
    this.escapeGlow = null;
    this.escapeLockText = null;
    this.escapeUnlocked = false;
    this.countdownText = null; // 倒數中離場時可能殘留失效參照，一併重設

    if (this.online) {
      this.setupOnline();
    } else {
      this.setupOffline();
    }

    // 相機：讓整張地圖自適應畫面
    const map = getMap(this.mapId);
    const mapW = map.cols * TILE;
    const mapH = map.rows * TILE;
    const zoom = Math.min(width / mapW, height / mapH);
    this.cameras.main.setZoom(zoom);
    this.cameras.main.centerOn(mapW / 2, mapH / 2);
    // UI 專用相機：HUD/覆蓋層以螢幕像素定位，避免世界相機縮放造成跑版
    this.uiCam = this.cameras.add(0, 0, width, height);

    this.buildMapLayer(map);

    // 鍵盤
    const kb = this.input.keyboard;
    if (kb) {
      this.keys = {
        up: kb.addKey('W'),
        down: kb.addKey('S'),
        left: kb.addKey('A'),
        right: kb.addKey('D'),
        dash: kb.addKey('SPACE'),
        item: kb.addKey('E'),
        p2up: kb.addKey('UP'),
        p2down: kb.addKey('DOWN'),
        p2left: kb.addKey('LEFT'),
        p2right: kb.addKey('RIGHT'),
        p2dash: kb.addKey('ENTER'),
        p2item: kb.addKey('RIGHT_SHIFT'),
      };
      kb.on('keydown-ESC', () => this.togglePause());
      kb.on('keydown-P', () => this.togglePause());
    }

    this.buildHud();
    if (isTouchDevice()) showTouchControls();
    this.events.once('shutdown', () => hideTouchControls());

    // 線上模式：伺服器在房主按開始時已開局，不需客戶端倒數；倒數 3.2 秒期間
    // update() 會直接 return、不送輸入，玩家會原地罰站 3 秒。
    this.countdown = this.online ? 0 : 3.2;
  }

  /** 世界物件：只由主相機渲染（UI 相機忽略它）。 */
  private world<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.uiCam?.ignore(o);
    return o;
  }

  /** UI 物件：只由 UI 相機渲染（主相機忽略它，含 container 子物件）。 */
  private ui<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.cameras.main.ignore(o);
    return o;
  }

  // ---------- 初始化 ----------

  private setupOffline(): void {
    const save = loadSave();
    const seed = (Date.now() ^ (Math.random() * 0xffffff)) >>> 0;
    const actors: SimConfig['actors'] = [];
    let maxAIPolice: number | undefined;
    if (this.mode === 'thief') {
      actors.push({ id: 'p1', name: '你', team: 'thief', isHuman: true, charIndex: this.charIndex });
      for (let i = 0; i < 3; i++) {
        actors.push({ id: `ai${i}`, name: `警察${i + 1}`, team: 'police', isHuman: false, aiKind: 'policeAI', charIndex: (i + 1) % CHAR_COLORS.length });
      }
    } else if (this.mode === 'police') {
      actors.push({ id: 'p1', name: '你', team: 'police', isHuman: true, charIndex: this.charIndex });
      actors.push({ id: 'ai0', name: '小偷', team: 'thief', isHuman: false, aiKind: 'thiefAI', charIndex: 1 });
    } else if (this.mode === 'survival') {
      actors.push({ id: 'p1', name: '你', team: 'thief', isHuman: true, charIndex: this.charIndex });
      maxAIPolice = 8;
    } else {
      // versus 本機雙人
      actors.push({ id: 'p1', name: '玩家1', team: 'thief', isHuman: true, charIndex: this.charIndex });
      actors.push({ id: 'p2', name: '玩家2', team: 'police', isHuman: true, charIndex: this.p2char });
    }
    this.localId = 'p1';
    this.sim = new Simulation({
      mode: this.mode,
      mapId: this.mapId,
      seed,
      durationSec: 150,
      starsToEscape: 5,
      difficulty: this.difficulty,
      actors,
      maxAIPolice,
    });
    void save;
  }

  private winnerText(winner: string): string {
    if (winner === 'thief') return '🎉 小偷獲勝！';
    if (winner === 'police') return '👮 警察獲勝！';
    return '🤝 平手！';
  }

  private setupOnline(): void {
    const client = this.game.registry.get('onlineClient') as OnlineClient | undefined;
    if (!client) {
      makeText(this, this.scale.width / 2, this.scale.height / 2, '線上連線已中斷', 24, '#e63946');
      this.time.delayedCall(1500, () => this.scene.start('menu'));
      return;
    }
    this.client = client;
    this.localId = client.getPlayerId();
    client.setCallbacks({
      onEnd: (winner, score) => {
        const team = winner === 'thief' ? 'thief' : winner === 'police' ? 'police' : 'draw';
        this.showResult(this.winnerText(winner), score[this.localId] ?? 0, team);
      },
      onError: (_code, message) => {
        this.showToast(message);
      },
      // 對戰中斷線不顯示任何狀態會讓畫面「凍住」卻無從得知原因（手機切換 App、
      // 鎖屏都可能斷線）；用 toast 告知正在重連／已斷線（見 DECISIONS D026）。
      onStatus: (s) => {
        if (s === 'reconnecting') this.showToast('🔄 重新連線中…');
        if (s === 'disconnected') this.showToast('❌ 連線中斷');
      },
    });
  }

  private buildMapLayer(map: ReturnType<typeof getMap>): void {
    for (let ty = 0; ty < map.rows; ty++) {
      for (let tx = 0; tx < map.cols; tx++) {
        const t = map.tiles[ty * map.cols + tx] ?? 0;
        const key = t === 1 ? 'tile-wall' : t === 2 ? 'tile-bush' : 'tile-floor';
        this.world(this.add.image(tx * TILE + TILE / 2, ty * TILE + TILE / 2, key));
      }
    }
  }

  private charTexture(charIndex: number, team: 'thief' | 'police'): string {
    const save = loadSave();
    const hat = save.unlocks.find((u) => u in HAT_COLORS);
    const suffix = hat ? `-${hat}` : '';
    return `char-${charIndex}-${team}${suffix}`;
  }

  // ---------- HUD ----------

  private buildHud(): void {
    const w = this.scale.width;
    const style = { fontFamily: FONT, fontSize: '20px', color: '#ffffff', stroke: '#1d3557', strokeThickness: 4 };

    this.hudTimer = this.ui(this.add.text(w / 2, 26, '', style).setOrigin(0.5).setDepth(100));
    this.hudStars = this.ui(this.add.text(20, 16, '', style).setDepth(100));
    this.hudItem = this.ui(this.add.text(w - 20, 16, '', { ...style, fontSize: '24px' }).setOrigin(1, 0).setDepth(100));
    this.hudDash = this.ui(this.add.text(20, 48, '', { ...style, fontSize: '15px', color: '#ffd166' }).setDepth(100));
    this.hudRole = this.ui(this.add.text(20, 72, '', { ...style, fontSize: '15px', color: '#a8dadc' }).setDepth(100));
    if (this.mode === 'survival') {
      this.hudScore = this.ui(this.add.text(w / 2, 56, '', { ...style, fontSize: '16px', color: '#95d5b2' }).setOrigin(0.5).setDepth(100));
    }

    // 暫停按鈕（右上）
    const pauseBtn = this.ui(
      this.add
        .text(w - 20, 52, '⏸ 暫停', { ...style, fontSize: '16px' })
        .setOrigin(1, 0)
        .setDepth(100)
        .setInteractive({ useHandCursor: true }),
    );
    pauseBtn.on('pointerdown', () => this.togglePause());
  }

  private showToast(msg: string): void {
    const t = this.ui(
      this.add
        .text(this.scale.width / 2, 100, msg, { fontFamily: FONT, fontSize: '18px', color: '#ffffff', stroke: '#1d3557', strokeThickness: 4, backgroundColor: '#00000066', padding: { x: 12, y: 6 } })
        .setOrigin(0.5)
        .setDepth(200),
    );
    this.tweens.add({ targets: t, alpha: 0, delay: 1800, duration: 400, onComplete: () => t.destroy() });
  }

  // ---------- 主循環 ----------

  update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);

    // 倒數計時
    if (this.countdown > 0) {
      const prev = Math.ceil(this.countdown);
      this.countdown -= dt;
      const now = Math.ceil(this.countdown);
      if (now !== prev && now >= 0) {
        if (now > 0) {
          sound.play('countdown');
          this.showToast(`${now}`);
        } else {
          sound.play('escape');
        }
      }
      this.renderCountdown();
      return;
    }
    this.clearCountdown();

    if (this.paused) return;

    if (this.online) {
      this.updateOnline(dt);
    } else if (this.sim) {
      this.updateOffline(dt);
    }
  }

  private countdownText: Phaser.GameObjects.Text | null = null;

  private renderCountdown(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const n = Math.ceil(this.countdown);
    const label = n > 0 ? `${n}` : 'GO!';
    if (!this.countdownText) {
      this.countdownText = this.ui(
        this.add
          .text(w / 2, h / 2, label, { fontFamily: FONT, fontSize: '72px', color: '#ffd166', stroke: '#1d3557', strokeThickness: 8 })
          .setOrigin(0.5)
          .setDepth(300),
      );
    }
    if (this.countdownText.text !== label) this.countdownText.setText(label);
  }

  private clearCountdown(): void {
    if (this.countdownText) {
      this.countdownText.destroy();
      this.countdownText = null;
    }
  }

  private readLocalInput(): { moveX: number; moveY: number; dash: boolean; useItem: boolean } {
    let moveX = 0;
    let moveY = 0;
    let dash = false;
    let useItem = false;
    const k = this.keys;
    if (k) {
      if (k.left.isDown) moveX -= 1;
      if (k.right.isDown) moveX += 1;
      if (k.up.isDown) moveY -= 1;
      if (k.down.isDown) moveY += 1;
      dash = Phaser.Input.Keyboard.JustDown(k.dash);
      useItem = Phaser.Input.Keyboard.JustDown(k.item);
    }
    const touch = consumeTouch();
    moveX += touch.mx;
    moveY += touch.my;
    dash = dash || touch.dash;
    useItem = useItem || touch.useItem;
    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }
    return { moveX, moveY, dash, useItem };
  }

  private updateOffline(dt: number): void {
    const sim = this.sim;
    if (!sim) return;

    const input = this.readLocalInput();
    if (input.dash && this.dashUsesThisRound < 999) {
      const local = sim.getActor(this.localId);
      if (local && local.dashCooldown <= 0 && local.dashTimer <= 0) this.dashUsesThisRound++;
    }
    sim.setInput(this.localId, input);

    if (this.mode === 'versus' && this.keys) {
      let mx = 0;
      let my = 0;
      if (this.keys.p2left.isDown) mx -= 1;
      if (this.keys.p2right.isDown) mx += 1;
      if (this.keys.p2up.isDown) my -= 1;
      if (this.keys.p2down.isDown) my += 1;
      sim.setInput('p2', {
        moveX: mx,
        moveY: my,
        dash: Phaser.Input.Keyboard.JustDown(this.keys.p2dash),
        useItem: Phaser.Input.Keyboard.JustDown(this.keys.p2item),
      });
    }

    this.accumulator += dt;
    const step = 1 / 60;
    let steps = 0;
    while (this.accumulator >= step && steps < 6 && sim.status === 'playing') {
      sim.step(step);
      this.accumulator -= step;
      steps++;
    }

    const events = sim.drainEvents();
    this.handleSimEvents(events);
    this.renderSimulation();
    this.updateHud();

    if (sim.status === 'ended') {
      this.finishOffline();
    }
  }

  private updateOnline(dt: number): void {
    const client = this.client;
    if (!client) return;
    this.inputTimer += dt;
    const interval = 1 / 30;
    while (this.inputTimer >= interval) {
      this.inputTimer -= interval;
      const input = this.readLocalInput();
      client.sendInput(input.moveX, input.moveY, input.dash, input.useItem);
      if (input.dash) this.dashUsesThisRound++;
    }
    this.renderSnapshots(client.latestSnapshot);
    const snap = client.latestSnapshot;
    if (snap) {
      const me = snap.actors.find((a) => a.id === this.localId);
      this.hudTimer?.setText(`⏱ ${Math.max(0, Math.ceil(snap.time))}s`);
      this.hudStars?.setText(`⭐ ${me?.stars ?? 0} / 5`);
      this.hudItem?.setText(me?.item ? ({ banana: '🍌', bubble: '🫧', shoes: '👟' } as Record<string, string>)[me.item] ?? '' : '');
      this.hudDash?.setText(me?.dashing ? '💨 衝刺中！' : '');
      this.setRoleHud(me?.team ?? null, me?.escaped ?? false, me?.inJail ?? false);
    }
  }

  // ---------- 事件與特效 ----------

  private handleSimEvents(events: SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'starTaken':
          if (ev.actorId === this.localId) sound.play('pickup');
          if (ev.x !== undefined && ev.y !== undefined) this.sparkAt(ev.x, ev.y, 0xffd60a);
          break;
        case 'sprint':
          if (ev.actorId === this.localId) sound.play('sprint');
          break;
        case 'slipped':
          sound.play('slip');
          if (ev.x !== undefined && ev.y !== undefined) this.sparkAt(ev.x, ev.y, 0xffe066);
          break;
        case 'itemPickup':
          if (ev.actorId === this.localId) sound.play('pickup');
          break;
        case 'itemUsed':
          sound.play('sprint');
          break;
        case 'caught':
          sound.play('catch');
          this.cameras.main.shake(200, 0.01);
          if (ev.actorId === this.localId) this.showToast('被抓住了！');
          break;
        case 'escape':
          sound.play('escape');
          this.showToast(ev.actorId === this.localId ? '🎉 你成功逃出去了！' : '🎉 有人逃出去了！');
          break;
        case 'infected':
          sound.play('alert');
          this.showToast(ev.actorId === this.localId ? '😈 被感染！你加入了警察的一方！' : '😈 有人被感染了！');
          break;
        case 'rescued':
          sound.play('escape');
          this.showToast('💚 隊友被救出！');
          break;
        case 'spawn':
          sound.play('spawn');
          break;
        default:
          break;
      }
    }
  }

  /** 建立逃生點視圖（tile 座標 → 像素座標）。未解鎖時灰暗 + 🔒，解鎖後發光脈衝。 */
  private spawnEscapeView(tileX: number, tileY: number): void {
    if (this.escapeSprite) return;
    const px = (tileX + 0.5) * TILE;
    const py = (tileY + 0.5) * TILE;
    this.escapeGlow = this.world(this.add.circle(px, py, 26, 0xadfbd4, 0).setDepth(4));
    this.escapeSprite = this.world(this.add.image(px, py, 'escape').setDepth(5).setAlpha(0.4));
    this.escapeLockText = this.world(
      this.add.text(px, py - 26, '🔒', { fontSize: '15px' }).setOrigin(0.5).setDepth(6).setAlpha(0.9),
    );
  }

  /** 小偷收集足夠星星後點亮逃生點（發光的家）。 */
  private unlockEscape(): void {
    if (this.escapeUnlocked || !this.escapeSprite) return;
    this.escapeUnlocked = true;
    this.escapeLockText?.destroy();
    this.escapeLockText = null;
    this.escapeSprite.setAlpha(1);
    this.tweens.add({ targets: this.escapeSprite, scale: 1.3, yoyo: true, repeat: -1, duration: 450, ease: 'Sine.inOut' });
    if (this.escapeGlow) {
      this.tweens.add({ targets: this.escapeGlow, alpha: 0.45, scale: 1.25, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.inOut' });
    }
    this.showToast('🏠 逃生點開啟了！快跑回家！');
    sound.play('win');
  }

  private sparkAt(x: number, y: number, color: number): void {
    for (let i = 0; i < 6; i++) {
      const dot = this.world(this.add.circle(x, y, 3, color).setDepth(50));
      const angle = (Math.PI * 2 * i) / 6;
      this.tweens.add({
        targets: dot,
        x: x + Math.cos(angle) * 24,
        y: y + Math.sin(angle) * 24,
        alpha: 0,
        duration: 350,
        onComplete: () => dot.destroy(),
      });
    }
  }

  // ---------- 渲染 ----------

  private renderSimulation(): void {
    const sim = this.sim;
    if (!sim) return;

    // 逃生點（生存模式沒有逃生機制，不顯示）
    if (sim.escapePoint && !this.escapeSprite && this.mode !== 'survival') {
      this.spawnEscapeView(sim.escapePoint.x, sim.escapePoint.y);
    }

    // 星星
    for (const star of sim.stars) {
      if (star.taken) {
        const view = this.starViews.get(star.id);
        if (view) {
          view.destroy();
          this.starViews.delete(star.id);
        }
        continue;
      }
      if (!this.starViews.has(star.id)) {
        const img = this.world(this.add.image(star.x, star.y, 'star').setDepth(6));
        this.tweens.add({ targets: img, scale: 1.2, yoyo: true, repeat: -1, duration: 600 });
        this.starViews.set(star.id, img);
      }
    }

    // 道具
    for (const item of sim.items) {
      if (!this.itemViews.has(item.id)) {
        const img = this.world(this.add.image(item.x, item.y, `item-${item.type}`).setDepth(6));
        this.itemViews.set(item.id, img);
      }
    }
    for (const [id, view] of [...this.itemViews]) {
      if (!sim.items.some((i) => i.id === id)) {
        view.destroy();
        this.itemViews.delete(id);
      }
    }

    // 角色
    const local = sim.getActor(this.localId);
    for (const actor of sim.actors) {
      let view = this.actorViews.get(actor.id);
      if (!view) {
        const sprite = this.world(this.add.image(actor.x, actor.y, this.charTexture(actor.charIndex, actor.team)).setDepth(10));
        const nameText = this.world(
          this.add
            .text(actor.x, actor.y - 26, actor.name, { fontFamily: FONT, fontSize: '12px', color: '#ffffff', stroke: '#000000', strokeThickness: 3 })
            .setOrigin(0.5)
            .setDepth(11),
        );
        const dashText = this.world(this.add.text(actor.x, actor.y - 40, '', { fontSize: '13px' }).setOrigin(0.5).setDepth(11));
        view = { sprite, nameText, dashText };
        this.actorViews.set(actor.id, view);
        if (actor.id !== this.localId) {
          // 加入出生動畫
          sprite.setScale(0);
          this.tweens.add({ targets: sprite, scale: 1, duration: 300, ease: 'Back.out' });
        }
      }
      view.sprite.setPosition(actor.x, actor.y);
      // 草叢隱藏：敵人在草叢且不在近距才變半透明（小朋友容易辨認）
      const enemy = local && actor.team !== local.team;
      view.sprite.setAlpha(actor.caught || actor.escaped ? 0.3 : actor.inBush ? (enemy ? 0.45 : 0.8) : 1);
      view.nameText.setPosition(actor.x, actor.y - 26).setVisible(!actor.caught && !actor.escaped);
      const effects: string[] = [];
      if (actor.slowTimer > 0) effects.push('🍌');
      if (actor.boostTimer > 0) effects.push('⚡');
      if (actor.bubbleTimer > 0 && actor.id !== this.localId) effects.push('🫧');
      if (actor.inJail) effects.push('⛓');
      view.dashText.setPosition(actor.x, actor.y - 40).setText(effects.join(''));
    }
  }

  private renderSnapshots(snap: { actors: SnapshotActor[]; stars: SnapshotStar[]; escape?: SnapshotEscape | null } | null): void {
    if (!snap) return;

    for (const star of snap.stars) {
      if (star.taken) {
        const view = this.starViews.get(star.id);
        if (view) {
          view.destroy();
          this.starViews.delete(star.id);
        }
        continue;
      }
      if (!this.starViews.has(star.id)) {
        const img = this.world(this.add.image(star.x, star.y, 'star').setDepth(6));
        this.tweens.add({ targets: img, scale: 1.2, yoyo: true, repeat: -1, duration: 600 });
        this.starViews.set(star.id, img);
      }
    }

    // 逃生點由伺服器快照指定（與模擬器實際選擇一致），並依 open 狀態點亮
    if (snap.escape && !this.escapeSprite) {
      this.spawnEscapeView(snap.escape.x, snap.escape.y);
    }
    if (snap.escape?.open) this.unlockEscape();

    for (const sa of snap.actors) {
      let view = this.actorViews.get(sa.id);
      if (!view) {
        const sprite = this.world(this.add.image(sa.x, sa.y, this.charTexture(0, sa.team)).setDepth(10));
        const nameText = this.world(this.add.text(sa.x, sa.y - 26, '', { fontFamily: FONT, fontSize: '12px', color: '#ffffff', stroke: '#000000', strokeThickness: 3 }).setOrigin(0.5).setDepth(11));
        const dashText = this.world(this.add.text(sa.x, sa.y - 40, '', { fontSize: '13px' }).setOrigin(0.5).setDepth(11));
        view = { sprite, nameText, dashText };
        this.actorViews.set(sa.id, view);
        sprite.setScale(0);
        this.tweens.add({ targets: sprite, scale: 1, duration: 300, ease: 'Back.out' });
      }
      view.sprite.setPosition(sa.x, sa.y);
      view.sprite.setAlpha(sa.caught || sa.escaped ? 0.3 : sa.inBush ? 0.5 : 1);
      view.nameText.setVisible(false);
      const effects: string[] = [];
      if (sa.slowed) effects.push('🍌');
      if (sa.boosted) effects.push('⚡');
      if (sa.dashing) effects.push('💨');
      view.dashText.setPosition(sa.x, sa.y - 40).setText(effects.join(''));
    }
  }

  /**
   * 持續性角色狀態提示：感染／合作模式顯示本地玩家目前隊伍與狀態
   * （感染轉警察、救援、逃脫時同步更新）；其他模式不顯示。結算時清除。
   */
  private setRoleHud(team: 'thief' | 'police' | null, escaped: boolean, inJail: boolean): void {
    if (!this.hudRole) return;
    if (this.mode === 'infection' && team) {
      this.hudRole.setText(team === 'police' ? '👮 你現在是警察！' : '🦊 你是小偷');
    } else if (this.mode === 'coop' && team) {
      this.hudRole.setText(
        escaped ? '🎉 你已逃脫！' : inJail ? '🔒 你在監牢中，等隊友來救援' : '🤝 你是小偷',
      );
    } else if (this.mode === 'classic' && team) {
      // 線上經典模式：隊伍由伺服器分配、只從快照得知，顯示出來玩家才知道
      // 自己是哪一隊（單人模式的 mode 是 thief/police 本身，不走這裡）。
      this.hudRole.setText(team === 'police' ? '👮 你是警察' : '🦊 你是小偷');
    } else {
      this.hudRole.setText('');
    }
  }

  private updateHud(): void {
    const sim = this.sim;
    if (!sim) return;
    this.hudTimer?.setText(`⏱ ${Math.ceil(sim.timeRemaining)}s`);
    const local = sim.getActor(this.localId);
    if (local) {
      const target = this.mode === 'thief' || this.mode === 'survival' ? 5 : 0;
      this.hudStars?.setText(this.mode === 'survival' ? `⭐ ${local.stars}` : `⭐ ${local.stars} / ${target}`);
      const itemNames: Record<string, string> = { banana: '🍌', bubble: '🫧', shoes: '👟' };
      this.hudItem?.setText(local.item ? (itemNames[local.item] ?? '') : '');
      this.hudDash?.setText(local.dashTimer > 0 ? '💨 衝刺中！' : local.dashCooldown > 0 ? `衝刺冷卻 ${Math.ceil(local.dashCooldown)}s` : '衝刺就緒（空白鍵）');
    }
    if (this.mode === 'survival' && this.hudScore) {
      this.hudScore.setText(`分數：${sim.score}`);
    }
    this.setRoleHud(local?.team ?? null, local?.escaped ?? false, local?.inJail ?? false);
    // 任一小偷集星達門檻 → 點亮逃生點
    const thiefStars = Math.max(0, ...sim.actors.filter((a) => a.team === 'thief').map((a) => a.stars));
    if (thiefStars >= sim.config.starsToEscape) this.unlockEscape();
  }

  // ---------- 暫停與結算 ----------

  /** E2E 測試用：公開最小對戰狀態。 */
  debugState(): { mode: GameMode; status: string | null; x: number | null; y: number | null; countdown: number; paused: boolean; stars: number | null; escapeUnlocked: boolean; role: string; escape: { x: number; y: number } | null; escapeView: boolean } | null {
    if (!this.sim) return null;
    const local = this.sim.getActor(this.localId);
    return {
      mode: this.mode,
      status: this.sim.status,
      role: this.hudRole?.text ?? '',
      x: local?.x ?? null,
      y: local?.y ?? null,
      countdown: this.countdown,
      paused: this.paused,
      stars: local?.stars ?? null,
      escapeUnlocked: this.escapeUnlocked,
      escape: this.sim.escapePoint ? { x: this.sim.escapePoint.x, y: this.sim.escapePoint.y } : null,
      escapeView: this.escapeSprite !== null,
    };
  }

  /** E2E 測試用：直接給本地角色星星，驗證逃生點解鎖流程。 */
  debugGrantStars(n: number): void {
    const local = this.sim?.getActor(this.localId);
    if (local) local.stars = n;
  }

  private togglePause(): void {
    if (this.countdown > 0) return;
    if (this.paused) {
      this.paused = false;
      if (this.overlay) {
        this.overlay.destroy();
        this.overlay = null;
      }
    } else {
      this.paused = true;
      this.showPauseOverlay();
    }
  }

  private showPauseOverlay(): void {
    const { width, height } = this.scale;
    const w = width;
    const h = height;
    const container = this.add.container(0, 0).setDepth(400);
    container.setName('pause');
    const panel = this.add.rectangle(w / 2, h / 2, 420, 340, 0x1d3557, 0.96);
    panel.setStrokeStyle(4, 0xf1faee);
    container.add(panel);
    container.add(makeTitle(this, w / 2, h / 2 - 120, '⏸ 暫停', 32));

    const save = loadSave();
    const btns: Phaser.GameObjects.Container[] = [];
    btns.push(
      makeButton({ scene: this, x: w / 2, y: h / 2 - 50, label: '▶ 繼續遊戲', color: 0x2a9d8f, width: 240, onClick: () => this.togglePause() }),
    );
    btns.push(
      makeButton({
        scene: this,
        x: w / 2,
        y: h / 2 + 10,
        label: save.settings.muted ? '🔇 音效：關' : '🔊 音效：開',
        color: 0x6c757d,
        width: 240,
        fontSize: 18,
        onClick: () => {
          save.settings.muted = !save.settings.muted;
          sound.setMuted(save.settings.muted);
          persistSave(save);
          this.overlay?.destroy();
          this.overlay = null;
          this.paused = true;
          this.showPauseOverlay();
        },
      }),
    );
    btns.push(
      makeButton({
        scene: this,
        x: w / 2,
        y: h / 2 + 70,
        label: '🔄 重新開始',
        color: 0xfb8500,
        width: 240,
        fontSize: 18,
        onClick: () => this.scene.restart(),
      }),
    );
    btns.push(
      makeButton({
        scene: this,
        x: w / 2,
        y: h / 2 + 130,
        label: '🏠 回主選單',
        color: 0xe63946,
        width: 240,
        fontSize: 18,
        onClick: () => this.exitToMenu(),
      }),
    );
    container.add(btns as unknown as Phaser.GameObjects.GameObject[]);
    this.ui(container);
    this.overlay = container;
  }

  private finishOffline(): void {
    const sim = this.sim;
    if (!sim || this.overlay) return;
    const local = sim.getActor(this.localId);
    const escaped = local?.escaped ?? false;
    const caught = local?.caught ?? false;

    let headline: string;
    let team: 'thief' | 'police' | 'draw' = 'draw';
    if (this.mode === 'survival') {
      headline = `時間到！你收集了 ${sim.score} 顆星星 ⭐`;
      team = sim.score >= 10 ? 'thief' : 'draw';
    } else if (this.mode === 'thief') {
      if (escaped) {
        headline = '🎉 太棒了！你成功逃跑了！';
        team = 'thief';
      } else if (caught) {
        headline = '😅 被警察抓住了，下次加油！';
        team = 'police';
      } else {
        headline = '⏱ 時間到，警察贏了！';
        team = 'police';
      }
    } else if (this.mode === 'police') {
      if (caught) {
        headline = '🎉 你抓住了小偷，警察獲勝！';
        team = 'police';
      } else {
        headline = '😅 小偷逃走了…下次加油！';
        team = 'thief';
      }
    } else {
      // versus
      const p1 = sim.getActor('p1');
      if (p1?.escaped) {
        headline = '🎉 玩家1（小偷）成功逃生！';
        team = 'thief';
      } else if (p1?.caught) {
        headline = '🎉 玩家2（警察）逮捕成功！';
        team = 'police';
      } else {
        headline = '⏱ 時間到，警察獲勝！';
        team = 'police';
      }
    }

    const won =
      (this.mode === 'thief' || this.mode === 'survival') ? team === 'thief'
      : this.mode === 'police' ? team === 'police'
      : team === 'thief' ? false : team === 'police';

    // 記錄存檔與成就（非能力獎勵）
    const save = loadSave();
    const newly = recordMatch(save, {
      won,
      escaped,
      stars: local?.stars ?? sim.score,
      survivalScore: this.mode === 'survival' ? sim.score : undefined,
      dashUses: this.dashUsesThisRound,
    });

    void this.syncCloud();
    this.showResult(headline, this.mode === 'survival' ? sim.score : (local?.stars ?? 0), team, newly);
  }

  private async syncCloud(): Promise<void> {
    const session = await initCloud();
    if (!session) return;
    const save = loadSave();
    const profile = (await loadCloudProfile()) ?? { displayName: '', settings: save.settings, achievements: save.achievements, unlocks: save.unlocks };
    await saveCloudProfile({
      displayName: profile.displayName || '玩家',
      settings: save.settings as unknown as Record<string, unknown>,
      achievements: { ...save.achievements },
      unlocks: [...save.unlocks],
      updatedAt: Date.now(),
    });
  }

  private showResult(headline: string, score: number, team: 'thief' | 'police' | 'draw', newly: string[] = []): void {
    if (this.overlay) return;
    const { width, height } = this.scale;
    const w = width;
    const h = height;
    this.hudRole?.setText(''); // 結算時清除角色狀態提示
    const container = this.add.container(0, 0).setDepth(400);
    container.setName('result');
    const panel = makePanel(this, w / 2, h / 2, 500, 360);
    container.add(panel);
    container.add(makeTitle(this, w / 2, h / 2 - 130, headline, 26));
    const scoreText = this.mode === 'survival' ? `⭐ ${score}` : `⭐ ${score} / 5`;
    container.add(makeText(this, w / 2, h / 2 - 80, scoreText, 22, '#ffd166'));

    if (newly.length > 0) {
      const names = newly.map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.title ?? id).join('、');
      container.add(makeText(this, w / 2, h / 2 - 44, `🏆 新成就：${names}`, 16, '#95d5b2'));
    }

    sound.play(team === 'draw' ? 'lose' : 'win');

    // 線上模式沒有「再玩一次」：restart() 會用同一份線上資料重進場景，但伺服器
    // 的對戰已結束、不再送快照，只會看到靜止的空地圖。要再玩需回大廳重開房間
    // （線上重賽流程待辦，見 DECISIONS D023）。
    if (!this.online) {
      container.add(
        makeButton({
          scene: this,
          x: w / 2,
          y: h / 2 + 20,
          label: '🔄 再玩一次',
          color: 0x2a9d8f,
          width: 260,
          onClick: () => this.scene.restart(),
        }),
      );
    }
    container.add(
      makeButton({
        scene: this,
        x: w / 2,
        y: h / 2 + (this.online ? 20 : 84),
        label: '🏠 回主選單',
        color: 0x6c757d,
        width: 260,
        onClick: () => this.exitToMenu(),
      }),
    );
    this.ui(container);
    this.overlay = container;
  }

  private exitToMenu(): void {
    hideTouchControls();
    // 線上模式：離場即離開房間，伺服器才會把玩家移出名單（否則房間裡留著
    // 一個斷線玩家，房主轉移與房間釋放都要等 30 秒重連寬限）。
    if (this.online) this.client?.leave();
    this.client?.setCallbacks({});
    this.scene.start('menu');
  }

  shutdown(): void {
    hideTouchControls();
    document.getElementById('online-join')?.remove();
  }
}