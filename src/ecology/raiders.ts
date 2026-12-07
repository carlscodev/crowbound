import {
  BuildingKind,
  FxBurstKind,
  MemoryKind,
  RAIDER_NAMES,
  ResourceId,
  RoleId,
  SIM_DT,
  WeaponId,
} from '../core/constants.ts';
import { mulberryStep, type SeededRng } from '../core/rng.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { EcsWorld } from '../simulation/ecs.ts';
import type { ChunkManager } from '../world/chunkManager.ts';

function nextRaiderRand(arr: Uint32Array, idx: number): number {
  const [next, val] = mulberryStep(arr[idx] ?? 1);
  arr[idx] = next;
  return val;
}

export function countActiveRaiders(ecs: EcsWorld): number {
  let n = 0;
  for (let r = 0; r < ecs.raiderCount; r++) {
    if ((ecs.raiderActive[r] ?? 0) === 1) n++;
  }
  return n;
}

export function spawnRaiderParty(
  ecs: EcsWorld,
  chunks: ChunkManager,
  rng: SeededRng,
  palisadeRadius: number,
  tick: number,
  day: number,
  partySize = 3,
): number {
  const angle = rng.range(0, Math.PI * 2);
  const spawnDist = palisadeRadius + 15;
  let spawned = 0;

  for (let i = 0; i < partySize; i++) {
    const spread = (i - (partySize - 1) * 0.5) * 1.8;
    const wx = Math.cos(angle) * spawnDist + Math.cos(angle + Math.PI * 0.5) * spread;
    const wy = Math.sin(angle) * spawnDist + Math.sin(angle + Math.PI * 0.5) * spread;
    if (!chunks.isWalkable(wx, wy, tick)) continue;

    const name = RAIDER_NAMES[rng.int(0, RAIDER_NAMES.length)] ?? 'Saqueador';
    const weapon = i === 0 ? WeaponId.Sword : i === 1 ? WeaponId.Bow : WeaponId.Spear;
    const id = ecs.spawnRaider({
      name,
      x: wx,
      y: wy,
      weapon,
      hasTorch: true,
      rngSeed: rng.int(1, 0x7fffffff),
    });
    if (id >= 0) spawned++;
  }

  if (spawned > 0) {
    ecs.addChronicle(
      tick,
      day,
      `¡Alerta! Una banda de ${spawned} saqueadores con antorchas acecha la frontera.`,
      'negative',
    );
  }
  return spawned;
}

export function stepRaiders(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  tick: number,
  day: number,
  palisadeRadius: number,
  audioEvents: AudioCue[],
): void {
  // Locate granary / market stall as primary pillage target
  let raidGoalX = 3.5;
  let raidGoalY = 1.5;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if (
      (ecs.bldActive[b] ?? 0) === 1 &&
      ((ecs.bldKind[b] ?? 0) === BuildingKind.MarketStall || (ecs.bldKind[b] ?? 0) === BuildingKind.Granary)
    ) {
      raidGoalX = ecs.bldX[b] ?? 3.5;
      raidGoalY = ecs.bldY[b] ?? 1.5;
      break;
    }
  }

  for (let r = 0; r < ecs.raiderCount; r++) {
    if ((ecs.raiderActive[r] ?? 0) === 0) continue;

    let rx = ecs.raiderX[r] ?? 0;
    let ry = ecs.raiderY[r] ?? 0;
    let vx = ecs.raiderVx[r] ?? 0;
    let vy = ecs.raiderVy[r] ?? 0;

    // Decay action swing & physical knockback impulse velocity
    const swing = ecs.raiderActionSwing[r] ?? 0;
    if (swing > 0) ecs.raiderActionSwing[r] = Math.max(0, swing - SIM_DT * 3.4);

    if (Math.hypot(vx, vy) > 0.15) {
      const kx = rx + vx * SIM_DT;
      const ky = ry + vy * SIM_DT;
      if (chunks.isWalkable(kx, ky, tick)) {
        rx = kx;
        ry = ky;
        ecs.raiderX[r] = rx;
        ecs.raiderY[r] = ry;
      }
      ecs.raiderVx[r] = vx * 0.82;
      ecs.raiderVy[r] = vy * 0.82;
    }

    const hp = ecs.raiderHealth[r] ?? 90;
    let state = ecs.raiderState[r] ?? 0;
    if (hp < 28) state = 3; // Retreat when badly wounded

    // Decision update every 8 ticks
    if ((tick + r) % 8 === 0) {
      if (state === 3) {
        // Flee away from settlement center
        const fleeAng = Math.atan2(ry, rx);
        ecs.raiderTargetX[r] = Math.cos(fleeAng) * (palisadeRadius + 24);
        ecs.raiderTargetY[r] = Math.sin(fleeAng) * (palisadeRadius + 24);
        if (Math.hypot(rx, ry) > palisadeRadius + 20) {
          ecs.raiderActive[r] = 0;
          continue;
        }
      } else {
        // Find nearest defender (Guard, Chosen, or nearby citizen)
        let targetCitizen = -1;
        let bestD2 = 64;
        for (let c = 0; c < ecs.citizenCount; c++) {
          if ((ecs.citizenActive[c] ?? 0) === 0) continue;
          const d2 = (rx - (ecs.citizenX[c] ?? 0)) ** 2 + (ry - (ecs.citizenY[c] ?? 0)) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            targetCitizen = c;
          }
        }

        if (targetCitizen >= 0 && bestD2 < 42) {
          state = 2;
          const cx = ecs.citizenX[targetCitizen] ?? 0;
          const cy = ecs.citizenY[targetCitizen] ?? 0;
          ecs.raiderTargetX[r] = cx;
          ecs.raiderTargetY[r] = cy;

          const weapon = (ecs.raiderWeapon[r] ?? WeaponId.Club) as WeaponId;
          const reach = weapon === WeaponId.Bow ? 4.8 : 1.7;

          if (Math.sqrt(bestD2) <= reach) {
            ecs.raiderActionSwing[r] = 1.0;
            const ang = Math.atan2(cy - ry, cx - rx);
            if (weapon === WeaponId.Bow) {
              ecs.spawnProjectile(rx, ry, Math.cos(ang) * 9, Math.sin(ang) * 9, 0, 20);
            }
            const dmg = weapon === WeaponId.Sword ? 11 : weapon === WeaponId.Spear ? 9 : 7;
            ecs.citizenHealth[targetCitizen] = Math.max(15, (ecs.citizenHealth[targetCitizen] ?? 100) - dmg);
            ecs.needSafety[targetCitizen] = Math.max(0, (ecs.needSafety[targetCitizen] ?? 50) - 20);
            // Physical knockback on citizen
            ecs.citizenVx[targetCitizen] = Math.cos(ang) * 2.5;
            ecs.citizenVy[targetCitizen] = Math.sin(ang) * 2.5;
            ecs.spawnFxBurst(FxBurstKind.Clash, (rx + cx) * 0.5, (ry + cy) * 0.5, tick, 14);
            audioEvents.push({ kind: 'clash', intensity: 0.7 });

            // Defender counter-attack scaled by real weapon & Chosen One blessing!
            const cWeapon = (ecs.citizenWeapon[targetCitizen] ?? WeaponId.None) as WeaponId;
            const isChosen = (ecs.citizenChosen[targetCitizen] ?? 0) === 1;
            const isGuard = (ecs.citizenRole[targetCitizen] ?? 0) === RoleId.Guardia;
            const counterDmg =
              (cWeapon === WeaponId.SacredStaff
                ? 36
                : cWeapon === WeaponId.Sword
                  ? 26
                  : cWeapon === WeaponId.Spear
                    ? 22
                    : cWeapon === WeaponId.Bow
                      ? 19
                      : cWeapon === WeaponId.Club
                        ? 13
                        : 7) +
              (isChosen ? 14 : isGuard ? 6 : 0);

            ecs.citizenActionSwing[targetCitizen] = 1.0;
            ecs.raiderHealth[r] = hp - counterDmg;
            ecs.raiderVx[r] = -Math.cos(ang) * 4.2;
            ecs.raiderVy[r] = -Math.sin(ang) * 4.2;

            if ((ecs.raiderHealth[r] ?? 0) <= 0) {
              ecs.raiderActive[r] = 0;
              // Recover loot & drop iron weapon scrap into closed-loop ledger
              const lootQty = ecs.raiderLootQty[r] ?? 0;
              const lootType = (ecs.raiderLootType[r] ?? ResourceId.Monedas) as ResourceId;
              if (lootQty > 0) {
                ledger.transfer('TRIBE_TRADE', 'TOWN_TREASURY', lootType, lootQty, tick, 'Botín recuperado');
              }
              ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Hierro, 2, tick, 'Armas de saqueador');
              ecs.memories.addCitizenMemory(targetCitizen, tick, MemoryKind.RaidDefended, -1, 8, 1);
              ecs.addChronicle(
                tick,
                day,
                `${ecs.citizenNames[targetCitizen] ?? 'La guardia'} derrotó al saqueador ${ecs.raiderNames[r] ?? 'bandido'}.`,
                'positive',
              );
              continue;
            }
          }
        } else {
          // March toward market/granary to pillage
          state = 0;
          ecs.raiderTargetX[r] = raidGoalX;
          ecs.raiderTargetY[r] = raidGoalY;

          if (Math.hypot(rx - raidGoalX, ry - raidGoalY) < 2.2) {
            // Attempt to steal small food or coin pouch into TRIBE_TRADE account (closed loop!)
            if (ledger.transfer('MARKET_STALL', 'TRIBE_TRADE', ResourceId.Comida, 3, tick, 'Saqueo de víveres')) {
              ecs.raiderLootType[r] = ResourceId.Comida;
              ecs.raiderLootQty[r] = 3;
              state = 3; // Grabbed loot -> bolt back to wilderness!
              ecs.addChronicle(tick, day, `${ecs.raiderNames[r] ?? 'Un saqueador'} robó víveres del puesto.`, 'caution');
            } else {
              state = 3;
            }
          }
        }
      }
      ecs.raiderState[r] = state;
    }

    // Move raider smoothly (and trigger real water contact ripples when crossing shallow water!)
    const tx = ecs.raiderTargetX[r] ?? rx;
    const ty = ecs.raiderTargetY[r] ?? ry;
    const dx = tx - rx;
    const dy = ty - ry;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.15) {
      const speed = state === 3 ? 2.65 : 1.95;
      const step = Math.min(dist, speed * SIM_DT);
      const nx = rx + (dx / dist) * step;
      const ny = ry + (dy / dist) * step;
      const tile = chunks.sampleTile(nx, ny, tick);
      if (tile.tile !== 0 && tile.tile !== 7) {
        // Raiders can wade shallow water (tile === 1) causing real physical splashes!
        const wadeFactor = tile.tile === 1 ? 0.62 : 1.0;
        ecs.raiderX[r] = rx + (dx / dist) * step * wadeFactor;
        ecs.raiderY[r] = ry + (dy / dist) * step * wadeFactor;
        ecs.raiderFacing[r] = dx >= 0 ? 1 : -1;
        ecs.raiderAnimPhase[r] = ((ecs.raiderAnimPhase[r] ?? 0) + step * 4.8) % (Math.PI * 2);

        if (tile.tile === 1 && (tick + r) % 7 === 0) {
          ecs.spawnWaterRipple(ecs.raiderX[r] ?? nx, ecs.raiderY[r] ?? ny, tick, 0.95);
        }
      } else {
        const ang = nextRaiderRand(ecs.raiderRngState, r) * Math.PI * 2;
        ecs.raiderTargetX[r] = rx + Math.cos(ang) * 4;
        ecs.raiderTargetY[r] = ry + Math.sin(ang) * 4;
      }
    }
  }
}
