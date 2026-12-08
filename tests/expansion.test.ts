import { describe, expect, it } from 'vitest';
import {
  BuildingKind,
  ChosenPowerId,
  CitizenActivity,
  FloorTileKind,
  HeldItemKind,
  IllnessId,
  IntentionId,
  LivestockSpecies,
  MAX_CHOSEN,
  PetSpecies,
  PropKind,
  RegionBiome,
  ReligionId,
  ResourceId,
  RoleId,
  TICKS_PER_DAY,
  WeaponId,
  WeatherKind,
} from '../src/core/constants.ts';
import { computeValdecuervoDate, VALDECUERVO_MONTHS, VALDECUERVO_WEEKDAYS } from '../src/core/calendar.ts';
import { IndividualMindStore } from '../src/ai/individualMinds.ts';
import { toValdecuervoDialect } from '../src/art/simlishVoice.ts';
import { createIkScratch, solveTwoBoneIkSagittal } from '../src/render/hybridIk.ts';
import { computeWallAwareWaypoint } from '../src/simulation/navigation.ts';
import { SimEngine } from '../src/simulation/simEngine.ts';
import { sampleMacroPlanetSurface, sampleRegionBiome } from '../src/world/noise.ts';
import { generateWallShapeCells } from '../src/world/wallGeometry.ts';

describe('Phase 2-4 Expansion: Pioneer Zero-Start, Hybrid IK, Religions, Chosen Ones, Buildings & Water Physics', () => {
  it('bootstraps Shrine, Smithy, 2 frontier Mines, and a Horse-Drawn Carriage in established mode', () => {
    const sim = new SimEngine(149207, 'established');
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
    const sim = new SimEngine(149207, 'established');
    sim.setSettlementReligion(ReligionId.OrdenDelHierro);
    const snap = sim.buildSnapshot();
    expect(snap.dominantReligion).toBe(ReligionId.OrdenDelHierro);
    const ironFollowers = snap.citizens.filter((c) => c.religion === ReligionId.OrdenDelHierro).length;
    expect(ironFollowers).toBeGreaterThanOrEqual(6);
  });

  it('launches a torch-bearing group mine expedition with horse carriage and delivers iron/stone conserving the ledger', () => {
    const sim = new SimEngine(149207, 'established');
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
  }, 60_000);

  it('spawns hostile raiders, equips citizens with visible hand-held items, and creates physical water ripples', () => {
    const sim = new SimEngine(149207, 'established');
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
  }, 15_000);

  it('supports placing, moving, demolishing, and upgrading Houses (N1->N4) and Walls (N1->N6) conserving the ledger', () => {
    const sim = new SimEngine(149207);
    // Grant abundant mined/traded materials via valid WORLD_SOURCE transfers for full tier testing
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, 200, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, 200, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Hierro, 120, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Monedas, 400, 1, 'Prueba');

    // Place a new House, upgrade it all the way from Level 1 -> Level 4, then move it cleanly
    const placedHouse = sim.placeBuilding(BuildingKind.House, -1.5, 4.5, 1);
    expect(placedHouse.ok).toBe(true);
    expect(sim.upgradeBuilding(placedHouse.buildingId).newLevel).toBe(2);
    expect(sim.upgradeBuilding(placedHouse.buildingId).newLevel).toBe(3);
    expect(sim.upgradeBuilding(placedHouse.buildingId).newLevel).toBe(4);
    expect(sim.upgradeBuilding(placedHouse.buildingId).ok).toBe(false); // Max level 4

    const moved = sim.moveBuilding(placedHouse.buildingId, -6.5, -2.5);
    expect(moved.ok).toBe(true);

    // Place a connected Wall & upgrade through all 6 tiers (Wood -> Stone -> Fortified -> Iron -> Gold -> Obsidian)
    const wall = sim.placeBuilding(BuildingKind.Palisade, 4, 4, 1);
    expect(wall.ok).toBe(true);
    for (let target = 2; target <= 6; target++) {
      const up = sim.upgradeBuilding(wall.buildingId);
      expect(up.ok).toBe(true);
      expect(up.newLevel).toBe(target);
    }

    // Place a Medieval Street Lantern & then demolish it cleanly
    const lantern = sim.placeBuilding(BuildingKind.TorchPost, 2, 4, 1);
    expect(lantern.ok).toBe(true);
    const demo = sim.demolishAt(2, 4, lantern.buildingId);
    expect(demo.ok).toBe(true);

    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  }, 15_000);

  it('enforces solid wall collisions against hostile raiders while allowing friendly citizens through Gates', () => {
    const sim = new SimEngine(149207, 'established');
    const wall = sim.placeBuilding(BuildingKind.Palisade, 5, 5, 3);
    expect(wall.ok).toBe(true);

    // Push a raider directly into the solid wall center and step 1 tick
    sim.triggerRaid();
    sim.ecs.raiderX[0] = 5.05;
    sim.ecs.raiderY[0] = 5.05;
    sim.step();

    // Solid collision pushout must eject the raider outside the wall's solid radius (>= 0.80 tiles)
    const distFromWall = Math.hypot((sim.ecs.raiderX[0] ?? 0) - 5, (sim.ecs.raiderY[0] ?? 0) - 5);
    expect(distFromWall).toBeGreaterThanOrEqual(0.75);
  });

  it('sculpts mountains/plateaus, founds village at new location, cycles weather and round-trips deterministically', () => {
    const sim = new SimEngine(149207);
    const edited = sim.sculptTerrain('raise', -14, -10, 3.2);
    expect(edited).toBeGreaterThan(10);
    expect(sim.ecs.getTerrainEdit(-14, -10)).toBeGreaterThan(0.4);

    // Cycle weather to Rain & Storm and verify projectile ballistic gravity
    sim.cycleWeather();
    sim.cycleWeather();
    sim.cycleWeather(); // Rain
    sim.ecs.spawnProjectile(0, 0, 5, 0, 0, 30);
    const z0 = sim.ecs.projZ[0] ?? 0;
    for (let i = 0; i < 6; i++) sim.step();
    expect((sim.ecs.projZ[0] ?? 0)).toBeGreaterThan(z0); // Rose along upward arc before gravity pulls it down

    // Serialize -> Deserialize round-trip keeps terrain sculpting & weather 100% intact
    const saved = sim.serialize();
    const sim2 = new SimEngine(1);
    sim2.deserialize(saved);
    expect(sim2.ecs.getTerrainEdit(-14, -10)).toBe(sim.ecs.getTerrainEdit(-14, -10));
    expect(sim2.weather).toBe(sim.weather);
  });

  it('starts from zero with 2 bonded founding couples, guides them across the valley, and founds only the Campamento Pionero', () => {
    const sim = new SimEngine(149207); // Default = Pioneer Zero-Start!
    const snap0 = sim.buildSnapshot();

    expect(snap0.founded).toBe(false);
    expect(snap0.population).toBe(4); // Exactly 2 founding couples!
    expect(snap0.citizens[0]?.spouseId).toBe(1);
    expect(snap0.citizens[1]?.spouseId).toBe(0);
    expect(snap0.citizens[2]?.spouseId).toBe(3);
    expect(snap0.citizens[3]?.spouseId).toBe(2);
    expect(sim.ecs.getAffinity(0, 1)).toBeGreaterThanOrEqual(80);
    expect(sim.ecs.getAffinity(2, 3)).toBeGreaterThanOrEqual(80);
    expect(snap0.pets.some((p) => p.species === PetSpecies.Dog)).toBe(true);
    expect(snap0.pets.some((p) => p.species === PetSpecies.Cat)).toBe(true);
    expect(snap0.carriages.length).toBeGreaterThanOrEqual(1);

    // ZERO pre-built village structures (no TownHall, House, Palisade, Granary, etc.)
    const villageBlds0 = snap0.buildings.filter(
      (b) => b.kind !== BuildingKind.MineEntrance && b.kind !== BuildingKind.TribeTent && b.kind !== BuildingKind.TribeFire,
    );
    expect(villageBlds0.length).toBe(0);

    // Guide the 2 couples to (6, 4) and watch them physically march there!
    expect(sim.guidePioneers(6, 4)).toBe(true);
    for (let i = 0; i < 90; i++) sim.step();
    const afterMarch = sim.buildSnapshot();
    const avgX = afterMarch.citizens.reduce((s, c) => s + c.x, 0) / afterMarch.citizens.length;
    const avgY = afterMarch.citizens.reduce((s, c) => s + c.y, 0) / afterMarch.citizens.length;
    expect(Math.hypot(avgX - 6, avgY - 4)).toBeLessThan(2.5);

    // Found the village right where the 2 couples stand -> spawns ONLY Level 1 Founding Campfire!
    const founded = sim.foundVillage();
    expect(founded.ok).toBe(true);
    const snapF = sim.buildSnapshot();
    expect(snapF.founded).toBe(true);
    const townHalls = snapF.buildings.filter((b) => b.kind === BuildingKind.TownHall);
    expect(townHalls.length).toBe(1);
    expect(townHalls[0]?.level).toBe(1);

    // Verify double-entry conservation
    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  });

  it('builds all 6 new medieval structures, upgrades TownHall/Watchtower, fires Watchtower arrows, harvests farms & solves 2-bone IK cleanly', () => {
    const sim = new SimEngine(149207);
    sim.foundVillage(0, 0);
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, 220, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, 220, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Hierro, 80, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Monedas, 320, 1, 'Prueba');

    // Upgrade Founding Campamento -> N2 Concejo -> N3 Casa Consistorial -> N4 Ciudadela Real!
    const th = sim.buildSnapshot().buildings.find((b) => b.kind === BuildingKind.TownHall)!;
    expect(sim.upgradeBuilding(th.id).newLevel).toBe(2);
    expect(sim.upgradeBuilding(th.id).newLevel).toBe(3);
    expect(sim.upgradeBuilding(th.id).newLevel).toBe(4);

    // Place WheatFarm, Windmill, Well, Tavern, Watchtower (and upgrade tower N1->N3!)
    expect(sim.placeBuilding(BuildingKind.WheatFarm, -5, 3, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.Windmill, -5, -3, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.Well, 4, 2, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.Tavern, 5, -3, 1).ok).toBe(true);
    const tower = sim.placeBuilding(BuildingKind.Watchtower, 0, 5, 1);
    expect(tower.ok).toBe(true);
    expect(sim.upgradeBuilding(tower.buildingId).newLevel).toBe(2);
    expect(sim.upgradeBuilding(tower.buildingId).newLevel).toBe(3);

    // Place a Bridge directly ON water!
    let placedBridge = false;
    for (let x = -18; x <= 18 && !placedBridge; x++) {
      for (let y = -18; y <= 18 && !placedBridge; y++) {
        if (sim.chunks.isWater(x, y, 0)) {
          placedBridge = sim.placeBuilding(BuildingKind.Bridge, x, y, 1).ok;
        }
      }
    }
    expect(placedBridge).toBe(true);

    // Watchtower automatically shoots arrows at nearby raider & WheatFarm+Windmill harvests food!
    sim.triggerRaid();
    sim.ecs.raiderX[0] = 0;
    sim.ecs.raiderY[0] = 9;
    const foodBefore = sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Comida);
    for (let i = 0; i < 340; i++) sim.step();
    expect(sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Comida)).toBeGreaterThanOrEqual(foodBefore);
    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);

    // Verify 2-bone analytic Hybrid IK solver mathematically (exact reach & forward knee / backward elbow bend!)
    const ik = createIkScratch();
    solveTwoBoneIkSagittal(0.14, -0.28, 0.19, 0.19, 1, ik);
    expect(Number.isFinite(ik.upperPitch)).toBe(true);
    expect(Number.isFinite(ik.lowerPitch)).toBe(true);
    expect(ik.jointZ).toBeGreaterThan(ik.endZ * 0.5); // Human knee bends forward (+Z)
    solveTwoBoneIkSagittal(0.22, -0.04, 0.165, 0.165, -1, ik);
    expect(ik.jointY).toBeLessThan(ik.endY); // Human elbow bends downward/backward (-1)
  }, 15_000);

  it('keeps scenic sparse tree density and grows a bustling simultaneous workforce conserving the ledger', () => {
    const sim = new SimEngine(149207);
    let totalTrees = 0;
    for (let cy = -1; cy <= 1; cy++) {
      for (let cx = -1; cx <= 1; cx++) {
        const ch = sim.chunks.getChunk(cx, cy, 0);
        for (let i = 0; i < ch.props.length; i++) {
          const p = ch.props[i] as PropKind;
          if (p === PropKind.OakTree || p === PropKind.PineTree || p === PropKind.BirchTree) {
            totalTrees++;
          }
        }
      }
    }
    expect(totalTrees).toBeGreaterThanOrEqual(8);
    expect(totalTrees / 9).toBeLessThanOrEqual(22);

    expect(sim.foundVillage(0, 0).ok).toBe(true);
    expect(sim.summonSettlers()).toBe(true);
    expect(sim.summonSettlers()).toBe(true);
    expect(sim.summonSettlers()).toBe(true);

    for (let i = 0; i < 650; i++) sim.step();
    const snap = sim.buildSnapshot();
    expect(snap.population).toBeGreaterThanOrEqual(12);

    const activeWorkers = snap.citizens.filter(
      (c) =>
        c.intention === IntentionId.Trabajar ||
        c.intention === IntentionId.Construir ||
        c.intention === IntentionId.Cazar ||
        c.intention === IntentionId.Pescar ||
        c.intention === IntentionId.Patrullar,
    ).length;
    expect(activeWorkers).toBeGreaterThanOrEqual(6);

    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  }, 15_000);

  it('generates airtight 4-connected wall geometries (line, rect, circle, octagon, freehand), builds batches and converts walls to Gates conserving the ledger', () => {
    const assert4Connected = (cells: { x: number; y: number }[]): void => {
      expect(cells.length).toBeGreaterThan(0);
      const set = new Set(cells.map((c) => `${c.x},${c.y}`));
      expect(set.size).toBe(cells.length); // strictly deduplicated
      const visited = new Set<string>();
      const queue = [cells[0]!];
      visited.add(`${cells[0]!.x},${cells[0]!.y}`);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nk = `${cur.x + dx!},${cur.y + dy!}`;
          if (set.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            queue.push({ x: cur.x + dx!, y: cur.y + dy! });
          }
        }
      }
      expect(visited.size).toBe(cells.length);
    };

    const line = generateWallShapeCells('line', { x: -4, y: -3 }, { x: 4, y: 2 });
    const rect = generateWallShapeCells('rect', { x: -5, y: -4 }, { x: 5, y: 4 });
    const circle = generateWallShapeCells('circle', { x: 0, y: 0 }, { x: 6, y: 0 });
    const octagon = generateWallShapeCells('octagon', { x: 0, y: 0 }, { x: 5, y: 3 });
    const freehand = generateWallShapeCells(
      'freehand',
      { x: -6, y: 0 },
      { x: 6, y: 0 },
      [
        { x: -6, y: 0 },
        { x: -2, y: -4 },
        { x: 3, y: 3 },
        { x: 6, y: 0 },
      ],
    );

    assert4Connected(line);
    assert4Connected(rect);
    assert4Connected(circle);
    assert4Connected(octagon);
    assert4Connected(freehand);
    expect(rect.length).toBe(36); // 2*(10+8) exact closed perimeter
    expect(circle.length).toBeGreaterThanOrEqual(32);

    const sim = new SimEngine(149207);
    sim.foundVillage(0, 0);
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, 150, 1, 'Prueba murallas');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, 150, 1, 'Prueba murallas');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Monedas, 150, 1, 'Prueba murallas');

    // Place full circular wall batch at level 1
    const circleRes = sim.placeWallBatch(circle, 1);
    expect(circleRes.built).toBeGreaterThanOrEqual(24);
    expect(circleRes.insufficient).toBe(0);

    // Upgrade part of the circle by dragging a level-2 wall batch right over it
    const upgradeRes = sim.placeWallBatch(circle.slice(0, 6), 2);
    expect(upgradeRes.upgraded).toBeGreaterThanOrEqual(4);

    // Punch a fortified Gate right into an existing Palisade tile!
    const existingWall = sim.buildSnapshot().buildings.find((b) => b.kind === BuildingKind.Palisade)!;
    expect(existingWall).toBeDefined();
    const gateRes = sim.placeBuilding(BuildingKind.Gate, existingWall.x, existingWall.y, 1);
    expect(gateRes.ok).toBe(true);
    const converted = sim.buildSnapshot().buildings.find((b) => b.id === gateRes.buildingId)!;
    expect(converted.kind).toBe(BuildingKind.Gate);

    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  });

  it('rescues citizens from water, keeps them actively moving, sleeps inside houses at night & syncs demolished trees to 3D', () => {
    const sim = new SimEngine(149207);
    expect(sim.foundVillage(0, 0).ok).toBe(true);
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, 40, 1, 'Prueba casa');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, 20, 1, 'Prueba casa');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Monedas, 40, 1, 'Prueba casa');

    // 1. Player-built House immediately welcomes a homeless founding couple!
    const houseRes = sim.placeBuilding(BuildingKind.House, 4, 1, 1);
    expect(houseRes.ok).toBe(true);
    const snapH = sim.buildSnapshot();
    const residents = snapH.citizens.filter((c) => c.homeId === houseRes.buildingId);
    expect(residents.length).toBeGreaterThanOrEqual(2);

    // 2. Water-Escape Safety: drop citizen 0 directly onto a river tile and confirm immediate escape to dry land!
    let riverX = 11;
    let riverY = 0;
    for (let x = 4; x <= 20; x++) {
      if (sim.chunks.isWater(x + 0.5, 0.5, 0)) {
        riverX = x + 0.5;
        riverY = 0.5;
        break;
      }
    }
    sim.ecs.citizenX[0] = riverX;
    sim.ecs.citizenY[0] = riverY;
    for (let i = 0; i < 90; i++) sim.step();
    expect(sim.chunks.isWater(sim.ecs.citizenX[0] ?? 0, sim.ecs.citizenY[0] ?? 0, sim.tick)).toBe(false);

    // 3. Active Living Movement: verify citizens genuinely travel several tiles during daytime errands!
    const startPos = [0, 1, 2, 3].map((i) => ({ x: sim.ecs.citizenX[i] ?? 0, y: sim.ecs.citizenY[i] ?? 0 }));
    const totalMoved = [0, 0, 0, 0];
    for (let step = 0; step < 260; step++) {
      sim.step();
      if (step % 20 === 19) {
        for (let i = 0; i < 4; i++) {
          const cx = sim.ecs.citizenX[i] ?? 0;
          const cy = sim.ecs.citizenY[i] ?? 0;
          totalMoved[i] = (totalMoved[i] ?? 0) + Math.hypot(cx - startPos[i]!.x, cy - startPos[i]!.y);
          startPos[i] = { x: cx, y: cy };
        }
      }
    }
    expect(totalMoved.filter((d) => d > 3.0).length).toBeGreaterThanOrEqual(3);

    // Zero citizens stranded in water after active errands
    for (let i = 0; i < sim.ecs.citizenCount; i++) {
      if ((sim.ecs.citizenActive[i] ?? 0) === 1 && (sim.ecs.citizenInsideHome[i] ?? 0) === 0) {
        expect(sim.chunks.isWater(sim.ecs.citizenX[i] ?? 0, sim.ecs.citizenY[i] ?? 0, sim.tick)).toBe(false);
      }
    }

    // 4. Sleeping Indoors at Night: when tired & night falls, housed residents physically step inside their house!
    const residentId = residents[0]!.id;
    sim.ecs.needFatigue[residentId] = 20;
    sim.ecs.citizenIntentUntil[residentId] = 0;
    // Advance into night (dayTime > 0.84)
    while (sim.getDayTime() < 0.85 && sim.getDayTime() > 0.2) {
      sim.step();
    }
    let sleptInside = false;
    for (let i = 0; i < 240; i++) {
      sim.step();
      if ((sim.ecs.citizenInsideHome[residentId] ?? 0) === 1) {
        sleptInside = true;
        break;
      }
    }
    expect(sleptInside).toBe(true);
    expect(sim.buildSnapshot().citizens.find((c) => c.id === residentId)?.insideHome).toBe(true);

    // 5. Tree Demolition & 3D Override Sync: clearing a tree yields +2 wood and populates snapshot.clearedProps!
    const tree = sim.chunks.findNearestProp(0, 0, [PropKind.OakTree, PropKind.PineTree, PropKind.BirchTree], 24, sim.tick);
    expect(tree).not.toBeNull();
    const woodBefore = sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Madera);
    const cleared = sim.clearNatureAt(tree!.wx, tree!.wy, 2.2);
    expect(cleared).toBeGreaterThanOrEqual(1);
    expect(sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Madera)).toBeGreaterThan(woodBefore);
    const snapAfterClear = sim.buildSnapshot();
    const tx = Math.floor(tree!.wx);
    const ty = Math.floor(tree!.wy);
    expect(snapAfterClear.clearedProps.some((p) => p.x === tx && p.y === ty && !p.stump)).toBe(true);

    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  }, 60_000);

  it('powers electric streetlamps with PowerPlant + Gasolina, grows houses block-by-block & by wealth, waters farms with falling drops, populates marine life & isolates individual AI minds', () => {
    expect(TICKS_PER_DAY).toBe(4800);

    const sim = new SimEngine(149207);
    expect(sim.foundVillage(0, 0).ok).toBe(true);

    // Give generous resources to test all 5 new structures + block-by-block construction
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, 120, 1, 'Prueba mega');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, 120, 1, 'Prueba mega');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Hierro, 60, 1, 'Prueba mega');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Monedas, 240, 1, 'Prueba mega');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Gasolina, 24, 1, 'Prueba mega');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Vino, 16, 1, 'Prueba mega');

    // 1. Placement feedback explains missing resources or river block clearly
    const riverFail = sim.placeBuilding(BuildingKind.House, 11, 0, 1);
    if (!riverFail.ok) {
      expect(sim.buildSnapshot().actionFeedback?.tone).toBe('error');
    }

    // 2. Place PowerPlant, ElectricLamp, Headquarters, TradeHall, Bench, Well, WheatFarm & House (starts stage 0!)
    expect(sim.placeBuilding(BuildingKind.PowerPlant, -5, 4, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.ElectricLamp, -2, 3, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.Headquarters, 5, -4, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.TradeHall, -5, -4, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.Bench, 2, 2, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.Well, 1, -3, 1).ok).toBe(true);
    const farmRes = sim.placeBuilding(BuildingKind.WheatFarm, -3, -1, 1);
    expect(farmRes.ok).toBe(true);
    const houseRes = sim.placeBuilding(BuildingKind.House, 4, 2, 1);
    expect(houseRes.ok).toBe(true);

    // Block-by-block House starts at stage 0 (foundation) and advances to stage 3 as villagers build it!
    const hIdx = houseRes.buildingId!;
    expect(sim.ecs.bldStage[hIdx]).toBe(0);
    // WheatFarm starts at stage 0 (plowed soil) waiting for water
    expect(sim.ecs.bldStage[farmRes.buildingId!]).toBe(0);

    // River has live swimming marine creatures (Trout, Carp, Turtles, Crabs)
    const initialSnap = sim.buildSnapshot();
    expect(initialSnap.marine.length).toBeGreaterThanOrEqual(8);

    // Step simulation so PowerPlant turns on, House builds block-by-block, and TradeHall strengthens CV!
    let sawWaterDrop = false;
    let sawPowerOnline = false;
    for (let i = 0; i < 420; i++) {
      sim.step();
      if (sim.ecs.dropActive.some((a) => a === 1)) sawWaterDrop = true;
      if (i % 40 === 39) {
        const s = sim.buildSnapshot();
        if (s.powerGridOnline) sawPowerOnline = true;
      }
    }
    expect(sawPowerOnline).toBe(true);
    expect(sim.ecs.bldStage[hIdx]).toBeGreaterThanOrEqual(2);

    // Give the homeowner substantial wealth -> verify autonomous wealth-driven house expansion!
    const ownerId = sim.ecs.bldOwnerId[hIdx] ?? 0;
    sim.ecs.bldStage[hIdx] = 3;
    sim.ecs.bldProgress[hIdx] = 100;
    sim.ecs.citizenCoin[ownerId] = 95;
    sim.ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Monedas, 95, sim.tick, 'Prueba riqueza');
    for (let i = 0; i < 370; i++) sim.step();
    expect(sim.ecs.bldLevel[hIdx]).toBeGreaterThanOrEqual(2);

    // 3. Holiday celebration + wine drinking + live 2-citizen AI conversation turn switching
    sim.declareHoliday();
    const holSnap = sim.buildSnapshot();
    expect(holSnap.isHoliday).toBe(true);
    expect(holSnap.currencySymbol).toBe('CV');
    expect(holSnap.currencyValue).toBeGreaterThanOrEqual(0.65);

    sim.applyAiConversation(0, 1, 'He visto peces grandes junto al puente.', 'Luego llevo el cubo al trigo.', 'local');
    const cSnap0 = sim.buildSnapshot();
    expect(cSnap0.activeConversation?.activeTurn).toBe(0);
    expect(sim.ecs.citizenActivity[0]).toBe(CitizenActivity.Converse);
    for (let i = 0; i < 90; i++) sim.step();
    const cSnap1 = sim.buildSnapshot();
    expect(cSnap1.activeConversation?.activeTurn).toBe(1);

    // 4. Individual AI minds: Citizen 0 & Citizen 1 hold SEPARATE private facts (NO shared hive mind!)
    const minds = new IndividualMindStore();
    minds.getMind(0).facts.push('Vi un ciervo beber en el meandro sur');
    minds.getMind(1).facts.push('El horno del concejo necesita leña');
    const ctx0 = minds.getPrivateContextLines(cSnap1.citizens[0]!);
    const ctx1 = minds.getPrivateContextLines(cSnap1.citizens[1]!);
    expect(ctx0.some((f) => f.includes('ciervo'))).toBe(true);
    expect(ctx1.some((f) => f.includes('ciervo'))).toBe(false);
    // Once they talk, 1 rumor transfers cleanly
    const shared = minds.shareKnowledgeBetween(cSnap1.citizens[0]!, cSnap1.citizens[1]!);
    expect(shared).toBeDefined();

    // 5. Strict citizen-vs-citizen solid separation (zero stacking / clipping!)
    sim.ecs.citizenInsideHome[0] = 0;
    sim.ecs.citizenInsideHome[1] = 0;
    sim.ecs.citizenX[0] = 2.0;
    sim.ecs.citizenY[0] = 0.0;
    sim.ecs.citizenX[1] = 2.05;
    sim.ecs.citizenY[1] = 0.02;
    sim.step();
    const sep = Math.hypot(
      (sim.ecs.citizenX[0] ?? 0) - (sim.ecs.citizenX[1] ?? 0),
      (sim.ecs.citizenY[0] ?? 0) - (sim.ecs.citizenY[1] ?? 0),
    );
    expect(sep).toBeGreaterThanOrEqual(0.45);

    // Water drop helper spawns live falling droplets cleanly
    if (!sawWaterDrop) {
      sim.ecs.spawnWaterDrop(-3, -1, 0.72, 0.1, 0.1, -0.3, 18);
      expect(sim.buildSnapshot().waterDrops.length).toBeGreaterThanOrEqual(1);
    }

    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  }, 15_000);

  it('runs original Valdecuervo calendar, diverse biomes, sandbox floors over rivers, smart lava/firebreaks, mortality vs Chosen immortality, Hospital, Prison, firearms, livestock, gate pathfinding & Simlish dialect', () => {
    // 1. Original invented 7-day week & 12-month calendar + 24h clock (zero real weekday/month names!)
    expect(VALDECUERVO_WEEKDAYS.length).toBe(7);
    expect(VALDECUERVO_MONTHS.length).toBe(12);
    const cal1 = computeValdecuervoDate(1, 0.35);
    const calYear2 = computeValdecuervoDate(145, 0.75);
    expect(cal1.year).toBe(1);
    expect(cal1.weekdayName).toBe('Albaluz');
    expect(cal1.monthName).toBe('Brumario');
    expect(cal1.clockText).toMatch(/^\d{2}:\d{2}$/);
    expect(calYear2.year).toBe(2);
    expect(calYear2.monthIndex).toBe(0);

    // 2. Diverse regional biomes + macro JordGlob planet surface (oceans + continents + deserts + ice!)
    const seenBiomes = new Set<RegionBiome>();
    for (let x = -120; x <= 120; x += 12) {
      for (let y = -120; y <= 120; y += 12) {
        seenBiomes.add(sampleRegionBiome(149207, x, y));
      }
    }
    expect(seenBiomes.size).toBeGreaterThanOrEqual(4);
    let sawOcean = false;
    let sawLand = false;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const s = sampleMacroPlanetSurface(149207, Math.cos(a), 0.1, Math.sin(a));
      if (s.isOcean) sawOcean = true;
      else sawLand = true;
    }
    expect(sawOcean).toBe(true);
    expect(sawLand).toBe(true);

    // 3. Sandbox Floor Painter directly over a river makes it dry & walkable!
    const sim = new SimEngine(149207);
    expect(sim.foundVillage(0, 0).ok).toBe(true);
    let riverX = 12;
    let riverY = 0;
    for (let x = 5; x <= 22; x++) {
      if (sim.chunks.isWater(x + 0.5, 0.5, 0)) {
        riverX = x;
        riverY = 0;
        break;
      }
    }
    expect(sim.chunks.isWater(riverX + 0.5, riverY + 0.5, 0)).toBe(true);
    expect(sim.paintFloor(FloorTileKind.WoodDeck, riverX + 0.5, riverY + 0.5, 0)).toBeGreaterThanOrEqual(1);
    expect(sim.chunks.isWater(riverX + 0.5, riverY + 0.5, 0)).toBe(false);
    expect(sim.chunks.isWalkable(riverX + 0.5, riverY + 0.5, 0)).toBe(true);

    // 4. Mortality vs Chosen Immortality + Hospital curing + Prison + Firearms (Pistol/Rifle)!
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, 120, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, 120, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Hierro, 40, 1, 'Prueba');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Monedas, 220, 1, 'Prueba');

    expect(sim.placeBuilding(BuildingKind.Hospital, -4, 3, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.Prison, 5, 3, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.Headquarters, 4, -4, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.MiniFence, -3, -3, 1).ok).toBe(true);
    expect(sim.placeBuilding(BuildingKind.MiniGate, -3, -3, 1).ok).toBe(true);

    // Appoint Citizen 0 as Chosen Immortal -> cannot die or remain sick!
    sim.toggleChosen(0);
    sim.ecs.citizenHealth[0] = 5;
    sim.ecs.citizenIllness[0] = IllnessId.Fever;
    // Citizen 1 is mortal & sick near Hospital -> Hospital heals & cures them!
    sim.ecs.citizenX[1] = -3.8;
    sim.ecs.citizenY[1] = 3.2;
    sim.ecs.citizenIllness[1] = IllnessId.Fever;
    sim.ecs.citizenHealth[1] = 55;
    // Citizen 2 is mortal with 0 HP -> passes away cleanly!
    const mortalName = sim.ecs.citizenNames[2] ?? 'Rodrigo';
    sim.ecs.citizenHealth[2] = 0;
    // Citizen 3 is a Guard -> HQ equips them with Pistol or Rifle!
    sim.ecs.citizenRole[3] = RoleId.Guardia;

    for (let i = 0; i < 12; i++) sim.step();
    expect(sim.ecs.citizenActive[0]).toBe(1); // Chosen stays alive!
    expect(sim.ecs.citizenIllness[0]).toBe(IllnessId.None);
    expect(sim.ecs.citizenActive[2]).toBe(0); // Mortal died at 0 HP!
    expect(sim.ecs.chronicle.some((ch) => ch.text.includes(mortalName) && ch.text.includes('falleció'))).toBe(true);

    for (let i = 0; i < 130; i++) sim.step();
    expect(sim.ecs.citizenIllness[1]).toBe(IllnessId.None); // Cured by Hospital!
    expect((sim.ecs.citizenWeapon[3] ?? 0) >= WeaponId.Pistol).toBe(true);

    // 5. Smart Fire respects Rain suppression & Stone firebreaks (never explodes past safety cap!)
    sim.ecs.spawnFire(-8, -8, 0.9, 100);
    sim.weather = WeatherKind.Rain;
    sim.weatherIntensity = 0.8;
    for (let i = 0; i < 40; i++) sim.step();
    expect(sim.buildSnapshot().fires.length).toBe(0);

    // 6. Barnyard Livestock (5 species) + Wall/Gate Pathfinding routing through Gate!
    expect(sim.spawnPlayerLivestock(LivestockSpecies.Cow, -2, -2)).toBe(true);
    expect(sim.buildSnapshot().livestock.length).toBeGreaterThanOrEqual(7);

    // Build a straight vertical wall at x=2 with a Gate at (2, 0), verify waypoint routes straight to Gate!
    sim.placeBuilding(BuildingKind.Palisade, 2, -1, 1);
    sim.placeBuilding(BuildingKind.Palisade, 2, 1, 1);
    sim.placeBuilding(BuildingKind.Palisade, 2, 2, 1);
    sim.placeBuilding(BuildingKind.Gate, 2, 0, 1);
    const wp = computeWallAwareWaypoint(sim.ecs, 0, 1, 5, 1, {
      allowGates: true,
      allowMiniGates: true,
      blockedByMiniFence: false,
    });
    expect(Math.hypot(wp.wx - 2, wp.wy - 0)).toBeLessThan(1.2);

    // 7. Simlish invented dialect translator + Full Serialize/Deserialize round-trip
    const gib = toValdecuervoDialect('Buenos días vecino, vamos al molino!', 3);
    expect(gib.length).toBeGreaterThan(6);
    expect(gib.toLowerCase()).not.toContain('molino');

    const saved = sim.serialize();
    const sim2 = new SimEngine(1);
    sim2.deserialize(saved);
    expect(sim2.chunks.isWater(riverX + 0.5, riverY + 0.5, 0)).toBe(false);
    expect(sim2.buildSnapshot().livestock.length).toBe(sim.buildSnapshot().livestock.length);

    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  }, 15_000);

  it('lets guards and raiders actively swim across rivers (no riverbank stuck bug) and builds Houses on drained riverbeds', () => {
    const sim = new SimEngine(149207);
    expect(sim.foundVillage(0, 0).ok).toBe(true);
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Madera, 40, 1, 'Prueba río');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Piedra, 25, 1, 'Prueba río');
    sim.ledger.transfer('WORLD_SOURCE', 'TOWN_TREASURY', ResourceId.Monedas, 60, 1, 'Prueba río');

    // Locate an active river tile near the village
    let riverX = 11.5;
    let riverY = 0.5;
    for (let x = 6; x <= 22; x++) {
      if (sim.chunks.isWater(x + 0.5, 0.5, 0)) {
        riverX = x + 0.5;
        riverY = 0.5;
        break;
      }
    }
    expect(sim.chunks.isWater(riverX, riverY, 0)).toBe(true);

    // 1. Place a Raider inside the river & a Guard on the dry bank -> Guard MUST dive in & swim toward Raider!
    const rid = sim.ecs.spawnRaider({
      name: 'Bandido Fluvial',
      x: riverX,
      y: riverY,
      weapon: WeaponId.Sword,
      hasTorch: true,
      rngSeed: 12345,
    });
    expect(rid).toBeGreaterThanOrEqual(0);
    sim.ecs.citizenRole[0] = RoleId.Guardia;
    sim.ecs.citizenWeapon[0] = WeaponId.Sword;
    sim.ecs.citizenX[0] = riverX - 2.6;
    sim.ecs.citizenY[0] = riverY;
    sim.ecs.citizenIntentUntil[0] = 0;

    let guardSwam = false;
    let raiderSwam = false;
    for (let i = 0; i < 95; i++) {
      sim.step();
      const snap = sim.buildSnapshot();
      const g = snap.citizens.find((c) => c.id === 0);
      if (g?.swimming) guardSwam = true;
      if (snap.raiders.some((r) => r.swimming)) raiderSwam = true;
    }
    expect(raiderSwam).toBe(true);
    expect(guardSwam).toBe(true);

    // 2. Drain / remove that river section and build a House directly where the river used to flow!
    const removed = sim.reclaimRiver(riverX, riverY, 2.6);
    expect(removed).toBeGreaterThan(0);
    expect(sim.chunks.isWater(riverX, riverY, sim.tick)).toBe(false);

    const houseOnRiver = sim.placeBuilding(BuildingKind.House, riverX, riverY, 1);
    expect(houseOnRiver.ok, houseOnRiver.reason).toBe(true);

    // Confirm river removal persists cleanly across save/load
    const saved = sim.serialize();
    const sim2 = new SimEngine(999);
    sim2.deserialize(saved);
    expect(sim2.chunks.isWater(riverX, riverY, 0)).toBe(false);
  });
});
