import {
  IllnessId,
  IntentionId,
  LifeGoal,
  MemoryKind,
  MAX_CITIZENS,
  RoleId,
  SexAge,
  TICKS_PER_DAY,
  TownPlanId,
  WeatherKind,
} from '../core/constants.ts';
import { hashCoords } from '../core/rng.ts';
import type { EcsWorld } from './ecs.ts';

/**
 * The local mind: a deterministic, worker-side cognitive layer for every citizen.
 *
 * It adds four things the flat utility scorer cannot express:
 *  1. A long-lived life goal (build a home, get rich, find love, master a trade...)
 *     that biases decisions across days and gives each villager a personal arc.
 *  2. Slow morale that responds to needs, weather, housing, marriage and health,
 *     and in turn colours both decisions and dialogue.
 *  3. Boredom and routine: repeating one intention for too long loses appeal,
 *     while role schedules add believable daily rhythm.
 *  4. Memory-driven fear and confidence: recent wolf raids make guards alert,
 *     weddings make everyone festive.
 *
 * Everything is a pure function of seeded state, so deterministic tests and
 * save round-trips stay byte-identical. It runs every BRAIN_INTERVAL ticks and
 * costs O(citizens * 12), i.e. well under 0.1 ms at 60 citizens.
 */

/** The intention each goal pushes a citizen toward. */
const GOAL_INTENT: Record<LifeGoal, IntentionId> = {
  [LifeGoal.None]: IntentionId.Pasear,
  [LifeGoal.Hogar]: IntentionId.Construir,
  [LifeGoal.Fortuna]: IntentionId.Trabajar,
  [LifeGoal.Amor]: IntentionId.Cortejar,
  [LifeGoal.Oficio]: IntentionId.Trabajar,
  [LifeGoal.Fe]: IntentionId.Celebrar,
  [LifeGoal.Proteccion]: IntentionId.Patrullar,
  [LifeGoal.Familia]: IntentionId.Ayudar,
  [LifeGoal.Exploracion]: IntentionId.Pasear,
};

export const BRAIN_INTERVAL = 40;

/** Small deterministic jitter so two neighbours never pick the same arc. */
function jitter(citizenId: number, salt: number, tick: number): number {
  return (hashCoords(citizenId * 131 + salt, tick >>> 6, salt, 17) % 2001) / 100 - 10;
}

/**
 * Picks the goal a citizen would care about right now, from their material
 * situation, personality and a small deterministic whim. Higher is stronger.
 */
export function scoreLifeGoals(ecs: EcsWorld, c: number, tick: number, out: Float32Array): void {
  const sexAge = (ecs.citizenSexAge[c] ?? 0) as SexAge;
  const role = (ecs.citizenRole[c] ?? RoleId.Recolector) as RoleId;
  const isChild = sexAge === SexAge.Child;
  const hasHome = (ecs.citizenHomeId[c] ?? -1) >= 0;
  const spouse = ecs.citizenSpouseId[c] ?? -1;
  const coin = ecs.citizenCoin[c] ?? 0;
  const brave = ecs.traitBrave[c] ?? 50;
  const diligent = ecs.traitDiligent[c] ?? 50;
  const sociable = ecs.traitSociable[c] ?? 50;
  const frugal = ecs.traitFrugal[c] ?? 50;

  for (let g = 0; g < 9; g++) out[g] = 0;

  if (isChild) {
    // Children have soft arcs: play, learn a trade, stay close to family.
    out[LifeGoal.Oficio] = 40 + diligent * 0.4;
    out[LifeGoal.Exploracion] = 38 + brave * 0.35;
    out[LifeGoal.Familia] = 34 + sociable * 0.3;
    out[LifeGoal.Fe] = 24;
  } else {
    out[LifeGoal.Hogar] = hasHome ? 6 : 74 + frugal * 0.2;
    out[LifeGoal.Fortuna] = 26 + frugal * 0.55 + (coin < 25 ? 26 : 0);
    out[LifeGoal.Amor] = spouse >= 0 ? 2 : 34 + sociable * 0.45 + (coin > 30 ? 6 : 0);
    out[LifeGoal.Oficio] = 24 + diligent * 0.5;
    out[LifeGoal.Fe] = 18 + (role === RoleId.Alcalde ? 12 : 0);
    out[LifeGoal.Proteccion] =
      16 +
      brave * 0.55 +
      (role === RoleId.Guardia || role === RoleId.Cazador ? 24 : 0) +
      ((ecs.citizenChosen[c] ?? 0) === 1 ? 22 : 0);
    out[LifeGoal.Familia] = (spouse >= 0 ? 34 : 12) + sociable * 0.35;
    out[LifeGoal.Exploracion] = 10 + brave * 0.3;
  }

  // A citizen who has been ill or injured longs for comfort, not glory.
  if ((ecs.citizenIllness[c] ?? IllnessId.None) !== IllnessId.None) {
    out[LifeGoal.Proteccion] = (out[LifeGoal.Proteccion] ?? 0) - 25;
    out[LifeGoal.Hogar] = (out[LifeGoal.Hogar] ?? 0) + 12;
  }

  for (let g = 1; g < 9; g++) out[g] = (out[g] ?? 0) + jitter(c, g, tick);
}

function adoptGoal(ecs: EcsWorld, c: number, tick: number): void {
  const scores = new Float32Array(9);
  scoreLifeGoals(ecs, c, tick, scores);
  let best = LifeGoal.Hogar;
  let bestScore = -999;
  for (let g = 1; g < 9; g++) {
    const sc = scores[g] ?? -999;
    if (sc > bestScore) {
      bestScore = sc;
      best = g as LifeGoal;
    }
  }
  ecs.mindGoal[c] = best;
  ecs.mindGoalProgress[c] = 0;
  ecs.mindGoalSince[c] = tick;
}

function progressGoal(ecs: EcsWorld, c: number, tick: number): void {
  const goal = (ecs.mindGoal[c] ?? 0) as LifeGoal;
  if (goal === LifeGoal.None) return;
  const intention = (ecs.citizenIntention[c] ?? IntentionId.Pasear) as IntentionId;
  const hasHome = (ecs.citizenHomeId[c] ?? -1) >= 0;
  const spouse = ecs.citizenSpouseId[c] ?? -1;
  const coin = ecs.citizenCoin[c] ?? 0;
  let p = ecs.mindGoalProgress[c] ?? 0;

  switch (goal) {
    case LifeGoal.Hogar:
      p = hasHome ? 100 : Math.min(92, Math.floor(coin * 1.15));
      break;
    case LifeGoal.Fortuna:
      p = Math.min(100, Math.floor(coin * 1.6));
      break;
    case LifeGoal.Amor: {
      if (spouse >= 0) {
        p = 100;
        break;
      }
      let bestAffinity = 0;
      for (let o = 0; o < ecs.citizenCount; o++) {
        if (o === c || (ecs.citizenActive[o] ?? 0) === 0) continue;
        const a = ecs.getAffinity(c, o);
        if (a > bestAffinity) bestAffinity = a;
      }
      p = Math.min(99, Math.floor(bestAffinity * 1.55));
      break;
    }
    case LifeGoal.Oficio:
      p = clampByte(p + (intention === IntentionId.Trabajar ? 1 : -1));
      break;
    case LifeGoal.Fe:
      p = clampByte(p + (intention === IntentionId.Celebrar ? 2 : -1));
      break;
    case LifeGoal.Proteccion:
      p = clampByte(
        p + (intention === IntentionId.Patrullar || intention === IntentionId.Pelear ? 1 : -1),
      );
      break;
    case LifeGoal.Familia:
      p = clampByte(
        p + (intention === IntentionId.Ayudar || intention === IntentionId.Charlar ? 1 : -1),
      );
      break;
    case LifeGoal.Exploracion:
      p = clampByte(p + (intention === IntentionId.Pasear ? 2 : -1));
      break;
    default:
      break;
  }
  ecs.mindGoalProgress[c] = p;

  // A fulfilled arc gives way to a new one; a stale, stalled arc does too.
  const stale = tick - (ecs.mindGoalSince[c] ?? 0) > TICKS_PER_DAY;
  if ((p >= 100 && goal !== LifeGoal.Oficio && goal !== LifeGoal.Fe) || (stale && p < 24)) {
    adoptGoal(ecs, c, tick);
  }
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 100 ? 100 : v;
}

function moraleTarget(ecs: EcsWorld, c: number, weather: WeatherKind, isHoliday: boolean): number {
  const hunger = ecs.needHunger[c] ?? 75;
  const fatigue = ecs.needFatigue[c] ?? 75;
  const safety = ecs.needSafety[c] ?? 80;
  const social = ecs.needSocial[c] ?? 70;
  const shelter = ecs.needShelter[c] ?? 70;
  const warmth = ecs.needWarmth[c] ?? 75;
  const avg = (hunger + fatigue + safety + social + shelter + warmth) / 6;

  let target = (avg - 58) * 1.25;
  if ((ecs.citizenHomeId[c] ?? -1) >= 0) target += 9;
  else if ((ecs.citizenSexAge[c] ?? 0) !== SexAge.Child) target -= 6;
  if ((ecs.citizenSpouseId[c] ?? -1) >= 0) target += 8;
  if ((ecs.citizenChosen[c] ?? 0) === 1) target += 4;
  if ((ecs.citizenIllness[c] ?? IllnessId.None) !== IllnessId.None) target -= 24;
  if ((ecs.citizenImprisonedTicks[c] ?? 0) > 0) target -= 30;
  if (isHoliday) target += 9;
  if (weather === WeatherKind.Rain) target -= 4;
  else if (weather === WeatherKind.Storm) target -= 8;

  return Math.max(-100, Math.min(100, target));
}

/**
 * Advances every citizen's local mind. Call once every BRAIN_INTERVAL ticks.
 */
export function stepLocalBrain(
  ecs: EcsWorld,
  tick: number,
  weather: WeatherKind,
  isHoliday: boolean,
): void {
  const active = ecs.citizenActive;
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((active[c] ?? 0) === 0) continue;

    // Slow morale: move one point per step toward the situation's target.
    const target = moraleTarget(ecs, c, weather, isHoliday);
    const morale = ecs.mindMorale[c] ?? 0;
    if (target > morale + 1) ecs.mindMorale[c] = Math.min(100, morale + 1);
    else if (target < morale - 1) ecs.mindMorale[c] = Math.max(-100, morale - 1);

    // Boredom / routine streak.
    const intention = (ecs.citizenIntention[c] ?? IntentionId.Pasear) as IntentionId;
    if (intention === (ecs.mindStreakIntent[c] ?? IntentionId.Pasear)) {
      ecs.mindStreakCount[c] = Math.min(255, (ecs.mindStreakCount[c] ?? 0) + 1);
    } else {
      ecs.mindStreakIntent[c] = intention;
      ecs.mindStreakCount[c] = 1;
    }

    if ((ecs.mindGoal[c] ?? 0) === LifeGoal.None) {
      adoptGoal(ecs, c, tick);
    } else {
      progressGoal(ecs, c, tick);
    }
  }

  // Relationships cool slowly when people stop meeting. Every 1200 ticks (1 min
  // of real time at 1x) every bond drifts one point toward neutral.
  if (tick % 1200 === 0) {
    const affinity = ecs.affinity;
    for (let a = 0; a < ecs.citizenCount; a++) {
      if ((active[a] ?? 0) === 0) continue;
      for (let b = a + 1; b < ecs.citizenCount; b++) {
        if ((active[b] ?? 0) === 0) continue;
        const i = a * MAX_CITIZENS + b;
        const v = affinity[i] ?? 0;
        if (v > 0) {
          affinity[i] = v - 1;
          affinity[b * MAX_CITIZENS + a] = v - 1;
        } else if (v < 0) {
          affinity[i] = v + 1;
          affinity[b * MAX_CITIZENS + a] = v + 1;
        }
      }
    }
  }
}

/**
 * Adds the local mind's pull to an already-computed intention score table.
 * Called from scoreCitizenIntentions right before the whim roll.
 */
export function applyLocalBias(
  ecs: EcsWorld,
  c: number,
  scores: Float32Array,
  tick: number,
  dayTime: number,
  mayorPlan: TownPlanId,
  friendNear: boolean,
  rivalNear: boolean,
  hasIncompleteSite = false,
): void {
  const role = (ecs.citizenRole[c] ?? RoleId.Recolector) as RoleId;
  const isChild = (ecs.citizenSexAge[c] ?? 0) === SexAge.Child;
  const isNight = dayTime < 0.22 || dayTime > 0.8;
  const day = !isNight && dayTime > 0.2 && dayTime < 0.8;
  const goal = (ecs.mindGoal[c] ?? 0) as LifeGoal;
  const progress = ecs.mindGoalProgress[c] ?? 0;
  const morale = ecs.mindMorale[c] ?? 0;
  const streakCount = ecs.mindStreakCount[c] ?? 0;
  const streakIntent = (ecs.mindStreakIntent[c] ?? IntentionId.Pasear) as IntentionId;

  // 1. Personal arc: a strong, unfinished goal keeps pulling every day.
  if (goal !== LifeGoal.None) {
    const aligned = GOAL_INTENT[goal];
    const pull = 14 + Math.min(10, (100 - progress) * 0.1);
    scores[aligned] = (scores[aligned] ?? 0) + pull;
    // Close to completion? Push harder for the last stretch.
    if (progress >= 78) scores[aligned] = (scores[aligned] ?? 0) + 6;
  }

  // 1b. Communal duty: nobody wanders off while a roof is half raised.
  if (hasIncompleteSite && !isChild) {
    scores[IntentionId.Construir] = (scores[IntentionId.Construir] ?? 0) + (role === RoleId.Constructor ? 16 : 12);
  }

  // 2. Daily routine by trade, so mornings look like mornings.
  if (role === RoleId.Guardia) {
    if (isNight) scores[IntentionId.Patrullar] = (scores[IntentionId.Patrullar] ?? 0) + 12;
    else scores[IntentionId.Patrullar] = (scores[IntentionId.Patrullar] ?? 0) + 5;
  } else if (role === RoleId.Pescador) {
    if (day) scores[IntentionId.Pescar] = (scores[IntentionId.Pescar] ?? 0) + 12;
  } else if (role === RoleId.Cazador) {
    if (day) scores[IntentionId.Cazar] = (scores[IntentionId.Cazar] ?? 0) + 12;
  } else if (role === RoleId.Constructor) {
    if (day) scores[IntentionId.Construir] = (scores[IntentionId.Construir] ?? 0) + 10;
  } else if (role === RoleId.Recolector || role === RoleId.Comerciante || role === RoleId.Alcalde) {
    if (day) scores[IntentionId.Trabajar] = (scores[IntentionId.Trabajar] ?? 0) + 9;
  }
  if (isChild && day) {
    scores[IntentionId.Pasear] = (scores[IntentionId.Pasear] ?? 0) + 9;
    scores[IntentionId.Charlar] = (scores[IntentionId.Charlar] ?? 0) + 4;
  }

  // 3. Boredom: doing the same thing for a whole stretch makes anything else
  //    look better, so villagers visibly change their routine.
  if (streakCount >= 3) {
    const boredom = Math.min(12, streakCount * 2);
    scores[streakIntent] = (scores[streakIntent] ?? 0) - boredom;
    scores[IntentionId.Pasear] = (scores[IntentionId.Pasear] ?? 0) + boredom * 0.55;
    if (!isNight) scores[IntentionId.Charlar] = (scores[IntentionId.Charlar] ?? 0) + boredom * 0.35;
  }

  // 4. Morale colours ambition: happy people celebrate and socialise, low
  //    spirits seek rest and company instead of grinding.
  if (morale > 45) {
    scores[IntentionId.Celebrar] = (scores[IntentionId.Celebrar] ?? 0) + 6;
    scores[IntentionId.Charlar] = (scores[IntentionId.Charlar] ?? 0) + 4;
  } else if (morale < -30) {
    scores[IntentionId.Descansar] = (scores[IntentionId.Descansar] ?? 0) + 7;
    scores[IntentionId.Charlar] = (scores[IntentionId.Charlar] ?? 0) + 4;
    scores[IntentionId.Trabajar] = (scores[IntentionId.Trabajar] ?? 0) - 4;
  }

  // 5. Relationships: friends are worth seeking, rivals worth avoiding.
  if (friendNear && !isNight) {
    scores[IntentionId.Charlar] = (scores[IntentionId.Charlar] ?? 0) + 9;
    if (mayorPlan === TownPlanId.Fiesta) scores[IntentionId.Celebrar] = (scores[IntentionId.Celebrar] ?? 0) + 5;
  }
  if (rivalNear) {
    scores[IntentionId.Charlar] = (scores[IntentionId.Charlar] ?? 0) - 8;
    scores[IntentionId.Pasear] = (scores[IntentionId.Pasear] ?? 0) + 4;
  }

  // 6. Memory: a recent scare keeps guards alert; a recent joy lifts the mood
  //    of the whole village through shared retellings.
  const latest = ecs.memories.getLatestCitizenMemory(c);
  if (latest && tick - latest.tick < 900) {
    if (latest.kind === MemoryKind.WolfAttack || latest.kind === MemoryKind.TribeSkirmish) {
      scores[IntentionId.Patrullar] = (scores[IntentionId.Patrullar] ?? 0) + 8;
      scores[IntentionId.Pelear] = (scores[IntentionId.Pelear] ?? 0) + 5;
    } else if (latest.kind === MemoryKind.Wedding || latest.kind === MemoryKind.Miracle) {
      scores[IntentionId.Celebrar] = (scores[IntentionId.Celebrar] ?? 0) + 7;
    } else if (latest.kind === MemoryKind.Helped) {
      scores[IntentionId.Ayudar] = (scores[IntentionId.Ayudar] ?? 0) + 5;
    }
  }
}

/**
 * Richer autonomous village plan than the original deficit check: food per head,
 * housing queue, defenses, faith and the economy, with emergency overrides.
 */
export function evaluateVillagePlan(
  ecs: EcsWorld,
  foodTotal: number,
  woodTotal: number,
  stoneTotal: number,
  faith: number,
  currentPlan: TownPlanId,
): TownPlanId {
  let activeRaiders = 0;
  for (let r = 0; r < ecs.raiderCount; r++) {
    if ((ecs.raiderActive[r] ?? 0) === 1) activeRaiders++;
  }
  if (activeRaiders > 0) return TownPlanId.Guardia;

  let wolvesNear = 0;
  for (let w = 0; w < ecs.wildlifeCount; w++) {
    if ((ecs.wildActive[w] ?? 0) === 1 && (ecs.wildSpecies[w] ?? 0) === 2) {
      if (Math.hypot(ecs.wildX[w] ?? 0, ecs.wildY[w] ?? 0) < 16) wolvesNear++;
    }
  }
  if (wolvesNear > 0) return TownPlanId.Guardia;

  let adults = 0;
  let homeless = 0;
  let incomplete = 0;
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    if ((ecs.citizenSexAge[c] ?? 0) !== SexAge.Child) adults++;
    if ((ecs.citizenHomeId[c] ?? -1) < 0 && (ecs.citizenSexAge[c] ?? 0) !== SexAge.Child) homeless++;
  }
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldStage[b] ?? 0) < 3) incomplete++;
  }

  const pop = Math.max(1, adults);
  if (foodTotal < pop * 2) return TownPlanId.Pesca;
  if (incomplete > 0 || homeless >= 3) return TownPlanId.Construccion;
  if (homeless >= 1 && woodTotal >= 14 && stoneTotal >= 4) return TownPlanId.Construccion;
  if (faith < 34) return TownPlanId.Fiesta;
  if (currentPlan === TownPlanId.Ninguno) return TownPlanId.Construccion;
  return currentPlan;
}
