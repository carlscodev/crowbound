import { describe, expect, it } from 'vitest';
import {
  BuildingKind,
  ChosenPowerId,
  HeldItemKind,
  MAX_CHOSEN,
  ReligionId,
  ResourceId,
} from '../src/core/constants.ts';
import { SimEngine } from '../src/simulation/simEngine.ts';

describe('Phase 2 Expansion: Religions, Chosen Ones, Raiders, Weapons, Mines, Carriages & Water Physics', () => {
  it('bootstraps Shrine, Smithy, 2 frontier Mines, and a Horse-Drawn Carriage', () => {
    const sim = new SimEngine(149207);
    const snap = sim.buildSnapshot();

    expect(snap.buildings.some((b) => b.kind === BuildingKind.Shrine)).toBe(true);
    expect(snap.buildings.some((b) => b.kind === BuildingKind.Smithy)).toBe(true);
    expect(snap.buildings.filter((b) => b.kind === BuildingKind.MineEntrance).length).toBeGreaterThanOrEqual(2);
    expect(snap.carriages.length).toBeGreaterThanOrEqual(1);
    expect(snap.totalStock[ResourceId.Hierro]).toBeGreaterThan(0);
    expect(snap.faith).toBeGreaterThan(0);
  });

  it('strictly enforces the max 2 Chosen Ones (Elegidos) cap and casts all 4 Faith powers', () => {
    const sim = new SimEngine(149207);

    // Appoint 1st and 2nd Chosen Ones
    const first = sim.toggleChosen(0);
    const second = sim.toggleChosen(1);
    expect(first.ok).toBe(true);
    expect(first.isChosen).toBe(true);
    expect(second.ok).toBe(true);
    expect(second.isChosen).toBe(true);
    expect(sim.buildSnapshot().chosenIds.length).toBe(MAX_CHOSEN);

    // 3rd appointment MUST be rejected cleanly
    const third = sim.toggleChosen(2);
    expect(third.ok).toBe(false);
    expect(third.isChosen).toBe(false);
    expect(sim.buildSnapshot().chosenIds.length).toBe(MAX_CHOSEN);

    // Revoking 1 frees a slot so citizen 2 can be appointed
    const revoke = sim.toggleChosen(1);
    expect(revoke.ok).toBe(true);
    expect(revoke.isChosen).toBe(false);
    const appoint2 = sim.toggleChosen(2);
    expect(appoint2.ok).toBe(true);
    expect(appoint2.isChosen).toBe(true);
    expect(sim.buildSnapshot().chosenIds).toEqual([0, 2]);

    // Give plenty of faith to test all 4 divine powers
    sim.religionState.faith = 95;
    sim.triggerRaid();

    // Hurt citizen 3 slightly to verify DawnHeal heals
    sim.ecs.citizenHealth[3] = 55;
    const healed = sim.castChosenPower(0, ChosenPowerId.DawnHeal);
    expect(healed).toBe(true);
    expect(sim.ecs.citizenHealth[3]).toBeGreaterThan(55);

    const warCry = sim.castChosenPower(0, ChosenPowerId.WarRally);
    expect(warCry).toBe(true);

    const sacredFire = sim.castChosenPower(2, ChosenPowerId.SacredFire);
    expect(sacredFire).toBe(true);

    const blessing = sim.castChosenPower(2, ChosenPowerId.AbundanceBlessing);
    expect(blessing).toBe(true);

    const snap = sim.buildSnapshot();
    expect(snap.fxBursts.length).toBeGreaterThanOrEqual(4);
    expect(snap.faith).toBeLessThan(95);
  });

  it('proclaims settlement religion and shifts citizen devotion deterministically', () => {
    const sim = new SimEngine(149207);
    sim.setSettlementReligion(ReligionId.OrdenDelHierro);
    const snap = sim.buildSnapshot();
    expect(snap.dominantReligion).toBe(ReligionId.OrdenDelHierro);
    const ironFollowers = snap.citizens.filter((c) => c.religion === ReligionId.OrdenDelHierro).length;
    expect(ironFollowers).toBeGreaterThanOrEqual(6);
  });

  it('launches a torch-bearing group mine expedition with horse carriage and delivers iron/stone conserving the ledger', () => {
    const sim = new SimEngine(149207);
    const launched = sim.launchMineExpedition();
    expect(launched).toBe(true);

    const initialSnap = sim.buildSnapshot();
    const torchBearers = initialSnap.citizens.filter((c) => c.hasTorch);
    expect(torchBearers.length).toBeGreaterThanOrEqual(3);
    expect(initialSnap.carriages[0]?.state).toBe(1); // ToMine

    let sawMiningOrReturning = false;
    for (let i = 0; i < 1600; i++) {
      sim.step();
      const cState = sim.ecs.cartState[0] ?? 0;
      if (cState === 2 || cState === 3) {
        sawMiningOrReturning = true;
      }
    }

    expect(sawMiningOrReturning).toBe(true);
    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  });

  it('spawns hostile raiders, equips citizens with visible hand-held items, and creates physical water ripples', () => {
    const sim = new SimEngine(149207);
    const spawned = sim.triggerRaid();
    expect(spawned).toBeGreaterThanOrEqual(2);

    // Find a water coordinate in chunk (0, 0) or adjacent river and splash it
    let waterX = 0;
    let waterY = 0;
    let foundWater = false;
    for (let x = -20; x <= 20 && !foundWater; x++) {
      for (let y = -20; y <= 20 && !foundWater; y++) {
        if (sim.chunks.isWater(x + 0.5, y + 0.5, 0)) {
          waterX = x + 0.5;
          waterY = y + 0.5;
          foundWater = true;
        }
      }
    }
    expect(foundWater).toBe(true);
    sim.spawnWaterSplash(waterX, waterY, 1.3);

    for (let i = 0; i < 240; i++) {
      sim.step();
    }

    const snap = sim.buildSnapshot();
    expect(snap.waterRipples.length).toBeGreaterThanOrEqual(1);
    const holdingVisibleItems = snap.citizens.filter((c) => c.heldItem !== HeldItemKind.None).length;
    expect(holdingVisibleItems).toBeGreaterThanOrEqual(6);

    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  });
});
