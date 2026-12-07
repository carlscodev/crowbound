import { hashCoords } from '../core/rng.ts';

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function gradDot(hash: number, x: number, y: number): number {
  switch (hash & 7) {
    case 0:
      return x + y;
    case 1:
      return -x + y;
    case 2:
      return x - y;
    case 3:
      return -x - y;
    case 4:
      return x;
    case 5:
      return -x;
    case 6:
      return y;
    default:
      return -y;
  }
}

export function gradientNoise2D(seed: number, x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const u = fade(xf);
  const v = fade(yf);

  const n00 = gradDot(hashCoords(seed, xi, yi, 11), xf, yf);
  const n10 = gradDot(hashCoords(seed, xi + 1, yi, 11), xf - 1, yf);
  const n01 = gradDot(hashCoords(seed, xi, yi + 1, 11), xf, yf - 1);
  const n11 = gradDot(hashCoords(seed, xi + 1, yi + 1, 11), xf - 1, yf - 1);

  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

export function fbm2D(
  seed: number,
  x: number,
  y: number,
  octaves = 4,
  lacunarity = 2.02,
  gain = 0.5,
): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    sum += amp * gradientNoise2D((seed + i * 1013) | 0, x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }

  return norm > 0 ? sum / norm : 0;
}

export function valueNoise2D(seed: number, x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = fade(xf);
  const v = fade(yf);

  const h00 = (hashCoords(seed, xi, yi, 29) & 0xffff) / 65535;
  const h10 = (hashCoords(seed, xi + 1, yi, 29) & 0xffff) / 65535;
  const h01 = (hashCoords(seed, xi, yi + 1, 29) & 0xffff) / 65535;
  const h11 = (hashCoords(seed, xi + 1, yi + 1, 29) & 0xffff) / 65535;

  return lerp(lerp(h00, h10, u), lerp(h01, h11, u), v);
}

/**
 * Signed distance to the primary winding river channel and secondary tributaries.
 * Negative values indicate inside water; 0 is shoreline; positive is dry land.
 * Engineered so a scenic river meanders ~11 tiles east/south of settlement origin (0, 0).
 */
export function riverSignedDistance(seed: number, wx: number, wy: number): number {
  // Primary north-south river meandering near x ~= 11..15 at y=0
  const warpY = fbm2D(seed ^ 0x41c64e6d, wy * 0.032, wx * 0.015, 3) * 14.5;
  const centerLineX = 12.2 + Math.sin(wy * 0.055) * 4.5 + warpY;
  const halfWidthMain = 2.05 + (valueNoise2D(seed ^ 0x3311, wy * 0.08, 0.5) - 0.5) * 0.7;
  const distMain = Math.abs(wx - centerLineX) - halfWidthMain;

  // Periodic regional river channels across the infinite world (every ~64 tiles)
  const cellX = Math.floor((wx + 32) / 64);
  const localX = wx - cellX * 64;
  let distRegional = 99;
  if (cellX !== 0) {
    const regionalCenter = fbm2D(seed ^ 0x2f6e2b1, wy * 0.028 + cellX * 7.3, cellX * 3.1, 3) * 16;
    const regionalWidth = 1.8 + valueNoise2D(seed ^ 0x7719, wy * 0.07, cellX) * 0.7;
    distRegional = Math.abs(localX - regionalCenter) - regionalWidth;
  }

  // East-west tributary far south/north (never cuts through plaza at 0,0)
  const tribWarp = fbm2D(seed ^ 0x91e10da5, wx * 0.035, wy * 0.018, 3) * 10;
  const tribY = 25 + Math.cos(wx * 0.04) * 4 + tribWarp;
  const distTrib = Math.abs(wy - tribY) - 1.55;

  // Gentle pond lakes far from plaza
  const distOrigin = Math.hypot(wx, wy);
  let distLake = 99;
  if (distOrigin > 20) {
    const lakeVal = fbm2D(seed ^ 0x51a7b3, wx * 0.045, wy * 0.045, 3);
    distLake = (lakeVal + 0.42) * 18;
  }

  return Math.min(distMain, distRegional, distTrib, distLake);
}
