import * as THREE from 'three';
import { hashCoords } from '../core/rng.ts';
import type { WorldSnapshot } from '../core/types.ts';
import { riverSignedDistance } from '../world/noise.ts';
import { WATER_LEVEL, getTerrainEditsVersion } from './geometryKit.ts';

const DUMMY = new THREE.Object3D();
const COL = new THREE.Color();

function buildGrassTuftGeometry(): THREE.BufferGeometry {
  // 3 intersecting tapered 3D grass blades with explicit double-sided winding and upward normals
  // (zero DoubleSide normal flip -> bright velvety green from every camera angle!)
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const rootCol = new THREE.Color(0x4b8736);
  const tipCol = new THREE.Color(0x9ee35d);

  const angles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
  for (let i = 0; i < 3; i++) {
    const a = angles[i]!;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const w = 0.088;
    const h = 0.25 + (i % 2) * 0.08;
    const leanX = sa * 0.065;
    const leanZ = -ca * 0.065;

    const x0 = -ca * w;
    const z0 = -sa * w;
    const x1 = ca * w;
    const z1 = sa * w;

    positions.push(
      x0, 0, z0,
      x1, 0, z1,
      leanX, h, leanZ,
      x1, 0, z1,
      x0, 0, z0,
      leanX, h, leanZ,
    );
    for (let v = 0; v < 6; v++) {
      normals.push(0, 1, 0);
    }
    colors.push(
      rootCol.r, rootCol.g, rootCol.b,
      rootCol.r, rootCol.g, rootCol.b,
      tipCol.r, tipCol.g, tipCol.b,
      rootCol.r, rootCol.g, rootCol.b,
      rootCol.r, rootCol.g, rootCol.b,
      tipCol.r, tipCol.g, tipCol.b,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Ultra-fast 1-draw-call 3D Lush Green Grass Field & Wildflowers:
 * - Fast MeshLambertMaterial (zero PBR / shadow-lookup overhead!)
 * - GPU vertex-shader wind ripples responding live to windSpeed & windAngle
 * - Adaptive density (1,150 tufts mobile / 1,850 desktop) using O(1) terrain height lookup.
 */
export class GrassField3D {
  readonly mesh: THREE.InstancedMesh;
  private readonly maxTufts: number;
  private readonly span: number;
  private readonly tuftsPerTile: number;
  private readonly windUniforms = {
    uTime: { value: 0 },
    uWindSpeed: { value: 0.6 },
    uWindDir: { value: new THREE.Vector2(0.8, 0.6) },
  };
  private lastKey = '';

  constructor(isMobile: boolean) {
    this.maxTufts = isMobile ? 1150 : 1850;
    this.span = isMobile ? 16 : 19;
    this.tuftsPerTile = isMobile ? 2 : 2;

    const geo = buildGrassTuftGeometry();
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.FrontSide,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.windUniforms.uTime;
      shader.uniforms.uWindSpeed = this.windUniforms.uWindSpeed;
      shader.uniforms.uWindDir = this.windUniforms.uWindDir;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uWindSpeed;
          uniform vec2 uWindDir;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
            float tipMask = clamp(position.y * 3.4, 0.0, 1.0);
            float gust = sin(uTime * (2.2 + uWindSpeed * 1.4) + instPos.x * 0.42 + instPos.z * 0.36);
            float micro = cos(uTime * 3.8 + instPos.x * 1.3 - instPos.z * 1.1) * 0.3;
            float bend = (gust + micro) * (0.06 + uWindSpeed * 0.08) * tipMask * tipMask;
            transformed.x += uWindDir.x * bend;
            transformed.z += uWindDir.y * bend;
          #endif`,
        );
    };

    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxTufts);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }

  update(
    focusX: number,
    focusZ: number,
    snapshot: WorldSnapshot,
    elapsedSec: number,
    heightSampler: (wx: number, wz: number) => number,
  ): void {
    this.windUniforms.uTime.value = elapsedSec;
    this.windUniforms.uWindSpeed.value = snapshot.windSpeed;
    this.windUniforms.uWindDir.value.set(Math.cos(snapshot.windAngle), Math.sin(snapshot.windAngle));

    const snapX = Math.round(focusX / 6) * 6;
    const snapZ = Math.round(focusZ / 6) * 6;
    const editVer = getTerrainEditsVersion();
    const key = `${snapshot.seed}:${snapshot.season}:${snapX},${snapZ}:${snapshot.buildings.length}:e${editVer}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const seed = snapshot.seed;
    const season = snapshot.season;

    const fpSet = new Set<number>();
    for (const fp of snapshot.footpaths) {
      if (fp.wear >= 25) {
        fpSet.add(((fp.tx + 1024) << 12) | (fp.ty + 1024));
      }
    }

    // Spatial cell hash of buildings for O(1) footprint skip instead of O(tufts * buildings)!
    const bldCells = new Set<number>();
    for (const b of snapshot.buildings) {
      const bx = Math.round(b.x);
      const bz = Math.round(b.y);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          bldCells.add(((bx + dx + 1024) << 12) | (bz + dz + 1024));
        }
      }
    }

    let count = 0;
    const span = this.span;

    for (let gz = snapZ - span; gz <= snapZ + span && count < this.maxTufts; gz++) {
      for (let gx = snapX - span; gx <= snapX + span && count < this.maxTufts; gx++) {
        const cellKey = ((gx + 1024) << 12) | (gz + 1024);
        if (fpSet.has(cellKey) || bldCells.has(cellKey)) continue;

        for (let k = 0; k < this.tuftsPerTile && count < this.maxTufts; k++) {
          const h = hashCoords(seed ^ 0x62a9d9ed, gx * 3 + k, gz * 5 - k, 19);
          const ox = ((h & 0xff) / 255) - 0.5;
          const oz = (((h >>> 8) & 0xff) / 255) - 0.5;
          const wx = gx + 0.5 + ox * 0.88;
          const wz = gz + 0.5 + oz * 0.88;

          const y = heightSampler(wx, wz);
          if (y < WATER_LEVEL + 0.05 || y > 1.42) continue;

          const distOrig = Math.hypot(wx, wz);
          const rDist = distOrig < 8.4 ? Math.max(riverSignedDistance(seed, wx, wz), 1.4) : riverSignedDistance(seed, wx, wz);
          if (rDist < 0.95) continue;

          const scale = 0.82 + (((h >>> 16) & 0xff) / 255) * 0.52;
          const rotY = (((h >>> 24) & 0xff) / 255) * Math.PI * 2;

          DUMMY.position.set(wx, y - 0.02, wz);
          DUMMY.rotation.set(0, rotY, 0);
          DUMMY.scale.set(scale, scale * (season === 3 ? 0.6 : 1.0), scale);
          DUMMY.updateMatrix();
          this.mesh.setMatrixAt(count, DUMMY.matrix);

          const flowerRoll = (h >>> 4) & 0x1f;
          if (season === 3) {
            COL.setHex(0xb6c6bd);
          } else if (season === 2) {
            COL.setHex(flowerRoll < 4 ? 0xd9a84e : 0xa59a4a);
          } else if (flowerRoll === 0) {
            COL.setHex(0xead25d);
          } else if (flowerRoll === 1) {
            COL.setHex(0xdc6b6b);
          } else {
            const shade = 0.88 + (((h >>> 12) & 0x3f) / 63) * 0.24;
            COL.setRGB(shade * 0.92, shade * 1.05, shade * 0.88);
          }
          this.mesh.setColorAt(count, COL);
          count++;
        }
      }
    }

    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
}
