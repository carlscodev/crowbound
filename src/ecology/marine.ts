import { MAX_MARINE, MarineSpecies, SIM_DT } from '../core/constants.ts';
import type { SeededRng } from '../core/rng.ts';
import type { EcsWorld } from '../simulation/ecs.ts';
import type { ChunkManager } from '../world/chunkManager.ts';

/**
 * Populates the winding river with living swimming fish schools (Trout, Carp),
 * River Turtles & shoreline Crabs!
 */
export function seedRiverMarineLife(
  ecs: EcsWorld,
  chunks: ChunkManager,
  rng: SeededRng,
  centerX = 0,
  centerY = 0,
): void {
  const speciesCycle: readonly MarineSpecies[] = [
    MarineSpecies.Trout,
    MarineSpecies.Trout,
    MarineSpecies.Carp,
    MarineSpecies.RiverTurtle,
    MarineSpecies.RiverCrab,
  ];
  let spawned = 0;
  for (let attempt = 0; attempt < 260 && spawned < Math.min(20, MAX_MARINE); attempt++) {
    const wx = centerX + rng.range(-26, 26);
    const wy = centerY + rng.range(-26, 26);
    if (!chunks.isWater(wx, wy, 0)) continue;
    const sp = speciesCycle[spawned % speciesCycle.length] ?? MarineSpecies.Trout;
    const ang = rng.range(0, Math.PI * 2);
    const spd = sp === MarineSpecies.RiverTurtle ? 0.42 : sp === MarineSpecies.RiverCrab ? 0.35 : 0.95;
    if (ecs.spawnMarineCreature(sp, wx, wy, Math.cos(ang) * spd, Math.sin(ang) * spd) >= 0) {
      spawned++;
    }
  }
}

/**
 * Steps swimming fish, gliding river turtles, scurrying shoreline crabs,
 * and occasional playful surface leaps with real water ripples!
 */
export function stepRiverMarineLife(
  ecs: EcsWorld,
  chunks: ChunkManager,
  tick: number,
  rng: SeededRng,
): void {
  for (let i = 0; i < ecs.marineCount; i++) {
    if ((ecs.marineActive[i] ?? 0) === 0) continue;
    const sp = (ecs.marineSpecies[i] ?? 0) as MarineSpecies;
    const x = ecs.marineX[i] ?? 0;
    const y = ecs.marineY[i] ?? 0;
    let vx = ecs.marineVx[i] ?? 0.5;
    let vy = ecs.marineVy[i] ?? 0;

    // Gentle meandering curve along river currents
    if ((tick + i * 7) % 35 === 0) {
      const turn = rng.range(-0.65, 0.65);
      const ca = Math.cos(turn);
      const sa = Math.sin(turn);
      const nvx = vx * ca - vy * sa;
      const nvy = vx * sa + vy * ca;
      vx = nvx;
      vy = nvy;
    }

    const spd = sp === MarineSpecies.RiverTurtle ? 0.45 : sp === MarineSpecies.RiverCrab ? 0.38 : 1.05;
    const curMag = Math.hypot(vx, vy) || 1;
    vx = (vx / curMag) * spd;
    vy = (vy / curMag) * spd;

    const nx = x + vx * SIM_DT;
    const ny = y + vy * SIM_DT;

    if (chunks.isWater(nx, ny, tick)) {
      ecs.marineX[i] = nx;
      ecs.marineY[i] = ny;
    } else {
      // Bounce smoothly back into the river channel
      vx = -vx + rng.range(-0.25, 0.25);
      vy = -vy + rng.range(-0.25, 0.25);
    }

    ecs.marineVx[i] = vx;
    ecs.marineVy[i] = vy;
    ecs.marineFacing[i] = vx >= 0 ? 1 : -1;
    ecs.marinePhase[i] = ((ecs.marinePhase[i] ?? 0) + SIM_DT * (sp === MarineSpecies.RiverTurtle ? 2.8 : 7.2)) % (Math.PI * 2);

    // Occasional playful fish leap with physical water splash ring!
    const jump = ecs.marineJump[i] ?? 0;
    if (jump > 0) {
      const nextJump = Math.max(0, jump - SIM_DT * 1.85);
      ecs.marineJump[i] = nextJump;
      if (nextJump === 0) {
        ecs.spawnWaterRipple(ecs.marineX[i] ?? x, ecs.marineY[i] ?? y, tick, 0.68);
      }
    } else if ((sp === MarineSpecies.Trout || sp === MarineSpecies.Carp) && (tick + i * 19) % 190 === 0 && rng.next() < 0.35) {
      ecs.marineJump[i] = 1.0;
      ecs.spawnWaterRipple(ecs.marineX[i] ?? x, ecs.marineY[i] ?? y, tick, 0.55);
    }
  }
}
