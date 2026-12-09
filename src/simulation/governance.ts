import {
  BuildingKind,
  EmotionId,
  IntentionId,
  MemoryKind,
  ResourceId,
  RoleId,
  SexAge,
  TownPlanId,
  WeatherKind,
} from '../core/constants.ts';
import { composeAmbientSpeech, sanitizeBalloonSpeech } from '../ai/dialogueComposer.ts';
import type { AudioCue, SpeakerSnapshot } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { EcsWorld } from './ecs.ts';

export interface ActiveSpeakerState {
  citizenId: number;
  text: string;
  untilTick: number;
  cooldownUntilTick: number;
}

/**
 * Autonomous role switching based on real settlement deficits, aptitude, and incentives.
 */
export function rebalanceCitizenRoles(
  ecs: EcsWorld,
  ledger: ResourceLedger,
  tick: number,
  day: number,
): void {
  let pop = 0;
  let homeless = 0;
  const counts = new Uint16Array(8);
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    pop++;
    const role = (ecs.citizenRole[c] ?? 0) as RoleId;
    counts[role] = (counts[role] ?? 0) + 1;
    if ((ecs.citizenHomeId[c] ?? -1) < 0 && (ecs.citizenSexAge[c] ?? 0) !== SexAge.Child) {
      homeless++;
    }
  }

  const totalFood =
    ledger.getBalance('TOWN_TREASURY', ResourceId.Comida) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Carne) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Pescado) +
    ledger.getBalance('MARKET_STALL', ResourceId.Comida) +
    ledger.getBalance('MARKET_STALL', ResourceId.Carne) +
    ledger.getBalance('MARKET_STALL', ResourceId.Pescado);
  const totalWood =
    ledger.getBalance('TOWN_TREASURY', ResourceId.Madera) +
    ledger.getBalance('MARKET_STALL', ResourceId.Madera);

  let desiredRole: RoleId | null = null;
  if ((counts[RoleId.Comerciante] ?? 0) < 1) {
    desiredRole = RoleId.Comerciante;
  } else if ((counts[RoleId.Guardia] ?? 0) < Math.max(2, Math.floor(pop / 7))) {
    desiredRole = RoleId.Guardia;
  } else if (totalFood < pop * 3) {
    desiredRole = (counts[RoleId.Pescador] ?? 0) <= (counts[RoleId.Cazador] ?? 0)
      ? RoleId.Pescador
      : RoleId.Cazador;
  } else if (totalWood < 24 && (counts[RoleId.Recolector] ?? 0) < 3) {
    desiredRole = RoleId.Recolector;
  } else if (homeless >= 2 && (counts[RoleId.Constructor] ?? 0) < 3) {
    desiredRole = RoleId.Constructor;
  }

  if (desiredRole === null) return;

  // Find best non-Mayor, non-Child adult from a surplus role
  let bestCandidate = -1;
  let bestAptitude = -1;
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    if ((ecs.citizenSexAge[c] ?? 0) === SexAge.Child) continue;
    const role = (ecs.citizenRole[c] ?? 0) as RoleId;
    if (role === RoleId.Alcalde || role === desiredRole) continue;
    // Keep at least 1 of each essential role
    if ((counts[role] ?? 0) <= 1 && role !== RoleId.Recolector) continue;

    let aptitude = 40;
    if (desiredRole === RoleId.Guardia || desiredRole === RoleId.Cazador) {
      aptitude = ecs.traitBrave[c] ?? 50;
    } else if (desiredRole === RoleId.Comerciante) {
      aptitude = ((ecs.traitSociable[c] ?? 50) + (ecs.traitFrugal[c] ?? 50)) * 0.5;
    } else if (desiredRole === RoleId.Constructor || desiredRole === RoleId.Recolector) {
      aptitude = ecs.traitDiligent[c] ?? 50;
    } else if (desiredRole === RoleId.Pescador) {
      aptitude = 100 - Math.abs((ecs.traitDiligent[c] ?? 50) - 65);
    }

    if (aptitude > bestAptitude) {
      bestAptitude = aptitude;
      bestCandidate = c;
    }
  }

  if (bestCandidate >= 0) {
    ecs.citizenRole[bestCandidate] = desiredRole;
    const roleNames: Record<RoleId, string> = {
      [RoleId.Alcalde]: 'Alcalde',
      [RoleId.Guardia]: 'Guardia',
      [RoleId.Comerciante]: 'Comerciante',
      [RoleId.Constructor]: 'Constructor',
      [RoleId.Cazador]: 'Cazador',
      [RoleId.Recolector]: 'Recolector',
      [RoleId.Pescador]: 'Pescador',
      [RoleId.Aprendiz]: 'Aprendiz',
    };
    ecs.addChronicle(
      tick,
      day,
      `${ecs.citizenNames[bestCandidate] ?? 'Un vecino'} asume el oficio de ${roleNames[desiredRole]}.`,
      'neutral',
    );
  }
}

/**
 * Municipal tax collection from completed homes inside the guarded palisade.
 * Frontier homes outside the palisade pay zero municipal tax.
 */
export function collectMunicipalTaxes(
  ecs: EcsWorld,
  ledger: ResourceLedger,
  taxRate: number,
  tick: number,
  day: number,
): void {
  if (taxRate <= 0) return;
  let totalCollected = 0;

  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    const homeId = ecs.citizenHomeId[c] ?? -1;
    if (homeId < 0) continue;
    if ((ecs.bldActive[homeId] ?? 0) === 0 || (ecs.bldStage[homeId] ?? 0) < 3) continue;
    if ((ecs.bldInside[homeId] ?? 0) === 0) continue; // Frontier homesteads are tax-free

    const coin = ecs.citizenCoin[c] ?? 0;
    const due = Math.max(1, Math.floor((coin * taxRate) / 100));
    if (coin >= due && ledger.getBalance('CITIZEN_WALLET', ResourceId.Monedas) >= due) {
      if (ledger.transfer('CITIZEN_WALLET', 'TOWN_TREASURY', ResourceId.Monedas, due, tick, 'Tributo de recinto')) {
        ecs.citizenCoin[c] = coin - due;
        totalCollected += due;
        if (taxRate >= 16) {
          ecs.memories.addCitizenMemory(c, tick, MemoryKind.TaxHike, -1, -3, taxRate);
        }
      }
    }
  }

  if (totalCollected > 0) {
    ecs.addChronicle(tick, day, `Recaudación del recinto: ${totalCollected} monedas al arca.`, 'neutral');
  }
}

/**
 * Mayor evaluates settlement deficits and autonomously selects a town plan when set to Ninguno
 * or when an emergency occurs.
 */
export function evaluateMayorAutonomousPlan(
  ecs: EcsWorld,
  ledger: ResourceLedger,
  currentPlan: TownPlanId,
): TownPlanId {
  let activeRaiders = 0;
  for (let r = 0; r < ecs.raiderCount; r++) {
    if ((ecs.raiderActive[r] ?? 0) === 1) activeRaiders++;
  }
  if (activeRaiders > 0) return TownPlanId.Guardia;

  let activeWolvesNear = 0;
  for (let w = 0; w < ecs.wildlifeCount; w++) {
    if ((ecs.wildActive[w] ?? 0) === 1 && (ecs.wildSpecies[w] ?? 0) === 2) {
      if (Math.hypot(ecs.wildX[w] ?? 0, ecs.wildY[w] ?? 0) < 16) activeWolvesNear++;
    }
  }
  if (activeWolvesNear > 0) return TownPlanId.Guardia;

  const foodTotal =
    ledger.getBalance('TOWN_TREASURY', ResourceId.Comida) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Pescado) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Carne) +
    ledger.getBalance('MARKET_STALL', ResourceId.Comida) +
    ledger.getBalance('MARKET_STALL', ResourceId.Pescado) +
    ledger.getBalance('MARKET_STALL', ResourceId.Carne);
  if (foodTotal < 18) return TownPlanId.Pesca;

  let incompleteBuildings = 0;
  let homeless = 0;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldStage[b] ?? 0) < 3) incompleteBuildings++;
  }
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenHomeId[c] ?? -1) < 0) homeless++;
  }
  if (incompleteBuildings > 0 || homeless >= 3) return TownPlanId.Construccion;

  return currentPlan === TownPlanId.Ninguno ? TownPlanId.Construccion : currentPlan;
}

/**
 * Single-Speaker World Balloon Selector (_pickSpeaker):
 * Guarantees strictly ONE world speech balloon active at any moment,
 * expiring deterministically by simulation tick count.
 */
export function _pickSpeaker(
  ecs: EcsWorld,
  speaker: ActiveSpeakerState,
  tick: number,
  cameraFocusX: number,
  cameraFocusY: number,
  resolveMemoryOtherName: (kind: MemoryKind, otherId: number) => string | undefined,
  audioEvents: AudioCue[],
  weather?: WeatherKind,
  dayTime?: number,
  isHoliday?: boolean,
): SpeakerSnapshot | null {
  // Maintain active speaker until deterministic expiration tick (dismiss immediately if citizen enters house to sleep)
  if (speaker.citizenId >= 0 && tick < speaker.untilTick) {
    const cid = speaker.citizenId;
    if ((ecs.citizenActive[cid] ?? 0) === 1 && (ecs.citizenInsideHome[cid] ?? 0) === 0) {
      return {
        citizenId: cid,
        name: ecs.citizenNames[cid] ?? 'Vecino',
        x: ecs.citizenX[cid] ?? 0,
        y: ecs.citizenY[cid] ?? 0,
        text: speaker.text,
        untilTick: speaker.untilTick,
      };
    }
    speaker.citizenId = -1;
  }

  // Deterministic quiet gap between balloons so the world feels calm and uncluttered
  if (speaker.citizenId >= 0 && tick >= speaker.untilTick) {
    speaker.citizenId = -1;
    speaker.cooldownUntilTick = tick + 24; // 1.2s quiet breather
    return null;
  }

  if (tick < speaker.cooldownUntilTick) {
    return null;
  }

  let bestId = -1;
  let bestScore = -999;

  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0 || (ecs.citizenInsideHome[c] ?? 0) === 1) continue;
    const lastSpoke = ecs.citizenSpeechTick[c] ?? 0;
    if (lastSpoke > 0 && tick - lastSpoke < 180) continue; // Rotate speakers cleanly

    let score = 10;
    const hasFreshLlmLine =
      (ecs.citizenLlmSpeech[c] ?? '').length > 0 && tick < (ecs.citizenLlmUntil[c] ?? 0);
    if (hasFreshLlmLine) score += 60;
    if ((ecs.citizenTheaterId[c] ?? -1) >= 0) score += 32;

    const latestMemTick = ecs.memories.getLatestCitizenMemoryTick(c);
    if (latestMemTick > 0 && tick - latestMemTick < 240) score += 20;

    const distCam = Math.hypot((ecs.citizenX[c] ?? 0) - cameraFocusX, (ecs.citizenY[c] ?? 0) - cameraFocusY);
    score -= Math.min(28, distCam * 1.1);

    // Deterministic rotation tie-breaker
    score += ((c * 17 + tick) % 9);

    if (score > bestScore) {
      bestScore = score;
      bestId = c;
    }
  }

  if (bestId < 0) return null;

  let text = '';
  const llmText = ecs.citizenLlmSpeech[bestId] ?? '';
  if (llmText.length > 0 && tick < (ecs.citizenLlmUntil[bestId] ?? 0)) {
    text = sanitizeBalloonSpeech(llmText);
    ecs.citizenLlmSpeech[bestId] = '';
  } else {
    const recentMem = ecs.memories.getCitizenMemories(bestId, 1, resolveMemoryOtherName)[0];
    const prevText = speaker.text;
    const flavor = {
      goal: ecs.mindGoal[bestId] ?? 0,
      morale: ecs.mindMorale[bestId] ?? 0,
      weather,
      dayTime,
      isHoliday,
      tick,
    };
    text = composeAmbientSpeech(
      (ecs.citizenIntention[bestId] ?? IntentionId.Pasear) as IntentionId,
      (ecs.citizenEmotion[bestId] ?? EmotionId.Sereno) as EmotionId,
      tick + bestId * 37,
      recentMem,
      flavor,
    );
    if (text === prevText) {
      text = composeAmbientSpeech(
        (ecs.citizenIntention[bestId] ?? IntentionId.Pasear) as IntentionId,
        (ecs.citizenEmotion[bestId] ?? EmotionId.Sereno) as EmotionId,
        tick + bestId * 37 + 1,
        undefined,
        { ...flavor, salt: 2 },
      );
    }
  }

  speaker.citizenId = bestId;
  speaker.text = text;
  speaker.untilTick = tick + 88; // 4.4s deterministic duration
  ecs.citizenSpeechTick[bestId] = tick;
  audioEvents.push({ kind: 'voice', intensity: 0.35 });

  return {
    citizenId: bestId,
    name: ecs.citizenNames[bestId] ?? 'Vecino',
    x: ecs.citizenX[bestId] ?? 0,
    y: ecs.citizenY[bestId] ?? 0,
    text,
    untilTick: speaker.untilTick,
  };
}

/**
 * Syncs diegetic stockpile counts onto Granary, LumberYard, and MarketStall buildings
 * directly from real double-entry ledger balances.
 */
export function syncDiegeticStockpiles(ecs: EcsWorld, ledger: ResourceLedger): void {
  const foodTotal =
    ledger.getBalance('TOWN_TREASURY', ResourceId.Comida) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Carne) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Pescado);
  const materialTotal =
    ledger.getBalance('TOWN_TREASURY', ResourceId.Madera) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra);
  const ironTotal = ledger.getBalance('TOWN_TREASURY', ResourceId.Hierro);
  const marketTotal =
    ledger.getBalance('MARKET_STALL', ResourceId.Comida) +
    ledger.getBalance('MARKET_STALL', ResourceId.Carne) +
    ledger.getBalance('MARKET_STALL', ResourceId.Pescado) +
    ledger.getBalance('MARKET_STALL', ResourceId.Madera) +
    ledger.getBalance('MARKET_STALL', ResourceId.Hierro) +
    ledger.getBalance('MARKET_STALL', ResourceId.Pieles);

  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0) continue;
    const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
    if (kind === BuildingKind.Granary) {
      ecs.bldStockQty[b] = Math.min(999, foodTotal);
    } else if (kind === BuildingKind.LumberYard) {
      ecs.bldStockQty[b] = Math.min(999, materialTotal);
    } else if (kind === BuildingKind.Smithy) {
      ecs.bldStockQty[b] = Math.min(999, ironTotal);
    } else if (kind === BuildingKind.MarketStall) {
      ecs.bldStockQty[b] = Math.min(999, marketTotal);
    }
  }
}
