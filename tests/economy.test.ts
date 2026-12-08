import { describe, expect, it } from 'vitest';
import {
  HOUSE_COST_STONE,
  HOUSE_COST_WOOD,
  ResourceId,
} from '../src/core/constants.ts';
import { ResourceLedger } from '../src/economy/ledger.ts';
import { MarketSystem } from '../src/economy/market.ts';
import { tryStartCitizenHouse } from '../src/simulation/housing.ts';
import { SimEngine } from '../src/simulation/simEngine.ts';

describe('Closed-Loop Double-Entry Economy & Housing Pre-Check', () => {
  it('enforces strict conservation with zero magic spawning', () => {
    const ledger = new ResourceLedger();
    ledger.seedInitial('TOWN_TREASURY', ResourceId.Madera, 20);
    ledger.seedInitial('MARKET_STALL', ResourceId.Monedas, 50);

    // Rejects overdrafts
    expect(ledger.transfer('TOWN_TREASURY', 'MARKET_STALL', ResourceId.Madera, 25, 1, 'Exceso')).toBe(false);
    expect(ledger.getBalance('TOWN_TREASURY', ResourceId.Madera)).toBe(20);

    // Valid transfers preserve exact global conservation
    expect(ledger.transfer('WORLD_SOURCE', 'CITIZEN_WALLET', ResourceId.Madera, 10, 2, 'Tala')).toBe(true);
    expect(ledger.transfer('CITIZEN_WALLET', 'MARKET_STALL', ResourceId.Madera, 10, 3, 'Venta')).toBe(true);
    expect(ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Madera, 6, 4, 'Obra')).toBe(true);

    const check = ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  });

  it('adjusts market prices dynamically by supply and demand', () => {
    const ledger = new ResourceLedger();
    const market = new MarketSystem();

    ledger.seedInitial('MARKET_STALL', ResourceId.Madera, 4);
    market.recomputePrices(ledger);
    const scarcePrice = market.getPrice(ResourceId.Madera);

    ledger.transfer('WORLD_SOURCE', 'MARKET_STALL', ResourceId.Madera, 80, 10, 'Abundancia');
    market.recomputePrices(ledger);
    const abundantPrice = market.getPrice(ResourceId.Madera);

    expect(scarcePrice).toBeGreaterThan(abundantPrice);
  });

  it('preserves double-entry conservation invariant across 2,500 live simulation ticks', () => {
    const sim = new SimEngine(149207);
    for (let i = 0; i < 2500; i++) {
      sim.step();
    }
    const check = sim.ledger.verifyConservationInvariant();
    expect(check.ok, check.mismatches.join('; ')).toBe(true);
  }, 15_000);

  it('verifies house resources BEFORE consuming materials when stocks are insufficient', () => {
    const sim = new SimEngine(149207, 'established');
    // Drain treasury & market wood below HOUSE_COST_WOOD
    const tw = sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Madera);
    const mw = sim.ledger.getBalance('MARKET_STALL', ResourceId.Madera);
    sim.ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Madera, Math.max(0, tw - 4), 1, 'Prueba');
    sim.ledger.transfer('MARKET_STALL', 'WORLD_SINK', ResourceId.Madera, mw, 1, 'Prueba');

    const woodBefore = sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Madera);
    const stoneBefore = sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra);
    expect(woodBefore).toBeLessThan(HOUSE_COST_WOOD);
    expect(stoneBefore).toBeGreaterThanOrEqual(HOUSE_COST_STONE);

    // Citizen 5 is homeless adult
    const homelessIdx = 5;
    sim.ecs.citizenHomeId[homelessIdx] = -1;
    const bldId = tryStartCitizenHouse(sim.ecs, sim.chunks, sim.ledger, homelessIdx, sim.palisadeRadius, sim.taxRate, 10, 1);

    expect(bldId).toBe(-1);
    expect(sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Madera)).toBe(woodBefore);
    expect(sim.ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra)).toBe(stoneBefore);
  });
});
