import Phaser from 'phaser';
import { makeButton, makeText, makeTitle } from '../ui.ts';
import { OnlineClient, type ConnectionStatus } from '../../online/client.ts';
import { MAPS, MAP_IDS } from '../../core/maps.ts';
import { loadNickname } from './MenuScene.ts';
import { sound } from '../../audio/sound.ts';
import type { LobbyInfo } from '../../core/protocol.ts';

/**
 * 線上多人：建立/加入房間與大廳。
 * 雲端未設定時顯示說明並提供本機模式降級。
 */
export class OnlineScene extends Phaser.Scene {
  private client = new OnlineClient();
  private code = '';
  private statusText: Phaser.GameObjects.Text | null = null;
  private rosterText: Phaser.GameObjects.Text | null = null;
  private inputCode: HTMLInputElement | null = null;
  private joinCleanup: (() => void) | null = null;
  private selectedMap: string = 'amusement';

  constructor() {
    super('online');
  }

  create(): void {
    const { width, height } = this.scale;
    // 場景實例會被重用（回選單再進線上場景不會重建實例），離場時顯示清單已被
    // 銷毀，但欄位仍留著失效參照：hostSwitch 非空會讓 showHostControls 直接
    // 返回、房主看不到開始遊戲按鈕；已 dispose 的客戶端 connect() 會直接返回、
    // 重進後連不上線。重進一律歸零（見 DECISIONS D025）。
    this.hostSwitch = null;
    this.rosterText = null;
    this.statusText = null;
    this.code = '';
    if (this.client.isDisposed) this.client = new OnlineClient();
    this.game.registry.set('onlineClient', this.client);
    this.cameras.main.setBackgroundColor('#caf0f8');
    makeTitle(this, width / 2, 46, '🌐 線上私人房間', 34);

    if (!this.client.enabled) {
      this.showFallback();
      return;
    }

    this.statusText = makeText(this, width / 2, 96, '建立房間或輸入房間代碼加入', 18, '#1d3557');

    makeButton({
      scene: this,
      x: width / 2,
      y: 160,
      label: '➕ 建立新房間',
      color: 0x2a9d8f,
      width: 260,
      onClick: () => this.createRoom(),
    });

    // 加入房間：DOM 輸入框（手機支援）
    const wrap = document.createElement('div');
    wrap.id = 'online-join';
    wrap.innerHTML = `
      <input id="oj-code" maxlength="6" placeholder="房間代碼，例如 A1B2C3" />
      <button id="oj-go">加入房間</button>
    `;
    document.body.appendChild(wrap);
    this.inputCode = wrap.querySelector('#oj-code');
    wrap.querySelector('#oj-go')?.addEventListener('click', () => {
      const code = this.inputCode?.value ?? '';
      if (code.length === 6) void this.joinRoom(code);
      else this.setStatus('請輸入 6 位房間代碼');
    });

    // 加入列是 DOM 元素：依 canvas 顯示框定位（遊戲 y 250，見 DECISIONS D022），
    // 旋轉/縮放時重對；離開場景時移除監聽。
    this.positionJoinRow();
    const onResize = (): void => this.positionJoinRow();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    this.joinCleanup = () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };

    makeButton({
      scene: this,
      x: width / 2,
      y: height - 60,
      label: '← 返回',
      color: 0x6c757d,
      width: 200,
      fontSize: 18,
      onClick: () => this.leave(),
    });
  }

  private showFallback(): void {
    makeText(
      this,
      this.scale.width / 2,
      this.scale.height / 2 - 40,
      '線上多人功能尚未啟用。\n\n此功能需要免費的 Cloudflare Workers 服務，\n部署方式請見 MANUAL_SETUP.md。\n\n你仍然可以玩單人模式與本機雙人模式！',
      18,
      '#1d3557',
    );
    makeButton({
      scene: this,
      x: this.scale.width / 2,
      y: this.scale.height - 60,
      label: '← 返回',
      color: 0x6c757d,
      width: 200,
      fontSize: 18,
      onClick: () => this.leave(),
    });
  }

  private setStatus(msg: string): void {
    this.statusText?.setText(msg);
  }

  /**
   * 把 #online-join 對齊 canvas 顯示框：列寬取 min(560, canvas 寬 × 0.92)，
   * 水平置中於 canvas，垂直中心對在遊戲 y 250（建立按鈕 y 160 下方、
   * 玩家名單上方）。不用 CSS top:38%／left:50% 定位，因為 viewport 百分比
   * 對不上 letterbox 後的 canvas，且 left:50% + translateX(-50%) 會把
   * fixed flex 容器的寬度壓到半個 viewport，加入按鈕被擠成直排。
   */
  private positionJoinRow(): void {
    const wrap = document.getElementById('online-join');
    const canvas = document.querySelector('#game-container canvas');
    if (!wrap || !canvas) return;
    const r = canvas.getBoundingClientRect();
    const scale = r.height / 640;
    const rowWidth = Math.min(560, r.width * 0.92);
    wrap.style.width = `${rowWidth}px`;
    wrap.style.left = `${r.left + (r.width - rowWidth) / 2}px`;
    wrap.style.top = `${r.top + 250 * scale}px`;
    wrap.style.transform = 'translateY(-50%)';
  }

  private async createRoom(): Promise<void> {
    sound.play('click');
    this.setStatus('正在建立房間…');
    try {
      const { code } = await this.client.createRoom(loadNickname());
      this.code = code;
      this.attachClient();
    } catch (e) {
      this.setStatus(`建立失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private async joinRoom(code: string): Promise<void> {
    sound.play('click');
    this.setStatus('正在加入房間…');
    try {
      await this.client.joinRoom(code, loadNickname());
      this.attachClient();
    } catch (e) {
      this.setStatus(`加入失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private attachClient(): void {
    this.client.setCallbacks({
      onStatus: (s: ConnectionStatus, detail?: string) => this.onStatus(s, detail),
      onLobby: (lobby: LobbyInfo) => this.onLobby(lobby),
      onEnd: () => {
        /* GameScene 處理 */
      },
      onError: (code, message) => {
        this.setStatus(`⚠️ ${message}`);
        if (code === 'kicked' || code === 'room_closed') this.leave();
      },
    });
  }

  private onStatus(s: ConnectionStatus, detail?: string): void {
    const labels: Record<ConnectionStatus, string> = {
      idle: '',
      connecting: '連線中…',
      connected: `✅ 已連線`,
      reconnecting: '🔄 重新連線中…',
      disconnected: '❌ 連線中斷',
      error: '❌ 發生錯誤',
    };
    this.setStatus(`${labels[s]} ${detail ?? ''}\n房間代碼：${this.code || this.client.getRoomCode()}（唸給朋友聽！）`);
  }

  private onLobby(lobby: LobbyInfo): void {
    this.code = lobby.code;
    if (lobby.status === 'playing') {
      // 對戰已開始：進遊戲場景（線上模式）。伺服器開始後廣播 status 'playing'；
      // 之前這裡沒有接，手機一直停在大廳、房主再按開始只會拿到「只有房主可以
      // 開始」（伺服器已開始對戰，見 DECISIONS D023）。
      this.scene.start('game', { mode: lobby.mode, mapId: lobby.mapId, online: true });
      return;
    }
    // 已進房間，加入列不再需要：隱藏，避免蓋住玩家名單（名單置中於 y 290，
    // 與加入列重疊，見 DECISIONS D022）。
    document.getElementById('online-join')?.style.setProperty('display', 'none');
    const you = lobby.players.find((p) => p.id === this.client.getPlayerId());
    const names = lobby.players.map((p) => `${p.name}${p.ready ? ' ✅' : ''}${p.id === lobby.hostId ? ' 👑' : ''}`).join('\n');
    const mapName = MAPS[lobby.mapId as keyof typeof MAPS]?.name ?? lobby.mapId;
    let msg = `房間代碼：${lobby.code}\n玩家：\n${names}\n地圖：${mapName} 模式：${lobby.mode}`;
    if (you && you.id === lobby.hostId) {
      msg += '\n\n（你是房主：可開始遊戲）';
    } else {
      msg += '\n\n等待房主開始遊戲…';
    }
    if (this.rosterText) this.rosterText.destroy();
    this.rosterText = makeText(this, this.scale.width / 2, this.scale.height / 2 - 30, msg, 18, '#1d3557');

    if (you?.id === lobby.hostId && lobby.status === 'lobby' && lobby.players.length >= 2) {
      this.showHostControls();
    }
  }

  private hostSwitch: Phaser.GameObjects.Container | null = null;

  private showHostControls(): void {
    if (this.hostSwitch) return;
    const { width, height } = this.scale;
    this.hostSwitch = makeButton({
      scene: this,
      x: width / 2,
      y: height - 196,
      label: `🗺️ 換地圖：${MAPS[this.selectedMap as keyof typeof MAPS]?.name ?? this.selectedMap}`,
      color: 0x8338ec,
      width: 280,
      fontSize: 16,
      onClick: () => {
        const idx = (MAP_IDS.indexOf(this.selectedMap) + 1) % MAP_IDS.length;
        this.selectedMap = MAP_IDS[idx] as string;
        // 只切換本地選擇（按開始遊戲時才送出）；不可直接開始對戰——之前這裡
        // 誤呼叫 client.start()，按換地圖會直接開局（見 DECISIONS D023）。
        // 名單的地圖欄位是伺服器端狀態，要全員同步需另加 'map' 訊息（待辦），
        // 目前按鈕文字即為已選地圖的回饋。
        const label = this.hostSwitch?.getAt(1) as Phaser.GameObjects.Text | undefined;
        label?.setText(`🗺️ 換地圖：${MAPS[this.selectedMap as keyof typeof MAPS]?.name ?? this.selectedMap}`);
        sound.play('click');
      },
    });
    makeButton({
      scene: this,
      x: width / 2,
      y: height - 130,
      label: '🚀 開始遊戲（至少 2 人）',
      color: 0x2a9d8f,
      width: 280,
      onClick: () => {
        this.client.start('classic', this.selectedMap);
      },
    });
  }

  private leave(): void {
    this.joinCleanup?.();
    this.joinCleanup = null;
    this.client.dispose();
    document.getElementById('online-join')?.remove();
    this.scene.start('menu');
  }

  shutdown(): void {
    this.joinCleanup?.();
    this.joinCleanup = null;
    // 顯示清單隨場景停用而銷毀，欄位不可留著失效參照（見 create() 的說明）。
    this.hostSwitch = null;
    this.rosterText = null;
    this.statusText = null;
    document.getElementById('online-join')?.remove();
  }
}
