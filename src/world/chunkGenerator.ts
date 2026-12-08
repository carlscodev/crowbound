import { CHUNK_SIZE, CHUNK_TILE_COUNT, PropKind, RegionBiome, TileKind } from '../core/constants.ts';
import { hashCoords } from '../core/rng.ts';
import {
  fbm2D,
  isNaturalLava,
  isWaterfallTile,
  riverSignedDistance,
  sampleRegionBiome,
  valueNoise2D,
} from './noise.ts';

export interface WorldChunk {
  cx: number;
  cy: number;
  key: string;
  tiles: Uint8Array; // TileKind per tile (256)
  elevation: Uint8Array; // 0..3 stepped elevation per tile
  shoreDist: Float32Array; // 0..1 normalized distance from water shoreline (0 at bank, 1 deep channel)
  flowAngle: Float32Array; // river flow direction radians
  props: Uint8Array; // PropKind per tile
  propCharges: Uint8Array; // remaining harvestable charges (0..6)
  propMaxCharges: Uint8Array; // max harvestable charges
  propVariant: Uint8Array; // visual variation 0..3
  hasWater: boolean;
  lastTouchedTick: number;
  dirtyRender: boolean;
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export function tileToChunk(t: number): number {
  return Math.floor(t / CHUNK_SIZE);
}

export function tileToLocal(t: number): number {
  const m = t % CHUNK_SIZE;
  return m < 0 ? m + CHUNK_SIZE : m;
}

export function generateChunk(seed: number, cx: number, cy: number, currentTick = 0): WorldChunk {
  const tiles = new Uint8Array(CHUNK_TILE_COUNT);
  const elevation = new Uint8Array(CHUNK_TILE_COUNT);
  const shoreDist = new Float32Array(CHUNK_TILE_COUNT);
  const flowAngle = new Float32Array(CHUNK_TILE_COUNT);
  const props = new Uint8Array(CHUNK_TILE_COUNT);
  const propCharges = new Uint8Array(CHUNK_TILE_COUNT);
  const propMaxCharges = new Uint8Array(CHUNK_TILE_COUNT);
  const propVariant = new Uint8Array(CHUNK_TILE_COUNT);

  const baseX = cx * CHUNK_SIZE;
  const baseY = cy * CHUNK_SIZE;
  let hasWater = false;

  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    const wy = baseY + ly;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = baseX + lx;
      const idx = ly * CHUNK_SIZE + lx;

      const distOrigin = Math.hypot(wx, wy);
      const rDist = riverSignedDistance(seed, wx, wy);

      // Keep starting village plateau (radius < 9) dry and gently flat
      const effectiveRiver = distOrigin < 8.4 ? Math.max(rDist, 1.4) : rDist;

      const elevNoise = fbm2D(seed ^ 0x1b873593, wx * 0.042, wy * 0.042, 4);
      const moisture = fbm2D(seed ^ 0x85ebca6b, wx * 0.055 + 17, wy * 0.055 - 11, 3);
      const forestMask = fbm2D(seed ^ 0xc2b2ae35, wx * 0.072 - 9, wy * 0.072 + 23, 3);
      const tileHash = hashCoords(seed, wx, wy, 71);
      const rand01 = (tileHash & 0xffff) / 65535;
      propVariant[idx] = (tileHash >>> 16) & 3;

      if (effectiveRiver < 0) {
        hasWater = true;
        // Normalized 0 at shoreline -> 1 in deep center (~2.3 tiles inward)
        const depthNorm = Math.max(0, Math.min(1, -effectiveRiver / 2.25));
        shoreDist[idx] = depthNorm;
        tiles[idx] = depthNorm > 0.42 ? TileKind.DeepWater : TileKind.ShallowWater;
        elevation[idx] = 0;

        // Estimate tangent flow direction from finite-difference gradient of river SDF
        const gx = riverSignedDistance(seed, wx + 0.5, wy) - riverSignedDistance(seed, wx - 0.5, wy);
        const gy = riverSignedDistance(seed, wx, wy + 0.5) - riverSignedDistance(seed, wx, wy - 0.5);
        flowAngle[idx] = Math.atan2(gx, -gy);
        continue;
      }

      shoreDist[idx] = 0;
      flowAngle[idx] = 0;

      // Bank / sandy shoreline immediately beside river
      if (effectiveRiver < 0.95) {
        tiles[idx] = TileKind.Sand;
        elevation[idx] = 1;
        continue;
      }

      // Flatten settlement heart and rival tribe camp zones
      const distTribe = Math.hypot(wx + 34, wy + 24);
      const flatZone = distOrigin < 11.5 || distTribe < 8.0;
      const biome = sampleRegionBiome(seed, wx, wy);

      if (!flatZone && isNaturalLava(seed, wx, wy)) {
        tiles[idx] = TileKind.Lava;
        elevation[idx] = 1;
        continue;
      } else if (!flatZone && isWaterfallTile(seed, wx, wy)) {
        tiles[idx] = TileKind.Waterfall;
        elevation[idx] = 2;
        hasWater = true;
        continue;
      } else if (!flatZone && elevNoise > 0.36 && effectiveRiver > 2.4) {
        tiles[idx] =
          biome === RegionBiome.Volcanic
            ? TileKind.VolcanicRock
            : elevNoise > 0.49
              ? TileKind.Cliff
              : TileKind.Highland;
        elevation[idx] = elevNoise > 0.49 ? 3 : 2;
      } else if (!flatZone && biome === RegionBiome.Desert) {
        tiles[idx] = TileKind.Desert;
        elevation[idx] = 1;
      } else if (!flatZone && biome === RegionBiome.Mudland) {
        tiles[idx] = TileKind.Mud;
        elevation[idx] = 1;
      } else if (!flatZone && biome === RegionBiome.StonePlateau) {
        tiles[idx] = TileKind.StoneFloor;
        elevation[idx] = 1;
      } else if (!flatZone && biome === RegionBiome.FertileDirt) {
        tiles[idx] = TileKind.Dirt;
        elevation[idx] = 1;
      } else if (!flatZone && biome === RegionBiome.Volcanic) {
        tiles[idx] = TileKind.VolcanicRock;
        elevation[idx] = 1;
      } else if ((forestMask > 0.08 || biome === RegionBiome.Forest) && !flatZone) {
        tiles[idx] = TileKind.ForestFloor;
        elevation[idx] = 1;
      } else if (moisture > 0.06 || distOrigin < 11.5) {
        tiles[idx] = TileKind.Meadow;
        elevation[idx] = 1;
      } else {
        tiles[idx] = TileKind.Grass;
        elevation[idx] = 1;
      }

      // Deterministic harvestable props (keep core settlement plaza clear)
      if (distOrigin < 9.5 || distTribe < 6.5) {
        continue;
      }

      const tKind = tiles[idx] ?? TileKind.Grass;
      if (tKind === TileKind.Desert || tKind === TileKind.VolcanicRock) {
        if (rand01 < 0.055) {
          props[idx] = PropKind.RockOutcrop;
          propCharges[idx] = 5;
          propMaxCharges[idx] = 5;
        }
        continue;
      }
      if (tKind === TileKind.StoneFloor) {
        if (rand01 < 0.14) {
          props[idx] = PropKind.RockOutcrop;
          propCharges[idx] = 6;
          propMaxCharges[idx] = 6;
        }
        continue;
      }
      if (tKind === TileKind.Cliff) {
        if (rand01 < 0.24) {
          props[idx] = PropKind.RockOutcrop;
          propCharges[idx] = 5;
          propMaxCharges[idx] = 5;
        }
        continue;
      }

      if (tKind === TileKind.Highland) {
        if (rand01 < 0.16) {
          props[idx] = PropKind.RockOutcrop;
          propCharges[idx] = 5;
          propMaxCharges[idx] = 5;
        } else if (rand01 < 0.14) {
          props[idx] = PropKind.PineTree;
          propCharges[idx] = 4;
          propMaxCharges[idx] = 4;
        }
        continue;
      }

      // Sparse, premium "clearing" woodland: ~70% fewer trees so the valley breathes and workers have room!
      const canopyChance =
        tKind === TileKind.ForestFloor ? 0.105 : tKind === TileKind.Meadow ? 0.014 : 0.026;
      const microCluster = valueNoise2D(seed ^ 0x6123, wx * 0.24, wy * 0.24);

      if (rand01 < canopyChance * (0.65 + microCluster * 0.7)) {
        const treeRoll = ((tileHash >>> 20) & 7);
        props[idx] =
          tKind === TileKind.ForestFloor
            ? treeRoll < 3
              ? PropKind.OakTree
              : treeRoll < 6
                ? PropKind.PineTree
                : PropKind.BirchTree
            : treeRoll < 4
              ? PropKind.OakTree
              : PropKind.BirchTree;
        propCharges[idx] = 4;
        propMaxCharges[idx] = 4;
      } else if (rand01 > 0.945 && tKind !== TileKind.Sand) {
        props[idx] = PropKind.BerryBush;
        propCharges[idx] = 3;
        propMaxCharges[idx] = 3;
      } else if (rand01 > 0.915 && rand01 <= 0.945 && effectiveRiver > 2.2) {
        props[idx] = PropKind.RockOutcrop;
        propCharges[idx] = 4;
        propMaxCharges[idx] = 4;
      }
    }
  }

  return {
    cx,
    cy,
    key: chunkKey(cx, cy),
    tiles,
    elevation,
    shoreDist,
    flowAngle,
    props,
    propCharges,
    propMaxCharges,
    propVariant,
    hasWater,
    lastTouchedTick: currentTick,
    dirtyRender: true,
  };
}
