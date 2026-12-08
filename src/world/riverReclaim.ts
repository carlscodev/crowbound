/**
 * Local river reclamation: tiles the player has filled with dry land so a channel
 * can be removed section by section and built on. The mask lives in both the
 * simulation worker and the main thread (synced from the snapshot), exactly like
 * floor edits, because terrain and water meshes are rebuilt on the main thread.
 */

const reclaimedTiles = new Set<string>();
let reclaimVersion = 0;
let lastSyncSignature = '';

function key(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

export function isRiverReclaimed(wx: number, wy: number): boolean {
  if (reclaimedTiles.size === 0) return false;
  return reclaimedTiles.has(key(Math.floor(wx), Math.floor(wy)));
}

export function reclaimRiverTile(tx: number, ty: number): boolean {
  const k = key(tx, ty);
  if (reclaimedTiles.has(k)) return false;
  reclaimedTiles.add(k);
  reclaimVersion++;
  return true;
}

export function reclaimRiverArea(worldX: number, worldY: number, radius: number): number {
  const cx = Math.floor(worldX);
  const cy = Math.floor(worldY);
  const r = Math.max(0, radius);
  const r2 = r * r;
  let added = 0;
  for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
    for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      if (dx * dx + dy * dy > r2) continue;
      if (reclaimRiverTile(cx + dx, cy + dy)) added++;
    }
  }
  return added;
}

export function getRiverReclaimVersion(): number {
  return reclaimVersion;
}

export function getRiverReclaimCount(): number {
  return reclaimedTiles.size;
}

export function serializeRiverReclaim(): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (const k of reclaimedTiles) {
    const comma = k.indexOf(',');
    if (comma < 0) continue;
    out.push({ x: Number(k.slice(0, comma)), y: Number(k.slice(comma + 1)) });
  }
  return out;
}

export function restoreRiverReclaim(cells: readonly { x: number; y: number }[]): void {
  reclaimedTiles.clear();
  for (const cell of cells) {
    if (!Number.isFinite(cell.x) || !Number.isFinite(cell.y)) continue;
    reclaimedTiles.add(key(cell.x, cell.y));
  }
  reclaimVersion++;
}

export function clearRiverReclaim(): void {
  reclaimedTiles.clear();
  reclaimVersion++;
}

/** Main-thread side of the sync: cheap signature, only rebuilds when the worker mask changes. */
export function syncRiverReclaim(cells: readonly { x: number; y: number }[] | undefined): number {
  const list = cells ?? [];
  const first = list[0];
  const last = list[list.length - 1];
  const signature = `${list.length}:${first ? `${first.x},${first.y}` : ''}:${last ? `${last.x},${last.y}` : ''}`;
  if (signature === lastSyncSignature) return reclaimVersion;
  lastSyncSignature = signature;
  reclaimedTiles.clear();
  for (const cell of list) {
    reclaimedTiles.add(key(cell.x, cell.y));
  }
  reclaimVersion++;
  return reclaimVersion;
}
