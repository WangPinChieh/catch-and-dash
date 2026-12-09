/**
 * 程序化音效（WebAudio 合成，無外部素材、無授權問題）。
 * AudioContext 必須在使用者互動後建立/恢復（瀏覽器政策）。
 */

export type SoundName =
  | 'click'
  | 'pickup'
  | 'sprint'
  | 'catch'
  | 'escape'
  | 'win'
  | 'lose'
  | 'slip'
  | 'alert'
  | 'countdown'
  | 'spawn';

export class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private _muted = false;
  private _volume = 0.7;

  constructor(muted = false, volume = 0.7) {
    this._muted = muted;
    this._volume = volume;
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
  }

  setVolume(volume: number): void {
    this._volume = Math.max(0, Math.min(1, volume));
  }

  /** 必須在使用者互動後調用 */
  unlock(): void {
    if (!this.ctx) {
      try {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this._muted ? 0 : this._volume;
        this.master.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private applyGain(): void {
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this._muted ? 0 : this._volume, this.ctx.currentTime, 0.01);
    }
  }

  play(name: SoundName): void {
    if (!this.ctx || !this.master || this._muted) return;
    this.applyGain();
    switch (name) {
      case 'click':
        this.tone(660, 0.06, 'square', 0.25);
        break;
      case 'pickup':
        this.tone(880, 0.08, 'sine', 0.3);
        this.tone(1320, 0.1, 'sine', 0.25, 0.06);
        break;
      case 'sprint':
        this.sweep(300, 900, 0.2, 'sawtooth', 0.15);
        break;
      case 'catch':
        this.tone(220, 0.15, 'square', 0.3);
        this.tone(160, 0.2, 'square', 0.3, 0.1);
        break;
      case 'escape':
        this.tone(523, 0.1, 'sine', 0.3);
        this.tone(659, 0.1, 'sine', 0.3, 0.08);
        this.tone(784, 0.15, 'sine', 0.3, 0.16);
        break;
      case 'win':
        this.tone(523, 0.12, 'triangle', 0.35);
        this.tone(659, 0.12, 'triangle', 0.35, 0.12);
        this.tone(784, 0.12, 'triangle', 0.35, 0.24);
        this.tone(1047, 0.3, 'triangle', 0.35, 0.36);
        break;
      case 'lose':
        this.tone(392, 0.2, 'triangle', 0.3);
        this.tone(330, 0.2, 'triangle', 0.3, 0.18);
        this.tone(262, 0.35, 'triangle', 0.3, 0.36);
        break;
      case 'slip':
        this.sweep(800, 200, 0.25, 'sine', 0.25);
        break;
      case 'alert':
        this.tone(1200, 0.07, 'square', 0.15);
        this.tone(1200, 0.07, 'square', 0.15, 0.12);
        break;
      case 'countdown':
        this.tone(440, 0.08, 'sine', 0.3);
        break;
      case 'spawn':
        this.sweep(200, 600, 0.15, 'triangle', 0.2);
        break;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private sweep(from: number, to: number, dur: number, type: OscillatorType, gain: number): void {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t0);
    osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
}

export const sound = new SoundManager();