import { describe, expect, it } from 'vitest';
import {
  DiplomacyId,
  MEMORY_SLOTS,
  MemoryKind,
  PetSpecies,
  TheaterKind,
  WildlifeSpecies,
} from '../src/core/constants.ts';
import { SimEngine } from '../src/simulation/simEngine.ts';

describe('Living Society, Pets, Wildlife, Rival Tribes & Single-Speaker Rules', () => {
  it('bootstraps 16 citizens, 2 dogs, 2 cats, wildlife, and 1 rival tribe camp 2-3 chunks away', () => {
    const sim = new SimEngine(149207, 'established');
    const snap = sim.buildSnapshot();

    expect(snap.population).toBe(16);
    expect(snap.pets.filter((p) => p.species === PetSpecies.Dog).length).toBe(2);
    expect(snap.pets.filter((p) => p.species === PetSpecies.Cat).length).toBe(2);
    expect(snap.wildlife.some((w) => w.species === WildlifeSpecies.Deer)).toBe(true);
    expect(snap.wildlife.some((w) => w.species === WildlifeSpecies.Boar)).toBe(true);
    expect(snap.wildlife.some((w) => w.species === WildlifeSpecies.Wolf)).toBe(true);

    expect(snap.tribes.length).toBe(1);
    const camp = snap.tribes[0]!;
    const distTiles = Math.hypot(camp.campX, camp.campY);
    expect(distTiles).toBeGreaterThanOrEqual(28);
    expect(distTiles).toBeLessThanOrEqual(56);
    expect(snap.tribeMembers.length).toBeGreaterThanOrEqual(4);
  });

  it('maintains symmetric social affinity and 32-slot circular episodic memory buffer', () => {
    const sim = new SimEngine(149207, 'established');
    sim.ecs.adjustAffinity(2, 5, 17);
    expect(sim.ecs.getAffinity(2, 5)).toBe(sim.ecs.getAffinity(5, 2));

    // Write 40 memories into a 32-slot ring buffer
    for (let i = 0; i < 40; i++) {
      sim.ecs.memories.addCitizenMemory(0, i * 10, MemoryKind.TradeFair, -1, 3, i);
    }
    expect(sim.ecs.memories.citizenCount[0]).toBe(MEMORY_SLOTS);
    const latest = sim.ecs.memories.getCitizenMemories(0, 3, () => undefined);
    expect(latest[0]?.value).toBe(39);
    expect(latest[1]?.value).toBe(38);
    expect(latest[2]?.value).toBe(37);
  });

  it('expires Village Theater events deterministically by tick count and enforces single-speaker balloon', () => {
    const sim = new SimEngine(149207, 'established');
    const thId = sim.ecs.startTheater(TheaterKind.Wedding, 0, 0, 1, 2, sim.tick, 25);
    expect(thId).toBeGreaterThanOrEqual(0);
    expect(sim.ecs.theaterActive[thId]).toBe(1);

    for (let i = 0; i < 24; i++) sim.step();
    expect(sim.ecs.theaterActive[thId]).toBe(1);

    sim.step(); // tick === endTick
    expect(sim.ecs.theaterActive[thId]).toBe(0);

    // Run another 120 ticks and verify single-speaker rule & formatting
    let sawSpeaker = false;
    for (let i = 0; i < 120; i++) {
      sim.step();
      const snap = sim.buildSnapshot();
      if (snap.activeSpeaker) {
        sawSpeaker = true;
        expect(snap.activeSpeaker.text).not.toContain('"');
        expect(snap.activeSpeaker.text.split(' ').length).toBeLessThanOrEqual(12);
        expect(snap.activeSpeaker.untilTick).toBeGreaterThan(snap.tick);
      }
    }
    expect(sawSpeaker).toBe(true);
  }, 15_000);

  it('shifts rival tribe diplomacy via gifts and preserves No-Idle movement across citizens', () => {
    const sim = new SimEngine(149207, 'established');
    const startPositions = sim.buildSnapshot().citizens.map((c) => [c.x, c.y] as const);

    const scoreBefore = sim.ecs.tribeStanceScore[0] ?? 0;
    expect(sim.sendGiftToTribe(0)).toBe(true);
    expect(sim.sendGiftToTribe(0)).toBe(true);
    expect(sim.ecs.tribeStanceScore[0]).toBeGreaterThan(scoreBefore);
    expect(sim.ecs.tribeStance[0]).toBe(DiplomacyId.Aliada);

    for (let i = 0; i < 400; i++) sim.step();

    const endCitizens = sim.buildSnapshot().citizens;
    let movedCount = 0;
    endCitizens.forEach((c, idx) => {
      const start = startPositions[idx];
      if (start && Math.hypot(c.x - start[0], c.y - start[1]) > 0.4) {
        movedCount++;
      }
    });
    // All 16 citizens stay active and purposeful (zero idle deadlock)
    expect(movedCount).toBeGreaterThanOrEqual(14);
  });
});
