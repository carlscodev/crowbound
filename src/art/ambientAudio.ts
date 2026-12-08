import { SeededRng } from '../core/rng.ts';
import type { AudioCue } from '../core/types.ts';

/**
 * 100% Procedural Web Audio API Soundscape:
 * - Filtered wind noise bed
 * - Daytime birds & nighttime crickets blended dynamically by time of day
 * - Market bell, wooden construction mallet tap, soft voice chime, dog bark
 * - Strictly muted until first user gesture; automatically suspends when tab is backgrounded.
 */
export class AmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private unlocked = false;
  private muted = true;
  private dayTime = 0.35;
  private nextAmbientAt = 0;
  private readonly rng = new SeededRng(91023);

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private readonly onVisibilityChange = (): void => {
    if (!this.ctx) return;
    if (document.hidden) {
      void this.ctx.suspend().catch(() => {});
    } else if (!this.muted && this.unlocked) {
      void this.ctx.resume().catch(() => {});
    }
  };

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (this.unlocked) {
      if (!this.muted && this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? (window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.16;
      this.masterGain.connect(this.ctx.destination);
      this.setupWindBed();
      this.setupRainBed();
      this.unlocked = true;
      this.muted = false;
      void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted && !this.unlocked) {
      this.unlock();
      return;
    }
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.16, now, 0.08);
    if (muted) {
      void this.ctx.suspend().catch(() => {});
    } else {
      void this.ctx.resume().catch(() => {});
    }
  }

  private setupWindBed(): void {
    if (!this.ctx || !this.masterGain) return;
    const length = this.ctx.sampleRate * 3;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = this.rng.range(-1, 1);
      last = (last + 0.025 * white) / 1.025;
      data[i] = last * 2.8;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 1.4;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.22;

    src.connect(filter);
    filter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    src.start();
  }

  private setupRainBed(): void {
    if (!this.ctx || !this.masterGain) return;
    const length = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = this.rng.range(-1, 1) * 0.5;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1850;
    filter.Q.value = 0.65;

    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;

    src.connect(filter);
    filter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    src.start();
  }

  update(dayTime: number, cues: readonly AudioCue[], windSpeed = 0.6, rainIntensity = 0): void {
    this.dayTime = dayTime;
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const isNight = this.dayTime < 0.23 || this.dayTime > 0.78;
    if (this.windGain) {
      const targetWind = (isNight ? 0.16 : 0.22) * Math.max(0.6, Math.min(2.2, windSpeed));
      this.windGain.gain.setTargetAtTime(targetWind, now, 0.45);
    }
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(Math.max(0, Math.min(1, rainIntensity)) * 0.28, now, 0.6);
    }

    if (now >= this.nextAmbientAt) {
      if (isNight) {
        this.playCricket(now);
        this.nextAmbientAt = now + this.rng.range(1.4, 3.2);
      } else {
        this.playBirdChirp(now);
        this.nextAmbientAt = now + this.rng.range(2.2, 5.4);
      }
    }

    for (let i = 0; i < Math.min(2, cues.length); i++) {
      const cue = cues[i];
      if (!cue) continue;
      if (cue.kind === 'bell') this.playMarketBell(now, cue.intensity);
      else if (cue.kind === 'hammer') this.playConstructionTap(now, cue.intensity);
      else if (cue.kind === 'voice') this.playVoiceChime(now, cue.intensity);
      else if (cue.kind === 'bark') this.playDogBark(now, cue.intensity);
      else if (cue.kind === 'feast') this.playMarketBell(now, 0.65);
      else if (cue.kind === 'splash') this.playWaterSplash(now, cue.intensity);
      else if (cue.kind === 'clash') this.playWeaponClash(now, cue.intensity);
      else if (cue.kind === 'miracle') this.playMiracleChord(now, cue.intensity);
      else if (cue.kind === 'thunder') this.playThunder(now, cue.intensity);
      else if (cue.kind === 'demolish') this.playDemolishThud(now, cue.intensity);
    }
  }

  private playBirdChirp(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const base = this.rng.range(1800, 2900);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 1.32, t + 0.06);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, t + 0.14);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.06, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  private playCricket(t: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = this.rng.range(3800, 4400);
    gain.gain.setValueAtTime(0.0001, t);
    for (let p = 0; p < 3; p++) {
      const st = t + p * 0.075;
      gain.gain.linearRampToValueAtTime(0.032, st + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.06);
    }
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  private playMarketBell(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.11 * intensity, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.7);
  }

  private playConstructionTap(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.06);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.14 * intensity, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  private playVoiceChime(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.09);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.05 * intensity, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  private playDogBark(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(175, t + 0.11);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 720;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.09 * intensity, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  private playWaterSplash(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const len = Math.floor(this.ctx.sampleRate * 0.18);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.exp(-i / (len * 0.35));
      ch[i] = this.rng.range(-1, 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100, t);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.16);
    const gain = this.ctx.createGain();
    gain.gain.value = 0.11 * intensity;
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
  }

  private playWeaponClash(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1480, t);
    osc.frequency.exponentialRampToValueAtTime(620, t + 0.12);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.11 * intensity, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  private playMiracleChord(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    for (const freq of [523.25, 659.25, 783.99]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.055 * intensity, t + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.0);
    }
  }

  private playThunder(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(92, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 1.4);
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 140;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.28 * intensity, t + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.55);
    osc.connect(lpf);
    lpf.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 1.6);
  }

  private playDemolishThud(t: number, intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.18);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.18 * intensity, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  destroy(): void {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
