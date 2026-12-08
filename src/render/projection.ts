import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';
import type { DioramaCamera } from './camera.ts';
import { WATER_LEVEL, sampleTerrainHeight, sampleWalkHeight } from './geometryKit.ts';

/**
 * Raycasts a tap onto the 3D water/ground plane.
 */
export function screenToWorld3D(
  screenX: number,
  screenY: number,
  camera: DioramaCamera,
  viewportW: number,
  viewportH: number,
): { wx: number; wy: number } {
  return camera.screenToGroundWorld(screenX, screenY, viewportW, viewportH, WATER_LEVEL);
}

/**
 * Mobile-generous 3D screen-projected picking across all living citizens, raiders,
 * horse carriages, tribal envoys, pets, wildlife, and medieval buildings from any orbit angle.
 */
export function pickEntityAtScreen3D(
  screenX: number,
  screenY: number,
  camera: DioramaCamera,
  viewportW: number,
  viewportH: number,
  snapshot: WorldSnapshot,
): SelectionTarget | null {
  const seed = snapshot.seed;
  const hitSlop = Math.max(28, 24 * camera.zoom);
  let best: SelectionTarget | null = null;
  let bestDist = hitSlop;

  // 1. Citizens (highest tap priority)
  for (const c of snapshot.citizens) {
    const gy = sampleWalkHeight(seed, c.x, c.y);
    const p = camera.projectWorldToScreen(c.x, gy + 0.55, c.y, viewportW, viewportH);
    if (!p.inFront) continue;
    const d = Math.hypot(screenX - p.sx, screenY - p.sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'citizen', id: c.id };
    }
  }
  if (best) return best;

  // 2. Raiders & Horse Carriages
  for (const r of snapshot.raiders) {
    const gy = sampleWalkHeight(seed, r.x, r.y);
    const p = camera.projectWorldToScreen(r.x, gy + 0.55, r.y, viewportW, viewportH);
    if (!p.inFront) continue;
    const d = Math.hypot(screenX - p.sx, screenY - p.sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'raider', id: r.id };
    }
  }
  for (const cart of snapshot.carriages) {
    const gy = sampleWalkHeight(seed, cart.x, cart.y);
    const p = camera.projectWorldToScreen(cart.x, gy + 0.45, cart.y, viewportW, viewportH);
    if (!p.inFront) continue;
    const d = Math.hypot(screenX - p.sx, screenY - p.sy);
    if (d < Math.max(40, 36 * camera.zoom)) {
      return { kind: 'carriage', id: cart.id };
    }
  }
  if (best) return best;

  // 3. Rival tribe members, pets & wildlife
  for (const m of snapshot.tribeMembers) {
    const gy = sampleWalkHeight(seed, m.x, m.y);
    const p = camera.projectWorldToScreen(m.x, gy + 0.55, m.y, viewportW, viewportH);
    if (!p.inFront) continue;
    const d = Math.hypot(screenX - p.sx, screenY - p.sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'tribeMember', id: m.id };
    }
  }
  for (const pet of snapshot.pets) {
    const gy = sampleWalkHeight(seed, pet.x, pet.y);
    const p = camera.projectWorldToScreen(pet.x, gy + 0.25, pet.y, viewportW, viewportH);
    if (!p.inFront) continue;
    const d = Math.hypot(screenX - p.sx, screenY - p.sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'pet', id: pet.id };
    }
  }
  for (const live of snapshot.livestock) {
    const gy = sampleWalkHeight(seed, live.x, live.y);
    const p = camera.projectWorldToScreen(live.x, gy + 0.30, live.y, viewportW, viewportH);
    if (!p.inFront) continue;
    const d = Math.hypot(screenX - p.sx, screenY - p.sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'livestock', id: live.id };
    }
  }
  for (const w of snapshot.wildlife) {
    const gy = sampleWalkHeight(seed, w.x, w.y);
    const p = camera.projectWorldToScreen(w.x, gy + 0.35, w.y, viewportW, viewportH);
    if (!p.inFront) continue;
    const d = Math.hypot(screenX - p.sx, screenY - p.sy);
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'wildlife', id: w.id };
    }
  }
  if (best) return best;

  // 4. Buildings
  let bestBldDist = Math.max(46, 40 * camera.zoom);
  for (const b of snapshot.buildings) {
    const gy = sampleTerrainHeight(seed, b.x, b.y);
    const p = camera.projectWorldToScreen(b.x, gy + 0.75, b.y, viewportW, viewportH);
    if (!p.inFront) continue;
    const d = Math.hypot(screenX - p.sx, screenY - p.sy);
    if (d < bestBldDist) {
      bestBldDist = d;
      best = { kind: 'building', id: b.id };
    }
  }

  return best;
}
