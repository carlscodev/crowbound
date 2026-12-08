import {
  CHUNK_SIZE,
  FloorTileKind,
  MAX_CACHED_CHUNKS,
  PropKind,
  TileKind,
} from '../core/constants.ts';
import {
  chunkKey,
  generateChunk,
  tileToChunk,
  tileToLocal,
  type WorldChunk,
} from './chunkGenerator.ts';
import { isRiverReclaimed } from './riverReclaim.ts';

export interface TileSample {
  wx: number;
  wy: number;
  tile: TileKind;
  elevation: number;
  shoreDist: number;
  prop: PropKind;
  charges: number;
}

export interface PropTarget {
  wx: number;
  wy: number;
  prop: PropKind;
}

export class ChunkManager {
  readonly seed: number;
  private readonly chunks = new Map<string, WorldChunk>();
  private readonly depletedOverrides = new Map<string, { charges: number; regenTick: number }>();
  private readonly floorOverrides = new Map<string, FloorTileKind>();

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  clear(): void {
    this.chunks.clear();
    this.depletedOverrides.clear();
    this.floorOverrides.clear();
  }

  setFloorOverride(tx: number, ty: number, kind: FloorTileKind): void {
    const key = `${tx},${ty}`;
    if (kind === FloorTileKind.None) {
      this.floorOverrides.delete(key);
    } else {
      this.floorOverrides.set(key, kind);
    }
  }

  getFloorOverride(wx: number, wy: number): FloorTileKind {
    return this.floorOverrides.get(`${Math.floor(wx)},${Math.floor(wy)}`) ?? FloorTileKind.None;
  }

  clearFloorOverrides(): void {
    this.floorOverrides.clear();
  }

  serializeOverrides(): Array<[string, { charges: number; regenTick: number }]> {
    return Array.from(this.depletedOverrides.entries());
  }

  getVisualPropOverrides(): Array<{ x: number; y: number; stump: boolean }> {
    const out: Array<{ x: number; y: number; stump: boolean }> = [];
    for (const [k, v] of this.depletedOverrides.entries()) {
      if (v.charges > 0) continue;
      const comma = k.indexOf(',');
      if (comma < 0) continue;
      const x = Number(k.slice(0, comma));
      const y = Number(k.slice(comma + 1));
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      out.push({ x, y, stump: v.charges === 0 });
    }
    return out;
  }

  syncVisualPropOverrides(entries: ReadonlyArray<{ x: number; y: number; stump: boolean }>): boolean {
    let changed = entries.length !== this.depletedOverrides.size;
    if (!changed) {
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!;
        const existing = this.depletedOverrides.get(`${e.x},${e.y}`);
        const wantCharges = e.stump ? 0 : -1;
        if (!existing || existing.charges !== wantCharges) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) return false;

    this.depletedOverrides.clear();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]!;
      this.depletedOverrides.set(`${e.x},${e.y}`, {
        charges: e.stump ? 0 : -1,
        regenTick: Number.MAX_SAFE_INTEGER,
      });
    }
    for (const chunk of this.chunks.values()) {
      const fresh = generateChunk(this.seed, chunk.cx, chunk.cy, chunk.lastTouchedTick);
      chunk.props.set(fresh.props);
      chunk.propCharges.set(fresh.propCharges);
      this.applyOverridesToChunk(chunk);
    }
    return true;
  }

  deserializeOverrides(entries: Array<[string, { charges: number; regenTick: number }]>): void {
    this.depletedOverrides.clear();
    for (const [k, v] of entries) {
      this.depletedOverrides.set(k, { charges: v.charges, regenTick: v.regenTick });
    }
    for (const chunk of this.chunks.values()) {
      this.applyOverridesToChunk(chunk);
    }
  }

  getCachedCount(): number {
    return this.chunks.size;
  }

  getLoadedChunks(): IterableIterator<WorldChunk> {
    return this.chunks.values();
  }

  getChunk(cx: number, cy: number, currentTick = 0): WorldChunk {
    const key = chunkKey(cx, cy);
    const existing = this.chunks.get(key);
    if (existing) {
      existing.lastTouchedTick = currentTick;
      return existing;
    }

    const chunk = generateChunk(this.seed, cx, cy, currentTick);
    this.applyOverridesToChunk(chunk);
    this.chunks.set(key, chunk);
    this.evictIfNeeded();
    return chunk;
  }

  ensureRegion(centerWorldX: number, centerWorldY: number, radiusChunks: number, currentTick: number): void {
    const centerCx = tileToChunk(Math.floor(centerWorldX));
    const centerCy = tileToChunk(Math.floor(centerWorldY));
    for (let dy = -radiusChunks; dy <= radiusChunks; dy++) {
      for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
        this.getChunk(centerCx + dx, centerCy + dy, currentTick);
      }
    }
  }

  private evictIfNeeded(): void {
    while (this.chunks.size > MAX_CACHED_CHUNKS) {
      let oldestKey: string | null = null;
      let oldestTick = Number.POSITIVE_INFINITY;
      for (const [k, c] of this.chunks.entries()) {
        // Keep origin chunk (0,0) resident when possible
        const penalty = Math.abs(c.cx) <= 1 && Math.abs(c.cy) <= 1 ? 500 : 0;
        const score = c.lastTouchedTick + penalty;
        if (score < oldestTick) {
          oldestTick = score;
          oldestKey = k;
        }
      }
      if (oldestKey === null) break;
      this.chunks.delete(oldestKey);
    }
  }

  private overrideKey(wx: number, wy: number): string {
    return `${wx},${wy}`;
  }

  private applyOverridesToChunk(chunk: WorldChunk): void {
    const baseX = chunk.cx * CHUNK_SIZE;
    const baseY = chunk.cy * CHUNK_SIZE;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = baseX + lx;
        const wy = baseY + ly;
        const idx = ly * CHUNK_SIZE + lx;
        if (isRiverReclaimed(wx, wy)) {
          // Player filled this river tile: dry buildable meadow, no bank slope, no props.
          chunk.tiles[idx] = TileKind.Meadow;
          chunk.elevation[idx] = 1;
          chunk.shoreDist[idx] = 0;
          chunk.flowAngle[idx] = 0;
          chunk.props[idx] = PropKind.None;
          chunk.propCharges[idx] = 0;
          chunk.propMaxCharges[idx] = 0;
          continue;
        }
        const key = this.overrideKey(wx, wy);
        const ov = this.depletedOverrides.get(key);
        if (!ov) continue;
        if (ov.charges < 0) {
          chunk.props[idx] = PropKind.None;
          chunk.propCharges[idx] = 0;
          continue;
        }
        chunk.propCharges[idx] = ov.charges;
        if (ov.charges === 0) {
          const p = chunk.props[idx] ?? PropKind.None;
          if (p === PropKind.OakTree || p === PropKind.PineTree || p === PropKind.BirchTree) {
            chunk.props[idx] = PropKind.Stump;
          } else if (p === PropKind.RockOutcrop || p === PropKind.BerryBush) {
            chunk.props[idx] = PropKind.None;
          }
        }
      }
    }
  }

  /** Re-applies the reclamation mask to every cached chunk after the player fills river tiles. */
  refreshRiverReclaim(): void {
    for (const chunk of this.chunks.values()) {
      const fresh = generateChunk(this.seed, chunk.cx, chunk.cy, chunk.lastTouchedTick);
      chunk.tiles.set(fresh.tiles);
      chunk.elevation.set(fresh.elevation);
      chunk.shoreDist.set(fresh.shoreDist);
      chunk.flowAngle.set(fresh.flowAngle);
      chunk.props.set(fresh.props);
      chunk.propCharges.set(fresh.propCharges);
      chunk.propMaxCharges.set(fresh.propMaxCharges);
      this.applyOverridesToChunk(chunk);
      chunk.dirtyRender = true;
    }
  }

  sampleTile(wx: number, wy: number, currentTick = 0): TileSample {
    const tx = Math.floor(wx);
    const ty = Math.floor(wy);
    const cx = tileToChunk(tx);
    const cy = tileToChunk(ty);
    const lx = tileToLocal(tx);
    const ly = tileToLocal(ty);
    const chunk = this.getChunk(cx, cy, currentTick);
    const idx = ly * CHUNK_SIZE + lx;
    const floorOv = this.floorOverrides.get(`${tx},${ty}`) ?? FloorTileKind.None;
    if (floorOv === FloorTileKind.None && isRiverReclaimed(tx, ty)) {
      return {
        wx: tx,
        wy: ty,
        tile: TileKind.Meadow,
        elevation: 1,
        shoreDist: 0,
        prop: PropKind.None,
        charges: 0,
      };
    }
    let tile = (chunk.tiles[idx] ?? TileKind.Grass) as TileKind;
    let elevation = chunk.elevation[idx] ?? 1;
    if (floorOv !== FloorTileKind.None) {
      if (floorOv === FloorTileKind.LavaChannel) {
        tile = TileKind.Lava;
      } else if (floorOv === FloorTileKind.SandDesert) {
        tile = TileKind.Desert;
      } else if (floorOv === FloorTileKind.MudPath) {
        tile = TileKind.Mud;
      } else if (floorOv === FloorTileKind.DirtSoil) {
        tile = TileKind.Dirt;
      } else if (floorOv === FloorTileKind.GrassTurf) {
        tile = TileKind.Meadow;
      } else {
        tile = TileKind.StoneFloor;
      }
      elevation = Math.max(1, elevation);
    }
    return {
      wx: tx,
      wy: ty,
      tile,
      elevation,
      shoreDist: floorOv !== FloorTileKind.None ? 0 : (chunk.shoreDist[idx] ?? 0),
      prop: floorOv !== FloorTileKind.None ? PropKind.None : ((chunk.props[idx] ?? PropKind.None) as PropKind),
      charges: floorOv !== FloorTileKind.None ? 0 : (chunk.propCharges[idx] ?? 0),
    };
  }

  isWalkable(wx: number, wy: number, currentTick = 0): boolean {
    const s = this.sampleTile(wx, wy, currentTick);
    return (
      s.tile !== TileKind.DeepWater &&
      s.tile !== TileKind.ShallowWater &&
      s.tile !== TileKind.Lava &&
      s.tile !== TileKind.Cliff
    );
  }

  isBuildable(wx: number, wy: number, currentTick = 0): boolean {
    const s = this.sampleTile(wx, wy, currentTick);
    return (
      (s.tile === TileKind.Grass ||
        s.tile === TileKind.Meadow ||
        s.tile === TileKind.ForestFloor ||
        s.tile === TileKind.Desert ||
        s.tile === TileKind.Mud ||
        s.tile === TileKind.Dirt ||
        s.tile === TileKind.StoneFloor) &&
      s.elevation === 1 &&
      (s.prop === PropKind.None || s.prop === PropKind.Stump)
    );
  }

  isWater(wx: number, wy: number, currentTick = 0): boolean {
    const s = this.sampleTile(wx, wy, currentTick);
    return s.tile === TileKind.DeepWater || s.tile === TileKind.ShallowWater;
  }

  isLava(wx: number, wy: number, currentTick = 0): boolean {
    const s = this.sampleTile(wx, wy, currentTick);
    return s.tile === TileKind.Lava;
  }

  isDeepWater(wx: number, wy: number, currentTick = 0): boolean {
    const s = this.sampleTile(wx, wy, currentTick);
    return s.tile === TileKind.DeepWater;
  }

  clearPropAt(tx: number, ty: number, currentTick: number): void {
    const chunk = this.getChunk(tileToChunk(tx), tileToChunk(ty), currentTick);
    const idx = tileToLocal(ty) * CHUNK_SIZE + tileToLocal(tx);
    if ((chunk.props[idx] ?? PropKind.None) === PropKind.None) return;
    chunk.props[idx] = PropKind.None;
    chunk.propCharges[idx] = 0;
    chunk.dirtyRender = true;
    this.depletedOverrides.set(this.overrideKey(tx, ty), {
      charges: -1,
      regenTick: Number.MAX_SAFE_INTEGER,
    });
  }

  harvestProp(wx: number, wy: number, currentTick: number): PropKind {
    const tx = Math.floor(wx);
    const ty = Math.floor(wy);
    const chunk = this.getChunk(tileToChunk(tx), tileToChunk(ty), currentTick);
    const idx = tileToLocal(ty) * CHUNK_SIZE + tileToLocal(tx);
    const prop = (chunk.props[idx] ?? PropKind.None) as PropKind;
    const charges = chunk.propCharges[idx] ?? 0;
    if (prop === PropKind.None || prop === PropKind.Stump || charges <= 0) {
      return PropKind.None;
    }

    const nextCharges = charges - 1;
    chunk.propCharges[idx] = nextCharges;
    if (nextCharges === 0) {
      if (prop === PropKind.OakTree || prop === PropKind.PineTree || prop === PropKind.BirchTree) {
        chunk.props[idx] = PropKind.Stump;
      } else {
        chunk.props[idx] = PropKind.None;
      }
    }
    chunk.dirtyRender = true;
    this.depletedOverrides.set(this.overrideKey(tx, ty), {
      charges: nextCharges,
      regenTick: currentTick + 1800,
    });
    return prop;
  }

  tickEcologyRegeneration(currentTick: number): void {
    // Slowly regenerate depleted berry bushes and young saplings on a deterministic schedule
    if (currentTick % 200 !== 0) return;
    for (const [key, entry] of this.depletedOverrides.entries()) {
      if (entry.charges < 0 || currentTick < entry.regenTick) continue;
      const parts = key.split(',');
      const wx = Number(parts[0]);
      const wy = Number(parts[1]);
      if (!Number.isFinite(wx) || !Number.isFinite(wy)) {
        this.depletedOverrides.delete(key);
        continue;
      }
      const chunk = this.chunks.get(chunkKey(tileToChunk(wx), tileToChunk(wy)));
      if (chunk) {
        const idx = tileToLocal(wy) * CHUNK_SIZE + tileToLocal(wx);
        const maxC = chunk.propMaxCharges[idx] ?? 3;
        const fresh = generateChunk(this.seed, chunk.cx, chunk.cy, currentTick);
        chunk.props[idx] = fresh.props[idx] ?? PropKind.None;
        chunk.propCharges[idx] = maxC;
        chunk.dirtyRender = true;
      }
      this.depletedOverrides.delete(key);
    }
  }

  findNearestProp(
    originX: number,
    originY: number,
    kinds: readonly PropKind[],
    searchRadius: number,
    currentTick: number,
  ): PropTarget | null {
    const ox = Math.floor(originX);
    const oy = Math.floor(originY);
    let best: PropTarget | null = null;
    let bestDistSq = Number.POSITIVE_INFINITY;

    for (let dy = -searchRadius; dy <= searchRadius; dy++) {
      for (let dx = -searchRadius; dx <= searchRadius; dx++) {
        const distSq = dx * dx + dy * dy;
        if (distSq > searchRadius * searchRadius || distSq >= bestDistSq) continue;
        const tx = ox + dx;
        const ty = oy + dy;
        const s = this.sampleTile(tx, ty, currentTick);
        if (s.charges > 0 && kinds.includes(s.prop)) {
          bestDistSq = distSq;
          best = { wx: tx + 0.5, wy: ty + 0.5, prop: s.prop };
        }
      }
    }
    return best;
  }

  findNearestRiverBank(
    originX: number,
    originY: number,
    searchRadius: number,
    currentTick: number,
  ): { wx: number; wy: number; waterX: number; waterY: number } | null {
    const ox = Math.floor(originX);
    const oy = Math.floor(originY);
    let best: { wx: number; wy: number; waterX: number; waterY: number } | null = null;
    let bestDistSq = Number.POSITIVE_INFINITY;

    for (let dy = -searchRadius; dy <= searchRadius; dy++) {
      for (let dx = -searchRadius; dx <= searchRadius; dx++) {
        const distSq = dx * dx + dy * dy;
        if (distSq > searchRadius * searchRadius || distSq >= bestDistSq) continue;
        const tx = ox + dx;
        const ty = oy + dy;
        const s = this.sampleTile(tx, ty, currentTick);
        if (s.tile !== TileKind.Sand && s.tile !== TileKind.Grass && s.tile !== TileKind.Meadow) continue;

        const dirs: readonly [number, number][] = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        for (const [nx, ny] of dirs) {
          if (this.isWater(tx + nx, ty + ny, currentTick)) {
            bestDistSq = distSq;
            best = {
              wx: tx + 0.5,
              wy: ty + 0.5,
              waterX: tx + nx + 0.5,
              waterY: ty + ny + 0.5,
            };
            break;
          }
        }
      }
    }
    return best;
  }
}
