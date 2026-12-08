import {
  BuildingKind,
  FxBurstKind,
  IllnessId,
  MemoryKind,
  RAIDER_NAMES,
  ResourceId,
  RoleId,
  SIM_DT,
  TileKind,
  WeaponId,
} from '../core/constants.ts';
import { mulberryStep, type SeededRng } from '../core/rng.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { EcsWorld } from '../simulation/ecs.ts';
import { computeWallAwareWaypoint } from '../simulation/navigation.ts';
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

  // Locate Prison cell if built so guards can arrest defeated/captured raiders!
  let prisonId = -1;
  let prisonX = 0;
  let prisonY = 0;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Prison) {
      prisonId = b;
      prisonX = ecs.bldX[b] ?? 0;
      prisonY = ecs.bldY[b] ?? 0;
      break;
    }
  }

  for (let r = 0; r < ecs.raiderCount; r++) {
    if ((ecs.raiderActive[r] ?? 0) === 0) continue;

    // Arrested prisoners stay securely behind bars inside the Detention Center until sentence finishes!
    const prisonTicks = ecs.raiderImprisonedTicks[r] ?? 0;
    if (prisonTicks > 0 || (ecs.raiderState[r] ?? 0) === 4) {
      if (prisonId < 0 || prisonTicks <= 1) {
        ecs.raiderImprisonedTicks[r] = 0;
        ecs.raiderActive[r] = 0;
        ecs.addChronicle(tick, day, `${ecs.raiderNames[r] ?? 'Un preso'} cumplió condena y abandonó el valle.`, 'neutral');
      } else {
        ecs.raiderImprisonedTicks[r] = prisonTicks - 1;
        ecs.raiderX[r] = prisonX + ((r % 2) - 0.5) * 0.45;
        ecs.raiderY[r] = prisonY + 0.15;
        ecs.raiderState[r] = 4;
      }
      continue;
    }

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

        if (targetCitizen >= 0 && bestD2 < 95) {
          state = 2;
          const cx = ecs.citizenX[targetCitizen] ?? 0;
          const cy = ecs.citizenY[targetCitizen] ?? 0;
          ecs.raiderTargetX[r] = cx;
          ecs.raiderTargetY[r] = cy;

          const distNow = Math.sqrt(bestD2);
          const weapon = (ecs.raiderWeapon[r] ?? WeaponId.Club) as WeaponId;
          const reach = weapon === WeaponId.Bow ? 4.8 : 1.7;

          // Ranged Guard Firepower: Pistols & Rifles shoot incoming threats from afar with tracer bullets!
          const cWeapon = (ecs.citizenWeapon[targetCitizen] ?? WeaponId.None) as WeaponId;
          const isChosen = (ecs.citizenChosen[targetCitizen] ?? 0) === 1;
          const isGuard = (ecs.citizenRole[targetCitizen] ?? 0) === RoleId.Guardia;
          const gunRange = cWeapon === WeaponId.Rifle ? 9.5 : cWeapon === WeaponId.Pistol ? 6.8 : 0;

          if (gunRange > 0 && distNow <= gunRange && distNow > reach) {
            const angToRaider = Math.atan2(ry - cy, rx - cx);
            ecs.citizenActionSwing[targetCitizen] = 1.0;
            ecs.spawnProjectile(cx, cy, Math.cos(angToRaider) * 18, Math.sin(angToRaider) * 18, 2, 16);
            audioEvents.push({ kind: 'gunshot', intensity: cWeapon === WeaponId.Rifle ? 0.85 : 0.65 });
            const shotDmg = (cWeapon === WeaponId.Rifle ? 34 : 24) + (isChosen ? 12 : 0);
            ecs.raiderHealth[r] = hp - shotDmg;
            ecs.raiderVx[r] = Math.cos(angToRaider) * 3.8;
            ecs.raiderVy[r] = Math.sin(angToRaider) * 3.8;
            if ((ecs.raiderHealth[r] ?? 0) <= 0) {
              const lootQty = ecs.raiderLootQty[r] ?? 0;
              const lootType = (ecs.raiderLootType[r] ?? ResourceId.Monedas) as ResourceId;
              if (lootQty > 0) {
                ledger.transfer('TRIBE_TRADE', 'TOWN_TREASURY', lootType, lootQty, tick, 'Botín recuperado');
              }
              ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Hierro, 2, tick, 'Armas confiscadas');
              ecs.memories.addCitizenMemory(targetCitizen, tick, MemoryKind.RaidDefended, -1, 8, 1);
              if (prisonId >= 0) {
                ecs.raiderState[r] = 4;
                ecs.raiderImprisonedTicks[r] = 760;
                ecs.raiderHealth[r] = 45;
                ecs.raiderX[r] = prisonX;
                ecs.raiderY[r] = prisonY;
                audioEvents.push({ kind: 'arrest', intensity: 0.78 });
                ecs.addChronicle(
                  tick,
                  day,
                  `${ecs.citizenNames[targetCitizen] ?? 'La guardia'} capturó a ${ecs.raiderNames[r] ?? 'un saqueador'} y lo encerró en el Centro de Retención.`,
                  'positive',
                );
              } else {
                ecs.raiderActive[r] = 0;
                ecs.addChronicle(
                  tick,
                  day,
                  `${ecs.citizenNames[targetCitizen] ?? 'La guardia'} abatió a ${ecs.raiderNames[r] ?? 'un saqueador'} con ${cWeapon === WeaponId.Rifle ? 'rifle' : 'pistola'}.`,
                  'positive',
                );
              }
              continue;
            }
          }

          if (distNow <= reach) {
            ecs.raiderActionSwing[r] = 1.0;
            const ang = Math.atan2(cy - ry, cx - rx);
            if (weapon === WeaponId.Bow) {
              ecs.spawnProjectile(rx, ry, Math.cos(ang) * 9, Math.sin(ang) * 9, 0, 20);
            }
            const dmg = weapon === WeaponId.Sword ? 12 : weapon === WeaponId.Spear ? 10 : 8;
            // ONLY the 2 Chosen Ones are immortal; regular citizens can be wounded or killed in attacks!
            const minHp = isChosen ? 38 : 0;
            const nextHp = Math.max(minHp, (ecs.citizenHealth[targetCitizen] ?? 100) - dmg);
            ecs.citizenHealth[targetCitizen] = nextHp;
            if (!isChosen && nextHp > 0 && nextHp < 60 && (ecs.citizenIllness[targetCitizen] ?? 0) === IllnessId.None) {
              ecs.citizenIllness[targetCitizen] = IllnessId.Wounded;
            }
            ecs.needSafety[targetCitizen] = Math.max(0, (ecs.needSafety[targetCitizen] ?? 50) - 20);
            ecs.citizenVx[targetCitizen] = Math.cos(ang) * 2.5;
            ecs.citizenVy[targetCitizen] = Math.sin(ang) * 2.5;
            ecs.spawnFxBurst(FxBurstKind.Clash, (rx + cx) * 0.5, (ry + cy) * 0.5, tick, 14);
            audioEvents.push({ kind: cWeapon >= WeaponId.Pistol ? 'gunshot' : 'clash', intensity: 0.72 });

            const counterDmg =
              (cWeapon === WeaponId.Rifle
                ? 42
                : cWeapon === WeaponId.Pistol
                  ? 32
                  : cWeapon === WeaponId.SacredStaff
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
              const lootQty = ecs.raiderLootQty[r] ?? 0;
              const lootType = (ecs.raiderLootType[r] ?? ResourceId.Monedas) as ResourceId;
              if (lootQty > 0) {
                ledger.transfer('TRIBE_TRADE', 'TOWN_TREASURY', lootType, lootQty, tick, 'Botín recuperado');
              }
              ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Hierro, 2, tick, 'Armas de saqueador');
              ecs.memories.addCitizenMemory(targetCitizen, tick, MemoryKind.RaidDefended, -1, 8, 1);
              if (prisonId >= 0) {
                ecs.raiderState[r] = 4;
                ecs.raiderImprisonedTicks[r] = 760;
                ecs.raiderHealth[r] = 45;
                ecs.raiderX[r] = prisonX;
                ecs.raiderY[r] = prisonY;
                audioEvents.push({ kind: 'arrest', intensity: 0.78 });
                ecs.addChronicle(
                  tick,
                  day,
                  `${ecs.citizenNames[targetCitizen] ?? 'La guardia'} detuvo a ${ecs.raiderNames[r] ?? 'un saqueador'} y lo encerró en prisión.`,
                  'positive',
                );
              } else {
                ecs.raiderActive[r] = 0;
                ecs.addChronicle(
                  tick,
                  day,
                  `${ecs.citizenNames[targetCitizen] ?? 'La guardia'} derrotó al saqueador ${ecs.raiderNames[r] ?? 'bandido'}.`,
                  'positive',
                );
              }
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

    // Move raider smoothly: raiders swim across both shallow and deep rivers with ripples instead of stalling!
    const rawTx = ecs.raiderTargetX[r] ?? rx;
    const rawTy = ecs.raiderTargetY[r] ?? ry;
    const routed = computeWallAwareWaypoint(ecs, rx, ry, rawTx, rawTy, {
      allowGates: true,
      allowMiniGates: true,
      blockedByMiniFence: false,
    });
    const tx = routed.wx;
    const ty = routed.wy;
    const dx = tx - rx;
    const dy = ty - ry;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.15) {
      const speed = state === 3 ? 2.65 : 1.95;
      const step = Math.min(dist, speed * SIM_DT);
      const nx = rx + (dx / dist) * step;
      const ny = ry + (dy / dist) * step;
      const tile = chunks.sampleTile(nx, ny, tick);
      if (tile.tile !== TileKind.Cliff && tile.tile !== TileKind.Lava) {
        const inDeep = tile.tile === TileKind.DeepWater;
        const inWater = inDeep || tile.tile === TileKind.ShallowWater;
        const moveFactor = inDeep ? 0.58 : inWater ? 0.68 : 1.0;
        ecs.raiderX[r] = rx + (dx / dist) * step * moveFactor;
        ecs.raiderY[r] = ry + (dy / dist) * step * moveFactor;
        ecs.raiderFacing[r] = dx >= 0 ? 1 : -1;
        ecs.raiderAnimPhase[r] = ((ecs.raiderAnimPhase[r] ?? 0) + step * (inWater ? 4.4 : 4.8)) % (Math.PI * 2);

        if (inWater && (tick + r) % 5 === 0) {
          ecs.spawnWaterRipple(ecs.raiderX[r] ?? nx, ecs.raiderY[r] ?? ny, tick, 0.92);
        }
      } else {
        const ang = nextRaiderRand(ecs.raiderRngState, r) * Math.PI * 2;
        ecs.raiderTargetX[r] = rx + Math.cos(ang) * 4;
        ecs.raiderTargetY[r] = ry + Math.sin(ang) * 4;
      }
    }
  }
}
