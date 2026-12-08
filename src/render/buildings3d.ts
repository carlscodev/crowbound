import * as THREE from 'three';
import { BuildingKind, PropKind } from '../core/constants.ts';
import type { WorldSnapshot } from '../core/types.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import { tileToChunk } from '../world/chunkGenerator.ts';
import {
  type ColoredPart,
  getTerrainEditsVersion,
  mergeColoredGeometries,
  sampleTerrainHeight,
} from './geometryKit.ts';

function createGableRoofParts(
  width: number,
  depth: number,
  baseY: number,
  ridgeHeight: number,
  roofColor: number,
  trimColor: number,
  gableWallColor: number,
): ColoredPart[] {
  const parts: ColoredPart[] = [];
  const halfW = width * 0.5;
  const overhang = 0.14;
  const slopeLen = Math.hypot(halfW + overhang, ridgeHeight);
  const slopeAngle = Math.atan2(ridgeHeight, halfW);
  const midY = baseY + ridgeHeight * 0.5;
  const midX = halfW * 0.5;

  parts.push({
    geometry: new THREE.BoxGeometry(slopeLen, 0.10, depth + 0.26),
    color: roofColor,
    position: [-midX, midY + 0.03, 0],
    rotation: [0, 0, slopeAngle],
  });
  parts.push({
    geometry: new THREE.BoxGeometry(slopeLen, 0.10, depth + 0.26),
    color: roofColor,
    position: [midX, midY + 0.03, 0],
    rotation: [0, 0, -slopeAngle],
  });
  parts.push({
    geometry: new THREE.BoxGeometry(0.12, 0.12, depth + 0.32),
    color: trimColor,
    position: [0, baseY + ridgeHeight + 0.05, 0],
  });

  // Exact precision 6-triangle gable prism (zero poke-through!)
  const hw = halfW - 0.10;
  const h = ridgeHeight - 0.04;
  const hd = Math.max(0.12, (depth - 0.18) * 0.5);
  const y0 = baseY - 0.02;
  const yTop = y0 + h;
  const triPos = new Float32Array([
    -hw, y0, hd, hw, y0, hd, 0, yTop, hd,
    hw, y0, -hd, -hw, y0, -hd, 0, yTop, -hd,
  ]);
  const gableGeo = new THREE.BufferGeometry();
  gableGeo.setAttribute('position', new THREE.BufferAttribute(triPos, 3));
  gableGeo.computeVertexNormals();

  parts.push({
    geometry: gableGeo,
    color: gableWallColor,
    flatNormals: true,
  });

  return parts;
}

function buildHouseStage1(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.48, 0.22, 1.32), color: 0x868178, position: [0, 0.11, 0] },
    { geometry: new THREE.BoxGeometry(1.38, 0.08, 1.22), color: 0x8d6b47, position: [0, 0.25, 0] },
  ];
  for (const sx of [-0.62, 0.62]) {
    for (const sz of [-0.54, 0.54]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.11, 0.85, 0.11), color: 0x5c422c, position: [sx, 0.68, sz] });
    }
  }
  parts.push({ geometry: new THREE.BoxGeometry(1.36, 0.08, 0.10), color: 0xa68256, position: [0, 0.82, 0.55] });
  parts.push({ geometry: new THREE.BoxGeometry(0.08, 0.95, 0.08), color: 0x6f5034, position: [-0.25, 0.65, -0.54], rotation: [0, 0, -0.58] });
  return mergeColoredGeometries(parts);
}

function buildHouseStage2(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.52, 0.26, 1.36), color: 0x858077, position: [0, 0.13, 0] },
    { geometry: new THREE.BoxGeometry(1.36, 0.86, 1.20), color: 0xe2d4bc, position: [0, 0.68, 0] },
    { geometry: new THREE.BoxGeometry(1.42, 0.09, 1.26), color: 0x4f3824, position: [0, 1.08, 0] },
    { geometry: new THREE.BoxGeometry(0.32, 0.58, 0.08), color: 0x6c4c31, position: [-0.24, 0.55, 0.60] },
  ];
  for (const sx of [-0.66, 0.66]) {
    for (const sz of [-0.58, 0.58]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.11, 0.92, 0.11), color: 0x4f3824, position: [sx, 0.70, sz] });
    }
  }
  for (const rz of [-0.48, 0, 0.48]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.95, 0.07, 0.08), color: 0x7b5a3c, position: [-0.34, 1.38, rz], rotation: [0, 0, 0.68] });
    parts.push({ geometry: new THREE.BoxGeometry(0.95, 0.07, 0.08), color: 0x7b5a3c, position: [0.34, 1.38, rz], rotation: [0, 0, -0.68] });
  }
  return mergeColoredGeometries(parts);
}

/** Level 1 & 2 Medieval Cottage / Half-Timbered House */
function buildHouseLevel12(roofColor: number, shutterColor: number, upgraded: boolean): THREE.BufferGeometry {
  const wScale = upgraded ? 1.12 : 1.0;
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.56 * wScale, 0.28, 1.40 * wScale), color: 0x868178, position: [0, 0.14, 0] },
    { geometry: new THREE.BoxGeometry(1.62 * wScale, 0.08, 1.46 * wScale), color: 0x6d6961, position: [0, 0.04, 0] },
    { geometry: new THREE.BoxGeometry(1.42 * wScale, 0.92, 1.24 * wScale), color: 0xe6d9c3, position: [0, 0.74, 0] },
    { geometry: new THREE.BoxGeometry(1.48 * wScale, 0.09, 1.30 * wScale), color: 0x4c3522, position: [0, 0.30, 0] },
    { geometry: new THREE.BoxGeometry(1.48 * wScale, 0.09, 1.30 * wScale), color: 0x4c3522, position: [0, 1.18, 0] },
    { geometry: new THREE.BoxGeometry(0.36, 0.64, 0.09), color: 0x6a492e, position: [-0.28 * wScale, 0.60, 0.62 * wScale] },
    { geometry: new THREE.BoxGeometry(0.46, 0.10, 0.22), color: 0x999389, position: [-0.28 * wScale, 0.06, 0.74 * wScale] },
    { geometry: new THREE.BoxGeometry(0.34, 0.30, 0.07), color: 0x3b4956, position: [0.30 * wScale, 0.78, 0.62 * wScale] },
    { geometry: new THREE.BoxGeometry(0.08, 0.32, 0.08), color: shutterColor, position: [0.09 * wScale, 0.78, 0.63 * wScale] },
    { geometry: new THREE.BoxGeometry(0.08, 0.32, 0.08), color: shutterColor, position: [0.51 * wScale, 0.78, 0.63 * wScale] },
    { geometry: new THREE.BoxGeometry(0.42, 0.11, 0.14), color: 0x67482d, position: [0.30 * wScale, 0.57, 0.68 * wScale] },
    { geometry: new THREE.BoxGeometry(0.10, 0.09, 0.09), color: 0x528044, position: [0.22 * wScale, 0.65, 0.69 * wScale] },
    { geometry: new THREE.BoxGeometry(0.09, 0.09, 0.09), color: 0xc94f4a, position: [0.31 * wScale, 0.66, 0.69 * wScale] },
    { geometry: new THREE.BoxGeometry(0.09, 0.09, 0.09), color: 0xe6b94c, position: [0.40 * wScale, 0.65, 0.69 * wScale] },
    { geometry: new THREE.BoxGeometry(0.07, 0.28, 0.30), color: 0x3b4956, position: [0.71 * wScale, 0.78, 0] },
    { geometry: new THREE.BoxGeometry(0.28, 0.96, 0.28), color: 0x77726b, position: [0.44 * wScale, 1.72, -0.22] },
    { geometry: new THREE.BoxGeometry(0.34, 0.09, 0.34), color: 0x5f5b55, position: [0.44 * wScale, 2.20, -0.22] },
  ];

  for (const sx of [-0.70 * wScale, 0.02, 0.70 * wScale]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.09, 0.92, 0.09), color: 0x4c3522, position: [sx, 0.74, 0.61 * wScale] });
    parts.push({ geometry: new THREE.BoxGeometry(0.09, 0.92, 0.09), color: 0x4c3522, position: [sx, 0.74, -0.61 * wScale] });
  }

  if (upgraded) {
    // Side stone porch awning for Level 2 House!
    parts.push({ geometry: new THREE.BoxGeometry(0.58, 0.08, 0.42), color: roofColor, position: [-0.28 * wScale, 0.98, 0.78 * wScale], rotation: [0.22, 0, 0] });
  }

  parts.push(...createGableRoofParts(1.66 * wScale, 1.44 * wScale, 1.20, 0.80, roofColor, 0x46311f, 0xdfd1b8));
  return mergeColoredGeometries(parts);
}

/** Level 3: Grand 2-Story Jettied Medieval Townhouse (visibly taller & larger!) */
function buildHouseLevel3(roofColor: number, shutterColor: number): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    // Heavy dressed stone ground story
    { geometry: new THREE.BoxGeometry(1.94, 0.24, 1.66), color: 0x736f67, position: [0, 0.12, 0] },
    { geometry: new THREE.BoxGeometry(1.80, 0.92, 1.50), color: 0x999286, position: [0, 0.68, 0] },
    // Overhanging half-timbered 2nd story (medieval jetty!)
    { geometry: new THREE.BoxGeometry(1.98, 0.12, 1.68), color: 0x48321e, position: [0, 1.16, 0] },
    { geometry: new THREE.BoxGeometry(1.92, 0.96, 1.62), color: 0xebe0cb, position: [0, 1.66, 0] },
    { geometry: new THREE.BoxGeometry(1.98, 0.10, 1.68), color: 0x48321e, position: [0, 2.14, 0] },
    // Arched oak double door + stone steps
    { geometry: new THREE.BoxGeometry(0.46, 0.72, 0.10), color: 0x624228, position: [-0.36, 0.56, 0.76] },
    { geometry: new THREE.BoxGeometry(0.60, 0.12, 0.28), color: 0xa29b90, position: [-0.36, 0.08, 0.92] },
    // Upper story twin shuttered windows with flower boxes
    { geometry: new THREE.BoxGeometry(0.36, 0.34, 0.08), color: 0x3b4956, position: [-0.42, 1.68, 0.81] },
    { geometry: new THREE.BoxGeometry(0.36, 0.34, 0.08), color: 0x3b4956, position: [0.42, 1.68, 0.81] },
    { geometry: new THREE.BoxGeometry(0.08, 0.36, 0.09), color: shutterColor, position: [-0.64, 1.68, 0.82] },
    { geometry: new THREE.BoxGeometry(0.08, 0.36, 0.09), color: shutterColor, position: [0.64, 1.68, 0.82] },
    { geometry: new THREE.BoxGeometry(0.46, 0.12, 0.16), color: 0x6b4b2e, position: [0.42, 1.46, 0.86] },
    { geometry: new THREE.BoxGeometry(0.12, 0.10, 0.10), color: 0xd44f4a, position: [0.36, 1.54, 0.86] },
    { geometry: new THREE.BoxGeometry(0.12, 0.10, 0.10), color: 0xebc04c, position: [0.50, 1.54, 0.86] },
    // Tall stone double chimney
    { geometry: new THREE.BoxGeometry(0.34, 1.25, 0.34), color: 0x76726b, position: [0.62, 2.75, -0.26] },
    { geometry: new THREE.BoxGeometry(0.42, 0.10, 0.42), color: 0x5c5852, position: [0.62, 3.38, -0.26] },
  ];

  for (const sx of [-0.94, -0.02, 0.94]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.10, 0.98, 0.10), color: 0x48321e, position: [sx, 1.66, 0.80] });
    parts.push({ geometry: new THREE.BoxGeometry(0.10, 0.98, 0.10), color: 0x48321e, position: [sx, 1.66, -0.80] });
  }

  parts.push(...createGableRoofParts(2.14, 1.78, 2.16, 0.98, roofColor, 0x3e2a19, 0xe4d7bf));
  return mergeColoredGeometries(parts);
}

/** Level 4: Noble Stone Manor with Corner Watch-Turret, Gilded Spire & Banners! */
function buildHouseLevel4(roofColor: number): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    // Broad grand masonry base & steps
    { geometry: new THREE.BoxGeometry(2.38, 0.28, 1.96), color: 0x77736b, position: [0, 0.14, 0] },
    { geometry: new THREE.BoxGeometry(2.20, 1.05, 1.76), color: 0xa69f92, position: [0, 0.78, 0] },
    // Upper gilded-timber manor floor
    { geometry: new THREE.BoxGeometry(2.32, 0.14, 1.88), color: 0x47311d, position: [0, 1.32, 0] },
    { geometry: new THREE.BoxGeometry(2.24, 1.02, 1.80), color: 0xf1e8d6, position: [0, 1.86, 0] },
    { geometry: new THREE.BoxGeometry(2.32, 0.12, 1.88), color: 0xd9ad46, position: [0, 2.38, 0] },
    // Grand arched manor entrance + royal banners
    { geometry: new THREE.BoxGeometry(0.58, 0.84, 0.14), color: 0x5d3d22, position: [-0.20, 0.68, 0.90] },
    { geometry: new THREE.BoxGeometry(0.82, 0.14, 0.36), color: 0xaba498, position: [-0.20, 0.10, 1.08] },
    { geometry: new THREE.BoxGeometry(0.22, 0.64, 0.06), color: 0x9c3330, position: [-0.74, 1.78, 0.93] },
    { geometry: new THREE.BoxGeometry(0.22, 0.64, 0.06), color: 0x9c3330, position: [0.34, 1.78, 0.93] },
    // Corner Cylindrical Noble Stone Turret + Conical Spire + Golden Weathervane!
    { geometry: new THREE.CylinderGeometry(0.46, 0.50, 2.86, 10), color: 0x969086, position: [1.02, 1.46, 0.66] },
    { geometry: new THREE.CylinderGeometry(0.54, 0.48, 0.18, 10), color: 0xd9ae48, position: [1.02, 2.92, 0.66] },
    { geometry: new THREE.ConeGeometry(0.62, 1.18, 10), color: roofColor, position: [1.02, 3.58, 0.66], flatNormals: true },
    { geometry: new THREE.OctahedronGeometry(0.14, 0), color: 0xffd55c, position: [1.02, 4.24, 0.66] },
    // Grand stone chimney
    { geometry: new THREE.BoxGeometry(0.38, 1.32, 0.38), color: 0x76726a, position: [-0.72, 3.00, -0.35] },
    { geometry: new THREE.BoxGeometry(0.46, 0.12, 0.46), color: 0xd9ad46, position: [-0.72, 3.68, -0.35] },
  ];

  for (const sx of [-1.10, -0.36, 0.36]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.11, 1.04, 0.11), color: 0x47311d, position: [sx, 1.86, 0.90] });
    parts.push({ geometry: new THREE.BoxGeometry(0.11, 1.04, 0.11), color: 0x47311d, position: [sx, 1.86, -0.90] });
  }

  parts.push(...createGableRoofParts(2.44, 1.98, 2.40, 1.08, roofColor, 0xd4a642, 0xede2ce));
  return mergeColoredGeometries(parts);
}

/**
 * 6-Tier Connected Seamless Castle Wall Geometry Factory (Madera -> Piedra -> Piedra Fortificada -> Hierro -> Oro Real -> Obsidiana Áurea).
 * Generates a hub post/bastion + half-span connecting arms (+X / +Z) so adjacent walls lock together with ZERO gaps!
 */
interface WallPalette {
  body: number;
  accent: number;
  top: number;
  height: number;
  thick: number;
  hasMerlons: boolean;
  hasSpire: boolean;
}

const WALL_PALETTES: readonly WallPalette[] = [
  // 1. Madera (Palisade)
  { body: 0x7b5838, accent: 0x523923, top: 0x9e7850, height: 1.08, thick: 0.28, hasMerlons: false, hasSpire: false },
  // 2. Piedra
  { body: 0x8a867e, accent: 0x67645e, top: 0xa29e96, height: 1.24, thick: 0.42, hasMerlons: false, hasSpire: false },
  // 3. Piedra Fortificada (Crenellated Battlements!)
  { body: 0x7d7c78, accent: 0x595854, top: 0x999892, height: 1.48, thick: 0.52, hasMerlons: true, hasSpire: false },
  // 4. Hierro (Forged Iron Bulwark!)
  { body: 0x3b444f, accent: 0x252c34, top: 0x788796, height: 1.66, thick: 0.56, hasMerlons: true, hasSpire: true },
  // 5. Oro Real (Royal Citadel Gold & Ivory!)
  { body: 0xd9d0be, accent: 0xdba937, top: 0xf7cf5c, height: 1.82, thick: 0.60, hasMerlons: true, hasSpire: true },
  // 6. Obsidiana Áurea (Legendary Imperial Rampart!)
  { body: 0x1d1b26, accent: 0xe6b53c, top: 0xffd966, height: 2.02, thick: 0.64, hasMerlons: true, hasSpire: true },
];

function buildWallPostGeo(tierIdx: number, isCornerBastion: boolean): THREE.BufferGeometry {
  const p = WALL_PALETTES[Math.max(0, Math.min(WALL_PALETTES.length - 1, tierIdx))]!;
  const w = isCornerBastion ? p.thick * 1.45 : p.thick * 1.12;
  const h = isCornerBastion ? p.height + 0.34 : p.height + 0.04;
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(w, h, w), color: p.body, position: [0, h * 0.5, 0] },
    { geometry: new THREE.BoxGeometry(w + 0.08, 0.14, w + 0.08), color: p.accent, position: [0, 0.07, 0] },
    { geometry: new THREE.BoxGeometry(w + 0.10, 0.12, w + 0.10), color: p.top, position: [0, h, 0] },
  ];
  if (tierIdx === 0) {
    // Sharpened log point for wooden palisade
    parts.push({ geometry: new THREE.ConeGeometry(w * 0.62, 0.28, 6), color: p.top, position: [0, h + 0.14, 0] });
  } else if (p.hasMerlons && isCornerBastion) {
    // Corner battlements (4 merlons on corner tower)
    const mOff = w * 0.38;
    for (const mx of [-mOff, mOff]) {
      for (const mz of [-mOff, mOff]) {
        parts.push({ geometry: new THREE.BoxGeometry(0.18, 0.24, 0.18), color: p.top, position: [mx, h + 0.18, mz] });
      }
    }
    if (p.hasSpire) {
      parts.push({ geometry: new THREE.ConeGeometry(w * 0.48, 0.58, 4), color: p.accent, position: [0, h + 0.36, 0], rotation: [0, Math.PI * 0.25, 0] });
    }
  }
  return mergeColoredGeometries(parts);
}

function buildWallSpanGeo(tierIdx: number): THREE.BufferGeometry {
  // Connects seamlessly from center (0,0) to (+1,0) along +X (rotate by 0, PI/2, PI, -PI/2 for any direction!)
  const p = WALL_PALETTES[Math.max(0, Math.min(WALL_PALETTES.length - 1, tierIdx))]!;
  const parts: ColoredPart[] = [];
  if (tierIdx === 0) {
    // Continuous tightly-packed wooden palisade stakes + twin oak crossbars (zero gap!)
    for (let i = 0; i < 4; i++) {
      const lx = 0.125 + i * 0.25;
      const lh = p.height + (i % 2) * 0.08;
      parts.push({ geometry: new THREE.CylinderGeometry(0.11, 0.13, lh, 6), color: p.body, position: [lx, lh * 0.5, 0] });
      parts.push({ geometry: new THREE.ConeGeometry(0.11, 0.22, 6), color: p.top, position: [lx, lh + 0.10, 0] });
    }
    parts.push({ geometry: new THREE.BoxGeometry(1.04, 0.11, 0.24), color: p.accent, position: [0.5, 0.36, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(1.04, 0.11, 0.24), color: p.accent, position: [0.5, 0.78, 0] });
  } else {
    // Solid continuous curtain wall slab spanning the full 1.04 tile edge (ZERO gaps!)
    parts.push({ geometry: new THREE.BoxGeometry(1.04, p.height, p.thick), color: p.body, position: [0.5, p.height * 0.5, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(1.04, 0.14, p.thick + 0.10), color: p.accent, position: [0.5, 0.07, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(1.04, 0.10, p.thick + 0.08), color: p.top, position: [0.5, p.height, 0] });
    if (p.hasMerlons) {
      // Crenellated battlements along both outer and inner wall parapet
      for (const mx of [0.25, 0.75]) {
        parts.push({ geometry: new THREE.BoxGeometry(0.24, 0.22, 0.12), color: p.top, position: [mx, p.height + 0.15, p.thick * 0.42] });
        parts.push({ geometry: new THREE.BoxGeometry(0.24, 0.22, 0.12), color: p.top, position: [mx, p.height + 0.15, -p.thick * 0.42] });
      }
    }
    if (tierIdx >= 4) {
      // Royal Gold / Obsidian decorative trim band
      parts.push({ geometry: new THREE.BoxGeometry(1.04, 0.10, p.thick + 0.06), color: p.accent, position: [0.5, p.height * 0.62, 0] });
    }
  }
  return mergeColoredGeometries(parts);
}

function buildGateTierGeo(tierIdx: number): THREE.BufferGeometry {
  const p = WALL_PALETTES[Math.max(0, Math.min(WALL_PALETTES.length - 1, tierIdx))]!;
  const h = p.height + 0.65;
  const parts: ColoredPart[] = [
    // Left & right fortified gatehouse piers
    { geometry: new THREE.BoxGeometry(0.34, h, p.thick + 0.14), color: p.body, position: [-0.52, h * 0.5, 0] },
    { geometry: new THREE.BoxGeometry(0.34, h, p.thick + 0.14), color: p.body, position: [0.52, h * 0.5, 0] },
    // Heavy arch lintel bridge above passage
    { geometry: new THREE.BoxGeometry(1.42, 0.34, p.thick + 0.20), color: p.accent, position: [0, h - 0.10, 0] },
    { geometry: new THREE.BoxGeometry(1.48, 0.12, p.thick + 0.24), color: p.top, position: [0, h + 0.12, 0] },
    // Twin gatehouse caps
    { geometry: new THREE.ConeGeometry(0.30, 0.42, 4), color: tierIdx >= 4 ? p.top : 0x4b5f6e, position: [-0.52, h + 0.34, 0], rotation: [0, Math.PI * 0.25, 0] },
    { geometry: new THREE.ConeGeometry(0.30, 0.42, 4), color: tierIdx >= 4 ? p.top : 0x4b5f6e, position: [0.52, h + 0.34, 0], rotation: [0, Math.PI * 0.25, 0] },
    // Hanging warm medieval gate lantern
    { geometry: new THREE.BoxGeometry(0.16, 0.22, 0.16), color: 0xffcd62, position: [0, h - 0.42, 0] },
  ];
  return mergeColoredGeometries(parts);
}

function buildTorchPostGeo(): THREE.BufferGeometry {
  // Authentic medieval wrought-iron street lantern & stone fire brazier post!
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.20, 0.26, 0.22, 6), color: 0x77736b, position: [0, 0.11, 0] },
    { geometry: new THREE.CylinderGeometry(0.055, 0.075, 1.38, 6), color: 0x2d3238, position: [0, 0.88, 0] },
    // Iron crossbar & brazier basket
    { geometry: new THREE.BoxGeometry(0.32, 0.05, 0.05), color: 0x2d3238, position: [0.10, 1.50, 0] },
    { geometry: new THREE.CylinderGeometry(0.15, 0.10, 0.22, 6), color: 0x3b4047, position: [0.20, 1.36, 0] },
    { geometry: new THREE.BoxGeometry(0.14, 0.16, 0.14), color: 0xffc652, position: [0.20, 1.38, 0] },
  ]);
}

function buildTownHall(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.55, 0.32, 2.05), color: 0x8b867d, position: [0, 0.16, 0] },
    { geometry: new THREE.BoxGeometry(2.70, 0.10, 2.20), color: 0x6f6b63, position: [0, 0.05, 0] },
    { geometry: new THREE.BoxGeometry(2.35, 1.28, 1.82), color: 0xeae0cc, position: [0, 0.96, 0] },
    { geometry: new THREE.BoxGeometry(2.42, 0.12, 1.90), color: 0x4a3420, position: [0, 0.34, 0] },
    { geometry: new THREE.BoxGeometry(2.42, 0.12, 1.90), color: 0x4a3420, position: [0, 1.56, 0] },
    { geometry: new THREE.BoxGeometry(0.68, 0.84, 0.14), color: 0x6e4b2c, position: [0, 0.74, 0.91] },
    { geometry: new THREE.BoxGeometry(0.96, 0.14, 0.36), color: 0x99948b, position: [0, 0.08, 1.12] },
    { geometry: new THREE.BoxGeometry(0.24, 0.56, 0.06), color: 0x3b638f, position: [-0.72, 1.02, 0.94] },
    { geometry: new THREE.BoxGeometry(0.24, 0.56, 0.06), color: 0x3b638f, position: [0.72, 1.02, 0.94] },
    { geometry: new THREE.BoxGeometry(0.72, 0.96, 0.72), color: 0x523b26, position: [0, 2.75, 0] },
    { geometry: new THREE.ConeGeometry(0.56, 0.72, 4), color: 0x455868, position: [0, 3.55, 0], rotation: [0, Math.PI * 0.25, 0] },
    { geometry: new THREE.CylinderGeometry(0.16, 0.16, 0.08, 12), color: 0xeac258, position: [0, 2.86, 0.36], rotation: [Math.PI * 0.5, 0, 0] },
  ];
  for (const sx of [-1.15, -0.45, 0.45, 1.15]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.11, 1.28, 0.11), color: 0x4a3420, position: [sx, 0.96, 0.90] });
    parts.push({ geometry: new THREE.BoxGeometry(0.11, 1.28, 0.11), color: 0x4a3420, position: [sx, 0.96, -0.90] });
  }
  parts.push(...createGableRoofParts(2.62, 2.02, 1.60, 1.02, 0x485b6b, 0x3a291a, 0xe4d7bf));
  return mergeColoredGeometries(parts);
}

function buildShrine(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.20, 0.18, 2.00), color: 0xd9d2c5, position: [0, 0.09, 0] },
    { geometry: new THREE.BoxGeometry(1.86, 0.18, 1.66), color: 0xe8e2d6, position: [0, 0.27, 0] },
    { geometry: new THREE.BoxGeometry(0.66, 0.56, 0.52), color: 0xd0c8b8, position: [0, 0.64, 0] },
    { geometry: new THREE.BoxGeometry(0.76, 0.10, 0.62), color: 0xe3b854, position: [0, 0.94, 0] },
    { geometry: new THREE.CylinderGeometry(0.18, 0.13, 0.34, 8), color: 0x5c574f, position: [-0.82, 0.52, 0.72] },
    { geometry: new THREE.CylinderGeometry(0.18, 0.13, 0.34, 8), color: 0x5c574f, position: [0.82, 0.52, 0.72] },
    { geometry: new THREE.BoxGeometry(2.04, 0.12, 1.82), color: 0xe4bc5a, position: [0, 1.82, 0] },
    { geometry: new THREE.ConeGeometry(1.42, 0.88, 4), color: 0x4b6378, position: [0, 2.30, 0], rotation: [0, Math.PI * 0.25, 0] },
  ];
  for (const sx of [-0.74, 0.74]) {
    for (const sz of [-0.62, 0.62]) {
      parts.push({ geometry: new THREE.CylinderGeometry(0.11, 0.13, 1.44, 10), color: 0xf0ece2, position: [sx, 1.08, sz] });
      parts.push({ geometry: new THREE.BoxGeometry(0.28, 0.10, 0.28), color: 0xdcd4c4, position: [sx, 1.76, sz] });
    }
  }
  return mergeColoredGeometries(parts);
}

function buildSmithy(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.90, 0.16, 1.65), color: 0x736f68, position: [0, 0.08, 0] },
    { geometry: new THREE.BoxGeometry(0.72, 1.28, 0.72), color: 0x67635c, position: [-0.54, 0.78, -0.34] },
    { geometry: new THREE.BoxGeometry(0.48, 0.88, 0.48), color: 0x585550, position: [-0.54, 1.84, -0.34] },
    { geometry: new THREE.BoxGeometry(0.42, 0.36, 0.12), color: 0xff7b28, position: [-0.54, 0.56, 0.03] },
    { geometry: new THREE.CylinderGeometry(0.18, 0.20, 0.36, 8), color: 0x69492e, position: [0.24, 0.34, 0.22] },
    { geometry: new THREE.BoxGeometry(0.38, 0.18, 0.20), color: 0x2c3238, position: [0.24, 0.60, 0.22] },
    { geometry: new THREE.BoxGeometry(1.68, 0.10, 1.46), color: 0x6d4b2f, position: [0.08, 1.42, 0.06], rotation: [0.14, 0, -0.10] },
  ];
  for (const [px, pz] of [[0.78, 0.64], [0.78, -0.58], [-0.14, 0.64]]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.12, 1.32, 0.12), color: 0x4d3522, position: [px!, 0.76, pz!] });
  }
  return mergeColoredGeometries(parts);
}

function buildGranary(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.76, 0.14, 1.46), color: 0x765536, position: [0, 0.36, 0] },
    { geometry: new THREE.BoxGeometry(1.60, 0.86, 1.30), color: 0x916742, position: [0, 0.86, 0] },
    { geometry: new THREE.BoxGeometry(0.44, 0.62, 0.08), color: 0x5c3e24, position: [0, 0.76, 0.66] },
  ];
  for (const sx of [-0.72, 0.72]) {
    for (const sz of [-0.56, 0.56]) {
      parts.push({ geometry: new THREE.CylinderGeometry(0.10, 0.12, 0.36, 6), color: 0x7a766e, position: [sx, 0.18, sz] });
    }
  }
  parts.push(...createGableRoofParts(1.90, 1.54, 1.28, 0.76, 0xc7a359, 0x6e5032, 0x8a613d));
  return mergeColoredGeometries(parts);
}

function buildLumberYard(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.92, 0.12, 1.42), color: 0x836b4f, position: [0, 0.06, 0] },
    { geometry: new THREE.BoxGeometry(1.98, 0.10, 1.52), color: 0x7c5434, position: [0, 1.36, 0], rotation: [0.16, 0, 0] },
    { geometry: new THREE.BoxGeometry(1.06, 0.10, 0.28), color: 0xa27b51, position: [0, 0.56, 0.14] },
    { geometry: new THREE.BoxGeometry(0.10, 0.54, 0.24), color: 0x5a3e26, position: [-0.40, 0.28, 0.14] },
    { geometry: new THREE.BoxGeometry(0.10, 0.54, 0.24), color: 0x5a3e26, position: [0.40, 0.28, 0.14] },
  ];
  for (const sx of [-0.84, 0.84]) {
    for (const sz of [-0.58, 0.58]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.12, 1.32, 0.12), color: 0x4f3723, position: [sx, 0.70, sz] });
    }
  }
  return mergeColoredGeometries(parts);
}

function buildMarketStall(stripeColor: number): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.42, 0.44, 0.86), color: 0x86613e, position: [0, 0.28, 0] },
    { geometry: new THREE.BoxGeometry(1.50, 0.09, 0.94), color: 0xa67e53, position: [0, 0.54, 0] },
    { geometry: new THREE.BoxGeometry(0.32, 0.20, 0.28), color: 0xd9a84c, position: [-0.42, 0.68, 0.06] },
    { geometry: new THREE.BoxGeometry(0.30, 0.18, 0.26), color: 0xb94c42, position: [0.02, 0.67, 0.08] },
    { geometry: new THREE.BoxGeometry(0.34, 0.22, 0.28), color: 0x6285a8, position: [0.44, 0.69, 0.04] },
  ];
  for (const sx of [-0.66, 0.66]) {
    for (const sz of [-0.38, 0.38]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.08, 1.24, 0.08), color: 0x543b24, position: [sx, 0.66, sz] });
    }
  }
  for (let i = 0; i < 5; i++) {
    parts.push({
      geometry: new THREE.BoxGeometry(0.31, 0.08, 1.06),
      color: i % 2 === 0 ? stripeColor : 0xefe7d5,
      position: [-0.62 + i * 0.31, 1.30, 0],
      rotation: [0.18, 0, 0],
    });
  }
  return mergeColoredGeometries(parts);
}

function buildMineEntrance(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.DodecahedronGeometry(1.25, 0), color: 0x5c5b57, position: [0, 0.72, -0.45], scale: [1.35, 0.95, 1.05], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.85, 0), color: 0x6b6861, position: [-0.82, 0.50, -0.15], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.82, 0), color: 0x54534f, position: [0.82, 0.48, -0.18], flatNormals: true },
    { geometry: new THREE.BoxGeometry(0.92, 0.96, 0.65), color: 0x16171a, position: [0, 0.48, 0.28] },
    { geometry: new THREE.BoxGeometry(0.18, 1.12, 0.22), color: 0x62452b, position: [-0.52, 0.56, 0.56] },
    { geometry: new THREE.BoxGeometry(0.18, 1.12, 0.22), color: 0x62452b, position: [0.52, 0.56, 0.56] },
    { geometry: new THREE.BoxGeometry(1.32, 0.20, 0.28), color: 0x523923, position: [0, 1.14, 0.56] },
    { geometry: new THREE.BoxGeometry(0.06, 0.05, 1.30), color: 0x9aa6b5, position: [-0.24, 0.04, 0.85] },
    { geometry: new THREE.BoxGeometry(0.06, 0.05, 1.30), color: 0x9aa6b5, position: [0.24, 0.04, 0.85] },
    { geometry: new THREE.OctahedronGeometry(0.20, 0), color: 0x9fb5cc, position: [-0.88, 0.82, 0.36], flatNormals: true },
    { geometry: new THREE.OctahedronGeometry(0.18, 0), color: 0xb0c7de, position: [0.84, 0.72, 0.32], flatNormals: true },
  ]);
}

function buildTribeTent(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.ConeGeometry(0.88, 1.38, 7), color: 0xba9b6e, position: [0, 0.69, 0], flatNormals: true },
    { geometry: new THREE.CylinderGeometry(0.62, 0.76, 0.22, 7), color: 0x9c4238, position: [0, 0.34, 0], flatNormals: true },
    { geometry: new THREE.BoxGeometry(0.32, 0.56, 0.14), color: 0x261d17, position: [0, 0.28, 0.68] },
    { geometry: new THREE.CylinderGeometry(0.03, 0.04, 0.52, 5), color: 0x5c422a, position: [-0.06, 1.44, 0], rotation: [0, 0, 0.28] },
    { geometry: new THREE.CylinderGeometry(0.03, 0.04, 0.52, 5), color: 0x5c422a, position: [0.06, 1.44, 0], rotation: [0, 0, -0.28] },
  ]);
}

function buildTribeFire(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    parts.push({ geometry: new THREE.DodecahedronGeometry(0.14, 0), color: 0x747068, position: [Math.cos(a) * 0.42, 0.09, Math.sin(a) * 0.42], flatNormals: true });
  }
  for (let i = 0; i < 3; i++) {
    parts.push({ geometry: new THREE.CylinderGeometry(0.06, 0.07, 0.68, 6), color: 0x452d1b, position: [0, 0.16, 0], rotation: [0.32, (i * Math.PI) / 3, 1.24] });
  }
  return mergeColoredGeometries(parts);
}

function buildOakTree(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.11, 0.19, 1.10, 6), color: 0x62442a, position: [0, 0.55, 0] },
    { geometry: new THREE.DodecahedronGeometry(0.76, 0), color: 0x4f7d3a, position: [0, 1.56, 0], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.56, 0), color: 0x619146, position: [0.36, 1.38, 0.22], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.54, 0), color: 0x446e32, position: [-0.34, 1.34, -0.24], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.46, 0), color: 0x74a652, position: [-0.14, 1.88, 0.18], flatNormals: true },
  ]);
}

function buildPineTree(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.09, 0.16, 0.90, 6), color: 0x573b26, position: [0, 0.45, 0] },
    { geometry: new THREE.ConeGeometry(0.78, 1.05, 6), color: 0x335837, position: [0, 1.20, 0], flatNormals: true },
    { geometry: new THREE.ConeGeometry(0.60, 0.95, 6), color: 0x3c683f, position: [0, 1.78, 0], flatNormals: true },
    { geometry: new THREE.ConeGeometry(0.40, 0.80, 6), color: 0x497b49, position: [0, 2.30, 0], flatNormals: true },
  ]);
}

function buildBirchTree(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.08, 0.12, 1.25, 6), color: 0xe6e0d3, position: [0, 0.62, 0] },
    { geometry: new THREE.BoxGeometry(0.18, 0.07, 0.18), color: 0x383633, position: [0, 0.38, 0] },
    { geometry: new THREE.BoxGeometry(0.16, 0.06, 0.16), color: 0x383633, position: [0, 0.82, 0] },
    { geometry: new THREE.DodecahedronGeometry(0.64, 0), color: 0x84ae4d, position: [0, 1.62, 0], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.48, 0), color: 0x9bc45a, position: [0.28, 1.92, -0.14], flatNormals: true },
  ]);
}

function buildBerryBush(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.DodecahedronGeometry(0.36, 0), color: 0x3d6a37, position: [0, 0.26, 0], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.26, 0), color: 0x4c7c41, position: [0.22, 0.22, 0.12], flatNormals: true },
    { geometry: new THREE.SphereGeometry(0.06, 5, 5), color: 0xd64141, position: [0.14, 0.42, 0.24] },
    { geometry: new THREE.SphereGeometry(0.06, 5, 5), color: 0xd64141, position: [-0.18, 0.36, 0.22] },
    { geometry: new THREE.SphereGeometry(0.055, 5, 5), color: 0xe85650, position: [0.26, 0.30, -0.04] },
  ]);
}

function buildRockBoulder(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.DodecahedronGeometry(0.44, 0), color: 0x73706a, position: [0, 0.24, 0], scale: [1.22, 0.78, 1.05], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.28, 0), color: 0x88847c, position: [0.26, 0.18, 0.14], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.22, 0), color: 0x5c7548, position: [-0.10, 0.42, -0.04], scale: [1.1, 0.4, 1.0], flatNormals: true },
  ]);
}

function buildStumpGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.16, 0.22, 0.22, 7), color: 0x62442a, position: [0, 0.11, 0] },
    { geometry: new THREE.CylinderGeometry(0.15, 0.15, 0.03, 7), color: 0xc29e68, position: [0, 0.22, 0] },
  ]);
}

function buildStockpileCrate(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.28, 0.24, 0.28), color: 0xb68d57, position: [0, 0.12, 0] },
    { geometry: new THREE.BoxGeometry(0.30, 0.05, 0.30), color: 0x7a5734, position: [0, 0.23, 0] },
  ]);
}

function buildStockpileIron(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.26, 0.11, 0.14), color: 0x9db2c7, position: [-0.08, 0.06, 0.06] },
    { geometry: new THREE.BoxGeometry(0.26, 0.11, 0.14), color: 0xb4c8dc, position: [0.08, 0.06, -0.06] },
    { geometry: new THREE.BoxGeometry(0.26, 0.11, 0.14), color: 0xd0e0f0, position: [0, 0.17, 0] },
  ]);
}

function bakeBatchedMesh(
  items: readonly { geom: THREE.BufferGeometry; matrix: THREE.Matrix4 }[],
): THREE.BufferGeometry {
  let totalVerts = 0;
  for (const it of items) {
    totalVerts += it.geom.getAttribute('position').count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  let offset = 0;
  for (const it of items) {
    const posAttr = it.geom.getAttribute('position');
    const normAttr = it.geom.getAttribute('normal');
    const colAttr = it.geom.getAttribute('color');
    const uvAttr = it.geom.getAttribute('uv');
    const count = posAttr.count;
    normalMat.getNormalMatrix(it.matrix);

    for (let i = 0; i < count; i++) {
      const i3 = (offset + i) * 3;
      const i2 = (offset + i) * 2;

      p.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).applyMatrix4(it.matrix);
      positions[i3] = p.x;
      positions[i3 + 1] = p.y;
      positions[i3 + 2] = p.z;

      n.set(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i)).applyMatrix3(normalMat).normalize();
      normals[i3] = n.x;
      normals[i3 + 1] = n.y;
      normals[i3 + 2] = n.z;

      colors[i3] = colAttr.getX(i);
      colors[i3 + 1] = colAttr.getY(i);
      colors[i3 + 2] = colAttr.getZ(i);

      if (uvAttr) {
        uvs[i2] = uvAttr.getX(i);
        uvs[i2 + 1] = uvAttr.getY(i);
      }
    }
    offset += count;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.computeBoundingSphere();
  return out;
}

const DUMMY = new THREE.Object3D();
const C_WHITE = new THREE.Color(0xffffff);
const C_RAIN_DIM = new THREE.Color(0xd5dee6);

export class WorldArchitecture3D {
  readonly group = new THREE.Group();

  private readonly mat: THREE.MeshLambertMaterial;
  private readonly treeMat: THREE.MeshLambertMaterial;
  private readonly glowWindowMat: THREE.MeshBasicMaterial;
  private readonly relicMat: THREE.MeshBasicMaterial;
  private readonly treeWindUniforms = {
    uTime: { value: 0 },
    uWindSpeed: { value: 0.6 },
    uWindDir: { value: new THREE.Vector2(0.8, 0.6) },
  };

  private readonly templates: Record<string, THREE.BufferGeometry>;
  private readonly wallPostTemplates: THREE.BufferGeometry[];
  private readonly wallBastionTemplates: THREE.BufferGeometry[];
  private readonly wallSpanTemplates: THREE.BufferGeometry[];
  private readonly gateTierTemplates: THREE.BufferGeometry[];

  private readonly buildingsMesh: THREE.Mesh;
  private readonly staticPropsMesh: THREE.Mesh;
  private readonly windowGlowMesh: THREE.InstancedMesh;
  private readonly relicMesh: THREE.Mesh;

  private readonly oakMesh: THREE.InstancedMesh;
  private readonly pineMesh: THREE.InstancedMesh;
  private readonly birchMesh: THREE.InstancedMesh;

  private lastBldSig = '';
  private lastPropKey = '';
  private shrinePos: { x: number; y: number; z: number } | null = null;

  constructor(_grainTexture: THREE.Texture, isMobile = false) {
    this.mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
    });

    // GPU vertex-shader wind sway on forests -> 0.00ms CPU matrix work per frame!
    this.treeMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
    });
    this.treeMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.treeWindUniforms.uTime;
      shader.uniforms.uWindSpeed = this.treeWindUniforms.uWindSpeed;
      shader.uniforms.uWindDir = this.treeWindUniforms.uWindDir;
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
            float hMask = clamp(position.y * 0.48, 0.0, 1.0);
            float gust = sin(uTime * (1.25 + uWindSpeed * 0.85) + instPos.x * 0.55 + instPos.z * 0.42);
            float sway = (0.32 + gust * 0.68) * (0.045 + uWindSpeed * 0.065) * hMask * hMask;
            transformed.x += uWindDir.x * sway;
            transformed.z += uWindDir.y * sway;
          #endif`,
        );
    };

    this.glowWindowMat = new THREE.MeshBasicMaterial({
      color: 0xffd175,
      transparent: true,
      opacity: 0,
    });

    this.relicMat = new THREE.MeshBasicMaterial({
      color: 0xffe885,
    });

    this.wallPostTemplates = WALL_PALETTES.map((_, i) => buildWallPostGeo(i, false));
    this.wallBastionTemplates = WALL_PALETTES.map((_, i) => buildWallPostGeo(i, true));
    this.wallSpanTemplates = WALL_PALETTES.map((_, i) => buildWallSpanGeo(i));
    this.gateTierTemplates = WALL_PALETTES.map((_, i) => buildGateTierGeo(i));

    this.templates = {
      houseS1: buildHouseStage1(),
      houseS2: buildHouseStage2(),
      houseL1_0: buildHouseLevel12(0x4b5d6c, 0x3f5e78, false),
      houseL1_1: buildHouseLevel12(0xa5563e, 0x4e6c45, false),
      houseL1_2: buildHouseLevel12(0xc29e58, 0x7c4836, false),
      houseL2_0: buildHouseLevel12(0x4b5d6c, 0x3f5e78, true),
      houseL2_1: buildHouseLevel12(0xa5563e, 0x4e6c45, true),
      houseL2_2: buildHouseLevel12(0xc29e58, 0x7c4836, true),
      houseL3_0: buildHouseLevel3(0x465a6b, 0x3c5c75),
      houseL3_1: buildHouseLevel3(0x9e4e37, 0x4b6943),
      houseL3_2: buildHouseLevel3(0xb89049, 0x744432),
      houseL4_0: buildHouseLevel4(0x3b4f62),
      houseL4_1: buildHouseLevel4(0x8e3e2d),
      houseL4_2: buildHouseLevel4(0x4e5f70),
      townHall: buildTownHall(),
      shrine: buildShrine(),
      smithy: buildSmithy(),
      granary: buildGranary(),
      lumberYard: buildLumberYard(),
      marketBlue: buildMarketStall(0x42688e),
      marketRed: buildMarketStall(0xa0453e),
      mine: buildMineEntrance(),
      tribeTent: buildTribeTent(),
      tribeFire: buildTribeFire(),
      torchPost: buildTorchPostGeo(),
      stockCrate: buildStockpileCrate(),
      stockIron: buildStockpileIron(),
      rock: buildRockBoulder(),
      bush: buildBerryBush(),
      stump: buildStumpGeo(),
    };

    this.buildingsMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.buildingsMesh.castShadow = true;
    this.buildingsMesh.receiveShadow = true;
    this.buildingsMesh.frustumCulled = false;
    this.group.add(this.buildingsMesh);

    this.staticPropsMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.staticPropsMesh.castShadow = false;
    this.staticPropsMesh.receiveShadow = true;
    this.staticPropsMesh.frustumCulled = false;
    this.group.add(this.staticPropsMesh);

    this.windowGlowMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.28, 0.06), this.glowWindowMat, 64);
    this.windowGlowMesh.count = 0;
    this.windowGlowMesh.visible = false;
    this.windowGlowMesh.frustumCulled = false;
    this.group.add(this.windowGlowMesh);

    this.relicMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), this.relicMat);
    this.relicMesh.visible = false;
    this.group.add(this.relicMesh);

    const makeTreeInst = (geom: THREE.BufferGeometry, max: number): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(geom, this.treeMat, max);
      m.castShadow = !isMobile;
      m.receiveShadow = false;
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };

    this.oakMesh = makeTreeInst(buildOakTree(), isMobile ? 120 : 180);
    this.pineMesh = makeTreeInst(buildPineTree(), isMobile ? 110 : 160);
    this.birchMesh = makeTreeInst(buildBirchTree(), isMobile ? 90 : 120);
  }

  updateBuildings(
    snapshot: WorldSnapshot,
    nightLanternStrength: number,
    elapsedSec: number,
    heightSampler: (wx: number, wz: number) => number = (x, z) => sampleTerrainHeight(snapshot.seed, x, z),
  ): boolean {
    const seed = snapshot.seed;
    const editVer = getTerrainEditsVersion();
    const rainWetness = Math.max(0, (snapshot.weatherIntensity - 0.35) / 0.65);
    this.mat.color.copy(C_WHITE).lerp(C_RAIN_DIM, rainWetness * 0.2);

    let sig = `${seed}:e${editVer}:${snapshot.buildings.length}`;
    for (const b of snapshot.buildings) {
      sig += `|${b.id},${b.kind},${b.stage},${b.level},${Math.round(b.x * 2)},${Math.round(b.y * 2)},${Math.floor(b.stockQty / 20)}`;
    }

    let rebuilt = false;
    if (sig !== this.lastBldSig) {
      this.lastBldSig = sig;
      rebuilt = true;
      const batch: Array<{ geom: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
      let shrineFound: { x: number; y: number; z: number } | null = null;

      // Index all wall & gate cells on exact integer grid for continuous zero-gap curtain wall joining!
      const wallGrid = new Map<string, { kind: BuildingKind; tierIdx: number; x: number; y: number }>();
      for (const b of snapshot.buildings) {
        if (b.kind === BuildingKind.Palisade || b.kind === BuildingKind.Gate) {
          const gx = Math.round(b.x);
          const gz = Math.round(b.y);
          wallGrid.set(`${gx},${gz}`, {
            kind: b.kind,
            tierIdx: Math.max(0, Math.min(WALL_PALETTES.length - 1, b.level - 1)),
            x: gx,
            y: gz,
          });
        }
      }

      const pushGeo = (g: THREE.BufferGeometry | undefined, x: number, y: number, z: number, rotY = 0, scale = 1): void => {
        if (!g) return;
        DUMMY.position.set(x, y, z);
        DUMMY.rotation.set(0, rotY, 0);
        DUMMY.scale.setScalar(scale);
        DUMMY.updateMatrix();
        batch.push({ geom: g, matrix: DUMMY.matrix.clone() });
      };

      for (const b of snapshot.buildings) {
        const gy = heightSampler(b.x, b.y);

        if (b.kind === BuildingKind.Palisade) {
          const gx = Math.round(b.x);
          const gz = Math.round(b.y);
          const tierIdx = Math.max(0, Math.min(WALL_PALETTES.length - 1, b.level - 1));
          const hasE = wallGrid.has(`${gx + 1},${gz}`);
          const hasW = wallGrid.has(`${gx - 1},${gz}`);
          const hasS = wallGrid.has(`${gx},${gz + 1}`);
          const hasN = wallGrid.has(`${gx},${gz - 1}`);
          const deg = (hasE ? 1 : 0) + (hasW ? 1 : 0) + (hasS ? 1 : 0) + (hasN ? 1 : 0);
          const isStraight = (hasE && hasW && !hasN && !hasS) || (hasN && hasS && !hasE && !hasW);
          const isCornerBastion = !isStraight || deg !== 2;

          pushGeo(isCornerBastion ? this.wallBastionTemplates[tierIdx] : this.wallPostTemplates[tierIdx], gx, gy, gz, 0);

          // Emit ONE continuous span toward +X and +Z neighbors (avoids doubling geometry & seals 100% of gaps!)
          if (hasE) {
            const nb = wallGrid.get(`${gx + 1},${gz}`)!;
            const spanTier = Math.min(tierIdx, nb.tierIdx);
            const spanY = Math.min(gy, sampleTerrainHeight(seed, gx + 1, gz));
            pushGeo(this.wallSpanTemplates[spanTier], gx, spanY, gz, 0);
          }
          if (hasS) {
            const nb = wallGrid.get(`${gx},${gz + 1}`)!;
            const spanTier = Math.min(tierIdx, nb.tierIdx);
            const spanY = Math.min(gy, sampleTerrainHeight(seed, gx, gz + 1));
            pushGeo(this.wallSpanTemplates[spanTier], gx, spanY, gz, -Math.PI * 0.5);
          }
          continue;
        }

        if (b.kind === BuildingKind.Gate) {
          const gx = Math.round(b.x);
          const gz = Math.round(b.y);
          const tierIdx = Math.max(0, Math.min(WALL_PALETTES.length - 1, b.level - 1));
          const hasNS = wallGrid.has(`${gx},${gz - 1}`) || wallGrid.has(`${gx},${gz + 1}`);
          const hasEW = wallGrid.has(`${gx - 1},${gz}`) || wallGrid.has(`${gx + 1},${gz}`);
          const rotY = hasNS && !hasEW ? Math.PI * 0.5 : 0;
          pushGeo(this.gateTierTemplates[tierIdx], gx, gy, gz, rotY);
          continue;
        }

        let rotY = 0;
        if (b.kind === BuildingKind.MineEntrance) {
          rotY = Math.atan2(-b.x, -b.y);
        } else if (b.kind === BuildingKind.House) {
          rotY = ((b.id * 17) % 4) * 0.14 - 0.21;
        }

        if (b.kind === BuildingKind.House) {
          if (b.stage <= 1) pushGeo(this.templates.houseS1, b.x, gy, b.y, rotY);
          else if (b.stage === 2) pushGeo(this.templates.houseS2, b.x, gy, b.y, rotY);
          else {
            const v = b.variant % 3;
            const lvl = Math.max(1, Math.min(4, b.level));
            pushGeo(this.templates[`houseL${lvl}_${v}`], b.x, gy, b.y, rotY);
          }
        } else if (b.kind === BuildingKind.TownHall) {
          pushGeo(this.templates.townHall, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Shrine) {
          pushGeo(this.templates.shrine, b.x, gy, b.y, 0);
          shrineFound = { x: b.x, y: gy, z: b.y };
        } else if (b.kind === BuildingKind.Smithy) {
          pushGeo(this.templates.smithy, b.x, gy, b.y, 0);
          const piles = Math.min(4, Math.ceil(b.stockQty / 4));
          for (let i = 0; i < piles; i++) {
            pushGeo(this.templates.stockIron, b.x + 0.96 + (i % 2) * 0.34, gy + Math.floor(i / 2) * 0.16, b.y + 0.42, i * 0.4);
          }
        } else if (b.kind === BuildingKind.Granary) {
          pushGeo(this.templates.granary, b.x, gy, b.y, 0);
          const crates = Math.min(6, Math.ceil(b.stockQty / 10));
          for (let i = 0; i < crates; i++) {
            pushGeo(this.templates.stockCrate, b.x - 0.68 + (i % 3) * 0.34, gy + Math.floor(i / 3) * 0.24, b.y + 0.92, i * 0.2);
          }
        } else if (b.kind === BuildingKind.LumberYard) {
          pushGeo(this.templates.lumberYard, b.x, gy, b.y, 0);
          const crates = Math.min(5, Math.ceil(b.stockQty / 12));
          for (let i = 0; i < crates; i++) {
            pushGeo(this.templates.stockCrate, b.x - 0.72 + (i % 3) * 0.36, gy + Math.floor(i / 3) * 0.24, b.y + 0.88, 0.15, 1.05);
          }
        } else if (b.kind === BuildingKind.MarketStall) {
          pushGeo(b.variant % 2 === 0 ? this.templates.marketBlue : this.templates.marketRed, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.MineEntrance) {
          pushGeo(this.templates.mine, b.x, gy, b.y, rotY);
        } else if (b.kind === BuildingKind.TribeTent) {
          pushGeo(this.templates.tribeTent, b.x, gy, b.y, (b.id * 1.3) % (Math.PI * 2));
        } else if (b.kind === BuildingKind.TribeFire) {
          pushGeo(this.templates.tribeFire, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.TorchPost) {
          pushGeo(this.templates.torchPost, b.x, gy, b.y, (b.id * 1.1) % (Math.PI * 2));
        }
      }

      this.shrinePos = shrineFound;
      this.buildingsMesh.geometry.dispose();
      this.buildingsMesh.geometry = bakeBatchedMesh(batch);
    }

    if (this.shrinePos) {
      this.relicMesh.visible = true;
      this.relicMesh.position.set(
        this.shrinePos.x,
        this.shrinePos.y + 1.44 + Math.sin(elapsedSec * 2.4) * 0.08,
        this.shrinePos.z,
      );
      this.relicMesh.rotation.set(elapsedSec * 0.6, elapsedSec * 1.15, 0);
    } else {
      this.relicMesh.visible = false;
    }

    // Warm glowing amber windows on occupied homes at dusk/night
    let winCount = 0;
    if (nightLanternStrength > 0.04) {
      for (const b of snapshot.buildings) {
        if (b.kind === BuildingKind.House && b.stage >= 3 && b.occupants > 0 && winCount < 64) {
          const gy = heightSampler(b.x, b.y);
          const rotY = ((b.id * 17) % 4) * 0.14 - 0.21;
          const cosR = Math.cos(rotY);
          const sinR = Math.sin(rotY);
          const lx = b.level >= 3 ? 0.42 : 0.30;
          const ly = b.level >= 3 ? 1.68 : 0.78;
          const lz = b.level >= 3 ? 0.84 : 0.66;
          DUMMY.position.set(b.x + lx * cosR + lz * sinR, gy + ly, b.y - lx * sinR + lz * cosR);
          DUMMY.rotation.set(0, rotY, 0);
          DUMMY.scale.setScalar(1);
          DUMMY.updateMatrix();
          this.windowGlowMesh.setMatrixAt(winCount++, DUMMY.matrix);
        }
      }
    }
    this.glowWindowMat.opacity = nightLanternStrength * 0.94;
    this.windowGlowMesh.count = winCount;
    this.windowGlowMesh.visible = winCount > 0;
    if (winCount > 0) this.windowGlowMesh.instanceMatrix.needsUpdate = true;
    return rebuilt;
  }

  updateNatureProps(
    chunks: ChunkManager,
    snapshot: WorldSnapshot,
    minWx: number,
    maxWx: number,
    minWz: number,
    maxWz: number,
    elapsedSec: number,
    heightSampler: (wx: number, wz: number) => number = (x, z) => sampleTerrainHeight(snapshot.seed, x, z),
  ): boolean {
    this.treeWindUniforms.uTime.value = elapsedSec;
    this.treeWindUniforms.uWindSpeed.value = snapshot.windSpeed;
    this.treeWindUniforms.uWindDir.value.set(Math.cos(snapshot.windAngle), Math.sin(snapshot.windAngle));

    const seed = snapshot.seed;
    const editVer = getTerrainEditsVersion();
    const snapKey = `${seed}:e${editVer}:${Math.floor(minWx / 6)},${Math.ceil(maxWx / 6)},${Math.floor(minWz / 6)},${Math.ceil(maxWz / 6)}:${snapshot.buildings.length}`;
    if (snapKey === this.lastPropKey) return false;
    this.lastPropKey = snapKey;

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

    const staticBatch: Array<{ geom: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    let oakC = 0;
    let pineC = 0;
    let birchC = 0;
    const maxOak = this.oakMesh.instanceMatrix.count;
    const maxPine = this.pineMesh.instanceMatrix.count;
    const maxBirch = this.birchMesh.instanceMatrix.count;

    const minCx = tileToChunk(minWx);
    const maxCx = tileToChunk(maxWx);
    const minCz = tileToChunk(minWz);
    const maxCz = tileToChunk(maxWz);

    for (let cy = minCz; cy <= maxCz; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const ch = chunks.getChunk(cx, cy, 0);
        const baseX = cx * 16;
        const baseZ = cy * 16;
        for (let ly = 0; ly < 16; ly++) {
          const wz = baseZ + ly;
          if (wz < minWz || wz > maxWz) continue;
          for (let lx = 0; lx < 16; lx++) {
            const wx = baseX + lx;
            if (wx < minWx || wx > maxWx) continue;
            const idx = ly * 16 + lx;
            const kind = (ch.props[idx] ?? 0) as PropKind;
            if (kind === PropKind.None) continue;
            const charges = ch.propCharges[idx] ?? 0;
            if (charges === 0 && kind !== PropKind.RockOutcrop && kind !== PropKind.Stump) continue;
            if (bldCells.has(((wx + 1024) << 12) | (wz + 1024))) continue;

            const v = ch.propVariant[idx] ?? 0;
            const px = wx + 0.5 + ((v & 1) - 0.5) * 0.24;
            const pz = wz + 0.5 + (((v >> 1) & 1) - 0.5) * 0.24;
            const py = heightSampler(px, pz);
            const rotY = v * 1.57 + ((wx * 13 + wz * 29) & 7) * 0.35;

            if (kind === PropKind.OakTree || kind === PropKind.PineTree || kind === PropKind.BirchTree) {
              DUMMY.position.set(px, py - 0.04, pz);
              DUMMY.rotation.set(0, rotY, 0);
              DUMMY.scale.setScalar(0.88 + v * 0.11);
              DUMMY.updateMatrix();
              if (kind === PropKind.OakTree && oakC < maxOak) {
                this.oakMesh.setMatrixAt(oakC++, DUMMY.matrix);
              } else if (kind === PropKind.PineTree && pineC < maxPine) {
                this.pineMesh.setMatrixAt(pineC++, DUMMY.matrix);
              } else if (kind === PropKind.BirchTree && birchC < maxBirch) {
                this.birchMesh.setMatrixAt(birchC++, DUMMY.matrix);
              }
            } else {
              const tplKey =
                kind === PropKind.RockOutcrop ? 'rock' : kind === PropKind.BerryBush ? 'bush' : 'stump';
              const g = this.templates[tplKey];
              if (g) {
                DUMMY.position.set(px, py - 0.04, pz);
                DUMMY.rotation.set(0, rotY, 0);
                DUMMY.scale.setScalar(kind === PropKind.RockOutcrop ? 0.85 + v * 0.14 : 0.95);
                DUMMY.updateMatrix();
                staticBatch.push({ geom: g, matrix: DUMMY.matrix.clone() });
              }
            }
          }
        }
      }
    }

    this.staticPropsMesh.geometry.dispose();
    this.staticPropsMesh.geometry = bakeBatchedMesh(staticBatch);
    this.staticPropsMesh.visible = staticBatch.length > 0;

    this.oakMesh.count = oakC;
    this.oakMesh.visible = oakC > 0;
    if (oakC > 0) this.oakMesh.instanceMatrix.needsUpdate = true;

    this.pineMesh.count = pineC;
    this.pineMesh.visible = pineC > 0;
    if (pineC > 0) this.pineMesh.instanceMatrix.needsUpdate = true;

    this.birchMesh.count = birchC;
    this.birchMesh.visible = birchC > 0;
    if (birchC > 0) this.birchMesh.instanceMatrix.needsUpdate = true;
    return true;
  }
}
