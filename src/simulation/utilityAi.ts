import {
  BuildingKind,
  EmotionId,
  HeldItemKind,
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
import { advanceBuildingConstruction, tryStartCitizenHouse } from './housing.ts';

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
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldStage[b] ?? 0) < 3) {
      return { id: b, x: ecs.bldX[b] ?? 0, y: ecs.bldY[b] ?? 0 };
    }
  }
  return null;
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
    default:
      return HeldItemKind.None;
  }
}

function syncCitizenHeldItem(ecs: EcsWorld, c: number, isNight: boolean): void {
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

  const fatigueUrgency =
    ((100 - fatigue) * (100 - fatigue)) / 85 +
    (isNight && role !== RoleId.Guardia && !isChosen ? 40 : 0) +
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
  const incompleteSite = findIncompleteBuilding(ecs);
  const hallPos = findBuildingByKind(ecs, BuildingKind.TownHall, 0, 0);
  const marketPos = findBuildingByKind(ecs, BuildingKind.MarketStall, hallPos.x + 3.5, hallPos.y + 1.5);
  const granaryPos = findBuildingByKind(ecs, BuildingKind.Granary, hallPos.x - 3.5, hallPos.y - 2.5);
  const lumberPos = findBuildingByKind(ecs, BuildingKind.LumberYard, hallPos.x - 3.5, hallPos.y + 3.5);
  const shrinePos = findBuildingByKind(ecs, BuildingKind.Shrine, hallPos.x - 1.5, hallPos.y - 5.0);

  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;

    let cx = ecs.citizenX[c] ?? 0;
    let cy = ecs.citizenY[c] ?? 0;
    const distFromCenter = Math.hypot(cx, cy);
    const insidePalisade = distFromCenter <= palisadeRadius + 0.5;
    const homeId = ecs.citizenHomeId[c] ?? -1;
    const hasCompleteHome =
      homeId >= 0 && (ecs.bldActive[homeId] ?? 0) === 1 && (ecs.bldStage[homeId] ?? 0) >= 3;
    const onExpedition = (ecs.citizenExpeditionId[c] ?? -1) >= 0;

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

    // Eating real food from market/granary when hungry
    if ((ecs.needHunger[c] ?? 75) < 42 && (tick + c) % 40 === 0) {
      const foodKinds: readonly ResourceId[] = [ResourceId.Comida, ResourceId.Pescado, ResourceId.Carne];
      let ate = false;
      for (const fk of foodKinds) {
        const res = market.buyFromMarket(ledger, fk, 1, ecs.citizenCoin[c] ?? 0, tick);
        if (res.bought > 0) {
          ecs.citizenCoin[c] = Math.max(0, (ecs.citizenCoin[c] ?? 0) - res.cost);
          ledger.transfer('CITIZEN_WALLET', 'WORLD_SINK', fk, 1, tick, 'Alimentación diaria');
          ecs.needHunger[c] = clamp100((ecs.needHunger[c] ?? 40) + 46);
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
          break;
        }
      }
      if (!ate) {
        for (const fk of foodKinds) {
          if (ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', fk, 1, tick, 'Ración comunal')) {
            ecs.needHunger[c] = clamp100((ecs.needHunger[c] ?? 40) + 38);
            ate = true;
            break;
          }
        }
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

    // 2. Utility AI Decision Step (skipped while following an active group mine expedition)
    const distTarget = Math.hypot((ecs.citizenTargetX[c] ?? cx) - cx, (ecs.citizenTargetY[c] ?? cy) - cy);
    const shouldReeval =
      !onExpedition && ((tick + c) % 10 === 0 || (distTarget < 0.45 && tick >= (ecs.citizenIntentUntil[c] ?? 0)));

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
      );
      ecs.citizenIntention[c] = nextIntent;
      ecs.citizenIntentUntil[c] = tick + 35 + Math.floor(nextCitizenRand(ecs, c) * 35);

      // Spontaneous organic human whim (pray at shrine, admire carriage, warm by hearth)
      const whimRoll = nextCitizenRand(ecs, c);
      const carryType = ecs.citizenCarryType[c] ?? 0;
      const carryQty = ecs.citizenCarryQty[c] ?? 0;

      if (carryQty > 0 && nextIntent !== IntentionId.Pelear) {
        const isFood = carryType === ResourceId.Carne || carryType === ResourceId.Pescado || carryType === ResourceId.Comida;
        const dropPos = nextCitizenRand(ecs, c) < 0.72 ? marketPos : isFood ? granaryPos : lumberPos;
        ecs.citizenTargetX[c] = dropPos.x;
        ecs.citizenTargetY[c] = dropPos.y;
      } else if (!hasThreat && whimRoll < 0.08 && shrinePos.id >= 0) {
        // Spontaneous visit to the Shrine to pray!
        ecs.citizenTargetX[c] = shrinePos.x + (nextCitizenRand(ecs, c) - 0.5) * 2.2;
        ecs.citizenTargetY[c] = shrinePos.y + 1.2;
        ecs.citizenIntention[c] = IntentionId.Celebrar;
      } else {
        switch (nextIntent) {
          case IntentionId.Trabajar: {
            const role = (ecs.citizenRole[c] ?? RoleId.Recolector) as RoleId;
            if (role === RoleId.Comerciante) {
              ecs.citizenTargetX[c] = marketPos.x + (nextCitizenRand(ecs, c) - 0.5) * 1.4;
              ecs.citizenTargetY[c] = marketPos.y + 0.8;
            } else if (role === RoleId.Alcalde) {
              const pickBld = Math.floor(nextCitizenRand(ecs, c) * Math.max(1, ecs.buildingCount));
              if ((ecs.bldActive[pickBld] ?? 0) === 1 && (ecs.bldKind[pickBld] ?? 0) <= BuildingKind.House) {
                ecs.citizenTargetX[c] = (ecs.bldX[pickBld] ?? 0) + 0.8;
                ecs.citizenTargetY[c] = (ecs.bldY[pickBld] ?? 0) + 0.8;
              } else {
                ecs.citizenTargetX[c] = (nextCitizenRand(ecs, c) - 0.5) * 5;
                ecs.citizenTargetY[c] = (nextCitizenRand(ecs, c) - 0.5) * 5;
              }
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
              if (propTarget) {
                ecs.citizenTargetX[c] = propTarget.wx;
                ecs.citizenTargetY[c] = propTarget.wy;
              } else {
                const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
                ecs.citizenTargetX[c] = Math.cos(ang) * (palisadeRadius + 5);
                ecs.citizenTargetY[c] = Math.sin(ang) * (palisadeRadius + 5);
              }
            }
            break;
          }
          case IntentionId.Pescar: {
            const bank = chunks.findNearestRiverBank(cx, cy, 24, tick);
            if (bank) {
              ecs.citizenTargetX[c] = bank.wx;
              ecs.citizenTargetY[c] = bank.wy;
            } else {
              ecs.citizenTargetX[c] = 10.5;
              ecs.citizenTargetY[c] = (nextCitizenRand(ecs, c) - 0.5) * 10;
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
              const d2 = (cx - (ecs.wildX[w] ?? 0)) ** 2 + (cy - (ecs.wildY[w] ?? 0)) ** 2;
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
              ecs.citizenTargetX[c] = Math.cos(ang) * (palisadeRadius + 9);
              ecs.citizenTargetY[c] = Math.sin(ang) * (palisadeRadius + 9);
            }
            break;
          }
          case IntentionId.Construir: {
            if (incompleteSite) {
              ecs.citizenTargetX[c] = incompleteSite.x + 0.7;
              ecs.citizenTargetY[c] = incompleteSite.y + 0.7;
            } else {
              ecs.citizenTargetX[c] = lumberPos.x;
              ecs.citizenTargetY[c] = lumberPos.y;
            }
            break;
          }
          case IntentionId.Patrullar: {
            const patrolAng = (tick * 0.004 + c * 1.9) % (Math.PI * 2);
            const r = palisadeRadius + 0.6;
            const px = Math.cos(patrolAng) * r;
            const py = Math.sin(patrolAng) * r;
            if (chunks.isWalkable(px, py, tick)) {
              ecs.citizenTargetX[c] = px;
              ecs.citizenTargetY[c] = py;
            } else {
              ecs.citizenTargetX[c] = Math.cos(patrolAng) * (palisadeRadius - 1.5);
              ecs.citizenTargetY[c] = Math.sin(patrolAng) * (palisadeRadius - 1.5);
            }
            break;
          }
          case IntentionId.Descansar: {
            if (hasCompleteHome && homeId >= 0) {
              ecs.citizenTargetX[c] = (ecs.bldX[homeId] ?? 0) + 0.3;
              ecs.citizenTargetY[c] = (ecs.bldY[homeId] ?? 0) + 0.5;
            } else {
              const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
              ecs.citizenTargetX[c] = Math.cos(ang) * 2.5;
              ecs.citizenTargetY[c] = Math.sin(ang) * 2.5;
            }
            break;
          }
          case IntentionId.Charlar: {
            if (chatPartner >= 0) {
              ecs.citizenTargetX[c] = (ecs.citizenX[chatPartner] ?? 0) + 0.85;
              ecs.citizenTargetY[c] = ecs.citizenY[chatPartner] ?? 0;
            } else {
              ecs.citizenTargetX[c] = (nextCitizenRand(ecs, c) - 0.5) * 6;
              ecs.citizenTargetY[c] = (nextCitizenRand(ecs, c) - 0.5) * 6;
            }
            break;
          }
          case IntentionId.Cortejar: {
            if (courtPartner >= 0) {
              ecs.citizenTargetX[c] = ecs.citizenX[courtPartner] ?? 0;
              ecs.citizenTargetY[c] = ecs.citizenY[courtPartner] ?? 0;
            }
            break;
          }
          case IntentionId.Ayudar: {
            if (hungryNeighbor >= 0) {
              ecs.citizenTargetX[c] = ecs.citizenX[hungryNeighbor] ?? 0;
              ecs.citizenTargetY[c] = ecs.citizenY[hungryNeighbor] ?? 0;
            }
            break;
          }
          case IntentionId.Pelear: {
            if (hasThreat) {
              ecs.citizenTargetX[c] = threatX;
              ecs.citizenTargetY[c] = threatY;
            } else if (chatPartner >= 0) {
              ecs.citizenTargetX[c] = ecs.citizenX[chatPartner] ?? 0;
              ecs.citizenTargetY[c] = ecs.citizenY[chatPartner] ?? 0;
            }
            break;
          }
          case IntentionId.Celebrar: {
            if (shrinePos.id >= 0 && nextCitizenRand(ecs, c) < 0.55) {
              ecs.citizenTargetX[c] = shrinePos.x + (nextCitizenRand(ecs, c) - 0.5) * 2.4;
              ecs.citizenTargetY[c] = shrinePos.y + 1.1;
            } else {
              const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
              ecs.citizenTargetX[c] = Math.cos(ang) * 3.2;
              ecs.citizenTargetY[c] = Math.sin(ang) * 3.2;
            }
            break;
          }
          case IntentionId.Pasear:
          default: {
            const roll = nextCitizenRand(ecs, c);
            if (roll < 0.36 && (ecs.traitBrave[c] ?? 50) >= 48) {
              const scoutAng = nextCitizenRand(ecs, c) * Math.PI * 2;
              const scoutDist = palisadeRadius + 8 + nextCitizenRand(ecs, c) * 14;
              const sx = Math.cos(scoutAng) * scoutDist;
              const sy = Math.sin(scoutAng) * scoutDist;
              if (chunks.isWalkable(sx, sy, tick)) {
                ecs.citizenTargetX[c] = sx;
                ecs.citizenTargetY[c] = sy;
                chunks.ensureRegion(sx, sy, 1, tick);
                if (nextCitizenRand(ecs, c) < 0.25) {
                  ecs.memories.addCitizenMemory(c, tick, MemoryKind.ScoutDiscovery, -1, 3, Math.round(scoutDist));
                }
              }
            } else {
              const ang = nextCitizenRand(ecs, c) * Math.PI * 2;
              const r = 2 + nextCitizenRand(ecs, c) * (palisadeRadius + 2.5);
              const sx = Math.cos(ang) * r;
              const sy = Math.sin(ang) * r;
              if (chunks.isWalkable(sx, sy, tick)) {
                ecs.citizenTargetX[c] = sx;
                ecs.citizenTargetY[c] = sy;
              }
            }
            break;
          }
        }
      }
    }

    // 3. Soft Physical Separation (prevents crowding onto the same pixel) + Smooth Locomotion + Water Contact Ripples
    let sepX = 0;
    let sepY = 0;
    spatial.queryRadius(cx, cy, 0.85, neighborScratch);
    for (let i = 0; i < neighborScratch.length; i++) {
      const other = neighborScratch[i] ?? -1;
      if (other < 0 || other === c) continue;
      const ddx = cx - (ecs.citizenX[other] ?? cx);
      const ddy = cy - (ecs.citizenY[other] ?? cy);
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 > 0.0004 && d2 < 0.52) {
        const inv = (0.72 - Math.sqrt(d2)) / Math.sqrt(d2);
        sepX += ddx * inv * 0.45;
        sepY += ddy * inv * 0.45;
      }
    }

    const tx = ecs.citizenTargetX[c] ?? cx;
    const ty = ecs.citizenTargetY[c] ?? cy;
    const dx = tx - cx;
    const dy = ty - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.16) {
      const role = (ecs.citizenRole[c] ?? 0) as RoleId;
      const isChosen = (ecs.citizenChosen[c] ?? 0) === 1;
      const baseSpeed = isChosen ? 2.35 : role === RoleId.Guardia || role === RoleId.Cazador ? 2.15 : 1.78;
      const step = Math.min(dist, baseSpeed * SIM_DT);
      const nx = cx + ((dx / dist) * step + sepX * SIM_DT);
      const ny = cy + ((dy / dist) * step + sepY * SIM_DT);
      const tileSample = chunks.sampleTile(nx, ny, tick);
      const canWade = tileSample.tile === TileKind.ShallowWater && (onExpedition || (ecs.citizenIntention[c] ?? 0) === IntentionId.Pescar);

      if (chunks.isWalkable(nx, ny, tick) || canWade) {
        const wadeSlow = canWade ? 0.65 : 1.0;
        cx = cx + (nx - cx) * wadeSlow;
        cy = cy + (ny - cy) * wadeSlow;
        ecs.citizenX[c] = cx;
        ecs.citizenY[c] = cy;
        ecs.citizenVx[c] = (dx / dist) * baseSpeed * wadeSlow;
        ecs.citizenVy[c] = (dy / dist) * baseSpeed * wadeSlow;
        ecs.citizenFacing[c] = dx >= 0 ? 1 : -1;
        ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + step * 4.7) % (Math.PI * 2);

        // Real physical water contact ripples when wading shallow water or stepping right on wet bank!
        if (canWade && (tick + c) % 6 === 0) {
          ecs.spawnWaterRipple(cx, cy, tick, 0.9);
          if ((tick + c) % 18 === 0) audioEvents.push({ kind: 'splash', intensity: 0.35 });
        } else if (tileSample.tile === TileKind.Sand && (tick + c) % 14 === 0) {
          // If stepping immediately beside water, create a gentle shoreline contact ripple
          if (chunks.isWater(cx + 0.8, cy, tick)) ecs.spawnWaterRipple(cx + 0.8, cy, tick, 0.5);
          else if (chunks.isWater(cx - 0.8, cy, tick)) ecs.spawnWaterRipple(cx - 0.8, cy, tick, 0.5);
        }

        if (!canWade && (tick + c) % 12 === 0 && Math.hypot(cx, cy) < palisadeRadius + 8) {
          ecs.stepFootpath(cx, cy);
        }
      } else {
        const perpX = cx + (-dy / dist) * step;
        const perpY = cy + (dx / dist) * step;
        if (chunks.isWalkable(perpX, perpY, tick)) {
          ecs.citizenX[c] = perpX;
          ecs.citizenY[c] = perpY;
        } else {
          ecs.citizenTargetX[c] = 0;
          ecs.citizenTargetY[c] = 0;
        }
      }
    } else if (!onExpedition) {
      // 4. Arrival Action Resolution & Village Theater Triggers
      ecs.citizenVx[c] = 0;
      ecs.citizenVy[c] = 0;
      const intent = (ecs.citizenIntention[c] ?? IntentionId.Pasear) as IntentionId;
      const carryType = ecs.citizenCarryType[c] ?? 0;
      const carryQty = ecs.citizenCarryQty[c] ?? 0;

      if (carryQty > 0 && Math.hypot(cx - marketPos.x, cy - marketPos.y) < 2.2) {
        const resId = carryType as ResourceId;
        const sale = market.sellToMarket(ledger, resId, carryQty, taxRate, insidePalisade, tick);
        ecs.citizenCoin[c] = (ecs.citizenCoin[c] ?? 0) + sale.coinsEarned;
        ecs.citizenCarryType[c] = 0;
        ecs.citizenCarryQty[c] = 0;
        if (sale.coinsEarned > 0) {
          audioEvents.push({ kind: 'bell', intensity: 0.45 });
          ecs.memories.addCitizenMemory(c, tick, MemoryKind.TradeFair, -1, 4, sale.coinsEarned);
        }
      } else if (
        carryQty > 0 &&
        (Math.hypot(cx - granaryPos.x, cy - granaryPos.y) < 2.2 ||
          Math.hypot(cx - lumberPos.x, cy - lumberPos.y) < 2.2)
      ) {
        ledger.transfer('CITIZEN_WALLET', 'TOWN_TREASURY', carryType as ResourceId, carryQty, tick, 'Depósito comunal');
        ecs.citizenCarryType[c] = 0;
        ecs.citizenCarryQty[c] = 0;
      } else if (intent === IntentionId.Descansar) {
        ecs.needFatigue[c] = clamp100((ecs.needFatigue[c] ?? 50) + 0.55);
        ecs.needWarmth[c] = clamp100((ecs.needWarmth[c] ?? 50) + 0.35);
      } else if (intent === IntentionId.Pescar && (tick + c) % 15 === 0) {
        if (ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Pescado, 2, tick, 'Pesca fluvial')) {
          ecs.citizenCarryType[c] = ResourceId.Pescado;
          ecs.citizenCarryQty[c] = (ecs.citizenCarryQty[c] ?? 0) + 2;
          ecs.citizenActionSwing[c] = 1.0;
          ecs.startTheater(TheaterKind.Fishing, cx, cy, c, -1, tick, 80);
          ecs.spawnWaterRipple(cx + (ecs.citizenFacing[c] ?? 1) * 1.1, cy, tick, 1.0);
          ecs.memories.addCitizenMemory(c, tick, MemoryKind.FishCatch, -1, 4, 2);
        }
      } else if (intent === IntentionId.Trabajar && (tick + c) % 15 === 0) {
        const role = (ecs.citizenRole[c] ?? RoleId.Recolector) as RoleId;
        if (role === RoleId.Comerciante) {
          ecs.startTheater(TheaterKind.Crafting, cx, cy, c, -1, tick, 55);
        } else {
          const harvested = chunks.harvestProp(cx, cy, tick);
          if (harvested === PropKind.OakTree || harvested === PropKind.PineTree || harvested === PropKind.BirchTree) {
            ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Madera, 3, tick, 'Tala de madera');
            ecs.citizenCarryType[c] = ResourceId.Madera;
            ecs.citizenCarryQty[c] = 3;
            ecs.citizenActionSwing[c] = 1.0;
            ecs.startTheater(TheaterKind.Crafting, cx, cy, c, -1, tick, 45);
          } else if (harvested === PropKind.RockOutcrop) {
            ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Piedra, 2, tick, 'Extracción de piedra');
            ecs.citizenCarryType[c] = ResourceId.Piedra;
            ecs.citizenCarryQty[c] = 2;
            ecs.citizenActionSwing[c] = 1.0;
            ecs.startTheater(TheaterKind.Crafting, cx, cy, c, -1, tick, 45);
          } else if (harvested === PropKind.BerryBush) {
            ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Comida, 2, tick, 'Recolección de bayas');
            ecs.citizenCarryType[c] = ResourceId.Comida;
            ecs.citizenCarryQty[c] = 2;
            ecs.citizenActionSwing[c] = 0.8;
          }
        }
      } else if (
        intent === IntentionId.Construir &&
        incompleteSite &&
        Math.hypot(cx - incompleteSite.x, cy - incompleteSite.y) < 2.2
      ) {
        if ((tick + c) % 10 === 0) {
          const workBonus = (ecs.citizenRole[c] ?? 0) === RoleId.Constructor ? 16 : 9;
          ecs.citizenActionSwing[c] = 1.0;
          advanceBuildingConstruction(ecs, incompleteSite.id, workBonus, tick, day, audioEvents);
          ecs.startTheater(TheaterKind.Crafting, incompleteSite.x, incompleteSite.y, c, -1, tick, 40);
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
