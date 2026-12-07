/**
 * Deterministic PRNG utilities.
 * Unseeded global randomness is strictly prohibited across the entire codebase.
 */

export function mix32(h: number): number {
  let x = h | 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

export function hashCoords(seed: number, x: number, y: number, salt = 0): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = mix32(h ^ Math.imul(x | 0, 0x27d4eb2d));
  h = mix32(h ^ Math.imul(y | 0, 0x165667b1));
  h = mix32(h ^ Math.imul(salt | 0, 0x85ebca6b));
  return h >>> 0;
}

/**
 * Pure stateless step for Mulberry32 stored inside TypedArrays (per-citizen / per-entity).
 * Returns [nextState, floatInUnitRange].
 */
export function mulberryStep(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const out = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [next, out];
}

export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) || 0x1a2b3c4d;
  }

  getState(): number {
    return this.state >>> 0;
  }

  setState(state: number): void {
    this.state = (state >>> 0) || 0x1a2b3c4d;
  }

  next(): number {
    const [nextState, value] = mulberryStep(this.state);
    this.state = nextState;
    return value;
  }

  int(minInclusive: number, maxExclusive: number): number {
    if (maxExclusive <= minInclusive) return minInclusive;
    return minInclusive + Math.floor(this.next() * (maxExclusive - minInclusive));
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    const idx = this.int(0, items.length);
    const val = items[idx];
    if (val === undefined) {
      throw new Error('SeededRng.pick called with empty array');
    }
    return val;
  }

  fork(salt: number): SeededRng {
    return new SeededRng(mix32(this.state ^ salt));
  }
}
