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
  private selectedMap: string = 'amusement';

  constructor() {
    super('online');
  }

  create(): void {
    const { width, height } = this.scale;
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
        /* GameScene 处理 */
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
      y: height - 130,
      label: `🗺️ 换地圖：${MAPS[this.selectedMap as keyof typeof MAPS]?.name ?? this.selectedMap}`,
      color: 0x8338ec,
      width: 280,
      fontSize: 16,
      onClick: () => {
        const idx = (MAP_IDS.indexOf(this.selectedMap) + 1) % MAP_IDS.length;
        this.selectedMap = MAP_IDS[idx] as string;
        this.client.start('classic', this.selectedMap);
        sound.play('click');
      },
    });
    makeButton({
      scene: this,
      x: width / 2,
      y: height - 66,
      label: '🚀 開始遊戲（至少 2 人）',
      color: 0x2a9d8f,
      width: 280,
      onClick: () => {
        this.client.start('classic', this.selectedMap);
      },
    });
  }

  private leave(): void {
    this.client.dispose();
    document.getElementById('online-join')?.remove();
    this.scene.start('menu');
  }

  shutdown(): void {
    document.getElementById('online-join')?.remove();
  }
}
