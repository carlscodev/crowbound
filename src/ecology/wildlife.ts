import {
  MemoryKind,
  SIM_DT,
  TileKind,
  WildlifeSpecies,
} from '../core/constants.ts';
import { mulberryStep, type SeededRng } from '../core/rng.ts';
import type { EcsWorld } from '../simulation/ecs.ts';
import type { ChunkManager } from '../world/chunkManager.ts';

function nextEntityRand(arr: Uint32Array, idx: number): number {
  const [next, val] = mulberryStep(arr[idx] ?? 1);
  arr[idx] = next;
  return val;
}

export function seedInitialWildlife(
  ecs: EcsWorld,
  chunks: ChunkManager,
  rng: SeededRng,
): void {
  const clusters: readonly { species: WildlifeSpecies; count: number; angle: number; radius: number }[] = [
    { species: WildlifeSpecies.Deer, count: 5, angle: 0.55, radius: 15 },
    { species: WildlifeSpecies.Deer, count: 4, angle: 2.4, radius: 22 },
    { species: WildlifeSpecies.Deer, count: 4, angle: 4.7, radius: 20 },
    { species: WildlifeSpecies.Boar, count: 4, angle: 3.5, radius: 17 },
    { species: WildlifeSpecies.Boar, count: 3, angle: 5.5, radius: 24 },
    { species: WildlifeSpecies.Wolf, count: 3, angle: 2.0, radius: 26 },
    { species: WildlifeSpecies.Wolf, count: 3, angle: 4.1, radius: 28 },
  ];

  clusters.forEach((cluster, packId) => {
    const cx = Math.cos(cluster.angle) * cluster.radius;
    const cy = Math.sin(cluster.angle) * cluster.radius;
    for (let i = 0; i < cluster.count; i++) {
      let wx = cx + rng.range(-3.2, 3.2);
      let wy = cy + rng.range(-3.2, 3.2);
      for (let attempt = 0; attempt < 6 && !chunks.isWalkable(wx, wy, 0); attempt++) {
        wx = cx + rng.range(-5, 5);
        wy = cy + rng.range(-5, 5);
      }
      if (!chunks.isWalkable(wx, wy, 0)) continue;
      ecs.spawnWildlife({
        species: cluster.species,
        x: wx,
        y: wy,
        packId,
        rngSeed: rng.int(1, 0x7fffffff),
      });
    }
  });
}

/**
 * Naturalistic, less predictable animal ethology:
 * - Deer graze in cohesive herds, pause alertly, visit river shores to drink (emitting real water ripples!),
 *   and dart in erratic zig-zag bounds when startled.
 * - Boars root around oaks/berries and may defensively charge hunters if cornered.
 * - Wolves hunt in packs at dusk/night, avoid burning torches and barking dogs, and splash through shallow streams.
 */
export function stepWildlifeEcology(
  ecs: EcsWorld,
  chunks: ChunkManager,
  tick: number,
  palisadeRadius: number,
  dayTime: number,
  worldRng: SeededRng,
): void {
  const isNight = dayTime < 0.23 || dayTime > 0.78;

  let deerCount = 0;
  let boarCount = 0;
  let wolfCount = 0;

  for (let i = 0; i < ecs.wildlifeCount; i++) {
    if ((ecs.wildActive[i] ?? 0) === 0) continue;
    const sp = (ecs.wildSpecies[i] ?? 0) as WildlifeSpecies;
    if (sp === WildlifeSpecies.Deer) deerCount++;
    else if (sp === WildlifeSpecies.Boar) boarCount++;
    else wolfCount++;

    const wx = ecs.wildX[i] ?? 0;
    const wy = ecs.wildY[i] ?? 0;

    // Emit gentle water ripples while deer drink at the shoreline
    if ((ecs.wildDrinking[i] ?? 0) === 1 && (tick + i) % 14 === 0) {
      ecs.spawnWaterRipple(wx + (ecs.wildFacing[i] ?? 1) * 0.65, wy, tick, 0.55);
    }

    if ((tick + i) % 8 === 0) {
      let tx = ecs.wildTargetX[i] ?? wx;
      let ty = ecs.wildTargetY[i] ?? wy;
      let state = 0;
      ecs.wildDrinking[i] = 0;

      if (sp === WildlifeSpecies.Deer || sp === WildlifeSpecies.Boar) {
        let threatX = 0;
        let threatY = 0;
        let threatFound = false;
        let nearestDistSq = sp === WildlifeSpecies.Deer ? 56 : 24;

        for (let w = 0; w < ecs.wildlifeCount; w++) {
          if ((ecs.wildActive[w] ?? 0) === 0) continue;
          if ((ecs.wildSpecies[w] ?? 0) !== WildlifeSpecies.Wolf) continue;
          const d2 = (wx - (ecs.wildX[w] ?? 0)) ** 2 + (wy - (ecs.wildY[w] ?? 0)) ** 2;
          if (d2 < nearestDistSq) {
            nearestDistSq = d2;
            threatX = ecs.wildX[w] ?? 0;
            threatY = ecs.wildY[w] ?? 0;
            threatFound = true;
          }
        }

        if (!threatFound) {
          for (let c = 0; c < ecs.citizenCount; c++) {
            if ((ecs.citizenActive[c] ?? 0) === 0) continue;
            const d2 = (wx - (ecs.citizenX[c] ?? 0)) ** 2 + (wy - (ecs.citizenY[c] ?? 0)) ** 2;
            if (d2 < (sp === WildlifeSpecies.Deer ? 36 : 16)) {
              threatX = ecs.citizenX[c] ?? 0;
              threatY = ecs.citizenY[c] ?? 0;
              threatFound = true;
              break;
            }
          }
        }

        if (threatFound) {
          // Cornered boars occasionally charge briefly instead of fleeing predictably!
          if (sp === WildlifeSpecies.Boar && nearestDistSq < 11 && nextEntityRand(ecs.wildRngState, i) < 0.32) {
            state = 2;
            tx = threatX;
            ty = threatY;
          } else {
            state = 1;
            const jitter = (nextEntityRand(ecs.wildRngState, i) - 0.5) * 0.9;
            const ang = Math.atan2(wy - threatY, wx - threatX) + jitter;
            tx = wx + Math.cos(ang) * 8.5;
            ty = wy + Math.sin(ang) * 8.5;
          }
        } else {
          const dTarget = Math.hypot(tx - wx, ty - wy);
          const whim = nextEntityRand(ecs.wildRngState, i);

          // Deer naturally walk to the river bank to drink water (creating organic water ripples!)
          if (sp === WildlifeSpecies.Deer && dTarget < 0.9 && whim < 0.24) {
            const bank = chunks.findNearestRiverBank(wx, wy, 14, tick);
            if (bank) {
              if (Math.hypot(wx - bank.wx, wy - bank.wy) < 1.4) {
                state = 3;
                ecs.wildDrinking[i] = 1;
                ecs.wildFacing[i] = bank.waterX >= wx ? 1 : -1;
                tx = wx;
                ty = wy;
              } else {
                tx = bank.wx;
                ty = bank.wy;
              }
            }
          } else if (dTarget < 0.7 || whim < 0.18) {
            // Pause naturally to graze or follow herd cohesion
            if (whim < 0.08) {
              tx = wx;
              ty = wy;
            } else {
              const ang = nextEntityRand(ecs.wildRngState, i) * Math.PI * 2;
              const dist = 2 + nextEntityRand(ecs.wildRngState, i) * 5.5;
              const candX = wx + Math.cos(ang) * dist;
              const candY = wy + Math.sin(ang) * dist;
              if (Math.hypot(candX, candY) > palisadeRadius + 3.0 && chunks.isWalkable(candX, candY, tick)) {
                tx = candX;
                ty = candY;
              }
            }
          }
        }
      } else {
        // Wolf predator-prey ecology: deterred by barking dogs AND burning torches!
        let preyX = 0;
        let preyY = 0;
        let preyIdx = -1;
        let preyKind: 'wild' | 'citizen' | 'none' = 'none';
        let bestDistSq = isNight ? 185 : 120;

        for (let w = 0; w < ecs.wildlifeCount; w++) {
          if ((ecs.wildActive[w] ?? 0) === 0 || (ecs.wildSpecies[w] ?? 0) === WildlifeSpecies.Wolf) continue;
          const d2 = (wx - (ecs.wildX[w] ?? 0)) ** 2 + (wy - (ecs.wildY[w] ?? 0)) ** 2;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            preyX = ecs.wildX[w] ?? 0;
            preyY = ecs.wildY[w] ?? 0;
            preyIdx = w;
            preyKind = 'wild';
          }
        }

        const wolfHunger = ecs.wildHunger[i] ?? 40;
        if (preyKind === 'none' && (isNight || wolfHunger > 65)) {
          for (let c = 0; c < ecs.citizenCount; c++) {
            if ((ecs.citizenActive[c] ?? 0) === 0) continue;
            const cx = ecs.citizenX[c] ?? 0;
            const cy = ecs.citizenY[c] ?? 0;
            if (Math.hypot(cx, cy) < palisadeRadius - 0.5) continue;
            const d2 = (wx - cx) ** 2 + (wy - cy) ** 2;
            if (d2 < 140) {
              bestDistSq = d2;
              preyX = cx;
              preyY = cy;
              preyIdx = c;
              preyKind = 'citizen';
              break;
            }
          }
        }

        // Deter wolves near barking dogs OR torch-bearing explorers
        let deterred = false;
        for (let p = 0; p < ecs.petCount; p++) {
          if ((ecs.petActive[p] ?? 0) === 1 && (ecs.petAlertTicks[p] ?? 0) > 0) {
            const dx = wx - (ecs.petX[p] ?? 0);
            const dy = wy - (ecs.petY[p] ?? 0);
            if (dx * dx + dy * dy < 40) {
              state = 1;
              const ang = Math.atan2(dy, dx);
              tx = wx + Math.cos(ang) * 9.5;
              ty = wy + Math.sin(ang) * 9.5;
              deterred = true;
              break;
            }
          }
        }
        if (!deterred) {
          for (let c = 0; c < ecs.citizenCount; c++) {
            if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenHasTorch[c] ?? 0) === 1) {
              const dx = wx - (ecs.citizenX[c] ?? 0);
              const dy = wy - (ecs.citizenY[c] ?? 0);
              if (dx * dx + dy * dy < 22) {
                state = 1;
                const ang = Math.atan2(dy, dx);
                tx = wx + Math.cos(ang) * 8.5;
                ty = wy + Math.sin(ang) * 8.5;
                deterred = true;
                break;
              }
            }
          }
        }

        if (!deterred && preyKind !== 'none') {
          state = 2;
          tx = preyX;
          ty = preyY;

          if (bestDistSq < 1.3) {
            if (preyKind === 'wild' && preyIdx >= 0) {
              const hp = (ecs.wildHealth[preyIdx] ?? 50) - 18;
              ecs.wildHealth[preyIdx] = hp;
              if (hp <= 0) {
                ecs.wildActive[preyIdx] = 0;
                ecs.wildHunger[i] = Math.max(0, wolfHunger - 55);
              }
            } else if (preyKind === 'citizen' && preyIdx >= 0) {
              ecs.needSafety[preyIdx] = Math.max(0, (ecs.needSafety[preyIdx] ?? 50) - 24);
              ecs.citizenHealth[preyIdx] = Math.max(20, (ecs.citizenHealth[preyIdx] ?? 100) - 6);
              ecs.memories.addCitizenMemory(preyIdx, tick, MemoryKind.WolfAttack, i, -6, 1);
            }
          }
        } else if (!deterred) {
          const dTarget = Math.hypot(tx - wx, ty - wy);
          if (dTarget < 0.8 || nextEntityRand(ecs.wildRngState, i) < 0.16) {
            const ang = nextEntityRand(ecs.wildRngState, i) * Math.PI * 2;
            const candX = wx + Math.cos(ang) * 6.5;
            const candY = wy + Math.sin(ang) * 6.5;
            if (Math.hypot(candX, candY) > palisadeRadius + 5 && chunks.isWalkable(candX, candY, tick)) {
              tx = candX;
              ty = candY;
            }
          }
        }

        ecs.wildHunger[i] = Math.min(100, (ecs.wildHunger[i] ?? 40) + 0.18);
      }

      ecs.wildState[i] = state;
      ecs.wildTargetX[i] = tx;
      ecs.wildTargetY[i] = ty;
    }

    // Smooth locomotion + shallow-water wading ripples!
    const tx = ecs.wildTargetX[i] ?? wx;
    const ty = ecs.wildTargetY[i] ?? wy;
    const dx = tx - wx;
    const dy = ty - wy;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.12) {
      const state = ecs.wildState[i] ?? 0;
      const baseSpeed =
        sp === WildlifeSpecies.Deer
          ? state === 1
            ? 3.2
            : 1.15
          : sp === WildlifeSpecies.Wolf
            ? state === 2
              ? 2.65
              : 1.5
            : state === 1 || state === 2
              ? 2.45
              : 1.05;
      const step = Math.min(dist, baseSpeed * SIM_DT);
      const nx = wx + (dx / dist) * step;
      const ny = wy + (dy / dist) * step;
      const sample = chunks.sampleTile(nx, ny, tick);
      const canWade = sample.tile === TileKind.ShallowWater;

      if (chunks.isWalkable(nx, ny, tick) || canWade) {
        const wadeSlow = canWade ? 0.65 : 1.0;
        ecs.wildX[i] = wx + (dx / dist) * step * wadeSlow;
        ecs.wildY[i] = wy + (dy / dist) * step * wadeSlow;
        ecs.wildFacing[i] = dx >= 0 ? 1 : -1;
        ecs.wildAnimPhase[i] = ((ecs.wildAnimPhase[i] ?? 0) + step * 4.0) % (Math.PI * 2);

        if (canWade && (tick + i) % 6 === 0) {
          ecs.spawnWaterRipple(ecs.wildX[i] ?? nx, ecs.wildY[i] ?? ny, tick, 0.85);
        }
      } else {
        ecs.wildTargetX[i] = wx;
        ecs.wildTargetY[i] = wy;
      }
    }
  }

  if (tick > 0 && tick % 600 === 0) {
    const spawnSpecies =
      deerCount < 9
        ? WildlifeSpecies.Deer
        : boarCount < 5
          ? WildlifeSpecies.Boar
          : wolfCount < 4
            ? WildlifeSpecies.Wolf
            : null;
    if (spawnSpecies !== null) {
      const ang = worldRng.range(0, Math.PI * 2);
      const rad = Math.max(palisadeRadius + 10, worldRng.range(18, 30));
      const sx = Math.cos(ang) * rad;
      const sy = Math.sin(ang) * rad;
      if (chunks.isWalkable(sx, sy, tick)) {
        ecs.spawnWildlife({
          species: spawnSpecies,
          x: sx,
          y: sy,
          packId: worldRng.int(0, 8),
          rngSeed: worldRng.int(1, 0x7fffffff),
        });
      }
    }
  }
}
