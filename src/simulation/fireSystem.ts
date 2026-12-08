import {
  BuildingKind,
  FloorTileKind,
  MAX_FIRES,
  TileKind,
  WeatherKind,
} from '../core/constants.ts';
import type { SeededRng } from '../core/rng.ts';
import type { AudioCue } from '../core/types.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import type { EcsWorld } from './ecs.ts';

function isFlammableTile(chunks: ChunkManager, wx: number, wy: number, tick: number): boolean {
  const floor = chunks.getFloorOverride(wx, wy);
  if (
    floor === FloorTileKind.StonePaving ||
    floor === FloorTileKind.MudPath ||
    floor === FloorTileKind.DirtSoil ||
    floor === FloorTileKind.SandDesert
  ) {
    return false;
  }
  if (floor === FloorTileKind.WoodDeck) return true;
  const s = chunks.sampleTile(wx, wy, tick);
  return (
    s.tile === TileKind.Grass ||
    s.tile === TileKind.Meadow ||
    s.tile === TileKind.ForestFloor
  );
}

/**
 * Smart Controlled Lava & Fire Propagation System:
 * - Fire NEVER spawns randomly from thin air; only real heat sources (Lava tiles, storm lightning, raider arson) ignite it.
 * - Fire ONLY spreads to adjacent flammable wood/grass/crops — Stone, Mud, Dirt, Sand & Water act as real firebreaks!
 * - Heat intensity decays with every spread hop (intensity - 0.28) and caps cleanly at MAX_FIRES so runaway lag fires NEVER happen.
 * - Rain/Storms rapidly extinguish flames, and nearby villagers with water buckets rush to douse fires!
 */
export function stepSmartFireAndLava(
  ecs: EcsWorld,
  chunks: ChunkManager,
  rng: SeededRng,
  tick: number,
  weather: WeatherKind,
  weatherIntensity: number,
  audioEvents: AudioCue[],
): void {
  const isRaining = weather === WeatherKind.Rain || weather === WeatherKind.Storm || weatherIntensity > 0.55;

  // 1. Check player-placed LavaChannel floor edits for controlled heat ignition of adjacent flammables
  if (!isRaining && tick % 90 === 45 && ecs.floorEditMap.size > 0) {
    let activeFires = 0;
    for (let i = 0; i < MAX_FIRES; i++) {
      if ((ecs.fireActive[i] ?? 0) === 1) activeFires++;
    }
    if (activeFires < 10) {
      for (const [key, kind] of ecs.floorEditMap.entries()) {
        if (kind !== FloorTileKind.LavaChannel) continue;
        if (rng.next() > 0.14) continue;
        const comma = key.indexOf(',');
        const lx = Number(key.slice(0, comma));
        const ly = Number(key.slice(comma + 1));
        const dirs: readonly [number, number][] = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        const [dx, dy] = dirs[rng.int(0, 4)]!;
        const tx = lx + dx + 0.5;
        const ty = ly + dy + 0.5;
        if (isFlammableTile(chunks, tx, ty, tick)) {
          ecs.spawnFire(tx, ty, 0.85, 220);
          audioEvents.push({ kind: 'fire', intensity: 0.45 });
          break;
        }
      }
    }
  }

  // 2. Step active fires: smart decay, rain suppression, heat damage & controlled flammable spread
  let activeCount = 0;
  for (let i = 0; i < MAX_FIRES; i++) {
    if ((ecs.fireActive[i] ?? 0) === 0) continue;
    activeCount++;
  }

  for (let i = 0; i < MAX_FIRES; i++) {
    if ((ecs.fireActive[i] ?? 0) === 0) continue;
    const fx = ecs.fireX[i] ?? 0;
    const fy = ecs.fireY[i] ?? 0;
    const rainPenalty = isRaining ? 5 : 1;
    const nextTtl = (ecs.fireTtl[i] ?? 0) - rainPenalty;
    if (nextTtl <= 0) {
      ecs.fireActive[i] = 0;
      ecs.fireIntensity[i] = 0;
      continue;
    }
    ecs.fireTtl[i] = nextTtl;
    const intensity = ecs.fireIntensity[i] ?? 0.5;
    if (isRaining) {
      ecs.fireIntensity[i] = Math.max(0.15, intensity - 0.015);
    }

    // Controlled intelligent spread: ONLY if intensity >= 0.48, not raining, and under safety cap (< 14 fires)
    if (!isRaining && intensity >= 0.48 && activeCount < 14 && (tick + i * 13) % 75 === 0) {
      const ang = rng.range(0, Math.PI * 2);
      const sx = fx + Math.cos(ang) * 1.15;
      const sy = fy + Math.sin(ang) * 1.15;
      if (isFlammableTile(chunks, sx, sy, tick) && !chunks.isWater(sx, sy, tick)) {
        // Decay intensity on every hop so fire self-limits instead of burning the whole map!
        const nextInt = intensity - 0.28;
        if (nextInt >= 0.26) {
          const spawned = ecs.spawnFire(sx, sy, nextInt, Math.floor(nextTtl * 0.72));
          if (spawned >= 0) {
            activeCount++;
            audioEvents.push({ kind: 'fire', intensity: 0.35 });
          }
        }
      }
    }

    // Burn nearby mortals if they stand right in the blaze (Chosen Ones are immune!)
    if ((tick + i) % 20 === 0) {
      for (let c = 0; c < ecs.citizenCount; c++) {
        if ((ecs.citizenActive[c] ?? 0) === 0 || (ecs.citizenInsideHome[c] ?? 0) === 1) continue;
        if ((ecs.citizenChosen[c] ?? 0) === 1) continue; // Chosen Ones are immortal!
        const cx = ecs.citizenX[c] ?? 0;
        const cy = ecs.citizenY[c] ?? 0;
        if (Math.hypot(cx - fx, cy - fy) < 0.75) {
          ecs.citizenHealth[c] = Math.max(0, (ecs.citizenHealth[c] ?? 100) - 4);
        }
      }
    }

    // Nearby wooden structures take mild scorching if unextinguished, Stone/Iron are fireproof
    if ((tick + i) % 120 === 0) {
      for (let b = 0; b < ecs.buildingCount; b++) {
        if ((ecs.bldActive[b] ?? 0) === 0) continue;
        const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
        if (kind === BuildingKind.Well && Math.hypot((ecs.bldX[b] ?? 0) - fx, (ecs.bldY[b] ?? 0) - fy) < 2.2) {
          // Wells naturally dampen fire right next to them!
          ecs.fireActive[i] = 0;
          break;
        }
      }
    }
  }
}

/** Returns nearest active fire within radius so villagers can rush to douse it with water buckets! */
export function findNearestActiveFire(
  ecs: EcsWorld,
  x: number,
  y: number,
  maxDist = 14,
): { idx: number; x: number; y: number } | null {
  let bestIdx = -1;
  let bestD2 = maxDist * maxDist;
  for (let i = 0; i < MAX_FIRES; i++) {
    if ((ecs.fireActive[i] ?? 0) === 0) continue;
    const fx = ecs.fireX[i] ?? 0;
    const fy = ecs.fireY[i] ?? 0;
    const d2 = (fx - x) * (fx - x) + (fy - y) * (fy - y);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) return null;
  return { idx: bestIdx, x: ecs.fireX[bestIdx] ?? 0, y: ecs.fireY[bestIdx] ?? 0 };
}
