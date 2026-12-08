import { RESOURCE_COUNT, ResourceId } from '../core/constants.ts';
import type { ResourceLedger } from './ledger.ts';

const BASE_PRICES: readonly number[] = [
  3, // Madera
  4, // Piedra
  7, // Hierro
  6, // Carne
  5, // Pescado
  4, // Comida
  8, // Pieles
  1, // Monedas (Corona de Valdecuervo - CV)
  9, // Gasolina
  7, // Vino
];

const TARGET_STOCK: readonly number[] = [
  36, // Madera
  22, // Piedra
  16, // Hierro
  18, // Carne
  18, // Pescado
  28, // Comida
  12, // Pieles
  100, // Monedas (CV)
  14, // Gasolina
  14, // Vino
];

export class MarketSystem {
  readonly prices = new Int32Array(RESOURCE_COUNT);
  /** Regional currency value (Corona de Valdecuervo - CV), fluctuating dynamically 0.65..1.85 */
  currencyValue = 1.0;
  tradeVolumeWindow = 0;

  constructor() {
    for (let i = 0; i < RESOURCE_COUNT; i++) {
      this.prices[i] = BASE_PRICES[i] ?? 1;
    }
  }

  recomputePrices(ledger: ResourceLedger, hasTradeHall = false, powerOnline = false): void {
    let supplyIndex = 0;
    let counted = 0;
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      if (r === ResourceId.Monedas) {
        this.prices[r] = 1;
        continue;
      }
      const stock =
        ledger.getBalance('MARKET_STALL', r as ResourceId) +
        Math.floor(ledger.getBalance('TOWN_TREASURY', r as ResourceId) * 0.5);
      const base = BASE_PRICES[r] ?? 4;
      const target = TARGET_STOCK[r] ?? 20;
      const ratio = target / Math.max(2, stock);
      const raw = Math.round(base * Math.pow(ratio, 0.55));
      this.prices[r] = Math.max(1, Math.min(base * 3, raw));
      supplyIndex += Math.min(1.6, stock / Math.max(1, target));
      counted++;
    }

    // Real regional currency valuation (Corona de Valdecuervo - CV) backed by goods, TradeHall & power uptime!
    const avgSupply = counted > 0 ? supplyIndex / counted : 0.8;
    const tradeBonus = Math.min(0.28, this.tradeVolumeWindow * 0.014);
    const infraBonus = (hasTradeHall ? 0.18 : 0) + (powerOnline ? 0.14 : 0);
    const targetVal = Math.max(0.65, Math.min(1.85, 0.72 + avgSupply * 0.42 + tradeBonus + infraBonus));
    this.currencyValue = Math.round((this.currencyValue * 0.85 + targetVal * 0.15) * 100) / 100;
    this.tradeVolumeWindow = Math.max(0, this.tradeVolumeWindow * 0.94);
  }

  getPrice(resource: ResourceId): number {
    return this.prices[resource] ?? 1;
  }

  getPricesSnapshot(): number[] {
    return Array.from(this.prices);
  }

  sellToMarket(
    ledger: ResourceLedger,
    resource: ResourceId,
    qty: number,
    taxRatePct: number,
    insidePerimeter: boolean,
    tick: number,
  ): { coinsEarned: number; taxPaid: number; fair: boolean } {
    if (qty <= 0 || resource === ResourceId.Monedas) {
      return { coinsEarned: 0, taxPaid: 0, fair: true };
    }
    const unitPrice = Math.max(1, this.getPrice(resource) - 1);
    const gross = unitPrice * qty;
    const tax = insidePerimeter ? Math.floor((gross * taxRatePct) / 100) : 0;
    const net = Math.max(1, gross - tax);

    if (ledger.getBalance('CITIZEN_WALLET', resource) < qty) {
      return { coinsEarned: 0, taxPaid: 0, fair: false };
    }

    let coinSource: 'MARKET_STALL' | 'TOWN_TREASURY' | null = null;
    if (ledger.getBalance('MARKET_STALL', ResourceId.Monedas) >= gross) {
      coinSource = 'MARKET_STALL';
    } else if (ledger.getBalance('TOWN_TREASURY', ResourceId.Monedas) >= gross) {
      coinSource = 'TOWN_TREASURY';
    }

    if (!coinSource) {
      ledger.transfer('CITIZEN_WALLET', 'TOWN_TREASURY', resource, qty, tick, 'Aporte comunal');
      return { coinsEarned: 0, taxPaid: 0, fair: true };
    }

    ledger.transfer('CITIZEN_WALLET', 'MARKET_STALL', resource, qty, tick, 'Venta en puesto');
    ledger.transfer(coinSource, 'CITIZEN_WALLET', ResourceId.Monedas, net, tick, 'Pago de mercado');
    if (tax > 0 && coinSource === 'MARKET_STALL') {
      ledger.transfer('MARKET_STALL', 'TOWN_TREASURY', ResourceId.Monedas, tax, tick, 'Tasa municipal');
    }

    this.tradeVolumeWindow += qty;
    this.recomputePrices(ledger);
    return { coinsEarned: net, taxPaid: tax, fair: unitPrice >= (BASE_PRICES[resource] ?? 2) - 1 };
  }

  buyFromMarket(
    ledger: ResourceLedger,
    resource: ResourceId,
    qty: number,
    citizenCoins: number,
    tick: number,
  ): { bought: number; cost: number; fair: boolean } {
    if (qty <= 0 || resource === ResourceId.Monedas) {
      return { bought: 0, cost: 0, fair: true };
    }
    const price = this.getPrice(resource);
    const source: 'MARKET_STALL' | 'TOWN_TREASURY' | null =
      ledger.getBalance('MARKET_STALL', resource) >= qty
        ? 'MARKET_STALL'
        : ledger.getBalance('TOWN_TREASURY', resource) >= qty
          ? 'TOWN_TREASURY'
          : null;

    if (!source) return { bought: 0, cost: 0, fair: false };

    const totalCost = price * qty;
    if (citizenCoins < totalCost || ledger.getBalance('CITIZEN_WALLET', ResourceId.Monedas) < totalCost) {
      return { bought: 0, cost: 0, fair: false };
    }

    const paid = ledger.transfer('CITIZEN_WALLET', source, ResourceId.Monedas, totalCost, tick, 'Compra en mercado');
    if (!paid) return { bought: 0, cost: 0, fair: false };
    ledger.transfer(source, 'CITIZEN_WALLET', resource, qty, tick, 'Entrega de bienes');
    this.recomputePrices(ledger);
    return { bought: qty, cost: totalCost, fair: price <= (BASE_PRICES[resource] ?? 4) * 2 };
  }
}
