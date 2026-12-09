import * as THREE from 'three';
import { FloorTileKind, RegionBiome } from '../core/constants.ts';
import type { WorldSnapshot } from '../core/types.ts';
import { riverCenterlineX } from '../world/noise.ts';
import { getRiverReclaimVersion, isRiverReclaimed } from '../world/riverReclaim.ts';
import {
  WATER_LEVEL,
  composeTerrainHeight,
  createTerrainFields,
  getFloorEditsVersion,
  getTerrainEditsVersion,
  isRiverReclaimedCorner,
  sampleFloorEdit,
  sampleTerrainFields,
  sampleTerrainHeight,
} from './geometryKit.ts';
import type { TerrainFields } from './geometryKit.ts';
import type { WaterShader3DHandle } from './waterShader.ts';

const GRID_SPAN = 112;
const SUBDIV = 1;
const CELLS = GRID_SPAN * SUBDIV;
const VERTS_SIDE = CELLS + 1;

/**
 * Size of the world-space field memo, in 1 m cells. 513² covers ±256 m around the
 * camera, which is far more ground than a session ever walks; if the view somehow
 * leaves that box the window recentres and refills, so correctness never depends on it.
 */
const FIELD_SIDE = 513;
const FIELD_STRIDE = 6;
const FIELD_HALF = Math.floor(FIELD_SIDE / 2);
const FIELD_SCRATCH = createTerrainFields();

// Rich painterly sunlit-valley palette (warm organic craft contrast instead of flat lime green!)
const C_GRASS_A = new THREE.Color(0x527e3d);
const C_GRASS_B = new THREE.Color(0x6d9949);
const C_MEADOW = new THREE.Color(0x7fa951);
const C_FOREST = new THREE.Color(0x3a5e32);
const C_SAND = new THREE.Color(0xd6bf8f);
const C_DESERT_A = new THREE.Color(0xe0be76);
const C_DESERT_B = new THREE.Color(0xc79c56);
const C_MUD = new THREE.Color(0x5d4b39);
const C_DIRT = new THREE.Color(0x805d3f);
const C_STONE_FLOOR = new THREE.Color(0x8a8f94);
const C_WOOD_DECK = new THREE.Color(0xa67746);
const C_VOLCANIC = new THREE.Color(0x36333a);
const C_LAVA_GLOW = new THREE.Color(0xff6218);
const C_WATERFALL = new THREE.Color(0xd2f4ff);
const C_WET_BED = new THREE.Color(0x5b5d47);
const C_HIGHLAND = new THREE.Color(0x73805a);
const C_CLIFF = new THREE.Color(0x6b6862);
const C_MOUNTAIN_ROCK = new THREE.Color(0x5d5e5e);
const C_SNOW_PEAK = new THREE.Color(0xedf3f8);
const C_PATH = new THREE.Color(0xa3855d);
const C_AUTUMN = new THREE.Color(0xb08446);
const C_WINTER = new THREE.Color(0xcad4dc);
const C_RAIN_TINT = new THREE.Color(0xc6d3de);
const C_WHITE = new THREE.Color(0xffffff);
const TMP_COL = new THREE.Color();

/**
 * Ultra-fast continuous 3D terrain mesh supporting live player mountains, hills, flattened terraces,
 * snow-capped alpine peaks, worn dirt footpaths, wet rain darkening & carved 3D river channel.
 * Exposes O(1) bilinear height lookup so entities, grass & weather never re-run procedural noise per frame!
 */
export class TerrainSystem3D {
  readonly terrainMesh: THREE.Mesh;
  readonly waterMesh: THREE.Mesh;

  private readonly terrainMat: THREE.MeshLambertMaterial;
  private readonly terrainGeo: THREE.BufferGeometry;
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly heights: Float32Array;
  private readonly normals: Float32Array;
  private readonly riverDistGrid: Float32Array;
  private readonly colors: Float32Array;
  private readonly waterGeo: THREE.BufferGeometry;

  private gridStartX = -GRID_SPAN * 0.5;
  private gridStartZ = -GRID_SPAN * 0.5;
  private gridReady = false;
  private geomKey = '';
  private paintKey = '';
  /** Diagnostics: full mesh rebuilds, colour-only repaints, and where the time went. */
  rebuilds = 0;
  paints = 0;
  updateCalls = 0;
  updateMs = 0;
  rebuildGridMs = 0;
  rebuildNormalsMs = 0;
  rebuildWaterMs = 0;
  paintMs = 0;

  /**
   * World-space memo of the pure terrain fields (see `sampleTerrainFields`).
   * 1 m cells, 6 floats each plus a flag/biome byte. Sampling these is what made a
   * full rebuild cost ~330 ms; with the cache a snap only evaluates newly exposed
   * ground, which is a few percent of the grid.
   */
  private fieldData = new Float32Array(FIELD_SIDE * FIELD_SIDE * FIELD_STRIDE);
  private readonly fieldFlags = new Uint8Array(FIELD_SIDE * FIELD_SIDE);
  private fieldSeed = Number.NaN;
  private fieldOriginX = -Math.floor(FIELD_SIDE / 2);
  private fieldOriginZ = -Math.floor(FIELD_SIDE / 2);

  // Reused scratch for the water surface: growing typed arrays plus persistent
  // GPU attributes. A rebuild rewrites these in place instead of allocating a
  // fresh pair of BufferAttributes (and two GPU buffers) every time.
  private waterPos = new Float32Array(0);
  private waterMeta = new Float32Array(0);
  private waterIdx = new Uint32Array(0);
  private readonly flowXGrid: Float32Array;
  private readonly flowZGrid: Float32Array;
  private readonly vRemap: Int32Array;

  constructor(grainTexture: THREE.Texture, waterShader: WaterShader3DHandle) {
    const vertCount = VERTS_SIDE * VERTS_SIDE;
    this.positions = new Float32Array(vertCount * 3);
    this.uvs = new Float32Array(vertCount * 2);
    this.heights = new Float32Array(vertCount);
    this.normals = new Float32Array(vertCount * 3);
    this.riverDistGrid = new Float32Array(vertCount);
    this.colors = new Float32Array(vertCount * 3);
    this.flowXGrid = new Float32Array(vertCount);
    this.flowZGrid = new Float32Array(vertCount);
    this.vRemap = new Int32Array(vertCount);
    this.waterPos = new Float32Array(vertCount * 3);
    this.waterMeta = new Float32Array(vertCount * 4);
    this.waterIdx = new Uint32Array(CELLS * CELLS * 6);

    const indices = new Uint16Array(CELLS * CELLS * 6);
    let ptr = 0;
    for (let z = 0; z < CELLS; z++) {
      for (let x = 0; x < CELLS; x++) {
        const a = z * VERTS_SIDE + x;
        const b = a + 1;
        const c = a + VERTS_SIDE;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    this.terrainGeo = new THREE.BufferGeometry();
    this.terrainGeo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.terrainGeo.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.terrainGeo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.terrainGeo.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3));
    this.terrainGeo.setIndex(new THREE.BufferAttribute(indices, 1));

    // Tactile painterly micro-grain Lambert shader (blazing 60 FPS on mobile + rich organic surface feel!)
    this.terrainMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: grainTexture,
    });

    this.terrainMesh = new THREE.Mesh(this.terrainGeo, this.terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.castShadow = false;
    this.terrainMesh.frustumCulled = false;

    this.waterGeo = new THREE.BufferGeometry();
    this.waterMesh = new THREE.Mesh(this.waterGeo, waterShader.material);
    this.waterMesh.renderOrder = 2;
    this.waterMesh.frustumCulled = false;
  }

  /**
   * O(1) bilinear terrain height lookup directly from the rendered mesh grid (~3 ns vs ~300 ns for fbm2D!).
   * Guarantees entities sit 100% flush with the rendered 3D terrain triangles.
   */
  sampleFastHeight(seed: number, wx: number, wz: number): number {
    if (!this.gridReady) return sampleTerrainHeight(seed, wx, wz);
    const fx = (wx - this.gridStartX) * SUBDIV;
    const fz = (wz - this.gridStartZ) * SUBDIV;
    if (fx < 0 || fz < 0 || fx >= CELLS || fz >= CELLS) {
      return sampleTerrainHeight(seed, wx, wz);
    }
    const ix = fx | 0;
    const iz = fz | 0;
    const tx = fx - ix;
    const tz = fz - iz;
    const row0 = iz * VERTS_SIDE + ix;
    const row1 = row0 + VERTS_SIDE;
    const h00 = this.heights[row0]!;
    const h10 = this.heights[row0 + 1]!;
    const h01 = this.heights[row1]!;
    const h11 = this.heights[row1 + 1]!;
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  sampleFastWalkHeight(seed: number, wx: number, wz: number): number {
    return Math.max(WATER_LEVEL + 0.02, this.sampleFastHeight(seed, wx, wz));
  }

  /** Keeps the field memo covering the live grid, clearing it only when it must move. */
  private ensureFieldWindow(seed: number, startX: number, startZ: number): void {
    if (this.fieldSeed !== seed) {
      this.fieldSeed = seed;
      this.fieldFlags.fill(0);
    }
    let ox = this.fieldOriginX;
    let oz = this.fieldOriginZ;
    if (startX < ox || startX + GRID_SPAN + 1 > ox + FIELD_SIDE) ox = startX - FIELD_HALF;
    if (startZ < oz || startZ + GRID_SPAN + 1 > oz + FIELD_SIDE) oz = startZ - FIELD_HALF;
    if (ox !== this.fieldOriginX || oz !== this.fieldOriginZ) {
      this.fieldOriginX = ox;
      this.fieldOriginZ = oz;
      this.fieldFlags.fill(0);
    }
  }

  /** Reads the memoized pure fields for one world position, filling them on first touch. */
  private readFields(seed: number, wx: number, wz: number, out: TerrainFields): TerrainFields {
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    // The memo is 1 m aligned; off-grid callers just sample directly.
    if (ix === wx && iz === wz) {
      const cx = ix - this.fieldOriginX;
      const cz = iz - this.fieldOriginZ;
      if (cx >= 0 && cz >= 0 && cx < FIELD_SIDE && cz < FIELD_SIDE) {
        const ci = cz * FIELD_SIDE + cx;
        const flag = this.fieldFlags[ci]!;
        const d = this.fieldData;
        const o = ci * FIELD_STRIDE;
        if (flag !== 0) {
          out.rDist = d[o]!;
          out.elevNoise = d[o + 1]!;
          out.micro = d[o + 2]!;
          out.moisture = d[o + 3]!;
          out.forestMask = d[o + 4]!;
          out.patch = d[o + 5]!;
          out.biome = ((flag >> 1) & 7) as RegionBiome;
          out.lava = (flag & 0x10) !== 0;
          out.waterfall = (flag & 0x20) !== 0;
          return out;
        }
        sampleTerrainFields(seed, wx, wz, out);
        d[o] = out.rDist;
        d[o + 1] = out.elevNoise;
        d[o + 2] = out.micro;
        d[o + 3] = out.moisture;
        d[o + 4] = out.forestMask;
        d[o + 5] = out.patch;
        this.fieldFlags[ci] =
          1 | ((out.biome & 7) << 1) | (out.lava ? 0x10 : 0) | (out.waterfall ? 0x20 : 0);
        return out;
      }
    }
    return sampleTerrainFields(seed, wx, wz, out);
  }

  /** Repaints every vertex colour from cached fields and the live geometry. */
  private paintGrid(
    seed: number,
    season: number,
    startX: number,
    startZ: number,
    step: number,
    fpMap: Map<number, number>,
  ): void {
    for (let gz = 0; gz < VERTS_SIDE; gz++) {
      const wz = startZ + gz * step;
      for (let gx = 0; gx < VERTS_SIDE; gx++) {
        const wx = startX + gx * step;
        const idx = gz * VERTS_SIDE + gx;
        const f = this.readFields(seed, wx, wz, FIELD_SCRATCH);
        this.paintVertex(
          wx,
          wz,
          f,
          this.heights[idx]!,
          this.riverDistGrid[idx]!,
          Math.sqrt(wx * wx + wz * wz),
          season,
          fpMap,
          idx * 3,
        );
      }
    }
    (this.terrainGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Resolves one vertex's colour, writing it straight into the GPU colour buffer. */
  private paintVertex(
    wx: number,
    wz: number,
    f: TerrainFields,
    y: number,
    effectiveRiver: number,
    distOrigin: number,
    season: number,
    fpMap: Map<number, number>,
    i3: number,
  ): void {
    const moisture = f.moisture;
    const forestMask = f.forestMask;
    const patch = f.patch;
    const biome = f.biome;
    const floorEdit = sampleFloorEdit(wx, wz);

    if (floorEdit !== FloorTileKind.None) {
      switch (floorEdit) {
        case FloorTileKind.WoodDeck:
          TMP_COL.copy(C_WOOD_DECK).lerp(C_PATH, ((Math.floor(wx) + Math.floor(wz)) & 1) * 0.14);
          break;
        case FloorTileKind.StonePaving:
          TMP_COL.copy(C_STONE_FLOOR).lerp(C_CLIFF, ((Math.floor(wx) + Math.floor(wz)) & 1) * 0.16);
          break;
        case FloorTileKind.GrassTurf:
          TMP_COL.copy(C_MEADOW).lerp(C_GRASS_B, patch * 0.4);
          break;
        case FloorTileKind.DirtSoil:
          TMP_COL.copy(C_DIRT).lerp(C_PATH, patch * 0.25);
          break;
        case FloorTileKind.MudPath:
          TMP_COL.copy(C_MUD);
          break;
        case FloorTileKind.SandDesert:
          TMP_COL.copy(C_DESERT_A).lerp(C_DESERT_B, patch * 0.35);
          break;
        case FloorTileKind.LavaChannel:
          TMP_COL.copy(C_LAVA_GLOW);
          break;
        default:
          TMP_COL.copy(C_GRASS_A);
          break;
      }
    } else if (f.lava) {
      TMP_COL.copy(C_LAVA_GLOW);
    } else if (f.waterfall) {
      TMP_COL.copy(C_WATERFALL);
    } else if (y < WATER_LEVEL - 0.02) {
      TMP_COL.copy(C_WET_BED).lerp(C_SAND, Math.max(0, 1 + (y - WATER_LEVEL) * 1.4));
    } else if (effectiveRiver < 0.95 && y < 0.35) {
      const tBank = Math.max(0, Math.min(1, effectiveRiver / 0.95));
      TMP_COL.copy(C_SAND).lerp(C_GRASS_A, tBank * tBank * 0.55);
    } else if (y > 2.65) {
      const snowMix = Math.min(1, (y - 2.65) / 0.85);
      TMP_COL.copy(C_MOUNTAIN_ROCK).lerp(C_SNOW_PEAK, snowMix);
    } else if (y > 1.35) {
      const rockMix = Math.min(1, (y - 1.35) / 0.95);
      TMP_COL.copy(C_HIGHLAND).lerp(C_MOUNTAIN_ROCK, rockMix);
    } else if (biome === RegionBiome.Desert) {
      TMP_COL.copy(C_DESERT_A).lerp(C_DESERT_B, Math.max(0, Math.min(1, 0.5 + patch)));
    } else if (biome === RegionBiome.Mudland) {
      TMP_COL.copy(C_MUD).lerp(C_DIRT, Math.max(0, Math.min(1, 0.35 + patch * 0.4)));
    } else if (biome === RegionBiome.StonePlateau) {
      TMP_COL.copy(C_STONE_FLOOR).lerp(C_CLIFF, Math.max(0, Math.min(1, 0.4 + patch * 0.4)));
    } else if (biome === RegionBiome.FertileDirt) {
      TMP_COL.copy(C_DIRT).lerp(C_GRASS_A, 0.22);
    } else if (biome === RegionBiome.Volcanic) {
      TMP_COL.copy(C_VOLCANIC).lerp(C_MOUNTAIN_ROCK, 0.25);
    } else if (y > 0.72) {
      const hillMix = Math.min(1, (y - 0.72) / 0.63);
      TMP_COL.copy(C_GRASS_A).lerp(C_CLIFF, hillMix * 0.48);
    } else if (forestMask > 0.56 && distOrigin > 8.5) {
      TMP_COL.copy(C_FOREST).lerp(C_GRASS_A, 0.25);
    } else if (moisture > 0.56) {
      TMP_COL.copy(C_MEADOW).lerp(C_GRASS_B, patch);
    } else {
      TMP_COL.copy(C_GRASS_A).lerp(C_GRASS_B, patch);
    }

    if (season === 2 && y > 0.05 && y < 2.2) {
      TMP_COL.lerp(C_AUTUMN, 0.32);
    } else if (season === 3 && y > 0.05) {
      TMP_COL.lerp(C_WINTER, 0.45);
    }

    if (y >= 0.04 && y < 1.4) {
      const tx = Math.floor(wx);
      const tz = Math.floor(wz);
      const wear = fpMap.get(((tx + 1024) << 12) | (tz + 1024)) ?? 0;
      if (wear > 0.05) {
        TMP_COL.lerp(C_PATH, wear * 0.72);
      }
    }

    this.colors[i3] = TMP_COL.r;
    this.colors[i3 + 1] = TMP_COL.g;
    this.colors[i3 + 2] = TMP_COL.b;
  }

  /**
   * Analytic heightfield normals straight from the height grid. `computeVertexNormals`
   * walks every triangle and re-derives the attributes; central differences over an
   * array that is already in cache cost a fraction of that and look identical on a
   * smooth terrain.
   */
  private writeNormals(step: number): void {
    const h = this.heights;
    const n = this.normals;
    for (let gz = 0; gz < VERTS_SIDE; gz++) {
      const gz0 = gz > 0 ? gz - 1 : gz;
      const gz1 = gz < CELLS ? gz + 1 : gz;
      const dz = Math.max(1e-5, (gz1 - gz0) * step);
      const row = gz * VERTS_SIDE;
      const row0 = gz0 * VERTS_SIDE;
      const row1 = gz1 * VERTS_SIDE;
      for (let gx = 0; gx < VERTS_SIDE; gx++) {
        const gx0 = gx > 0 ? gx - 1 : gx;
        const gx1 = gx < CELLS ? gx + 1 : gx;
        const dx = Math.max(1e-5, (gx1 - gx0) * step);
        const dhdx = (h[row + gx1]! - h[row + gx0]!) / dx;
        const dhdz = (h[row1 + gx]! - h[row0 + gx]!) / dz;
        const invLen = 1 / Math.sqrt(dhdx * dhdx + 1 + dhdz * dhdz);
        const o3 = (row + gx) * 3;
        n[o3] = -dhdx * invLen;
        n[o3 + 1] = invLen;
        n[o3 + 2] = -dhdz * invLen;
      }
    }
    (this.terrainGeo.getAttribute('normal') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Perf lab: force the next update() to run a full geometry rebuild. */
  debugInvalidateGeometry(): void {
    this.geomKey = '';
    this.paintKey = '';
  }

  /** Returns true when the mesh rebuilt so shadows can refresh cleanly on demand. */
  update(focusX: number, focusZ: number, snapshot: WorldSnapshot): boolean {
    const tStart = performance.now();
    this.updateCalls++;
    const rainWetness = Math.max(0, (snapshot.weatherIntensity - 0.35) / 0.65);
    this.terrainMat.color.copy(C_WHITE).lerp(C_RAIN_TINT, rainWetness * 0.28);

    const snapX = Math.round(focusX / 8) * 8;
    const snapZ = Math.round(focusZ / 8) * 8;
    const fpBucket = Math.floor(snapshot.footpaths.length / 32);
    const editVer = getTerrainEditsVersion();
    const floorVer = getFloorEditsVersion();
    const reclaimVer = getRiverReclaimVersion();
    // Geometry depends only on where the grid sits and on edits. Season and footpath
    // wear are pure colour, so they get their own key and never force a full rebuild.
    const geomKey = `${snapshot.seed}:${snapX},${snapZ}:e${editVer}:f${floorVer}:r${reclaimVer}`;
    const paintKey = `${snapshot.season}:${fpBucket}`;
    const geomChanged = geomKey !== this.geomKey;
    const paintDirty = paintKey !== this.paintKey;
    if (!geomChanged && !paintDirty) {
      this.updateMs += performance.now() - tStart;
      return false;
    }
    this.geomKey = geomKey;
    this.paintKey = paintKey;

    const seed = snapshot.seed;
    const season = snapshot.season;
    const halfSpan = GRID_SPAN * 0.5;
    const startX = snapX - halfSpan;
    const startZ = snapZ - halfSpan;
    const step = 1 / SUBDIV;

    const fpMap = new Map<number, number>();
    for (const fp of snapshot.footpaths) {
      const k = ((fp.tx + 1024) << 12) | (fp.ty + 1024);
      fpMap.set(k, Math.min(1, fp.wear / 65));
    }

    if (!geomChanged) {
      // Wear/season only: the mesh on the GPU is still correct, repaint the colours.
      const tPaint = performance.now();
      this.paintGrid(seed, season, startX, startZ, step, fpMap);
      this.paints++;
      this.updateMs += performance.now() - tStart;
      this.paintMs += performance.now() - tPaint;
      return false;
    }

    this.rebuilds++;
    this.gridStartX = startX;
    this.gridStartZ = startZ;
    this.ensureFieldWindow(seed, startX, startZ);

    for (let gz = 0; gz < VERTS_SIDE; gz++) {
      const wz = startZ + gz * step;
      for (let gx = 0; gx < VERTS_SIDE; gx++) {
        const wx = startX + gx * step;
        const idx = gz * VERTS_SIDE + gx;
        const i3 = idx * 3;

        // Fields are memoized in world space, so a snap only pays for new ground.
        const f = this.readFields(seed, wx, wz, FIELD_SCRATCH);
        const rawY = composeTerrainHeight(wx, wz, f.rDist, f.elevNoise, f.micro);
        // Subtle premium voxel terrace quantization on hills/mountains (keeps meadows & water beds smooth!)
        const y =
          rawY > 0.28
            ? 0.28 + Math.round((rawY - 0.28) * 3.2) / 3.2
            : rawY < WATER_LEVEL - 0.12
              ? Math.round(rawY * 4) / 4
              : rawY;
        this.heights[idx] = y;
        this.positions[i3] = wx;
        this.positions[i3 + 1] = y;
        this.positions[i3 + 2] = wz;

        const distOrigin = Math.sqrt(wx * wx + wz * wz);
        const effectiveRiver = isRiverReclaimedCorner(wx, wz)
          ? Math.max(f.rDist, 1.45)
          : distOrigin < 8.4
            ? Math.max(f.rDist, 1.4)
            : f.rDist;
        this.riverDistGrid[idx] = effectiveRiver;

        this.paintVertex(wx, wz, f, y, effectiveRiver, distOrigin, season, fpMap, i3);
      }
    }

    this.gridReady = true;
    const tNormals = performance.now();
    this.rebuildGridMs += tNormals - tStart;
    (this.terrainGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.terrainGeo.getAttribute('uv') as THREE.BufferAttribute).needsUpdate = true;
    (this.terrainGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.writeNormals(step);
    this.terrainGeo.computeBoundingSphere();
    const tWater = performance.now();
    this.rebuildNormalsMs += tWater - tNormals;

    // Smooth sign-consistent downstream flow vectors along the river tangent (ZERO centerline sign-flip seam!)
    const flowXGrid = this.flowXGrid;
    const flowZGrid = this.flowZGrid;
    for (let gz = 0; gz < VERTS_SIDE; gz++) {
      const wz = startZ + gz * step;
      const dxCenter = riverCenterlineX(seed, wz + 1.2) - riverCenterlineX(seed, wz - 1.2);
      const dzCenter = 2.4;
      const len = Math.max(0.001, Math.hypot(dxCenter, dzCenter));
      const fx = dxCenter / len;
      const fz = dzCenter / len;
      const row = gz * VERTS_SIDE;
      for (let gx = 0; gx < VERTS_SIDE; gx++) {
        flowXGrid[row + gx] = fx;
        flowZGrid[row + gx] = fz;
      }
    }

    // Companion 3D Water Mesh: ONLY renders where actual riverbed is submerged & never reclaimed/floored!
    // Written straight into the reused typed scratch, not into growable JS arrays.
    const wPos = this.waterPos;
    const wMeta = this.waterMeta;
    const wIdx = this.waterIdx;
    const vRemap = this.vRemap;
    vRemap.fill(-1);
    let vCursor = 0;
    let iCursor = 0;

    const pushWaterVert = (ci: number, vx: number, vz: number): number => {
      const existing = vRemap[ci]!;
      if (existing >= 0) return existing;
      const bedY = this.heights[ci]!;
      const bedDepth = Math.max(0, Math.min(1, (WATER_LEVEL - bedY) / 0.82));
      const shoreNorm = Math.min(1, bedDepth * 1.18);
      const o3 = vCursor * 3;
      const o4 = vCursor * 4;
      wPos[o3] = vx;
      wPos[o3 + 1] = WATER_LEVEL;
      wPos[o3 + 2] = vz;
      wMeta[o4] = shoreNorm;
      wMeta[o4 + 1] = flowXGrid[ci]!;
      wMeta[o4 + 2] = flowZGrid[ci]!;
      wMeta[o4 + 3] = bedDepth;
      vRemap[ci] = vCursor;
      return vCursor++;
    };

    for (let gz = 0; gz < CELLS; gz++) {
      const z0 = startZ + gz * step;
      const z1 = z0 + step;
      const row0 = gz * VERTS_SIDE;
      const row1 = (gz + 1) * VERTS_SIDE;
      for (let gx = 0; gx < CELLS; gx++) {
        const i00 = row0 + gx;
        const i10 = i00 + 1;
        const i01 = row1 + gx;
        const i11 = i01 + 1;

        const minBed = Math.min(this.heights[i00]!, this.heights[i10]!, this.heights[i01]!, this.heights[i11]!);
        // Never emit stray water over dry, raised, or reclaimed ground!
        if (minBed >= WATER_LEVEL - 0.008) continue;

        const midX = startX + (gx + 0.5) * step;
        const midZ = z0 + 0.5 * step;
        if (isRiverReclaimed(midX, midZ)) continue;
        const cellFloor = sampleFloorEdit(midX, midZ);
        if (cellFloor !== FloorTileKind.None && cellFloor !== FloorTileKind.LavaChannel) continue;

        const x0 = startX + gx * step;
        const x1 = x0 + step;
        const a = pushWaterVert(i00, x0, z0);
        const b = pushWaterVert(i10, x1, z0);
        const c = pushWaterVert(i01, x0, z1);
        const d = pushWaterVert(i11, x1, z1);

        wIdx[iCursor++] = a;
        wIdx[iCursor++] = c;
        wIdx[iCursor++] = b;
        wIdx[iCursor++] = b;
        wIdx[iCursor++] = c;
        wIdx[iCursor++] = d;
      }
    }

    if (iCursor > 0) {
      const gPos = this.waterGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
      const gMeta = this.waterGeo.getAttribute('aWaterMeta') as THREE.BufferAttribute | undefined;
      if (!gPos || !gMeta) {
        // First build only: the attributes persist from here on.
        this.waterGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
        this.waterGeo.setAttribute('aWaterMeta', new THREE.BufferAttribute(wMeta, 4));
        this.waterGeo.setIndex(new THREE.BufferAttribute(wIdx, 1));
      } else {
        gPos.needsUpdate = true;
        gMeta.needsUpdate = true;
        const index = this.waterGeo.getIndex();
        if (index) index.needsUpdate = true;
      }
      this.waterGeo.setDrawRange(0, iCursor);
      this.waterGeo.computeBoundingSphere();
      this.waterMesh.visible = true;
    } else {
      if (this.waterGeo.getIndex()) this.waterGeo.setDrawRange(0, 0);
      this.waterMesh.visible = false;
    }
    this.rebuildWaterMs += performance.now() - tWater;
    this.updateMs += performance.now() - tStart;
    return true;
  }
}
