import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
  SLOT_ACTIVE,
  SLOT_BACKUP,
  SLOT_CORRUPT,
  SLOT_TEMP,
  SaveManager,
} from '../src/save/saveManager.ts';
import { validateAndMigrateSave } from '../src/save/saveMigrations.ts';
import { SimEngine } from '../src/simulation/simEngine.ts';

describe('Atomic v2 Save Pipeline, Backup Rotation & Corrupt Quarantine', () => {
  it('performs atomic temp -> verify -> rotate .backup -> promote active round-trip', async () => {
    const idb = new IDBFactory();
    const mgr = new SaveManager(idb);
    const sim = new SimEngine(149207);

    for (let i = 0; i < 40; i++) sim.step();
    const state1 = sim.serialize();
    const env1 = await mgr.saveAtomic(state1);
    expect(env1.version).toBe(2);

    // Temp slot is cleaned after promotion
    expect(await mgr.getRawSlot(SLOT_TEMP)).toBeUndefined();
    expect(await mgr.getRawSlot(SLOT_ACTIVE)).toBeDefined();

    // Advance and save again -> state1 rotates cleanly to .backup
    for (let i = 0; i < 60; i++) sim.step();
    const state2 = sim.serialize();
    await mgr.saveAtomic(state2);

    const backup = await mgr.getRawSlot(SLOT_BACKUP);
    const backupCheck = validateAndMigrateSave(backup);
    expect(backupCheck.valid).toBe(true);
    expect(backupCheck.envelope?.payload.tick).toBe(40);

    const loaded = await mgr.loadWithRecovery();
    expect(loaded.status).toBe('ok');
    expect(loaded.envelope?.payload.tick).toBe(100);
    mgr.close();
  });

  it('quarantines tampered saves under crownbound_save_corrupt and recovers .backup without data loss', async () => {
    const idb = new IDBFactory();
    const mgr = new SaveManager(idb);
    const sim = new SimEngine(149207);

    for (let i = 0; i < 50; i++) sim.step();
    await mgr.saveAtomic(sim.serialize());
    for (let i = 0; i < 50; i++) sim.step();
    await mgr.saveAtomic(sim.serialize());

    // Tamper active save payload so checksum fails
    const activeRaw = (await mgr.getRawSlot(SLOT_ACTIVE)) as {
      version: number;
      checksum: string;
      savedAtIso: string;
      payload: { tick: number };
    };
    activeRaw.payload.tick = 999999;
    await mgr.putRawSlot(SLOT_ACTIVE, activeRaw);

    const outcome = await mgr.loadWithRecovery();
    expect(outcome.status).toBe('recovered_backup');
    expect(outcome.envelope?.payload.tick).toBe(50);

    // Verify tampered data was quarantined, never silently deleted
    const quarantined = (await mgr.getRawSlot(SLOT_CORRUPT)) as {
      reason: string;
      corruptedData: { payload: { tick: number } };
    };
    expect(quarantined).toBeDefined();
    expect(quarantined.corruptedData.payload.tick).toBe(999999);
    mgr.close();
  });

  it('migrates legacy v1 save envelopes cleanly to v2', () => {
    const sim = new SimEngine(149207);
    const legacyV1 = {
      version: 1,
      savedAtIso: '2026-01-01T00:00:00.000Z',
      payload: sim.serialize(),
    };
    const res = validateAndMigrateSave(legacyV1);
    expect(res.valid).toBe(true);
    expect(res.envelope?.version).toBe(2);
    expect(res.envelope?.checksum).toHaveLength(8);
  });
});
