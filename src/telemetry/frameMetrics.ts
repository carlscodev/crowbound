export interface FrameTelemetrySnapshot {
  fps: number;
  p50FrameMs: number;
  p95FrameMs: number;
  drawCalls: number;
  activeEntities: number;
  tickMs: number;
  cachedChunks: number;
  blurDegraded: boolean;
}

const SAMPLE_WINDOW = 120;

export class FrameMetrics {
  private readonly samples = new Float32Array(SAMPLE_WINDOW);
  private readonly sortedScratch = new Float32Array(SAMPLE_WINDOW);
  private writeIndex = 0;
  private count = 0;
  private lastFrameTs = 0;
  private drawCalls = 0;
  private activeEntities = 0;
  private tickMs = 0;
  private cachedChunks = 0;
  private blurDegraded = false;
  private lowFpsStreak = 0;
  private highFpsStreak = 0;

  recordFrame(nowMs: number, drawCalls: number, activeEntities: number, tickMs: number, cachedChunks: number): void {
    this.drawCalls = drawCalls;
    this.activeEntities = activeEntities;
    this.tickMs = tickMs;
    this.cachedChunks = cachedChunks;

    if (this.lastFrameTs > 0) {
      const dt = Math.max(0.5, Math.min(250, nowMs - this.lastFrameTs));
      this.samples[this.writeIndex] = dt;
      this.writeIndex = (this.writeIndex + 1) % SAMPLE_WINDOW;
      if (this.count < SAMPLE_WINDOW) this.count++;
    }
    this.lastFrameTs = nowMs;

    if (this.count >= 30 && this.writeIndex % 15 === 0) {
      const p50 = this.computePercentile(0.5);
      const p50Fps = p50 > 0 ? 1000 / p50 : 60;
      if (p50Fps < 55) {
        this.lowFpsStreak++;
        this.highFpsStreak = 0;
        if (this.lowFpsStreak >= 3) this.blurDegraded = true;
      } else if (p50Fps >= 57) {
        this.highFpsStreak++;
        this.lowFpsStreak = 0;
        if (this.highFpsStreak >= 4) this.blurDegraded = false;
      }
    }
  }

  private computePercentile(p: number): number {
    if (this.count === 0) return 16.67;
    for (let i = 0; i < this.count; i++) {
      this.sortedScratch[i] = this.samples[i] ?? 16.67;
    }
    const slice = this.sortedScratch.subarray(0, this.count);
    slice.sort();
    const idx = Math.min(this.count - 1, Math.max(0, Math.floor((this.count - 1) * p)));
    return slice[idx] ?? 16.67;
  }

  isBlurDegraded(): boolean {
    return this.blurDegraded;
  }

  getSnapshot(): FrameTelemetrySnapshot {
    const p50 = this.computePercentile(0.5);
    const p95 = this.computePercentile(0.95);
    return {
      fps: p50 > 0 ? Math.round((1000 / p50) * 10) / 10 : 60,
      p50FrameMs: Math.round(p50 * 100) / 100,
      p95FrameMs: Math.round(p95 * 100) / 100,
      drawCalls: this.drawCalls,
      activeEntities: this.activeEntities,
      tickMs: Math.round(this.tickMs * 100) / 100,
      cachedChunks: this.cachedChunks,
      blurDegraded: this.blurDegraded,
    };
  }
}
