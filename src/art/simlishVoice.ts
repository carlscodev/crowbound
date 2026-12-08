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
 * so spoken audio sounds like a lively fictional dialect (Sims / Minecraft villagers) while the
 * speech balloon above their head shows the clear Spanish meaning!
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
}

const ELEVENLABS_KEY_STORAGE = 'crowbound_elevenlabs_key';
const VOICE_MODE_STORAGE = 'crowbound_voice_mode'; // 'simlish' | 'elevenlabs'

export type VoiceEngineMode = 'simlish' | 'elevenlabs';

export class SimlishVoiceEngine {
  private readonly clipCache = new Map<string, string>();
  private lastSpokeAtMs = 0;
  private activeAudioEl: HTMLAudioElement | null = null;
  private mode: VoiceEngineMode = 'simlish';
  private customElevenKey = '';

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

  /**
   * Speaks an invented-language Valdecuervo utterance:
   * - In `elevenlabs` mode (online), calls `/api/tts/speak` for expressive fictional-dialect voice audio
   * - Always falls back instantly to 100% offline WebAudio vowel-formant Simlish speech!
   */
  speak(
    ctx: AudioContext | null,
    destination: AudioNode | null,
    spanishText: string,
    profile: SpeechProfile,
    muted: boolean,
  ): void {
    if (muted) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastSpokeAtMs < 1350) return;
    this.lastSpokeAtMs = nowMs;

    const dialectPhrase = toValdecuervoDialect(spanishText, profile.seed ?? 0);

    if (this.mode === 'elevenlabs' && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      void this.speakViaElevenLabs(dialectPhrase, profile).then((ok) => {
        if (!ok && ctx && destination && ctx.state === 'running') {
          this.playProceduralSimlish(ctx, destination, dialectPhrase, profile);
        }
      });
      return;
    }

    if (ctx && destination && ctx.state === 'running') {
      this.playProceduralSimlish(ctx, destination, dialectPhrase, profile);
    }
  }

  private async speakViaElevenLabs(dialectPhrase: string, profile: SpeechProfile): Promise<boolean> {
    const voiceSlot =
      profile.sexAge === SexAge.Woman ? 'female' : profile.sexAge === SexAge.Child ? 'child' : 'male';
    const cacheKey = `${voiceSlot}:${dialectPhrase}`;
    const cachedUrl = this.clipCache.get(cacheKey);
    if (cachedUrl) {
      return this.playAudioUrl(cachedUrl);
    }

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.customElevenKey) {
        headers['X-ElevenLabs-Key'] = this.customElevenKey;
      }
      const res = await fetch('/api/tts/speak', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: dialectPhrase,
          voiceSlot,
        }),
      });
      if (!res.ok) return false;
      const blob = await res.blob();
      if (blob.size < 256) return false;
      const url = URL.createObjectURL(blob);
      if (this.clipCache.size > 48) {
        const oldest = this.clipCache.keys().next().value;
        if (oldest) {
          const oldUrl = this.clipCache.get(oldest);
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          this.clipCache.delete(oldest);
        }
      }
      this.clipCache.set(cacheKey, url);
      return this.playAudioUrl(url);
    } catch {
      return false;
    }
  }

  private playAudioUrl(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        if (this.activeAudioEl) {
          this.activeAudioEl.pause();
        }
        const el = new Audio(url);
        el.volume = 0.58;
        this.activeAudioEl = el;
        el.play()
          .then(() => resolve(true))
          .catch(() => resolve(false));
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * 100% Offline Multi-Syllable Vowel-Formant Simlish Speech Synthesizer:
   * Emits charming Sims/Minecraft-villager-style melodic gibberish syllables tailored to
   * sex, age (child/adult/elder), and emotional cadence!
   */
  playProceduralSimlish(
    ctx: AudioContext,
    destination: AudioNode,
    phrase: string,
    profile: SpeechProfile,
  ): void {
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
