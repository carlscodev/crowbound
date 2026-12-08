import {
  BuildingKind,
  MemoryKind,
  PetSpecies,
  RoleId,
  SIM_DT,
  TileKind,
  WildlifeSpecies,
} from '../core/constants.ts';
import { mulberryStep } from '../core/rng.ts';
import type { AudioCue } from '../core/types.ts';
import type { EcsWorld } from '../simulation/ecs.ts';
import { computeWallAwareWaypoint } from '../simulation/navigation.ts';
import type { ChunkManager } from '../world/chunkManager.ts';

function nextPetRand(arr: Uint32Array, idx: number): number {
  const [next, val] = mulberryStep(arr[idx] ?? 1);
  arr[idx] = next;
  return val;
}

export function stepPetsEcology(
  ecs: EcsWorld,
  chunks: ChunkManager,
  tick: number,
  audioEvents: AudioCue[],
): void {
  // Locate granary for cat patrol anchor
  let granaryX = -3;
  let granaryY = -2;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Granary) {
      granaryX = ecs.bldX[b] ?? -3;
      granaryY = ecs.bldY[b] ?? -2;
      break;
    }
  }

  for (let p = 0; p < ecs.petCount; p++) {
    if ((ecs.petActive[p] ?? 0) === 0) continue;
    const species = (ecs.petSpecies[p] ?? 0) as PetSpecies;
    const px = ecs.petX[p] ?? 0;
    const py = ecs.petY[p] ?? 0;
    const alert = ecs.petAlertTicks[p] ?? 0;
    if (alert > 0) ecs.petAlertTicks[p] = alert - 1;

    if ((tick + p) % 10 === 0) {
      if (species === PetSpecies.Dog) {
        // Dogs bond with guards/hunters and bark when wolves or hostile raiders approach
        let ownerId = ecs.petOwnerId[p] ?? -1;
        if (ownerId < 0 || (ecs.citizenActive[ownerId] ?? 0) === 0) {
          for (let c = 0; c < ecs.citizenCount; c++) {
            if ((ecs.citizenActive[c] ?? 0) === 0) continue;
            const role = (ecs.citizenRole[c] ?? 0) as RoleId;
            if (role === RoleId.Guardia || role === RoleId.Cazador) {
              ownerId = c;
              ecs.petOwnerId[p] = c;
              break;
            }
          }
        }

        // Scan for threats within 11 tiles
        let threatX = 0;
        let threatY = 0;
        let threatDetected = false;
        for (let w = 0; w < ecs.wildlifeCount; w++) {
          if ((ecs.wildActive[w] ?? 0) === 0) continue;
          if ((ecs.wildSpecies[w] ?? 0) !== WildlifeSpecies.Wolf) continue;
          const d2 = (px - (ecs.wildX[w] ?? 0)) ** 2 + (py - (ecs.wildY[w] ?? 0)) ** 2;
          if (d2 < 121) {
            threatX = ecs.wildX[w] ?? 0;
            threatY = ecs.wildY[w] ?? 0;
            threatDetected = true;
            break;
          }
        }
        if (!threatDetected) {
          for (let r = 0; r < ecs.raiderCount; r++) {
            if ((ecs.raiderActive[r] ?? 0) === 0) continue;
            const d2 = (px - (ecs.raiderX[r] ?? 0)) ** 2 + (py - (ecs.raiderY[r] ?? 0)) ** 2;
            if (d2 < 169) {
              threatX = ecs.raiderX[r] ?? 0;
              threatY = ecs.raiderY[r] ?? 0;
              threatDetected = true;
              break;
            }
          }
        }
        if (!threatDetected) {
          for (let m = 0; m < ecs.tribeMemberCount; m++) {
            if ((ecs.tribeMemberActive[m] ?? 0) === 0) continue;
            if ((ecs.tribeMemberState[m] ?? 0) !== 4) continue; // Raiding
            const d2 = (px - (ecs.tribeMemberX[m] ?? 0)) ** 2 + (py - (ecs.tribeMemberY[m] ?? 0)) ** 2;
            if (d2 < 121) {
              threatX = ecs.tribeMemberX[m] ?? 0;
              threatY = ecs.tribeMemberY[m] ?? 0;
              threatDetected = true;
              break;
            }
          }
        }

        if (threatDetected) {
          if (alert === 0) {
            audioEvents.push({ kind: 'bark', intensity: 0.7 });
          }
          ecs.petAlertTicks[p] = 55;
          // Move partway toward threat to bark & alert guards
          ecs.petTargetX[p] = px + (threatX - px) * 0.45;
          ecs.petTargetY[p] = py + (threatY - py) * 0.45;

          // Alert nearby citizens & guards
          for (let c = 0; c < ecs.citizenCount; c++) {
            if ((ecs.citizenActive[c] ?? 0) === 0) continue;
            const d2 = (px - (ecs.citizenX[c] ?? 0)) ** 2 + (py - (ecs.citizenY[c] ?? 0)) ** 2;
            if (d2 < 160 && (ecs.citizenRole[c] ?? 0) === RoleId.Guardia) {
              ecs.citizenTargetX[c] = threatX;
              ecs.citizenTargetY[c] = threatY;
            }
          }
        } else if (ownerId >= 0) {
          const ox = ecs.citizenX[ownerId] ?? 0;
          const oy = ecs.citizenY[ownerId] ?? 0;
          const ang = nextPetRand(ecs.petRngState, p) * Math.PI * 2;
          ecs.petTargetX[p] = ox + Math.cos(ang) * 1.4;
          ecs.petTargetY[p] = oy + Math.sin(ang) * 1.4;
          // Lift owner's safety & social belonging slightly
          ecs.needSafety[ownerId] = Math.min(100, (ecs.needSafety[ownerId] ?? 70) + 0.5);
          ecs.needSocial[ownerId] = Math.min(100, (ecs.needSocial[ownerId] ?? 70) + 0.4);
        }
      } else {
        // Cats patrol around the granary and occupied homes, lifting resident morale & deterring pests
        const dTarget = Math.hypot((ecs.petTargetX[p] ?? px) - px, (ecs.petTargetY[p] ?? py) - py);
        if (dTarget < 0.5 || nextPetRand(ecs.petRngState, p) < 0.22) {
          const anchorRoll = nextPetRand(ecs.petRngState, p);
          let ax = granaryX;
          let ay = granaryY;
          if (anchorRoll > 0.45) {
            // Pick a completed house to visit
            for (let b = 0; b < ecs.buildingCount; b++) {
              if (
                (ecs.bldActive[b] ?? 0) === 1 &&
                (ecs.bldKind[b] ?? 0) === BuildingKind.House &&
                (ecs.bldStage[b] ?? 0) >= 3
              ) {
                if (nextPetRand(ecs.petRngState, p) < 0.35) {
                  ax = ecs.bldX[b] ?? granaryX;
                  ay = ecs.bldY[b] ?? granaryY;
                  break;
                }
              }
            }
          }
          const ang = nextPetRand(ecs.petRngState, p) * Math.PI * 2;
          const rad = 1.0 + nextPetRand(ecs.petRngState, p) * 2.8;
          const candX = ax + Math.cos(ang) * rad;
          const candY = ay + Math.sin(ang) * rad;
          if (chunks.isWalkable(candX, candY, tick)) {
            ecs.petTargetX[p] = candX;
            ecs.petTargetY[p] = candY;
          }
        }

        // Lift morale of nearby citizens
        if (tick % 120 === 0) {
          for (let c = 0; c < ecs.citizenCount; c++) {
            if ((ecs.citizenActive[c] ?? 0) === 0) continue;
            const d2 = (px - (ecs.citizenX[c] ?? 0)) ** 2 + (py - (ecs.citizenY[c] ?? 0)) ** 2;
            if (d2 < 16) {
              ecs.needSocial[c] = Math.min(100, (ecs.needSocial[c] ?? 70) + 2.5);
              if (nextPetRand(ecs.petRngState, p) < 0.08) {
                ecs.memories.addCitizenMemory(c, tick, MemoryKind.PetBond, p, 3, 1);
              }
            }
          }
        }
      }
    }

    // Move pet smoothly using smart wall/gate router (never gets stuck staring at walls!)
    const rawTx = ecs.petTargetX[p] ?? px;
    const rawTy = ecs.petTargetY[p] ?? py;
    const routed = computeWallAwareWaypoint(ecs, px, py, rawTx, rawTy, {
      allowGates: true,
      allowMiniGates: true,
      blockedByMiniFence: true,
    });
    const dx = routed.wx - px;
    const dy = routed.wy - py;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.12) {
      const speed = species === PetSpecies.Dog ? (alert > 0 ? 2.8 : 2.1) : 1.45;
      const step = Math.min(dist, speed * SIM_DT);
      const nx = px + (dx / dist) * step;
      const ny = py + (dy / dist) * step;
      if (chunks.isWalkable(nx, ny, tick)) {
        ecs.petX[p] = nx;
        ecs.petY[p] = ny;
        ecs.petFacing[p] = dx >= 0 ? 1 : -1;
        ecs.petAnimPhase[p] = ((ecs.petAnimPhase[p] ?? 0) + step * 5.0) % (Math.PI * 2);
        if ((tick + p) % 9 === 0 && chunks.sampleTile(nx, ny, tick).tile === TileKind.ShallowWater) {
          ecs.spawnWaterRipple(nx, ny, tick, 0.45);
        }
      }
    }
  }
}
