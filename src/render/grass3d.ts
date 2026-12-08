import * as THREE from 'three';
import { hashCoords } from '../core/rng.ts';
import type { WorldSnapshot } from '../core/types.ts';
import { riverSignedDistance } from '../world/noise.ts';
import {
  WATER_LEVEL,
  getTerrainEditsVersion,
  sampleTerrainHeight,
} from './geometryKit.ts';

const MAX_GRASS_TUFTS = 3400;
const DUMMY = new THREE.Object3D();
const COL = new THREE.Color();

function buildGrassTuftGeometry(): THREE.BufferGeometry {
  // 3 intersecting tapered 3D grass blades with explicit double-sided winding and upward normals
  // (avoids DoubleSide gl_FrontFacing normal inversion that turns back-facing blades black!)
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const rootCol = new THREE.Color(0x488235);
  const tipCol = new THREE.Color(0x9be05a);

  const angles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
  for (let i = 0; i < 3; i++) {
    const a = angles[i]!;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const w = 0.085;
    const h = 0.24 + (i % 2) * 0.08;
    const leanX = sa * 0.065;
    const leanZ = -ca * 0.065;

    const x0 = -ca * w;
    const z0 = -sa * w;
    const x1 = ca * w;
    const z1 = sa * w;

    // Front face (CCW) + Back face (reversed winding), BOTH with upward sunlit normal (0, 1, 0)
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
 * Real 3D Lush Green Grass Field & Wildflowers (ONLY 1 GPU DRAW CALL for 2,600 tufts!):
 * - GPU vertex-shader wind ripple responds live to windSpeed & windAngle (gentle breeze -> raging storm!)
 * - Automatically clears around buildings, footpaths, water, sandbanks & alpine rock peaks.
 */
export class GrassField3D {
  readonly mesh: THREE.InstancedMesh;
  private readonly windUniforms = {
    uTime: { value: 0 },
    uWindSpeed: { value: 0.6 },
    uWindDir: { value: new THREE.Vector2(0.8, 0.6) },
  };
  private lastKey = '';

  constructor() {
    const geo = buildGrassTuftGeometry();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.0,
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

    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_GRASS_TUFTS);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }

  update(focusX: number, focusZ: number, snapshot: WorldSnapshot, elapsedSec: number): void {
    this.windUniforms.uTime.value = elapsedSec;
    this.windUniforms.uWindSpeed.value = snapshot.windSpeed;
    this.windUniforms.uWindDir.value.set(Math.cos(snapshot.windAngle), Math.sin(snapshot.windAngle));

    const snapX = Math.round(focusX / 4) * 4;
    const snapZ = Math.round(focusZ / 4) * 4;
    const editVer = getTerrainEditsVersion();
    const key = `${snapshot.seed}:${snapshot.season}:${snapX},${snapZ}:${snapshot.buildings.length}:e${editVer}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const seed = snapshot.seed;
    const season = snapshot.season;

    // Fast path lookup so grass doesn't poke through heavily worn footpaths
    const fpSet = new Set<number>();
    for (const fp of snapshot.footpaths) {
      if (fp.wear >= 25) {
        fpSet.add(((fp.tx + 1024) << 12) | (fp.ty + 1024));
      }
    }

    let count = 0;
    const span = 22;

    for (let gz = snapZ - span; gz <= snapZ + span && count < MAX_GRASS_TUFTS; gz++) {
      for (let gx = snapX - span; gx <= snapX + span && count < MAX_GRASS_TUFTS; gx++) {
        if (fpSet.has(((gx + 1024) << 12) | (gz + 1024))) continue;

        // Place 3 deterministic lush tufts per grassy meadow tile
        for (let k = 0; k < 3 && count < MAX_GRASS_TUFTS; k++) {
          const h = hashCoords(seed ^ 0x62a9d9ed, gx * 3 + k, gz * 5 - k, 19);
          const ox = ((h & 0xff) / 255) - 0.5;
          const oz = (((h >>> 8) & 0xff) / 255) - 0.5;
          const wx = gx + 0.5 + ox * 0.88;
          const wz = gz + 0.5 + oz * 0.88;

          const distOrig = Math.hypot(wx, wz);
          const rDist = distOrig < 8.4 ? Math.max(riverSignedDistance(seed, wx, wz), 1.4) : riverSignedDistance(seed, wx, wz);
          if (rDist < 0.95) continue; // Keep sandy beaches & riverbeds clean

          const y = sampleTerrainHeight(seed, wx, wz);
          if (y < WATER_LEVEL + 0.04 || y > 1.42) continue;

          // Skip building footprints cleanly
          let insideBld = false;
          for (const b of snapshot.buildings) {
            const dx = wx - b.x;
            const dz = wz - b.y;
            if (dx * dx + dz * dz < 1.35) {
              insideBld = true;
              break;
            }
          }
          if (insideBld) continue;

          const scale = 0.78 + (((h >>> 16) & 0xff) / 255) * 0.55;
          const rotY = (((h >>> 24) & 0xff) / 255) * Math.PI * 2;

          DUMMY.position.set(wx, y - 0.02, wz);
          DUMMY.rotation.set(0, rotY, 0);
          DUMMY.scale.set(scale, scale * (season === 3 ? 0.6 : 1.0), scale);
          DUMMY.updateMatrix();
          this.mesh.setMatrixAt(count, DUMMY.matrix);

          // Rich meadow green tint variation + occasional golden/crimson meadow wildflower tips
          const flowerRoll = (h >>> 4) & 0x1f;
          if (season === 3) {
            COL.setHex(0xb6c6bd);
          } else if (season === 2) {
            COL.setHex(flowerRoll < 4 ? 0xd9a84e : 0xa59a4a);
          } else if (flowerRoll === 0) {
            COL.setHex(0xe8d05a); // Sunlit dandelion
          } else if (flowerRoll === 1) {
            COL.setHex(0xd96868); // Wild poppy
          } else {
            const shade = 0.86 + (((h >>> 12) & 0x3f) / 63) * 0.28;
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
