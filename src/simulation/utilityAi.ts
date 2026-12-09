import {
  BuildingKind,
  CitizenActivity,
  EmotionId,
  HOUSE_TIERS,
  HeldItemKind,
  IllnessId,
  IntentionId,
  MAX_THEATER_EVENTS,
  MemoryKind,
  PropKind,
  ResourceId,
  RoleId,
  SIM_DT,
  SexAge,
  TheaterKind,
  TileKind,
  TownPlanId,
  WeaponId,
  WildlifeSpecies,
} from '../core/constants.ts';
import { mulberryStep } from '../core/rng.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { MarketSystem } from '../economy/market.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import type { SpatialGrid } from '../world/spatialGrid.ts';
import type { EcsWorld } from './ecs.ts';
import { findNearestActiveFire } from './fireSystem.ts';
import { advanceBuildingConstruction, tryStartCitizenHouse } from './housing.ts';
import { applyLocalBias } from './localBrain.ts';
import { computeWallAwareWaypoint } from './navigation.ts';

const TREE_PROPS: readonly PropKind[] = [PropKind.OakTree, PropKind.PineTree, PropKind.BirchTree];
const STONE_PROPS: readonly PropKind[] = [PropKind.RockOutcrop];
const BERRY_PROPS: readonly PropKind[] = [PropKind.BerryBush];

const neighborScratch: number[] = [];

function nextCitizenRand(ecs: EcsWorld, idx: number): number {
  const [next, val] = mulberryStep(ecs.citizenRngState[idx] ?? 1);
  ecs.citizenRngState[idx] = next;
  return val;
}

function clamp100(v: number): number {
  return v < 0 ? 0 : v > 100 ? 100 : v;
}

function findBuildingByKind(
  ecs: EcsWorld,
  kind: BuildingKind,
  fallbackX = 0,
  fallbackY = 0,
): { id: number; x: number; y: number } {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === kind) {
      return { id: b, x: ecs.bldX[b] ?? fallbackX, y: ecs.bldY[b] ?? fallbackY };
    }
  }
  return { id: -1, x: fallbackX, y: fallbackY };
}

function findIncompleteBuilding(ecs: EcsWorld): { id: number; x: number; y: number } | null {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if (
      (ecs.bldActive[b] ?? 0) === 1 &&
      (ecs.bldKind[b] ?? 0) !== BuildingKind.WheatFarm &&
      (ecs.bldStage[b] ?? 0) < 3
    ) {
      return { id: b, x: ecs.bldX[b] ?? 0, y: ecs.bldY[b] ?? 0 };
    }
  }
  return null;
}

function findUnoccupiedBench(ecs: EcsWorld, cx: number, cy: number): { id: number; x: number; y: number } | null {
  let best: { id: number; x: number; y: number } | null = null;
  let bestD2 = 16 * 16;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) !== 1 || (ecs.bldKind[b] ?? 0) !== BuildingKind.Bench) continue;
    let occupied = false;
    for (let c = 0; c < ecs.citizenCount; c++) {
      if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenBenchId[c] ?? -1) === b) {
        occupied = true;
        break;
      }
    }
    if (occupied) continue;
    const bx = ecs.bldX[b] ?? 0;
    const by = ecs.bldY[b] ?? 0;
    const d2 = (bx - cx) * (bx - cx) + (by - cy) * (by - cy);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = { id: b, x: bx, y: by };
    }
  }
  return best;
}

function findDryWheatFarm(ecs: EcsWorld): { id: number; x: number; y: number; progress: number } | null {
  let best: { id: number; x: number; y: number; progress: number } | null = null;
  let lowest = 92;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.WheatFarm) {
      const p = ecs.bldProgress[b] ?? 15;
      if (p < lowest) {
        lowest = p;
        best = { id: b, x: ecs.bldX[b] ?? 0, y: ecs.bldY[b] ?? 0, progress: p };
      }
    }
  }
  return best;
}

function isOnBridge(ecs: EcsWorld, wx: number, wy: number): boolean {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Bridge) {
      if (Math.abs((ecs.bldX[b] ?? 0) - wx) <= 1.25 && Math.abs((ecs.bldY[b] ?? 0) - wy) <= 1.25) {
        return true;
      }
    }
  }
  return false;
}

function isWalkableOrBridge(ecs: EcsWorld, chunks: ChunkManager, wx: number, wy: number, tick: number): boolean {
  return chunks.isWalkable(wx, wy, tick) || isOnBridge(ecs, wx, wy);
}

function isBlockedByPalisade(ecs: EcsWorld, wx: number, wy: number): boolean {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Palisade) {
      if (Math.hypot((ecs.bldX[b] ?? 0) - wx, (ecs.bldY[b] ?? 0) - wy) < 0.78) {
        return true;
      }
    }
  }
  return false;
}

function findNearestGateToPath(
  ecs: EcsWorld,
  cx: number,
  cy: number,
  tx: number,
  ty: number,
): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Gate) {
      const gx = ecs.bldX[b] ?? 0;
      const gy = ecs.bldY[b] ?? 0;
      const score = Math.hypot(gx - cx, gy - cy) + Math.hypot(gx - tx, gy - ty) * 0.75;
      if (score < bestScore) {
        bestScore = score;
        best = { x: gx, y: gy };
      }
    }
  }
  return best;
}

function findNearestBridgeToPath(
  ecs: EcsWorld,
  cx: number,
  cy: number,
  tx: number,
  ty: number,
): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Bridge) {
      const bx = ecs.bldX[b] ?? 0;
      const by = ecs.bldY[b] ?? 0;
      const dSelf = Math.hypot(bx - cx, by - cy);
      if (dSelf > 8.5) continue;
      const score = dSelf + Math.hypot(bx - tx, by - ty) * 0.85;
      if (score < bestScore) {
        bestScore = score;
        best = { x: bx, y: by };
      }
    }
  }
  return best;
}

function hasActiveRaiderNear(ecs: EcsWorld, wx: number, wy: number, maxDist: number): boolean {
  const maxD2 = maxDist * maxDist;
  for (let r = 0; r < ecs.raiderCount; r++) {
    if ((ecs.raiderActive[r] ?? 0) === 0 || (ecs.raiderState[r] ?? 0) === 4) continue;
    const dx = (ecs.raiderX[r] ?? 0) - wx;
    const dy = (ecs.raiderY[r] ?? 0) - wy;
    if (dx * dx + dy * dy <= maxD2) return true;
  }
  return false;
}

function findNearestDryLand(
  ecs: EcsWorld,
  chunks: ChunkManager,
  wx: number,
  wy: number,
  tick: number,
): { x: number; y: number } | null {
  const ox = Math.floor(wx);
  const oy = Math.floor(wy);
  let best: { x: number; y: number } | null = null;
  let bestD2 = Number.POSITIVE_INFINITY;
  for (let r = 1; r <= 7; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = ox + dx + 0.5;
        const ty = oy + dy + 0.5;
        if (!isWalkableOrBridge(ecs, chunks, tx, ty, tick)) continue;
        const d2 = (tx - wx) * (tx - wx) + (ty - wy) * (ty - wy);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = { x: tx, y: ty };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Widest stretch of open water a villager will commit to swimming in one go (metres). */
const MAX_SWIM_SPAN = 16;
/** If a finished bridge sits this close to the route, villagers walk to it instead of swimming. */
const BRIDGE_PREFERENCE_RADIUS = 13;

function hasBridgeNear(ecs: EcsWorld, ax: number, ay: number, bx: number, by: number, radius: number): boolean {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0 || (ecs.bldKind[b] ?? 0) !== BuildingKind.Bridge) continue;
    const px = ecs.bldX[b] ?? 0;
    const py = ecs.bldY[b] ?? 0;
    if (Math.hypot(px - ax, py - ay) <= radius || Math.hypot(px - bx, py - by) <= radius) return true;
  }
  return false;
}

/**
 * Marches from (x,y) toward (tx,ty) and returns the first dry, walkable point on the FAR side
 * of the water it crossed. Null when the water is too wide to commit to or the target itself
 * is unreachable land. Works both from the bank (planning a crossing) and mid-river (finishing one).
 */
function findSwimExit(
  ecs: EcsWorld,
  chunks: ChunkManager,
  x: number,
  y: number,
  tx: number,
  ty: number,
  tick: number,
): { x: number; y: number } | null {
  const dx = tx - x;
  const dy = ty - y;
  const len = Math.hypot(dx, dy);
  if (len < 0.05) return null;
  const ux = dx / len;
  const uy = dy / len;
  const limit = MAX_SWIM_SPAN;
  let sawWater = chunks.isWater(x, y, tick);
  for (let d = 0.5; d <= limit; d += 0.5) {
    const px = x + ux * d;
    const py = y + uy * d;
    if (chunks.isWater(px, py, tick)) {
      sawWater = true;
      continue;
    }
    if (sawWater && isWalkableOrBridge(ecs, chunks, px, py, tick)) {
      return { x: px, y: py };
    }
  }
  return null;
}

function assignHomelessToOpenHouses(ecs: EcsWorld): void {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0 || (ecs.bldKind[b] ?? 0) !== BuildingKind.House || (ecs.bldStage[b] ?? 0) < 3) {
      continue;
    }
    const lvl = Math.max(1, Math.min(HOUSE_TIERS.length, ecs.bldLevel[b] ?? 1));
    const cap = HOUSE_TIERS[lvl - 1]?.capacity ?? 2;
    let occ = 0;
    for (let c = 0; c < ecs.citizenCount; c++) {
      if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenHomeId[c] ?? -1) === b) occ++;
    }
    ecs.bldOccupants[b] = occ;
    if (occ >= cap) continue;

    for (let c = 0; c < ecs.citizenCount && occ < cap; c++) {
      if ((ecs.citizenActive[c] ?? 0) === 0 || (ecs.citizenHomeId[c] ?? -1) >= 0) continue;
      ecs.citizenHomeId[c] = b;
      occ++;
      // Move bonded spouse into the same cozy house if space permits
      const spouse = ecs.citizenSpouseId[c] ?? -1;
      if (spouse >= 0 && occ < cap && (ecs.citizenActive[spouse] ?? 0) === 1 && (ecs.citizenHomeId[spouse] ?? -1) < 0) {
        ecs.citizenHomeId[spouse] = b;
        occ++;
      }
    }
    ecs.bldOccupants[b] = occ;
  }
}

function weaponToHeldItem(weapon: WeaponId): HeldItemKind {
  switch (weapon) {
    case WeaponId.Sword:
      return HeldItemKind.Sword;
    case WeaponId.Spear:
      return HeldItemKind.Spear;
    case WeaponId.Bow:
      return HeldItemKind.Bow;
    case WeaponId.SacredStaff:
      return HeldItemKind.SacredStaff;
    case WeaponId.Pistol:
      return HeldItemKind.Pistol;
    case WeaponId.Rifle:
      return HeldItemKind.Rifle;
    default:
      return HeldItemKind.None;
  }
}

function resourceToHeldItem(res: ResourceId): HeldItemKind {
  switch (res) {
    case ResourceId.Madera:
      return HeldItemKind.Wood;
    case ResourceId.Piedra:
      return HeldItemKind.Stone;
    case ResourceId.Hierro:
      return HeldItemKind.Iron;
    case ResourceId.Carne:
      return HeldItemKind.Meat;
    case ResourceId.Pescado:
      return HeldItemKind.Fish;
    case ResourceId.Comida:
      return HeldItemKind.Food;
    case ResourceId.Pieles:
      return HeldItemKind.Pelts;
    case ResourceId.Gasolina:
      return HeldItemKind.FuelCan;
    case ResourceId.Vino:
      return HeldItemKind.WineGoblet;
    default:
      return HeldItemKind.None;
  }
}

function syncCitizenHeldItem(ecs: EcsWorld, c: number, isNight: boolean): void {
  const act = (ecs.citizenActivity[c] ?? CitizenActivity.None) as CitizenActivity;
  const waterLvl = ecs.citizenWaterLevel[c] ?? 0;
  const carryQty = ecs.citizenCarryQty[c] ?? 0;
  const carryType = (ecs.citizenCarryType[c] ?? 0) as ResourceId;
  const intent = (ecs.citizenIntention[c] ?? IntentionId.Pasear) as IntentionId;
  const role = (ecs.citizenRole[c] ?? RoleId.Recolector) as RoleId;
  const weapon = (ecs.citizenWeapon[c] ?? WeaponId.None) as WeaponId;
  const isChosen = (ecs.citizenChosen[c] ?? 0) === 1;
  const onExpedition = (ecs.citizenExpeditionId[c] ?? -1) >= 0;

  // Torch logic: active on expeditions, night patrols, chosen night vigils, or brave night walkers
  const needsTorch =
    onExpedition ||
    (isNight && (role === RoleId.Guardia || isChosen || intent === IntentionId.Patrullar || intent === IntentionId.Pelear));
  ecs.citizenHasTorch[c] = needsTorch ? 1 : 0;

  // Priority 0: Live animated activity props (Water Bucket, Wine Goblet, Eating Food, Fishing Rod, Fuel Can)
  if (act === CitizenActivity.WaterCrops || waterLvl > 0.02) {
    ecs.citizenHeldItem[c] = HeldItemKind.WaterBucket;
    return;
  }
  if (act === CitizenActivity.DrinkWine) {
    ecs.citizenHeldItem[c] = HeldItemKind.WineGoblet;
    return;
  }
  if (act === CitizenActivity.RefuelPlant) {
    ecs.citizenHeldItem[c] = HeldItemKind.FuelCan;
    return;
  }
  if (act === CitizenActivity.EatFast) {
    ecs.citizenHeldItem[c] = HeldItemKind.Food;
    return;
  }
  if (act === CitizenActivity.EatSlow) {
    ecs.citizenHeldItem[c] = HeldItemKind.Meat;
    return;
  }
  if (act === CitizenActivity.FishEasy || act === CitizenActivity.FishHard) {
    ecs.citizenHeldItem[c] = HeldItemKind.FishingRod;
    return;
  }

  // Priority 1: Physically carrying harvested goods / food / stone / wood / ore in hands
  if (carryQty > 0) {
    const held = resourceToHeldItem(carryType);
    if (held !== HeldItemKind.None) {
      ecs.citizenHeldItem[c] = held;
      return;
    }
  }

  // Priority 2: Active weapon during fight / raid / hunt / guard / Chosen One
  if (isChosen) {
    ecs.citizenHeldItem[c] = HeldItemKind.SacredStaff;
    return;
  }
  if (intent === IntentionId.Pelear || intent === IntentionId.Patrullar || intent === IntentionId.Cazar) {
    const wh = weaponToHeldItem(weapon);
    if (wh !== HeldItemKind.None) {
      ecs.citizenHeldItem[c] = wh;
      return;
    }
  }

  // Priority 3: Active expedition torch or pickaxe
  if (onExpedition) {
    ecs.citizenHeldItem[c] = (ecs.citizenActionSwing[c] ?? 0) > 0.1 ? HeldItemKind.Pickaxe : HeldItemKind.Torch;
    return;
  }

  // Priority 4: Active profession tool in hand
  if (intent === IntentionId.Pescar) {
    ecs.citizenHeldItem[c] = HeldItemKind.FishingRod;
  } else if (intent === IntentionId.Construir) {
    ecs.citizenHeldItem[c] = HeldItemKind.Mallet;
  } else if (intent === IntentionId.Trabajar && (role === RoleId.Recolector || role === RoleId.Constructor)) {
    ecs.citizenHeldItem[c] = role === RoleId.Constructor ? HeldItemKind.Pickaxe : HeldItemKind.Axe;
  } else if (needsTorch) {
    ecs.citizenHeldItem[c] = HeldItemKind.Torch;
  } else {
    ecs.citizenHeldItem[c] = weaponToHeldItem(weapon);
  }
}

export function computeCitizenEmotion(ecs: EcsWorld, c: number, tick: number): EmotionId {
  const hunger = ecs.needHunger[c] ?? 75;
  const fatigue = ecs.needFatigue[c] ?? 75;
  const safety = ecs.needSafety[c] ?? 80;
  const social = ecs.needSocial[c] ?? 70;
  const shelter = ecs.needShelter[c] ?? 70;
  const warmth = ecs.needWarmth[c] ?? 75;
  const momentum = ecs.citizenMoodMomentum[c] ?? 0;
  const intention = (ecs.citizenIntention[c] ?? IntentionId.Pasear) as IntentionId;

  if (hunger < 30) return EmotionId.Hambriento;
  if (safety < 38) return EmotionId.Inquieto;
  if (fatigue < 28) return EmotionId.Cansado;
  if (intention === IntentionId.Pelear) return EmotionId.Enfadado;
  if (intention === IntentionId.Cortejar) return EmotionId.Enamorado;

  const avgWellbeing = (hunger + fatigue + safety + social + shelter + warmth) / 6 + momentum;
  if ((ecs.citizenChosen[c] ?? 0) === 1 && avgWellbeing > 70) return EmotionId.Orgulloso;
  if (intention === IntentionId.Celebrar || avgWellbeing > 84) return EmotionId.Alegre;
  if (intention === IntentionId.Construir && (ecs.citizenHomeId[c] ?? -1) >= 0) return EmotionId.Orgulloso;
  if (social < 32 || avgWellbeing < 45) return EmotionId.Triste;
  if (intention === IntentionId.Pasear && (c + Math.floor(tick / 180)) % 3 === 0) return EmotionId.Pensativo;
  if (avgWellbeing > 72 && (ecs.citizenHomeId[c] ?? -1) >= 0) return EmotionId.Esperanzado;
  return EmotionId.Sereno;
}

export function scoreCitizenIntentions(
  ecs: EcsWorld,
  c: number,
  mayorPlan: TownPlanId,
  dayTime: number,
  hasIncompleteSite: boolean,
  hasNearbyThreat: boolean,
  hasHungryNeighbor: boolean,
  hasCourtshipPartner: boolean,
  tick: number,
  friendNear = false,
  rivalNear = false,
): IntentionId {
  const role = (ecs.citizenRole[c] ?? RoleId.Recolector) as RoleId;
  const isChild = (ecs.citizenSexAge[c] ?? 0) === SexAge.Child;
  const isChosen = (ecs.citizenChosen[c] ?? 0) === 1;
  const isNight = dayTime < 0.22 || dayTime > 0.80;

  const hunger = ecs.needHunger[c] ?? 75;
  const fatigue = ecs.needFatigue[c] ?? 75;
  const safety = ecs.needSafety[c] ?? 80;
  const social = ecs.needSocial[c] ?? 70;
  const warmth = ecs.needWarmth[c] ?? 75;

  const brave = ecs.traitBrave[c] ?? 50;
  const diligent = ecs.traitDiligent[c] ?? 50;
  const sociable = ecs.traitSociable[c] ?? 50;
  const weapon = (ecs.citizenWeapon[c] ?? WeaponId.None) as WeaponId;

  const llmIntent = tick < (ecs.citizenLlmUntil[c] ?? 0) ? (ecs.citizenLlmIntention[c] ?? -1) : -1;

  const scores = new Float32Array(12);

  const hasHome = (ecs.citizenHomeId[c] ?? -1) >= 0;
  const fatigueUrgency =
    ((100 - fatigue) * (100 - fatigue)) / 85 +
    (isNight && role !== RoleId.Guardia && !isChosen ? (hasHome ? 76 : 44) : 0) +
    (100 - warmth) * 0.35;
  const hungerUrgency = ((100 - hunger) * (100 - hunger)) / 78;
  const safetyUrgency = ((100 - safety) * (100 - safety)) / 62;
  const socialUrgency = ((100 - social) * (100 - social)) / 115;

  // Work-first village: gatherers, builders, hunters & fishers all pull hard toward their trade by day
  scores[IntentionId.Trabajar] =
    (role === RoleId.Recolector || role === RoleId.Comerciante || role === RoleId.Alcalde ? 60 : 32) +
    (isChild ? 18 : 0) +
    (diligent - 50) * 0.36 +
    (isNight ? -22 : 14) +
    (hunger < 55 ? hungerUrgency * 0.45 : 0);

  scores[IntentionId.Pescar] =
    (role === RoleId.Pescador ? 60 : 12) +
    (mayorPlan === TownPlanId.Pesca ? 28 : 0) +
    (hunger < 52 ? hungerUrgency * 0.55 : 0) +
    (isNight ? -26 : 10);

  scores[IntentionId.Cazar] =
    (isChild ? -50 : 0) +
    (role === RoleId.Cazador ? 58 : weapon === WeaponId.Bow ? 24 : 6) +
    (brave - 50) * 0.25 +
    (hunger < 48 ? hungerUrgency * 0.45 : 0) +
    (isNight ? -24 : 10);

  scores[IntentionId.Construir] =
    (isChild ? -40 : 0) +
    (hasIncompleteSite ? 50 : -14) +
    (role === RoleId.Constructor ? 58 : 14) +
    (mayorPlan === TownPlanId.Construccion || mayorPlan === TownPlanId.Cercar ? 26 : 0) +
    (diligent - 50) * 0.30 +
    (isNight ? -28 : 10);

  scores[IntentionId.Patrullar] =
    (isChild ? -60 : 0) +
    (role === RoleId.Guardia || isChosen ? 52 + (isNight ? 26 : 0) : weapon >= WeaponId.Spear ? 18 : 2) +
    (mayorPlan === TownPlanId.Guardia ? 26 : 0) +
    (brave - 50) * 0.25 +
    (hasNearbyThreat ? 28 : 0);

  scores[IntentionId.Descansar] = fatigueUrgency + (isChild && isNight ? 28 : 0);

  scores[IntentionId.Charlar] =
    8 + socialUrgency + (sociable - 50) * 0.3 + (mayorPlan === TownPlanId.Fiesta ? 16 : 0) + (isNight ? -10 : 2);

  scores[IntentionId.Cortejar] =
    hasCourtshipPartner && !isChild && !isNight
      ? 34 + socialUrgency * 0.5 + (sociable - 50) * 0.25 + (mayorPlan === TownPlanId.Fiesta ? 18 : 0)
      : -40;

  scores[IntentionId.Ayudar] =
    hasHungryNeighbor ? 46 + (sociable - 50) * 0.2 + (role === RoleId.Alcalde || isChosen ? 18 : 0) : -30;

  scores[IntentionId.Pasear] = Math.max(
    9,
    12 + (brave - 50) * 0.15 + (role === RoleId.Alcalde || isChosen ? 12 : 0) + (isNight ? -4 : 3),
  );

  scores[IntentionId.Pelear] = hasNearbyThreat
    ? (role === RoleId.Guardia || role === RoleId.Cazador || isChosen ? 98 : weapon >= WeaponId.Spear || brave > 62 ? 64 : -15) +
      safetyUrgency * 0.45
    : role === RoleId.Guardia && !isNight && (tick + c * 13) % 420 < 22
      ? 44
      : -50;

  scores[IntentionId.Celebrar] =
    mayorPlan === TownPlanId.Fiesta || (!isNight && dayTime > 0.68 && dayTime < 0.78 && sociable > 55)
      ? 42 + (sociable - 50) * 0.3 + socialUrgency * 0.4
      : -25;

  const criticalSurvival = hunger < 22 || fatigue < 18 || hasNearbyThreat;
  if (!criticalSurvival && llmIntent >= 0 && llmIntent < 12) {
    scores[llmIntent] = (scores[llmIntent] ?? 0) + 24;
  }

  // Local mind: life goals, routine, boredom, morale, bonds and memories.
  applyLocalBias(ecs, c, scores, tick, dayTime, mayorPlan, friendNear, rivalNear, hasIncompleteSite);

  // Organic human unpredictability: wider personal whim variance so citizens don't act like clockwork robots
  let bestIntent = IntentionId.Pasear;
  let bestScore = -9999;
  const whimSpread = criticalSurvival ? 4.0 : 9.0;
  for (let i = 0; i < 12; i++) {
    const eps = nextCitizenRand(ecs, c) * whimSpread;
    const sc = (scores[i] ?? -999) + eps;
    if (sc > bestScore) {
      bestScore = sc;
      bestIntent = i as IntentionId;
    }
  }
  return bestIntent;
}

export function tickVillageTheaters(ecs: EcsWorld, tick: number): void {
  for (let t = 0; t < MAX_THEATER_EVENTS; t++) {
    if ((ecs.theaterActive[t] ?? 0) === 0) continue;
    const endTick = ecs.theaterEndTick[t] ?? 0;
    if (tick >= endTick) {
      const a = ecs.theaterActorA[t] ?? -1;
      const b = ecs.theaterActorB[t] ?? -1;
      if (a >= 0 && (ecs.citizenTheaterId[a] ?? -1) === t) ecs.citizenTheaterId[a] = -1;
      if (b >= 0 && (ecs.citizenTheaterId[b] ?? -1) === t) ecs.citizenTheaterId[b] = -1;
      ecs.theaterActive[t] = 0;
    }
  }
}

export function stepCitizensSimulation(
  ecs: EcsWorld,
  chunks: ChunkManager,
  spatial: SpatialGrid,
  ledger: ResourceLedger,
  market: MarketSystem,
  tick: number,
  day: number,
  dayTime: number,
  season: number,
  mayorPlan: TownPlanId,
  taxRate: number,
  palisadeRadius: number,
  audioEvents: AudioCue[],
  isHoliday = false,
  powerFuelPct = 100,
): void {
  tickVillageTheaters(ecs, tick);

  spatial.clear();
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 1) {
      spatial.insert(c, ecs.citizenX[c] ?? 0, ecs.citizenY[c] ?? 0);
    }
  }

  const isNight = dayTime < 0.22 || dayTime > 0.80;
  const isWinter = season === 3;
  if (tick % 30 === 1) {
    assignHomelessToOpenHouses(ecs);
  }
  const incompleteSite = findIncompleteBuilding(ecs);
  const dryFarm = findDryWheatFarm(ecs);
  const hallPos = findBuildingByKind(ecs, BuildingKind.TownHall, 0, 0);
  const marketPos = findBuildingByKind(ecs, BuildingKind.MarketStall, hallPos.x + 2.8, hallPos.y + 1.4);
  const granaryPos = findBuildingByKind(ecs, BuildingKind.Granary, hallPos.x - 2.6, hallPos.y - 1.8);
  const lumberPos = findBuildingByKind(ecs, BuildingKind.LumberYard, hallPos.x - 2.6, hallPos.y + 2.6);
  const shrinePos = findBuildingByKind(ecs, BuildingKind.Shrine, hallPos.x - 1.5, hallPos.y - 4.0);
  const farmPos = findBuildingByKind(ecs, BuildingKind.WheatFarm, -9999, -9999);
  const tavernPos = findBuildingByKind(ecs, BuildingKind.Tavern, -9999, -9999);
  const wellPos = findBuildingByKind(ecs, BuildingKind.Well, -9999, -9999);
  const smithyPos = findBuildingByKind(ecs, BuildingKind.Smithy, -9999, -9999);
  const powerPlantPos = findBuildingByKind(ecs, BuildingKind.PowerPlant, -9999, -9999);
  const tradeHallPos = findBuildingByKind(ecs, BuildingKind.TradeHall, -9999, -9999);
  const hqPos = findBuildingByKind(ecs, BuildingKind.Headquarters, -9999, -9999);
  const hospitalPos = findBuildingByKind(ecs, BuildingKind.Hospital, -9999, -9999);

  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;

    let cx = ecs.citizenX[c] ?? 0;
    let cy = ecs.citizenY[c] ?? 0;
    const isChosenCitizen = (ecs.citizenChosen[c] ?? 0) === 1;

    // 0a. Mortality, Natural Aging, Illness & Chosen Immortality (ONLY the 2 Chosen Ones are immortal!)
    if ((ecs.citizenImprisonedTicks[c] ?? 0) > 0) {
      ecs.citizenImprisonedTicks[c] = Math.max(0, (ecs.citizenImprisonedTicks[c] ?? 0) - 1);
      ecs.citizenVx[c] = 0;
      ecs.citizenVy[c] = 0;
      ecs.citizenEmotion[c] = EmotionId.Triste;
      continue;
    }

    if ((tick + c * 17) % 1400 === 700) {
      const nextAge = Math.min(96, (ecs.citizenAgeYears[c] ?? 24) + 1);
      ecs.citizenAgeYears[c] = nextAge;
      if ((ecs.citizenSexAge[c] ?? 0) === SexAge.Child && nextAge >= 15) {
        const gene = ecs.citizenSkinGene[c] ?? c;
        ecs.citizenSexAge[c] = gene % 2 === 0 ? SexAge.Man : SexAge.Woman;
        ecs.citizenRole[c] = RoleId.Recolector;
        ecs.addChronicle(tick, day, `${ecs.citizenNames[c] ?? 'Un joven'} alcanza la mayoría de edad en la aldea.`, 'positive');
      }
    }

    if (isChosenCitizen) {
      ecs.citizenIllness[c] = IllnessId.None;
      ecs.citizenHealth[c] = Math.max(40, ecs.citizenHealth[c] ?? 100);
    } else {
      // Non-chosen citizens can catch Fever/Cough if freezing or malnourished
      if (
        (ecs.citizenIllness[c] ?? IllnessId.None) === IllnessId.None &&
        (tick + c * 31) % 900 === 450 &&
        ((ecs.needWarmth[c] ?? 80) < 34 || (ecs.needHunger[c] ?? 80) < 24)
      ) {
        if (nextCitizenRand(ecs, c) < 0.16) {
          ecs.citizenIllness[c] = (ecs.needWarmth[c] ?? 80) < 34 ? IllnessId.ValleyCough : IllnessId.Fever;
          ecs.addChronicle(tick, day, `${ecs.citizenNames[c] ?? 'Un vecino'} enferma y necesita el Hospital.`, 'caution');
        }
      }
      if ((ecs.citizenIllness[c] ?? IllnessId.None) !== IllnessId.None && (tick + c) % 40 === 0) {
        ecs.citizenHealth[c] = Math.max(0, (ecs.citizenHealth[c] ?? 100) - 0.85);
      }
      const ageNow = ecs.citizenAgeYears[c] ?? 24;
      const oldAgePass = ageNow >= 82 && (tick + c * 19) % 800 === 0 && nextCitizenRand(ecs, c) < 0.22;
      if ((ecs.citizenHealth[c] ?? 100) <= 0 || oldAgePass) {
        const cause = oldAgePass
          ? 'por vejez'
          : (ecs.citizenIllness[c] ?? IllnessId.None) !== IllnessId.None
            ? 'por enfermedad'
            : 'por heridas';
        const deceasedName = ecs.citizenNames[c] ?? 'Un aldeano';
        const spId = ecs.citizenSpouseId[c] ?? -1;
        if (spId >= 0 && (ecs.citizenSpouseId[spId] ?? -1) === c) ecs.citizenSpouseId[spId] = -1;
        const hId = ecs.citizenHomeId[c] ?? -1;
        if (hId >= 0) ecs.bldOccupants[hId] = Math.max(0, (ecs.bldOccupants[hId] ?? 1) - 1);
        ecs.citizenActive[c] = 0;
        ecs.citizenInsideHome[c] = 0;
        ecs.citizenBenchId[c] = -1;
        ecs.addChronicle(tick, day, `${deceasedName} falleció ${cause} a los ${ageNow} años.`, 'caution');
        continue;
      }
    }

    const distFromCenter = Math.hypot(cx - hallPos.x, cy - hallPos.y);
    const insidePalisade = distFromCenter <= palisadeRadius + 0.5;
    const homeId = ecs.citizenHomeId[c] ?? -1;
    const hasCompleteHome =
      homeId >= 0 && (ecs.bldActive[homeId] ?? 0) === 1 && (ecs.bldStage[homeId] ?? 0) >= 3;
    const onExpedition = (ecs.citizenExpeditionId[c] ?? -1) >= 0;

    // 0. Real Sleeping Indoors Loop: citizens resting inside their house recover quickly and step back outside at dawn!
    if ((ecs.citizenInsideHome[c] ?? 0) === 1) {
      if (!hasCompleteHome || homeId < 0 || onExpedition) {
        ecs.citizenInsideHome[c] = 0;
      } else {
        const hx = ecs.bldX[homeId] ?? hallPos.x;
        const hy = ecs.bldY[homeId] ?? hallPos.y;
        ecs.citizenX[c] = hx;
        ecs.citizenY[c] = hy;
        ecs.citizenVx[c] = 0;
        ecs.citizenVy[c] = 0;
        ecs.citizenIntention[c] = IntentionId.Descansar;
        ecs.citizenHeldItem[c] = HeldItemKind.None;
        ecs.citizenHasTorch[c] = 0;
        ecs.needFatigue[c] = clamp100((ecs.needFatigue[c] ?? 50) + 0.85);
        ecs.needWarmth[c] = clamp100((ecs.needWarmth[c] ?? 65) + 0.85);
        ecs.needShelter[c] = 100;
        ecs.needSafety[c] = clamp100((ecs.needSafety[c] ?? 80) + 0.35);
        ecs.citizenHealth[c] = clamp100((ecs.citizenHealth[c] ?? 90) + 0.14);
        ecs.needHunger[c] = clamp100((ecs.needHunger[c] ?? 75) - 0.006);

        const fatigueNow = ecs.needFatigue[c] ?? 100;
        // Stay peacefully asleep indoors ALL NIGHT until dawn (or wake up during day once rested!)
        const shouldWake =
          (!isNight && fatigueNow >= 80) ||
          (!isNight && fatigueNow >= 95) ||
          (ecs.needHunger[c] ?? 80) < 15;

        if (shouldWake) {
          ecs.citizenInsideHome[c] = 0;
          const doorX = hx + ((c % 3) - 1) * 0.35;
          const doorY = hy + 1.28;
          if (isWalkableOrBridge(ecs, chunks, doorX, doorY, tick)) {
            ecs.citizenX[c] = doorX;
            ecs.citizenY[c] = doorY;
          } else {
            const dry = findNearestDryLand(ecs, chunks, hx, hy, tick);
            ecs.citizenX[c] = dry ? dry.x : hx;
            ecs.citizenY[c] = dry ? dry.y : hy + 1.25;
          }
          ecs.citizenIntentUntil[c] = 0; // Immediately pick an active daytime errand!
          ecs.citizenEmotion[c] = EmotionId.Alegre;
        } else {
          ecs.citizenEmotion[c] = EmotionId.Sereno;
          continue;
        }
      }
    }

    // 0b. Active Expressive Citizen Animations (Eating fast/slow, Pouring Water Bucket drop-by-drop, Complex Fishing, Sitting on Bench, Drinking Wine, Refueling PowerPlant)
    const curAct = (ecs.citizenActivity[c] ?? CitizenActivity.None) as CitizenActivity;
    const actTicks = ecs.citizenActivityTicks[c] ?? 0;
    if (curAct !== CitizenActivity.None && actTicks > 0 && !onExpedition) {
      const nextActTicks = actTicks - 1;
      ecs.citizenActivityTicks[c] = nextActTicks;
      ecs.citizenVx[c] = 0;
      ecs.citizenVy[c] = 0;

      if (curAct === CitizenActivity.EatFast) {
        ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + SIM_DT * 14.5) % (Math.PI * 2);
        ecs.citizenActionSwing[c] = 0.55 + Math.sin(tick * 0.9) * 0.45;
      } else if (curAct === CitizenActivity.EatSlow) {
        ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + SIM_DT * 4.2) % (Math.PI * 2);
        ecs.citizenActionSwing[c] = 0.25 + Math.max(0, Math.sin(tick * 0.22)) * 0.55;
        ecs.needFatigue[c] = clamp100((ecs.needFatigue[c] ?? 65) + 0.12);
      } else if (curAct === CitizenActivity.WaterCrops) {
        // Pour visible falling 3D blue water droplets down to the very last drop!
        const lvl = Math.max(0, (ecs.citizenWaterLevel[c] ?? 1) - 1 / 62);
        ecs.citizenWaterLevel[c] = lvl;
        ecs.citizenActionSwing[c] = 0.85;
        ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + SIM_DT * 4.0) % (Math.PI * 2);
        if (lvl > 0.02 && tick % 2 === 0) {
          const face = ecs.citizenFacing[c] ?? 1;
          const pourX = cx + face * 0.42;
          const pourY = cy + 0.16;
          ecs.spawnWaterDrop(
            pourX,
            pourY,
            0.78,
            face * (0.45 + ((tick + c) % 3) * 0.12),
            (((tick * 7 + c) % 5) - 2) * 0.14,
            -0.35,
            13,
          );
        }
        if (nextActTicks === 0 && dryFarm && Math.hypot(cx - dryFarm.x, cy - dryFarm.y) < 3.2) {
          const curP = ecs.bldProgress[dryFarm.id] ?? 15;
          const nextP = Math.min(98, curP + 30);
          ecs.bldProgress[dryFarm.id] = nextP;
          ecs.bldStage[dryFarm.id] = nextP >= 90 ? 3 : nextP >= 58 ? 2 : nextP >= 28 ? 1 : 0;
          ecs.citizenWaterLevel[c] = 0;
          ecs.citizenIntentUntil[c] = 0;
        }
      } else if (curAct === CitizenActivity.FishEasy) {
        ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + SIM_DT * 3.2) % (Math.PI * 2);
        ecs.citizenActionSwing[c] = 0.2 + Math.sin(tick * 0.25) * 0.18;
        if ((tick + c) % 24 === 0) {
          ecs.spawnWaterRipple(cx + (ecs.citizenFacing[c] ?? 1) * 1.15, cy + 0.15, tick, 0.58);
        }
      } else if (curAct === CitizenActivity.FishHard) {
        // Hard big-fish tug-of-war struggle: rapid rod jerks & splashing water rings!
        ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + SIM_DT * 13.0) % (Math.PI * 2);
        ecs.citizenActionSwing[c] = 0.65 + Math.sin(tick * 1.15) * 0.35;
        if ((tick + c) % 7 === 0) {
          ecs.spawnWaterRipple(cx + (ecs.citizenFacing[c] ?? 1) * 1.25, cy + ((tick % 3) - 1) * 0.25, tick, 1.15);
        }
      } else if (curAct === CitizenActivity.SitBench || curAct === CitizenActivity.DrinkWine) {
        const bid = ecs.citizenBenchId[c] ?? -1;
        if (bid >= 0 && (ecs.bldActive[bid] ?? 0) === 1) {
          ecs.citizenX[c] = ecs.bldX[bid] ?? cx;
          ecs.citizenY[c] = (ecs.bldY[bid] ?? cy) + 0.06;
          ecs.citizenFacing[c] = 1;
        }
        ecs.needFatigue[c] = clamp100((ecs.needFatigue[c] ?? 65) + 0.32);
        ecs.needSocial[c] = clamp100((ecs.needSocial[c] ?? 65) + 0.25);
        if (curAct === CitizenActivity.DrinkWine) {
          ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + SIM_DT * 3.8) % (Math.PI * 2);
          ecs.citizenActionSwing[c] = 0.3 + Math.max(0, Math.sin(tick * 0.28)) * 0.6;
          ecs.citizenEmotion[c] = EmotionId.Alegre;
        }
      } else if (curAct === CitizenActivity.RefuelPlant) {
        ecs.citizenActionSwing[c] = 0.7;
        ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + SIM_DT * 5.0) % (Math.PI * 2);
      }

      if (nextActTicks === 0) {
        ecs.citizenActivity[c] = CitizenActivity.None;
        ecs.citizenBenchId[c] = -1;
        ecs.citizenWaterLevel[c] = 0;
        ecs.citizenIntentUntil[c] = 0;
      }
      syncCitizenHeldItem(ecs, c, isNight);
      ecs.citizenEmotion[c] = computeCitizenEmotion(ecs, c, tick);
      continue;
    }

    // Decay animated tool/weapon swing & mood momentum smoothly
    const swing = ecs.citizenActionSwing[c] ?? 0;
    if (swing > 0) ecs.citizenActionSwing[c] = Math.max(0, swing - SIM_DT * 3.2);
    ecs.citizenMoodMomentum[c] = (ecs.citizenMoodMomentum[c] ?? 0) * 0.996;

    // 1. Update 6 physiological & psychological needs
    ecs.needHunger[c] = clamp100((ecs.needHunger[c] ?? 75) - 0.015);
    ecs.needFatigue[c] = clamp100((ecs.needFatigue[c] ?? 80) - (isNight ? 0.024 : 0.012));
    ecs.needWarmth[c] = clamp100(
      (ecs.needWarmth[c] ?? 80) +
        (isNight || isWinter ? -0.022 : 0.012) +
        ((ecs.citizenHasTorch[c] ?? 0) === 1 ? 0.025 : 0) +
        (hasCompleteHome && distFromCenter < 14 ? 0.016 : 0),
    );
    ecs.needShelter[c] = clamp100((ecs.needShelter[c] ?? 70) + (hasCompleteHome ? 0.03 : -0.012));
    ecs.needSafety[c] = clamp100((ecs.needSafety[c] ?? 80) + (insidePalisade ? 0.028 : -0.012));
    ecs.needSocial[c] = clamp100((ecs.needSocial[c] ?? 70) - 0.008);

    // Eating real food from market/granary when hungry -> fast snacking vs slow hearty meal animation!
    if ((ecs.needHunger[c] ?? 75) < 46 && (tick + c) % 36 === 0) {
      const foodKinds: readonly ResourceId[] = [ResourceId.Comida, ResourceId.Pescado, ResourceId.Carne];
      let ate = false;
      let ateFoodKind: ResourceId = ResourceId.Comida;
      for (const fk of foodKinds) {
        const res = market.buyFromMarket(ledger, fk, 1, ecs.citizenCoin[c] ?? 0, tick);
        if (res.bought > 0) {
          ecs.citizenCoin[c] = Math.max(0, (ecs.citizenCoin[c] ?? 0) - res.cost);
          ledger.transfer('CITIZEN_WALLET', 'WORLD_SINK', fk, 1, tick, 'Alimentación diaria');
          ecs.needHunger[c] = clamp100((ecs.needHunger[c] ?? 40) + (fk === ResourceId.Carne ? 52 : 44));
          ecs.citizenHealth[c] = clamp100((ecs.citizenHealth[c] ?? 90) + 6);
          ecs.memories.addCitizenMemory(
            c,
            tick,
            res.fair ? MemoryKind.TradeFair : MemoryKind.TradeUnfair,
            -1,
            res.fair ? 3 : -2,
            res.cost,
          );
          ate = true;
          ateFoodKind = fk;
          break;
        }
      }
      if (!ate) {
        for (const fk of foodKinds) {
          if (ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', fk, 1, tick, 'Ración comunal')) {
            ecs.needHunger[c] = clamp100((ecs.needHunger[c] ?? 40) + 38);
            ate = true;
            ateFoodKind = fk;
            break;
          }
        }
      }
      if (ate) {
        // Quick berry/bread snack -> fast chewing animation; hearty roast meat/fish -> slow unhurried meal!
        const isHearty = ateFoodKind === ResourceId.Carne || ateFoodKind === ResourceId.Pescado;
        ecs.citizenActivity[c] = isHearty ? CitizenActivity.EatSlow : CitizenActivity.EatFast;
        ecs.citizenActivityTicks[c] = isHearty ? 92 : 42;
      }
    }

    // Autonomous self-built housing periodically when homeless
    if (homeId < 0 && !onExpedition && (ecs.citizenSexAge[c] ?? 0) !== SexAge.Child && (tick + c * 19) % 240 === 0) {
      tryStartCitizenHouse(ecs, chunks, ledger, c, palisadeRadius, taxRate, tick, day);
    }

    // Active theater actors stay engaged until deterministic endTick (fishing emits water ripples!)
    const activeTheaterId = ecs.citizenTheaterId[c] ?? -1;
    if (activeTheaterId >= 0 && (ecs.theaterActive[activeTheaterId] ?? 0) === 1) {
      ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + SIM_DT * 5.2) % (Math.PI * 2);
      if ((ecs.theaterKind[activeTheaterId] ?? 0) === TheaterKind.Fishing && (tick + c) % 18 === 0) {
        ecs.spawnWaterRipple(cx + (ecs.citizenFacing[c] ?? 1) * 1.1, cy + 0.15, tick, 0.72);
      }
      syncCitizenHeldItem(ecs, c, isNight);
      ecs.citizenEmotion[c] = computeCitizenEmotion(ecs, c, tick);
      continue;
    }

    // 2. Utility AI Decision Step — committed human errands (5-10 sec) instead of 0.5s jitter!
    const distTarget = Math.hypot((ecs.citizenTargetX[c] ?? cx) - cx, (ecs.citizenTargetY[c] ?? cy) - cy);
    const intentExpired = tick >= (ecs.citizenIntentUntil[c] ?? 0);
    const arrivedAtTarget = distTarget < 0.78;
    const curIntent = (ecs.citizenIntention[c] ?? IntentionId.Pasear) as IntentionId;
    const wantsBedtime =
      isNight &&
      hasCompleteHome &&
      curIntent !== IntentionId.Descansar &&
      (ecs.citizenRole[c] ?? 0) !== RoleId.Guardia &&
      (ecs.citizenChosen[c] ?? 0) === 0;
    const urgentNeed =
      (tick + c) % 16 === 0 &&
      ((ecs.needHunger[c] ?? 80) < 24 || (ecs.needFatigue[c] ?? 80) < 22 || wantsBedtime);
    const shouldReeval =
      !onExpedition &&
      (ecs.citizenSwimming[c] ?? 0) === 0 &&
      (intentExpired || urgentNeed || (arrivedAtTarget && (tick + c) % 24 === 0));

    if (shouldReeval) {
      // Check nearby raiders first (highest threat), then wolves
      let threatX = 0;
      let threatY = 0;
      let hasThreat = false;
      for (let r = 0; r < ecs.raiderCount; r++) {
        if ((ecs.raiderActive[r] ?? 0) === 0) continue;
        const d2 = (cx - (ecs.raiderX[r] ?? 0)) ** 2 + (cy - (ecs.raiderY[r] ?? 0)) ** 2;
        if (d2 < 225) {
          threatX = ecs.raiderX[r] ?? 0;
          threatY = ecs.raiderY[r] ?? 0;
          hasThreat = true;
          break;
        }
      }
      if (!hasThreat) {
        for (let w = 0; w < ecs.wildlifeCount; w++) {
          if ((ecs.wildActive[w] ?? 0) === 0 || (ecs.wildSpecies[w] ?? 0) !== WildlifeSpecies.Wolf) continue;
          const d2 = (cx - (ecs.wildX[w] ?? 0)) ** 2 + (cy - (ecs.wildY[w] ?? 0)) ** 2;
          if (d2 < 100) {
            threatX = ecs.wildX[w] ?? 0;
            threatY = ecs.wildY[w] ?? 0;
            hasThreat = true;
            break;
          }
        }
      }

      spatial.queryRadius(cx, cy, 7.5, neighborScratch);
      let hungryNeighbor = -1;
      let courtPartner = -1;
      let chatPartner = -1;
      let friendNear = false;
      let rivalNear = false;
      for (let i = 0; i < neighborScratch.length; i++) {
        const other = neighborScratch[i] ?? -1;
        if (other < 0 || other === c || (ecs.citizenActive[other] ?? 0) === 0) continue;
        if ((ecs.needHunger[other] ?? 80) < 42 || (ecs.citizenHealth[other] ?? 100) < 65) hungryNeighbor = other;
        if (
          (ecs.citizenSexAge[c] ?? 0) !== SexAge.Child &&
          (ecs.citizenSexAge[other] ?? 0) !== SexAge.Child &&
          (ecs.citizenSpouseId[c] ?? -1) < 0 &&
          (ecs.citizenSpouseId[other] ?? -1) < 0 &&
          ecs.getAffinity(c, other) >= 30
        ) {
          courtPartner = other;
        }
        const bond = ecs.getAffinity(c, other);
        if (bond >= 25) friendNear = true;
        else if (bond <= -20) rivalNear = true;
        if (chatPartner < 0) chatPartner = other;
      }

      const nextIntent = scoreCitizenIntentions(
        ecs,
        c,
        mayorPlan,
        dayTime,
        incompleteSite !== null,
        hasThreat,
        hungryNeighbor >= 0,
        courtPartner >= 0,
        tick,
        friendNear,
        rivalNear,
      );
      ecs.citizenIntention[c] = nextIntent;
      // Commit to this errand for 5.5 - 10.5 seconds so citizens visibly travel, work, carry & return!
      ecs.citizenIntentUntil[c] = tick + 110 + Math.floor(nextCitizenRand(ecs, c) * 100);

      // Spontaneous organic human whim (pray at shrine, visit tavern/well, tend wheat farm)
      const whimRoll = nextCitizenRand(ecs, c);
      const carryType = ecs.citizenCarryType[c] ?? 0;
      const carryQty = ecs.citizenCarryQty[c] ?? 0;
      const nearbyFire = findNearestActiveFire(ecs, cx, cy, 13);
      const needsHospital =
        !isChosenCitizen &&
        hospitalPos.id >= 0 &&
        ((ecs.citizenIllness[c] ?? IllnessId.None) !== IllnessId.None || (ecs.citizenHealth[c] ?? 100) < 55);

      if (needsHospital) {
        ecs.citizenTargetX[c] = hospitalPos.x + (nextCitizenRand(ecs, c) - 0.5) * 1.4;
        ecs.citizenTargetY[c] = hospitalPos.y + 1.35;
        ecs.citizenIntention[c] = IntentionId.Descansar;
      } else if (nearbyFire && !hasThreat) {
        // Rush with a filled WaterBucket to douse flames before they spread!
        ecs.citizenWaterLevel[c] = 1.0;
        ecs.citizenTargetX[c] = nearbyFire.x;
        ecs.citizenTargetY[c] = nearbyFire.y;
        ecs.citizenIntention[c] = IntentionId.Trabajar;
      } else if (carryQty > 0 && nextIntent !== IntentionId.Pelear) {
        const isFood = carryType === ResourceId.Carne || carryType === ResourceId.Pescado || carryType === ResourceId.Comida;
        const dropPos =
          tradeHallPos.id >= 0 && nextCitizenRand(ecs, c) < 0.45
            ? tradeHallPos
            : nextCitizenRand(ecs, c) < 0.58
              ? marketPos
              : isFood
                ? granaryPos
                : lumberPos;
        ecs.citizenTargetX[c] = dropPos.x + (nextCitizenRand(ecs, c) - 0.5) * 1.1;
        ecs.citizenTargetY[c] = dropPos.y + 1.15;
      } else if (
        !hasThreat &&
        powerPlantPos.id >= 0 &&
        powerFuelPct < 65 &&
        ledger.getBalance('TOWN_TREASURY', ResourceId.Gasolina) > 0 &&
        whimRoll < 0.24
      ) {
        // Carry a Gasolina fuel canister to maintain the Power Plant!
        ecs.citizenTargetX[c] = powerPlantPos.x + 0.5;
        ecs.citizenTargetY[c] = powerPlantPos.y + 1.35;
        ecs.citizenIntention[c] = IntentionId.Trabajar;
        ecs.citizenHeldItem[c] = HeldItemKind.FuelCan;
      } else if (
        !hasThreat &&
        !isNight &&
        (isHoliday || dayTime > 0.68) &&
        whimRoll < (isHoliday ? 0.52 : 0.24)
      ) {
        // Holiday / evening wine celebration at Tavern or Plaza Benches!
        const freeBench = findUnoccupiedBench(ecs, cx, cy);
        if (freeBench && nextCitizenRand(ecs, c) < 0.58) {
          ecs.citizenTargetX[c] = freeBench.x;
          ecs.citizenTargetY[c] = freeBench.y + 0.2;
          ecs.citizenIntention[c] = IntentionId.Celebrar;
        } else if (tavernPos.id >= 0) {
          ecs.citizenTargetX[c] = tavernPos.x + (nextCitizenRand(ecs, c) - 0.5) * 2.2;
          ecs.citizenTargetY[c] = tavernPos.y + 1.45;
          ecs.citizenIntention[c] = IntentionId.Celebrar;
        } else {
          ecs.citizenTargetX[c] = hallPos.x + (nextCitizenRand(ecs, c) - 0.5) * 3.6;
          ecs.citizenTargetY[c] = hallPos.y + (nextCitizenRand(ecs, c) - 0.5) * 3.6;
          ecs.citizenIntention[c] = IntentionId.Celebrar;
        }
      } else if (!hasThreat && whimRoll < 0.08 && shrinePos.id >= 0) {
        // Spontaneous visit to the Shrine to pray!
        ecs.citizenTargetX[c] = shrinePos.x + (nextCitizenRand(ecs, c) - 0.5) * 2.0;
        ecs.citizenTargetY[c] = shrinePos.y + 1.35;
        ecs.citizenIntention[c] = IntentionId.Celebrar;
      } else if (!hasThreat && !isNight && whimRoll >= 0.08 && whimRoll < 0.16 && tavernPos.id >= 0) {
        ecs.citizenTargetX[c] = tavernPos.x + (nextCitizenRand(ecs, c) - 0.5) * 2.0;
        ecs.citizenTargetY[c] = tavernPos.y + 1.45;
        ecs.citizenIntention[c] = IntentionId.Celebrar;
      } else if (!hasThreat && !isNight && whimRoll >= 0.16 && whimRoll < 0.24) {
        const freeBench = findUnoccupiedBench(ecs, cx, cy);
        if (freeBench) {
          ecs.citizenTargetX[c] = freeBench.x;
          ecs.citizenTargetY[c] = freeBench.y + 0.2;
          ecs.citizenIntention[c] = IntentionId.Descansar;
        } else if (wellPos.id >= 0) {
          ecs.citizenTargetX[c] = wellPos.x + (nextCitizenRand(ecs, c) - 0.5) * 1.6;
          ecs.citizenTargetY[c] = wellPos.y + 1.05;
          ecs.citizenIntention[c] = IntentionId.Charlar;
        }
      } else {
        switch (nextIntent) {
          case IntentionId.Trabajar: {
            const role = (ecs.citizenRole[c] ?? RoleId.Recolector) as RoleId;
            if (role === RoleId.Comerciante) {
              const hub = tradeHallPos.id >= 0 ? tradeHallPos : marketPos;
              ecs.citizenTargetX[c] = hub.x + (nextCitizenRand(ecs, c) - 0.5) * 1.6;
              ecs.citizenTargetY[c] = hub.y + 1.25;
            } else if (role === RoleId.Alcalde) {
              const hub = hqPos.id >= 0 ? hqPos : hallPos;
              ecs.citizenTargetX[c] = hub.x + (nextCitizenRand(ecs, c) - 0.5) * 4;
              ecs.citizenTargetY[c] = hub.y + (nextCitizenRand(ecs, c) - 0.5) * 4;
            } else if (dryFarm && nextCitizenRand(ecs, c) < 0.42) {
              // Full real farming lifecycle: fill Water Bucket at Well/River -> carry to Wheat Farm -> pour drop-by-drop!
              if ((ecs.citizenWaterLevel[c] ?? 0) < 0.2 && wellPos.id >= 0 && Math.hypot(cx - wellPos.x, cy - wellPos.y) > 2.2) {
                ecs.citizenTargetX[c] = wellPos.x + 0.5;
                ecs.citizenTargetY[c] = wellPos.y + 0.95;
                ecs.citizenWaterLevel[c] = 0.05; // Carrying empty bucket to fill at the Well!
              } else {
                ecs.citizenWaterLevel[c] = 1.0; // Filled bucket brimming with animated water!
                ecs.citizenTargetX[c] = dryFarm.x + (nextCitizenRand(ecs, c) - 0.5) * 1.4;
                ecs.citizenTargetY[c] = dryFarm.y + (nextCitizenRand(ecs, c) - 0.5) * 1.4;
              }
            } else if (farmPos.id >= 0 && nextCitizenRand(ecs, c) < 0.30) {
              ecs.citizenTargetX[c] = farmPos.x + (nextCitizenRand(ecs, c) - 0.5) * 1.8;
              ecs.citizenTargetY[c] = farmPos.y + (nextCitizenRand(ecs, c) - 0.5) * 1.8;
            } else if (smithyPos.id >= 0 && role === RoleId.Constructor && nextCitizenRand(ecs, c) < 0.32) {
              ecs.citizenTargetX[c] = smithyPos.x + 0.6;
              ecs.citizenTargetY[c] = smithyPos.y + 1.3;
            } else {
              const needStone = ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra) < 18;
              const needFood = ledger.getBalance('TOWN_TREASURY', ResourceId.Comida) < 16;
              const propKinds =
                needFood && nextCitizenRand(ecs, c) < 0.45
                  ? BERRY_PROPS
                  : needStone && nextCitizenRand(ecs, c) < 0.4
                    ? STONE_PROPS
                    : TREE_PROPS;
              const propTarget = chunks.findNearestProp(cx, cy, propKinds, 22, tick);
              if (propTarget && isWalkableOrBridge(ecs, chunks, propTarget.wx, propTarget.wy, tick)) {
                ecs.citizenTargetX[c] = propTarget.wx;
                ecs.citizenTargetY[c] = propTarget.wy;
              } else {
                const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
                const r = 3.5 + nextCitizenRand(ecs, c) * 6.5;
                const tx = hallPos.x + Math.cos(ang) * r;
                const ty = hallPos.y + Math.sin(ang) * r;
                if (isWalkableOrBridge(ecs, chunks, tx, ty, tick)) {
                  ecs.citizenTargetX[c] = tx;
                  ecs.citizenTargetY[c] = ty;
                }
              }
            }
            break;
          }
          case IntentionId.Pescar: {
            const bank = chunks.findNearestRiverBank(cx, cy, 24, tick);
            if (bank && chunks.isWalkable(bank.wx, bank.wy, tick)) {
              // Stand strictly on the DRY riverbank, slightly pulled away from water edge
              const pullX = bank.wx + (bank.wx - bank.waterX) * 0.28;
              const pullY = bank.wy + (bank.wy - bank.waterY) * 0.28;
              ecs.citizenTargetX[c] = chunks.isWalkable(pullX, pullY, tick) ? pullX : bank.wx;
              ecs.citizenTargetY[c] = chunks.isWalkable(pullX, pullY, tick) ? pullY : bank.wy;
            } else {
              ecs.citizenIntention[c] = IntentionId.Trabajar;
              ecs.citizenTargetX[c] = hallPos.x + (nextCitizenRand(ecs, c) - 0.5) * 6;
              ecs.citizenTargetY[c] = hallPos.y + (nextCitizenRand(ecs, c) - 0.5) * 6;
            }
            break;
          }
          case IntentionId.Cazar: {
            let bestWild = -1;
            let bestD2 = Number.POSITIVE_INFINITY;
            for (let w = 0; w < ecs.wildlifeCount; w++) {
              if ((ecs.wildActive[w] ?? 0) === 0) continue;
              const wsp = (ecs.wildSpecies[w] ?? 0) as WildlifeSpecies;
              if (wsp === WildlifeSpecies.Wolf && (ecs.traitBrave[c] ?? 50) < 60) continue;
              const wx = ecs.wildX[w] ?? 0;
              const wy = ecs.wildY[w] ?? 0;
              if (!isWalkableOrBridge(ecs, chunks, wx, wy, tick)) continue;
              const d2 = (cx - wx) ** 2 + (cy - wy) ** 2;
              if (d2 < bestD2) {
                bestD2 = d2;
                bestWild = w;
              }
            }
            if (bestWild >= 0) {
              ecs.citizenTargetX[c] = ecs.wildX[bestWild] ?? cx;
              ecs.citizenTargetY[c] = ecs.wildY[bestWild] ?? cy;
            } else {
              const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
              const tx = hallPos.x + Math.cos(ang) * (palisadeRadius + 5);
              const ty = hallPos.y + Math.sin(ang) * (palisadeRadius + 5);
              if (isWalkableOrBridge(ecs, chunks, tx, ty, tick)) {
                ecs.citizenTargetX[c] = tx;
                ecs.citizenTargetY[c] = ty;
              }
            }
            break;
          }
          case IntentionId.Construir: {
            if (incompleteSite) {
              ecs.citizenTargetX[c] = incompleteSite.x + (c % 2 === 0 ? 1.15 : -1.15);
              ecs.citizenTargetY[c] = incompleteSite.y + 1.1;
            } else {
              ecs.citizenTargetX[c] = lumberPos.x + (nextCitizenRand(ecs, c) - 0.5) * 1.4;
              ecs.citizenTargetY[c] = lumberPos.y + 1.15;
            }
            break;
          }
          case IntentionId.Patrullar: {
            const patrolAng = (tick * 0.004 + c * 1.9) % (Math.PI * 2);
            const r = Math.max(5.5, palisadeRadius * 0.82);
            const px = hallPos.x + Math.cos(patrolAng) * r;
            const py = hallPos.y + Math.sin(patrolAng) * r;
            if (isWalkableOrBridge(ecs, chunks, px, py, tick)) {
              ecs.citizenTargetX[c] = px;
              ecs.citizenTargetY[c] = py;
            } else {
              const rx = hallPos.x + Math.cos(patrolAng + 1.2) * 4.5;
              const ry = hallPos.y + Math.sin(patrolAng + 1.2) * 4.5;
              if (isWalkableOrBridge(ecs, chunks, rx, ry, tick)) {
                ecs.citizenTargetX[c] = rx;
                ecs.citizenTargetY[c] = ry;
              }
            }
            break;
          }
          case IntentionId.Descansar: {
            if (hasCompleteHome && homeId >= 0) {
              // Walk right to the front doorstep of their home so they can step inside & sleep!
              ecs.citizenTargetX[c] = (ecs.bldX[homeId] ?? hallPos.x) + ((c % 3) - 1) * 0.25;
              ecs.citizenTargetY[c] = (ecs.bldY[homeId] ?? hallPos.y) + 1.08;
            } else if (tavernPos.id >= 0) {
              ecs.citizenTargetX[c] = tavernPos.x + (nextCitizenRand(ecs, c) - 0.5) * 1.6;
              ecs.citizenTargetY[c] = tavernPos.y + 1.45;
            } else {
              // Homeless citizens gather warmly around the Founding Campfire / TownHall hearth
              const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
              ecs.citizenTargetX[c] = hallPos.x + Math.cos(ang) * 2.2;
              ecs.citizenTargetY[c] = hallPos.y + Math.sin(ang) * 2.2;
            }
            break;
          }
          case IntentionId.Charlar: {
            if (chatPartner >= 0 && (ecs.citizenInsideHome[chatPartner] ?? 0) === 0) {
              ecs.citizenTargetX[c] = (ecs.citizenX[chatPartner] ?? hallPos.x) + 0.95;
              ecs.citizenTargetY[c] = ecs.citizenY[chatPartner] ?? hallPos.y;
            } else if (wellPos.id >= 0) {
              ecs.citizenTargetX[c] = wellPos.x + (nextCitizenRand(ecs, c) - 0.5) * 1.8;
              ecs.citizenTargetY[c] = wellPos.y + 1.1;
            } else {
              ecs.citizenTargetX[c] = hallPos.x + (nextCitizenRand(ecs, c) - 0.5) * 6;
              ecs.citizenTargetY[c] = hallPos.y + (nextCitizenRand(ecs, c) - 0.5) * 6;
            }
            break;
          }
          case IntentionId.Cortejar: {
            if (courtPartner >= 0 && (ecs.citizenInsideHome[courtPartner] ?? 0) === 0) {
              ecs.citizenTargetX[c] = ecs.citizenX[courtPartner] ?? hallPos.x;
              ecs.citizenTargetY[c] = ecs.citizenY[courtPartner] ?? hallPos.y;
            }
            break;
          }
          case IntentionId.Ayudar: {
            if (hungryNeighbor >= 0 && (ecs.citizenInsideHome[hungryNeighbor] ?? 0) === 0) {
              ecs.citizenTargetX[c] = ecs.citizenX[hungryNeighbor] ?? hallPos.x;
              ecs.citizenTargetY[c] = ecs.citizenY[hungryNeighbor] ?? hallPos.y;
            }
            break;
          }
          case IntentionId.Pelear: {
            if (hasThreat) {
              ecs.citizenTargetX[c] = threatX;
              ecs.citizenTargetY[c] = threatY;
            } else if (chatPartner >= 0 && (ecs.citizenInsideHome[chatPartner] ?? 0) === 0) {
              ecs.citizenTargetX[c] = ecs.citizenX[chatPartner] ?? hallPos.x;
              ecs.citizenTargetY[c] = ecs.citizenY[chatPartner] ?? hallPos.y;
            }
            break;
          }
          case IntentionId.Celebrar: {
            if (tavernPos.id >= 0 && nextCitizenRand(ecs, c) < 0.55) {
              ecs.citizenTargetX[c] = tavernPos.x + (nextCitizenRand(ecs, c) - 0.5) * 2.2;
              ecs.citizenTargetY[c] = tavernPos.y + 1.45;
            } else if (shrinePos.id >= 0 && nextCitizenRand(ecs, c) < 0.6) {
              ecs.citizenTargetX[c] = shrinePos.x + (nextCitizenRand(ecs, c) - 0.5) * 2.4;
              ecs.citizenTargetY[c] = shrinePos.y + 1.35;
            } else {
              const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
              ecs.citizenTargetX[c] = hallPos.x + Math.cos(ang) * 3.4;
              ecs.citizenTargetY[c] = hallPos.y + Math.sin(ang) * 3.4;
            }
            break;
          }
          case IntentionId.Pasear:
          default: {
            const roll = nextCitizenRand(ecs, c);
            const brave = ecs.traitBrave[c] ?? 50;
            const scoutAng = nextCitizenRand(ecs, c) * Math.PI * 2;
            const scoutDist =
              roll < 0.35 && brave >= 48
                ? palisadeRadius + 4 + nextCitizenRand(ecs, c) * 9
                : 2.2 + nextCitizenRand(ecs, c) * Math.max(5.5, palisadeRadius + 1.0);
            const sx = hallPos.x + Math.cos(scoutAng) * scoutDist;
            const sy = hallPos.y + Math.sin(scoutAng) * scoutDist;
            let wanderX = sx;
            let wanderY = sy;
            let reachable = isWalkableOrBridge(ecs, chunks, sx, sy, tick);
            if (!reachable) {
              // Brave villagers will swim for the far bank to explore it; timid ones look for dry ground.
              const exit = brave >= 52 ? findSwimExit(ecs, chunks, cx, cy, sx, sy, tick) : null;
              if (exit) {
                wanderX = exit.x;
                wanderY = exit.y;
                reachable = true;
                if (nextCitizenRand(ecs, c) < 0.4) {
                  ecs.memories.addCitizenMemory(c, tick, MemoryKind.ScoutDiscovery, -1, 3, Math.round(scoutDist));
                }
              } else {
                for (let attempt = 0; attempt < 3; attempt++) {
                  const altAng = scoutAng + (attempt + 1) * 1.9;
                  const ax = hallPos.x + Math.cos(altAng) * scoutDist;
                  const ay = hallPos.y + Math.sin(altAng) * scoutDist;
                  if (isWalkableOrBridge(ecs, chunks, ax, ay, tick)) {
                    wanderX = ax;
                    wanderY = ay;
                    reachable = true;
                    break;
                  }
                }
              }
            }
            if (reachable) {
              ecs.citizenTargetX[c] = wanderX;
              ecs.citizenTargetY[c] = wanderY;
              if (roll < 0.35) {
                chunks.ensureRegion(wanderX, wanderY, 1, tick);
                if (nextCitizenRand(ecs, c) < 0.25) {
                  ecs.memories.addCitizenMemory(c, tick, MemoryKind.ScoutDiscovery, -1, 3, Math.round(scoutDist));
                }
              }
            }
            break;
          }
        }
      }
    }

    // 3. True River Swimming + Soft Physical Separation + Bridge & Gate Routing (Zero Riverbank Pileups!)
    const curIntentNow = (ecs.citizenIntention[c] ?? IntentionId.Pasear) as IntentionId;
    const rawTx = ecs.citizenTargetX[c] ?? cx;
    const rawTy = ecs.citizenTargetY[c] ?? cy;
    const routed = computeWallAwareWaypoint(ecs, cx, cy, rawTx, rawTy, {
      allowGates: true,
      allowMiniGates: true,
      blockedByMiniFence: false,
    });
    const tx = routed.wx;
    const ty = routed.wy;
    const dx = tx - cx;
    const dy = ty - cy;
    const dist = Math.hypot(dx, dy);
    const goalDist = Math.hypot(rawTx - cx, rawTy - cy);
    const targetIsCombat = curIntentNow === IntentionId.Pelear && hasActiveRaiderNear(ecs, rawTx, rawTy, 7.5);
    const currentlyInWater = chunks.isWater(cx, cy, tick) && !isOnBridge(ecs, cx, cy);

    if (currentlyInWater) {
      // Villagers SWIM directly toward raiders in the river, toward the far bank of their errand, or onto dry shore!
      ecs.citizenSwimming[c] = 1;
      let escX: number;
      let escY: number;
      if (targetIsCombat) {
        escX = tx;
        escY = ty;
      } else if (isWalkableOrBridge(ecs, chunks, rawTx, rawTy, tick)) {
        // The errand itself is dry ground: swim straight for it and climb out there.
        escX = rawTx;
        escY = rawTy;
      } else {
        let ahead = findSwimExit(ecs, chunks, cx, cy, rawTx, rawTy, tick);
        if (!ahead) {
          // Errand changed or the goal sits in water: keep the stroke going toward the bank ahead.
          const hx = ecs.citizenVx[c] ?? 0;
          const hy = ecs.citizenVy[c] ?? 0;
          const hl = Math.hypot(hx, hy);
          if (hl > 0.01) {
            ahead = findSwimExit(
              ecs,
              chunks,
              cx,
              cy,
              cx + (hx / hl) * MAX_SWIM_SPAN,
              cy + (hy / hl) * MAX_SWIM_SPAN,
              tick,
            );
          }
        }
        const dry = ahead ?? findNearestDryLand(ecs, chunks, cx, cy, tick);
        escX = dry ? dry.x : hallPos.x;
        escY = dry ? dry.y : hallPos.y;
      }
      const edx = escX - cx;
      const edy = escY - cy;
      const edist = Math.hypot(edx, edy);
      if (edist > 0.08) {
        const swimSpeed = chunks.isDeepWater(cx, cy, tick) ? 1.24 : 1.50;
        const escStep = Math.min(edist, swimSpeed * SIM_DT);
        const snx = cx + (edx / edist) * escStep;
        const sny = cy + (edy / edist) * escStep;
        const sTile = chunks.sampleTile(snx, sny, tick);
        if (!isBlockedByPalisade(ecs, snx, sny) && sTile.tile !== TileKind.Cliff && sTile.tile !== TileKind.Lava) {
          cx = snx;
          cy = sny;
          ecs.citizenX[c] = cx;
          ecs.citizenY[c] = cy;
          ecs.citizenVx[c] = (edx / edist) * swimSpeed;
          ecs.citizenVy[c] = (edy / edist) * swimSpeed;
          ecs.citizenFacing[c] = edx >= 0 ? 1 : -1;
          ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + escStep * 4.6) % (Math.PI * 2);
          ecs.citizenActivity[c] = CitizenActivity.None;
          if ((tick + c) % 4 === 0) ecs.spawnWaterRipple(cx, cy, tick, 0.84);
        } else {
          const dry = findNearestDryLand(ecs, chunks, cx, cy, tick);
          if (dry) {
            const ddx = dry.x - cx;
            const ddy = dry.y - cy;
            const dlen = Math.max(0.01, Math.hypot(ddx, ddy));
            cx += (ddx / dlen) * Math.min(dlen, 1.45 * SIM_DT);
            cy += (ddy / dlen) * Math.min(dlen, 1.45 * SIM_DT);
            ecs.citizenX[c] = cx;
            ecs.citizenY[c] = cy;
          }
        }
      }
      if (ecs.citizenHasTorch[c] === 1) {
        ecs.citizenHasTorch[c] = 0;
        if ((ecs.citizenHeldItem[c] ?? 0) === HeldItemKind.Torch) {
          ecs.citizenHeldItem[c] = HeldItemKind.None;
        }
      }
      if (!chunks.isWater(cx, cy, tick)) {
        ecs.citizenSwimming[c] = 0;
        if (!targetIsCombat && !onExpedition) {
          // Only drop the errand lock when the errand itself was water-bound. A real errand on the
          // far bank survives the landing, otherwise a swimmer re-decides the tick it touches shore.
          const errandX = ecs.citizenTargetX[c] ?? cx;
          const errandY = ecs.citizenTargetY[c] ?? cy;
          if (!isWalkableOrBridge(ecs, chunks, errandX, errandY, tick)) {
            ecs.citizenIntentUntil[c] = 0;
          }
        }
      }
      syncCitizenHeldItem(ecs, c, isNight);
      ecs.citizenEmotion[c] = computeCitizenEmotion(ecs, c, tick);
      continue;
    }
    ecs.citizenSwimming[c] = 0;

    let sepX = 0;
    let sepY = 0;
    spatial.queryRadius(cx, cy, 0.85, neighborScratch);
    for (let i = 0; i < neighborScratch.length; i++) {
      const other = neighborScratch[i] ?? -1;
      if (other < 0 || other === c || (ecs.citizenInsideHome[other] ?? 0) === 1) continue;
      const ddx = cx - (ecs.citizenX[other] ?? cx);
      const ddy = cy - (ecs.citizenY[other] ?? cy);
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 > 0.0004 && d2 < 0.52) {
        const inv = (0.72 - Math.sqrt(d2)) / Math.sqrt(d2);
        sepX += ddx * inv * 0.45;
        sepY += ddy * inv * 0.45;
      }
    }

    if (dist > 0.42) {
      const role = (ecs.citizenRole[c] ?? 0) as RoleId;
      const isChosen = (ecs.citizenChosen[c] ?? 0) === 1;
      const baseSpeed = isChosen ? 2.6 : role === RoleId.Guardia || role === RoleId.Cazador ? 2.38 : 2.08;
      const step = Math.min(dist, baseSpeed * SIM_DT);
      const ux = dx / dist;
      const uy = dy / dist;
      const nx = cx + (ux * step + sepX * SIM_DT);
      const ny = cy + (uy * step + sepY * SIM_DT);
      const wallAhead = isBlockedByPalisade(ecs, nx, ny);
      const waterAhead = chunks.isWater(nx, ny, tick) && !isOnBridge(ecs, nx, ny);

      if (!wallAhead && isWalkableOrBridge(ecs, chunks, nx, ny, tick)) {
        cx = nx;
        cy = ny;
        ecs.citizenX[c] = cx;
        ecs.citizenY[c] = cy;
        ecs.citizenVx[c] = ux * baseSpeed;
        ecs.citizenVy[c] = uy * baseSpeed;
        ecs.citizenFacing[c] = ux >= 0 ? 1 : -1;
        ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + step * 5.0) % (Math.PI * 2);

        const tileSample = chunks.sampleTile(cx, cy, tick);
        if (tileSample.tile === TileKind.Sand && (tick + c) % 14 === 0) {
          if (chunks.isWater(cx + 0.85, cy, tick)) ecs.spawnWaterRipple(cx + 0.85, cy, tick, 0.5);
          else if (chunks.isWater(cx - 0.85, cy, tick)) ecs.spawnWaterRipple(cx - 0.85, cy, tick, 0.5);
        }

        if ((tick + c) % 12 === 0 && Math.hypot(cx - hallPos.x, cy - hallPos.y) < palisadeRadius + 8) {
          ecs.stepFootpath(cx, cy);
        }
      } else if (!wallAhead && waterAhead) {
        // Deliberate river crossing: dive in & swim to fight raiders in/across water OR reach far-bank errands!
        const swimTarget =
          targetIsCombat || onExpedition
            ? { x: tx, y: ty }
            : isWalkableOrBridge(ecs, chunks, rawTx, rawTy, tick)
              ? findSwimExit(ecs, chunks, cx, cy, rawTx, rawTy, tick)
              : null;
        const preferBridge =
          !targetIsCombat && swimTarget ? hasBridgeNear(ecs, cx, cy, rawTx, rawTy, BRIDGE_PREFERENCE_RADIUS) : false;

        if (swimTarget && !preferBridge) {
          const swimSpeed = chunks.isDeepWater(nx, ny, tick) ? 1.24 : 1.50;
          const diveStep = Math.min(dist, swimSpeed * SIM_DT);
          cx = cx + ux * diveStep;
          cy = cy + uy * diveStep;
          ecs.citizenX[c] = cx;
          ecs.citizenY[c] = cy;
          ecs.citizenVx[c] = ux * swimSpeed;
          ecs.citizenVy[c] = uy * swimSpeed;
          ecs.citizenFacing[c] = ux >= 0 ? 1 : -1;
          ecs.citizenSwimming[c] = 1;
          if (!targetIsCombat && !onExpedition) {
            // Land the errand a couple of metres inland, so arrival never resolves right at the shoreline.
            const inlandX = swimTarget.x + ux * 2.6;
            const inlandY = swimTarget.y + uy * 2.6;
            if (isWalkableOrBridge(ecs, chunks, inlandX, inlandY, tick)) {
              ecs.citizenTargetX[c] = inlandX;
              ecs.citizenTargetY[c] = inlandY;
            } else {
              ecs.citizenTargetX[c] = swimTarget.x;
              ecs.citizenTargetY[c] = swimTarget.y;
            }
          }
          ecs.citizenActivity[c] = CitizenActivity.None;
          ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + diveStep * 4.6) % (Math.PI * 2);
          if (ecs.citizenHasTorch[c] === 1) {
            ecs.citizenHasTorch[c] = 0;
            if ((ecs.citizenHeldItem[c] ?? 0) === HeldItemKind.Torch) {
              ecs.citizenHeldItem[c] = HeldItemKind.None;
            }
          }
          ecs.spawnWaterRipple(cx, cy, tick, 0.82);
          syncCitizenHeldItem(ecs, c, isNight);
          ecs.citizenEmotion[c] = computeCitizenEmotion(ecs, c, tick);
          continue;
        }
        // Prefer walking to nearby Bridge if one exists along the route
        const bridge = preferBridge ? findNearestBridgeToPath(ecs, cx, cy, rawTx, rawTy) : null;
        if (bridge && Math.hypot(bridge.x - cx, bridge.y - cy) > 0.65) {
          const bAng = Math.atan2(bridge.y - cy, bridge.x - cx);
          const bx = cx + Math.cos(bAng) * step;
          const by = cy + Math.sin(bAng) * step;
          if (!isBlockedByPalisade(ecs, bx, by) && isWalkableOrBridge(ecs, chunks, bx, by, tick)) {
            cx = bx;
            cy = by;
            ecs.citizenX[c] = cx;
            ecs.citizenY[c] = cy;
            ecs.citizenVx[c] = Math.cos(bAng) * baseSpeed;
            ecs.citizenVy[c] = Math.sin(bAng) * baseSpeed;
            ecs.citizenFacing[c] = Math.cos(bAng) >= 0 ? 1 : -1;
            ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + step * 4.8) % (Math.PI * 2);
            syncCitizenHeldItem(ecs, c, isNight);
            ecs.citizenEmotion[c] = computeCitizenEmotion(ecs, c, tick);
            continue;
          }
        }
        // Casual stroll touched shoreline -> slide smoothly or pick a dry errand (never stall on bank!)
        const steerAng = Math.atan2(uy, ux);
        const slideSign = c % 2 === 0 ? 1 : -1;
        let slid = false;
        for (const off of [0.85 * slideSign, -0.85 * slideSign, 1.5 * slideSign, -1.5 * slideSign]) {
          const sx = cx + Math.cos(steerAng + off) * step;
          const sy = cy + Math.sin(steerAng + off) * step;
          if (!isBlockedByPalisade(ecs, sx, sy) && isWalkableOrBridge(ecs, chunks, sx, sy, tick)) {
            cx = sx;
            cy = sy;
            ecs.citizenX[c] = cx;
            ecs.citizenY[c] = cy;
            ecs.citizenVx[c] = Math.cos(steerAng + off) * baseSpeed * 0.85;
            ecs.citizenVy[c] = Math.sin(steerAng + off) * baseSpeed * 0.85;
            ecs.citizenFacing[c] = Math.cos(steerAng + off) >= 0 ? 1 : -1;
            ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + step * 4.5) % (Math.PI * 2);
            slid = true;
            break;
          }
        }
        if (!slid && tick >= (ecs.citizenIntentUntil[c] ?? 0)) {
          const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
          ecs.citizenTargetX[c] = hallPos.x + Math.cos(ang) * 4.2;
          ecs.citizenTargetY[c] = hallPos.y + Math.sin(ang) * 4.2;
          ecs.citizenIntentUntil[c] = tick + 16;
        }
      } else {
        // Gate-aware wall detour + smooth tangential slide around palisades, cliffs & lava!
        let steerAng = Math.atan2(uy, ux);
        if (wallAhead) {
          const gate = findNearestGateToPath(ecs, cx, cy, tx, ty);
          if (gate && Math.hypot(gate.x - cx, gate.y - cy) > 0.75) {
            steerAng = Math.atan2(gate.y - cy, gate.x - cx);
            const gx = cx + Math.cos(steerAng) * step;
            const gy = cy + Math.sin(steerAng) * step;
            if (!isBlockedByPalisade(ecs, gx, gy) && isWalkableOrBridge(ecs, chunks, gx, gy, tick)) {
              cx = gx;
              cy = gy;
              ecs.citizenX[c] = cx;
              ecs.citizenY[c] = cy;
              ecs.citizenVx[c] = Math.cos(steerAng) * baseSpeed;
              ecs.citizenVy[c] = Math.sin(steerAng) * baseSpeed;
              ecs.citizenFacing[c] = Math.cos(steerAng) >= 0 ? 1 : -1;
              ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + step * 4.8) % (Math.PI * 2);
              syncCitizenHeldItem(ecs, c, isNight);
              ecs.citizenEmotion[c] = computeCitizenEmotion(ecs, c, tick);
              continue;
            }
          }
        }
        const slideSign = c % 2 === 0 ? 1 : -1;
        const offsets = [0.78 * slideSign, -0.78 * slideSign, 1.45 * slideSign, -1.45 * slideSign];
        let slid = false;
        for (const off of offsets) {
          const sx = cx + Math.cos(steerAng + off) * step;
          const sy = cy + Math.sin(steerAng + off) * step;
          if (!isBlockedByPalisade(ecs, sx, sy) && isWalkableOrBridge(ecs, chunks, sx, sy, tick)) {
            cx = sx;
            cy = sy;
            ecs.citizenX[c] = cx;
            ecs.citizenY[c] = cy;
            ecs.citizenVx[c] = Math.cos(steerAng + off) * baseSpeed * 0.85;
            ecs.citizenVy[c] = Math.sin(steerAng + off) * baseSpeed * 0.85;
            ecs.citizenFacing[c] = Math.cos(steerAng + off) >= 0 ? 1 : -1;
            ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + step * 4.5) % (Math.PI * 2);
            slid = true;
            break;
          }
        }
        if (!slid && tick >= (ecs.citizenIntentUntil[c] ?? 0)) {
          const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
          ecs.citizenTargetX[c] = hallPos.x + Math.cos(ang) * 3.8;
          ecs.citizenTargetY[c] = hallPos.y + Math.sin(ang) * 3.8;
          ecs.citizenIntentUntil[c] = tick + 18;
        }
      }
    }

    // 4. Arrival & Proximity Action Resolution (runs cleanly near buildings even outside solid collision radius!)
    const closeFire = findNearestActiveFire(ecs, cx, cy, 2.25);
    if (closeFire && !onExpedition) {
      // Pour water droplets straight onto the blaze to douse it!
      ecs.citizenWaterLevel[c] = Math.max(0.2, ecs.citizenWaterLevel[c] ?? 0.9);
      ecs.citizenActionSwing[c] = 0.9;
      ecs.spawnWaterDrop(cx, cy, 0.72, (closeFire.x - cx) * 1.4, (closeFire.y - cy) * 1.4, -0.3, 10);
      ecs.fireTtl[closeFire.idx] = Math.max(0, (ecs.fireTtl[closeFire.idx] ?? 40) - 45);
      if ((ecs.fireTtl[closeFire.idx] ?? 0) <= 0) {
        ecs.fireActive[closeFire.idx] = 0;
        ecs.fireIntensity[closeFire.idx] = 0;
        ecs.citizenWaterLevel[c] = 0;
        ecs.citizenIntentUntil[c] = 0;
      }
    }

    if (!onExpedition && goalDist <= 1.65) {
      if (goalDist <= 0.45) {
        ecs.citizenVx[c] = 0;
        ecs.citizenVy[c] = 0;
      }
      const intent = (ecs.citizenIntention[c] ?? IntentionId.Pasear) as IntentionId;
      const carryType = ecs.citizenCarryType[c] ?? 0;
      const carryQty = ecs.citizenCarryQty[c] ?? 0;

      if (carryQty > 0 && Math.hypot(cx - marketPos.x, cy - marketPos.y) < 2.6) {
        const resId = carryType as ResourceId;
        const sale = market.sellToMarket(ledger, resId, carryQty, taxRate, insidePalisade, tick);
        ecs.citizenCoin[c] = (ecs.citizenCoin[c] ?? 0) + sale.coinsEarned;
        ecs.citizenCarryType[c] = 0;
        ecs.citizenCarryQty[c] = 0;
        ecs.citizenIntentUntil[c] = 0; // Immediately head out for next task!
        if (sale.coinsEarned > 0) {
          audioEvents.push({ kind: 'bell', intensity: 0.45 });
          ecs.memories.addCitizenMemory(c, tick, MemoryKind.TradeFair, -1, 4, sale.coinsEarned);
        }
      } else if (
        carryQty > 0 &&
        (Math.hypot(cx - granaryPos.x, cy - granaryPos.y) < 2.6 ||
          Math.hypot(cx - lumberPos.x, cy - lumberPos.y) < 2.6 ||
          Math.hypot(cx - hallPos.x, cy - hallPos.y) < 2.6)
      ) {
        ledger.transfer('CITIZEN_WALLET', 'TOWN_TREASURY', carryType as ResourceId, carryQty, tick, 'Depósito comunal');
        ecs.citizenCarryType[c] = 0;
        ecs.citizenCarryQty[c] = 0;
        ecs.citizenIntentUntil[c] = 0; // Immediately head out for next task!
      } else if (intent === IntentionId.Descansar) {
        if (hasCompleteHome && homeId >= 0) {
          const hx = ecs.bldX[homeId] ?? hallPos.x;
          const hy = ecs.bldY[homeId] ?? hallPos.y;
          if (Math.hypot(cx - hx, cy - hy) < 1.95 && (isNight || (ecs.needFatigue[c] ?? 100) < 68)) {
            ecs.citizenInsideHome[c] = 1;
            ecs.citizenX[c] = hx;
            ecs.citizenY[c] = hy;
            ecs.citizenVx[c] = 0;
            ecs.citizenVy[c] = 0;
            ecs.citizenHeldItem[c] = HeldItemKind.None;
            ecs.citizenHasTorch[c] = 0;
            ecs.citizenEmotion[c] = EmotionId.Sereno;
            continue;
          }
        }
        const bench = findUnoccupiedBench(ecs, cx, cy);
        if (bench && Math.hypot(cx - bench.x, cy - bench.y) < 1.7) {
          ecs.citizenBenchId[c] = bench.id;
          ecs.citizenActivity[c] = isHoliday ? CitizenActivity.DrinkWine : CitizenActivity.SitBench;
          ecs.citizenActivityTicks[c] = 110;
          continue;
        }
        ecs.needFatigue[c] = clamp100((ecs.needFatigue[c] ?? 50) + 0.65);
        ecs.needWarmth[c] = clamp100((ecs.needWarmth[c] ?? 50) + 0.45);
      } else if (intent === IntentionId.Pescar && (tick + c) % 18 === 0) {
        // Complex fishing: 38% big tough fish struggle (FishHard) vs 62% relaxed bite (FishEasy)!
        const isHardCatch = nextCitizenRand(ecs, c) < 0.38;
        const fishQty = isHardCatch ? 3 : 2;
        if (ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Pescado, fishQty, tick, isHardCatch ? 'Pesca mayor' : 'Pesca fluvial')) {
          ecs.citizenCarryType[c] = ResourceId.Pescado;
          ecs.citizenCarryQty[c] = (ecs.citizenCarryQty[c] ?? 0) + fishQty;
          ecs.citizenActionSwing[c] = 1.0;
          ecs.citizenActivity[c] = isHardCatch ? CitizenActivity.FishHard : CitizenActivity.FishEasy;
          ecs.citizenActivityTicks[c] = isHardCatch ? 72 : 52;
          ecs.spawnWaterRipple(cx + (ecs.citizenFacing[c] ?? 1) * 1.1, cy, tick, isHardCatch ? 1.25 : 0.78);
          ecs.memories.addCitizenMemory(c, tick, MemoryKind.FishCatch, -1, isHardCatch ? 6 : 4, fishQty);
        }
      } else if (intent === IntentionId.Trabajar && (tick + c) % 12 === 0) {
        const role = (ecs.citizenRole[c] ?? RoleId.Recolector) as RoleId;
        if (powerPlantPos.id >= 0 && Math.hypot(cx - powerPlantPos.x, cy - powerPlantPos.y) < 2.6) {
          // Villager refuels & maintains the Power Plant!
          if (ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Gasolina, 1, tick, 'Mantenimiento planta eléctrica')) {
            ecs.bldStockQty[powerPlantPos.id] = Math.min(100, (ecs.bldStockQty[powerPlantPos.id] ?? 0) + 35);
            ecs.citizenActivity[c] = CitizenActivity.RefuelPlant;
            ecs.citizenActivityTicks[c] = 48;
          }
        } else if (wellPos.id >= 0 && (ecs.citizenWaterLevel[c] ?? 0) > 0 && (ecs.citizenWaterLevel[c] ?? 0) < 0.4 && Math.hypot(cx - wellPos.x, cy - wellPos.y) < 2.2) {
          // Fill Water Bucket to 100% at the stone Well, then walk straight to the dry Wheat Farm!
          ecs.citizenWaterLevel[c] = 1.0;
          if (dryFarm) {
            ecs.citizenTargetX[c] = dryFarm.x + (nextCitizenRand(ecs, c) - 0.5) * 1.3;
            ecs.citizenTargetY[c] = dryFarm.y + (nextCitizenRand(ecs, c) - 0.5) * 1.3;
            ecs.citizenIntentUntil[c] = tick + 120;
          }
        } else if (dryFarm && Math.hypot(cx - dryFarm.x, cy - dryFarm.y) < 2.4) {
          // Pour full animated Water Bucket drop-by-drop onto crops!
          ecs.citizenWaterLevel[c] = 1.0;
          ecs.citizenActivity[c] = CitizenActivity.WaterCrops;
          ecs.citizenActivityTicks[c] = 62;
        } else if (farmPos.id >= 0 && Math.hypot(cx - farmPos.x, cy - farmPos.y) < 2.4) {
          if (ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Comida, 2, tick, 'Siega de trigo')) {
            ecs.citizenCarryType[c] = ResourceId.Comida;
            ecs.citizenCarryQty[c] = 2;
            ecs.citizenActionSwing[c] = 1.0;
            ecs.startTheater(TheaterKind.Crafting, cx, cy, c, -1, tick, 40);
            ecs.citizenIntentUntil[c] = tick + 42;
          }
        } else if (role === RoleId.Comerciante) {
          ecs.startTheater(TheaterKind.Crafting, cx, cy, c, -1, tick, 45);
          ecs.citizenIntentUntil[c] = tick + 48;
        } else {
          const harvested = chunks.harvestProp(cx, cy, tick);
          if (harvested === PropKind.OakTree || harvested === PropKind.PineTree || harvested === PropKind.BirchTree) {
            ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Madera, 3, tick, 'Tala de madera');
            ecs.citizenCarryType[c] = ResourceId.Madera;
            ecs.citizenCarryQty[c] = 3;
            ecs.citizenActionSwing[c] = 1.0;
            ecs.startTheater(TheaterKind.Crafting, cx, cy, c, -1, tick, 42);
            ecs.citizenIntentUntil[c] = tick + 44;
          } else if (harvested === PropKind.RockOutcrop) {
            ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Piedra, 3, tick, 'Tala de rocas');
            ecs.citizenCarryType[c] = ResourceId.Piedra;
            ecs.citizenCarryQty[c] = 3;
            ecs.citizenActionSwing[c] = 1.0;
            ecs.startTheater(TheaterKind.Crafting, cx, cy, c, -1, tick, 42);
            ecs.citizenIntentUntil[c] = tick + 44;
          } else if (harvested === PropKind.BerryBush) {
            ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Comida, 2, tick, 'Recolección de bayas');
            ecs.citizenCarryType[c] = ResourceId.Comida;
            ecs.citizenCarryQty[c] = 2;
            ecs.citizenActionSwing[c] = 0.8;
            ecs.citizenIntentUntil[c] = tick + 20;
          }
        }
      } else if (
        intent === IntentionId.Construir &&
        incompleteSite &&
        Math.hypot(cx - incompleteSite.x, cy - incompleteSite.y) < 2.6
      ) {
        if ((tick + c) % 8 === 0) {
          // Visible block-by-block house construction!
          const workBonus = (ecs.citizenRole[c] ?? 0) === RoleId.Constructor ? 24 : 16;
          ecs.citizenActionSwing[c] = 1.0;
          advanceBuildingConstruction(ecs, incompleteSite.id, workBonus, tick, day, audioEvents);
          ecs.startTheater(TheaterKind.Crafting, incompleteSite.x, incompleteSite.y, c, -1, tick, 32);
        }
      } else if (intent === IntentionId.Celebrar && (tavernPos.id >= 0 || isHoliday)) {
        const bench = findUnoccupiedBench(ecs, cx, cy);
        if (bench && Math.hypot(cx - bench.x, cy - bench.y) < 2.0) {
          ecs.citizenBenchId[c] = bench.id;
          ecs.citizenActivity[c] = CitizenActivity.DrinkWine;
          ecs.citizenActivityTicks[c] = 95;
          continue;
        }
        if (tavernPos.id >= 0 && Math.hypot(cx - tavernPos.x, cy - tavernPos.y) < 3.0) {
          ecs.citizenActivity[c] = CitizenActivity.DrinkWine;
          ecs.citizenActivityTicks[c] = 85;
          continue;
        }
      } else if (intent === IntentionId.Cazar || intent === IntentionId.Pelear) {
        // Bow hunters fire real arrows at range!
        const weapon = (ecs.citizenWeapon[c] ?? WeaponId.None) as WeaponId;
        const reach = weapon === WeaponId.Bow ? 5.2 : 2.2;
        for (let w = 0; w < ecs.wildlifeCount; w++) {
          if ((ecs.wildActive[w] ?? 0) === 0) continue;
          const wx = ecs.wildX[w] ?? 0;
          const wy = ecs.wildY[w] ?? 0;
          const distW = Math.hypot(cx - wx, cy - wy);
          if (distW < reach) {
            const dmg = weapon === WeaponId.Sword ? 36 : weapon === WeaponId.Spear ? 32 : weapon === WeaponId.Bow ? 28 : 22;
            ecs.citizenActionSwing[c] = 1.0;
            if (weapon === WeaponId.Bow) {
              const ang = Math.atan2(wy - cy, wx - cx);
              ecs.spawnProjectile(cx, cy, Math.cos(ang) * 10, Math.sin(ang) * 10, 0, 18);
            }
            ecs.wildHealth[w] = (ecs.wildHealth[w] ?? 50) - dmg;
            ecs.startTheater(TheaterKind.Sparring, cx, cy, c, -1, tick, 32);
            if ((ecs.wildHealth[w] ?? 0) <= 0) {
              const sp = (ecs.wildSpecies[w] ?? 0) as WildlifeSpecies;
              ecs.wildActive[w] = 0;
              if (sp === WildlifeSpecies.Deer || sp === WildlifeSpecies.Boar) {
                ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Carne, 3, tick, 'Caza mayor');
                ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Pieles, 1, tick, 'Piel de caza');
                ecs.citizenCarryType[c] = ResourceId.Carne;
                ecs.citizenCarryQty[c] = 3;
                ecs.memories.addCitizenMemory(c, tick, MemoryKind.HuntSuccess, -1, 5, 3);
              } else {
                ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Pieles, 2, tick, 'Piel de lobo');
                ecs.needSafety[c] = clamp100((ecs.needSafety[c] ?? 70) + 22);
                ecs.addChronicle(
                  tick,
                  day,
                  `${ecs.citizenNames[c] ?? 'Un guardia'} abatió un lobo en la frontera.`,
                  'positive',
                );
              }
            }
            break;
          }
        }
      } else if (
        intent === IntentionId.Charlar ||
        intent === IntentionId.Cortejar ||
        intent === IntentionId.Ayudar ||
        intent === IntentionId.Celebrar
      ) {
        spatial.queryRadius(cx, cy, 2.6, neighborScratch);
        const partner = neighborScratch.find((id) => id !== c && (ecs.citizenActive[id] ?? 0) === 1);
        if (partner !== undefined) {
          ecs.needSocial[c] = clamp100((ecs.needSocial[c] ?? 65) + 14);
          ecs.needSocial[partner] = clamp100((ecs.needSocial[partner] ?? 65) + 14);
          ecs.adjustAffinity(c, partner, intent === IntentionId.Cortejar ? 14 : 6);

          if (intent === IntentionId.Ayudar) {
            if (ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Comida, 1, tick, 'Ayuda vecinal')) {
              ecs.needHunger[partner] = clamp100((ecs.needHunger[partner] ?? 40) + 35);
              ecs.citizenHealth[partner] = clamp100((ecs.citizenHealth[partner] ?? 70) + 15);
              ecs.adjustAffinity(c, partner, 12);
              ecs.memories.addCitizenMemory(c, tick, MemoryKind.Helped, partner, 6, 1);
              ecs.memories.addCitizenMemory(partner, tick, MemoryKind.Helped, c, 7, 1);
              ecs.startTheater(TheaterKind.Helping, cx, cy, c, partner, tick, 50);
            }
          } else if (
            intent === IntentionId.Cortejar &&
            (ecs.citizenSpouseId[c] ?? -1) < 0 &&
            (ecs.citizenSpouseId[partner] ?? -1) < 0 &&
            (ecs.citizenSexAge[c] ?? 0) !== SexAge.Child &&
            (ecs.citizenSexAge[partner] ?? 0) !== SexAge.Child &&
            ecs.getAffinity(c, partner) >= 62
          ) {
            ecs.citizenSpouseId[c] = partner;
            ecs.citizenSpouseId[partner] = c;
            ecs.startTheater(
              TheaterKind.Wedding,
              (cx + (ecs.citizenX[partner] ?? cx)) * 0.5,
              (cy + (ecs.citizenY[partner] ?? cy)) * 0.5,
              c,
              partner,
              tick,
              140,
            );
            ecs.memories.addCitizenMemory(c, tick, MemoryKind.Wedding, partner, 9, 1);
            ecs.memories.addCitizenMemory(partner, tick, MemoryKind.Wedding, c, 9, 1);
            ecs.addChronicle(
              tick,
              day,
              `${ecs.citizenNames[c] ?? 'Vecino'} y ${ecs.citizenNames[partner] ?? 'Vecina'} celebraron su enlace en la plaza.`,
              'positive',
            );
            audioEvents.push({ kind: 'feast', intensity: 0.7 });
          } else if (intent === IntentionId.Celebrar) {
            const nearShrine = shrinePos.id >= 0 && Math.hypot(cx - shrinePos.x, cy - shrinePos.y) < 3.5;
            ecs.startTheater(nearShrine ? TheaterKind.Prayer : TheaterKind.Feast, cx, cy, c, partner, tick, 60);
          }
        }
      }
    }

    syncCitizenHeldItem(ecs, c, isNight);
    ecs.citizenEmotion[c] = computeCitizenEmotion(ecs, c, tick);
  }
}
