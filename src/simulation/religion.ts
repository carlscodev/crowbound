import {
  BuildingKind,
  CHOSEN_POWERS,
  ChosenPowerId,
  FxBurstKind,
  IntentionId,
  MAX_CHOSEN,
  MemoryKind,
  RELIGIONS,
  ReligionId,
  ResourceId,
  RoleId,
  TheaterKind,
  WEAPON_FORGE_IRON,
  WEAPON_FORGE_WOOD,
  WeaponId,
} from '../core/constants.ts';
import type { AudioCue } from '../core/types.ts';
import type { ResourceLedger } from '../economy/ledger.ts';
import type { EcsWorld } from './ecs.ts';

export interface ReligionState {
  faith: number;
  dominantReligion: ReligionId;
}

export function getChosenCitizenIds(ecs: EcsWorld): number[] {
  const out: number[] = [];
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 1 && (ecs.citizenChosen[c] ?? 0) === 1) {
      out.push(c);
    }
  }
  return out;
}

export function getReligionCounts(ecs: EcsWorld): [number, number, number] {
  const counts: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    const rel = (ecs.citizenReligion[c] ?? 0) as ReligionId;
    counts[rel] = (counts[rel] ?? 0) + 1;
  }
  return counts;
}

/**
 * Player appoints or revokes a Chosen One (Elegido).
 * Enforces strict cap: at most MAX_CHOSEN (2) Elegidos active simultaneously.
 */
export function toggleChosenCitizen(
  ecs: EcsWorld,
  citizenId: number,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
): { ok: boolean; isChosen: boolean; reason?: string } {
  if (citizenId < 0 || citizenId >= ecs.citizenCount || (ecs.citizenActive[citizenId] ?? 0) === 0) {
    return { ok: false, isChosen: false, reason: 'Aldeano no disponible.' };
  }

  const currentlyChosen = (ecs.citizenChosen[citizenId] ?? 0) === 1;
  const name = ecs.citizenNames[citizenId] ?? 'Aldeano';

  if (currentlyChosen) {
    ecs.citizenChosen[citizenId] = 0;
    if ((ecs.citizenWeapon[citizenId] ?? 0) === WeaponId.SacredStaff) {
      ecs.citizenWeapon[citizenId] = WeaponId.None;
    }
    ecs.addChronicle(tick, day, `${name} depone el manto de Elegido.`, 'neutral');
    return { ok: true, isChosen: false };
  }

  const existing = getChosenCitizenIds(ecs);
  if (existing.length >= MAX_CHOSEN) {
    return { ok: false, isChosen: false, reason: 'Solo puede haber hasta 2 Elegidos a la vez.' };
  }

  ecs.citizenChosen[citizenId] = 1;
  ecs.citizenWeapon[citizenId] = WeaponId.SacredStaff;
  ecs.citizenHasTorch[citizenId] = 1;
  ecs.citizenHealth[citizenId] = 100;
  ecs.needSafety[citizenId] = 100;
  ecs.memories.addCitizenMemory(citizenId, tick, MemoryKind.ChosenAppointed, -1, 10, 1);

  for (let c = 0; c < ecs.citizenCount; c++) {
    if (c !== citizenId && (ecs.citizenActive[c] ?? 0) === 1) {
      ecs.memories.addCitizenMemory(c, tick, MemoryKind.ChosenAppointed, citizenId, 6, 1);
      ecs.adjustAffinity(c, citizenId, 14);
    }
  }

  ecs.spawnFxBurst(FxBurstKind.DawnHeal, ecs.citizenX[citizenId] ?? 0, ecs.citizenY[citizenId] ?? 0, tick, 55);
  ecs.addChronicle(tick, day, `${name} ha sido consagrado como Elegido al mando de la villa.`, 'positive');
  audioEvents.push({ kind: 'miracle', intensity: 0.9 });
  return { ok: true, isChosen: true };
}

/**
 * Executes one of the 4 active powers of a player-appointed Elegido, consuming accumulated Faith.
 */
export function castChosenPower(
  ecs: EcsWorld,
  ledger: ResourceLedger,
  state: ReligionState,
  citizenId: number,
  power: ChosenPowerId,
  tick: number,
  day: number,
  audioEvents: AudioCue[],
  onLaunchExpedition: () => void,
): boolean {
  if (citizenId < 0 || citizenId >= ecs.citizenCount || (ecs.citizenActive[citizenId] ?? 0) === 0) return false;
  if ((ecs.citizenChosen[citizenId] ?? 0) !== 1) return false;

  const spec = CHOSEN_POWERS.find((p) => p.id === power);
  if (!spec || state.faith < spec.costFaith) return false;

  state.faith = Math.max(0, state.faith - spec.costFaith);
  const cx = ecs.citizenX[citizenId] ?? 0;
  const cy = ecs.citizenY[citizenId] ?? 0;
  const name = ecs.citizenNames[citizenId] ?? 'El Elegido';

  ecs.citizenActionSwing[citizenId] = 1.0;
  ecs.startTheater(TheaterKind.Miracle, cx, cy, citizenId, -1, tick, 70);
  audioEvents.push({ kind: 'miracle', intensity: 1.0 });

  if (power === ChosenPowerId.DawnHeal) {
    ecs.spawnFxBurst(FxBurstKind.DawnHeal, cx, cy, tick, 65);
    for (let c = 0; c < ecs.citizenCount; c++) {
      if ((ecs.citizenActive[c] ?? 0) === 0) continue;
      if (Math.hypot((ecs.citizenX[c] ?? 0) - cx, (ecs.citizenY[c] ?? 0) - cy) <= 16) {
        ecs.citizenHealth[c] = 100;
        ecs.needHunger[c] = Math.min(100, (ecs.needHunger[c] ?? 50) + 45);
        ecs.needFatigue[c] = Math.min(100, (ecs.needFatigue[c] ?? 50) + 45);
        ecs.needWarmth[c] = 100;
        ecs.memories.addCitizenMemory(c, tick, MemoryKind.Miracle, citizenId, 9, power);
      }
    }
    ecs.addChronicle(tick, day, `${name} invocó la Sanación del Alba sobre la aldea.`, 'positive');
    return true;
  }

  if (power === ChosenPowerId.WarRally) {
    ecs.spawnFxBurst(FxBurstKind.WarRally, cx, cy, tick, 60);
    for (let c = 0; c < ecs.citizenCount; c++) {
      if ((ecs.citizenActive[c] ?? 0) === 0) continue;
      ecs.needSafety[c] = 100;
      const role = (ecs.citizenRole[c] ?? 0) as RoleId;
      if (role === RoleId.Guardia || role === RoleId.Cazador || (ecs.traitBrave[c] ?? 0) > 58) {
        ecs.citizenTargetX[c] = cx + ((c % 3) - 1) * 1.6;
        ecs.citizenTargetY[c] = cy + ((c % 2) - 0.5) * 1.6;
        ecs.citizenIntention[c] = IntentionId.Patrullar;
        ecs.citizenHasTorch[c] = 1;
        // Equip forged sword if iron exists in treasury
        if (
          (ecs.citizenWeapon[c] ?? 0) < WeaponId.Spear &&
          ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Hierro, 2, tick, 'Forja de guerra del Elegido')
        ) {
          ecs.citizenWeapon[c] = WeaponId.Sword;
          ecs.memories.addCitizenMemory(c, tick, MemoryKind.WeaponForged, citizenId, 6, WeaponId.Sword);
        }
      }
      ecs.memories.addCitizenMemory(c, tick, MemoryKind.Miracle, citizenId, 7, power);
    }
    ecs.addChronicle(tick, day, `${name} alzó el Llamado de Guerra reuniendo a los defensores.`, 'positive');
    return true;
  }

  if (power === ChosenPowerId.SacredFire) {
    ecs.spawnFxBurst(FxBurstKind.SacredFire, cx, cy, tick, 70);
    let struck = 0;
    // Physical knockback + fire damage to nearby raiders
    for (let r = 0; r < ecs.raiderCount; r++) {
      if ((ecs.raiderActive[r] ?? 0) === 0) continue;
      const rx = ecs.raiderX[r] ?? 0;
      const ry = ecs.raiderY[r] ?? 0;
      const d = Math.hypot(rx - cx, ry - cy);
      if (d <= 15) {
        struck++;
        ecs.raiderHealth[r] = (ecs.raiderHealth[r] ?? 80) - 55;
        const ang = Math.atan2(ry - cy, rx - cx);
        ecs.raiderVx[r] = Math.cos(ang) * 7.5;
        ecs.raiderVy[r] = Math.sin(ang) * 7.5;
        ecs.raiderState[r] = 3; // Flee in terror
        ecs.spawnProjectile(cx, cy, Math.cos(ang) * 10, Math.sin(ang) * 10, 1, 20);
        if ((ecs.raiderHealth[r] ?? 0) <= 0) {
          ecs.raiderActive[r] = 0;
        }
      }
    }
    // Repel nearby wolves
    for (let w = 0; w < ecs.wildlifeCount; w++) {
      if ((ecs.wildActive[w] ?? 0) === 0 || (ecs.wildSpecies[w] ?? 0) !== 2) continue;
      const wx = ecs.wildX[w] ?? 0;
      const wy = ecs.wildY[w] ?? 0;
      const d = Math.hypot(wx - cx, wy - cy);
      if (d <= 14) {
        struck++;
        ecs.wildHealth[w] = (ecs.wildHealth[w] ?? 60) - 42;
        const ang = Math.atan2(wy - cy, wx - cx);
        ecs.wildTargetX[w] = wx + Math.cos(ang) * 14;
        ecs.wildTargetY[w] = wy + Math.sin(ang) * 14;
        ecs.wildState[w] = 1;
        if ((ecs.wildHealth[w] ?? 0) <= 0) ecs.wildActive[w] = 0;
      }
    }
    ecs.addChronicle(
      tick,
      day,
      struck > 0
        ? `${name} desató Fuego Sagrado y dispersó a ${struck} amenazas.`
        : `${name} iluminó el valle con una llamarada de Fuego Sagrado.`,
      'positive',
    );
    return true;
  }

  // AbundanceBlessing
  ecs.spawnFxBurst(FxBurstKind.Abundance, cx, cy, tick, 65);
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldStage[b] ?? 0) < 3) {
      const next = Math.min(100, (ecs.bldProgress[b] ?? 0) + 45);
      ecs.bldProgress[b] = next;
      ecs.bldStage[b] = next >= 100 ? 3 : next >= 66 ? 2 : 1;
    }
  }
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 1) {
      ecs.needSocial[c] = Math.min(100, (ecs.needSocial[c] ?? 60) + 25);
      ecs.memories.addCitizenMemory(c, tick, MemoryKind.Miracle, citizenId, 8, power);
    }
  }
  onLaunchExpedition();
  ecs.addChronicle(tick, day, `${name} derramó la Bendición de Obra e impulsó una expedición.`, 'positive');
  return true;
}

/**
 * Periodic religion rituals, Faith accumulation, Chosen aura inspiration, and Blacksmith weapon forging.
 */
export function stepReligionAndSmithing(
  ecs: EcsWorld,
  ledger: ResourceLedger,
  state: ReligionState,
  tick: number,
  day: number,
  dayTime: number,
): void {
  // Chosen Ones passively inspire nearby citizens and generate small steady Faith
  if (tick % 40 === 0) {
    const chosenIds = getChosenCitizenIds(ecs);
    if (chosenIds.length > 0) {
      state.faith = Math.min(200, state.faith + chosenIds.length * 0.65);
      for (const cid of chosenIds) {
        const cx = ecs.citizenX[cid] ?? 0;
        const cy = ecs.citizenY[cid] ?? 0;
        for (let other = 0; other < ecs.citizenCount; other++) {
          if (other === cid || (ecs.citizenActive[other] ?? 0) === 0) continue;
          if (Math.hypot((ecs.citizenX[other] ?? 0) - cx, (ecs.citizenY[other] ?? 0) - cy) < 7.5) {
            ecs.needSafety[other] = Math.min(100, (ecs.needSafety[other] ?? 70) + 2.2);
            ecs.needSocial[other] = Math.min(100, (ecs.needSocial[other] ?? 70) + 1.5);
          }
        }
      }
    }
  }

  // Shrine prayers & emergent faith rituals around dusk/dawn
  if (tick % 160 === 0) {
    let shrineX = 0;
    let shrineY = 0;
    let hasShrine = false;
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 1 && (ecs.bldKind[b] ?? 0) === BuildingKind.Shrine) {
        shrineX = ecs.bldX[b] ?? 0;
        shrineY = ecs.bldY[b] ?? 0;
        hasShrine = true;
        break;
      }
    }

    if (hasShrine) {
      const counts = getReligionCounts(ecs);
      let dom = ReligionId.CultoDelAlba;
      if (counts[1] > counts[dom]) dom = ReligionId.SendaDelRoble;
      if (counts[2] > counts[dom]) dom = ReligionId.OrdenDelHierro;
      state.dominantReligion = dom;

      const isPrayerHour = (dayTime > 0.24 && dayTime < 0.34) || (dayTime > 0.72 && dayTime < 0.84);
      state.faith = Math.min(200, state.faith + (isPrayerHour ? 3.5 : 1.4));

      // Occasionally host a visible prayer theater at the Shrine
      if (isPrayerHour) {
        for (let c = 0; c < ecs.citizenCount; c++) {
          if ((ecs.citizenActive[c] ?? 0) === 0) continue;
          if (Math.hypot((ecs.citizenX[c] ?? 0) - shrineX, (ecs.citizenY[c] ?? 0) - shrineY) < 6.5) {
            ecs.startTheater(TheaterKind.Prayer, shrineX, shrineY, c, -1, tick, 65);
            ecs.memories.addCitizenMemory(c, tick, MemoryKind.FaithRitual, -1, 5, dom);
            // Dominant faith subtle blessing
            if (dom === ReligionId.CultoDelAlba) {
              ecs.citizenHealth[c] = Math.min(100, (ecs.citizenHealth[c] ?? 90) + 8);
            } else if (dom === ReligionId.OrdenDelHierro) {
              ecs.needSafety[c] = Math.min(100, (ecs.needSafety[c] ?? 80) + 10);
            } else {
              ecs.needWarmth[c] = Math.min(100, (ecs.needWarmth[c] ?? 80) + 10);
            }
            break;
          }
        }
      }
    }
  }

  // Autonomous Blacksmith Weapon Forging from mined Hierro + Madera (closed-loop)
  if (tick > 0 && tick % 300 === 0) {
    if (
      ledger.getBalance('TOWN_TREASURY', ResourceId.Hierro) >= WEAPON_FORGE_IRON &&
      ledger.getBalance('TOWN_TREASURY', ResourceId.Madera) >= WEAPON_FORGE_WOOD
    ) {
      // Find unarmed guard, hunter, or brave adult
      for (let c = 0; c < ecs.citizenCount; c++) {
        if ((ecs.citizenActive[c] ?? 0) === 0) continue;
        const curWeapon = (ecs.citizenWeapon[c] ?? WeaponId.None) as WeaponId;
        const role = (ecs.citizenRole[c] ?? 0) as RoleId;
        if (role === RoleId.Aprendiz || (ecs.citizenChosen[c] ?? 0) === 1) continue;

        let targetWeapon: WeaponId | null = null;
        if (role === RoleId.Guardia && curWeapon !== WeaponId.Sword) targetWeapon = WeaponId.Sword;
        else if (role === RoleId.Cazador && curWeapon !== WeaponId.Bow) targetWeapon = WeaponId.Bow;
        else if (curWeapon <= WeaponId.Club && (ecs.traitBrave[c] ?? 50) >= 60) targetWeapon = WeaponId.Spear;

        if (targetWeapon !== null) {
          ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Hierro, WEAPON_FORGE_IRON, tick, 'Forja de arma');
          ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Madera, WEAPON_FORGE_WOOD, tick, 'Empuñadura de arma');
          ecs.citizenWeapon[c] = targetWeapon;
          ecs.memories.addCitizenMemory(c, tick, MemoryKind.WeaponForged, -1, 6, targetWeapon);
          ecs.addChronicle(
            tick,
            day,
            `La herrería forjó armamento de hierro para ${ecs.citizenNames[c] ?? 'un defensor'}.`,
            'positive',
          );
          break;
        }
      }
    }
  }
}

export function proclaimSettlementReligion(
  ecs: EcsWorld,
  state: ReligionState,
  religion: ReligionId,
  tick: number,
  day: number,
): void {
  state.dominantReligion = religion;
  for (let c = 0; c < ecs.citizenCount; c++) {
    if ((ecs.citizenActive[c] ?? 0) === 0) continue;
    // Citizens convert organically with probability weighted by social affinity / openness (not robotic 100%)
    if ((c + tick) % 3 !== 0 || (ecs.citizenChosen[c] ?? 0) === 1) {
      ecs.citizenReligion[c] = religion;
      ecs.memories.addCitizenMemory(c, tick, MemoryKind.FaithRitual, -1, 4, religion);
    }
  }
  ecs.addChronicle(
    tick,
    day,
    `El Santuario consagra la doctrina de ${RELIGIONS[religion]}.`,
    'positive',
  );
}
