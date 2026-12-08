import { describe, expect, it } from 'vitest';
import { MAX_CACHED_CHUNKS, PropKind, TileKind } from '../src/core/constants.ts';
import { generateChunk } from '../src/world/chunkGenerator.ts';
import { ChunkManager } from '../src/world/chunkManager.ts';

describe('Infinite Procedural World & Chunk Streaming', () => {
  it('generates identical chunk data deterministically for the same seed and coordinates', () => {
    const a = generateChunk(149207, 1, -2, 0);
    const b = generateChunk(149207, 1, -2, 0);

    expect(Array.from(a.tiles)).toEqual(Array.from(b.tiles));
    expect(Array.from(a.elevation)).toEqual(Array.from(b.elevation));
    expect(Array.from(a.shoreDist)).toEqual(Array.from(b.shoreDist));
    expect(Array.from(a.props)).toEqual(Array.from(b.props));
    expect(a.hasWater).toBe(b.hasWater);
  });

  it('caps LRU cache strictly at 49 chunks during frontier exploration', () => {
    const mgr = new ChunkManager(149207);
    for (let cy = -6; cy <= 6; cy++) {
      for (let cx = -6; cx <= 6; cx++) {
        mgr.getChunk(cx, cy, (cy + 6) * 20 + (cx + 6));
      }
    }
    expect(mgr.getCachedCount()).toBe(MAX_CACHED_CHUNKS);
    expect(mgr.getCachedCount()).toBeLessThanOrEqual(49);
  }, 20000);

  it('generates a dry starting plaza with a nearby winding river encoding shoreDist in [0, 1]', () => {
    const mgr = new ChunkManager(149207);
    const plaza = mgr.sampleTile(0, 0, 0);
    expect(plaza.tile).not.toBe(TileKind.DeepWater);
    expect(plaza.tile).not.toBe(TileKind.ShallowWater);

    const bank = mgr.findNearestRiverBank(0, 0, 24, 0);
    expect(bank).not.toBeNull();

    if (bank) {
      const waterSample = mgr.sampleTile(bank.waterX, bank.waterY, 0);
      expect(
        waterSample.tile === TileKind.ShallowWater || waterSample.tile === TileKind.DeepWater,
      ).toBe(true);
      expect(waterSample.shoreDist).toBeGreaterThanOrEqual(0);
      expect(waterSample.shoreDist).toBeLessThanOrEqual(1);
    }
  });

  it('depletes finite resource nodes into stumps when harvested', () => {
    const mgr = new ChunkManager(149207);
    const tree = mgr.findNearestProp(0, 0, [PropKind.OakTree, PropKind.PineTree, PropKind.BirchTree], 24, 0);
    expect(tree).not.toBeNull();
    if (!tree) return;

    const initialCharges = mgr.sampleTile(tree.wx, tree.wy, 0).charges;
    expect(initialCharges).toBeGreaterThan(0);

    for (let i = 0; i < initialCharges; i++) {
      const harvested = mgr.harvestProp(tree.wx, tree.wy, i + 1);
      expect(harvested).not.toBe(PropKind.None);
    }

    const after = mgr.sampleTile(tree.wx, tree.wy, initialCharges + 1);
    expect(after.charges).toBe(0);
    expect(after.prop).toBe(PropKind.Stump);
  });
});
