import * as THREE from 'three';
import type { WorldSnapshot } from '../core/types.ts';
import { fbm2D, riverSignedDistance } from '../world/noise.ts';
import { WATER_LEVEL, sampleTerrainHeight } from './geometryKit.ts';
import type { WaterShader3DHandle } from './waterShader.ts';

const GRID_SPAN = 56; // World tiles covered around camera focus
const SUBDIV = 2; // 0.5-tile resolution for crisp banks & footpaths
const CELLS = GRID_SPAN * SUBDIV;
const VERTS_SIDE = CELLS + 1;

const C_GRASS_A = new THREE.Color(0x5c8047);
const C_GRASS_B = new THREE.Color(0x709454);
const C_MEADOW = new THREE.Color(0x7ca159);
const C_FOREST = new THREE.Color(0x415e38);
const C_SAND = new THREE.Color(0xcab68a);
const C_WET_BED = new THREE.Color(0x6e6c54);
const C_HIGHLAND = new THREE.Color(0x767f64);
const C_CLIFF = new THREE.Color(0x6c6860);
const C_PATH = new THREE.Color(0x9a805d);
const C_AUTUMN = new THREE.Color(0xa68046);
const C_WINTER = new THREE.Color(0xc8d2d8);
const TMP_COL = new THREE.Color();

/**
 * Continuous sculpted 3D terrain mesh + carved riverbed + worn dirt footpaths
 * + companion 3D physical river water mesh (only 2 GPU draw calls total!).
 */
export class TerrainSystem3D {
  readonly terrainMesh: THREE.Mesh;
  readonly waterMesh: THREE.Mesh;

  private readonly terrainGeo: THREE.BufferGeometry;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly uvs: Float32Array;

  private readonly waterGeo: THREE.BufferGeometry;

  private lastKey = '';

  constructor(grainTexture: THREE.Texture, waterShader: WaterShader3DHandle) {
    const vertCount = VERTS_SIDE * VERTS_SIDE;
    this.positions = new Float32Array(vertCount * 3);
    this.colors = new Float32Array(vertCount * 3);
    this.uvs = new Float32Array(vertCount * 2);

    const indices = new Uint32Array(CELLS * CELLS * 6);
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
    this.terrainGeo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.terrainGeo.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.terrainGeo.setIndex(new THREE.BufferAttribute(indices, 1));

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      bumpMap: grainTexture,
      bumpScale: 0.035,
    });

    this.terrainMesh = new THREE.Mesh(this.terrainGeo, terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.castShadow = false;
    this.terrainMesh.frustumCulled = false;

    this.waterGeo = new THREE.BufferGeometry();
    this.waterMesh = new THREE.Mesh(this.waterGeo, waterShader.material);
    this.waterMesh.renderOrder = 2;
    this.waterMesh.frustumCulled = false;
  }

  update(focusX: number, focusZ: number, snapshot: WorldSnapshot): void {
    const snapX = Math.round(focusX / 4) * 4;
    const snapZ = Math.round(focusZ / 4) * 4;
    const fpBucket = Math.floor(snapshot.footpaths.length / 8);
    const key = `${snapshot.seed}:${snapshot.season}:${snapX},${snapZ}:${fpBucket}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const seed = snapshot.seed;
    const season = snapshot.season;
    const halfSpan = GRID_SPAN * 0.5;
    const startX = snapX - halfSpan;
    const startZ = snapZ - halfSpan;
    const step = 1 / SUBDIV;

    // Fast lookup map for worn dirt footpaths
    const fpMap = new Map<number, number>();
    for (const fp of snapshot.footpaths) {
      const k = ((fp.tx + 1024) << 12) | (fp.ty + 1024);
      fpMap.set(k, Math.min(1, fp.wear / 65));
    }

    // Populate sculpted 3D terrain vertices & biome-blended colors
    for (let gz = 0; gz < VERTS_SIDE; gz++) {
      const wz = startZ + gz * step;
      for (let gx = 0; gx < VERTS_SIDE; gx++) {
        const wx = startX + gx * step;
        const idx = gz * VERTS_SIDE + gx;
        const i3 = idx * 3;
        const i2 = idx * 2;

        const y = sampleTerrainHeight(seed, wx, wz);
        this.positions[i3] = wx;
        this.positions[i3 + 1] = y;
        this.positions[i3 + 2] = wz;
        this.uvs[i2] = wx * 0.08;
        this.uvs[i2 + 1] = wz * 0.08;

        const distOrigin = Math.hypot(wx, wz);
        const rDist = riverSignedDistance(seed, wx, wz);
        const effectiveRiver = distOrigin < 8.4 ? Math.max(rDist, 1.4) : rDist;

        const elevNoise = fbm2D(seed ^ 0x1b873593, wx * 0.042, wz * 0.042, 3);
        const moisture = fbm2D(seed ^ 0x85ebca6b, wx * 0.055 + 17, wz * 0.055 - 11, 2);
        const forestMask = fbm2D(seed ^ 0xc2b2ae35, wx * 0.072 - 9, wz * 0.072 + 23, 2);
        const patch = fbm2D(seed ^ 0x9e3779b1, wx * 0.16, wz * 0.16, 2);

        if (effectiveRiver < -0.1) {
          TMP_COL.copy(C_WET_BED).lerp(C_SAND, Math.max(0, 1 + effectiveRiver * 0.8));
        } else if (effectiveRiver < 1.05) {
          const tBank = Math.max(0, Math.min(1, (effectiveRiver + 0.1) / 1.15));
          TMP_COL.copy(C_SAND).lerp(C_GRASS_A, tBank * tBank * 0.65);
        } else if (elevNoise > 0.80 && distOrigin > 9.5) {
          TMP_COL.copy(C_CLIFF);
        } else if (elevNoise > 0.64 && distOrigin > 9.0) {
          TMP_COL.copy(C_HIGHLAND);
        } else if (forestMask > 0.56 && distOrigin > 8.5) {
          TMP_COL.copy(C_FOREST).lerp(C_GRASS_A, 0.25);
        } else if (moisture > 0.58) {
          TMP_COL.copy(C_MEADOW).lerp(C_GRASS_B, patch);
        } else {
          TMP_COL.copy(C_GRASS_A).lerp(C_GRASS_B, patch);
        }

        // Seasonal warmth / autumn amber / winter frost
        if (season === 2 && effectiveRiver > 0.8) {
          TMP_COL.lerp(C_AUTUMN, 0.34);
        } else if (season === 3 && effectiveRiver > 0.6) {
          TMP_COL.lerp(C_WINTER, 0.46);
        }

        // Blend worn 3D dirt footpaths cleanly
        if (effectiveRiver > 0.5) {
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
    }

    (this.terrainGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.terrainGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    (this.terrainGeo.getAttribute('uv') as THREE.BufferAttribute).needsUpdate = true;
    this.terrainGeo.computeVertexNormals();
    this.terrainGeo.computeBoundingSphere();

    // Build compact companion 3D Water Mesh strictly on cells intersecting river channels
    const wPos: number[] = [];
    const wMeta: number[] = [];
    const wIdx: number[] = [];
    let vCursor = 0;

    for (let gz = 0; gz < CELLS; gz++) {
      const z0 = startZ + gz * step;
      const z1 = z0 + step;
      for (let gx = 0; gx < CELLS; gx++) {
        const x0 = startX + gx * step;
        const x1 = x0 + step;
        const cx = x0 + step * 0.5;
        const cz = z0 + step * 0.5;

        const distOrigin = Math.hypot(cx, cz);
        const rCenter = distOrigin < 8.4 ? Math.max(riverSignedDistance(seed, cx, cz), 1.4) : riverSignedDistance(seed, cx, cz);
        if (rCenter > 0.85) continue;

        const corners: readonly [number, number][] = [
          [x0, z0],
          [x1, z0],
          [x0, z1],
          [x1, z1],
        ];
        for (const [vx, vz] of corners) {
          const dOrig = Math.hypot(vx, vz);
          const rd = dOrig < 8.4 ? Math.max(riverSignedDistance(seed, vx, vz), 1.4) : riverSignedDistance(seed, vx, vz);
          const shoreNorm = Math.max(0, Math.min(1, -rd / 2.25));
          const bedY = sampleTerrainHeight(seed, vx, vz);
          const bedDepth = Math.max(0, Math.min(1, (WATER_LEVEL - bedY) / 0.82));
          const gxR = riverSignedDistance(seed, vx + 0.5, vz) - riverSignedDistance(seed, vx - 0.5, vz);
          const gzR = riverSignedDistance(seed, vx, vz + 0.5) - riverSignedDistance(seed, vx, vz - 0.5);
          const flowAngle = Math.atan2(gxR, -gzR);

          wPos.push(vx, WATER_LEVEL, vz);
          wMeta.push(shoreNorm, flowAngle, bedDepth);
        }

        wIdx.push(vCursor, vCursor + 2, vCursor + 1, vCursor + 1, vCursor + 2, vCursor + 3);
        vCursor += 4;
      }
    }

    if (wPos.length > 0) {
      this.waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
      this.waterGeo.setAttribute('aWaterMeta', new THREE.Float32BufferAttribute(wMeta, 3));
      this.waterGeo.setIndex(wIdx);
      this.waterGeo.computeBoundingSphere();
      this.waterMesh.visible = true;
    } else {
      this.waterMesh.visible = false;
    }
  }
}
