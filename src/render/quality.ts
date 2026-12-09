/**
 * Adaptive quality governor.
 *
 * One job: keep the frame time under budget on any device, from a phone with a Mali
 * to a desktop with a discrete card. Two levers, cheapest first:
 *   1. Dynamic render scale — the only lever that scales with fill rate (GPU-bound).
 *   2. Live degrade — drop shadows, thin the grass and point lights when scaling runs out.
 * The tier picked at startup only decides what gets built (AA, shadow map size, tuft
 * counts); everything after that is measured, never guessed.
 */

export type QualityTier = 'ultra' | 'high' | 'medium' | 'low';

export interface QualityPreset {
  readonly tier: QualityTier;
  /** MSAA. Costs ~25-30% fill on integrated GPUs, so only the top tier pays it. */
  readonly antialias: boolean;
  /** Hard ceiling on devicePixelRatio before the dynamic scale is applied. */
  readonly dprCap: number;
  /** Floor for the dynamic render scale (0.6 = 60% linear resolution). */
  readonly minScale: number;
  readonly shadowRes: number;
  /** Frames between shadow-map refreshes. */
  readonly shadowCadence: number;
  readonly shadowExtent: number;
  readonly grassTufts: number;
  readonly grassSpan: number;
  readonly dynamicLights: number;
  readonly rainCount: number;
  readonly ridges: boolean;
}

export const QUALITY_PRESETS: Readonly<Record<QualityTier, QualityPreset>> = {
  ultra: {
    tier: 'ultra',
    antialias: true,
    dprCap: 1.5,
    minScale: 0.72,
    shadowRes: 2048,
    shadowCadence: 12,
    shadowExtent: 30,
    grassTufts: 1400,
    grassSpan: 26,
    dynamicLights: 6,
    rainCount: 360,
    ridges: true,
  },
  high: {
    tier: 'high',
    antialias: false,
    dprCap: 1.15,
    minScale: 0.7,
    shadowRes: 1024,
    shadowCadence: 18,
    shadowExtent: 26,
    grassTufts: 1050,
    grassSpan: 22,
    dynamicLights: 4,
    rainCount: 300,
    ridges: true,
  },
  medium: {
    tier: 'medium',
    antialias: false,
    dprCap: 1.0,
    minScale: 0.65,
    shadowRes: 768,
    shadowCadence: 26,
    shadowExtent: 22,
    grassTufts: 760,
    grassSpan: 18,
    dynamicLights: 3,
    rainCount: 220,
    ridges: true,
  },
  low: {
    tier: 'low',
    antialias: false,
    dprCap: 0.85,
    minScale: 0.5,
    shadowRes: 512,
    shadowCadence: 36,
    shadowExtent: 18,
    grassTufts: 520,
    grassSpan: 15,
    dynamicLights: 2,
    rainCount: 150,
    ridges: false,
  },
};

/** Reads the real GPU string before the renderer is built, so AA/DPR can be chosen cheaply. */
export function probeGpuName(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return 'none';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '') : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return 'unknown';
  }
}

const SOFTWARE_RE = /swiftshader|llvmpipe|software|basic render|angle \(google, vulkan/i;
const STRONG_RE = /rtx|geforce|quadro|radeon rx|radeon pro|radeon vii|arc\(|intel arc|apple m\d/i;
const MOBILE_GPU_RE = /mali|adreno|powervr|videocore|apple a\d/i;

export function detectQualityTier(gpuName: string, isMobileViewport: boolean): QualityTier {
  if (SOFTWARE_RE.test(gpuName)) return 'low';
  if (STRONG_RE.test(gpuName)) return 'ultra';
  if (isMobileViewport || MOBILE_GPU_RE.test(gpuName)) return 'medium';
  return 'high';
}

export type GovernorAction = 'hold' | 'scale' | 'degrade';

interface GovernorOptions {
  /** Called once when the scale changes; applies the new pixel ratio. */
  onScale?: (scale: number) => void;
  /** Called once when the tier is demoted at the floor; applies cheap visual cuts. */
  onDegrade?: (reason: 'low-fps' | 'memory') => void;
}

/**
 * Budget the governor aims at.
 *
 * The signal is the MEAN frame interval, not the p50. On a vsync-locked display the
 * frame times are bimodal (16.7 ms or 33.3 ms); the p50 reads 16.7 even when a fifth of
 * the frames miss, so a p50 governor happily sits at 45 fps believing all is well.
 * The mean sees the misses: 80/20 at 16.7/33.3 averages 20.0 ms and trips the shrink.
 */
const TARGET_MS = 16.7;
const DOWN_MS = 18.2; // mean above this (under ~55 fps) shrinks the buffer
const UP_MS = 15.9; // mean below this (over ~63 fps) earns resolution back
const WINDOW = 40; // frames per evaluation (~0.7 s at 60 Hz)
const SETTLE_MS = 900; // minimum gap between two changes
const SETTLE_FRAMES = 24; // frames discarded after a change (buffer realloc + first paints)
const GROW_WINDOWS = 3; // consecutive fast windows before giving resolution back
/** At the floor, only effects get cut — and only when the framerate is genuinely bad. */
const DEGRADE_MS = 22.5;

/** Scale step is snapped to 2% so tiny float wiggles never reallocate the buffer. */
const SCALE_SNAP = 0.02;

export class QualityGovernor {
  private readonly preset: QualityPreset;
  private readonly options: GovernorOptions;
  private readonly samples = new Float32Array(WINDOW);
  private readonly scratch = new Float32Array(WINDOW);
  private sampleIndex = 0;
  private sampleCount = 0;
  private scale = 1;
  private lastApplyMs = 0;
  private skipFrames = 0;
  private slowWindows = 0;
  private fastWindows = 0;
  private degraded = false;
  private locked = false;
  private firstSampleMs = 0;
  /** Set once a shrink is measured to buy nothing: the limit is CPU, not fill. */
  private scaleFutile = false;
  private verifyPending = false;
  private verifyScaleBefore = 1;
  private verifyMeanBefore = 0;

  constructor(preset: QualityPreset, options: GovernorOptions = {}) {
    this.preset = preset;
    this.options = options;
  }

  get tier(): QualityTier {
    return this.degraded && this.preset.tier !== 'low' ? 'low' : this.preset.tier;
  }

  get renderScale(): number {
    return this.scale;
  }

  get hasDegraded(): boolean {
    return this.degraded;
  }

  /** Perf lab: freeze the governor on one scale so measurements are not chasing it. */
  lockScale(scale: number): void {
    this.scale = Math.min(1, Math.max(0.1, scale));
    this.locked = true;
    this.sampleCount = 0;
    this.sampleIndex = 0;
    this.skipFrames = 8;
    this.verifyPending = false;
    this.scaleFutile = false;
    this.options.onScale?.(this.scale);
  }

  /** Effective device pixel ratio for `renderer.setPixelRatio`. */
  effectiveDpr(devicePixelRatio: number): number {
    const base = Math.min(Math.max(1, devicePixelRatio), this.preset.dprCap);
    return Math.max(0.5, base * this.scale);
  }

  /** Feed one real frame time. Returns what the caller should do about it. */
  sample(frameMs: number, nowMs: number): GovernorAction {
    if (this.locked) return 'hold';
    if (!Number.isFinite(frameMs) || frameMs <= 0) return 'hold';
    // Hidden tabs throttle rAF down to 1 Hz; that is not a frame-rate problem.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return 'hold';

    // Frames right after a change include the buffer realloc and first paints.
    // Measuring them would make the governor read its own resize as "too slow".
    if (this.skipFrames > 0) {
      this.skipFrames--;
      return 'hold';
    }

    // Startup grace: the first seconds are mesh building, shader linking and
    // first-paint cost. Judging quality on them would blur the game for a device
    // that is actually fine once it settles.
    if (this.firstSampleMs === 0) this.firstSampleMs = nowMs;
    if (nowMs - this.firstSampleMs < 3000) return 'hold';

    // Clamp the tail: a single GC pause must not read as "this device is slow".
    this.samples[this.sampleIndex] = Math.min(frameMs, 120);
    this.sampleIndex = (this.sampleIndex + 1) % WINDOW;
    if (this.sampleCount < WINDOW) {
      this.sampleCount++;
      return 'hold';
    }
    if (nowMs - this.lastApplyMs < SETTLE_MS) return 'hold';

    const mean = this.mean();
    const atFloor = this.scale <= this.preset.minScale + 0.0005;

    // Judge the previous shrink on its result. If fewer pixels did not buy frames,
    // the bottleneck is the CPU or the compositor, and shrinking further only makes
    // the picture soft for nothing — so put the resolution back and stop trying.
    if (this.verifyPending) {
      this.verifyPending = false;
      const gain = (this.verifyMeanBefore - mean) / Math.max(1, this.verifyMeanBefore);
      if (gain < 0.04) {
        this.scale = this.verifyScaleBefore;
        this.scaleFutile = true;
        this.skipFrames = SETTLE_FRAMES;
        this.lastApplyMs = nowMs;
        this.options.onScale?.(this.scale);
        return 'scale';
      }
    }

    // Too slow: jump straight to the scale the arithmetic says we need.
    // Cost is pixels, pixels are quadratic in the linear scale, so scale ~ sqrt(budget / actual).
    // A single slow window is not enough — one GC pass, one window drag, one
    // background process would all blur the game for a device that is fine.
    if (mean > DOWN_MS) {
      this.fastWindows = 0;
      if (!atFloor && !this.scaleFutile) {
        this.slowWindows++;
        this.lastApplyMs = nowMs;
        if (this.slowWindows < 2) return 'hold';
        this.slowWindows = 0;
        const ideal = this.scale * Math.sqrt(TARGET_MS / mean);
        const snapped = this.snap(Math.max(this.preset.minScale, Math.min(1, ideal)));
        if (snapped < this.scale - 0.005) {
          this.verifyPending = true;
          this.verifyScaleBefore = this.scale;
          this.verifyMeanBefore = mean;
          this.scale = snapped;
          this.skipFrames = SETTLE_FRAMES;
          this.options.onScale?.(this.scale);
          return 'scale';
        }
        return 'hold';
      }
      // Already as small as we are allowed to go and still far short of budget:
      // buy frames by switching effects off instead of shrinking further.
      this.slowWindows++;
      this.lastApplyMs = nowMs;
      if (this.slowWindows >= 3 && mean > DEGRADE_MS && !this.degraded) {
        this.degraded = true;
        this.slowWindows = 0;
        this.options.onDegrade?.('low-fps');
        return 'degrade';
      }
      if (this.slowWindows > 3) this.slowWindows = 0;
      return 'hold';
    }

    // Comfortably fast: hand resolution back, but only after sustained headroom
    // so one lucky window does not start an up/down oscillation.
    if (mean < UP_MS && this.scale < 0.999) {
      this.slowWindows = 0;
      this.fastWindows++;
      this.lastApplyMs = nowMs;
      if (this.fastWindows >= GROW_WINDOWS) {
        this.fastWindows = 0;
        const ideal = this.scale * Math.sqrt(TARGET_MS / mean);
        const snapped = this.snap(Math.min(1, Math.max(this.scale + SCALE_SNAP, ideal)));
        if (snapped > this.scale + 0.005) {
          this.scale = snapped;
          this.skipFrames = SETTLE_FRAMES;
          this.options.onScale?.(this.scale);
          return 'scale';
        }
      }
      return 'hold';
    }

    this.slowWindows = 0;
    this.fastWindows = 0;
    this.lastApplyMs = nowMs;
    return 'hold';
  }

  private snap(value: number): number {
    return Math.round(value / SCALE_SNAP) * SCALE_SNAP;
  }

  /** Trimmed mean: drop only the worst 3% so GC pauses and the OS scheduler cannot
   *  vote on the quality tier, while missed vsyncs (the other 97%) still count. */
  private mean(): number {
    const n = this.sampleCount;
    const src = this.samples;
    const dst = this.scratch;
    for (let i = 0; i < n; i++) {
      const v = src[i]!;
      let j = i - 1;
      while (j >= 0 && dst[j]! > v) {
        dst[j + 1] = dst[j]!;
        j--;
      }
      dst[j + 1] = v;
    }
    const keep = Math.max(1, Math.round(n * 0.97));
    let sum = 0;
    for (let i = 0; i < keep; i++) sum += dst[i]!;
    return sum / keep;
  }
}
