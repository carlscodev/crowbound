import {
  BuildingKind,
  DiplomacyId,
  MemoryKind,
  ResourceId,
  RoleId,
  SIM_DT,
  TRIBE_MEMBER_NAMES,
  TRIBE_NAMES,
  WildlifeSpecies,
} from '../core/constants.ts';
import { mulberryStep, type SeededRng } from '../core/rng.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import { scoreToDiplomacy, type EcsWorld } from '../simulation/ecs.ts';
import type { ChunkManager } from '../world/chunkManager.ts';

function nextTribeRand(arr: Uint32Array, idx: number): number {
  const [next, val] = mulberryStep(arr[idx] ?? 1);
  arr[idx] = next;
  return val;
}

export function seedInitialTribes(
  ecs: EcsWorld,
  chunks: ChunkManager,
  rng: SeededRng,
): void {
  // Primary rival tribe camp ~2-3 chunks away (34 tiles NW of settlement)
  let campX = -32;
  let campY = -22;
  for (let r = 0; r < 8 && !chunks.isWalkable(campX, campY, 0); r++) {
    campX -= 1;
    campY += 1;
  }

  const tribeId = ecs.spawnTribe(TRIBE_NAMES[0], campX, campY, 6);
  if (tribeId < 0) return;

  // Build tribal campfire + 3 hide tents
  ecs.spawnBuilding({
    kind: BuildingKind.TribeFire,
    x: campX,
    y: campY,
    stage: 3,
    ownerId: -1,
    insidePerimeter: false,
    variant: 0,
  });

  const tentOffsets: readonly [number, number][] = [
    [-2.5, -1.6],
    [2.6, -1.4],
    [0.2, 2.5],
  ];
  tentOffsets.forEach(([ox, oy], idx) => {
    ecs.spawnBuilding({
      kind: BuildingKind.TribeTent,
      x: campX + ox,
      y: campY + oy,
      stage: 3,
      ownerId: -1,
      insidePerimeter: false,
      variant: idx,
    });
  });

  // Spawn 6 autonomous tribe members: 2 scouts, 3 hunters, 1 envoy
  const roles = [0, 0, 1, 1, 1, 2];
  roles.forEach((role, idx) => {
    const name = TRIBE_MEMBER_NAMES[idx % TRIBE_MEMBER_NAMES.length] ?? 'Arán';
    ecs.spawnTribeMember({
      tribeId,
      name,
      role,
      x: campX + rng.range(-3, 3),
      y: campY + rng.range(-3, 3),
      rngSeed: rng.int(1, 0x7fffffff),
    });
  });
}

export function adjustTribeDiplomacy(
  ecs: EcsWorld,
  tribeId: number,
  delta: number,
  tick: number,
  day: number,
  memoryKind: MemoryKind,
  otherId: number,
  value: number,
): void {
  if (tribeId < 0 || tribeId >= ecs.tribeCount) return;
  const prevStance = (ecs.tribeStance[tribeId] ?? DiplomacyId.Neutral) as DiplomacyId;
  const nextScore = Math.max(-100, Math.min(100, (ecs.tribeStanceScore[tribeId] ?? 0) + delta));
  const nextStance = scoreToDiplomacy(nextScore);
  ecs.tribeStanceScore[tribeId] = nextScore;
  ecs.tribeStance[tribeId] = nextStance;
  ecs.memories.addTribeMemory(tribeId, tick, memoryKind, otherId, Math.sign(delta) * Math.min(10, Math.ceil(Math.abs(delta) / 2)), value);

  if (nextStance !== prevStance) {
    const tName = ecs.tribeNames[tribeId] ?? 'La tribu vecina';
    const stanceWords: Record<DiplomacyId, string> = {
      [DiplomacyId.Aliada]: 'Aliada',
      [DiplomacyId.Neutral]: 'Neutral',
      [DiplomacyId.Recelosa]: 'Recelosa',
      [DiplomacyId.Hostil]: 'Hostil',
    };
    const tone =
      nextStance === DiplomacyId.Aliada
        ? 'positive'
        : nextStance === DiplomacyId.Hostil
          ? 'negative'
          : nextStance === DiplomacyId.Recelosa
            ? 'caution'
            : 'neutral';
    ecs.addChronicle(tick, day, `${tName} pasa a actitud ${stanceWords[nextStance]}.`, tone);
  }
}

export function stepRivalTribes(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  tick: number,
  day: number,
  palisadeRadius: number,
): void {
  for (let m = 0; m < ecs.tribeMemberCount; m++) {
    if ((ecs.tribeMemberActive[m] ?? 0) === 0) continue;
    const tribeId = ecs.tribeMemberTribeId[m] ?? 0;
    const campX = ecs.tribeCampX[tribeId] ?? -32;
    const campY = ecs.tribeCampY[tribeId] ?? -22;
    const stance = (ecs.tribeStance[tribeId] ?? DiplomacyId.Neutral) as DiplomacyId;
    const role = ecs.tribeMemberRole[m] ?? 0;
    const mx = ecs.tribeMemberX[m] ?? campX;
    const my = ecs.tribeMemberY[m] ?? campY;

    if ((tick + m) % 14 === 0) {
      let tx = ecs.tribeMemberTargetX[m] ?? mx;
      let ty = ecs.tribeMemberTargetY[m] ?? my;
      let state = ecs.tribeMemberState[m] ?? 0;

      // Check close proximity with settlement citizens for border trespassing / trading / skirmish
      for (let c = 0; c < ecs.citizenCount; c++) {
        if ((ecs.citizenActive[c] ?? 0) === 0) continue;
        const cx = ecs.citizenX[c] ?? 0;
        const cy = ecs.citizenY[c] ?? 0;
        const d2 = (mx - cx) ** 2 + (my - cy) ** 2;

        // Citizen trespassing inside tribal camp heart
        if (Math.hypot(cx - campX, cy - campY) < 5.5 && tick % 280 === 0) {
          adjustTribeDiplomacy(ecs, tribeId, -5, tick, day, MemoryKind.TribeSkirmish, c, 1);
        }

        if (d2 < 6.5) {
          if (stance === DiplomacyId.Hostil) {
            // Skirmish
            state = 4;
            ecs.needSafety[c] = Math.max(0, (ecs.needSafety[c] ?? 60) - 14);
            if ((ecs.citizenRole[c] ?? 0) === RoleId.Guardia) {
              ecs.tribeMemberHealth[m] = Math.max(20, (ecs.tribeMemberHealth[m] ?? 90) - 12);
              // Retreat after guard repels raider
              tx = campX;
              ty = campY;
              state = 0;
            }
            if (tick % 140 === 0) {
              ecs.memories.addCitizenMemory(c, tick, MemoryKind.TribeSkirmish, tribeId, -6, 1);
            }
          } else if ((role === 2 || stance === DiplomacyId.Aliada) && tick >= (ecs.tribeTradeCooldown[tribeId] ?? 0)) {
            // Peaceful barter with envoy/ally!
            if (ledger.getBalance('TOWN_TREASURY', ResourceId.Madera) >= 3) {
              ledger.transfer('TOWN_TREASURY', 'TRIBE_TRADE', ResourceId.Madera, 3, tick, 'Trueque tribal');
              ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Pieles, 2, tick, 'Pieles de tribu');
              ecs.tribeTradeCooldown[tribeId] = tick + 900;
              adjustTribeDiplomacy(ecs, tribeId, 9, tick, day, MemoryKind.TribeTrade, c, 2);
              ecs.memories.addCitizenMemory(c, tick, MemoryKind.TribeTrade, tribeId, 5, 2);
              ecs.addChronicle(
                tick,
                day,
                `Trueque de pieles con ${ecs.tribeNames[tribeId] ?? 'la tribu vecina'}.`,
                'positive',
              );
              tx = campX;
              ty = campY;
              state = 0;
            }
          }
          break;
        }
      }

      const dTarget = Math.hypot(tx - mx, ty - my);
      if (dTarget < 1.1 || state === 0) {
        const roll = nextTribeRand(ecs.tribeMemberRngState, m);
        if (stance === DiplomacyId.Hostil && tick >= (ecs.tribeRaidCooldown[tribeId] ?? 0) && roll < 0.35) {
          // Probing raid toward settlement edge
          state = 4;
          const ang = Math.atan2(campY, campX);
          tx = Math.cos(ang) * (palisadeRadius + 1.5);
          ty = Math.sin(ang) * (palisadeRadius + 1.5);
          ecs.tribeRaidCooldown[tribeId] = tick + 1200;
        } else if (role === 2 && stance !== DiplomacyId.Hostil && roll < 0.45) {
          // Envoy visits near settlement gate for trade
          state = 3;
          const ang = Math.atan2(campY, campX);
          tx = Math.cos(ang) * (palisadeRadius + 2.2);
          ty = Math.sin(ang) * (palisadeRadius + 2.2);
        } else if (role === 1 && roll < 0.65) {
          // Tribal hunter tracks nearest wild deer/boar
          let foundWild = false;
          for (let w = 0; w < ecs.wildlifeCount; w++) {
            if ((ecs.wildActive[w] ?? 0) === 0) continue;
            const wsp = (ecs.wildSpecies[w] ?? 0) as WildlifeSpecies;
            if (wsp === WildlifeSpecies.Wolf) continue;
            const wx = ecs.wildX[w] ?? 0;
            const wy = ecs.wildY[w] ?? 0;
            if (Math.hypot(wx - campX, wy - campY) < 28) {
              tx = wx;
              ty = wy;
              state = 1;
              foundWild = true;
              if (Math.hypot(wx - mx, wy - my) < 1.5) {
                ecs.wildHealth[w] = (ecs.wildHealth[w] ?? 40) - 25;
                if ((ecs.wildHealth[w] ?? 0) <= 0) {
                  ecs.wildActive[w] = 0;
                }
              }
              break;
            }
          }
          if (!foundWild) {
            const ang = nextTribeRand(ecs.tribeMemberRngState, m) * Math.PI * 2;
            tx = campX + Math.cos(ang) * 11;
            ty = campY + Math.sin(ang) * 11;
            state = 2;
          }
        } else if (role === 0 && roll < 0.55) {
          // Scout patrols frontier corridor between tribe camp and settlement
          state = 2;
          const t = 0.25 + nextTribeRand(ecs.tribeMemberRngState, m) * 0.45;
          tx = campX * (1 - t) + (nextTribeRand(ecs.tribeMemberRngState, m) - 0.5) * 10;
          ty = campY * (1 - t) + (nextTribeRand(ecs.tribeMemberRngState, m) - 0.5) * 10;
        } else {
          // Return to campfire
          state = 0;
          const ang = nextTribeRand(ecs.tribeMemberRngState, m) * Math.PI * 2;
          tx = campX + Math.cos(ang) * 3.5;
          ty = campY + Math.sin(ang) * 3.5;
        }
      }

      ecs.tribeMemberState[m] = state;
      if (chunks.isWalkable(tx, ty, tick)) {
        ecs.tribeMemberTargetX[m] = tx;
        ecs.tribeMemberTargetY[m] = ty;
      }
    }

    // Move smoothly
    const tx = ecs.tribeMemberTargetX[m] ?? mx;
    const ty = ecs.tribeMemberTargetY[m] ?? my;
    const dx = tx - mx;
    const dy = ty - my;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.12) {
      const speed = (ecs.tribeMemberState[m] ?? 0) === 4 ? 2.1 : 1.55;
      const step = Math.min(dist, speed * SIM_DT);
      const nx = mx + (dx / dist) * step;
      const ny = my + (dy / dist) * step;
      if (chunks.isWalkable(nx, ny, tick)) {
        ecs.tribeMemberX[m] = nx;
        ecs.tribeMemberY[m] = ny;
        ecs.tribeMemberFacing[m] = dx >= 0 ? 1 : -1;
        ecs.tribeMemberAnimPhase[m] = ((ecs.tribeMemberAnimPhase[m] ?? 0) + step * 4.2) % (Math.PI * 2);
      }
    }
  }
}
