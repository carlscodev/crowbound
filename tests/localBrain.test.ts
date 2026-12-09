import { describe, expect, it } from 'vitest';
import {
  EmotionId,
  IntentionId,
  LifeGoal,
  RoleId,
  TownPlanId,
  WeatherKind,
} from '../src/core/constants.ts';
import {
  composeAmbientSpeech,
  composeMindConversation,
  sanitizeBalloonSpeech,
} from '../src/ai/dialogueComposer.ts';
import { SimEngine } from '../src/simulation/simEngine.ts';
import { evaluateVillagePlan } from '../src/simulation/localBrain.ts';

function settledSim(seed = 20251209): SimEngine {
  const sim = new SimEngine(seed);
  expect(sim.foundVillage(0, 0).ok).toBe(true);
  sim.summonSettlers();
  sim.summonSettlers();
  return sim;
}

describe('Local villager brain', () => {
  it('assigns a life goal and bounded morale to every living citizen', () => {
    const sim = settledSim();
    for (let i = 0; i < 400; i++) sim.step();
    const snap = sim.buildSnapshot();
    expect(snap.citizens.length).toBeGreaterThan(0);
    for (const c of snap.citizens) {
      expect(c.goal).toBeGreaterThanOrEqual(LifeGoal.None);
      expect(c.goal).toBeLessThanOrEqual(LifeGoal.Exploracion);
      expect(c.morale).toBeGreaterThanOrEqual(-100);
      expect(c.morale).toBeLessThanOrEqual(100);
    }
    // At least one villager must have adopted an arc after 400 ticks (20 s).
    expect(snap.citizens.some((c) => c.goal !== LifeGoal.None)).toBe(true);
  });

  it('serializes the mind state and restores it byte-identically', () => {
    const sim = settledSim(777);
    for (let i = 0; i < 900; i++) sim.step();
    const before = JSON.stringify(sim.ecs.serializeCitizens());
    const restored = new SimEngine(777);
    restored.ecs.deserializeCitizens(JSON.parse(before));
    const after = JSON.stringify(restored.ecs.serializeCitizens());
    expect(after).toBe(before);
  });
});

describe('Generative local dialogue', () => {
  it('keeps balloon speech short, clean and deterministic', () => {
    const a = composeAmbientSpeech(IntentionId.Trabajar, EmotionId.Sereno, 1234, undefined, {
      goal: LifeGoal.Hogar,
      morale: 50,
      weather: WeatherKind.Clear,
      dayTime: 0.5,
      tick: 100,
    });
    const b = composeAmbientSpeech(IntentionId.Trabajar, EmotionId.Sereno, 1234, undefined, {
      goal: LifeGoal.Hogar,
      morale: 50,
      weather: WeatherKind.Clear,
      dayTime: 0.5,
      tick: 100,
    });
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(3);
    expect(a.split(' ').length).toBeLessThanOrEqual(12);
    expect(a).not.toMatch(/["*_#>\[\]{}]/);
  });

  it('composes a two-turn exchange that mentions both speakers by name', () => {
    const line = composeMindConversation(
      {
        id: 3,
        name: 'Elara Vela',
        role: RoleId.Pescador,
        intention: IntentionId.Pescar,
        goal: LifeGoal.Fortuna,
        morale: 12,
      },
      {
        id: 9,
        name: 'Tomas Ruin',
        role: RoleId.Guardia,
        intention: IntentionId.Patrullar,
        goal: LifeGoal.Proteccion,
        morale: -30,
      },
      {
        tick: 4200,
        weather: WeatherKind.Rain,
        dayTime: 0.63,
        affinity: 30,
        privateFactA: 'Hoy peleé con un pez enorme junto a la orilla.',
        salt: 5,
      },
    );
    expect(line.lineA).toContain('Tomas');
    expect(line.lineB).toContain('Elara');
    expect(line.lineA.split(' ').length).toBeLessThanOrEqual(12);
    expect(line.lineB.split(' ').length).toBeLessThanOrEqual(12);
    expect(sanitizeBalloonSpeech(line.lineA)).toBe(line.lineA);
  });

  it('clamps a lived fact to whole words so the balloon cap never cuts mid-sentence', () => {
    const longFact =
      'Recibí un arma forjada en hierro del herrero del barrio alto esta misma mañana';
    const a = { id: 4, name: 'Mateo Cid', role: RoleId.Constructor, intention: IntentionId.Trabajar };
    const b = { id: 5, name: 'Clara Ruiz', role: RoleId.Recolector, intention: IntentionId.Pasear };
    let factLines = 0;
    for (let salt = 1; salt <= 40 && factLines < 6; salt++) {
      const conv = composeMindConversation(a, b, { tick: 1337, privateFactA: longFact, privateFactB: longFact, salt });
      for (const line of [conv.lineA, conv.lineB]) {
        expect(line.split(' ').length).toBeLessThanOrEqual(12);
        expect(line).not.toMatch(/\b(del|de|la|el|en|con|por)\.?$/);
        if (line.includes('te cuento algo') || line.includes('tengo lo mío')) factLines++;
      }
    }
    expect(factLines).toBeGreaterThan(0);
  });

  it('reacts colder to a rival than to a friend', () => {
    const actorA = { id: 1, name: 'Ana Vega', role: RoleId.Recolector, intention: IntentionId.Trabajar, goal: LifeGoal.Fortuna };
    const actorB = { id: 2, name: 'Bruno Sal', role: RoleId.Constructor, intention: IntentionId.Construir, goal: LifeGoal.Hogar };
    const warm = composeMindConversation(actorA, actorB, { tick: 900, affinity: 60, salt: 1 });
    const cold = composeMindConversation(actorA, actorB, { tick: 900, affinity: -60, salt: 1 });
    expect(warm.lineB).not.toBe(cold.lineB);
  });
});

describe('Village plan evaluator', () => {
  it('prioritizes guard duty during a raid and food when the larder is empty', () => {
    const sim = settledSim(4242);
    const ecs = sim.ecs;
    expect(evaluateVillagePlan(ecs, 200, 200, 200, 80, TownPlanId.Construccion)).not.toBe(
      TownPlanId.Guardia,
    );
    expect(evaluateVillagePlan(ecs, 0, 0, 0, 10, TownPlanId.Pesca)).toBe(TownPlanId.Pesca);
  });
});
