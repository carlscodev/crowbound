import {
  BuildingKind,
  HOUSE_COST_COIN,
  HOUSE_COST_STONE,
  HOUSE_COST_WOOD,
  MemoryKind,
  PALISADE_COST_STONE,
  PALISADE_COST_WOOD,
  ResourceId,
  RoleId,
  SexAge,
  WARD_EXPANSION_STONE,
  WARD_EXPANSION_WOOD,
} from '../core/constants.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import type { EcsWorld } from './ecs.ts';

export interface PlotCandidate {
  x: number;
  y: number;
  insidePerimeter: boolean;
}

export function isPlotClear(
  ecs: EcsWorld,
  chunks: ChunkManager,
  wx: number,
  wy: number,
  minSpacing: number,
  tick: number,
): boolean {
  if (!chunks.isBuildable(wx, wy, tick)) return false;
  if (!chunks.isWalkable(wx + 1, wy, tick) || !chunks.isWalkable(wx - 1, wy, tick)) return false;
  if (!chunks.isWalkable(wx, wy + 1, tick) || !chunks.isWalkable(wx, wy - 1, tick)) return false;

  // Keep central plaza clear
  if (Math.hypot(wx, wy) < 2.6) return false;

  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0) continue;
    const bx = ecs.bldX[b] ?? 0;
    const by = ecs.bldY[b] ?? 0;
    if (Math.hypot(wx - bx, wy - by) < minSpacing) return false;
  }
  return true;
}

/**
 * Deterministically finds a valid dry plot inside the guarded palisade
 * OR outside in the untamed frontier.
 */
export function findValidHousePlot(
  ecs: EcsWorld,
  chunks: ChunkManager,
  preferInside: boolean,
  palisadeRadius: number,
  seedAngleOffset: number,
  tick: number,
): PlotCandidate | null {
  const tryRing = (minR: number, maxR: number, inside: boolean): PlotCandidate | null => {
    const rings = 4;
    const steps = 16;
    for (let rIdx = 0; rIdx < rings; rIdx++) {
      const r = minR + ((maxR - minR) * rIdx) / Math.max(1, rings - 1);
      for (let s = 0; s < steps; s++) {
        const ang = seedAngleOffset + (s / steps) * Math.PI * 2;
        const wx = Math.round(Math.cos(ang) * r) + 0.5;
        const wy = Math.round(Math.sin(ang) * r) + 0.5;
        if (isPlotClear(ecs, chunks, wx, wy, 2.7, tick)) {
          return { x: wx, y: wy, insidePerimeter: inside };
        }
      }
    }
    return null;
  };

  if (preferInside) {
    const inside = tryRing(3.6, Math.max(4.5, palisadeRadius - 1.7), true);
    if (inside) return inside;
    return tryRing(palisadeRadius + 2.2, palisadeRadius + 7.5, false);
  }

  const frontier = tryRing(palisadeRadius + 2.0, palisadeRadius + 8.5, false);
  if (frontier) return frontier;
  return tryRing(3.6, Math.max(4.5, palisadeRadius - 1.7), true);
}

/**
 * Self-built housing: verifies BOTH plot availability AND resources/coin BEFORE consuming anything.
 */
export function tryStartCitizenHouse(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  citizenIdx: number,
  palisadeRadius: number,
  taxRate: number,
  tick: number,
  day: number,
): number {
  if ((ecs.citizenActive[citizenIdx] ?? 0) === 0) return -1;
  if ((ecs.citizenSexAge[citizenIdx] ?? 0) === SexAge.Child) return -1;
  if ((ecs.citizenHomeId[citizenIdx] ?? -1) >= 0) return -1;

  // Limit simultaneous active house construction sites so builders finish cleanly
  let activeSites = 0;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if (
      (ecs.bldActive[b] ?? 0) === 1 &&
      (ecs.bldKind[b] ?? 0) === BuildingKind.House &&
      (ecs.bldStage[b] ?? 0) < 3
    ) {
      activeSites++;
    }
  }
  if (activeSites >= 2) return -1;

  // Step 1: Decide inside palisade vs untamed frontier based on role, traits, taxes, and family
  const role = (ecs.citizenRole[citizenIdx] ?? 0) as RoleId;
  const brave = ecs.traitBrave[citizenIdx] ?? 50;
  const frugal = ecs.traitFrugal[citizenIdx] ?? 50;
  const hasSpouse = (ecs.citizenSpouseId[citizenIdx] ?? -1) >= 0;

  let insideScore = 50;
  if (hasSpouse) insideScore += 22;
  if (role === RoleId.Comerciante || role === RoleId.Alcalde || role === RoleId.Guardia) insideScore += 25;
  if (role === RoleId.Cazador || role === RoleId.Recolector) insideScore -= 28;
  insideScore -= Math.floor((frugal - 50) * 0.45);
  insideScore -= Math.floor((brave - 50) * 0.35);
  insideScore -= Math.max(0, (taxRate - 10) * 2.5);

  const preferInside = insideScore >= 50;

  // Step 2: Verify resource availability BEFORE touching ledger or spawning building
  const availWoodTreasury = ledger.getBalance('TOWN_TREASURY', ResourceId.Madera);
  const availWoodMarket = ledger.getBalance('MARKET_STALL', ResourceId.Madera);
  const availStoneTreasury = ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra);
  const availStoneMarket = ledger.getBalance('MARKET_STALL', ResourceId.Piedra);

  if (availWoodTreasury + availWoodMarket < HOUSE_COST_WOOD) return -1;
  if (availStoneTreasury + availStoneMarket < HOUSE_COST_STONE) return -1;

  // Citizen pays building fee if they have coin (zero magic coin spawning)
  const citizenCoin = ecs.citizenCoin[citizenIdx] ?? 0;
  const walletCoins = ledger.getBalance('CITIZEN_WALLET', ResourceId.Monedas);
  const canPayFee = citizenCoin >= HOUSE_COST_COIN && walletCoins >= HOUSE_COST_COIN;
  if (!canPayFee && citizenCoin < 4) return -1;

  // Step 3: Verify valid plot BEFORE consuming any resources
  const angleOffset = ((citizenIdx * 1.6180339) % 1) * Math.PI * 2;
  const plot = findValidHousePlot(ecs, chunks, preferInside, palisadeRadius, angleOffset, tick);
  if (!plot) return -1;

  // Step 4: Consume exact materials atomically through double-entry ledger
  const woodFromTreasury = Math.min(availWoodTreasury, HOUSE_COST_WOOD);
  const woodFromMarket = HOUSE_COST_WOOD - woodFromTreasury;
  const stoneFromTreasury = Math.min(availStoneTreasury, HOUSE_COST_STONE);
  const stoneFromMarket = HOUSE_COST_STONE - stoneFromTreasury;

  if (woodFromTreasury > 0) {
    ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Madera, woodFromTreasury, tick, 'Obra de vivienda');
  }
  if (woodFromMarket > 0) {
    ledger.transfer('MARKET_STALL', 'WORLD_SINK', ResourceId.Madera, woodFromMarket, tick, 'Madera de obra');
  }
  if (stoneFromTreasury > 0) {
    ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Piedra, stoneFromTreasury, tick, 'Cimientos de vivienda');
  }
  if (stoneFromMarket > 0) {
    ledger.transfer('MARKET_STALL', 'WORLD_SINK', ResourceId.Piedra, stoneFromMarket, tick, 'Piedra de obra');
  }

  if (canPayFee) {
    const feeTarget = plot.insidePerimeter ? 'TOWN_TREASURY' : 'MARKET_STALL';
    if (ledger.transfer('CITIZEN_WALLET', feeTarget, ResourceId.Monedas, HOUSE_COST_COIN, tick, 'Permiso y materiales')) {
      ecs.citizenCoin[citizenIdx] = citizenCoin - HOUSE_COST_COIN;
    }
  }

  const buildingId = ecs.spawnBuilding({
    kind: BuildingKind.House,
    x: plot.x,
    y: plot.y,
    stage: 0,
    ownerId: citizenIdx,
    insidePerimeter: plot.insidePerimeter,
    variant: citizenIdx % 3,
  });

  if (buildingId >= 0) {
    ecs.citizenHomeId[citizenIdx] = buildingId;
    ecs.bldOccupants[buildingId] = 1;
    const spouse = ecs.citizenSpouseId[citizenIdx] ?? -1;
    if (spouse >= 0 && (ecs.citizenHomeId[spouse] ?? -1) < 0) {
      ecs.citizenHomeId[spouse] = buildingId;
      ecs.bldOccupants[buildingId] = 2;
    }
    const cName = ecs.citizenNames[citizenIdx] ?? 'Un vecino';
    const zoneText = plot.insidePerimeter ? 'dentro de la empalizada' : 'en la frontera libre';
    ecs.addChronicle(tick, day, `${cName} traza cimientos para una casa ${zoneText}.`, 'neutral');
  }

  return buildingId;
}

export function advanceBuildingConstruction(
  ecs: EcsWorld,
  buildingId: number,
  workAmount: number,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): boolean {
  if (buildingId < 0 || buildingId >= ecs.buildingCount) return false;
  if ((ecs.bldActive[buildingId] ?? 0) === 0) return false;
  const curStage = ecs.bldStage[buildingId] ?? 0;
  if (curStage >= 3) return false;

  const prevProgress = ecs.bldProgress[buildingId] ?? 0;
  const nextProgress = Math.min(100, prevProgress + workAmount);
  ecs.bldProgress[buildingId] = nextProgress;

  const nextStage = nextProgress >= 100 ? 3 : nextProgress >= 66 ? 2 : nextProgress >= 33 ? 1 : 0;
  if (nextStage !== curStage) {
    ecs.bldStage[buildingId] = nextStage;
    audioEvents.push({ kind: 'hammer', intensity: 0.7 });
  }

  if (nextStage === 3 && curStage < 3) {
    const kind = (ecs.bldKind[buildingId] ?? 0) as BuildingKind;
    if (kind === BuildingKind.House) {
      const owner = ecs.bldOwnerId[buildingId] ?? -1;
      const inside = (ecs.bldInside[buildingId] ?? 0) === 1;
      const ownerName = owner >= 0 ? ecs.citizenNames[owner] ?? 'Un vecino' : 'La villa';
      ecs.addChronicle(
        tick,
        day,
        `${ownerName} culminó su hogar ${inside ? 'en el recinto amurallado' : 'en la frontera'}.`,
        'positive',
      );
      if (owner >= 0) {
        ecs.memories.addCitizenMemory(owner, tick, MemoryKind.HouseBuilt, buildingId, 7, inside ? 1 : 0);
        ecs.needShelter[owner] = 100;
      }
      // Assign up to 1 homeless child or neighbor to share completed house if space remains
      if ((ecs.bldOccupants[buildingId] ?? 0) < 2) {
        for (let c = 0; c < ecs.citizenCount; c++) {
          if ((ecs.citizenActive[c] ?? 0) === 0) continue;
          if ((ecs.citizenHomeId[c] ?? -1) < 0) {
            ecs.citizenHomeId[c] = buildingId;
            ecs.bldOccupants[buildingId] = (ecs.bldOccupants[buildingId] ?? 0) + 1;
            break;
          }
        }
      }
    }
    return true;
  }
  return false;
}

export function countFrontierHomesteads(ecs: EcsWorld): number {
  let count = 0;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if (
      (ecs.bldActive[b] ?? 0) === 1 &&
      (ecs.bldKind[b] ?? 0) === BuildingKind.House &&
      (ecs.bldStage[b] ?? 0) >= 3 &&
      (ecs.bldInside[b] ?? 0) === 0
    ) {
      count++;
    }
  }
  return count;
}

export function buildPalisadeRing(
  ecs: EcsWorld,
  chunks: ChunkManager,
  radius: number,
  initialComplete: boolean,
  tick: number,
): void {
  // Trace a continuous 4-connected integer-grid castle perimeter (ZERO gaps between wall segments!)
  const r = Math.max(7, Math.round(radius));
  const coords: Array<{ x: number; y: number; isGate: boolean }> = [];

  for (let x = -r; x <= r; x++) {
    coords.push({ x, y: -r, isGate: x === 0 });
    coords.push({ x, y: r, isGate: x === 0 });
  }
  for (let y = -r + 1; y <= r - 1; y++) {
    coords.push({ x: -r, y, isGate: y === 0 });
    coords.push({ x: r, y, isGate: y === 0 });
  }

  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i]!;
    if (!chunks.isWalkable(pt.x, pt.y, tick)) continue;

    let overlap = false;
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 0) continue;
      if (Math.hypot(pt.x - (ecs.bldX[b] ?? 0), pt.y - (ecs.bldY[b] ?? 0)) < 0.72) {
        overlap = true;
        break;
      }
    }
    if (overlap) continue;

    ecs.spawnBuilding({
      kind: pt.isGate ? BuildingKind.Gate : BuildingKind.Palisade,
      x: pt.x,
      y: pt.y,
      stage: initialComplete ? 3 : 1,
      level: 1,
      ownerId: -1,
      insidePerimeter: true,
      variant: i % 2,
    });
  }
}

/**
 * Organic Kingdom Expansion: incorporates clustered frontier homesteads into a new guarded ward.
 */
export function tryExpandKingdomWard(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  currentRadius: number,
  wardLevel: number,
  tick: number,
  day: number,
  forceAllowWithFewerHouses = false,
): { expanded: boolean; nextRadius: number; nextWardLevel: number } {
  const frontierCount = countFrontierHomesteads(ecs);
  if (!forceAllowWithFewerHouses && frontierCount < 2) {
    return { expanded: false, nextRadius: currentRadius, nextWardLevel: wardLevel };
  }

  const woodAvail = ledger.getBalance('TOWN_TREASURY', ResourceId.Madera);
  const stoneAvail = ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra);
  if (woodAvail < WARD_EXPANSION_WOOD || stoneAvail < WARD_EXPANSION_STONE) {
    return { expanded: false, nextRadius: currentRadius, nextWardLevel: wardLevel };
  }

  ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Madera, WARD_EXPANSION_WOOD, tick, 'Ampliación de empalizada');
  ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Piedra, WARD_EXPANSION_STONE, tick, 'Cimientos del nuevo barrio');

  const nextRadius = currentRadius + 4.5;
  const nextWardLevel = wardLevel + 1;

  // Retire inner palisade segments (keeping gates as historic ward arches)
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Palisade) {
      ecs.bldActive[b] = 0;
    }
  }

  // Incorporate all buildings inside the expanded perimeter
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0) continue;
    const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
    if (kind === BuildingKind.TribeTent || kind === BuildingKind.TribeFire) continue;
    const dist = Math.hypot(ecs.bldX[b] ?? 0, ecs.bldY[b] ?? 0);
    if (dist <= nextRadius - 0.5) {
      ecs.bldInside[b] = 1;
    }
  }

  buildPalisadeRing(ecs, chunks, nextRadius, false, tick);

  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 1) {
      ecs.memories.addCitizenMemory(c, tick, MemoryKind.WardExpanded, -1, 6, nextWardLevel);
    }
  }
  ecs.addChronicle(
    tick,
    day,
    `El concejo amplía la empalizada e incorpora el Barrio ${nextWardLevel}.`,
    'positive',
  );

  return { expanded: true, nextRadius, nextWardLevel };
}

export function tryRepairOrAddPalisadeSegment(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  radius: number,
  tick: number,
): boolean {
  if (
    ledger.getBalance('TOWN_TREASURY', ResourceId.Madera) < PALISADE_COST_WOOD ||
    ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra) < PALISADE_COST_STONE
  ) {
    return false;
  }

  // Look for a walkable gap on the exact 4-connected integer perimeter rectangle (ZERO floating isolated posts!)
  const r = Math.max(7, Math.round(radius));
  const coords: Array<{ x: number; y: number }> = [];
  for (let x = -r; x <= r; x++) {
    if (x !== 0) {
      coords.push({ x, y: -r });
      coords.push({ x, y: r });
    }
  }
  for (let y = -r + 1; y <= r - 1; y++) {
    if (y !== 0) {
      coords.push({ x: -r, y });
      coords.push({ x: r, y });
    }
  }

  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i]!;
    if (!chunks.isWalkable(pt.x, pt.y, tick)) continue;

    let occupied = false;
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 0) continue;
      if (Math.hypot(pt.x - (ecs.bldX[b] ?? 0), pt.y - (ecs.bldY[b] ?? 0)) < 0.72) {
        occupied = true;
        break;
      }
    }
    if (!occupied) {
      ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Madera, PALISADE_COST_WOOD, tick, 'Tramo de empalizada');
      ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Piedra, PALISADE_COST_STONE, tick, 'Base de empalizada');
      ecs.spawnBuilding({
        kind: BuildingKind.Palisade,
        x: pt.x,
        y: pt.y,
        stage: 0,
        level: 1,
        ownerId: -1,
        insidePerimeter: true,
        variant: i % 2,
      });
      return true;
    }
  }
  return false;
}
