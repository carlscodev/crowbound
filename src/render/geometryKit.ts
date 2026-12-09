import * as THREE from 'three';
import { FloorTileKind, RegionBiome } from '../core/constants.ts';
import { hashCoords } from '../core/rng.ts';
import type { FloorEditCell, TerrainEditCell } from '../core/types.ts';
import { fbm2D, riverSignedDistance, sampleRegionBiome } from '../world/noise.ts';
import { isRiverReclaimed } from '../world/riverReclaim.ts';

export const WATER_LEVEL = -0.05;

// Sparse runtime mirror of deterministic terrain sculpting & sandbox floor edits synced from snapshots
const ACTIVE_TERRAIN_EDITS = new Map<number, number>();
let terrainEditsVersion = 0;
let lastEditsChecksum = '';

const ACTIVE_FLOOR_EDITS = new Map<number, FloorTileKind>();
let floorEditsVersion = 0;
let lastFloorsChecksum = '';

function editKey(tx: number, ty: number): number {
  return ((tx + 2048) << 12) | ((ty + 2048) & 0xfff);
}

export function syncTerrainEdits(edits: readonly TerrainEditCell[]): number {
  let sig = String(edits.length);
  if (edits.length > 0) {
    const first = edits[0]!;
    const last = edits[edits.length - 1]!;
    let sum = 0;
    for (let i = 0; i < edits.length; i++) {
      sum += edits[i]!.delta * (i + 1);
    }
    sig += `:${first.tx},${first.ty}:${last.tx},${last.ty}:${Math.round(sum * 20)}`;
  }
  if (sig === lastEditsChecksum) return terrainEditsVersion;
  lastEditsChecksum = sig;
  ACTIVE_TERRAIN_EDITS.clear();
  for (const e of edits) {
    ACTIVE_TERRAIN_EDITS.set(editKey(e.tx, e.ty), e.delta);
  }
  terrainEditsVersion++;
  return terrainEditsVersion;
}

export function getTerrainEditsVersion(): number {
  return terrainEditsVersion;
}

export function syncFloorEdits(edits: readonly FloorEditCell[]): number {
  let sig = String(edits.length);
  if (edits.length > 0) {
    let sum = 0;
    for (let i = 0; i < edits.length; i++) {
      const e = edits[i]!;
      sum = (sum * 31 + e.tx * 7 + e.ty * 13 + e.kind * 29) | 0;
    }
    sig += `:${sum}`;
  }
  if (sig === lastFloorsChecksum) return floorEditsVersion;
  lastFloorsChecksum = sig;
  ACTIVE_FLOOR_EDITS.clear();
  for (const e of edits) {
    ACTIVE_FLOOR_EDITS.set(editKey(e.tx, e.ty), e.kind);
  }
  floorEditsVersion++;
  return floorEditsVersion;
}

export function getFloorEditsVersion(): number {
  return floorEditsVersion;
}

export function sampleFloorEdit(wx: number, wz: number): FloorTileKind {
  if (ACTIVE_FLOOR_EDITS.size === 0) return FloorTileKind.None;
  return ACTIVE_FLOOR_EDITS.get(editKey(Math.floor(wx), Math.floor(wz))) ?? FloorTileKind.None;
}

export function sampleTerrainEditDelta(wx: number, wz: number): number {
  if (ACTIVE_TERRAIN_EDITS.size === 0) return 0;
  const x0 = Math.floor(wx);
  const z0 = Math.floor(wz);
  const fx = wx - x0;
  const fz = wz - z0;

  const d00 = ACTIVE_TERRAIN_EDITS.get(editKey(x0, z0)) ?? 0;
  const d10 = ACTIVE_TERRAIN_EDITS.get(editKey(x0 + 1, z0)) ?? 0;
  const d01 = ACTIVE_TERRAIN_EDITS.get(editKey(x0, z0 + 1)) ?? 0;
  const d11 = ACTIVE_TERRAIN_EDITS.get(editKey(x0 + 1, z0 + 1)) ?? 0;
  if (d00 === 0 && d10 === 0 && d01 === 0 && d11 === 0) return 0;

  const a = d00 + (d10 - d00) * fx;
  const b = d01 + (d11 - d01) * fx;
  return a + (b - a) * fz;
}

export interface ColoredPart {
  geometry: THREE.BufferGeometry;
  color: number | string;
  position?: readonly [number, number, number];
  rotation?: readonly [number, number, number];
  scale?: readonly [number, number, number];
  flatNormals?: boolean;
}

const TMP_MAT = new THREE.Matrix4();
const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_EULER = new THREE.Euler();
const TMP_SCALE = new THREE.Vector3();
const TMP_COLOR = new THREE.Color();

export function mergeColoredGeometries(parts: readonly ColoredPart[]): THREE.BufferGeometry {
  const prepared: Array<{ geom: THREE.BufferGeometry; color: THREE.Color }> = [];
  let totalVerts = 0;

  for (const part of parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    TMP_POS.set(part.position?.[0] ?? 0, part.position?.[1] ?? 0, part.position?.[2] ?? 0);
    TMP_EULER.set(part.rotation?.[0] ?? 0, part.rotation?.[1] ?? 0, part.rotation?.[2] ?? 0);
    TMP_QUAT.setFromEuler(TMP_EULER);
    TMP_SCALE.set(part.scale?.[0] ?? 1, part.scale?.[1] ?? 1, part.scale?.[2] ?? 1);
    TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
    g.applyMatrix4(TMP_MAT);

    if (part.flatNormals || !g.getAttribute('normal')) {
      g.computeVertexNormals();
    }

    const posAttr = g.getAttribute('position');
    totalVerts += posAttr.count;
    TMP_COLOR.set(part.color);
    prepared.push({ geom: g, color: TMP_COLOR.clone() });
    part.geometry.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const item of prepared) {
    const posAttr = item.geom.getAttribute('position');
    const normAttr = item.geom.getAttribute('normal');
    const uvAttr = item.geom.getAttribute('uv');
    const count = posAttr.count;

    for (let i = 0; i < count; i++) {
      const i3 = (offset + i) * 3;
      const i2 = (offset + i) * 2;
      positions[i3] = posAttr.getX(i);
      positions[i3 + 1] = posAttr.getY(i);
      positions[i3 + 2] = posAttr.getZ(i);

      normals[i3] = normAttr.getX(i);
      normals[i3 + 1] = normAttr.getY(i);
      normals[i3 + 2] = normAttr.getZ(i);

      const py = posAttr.getY(i);
      const contactAo = 0.78 + 0.22 * Math.min(1, Math.max(0, py / 0.42));
      const topLift = Math.min(0.14, Math.max(0, py * 0.045));
      const yShade = contactAo + topLift;
      colors[i3] = Math.min(1, item.color.r * yShade);
      colors[i3 + 1] = Math.min(1, item.color.g * yShade);
      colors[i3 + 2] = Math.min(1, item.color.b * yShade);

      if (uvAttr) {
        uvs[i2] = uvAttr.getX(i);
        uvs[i2 + 1] = uvAttr.getY(i);
      }
    }

    offset += count;
    item.geom.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

export function isRiverReclaimedCorner(wx: number, wz: number): boolean {
  return (
    isRiverReclaimed(wx, wz) ||
    isRiverReclaimed(wx - 0.01, wz) ||
    isRiverReclaimed(wx, wz - 0.01) ||
    isRiverReclaimed(wx - 0.01, wz - 0.01)
  );
}

/**
 * The pure, position-only part of terrain: everything that is a function of
 * (seed, worldX, worldZ) and nothing else. No edits, no reclaim, no floors.
 *
 * These values are expensive (a dozen fbm/simplex octaves plus the river SDF) and
 * never change while the world seed stays the same, so `TerrainSystem3D` memoizes
 * them across mesh rebuilds. Sampling them once per world cell instead of once per
 * rebuild turns an 8 m camera snap from ~330 ms into a few milliseconds.
 */
export interface TerrainFields {
  rDist: number;
  elevNoise: number;
  micro: number;
  moisture: number;
  forestMask: number;
  patch: number;
  biome: RegionBiome;
  lava: boolean;
  waterfall: boolean;
}

/** Reusable scratch so sampling a bundle never allocates. */
export function createTerrainFields(): TerrainFields {
  return {
    rDist: 0,
    elevNoise: 0,
    micro: 0,
    moisture: 0,
    forestMask: 0,
    patch: 0,
    biome: RegionBiome.Meadow,
    lava: false,
    waterfall: false,
  };
}

/** Fills `out` with every pure field the renderer needs for one world position. */
export function sampleTerrainFields(
  seed: number,
  wx: number,
  wz: number,
  out: TerrainFields,
): TerrainFields {
  const distOrigin = Math.sqrt(wx * wx + wz * wz);
  out.rDist = riverSignedDistance(seed, wx, wz);
  out.elevNoise = fbm2D(seed ^ 0x1b873593, wx * 0.042, wz * 0.042, 4);
  out.micro = (fbm2D(seed ^ 0x517cc1b7, wx * 0.22, wz * 0.22, 2) - 0.5) * 0.14;
  out.moisture = fbm2D(seed ^ 0x85ebca6b, wx * 0.055 + 17, wz * 0.055 - 11, 2);
  out.forestMask = fbm2D(seed ^ 0xc2b2ae35, wx * 0.072 - 9, wz * 0.072 + 23, 2);
  out.patch = fbm2D(seed ^ 0x9e3779b1, wx * 0.16, wz * 0.16, 1);
  out.biome = sampleRegionBiome(seed, wx, wz);

  // Volcanic vents. Mirrors isNaturalLava() exactly, minus the duplicate biome scan.
  out.lava = false;
  if (distOrigin >= 30 && out.biome === RegionBiome.Volcanic) {
    out.lava = fbm2D(seed ^ 0x9931f5, wx * 0.095, wz * 0.095, 2) > 0.34;
  }

  // Clifftop waterfalls. Mirrors isWaterfallTile() exactly; the four neighbour
  // river lookups are the reason this flag is worth caching at all.
  out.waterfall = false;
  if (distOrigin >= 11 && out.rDist >= 0.1 && out.rDist <= 2.4 && out.elevNoise >= 0.34) {
    const rN = riverSignedDistance(seed, wx, wz - 1.5);
    const rS = riverSignedDistance(seed, wx, wz + 1.5);
    const rE = riverSignedDistance(seed, wx + 1.5, wz);
    const rW = riverSignedDistance(seed, wx - 1.5, wz);
    out.waterfall = Math.min(rN, rS, rE, rW) < -0.15;
  }
  return out;
}

/**
 * Turns cached pure fields into the final ground height, folding in river reclaim,
 * player sculpting and sandbox floors. Kept separate from sampling so a rebuild can
 * reuse fields it already has while still honouring live edits.
 */
export function composeTerrainHeight(
  wx: number,
  wz: number,
  rDist: number,
  elevNoise: number,
  micro: number,
): number {
  const distOrigin = Math.sqrt(wx * wx + wz * wz);
  const reclaimed = isRiverReclaimedCorner(wx, wz);
  const effectiveRiver = reclaimed
    ? Math.max(rDist, 1.45)
    : distOrigin < 8.4
      ? Math.max(rDist, 1.4)
      : rDist;

  let baseH: number;
  if (effectiveRiver < 0) {
    const depthNorm = Math.min(1, -effectiveRiver / 2.25);
    baseH = -0.08 - depthNorm * depthNorm * 0.82;
  } else {
    const bankBlend = Math.min(1, effectiveRiver / 1.35);
    const villageFlatten = Math.min(1, Math.max(0, (distOrigin - 7.5) / 6.0));

    let landY = 0.08 + micro * (0.45 + 0.55 * villageFlatten);
    if (elevNoise > 0.60) {
      const h = (elevNoise - 0.60) / 0.40;
      landY += h * 1.45 * villageFlatten;
    }
    if (elevNoise > 0.80) {
      const c = (elevNoise - 0.80) / 0.20;
      landY += c * 1.25 * villageFlatten;
    }
    baseH = -0.06 + (landY + 0.06) * (0.25 + 0.75 * bankBlend);
  }

  const h = baseH + (reclaimed ? 0.06 : 0) + sampleTerrainEditDelta(wx, wz);
  const floorOv = sampleFloorEdit(wx, wz);
  if (floorOv !== FloorTileKind.None && floorOv !== FloorTileKind.LavaChannel && h < WATER_LEVEL + 0.10) {
    // Sandbox floor built over water creates a clean raised dry deck/pier!
    return WATER_LEVEL + 0.12;
  }
  return h;
}

/**
 * Deterministic continuous 3D ground height combining base biomes, river SDF,
 * organic rolling hills, AND player-sculpted mountains / flattened plateaus!
 */
export function sampleTerrainHeight(seed: number, wx: number, wz: number): number {
  const rDist = riverSignedDistance(seed, wx, wz);
  const elevNoise = fbm2D(seed ^ 0x1b873593, wx * 0.042, wz * 0.042, 4);
  const micro = (fbm2D(seed ^ 0x517cc1b7, wx * 0.22, wz * 0.22, 2) - 0.5) * 0.14;
  return composeTerrainHeight(wx, wz, rDist, elevNoise, micro);
}

export function sampleWalkHeight(seed: number, wx: number, wz: number): number {
  return Math.max(WATER_LEVEL - 0.16, sampleTerrainHeight(seed, wx, wz));
}

export function createProceduralGrainTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const h1 = (hashCoords(9011, x, y, 1) & 0xff) / 255;
        const h2 = (hashCoords(4327, x >> 1, y >> 1, 2) & 0xff) / 255;
        const h3 = (hashCoords(7717, x >> 2, y >> 2, 3) & 0xff) / 255;
        // High-key painterly micro-grain (0.86..1.0) so vertex-colored terrain & voxels stay vibrant with crisp surface texture!
        const v = Math.round((0.93 + (h1 * 0.25 + h2 * 0.45 + h3 * 0.30 - 0.5) * 0.14) * 255);
        const i = (y * size + x) * 4;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.needsUpdate = true;
  return tex;
}
