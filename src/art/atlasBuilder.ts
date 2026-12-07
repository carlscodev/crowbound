import { SeededRng } from '../core/rng.ts';
import {
  NORMAL_FLAT,
  NORMAL_FRONT_WALL,
  NORMAL_RIGHT_WALL,
  NORMAL_ROOF_LEFT,
  NORMAL_ROOF_RIGHT,
  NORMAL_ROOF_SOUTH,
  drawNormalDome,
  normalColor,
} from './normalAtlas.ts';
import { WORLD_PALETTE } from './palette.ts';

export const ATLAS_SIZE = 2048;

export interface AtlasRegion {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
}

export type SpriteKey =
  | 'tile_grass_0'
  | 'tile_grass_1'
  | 'tile_meadow_0'
  | 'tile_meadow_1'
  | 'tile_forest'
  | 'tile_sand'
  | 'tile_highland'
  | 'tile_cliff'
  | 'tile_footpath'
  | 'prop_oak'
  | 'prop_pine'
  | 'prop_birch'
  | 'prop_rock'
  | 'prop_berry'
  | 'prop_stump'
  | 'bld_townhall'
  | 'bld_granary'
  | 'bld_lumberyard'
  | 'bld_shrine'
  | 'bld_smithy'
  | 'bld_mine'
  | 'bld_market_0'
  | 'bld_market_1'
  | 'bld_house_s0'
  | 'bld_house_s1'
  | 'bld_house_s2'
  | 'bld_house_s3_0'
  | 'bld_house_s3_1'
  | 'bld_house_s3_2'
  | 'bld_palisade'
  | 'bld_gate'
  | 'bld_tribe_tent'
  | 'bld_tribe_fire'
  | 'stock_wood'
  | 'stock_stone'
  | 'stock_food'
  | 'stock_pelts'
  | 'stock_iron'
  | 'unit_alcalde'
  | 'unit_guardia'
  | 'unit_comerciante'
  | 'unit_constructor'
  | 'unit_cazador'
  | 'unit_recolector'
  | 'unit_pescador'
  | 'unit_aprendiz'
  | 'unit_woman_overlay'
  | 'unit_tribe'
  | 'unit_raider'
  | 'unit_horse'
  | 'cart_body'
  | 'cart_wheel'
  | 'pet_dog'
  | 'pet_cat'
  | 'wild_deer'
  | 'wild_boar'
  | 'wild_wolf'
  | 'item_wood'
  | 'item_stone'
  | 'item_iron'
  | 'item_meat'
  | 'item_fish'
  | 'item_food'
  | 'item_pelts'
  | 'item_torch'
  | 'item_axe'
  | 'item_pickaxe'
  | 'item_mallet'
  | 'item_sword'
  | 'item_spear'
  | 'item_bow'
  | 'item_staff'
  | 'fx_shadow'
  | 'fx_glow'
  | 'fx_smoke'
  | 'fx_dust'
  | 'fx_heart'
  | 'fx_rod'
  | 'fx_clash'
  | 'fx_alert'
  | 'fx_select_ring'
  | 'fx_flame_outer'
  | 'fx_flame_core'
  | 'fx_ember'
  | 'fx_chosen_aura'
  | 'fx_ring_wave'
  | 'fx_arrow'
  | 'fx_firefly';

export interface ProceduralAtlas {
  albedoCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  regions: Record<SpriteKey, AtlasRegion>;
}

class AtlasPacker {
  readonly albedoCanvas: HTMLCanvasElement;
  readonly normalCanvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly nctx: CanvasRenderingContext2D;
  readonly regions = {} as Record<SpriteKey, AtlasRegion>;

  private cursorX = 4;
  private cursorY = 4;
  private rowHeight = 0;

  constructor() {
    this.albedoCanvas = document.createElement('canvas');
    this.albedoCanvas.width = ATLAS_SIZE;
    this.albedoCanvas.height = ATLAS_SIZE;
    const ctx = this.albedoCanvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable for albedo atlas');
    this.ctx = ctx;

    this.normalCanvas = document.createElement('canvas');
    this.normalCanvas.width = ATLAS_SIZE;
    this.normalCanvas.height = ATLAS_SIZE;
    const nctx = this.normalCanvas.getContext('2d');
    if (!nctx) throw new Error('Canvas 2D context unavailable for normal atlas');
    this.nctx = nctx;

    this.nctx.fillStyle = NORMAL_FLAT;
    this.nctx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  }

  add(
    key: SpriteKey,
    w: number,
    h: number,
    anchorX: number,
    anchorY: number,
    draw: (ctx: CanvasRenderingContext2D, nctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void,
  ): void {
    const pad = 4;
    if (this.cursorX + w + pad >= ATLAS_SIZE) {
      this.cursorX = 4;
      this.cursorY += this.rowHeight + pad;
      this.rowHeight = 0;
    }
    const x = this.cursorX;
    const y = this.cursorY;
    this.cursorX += w + pad;
    if (h > this.rowHeight) this.rowHeight = h;

    this.ctx.save();
    this.nctx.save();
    draw(this.ctx, this.nctx, x, y, w, h);
    this.ctx.restore();
    this.nctx.restore();

    this.regions[key] = {
      u0: (x + 0.5) / ATLAS_SIZE,
      v0: (y + 0.5) / ATLAS_SIZE,
      u1: (x + w - 0.5) / ATLAS_SIZE,
      v1: (y + h - 0.5) / ATLAS_SIZE,
      w,
      h,
      anchorX,
      anchorY,
    };
  }
}

function drawTerrainTile(
  ctx: CanvasRenderingContext2D,
  nctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  base: string,
  accentA: string,
  accentB: string,
  rng: SeededRng,
  mode: 'grass' | 'sand' | 'cliff' | 'highland' | 'footpath',
): void {
  if (mode === 'footpath') {
    const grad = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, 4, x + w * 0.5, y + h * 0.5, w * 0.48);
    grad.addColorStop(0, 'rgba(138,114,82,0.86)');
    grad.addColorStop(0.65, 'rgba(124,102,72,0.48)');
    grad.addColorStop(1, 'rgba(124,102,72,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = rng.chance(0.5) ? 'rgba(84,68,46,0.34)' : 'rgba(176,154,122,0.28)';
      ctx.beginPath();
      ctx.arc(x + rng.range(10, w - 10), y + rng.range(10, h - 10), rng.range(1, 2.5), 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);
  nctx.fillStyle = NORMAL_FLAT;
  nctx.fillRect(x, y, w, h);

  // Layered painterly ground dappling
  for (let i = 0; i < 28; i++) {
    ctx.fillStyle = rng.chance(0.5) ? accentA : accentB;
    ctx.globalAlpha = rng.range(0.14, 0.30);
    ctx.beginPath();
    ctx.ellipse(
      x + rng.range(2, w - 2),
      y + rng.range(2, h - 2),
      rng.range(4, 11),
      rng.range(2.5, 7),
      rng.range(0, Math.PI),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (mode === 'grass') {
    for (let i = 0; i < 14; i++) {
      const gx = x + rng.range(5, w - 5);
      const gy = y + rng.range(7, h - 4);
      ctx.strokeStyle = rng.chance(0.5) ? accentA : accentB;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx - 1.6, gy - 4.2);
      ctx.moveTo(gx + 1.4, gy);
      ctx.lineTo(gx + 2.6, gy - 3.6);
      ctx.stroke();
    }
  } else if (mode === 'sand') {
    for (let i = 0; i < 32; i++) {
      ctx.fillStyle = rng.chance(0.55) ? '#d0c09a' : '#8f7d58';
      ctx.fillRect(x + rng.range(2, w - 2), y + rng.range(2, h - 2), 2.2, 1.5);
    }
  } else if (mode === 'cliff' || mode === 'highland') {
    const ledgeH = mode === 'cliff' ? 20 : 12;
    const lg = ctx.createLinearGradient(0, y + h - ledgeH, 0, y + h);
    lg.addColorStop(0, WORLD_PALETTE.cliffHighlight);
    lg.addColorStop(0.25, WORLD_PALETTE.cliffFace);
    lg.addColorStop(1, WORLD_PALETTE.cliffShadow);
    ctx.fillStyle = lg;
    ctx.fillRect(x, y + h - ledgeH, w, ledgeH);
    ctx.strokeStyle = 'rgba(20,18,16,0.45)';
    ctx.lineWidth = 1.2;
    for (let cx = 10; cx < w - 6; cx += 13) {
      ctx.beginPath();
      ctx.moveTo(x + cx, y + h - ledgeH + 2);
      ctx.lineTo(x + cx + rng.range(-3, 3), y + h - 2);
      ctx.stroke();
    }
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(x, y + h - ledgeH, w, ledgeH);
  }
}

/**
 * Premium Medieval 2.5D Half-Timber House with stone ashlar masonry, mortar joints,
 * beveled oak knee-braces, recessed paneled oak door, hinged shutters, leaded glass,
 * flower box, overlapping roof tile courses, chimney soot cap & wrought-iron lantern.
 */
function drawHouseSprite(
  ctx: CanvasRenderingContext2D,
  nctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  stage: number,
  variant: number,
): void {
  const bx = x + 16;
  const by = y + h - 20;
  const bw = w - 32;
  const bh = 54;

  // Soft earth courtyard pad + ground AO
  const padGrad = ctx.createRadialGradient(x + w * 0.5, by + 5, 6, x + w * 0.5, by + 5, bw * 0.62);
  padGrad.addColorStop(0, 'rgba(64,54,40,0.52)');
  padGrad.addColorStop(1, 'rgba(64,54,40,0)');
  ctx.fillStyle = padGrad;
  ctx.fillRect(x, by - 14, w, 34);

  // Detailed ashlar stone plinth with mortar joints
  const plinthGrad = ctx.createLinearGradient(0, by - 13, 0, by + 3);
  plinthGrad.addColorStop(0, '#9c978c');
  plinthGrad.addColorStop(0.6, WORLD_PALETTE.stonePlinth);
  plinthGrad.addColorStop(1, '#58544d');
  ctx.fillStyle = plinthGrad;
  ctx.fillRect(bx, by - 12, bw, 15);
  ctx.strokeStyle = 'rgba(42,39,35,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bx, by - 5);
  ctx.lineTo(bx + bw, by - 5);
  for (let sx = bx + 11; sx < bx + bw - 4; sx += 13) {
    ctx.moveTo(sx, by - 12);
    ctx.lineTo(sx, by - 5);
    ctx.moveTo(sx + 6, by - 5);
    ctx.lineTo(sx + 6, by + 3);
  }
  ctx.stroke();
  // Subtle moss flecks at stone base
  ctx.fillStyle = 'rgba(72,98,54,0.45)';
  ctx.fillRect(bx + 3, by, 9, 3);
  ctx.fillRect(bx + bw - 14, by - 1, 10, 4);

  nctx.fillStyle = NORMAL_FRONT_WALL;
  nctx.fillRect(bx, by - 12, bw, 15);

  if (stage === 0) {
    ctx.fillStyle = WORLD_PALETTE.timberMid;
    ctx.fillRect(bx + 3, by - 15, bw - 6, 4);
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    for (const sx of [bx + 2, bx + bw - 6, bx + bw * 0.5 - 2]) {
      ctx.fillRect(sx, by - 26, 4, 26);
    }
    ctx.fillStyle = WORLD_PALETTE.timberLight;
    ctx.fillRect(bx + 14, by - 19, 30, 4);
    ctx.fillRect(bx + 18, by - 24, 25, 4);
    return;
  }

  if (stage === 1) {
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    for (const px of [bx + 2, bx + bw * 0.34, bx + bw * 0.66, bx + bw - 7]) {
      ctx.fillRect(px, by - bh, 5, bh);
    }
    ctx.fillRect(bx, by - bh, bw, 5);
    ctx.fillRect(bx, by - bh * 0.52, bw, 4);
    ctx.strokeStyle = WORLD_PALETTE.timberLight;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx + 4, by - 12);
    ctx.lineTo(bx + bw * 0.34, by - bh);
    ctx.moveTo(bx + bw - 5, by - 12);
    ctx.lineTo(bx + bw * 0.66, by - bh);
    ctx.stroke();
    ctx.fillStyle = '#aa885a';
    ctx.fillRect(bx - 7, by - 29, bw + 14, 4);
    ctx.fillStyle = '#6f5335';
    ctx.fillRect(bx - 6, by - 48, 3, 48);
    ctx.fillRect(bx + bw + 3, by - 48, 3, 48);
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(bx, by - bh, bw, bh);
    return;
  }

  // Stage 2 & 3: Warm lime-plaster facade with subtle vertical gradient & eave AO
  const wallGrad = ctx.createLinearGradient(0, by - bh, 0, by - 11);
  wallGrad.addColorStop(0, '#cfc2ab');
  wallGrad.addColorStop(0.22, '#e6dac5');
  wallGrad.addColorStop(1, '#d4c5ad');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(bx + 2, by - bh, bw - 4, bh - 10);

  // Shaded right gable return for crisp 2.5D volume
  ctx.fillStyle = '#b9ab94';
  ctx.fillRect(bx + bw - 15, by - bh, 13, bh - 10);

  // Heavy beveled dark oak framing + diagonal knee braces
  ctx.fillStyle = WORLD_PALETTE.timberDark;
  ctx.fillRect(bx, by - bh, 5, bh - 10);
  ctx.fillRect(bx + bw - 5, by - bh, 5, bh - 10);
  ctx.fillRect(bx + bw - 17, by - bh, 4, bh - 10);
  ctx.fillRect(bx, by - bh, bw, 5);
  ctx.fillRect(bx, by - bh * 0.54, bw, 4);
  ctx.strokeStyle = WORLD_PALETTE.timberDark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bx + 4, by - bh * 0.54);
  ctx.lineTo(bx + 15, by - bh + 4);
  ctx.moveTo(bx + bw - 17, by - bh * 0.54);
  ctx.lineTo(bx + bw - 28, by - bh + 4);
  ctx.stroke();

  // Recessed arched oak door with iron hinges & stone threshold step
  const doorX = bx + 13;
  const doorY = by - 33;
  ctx.fillStyle = '#534f48';
  ctx.fillRect(doorX - 3, doorY - 3, 21, 34);
  ctx.fillStyle = '#755336';
  ctx.fillRect(doorX, doorY, 15, 31);
  // Plank seams & iron strap hinges
  ctx.fillStyle = '#47311f';
  ctx.fillRect(doorX + 5, doorY, 1, 31);
  ctx.fillRect(doorX + 10, doorY, 1, 31);
  ctx.fillStyle = '#2d2c2b';
  ctx.fillRect(doorX, doorY + 6, 8, 2);
  ctx.fillRect(doorX, doorY + 21, 8, 2);
  ctx.fillStyle = '#deb564';
  ctx.beginPath();
  ctx.arc(doorX + 12, doorY + 15, 1.8, 0, Math.PI * 2);
  ctx.fill();
  // Stone doorstep
  ctx.fillStyle = '#9b968a';
  ctx.fillRect(doorX - 4, by + 1, 23, 4);

  // Leaded glass window with painted shutters & flower box
  const winX = bx + 42;
  const winY = by - 35;
  const shutterColor = variant === 0 ? '#4e6854' : variant === 1 ? '#4a6076' : '#7b5241';
  ctx.fillStyle = shutterColor;
  ctx.fillRect(winX - 6, winY, 6, 17);
  ctx.fillRect(winX + 15, winY, 6, 17);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(winX - 6, winY + 5, 6, 1);
  ctx.fillRect(winX - 6, winY + 11, 6, 1);
  ctx.fillRect(winX + 15, winY + 5, 6, 1);
  ctx.fillRect(winX + 15, winY + 11, 6, 1);

  ctx.fillStyle = '#272c34';
  ctx.fillRect(winX, winY, 15, 17);
  const glassGrad = ctx.createLinearGradient(winX, winY, winX + 15, winY + 17);
  glassGrad.addColorStop(0, 'rgba(248,196,104,0.72)');
  glassGrad.addColorStop(1, 'rgba(196,124,52,0.45)');
  ctx.fillStyle = glassGrad;
  ctx.fillRect(winX + 2, winY + 2, 11, 13);
  ctx.fillStyle = '#2e2924';
  ctx.fillRect(winX + 7, winY + 1, 1.5, 15);
  ctx.fillRect(winX + 1, winY + 8, 13, 1.5);

  // Flower box with lush greenery & blossoms
  ctx.fillStyle = WORLD_PALETTE.timberMid;
  ctx.fillRect(winX - 4, winY + 17, 23, 5);
  ctx.fillStyle = '#4f7f41';
  ctx.fillRect(winX - 3, winY + 14, 21, 4);
  ctx.fillStyle = variant === 1 ? '#e2b95f' : '#d26259';
  ctx.fillRect(winX - 1, winY + 13, 3, 3);
  ctx.fillRect(winX + 6, winY + 12, 3, 3);
  ctx.fillRect(winX + 13, winY + 13, 3, 3);

  nctx.fillStyle = NORMAL_FRONT_WALL;
  nctx.fillRect(bx, by - bh, bw - 15, bh + 3);
  nctx.fillStyle = NORMAL_RIGHT_WALL;
  nctx.fillRect(bx + bw - 15, by - bh, 15, bh + 3);

  if (stage === 2) {
    ctx.strokeStyle = WORLD_PALETTE.timberDark;
    ctx.lineWidth = 4;
    const peakY = by - bh - 36;
    ctx.beginPath();
    ctx.moveTo(bx - 7, by - bh + 2);
    ctx.lineTo(x + w * 0.5, peakY);
    ctx.lineTo(bx + bw + 7, by - bh + 2);
    ctx.stroke();
    ctx.strokeStyle = WORLD_PALETTE.timberLight;
    ctx.lineWidth = 2.5;
    for (let r = 0; r < 5; r++) {
      const rx = bx + 6 + (bw - 12) * (r / 4);
      ctx.beginPath();
      ctx.moveTo(rx, by - bh);
      ctx.lineTo(x + w * 0.5 + (rx - x - w * 0.5) * 0.5, peakY + 10);
      ctx.stroke();
    }
    return;
  }

  // Stage 3: Detailed multi-course pitched roof + stone chimney + wrought-iron wall lantern
  const roofMain =
    variant === 0
      ? WORLD_PALETTE.roofTerracotta
      : variant === 1
        ? WORLD_PALETTE.roofSlate
        : WORLD_PALETTE.roofThatch;
  const roofHi =
    variant === 0
      ? WORLD_PALETTE.roofTerracottaHi
      : variant === 1
        ? WORLD_PALETTE.roofSlateHi
        : WORLD_PALETTE.roofThatchHi;
  const roofDark = variant === 0 ? '#743b2a' : variant === 1 ? '#36434f' : '#8e733e';

  // Stone chimney with soot rim
  const chimX = bx + bw - 23;
  const chimY = by - bh - 47;
  ctx.fillStyle = WORLD_PALETTE.stonePlinth;
  ctx.fillRect(chimX, chimY, 13, 36);
  ctx.fillStyle = '#3b3835';
  ctx.fillRect(chimX - 2, chimY, 17, 5);
  nctx.fillStyle = NORMAL_FRONT_WALL;
  nctx.fillRect(chimX, chimY, 13, 36);

  // Pitched roof gradient
  const ridgeY = by - bh - 38;
  const roofGrad = ctx.createLinearGradient(0, ridgeY, 0, by - bh + 6);
  roofGrad.addColorStop(0, roofHi);
  roofGrad.addColorStop(0.55, roofMain);
  roofGrad.addColorStop(1, roofDark);
  ctx.fillStyle = roofGrad;
  ctx.beginPath();
  ctx.moveTo(bx - 12, by - bh + 5);
  ctx.lineTo(bx + 11, ridgeY);
  ctx.lineTo(bx + bw - 11, ridgeY);
  ctx.lineTo(bx + bw + 12, by - bh + 5);
  ctx.closePath();
  ctx.fill();

  // Overlapping shingle / thatch tile scallop courses
  ctx.strokeStyle = 'rgba(20,14,10,0.28)';
  ctx.lineWidth = 1.2;
  for (let row = 1; row <= 6; row++) {
    const t = row / 7;
    const ry = ridgeY + (by - bh + 5 - ridgeY) * t;
    const lx = bx + 11 - 23 * t;
    const rx = bx + bw - 11 + 23 * t;
    ctx.beginPath();
    ctx.moveTo(lx, ry);
    ctx.lineTo(rx, ry);
    ctx.stroke();
    // Vertical shingle notches
    for (let sx = lx + 6; sx < rx - 4; sx += 10) {
      ctx.beginPath();
      ctx.moveTo(sx + (row % 2) * 5, ry - 5);
      ctx.lineTo(sx + (row % 2) * 5, ry);
      ctx.stroke();
    }
  }

  // Timber ridge beam & eave shadow
  ctx.fillStyle = WORLD_PALETTE.timberDark;
  ctx.fillRect(bx + 9, ridgeY - 3, bw - 18, 5);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(bx, by - bh + 4, bw, 6);

  // Wrought-iron bracket & warm glass lantern
  ctx.fillStyle = '#252321';
  ctx.fillRect(doorX - 9, doorY + 4, 7, 2);
  ctx.fillRect(doorX - 9, doorY + 6, 6, 8);
  ctx.fillStyle = WORLD_PALETTE.lanternAmber;
  ctx.fillRect(doorX - 8, doorY + 7, 4, 6);

  nctx.fillStyle = NORMAL_ROOF_LEFT;
  nctx.beginPath();
  nctx.moveTo(bx - 12, by - bh + 5);
  nctx.lineTo(bx + 11, ridgeY);
  nctx.lineTo(x + w * 0.5, ridgeY);
  nctx.lineTo(x + w * 0.5, by - bh + 5);
  nctx.closePath();
  nctx.fill();

  nctx.fillStyle = NORMAL_ROOF_RIGHT;
  nctx.beginPath();
  nctx.moveTo(x + w * 0.5, by - bh + 5);
  nctx.lineTo(x + w * 0.5, ridgeY);
  nctx.lineTo(bx + bw - 11, ridgeY);
  nctx.lineTo(bx + bw + 12, by - bh + 5);
  nctx.closePath();
  nctx.fill();
}

function drawTreeSprite(
  ctx: CanvasRenderingContext2D,
  nctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: 'oak' | 'pine' | 'birch',
): void {
  const cx = x + w * 0.5;
  const baseY = y + h - 10;

  // Exposed roots & shaded bark trunk
  const trunkW = kind === 'birch' ? 8 : 11;
  const tg = ctx.createLinearGradient(cx - trunkW * 0.5, 0, cx + trunkW * 0.5, 0);
  if (kind === 'birch') {
    tg.addColorStop(0, '#e0dad0');
    tg.addColorStop(0.65, '#c8c0b4');
    tg.addColorStop(1, '#8c8478');
  } else {
    tg.addColorStop(0, '#6a4c32');
    tg.addColorStop(0.55, '#4c3522');
    tg.addColorStop(1, '#312215');
  }
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(cx - trunkW * 0.85, baseY + 1);
  ctx.quadraticCurveTo(cx - trunkW * 0.5, baseY - 12, cx - trunkW * 0.45, baseY - 38);
  ctx.lineTo(cx + trunkW * 0.45, baseY - 38);
  ctx.quadraticCurveTo(cx + trunkW * 0.5, baseY - 12, cx + trunkW * 0.85, baseY + 1);
  ctx.closePath();
  ctx.fill();

  if (kind === 'birch') {
    ctx.fillStyle = '#47423b';
    ctx.fillRect(cx - 3, baseY - 28, 4.5, 1.8);
    ctx.fillRect(cx - 1, baseY - 19, 4.5, 1.8);
    ctx.fillRect(cx - 4, baseY - 11, 4, 1.6);
  }
  nctx.fillStyle = NORMAL_FRONT_WALL;
  nctx.fillRect(cx - 6, baseY - 38, 12, 38);

  if (kind === 'pine') {
    const tiers = [
      { ty: baseY - 20, tw: 36, th: 30, c0: '#2d472e', c1: '#3d5c3e' },
      { ty: baseY - 39, tw: 29, th: 28, c0: '#355336', c1: '#496e49' },
      { ty: baseY - 56, tw: 22, th: 26, c0: '#3f6240', c1: '#598258' },
      { ty: baseY - 72, tw: 14, th: 20, c0: '#4d744d', c1: '#699466' },
    ];
    for (const tier of tiers) {
      const grad = ctx.createLinearGradient(cx - tier.tw, tier.ty - tier.th, cx + tier.tw, tier.ty);
      grad.addColorStop(0, tier.c1);
      grad.addColorStop(1, tier.c0);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx, tier.ty - tier.th);
      ctx.lineTo(cx - tier.tw, tier.ty);
      ctx.quadraticCurveTo(cx, tier.ty + 5, cx + tier.tw, tier.ty);
      ctx.closePath();
      ctx.fill();
    }
    drawNormalDome(nctx, cx, baseY - 50, 30, 38);
    return;
  }

  // Painterly layered leafy crown with inner deep shadow + sunlit highlights
  const deep = kind === 'oak' ? '#2c4627' : '#576d37';
  const dark = kind === 'oak' ? '#3d5e35' : '#6f8946';
  const mid = kind === 'oak' ? '#517845' : '#8aa657';
  const hi = kind === 'oak' ? '#70985c' : '#b2c872';

  const lobes: readonly [number, number, number, string][] = [
    [0, -42, 23, deep],
    [-18, -46, 18, dark],
    [18, -45, 17, dark],
    [-12, -59, 18, mid],
    [12, -57, 17, mid],
    [0, -64, 21, mid],
    [-8, -68, 13, hi],
    [6, -65, 11, hi],
  ];
  for (const [ox, oy, r, col] of lobes) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(cx + ox, baseY + oy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  drawNormalDome(nctx, cx, baseY - 56, 34, 30);
}

function drawCitizenSprite(
  ctx: CanvasRenderingContext2D,
  nctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  config: {
    tunic: string;
    tunicShade: string;
    cloak?: string;
    hat?: 'mayor' | 'helm' | 'straw' | 'hood' | 'cap' | 'band' | 'raider';
    scale?: number;
  },
): void {
  const sc = config.scale ?? 1;
  const cx = x + w * 0.5;
  const footY = y + h - 6;

  // Leather boots with stride shading
  ctx.fillStyle = '#2d231c';
  ctx.fillRect(cx - 5.5 * sc, footY - 10 * sc, 4.5 * sc, 10 * sc);
  ctx.fillRect(cx + 1.0 * sc, footY - 10 * sc, 4.5 * sc, 10 * sc);
  ctx.fillStyle = '#4c3b2e';
  ctx.fillRect(cx - 5.5 * sc, footY - 10 * sc, 4.5 * sc, 2.5 * sc);
  ctx.fillRect(cx + 1.0 * sc, footY - 10 * sc, 4.5 * sc, 2.5 * sc);

  // Flowing cloak behind torso
  if (config.cloak) {
    ctx.fillStyle = config.cloak;
    ctx.beginPath();
    ctx.moveTo(cx - 10.5 * sc, footY - 7 * sc);
    ctx.lineTo(cx - 7.5 * sc, footY - 28 * sc);
    ctx.lineTo(cx + 7.5 * sc, footY - 28 * sc);
    ctx.lineTo(cx + 10.5 * sc, footY - 7 * sc);
    ctx.closePath();
    ctx.fill();
  }

  // Shaded tunic with collar & fold depth
  const tg = ctx.createLinearGradient(cx - 8 * sc, 0, cx + 8 * sc, 0);
  tg.addColorStop(0, config.tunic);
  tg.addColorStop(0.65, config.tunic);
  tg.addColorStop(1, config.tunicShade);
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.roundRect(cx - 8.5 * sc, footY - 28 * sc, 17 * sc, 20 * sc, 4.5 * sc);
  ctx.fill();

  // Collar trim & brass-buckled leather belt
  ctx.fillStyle = 'rgba(235,224,200,0.45)';
  ctx.fillRect(cx - 4 * sc, footY - 28 * sc, 8 * sc, 2.5 * sc);
  ctx.fillStyle = '#382618';
  ctx.fillRect(cx - 8.5 * sc, footY - 16 * sc, 17 * sc, 3.2 * sc);
  ctx.fillStyle = '#d4ad5c';
  ctx.fillRect(cx - 1.5 * sc, footY - 16 * sc, 3 * sc, 3.2 * sc);

  // Subtle shaded arms
  ctx.fillStyle = config.tunicShade;
  ctx.fillRect(cx - 10.5 * sc, footY - 25 * sc, 3 * sc, 11 * sc);
  ctx.fillRect(cx + 7.5 * sc, footY - 25 * sc, 3 * sc, 11 * sc);

  // Head with gentle warm skin gradient
  const sg = ctx.createRadialGradient(cx - 2 * sc, footY - 35 * sc, 1, cx, footY - 34 * sc, 7 * sc);
  sg.addColorStop(0, '#edd0b4');
  sg.addColorStop(1, '#c89a74');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(cx, footY - 34 * sc, 6.6 * sc, 0, Math.PI * 2);
  ctx.fill();

  // Hair cap & crisp eyes
  ctx.fillStyle = config.hat === 'raider' ? '#221d1a' : '#4a3628';
  ctx.beginPath();
  ctx.arc(cx, footY - 36 * sc, 6.6 * sc, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();
  ctx.fillStyle = '#261e19';
  ctx.fillRect(cx - 2.6 * sc, footY - 34.5 * sc, 1.6 * sc, 1.7 * sc);
  ctx.fillRect(cx + 1.4 * sc, footY - 34.5 * sc, 1.6 * sc, 1.7 * sc);

  // Role headgear
  if (config.hat === 'mayor') {
    ctx.fillStyle = '#385068';
    ctx.fillRect(cx - 8.5, footY - 42, 17, 5.5);
    ctx.fillStyle = '#ddb35c';
    ctx.fillRect(cx - 6, footY - 26, 12, 2.5);
  } else if (config.hat === 'helm') {
    const hg = ctx.createLinearGradient(cx - 8, 0, cx + 8, 0);
    hg.addColorStop(0, '#b5bfc9');
    hg.addColorStop(1, '#68737e');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(cx, footY - 36, 7.8, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(cx - 10.5, footY - 36.5, 21, 2.6);
  } else if (config.hat === 'straw') {
    ctx.fillStyle = '#d4b56c';
    ctx.fillRect(cx - 12, footY - 39, 24, 3);
    ctx.fillStyle = '#b9964e';
    ctx.fillRect(cx - 6.5, footY - 43.5, 13, 5);
  } else if (config.hat === 'hood') {
    ctx.fillStyle = '#365133';
    ctx.beginPath();
    ctx.arc(cx, footY - 35, 7.8, Math.PI * 0.82, Math.PI * 2.18);
    ctx.fill();
  } else if (config.hat === 'raider') {
    ctx.fillStyle = '#252122';
    ctx.beginPath();
    ctx.arc(cx, footY - 35, 8.2, Math.PI * 0.78, Math.PI * 2.22);
    ctx.fill();
    ctx.fillStyle = '#9e3834'; // Crimson bandit scarf
    ctx.fillRect(cx - 6.5, footY - 30.5, 13, 3.5);
  } else if (config.hat === 'band') {
    ctx.fillStyle = '#b85b3d';
    ctx.fillRect(cx - 7.5, footY - 38, 15, 3);
  } else if (config.hat === 'cap') {
    ctx.fillStyle = '#6c5a46';
    ctx.fillRect(cx - 6.5 * sc, footY - 40.5 * sc, 13 * sc, 4.5 * sc);
  }

  drawNormalDome(nctx, cx, footY - 22 * sc, 11 * sc, 21 * sc);
}

let cachedAtlas: ProceduralAtlas | null = null;

export function buildProceduralAtlas(): ProceduralAtlas {
  if (cachedAtlas) return cachedAtlas;

  const packer = new AtlasPacker();
  const rng = new SeededRng(424242);

  // 1. Terrain Tiles (64 x 64)
  packer.add('tile_grass_0', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, WORLD_PALETTE.grassBase, WORLD_PALETTE.grassLight, WORLD_PALETTE.grassDark, rng, 'grass'),
  );
  packer.add('tile_grass_1', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, '#5a7848', '#6b8b55', '#49633a', rng, 'grass'),
  );
  packer.add('tile_meadow_0', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, WORLD_PALETTE.meadowBase, WORLD_PALETTE.meadowLight, '#577743', rng, 'grass'),
  );
  packer.add('tile_meadow_1', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, '#678850', '#77975c', '#597945', rng, 'grass'),
  );
  packer.add('tile_forest', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, WORLD_PALETTE.forestBase, '#526f45', WORLD_PALETTE.forestDark, rng, 'grass'),
  );
  packer.add('tile_sand', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, WORLD_PALETTE.sandBase, '#c8b892', WORLD_PALETTE.sandWet, rng, 'sand'),
  );
  packer.add('tile_highland', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, WORLD_PALETTE.highlandBase, '#858b73', '#5f6552', rng, 'highland'),
  );
  packer.add('tile_cliff', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, '#6f6c64', '#858077', '#56534d', rng, 'cliff'),
  );
  packer.add('tile_footpath', 64, 64, 0.5, 0.5, (ctx, nctx, x, y, w, h) =>
    drawTerrainTile(ctx, nctx, x, y, w, h, WORLD_PALETTE.footpath, '#a18a68', '#746044', rng, 'footpath'),
  );

  // 2. Nature Props
  packer.add('prop_oak', 96, 118, 0.5, 0.9, (ctx, nctx, x, y, w, h) => drawTreeSprite(ctx, nctx, x, y, w, h, 'oak'));
  packer.add('prop_pine', 88, 120, 0.5, 0.9, (ctx, nctx, x, y, w, h) => drawTreeSprite(ctx, nctx, x, y, w, h, 'pine'));
  packer.add('prop_birch', 92, 118, 0.5, 0.9, (ctx, nctx, x, y, w, h) => drawTreeSprite(ctx, nctx, x, y, w, h, 'birch'));

  packer.add('prop_rock', 68, 56, 0.5, 0.85, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.66;
    ctx.fillStyle = WORLD_PALETTE.cliffShadow;
    ctx.beginPath();
    ctx.moveTo(cx - 24, cy + 9);
    ctx.lineTo(cx - 19, cy - 15);
    ctx.lineTo(cx + 3, cy - 23);
    ctx.lineTo(cx + 24, cy - 8);
    ctx.lineTo(cx + 21, cy + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = WORLD_PALETTE.cliffFace;
    ctx.beginPath();
    ctx.moveTo(cx - 21, cy + 6);
    ctx.lineTo(cx - 17, cy - 14);
    ctx.lineTo(cx + 3, cy - 21);
    ctx.lineTo(cx + 15, cy - 5);
    ctx.lineTo(cx + 8, cy + 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = WORLD_PALETTE.cliffHighlight;
    ctx.beginPath();
    ctx.moveTo(cx - 16, cy - 12);
    ctx.lineTo(cx + 2, cy - 20);
    ctx.lineTo(cx + 8, cy - 7);
    ctx.lineTo(cx - 8, cy - 3);
    ctx.closePath();
    ctx.fill();
    // Moss patch
    ctx.fillStyle = 'rgba(78,108,58,0.55)';
    ctx.beginPath();
    ctx.ellipse(cx - 10, cy + 4, 8, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    drawNormalDome(nctx, cx, cy - 4, 24, 19);
  });

  packer.add('prop_berry', 58, 50, 0.5, 0.85, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.62;
    ctx.fillStyle = '#334e2e';
    ctx.beginPath();
    ctx.arc(cx - 10, cy + 1, 12, 0, Math.PI * 2);
    ctx.arc(cx + 10, cy + 2, 11, 0, Math.PI * 2);
    ctx.arc(cx, cy - 7, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#476a3e';
    ctx.beginPath();
    ctx.arc(cx - 4, cy - 9, 9, 0, Math.PI * 2);
    ctx.arc(cx + 6, cy - 3, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c44b48';
    for (const [bx, by] of [[-9, -2], [6, -6], [2, 3], [-2, -11], [11, 2], [-5, 4]] as const) {
      ctx.beginPath();
      ctx.arc(cx + bx, cy + by, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    drawNormalDome(nctx, cx, cy - 2, 19, 16);
  });

  packer.add('prop_stump', 42, 34, 0.5, 0.85, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.68;
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(cx - 8, cy - 8, 16, 12);
    ctx.fillStyle = WORLD_PALETTE.timberLight;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 8, 8, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#735335';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 8, 4.5, 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    nctx.fillStyle = NORMAL_FLAT;
    nctx.fillRect(cx - 8, cy - 12, 16, 16);
  });

  // 3. Multi-Stage Houses & Civic Buildings
  packer.add('bld_house_s0', 116, 124, 0.5, 0.86, (ctx, nctx, x, y, w, h) => drawHouseSprite(ctx, nctx, x, y, w, h, 0, 0));
  packer.add('bld_house_s1', 116, 124, 0.5, 0.86, (ctx, nctx, x, y, w, h) => drawHouseSprite(ctx, nctx, x, y, w, h, 1, 0));
  packer.add('bld_house_s2', 116, 124, 0.5, 0.86, (ctx, nctx, x, y, w, h) => drawHouseSprite(ctx, nctx, x, y, w, h, 2, 0));
  packer.add('bld_house_s3_0', 116, 134, 0.5, 0.87, (ctx, nctx, x, y, w, h) => drawHouseSprite(ctx, nctx, x, y, w, h, 3, 0));
  packer.add('bld_house_s3_1', 116, 134, 0.5, 0.87, (ctx, nctx, x, y, w, h) => drawHouseSprite(ctx, nctx, x, y, w, h, 3, 1));
  packer.add('bld_house_s3_2', 116, 134, 0.5, 0.87, (ctx, nctx, x, y, w, h) => drawHouseSprite(ctx, nctx, x, y, w, h, 3, 2));

  // Grand Town Hall
  packer.add('bld_townhall', 168, 178, 0.5, 0.88, (ctx, nctx, x, y, w, h) => {
    const bx = x + 18;
    const by = y + h - 22;
    const bw = w - 36;
    const bh = 70;

    ctx.fillStyle = WORLD_PALETTE.stonePlinth;
    ctx.fillRect(bx, by - 16, bw, 18);
    ctx.fillStyle = '#e5d8c2';
    ctx.fillRect(bx + 2, by - bh, bw - 4, bh - 14);
    ctx.fillStyle = WORLD_PALETTE.plasterShade;
    ctx.fillRect(bx + bw - 18, by - bh, 16, bh - 14);

    ctx.fillStyle = WORLD_PALETTE.timberDark;
    for (const px of [bx, bx + 33, bx + bw - 37, bx + bw - 6]) {
      ctx.fillRect(px, by - bh, 6, bh - 14);
    }
    ctx.fillRect(bx, by - bh, bw, 6);
    ctx.fillRect(bx, by - bh * 0.5, bw, 5);

    const dx = x + w * 0.5 - 15;
    ctx.fillStyle = WORLD_PALETTE.stoneDark;
    ctx.fillRect(dx - 4, by - 40, 38, 40);
    ctx.fillStyle = WORLD_PALETTE.timberMid;
    ctx.fillRect(dx, by - 36, 30, 36);
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(dx + 14, by - 36, 2, 36);

    ctx.fillStyle = WORLD_PALETTE.lanternAmber;
    ctx.fillRect(dx - 9, by - 28, 5, 8);
    ctx.fillRect(dx + 34, by - 28, 5, 8);

    const ridgeY = by - bh - 48;
    const rg = ctx.createLinearGradient(0, ridgeY, 0, by - bh + 5);
    rg.addColorStop(0, WORLD_PALETTE.roofSlateHi);
    rg.addColorStop(1, '#394652');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(bx - 12, by - bh + 5);
    ctx.lineTo(bx + 18, ridgeY);
    ctx.lineTo(bx + bw - 18, ridgeY);
    ctx.lineTo(bx + bw + 12, by - bh + 5);
    ctx.closePath();
    ctx.fill();

    const cx = x + w * 0.5;
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(cx - 12, ridgeY - 26, 24, 28);
    ctx.fillStyle = '#d4ad5c';
    ctx.beginPath();
    ctx.arc(cx, ridgeY - 12, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = WORLD_PALETTE.roofSlateHi;
    ctx.beginPath();
    ctx.moveTo(cx - 16, ridgeY - 24);
    ctx.lineTo(cx, ridgeY - 40);
    ctx.lineTo(cx + 16, ridgeY - 24);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#4e6c88';
    ctx.fillRect(bx + 10, by - bh + 12, 14, 26);
    ctx.fillStyle = '#ddb35c';
    ctx.fillRect(bx + 14, by - bh + 18, 6, 9);

    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(bx, by - bh, bw - 18, bh + 2);
    nctx.fillStyle = NORMAL_RIGHT_WALL;
    nctx.fillRect(bx + bw - 18, by - bh, 18, bh + 2);
    nctx.fillStyle = NORMAL_ROOF_SOUTH;
    nctx.fillRect(bx - 8, ridgeY, bw + 16, 48);
  });

  // Shrine / Sanctuary (Santuario del Valle)
  packer.add('bld_shrine', 124, 136, 0.5, 0.87, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 18;
    // Stepped stone sanctuary dais
    ctx.fillStyle = '#8b867b';
    ctx.fillRect(x + 14, by - 10, w - 28, 12);
    ctx.fillStyle = '#a39e92';
    ctx.fillRect(x + 22, by - 18, w - 44, 9);
    // Four carved stone pillars
    ctx.fillStyle = '#b4afa4';
    ctx.fillRect(x + 26, by - 72, 9, 54);
    ctx.fillRect(x + w - 35, by - 72, 9, 54);
    ctx.fillStyle = '#8d887e';
    ctx.fillRect(x + 42, by - 68, 7, 50);
    ctx.fillRect(x + w - 49, by - 68, 7, 50);
    // Central stone altar & golden solar medallion
    ctx.fillStyle = '#7b766c';
    ctx.fillRect(cx - 14, by - 34, 28, 16);
    ctx.fillStyle = '#e0b75e';
    ctx.beginPath();
    ctx.arc(cx, by - 52, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0c2';
    ctx.beginPath();
    ctx.arc(cx, by - 52, 4, 0, Math.PI * 2);
    ctx.fill();
    // Pitched sanctuary canopy roof
    ctx.fillStyle = '#485c6e';
    ctx.beginPath();
    ctx.moveTo(x + 12, by - 68);
    ctx.lineTo(cx, by - 108);
    ctx.lineTo(x + w - 12, by - 68);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#d4ad5c';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x + 14, by - 69);
    ctx.lineTo(cx, by - 106);
    ctx.lineTo(x + w - 14, by - 69);
    ctx.stroke();
    // Iron brazier bowls
    ctx.fillStyle = '#2d2b2a';
    ctx.fillRect(x + 16, by - 26, 10, 9);
    ctx.fillRect(x + w - 26, by - 26, 10, 9);

    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(x + 20, by - 72, w - 40, 72);
    nctx.fillStyle = NORMAL_ROOF_SOUTH;
    nctx.fillRect(x + 12, by - 108, w - 24, 42);
  });

  // Blacksmith Smithy (Herrería y Armería)
  packer.add('bld_smithy', 124, 122, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
    const bx = x + 14;
    const by = y + h - 18;
    const bw = w - 28;
    // Stone forge chimney & hearth on left
    ctx.fillStyle = '#6c6860';
    ctx.fillRect(bx, by - 78, 30, 78);
    ctx.fillStyle = '#2c2522';
    ctx.fillRect(bx + 6, by - 32, 18, 22);
    // Molten glowing coals inside forge!
    ctx.fillStyle = '#e86826';
    ctx.fillRect(bx + 8, by - 18, 14, 8);
    ctx.fillStyle = '#f8c852';
    ctx.fillRect(bx + 10, by - 16, 10, 4);
    // Open workshop timber posts & pitched roof
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(bx + bw - 8, by - 56, 6, 56);
    ctx.fillRect(bx + 36, by - 56, 5, 56);
    ctx.fillStyle = '#5c4636';
    ctx.beginPath();
    ctx.moveTo(bx + 24, by - 52);
    ctx.lineTo(bx + 36, by - 80);
    ctx.lineTo(bx + bw + 6, by - 80);
    ctx.lineTo(bx + bw + 10, by - 52);
    ctx.closePath();
    ctx.fill();
    // Heavy iron anvil on oak block + weapon rack
    ctx.fillStyle = '#6b4c32';
    ctx.fillRect(bx + 46, by - 16, 14, 16);
    ctx.fillStyle = '#4f565d';
    ctx.fillRect(bx + 42, by - 23, 22, 7);
    ctx.fillStyle = '#b4bec7';
    ctx.fillRect(bx + 72, by - 32, 3, 26);
    ctx.fillRect(bx + 79, by - 34, 3, 28);

    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(bx, by - 78, bw, 78);
  });

  // Frontier Mine Entrance (Mina de Frontera)
  packer.add('bld_mine', 132, 118, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 16;
    // Craggy rocky hill facade
    ctx.fillStyle = '#5e5b54';
    ctx.beginPath();
    ctx.moveTo(x + 8, by);
    ctx.lineTo(x + 18, by - 58);
    ctx.lineTo(cx - 12, by - 86);
    ctx.lineTo(cx + 26, by - 76);
    ctx.lineTo(x + w - 8, by - 42);
    ctx.lineTo(x + w - 6, by);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#7e796f';
    ctx.beginPath();
    ctx.moveTo(x + 22, by - 54);
    ctx.lineTo(cx - 10, by - 82);
    ctx.lineTo(cx + 12, by - 64);
    ctx.closePath();
    ctx.fill();
    // Dark tunnel opening with heavy oak support beams
    ctx.fillStyle = '#141211';
    ctx.fillRect(cx - 22, by - 48, 44, 48);
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(cx - 26, by - 52, 8, 52);
    ctx.fillRect(cx + 18, by - 52, 8, 52);
    ctx.fillRect(cx - 30, by - 56, 60, 9);
    // Iron rails emerging from tunnel
    ctx.strokeStyle = '#8b949c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, by - 8);
    ctx.lineTo(cx - 14, by + 10);
    ctx.moveTo(cx + 10, by - 8);
    ctx.lineTo(cx + 14, by + 10);
    ctx.stroke();
    // Gleaming iron ore veins beside entrance
    ctx.fillStyle = '#6f7c8a';
    ctx.beginPath();
    ctx.arc(x + 24, by - 12, 9, 0, Math.PI * 2);
    ctx.arc(x + w - 24, by - 10, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b4c6d8';
    ctx.fillRect(x + 21, by - 15, 4, 3);
    ctx.fillRect(x + w - 26, by - 12, 4, 3);

    drawNormalDome(nctx, cx, by - 42, 54, 44);
  });

  // Granary
  packer.add('bld_granary', 124, 126, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
    const bx = x + 16;
    const by = y + h - 22;
    const bw = w - 32;
    ctx.fillStyle = WORLD_PALETTE.stonePlinth;
    for (let sx = bx + 6; sx < bx + bw - 6; sx += 24) {
      ctx.fillRect(sx, by - 10, 10, 12);
    }
    ctx.fillStyle = WORLD_PALETTE.timberMid;
    ctx.fillRect(bx, by - 54, bw, 46);
    ctx.strokeStyle = WORLD_PALETTE.timberDark;
    ctx.lineWidth = 2;
    for (let py = by - 46; py < by - 10; py += 9) {
      ctx.beginPath();
      ctx.moveTo(bx, py);
      ctx.lineTo(bx + bw, py);
      ctx.stroke();
    }
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(x + w * 0.5 - 14, by - 42, 28, 34);
    ctx.fillStyle = WORLD_PALETTE.roofThatch;
    ctx.beginPath();
    ctx.moveTo(bx - 10, by - 50);
    ctx.lineTo(bx + 14, by - 88);
    ctx.lineTo(bx + bw - 14, by - 88);
    ctx.lineTo(bx + bw + 10, by - 50);
    ctx.closePath();
    ctx.fill();
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(bx, by - 54, bw, 54);
    nctx.fillStyle = NORMAL_ROOF_SOUTH;
    nctx.fillRect(bx - 8, by - 88, bw + 16, 38);
  });

  // Lumber Yard
  packer.add('bld_lumberyard', 124, 114, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
    const bx = x + 14;
    const by = y + h - 18;
    const bw = w - 28;
    ctx.fillStyle = 'rgba(105,86,62,0.5)';
    ctx.fillRect(bx - 4, by - 14, bw + 8, 22);
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(bx + 4, by - 56, 6, 56);
    ctx.fillRect(bx + bw - 10, by - 56, 6, 56);
    ctx.fillRect(bx + bw * 0.5 - 3, by - 56, 6, 56);
    ctx.fillStyle = '#73543a';
    ctx.beginPath();
    ctx.moveTo(bx - 6, by - 50);
    ctx.lineTo(bx + 6, by - 78);
    ctx.lineTo(bx + bw + 6, by - 78);
    ctx.lineTo(bx + bw + 10, by - 50);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = WORLD_PALETTE.timberLight;
    ctx.fillRect(bx + 18, by - 22, 46, 7);
    nctx.fillStyle = NORMAL_ROOF_SOUTH;
    nctx.fillRect(bx - 6, by - 78, bw + 16, 28);
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(bx, by - 50, bw, 50);
  });

  // Market Stalls
  for (let v = 0; v < 2; v++) {
    packer.add((v === 0 ? 'bld_market_0' : 'bld_market_1') as SpriteKey, 108, 104, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
      const bx = x + 12;
      const by = y + h - 16;
      const bw = w - 24;
      ctx.fillStyle = WORLD_PALETTE.timberDark;
      ctx.fillRect(bx + 2, by - 56, 5, 56);
      ctx.fillRect(bx + bw - 7, by - 56, 5, 56);
      ctx.fillStyle = WORLD_PALETTE.timberMid;
      ctx.fillRect(bx, by - 24, bw, 24);
      ctx.fillStyle = WORLD_PALETTE.timberLight;
      ctx.fillRect(bx - 2, by - 26, bw + 4, 5);
      ctx.fillStyle = '#c89b52';
      ctx.fillRect(bx + 10, by - 33, 14, 8);
      ctx.fillStyle = '#6c8d9c';
      ctx.fillRect(bx + 32, by - 32, 16, 7);
      ctx.fillStyle = '#9c5a46';
      ctx.fillRect(bx + 54, by - 33, 16, 8);
      const colA = v === 0 ? '#934a43' : '#4d657c';
      const colB = '#dfd4be';
      const stripes = 6;
      const sw = (bw + 12) / stripes;
      for (let s = 0; s < stripes; s++) {
        ctx.fillStyle = s % 2 === 0 ? colA : colB;
        ctx.fillRect(bx - 6 + s * sw, by - 72, sw + 0.5, 24);
      }
      ctx.fillStyle = WORLD_PALETTE.lanternAmber;
      ctx.fillRect(bx + bw - 14, by - 46, 5, 7);
      nctx.fillStyle = NORMAL_ROOF_SOUTH;
      nctx.fillRect(bx - 6, by - 72, bw + 12, 24);
      nctx.fillStyle = NORMAL_FRONT_WALL;
      nctx.fillRect(bx, by - 26, bw, 26);
    });
  }

  // Palisade & Gate
  packer.add('bld_palisade', 56, 68, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
    const by = y + h - 10;
    for (let i = 0; i < 5; i++) {
      const lx = x + 6 + i * 9;
      ctx.fillStyle = i % 2 === 0 ? '#6e5036' : '#5c422c';
      ctx.beginPath();
      ctx.moveTo(lx, by);
      ctx.lineTo(lx, by - 38);
      ctx.lineTo(lx + 4, by - 47);
      ctx.lineTo(lx + 8, by - 38);
      ctx.lineTo(lx + 8, by);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(x + 4, by - 28, w - 8, 5);
    ctx.fillRect(x + 4, by - 12, w - 8, 5);
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(x + 5, by - 47, w - 10, 47);
  });

  packer.add('bld_gate', 88, 92, 0.5, 0.88, (ctx, nctx, x, y, w, h) => {
    const by = y + h - 10;
    ctx.fillStyle = WORLD_PALETTE.timberDark;
    ctx.fillRect(x + 12, by - 68, 12, 68);
    ctx.fillRect(x + w - 24, by - 68, 12, 68);
    ctx.fillStyle = WORLD_PALETTE.timberMid;
    ctx.fillRect(x + 8, by - 64, w - 16, 12);
    ctx.fillStyle = WORLD_PALETTE.roofSlate;
    ctx.beginPath();
    ctx.moveTo(x + 8, by - 64);
    ctx.lineTo(x + 18, by - 78);
    ctx.lineTo(x + 28, by - 64);
    ctx.moveTo(x + w - 28, by - 64);
    ctx.lineTo(x + w - 18, by - 78);
    ctx.lineTo(x + w - 8, by - 64);
    ctx.fill();
    ctx.fillStyle = WORLD_PALETTE.lanternAmber;
    ctx.fillRect(x + w * 0.5 - 3, by - 50, 6, 8);
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(x + 10, by - 72, w - 20, 72);
  });

  // Rival Tribe Tent & Stone Fire Ring (live animated flames render on top!)
  packer.add('bld_tribe_tent', 92, 92, 0.5, 0.88, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 12;
    ctx.strokeStyle = WORLD_PALETTE.timberDark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 8, by - 72);
    ctx.lineTo(cx + 12, by - 46);
    ctx.moveTo(cx + 8, by - 72);
    ctx.lineTo(cx - 12, by - 46);
    ctx.stroke();
    ctx.fillStyle = '#a88762';
    ctx.beginPath();
    ctx.moveTo(cx, by - 62);
    ctx.lineTo(cx - 34, by);
    ctx.lineTo(cx + 34, by);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9c4c39';
    ctx.beginPath();
    ctx.moveTo(cx - 21, by - 24);
    ctx.lineTo(cx + 21, by - 24);
    ctx.lineTo(cx + 25, by - 16);
    ctx.lineTo(cx - 25, by - 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2d231b';
    ctx.beginPath();
    ctx.moveTo(cx, by - 28);
    ctx.lineTo(cx - 9, by);
    ctx.lineTo(cx + 9, by);
    ctx.closePath();
    ctx.fill();
    drawNormalDome(nctx, cx, by - 28, 32, 34);
  });

  packer.add('bld_tribe_fire', 54, 42, 0.5, 0.72, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.65;
    ctx.fillStyle = WORLD_PALETTE.stoneDark;
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * 14, cy + Math.sin(ang) * 8, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#3b2819';
    ctx.fillRect(cx - 11, cy - 3, 22, 5);
    ctx.fillStyle = '#d95a22';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 1, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    nctx.fillStyle = NORMAL_FLAT;
    nctx.fillRect(x, y, w, h);
  });

  // 4. Diegetic Stockpile Props
  packer.add('stock_wood', 36, 28, 0.5, 0.85, (ctx, nctx, x, y, w, h) => {
    const by = y + h - 4;
    for (const [ox, oy] of [[4, -8], [13, -8], [22, -8], [8, -14], [17, -14]] as const) {
      ctx.fillStyle = WORLD_PALETTE.timberMid;
      ctx.fillRect(x + ox, by + oy, 9, 6);
      ctx.fillStyle = WORLD_PALETTE.timberLight;
      ctx.beginPath();
      ctx.arc(x + ox + 1, by + oy + 3, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(x + 4, by - 16, w - 8, 16);
  });

  packer.add('stock_stone', 36, 28, 0.5, 0.85, (ctx, nctx, x, y, w, h) => {
    const by = y + h - 4;
    ctx.fillStyle = WORLD_PALETTE.stonePlinth;
    ctx.fillRect(x + 4, by - 10, 13, 9);
    ctx.fillRect(x + 18, by - 10, 13, 9);
    ctx.fillRect(x + 11, by - 18, 13, 9);
    ctx.strokeStyle = WORLD_PALETTE.stoneDark;
    ctx.strokeRect(x + 4, by - 10, 13, 9);
    ctx.strokeRect(x + 18, by - 10, 13, 9);
    ctx.strokeRect(x + 11, by - 18, 13, 9);
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(x + 4, by - 18, w - 8, 18);
  });

  packer.add('stock_iron', 36, 28, 0.5, 0.85, (ctx, nctx, x, y, w, h) => {
    const by = y + h - 4;
    for (const [ox, oy] of [[5, -8], [18, -8], [11, -15]] as const) {
      ctx.fillStyle = '#5f6d7a';
      ctx.fillRect(x + ox, by + oy, 12, 7);
      ctx.fillStyle = '#b9cadb';
      ctx.fillRect(x + ox + 2, by + oy + 1, 8, 2);
    }
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(x + 4, by - 16, w - 8, 16);
  });

  packer.add('stock_food', 36, 30, 0.5, 0.85, (ctx, nctx, x, y, w, h) => {
    const by = y + h - 4;
    ctx.fillStyle = '#c5b085';
    ctx.beginPath();
    ctx.ellipse(x + 12, by - 8, 7, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = WORLD_PALETTE.timberMid;
    ctx.fillRect(x + 19, by - 16, 12, 15);
    ctx.fillStyle = '#3c3631';
    ctx.fillRect(x + 19, by - 12, 12, 2);
    ctx.fillRect(x + 19, by - 6, 12, 2);
    drawNormalDome(nctx, x + w * 0.5, by - 9, 14, 10);
  });

  packer.add('stock_pelts', 34, 24, 0.5, 0.85, (ctx, nctx, x, y, w, h) => {
    const by = y + h - 4;
    ctx.fillStyle = '#8b6e52';
    ctx.beginPath();
    ctx.roundRect(x + 4, by - 12, 26, 10, 4);
    ctx.fill();
    ctx.fillStyle = '#a88d70';
    ctx.beginPath();
    ctx.roundRect(x + 6, by - 16, 22, 7, 3);
    ctx.fill();
    nctx.fillStyle = NORMAL_FLAT;
    nctx.fillRect(x + 4, by - 16, w - 8, 16);
  });

  // 5. Shaded Citizens, Raiders, Horse & Carriage
  packer.add('unit_alcalde', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#425970', tunicShade: '#2c3d4f', cloak: '#253341', hat: 'mayor' }),
  );
  packer.add('unit_guardia', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#637280', tunicShade: '#44505c', cloak: '#7f443e', hat: 'helm' }),
  );
  packer.add('unit_comerciante', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#bd8f44', tunicShade: '#8c662c', hat: 'cap' }),
  );
  packer.add('unit_constructor', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#8e7356', tunicShade: '#68523b', hat: 'cap' }),
  );
  packer.add('unit_cazador', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#4d6d47', tunicShade: '#344c30', cloak: '#354b31', hat: 'hood' }),
  );
  packer.add('unit_recolector', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#915d47', tunicShade: '#694030' }),
  );
  packer.add('unit_pescador', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#4d6f80', tunicShade: '#344e5c', hat: 'straw' }),
  );
  packer.add('unit_aprendiz', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#c8ba9f', tunicShade: '#9f9178', hat: 'cap', scale: 0.74 }),
  );
  packer.add('unit_woman_overlay', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const footY = y + h - 6;
    ctx.fillStyle = 'rgba(222,208,184,0.40)';
    ctx.beginPath();
    ctx.moveTo(cx - 9.5, footY - 8);
    ctx.lineTo(cx - 7, footY - 17);
    ctx.lineTo(cx + 7, footY - 17);
    ctx.lineTo(cx + 9.5, footY - 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4e3827';
    ctx.fillRect(cx - 7.5, footY - 36, 3.2, 10);
    nctx.fillStyle = NORMAL_FLAT;
    nctx.fillRect(x, y, w, h);
  });
  packer.add('unit_tribe', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#8e6243', tunicShade: '#66442c', cloak: '#63412a', hat: 'band' }),
  );
  packer.add('unit_raider', 44, 58, 0.5, 0.9, (ctx, nctx, x, y, w, h) =>
    drawCitizenSprite(ctx, nctx, x, y, w, h, { tunic: '#383336', tunicShade: '#211e20', cloak: '#1b1819', hat: 'raider' }),
  );

  // Chestnut Draft Horse + Wooden Ore Carriage + Rotating Spoked Wheel
  packer.add('unit_horse', 64, 52, 0.5, 0.88, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 5;
    // Four shaded legs + hooves
    ctx.fillStyle = '#5c3c24';
    ctx.fillRect(cx - 15, by - 15, 4, 15);
    ctx.fillRect(cx - 8, by - 14, 4, 14);
    ctx.fillRect(cx + 7, by - 15, 4, 15);
    ctx.fillRect(cx + 13, by - 14, 4, 14);
    ctx.fillStyle = '#251e18';
    ctx.fillRect(cx - 15, by - 3, 4, 3);
    ctx.fillRect(cx + 7, by - 3, 4, 3);
    // Muscular chestnut body
    const bg = ctx.createLinearGradient(0, by - 30, 0, by - 12);
    bg.addColorStop(0, '#966138');
    bg.addColorStop(1, '#684023');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(cx, by - 20, 18, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Leather harness
    ctx.fillStyle = '#33251a';
    ctx.fillRect(cx - 14, by - 24, 24, 3);
    ctx.fillRect(cx + 7, by - 28, 3, 12);
    // Neck, head & flowing dark mane/tail
    ctx.fillStyle = '#875530';
    ctx.beginPath();
    ctx.moveTo(cx + 10, by - 23);
    ctx.lineTo(cx + 18, by - 36);
    ctx.lineTo(cx + 25, by - 31);
    ctx.lineTo(cx + 17, by - 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2b1e16';
    ctx.fillRect(cx + 11, by - 35, 4, 11);
    ctx.beginPath();
    ctx.moveTo(cx - 17, by - 22);
    ctx.quadraticCurveTo(cx - 25, by - 14, cx - 22, by - 5);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#2b1e16';
    ctx.stroke();
    drawNormalDome(nctx, cx, by - 22, 22, 14);
  });

  packer.add('cart_body', 76, 52, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 10;
    // Wooden drawbar shafts extending forward
    ctx.fillStyle = '#5c4128';
    ctx.fillRect(cx + 20, by - 12, 16, 4);
    // Timber wagon bed with iron bands
    ctx.fillStyle = '#6f4e31';
    ctx.fillRect(cx - 28, by - 24, 52, 18);
    ctx.strokeStyle = '#3b2919';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 28, by - 24, 52, 18);
    ctx.fillStyle = '#3b3e42';
    ctx.fillRect(cx - 14, by - 24, 3, 18);
    ctx.fillRect(cx + 8, by - 24, 3, 18);
    // Cargo mound (ore & stone visible inside wagon!)
    ctx.fillStyle = '#758290';
    ctx.beginPath();
    ctx.ellipse(cx - 2, by - 25, 20, 8, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#c2d0de';
    ctx.fillRect(cx - 10, by - 30, 5, 3);
    ctx.fillRect(cx + 4, by - 29, 5, 3);
    nctx.fillStyle = NORMAL_FRONT_WALL;
    nctx.fillRect(cx - 28, by - 30, 56, 26);
  });

  packer.add('cart_wheel', 26, 26, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.strokeStyle = '#4e3621';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#7b5838';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * 9, cy - Math.sin(a) * 9);
      ctx.lineTo(cx + Math.cos(a) * 9, cy + Math.sin(a) * 9);
      ctx.stroke();
    }
    ctx.fillStyle = '#3b3e42';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
    ctx.fill();
  });

  // 6. Upgraded Detailed Pets & Wildlife
  packer.add('pet_dog', 38, 32, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 4;
    ctx.fillStyle = '#724f2f';
    ctx.fillRect(cx - 9, by - 7, 3, 7);
    ctx.fillRect(cx + 4, by - 7, 3, 7);
    ctx.fillStyle = '#996d43';
    ctx.beginPath();
    ctx.roundRect(cx - 11, by - 15, 19, 10, 4.5);
    ctx.fill();
    ctx.fillStyle = '#b48a5f';
    ctx.beginPath();
    ctx.ellipse(cx - 1, by - 10, 7, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // Collar + head + snout + ears
    ctx.fillStyle = '#8f3f3a';
    ctx.fillRect(cx + 5, by - 15, 3, 8);
    ctx.fillStyle = '#996d43';
    ctx.beginPath();
    ctx.arc(cx + 10, by - 15, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5a3c22';
    ctx.fillRect(cx + 8, by - 21, 3.2, 4.5);
    ctx.fillStyle = '#1f1a16';
    ctx.fillRect(cx + 14, by - 15, 2.2, 2);
    ctx.strokeStyle = '#8b633c';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 11, by - 12);
    ctx.lineTo(cx - 16, by - 18);
    ctx.stroke();
    drawNormalDome(nctx, cx, by - 11, 13, 9);
  });

  packer.add('pet_cat', 32, 28, 0.5, 0.86, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 4;
    ctx.fillStyle = '#c4905b';
    ctx.beginPath();
    ctx.ellipse(cx - 1, by - 8, 7.5, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    // Tabby stripes
    ctx.fillStyle = '#8b5e34';
    ctx.fillRect(cx - 4, by - 12, 2, 5);
    ctx.fillRect(cx, by - 12, 2, 5);
    ctx.fillStyle = '#c4905b';
    ctx.beginPath();
    ctx.arc(cx + 6.5, by - 12, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx + 4, by - 17.5, 2.2, 3.5);
    ctx.fillRect(cx + 7.5, by - 17.5, 2.2, 3.5);
    ctx.strokeStyle = '#9a6e42';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 8, by - 9);
    ctx.quadraticCurveTo(cx - 13, by - 19, cx - 7, by - 20);
    ctx.stroke();
    drawNormalDome(nctx, cx, by - 9, 10, 7);
  });

  packer.add('wild_deer', 52, 48, 0.5, 0.88, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 4;
    ctx.fillStyle = '#7b5436';
    ctx.fillRect(cx - 11, by - 14, 3, 14);
    ctx.fillRect(cx - 5, by - 13, 2.6, 13);
    ctx.fillRect(cx + 4, by - 14, 3, 14);
    ctx.fillRect(cx + 9, by - 13, 2.6, 13);
    const dg = ctx.createLinearGradient(0, by - 25, 0, by - 11);
    dg.addColorStop(0, '#ad7d54');
    dg.addColorStop(1, '#7e5638');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.ellipse(cx - 1, by - 18, 14, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Pale dappled spots & white tail tuft
    ctx.fillStyle = '#dfc8a8';
    ctx.fillRect(cx - 7, by - 21, 2.5, 2);
    ctx.fillRect(cx - 2, by - 20, 2.5, 2);
    ctx.fillRect(cx - 15, by - 19, 3.5, 3);
    // Graceful neck, head & branching antlers
    ctx.fillStyle = '#9d6f48';
    ctx.fillRect(cx + 8, by - 30, 5.5, 14);
    ctx.beginPath();
    ctx.ellipse(cx + 13, by - 30, 6, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#dfd1b2';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + 12, by - 33);
    ctx.lineTo(cx + 16, by - 42);
    ctx.moveTo(cx + 14, by - 37);
    ctx.lineTo(cx + 20, by - 40);
    ctx.moveTo(cx + 13, by - 38);
    ctx.lineTo(cx + 9, by - 41);
    ctx.stroke();
    drawNormalDome(nctx, cx, by - 19, 17, 14);
  });

  packer.add('wild_boar', 46, 34, 0.5, 0.88, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 4;
    ctx.fillStyle = '#3d3129';
    ctx.fillRect(cx - 9, by - 8, 3.2, 8);
    ctx.fillRect(cx + 4, by - 8, 3.2, 8);
    ctx.fillStyle = '#5c493d';
    ctx.beginPath();
    ctx.ellipse(cx, by - 13, 14, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Bristly dark ridge
    ctx.fillStyle = '#382d26';
    ctx.beginPath();
    ctx.ellipse(cx - 1, by - 19, 10, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // Ivory curved tusk
    ctx.fillStyle = '#ebe4d4';
    ctx.beginPath();
    ctx.moveTo(cx + 12, by - 12);
    ctx.lineTo(cx + 18, by - 15);
    ctx.lineTo(cx + 15, by - 10);
    ctx.closePath();
    ctx.fill();
    drawNormalDome(nctx, cx, by - 13, 14, 9);
  });

  packer.add('wild_wolf', 48, 38, 0.5, 0.88, (ctx, nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const by = y + h - 4;
    ctx.fillStyle = '#52575c';
    ctx.fillRect(cx - 11, by - 11, 3.2, 11);
    ctx.fillRect(cx + 5, by - 11, 3.2, 11);
    const wg = ctx.createLinearGradient(0, by - 22, 0, by - 9);
    wg.addColorStop(0, '#858b92');
    wg.addColorStop(1, '#585e64');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.ellipse(cx - 1, by - 15, 14, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 12.5, by - 18, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3e4348';
    ctx.fillRect(cx + 9.5, by - 25.5, 3, 5.5);
    ctx.fillStyle = '#f3b349';
    ctx.fillRect(cx + 15, by - 19, 2.2, 2.2);
    ctx.strokeStyle = '#595f65';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx - 14, by - 15);
    ctx.lineTo(cx - 21, by - 10);
    ctx.stroke();
    drawNormalDome(nctx, cx, by - 15, 16, 10);
  });

  // 7. Dedicated Hand-Held Item, Tool & Weapon Sprites (rendered right in citizens' hands!)
  packer.add('item_wood', 22, 16, 0.5, 0.5, (ctx, _n, x, y) => {
    ctx.fillStyle = '#7a5738';
    ctx.fillRect(x + 2, y + 4, 18, 7);
    ctx.fillStyle = '#b48d61';
    ctx.beginPath();
    ctx.arc(x + 3, y + 7.5, 3.5, 0, Math.PI * 2);
    ctx.fill();
  });
  packer.add('item_stone', 18, 18, 0.5, 0.5, (ctx, _n, x, y) => {
    ctx.fillStyle = '#8b877d';
    ctx.beginPath();
    ctx.roundRect(x + 3, y + 4, 12, 10, 3);
    ctx.fill();
    ctx.fillStyle = '#b4b0a5';
    ctx.fillRect(x + 5, y + 5, 7, 3);
  });
  packer.add('item_iron', 18, 18, 0.5, 0.5, (ctx, _n, x, y) => {
    ctx.fillStyle = '#596774';
    ctx.beginPath();
    ctx.moveTo(x + 4, y + 13);
    ctx.lineTo(x + 7, y + 4);
    ctx.lineTo(x + 14, y + 6);
    ctx.lineTo(x + 15, y + 13);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c8d8e8';
    ctx.fillRect(x + 8, y + 6, 4, 3);
  });
  packer.add('item_meat', 18, 16, 0.5, 0.5, (ctx, _n, x, y) => {
    ctx.fillStyle = '#a84742';
    ctx.beginPath();
    ctx.ellipse(x + 9, y + 8, 6, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8dfd0';
    ctx.fillRect(x + 13, y + 6.5, 4, 3);
  });
  packer.add('item_fish', 20, 14, 0.5, 0.5, (ctx, _n, x, y) => {
    ctx.fillStyle = '#7ea3b4';
    ctx.beginPath();
    ctx.ellipse(x + 10, y + 7, 7, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#597c8c';
    ctx.beginPath();
    ctx.moveTo(x + 3, y + 7);
    ctx.lineTo(x + 0, y + 3);
    ctx.lineTo(x + 0, y + 11);
    ctx.closePath();
    ctx.fill();
  });
  packer.add('item_food', 18, 18, 0.5, 0.5, (ctx, _n, x, y) => {
    ctx.fillStyle = '#c59952';
    ctx.beginPath();
    ctx.arc(x + 9, y + 10, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5c27b';
    ctx.fillRect(x + 6, y + 6, 6, 3);
  });
  packer.add('item_pelts', 20, 16, 0.5, 0.5, (ctx, _n, x, y) => {
    ctx.fillStyle = '#8b6a4e';
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 4, 16, 9, 3);
    ctx.fill();
  });
  packer.add('item_torch', 16, 26, 0.5, 0.85, (ctx, _n, x, y) => {
    ctx.fillStyle = '#5e4026';
    ctx.fillRect(x + 6.5, y + 8, 3, 16);
    ctx.fillStyle = '#2d241c';
    ctx.fillRect(x + 5.5, y + 6, 5, 4);
    ctx.fillStyle = '#f5b84c';
    ctx.beginPath();
    ctx.arc(x + 8, y + 5, 3, 0, Math.PI * 2);
    ctx.fill();
  });
  packer.add('item_axe', 20, 26, 0.3, 0.85, (ctx, _n, x, y) => {
    ctx.fillStyle = '#6f4e32';
    ctx.fillRect(x + 5, y + 4, 3, 20);
    ctx.fillStyle = '#adb8c2';
    ctx.beginPath();
    ctx.moveTo(x + 8, y + 4);
    ctx.lineTo(x + 17, y + 2);
    ctx.lineTo(x + 17, y + 12);
    ctx.lineTo(x + 8, y + 10);
    ctx.closePath();
    ctx.fill();
  });
  packer.add('item_pickaxe', 24, 26, 0.5, 0.85, (ctx, _n, x, y) => {
    ctx.fillStyle = '#6f4e32';
    ctx.fillRect(x + 10.5, y + 5, 3, 19);
    ctx.strokeStyle = '#adb8c2';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x + 3, y + 9);
    ctx.quadraticCurveTo(x + 12, y + 2, x + 21, y + 9);
    ctx.stroke();
  });
  packer.add('item_mallet', 20, 24, 0.4, 0.85, (ctx, _n, x, y) => {
    ctx.fillStyle = '#6f4e32';
    ctx.fillRect(x + 8, y + 6, 3, 16);
    ctx.fillStyle = '#7e7a72';
    ctx.fillRect(x + 4, y + 3, 11, 6);
  });
  packer.add('item_sword', 18, 30, 0.5, 0.85, (ctx, _n, x, y) => {
    ctx.fillStyle = '#cbd4dd';
    ctx.beginPath();
    ctx.moveTo(x + 9, y + 1);
    ctx.lineTo(x + 11.5, y + 20);
    ctx.lineTo(x + 6.5, y + 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#d4ad5c';
    ctx.fillRect(x + 4, y + 19, 10, 2.5);
    ctx.fillStyle = '#533925';
    ctx.fillRect(x + 7.5, y + 21.5, 3, 6);
  });
  packer.add('item_spear', 14, 46, 0.5, 0.85, (ctx, _n, x, y) => {
    ctx.fillStyle = '#6e4e31';
    ctx.fillRect(x + 5.8, y + 10, 2.4, 34);
    ctx.fillStyle = '#c5cfd8';
    ctx.beginPath();
    ctx.moveTo(x + 7, y + 1);
    ctx.lineTo(x + 10.5, y + 11);
    ctx.lineTo(x + 3.5, y + 11);
    ctx.closePath();
    ctx.fill();
  });
  packer.add('item_bow', 18, 28, 0.3, 0.5, (ctx, _n, x, y) => {
    ctx.strokeStyle = '#7c5534';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(x + 4, y + 14, 11, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();
    ctx.strokeStyle = '#dfd8c8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 6, y + 3.5);
    ctx.lineTo(x + 6, y + 24.5);
    ctx.stroke();
  });
  packer.add('item_staff', 18, 44, 0.5, 0.85, (ctx, _n, x, y) => {
    ctx.fillStyle = '#7a5934';
    ctx.fillRect(x + 7.5, y + 11, 3, 31);
    ctx.fillStyle = '#f0c45e';
    ctx.beginPath();
    ctx.arc(x + 9, y + 8, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff5d1';
    ctx.beginPath();
    ctx.arc(x + 9, y + 8, 2.3, 0, Math.PI * 2);
    ctx.fill();
  });

  // 8. FX, Multi-Layer Realistic Volumetric Fire, Aura, Projectiles & Fireflies
  packer.add('fx_shadow', 64, 36, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, 2, x + w * 0.5, y + h * 0.5, w * 0.48);
    g.addColorStop(0, 'rgba(10,14,12,0.48)');
    g.addColorStop(0.65, 'rgba(10,14,12,0.22)');
    g.addColorStop(1, 'rgba(10,14,12,0)');
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(x + w * 0.5, y + h * 0.5);
    ctx.scale(1, h / w);
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  packer.add('fx_glow', 96, 96, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, 2, x + w * 0.5, y + h * 0.5, w * 0.48);
    g.addColorStop(0, 'rgba(255,214,132,0.92)');
    g.addColorStop(0.35, 'rgba(243,170,76,0.42)');
    g.addColorStop(1, 'rgba(243,150,52,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  });

  packer.add('fx_flame_outer', 36, 48, 0.5, 0.85, (ctx, _nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const g = ctx.createRadialGradient(cx, y + h * 0.72, 2, cx, y + h * 0.55, w * 0.5);
    g.addColorStop(0, 'rgba(255,180,58,0.95)');
    g.addColorStop(0.55, 'rgba(232,94,32,0.72)');
    g.addColorStop(1, 'rgba(180,40,18,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, y + 4);
    ctx.quadraticCurveTo(cx + 15, y + h * 0.55, cx + 11, y + h - 6);
    ctx.quadraticCurveTo(cx, y + h, cx - 11, y + h - 6);
    ctx.quadraticCurveTo(cx - 15, y + h * 0.55, cx, y + 4);
    ctx.closePath();
    ctx.fill();
  });

  packer.add('fx_flame_core', 24, 34, 0.5, 0.85, (ctx, _nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const g = ctx.createRadialGradient(cx, y + h * 0.72, 1, cx, y + h * 0.6, w * 0.45);
    g.addColorStop(0, 'rgba(255,252,226,0.98)');
    g.addColorStop(0.55, 'rgba(255,212,98,0.82)');
    g.addColorStop(1, 'rgba(255,156,42,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, y + 4);
    ctx.quadraticCurveTo(cx + 9, y + h * 0.6, cx + 6, y + h - 4);
    ctx.quadraticCurveTo(cx, y + h, cx - 6, y + h - 4);
    ctx.quadraticCurveTo(cx - 9, y + h * 0.6, cx, y + 4);
    ctx.closePath();
    ctx.fill();
  });

  packer.add('fx_ember', 12, 12, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, 0.5, x + w * 0.5, y + h * 0.5, 5.5);
    g.addColorStop(0, 'rgba(255,244,180,1)');
    g.addColorStop(0.5, 'rgba(255,136,42,0.8)');
    g.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  });

  packer.add('fx_chosen_aura', 88, 56, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.strokeStyle = 'rgba(242,202,102,0.85)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.40, h * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(242,202,102,0.28)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.40, h * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  packer.add('fx_ring_wave', 128, 96, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.44, h * 0.40, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  packer.add('fx_arrow', 24, 10, 0.5, 0.5, (ctx, _nctx, x, y) => {
    ctx.fillStyle = '#8b6a46';
    ctx.fillRect(x + 3, y + 4, 16, 2);
    ctx.fillStyle = '#d4dce2';
    ctx.beginPath();
    ctx.moveTo(x + 23, y + 5);
    ctx.lineTo(x + 17, y + 2);
    ctx.lineTo(x + 17, y + 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e5dccb';
    ctx.fillRect(x + 2, y + 2, 4, 2);
    ctx.fillRect(x + 2, y + 6, 4, 2);
  });

  packer.add('fx_firefly', 14, 14, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, 0.5, x + w * 0.5, y + h * 0.5, 6.5);
    g.addColorStop(0, 'rgba(235,250,170,0.95)');
    g.addColorStop(0.5, 'rgba(182,226,112,0.45)');
    g.addColorStop(1, 'rgba(150,200,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  });

  packer.add('fx_smoke', 44, 44, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, 2, x + w * 0.5, y + h * 0.5, w * 0.45);
    g.addColorStop(0, 'rgba(232,228,220,0.62)');
    g.addColorStop(0.6, 'rgba(210,206,200,0.28)');
    g.addColorStop(1, 'rgba(210,206,200,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  });

  packer.add('fx_dust', 36, 36, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, 2, x + w * 0.5, y + h * 0.5, w * 0.45);
    g.addColorStop(0, 'rgba(208,186,148,0.72)');
    g.addColorStop(1, 'rgba(208,186,148,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  });

  packer.add('fx_heart', 28, 28, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.fillStyle = WORLD_PALETTE.heartCrimson;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 8);
    ctx.bezierCurveTo(cx - 12, cy, cx - 10, cy - 10, cx, cy - 4);
    ctx.bezierCurveTo(cx + 10, cy - 10, cx + 12, cy, cx, cy + 8);
    ctx.fill();
  });

  packer.add('fx_rod', 48, 36, 0.15, 0.85, (ctx, _nctx, x, y, _w, h) => {
    ctx.strokeStyle = '#7b5836';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 6, y + h - 6);
    ctx.quadraticCurveTo(x + 22, y + 6, x + 38, y + 10);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(230,236,240,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 38, y + 10);
    ctx.lineTo(x + 42, y + h - 4);
    ctx.stroke();
    ctx.fillStyle = '#c45b58';
    ctx.beginPath();
    ctx.arc(x + 42, y + h - 5, 3, 0, Math.PI * 2);
    ctx.fill();
  });

  packer.add('fx_clash', 32, 32, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.strokeStyle = '#f2da92';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 3, cy + Math.sin(a) * 3);
      ctx.lineTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12);
      ctx.stroke();
    }
  });

  packer.add('fx_alert', 24, 30, 0.5, 0.85, (ctx, _nctx, x, y, w) => {
    const cx = x + w * 0.5;
    ctx.fillStyle = '#c46b5c';
    ctx.fillRect(cx - 2.5, y + 4, 5, 14);
    ctx.beginPath();
    ctx.arc(cx, y + 23, 2.8, 0, Math.PI * 2);
    ctx.fill();
  });

  packer.add('fx_select_ring', 96, 60, 0.5, 0.5, (ctx, _nctx, x, y, w, h) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.strokeStyle = '#b4c9de';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.42, h * 0.38, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(124,156,191,0.35)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.42, h * 0.38, 0, 0, Math.PI * 2);
    ctx.stroke();
    void normalColor(0, 0, 1);
  });

  cachedAtlas = {
    albedoCanvas: packer.albedoCanvas,
    normalCanvas: packer.normalCanvas,
    regions: packer.regions,
  };
  return cachedAtlas;
}
