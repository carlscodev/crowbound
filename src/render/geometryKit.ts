import * as THREE from 'three';
import { hashCoords } from '../core/rng.ts';
import { fbm2D, riverSignedDistance } from '../world/noise.ts';

export const WATER_LEVEL = -0.05;

export interface ColoredPart {
  geometry: THREE.BufferGeometry;
  color: number | string;
  position?: readonly [number, number, number];
  rotation?: readonly [number, number, number];
  scale?: readonly [number, number, number];
  flatNormals?: boolean;
}

const TMP_MAT = new THREE.Matrix4();
const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_EULER = new THREE.Euler();
const TMP_SCALE = new THREE.Vector3();
const TMP_COLOR = new THREE.Color();

/**
 * Merges multiple transformed procedural BufferGeometries into a single vertex-colored
 * BufferGeometry so complex handcrafted 3D models render in 1 InstancedMesh draw call.
 */
export function mergeColoredGeometries(parts: readonly ColoredPart[]): THREE.BufferGeometry {
  const prepared: Array<{ geom: THREE.BufferGeometry; color: THREE.Color }> = [];
  let totalVerts = 0;

  for (const part of parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    TMP_POS.set(part.position?.[0] ?? 0, part.position?.[1] ?? 0, part.position?.[2] ?? 0);
    TMP_EULER.set(part.rotation?.[0] ?? 0, part.rotation?.[1] ?? 0, part.rotation?.[2] ?? 0);
    TMP_QUAT.setFromEuler(TMP_EULER);
    TMP_SCALE.set(part.scale?.[0] ?? 1, part.scale?.[1] ?? 1, part.scale?.[2] ?? 1);
    TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
    g.applyMatrix4(TMP_MAT);

    if (part.flatNormals || !g.getAttribute('normal')) {
      g.computeVertexNormals();
    }

    const posAttr = g.getAttribute('position');
    totalVerts += posAttr.count;
    TMP_COLOR.set(part.color);
    prepared.push({ geom: g, color: TMP_COLOR.clone() });
    part.geometry.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const item of prepared) {
    const posAttr = item.geom.getAttribute('position');
    const normAttr = item.geom.getAttribute('normal');
    const uvAttr = item.geom.getAttribute('uv');
    const count = posAttr.count;

    for (let i = 0; i < count; i++) {
      const i3 = (offset + i) * 3;
      const i2 = (offset + i) * 2;
      positions[i3] = posAttr.getX(i);
      positions[i3 + 1] = posAttr.getY(i);
      positions[i3 + 2] = posAttr.getZ(i);

      normals[i3] = normAttr.getX(i);
      normals[i3 + 1] = normAttr.getY(i);
      normals[i3 + 2] = normAttr.getZ(i);

      // Subtle vertical ambient occlusion tint on lower vertices for rich diorama depth
      const yShade = 0.92 + Math.min(0.14, Math.max(-0.08, posAttr.getY(i) * 0.08));
      colors[i3] = Math.min(1, item.color.r * yShade);
      colors[i3 + 1] = Math.min(1, item.color.g * yShade);
      colors[i3 + 2] = Math.min(1, item.color.b * yShade);

      if (uvAttr) {
        uvs[i2] = uvAttr.getX(i);
        uvs[i2 + 1] = uvAttr.getY(i);
      }
    }

    offset += count;
    item.geom.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Deterministic continuous 3D ground height matching ChunkGenerator biomes & river SDF
 * so terrain, buildings, props, citizens, animals, carriages and water align seamlessly.
 */
export function sampleTerrainHeight(seed: number, wx: number, wz: number): number {
  const distOrigin = Math.hypot(wx, wz);
  const rDist = riverSignedDistance(seed, wx, wz);
  const effectiveRiver = distOrigin < 8.4 ? Math.max(rDist, 1.4) : rDist;

  // Riverbed carved smoothly below WATER_LEVEL (-0.05)
  if (effectiveRiver < 0) {
    const depthNorm = Math.min(1, -effectiveRiver / 2.25);
    return -0.08 - depthNorm * depthNorm * 0.82;
  }

  // Smooth bank rise immediately beside the river
  const bankBlend = Math.min(1, effectiveRiver / 1.35);
  const elevNoise = fbm2D(seed ^ 0x1b873593, wx * 0.042, wz * 0.042, 4);
  const micro = (fbm2D(seed ^ 0x517cc1b7, wx * 0.22, wz * 0.22, 2) - 0.5) * 0.09;

  // Keep central settlement plateau gently sculpted and playable
  const villageFlatten = Math.min(1, Math.max(0, (distOrigin - 7.5) / 6.0));

  let landY = 0.08 + micro * (0.4 + 0.6 * villageFlatten);
  if (elevNoise > 0.63) {
    const h = (elevNoise - 0.63) / 0.37;
    landY += h * 1.15 * villageFlatten;
  }
  if (elevNoise > 0.82) {
    const c = (elevNoise - 0.82) / 0.18;
    landY += c * 0.95 * villageFlatten;
  }

  return -0.06 + (landY + 0.06) * (0.25 + 0.75 * bankBlend);
}

/**
 * Ground height clamped safely above shallow water bed for walking citizens/animals/carts.
 */
export function sampleWalkHeight(seed: number, wx: number, wz: number): number {
  return Math.max(WATER_LEVEL - 0.16, sampleTerrainHeight(seed, wx, wz));
}

/**
 * Procedural deterministic micro-grain bump texture (zero external images, zero Math.random).
 */
export function createProceduralGrainTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const h1 = (hashCoords(9011, x, y, 1) & 0xff) / 255;
        const h2 = (hashCoords(4327, x >> 1, y >> 1, 2) & 0xff) / 255;
        const v = Math.round((0.55 + (h1 * 0.45 + h2 * 0.55 - 0.5) * 0.32) * 255);
        const i = (y * size + x) * 4;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.needsUpdate = true;
  return tex;
}
