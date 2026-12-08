export interface DayLighting {
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  ambientColor: [number, number, number];
  nightFactor: number; // 0 = full day, 1 = deep night
  lanternStrength: number; // 0..1 warm glow multiplier
  skyHex: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/**
 * Computes physically grounded, painterly day/night directional sun/moon lighting
 * for the 2D normal-mapped shader and water shader.
 */
export function computeDayLighting(dayTime: number, season: number): DayLighting {
  // dayTime: 0.0=midnight, 0.25=dawn (06:00), 0.50=noon (12:00), 0.75=dusk (18:00)
  const t = ((dayTime % 1) + 1) % 1;

  const nightAmb: [number, number, number] = [0.24, 0.30, 0.46];
  const dawnAmb: [number, number, number] = [0.80, 0.56, 0.46];
  const dayAmb: [number, number, number] = season === 3 ? [0.66, 0.70, 0.76] : [0.64, 0.68, 0.62];
  const duskAmb: [number, number, number] = [0.74, 0.40, 0.44];

  const nightSun: [number, number, number] = [0.30, 0.38, 0.58]; // Crisp luminous moonlight
  const dawnSun: [number, number, number] = [1.0, 0.66, 0.34]; // Warm golden-apricot sunrise
  const daySun: [number, number, number] = season === 2 ? [1.0, 0.90, 0.76] : [1.0, 0.96, 0.88];
  const duskSun: [number, number, number] = [1.0, 0.44, 0.22]; // Fiery coral-amber sunset

  let ambientColor: [number, number, number];
  let sunColor: [number, number, number];
  let nightFactor: number;

  if (t < 0.16) {
    ambientColor = nightAmb;
    sunColor = nightSun;
    nightFactor = 1;
  } else if (t < 0.28) {
    const k = (t - 0.16) / 0.12;
    ambientColor = lerp3(nightAmb, dawnAmb, k);
    sunColor = lerp3(nightSun, dawnSun, k);
    nightFactor = 1 - k * 0.86;
  } else if (t < 0.40) {
    const k = (t - 0.28) / 0.12;
    ambientColor = lerp3(dawnAmb, dayAmb, k);
    sunColor = lerp3(dawnSun, daySun, k);
    nightFactor = Math.max(0, 0.14 * (1 - k));
  } else if (t < 0.64) {
    ambientColor = dayAmb;
    sunColor = daySun;
    nightFactor = 0;
  } else if (t < 0.77) {
    const k = (t - 0.64) / 0.13;
    ambientColor = lerp3(dayAmb, duskAmb, k);
    sunColor = lerp3(daySun, duskSun, k);
    nightFactor = k * 0.48;
  } else if (t < 0.89) {
    const k = (t - 0.77) / 0.12;
    ambientColor = lerp3(duskAmb, nightAmb, k);
    sunColor = lerp3(duskSun, nightSun, k);
    nightFactor = 0.48 + k * 0.52;
  } else {
    ambientColor = nightAmb;
    sunColor = nightSun;
    nightFactor = 1;
  }

  // Sun arcs smoothly from East (+x) to West (-x) across the day; moon takes over at night
  let sunAngle: number;
  if (t >= 0.20 && t <= 0.82) {
    sunAngle = ((t - 0.20) / 0.62) * Math.PI;
  } else {
    const nt = t > 0.82 ? t - 0.82 : t + 0.18;
    sunAngle = (nt / 0.38) * Math.PI;
  }

  const lx = Math.cos(sunAngle) * 0.88;
  const ly = -0.32 - Math.sin(sunAngle) * 0.26;
  const lz = 0.22 + Math.sin(sunAngle) * 0.72;
  const invLen = 1 / Math.hypot(lx, ly, lz);

  const lanternStrength = Math.max(0, Math.min(1, (nightFactor - 0.22) / 0.55));
  const skyR = Math.round(lerp(24, 14, nightFactor));
  const skyG = Math.round(lerp(34, 18, nightFactor));
  const skyB = Math.round(lerp(29, 26, nightFactor));
  const skyHex = (skyR << 16) | (skyG << 8) | skyB;

  return {
    sunDir: [lx * invLen, ly * invLen, lz * invLen],
    sunColor,
    ambientColor,
    nightFactor,
    lanternStrength,
    skyHex,
  };
}

export const WORLD_PALETTE = {
  grassBase: '#5d7b4a',
  grassLight: '#6e8c57',
  grassDark: '#4d683d',
  meadowBase: '#698a52',
  meadowLight: '#7b9c60',
  forestBase: '#455f3b',
  forestDark: '#384e30',
  highlandBase: '#737963',
  cliffFace: '#68645d',
  cliffHighlight: '#8b857b',
  cliffShadow: '#46433e',
  sandBase: '#b8a67e',
  sandWet: '#8d7f5f',
  footpath: '#8c7656',

  stonePlinth: '#8c887e',
  stoneDark: '#5d5a53',
  plasterWarm: '#dfd2bc',
  plasterShade: '#bfb19a',
  timberDark: '#4f3926',
  timberMid: '#6e5036',
  timberLight: '#96724f',

  roofTerracotta: '#9d533d',
  roofTerracottaHi: '#b8684e',
  roofSlate: '#4c5b69',
  roofSlateHi: '#627383',
  roofThatch: '#b69758',
  roofThatchHi: '#cda967',

  lanternAmber: '#f3b75c',
  heartCrimson: '#c45b58',
  clothBlue: '#4f6d8a',
  clothRed: '#944a45',
  clothOchre: '#b88b44',
  clothForest: '#4d6f49',
  clothLinen: '#d4c9b2',
  skinLight: '#e3bfa0',
  skinWarm: '#cfa27e',
} as const;
