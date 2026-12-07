import { TILE_H, TILE_W } from '../core/constants.ts';
import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';

export function worldToLocal(wx: number, wy: number, elevation = 1): { x: number; y: number } {
  const elevOffset = (elevation - 1) * 10;
  return {
    x: wx * TILE_W,
    y: wy * TILE_H - elevOffset,
  };
}

export function localToWorld(lx: number, ly: number): { wx: number; wy: number } {
  return {
    wx: lx / TILE_W,
    wy: ly / TILE_H,
  };
}

export function screenToWorld(
  screenX: number,
  screenY: number,
  camX: number,
  camY: number,
  zoom: number,
  viewportW: number,
  viewportH: number,
): { wx: number; wy: number } {
  const lx = (screenX - viewportW * 0.5) / zoom + camX;
  const ly = (screenY - viewportH * 0.5) / zoom + camY;
  return localToWorld(lx, ly);
}

export function pickEntityAtScreen(
  screenX: number,
  screenY: number,
  camX: number,
  camY: number,
  zoom: number,
  viewportW: number,
  viewportH: number,
  snapshot: WorldSnapshot,
): SelectionTarget | null {
  const toScreen = (wx: number, wy: number, yLiftPx: number): { sx: number; sy: number } => {
    const sx = (wx * TILE_W - camX) * zoom + viewportW * 0.5;
    const sy = (wy * TILE_H - camY - yLiftPx) * zoom + viewportH * 0.5;
    return { sx, sy };
  };

  const hitSlop = Math.max(26, 22 * zoom);
  let best: SelectionTarget | null = null;
  let bestDist = hitSlop;

  // 1. Citizens (highest tap priority)
  for (const c of snapshot.citizens) {
    const { sx, sy } = toScreen(c.x, c.y, 16);
    const d = Math.hypot(screenX - sx, screenY - sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'citizen', id: c.id };
    }
  }
  if (best) return best;

  // 2. Raiders & Horse Carriages
  for (const r of snapshot.raiders) {
    const { sx, sy } = toScreen(r.x, r.y, 16);
    const d = Math.hypot(screenX - sx, screenY - sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'raider', id: r.id };
    }
  }
  for (const cart of snapshot.carriages) {
    const { sx, sy } = toScreen(cart.x, cart.y, 12);
    const d = Math.hypot(screenX - sx, screenY - sy);
    if (d < Math.max(38, 34 * zoom)) {
      return { kind: 'carriage', id: cart.id };
    }
  }
  if (best) return best;

  // 3. Rival tribe members, pets & wildlife
  for (const m of snapshot.tribeMembers) {
    const { sx, sy } = toScreen(m.x, m.y, 16);
    const d = Math.hypot(screenX - sx, screenY - sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'tribeMember', id: m.id };
    }
  }
  for (const p of snapshot.pets) {
    const { sx, sy } = toScreen(p.x, p.y, 8);
    const d = Math.hypot(screenX - sx, screenY - sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'pet', id: p.id };
    }
  }
  for (const w of snapshot.wildlife) {
    const { sx, sy } = toScreen(w.x, w.y, 10);
    const d = Math.hypot(screenX - sx, screenY - sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'wildlife', id: w.id };
    }
  }
  if (best) return best;

  // 4. Buildings
  let bestBldDist = Math.max(44, 38 * zoom);
  for (const b of snapshot.buildings) {
    const { sx, sy } = toScreen(b.x, b.y, 20);
    const d = Math.hypot(screenX - sx, screenY - sy);
    if (d < bestBldDist) {
      bestBldDist = d;
      best = { kind: 'building', id: b.id };
    }
  }

  return best;
}
