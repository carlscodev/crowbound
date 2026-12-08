import {
  BUILDING_LABELS,
  BuildingKind,
  FLOOR_TILE_LABELS,
  FloorTileKind,
  FxBurstKind,
  HOUSE_TIERS,
  PropKind,
  ResourceId,
  type SculptMode,
  TOWNHALL_TIERS,
  WALL_TIERS,
  WATCHTOWER_TIERS,
} from '../core/constants.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import { fbm2D, riverSignedDistance } from '../world/noise.ts';
import { getBuildingCollisionRadius } from './collisions.ts';
import type { EcsWorld } from './ecs.ts';

function computeBaseTerrainHeight(seed: number, wx: number, wz: number): number {
  const distOrigin = Math.hypot(wx, wz);
  const rDist = riverSignedDistance(seed, wx, wz);
  const effectiveRiver = distOrigin < 8.4 ? Math.max(rDist, 1.4) : rDist;
  if (effectiveRiver < 0) {
    const depthNorm = Math.min(1, -effectiveRiver / 2.25);
    return -0.08 - depthNorm * depthNorm * 0.82;
  }
  const bankBlend = Math.min(1, effectiveRiver / 1.35);
  const elevNoise = fbm2D(seed ^ 0x1b873593, wx * 0.042, wz * 0.042, 4);
  const villageFlatten = Math.min(1, Math.max(0, (distOrigin - 7.5) / 6.0));
  let landY = 0.08;
  if (elevNoise > 0.63) landY += ((elevNoise - 0.63) / 0.37) * 1.15 * villageFlatten;
  if (elevNoise > 0.82) landY += ((elevNoise - 0.82) / 0.18) * 0.95 * villageFlatten;
  return -0.06 + (landY + 0.06) * (0.25 + 0.75 * bankBlend);
}

interface BuildCost {
  wood: number;
  stone: number;
  iron: number;
  coin: number;
}

export function getPlacementCost(kind: BuildingKind, level = 1): BuildCost {
  if (kind === BuildingKind.Palisade || kind === BuildingKind.Gate) {
    const tier = WALL_TIERS[Math.max(0, Math.min(WALL_TIERS.length - 1, level - 1))]!;
    const gateExtra = kind === BuildingKind.Gate ? 2 : 0;
    return { wood: tier.wood + gateExtra, stone: tier.stone, iron: tier.iron, coin: tier.coin };
  }
  if (kind === BuildingKind.House) {
    const t = HOUSE_TIERS[0]!;
    return { wood: t.wood, stone: t.stone, iron: t.iron, coin: t.coin };
  }
  if (kind === BuildingKind.TorchPost) {
    return { wood: 2, stone: 1, iron: 0, coin: 0 };
  }
  if (kind === BuildingKind.Granary) {
    return { wood: 8, stone: 4, iron: 0, coin: 6 };
  }
  if (kind === BuildingKind.LumberYard) {
    return { wood: 7, stone: 2, iron: 0, coin: 5 };
  }
  if (kind === BuildingKind.WheatFarm) {
    return { wood: 5, stone: 0, iron: 0, coin: 4 };
  }
  if (kind === BuildingKind.Windmill) {
    return { wood: 10, stone: 6, iron: 1, coin: 12 };
  }
  if (kind === BuildingKind.Well) {
    return { wood: 2, stone: 6, iron: 0, coin: 4 };
  }
  if (kind === BuildingKind.Watchtower) {
    const t = WATCHTOWER_TIERS[Math.max(0, Math.min(WATCHTOWER_TIERS.length - 1, level - 1))]!;
    return { wood: t.wood, stone: t.stone, iron: t.iron, coin: t.coin };
  }
  if (kind === BuildingKind.Tavern) {
    return { wood: 12, stone: 8, iron: 1, coin: 16 };
  }
  if (kind === BuildingKind.Bridge) {
    return { wood: 6, stone: 4, iron: 0, coin: 4 };
  }
  if (kind === BuildingKind.MarketStall) {
    return { wood: 6, stone: 1, iron: 0, coin: 6 };
  }
  if (kind === BuildingKind.Smithy) {
    return { wood: 6, stone: 6, iron: 2, coin: 12 };
  }
  if (kind === BuildingKind.Shrine) {
    return { wood: 4, stone: 10, iron: 0, coin: 14 };
  }
  if (kind === BuildingKind.PowerPlant) {
    return { wood: 8, stone: 12, iron: 6, coin: 22 };
  }
  if (kind === BuildingKind.ElectricLamp) {
    return { wood: 1, stone: 1, iron: 1, coin: 2 };
  }
  if (kind === BuildingKind.Headquarters) {
    return { wood: 14, stone: 16, iron: 5, coin: 26 };
  }
  if (kind === BuildingKind.TradeHall) {
    return { wood: 12, stone: 10, iron: 2, coin: 20 };
  }
  if (kind === BuildingKind.Bench) {
    return { wood: 2, stone: 0, iron: 0, coin: 1 };
  }
  if (kind === BuildingKind.Hospital) {
    return { wood: 10, stone: 10, iron: 2, coin: 18 };
  }
  if (kind === BuildingKind.Prison) {
    return { wood: 6, stone: 12, iron: 4, coin: 16 };
  }
  if (kind === BuildingKind.MiniFence) {
    return { wood: 1, stone: 0, iron: 0, coin: 0 };
  }
  if (kind === BuildingKind.MiniGate) {
    return { wood: 2, stone: 0, iron: 0, coin: 0 };
  }
  return { wood: 5, stone: 2, iron: 0, coin: 4 };
}

function formatMissingResources(ledger: ResourceLedger, cost: BuildCost): string {
  const avail = (r: ResourceId): number =>
    ledger.getBalance('TOWN_TREASURY', r) + ledger.getBalance('MARKET_STALL', r);
  const missing: string[] = [];
  if (avail(ResourceId.Madera) < cost.wood) missing.push(`${cost.wood - avail(ResourceId.Madera)} Madera`);
  if (avail(ResourceId.Piedra) < cost.stone) missing.push(`${cost.stone - avail(ResourceId.Piedra)} Piedra`);
  if (avail(ResourceId.Hierro) < cost.iron) missing.push(`${cost.iron - avail(ResourceId.Hierro)} Hierro`);
  if (avail(ResourceId.Monedas) < cost.coin) missing.push(`${cost.coin - avail(ResourceId.Monedas)} CV`);
  return missing.length > 0 ? `Faltan ${missing.join(', ')}` : 'Recursos insuficientes en el arca';
}

function canAffordCost(ledger: ResourceLedger, cost: BuildCost): boolean {
  const avail = (r: ResourceId): number =>
    ledger.getBalance('TOWN_TREASURY', r) + ledger.getBalance('MARKET_STALL', r);
  return (
    avail(ResourceId.Madera) >= cost.wood &&
    avail(ResourceId.Piedra) >= cost.stone &&
    avail(ResourceId.Hierro) >= cost.iron &&
    avail(ResourceId.Monedas) >= cost.coin
  );
}

function spendClosedLoopCost(ledger: ResourceLedger, cost: BuildCost, tick: number, reason: string): boolean {
  if (!canAffordCost(ledger, cost)) return false;

  const consume = (r: ResourceId, amount: number): void => {
    if (amount <= 0) return;
    const fromTreasury = Math.min(amount, ledger.getBalance('TOWN_TREASURY', r));
    if (fromTreasury > 0) {
      ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', r, fromTreasury, tick, reason);
    }
    const rem = amount - fromTreasury;
    if (rem > 0) {
      ledger.transfer('MARKET_STALL', 'WORLD_SINK', r, rem, tick, reason);
    }
  };

  consume(ResourceId.Madera, cost.wood);
  consume(ResourceId.Piedra, cost.stone);
  consume(ResourceId.Hierro, cost.iron);
  consume(ResourceId.Monedas, cost.coin);
  return true;
}

function snapBuildCoords(kind: BuildingKind, wx: number, wy: number): { x: number; y: number } {
  if (
    kind === BuildingKind.Palisade ||
    kind === BuildingKind.Gate ||
    kind === BuildingKind.MiniFence ||
    kind === BuildingKind.MiniGate
  ) {
    // Exact 1.0 integer tile grid so walls & mini corral fences lock together cleanly!
    return { x: Math.round(wx), y: Math.round(wy) };
  }
  return { x: Math.round(wx * 2) * 0.5, y: Math.round(wy * 2) * 0.5 };
}

function clearOverlappingProps(chunks: ChunkManager, wx: number, wy: number, radius: number, tick: number): void {
  const rCeil = Math.ceil(radius);
  const cx = Math.floor(wx);
  const cy = Math.floor(wy);
  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      if (dx * dx + dy * dy > radius * radius + 0.5) continue;
      const sample = chunks.sampleTile(cx + dx + 0.5, cy + dy + 0.5, tick);
      if (sample.prop !== PropKind.None) {
        chunks.clearPropAt(cx + dx, cy + dy, tick);
      }
    }
  }
}

function hasOverlapBuilding(
  ecs: EcsWorld,
  kind: BuildingKind,
  x: number,
  y: number,
  ignoreId = -1,
): number {
  const myRad = getBuildingCollisionRadius(kind, 1, false);
  for (let b = 0; b < ecs.buildingCount; b++) {
    if (b === ignoreId || (ecs.bldActive[b] ?? 0) === 0) continue;
    const okind = (ecs.bldKind[b] ?? 0) as BuildingKind;
    const ox = ecs.bldX[b] ?? 0;
    const oy = ecs.bldY[b] ?? 0;
    const dist = Math.hypot(x - ox, y - oy);
    if (
      (kind === BuildingKind.Palisade || kind === BuildingKind.Gate) &&
      (okind === BuildingKind.Palisade || okind === BuildingKind.Gate)
    ) {
      if (dist < 0.65) return b;
      continue;
    }
    const oRad = getBuildingCollisionRadius(okind, ecs.bldLevel[b] ?? 1, false);
    if (dist < (myRad + oRad) * 0.72) {
      return b;
    }
  }
  return -1;
}

export function placePlayerBuilding(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  kind: BuildingKind,
  worldX: number,
  worldY: number,
  level: number,
  settlementX: number,
  settlementY: number,
  palisadeRadius: number,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): { ok: boolean; buildingId: number; reason?: string } {
  const { x, y } = snapBuildCoords(kind, worldX, worldY);
  if (kind !== BuildingKind.Bridge && chunks.isWater(x, y, tick)) {
    return { ok: false, buildingId: -1, reason: 'No se puede construir sobre el río (usa Puente).' };
  }

  const overlapId = hasOverlapBuilding(ecs, kind, x, y, -1);
  if (overlapId >= 0) {
    const okind = (ecs.bldKind[overlapId] ?? 0) as BuildingKind;
    // Tapping an existing MiniFence with MiniGate opens a small barnyard corral door!
    if (kind === BuildingKind.MiniGate && okind === BuildingKind.MiniFence) {
      ecs.bldKind[overlapId] = BuildingKind.MiniGate;
      ecs.spawnFxBurst(FxBurstKind.Abundance, x, y, tick, 18);
      audioEvents.push({ kind: 'hammer', intensity: 0.7 });
      return { ok: true, buildingId: overlapId };
    }
    // Tapping an existing Palisade with the Gate tool converts that wall segment into a fortified Gate!
    if (kind === BuildingKind.Gate && okind === BuildingKind.Palisade) {
      const gateSurcharge: BuildCost = { wood: 2, stone: 0, iron: 0, coin: 0 };
      if (!spendClosedLoopCost(ledger, gateSurcharge, tick, 'Conversión de muralla a Puerta Fortificada')) {
        return { ok: false, buildingId: -1, reason: 'Necesitas 2 Madera para abrir una puerta en la muralla.' };
      }
      ecs.bldKind[overlapId] = BuildingKind.Gate;
      ecs.bldLevel[overlapId] = Math.max(ecs.bldLevel[overlapId] ?? 1, level);
      ecs.spawnFxBurst(FxBurstKind.Abundance, x, y, tick, 24);
      audioEvents.push({ kind: 'hammer', intensity: 0.85 });
      ecs.addChronicle(tick, day, 'Se abre una Puerta Fortificada en la muralla.', 'positive');
      return { ok: true, buildingId: overlapId };
    }
    // Tapping an existing wall/gate with the Wall tool seamlessly upgrades it!
    if (
      (kind === BuildingKind.Palisade || kind === BuildingKind.Gate) &&
      (okind === BuildingKind.Palisade || okind === BuildingKind.Gate)
    ) {
      const up = upgradePlayerBuilding(ecs, ledger, overlapId, tick, day, audioEvents);
      return { ok: up.ok, buildingId: overlapId, reason: up.reason };
    }
    return { ok: false, buildingId: -1, reason: 'Espacio ocupado por otra estructura.' };
  }

  const cost = getPlacementCost(kind, level);
  if (!spendClosedLoopCost(ledger, cost, tick, `Construcción: ${BUILDING_LABELS[kind]}`)) {
    return { ok: false, buildingId: -1, reason: `${formatMissingResources(ledger, cost)} para ${BUILDING_LABELS[kind]}.` };
  }

  clearOverlappingProps(chunks, x, y, kind === BuildingKind.Palisade || kind === BuildingKind.Bench ? 0.6 : 1.2, tick);
  const inside = Math.hypot(x - settlementX, y - settlementY) <= palisadeRadius + 1.5;
  const variant = Math.abs(Math.round(x * 7 + y * 13 + tick)) % 3;
  // Houses build block-by-block from foundations (stage 0 -> 3) by live villagers! Farms start as freshly plowed earth (stage 0)!
  const initialStage = kind === BuildingKind.House || kind === BuildingKind.WheatFarm ? 0 : 3;
  const bId = ecs.spawnBuilding({
    kind,
    x,
    y,
    stage: initialStage,
    level: Math.max(1, level),
    ownerId: -1,
    insidePerimeter: inside,
    variant,
  });

  if (bId < 0) {
    return { ok: false, buildingId: -1, reason: 'Límite máximo de edificaciones alcanzado.' };
  }

  if (kind === BuildingKind.WheatFarm) {
    ecs.bldProgress[bId] = 14; // Freshly plowed soil ready for water buckets!
  }

  // Reserve new House plot immediately for homeless couple so they enthusiastically hammer it block-by-block!
  if (kind === BuildingKind.House) {
    const cap = HOUSE_TIERS[Math.max(0, Math.min(HOUSE_TIERS.length - 1, level - 1))]?.capacity ?? 2;
    let occ = 0;
    for (let c = 0; c < ecs.citizenCount && occ < cap; c++) {
      if ((ecs.citizenActive[c] ?? 0) === 0 || (ecs.citizenHomeId[c] ?? -1) >= 0) continue;
      ecs.citizenHomeId[c] = bId;
      if (occ === 0) ecs.bldOwnerId[bId] = c;
      occ++;
      const spouse = ecs.citizenSpouseId[c] ?? -1;
      if (spouse >= 0 && occ < cap && (ecs.citizenActive[spouse] ?? 0) === 1 && (ecs.citizenHomeId[spouse] ?? -1) < 0) {
        ecs.citizenHomeId[spouse] = bId;
        occ++;
      }
    }
    ecs.bldOccupants[bId] = occ;
  }

  ecs.spawnFxBurst(FxBurstKind.Abundance, x, y, tick, 24);
  audioEvents.push({ kind: 'hammer', intensity: 0.8 });
  const verb = kind === BuildingKind.House ? 'Comienza la obra bloque a bloque de' : 'Se construye';
  ecs.addChronicle(tick, day, `${verb} ${BUILDING_LABELS[kind]} en el valle.`, 'positive');
  return { ok: true, buildingId: bId };
}

/**
 * Sandbox Floor Painter: lets the player build Wood Decks, Stone Paving, Grass, Dirt, Mud, Sand or Lava Channels
 * ANYWHERE — even directly over rivers & lakes to create wooden decks, piers & causeways!
 */
export function paintPlayerFloor(
  ecs: EcsWorld,
  chunks: ChunkManager,
  floorKind: FloorTileKind,
  worldX: number,
  worldY: number,
  radius: number,
  tick: number,
  audioEvents: AudioCue[],
): { painted: number; label: string } {
  const cx = Math.floor(worldX);
  const cy = Math.floor(worldY);
  const r = Math.max(0, Math.min(3, Math.round(radius)));
  let painted = 0;

  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (r > 0 && dx * dx + dy * dy > r * r + 0.35) continue;
      const tx = cx + dx;
      const ty = cy + dy;
      ecs.setFloorEdit(tx, ty, floorKind);
      chunks.setFloorOverride(tx, ty, floorKind);
      if (floorKind !== FloorTileKind.None) {
        chunks.clearPropAt(tx, ty, tick);
      }
      painted++;
    }
  }

  if (painted > 0) {
    audioEvents.push({ kind: floorKind === FloorTileKind.LavaChannel ? 'fire' : 'hammer', intensity: 0.52 });
  }
  return { painted, label: FLOOR_TILE_LABELS[floorKind] };
}

export interface WallBatchResult {
  built: number;
  upgraded: number;
  skipped: number;
  insufficient: number;
}

export function placePlayerWallBatch(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  cells: readonly { x: number; y: number }[],
  level: number,
  settlementX: number,
  settlementY: number,
  palisadeRadius: number,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): WallBatchResult {
  const clampedLevel = Math.max(1, Math.min(WALL_TIERS.length, Math.round(level)));
  const wallCost = getPlacementCost(BuildingKind.Palisade, clampedLevel);
  const tierName = WALL_TIERS[clampedLevel - 1]?.name ?? 'Muralla';
  const seen = new Set<string>();
  const uniqueCells: { x: number; y: number }[] = [];

  for (const raw of cells) {
    if (uniqueCells.length >= 160) break;
    const x = Math.round(raw.x);
    const y = Math.round(raw.y);
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueCells.push({ x, y });
  }

  let built = 0;
  let upgraded = 0;
  let skipped = 0;
  let insufficient = 0;
  const fxCoords: { x: number; y: number }[] = [];

  for (const cell of uniqueCells) {
    const { x, y } = cell;
    if (chunks.isWater(x, y, tick)) {
      skipped++;
      continue;
    }

    const overlapId = hasOverlapBuilding(ecs, BuildingKind.Palisade, x, y, -1);
    if (overlapId >= 0) {
      const okind = (ecs.bldKind[overlapId] ?? 0) as BuildingKind;
      if (okind === BuildingKind.Palisade || okind === BuildingKind.Gate) {
        const curLvl = ecs.bldLevel[overlapId] ?? 1;
        if (curLvl < clampedLevel) {
          let didUpgrade = false;
          while ((ecs.bldLevel[overlapId] ?? 1) < clampedLevel) {
            const up = upgradePlayerBuilding(ecs, ledger, overlapId, tick, day, []);
            if (!up.ok) {
              insufficient++;
              break;
            }
            didUpgrade = true;
          }
          if (didUpgrade) {
            upgraded++;
            fxCoords.push({ x, y });
          }
        } else {
          skipped++;
        }
      } else {
        skipped++;
      }
      continue;
    }

    if (!canAffordCost(ledger, wallCost)) {
      insufficient++;
      continue;
    }

    const inside = Math.hypot(x - settlementX, y - settlementY) <= palisadeRadius + 1.5;
    const variant = Math.abs(Math.round(x * 7 + y * 13 + tick)) % 3;
    const bId = ecs.spawnBuilding({
      kind: BuildingKind.Palisade,
      x,
      y,
      stage: 3,
      level: clampedLevel,
      ownerId: -1,
      insidePerimeter: inside,
      variant,
    });
    if (bId < 0) {
      skipped++;
      break;
    }

    spendClosedLoopCost(ledger, wallCost, tick, `Muralla continua (${tierName})`);
    clearOverlappingProps(chunks, x, y, 0.6, tick);
    built++;
    fxCoords.push({ x, y });
  }

  const totalChanged = built + upgraded;
  if (totalChanged > 0) {
    const fxStride = Math.max(1, Math.floor(fxCoords.length / 6));
    for (let i = 0; i < fxCoords.length; i += fxStride) {
      const p = fxCoords[i]!;
      ecs.spawnFxBurst(FxBurstKind.Abundance, p.x, p.y, tick, 22);
    }
    audioEvents.push({ kind: 'hammer', intensity: 0.95 });
    const parts: string[] = [];
    if (built > 0) parts.push(`${built} ${built === 1 ? 'tramo' : 'tramos'}`);
    if (upgraded > 0) parts.push(`${upgraded} mejoras`);
    const suffix = insufficient > 0 ? ` (faltaron recursos para ${insufficient})` : '';
    ecs.addChronicle(tick, day, `Muralla de ${tierName}: ${parts.join(' y ')}${suffix}.`, 'positive');
  }

  return { built, upgraded, skipped, insufficient };
}

export function movePlayerBuilding(
  ecs: EcsWorld,
  chunks: ChunkManager,
  buildingId: number,
  worldX: number,
  worldY: number,
  settlementX: number,
  settlementY: number,
  palisadeRadius: number,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): { ok: boolean; reason?: string } {
  if (buildingId < 0 || buildingId >= ecs.buildingCount || (ecs.bldActive[buildingId] ?? 0) === 0) {
    return { ok: false, reason: 'Edificio no encontrado.' };
  }
  const kind = (ecs.bldKind[buildingId] ?? 0) as BuildingKind;
  if (kind === BuildingKind.TribeTent || kind === BuildingKind.TribeFire) {
    return { ok: false, reason: 'No puedes trasladar campamentos tribales.' };
  }
  const { x, y } = snapBuildCoords(kind, worldX, worldY);
  if (chunks.isWater(x, y, tick)) {
    return { ok: false, reason: 'No se puede mover sobre el agua.' };
  }
  if (hasOverlapBuilding(ecs, kind, x, y, buildingId) >= 0) {
    return { ok: false, reason: 'Ese lugar ya está ocupado.' };
  }

  clearOverlappingProps(chunks, x, y, 1.2, tick);
  ecs.bldX[buildingId] = x;
  ecs.bldY[buildingId] = y;
  ecs.bldInside[buildingId] = Math.hypot(x - settlementX, y - settlementY) <= palisadeRadius + 1.5 ? 1 : 0;
  ecs.spawnFxBurst(FxBurstKind.Abundance, x, y, tick, 20);
  audioEvents.push({ kind: 'hammer', intensity: 0.7 });
  ecs.addChronicle(tick, day, `${BUILDING_LABELS[kind]} trasladado a un nuevo emplazamiento.`, 'neutral');
  return { ok: true };
}

export function upgradePlayerBuilding(
  ecs: EcsWorld,
  ledger: ResourceLedger,
  buildingId: number,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): { ok: boolean; newLevel: number; reason?: string } {
  if (buildingId < 0 || buildingId >= ecs.buildingCount || (ecs.bldActive[buildingId] ?? 0) === 0) {
    return { ok: false, newLevel: 1, reason: 'Edificio no válido.' };
  }
  const kind = (ecs.bldKind[buildingId] ?? 0) as BuildingKind;
  const curLevel = Math.max(1, ecs.bldLevel[buildingId] ?? 1);

  if (kind === BuildingKind.House) {
    if (curLevel >= HOUSE_TIERS.length) {
      return { ok: false, newLevel: curLevel, reason: 'Esta mansión ya está al máximo nivel.' };
    }
    const nextTier = HOUSE_TIERS[curLevel]!;
    if (!spendClosedLoopCost(ledger, nextTier, tick, `Mejora: ${nextTier.name}`)) {
      return { ok: false, newLevel: curLevel, reason: 'Faltan materiales o monedas para mejorar.' };
    }
    ecs.bldStage[buildingId] = 3;
    ecs.bldProgress[buildingId] = 100;
    ecs.bldLevel[buildingId] = curLevel + 1;
    ecs.spawnFxBurst(FxBurstKind.DawnHeal, ecs.bldX[buildingId] ?? 0, ecs.bldY[buildingId] ?? 0, tick, 30);
    audioEvents.push({ kind: 'bell', intensity: 0.8 });
    ecs.addChronicle(tick, day, `Vivienda ampliada a ${nextTier.name} (Nivel ${curLevel + 1}).`, 'positive');
    return { ok: true, newLevel: curLevel + 1 };
  }

  if (kind === BuildingKind.Palisade || kind === BuildingKind.Gate) {
    if (curLevel >= WALL_TIERS.length) {
      return { ok: false, newLevel: curLevel, reason: 'Muralla ya forjada en Obsidiana Áurea.' };
    }
    const nextTier = WALL_TIERS[curLevel]!;
    if (!spendClosedLoopCost(ledger, nextTier, tick, `Fortificación: ${nextTier.name}`)) {
      return { ok: false, newLevel: curLevel, reason: 'Faltan materiales para fortificar la muralla.' };
    }
    ecs.bldLevel[buildingId] = curLevel + 1;
    ecs.spawnFxBurst(FxBurstKind.WarRally, ecs.bldX[buildingId] ?? 0, ecs.bldY[buildingId] ?? 0, tick, 26);
    audioEvents.push({ kind: 'hammer', intensity: 0.85 });
    ecs.addChronicle(tick, day, `Muralla reforzada a ${nextTier.name} (Nivel ${curLevel + 1}).`, 'positive');
    return { ok: true, newLevel: curLevel + 1 };
  }

  if (kind === BuildingKind.TownHall) {
    if (curLevel >= TOWNHALL_TIERS.length) {
      return { ok: false, newLevel: curLevel, reason: 'La Ciudadela Real ya está al máximo nivel.' };
    }
    const nextTier = TOWNHALL_TIERS[curLevel]!;
    if (!spendClosedLoopCost(ledger, nextTier, tick, `Mejora: ${nextTier.name}`)) {
      return { ok: false, newLevel: curLevel, reason: 'Faltan materiales o monedas para ampliar el concejo.' };
    }
    ecs.bldStage[buildingId] = 3;
    ecs.bldProgress[buildingId] = 100;
    ecs.bldLevel[buildingId] = curLevel + 1;
    ecs.spawnFxBurst(FxBurstKind.DawnHeal, ecs.bldX[buildingId] ?? 0, ecs.bldY[buildingId] ?? 0, tick, 34);
    audioEvents.push({ kind: 'bell', intensity: 0.9 });
    ecs.addChronicle(tick, day, `El corazón del pueblo asciende a ${nextTier.name} (Nivel ${curLevel + 1}).`, 'positive');
    return { ok: true, newLevel: curLevel + 1 };
  }

  if (kind === BuildingKind.Watchtower) {
    if (curLevel >= WATCHTOWER_TIERS.length) {
      return { ok: false, newLevel: curLevel, reason: 'La atalaya ya está al máximo nivel.' };
    }
    const nextTier = WATCHTOWER_TIERS[curLevel]!;
    if (!spendClosedLoopCost(ledger, nextTier, tick, `Mejora: ${nextTier.name}`)) {
      return { ok: false, newLevel: curLevel, reason: 'Faltan recursos para reforzar la torre.' };
    }
    ecs.bldLevel[buildingId] = curLevel + 1;
    ecs.spawnFxBurst(FxBurstKind.WarRally, ecs.bldX[buildingId] ?? 0, ecs.bldY[buildingId] ?? 0, tick, 28);
    audioEvents.push({ kind: 'hammer', intensity: 0.85 });
    ecs.addChronicle(tick, day, `Torre fortificada a ${nextTier.name} (Nivel ${curLevel + 1}).`, 'positive');
    return { ok: true, newLevel: curLevel + 1 };
  }

  return { ok: false, newLevel: curLevel, reason: 'Esta estructura no admite más mejoras.' };
}

export function demolishPlayerAt(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  worldX: number,
  worldY: number,
  explicitBuildingId: number | undefined,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): { ok: boolean; demolishedKind: string } {
  let targetId = explicitBuildingId ?? -1;
  if (targetId < 0) {
    let bestDist = 1.6;
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 0) continue;
      const d = Math.hypot((ecs.bldX[b] ?? 0) - worldX, (ecs.bldY[b] ?? 0) - worldY);
      if (d < bestDist) {
        bestDist = d;
        targetId = b;
      }
    }
  }

  if (targetId >= 0 && (ecs.bldActive[targetId] ?? 0) === 1) {
    const kind = (ecs.bldKind[targetId] ?? 0) as BuildingKind;
    if (kind === BuildingKind.TownHall) {
      return { ok: false, demolishedKind: '' };
    }
    const bx = ecs.bldX[targetId] ?? worldX;
    const by = ecs.bldY[targetId] ?? worldY;
    const lvl = ecs.bldLevel[targetId] ?? 1;
    ecs.bldActive[targetId] = 0;

    // Release any citizen living, sleeping or sitting at this demolished building
    for (let c = 0; c < ecs.citizenCount; c++) {
      if ((ecs.citizenHomeId[c] ?? -1) === targetId) {
        ecs.citizenHomeId[c] = -1;
        ecs.citizenInsideHome[c] = 0;
      }
      if ((ecs.citizenBenchId[c] ?? -1) === targetId) {
        ecs.citizenBenchId[c] = -1;
      }
    }

    // Closed-loop salvage refund (50% timber/stone recovered cleanly from WORLD_SOURCE)
    const cost = getPlacementCost(kind, lvl);
    if (cost.wood >= 2) {
      ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, Math.floor(cost.wood * 0.5), tick, 'Derribo');
    }
    if (cost.stone >= 2) {
      ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, Math.floor(cost.stone * 0.5), tick, 'Derribo');
    }

    ecs.spawnFxBurst(FxBurstKind.Clash, bx, by, tick, 20);
    audioEvents.push({ kind: 'demolish', intensity: 0.75 });
    ecs.addChronicle(tick, day, `${BUILDING_LABELS[kind]} demolido y materiales recuperados.`, 'neutral');
    return { ok: true, demolishedKind: BUILDING_LABELS[kind] };
  }

  // Otherwise search within 1.85 tiles for the closest tree / rock / bush / stump (compensates for tall 3D tree canopies!)
  const cx = Math.floor(worldX);
  const cy = Math.floor(worldY);
  let bestTx = 0;
  let bestTy = 0;
  let bestProp = PropKind.None;
  let bestDist2 = 1.85 * 1.85;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      const d2 = (tx + 0.5 - worldX) ** 2 + (ty + 0.5 - worldY) ** 2;
      if (d2 > bestDist2) continue;
      const sample = chunks.sampleTile(tx + 0.5, ty + 0.5, tick);
      if (sample.prop !== PropKind.None) {
        bestDist2 = d2;
        bestTx = tx;
        bestTy = ty;
        bestProp = sample.prop;
      }
    }
  }

  if (bestProp !== PropKind.None) {
    chunks.clearPropAt(bestTx, bestTy, tick);
    if (bestProp === PropKind.RockOutcrop) {
      ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, 2, tick, 'Despeje de roca');
    } else if (bestProp === PropKind.BerryBush) {
      ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Comida, 1, tick, 'Despeje de arbusto');
    } else {
      ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, 2, tick, 'Tala de árbol');
    }
    ecs.spawnFxBurst(FxBurstKind.Clash, bestTx + 0.5, bestTy + 0.5, tick, 16);
    audioEvents.push({ kind: 'demolish', intensity: 0.6 });
    return { ok: true, demolishedKind: 'Árbol / terreno despejado' };
  }

  return { ok: false, demolishedKind: '' };
}

/**
 * Dedicated tree & obstacle clearing brush: removes all trees, stumps, rocks & bushes inside radius
 * and awards exact closed-loop wood / stone / food directly to TOWN_TREASURY.
 */
export function clearPlayerNatureAt(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  worldX: number,
  worldY: number,
  radius: number,
  tick: number,
  audioEvents: AudioCue[],
): number {
  const r = Math.max(1.0, Math.min(4.5, radius));
  const rCeil = Math.ceil(r);
  const cx = Math.floor(worldX);
  const cy = Math.floor(worldY);
  let cleared = 0;
  let woodGained = 0;
  let stoneGained = 0;
  let foodGained = 0;

  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (Math.hypot(tx + 0.5 - worldX, ty + 0.5 - worldY) > r) continue;
      const sample = chunks.sampleTile(tx + 0.5, ty + 0.5, tick);
      if (sample.prop === PropKind.None) continue;
      chunks.clearPropAt(tx, ty, tick);
      cleared++;
      if (sample.prop === PropKind.RockOutcrop) {
        stoneGained += 2;
      } else if (sample.prop === PropKind.BerryBush) {
        foodGained += 1;
      } else {
        woodGained += 2;
      }
    }
  }

  if (cleared > 0) {
    if (woodGained > 0) ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, woodGained, tick, 'Tala de árboles');
    if (stoneGained > 0) ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, stoneGained, tick, 'Despeje de rocas');
    if (foodGained > 0) ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Comida, foodGained, tick, 'Despeje de arbustos');
    ecs.spawnFxBurst(FxBurstKind.Clash, worldX, worldY, tick, 16);
    audioEvents.push({ kind: 'demolish', intensity: 0.65 });
  }
  return cleared;
}

export function sculptPlayerTerrain(
  ecs: EcsWorld,
  seed: number,
  mode: SculptMode,
  worldX: number,
  worldY: number,
  radius: number,
  tick: number,
  audioEvents: AudioCue[],
): number {
  const cx = Math.round(worldX);
  const cy = Math.round(worldY);
  const r = Math.max(1.5, Math.min(6.0, radius));
  const rCeil = Math.ceil(r);

  const centerBase = computeBaseTerrainHeight(seed, cx, cy);
  const centerTargetH = centerBase + ecs.getTerrainEdit(cx, cy);
  let edited = 0;

  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;
      const falloff = 0.5 * (1 + Math.cos((dist / r) * Math.PI));
      const tx = cx + dx;
      const ty = cy + dy;
      const curDelta = ecs.getTerrainEdit(tx, ty);

      let nextDelta = curDelta;
      if (mode === 'raise') {
        nextDelta = curDelta + 0.65 * falloff;
      } else if (mode === 'lower') {
        nextDelta = curDelta - 0.55 * falloff;
      } else {
        // Flatten toward brush center elevation cleanly
        const curH = computeBaseTerrainHeight(seed, tx, ty) + curDelta;
        const blendedH = curH + (centerTargetH - curH) * Math.min(1, falloff * 1.15);
        nextDelta = blendedH - computeBaseTerrainHeight(seed, tx, ty);
      }

      ecs.setTerrainEdit(tx, ty, nextDelta);
      edited++;
    }
  }

  ecs.spawnFxBurst(FxBurstKind.Abundance, worldX, worldY, tick, 16);
  audioEvents.push({ kind: 'hammer', intensity: 0.45 });
  return edited;
}

export function foundVillageAt(
  ecs: EcsWorld,
  chunks: ChunkManager,
  seed: number,
  worldX: number,
  worldY: number,
  prevX: number,
  prevY: number,
  wasFounded: boolean,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): { ok: boolean; nextX: number; nextY: number } {
  const nx = Math.round(worldX);
  const ny = Math.round(worldY);
  if (chunks.isWater(nx, ny, tick)) {
    return { ok: false, nextX: prevX, nextY: prevY };
  }

  const dx = nx - prevX;
  const dy = ny - prevY;
  if (wasFounded && Math.hypot(dx, dy) < 2) {
    return { ok: false, nextX: prevX, nextY: prevY };
  }

  // Smoothly flatten a fertile clearing at the chosen founding site
  const flatRadius = wasFounded ? 8.2 : 6.4;
  const targetH = Math.max(0.14, computeBaseTerrainHeight(seed, nx, ny) + ecs.getTerrainEdit(nx, ny));
  for (let oy = -8; oy <= 8; oy++) {
    for (let ox = -8; ox <= 8; ox++) {
      const dist = Math.hypot(ox, oy);
      if (dist > flatRadius) continue;
      const inner = flatRadius * 0.66;
      const w = dist < inner ? 1 : 0.5 * (1 + Math.cos(((dist - inner) / (flatRadius - inner)) * Math.PI));
      const tx = nx + ox;
      const ty = ny + oy;
      const baseH = computeBaseTerrainHeight(seed, tx, ty);
      const curH = baseH + ecs.getTerrainEdit(tx, ty);
      const nextH = curH + (targetH - curH) * w;
      ecs.setTerrainEdit(tx, ty, nextH - baseH);
      if (dist < flatRadius * 0.78) {
        chunks.clearPropAt(tx, ty, tick);
      }
    }
  }

  if (!wasFounded) {
    // True Start-From-Zero Founding: plant ONLY the Level-1 Founding Campfire & Command Tent!
    // Everything else (houses, farms, walls, towers, taverns, markets) is built from scratch by the player!
    ecs.spawnBuilding({
      kind: BuildingKind.TownHall,
      x: nx + 0.5,
      y: ny - 0.5,
      stage: 3,
      level: 1,
      ownerId: 0,
      insidePerimeter: true,
      variant: 0,
    });

    // Gather the 2 Founding Couples, Dog, Cat & Horse Wagon neatly around their newly lit campfire
    const campRing: readonly [number, number][] = [
      [-1.5, 1.3],
      [-0.5, 1.7],
      [1.4, 1.2],
      [1.8, 0.2],
    ];
    for (let c = 0; c < ecs.citizenCount; c++) {
      if ((ecs.citizenActive[c] ?? 0) === 0) continue;
      const off = campRing[c % campRing.length] ?? [1.5, 1.5];
      ecs.citizenX[c] = nx + off[0];
      ecs.citizenY[c] = ny + off[1];
      ecs.citizenTargetX[c] = nx + off[0];
      ecs.citizenTargetY[c] = ny + off[1];
    }
    for (let p = 0; p < ecs.petCount; p++) {
      if ((ecs.petActive[p] ?? 0) === 0) continue;
      ecs.petX[p] = nx + (p === 0 ? -2.1 : 2.1);
      ecs.petY[p] = ny + 1.5;
      ecs.petTargetX[p] = ecs.petX[p]!;
      ecs.petTargetY[p] = ecs.petY[p]!;
    }
    for (let k = 0; k < ecs.carriageCount; k++) {
      if ((ecs.cartActive[k] ?? 0) === 1) {
        ecs.cartX[k] = nx - 2.6;
        ecs.cartY[k] = ny - 1.6;
        ecs.cartTargetX[k] = nx - 2.6;
        ecs.cartTargetY[k] = ny - 1.6;
      }
    }

    ecs.spawnFxBurst(FxBurstKind.DawnHeal, nx, ny, tick, 42);
    audioEvents.push({ kind: 'bell', intensity: 0.95 });
    ecs.addChronicle(
      tick,
      day,
      `Las dos parejas encienden el Campamento Pionero y fundan Valdecuervo en (${nx}, ${ny}).`,
      'positive',
    );
    return { ok: true, nextX: nx, nextY: ny };
  }

  // Relocate existing founded settlement buildings (except mines and rival tribe camps) onto the new site
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0) continue;
    const k = (ecs.bldKind[b] ?? 0) as BuildingKind;
    if (k === BuildingKind.MineEntrance || k === BuildingKind.TribeTent || k === BuildingKind.TribeFire) continue;
    const bx = (ecs.bldX[b] ?? 0) + dx;
    const by = (ecs.bldY[b] ?? 0) + dy;
    if (!chunks.isWater(bx, by, tick) || k === BuildingKind.Bridge) {
      ecs.bldX[b] = k === BuildingKind.Palisade || k === BuildingKind.Gate ? Math.round(bx) : bx;
      ecs.bldY[b] = k === BuildingKind.Palisade || k === BuildingKind.Gate ? Math.round(by) : by;
    }
  }

  // Move citizens, pets, and parked carriages to the newly founded village plaza
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    ecs.citizenX[c] = (ecs.citizenX[c] ?? 0) + dx;
    ecs.citizenY[c] = (ecs.citizenY[c] ?? 0) + dy;
    ecs.citizenTargetX[c] = ecs.citizenX[c] ?? nx;
    ecs.citizenTargetY[c] = ecs.citizenY[c] ?? ny;
  }
  for (let p = 0; p < ecs.petCount; p++) {
    if ((ecs.petActive[p] ?? 0) === 0) continue;
    ecs.petX[p] = (ecs.petX[p] ?? 0) + dx;
    ecs.petY[p] = (ecs.petY[p] ?? 0) + dy;
    ecs.petTargetX[p] = ecs.petX[p] ?? nx;
    ecs.petTargetY[p] = ecs.petY[p] ?? ny;
  }
  for (let k = 0; k < ecs.carriageCount; k++) {
    if ((ecs.cartActive[k] ?? 0) === 1 && (ecs.cartState[k] ?? 0) === 0) {
      ecs.cartX[k] = (ecs.cartX[k] ?? 0) + dx;
      ecs.cartY[k] = (ecs.cartY[k] ?? 0) + dy;
      ecs.cartTargetX[k] = ecs.cartX[k] ?? nx;
      ecs.cartTargetY[k] = ecs.cartY[k] ?? ny;
    }
  }

  ecs.spawnFxBurst(FxBurstKind.DawnHeal, nx, ny, tick, 38);
  audioEvents.push({ kind: 'bell', intensity: 0.95 });
  ecs.addChronicle(tick, day, `Aldea trasladada a la nueva meseta (${nx}, ${ny}).`, 'positive');
  return { ok: true, nextX: nx, nextY: ny };
}
