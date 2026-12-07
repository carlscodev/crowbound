import {
  MAX_LEDGER_HISTORY,
  RESOURCE_COUNT,
  ResourceId,
} from '../core/constants.ts';
import type { LedgerEntry } from '../core/types.ts';

export type LedgerAccount =
  | 'WORLD_SOURCE'
  | 'WORLD_SINK'
  | 'TOWN_TREASURY'
  | 'MARKET_STALL'
  | 'CITIZEN_WALLET'
  | 'TRIBE_TRADE';

const INTERNAL_ACCOUNTS: readonly LedgerAccount[] = [
  'TOWN_TREASURY',
  'MARKET_STALL',
  'CITIZEN_WALLET',
  'TRIBE_TRADE',
];

export interface SerializedLedger {
  accounts: Record<LedgerAccount, number[]>;
  initialSeed: number[];
  totalHarvested: number[];
  totalConsumed: number[];
  history: LedgerEntry[];
}

/**
 * Closed-loop double-entry resource ledger.
 * Zero magic spawning: every transfer decrements a valid source and credits a destination.
 * Conservation invariant:
 *   sum(internalAccounts[r]) === initialSeed[r] + totalHarvested[r] - totalConsumed[r]
 */
export class ResourceLedger {
  private readonly balances: Record<LedgerAccount, Int32Array>;
  private readonly initialSeed = new Int32Array(RESOURCE_COUNT);
  private readonly totalHarvested = new Int32Array(RESOURCE_COUNT);
  private readonly totalConsumed = new Int32Array(RESOURCE_COUNT);
  private readonly history: LedgerEntry[] = [];

  constructor() {
    this.balances = {
      WORLD_SOURCE: new Int32Array(RESOURCE_COUNT),
      WORLD_SINK: new Int32Array(RESOURCE_COUNT),
      TOWN_TREASURY: new Int32Array(RESOURCE_COUNT),
      MARKET_STALL: new Int32Array(RESOURCE_COUNT),
      CITIZEN_WALLET: new Int32Array(RESOURCE_COUNT),
      TRIBE_TRADE: new Int32Array(RESOURCE_COUNT),
    };
  }

  seedInitial(account: Exclude<LedgerAccount, 'WORLD_SOURCE' | 'WORLD_SINK'>, resource: ResourceId, amount: number): void {
    const qty = Math.floor(amount);
    if (qty <= 0) return;
    const arr = this.balances[account];
    arr[resource] = (arr[resource] ?? 0) + qty;
    this.initialSeed[resource] = (this.initialSeed[resource] ?? 0) + qty;
  }

  getBalance(account: LedgerAccount, resource: ResourceId): number {
    return this.balances[account][resource] ?? 0;
  }

  getAccountSnapshot(account: LedgerAccount): number[] {
    const arr = this.balances[account];
    const out: number[] = [];
    for (let i = 0; i < RESOURCE_COUNT; i++) {
      out.push(arr[i] ?? 0);
    }
    return out;
  }

  getSettlementTotals(): number[] {
    const out: number[] = [];
    for (let i = 0; i < RESOURCE_COUNT; i++) {
      const sum =
        (this.balances.TOWN_TREASURY[i] ?? 0) +
        (this.balances.MARKET_STALL[i] ?? 0) +
        (this.balances.CITIZEN_WALLET[i] ?? 0);
      out.push(sum);
    }
    return out;
  }

  transfer(
    from: LedgerAccount,
    to: LedgerAccount,
    resource: ResourceId,
    amount: number,
    tick: number,
    reason: string,
  ): boolean {
    const qty = Math.floor(amount);
    if (qty <= 0 || from === to) return false;

    if (from !== 'WORLD_SOURCE') {
      const avail = this.balances[from][resource] ?? 0;
      if (avail < qty) return false;
      this.balances[from][resource] = avail - qty;
    } else {
      this.totalHarvested[resource] = (this.totalHarvested[resource] ?? 0) + qty;
    }

    if (to !== 'WORLD_SINK') {
      const prev = this.balances[to][resource] ?? 0;
      this.balances[to][resource] = prev + qty;
    } else {
      this.totalConsumed[resource] = (this.totalConsumed[resource] ?? 0) + qty;
    }

    this.history.push({
      tick,
      from,
      to,
      resource,
      amount: qty,
      reason,
    });
    if (this.history.length > MAX_LEDGER_HISTORY) {
      this.history.shift();
    }
    return true;
  }

  verifyConservationInvariant(): { ok: boolean; mismatches: string[] } {
    const mismatches: string[] = [];
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      let internalSum = 0;
      for (const acc of INTERNAL_ACCOUNTS) {
        const val = this.balances[acc][r] ?? 0;
        if (val < 0) {
          mismatches.push(`Negative balance in ${acc} for resource ${r}: ${val}`);
        }
        internalSum += val;
      }
      const expected =
        (this.initialSeed[r] ?? 0) +
        (this.totalHarvested[r] ?? 0) -
        (this.totalConsumed[r] ?? 0);
      if (internalSum !== expected) {
        mismatches.push(`Resource ${r}: internal=${internalSum}, expected=${expected}`);
      }
    }
    return { ok: mismatches.length === 0, mismatches };
  }

  getHistory(): LedgerEntry[] {
    return this.history.slice();
  }

  serialize(): SerializedLedger {
    return {
      accounts: {
        WORLD_SOURCE: Array.from(this.balances.WORLD_SOURCE),
        WORLD_SINK: Array.from(this.balances.WORLD_SINK),
        TOWN_TREASURY: Array.from(this.balances.TOWN_TREASURY),
        MARKET_STALL: Array.from(this.balances.MARKET_STALL),
        CITIZEN_WALLET: Array.from(this.balances.CITIZEN_WALLET),
        TRIBE_TRADE: Array.from(this.balances.TRIBE_TRADE),
      },
      initialSeed: Array.from(this.initialSeed),
      totalHarvested: Array.from(this.totalHarvested),
      totalConsumed: Array.from(this.totalConsumed),
      history: this.history.slice(),
    };
  }

  deserialize(data: SerializedLedger): void {
    (Object.keys(this.balances) as LedgerAccount[]).forEach((acc) => {
      const src = data.accounts[acc];
      const dst = this.balances[acc];
      for (let i = 0; i < RESOURCE_COUNT; i++) {
        dst[i] = src?.[i] ?? 0;
      }
    });
    for (let i = 0; i < RESOURCE_COUNT; i++) {
      this.initialSeed[i] = data.initialSeed[i] ?? 0;
      this.totalHarvested[i] = data.totalHarvested[i] ?? 0;
      this.totalConsumed[i] = data.totalConsumed[i] ?? 0;
    }
    this.history.length = 0;
    for (const entry of data.history.slice(-MAX_LEDGER_HISTORY)) {
      this.history.push(entry);
    }
  }
}
