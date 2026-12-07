import {
  Application,
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  Graphics,
  Mesh,
  Shader,
  State,
  Text,
  Texture,
} from 'pixi.js';
import {
  buildProceduralAtlas,
  type AtlasRegion,
  type ProceduralAtlas,
  type SpriteKey,
} from '../art/atlasBuilder.ts';
import { computeDayLighting } from '../art/palette.ts';
import {
  BuildingKind,
  CHUNK_SIZE,
  FxBurstKind,
  HeldItemKind,
  MAX_WATER_RIPPLES,
  PetSpecies,
  PropKind,
  RoleId,
  SIM_HZ,
  SexAge,
  TILE_H,
  TILE_W,
  TheaterKind,
  TileKind,
  WeaponId,
  WildlifeSpecies,
} from '../core/constants.ts';
import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';
import { tileToChunk } from '../world/chunkGenerator.ts';
import { ChunkManager } from '../world/chunkManager.ts';
import type { DioramaCamera } from './camera.ts';
import {
  MAX_POINT_LIGHTS,
  createNormalLitShader,
  createUnlitAtlasShader,
  type NormalLitShaderHandle,
} from './lightingFilter.ts';
import { createWaterShader, type WaterShaderHandle } from './waterShader.ts';

interface SortItem {
  sortY: number;
  region: AtlasRegion;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rot: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

class DynamicQuadBatch {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly maxQuads: number;
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly tints: Float32Array;
  private readonly masterIndices: Uint32Array;
  private readonly posBuf: Buffer;
  private readonly uvBuf: Buffer;
  private readonly tintBuf: Buffer;
  private readonly idxBuf: Buffer;
  private quadCount = 0;

  constructor(maxQuads: number, shader: Shader, additive = false) {
    this.maxQuads = maxQuads;
    this.positions = new Float32Array(maxQuads * 8);
    this.uvs = new Float32Array(maxQuads * 8);
    this.tints = new Float32Array(maxQuads * 16);
    this.masterIndices = new Uint32Array(maxQuads * 6);

    for (let q = 0; q < maxQuads; q++) {
      const v = q * 4;
      const i = q * 6;
      this.masterIndices[i] = v;
      this.masterIndices[i + 1] = v + 1;
      this.masterIndices[i + 2] = v + 2;
      this.masterIndices[i + 3] = v;
      this.masterIndices[i + 4] = v + 2;
      this.masterIndices[i + 5] = v + 3;
    }

    this.posBuf = new Buffer({ data: this.positions, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.uvBuf = new Buffer({ data: this.uvs, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.tintBuf = new Buffer({ data: this.tints, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.idxBuf = new Buffer({ data: this.masterIndices.subarray(0, 6), usage: BufferUsage.INDEX | BufferUsage.COPY_DST });

    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.posBuf, format: 'float32x2' },
        aUV: { buffer: this.uvBuf, format: 'float32x2' },
        aTint: { buffer: this.tintBuf, format: 'float32x4' },
      },
      indexBuffer: this.idxBuf,
    });

    const state = State.for2d();
    state.blend = true;
    state.blendMode = additive ? 'add' : 'normal';

    this.mesh = new Mesh({ geometry, shader, state });
    this.mesh.visible = false;
  }

  begin(): void {
    this.quadCount = 0;
  }

  pushQuad(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    r = 1,
    g = 1,
    b = 1,
    a = 1,
  ): void {
    if (this.quadCount >= this.maxQuads) return;
    const q = this.quadCount++;
    const p = q * 8;
    const t = q * 16;

    this.positions[p] = x0;
    this.positions[p + 1] = y0;
    this.positions[p + 2] = x1;
    this.positions[p + 3] = y0;
    this.positions[p + 4] = x1;
    this.positions[p + 5] = y1;
    this.positions[p + 6] = x0;
    this.positions[p + 7] = y1;

    this.uvs[p] = u0;
    this.uvs[p + 1] = v0;
    this.uvs[p + 2] = u1;
    this.uvs[p + 3] = v0;
    this.uvs[p + 4] = u1;
    this.uvs[p + 5] = v1;
    this.uvs[p + 6] = u0;
    this.uvs[p + 7] = v1;

    for (let k = 0; k < 4; k++) {
      const o = t + k * 4;
      this.tints[o] = r;
      this.tints[o + 1] = g;
      this.tints[o + 2] = b;
      this.tints[o + 3] = a;
    }
  }

  pushSprite(
    reg: AtlasRegion,
    cx: number,
    cy: number,
    scaleX = 1,
    scaleY = 1,
    r = 1,
    g = 1,
    b = 1,
    a = 1,
    rot = 0,
  ): void {
    const absSx = Math.abs(scaleX);
    const w = reg.w * absSx;
    const h = reg.h * scaleY;
    const lx0 = -w * reg.anchorX;
    const ly0 = -h * reg.anchorY;
    const lx1 = lx0 + w;
    const ly1 = ly0 + h;
    const u0 = scaleX < 0 ? reg.u1 : reg.u0;
    const u1 = scaleX < 0 ? reg.u0 : reg.u1;

    if (Math.abs(rot) < 0.002) {
      this.pushQuad(cx + lx0, cy + ly0, cx + lx1, cy + ly1, u0, reg.v0, u1, reg.v1, r, g, b, a);
      return;
    }

    if (this.quadCount >= this.maxQuads) return;
    const q = this.quadCount++;
    const p = q * 8;
    const t = q * 16;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);

    this.positions[p] = cx + lx0 * cos - ly0 * sin;
    this.positions[p + 1] = cy + lx0 * sin + ly0 * cos;
    this.positions[p + 2] = cx + lx1 * cos - ly0 * sin;
    this.positions[p + 3] = cy + lx1 * sin + ly0 * cos;
    this.positions[p + 4] = cx + lx1 * cos - ly1 * sin;
    this.positions[p + 5] = cy + lx1 * sin + ly1 * cos;
    this.positions[p + 6] = cx + lx0 * cos - ly1 * sin;
    this.positions[p + 7] = cy + lx0 * sin + ly1 * cos;

    this.uvs[p] = u0;
    this.uvs[p + 1] = reg.v0;
    this.uvs[p + 2] = u1;
    this.uvs[p + 3] = reg.v0;
    this.uvs[p + 4] = u1;
    this.uvs[p + 5] = reg.v1;
    this.uvs[p + 6] = u0;
    this.uvs[p + 7] = reg.v1;

    for (let k = 0; k < 4; k++) {
      const o = t + k * 4;
      this.tints[o] = r;
      this.tints[o + 1] = g;
      this.tints[o + 2] = b;
      this.tints[o + 3] = a;
    }
  }

  end(): void {
    if (this.quadCount === 0) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.posBuf.update();
    this.uvBuf.update();
    this.tintBuf.update();
    const neededIndices = this.quadCount * 6;
    if (this.idxBuf.data.length !== neededIndices) {
      this.idxBuf.data = this.masterIndices.subarray(0, neededIndices);
    }
  }
}

class WaterQuadBatch {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly maxQuads: number;
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly worlds: Float32Array;
  private readonly masterIndices: Uint32Array;
  private readonly posBuf: Buffer;
  private readonly uvBuf: Buffer;
  private readonly worldBuf: Buffer;
  private readonly idxBuf: Buffer;
  private quadCount = 0;

  constructor(maxQuads: number, shader: Shader) {
    this.maxQuads = maxQuads;
    this.positions = new Float32Array(maxQuads * 8);
    this.uvs = new Float32Array(maxQuads * 8);
    this.worlds = new Float32Array(maxQuads * 8);
    this.masterIndices = new Uint32Array(maxQuads * 6);

    for (let q = 0; q < maxQuads; q++) {
      const v = q * 4;
      const i = q * 6;
      this.masterIndices[i] = v;
      this.masterIndices[i + 1] = v + 1;
      this.masterIndices[i + 2] = v + 2;
      this.masterIndices[i + 3] = v;
      this.masterIndices[i + 4] = v + 2;
      this.masterIndices[i + 5] = v + 3;
    }

    this.posBuf = new Buffer({ data: this.positions, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.uvBuf = new Buffer({ data: this.uvs, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.worldBuf = new Buffer({ data: this.worlds, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.idxBuf = new Buffer({ data: this.masterIndices.subarray(0, 6), usage: BufferUsage.INDEX | BufferUsage.COPY_DST });

    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.posBuf, format: 'float32x2' },
        aUV: { buffer: this.uvBuf, format: 'float32x2' },
        aWorld: { buffer: this.worldBuf, format: 'float32x2' },
      },
      indexBuffer: this.idxBuf,
    });

    const state = State.for2d();
    state.blend = true;

    this.mesh = new Mesh({ geometry, shader, state });
    this.mesh.visible = false;
  }

  begin(): void {
    this.quadCount = 0;
  }

  pushWaterTile(
    wx: number,
    wy: number,
    shore00: number,
    shore10: number,
    shore11: number,
    shore01: number,
    flowAngle: number,
  ): void {
    if (this.quadCount >= this.maxQuads) return;
    const q = this.quadCount++;
    const p = q * 8;
    const x0 = wx * TILE_W;
    const y0 = wy * TILE_H;
    const x1 = x0 + TILE_W + 0.5;
    const y1 = y0 + TILE_H + 0.5;

    this.positions[p] = x0;
    this.positions[p + 1] = y0;
    this.positions[p + 2] = x1;
    this.positions[p + 3] = y0;
    this.positions[p + 4] = x1;
    this.positions[p + 5] = y1;
    this.positions[p + 6] = x0;
    this.positions[p + 7] = y1;

    this.uvs[p] = shore00;
    this.uvs[p + 1] = flowAngle;
    this.uvs[p + 2] = shore10;
    this.uvs[p + 3] = flowAngle;
    this.uvs[p + 4] = shore11;
    this.uvs[p + 5] = flowAngle;
    this.uvs[p + 6] = shore01;
    this.uvs[p + 7] = flowAngle;

    this.worlds[p] = wx;
    this.worlds[p + 1] = wy;
    this.worlds[p + 2] = wx + 1;
    this.worlds[p + 3] = wy;
    this.worlds[p + 4] = wx + 1;
    this.worlds[p + 5] = wy + 1;
    this.worlds[p + 6] = wx;
    this.worlds[p + 7] = wy + 1;
  }

  end(): void {
    if (this.quadCount === 0) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.posBuf.update();
    this.uvBuf.update();
    this.worldBuf.update();
    const needed = this.quadCount * 6;
    if (this.idxBuf.data.length !== needed) {
      this.idxBuf.data = this.masterIndices.subarray(0, needed);
    }
  }
}

const ROLE_SPRITES: Record<RoleId, SpriteKey> = {
  [RoleId.Alcalde]: 'unit_alcalde',
  [RoleId.Guardia]: 'unit_guardia',
  [RoleId.Comerciante]: 'unit_comerciante',
  [RoleId.Constructor]: 'unit_constructor',
  [RoleId.Cazador]: 'unit_cazador',
  [RoleId.Recolector]: 'unit_recolector',
  [RoleId.Pescador]: 'unit_pescador',
  [RoleId.Aprendiz]: 'unit_aprendiz',
};

const HELD_ITEM_SPRITES: Partial<Record<HeldItemKind, SpriteKey>> = {
  [HeldItemKind.Wood]: 'item_wood',
  [HeldItemKind.Stone]: 'item_stone',
  [HeldItemKind.Iron]: 'item_iron',
  [HeldItemKind.Meat]: 'item_meat',
  [HeldItemKind.Fish]: 'item_fish',
  [HeldItemKind.Food]: 'item_food',
  [HeldItemKind.Pelts]: 'item_pelts',
  [HeldItemKind.Torch]: 'item_torch',
  [HeldItemKind.Axe]: 'item_axe',
  [HeldItemKind.Pickaxe]: 'item_pickaxe',
  [HeldItemKind.Mallet]: 'item_mallet',
  [HeldItemKind.Sword]: 'item_sword',
  [HeldItemKind.Spear]: 'item_spear',
  [HeldItemKind.Bow]: 'item_bow',
  [HeldItemKind.SacredStaff]: 'item_staff',
  [HeldItemKind.FishingRod]: 'fx_rod',
};

export class WorldRenderer {
  readonly app: Application;
  readonly worldContainer = new Container();

  private atlas!: ProceduralAtlas;
  private litShader!: NormalLitShaderHandle;
  private waterShader!: WaterShaderHandle;

  private terrainBatch!: DynamicQuadBatch;
  private footpathBatch!: DynamicQuadBatch;
  private waterBatch!: WaterQuadBatch;
  private shadowBatch!: DynamicQuadBatch;
  private dioramaBatch!: DynamicQuadBatch;
  private glowBatch!: DynamicQuadBatch;

  private readonly balloonContainer = new Container();
  private readonly balloonBg = new Graphics();
  private readonly balloonText: Text;
  private lastBalloonText = '';

  private visualChunks: ChunkManager | null = null;
  private visualSeed = -1;
  private lastTerrainKey = '';
  private lastFootpathKey = '';

  private readonly sortPool: SortItem[] = [];
  private sortCount = 0;
  private readonly lightsScratch = new Float32Array(MAX_POINT_LIGHTS * 4);
  private readonly ripplesScratch = new Float32Array(MAX_WATER_RIPPLES * 4);

  private drawCallCountFrame = 0;
  private lastDrawCalls = 0;

  constructor() {
    this.app = new Application();
    this.balloonText = new Text({
      text: '',
      style: {
        fontFamily: 'Instrument Sans, system-ui, sans-serif',
        fontSize: 12,
        fill: 0xfafafa,
        fontWeight: '500',
        letterSpacing: 0.15,
      },
    });
    this.balloonContainer.addChild(this.balloonBg);
    this.balloonContainer.addChild(this.balloonText);
    this.balloonContainer.visible = false;
  }

  async init(mount: HTMLElement): Promise<HTMLCanvasElement> {
    await this.app.init({
      preference: 'webgl',
      antialias: true,
      powerPreference: 'high-performance',
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      backgroundColor: 0x161d19,
      resizeTo: mount,
    });

    const canvas = this.app.canvas;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    mount.appendChild(canvas);

    this.instrumentWebGlDrawCalls();

    this.atlas = buildProceduralAtlas();
    const albedoTex = Texture.from(this.atlas.albedoCanvas);
    const normalTex = Texture.from(this.atlas.normalCanvas);

    this.litShader = createNormalLitShader(albedoTex, normalTex);
    this.waterShader = createWaterShader();
    const unlitShader = createUnlitAtlasShader(albedoTex);

    // 6 batched dynamic meshes -> ~6-8 total GPU draw calls across the entire living world!
    this.terrainBatch = new DynamicQuadBatch(3072, this.litShader.shader, false);
    this.footpathBatch = new DynamicQuadBatch(600, this.litShader.shader, false);
    this.waterBatch = new WaterQuadBatch(1024, this.waterShader.shader);
    this.shadowBatch = new DynamicQuadBatch(640, unlitShader, false);
    this.dioramaBatch = new DynamicQuadBatch(1024, this.litShader.shader, false);
    this.glowBatch = new DynamicQuadBatch(512, unlitShader, true);

    this.worldContainer.addChild(
      this.terrainBatch.mesh,
      this.footpathBatch.mesh,
      this.waterBatch.mesh,
      this.shadowBatch.mesh,
      this.dioramaBatch.mesh,
      this.glowBatch.mesh,
    );

    this.app.stage.addChild(this.worldContainer);
    this.app.stage.addChild(this.balloonContainer);

    return canvas;
  }

  private instrumentWebGlDrawCalls(): void {
    const renderer = this.app.renderer as unknown as { gl?: WebGL2RenderingContext };
    const gl = renderer.gl;
    if (!gl) return;

    const origDrawElements = gl.drawElements.bind(gl);
    const origDrawArrays = gl.drawArrays.bind(gl);
    const origDrawElementsInstanced = gl.drawElementsInstanced?.bind(gl);
    const origDrawArraysInstanced = gl.drawArraysInstanced?.bind(gl);

    gl.drawElements = (...args: Parameters<WebGL2RenderingContext['drawElements']>): void => {
      this.drawCallCountFrame++;
      origDrawElements(...args);
    };
    gl.drawArrays = (...args: Parameters<WebGL2RenderingContext['drawArrays']>): void => {
      this.drawCallCountFrame++;
      origDrawArrays(...args);
    };
    if (origDrawElementsInstanced) {
      gl.drawElementsInstanced = (...args: Parameters<WebGL2RenderingContext['drawElementsInstanced']>): void => {
        this.drawCallCountFrame++;
        origDrawElementsInstanced(...args);
      };
    }
    if (origDrawArraysInstanced) {
      gl.drawArraysInstanced = (...args: Parameters<WebGL2RenderingContext['drawArraysInstanced']>): void => {
        this.drawCallCountFrame++;
        origDrawArraysInstanced(...args);
      };
    }
  }

  getLastDrawCalls(): number {
    return this.lastDrawCalls;
  }

  private pushSortItem(
    sortY: number,
    key: SpriteKey,
    x: number,
    y: number,
    scaleX = 1,
    scaleY = 1,
    r = 1,
    g = 1,
    b = 1,
    a = 1,
    rot = 0,
  ): void {
    const reg = this.atlas.regions[key];
    let item = this.sortPool[this.sortCount];
    if (!item) {
      item = { sortY, region: reg, x, y, scaleX, scaleY, rot, r, g, b, a };
      this.sortPool.push(item);
    } else {
      item.sortY = sortY;
      item.region = reg;
      item.x = x;
      item.y = y;
      item.scaleX = scaleX;
      item.scaleY = scaleY;
      item.rot = rot;
      item.r = r;
      item.g = g;
      item.b = b;
      item.a = a;
    }
    this.sortCount++;
  }

  /**
   * Renders a multi-layered realistic flickering fire (outer flame + white-hot core + rising embers + halo).
   */
  private pushVolumetricFire(px: number, py: number, scale: number, seedPhase: number, elapsedSec: number): void {
    const regs = this.atlas.regions;
    const flickA = 0.88 + Math.sin(elapsedSec * 14.5 + seedPhase) * 0.14;
    const flickB = 0.90 + Math.cos(elapsedSec * 19.2 + seedPhase * 1.7) * 0.12;
    const sway = Math.sin(elapsedSec * 8.4 + seedPhase) * 0.14;

    // Warm radiant glow halo
    this.glowBatch.pushSprite(regs.fx_glow, px, py - 8 * scale, scale * 1.15 * flickA, scale * 1.05 * flickA, 1.0, 0.64, 0.24, 0.56);
    // Outer orange-crimson flame tongue
    this.glowBatch.pushSprite(regs.fx_flame_outer, px, py, scale * 0.86 * flickA, scale * 0.95 * flickB, 1.0, 0.92, 0.82, 0.92, sway);
    // Inner incandescent white-gold core
    this.glowBatch.pushSprite(regs.fx_flame_core, px, py + 1, scale * 0.72 * flickB, scale * 0.80 * flickA, 1.0, 1.0, 0.95, 0.96, -sway * 0.6);

    // Rising glowing ember sparks
    for (let e = 0; e < 2; e++) {
      const ep = (elapsedSec * 1.15 + seedPhase * 0.31 + e * 0.52) % 1;
      const ex = px + Math.sin(ep * 9.0 + seedPhase + e * 3.0) * 9 * scale;
      const ey = py - 8 * scale - ep * 32 * scale;
      const es = (1 - ep * 0.65) * 0.75 * scale;
      this.glowBatch.pushSprite(regs.fx_ember, ex, ey, es, es, 1, 0.85, 0.55, 1 - ep);
    }
  }

  render(
    snapshot: WorldSnapshot | null,
    camera: DioramaCamera,
    selection: SelectionTarget | null,
    elapsedSec: number,
  ): void {
    this.lastDrawCalls = this.drawCallCountFrame;
    this.drawCallCountFrame = 0;

    if (!snapshot) return;

    if (this.visualSeed !== snapshot.seed || !this.visualChunks) {
      this.visualSeed = snapshot.seed;
      this.visualChunks = new ChunkManager(snapshot.seed);
      this.lastTerrainKey = '';
      this.lastFootpathKey = '';
    }

    const viewW = this.app.screen.width;
    const viewH = this.app.screen.height;

    this.worldContainer.scale.set(camera.zoom);
    this.worldContainer.position.set(viewW * 0.5 - camera.x * camera.zoom, viewH * 0.5 - camera.y * camera.zoom);

    const bounds = camera.getVisibleWorldBounds(viewW, viewH);
    const lighting = computeDayLighting(snapshot.dayTime, snapshot.season);
    this.app.renderer.background.color = lighting.skyHex;

    // 1. Rebuild terrain + water ONLY when camera tile bounds shift
    const minCx = tileToChunk(bounds.minWx);
    const maxCx = tileToChunk(bounds.maxWx);
    const minCy = tileToChunk(bounds.minWy);
    const maxCy = tileToChunk(bounds.maxWy);
    const terrainKey = `${bounds.minWx},${bounds.maxWx},${bounds.minWy},${bounds.maxWy}`;

    if (terrainKey !== this.lastTerrainKey) {
      this.lastTerrainKey = terrainKey;
      this.rebuildTerrainAndWater(bounds.minWx, bounds.maxWx, bounds.minWy, bounds.maxWy, snapshot, minCx, maxCx, minCy, maxCy);
    }

    const fpKey = `${terrainKey}:${Math.floor(snapshot.footpaths.length / 8)}`;
    if (fpKey !== this.lastFootpathKey) {
      this.lastFootpathKey = fpKey;
      this.rebuildFootpaths(bounds.minWx, bounds.maxWx, bounds.minWy, bounds.maxWy, snapshot);
    }

    // 2. Pack real-time physical water contact ripples for WebGL2 water shader
    const rippleCount = Math.min(MAX_WATER_RIPPLES, snapshot.waterRipples.length);
    for (let i = 0; i < rippleCount; i++) {
      const rp = snapshot.waterRipples[i]!;
      const o = i * 4;
      this.ripplesScratch[o] = rp.x;
      this.ripplesScratch[o + 1] = rp.y;
      this.ripplesScratch[o + 2] = Math.max(0, (snapshot.tick - rp.tick) / SIM_HZ);
      this.ripplesScratch[o + 3] = rp.strength;
    }

    // 3. Collect dynamic warm point lights (torches, shrine braziers, smithy forge, campfires, night lanterns!)
    // At daytime, additive volumetric fire halos handle radiance cleanly while dusk/night enables full normal-mapped point lights.
    let lightCount = 0;
    const flicker = 0.90 + Math.sin(elapsedSec * 9.5) * 0.10;
    const activeFireStrength = lighting.lanternStrength;

    // Priority 1: Live torches carried by citizens & raiders
    for (const c of snapshot.citizens) {
      if (lightCount >= MAX_POINT_LIGHTS) break;
      if (!c.hasTorch && !c.isChosen) continue;
      if (c.x < bounds.minWx - 3 || c.x > bounds.maxWx + 3 || c.y < bounds.minWy - 3 || c.y > bounds.maxWy + 3) continue;
      const base = lightCount * 4;
      this.lightsScratch[base] = c.x * TILE_W;
      this.lightsScratch[base + 1] = c.y * TILE_H - 20;
      this.lightsScratch[base + 2] = c.isChosen ? 195 : 155;
      this.lightsScratch[base + 3] = (c.isChosen ? 1.25 : 1.05) * flicker;
      lightCount++;
    }
    for (const r of snapshot.raiders) {
      if (lightCount >= MAX_POINT_LIGHTS) break;
      if (!r.hasTorch) continue;
      const base = lightCount * 4;
      this.lightsScratch[base] = r.x * TILE_W;
      this.lightsScratch[base + 1] = r.y * TILE_H - 20;
      this.lightsScratch[base + 2] = 150;
      this.lightsScratch[base + 3] = 1.1 * flicker;
      lightCount++;
    }

    // Priority 2: Always-lit fires (Shrine, Smithy, Mine torches, Tribe Fire) + Night building lanterns
    for (const b of snapshot.buildings) {
      if (lightCount >= MAX_POINT_LIGHTS) break;
      if (b.x < bounds.minWx - 4 || b.x > bounds.maxWx + 4 || b.y < bounds.minWy - 4 || b.y > bounds.maxWy + 4) continue;
      const alwaysFire =
        b.kind === BuildingKind.Shrine ||
        b.kind === BuildingKind.Smithy ||
        b.kind === BuildingKind.MineEntrance ||
        b.kind === BuildingKind.TribeFire;
      const nightLantern =
        lighting.lanternStrength > 0.02 &&
        (b.kind === BuildingKind.TownHall ||
          b.kind === BuildingKind.MarketStall ||
          b.kind === BuildingKind.Gate ||
          (b.kind === BuildingKind.House && b.stage >= 3 && b.occupants > 0));
      if (!alwaysFire && !nightLantern) continue;
      const base = lightCount * 4;
      this.lightsScratch[base] = b.x * TILE_W;
      this.lightsScratch[base + 1] = b.y * TILE_H - 18;
      this.lightsScratch[base + 2] = alwaysFire ? 225 : 180;
      this.lightsScratch[base + 3] = (alwaysFire ? 1.2 : 0.92) * flicker;
      lightCount++;
    }

    this.litShader.updateLighting(
      lighting.sunDir,
      lighting.sunColor,
      lighting.ambientColor,
      activeFireStrength,
      this.lightsScratch,
      lightCount,
    );
    this.waterShader.update(
      elapsedSec,
      lighting.ambientColor,
      lighting.sunColor,
      lighting.nightFactor,
      this.ripplesScratch,
      rippleCount,
    );

    // 4. Populate Shadows, Y-Sorted Diorama & Additive Glows / Volumetric Fire
    this.shadowBatch.begin();
    this.glowBatch.begin();
    this.sortCount = 0;

    const regs = this.atlas.regions;
    const shadowReg = regs.fx_shadow;
    const glowReg = regs.fx_glow;

    // 4a. Nature props with gentle organic wind-wave sway!
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.visualChunks.getChunk(cx, cy, snapshot.tick);
        const baseX = cx * CHUNK_SIZE;
        const baseY = cy * CHUNK_SIZE;
        for (let ly = 0; ly < CHUNK_SIZE; ly++) {
          const wy = baseY + ly;
          if (wy < bounds.minWy - 1 || wy > bounds.maxWy + 2) continue;
          for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const wx = baseX + lx;
            if (wx < bounds.minWx - 1 || wx > bounds.maxWx + 1) continue;
            const idx = ly * CHUNK_SIZE + lx;
            const prop = (chunk.props[idx] ?? PropKind.None) as PropKind;
            if (prop === PropKind.None) continue;

            const px = (wx + 0.5) * TILE_W;
            const elev = chunk.elevation[idx] ?? 1;
            const py = (wy + 0.5) * TILE_H - (elev - 1) * 10;

            let key: SpriteKey = 'prop_oak';
            let shScale = 0.88;
            let isTree = true;
            if (prop === PropKind.PineTree) {
              key = 'prop_pine';
              shScale = 0.80;
            } else if (prop === PropKind.BirchTree) {
              key = 'prop_birch';
              shScale = 0.82;
            } else if (prop === PropKind.RockOutcrop) {
              key = 'prop_rock';
              shScale = 0.72;
              isTree = false;
            } else if (prop === PropKind.BerryBush) {
              key = 'prop_berry';
              shScale = 0.56;
              isTree = false;
            } else if (prop === PropKind.Stump) {
              key = 'prop_stump';
              shScale = 0.36;
              isTree = false;
            }

            this.shadowBatch.pushSprite(shadowReg, px, py + 4, shScale, shScale * 0.72, 1, 1, 1, 0.82);
            const flip = ((chunk.propVariant[idx] ?? 0) & 1) === 0 ? 1 : -1;
            const windRot = isTree ? Math.sin(elapsedSec * 1.45 + wx * 0.45 + wy * 0.3) * 0.035 : 0;
            this.pushSortItem(py, key, px, py, flip, 1, 1, 1, 1, 1, windRot);
          }
        }
      }
    }

    // 4b. Buildings, Diegetic Stockpiles, Multi-Layer Volumetric Fires & Chimney Smoke
    for (const b of snapshot.buildings) {
      if (b.x < bounds.minWx - 4 || b.x > bounds.maxWx + 4 || b.y < bounds.minWy - 4 || b.y > bounds.maxWy + 4) continue;
      const px = b.x * TILE_W;
      const py = b.y * TILE_H;

      let key: SpriteKey = 'bld_house_s3_0';
      let shW = 1.7;
      let shH = 1.02;

      if (b.kind === BuildingKind.TownHall) {
        key = 'bld_townhall';
        shW = 2.4;
        shH = 1.28;
      } else if (b.kind === BuildingKind.Shrine) {
        key = 'bld_shrine';
        shW = 1.9;
        shH = 1.08;
      } else if (b.kind === BuildingKind.Smithy) {
        key = 'bld_smithy';
        shW = 1.9;
        shH = 1.05;
      } else if (b.kind === BuildingKind.MineEntrance) {
        key = 'bld_mine';
        shW = 2.05;
        shH = 1.1;
      } else if (b.kind === BuildingKind.Granary) {
        key = 'bld_granary';
        shW = 1.85;
        shH = 1.05;
      } else if (b.kind === BuildingKind.LumberYard) {
        key = 'bld_lumberyard';
        shW = 1.8;
        shH = 1.0;
      } else if (b.kind === BuildingKind.MarketStall) {
        key = b.variant % 2 === 0 ? 'bld_market_0' : 'bld_market_1';
        shW = 1.55;
        shH = 0.9;
      } else if (b.kind === BuildingKind.Palisade) {
        key = 'bld_palisade';
        shW = 0.85;
        shH = 0.55;
      } else if (b.kind === BuildingKind.Gate) {
        key = 'bld_gate';
        shW = 1.3;
        shH = 0.75;
      } else if (b.kind === BuildingKind.TribeTent) {
        key = 'bld_tribe_tent';
        shW = 1.45;
        shH = 0.88;
      } else if (b.kind === BuildingKind.TribeFire) {
        key = 'bld_tribe_fire';
        shW = 0.8;
        shH = 0.5;
      } else if (b.kind === BuildingKind.House) {
        if (b.stage === 0) key = 'bld_house_s0';
        else if (b.stage === 1) key = 'bld_house_s1';
        else if (b.stage === 2) key = 'bld_house_s2';
        else key = b.variant === 1 ? 'bld_house_s3_1' : b.variant === 2 ? 'bld_house_s3_2' : 'bld_house_s3_0';
      }

      this.shadowBatch.pushSprite(shadowReg, px, py + 6, shW, shH, 1, 1, 1, 0.85);
      this.pushSortItem(py, key, px, py);

      // Diegetic stockpiles stacked around Granary, LumberYard, Smithy & MarketStall
      if (b.kind === BuildingKind.Granary && b.stockQty > 0) {
        const stacks = Math.min(4, Math.ceil(b.stockQty / 18));
        for (let s = 0; s < stacks; s++) {
          this.pushSortItem(py + 12 + s * 2, 'stock_food', px - 36 + s * 22, py + 12);
        }
      } else if (b.kind === BuildingKind.LumberYard && b.stockQty > 0) {
        const stacks = Math.min(4, Math.ceil(b.stockQty / 16));
        for (let s = 0; s < stacks; s++) {
          const stkKey: SpriteKey = s % 3 === 2 ? 'stock_iron' : s % 2 === 0 ? 'stock_wood' : 'stock_stone';
          this.pushSortItem(py + 12 + s * 2, stkKey, px - 36 + s * 22, py + 12);
        }
      } else if (b.kind === BuildingKind.Smithy) {
        this.pushSortItem(py + 11, 'stock_iron', px + 26, py + 11);
      } else if (b.kind === BuildingKind.MarketStall && b.stockQty > 0) {
        const stacks = Math.min(3, Math.ceil(b.stockQty / 18));
        for (let s = 0; s < stacks; s++) {
          const stkKey: SpriteKey = s === 2 ? 'stock_pelts' : 'stock_food';
          this.pushSortItem(py + 10 + s, stkKey, px - 24 + s * 24, py + 10);
        }
      }

      // Realistic Multi-Layer Volumetric Fires on Shrine Braziers, Smithy Hearth, Mine Torches & Campfire!
      if (b.kind === BuildingKind.TribeFire) {
        this.pushVolumetricFire(px, py - 8, 1.05, b.id, elapsedSec);
      } else if (b.kind === BuildingKind.Shrine) {
        this.pushVolumetricFire(px - 39, py - 24, 0.58, b.id + 1, elapsedSec);
        this.pushVolumetricFire(px + 39, py - 24, 0.58, b.id + 4, elapsedSec);
      } else if (b.kind === BuildingKind.Smithy) {
        this.pushVolumetricFire(px - 32, py - 18, 0.62, b.id + 2, elapsedSec);
      } else if (b.kind === BuildingKind.MineEntrance) {
        this.pushVolumetricFire(px - 26, py - 32, 0.52, b.id + 3, elapsedSec);
        this.pushVolumetricFire(px + 26, py - 32, 0.52, b.id + 7, elapsedSec);
      }

      // Chimney smoke puffs on occupied homes, Town Hall & Smithy
      if (
        b.kind === BuildingKind.Smithy ||
        ((b.kind === BuildingKind.TownHall || (b.kind === BuildingKind.House && b.stage >= 3 && b.occupants > 0)) &&
          lighting.nightFactor < 0.78)
      ) {
        for (let p = 0; p < 2; p++) {
          const phase = (elapsedSec * 0.45 + b.id * 0.37 + p * 0.5) % 1;
          const ox = b.kind === BuildingKind.Smithy ? -32 : b.kind === BuildingKind.TownHall ? 32 : 24;
          const oy = b.kind === BuildingKind.Smithy ? -88 : b.kind === BuildingKind.TownHall ? -114 : -98;
          const sx = px + ox + Math.sin(phase * 5 + b.id) * 9;
          const sy = py + oy - phase * 36;
          const sc = 0.42 + phase * 0.62;
          this.pushSortItem(py + 1, 'fx_smoke', sx, sy, sc, sc, 1, 1, 1, (1 - phase) * 0.52);
        }
      }

      // Night lantern warm halos
      if (lighting.lanternStrength > 0.02) {
        const hasLantern =
          b.kind === BuildingKind.TownHall ||
          b.kind === BuildingKind.MarketStall ||
          b.kind === BuildingKind.Gate ||
          (b.kind === BuildingKind.House && b.stage >= 3 && b.occupants > 0);
        if (hasLantern) {
          const gScale = (b.kind === BuildingKind.TownHall ? 1.6 : 1.15) * flicker;
          this.glowBatch.pushSprite(
            glowReg,
            px - (b.kind === BuildingKind.House ? 16 : 0),
            py - 28,
            gScale,
            gScale,
            1.0,
            0.78,
            0.42,
            0.68 * lighting.lanternStrength,
          );
        }
      }

      if (selection?.kind === 'building' && selection.id === b.id) {
        this.shadowBatch.pushSprite(regs.fx_select_ring, px, py + 4, 1.38, 1.22, 1, 1, 1, 0.96);
      }
    }

    // 4c. Horse-Drawn Carriages (Trotting Horse + Wagon + Rotating Spoked Wheels!)
    for (const cart of snapshot.carriages) {
      const px = cart.x * TILE_W;
      const py = cart.y * TILE_H;
      const f = cart.facing >= 0 ? 1 : -1;
      const horseBob = Math.abs(Math.sin(cart.horsePhase)) * 3.0;
      const cartBob = Math.abs(Math.sin(cart.wheelPhase * 2)) * 1.1;

      this.shadowBatch.pushSprite(shadowReg, px, py + 4, 1.65, 0.85, 1, 1, 1, 0.85);
      if (selection?.kind === 'carriage' && selection.id === cart.id) {
        this.shadowBatch.pushSprite(regs.fx_select_ring, px, py + 4, 1.5, 1.1, 1, 1, 1, 0.95);
      }

      // Wagon body + rotating front/rear spoked wheels + chestnut draft horse ahead
      this.pushSortItem(py, 'cart_body', px - f * 12, py - cartBob, f, 1);
      this.pushSortItem(py + 0.3, 'cart_wheel', px - f * 26, py - 4, 1, 1, 1, 1, 1, 1, cart.wheelPhase * f);
      this.pushSortItem(py + 0.35, 'cart_wheel', px + f * 4, py - 4, 1, 1, 1, 1, 1, 1, cart.wheelPhase * f);
      this.pushSortItem(py + 0.15, 'unit_horse', px + f * 38, py - horseBob, f, 1);

      // Lantern mounted on active expedition wagon
      if (cart.state > 0) {
        this.pushVolumetricFire(px - f * 30, py - 24, 0.44, 90 + cart.id, elapsedSec);
      }
    }

    // 4d. Citizens (Animated stride + Chosen Aura + Visible Hand-Held Items + Burning Torches!)
    for (const c of snapshot.citizens) {
      if (c.x < bounds.minWx - 2 || c.x > bounds.maxWx + 2 || c.y < bounds.minWy - 2 || c.y > bounds.maxWy + 2) continue;
      const px = c.x * TILE_W;
      const py = c.y * TILE_H;
      const bob = Math.abs(Math.sin(c.animPhase)) * 3.4;
      const strideTilt = Math.sin(c.animPhase) * 0.055;
      const facing = c.facing >= 0 ? 1 : -1;

      this.shadowBatch.pushSprite(shadowReg, px, py + 2, 0.44, 0.36, 1, 1, 1, 0.85);
      if (c.isChosen) {
        const pulse = 0.64 + Math.sin(elapsedSec * 3.6 + c.id) * 0.05;
        this.glowBatch.pushSprite(regs.fx_chosen_aura, px, py + 2, pulse, pulse, 1, 0.94, 0.72, 0.92);
      }
      if (selection?.kind === 'citizen' && selection.id === c.id) {
        this.shadowBatch.pushSprite(regs.fx_select_ring, px, py + 2, 0.56, 0.54, 1, 1, 1, 0.96);
      }

      const key = ROLE_SPRITES[c.role] ?? 'unit_recolector';
      this.pushSortItem(py, key, px, py - bob, facing, 1, 1, 1, 1, 1, strideTilt);
      if (c.sexAge === SexAge.Woman) {
        this.pushSortItem(py + 0.04, 'unit_woman_overlay', px, py - bob, facing, 1, 1, 1, 1, 1, strideTilt);
      }

      // Render exact object/weapon/tool/resource physically in the citizen's hand with swing physics!
      const itemKey = HELD_ITEM_SPRITES[c.heldItem];
      if (itemKey) {
        const swingRot = c.actionSwing > 0 ? Math.sin(c.actionSwing * Math.PI) * 0.85 * facing : strideTilt * 1.4;
        const handX = px + facing * 11;
        const handY = py - bob - 15;
        this.pushSortItem(py + 0.12, itemKey, handX, handY, facing, 1, 1, 1, 1, 1, swingRot);
        if (c.heldItem === HeldItemKind.Torch) {
          this.pushVolumetricFire(handX + facing * 1, handY - 19, 0.42, c.id * 7, elapsedSec);
        }
      }

      // Off-hand lit torch during expeditions or night patrols if main hand holds weapon/pickaxe
      if (c.hasTorch && c.heldItem !== HeldItemKind.Torch) {
        const offX = px - facing * 10;
        const offY = py - bob - 16;
        this.pushSortItem(py + 0.1, 'item_torch', offX, offY, -facing, 1);
        this.pushVolumetricFire(offX, offY - 19, 0.40, c.id * 11 + 3, elapsedSec);
      }
    }

    // 4e. Hostile Raiders (Dark Hooded Bandits with Forged Weapons & Burning Raid Torches!)
    for (const r of snapshot.raiders) {
      if (r.x < bounds.minWx - 2 || r.x > bounds.maxWx + 2 || r.y < bounds.minWy - 2 || r.y > bounds.maxWy + 2) continue;
      const px = r.x * TILE_W;
      const py = r.y * TILE_H;
      const bob = Math.abs(Math.sin(r.animPhase)) * 3.4;
      const facing = r.facing >= 0 ? 1 : -1;

      this.shadowBatch.pushSprite(shadowReg, px, py + 2, 0.44, 0.36, 1, 1, 1, 0.85);
      if (selection?.kind === 'raider' && selection.id === r.id) {
        this.shadowBatch.pushSprite(regs.fx_select_ring, px, py + 2, 0.56, 0.54, 1, 0.55, 0.55, 0.96);
      }
      this.pushSortItem(py, 'unit_raider', px, py - bob, facing, 1, 1, 1, 1, 1, Math.sin(r.animPhase) * 0.06);

      const wKey: SpriteKey =
        r.weapon === WeaponId.Sword ? 'item_sword' : r.weapon === WeaponId.Bow ? 'item_bow' : 'item_spear';
      const swingRot = r.actionSwing > 0 ? Math.sin(r.actionSwing * Math.PI) * 0.9 * facing : 0.1 * facing;
      this.pushSortItem(py + 0.12, wKey, px + facing * 11, py - bob - 15, facing, 1, 1, 1, 1, 1, swingRot);

      if (r.hasTorch) {
        const tx = px - facing * 10;
        const ty = py - bob - 16;
        this.pushSortItem(py + 0.1, 'item_torch', tx, ty, -facing, 1);
        this.pushVolumetricFire(tx, ty - 19, 0.42, 300 + r.id * 9, elapsedSec);
      }
    }

    // 4f. Domesticated Pets
    for (const p of snapshot.pets) {
      if (p.x < bounds.minWx - 2 || p.x > bounds.maxWx + 2 || p.y < bounds.minWy - 2 || p.y > bounds.maxWy + 2) continue;
      const px = p.x * TILE_W;
      const py = p.y * TILE_H;
      const bob = Math.abs(Math.sin(p.animPhase)) * 2.4;
      this.shadowBatch.pushSprite(shadowReg, px, py + 2, 0.32, 0.26, 1, 1, 1, 0.8);
      if (selection?.kind === 'pet' && selection.id === p.id) {
        this.shadowBatch.pushSprite(regs.fx_select_ring, px, py + 2, 0.45, 0.45, 1, 1, 1, 0.95);
      }
      this.pushSortItem(py, p.species === PetSpecies.Dog ? 'pet_dog' : 'pet_cat', px, py - bob, p.facing >= 0 ? 1 : -1, 1);
      if (p.alertTicks > 0) {
        this.glowBatch.pushSprite(regs.fx_alert, px, py - 24, 0.85, 0.85, 1, 1, 1, 0.95);
      }
    }

    // 4g. Wildlife (with grazing/drinking head-dip tilt!)
    for (const w of snapshot.wildlife) {
      if (w.x < bounds.minWx - 2 || w.x > bounds.maxWx + 2 || w.y < bounds.minWy - 2 || w.y > bounds.maxWy + 2) continue;
      const px = w.x * TILE_W;
      const py = w.y * TILE_H;
      const bob = Math.abs(Math.sin(w.animPhase)) * 2.6;
      const facing = w.facing >= 0 ? 1 : -1;
      const drinkTilt = w.drinking ? 0.22 * facing : 0;
      const key: SpriteKey =
        w.species === WildlifeSpecies.Deer
          ? 'wild_deer'
          : w.species === WildlifeSpecies.Boar
            ? 'wild_boar'
            : 'wild_wolf';
      this.shadowBatch.pushSprite(shadowReg, px, py + 2, 0.44, 0.34, 1, 1, 1, 0.8);
      if (selection?.kind === 'wildlife' && selection.id === w.id) {
        this.shadowBatch.pushSprite(regs.fx_select_ring, px, py + 2, 0.56, 0.52, 1, 1, 1, 0.95);
      }
      this.pushSortItem(py, key, px, py - bob, facing, 1, 1, 1, 1, 1, drinkTilt);
    }

    // 4h. Rival Tribe Members
    for (const m of snapshot.tribeMembers) {
      if (m.x < bounds.minWx - 2 || m.x > bounds.maxWx + 2 || m.y < bounds.minWy - 2 || m.y > bounds.maxWy + 2) continue;
      const px = m.x * TILE_W;
      const py = m.y * TILE_H;
      const bob = Math.abs(Math.sin(m.animPhase)) * 3.0;
      const facing = m.facing >= 0 ? 1 : -1;
      this.shadowBatch.pushSprite(shadowReg, px, py + 2, 0.42, 0.36, 1, 1, 1, 0.85);
      if (selection?.kind === 'tribeMember' && selection.id === m.id) {
        this.shadowBatch.pushSprite(regs.fx_select_ring, px, py + 2, 0.56, 0.54, 1, 1, 1, 0.95);
      }
      this.pushSortItem(py, 'unit_tribe', px, py - bob, facing, 1);
      this.pushSortItem(py + 0.1, 'item_spear', px + facing * 10, py - bob - 14, facing, 1);
    }

    // 4i. Physical Projectiles (Arrows & Sacred Firebolts)
    for (const pr of snapshot.projectiles) {
      const px = pr.x * TILE_W;
      const py = pr.y * TILE_H - 18;
      const ang = Math.atan2(pr.vy * TILE_H, pr.vx * TILE_W);
      if (pr.kind === 1) {
        this.glowBatch.pushSprite(regs.fx_ember, px, py, 1.4, 1.4, 1, 0.8, 0.35, 0.95);
      } else {
        this.pushSortItem(py + 25, 'fx_arrow', px, py, 1, 1, 1, 1, 1, 1, ang);
      }
    }

    // 4j. Chosen One Power Shockwaves & Combat FX Bursts
    for (const fx of snapshot.fxBursts) {
      const px = fx.x * TILE_W;
      const py = fx.y * TILE_H;
      const t = Math.max(0, Math.min(1, (snapshot.tick - fx.startTick) / Math.max(1, fx.endTick - fx.startTick)));
      if (fx.kind === FxBurstKind.Clash) {
        this.glowBatch.pushSprite(regs.fx_clash, px, py - 18, 0.8 + t * 0.5, 0.8 + t * 0.5, 1, 0.95, 0.7, 1 - t);
      } else {
        const sc = 0.6 + t * 3.8;
        const col: [number, number, number] =
          fx.kind === FxBurstKind.SacredFire
            ? [1.0, 0.52, 0.22]
            : fx.kind === FxBurstKind.DawnHeal
              ? [1.0, 0.92, 0.58]
              : fx.kind === FxBurstKind.WarRally
                ? [0.68, 0.84, 1.0]
                : [0.62, 0.94, 0.72];
        this.glowBatch.pushSprite(regs.fx_ring_wave, px, py, sc, sc, col[0], col[1], col[2], (1 - t) * 0.9);
        if (fx.kind === FxBurstKind.SacredFire && t < 0.7) {
          for (let k = 0; k < 4; k++) {
            const a = (k / 4) * Math.PI * 2 + t * 2;
            this.pushVolumetricFire(px + Math.cos(a) * t * 140, py + Math.sin(a) * t * 105, 0.85 * (1 - t), k * 13, elapsedSec);
          }
        }
      }
    }

    // 4k. Village Theater Effects
    for (const th of snapshot.theaters) {
      const px = th.x * TILE_W;
      const py = th.y * TILE_H;
      const progress = Math.max(0, Math.min(1, (snapshot.tick - th.startTick) / Math.max(1, th.endTick - th.startTick)));

      if (th.kind === TheaterKind.Wedding) {
        for (let k = 0; k < 3; k++) {
          const hp = (progress * 2.5 + k * 0.33) % 1;
          this.glowBatch.pushSprite(regs.fx_heart, px + Math.sin(hp * 6 + k) * 14, py - 32 - hp * 32, 0.8, 0.8, 1, 1, 1, 1 - hp);
        }
      } else if (th.kind === TheaterKind.Crafting) {
        const dp = (elapsedSec * 1.4 + th.id * 0.3) % 1;
        this.pushSortItem(py + 3, 'fx_dust', px + Math.cos(dp * 6) * 10, py - 10 - dp * 14, 0.6 + dp * 0.5, 0.6 + dp * 0.5, 1, 1, 1, 1 - dp);
      } else if (th.kind === TheaterKind.Sparring) {
        const pulse = 0.7 + Math.abs(Math.sin(elapsedSec * 12)) * 0.4;
        this.glowBatch.pushSprite(regs.fx_clash, px, py - 24, pulse, pulse, 1, 1, 1, 0.9);
      } else if (th.kind === TheaterKind.Prayer || th.kind === TheaterKind.Miracle) {
        const gp = (elapsedSec * 0.8 + th.id * 0.2) % 1;
        this.glowBatch.pushSprite(regs.fx_firefly, px + Math.sin(gp * 6) * 18, py - 22 - gp * 38, 1.3, 1.3, 1, 0.92, 0.65, 1 - gp);
      } else if (th.kind === TheaterKind.Helping || th.kind === TheaterKind.Feast) {
        const hp = (elapsedSec * 0.9 + th.id) % 1;
        this.glowBatch.pushSprite(regs.fx_heart, px, py - 34 - hp * 18, 0.65, 0.65, 0.85, 0.95, 0.85, 1 - hp);
      }
    }

    // 4l. Ambient Living World Motes (Dusk/Night Fireflies & Daytime Golden Pollen!)
    const moteCount = lighting.nightFactor > 0.25 ? 14 : 8;
    for (let m = 0; m < moteCount; m++) {
      const mx = (bounds.minWx + ((m * 7.31 + elapsedSec * 0.22) % Math.max(8, bounds.maxWx - bounds.minWx))) * TILE_W;
      const my = (bounds.minWy + ((m * 5.17 + Math.sin(elapsedSec * 0.7 + m) * 1.5) % Math.max(8, bounds.maxWy - bounds.minWy))) * TILE_H;
      const blink = 0.35 + 0.65 * Math.abs(Math.sin(elapsedSec * 2.2 + m * 1.9));
      if (lighting.nightFactor > 0.25) {
        this.glowBatch.pushSprite(regs.fx_firefly, mx, my, 0.85, 0.85, 0.95, 1.0, 0.62, blink * lighting.nightFactor * 0.85);
      } else {
        this.glowBatch.pushSprite(regs.fx_firefly, mx, my, 0.45, 0.45, 1.0, 0.96, 0.82, blink * 0.28);
      }
    }

    // Zero-allocation in-place insertion sort on Y
    for (let i = 1; i < this.sortCount; i++) {
      const keyItem = this.sortPool[i]!;
      const keyY = keyItem.sortY;
      let j = i - 1;
      while (j >= 0 && (this.sortPool[j]?.sortY ?? 0) > keyY) {
        this.sortPool[j + 1] = this.sortPool[j]!;
        j--;
      }
      this.sortPool[j + 1] = keyItem;
    }

    this.dioramaBatch.begin();
    for (let i = 0; i < this.sortCount; i++) {
      const it = this.sortPool[i];
      if (!it) continue;
      this.dioramaBatch.pushSprite(it.region, it.x, it.y, it.scaleX, it.scaleY, it.r, it.g, it.b, it.a, it.rot);
    }
    this.dioramaBatch.end();
    this.shadowBatch.end();
    this.glowBatch.end();

    this.updateWorldBalloon(snapshot, camera, viewW, viewH);
  }

  private rebuildTerrainAndWater(
    minWx: number,
    maxWx: number,
    minWy: number,
    maxWy: number,
    snapshot: WorldSnapshot,
    minCx: number,
    maxCx: number,
    minCy: number,
    maxCy: number,
  ): void {
    if (!this.visualChunks) return;
    this.terrainBatch.begin();
    this.waterBatch.begin();

    const regs = this.atlas.regions;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.visualChunks.getChunk(cx, cy, snapshot.tick);
        const baseX = cx * CHUNK_SIZE;
        const baseY = cy * CHUNK_SIZE;

        for (let ly = 0; ly < CHUNK_SIZE; ly++) {
          const wy = baseY + ly;
          if (wy < minWy || wy > maxWy) continue;
          for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const wx = baseX + lx;
            if (wx < minWx || wx > maxWx) continue;
            const idx = ly * CHUNK_SIZE + lx;
            const tile = (chunk.tiles[idx] ?? TileKind.Grass) as TileKind;
            const elev = chunk.elevation[idx] ?? 1;
            const variant = chunk.propVariant[idx] ?? 0;

            const x0 = wx * TILE_W;
            const y0 = wy * TILE_H - (elev - 1) * 10;
            const x1 = x0 + TILE_W + 0.6;
            const y1 = y0 + TILE_H + (elev > 1 ? 10.6 : 0.6);

            if (tile === TileKind.DeepWater || tile === TileKind.ShallowWater) {
              const sand = regs.tile_sand;
              this.terrainBatch.pushQuad(
                x0,
                wy * TILE_H,
                x1,
                wy * TILE_H + TILE_H + 0.6,
                sand.u0,
                sand.v0,
                sand.u1,
                sand.v1,
                0.55,
                0.62,
                0.62,
                1,
              );
              if (chunk.hasWater) {
                const s00 = chunk.shoreDist[idx] ?? 0;
                const s10 = this.visualChunks.sampleTile(wx + 1, wy, snapshot.tick).shoreDist;
                const s11 = this.visualChunks.sampleTile(wx + 1, wy + 1, snapshot.tick).shoreDist;
                const s01 = this.visualChunks.sampleTile(wx, wy + 1, snapshot.tick).shoreDist;
                this.waterBatch.pushWaterTile(wx, wy, s00, s10, s11, s01, chunk.flowAngle[idx] ?? 0);
              }
              continue;
            }

            let reg = regs.tile_grass_0;
            if (tile === TileKind.Grass) reg = (variant & 1) === 0 ? regs.tile_grass_0 : regs.tile_grass_1;
            else if (tile === TileKind.Meadow) reg = (variant & 1) === 0 ? regs.tile_meadow_0 : regs.tile_meadow_1;
            else if (tile === TileKind.ForestFloor) reg = regs.tile_forest;
            else if (tile === TileKind.Sand) reg = regs.tile_sand;
            else if (tile === TileKind.Highland) reg = regs.tile_highland;
            else if (tile === TileKind.Cliff) reg = regs.tile_cliff;

            this.terrainBatch.pushQuad(x0, y0, x1, y1, reg.u0, reg.v0, reg.u1, reg.v1, 1, 1, 1, 1);
          }
        }
      }
    }

    this.terrainBatch.end();
    this.waterBatch.end();
  }

  private rebuildFootpaths(
    minWx: number,
    maxWx: number,
    minWy: number,
    maxWy: number,
    snapshot: WorldSnapshot,
  ): void {
    this.footpathBatch.begin();
    const fpReg = this.atlas.regions.tile_footpath;
    for (const fp of snapshot.footpaths) {
      if (fp.tx < minWx || fp.tx > maxWx || fp.ty < minWy || fp.ty > maxWy) continue;
      const x0 = fp.tx * TILE_W - 6;
      const y0 = fp.ty * TILE_H - 5;
      this.footpathBatch.pushQuad(
        x0,
        y0,
        x0 + TILE_W + 12,
        y0 + TILE_H + 10,
        fpReg.u0,
        fpReg.v0,
        fpReg.u1,
        fpReg.v1,
        1,
        1,
        1,
        Math.min(0.85, fp.wear),
      );
    }
    this.footpathBatch.end();
  }

  private updateWorldBalloon(snapshot: WorldSnapshot, camera: DioramaCamera, viewW: number, viewH: number): void {
    const sp = snapshot.activeSpeaker;
    if (!sp || !sp.text) {
      this.balloonContainer.visible = false;
      return;
    }

    const sx = (sp.x * TILE_W - camera.x) * camera.zoom + viewW * 0.5;
    const sy = (sp.y * TILE_H - camera.y - 56) * camera.zoom + viewH * 0.5;

    if (sx < 24 || sx > viewW - 24 || sy < 68 || sy > viewH - 64) {
      this.balloonContainer.visible = false;
      return;
    }

    if (sp.text !== this.lastBalloonText) {
      this.lastBalloonText = sp.text;
      this.balloonText.text = sp.text;
      const padX = 10;
      const padY = 6;
      const bw = Math.ceil(this.balloonText.width) + padX * 2;
      const bh = Math.ceil(this.balloonText.height) + padY * 2;

      this.balloonBg.clear();
      this.balloonBg.roundRect(-bw * 0.5, -bh - 6, bw, bh, 8);
      this.balloonBg.fill({ color: 0x0a0a0a, alpha: 0.90 });
      this.balloonBg.stroke({ color: 0xffffff, alpha: 0.14, width: 1 });
      this.balloonBg.moveTo(-5, -6);
      this.balloonBg.lineTo(0, 0);
      this.balloonBg.lineTo(5, -6);
      this.balloonBg.fill({ color: 0x0a0a0a, alpha: 0.90 });

      this.balloonText.position.set(-bw * 0.5 + padX, -bh - 6 + padY);
    }

    const clampedX = Math.max(96, Math.min(viewW - 96, sx));
    const clampedY = Math.max(88, Math.min(viewH - 72, sy));
    this.balloonContainer.position.set(Math.round(clampedX), Math.round(clampedY));
    this.balloonContainer.visible = true;
  }

  destroy(): void {
    this.app.destroy(true);
  }
}
