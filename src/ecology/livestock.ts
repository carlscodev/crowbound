import {
  BuildingKind,
  LIVESTOCK_LABELS,
  LivestockSpecies,
  ResourceId,
  SIM_DT,
} from '../core/constants.ts';
import { mulberryStep, type SeededRng } from '../core/rng.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { EcsWorld } from '../simulation/ecs.ts';
import { computeWallAwareWaypoint } from '../simulation/navigation.ts';
import type { ChunkManager } from '../world/chunkManager.ts';

const LIVESTOCK_NAMES: Record<LivestockSpecies, readonly string[]> = {
  [LivestockSpecies.Hen]: ['Pinta', 'Clarita', 'Pluma', 'Dorada', 'Peca', 'Triguera'],
  [LivestockSpecies.Rooster]: ['Clarín', 'Alba', 'Cresta', 'Sol', 'Galeón'],
  [LivestockSpecies.Cow]: ['Lucera', 'Canela', 'Nube', 'Mancha', 'Pradera'],
  [LivestockSpecies.Sheep]: ['Copito', 'Lana', 'Brisa', 'Bola', 'Vellón'],
  [LivestockSpecies.Pig]: ['Trufa', 'Gordo', 'Bellota', 'Barro', 'Rosado'],
};

function nextLiveRand(arr: Uint32Array, idx: number): number {
  const [next, val] = mulberryStep(arr[idx] ?? 1);
  arr[idx] = next;
  return val;
}

export function pickLivestockName(species: LivestockSpecies, seq: number): string {
  const pool = LIVESTOCK_NAMES[species] ?? ['Animal'];
  return pool[Math.abs(seq) % pool.length] ?? LIVESTOCK_LABELS[species];
}

export function seedStarterLivestock(
  ecs: EcsWorld,
  chunks: ChunkManager,
  rng: SeededRng,
  centerX: number,
  centerY: number,
  tick: number,
): void {
  const starterSpecs: readonly { species: LivestockSpecies; dx: number; dy: number }[] = [
    { species: LivestockSpecies.Hen, dx: 2.2, dy: -2.0 },
    { species: LivestockSpecies.Hen, dx: 2.9, dy: -1.4 },
    { species: LivestockSpecies.Rooster, dx: 2.5, dy: -2.6 },
    { species: LivestockSpecies.Cow, dx: -2.8, dy: 2.4 },
    { species: LivestockSpecies.Sheep, dx: -3.4, dy: -2.1 },
    { species: LivestockSpecies.Pig, dx: 3.1, dy: 2.2 },
  ];

  for (let i = 0; i < starterSpecs.length; i++) {
    const sp = starterSpecs[i]!;
    let sx = centerX + sp.dx;
    let sy = centerY + sp.dy;
    if (!chunks.isWalkable(sx, sy, tick)) {
      sx = centerX;
      sy = centerY + (i - 2) * 0.6;
    }
    const ownerId = ecs.citizenCount > 0 ? i % Math.min(4, ecs.citizenCount) : -1;
    ecs.spawnLivestock({
      name: pickLivestockName(sp.species, i),
      species: sp.species,
      ownerId,
      x: sx,
      y: sy,
      rngSeed: rng.int(1, 0x7fffffff),
    });
  }
}

/**
 * Steps all barnyard livestock with real economic benefits & MiniFence corral containment:
 * - Gallina (Hen): lays eggs (+Comida), 2x faster when a Gallo (Rooster) is nearby!
 * - Gallo (Rooster): crows at sunrise & boosts flock productivity
 * - Vaca (Cow): produces milk (+2 Comida)
 * - Oveja (Sheep): shears warm wool (+1 Pieles) & warms nearby citizens
 * - Cerdo (Pig): fertilizes nearby WheatFarms & produces (+2 Carne)
 */
export function stepLivestockEcology(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  tick: number,
  dayTime: number,
  audioEvents: AudioCue[],
): void {
  const isDawnCrowWindow = dayTime >= 0.235 && dayTime <= 0.265 && tick % 180 === 20;

  for (let i = 0; i < ecs.livestockCount; i++) {
    if ((ecs.liveActive[i] ?? 0) === 0) continue;

    const sp = (ecs.liveSpecies[i] ?? 0) as LivestockSpecies;
    const lx = ecs.liveX[i] ?? 0;
    const ly = ecs.liveY[i] ?? 0;

    // 1. Real functional livestock production cycle
    let prodStep = 1;
    if (sp === LivestockSpecies.Hen) {
      // Check if a Rooster is nearby to double egg output!
      for (let j = 0; j < ecs.livestockCount; j++) {
        if ((ecs.liveActive[j] ?? 0) === 1 && (ecs.liveSpecies[j] ?? 0) === LivestockSpecies.Rooster) {
          if (Math.hypot((ecs.liveX[j] ?? 0) - lx, (ecs.liveY[j] ?? 0) - ly) < 7.5) {
            prodStep = 2;
            break;
          }
        }
      }
    }

    const nextProd = (ecs.liveProdTicks[i] ?? 0) + prodStep;
    const threshold =
      sp === LivestockSpecies.Hen
        ? 560
        : sp === LivestockSpecies.Cow
          ? 740
          : sp === LivestockSpecies.Sheep
            ? 820
            : sp === LivestockSpecies.Pig
              ? 880
              : 900;

    if (sp === LivestockSpecies.Rooster && isDawnCrowWindow) {
      audioEvents.push({ kind: 'rooster', intensity: 0.68 });
    }

    if (nextProd >= threshold) {
      ecs.liveProdTicks[i] = 0;
      if (sp === LivestockSpecies.Hen) {
        ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Comida, 1, tick, 'Huevos de gallina');
        if (tick % 3 === 0) audioEvents.push({ kind: 'chicken', intensity: 0.45 });
      } else if (sp === LivestockSpecies.Cow) {
        ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Comida, 2, tick, 'Leche fresca de vaca');
        audioEvents.push({ kind: 'cow', intensity: 0.55 });
      } else if (sp === LivestockSpecies.Sheep) {
        ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Pieles, 1, tick, 'Esquila de lana');
        audioEvents.push({ kind: 'sheep', intensity: 0.5 });
      } else if (sp === LivestockSpecies.Pig) {
        ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Carne, 2, tick, 'Crianza de cerdo');
        audioEvents.push({ kind: 'pig', intensity: 0.48 });
        // Pigs fertilize nearby wheat farms!
        for (let b = 0; b < ecs.buildingCount; b++) {
          if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.WheatFarm) {
            if (Math.hypot((ecs.bldX[b] ?? 0) - lx, (ecs.bldY[b] ?? 0) - ly) < 6.5) {
              ecs.bldProgress[b] = Math.min(98, (ecs.bldProgress[b] ?? 18) + 8);
              break;
            }
          }
        }
      }
    } else {
      ecs.liveProdTicks[i] = nextProd;
    }

    // 2. Smart roaming that respects MiniFence pens & Palisade walls (NEVER gets stuck staring at walls!)
    if ((tick + i * 7) % 34 === 0) {
      const r1 = nextLiveRand(ecs.liveRngState, i);
      const r2 = nextLiveRand(ecs.liveRngState, i);
      // Stay gently anchored near owner's home or nearest MiniFence corral or current area
      let anchorX = lx;
      let anchorY = ly;
      const ownerId = ecs.liveOwnerId[i] ?? -1;
      if (ownerId >= 0 && (ecs.citizenActive[ownerId] ?? 0) === 1) {
        const hid = ecs.citizenHomeId[ownerId] ?? -1;
        if (hid >= 0 && (ecs.bldActive[hid] ?? 0) === 1) {
          anchorX = ecs.bldX[hid] ?? lx;
          anchorY = ecs.bldY[hid] ?? ly;
        }
      }
      // If near a MiniFence pen, keep roaming tightly within ~2.4 tiles of current corral center!
      let inPen = false;
      for (let b = 0; b < ecs.buildingCount; b++) {
        if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.MiniFence) {
          if (Math.hypot((ecs.bldX[b] ?? 0) - lx, (ecs.bldY[b] ?? 0) - ly) < 3.4) {
            inPen = true;
            anchorX = lx;
            anchorY = ly;
            break;
          }
        }
      }
      const roamR = inPen ? 2.1 : 4.2;
      const ang = r1 * Math.PI * 2;
      const dist = 0.8 + r2 * roamR;
      const candX = anchorX + Math.cos(ang) * dist;
      const candY = anchorY + Math.sin(ang) * dist;
      if (chunks.isWalkable(candX, candY, tick)) {
        ecs.liveTargetX[i] = candX;
        ecs.liveTargetY[i] = candY;
      }
    }

    const tx = ecs.liveTargetX[i] ?? lx;
    const ty = ecs.liveTargetY[i] ?? ly;
    const rawDist = Math.hypot(tx - lx, ty - ly);
    if (rawDist > 0.22) {
      // Livestock are enclosed by BOTH Palisade and MiniFence! If blocked, pick a fresh unobstructed goal inside!
      const routed = computeWallAwareWaypoint(ecs, lx, ly, tx, ty, {
        allowGates: false,
        allowMiniGates: false,
        blockedByMiniFence: true,
      });
      if (routed.blocked && Math.hypot(routed.wx - lx, routed.wy - ly) < 0.25) {
        // Turn comfortably back inside the corral instead of staring at the fence
        ecs.liveTargetX[i] = lx - (tx - lx) * 0.5;
        ecs.liveTargetY[i] = ly - (ty - ly) * 0.5;
        continue;
      }
      const dx = routed.wx - lx;
      const dy = routed.wy - ly;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.1) {
        const speed = sp === LivestockSpecies.Hen || sp === LivestockSpecies.Rooster ? 1.15 : 0.78;
        const step = Math.min(dist, speed * SIM_DT);
        const nx = lx + (dx / dist) * step;
        const ny = ly + (dy / dist) * step;
        if (chunks.isWalkable(nx, ny, tick)) {
          ecs.liveX[i] = nx;
          ecs.liveY[i] = ny;
          ecs.liveFacing[i] = dx >= 0 ? 1 : -1;
          ecs.liveAnimPhase[i] = ((ecs.liveAnimPhase[i] ?? 0) + step * 5.2) % (Math.PI * 2);
        } else {
          ecs.liveTargetX[i] = lx;
          ecs.liveTargetY[i] = ly;
        }
      }
    }
  }
}
