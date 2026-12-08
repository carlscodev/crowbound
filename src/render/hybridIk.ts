/**
 * Zero-Allocation Analytic 2-Bone Hybrid Inverse Kinematics Solver (60 FPS Mobile-Ready):
 *
 * Combines Forward Kinematics (procedural gait cycles, work swings, carry poses, head look-at)
 * with exact Law-of-Cosines 2-Bone Inverse Kinematics in the character's local sagittal plane
 * so voxel legs plant cleanly onto sloped/terraced voxel terrain and arms bend naturally at
 * elbows when holding torches, carrying crates/logs, swinging tools, or aiming bows!
 */

export interface TwoBoneIkResult {
  /** Pitch angle (radians, around local X) for the upper segment (thigh / upper arm) */
  upperPitch: number;
  /** Pitch angle (radians, around local X) for the lower segment (shin / forearm) */
  lowerPitch: number;
  /** Midpoint position in local sagittal plane (forward Z, vertical Y) for upper segment center */
  upperMidZ: number;
  upperMidY: number;
  /** Midpoint position in local sagittal plane (forward Z, vertical Y) for lower segment center */
  lowerMidZ: number;
  lowerMidY: number;
  /** Joint (knee / elbow) position in local sagittal plane */
  jointZ: number;
  jointY: number;
  /** Resolved end-effector (foot / hand) position in local sagittal plane */
  endZ: number;
  endY: number;
}

export function createIkScratch(): TwoBoneIkResult {
  return {
    upperPitch: 0,
    lowerPitch: 0,
    upperMidZ: 0,
    upperMidY: 0,
    lowerMidZ: 0,
    lowerMidY: 0,
    jointZ: 0,
    jointY: 0,
    endZ: 0,
    endY: 0,
  };
}

/**
 * Solves exact 2-bone analytic IK in local character sagittal coordinates:
 * - Origin (0, 0) = root joint (hip or shoulder)
 * - +Z = character forward, +Y = world up
 * - `bendSign`: `+1` bends the mid-joint forward (human knee), `-1` bends backward (human elbow!)
 *
 * Writes directly into `out` with ZERO heap allocations.
 */
export function solveTwoBoneIkSagittal(
  targetZ: number,
  targetY: number,
  lenUpper: number,
  lenLower: number,
  bendSign: 1 | -1,
  out: TwoBoneIkResult,
): TwoBoneIkResult {
  const minReach = Math.abs(lenUpper - lenLower) + 0.015;
  const maxReach = (lenUpper + lenLower) * 0.992;
  let dist = Math.hypot(targetZ, targetY);
  let tz = targetZ;
  let ty = targetY;

  if (dist < 0.0001) {
    ty = -minReach;
    tz = 0;
    dist = minReach;
  } else if (dist > maxReach) {
    const scale = maxReach / dist;
    tz *= scale;
    ty *= scale;
    dist = maxReach;
  } else if (dist < minReach) {
    const scale = minReach / dist;
    tz *= scale;
    ty *= scale;
    dist = minReach;
  }

  // Angle from straight down (-Y axis) toward +Z forward
  const baseAngle = Math.atan2(tz, -ty);

  // Law of cosines for upper-bone offset angle alpha
  const cosAlpha = Math.max(
    -1,
    Math.min(1, (lenUpper * lenUpper + dist * dist - lenLower * lenLower) / (2 * lenUpper * dist)),
  );
  const alpha = Math.acos(cosAlpha);

  // Upper segment direction angle measured from straight down (-Y) toward +Z
  const upperDir = baseAngle + bendSign * alpha;
  const jz = Math.sin(upperDir) * lenUpper;
  const jy = -Math.cos(upperDir) * lenUpper;

  // Lower segment direction from joint -> resolved end-effector
  const lowerDz = tz - jz;
  const lowerDy = ty - jy;
  const lowerDir = Math.atan2(lowerDz, -lowerDy);

  // Three.js BoxGeometry extends along Y; rotating around local +X by `-dir` tilts bottom (-Y) toward +Z!
  out.upperPitch = -upperDir;
  out.lowerPitch = -lowerDir;
  out.jointZ = jz;
  out.jointY = jy;
  out.endZ = tz;
  out.endY = ty;
  out.upperMidZ = jz * 0.5;
  out.upperMidY = jy * 0.5;
  out.lowerMidZ = (jz + tz) * 0.5;
  out.lowerMidY = (jy + ty) * 0.5;
  return out;
}

/**
 * Evaluates a hybrid foot-planting target in character sagittal coordinates:
 * - During stance phase, the foot glides backward at ground height (`slopeY`), staying planted!
 * - During swing phase, the foot lifts in a crisp parabolic arc and reaches forward!
 */
export function computeHybridFootTarget(
  phase: number,
  strideScale: number,
  stepLen: number,
  stepHeight: number,
  hipHeight: number,
  groundDeltaY: number,
): { tz: number; ty: number } {
  const sinP = Math.sin(phase);
  const cosP = Math.cos(phase);
  const tz = sinP * stepLen * strideScale;
  // Positive cosP = swing phase lifting the foot smoothly; negative = stance phase locked to terrain!
  const lift = cosP > 0 ? Math.pow(cosP, 0.85) * stepHeight * strideScale : 0;
  const ty = -hipHeight + groundDeltaY + lift;
  return { tz, ty };
}
