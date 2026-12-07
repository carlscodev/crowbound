/**
 * Helpers to paint tangent-space RGB normal maps onto an offscreen 2D canvas
 * matching the procedural albedo atlas so directional sun/moon lighting works per-pixel.
 */

export function normalColor(nx: number, ny: number, nz: number): string {
  const len = Math.hypot(nx, ny, nz) || 1;
  const r = Math.round(((nx / len) * 0.5 + 0.5) * 255);
  const g = Math.round(((ny / len) * 0.5 + 0.5) * 255);
  const b = Math.round(((nz / len) * 0.5 + 0.5) * 255);
  return `rgb(${r},${g},${b})`;
}

export const NORMAL_FLAT = normalColor(0, 0, 1);
export const NORMAL_FRONT_WALL = normalColor(0, -0.52, 0.85);
export const NORMAL_LEFT_WALL = normalColor(-0.68, -0.25, 0.68);
export const NORMAL_RIGHT_WALL = normalColor(0.68, -0.25, 0.68);
export const NORMAL_ROOF_LEFT = normalColor(-0.56, -0.32, 0.76);
export const NORMAL_ROOF_RIGHT = normalColor(0.56, -0.32, 0.76);
export const NORMAL_ROOF_SOUTH = normalColor(0, -0.45, 0.89);

/**
 * Paints a smooth hemispherical dome normal (ideal for tree canopies, shrubs, boulders, character bodies).
 */
export function drawNormalDome(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): void {
  const x0 = Math.floor(cx - rx);
  const y0 = Math.floor(cy - ry);
  const w = Math.max(1, Math.ceil(rx * 2));
  const h = Math.max(1, Math.ceil(ry * 2));
  const img = ctx.getImageData(x0, y0, w, h);
  const data = img.data;

  for (let py = 0; py < h; py++) {
    const ny = ((y0 + py - cy) / ry) * -0.9;
    for (let px = 0; px < w; px++) {
      const nx = ((x0 + px - cx) / rx) * 0.9;
      const d2 = nx * nx + ny * ny;
      if (d2 > 0.98) continue;
      const nz = Math.sqrt(Math.max(0.05, 1 - d2));
      const idx = (py * w + px) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, x0, y0);
}
