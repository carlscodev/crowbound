import { RegionBiome } from '../core/constants.ts';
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
 * Macro continental biome classifier creating distinct large regions across the world:
 * Pradera, Bosque, Desierto Dorado, Barro, Meseta de Piedra, Tierra Fértil & Caldera Volcánica.
 */
export function sampleRegionBiome(seed: number, wx: number, wy: number): RegionBiome {
  const distOrigin = Math.hypot(wx, wy);
  if (distOrigin < 20) return RegionBiome.Meadow;

  const temp = fbm2D(seed ^ 0x4a391b, wx * 0.013, wy * 0.013, 3);
  const hum = fbm2D(seed ^ 0x7c1f93, wx * 0.014 + 41, wy * 0.014 - 27, 3);
  const ridge = fbm2D(seed ^ 0x2d8a55, wx * 0.018 - 19, wy * 0.018 + 33, 3);

  if (ridge > 0.34 && temp > 0.06 && distOrigin > 32) return RegionBiome.Volcanic;
  if (temp > 0.14 && hum < 0.02) return RegionBiome.Desert;
  if (hum > 0.22 && temp > -0.08) return RegionBiome.Mudland;
  if (ridge > 0.19) return RegionBiome.StonePlateau;
  if (hum > 0.05 && temp < 0.06) return RegionBiome.Forest;
  if (temp > -0.02 && hum >= -0.06 && hum <= 0.10) return RegionBiome.FertileDirt;
  return RegionBiome.Meadow;
}

/**
 * Natural volcanic lava pools & vents inside Volcanic Caldera regions (plus rare deep fissures).
 */
export function isNaturalLava(seed: number, wx: number, wy: number): boolean {
  if (Math.hypot(wx, wy) < 30) return false;
  const biome = sampleRegionBiome(seed, wx, wy);
  if (biome !== RegionBiome.Volcanic) return false;
  const vent = fbm2D(seed ^ 0x9931f5, wx * 0.095, wy * 0.095, 2);
  return vent > 0.34;
}

/**
 * Dynamic natural hydrology (NO MORE repetitive river-after-river stripes!):
 * - Keeps one scenic winding river valley curving near the starting meadow (x ~= 12) that fades out in deserts/volcanoes
 * - Adds organic scattered lakes, highland pools & desert oases instead of infinite parallel channels
 */
export function riverCenterlineX(seed: number, wy: number): number {
  const warpY = fbm2D(seed ^ 0x41c64e6d, wy * 0.032, 0.18, 3) * 14.5;
  return 12.2 + Math.sin(wy * 0.055) * 4.5 + warpY;
}

export function riverSignedDistance(seed: number, wx: number, wy: number): number {
  const distOrigin = Math.hypot(wx, wy);
  const biome = sampleRegionBiome(seed, wx, wy);

  // Primary valley river meandering near x ~= 12 (naturally dries up deep inside Desert/Volcanic regions!)
  const warpY = fbm2D(seed ^ 0x41c64e6d, wy * 0.032, wx * 0.015, 3) * 14.5;
  const centerLineX = 12.2 + Math.sin(wy * 0.055) * 4.5 + warpY;
  const halfWidthMain = 2.0 + (valueNoise2D(seed ^ 0x3311, wy * 0.08, 0.5) - 0.5) * 0.65;
  let distMain = Math.abs(wx - centerLineX) - halfWidthMain;
  if (distOrigin > 26 && (biome === RegionBiome.Desert || biome === RegionBiome.Volcanic)) {
    distMain += 16;
  }

  // Organic scattered regional lakes & highland basins (sparse, varied, NOT endless stripes!)
  let distLake = 99;
  if (distOrigin > 24 && biome !== RegionBiome.Volcanic) {
    const lakeField = fbm2D(seed ^ 0x51a7b3, wx * 0.026, wy * 0.026, 3);
    const threshold = biome === RegionBiome.Desert ? -0.44 : biome === RegionBiome.Mudland ? -0.26 : -0.34;
    distLake = (lakeField - threshold) * 24;
  }

  return Math.min(distMain, distLake);
}

/**
 * Natural cliffside waterfall spots where elevated rock overlooks adjacent river/lake water.
 */
export function isWaterfallTile(seed: number, wx: number, wy: number): boolean {
  const distOrigin = Math.hypot(wx, wy);
  if (distOrigin < 11) return false;
  const rHere = riverSignedDistance(seed, wx, wy);
  if (rHere < 0.1 || rHere > 2.4) return false;
  const elev = fbm2D(seed ^ 0x1b873593, wx * 0.042, wy * 0.042, 4);
  if (elev < 0.34) return false;
  // Confirm an adjacent lower water cell exists so the cascade visibly plunges into water
  const rN = riverSignedDistance(seed, wx, wy - 1.5);
  const rS = riverSignedDistance(seed, wx, wy + 1.5);
  const rE = riverSignedDistance(seed, wx + 1.5, wy);
  const rW = riverSignedDistance(seed, wx - 1.5, wy);
  return Math.min(rN, rS, rE, rW) < -0.15;
}

/**
 * Evaluates Earth-like macro planetary surface for the JordGlob 3D Orbital Planet view!
 */
export function sampleMacroPlanetSurface(
  seed: number,
  nx: number,
  ny: number,
  nz: number,
): { isOcean: boolean; elev: number; depth: number; r: number; g: number; b: number; isLava: boolean } {
  const lat = Math.abs(ny); // 0 = equator, 1 = polar ice cap
  const lon = Math.atan2(nz, nx);
  const sx = Math.cos(lon) * (1 - lat * 0.35) * 1.35 + nx * 0.85;
  const sy = Math.sin(lon) * (1 - lat * 0.35) * 1.35 + ny * 1.35;

  // Keep the Valdecuervo landing zone (-nz > 0.78 when mapped) a lush green continent!
  const continent = fbm2D(seed ^ 0x3b71a9, sx, sy, 4) + (nz < -0.76 ? 0.28 : 0);
  const moisture = fbm2D(seed ^ 0x85ebca6b, sx * 1.15 + 9, sy * 1.15 - 5, 3);
  const volc = fbm2D(seed ^ 0x9931f5, sx * 1.8 - 7, sy * 1.8 + 11, 2);

  // Polar ice caps
  if (lat > 0.80 && continent > -0.26) {
    return { isOcean: false, elev: 0.05, depth: 0, r: 0.90, g: 0.94, b: 0.98, isLava: false };
  }

  if (continent < 0.01) {
    // Deep sapphire oceans + luminous turquoise shallow coastlines!
    const depth = Math.min(1, (0.01 - continent) * 3.4);
    return {
      isOcean: true,
      elev: 0,
      depth,
      r: 0.14 * (1 - depth) + 0.04 * depth,
      g: 0.56 * (1 - depth) + 0.16 * depth,
      b: 0.74 * (1 - depth) + 0.44 * depth,
      isLava: false,
    };
  }

  const elev = Math.min(1, (continent - 0.01) * 2.4);
  if (volc > 0.46 && elev > 0.35) {
    return { isOcean: false, elev: elev * 0.14, depth: 0, r: 0.96, g: 0.34, b: 0.08, isLava: true };
  }
  if (elev > 0.68) {
    // Snow-capped mountain spine
    return { isOcean: false, elev: elev * 0.18, depth: 0, r: 0.85, g: 0.88, b: 0.92, isLava: false };
  }
  if (elev > 0.46) {
    // Stone mountain highlands
    return { isOcean: false, elev: elev * 0.14, depth: 0, r: 0.46, g: 0.45, b: 0.42, isLava: false };
  }
  if (moisture < -0.06 && lat < 0.58) {
    // Golden desert continent
    return { isOcean: false, elev: elev * 0.06, depth: 0, r: 0.84, g: 0.72, b: 0.44, isLava: false };
  }
  if (moisture > 0.20) {
    // Deep emerald ancient forest
    return { isOcean: false, elev: elev * 0.07, depth: 0, r: 0.18, g: 0.44, b: 0.22, isLava: false };
  }
  // Lush green meadow land
  return { isOcean: false, elev: elev * 0.06, depth: 0, r: 0.32, g: 0.62, b: 0.26, isLava: false };
}
