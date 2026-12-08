import type { WallShapeMode } from '../core/constants.ts';

export interface WallGridCell {
  x: number;
  y: number;
}

export const MAX_WALL_BATCH_CELLS = 160;
export const MAX_WALL_SHAPE_RADIUS = 18;

function pushUnique(out: WallGridCell[], seen: Set<string>, x: number, y: number, limit: number): void {
  if (out.length >= limit) return;
  const rx = Math.round(x);
  const ry = Math.round(y);
  const key = `${rx},${ry}`;
  if (seen.has(key)) return;
  seen.add(key);
  out.push({ x: rx, y: ry });
}

/**
 * 4-connected Bresenham rasterizer: guarantees every consecutive tile shares a cardinal edge
 * so 3D curtain walls NEVER leave diagonal gaps when drawing diagonal lines, circles, polygons or freehand strokes.
 */
function append4ConnectedSegment(
  out: WallGridCell[],
  seen: Set<string>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  limit: number,
  preferRadiusCenter?: { cx: number; cy: number; r: number },
): void {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);

  pushUnique(out, seen, cx, cy, limit);
  if (cx === tx && cy === ty) return;

  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  let guard = 0;
  const maxSteps = (dx + dy) * 2 + 8;
  while ((cx !== tx || cy !== ty) && out.length < limit && guard++ < maxSteps) {
    const e2 = err * 2;
    const stepX = e2 > -dy;
    const stepY = e2 < dx;

    if (stepX && stepY) {
      // Diagonal step: insert a 4-connected cardinal elbow so wall spans stay 100% airtight!
      let pickXFirst = dx >= dy;
      if (preferRadiusCenter) {
        const errA = Math.abs(Math.hypot(cx + sx - preferRadiusCenter.cx, cy - preferRadiusCenter.cy) - preferRadiusCenter.r);
        const errB = Math.abs(Math.hypot(cx - preferRadiusCenter.cx, cy + sy - preferRadiusCenter.cy) - preferRadiusCenter.r);
        pickXFirst = errA <= errB;
      }
      if (pickXFirst) {
        cx += sx;
        pushUnique(out, seen, cx, cy, limit);
        cy += sy;
        pushUnique(out, seen, cx, cy, limit);
      } else {
        cy += sy;
        pushUnique(out, seen, cx, cy, limit);
        cx += sx;
        pushUnique(out, seen, cx, cy, limit);
      }
      err += dx - dy;
    } else if (stepX) {
      cx += sx;
      err -= dy;
      pushUnique(out, seen, cx, cy, limit);
    } else if (stepY) {
      cy += sy;
      err += dx;
      pushUnique(out, seen, cx, cy, limit);
    }
  }
}

export function generateWallShapeCells(
  shape: WallShapeMode,
  start: WallGridCell,
  end: WallGridCell,
  freehandPath?: readonly WallGridCell[],
  limit = MAX_WALL_BATCH_CELLS,
): WallGridCell[] {
  const out: WallGridCell[] = [];
  const seen = new Set<string>();
  const sx = Math.round(start.x);
  const sy = Math.round(start.y);
  const ex = Math.round(end.x);
  const ey = Math.round(end.y);

  if (shape === 'freehand') {
    const pts = freehandPath && freehandPath.length > 0 ? freehandPath : [start, end];
    let prev = pts[0]!;
    pushUnique(out, seen, prev.x, prev.y, limit);
    for (let i = 1; i < pts.length && out.length < limit; i++) {
      const cur = pts[i]!;
      append4ConnectedSegment(out, seen, prev.x, prev.y, cur.x, cur.y, limit);
      prev = cur;
    }
    return out;
  }

  if (shape === 'line') {
    append4ConnectedSegment(out, seen, sx, sy, ex, ey, limit);
    return out;
  }

  if (shape === 'rect') {
    const minX = Math.min(sx, ex);
    const maxX = Math.max(sx, ex);
    const minY = Math.min(sy, ey);
    const maxY = Math.max(sy, ey);
    // Clamp huge drags around start
    const clampedMinX = Math.max(sx - MAX_WALL_SHAPE_RADIUS * 2, minX);
    const clampedMaxX = Math.min(sx + MAX_WALL_SHAPE_RADIUS * 2, maxX);
    const clampedMinY = Math.max(sy - MAX_WALL_SHAPE_RADIUS * 2, minY);
    const clampedMaxY = Math.min(sy + MAX_WALL_SHAPE_RADIUS * 2, maxY);

    if (clampedMinX === clampedMaxX && clampedMinY === clampedMaxY) {
      pushUnique(out, seen, clampedMinX, clampedMinY, limit);
      return out;
    }
    for (let x = clampedMinX; x <= clampedMaxX; x++) pushUnique(out, seen, x, clampedMinY, limit);
    for (let y = clampedMinY + 1; y <= clampedMaxY; y++) pushUnique(out, seen, clampedMaxX, y, limit);
    if (clampedMaxY > clampedMinY) {
      for (let x = clampedMaxX - 1; x >= clampedMinX; x--) pushUnique(out, seen, x, clampedMaxY, limit);
    }
    if (clampedMaxX > clampedMinX) {
      for (let y = clampedMaxY - 1; y > clampedMinY; y--) pushUnique(out, seen, clampedMinX, y, limit);
    }
    return out;
  }

  if (shape === 'circle') {
    const rawR = Math.hypot(ex - sx, ey - sy);
    const r = Math.min(MAX_WALL_SHAPE_RADIUS, Math.round(rawR));
    if (r <= 0) {
      pushUnique(out, seen, sx, sy, limit);
      return out;
    }
    if (r === 1) {
      // Compact 3x3 ring around center
      return generateWallShapeCells('rect', { x: sx - 1, y: sy - 1 }, { x: sx + 1, y: sy + 1 }, undefined, limit);
    }
    const samples = Math.max(36, Math.ceil(2 * Math.PI * r * 3.2));
    const ringPts: WallGridCell[] = [];
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * Math.PI * 2;
      const px = sx + Math.round(Math.cos(a) * r);
      const py = sy + Math.round(Math.sin(a) * r);
      const last = ringPts[ringPts.length - 1];
      if (!last || last.x !== px || last.y !== py) {
        ringPts.push({ x: px, y: py });
      }
    }
    const radiusPref = { cx: sx, cy: sy, r };
    for (let i = 0; i < ringPts.length && out.length < limit; i++) {
      const a = ringPts[i]!;
      const b = ringPts[(i + 1) % ringPts.length]!;
      append4ConnectedSegment(out, seen, a.x, a.y, b.x, b.y, limit, radiusPref);
    }
    return out;
  }

  // shape === 'octagon' — rotatable 8-sided medieval bastion fortress!
  const rawR = Math.hypot(ex - sx, ey - sy);
  const r = Math.min(MAX_WALL_SHAPE_RADIUS, Math.round(rawR));
  if (r <= 1) {
    return generateWallShapeCells('circle', start, end, undefined, limit);
  }
  const baseAngle = Math.atan2(ey - sy, ex - sx);
  const verts: WallGridCell[] = [];
  for (let k = 0; k < 8; k++) {
    const a = baseAngle + (k * Math.PI) / 4;
    verts.push({
      x: sx + Math.round(Math.cos(a) * r),
      y: sy + Math.round(Math.sin(a) * r),
    });
  }
  for (let k = 0; k < 8 && out.length < limit; k++) {
    const a = verts[k]!;
    const b = verts[(k + 1) % 8]!;
    append4ConnectedSegment(out, seen, a.x, a.y, b.x, b.y, limit);
  }
  return out;
}
