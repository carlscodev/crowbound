import {
  BuildingKind,
  HeldItemKind,
  IntentionId,
  MemoryKind,
  ResourceId,
  RoleId,
  SIM_DT,
  SexAge,
  TileKind,
} from '../core/constants.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import type { EcsWorld } from './ecs.ts';

export function seedMinesAndCarriages(ecs: EcsWorld, chunks: ChunkManager): void {
  // Spawn 2 frontier rocky mines (1 west-southwest rocky ridge, 1 east-southeast beyond the river ford!)
  const candidates: readonly [number, number][] = [
    [-17.5, 13.5],
    [22.5, -9.5],
  ];
  let firstMineId = -1;

  candidates.forEach(([mx, my], idx) => {
    let fx = mx;
    let fy = my;
    for (let step = 0; step < 8 && !chunks.isWalkable(fx, fy, 0); step++) {
      fx += idx === 0 ? -1 : 1;
      fy += 1;
    }
    const mid = ecs.spawnBuilding({
      kind: BuildingKind.MineEntrance,
      x: fx,
      y: fy,
      stage: 3,
      ownerId: -1,
      insidePerimeter: false,
      variant: idx,
    });
    if (firstMineId < 0) firstMineId = mid;
  });

  // Spawn 1 active Horse-Drawn Carriage parked beside the Lumber Yard ready for group mine expeditions
  ecs.spawnCarriage(-4.2, 5.0, firstMineId);
}

export function launchGroupMineExpedition(
  ecs: EcsWorld,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): boolean {
  let cartId = -1;
  for (let i = 0; i < ecs.carriageCount; i++) {
    if ((ecs.cartActive[i] ?? 0) === 1 && (ecs.cartState[i] ?? 0) === 0) {
      cartId = i;
      break;
    }
  }
  if (cartId < 0) return false;

  // Alternate between available mines
  const mines: number[] = [];
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.MineEntrance) {
      mines.push(b);
    }
  }
  if (mines.length === 0) return false;
  const mineId = mines[Math.floor(tick / 600) % mines.length] ?? mines[0]!;
  const mineX = ecs.bldX[mineId] ?? -17.5;
  const mineY = ecs.bldY[mineId] ?? 13.5;

  // Assemble a 4-person expedition party: 1 Guard escort + 3 Miners/Gatherers/Constructors with burning torches!
  const party: number[] = [];
  for (let c = 0; c < ecs.citizenCount && party.length < 4; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    if ((ecs.citizenSexAge[c] ?? 0) === SexAge.Child) continue;
    if ((ecs.citizenExpeditionId[c] ?? -1) >= 0) continue;
    const role = (ecs.citizenRole[c] ?? 0) as RoleId;
    if (role === RoleId.Alcalde || role === RoleId.Comerciante) continue;
    if (party.length === 0 && role !== RoleId.Guardia) continue;
    party.push(c);
  }
  // Fill any remaining slots with available adults
  for (let c = 0; c < ecs.citizenCount && party.length < 4; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    if ((ecs.citizenSexAge[c] ?? 0) === SexAge.Child) continue;
    if ((ecs.citizenExpeditionId[c] ?? -1) >= 0 || party.includes(c)) continue;
    if ((ecs.citizenRole[c] ?? 0) === RoleId.Alcalde) continue;
    party.push(c);
  }

  if (party.length < 2) return false;

  ecs.cartMineId[cartId] = mineId;
  ecs.cartDriverId[cartId] = party[0] ?? -1;
  ecs.cartState[cartId] = 1; // Outbound to mine
  ecs.cartTargetX[cartId] = mineX;
  ecs.cartTargetY[cartId] = mineY + 1.2;
  ecs.cartLoadTicks[cartId] = 0;

  party.forEach((cid, idx) => {
    ecs.citizenExpeditionId[cid] = cartId;
    ecs.citizenHasTorch[cid] = 1; // Group expedition marches with lit torches!
    ecs.citizenHeldItem[cid] = idx === 0 ? HeldItemKind.Torch : HeldItemKind.Pickaxe;
    ecs.citizenIntention[cid] = idx === 0 ? IntentionId.Patrullar : IntentionId.Trabajar;
    ecs.citizenIntentUntil[cid] = tick + 600;
  });

  ecs.addChronicle(
    tick,
    day,
    `Expedición minera de ${party.length} vecinos parte con antorchas y carruaje de caballos.`,
    'positive',
  );
  audioEvents.push({ kind: 'bell', intensity: 0.65 });
  return true;
}

export function stepExpeditionsAndCarriages(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): void {
  const homeX = -3.8;
  const homeY = 4.6;

  // Autonomously launch a group expedition periodically if carriage is parked and iron/stone is desired
  if (tick > 220 && tick % 900 === 240) {
    launchGroupMineExpedition(ecs, tick, day, audioEvents);
  }

  for (let i = 0; i < ecs.carriageCount; i++) {
    if ((ecs.cartActive[i] ?? 0) === 0) continue;
    const state = ecs.cartState[i] ?? 0;
    const cx = ecs.cartX[i] ?? homeX;
    const cy = ecs.cartY[i] ?? homeY;

    if (state === 0) continue; // Parked

    const tx = ecs.cartTargetX[i] ?? cx;
    const ty = ecs.cartTargetY[i] ?? cy;
    let navX = tx;
    let navY = ty;

    // Universal Gate-aware steering: works with ANY custom square/circle/octagon/freehand wall perimeter!
    if (state === 1 || state === 3) {
      const toTargetDist = Math.hypot(tx - cx, ty - cy);
      if (toTargetDist > 1.2) {
        const probeX = cx + ((tx - cx) / toTargetDist) * 1.15;
        const probeY = cy + ((ty - cy) / toTargetDist) * 1.15;
        let hitWall = false;
        for (let b = 0; b < ecs.buildingCount; b++) {
          if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Palisade) {
            if (Math.hypot((ecs.bldX[b] ?? 0) - probeX, (ecs.bldY[b] ?? 0) - probeY) < 0.92) {
              hitWall = true;
              break;
            }
          }
        }
        if (hitWall) {
          let bestGateX = tx;
          let bestGateY = ty;
          let bestScore = Number.POSITIVE_INFINITY;
          for (let b = 0; b < ecs.buildingCount; b++) {
            if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Gate) {
              const gx = ecs.bldX[b] ?? 0;
              const gy = ecs.bldY[b] ?? 0;
              const score = Math.hypot(gx - cx, gy - cy) + Math.hypot(gx - tx, gy - ty) * 0.65;
              if (score < bestScore) {
                bestScore = score;
                bestGateX = gx;
                bestGateY = gy;
              }
            }
          }
          if (bestScore < Number.POSITIVE_INFINITY) {
            navX = bestGateX;
            navY = bestGateY;
          } else {
            // No gate in wall yet: steer smoothly tangentially around the wall end!
            const wallAng = Math.atan2(ty - cy, tx - cx) + Math.PI * 0.52;
            navX = cx + Math.cos(wallAng) * 4.5;
            navY = cy + Math.sin(wallAng) * 4.5;
          }
        }
      }
    }

    const dx = navX - cx;
    const dy = navY - cy;
    const distToNav = Math.hypot(dx, dy);
    const dist = Math.hypot(tx - cx, ty - cy);

    if (state === 1 || state === 3) {
      if (dist > 0.35 && distToNav > 0.05) {
        const tile = chunks.sampleTile(cx, cy, tick);
        const inWater = tile.tile === TileKind.ShallowWater || tile.tile === TileKind.DeepWater;
        const speed = inWater ? 1.25 : 1.9;
        const step = Math.min(distToNav, speed * SIM_DT);
        const nx = cx + (dx / distToNav) * step;
        const ny = cy + (dy / distToNav) * step;
        ecs.cartX[i] = nx;
        ecs.cartY[i] = ny;
        ecs.cartFacing[i] = dx >= 0 ? 1 : -1;
        ecs.cartWheelPhase[i] = ((ecs.cartWheelPhase[i] ?? 0) + step * 5.2) % (Math.PI * 2);
        ecs.cartHorsePhase[i] = ((ecs.cartHorsePhase[i] ?? 0) + step * 6.4) % (Math.PI * 2);

        // Stream chunks around active frontier expedition!
        if (tick % 30 === 0) {
          chunks.ensureRegion(nx, ny, 1, tick);
        }

        // Physical horse hoof & carriage wheel water splashes when fording the river!
        if (inWater && tick % 5 === 0) {
          ecs.spawnWaterRipple(nx + (ecs.cartFacing[i] ?? 1) * 0.7, ny, tick, 1.35);
          ecs.spawnWaterRipple(nx - (ecs.cartFacing[i] ?? 1) * 0.5, ny + 0.2, tick, 1.15);
          if (tick % 15 === 0) audioEvents.push({ kind: 'splash', intensity: 0.55 });
        }

        // Keep expedition group marching tightly around the carriage with lit torches
        let slot = 0;
        for (let c = 0; c < ecs.citizenCount; c++) {
          if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenExpeditionId[c] ?? -1) === i) {
            const ox = (slot % 2 === 0 ? -1.4 : 1.4) + (slot < 2 ? 0.5 : -0.5);
            const oy = slot < 2 ? -1.1 : 1.2;
            ecs.citizenTargetX[c] = nx + ox;
            ecs.citizenTargetY[c] = ny + oy;
            ecs.citizenHasTorch[c] = 1;
            slot++;
          }
        }
      } else if (state === 1) {
        // Arrived at Mine -> begin loading ore & stone!
        ecs.cartState[i] = 2;
        ecs.cartLoadTicks[i] = 0;
      } else {
        // Returned to village -> unload mined Hierro + Piedra + Madera + Gasolina into closed-loop ledger!
        const cargoQty = ecs.cartCargoQty[i] ?? 0;
        if (cargoQty > 0) {
          const ironQty = Math.max(4, Math.floor(cargoQty * 0.55));
          const stoneQty = Math.max(4, cargoQty - ironQty);
          const woodQty = 4;
          const fuelQty = 3;
          ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Hierro, ironQty, tick, 'Mena de mina');
          ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, stoneQty, tick, 'Rocas en carreta');
          ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, woodQty, tick, 'Troncos en carreta');
          ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Gasolina, fuelQty, tick, 'Refinado de gasolina');
          ecs.addChronicle(
            tick,
            day,
            `La carreta descargó ${ironQty} hierro, ${stoneQty} rocas, ${woodQty} madera y ${fuelQty} gasolina.`,
            'positive',
          );
          audioEvents.push({ kind: 'bell', intensity: 0.6 });
        }

        // Release expedition group and record episodic memories
        for (let c = 0; c < ecs.citizenCount; c++) {
          if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenExpeditionId[c] ?? -1) === i) {
            ecs.citizenExpeditionId[c] = -1;
            if ((ecs.citizenChosen[c] ?? 0) === 0) ecs.citizenHasTorch[c] = 0;
            ecs.memories.addCitizenMemory(c, tick, MemoryKind.MineExpedition, -1, 7, cargoQty);
          }
        }
        ecs.cartCargoType[i] = 0;
        ecs.cartCargoQty[i] = 0;
        ecs.cartDriverId[i] = -1;
        ecs.cartState[i] = 0;
      }
    } else if (state === 2) {
      // Loading ore at the mine entrance (miners swing pickaxes with dust & torchlight!)
      const loadTicks = (ecs.cartLoadTicks[i] ?? 0) + 1;
      ecs.cartLoadTicks[i] = loadTicks;

      if (loadTicks % 16 === 0) {
        ecs.cartCargoType[i] = ResourceId.Hierro;
        ecs.cartCargoQty[i] = Math.min(18, (ecs.cartCargoQty[i] ?? 0) + 2);
        audioEvents.push({ kind: 'hammer', intensity: 0.45 });
        for (let c = 0; c < ecs.citizenCount; c++) {
          if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenExpeditionId[c] ?? -1) === i) {
            ecs.citizenActionSwing[c] = 1.0;
            ecs.citizenHeldItem[c] = HeldItemKind.Pickaxe;
          }
        }
      }

      if (loadTicks >= 150) {
        ecs.cartState[i] = 3; // Return laden with ore!
        ecs.cartTargetX[i] = homeX;
        ecs.cartTargetY[i] = homeY;
      }
    }
  }
}
