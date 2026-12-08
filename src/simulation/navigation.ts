import { BuildingKind } from '../core/constants.ts';
import type { EcsWorld } from './ecs.ts';

function isWallAt(ecs: EcsWorld, wx: number, wy: number, includeMiniFence: boolean): boolean {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0) continue;
    const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
    if (kind === BuildingKind.Palisade || (includeMiniFence && kind === BuildingKind.MiniFence)) {
      const r = kind === BuildingKind.MiniFence ? 0.56 : 0.72;
      if (Math.hypot((ecs.bldX[b] ?? 0) - wx, (ecs.bldY[b] ?? 0) - wy) < r) {
        return true;
      }
    }
  }
  return false;
}

function isGateAt(ecs: EcsWorld, wx: number, wy: number, allowMiniGate: boolean): boolean {
  for (let b = 0; b < ecs.buildingCount; b++) {
    if ((ecs.bldActive[b] ?? 0) === 0) continue;
    const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
    if (kind === BuildingKind.Gate || (allowMiniGate && kind === BuildingKind.MiniGate)) {
      if (Math.hypot((ecs.bldX[b] ?? 0) - wx, (ecs.bldY[b] ?? 0) - wy) < 0.85) {
        return true;
      }
    }
  }
  return false;
}

export function segmentHitsSolidWall(
  ecs: EcsWorld,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  includeMiniFence: boolean,
  allowMiniGate: boolean,
): boolean {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  if (dist < 0.45) return false;
  const steps = Math.min(18, Math.max(2, Math.ceil(dist / 0.65)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = x0 + (x1 - x0) * t;
    const sy = y0 + (y1 - y0) * t;
    if (isGateAt(ecs, sx, sy, allowMiniGate)) continue;
    if (isWallAt(ecs, sx, sy, includeMiniFence)) return true;
  }
  return false;
}

/**
 * Smart Gate & Wall-Around Waypoint Router used by Citizens, Pets & Livestock:
 * - Detects when a direct path intersects a Palisade or MiniFence
 * - Actively finds the nearest Gate / MiniGate that crosses cleanly to the destination
 * - If no Gate exists, skirts tangentially around the open end of the wall instead of staring stuck!
 */
export function computeWallAwareWaypoint(
  ecs: EcsWorld,
  x: number,
  y: number,
  tx: number,
  ty: number,
  opts: { allowGates: boolean; allowMiniGates: boolean; blockedByMiniFence: boolean },
): { wx: number; wy: number; blocked: boolean } {
  const hits = segmentHitsSolidWall(
    ecs,
    x,
    y,
    tx,
    ty,
    opts.blockedByMiniFence,
    opts.allowMiniGates,
  );
  if (!hits) {
    return { wx: tx, wy: ty, blocked: false };
  }

  // 1. Seek nearest usable Gate / MiniGate bridging current side to target side
  let bestGateX = 0;
  let bestGateY = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let foundGate = false;

  if (opts.allowGates || opts.allowMiniGates) {
    for (let b = 0; b < ecs.buildingCount; b++) {
      if ((ecs.bldActive[b] ?? 0) === 0) continue;
      const kind = (ecs.bldKind[b] ?? 0) as BuildingKind;
      const usable =
        (opts.allowGates && kind === BuildingKind.Gate) ||
        (opts.allowMiniGates && kind === BuildingKind.MiniGate);
      if (!usable) continue;

      const gx = ecs.bldX[b] ?? 0;
      const gy = ecs.bldY[b] ?? 0;
      const dSelf = Math.hypot(gx - x, gy - y);
      if (dSelf > 26) continue;
      const dGoal = Math.hypot(gx - tx, gy - ty);
      const score = dSelf + dGoal * 0.85;
      if (score < bestScore) {
        bestScore = score;
        bestGateX = gx;
        bestGateY = gy;
        foundGate = true;
      }
    }
  }

  if (foundGate) {
    const dGate = Math.hypot(bestGateX - x, bestGateY - y);
    if (dGate > 0.75) {
      return { wx: bestGateX, wy: bestGateY, blocked: true };
    }
    // Right in the gate threshold -> push 1.6 tiles cleanly through toward the destination!
    const ang = Math.atan2(ty - bestGateY, tx - bestGateX);
    return {
      wx: bestGateX + Math.cos(ang) * 1.8,
      wy: bestGateY + Math.sin(ang) * 1.8,
      blocked: false,
    };
  }

  // 2. No gate found -> probe left & right flanking waypoints to walk smoothly around open wall ends
  const baseAng = Math.atan2(ty - y, tx - x);
  for (const offset of [0.95, -0.95, 1.55, -1.55, 2.2, -2.2]) {
    const px = x + Math.cos(baseAng + offset) * 2.6;
    const py = y + Math.sin(baseAng + offset) * 2.6;
    if (!segmentHitsSolidWall(ecs, x, y, px, py, opts.blockedByMiniFence, opts.allowMiniGates)) {
      return { wx: px, wy: py, blocked: true };
    }
  }

  return { wx: x, wy: y, blocked: true };
}
