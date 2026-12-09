import {
  BuildingKind,
  CHILD_NAMES,
  EmotionId,
  FEMALE_NAMES,
  FxBurstKind,
  HeldItemKind,
  IllnessId,
  IntentionId,
  MALE_NAMES,
  MAX_CITIZENS,
  MemoryKind,
  ReligionId,
  ResourceId,
  RoleId,
  SIM_DT,
  SURNAMES,
  SexAge,
  WATCHTOWER_TIERS,
  WeaponId,
} from '../core/constants.ts';
import type { SeededRng } from '../core/rng.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import type { EcsWorld } from './ecs.ts';

/**
 * Checks whether (wx, wy) sits on a player-built Medieval Bridge so citizens, couples & wagons
 * can cross rivers dry-footed without sinking or blocking!
 */
export function isOnBridge(ecs: EcsWorld, wx: number, wy: number): boolean {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0 || (ecs.bldKind[b] ?? 0) !== BuildingKind.Bridge) continue;
    const dx = wx - (ecs.bldX[b] ?? 0);
    const dy = wy - (ecs.bldY[b] ?? 0);
    if (dx * dx + dy * dy <= 2.35) return true;
  }
  return false;
}

/**
 * Guides the 2 Founding Couples (4 pioneers), their Horse Supply Wagon, Dog & Cat
 * smoothly across the untamed wilderness toward the player's chosen beacon before founding!
 */
export function stepPioneerExpedition(
  ecs: EcsWorld,
  chunks: ChunkManager,
  targetX: number,
  targetY: number,
  tick: number,
): void {
  // Formation offsets so the 2 bonded couples march naturally side-by-side ahead of their supply wagon
  const coupleOffsets: readonly [number, number][] = [
    [-0.95, 0.75], // Couple 1 — Mateo
    [0.15, 0.95],  // Couple 1 — Clara
    [-0.65, -0.55], // Couple 2 — Rodrigo
    [0.65, -0.45],  // Couple 2 — Inés
  ];

  let leadX = targetX;
  let leadY = targetY;

  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    // Swimmers finish the crossing first; the marching formation re-forms on the far bank.
    if ((ecs.citizenSwimming[c] ?? 0) === 1) continue;
    const off = coupleOffsets[c % coupleOffsets.length] ?? [0, 0];
    const tx = targetX + off[0];
    const ty = targetY + off[1];
    const x = ecs.citizenX[c] ?? 0;
    const y = ecs.citizenY[c] ?? 0;
    const dx = tx - x;
    const dy = ty - y;
    const dist = Math.hypot(dx, dy);

    ecs.citizenTargetX[c] = tx;
    ecs.citizenTargetY[c] = ty;
    ecs.citizenIntention[c] = IntentionId.Pasear;
    ecs.citizenEmotion[c] = c % 2 === 0 ? EmotionId.Esperanzado : EmotionId.Alegre;
    // Keep pioneers energetic, well-fed & rested while scouting the valley (100 = full, 0 = depleted!)
    ecs.needHunger[c] = Math.max(86, ecs.needHunger[c] ?? 88);
    ecs.needFatigue[c] = Math.max(88, ecs.needFatigue[c] ?? 90);
    ecs.needWarmth[c] = 88;
    ecs.needSafety[c] = 90;
    ecs.needSocial[c] = 92;

    // Visible pioneer gear in hands: torches for leaders, axes/mallets/spears/supplies!
    ecs.citizenHasTorch[c] = c === 0 || c === 2 ? 1 : 0;
    ecs.citizenHeldItem[c] =
      c === 0
        ? HeldItemKind.Mallet
        : c === 1
          ? HeldItemKind.Food
          : c === 2
            ? HeldItemKind.Spear
            : HeldItemKind.Axe;

    if (dist > 0.22) {
      const speed = 2.45 * SIM_DT;
      const nx = x + (dx / dist) * Math.min(speed, dist);
      const ny = y + (dy / dist) * Math.min(speed, dist);
      if (!chunks.isDeepWater(nx, ny, tick) || isOnBridge(ecs, nx, ny)) {
        ecs.citizenX[c] = nx;
        ecs.citizenY[c] = ny;
        if (chunks.isWater(nx, ny, tick) && !isOnBridge(ecs, nx, ny) && tick % 8 === 0) {
          ecs.spawnWaterRipple(nx, ny, tick, 0.72);
        }
      }
      ecs.citizenFacing[c] = dx >= 0 ? 1 : -1;
      ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + 0.34) % (Math.PI * 2);
    } else {
      // Gentle breathing / looking around while waiting for the player to found or guide further
      ecs.citizenAnimPhase[c] = ((ecs.citizenAnimPhase[c] ?? 0) + 0.04) % (Math.PI * 2);
    }

    if (c === 0) {
      leadX = ecs.citizenX[c] ?? targetX;
      leadY = ecs.citizenY[c] ?? targetY;
    }
  }

  // Pioneer Supply Wagon pulled by Draft Horse follows just behind the two couples!
  for (let k = 0; k < ecs.carriageCount; k++) {
    if ((ecs.cartActive[k] ?? 0) === 0) continue;
    const wx = targetX - 1.85;
    const wy = targetY - 1.35;
    const cx = ecs.cartX[k] ?? 0;
    const cy = ecs.cartY[k] ?? 0;
    const dx = wx - cx;
    const dy = wy - cy;
    const dist = Math.hypot(dx, dy);
    ecs.cartTargetX[k] = wx;
    ecs.cartTargetY[k] = wy;
    ecs.cartCargoQty[k] = 12; // Visibly loaded with founding supplies!

    if (dist > 0.38) {
      const speed = 2.25 * SIM_DT;
      const nx = cx + (dx / dist) * Math.min(speed, dist);
      const ny = cy + (dy / dist) * Math.min(speed, dist);
      if (!chunks.isDeepWater(nx, ny, tick) || isOnBridge(ecs, nx, ny)) {
        ecs.cartX[k] = nx;
        ecs.cartY[k] = ny;
      }
      ecs.cartFacing[k] = dx >= 0 ? 1 : -1;
      ecs.cartWheelPhase[k] = ((ecs.cartWheelPhase[k] ?? 0) + 0.28) % (Math.PI * 2);
      ecs.cartHorsePhase[k] = ((ecs.cartHorsePhase[k] ?? 0) + 0.32) % (Math.PI * 2);
    }
  }

  // Loyal Pioneer Dog & Cat trot playfully beside the founding couples
  for (let p = 0; p < ecs.petCount; p++) {
    if ((ecs.petActive[p] ?? 0) === 0) continue;
    const px = ecs.petX[p] ?? 0;
    const py = ecs.petY[p] ?? 0;
    const ptx = leadX + (p === 0 ? 1.45 : -1.35);
    const pty = leadY + (p === 0 ? 0.55 : -0.95);
    const dx = ptx - px;
    const dy = pty - py;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.35) {
      const speed = 2.65 * SIM_DT;
      const nx = px + (dx / dist) * Math.min(speed, dist);
      const ny = py + (dy / dist) * Math.min(speed, dist);
      if (!chunks.isDeepWater(nx, ny, tick) || isOnBridge(ecs, nx, ny)) {
        ecs.petX[p] = nx;
        ecs.petY[p] = ny;
      }
      ecs.petFacing[p] = dx >= 0 ? 1 : -1;
      ecs.petAnimPhase[p] = ((ecs.petAnimPhase[p] ?? 0) + 0.38) % (Math.PI * 2);
    }
  }
}

/**
 * Steps all new functional medieval buildings:
 * - WheatFarms & Windmills harvest food into TOWN_TREASURY (double-entry balanced!)
 * - Wells & Taverns uplift nearby citizen morale, rest, warmth & social belonging
 * - Watchtowers (N1..N3) fire real 3D ballistic gravity arrows at nearby raiders & wolves!
 */
export interface PowerGridStatus {
  powerGridOnline: boolean;
  powerFuelPct: number;
}

export function stepFunctionalBuildings(
  ecs: EcsWorld,
  ledger: ResourceLedger,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
  powerFuelPct = 0,
  weatherIntensity = 0,
  isHoliday = false,
): PowerGridStatus {
  // 0. Electricity Grid: PowerPlant burns Gasolina to power ElectricLamps & boost productivity!
  let hasPowerPlant = false;
  let nextFuel = powerFuelPct;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.PowerPlant && (ecs.bldStage[b] ?? 0) >= 3) {
      hasPowerPlant = true;
      break;
    }
  }
  if (hasPowerPlant) {
    if (nextFuel > 0) {
      nextFuel = Math.max(0, nextFuel - 0.032);
    }
    if (nextFuel < 28 && tick % 60 === 10) {
      if (ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Gasolina, 1, tick, 'Combustible planta eléctrica')) {
        nextFuel = Math.min(100, nextFuel + 34);
      }
    }
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.PowerPlant) {
        ecs.bldStockQty[b] = Math.round(nextFuel);
      }
    }
  } else {
    nextFuel = 0;
  }
  const powerGridOnline = hasPowerPlant && nextFuel > 1;

  // 1. Progressive Wheat Farms (4 visual stages fed by Water Buckets + Rain!) & Windmills, Tavern, TradeHall, HQ
  if (tick % 80 === 40) {
    const rainWaterBoost = weatherIntensity > 0.45 ? 10 : 3;
    let harvested = 0;
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 0) continue;
      const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
      const bx = ecs.bldX[b] ?? 0;
      const by = ecs.bldY[b] ?? 0;

      if (kind === BuildingKind.WheatFarm) {
        let hasWindmill = false;
        for (let m = 0; m < ecs.buildingCount; m++) {
          if ((ecs.bldActive[m] ?? 0) === 1 && (ecs.bldKind[m] ?? 0) === BuildingKind.Windmill) {
            if (Math.hypot((ecs.bldX[m] ?? 0) - bx, (ecs.bldY[m] ?? 0) - by) <= 9.5) {
              hasWindmill = true;
              break;
            }
          }
        }
        const curProg = ecs.bldProgress[b] ?? 15;
        const nextProg = Math.min(100, curProg + rainWaterBoost + (hasWindmill ? 4 : 0));
        ecs.bldProgress[b] = nextProg;
        ecs.bldStage[b] = nextProg >= 90 ? 3 : nextProg >= 58 ? 2 : nextProg >= 28 ? 1 : 0;

        if (nextProg >= 100) {
          const yieldAmt = hasWindmill ? 8 : 4;
          ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Comida, yieldAmt, tick, 'Cosecha de granja');
          ecs.bldStockQty[b] = Math.min(60, (ecs.bldStockQty[b] ?? 0) + yieldAmt);
          ecs.bldProgress[b] = 18;
          ecs.bldStage[b] = 0;
          harvested += yieldAmt;
        }
      } else if (kind === BuildingKind.Windmill && (ecs.bldStage[b] ?? 0) >= 3 && tick % 320 === 160) {
        ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Comida, 2, tick, 'Molienda de molino');
        harvested += 2;
      } else if (kind === BuildingKind.Tavern && (ecs.bldStage[b] ?? 0) >= 3 && tick % 320 === 160) {
        ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Vino, 2, tick, 'Cosecha de vino en taberna');
      } else if (kind === BuildingKind.TradeHall && (ecs.bldStage[b] ?? 0) >= 3 && tick % 320 === 240) {
        ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Gasolina, 2, tick, 'Trueque regional de gasolina');
        ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Vino, 1, tick, 'Trueque regional de vino');
        ledger.transfer('WORLD_SOURCE', 'MARKET_STALL', ResourceId.Monedas, 6, tick, 'Comercio de la Lonja');
      } else if (kind === BuildingKind.Headquarters && (ecs.bldStage[b] ?? 0) >= 3 && tick % 240 === 120) {
        const hasIronArsenal = (ecs.bldLevel[b] ?? 1) >= 2 || ledger.getBalance('TOWN_TREASURY', ResourceId.Hierro) >= 6;
        for (let c = 0; c < ecs.citizenCount; c++) {
          if ((ecs.citizenActive[c] ?? 0) === 0) continue;
          ecs.needSafety[c] = Math.min(100, (ecs.needSafety[c] ?? 75) + 6);
          if ((ecs.citizenRole[c] ?? 0) === RoleId.Guardia) {
            const desiredWeapon = hasIronArsenal && c % 2 === 0 ? WeaponId.Rifle : WeaponId.Pistol;
            if ((ecs.citizenWeapon[c] ?? 0) < desiredWeapon) {
              ecs.citizenWeapon[c] = desiredWeapon;
            }
          }
        }
      } else if (kind === BuildingKind.Hospital && (ecs.bldStage[b] ?? 0) >= 3 && tick % 80 === 40) {
        let curedAny = false;
        for (let c = 0; c < ecs.citizenCount; c++) {
          if ((ecs.citizenActive[c] ?? 0) === 0) continue;
          const dist = Math.hypot((ecs.citizenX[c] ?? 0) - bx, (ecs.citizenY[c] ?? 0) - by);
          if (dist > 9.5) continue;
          const ill = (ecs.citizenIllness[c] ?? IllnessId.None) as IllnessId;
          const hp = ecs.citizenHealth[c] ?? 100;
          if (ill !== IllnessId.None || hp < 95) {
            ecs.citizenIllness[c] = IllnessId.None;
            ecs.citizenHealth[c] = Math.min(100, hp + (dist < 3.4 ? 32 : 12));
            ecs.needWarmth[c] = Math.min(100, (ecs.needWarmth[c] ?? 75) + 10);
            curedAny = true;
          }
        }
        if (curedAny) {
          audioEvents.push({ kind: 'heal', intensity: 0.52 });
        }
      }
    }
    if (harvested >= 8 && tick % 960 === 160) {
      ecs.addChronicle(tick, day, `Las granjas regadas y molinos cosechan ${harvested} sacos de grano.`, 'positive');
    }
  }

  // 1b. Wealth-Driven Autonomous House Expansion: wealthy citizens upgrade their own homes bigger!
  if (tick % 360 === 180) {
    const thresholds = [0, 42, 88, 150];
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 0 || (ecs.bldKind[b] ?? 0) !== BuildingKind.House || (ecs.bldStage[b] ?? 0) < 3) {
        continue;
      }
      const lvl = ecs.bldLevel[b] ?? 1;
      if (lvl >= 4) continue;
      const owner = ecs.bldOwnerId[b] ?? -1;
      if (owner < 0 || (ecs.citizenActive[owner] ?? 0) === 0) continue;
      const needCoin = thresholds[lvl] ?? 150;
      const ownerCoin = ecs.citizenCoin[owner] ?? 0;
      if (
        ownerCoin >= needCoin &&
        ledger.getBalance('CITIZEN_WALLET', ResourceId.Monedas) >= 12 &&
        ledger.getBalance('TOWN_TREASURY', ResourceId.Madera) >= 6
      ) {
        ledger.transfer('CITIZEN_WALLET', 'WORLD_SINK', ResourceId.Monedas, 12, tick, 'Ampliación personal de hogar');
        ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Madera, 6, tick, 'Madera de ampliación');
        ecs.citizenCoin[owner] = ownerCoin - 12;
        ecs.bldLevel[b] = lvl + 1;
        ecs.spawnFxBurst(FxBurstKind.Abundance, ecs.bldX[b] ?? 0, ecs.bldY[b] ?? 0, tick, 24);
        audioEvents.push({ kind: 'hammer', intensity: 0.75 });
        ecs.addChronicle(
          tick,
          day,
          `${ecs.citizenNames[owner] ?? 'Un vecino'} amplía su casa a Nivel ${lvl + 1} con sus ahorros.`,
          'positive',
        );
        break;
      }
    }
  }

  // 2. Wells, Taverns, Benches & Holiday cheer uplift nearby citizens' rest, warmth, safety & happiness
  if (tick % 100 === 50) {
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 0 || (ecs.bldStage[b] ?? 0) < 3) continue;
      const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
      if (kind !== BuildingKind.Well && kind !== BuildingKind.Tavern && kind !== BuildingKind.Bench) continue;
      const bx = ecs.bldX[b] ?? 0;
      const by = ecs.bldY[b] ?? 0;
      const rad = kind === BuildingKind.Tavern ? 10.0 : kind === BuildingKind.Well ? 7.5 : 3.2;

      for (let c = 0; c < ecs.citizenCount; c++) {
        if ((ecs.citizenActive[c] ?? 0) === 0) continue;
        const d = Math.hypot((ecs.citizenX[c] ?? 0) - bx, (ecs.citizenY[c] ?? 0) - by);
        if (d > rad) continue;
        if (kind === BuildingKind.Well) {
          ecs.needWarmth[c] = Math.min(100, (ecs.needWarmth[c] ?? 75) + 4);
          ecs.needSafety[c] = Math.min(100, (ecs.needSafety[c] ?? 75) + 5);
        } else if (kind === BuildingKind.Bench) {
          ecs.needFatigue[c] = Math.min(100, (ecs.needFatigue[c] ?? 65) + 6);
          ecs.needSocial[c] = Math.min(100, (ecs.needSocial[c] ?? 65) + 6);
        } else {
          ecs.needFatigue[c] = Math.min(100, (ecs.needFatigue[c] ?? 60) + (isHoliday ? 14 : 10));
          ecs.needSocial[c] = Math.min(100, (ecs.needSocial[c] ?? 70) + (isHoliday ? 16 : 10));
          ecs.citizenEmotion[c] = EmotionId.Alegre;
        }
      }
    }
  }

  // 3. Watchtower automatic ballistic defense against Raiders & Wolves!
  if (tick % 24 === 12) {
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 0 || (ecs.bldKind[b] ?? 0) !== BuildingKind.Watchtower) continue;
      const lvl = Math.max(1, Math.min(WATCHTOWER_TIERS.length, ecs.bldLevel[b] ?? 1));
      const spec = WATCHTOWER_TIERS[lvl - 1]!;
      const bx = ecs.bldX[b] ?? 0;
      const by = ecs.bldY[b] ?? 0;

      // Priority 1: Hostile Raiders
      let targetX = 0;
      let targetY = 0;
      let targetKind: 'raider' | 'wolf' | 'none' = 'none';
      let targetIdx = -1;
      let bestDist = spec.range;

      for (let r = 0; r < ecs.raiderCount; r++) {
        if ((ecs.raiderActive[r] ?? 0) === 0) continue;
        const d = Math.hypot((ecs.raiderX[r] ?? 0) - bx, (ecs.raiderY[r] ?? 0) - by);
        if (d < bestDist) {
          bestDist = d;
          targetKind = 'raider';
          targetIdx = r;
          targetX = ecs.raiderX[r] ?? bx;
          targetY = ecs.raiderY[r] ?? by;
        }
      }

      // Priority 2: Wolves prowling near village
      if (targetKind === 'none') {
        for (let w = 0; w < ecs.wildlifeCount; w++) {
          if ((ecs.wildActive[w] ?? 0) === 0 || (ecs.wildSpecies[w] ?? 0) !== 2) continue;
          const d = Math.hypot((ecs.wildX[w] ?? 0) - bx, (ecs.wildY[w] ?? 0) - by);
          if (d < bestDist) {
            bestDist = d;
            targetKind = 'wolf';
            targetIdx = w;
            targetX = ecs.wildX[w] ?? bx;
            targetY = ecs.wildY[w] ?? by;
          }
        }
      }

      if (targetKind !== 'none' && targetIdx >= 0) {
        const dx = targetX - bx;
        const dy = targetY - by;
        const d = Math.max(0.2, Math.hypot(dx, dy));
        const speed = 13.5;
        const flightTime = d / speed;
        const vz = Math.max(2.2, (0.5 * 9.81 * flightTime) - 2.2 / Math.max(0.25, flightTime));
        ecs.spawnProjectile(bx, by, (dx / d) * speed, (dy / d) * speed, 0, Math.ceil(flightTime * 20) + 2, 2.75, vz);
        audioEvents.push({ kind: 'clash', intensity: 0.45 });

        if (targetKind === 'raider') {
          const nextHp = (ecs.raiderHealth[targetIdx] ?? 100) - spec.damage;
          ecs.raiderHealth[targetIdx] = nextHp;
          if (nextHp <= 0) {
            ecs.raiderActive[targetIdx] = 0;
            ecs.spawnFxBurst(FxBurstKind.Clash, targetX, targetY, tick, 20);
            ecs.addChronicle(tick, day, `La ${spec.name} abate a un saqueador en la frontera.`, 'positive');
          }
        } else {
          const nextHp = (ecs.wildHealth[targetIdx] ?? 65) - spec.damage;
          ecs.wildHealth[targetIdx] = nextHp;
          if (nextHp <= 0) {
            ecs.wildActive[targetIdx] = 0;
            ecs.spawnFxBurst(FxBurstKind.Clash, targetX, targetY, tick, 16);
          }
        }
      }
    }
  }
  return { powerGridOnline, powerFuelPct: nextFuel };
}

/**
 * Organic Population Growth from the 2 Founding Couples:
 * - Couples with homes & food raise children (Aprendices)
 * - Growing villages with free housing / Tavern / Market attract new Frontier Settlers!
 */
export function stepOrganicPopulationGrowth(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  rng: SeededRng,
  tick: number,
  day: number,
  settlementX: number,
  settlementY: number,
  audioEvents: AudioCue[],
): void {
  if (tick % 200 !== 100) return;

  let activePop = 0;
  let childCount = 0;
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 1) {
      activePop++;
      if ((ecs.citizenSexAge[c] ?? 0) === SexAge.Child) childCount++;
    }
  }
  if (activePop >= Math.min(64, MAX_CITIZENS - 2)) return;

  // Compute village housing capacity & prestige
  let housingCap = 10; // Open pioneer camp comfortably shelters the first wave of settlers under canvas & lean-tos
  let freeHouseId = -1;
  let hasTavern = false;
  let hasMarket = false;

  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0 || (ecs.bldStage[b] ?? 0) < 3) continue;
    const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
    if (kind === BuildingKind.House) {
      const lvl = Math.max(1, Math.min(4, ecs.bldLevel[b] ?? 1));
      const cap = lvl === 4 ? 6 : lvl === 3 ? 4 : lvl === 2 ? 3 : 2;
      housingCap += cap;
      if (freeHouseId < 0 && (ecs.bldOccupants[b] ?? 0) < cap) {
        freeHouseId = b;
      }
    } else if (kind === BuildingKind.TownHall) {
      housingCap += Math.max(1, ecs.bldLevel[b] ?? 1) * 2;
    } else if (kind === BuildingKind.Tavern) {
      hasTavern = true;
      housingCap += 2;
    } else if (kind === BuildingKind.MarketStall) {
      hasMarket = true;
    }
  }

  const totalFood =
    ledger.getBalance('TOWN_TREASURY', ResourceId.Comida) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Carne) +
    ledger.getBalance('TOWN_TREASURY', ResourceId.Pescado) +
    ledger.getBalance('MARKET_STALL', ResourceId.Comida);

  if (totalFood < 8) return;

  // Assign homeless pioneers into newly built homes immediately!
  if (freeHouseId >= 0) {
    for (let c = 0; c < ecs.citizenCount; c++) {
      if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenHomeId[c] ?? -1) < 0) {
        ecs.citizenHomeId[c] = freeHouseId;
        ecs.bldOccupants[freeHouseId] = (ecs.bldOccupants[freeHouseId] ?? 0) + 1;
        break;
      }
    }
  }

  if (activePop >= housingCap) return;

  // Path 1: Birth of a child from one of the bonded couples!
  if (freeHouseId >= 0 && childCount < Math.max(2, Math.floor(activePop * 0.25)) && rng.next() < 0.55) {
    const childName = CHILD_NAMES[(activePop + tick) % CHILD_NAMES.length] ?? 'Alba';
    const surname = SURNAMES[(freeHouseId + activePop) % SURNAMES.length] ?? 'del Valle';
    const hx = ecs.bldX[freeHouseId] ?? settlementX;
    const hy = ecs.bldY[freeHouseId] ?? settlementY;
    const cid = ecs.spawnCitizen({
      name: `${childName} ${surname}`,
      sexAge: SexAge.Child,
      role: RoleId.Aprendiz,
      x: hx + 0.6,
      y: hy + 0.8,
      coin: 4,
      brave: rng.int(40, 88),
      diligent: rng.int(45, 92),
      sociable: rng.int(50, 95),
      frugal: rng.int(35, 85),
      religion: (activePop % 3) as ReligionId,
      rngSeed: rng.int(1, 0x7fffffff),
    });
    if (cid >= 0) {
      ecs.citizenHomeId[cid] = freeHouseId;
      ecs.bldOccupants[freeHouseId] = (ecs.bldOccupants[freeHouseId] ?? 0) + 1;
      ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Monedas, 4, tick, 'Nacimiento en la aldea');
      ecs.spawnFxBurst(FxBurstKind.DawnHeal, hx, hy, tick, 28);
      audioEvents.push({ kind: 'bell', intensity: 0.65 });
      ecs.addChronicle(tick, day, `Nace ${childName} ${surname} en el hogar de la aldea.`, 'positive');
    }
    return;
  }

  // Path 2: Frontier settlers arrive in small groups attracted by the camp, houses, Tavern, or Market!
  const arriveChance = hasTavern ? 0.97 : hasMarket ? 0.9 : 0.8;
  if (rng.next() > arriveChance) return;

  const groupSize = activePop < 14 ? 2 : 1;
  for (let g = 0; g < groupSize && activePop + g < Math.min(64, MAX_CITIZENS - 2); g++) {
    spawnArrivingSettler(ecs, chunks, ledger, rng, tick, day, settlementX, settlementY, freeHouseId, activePop + g, audioEvents);
  }
}

/**
 * Lets the player summon a fresh working couple (+2 active adult pioneers) into the village
 * anytime using a closed-loop provision transfer (6 Comida + 8 Monedas).
 */
export function summonSettlerCouple(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  rng: SeededRng,
  tick: number,
  day: number,
  settlementX: number,
  settlementY: number,
  audioEvents: AudioCue[],
): boolean {
  let activePop = 0;
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 1) activePop++;
  }
  if (activePop >= Math.min(64, MAX_CITIZENS - 2)) return false;

  const foodAvail = ledger.getBalance('TOWN_TREASURY', ResourceId.Comida);
  const coinAvail = ledger.getBalance('TOWN_TREASURY', ResourceId.Monedas);
  if (foodAvail < 6 || coinAvail < 8) return false;

  ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Comida, 6, tick, 'Provisiones para nuevos colonos');
  ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Monedas, 8, tick, 'Llamado de colonos');

  let freeHouseId = -1;
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.House && (ecs.bldStage[b] ?? 0) >= 3) {
      const cap = (ecs.bldLevel[b] ?? 1) >= 4 ? 6 : (ecs.bldLevel[b] ?? 1) === 3 ? 4 : 3;
      if ((ecs.bldOccupants[b] ?? 0) < cap) {
        freeHouseId = b;
        break;
      }
    }
  }

  const c1 = spawnArrivingSettler(ecs, chunks, ledger, rng, tick, day, settlementX, settlementY, freeHouseId, activePop, audioEvents);
  const c2 = spawnArrivingSettler(ecs, chunks, ledger, rng, tick, day, settlementX, settlementY, freeHouseId, activePop + 1, audioEvents);
  if (c1 >= 0 && c2 >= 0) {
    ecs.citizenSpouseId[c1] = c2;
    ecs.citizenSpouseId[c2] = c1;
    ecs.adjustAffinity(c1, c2, 76);
  }
  return c1 >= 0 || c2 >= 0;
}

function spawnArrivingSettler(
  ecs: EcsWorld,
  chunks: ChunkManager,
  ledger: ResourceLedger,
  rng: SeededRng,
  tick: number,
  day: number,
  settlementX: number,
  settlementY: number,
  freeHouseId: number,
  activePop: number,
  audioEvents: AudioCue[],
): number {
  // Pick a dry spawn point on the SAME side of any river as the settlement (zero marooned settlers!)
  const baseAngle = rng.range(0, Math.PI * 2);
  let sx = settlementX - 3.5;
  let sy = settlementY + 3.5;
  for (let attempt = 0; attempt < 12; attempt++) {
    const a = baseAngle + (attempt * Math.PI * 2) / 12;
    const cx = settlementX + Math.cos(a) * 13.5;
    const cy = settlementY + Math.sin(a) * 13.5;
    if (!chunks.isWalkable(cx, cy, tick)) continue;
    let crossesWater = false;
    for (let s = 1; s <= 12; s++) {
      const f = s / 13;
      if (chunks.isWater(settlementX + (cx - settlementX) * f, settlementY + (cy - settlementY) * f, tick)) {
        crossesWater = true;
        break;
      }
    }
    if (!crossesWater) {
      sx = cx;
      sy = cy;
      break;
    }
  }
  if (!chunks.isWalkable(sx, sy, tick)) {
    sx = settlementX;
    sy = settlementY + 2.2;
  }

  const isWoman = activePop % 2 === 1;
  const firstName = isWoman
    ? (FEMALE_NAMES[(activePop + day) % FEMALE_NAMES.length] ?? 'Clara')
    : (MALE_NAMES[(activePop + day) % MALE_NAMES.length] ?? 'Mateo');
  const surname = SURNAMES[(activePop * 3 + day) % SURNAMES.length] ?? 'Ribera';

  const neededRoles: readonly RoleId[] = [
    RoleId.Constructor,
    RoleId.Recolector,
    RoleId.Guardia,
    RoleId.Cazador,
    RoleId.Pescador,
    RoleId.Comerciante,
  ];
  const role = neededRoles[activePop % neededRoles.length] ?? RoleId.Recolector;
  const startCoin = 10;

  const cid = ecs.spawnCitizen({
    name: `${firstName} ${surname}`,
    sexAge: isWoman ? SexAge.Woman : SexAge.Man,
    role,
    x: sx,
    y: sy,
    coin: startCoin,
    brave: rng.int(40, 92),
    diligent: rng.int(48, 95),
    sociable: rng.int(42, 92),
    frugal: rng.int(35, 86),
    religion: (activePop % 3) as ReligionId,
    rngSeed: rng.int(1, 0x7fffffff),
  });

  if (cid >= 0) {
    ecs.citizenTargetX[cid] = settlementX;
    ecs.citizenTargetY[cid] = settlementY;
    if (role === RoleId.Guardia) ecs.citizenWeapon[cid] = WeaponId.Spear;
    else if (role === RoleId.Cazador) ecs.citizenWeapon[cid] = WeaponId.Bow;
    if (freeHouseId >= 0) {
      ecs.citizenHomeId[cid] = freeHouseId;
      ecs.bldOccupants[freeHouseId] = (ecs.bldOccupants[freeHouseId] ?? 0) + 1;
    }
    ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Monedas, startCoin, tick, 'Llegada de nuevo colono');
    ecs.memories.addCitizenMemory(cid, tick, MemoryKind.ScoutDiscovery, -1, 6, 1);
    ecs.spawnFxBurst(FxBurstKind.Abundance, sx, sy, tick, 24);
    audioEvents.push({ kind: 'bell', intensity: 0.55 });
    ecs.addChronicle(tick, day, `${firstName} ${surname} llega al valle para unirse a la aldea.`, 'positive');
  }
  return cid;
}
