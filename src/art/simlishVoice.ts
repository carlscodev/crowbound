import { EmotionId, SexAge } from '../core/constants.ts';

const VALDECUERVO_SYLLABLES = [
  'sul', 'var', 'klo', 'mir', 'ten', 'bra', 'nol', 'vok',
  'dar', 'fel', 'gru', 'shil', 'kor', 'lun', 'tam', 'zev',
  'ori', 'bren', 'kal', 'mos', 'rha', 'drel', 'fyn', 'sova',
] as const;

const VOWEL_FORMANTS: readonly [number, number][] = [
  [730, 1090], // a
  [530, 1840], // e
  [270, 2290], // i
  [570, 840],  // o
  [300, 870],  // u
];

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Translates any Spanish line into an expressive invented-language phrase ("Valdecuervino / Simlish")
 * so the offline synth still sounds like a lively fictional dialect while the speech balloon
 * above their head shows the clear Spanish meaning!
 */
export function toValdecuervoDialect(spanishText: string, seedOffset = 0): string {
  const words = spanishText.trim().split(/\s+/).filter((w) => w.length > 0);
  const count = Math.max(2, Math.min(5, Math.ceil(words.length * 0.45)));
  let h = hashString(`${spanishText}#${seedOffset}`);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const s1 = VALDECUERVO_SYLLABLES[h % VALDECUERVO_SYLLABLES.length] ?? 'sul';
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const s2 = VALDECUERVO_SYLLABLES[(h >>> 4) % VALDECUERVO_SYLLABLES.length] ?? 'var';
    out.push(i === 0 ? `${s1[0]!.toUpperCase()}${s1.slice(1)}${s2}` : `${s1}-${s2}`);
  }
  const punct = spanishText.includes('!') ? '!' : spanishText.includes('?') ? '?' : '.';
  return `${out.join(' ')}${punct}`;
}

export interface SpeechProfile {
  sexAge: SexAge;
  ageYears?: number;
  emotion?: EmotionId;
  seed?: number;
  /** Live world position of the speaker, used for real distance attenuation. */
  worldX?: number;
  worldY?: number;
  /** Stable citizen id so a single person never speaks over themselves. */
  speakerId?: number;
}

export type VoiceSlot = 'male' | 'male2' | 'female' | 'female2' | 'child';

const ELEVENLABS_KEY_STORAGE = 'crowbound_elevenlabs_key';
const VOICE_MODE_STORAGE = 'crowbound_voice_mode'; // 'simlish' | 'elevenlabs'

export type VoiceEngineMode = 'simlish' | 'elevenlabs';

/** Beyond this many metres (plus zoom penalty) a line is never fetched or played. */
const MAX_AUDIBLE = 30;
/** Full volume inside this radius. */
const FULL_VOLUME_RADIUS = 4.5;
/** After a rejected key or an empty balance, keep quiet for this long instead of retrying every line. */
const TTS_COOLDOWN_MS = 10 * 60_000;
/** Cooldown per individual speaker so a crowd does not babble on top of itself. */
const SPEAKER_COOLDOWN_MS = 2600;
const MAX_CONCURRENT_LINES = 2;

interface VoiceListener {
  x: number;
  z: number;
  yaw: number;
  camDistance: number;
}

interface ActiveLine {
  source: AudioBufferSourceNode;
  gain: GainNode;
  filter: BiquadFilterNode;
  pan: StereoPannerNode;
  x: number;
  z: number;
  baseGain: number;
  speakerId: number;
  stopAt: number;
}

interface CachedClip {
  buffer: AudioBuffer;
  bytes: number;
  usedAtMs: number;
}

export interface VoiceDebugSnapshot {
  listener: VoiceListener;
  activeLines: number;
  lastDistance: number;
  lastGain: number;
  lastSkipped: boolean;
  cacheSize: number;
  /** HTTP status of the most recent TTS call, 0 when none was made. */
  lastTtsStatus: number;
  /** True while the API is being skipped after a rejected key or exhausted quota. */
  coolingDown: boolean;
  inFlight: number;
}

export class SimlishVoiceEngine {
  private readonly clipCache = new Map<string, CachedClip>();
  /** One network request per unique line, even when several speakers ask for it at once. */
  private readonly inFlight = new Map<string, Promise<AudioBuffer | null>>();
  /** After a rejected or quota-blocked response, stop asking until this timestamp. */
  private ttsCooldownUntilMs = 0;
  private lastTtsStatus = 0;
  private readonly lastSpokeBySpeaker = new Map<number, number>();
  private readonly activeLines = new Set<ActiveLine>();
  private cachedBytes = 0;
  private mode: VoiceEngineMode = 'elevenlabs';
  private customElevenKey = '';
  private listener: VoiceListener = { x: 0, z: 0, yaw: 0, camDistance: 24 };
  private lastDistance = Number.POSITIVE_INFINITY;
  private lastGain = 0;
  private lastSkipped = false;

  constructor() {
    if (typeof window !== 'undefined') {
      const savedMode = window.localStorage.getItem(VOICE_MODE_STORAGE);
      if (savedMode === 'elevenlabs' || savedMode === 'simlish') {
        this.mode = savedMode;
      }
      this.customElevenKey = window.localStorage.getItem(ELEVENLABS_KEY_STORAGE) ?? '';
    }
  }

  getMode(): VoiceEngineMode {
    return this.mode;
  }

  setMode(mode: VoiceEngineMode): void {
    this.mode = mode;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(VOICE_MODE_STORAGE, mode);
    }
  }

  getCustomApiKey(): string {
    return this.customElevenKey;
  }

  setCustomApiKey(key: string): void {
    this.customElevenKey = key.trim();
    if (typeof window !== 'undefined') {
      if (this.customElevenKey) {
        window.localStorage.setItem(ELEVENLABS_KEY_STORAGE, this.customElevenKey);
        this.setMode('elevenlabs');
      } else {
        window.localStorage.removeItem(ELEVENLABS_KEY_STORAGE);
      }
    }
  }

  /** Camera listener keeps voices anchored to the world instead of the screen. */
  setListener(x: number, z: number, yaw: number, camDistance: number): void {
    this.listener = { x, z, yaw, camDistance };
  }

  getDebugSnapshot(): VoiceDebugSnapshot {
    return {
      listener: this.listener,
      activeLines: this.activeLines.size,
      lastDistance: Math.round(this.lastDistance * 10) / 10,
      lastGain: Math.round(this.lastGain * 1000) / 1000,
      lastSkipped: this.lastSkipped,
      cacheSize: this.clipCache.size,
      lastTtsStatus: this.lastTtsStatus,
      coolingDown: Date.now() < this.ttsCooldownUntilMs,
      inFlight: this.inFlight.size,
    };
  }

  /**
   * Effective distance from the camera listener: ground distance plus a penalty for zooming out,
   * so a far-away camera never hears distant villagers at full volume.
   */
  private distanceToSpatial(x: number, z: number): number {
    const planar = Math.hypot(x - this.listener.x, z - this.listener.z);
    const zoomPenalty = Math.max(0, this.listener.camDistance - 16) * 0.95;
    return planar + zoomPenalty;
  }

  private spatialGain(distance: number): number {
    if (distance >= MAX_AUDIBLE) return 0;
    const t = Math.max(0, Math.min(1, (MAX_AUDIBLE - distance) / (MAX_AUDIBLE - FULL_VOLUME_RADIUS)));
    return Math.pow(t, 1.55);
  }

  private spatialPan(x: number, z: number): number {
    const dx = x - this.listener.x;
    const dz = z - this.listener.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.001) return 0;
    // Camera right vector for a camera orbiting focus at yaw: (cos(yaw), -sin(yaw)).
    const right = (dx * Math.cos(this.listener.yaw) - dz * Math.sin(this.listener.yaw)) / len;
    return Math.max(-0.82, Math.min(0.82, right * 0.82));
  }

  private spatialCutoff(distance: number): number {
    const t = Math.max(0, Math.min(1, 1 - distance / MAX_AUDIBLE));
    return 1900 + t * t * 11500;
  }

  private pickSlot(profile: SpeechProfile): VoiceSlot {
    if (profile.sexAge === SexAge.Child) return 'child';
    const seed = (profile.seed ?? 0) >>> 0;
    if (profile.sexAge === SexAge.Woman) {
      return ((seed >>> 3) & 1) === 0 ? 'female' : 'female2';
    }
    return ((seed >>> 3) & 1) === 0 ? 'male' : 'male2';
  }

  /**
   * Speaks a line:
   * - `elevenlabs` mode streams a real human voice over the same-origin `/api/tts/speak` proxy.
   * - Every clip is decoded and played through a live 3D graph (gain, pan, distance filter),
   *   so volume always matches the camera's real distance to the speaker.
   * - Falls back to 100% offline WebAudio vowel-formant speech when offline or unequipped.
   */
  speak(
    ctx: AudioContext | null,
    destination: AudioNode | null,
    spanishText: string,
    profile: SpeechProfile,
    muted: boolean,
  ): void {
    if (muted) return;

    const x = profile.worldX ?? this.listener.x;
    const z = profile.worldY ?? this.listener.z;
    const distance = this.distanceToSpatial(x, z);
    const gain = this.spatialGain(distance);
    this.lastDistance = distance;
    this.lastGain = gain;
    this.lastSkipped = distance >= MAX_AUDIBLE;
    if (distance >= MAX_AUDIBLE) return;

    const speakerId = profile.speakerId ?? -1;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (speakerId >= 0) {
      const last = this.lastSpokeBySpeaker.get(speakerId) ?? 0;
      if (nowMs - last < SPEAKER_COOLDOWN_MS) return;
      this.lastSpokeBySpeaker.set(speakerId, nowMs);
    }
    if (this.activeLines.size >= MAX_CONCURRENT_LINES) return;

    const dialectPhrase = toValdecuervoDialect(spanishText, profile.seed ?? 0);

    if (this.mode === 'elevenlabs' && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      void this.speakViaElevenLabs(ctx, destination, spanishText, dialectPhrase, profile, x, z);
      return;
    }

    if (ctx && destination && ctx.state === 'running') {
      this.playProceduralSimlish(ctx, destination, dialectPhrase, profile);
    }
  }

  private async speakViaElevenLabs(
    ctx: AudioContext | null,
    destination: AudioNode | null,
    spokenText: string,
    fallbackPhrase: string,
    profile: SpeechProfile,
    x: number,
    z: number,
  ): Promise<void> {
    if (!ctx || !destination) {
      if (ctx && ctx.state === 'running') {
        this.playProceduralSimlish(ctx, ctx.destination, fallbackPhrase, profile);
      }
      return;
    }

    const slot = this.pickSlot(profile);
    const cacheKey = `${slot}:${spokenText}`;
    const cached = this.clipCache.get(cacheKey);
    const canPlayCached = cached ? this.playBuffer(ctx, destination, cached.buffer, x, z, profile) : false;
    if (cached && canPlayCached) {
      cached.usedAtMs = Date.now();
      return;
    }

    if (Date.now() < this.ttsCooldownUntilMs) {
      // The API said no recently (bad key or empty credit balance): speak locally, ask again later.
      this.playProceduralSimlish(ctx, destination, fallbackPhrase, profile);
      return;
    }

    let pending = this.inFlight.get(cacheKey);
    if (!pending) {
      pending = this.requestClip(ctx, slot, spokenText, cacheKey);
      this.inFlight.set(cacheKey, pending);
      const clear = () => this.inFlight.delete(cacheKey);
      void pending.then(clear, clear);
    }
    const buffer = await pending;
    if (!buffer) {
      this.playProceduralSimlish(ctx, destination, fallbackPhrase, profile);
      return;
    }
    if (!this.playBuffer(ctx, destination, buffer, x, z, profile)) {
      this.playProceduralSimlish(ctx, destination, fallbackPhrase, profile);
    }
  }

  /** Single network call for one unique line; shared by every speaker waiting on it. */
  private async requestClip(
    ctx: AudioContext,
    slot: string,
    spokenText: string,
    cacheKey: string,
  ): Promise<AudioBuffer | null> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.customElevenKey) {
        headers['X-ElevenLabs-Key'] = this.customElevenKey;
      }
      const res = await fetch(`/api/tts/speak?slot=${slot}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: spokenText.slice(0, 160),
          voiceSlot: slot,
          model_id: 'eleven_flash_v2_5',
          voice_settings: {
            stability: 0.48,
            similarity_boost: 0.78,
            style: 0.28,
          },
        }),
      });
      this.lastTtsStatus = res.status;
      if (res.status === 204 || !res.ok) {
        if (res.status === 204 || res.status === 401 || res.status === 402 || res.status === 403 || res.status === 429) {
          this.ttsCooldownUntilMs = Date.now() + TTS_COOLDOWN_MS;
        }
        return null;
      }
      const bytes = await res.arrayBuffer();
      if (bytes.byteLength < 512) return null;
      const buffer = await ctx.decodeAudioData(bytes.slice(0));
      this.storeClip(cacheKey, buffer, bytes.byteLength);
      return buffer;
    } catch {
      return null;
    }
  }

  private storeClip(key: string, buffer: AudioBuffer, bytes: number): void {
    const existing = this.clipCache.get(key);
    if (existing) {
      this.cachedBytes -= existing.bytes;
      this.clipCache.delete(key);
    }
    this.clipCache.set(key, { buffer, bytes, usedAtMs: Date.now() });
    this.cachedBytes += bytes;

    // LRU eviction: cap both entry count and decoded payload (~6 MB).
    while (this.clipCache.size > 64 || this.cachedBytes > 6_000_000) {
      let oldestKey: string | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [k, v] of this.clipCache.entries()) {
        if (k === key) continue;
        if (v.usedAtMs < oldestAt) {
          oldestAt = v.usedAtMs;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const old = this.clipCache.get(oldestKey);
      if (old) this.cachedBytes -= old.bytes;
      this.clipCache.delete(oldestKey);
    }
  }

  private playBuffer(
    ctx: AudioContext,
    destination: AudioNode,
    buffer: AudioBuffer,
    x: number,
    z: number,
    profile: SpeechProfile,
  ): boolean {
    if (ctx.state !== 'running') return false;
    const distance = this.distanceToSpatial(x, z);
    const baseGain = this.spatialGain(distance);
    if (baseGain <= 0.001) return true; // Audible radius exceeded: treat as intentionally silent.
    if (this.activeLines.size >= MAX_CONCURRENT_LINES + 2) return false;

    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = this.spatialCutoff(distance);
      filter.Q.value = 0.35;

      const pan = ctx.createStereoPanner();
      pan.pan.value = this.spatialPan(x, z);

      const gain = ctx.createGain();
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(baseGain, now + 0.035);

      source.connect(filter);
      filter.connect(pan);
      pan.connect(gain);
      gain.connect(destination);

      const line: ActiveLine = {
        source,
        gain,
        filter,
        pan,
        x,
        z,
        baseGain,
        speakerId: profile.speakerId ?? -1,
        stopAt: 0,
      };
      this.activeLines.add(line);
      source.onended = (): void => {
        this.activeLines.delete(line);
        try {
          source.disconnect();
          filter.disconnect();
          pan.disconnect();
          gain.disconnect();
        } catch {
          // Nodes already torn down.
        }
      };
      source.start(now);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Called every frame: re-evaluates each live line against the camera so voices fade,
   * muffle and pan as the player pans and zooms. Far lines are cut instead of played loud.
   */
  updateSpatial(forceStop = false): void {
    for (const line of this.activeLines) {
      const ctx = line.gain.context;
      const now = ctx.currentTime;
      const distance = forceStop ? MAX_AUDIBLE + 1 : this.distanceToSpatial(line.x, line.z);
      const gain = forceStop ? 0 : this.spatialGain(distance);
      const target = gain * (line.baseGain > 0 ? 1 : 1);
      if (gain <= 0.0005) {
        if (line.stopAt === 0) {
          line.gain.gain.cancelScheduledValues(now);
          line.gain.gain.setTargetAtTime(0.0001, now, 0.06);
          line.stopAt = now + 0.22;
        }
        if (line.stopAt > 0 && now >= line.stopAt) {
          try {
            line.source.stop();
          } catch {
            // Already stopped.
          }
          this.activeLines.delete(line);
        }
        continue;
      }
      if (line.stopAt !== 0) continue;
      line.gain.gain.setTargetAtTime(target, now, 0.08);
      line.filter.frequency.setTargetAtTime(this.spatialCutoff(distance), now, 0.12);
      line.pan.pan.setTargetAtTime(this.spatialPan(line.x, line.z), now, 0.1);
    }
  }

  stopAll(): void {
    for (const line of this.activeLines) {
      try {
        line.source.stop();
      } catch {
        // Already stopped.
      }
    }
    this.activeLines.clear();
  }

  /** 100% Offline Multi-Syllable Vowel-Formant Speech, used whenever a real clip cannot play. */
  playProceduralSimlish(
    ctx: AudioContext,
    destination: AudioNode,
    phrase: string,
    profile: SpeechProfile,
  ): void {
    const x = profile.worldX;
    const z = profile.worldY;
    if (x !== undefined && z !== undefined && this.distanceToSpatial(x, z) >= MAX_AUDIBLE) return;

    const startT = ctx.currentTime + 0.015;
    let h = hashString(`${phrase}:${profile.seed ?? 1}`);
    const isElder = (profile.ageYears ?? 28) >= 64;
    const baseFreq =
      profile.sexAge === SexAge.Child
        ? 355
        : profile.sexAge === SexAge.Woman
          ? (isElder ? 215 : 262)
          : (isElder ? 124 : 154);

    const emotionShift =
      profile.emotion === EmotionId.Alegre || profile.emotion === EmotionId.Enamorado
        ? 1.12
        : profile.emotion === EmotionId.Triste || profile.emotion === EmotionId.Cansado
          ? 0.88
          : profile.emotion === EmotionId.Enfadado
            ? 0.94
            : 1.0;

    const syllables = Math.max(3, Math.min(6, 3 + (h % 4)));
    let cursor = startT;

    for (let i = 0; i < syllables; i++) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      const dur = 0.085 + ((h & 255) / 255) * 0.065;
      const gap = 0.024 + (((h >>> 8) & 127) / 127) * 0.032;
      const vowel = VOWEL_FORMANTS[(h >>> 16) % VOWEL_FORMANTS.length] ?? [530, 1840];

      const pitchJit = 0.88 + (((h >>> 4) & 63) / 63) * 0.28;
      const f0 = baseFreq * emotionShift * pitchJit;
      const endInflection = i === syllables - 1 ? (phrase.endsWith('?') ? 1.24 : 0.84) : 1.04;

      const osc = ctx.createOscillator();
      osc.type = profile.sexAge === SexAge.Woman ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(f0, cursor);
      osc.frequency.exponentialRampToValueAtTime(Math.max(70, f0 * endInflection), cursor + dur);

      // Dual formant bandpass resonators give true human-like spoken vowels ("ma-ra-sul!")
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(vowel[0], cursor);
      f1.Q.value = 3.8;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(vowel[1], cursor);
      f2.Q.value = 4.6;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, cursor);
      env.gain.linearRampToValueAtTime(0.18, cursor + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);

      osc.connect(f1);
      osc.connect(f2);
      f1.connect(env);
      f2.connect(env);
      env.connect(destination);

      osc.start(cursor);
      osc.stop(cursor + dur + 0.015);
      cursor += dur + gap;
    }
  }
}
