import * as THREE from 'three';
import { BuildingKind, PropKind } from '../core/constants.ts';
import type { WorldSnapshot } from '../core/types.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import { tileToChunk } from '../world/chunkGenerator.ts';
import { riverSignedDistance } from '../world/noise.ts';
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
  // Premium Stepped Voxel Gable Roof (Stonehearth / Hytale crisp layered roof blocks!)
  const parts: ColoredPart[] = [];
  const steps = 5;
  const stepH = ridgeHeight / steps;
  const fullDepth = depth + 0.28;
  const innerDepth = Math.max(0.24, depth - 0.16);
  const darkRoof = new THREE.Color(roofColor).multiplyScalar(0.88).getHex();

  for (let s = 0; s < steps; s++) {
    const t = s / steps;
    const spanW = (width + 0.28) * (1 - t * 0.84);
    const y = baseY + s * stepH + stepH * 0.5;
    const col = s % 2 === 0 ? roofColor : darkRoof;

    // Stepped voxel roof layer
    parts.push({
      geometry: new THREE.BoxGeometry(spanW, stepH + 0.02, fullDepth),
      color: col,
      position: [0, y, 0],
    });

    // Recessed stepped gable wall fill on lower layers
    if (s < steps - 1) {
      const innerW = Math.max(0.24, spanW - 0.34);
      parts.push({
        geometry: new THREE.BoxGeometry(innerW, stepH + 0.02, innerDepth + 0.08),
        color: gableWallColor,
        position: [0, y - 0.02, 0],
      });
    }
  }

  // Crisp timber ridge crest beam along the top peak
  parts.push({
    geometry: new THREE.BoxGeometry(0.18, 0.14, fullDepth + 0.10),
    color: trimColor,
    position: [0, baseY + ridgeHeight + 0.06, 0],
  });

  return parts;
}

function createHouseInteriorParts(wScale: number, floorY: number): ColoredPart[] {
  // Visible handcrafted 3D voxel interior: plank floor, bed, oak table, 2 chairs & stone oven/hearth!
  const s = wScale;
  return [
    // Warm plank interior floor deck
    { geometry: new THREE.BoxGeometry(1.30 * s, 0.06, 1.12 * s), color: 0x8f6b43, position: [0, floorY, 0] },
    // Woven hearth rug in center
    { geometry: new THREE.BoxGeometry(0.46 * s, 0.02, 0.36 * s), color: 0x9c463c, position: [-0.04 * s, floorY + 0.035, 0.08 * s] },
    // Cozy Medieval Bed (back-left): oak frame, cream pillow, crimson quilt
    { geometry: new THREE.BoxGeometry(0.42 * s, 0.16, 0.56 * s), color: 0x5c3e24, position: [-0.38 * s, floorY + 0.11, -0.22 * s] },
    { geometry: new THREE.BoxGeometry(0.36 * s, 0.10, 0.38 * s), color: 0xb4483f, position: [-0.38 * s, floorY + 0.22, -0.15 * s] },
    { geometry: new THREE.BoxGeometry(0.32 * s, 0.09, 0.14 * s), color: 0xf4ece0, position: [-0.38 * s, floorY + 0.23, -0.40 * s] },
    // Oak Dining Table + bread loaf & wine chalice (center)
    { geometry: new THREE.BoxGeometry(0.38 * s, 0.06, 0.28 * s), color: 0x7c5634, position: [-0.02 * s, floorY + 0.28, 0.14 * s] },
    { geometry: new THREE.BoxGeometry(0.06, 0.24, 0.06), color: 0x563920, position: [-0.16 * s, floorY + 0.14, 0.14 * s] },
    { geometry: new THREE.BoxGeometry(0.06, 0.24, 0.06), color: 0x563920, position: [0.12 * s, floorY + 0.14, 0.14 * s] },
    { geometry: new THREE.BoxGeometry(0.11, 0.07, 0.08), color: 0xdca84c, position: [-0.06 * s, floorY + 0.34, 0.14 * s] },
    { geometry: new THREE.BoxGeometry(0.05, 0.09, 0.05), color: 0xe6bf4f, position: [0.07 * s, floorY + 0.35, 0.12 * s] },
    // 2 Wooden Dining Chairs flanking the table
    { geometry: new THREE.BoxGeometry(0.15, 0.14, 0.15), color: 0x694728, position: [-0.28 * s, floorY + 0.10, 0.18 * s] },
    { geometry: new THREE.BoxGeometry(0.04, 0.26, 0.15), color: 0x5a3c22, position: [-0.34 * s, floorY + 0.22, 0.18 * s] },
    { geometry: new THREE.BoxGeometry(0.15, 0.14, 0.15), color: 0x694728, position: [0.24 * s, floorY + 0.10, 0.18 * s] },
    { geometry: new THREE.BoxGeometry(0.04, 0.26, 0.15), color: 0x5a3c22, position: [0.30 * s, floorY + 0.22, 0.18 * s] },
    // Stone Brick Hearth / Baking Oven (back-right) with glowing ember firebox!
    { geometry: new THREE.BoxGeometry(0.42 * s, 0.62, 0.36 * s), color: 0x736f68, position: [0.38 * s, floorY + 0.34, -0.32 * s] },
    { geometry: new THREE.BoxGeometry(0.24 * s, 0.22, 0.10), color: 0x261a14, position: [0.38 * s, floorY + 0.22, -0.14 * s] },
    { geometry: new THREE.BoxGeometry(0.18 * s, 0.08, 0.12), color: 0xff8028, position: [0.38 * s, floorY + 0.16, -0.15 * s] },
    { geometry: new THREE.BoxGeometry(0.46 * s, 0.07, 0.40 * s), color: 0x5c5852, position: [0.38 * s, floorY + 0.67, -0.32 * s] },
  ];
}

/** Stage 0: Stone foundation & stacked construction blocks ready for block-by-block building */
function buildHouseStage0(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.54, 0.20, 1.38), color: 0x868178, position: [0, 0.10, 0] },
    { geometry: new THREE.BoxGeometry(1.40, 0.06, 1.24), color: 0x8f6b43, position: [0, 0.23, 0] },
    // Stacked waiting timber planks & dressed stone blocks on the foundation
    { geometry: new THREE.BoxGeometry(0.68, 0.12, 0.16), color: 0x9c7246, position: [-0.28, 0.32, 0.18], rotation: [0, 0.12, 0] },
    { geometry: new THREE.BoxGeometry(0.64, 0.12, 0.16), color: 0x865f38, position: [-0.26, 0.44, 0.16], rotation: [0, -0.08, 0] },
    { geometry: new THREE.BoxGeometry(0.32, 0.22, 0.28), color: 0x999389, position: [0.38, 0.36, -0.22] },
    { geometry: new THREE.BoxGeometry(0.26, 0.20, 0.24), color: 0x7c7870, position: [0.36, 0.56, -0.22] },
  ];
  for (const sx of [-0.66, 0.66]) {
    for (const sz of [-0.58, 0.58]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.12, 0.52, 0.12), color: 0x5c422c, position: [sx, 0.46, sz] });
    }
  }
  return mergeColoredGeometries(parts);
}

/** Stage 1: Lower half-walls raised with FULLY VISIBLE interior Bed, Table, Chairs & Stone Oven! */
function buildHouseStage1(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.54, 0.24, 1.38), color: 0x868178, position: [0, 0.12, 0] },
    ...createHouseInteriorParts(1.0, 0.25),
    // Lower half-height walls (back, left, right, partial front leaving open doorway!)
    { geometry: new THREE.BoxGeometry(1.42, 0.44, 0.10), color: 0xe2d4bc, position: [0, 0.46, -0.58] },
    { geometry: new THREE.BoxGeometry(0.10, 0.44, 1.24), color: 0xe2d4bc, position: [-0.66, 0.46, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.44, 1.24), color: 0xe2d4bc, position: [0.66, 0.46, 0] },
    { geometry: new THREE.BoxGeometry(0.76, 0.44, 0.10), color: 0xe2d4bc, position: [0.32, 0.46, 0.58] },
    { geometry: new THREE.BoxGeometry(0.24, 0.44, 0.10), color: 0xe2d4bc, position: [-0.58, 0.46, 0.58] },
  ];
  for (const sx of [-0.66, 0.66]) {
    for (const sz of [-0.58, 0.58]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.11, 0.96, 0.11), color: 0x543b24, position: [sx, 0.72, sz] });
    }
  }
  return mergeColoredGeometries(parts);
}

/** Stage 2: Full framed walls with open doorway, window cutouts & roof rafters (interior visible inside!) */
function buildHouseStage2(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.56, 0.26, 1.40), color: 0x858077, position: [0, 0.13, 0] },
    ...createHouseInteriorParts(1.0, 0.27),
    // Back solid wall
    { geometry: new THREE.BoxGeometry(1.44, 0.90, 0.10), color: 0xe4d6be, position: [0, 0.72, -0.58] },
    // Left wall with window cutout
    { geometry: new THREE.BoxGeometry(0.10, 0.34, 1.24), color: 0xe4d6be, position: [-0.68, 0.44, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.22, 1.24), color: 0xe4d6be, position: [-0.68, 1.06, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.36, 0.36), color: 0xe4d6be, position: [-0.68, 0.78, -0.44] },
    { geometry: new THREE.BoxGeometry(0.10, 0.36, 0.36), color: 0xe4d6be, position: [-0.68, 0.78, 0.44] },
    // Right wall with window cutout
    { geometry: new THREE.BoxGeometry(0.10, 0.34, 1.24), color: 0xe4d6be, position: [0.68, 0.44, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.22, 1.24), color: 0xe4d6be, position: [0.68, 1.06, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.36, 0.36), color: 0xe4d6be, position: [0.68, 0.78, -0.44] },
    { geometry: new THREE.BoxGeometry(0.10, 0.36, 0.36), color: 0xe4d6be, position: [0.68, 0.78, 0.44] },
    // Front wall framing open doorway + front window opening
    { geometry: new THREE.BoxGeometry(0.24, 0.90, 0.10), color: 0xe4d6be, position: [-0.58, 0.72, 0.58] },
    { geometry: new THREE.BoxGeometry(0.38, 0.24, 0.10), color: 0xe4d6be, position: [-0.28, 1.05, 0.58] },
    { geometry: new THREE.BoxGeometry(0.24, 0.90, 0.10), color: 0xe4d6be, position: [0.02, 0.72, 0.58] },
    { geometry: new THREE.BoxGeometry(0.46, 0.34, 0.10), color: 0xe4d6be, position: [0.36, 0.44, 0.58] },
    { geometry: new THREE.BoxGeometry(0.46, 0.22, 0.10), color: 0xe4d6be, position: [0.36, 1.06, 0.58] },
    { geometry: new THREE.BoxGeometry(0.18, 0.90, 0.10), color: 0xe4d6be, position: [0.62, 0.72, 0.58] },
    // Top timber wall plate
    { geometry: new THREE.BoxGeometry(1.48, 0.09, 1.30), color: 0x4f3824, position: [0, 1.18, 0] },
  ];
  for (const sx of [-0.68, 0.68]) {
    for (const sz of [-0.58, 0.58]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.11, 0.94, 0.11), color: 0x4f3824, position: [sx, 0.72, sz] });
    }
  }
  for (const rz of [-0.48, 0, 0.48]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.95, 0.07, 0.08), color: 0x7b5a3c, position: [-0.34, 1.46, rz], rotation: [0, 0, 0.68] });
    parts.push({ geometry: new THREE.BoxGeometry(0.95, 0.07, 0.08), color: 0x7b5a3c, position: [0.34, 1.46, rz], rotation: [0, 0, -0.68] });
  }
  return mergeColoredGeometries(parts);
}

/** Level 1 & 2 Medieval Cottage / Half-Timbered House with REAL Open Window & Doorway Interiors! */
function buildHouseLevel12(roofColor: number, shutterColor: number, upgraded: boolean): THREE.BufferGeometry {
  const s = upgraded ? 1.14 : 1.0;
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.58 * s, 0.26, 1.42 * s), color: 0x868178, position: [0, 0.13, 0] },
    { geometry: new THREE.BoxGeometry(1.64 * s, 0.08, 1.48 * s), color: 0x6d6961, position: [0, 0.04, 0] },
    // Real handcrafted interior visible through open windows & recessed doorway!
    ...createHouseInteriorParts(s, 0.27),
    // Back solid wall
    { geometry: new THREE.BoxGeometry(1.44 * s, 0.92, 0.10), color: 0xe6d9c3, position: [0, 0.74, -0.60 * s] },
    // Left wall with real open window cutout
    { geometry: new THREE.BoxGeometry(0.10, 0.34, 1.24 * s), color: 0xe6d9c3, position: [-0.69 * s, 0.45, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.22, 1.24 * s), color: 0xe6d9c3, position: [-0.69 * s, 1.09, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.38, 0.38 * s), color: 0xe6d9c3, position: [-0.69 * s, 0.80, -0.43 * s] },
    { geometry: new THREE.BoxGeometry(0.10, 0.38, 0.38 * s), color: 0xe6d9c3, position: [-0.69 * s, 0.80, 0.43 * s] },
    // Right wall with real open window cutout
    { geometry: new THREE.BoxGeometry(0.10, 0.34, 1.24 * s), color: 0xe6d9c3, position: [0.69 * s, 0.45, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.22, 1.24 * s), color: 0xe6d9c3, position: [0.69 * s, 1.09, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.38, 0.38 * s), color: 0xe6d9c3, position: [0.69 * s, 0.80, -0.43 * s] },
    { geometry: new THREE.BoxGeometry(0.10, 0.38, 0.38 * s), color: 0xe6d9c3, position: [0.69 * s, 0.80, 0.43 * s] },
    // Front wall with recessed ajar oak door + open shuttered window peering straight into the table & oven!
    { geometry: new THREE.BoxGeometry(0.24 * s, 0.92, 0.10), color: 0xe6d9c3, position: [-0.59 * s, 0.74, 0.60 * s] },
    { geometry: new THREE.BoxGeometry(0.40 * s, 0.24, 0.10), color: 0xe6d9c3, position: [-0.28 * s, 1.08, 0.60 * s] },
    { geometry: new THREE.BoxGeometry(0.22 * s, 0.92, 0.10), color: 0xe6d9c3, position: [0.02 * s, 0.74, 0.60 * s] },
    { geometry: new THREE.BoxGeometry(0.44 * s, 0.34, 0.10), color: 0xe6d9c3, position: [0.34 * s, 0.45, 0.60 * s] },
    { geometry: new THREE.BoxGeometry(0.44 * s, 0.22, 0.10), color: 0xe6d9c3, position: [0.34 * s, 1.09, 0.60 * s] },
    { geometry: new THREE.BoxGeometry(0.18 * s, 0.92, 0.10), color: 0xe6d9c3, position: [0.62 * s, 0.74, 0.60 * s] },
    // Top & bottom timber plates
    { geometry: new THREE.BoxGeometry(1.50 * s, 0.08, 1.32 * s), color: 0x4c3522, position: [0, 0.30, 0] },
    { geometry: new THREE.BoxGeometry(1.50 * s, 0.09, 1.32 * s), color: 0x4c3522, position: [0, 1.19, 0] },
    // Ajar oak door swung slightly open + stone front step!
    { geometry: new THREE.BoxGeometry(0.32, 0.64, 0.06), color: 0x6a492e, position: [-0.42 * s, 0.60, 0.56 * s], rotation: [0, 0.55, 0] },
    { geometry: new THREE.BoxGeometry(0.46, 0.10, 0.22), color: 0x999389, position: [-0.28 * s, 0.06, 0.74 * s] },
    // Wooden shutters & blooming window flowerbox framing the open front window
    { geometry: new THREE.BoxGeometry(0.08, 0.34, 0.08), color: shutterColor, position: [0.11 * s, 0.79, 0.64 * s] },
    { geometry: new THREE.BoxGeometry(0.08, 0.34, 0.08), color: shutterColor, position: [0.55 * s, 0.79, 0.64 * s] },
    { geometry: new THREE.BoxGeometry(0.44, 0.11, 0.14), color: 0x67482d, position: [0.33 * s, 0.57, 0.68 * s] },
    { geometry: new THREE.BoxGeometry(0.10, 0.09, 0.09), color: 0x528044, position: [0.24 * s, 0.65, 0.69 * s] },
    { geometry: new THREE.BoxGeometry(0.09, 0.09, 0.09), color: 0xc94f4a, position: [0.33 * s, 0.66, 0.69 * s] },
    { geometry: new THREE.BoxGeometry(0.09, 0.09, 0.09), color: 0xe6b94c, position: [0.42 * s, 0.65, 0.69 * s] },
    // Stone chimney aligned right above the interior baking oven!
    { geometry: new THREE.BoxGeometry(0.28, 0.98, 0.28), color: 0x77726b, position: [0.40 * s, 1.72, -0.32 * s] },
    { geometry: new THREE.BoxGeometry(0.34, 0.09, 0.34), color: 0x5f5b55, position: [0.40 * s, 2.22, -0.32 * s] },
  ];

  for (const sx of [-0.70 * s, 0.02, 0.70 * s]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.09, 0.92, 0.09), color: 0x4c3522, position: [sx, 0.74, 0.61 * s] });
    parts.push({ geometry: new THREE.BoxGeometry(0.09, 0.92, 0.09), color: 0x4c3522, position: [sx, 0.74, -0.61 * s] });
  }

  if (upgraded) {
    // Side stone porch awning + bench overhang for Level 2 Wealthy House!
    parts.push({ geometry: new THREE.BoxGeometry(0.62, 0.08, 0.44), color: roofColor, position: [-0.28 * s, 0.98, 0.80 * s], rotation: [0.22, 0, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(0.08, 0.88, 0.08), color: 0x4c3522, position: [-0.54 * s, 0.50, 0.94 * s] });
    parts.push({ geometry: new THREE.BoxGeometry(0.08, 0.88, 0.08), color: 0x4c3522, position: [-0.02 * s, 0.50, 0.94 * s] });
  }

  parts.push(...createGableRoofParts(1.68 * s, 1.46 * s, 1.21, 0.80, roofColor, 0x46311f, 0xdfd1b8));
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

function buildTownHallLevel1(): THREE.BufferGeometry {
  // Level 1: Pure Voxel Campamento Pionero — stone campfire ring, stepped voxel command tent, crates & Banner!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.65, 0.10, 2.55), color: 0x9b825f, position: [0, 0.05, 0] },
    // Stepped voxel pioneer command tent
    { geometry: new THREE.BoxGeometry(1.56, 0.72, 1.16), color: 0xe7dcc6, position: [-0.25, 0.44, -0.55] },
    { geometry: new THREE.BoxGeometry(1.70, 0.24, 1.32), color: 0x3f6185, position: [-0.25, 0.90, -0.55] },
    { geometry: new THREE.BoxGeometry(1.26, 0.24, 0.98), color: 0x355373, position: [-0.25, 1.14, -0.55] },
    { geometry: new THREE.BoxGeometry(0.76, 0.22, 0.60), color: 0x4b7096, position: [-0.25, 1.36, -0.55] },
    { geometry: new THREE.BoxGeometry(0.42, 0.60, 0.12), color: 0x3b2c20, position: [-0.25, 0.36, 0.02] },
    // Stacked starter supply crates & oak barrel
    { geometry: new THREE.BoxGeometry(0.38, 0.32, 0.38), color: 0x9c7246, position: [0.95, 0.22, -0.45] },
    { geometry: new THREE.BoxGeometry(0.32, 0.28, 0.32), color: 0xb68b58, position: [0.95, 0.50, -0.45] },
    { geometry: new THREE.BoxGeometry(0.30, 0.38, 0.30), color: 0x6f4b2c, position: [1.08, 0.24, 0.08] },
    // Royal Pioneer Standard Flagpole + Crimson & Gold Valdecuervo Banner
    { geometry: new THREE.BoxGeometry(0.08, 2.35, 0.08), color: 0x563c24, position: [0.85, 1.20, -0.85] },
    { geometry: new THREE.BoxGeometry(0.68, 0.42, 0.05), color: 0x9e3430, position: [1.20, 2.04, -0.85] },
    { geometry: new THREE.BoxGeometry(0.22, 0.22, 0.07), color: 0xf2c54b, position: [1.18, 2.04, -0.85] },
  ];
  // Voxel stone hearth campfire circle at front-center
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    parts.push({ geometry: new THREE.BoxGeometry(0.18, 0.16, 0.18), color: 0x76726a, position: [0.15 + Math.cos(a) * 0.38, 0.12, 0.65 + Math.sin(a) * 0.38] });
  }
  parts.push({ geometry: new THREE.BoxGeometry(0.46, 0.10, 0.12), color: 0x452d1b, position: [0.15, 0.14, 0.65] });
  parts.push({ geometry: new THREE.BoxGeometry(0.12, 0.10, 0.46), color: 0x452d1b, position: [0.15, 0.16, 0.65] });
  return mergeColoredGeometries(parts);
}

function buildTownHallLevel2(): THREE.BufferGeometry {
  // Level 2: Concejo de Madera — warm half-timbered guild hall with porch & blue banners!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.22, 0.28, 1.78), color: 0x858077, position: [0, 0.14, 0] },
    { geometry: new THREE.BoxGeometry(2.04, 1.12, 1.56), color: 0xe6dac4, position: [0, 0.84, 0] },
    { geometry: new THREE.BoxGeometry(2.12, 0.10, 1.64), color: 0x4f3822, position: [0, 1.38, 0] },
    { geometry: new THREE.BoxGeometry(0.56, 0.74, 0.12), color: 0x6b492b, position: [0, 0.64, 0.79] },
    { geometry: new THREE.BoxGeometry(0.84, 0.12, 0.32), color: 0x999389, position: [0, 0.07, 0.98] },
    { geometry: new THREE.BoxGeometry(0.22, 0.50, 0.06), color: 0x3b638f, position: [-0.62, 0.92, 0.82] },
    { geometry: new THREE.BoxGeometry(0.22, 0.50, 0.06), color: 0x3b638f, position: [0.62, 0.92, 0.82] },
  ];
  for (const sx of [-0.98, -0.36, 0.36, 0.98]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.10, 1.12, 0.10), color: 0x4f3822, position: [sx, 0.84, 0.78] });
    parts.push({ geometry: new THREE.BoxGeometry(0.10, 1.12, 0.10), color: 0x4f3822, position: [sx, 0.84, -0.78] });
  }
  parts.push(...createGableRoofParts(2.32, 1.76, 1.42, 0.88, 0x9a513b, 0x3e2a19, 0xe0d3bb));
  return mergeColoredGeometries(parts);
}

function buildTownHallLevel4(): THREE.BufferGeometry {
  // Level 4: Ciudadela Real — monumental limestone keep with twin corner spires, royal dome & golden banners!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.96, 0.36, 2.34), color: 0x77736b, position: [0, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(2.68, 1.52, 2.02), color: 0xd8d0c1, position: [0, 1.10, 0] },
    { geometry: new THREE.BoxGeometry(2.78, 0.14, 2.12), color: 0xdba937, position: [0, 1.88, 0] },
    // Grand oak & iron arched gates + stone stairway
    { geometry: new THREE.BoxGeometry(0.76, 1.02, 0.16), color: 0x573920, position: [0, 0.84, 1.02] },
    { geometry: new THREE.BoxGeometry(1.16, 0.16, 0.42), color: 0xa49e93, position: [0, 0.10, 1.24] },
    // Royal crimson banners
    { geometry: new THREE.BoxGeometry(0.28, 0.74, 0.06), color: 0x9c2f2d, position: [-0.82, 1.18, 1.06] },
    { geometry: new THREE.BoxGeometry(0.28, 0.74, 0.06), color: 0x9c2f2d, position: [0.82, 1.18, 1.06] },
    // Twin corner stone turrets with royal slate & gold spires
    { geometry: new THREE.CylinderGeometry(0.42, 0.46, 3.25, 8), color: 0xbcb5a8, position: [-1.26, 1.66, 0.88] },
    { geometry: new THREE.ConeGeometry(0.56, 1.08, 8), color: 0x3b536b, position: [-1.26, 3.74, 0.88], flatNormals: true },
    { geometry: new THREE.OctahedronGeometry(0.13, 0), color: 0xffd55c, position: [-1.26, 4.35, 0.88] },
    { geometry: new THREE.CylinderGeometry(0.42, 0.46, 3.25, 8), color: 0xbcb5a8, position: [1.26, 1.66, 0.88] },
    { geometry: new THREE.ConeGeometry(0.56, 1.08, 8), color: 0x3b536b, position: [1.26, 3.74, 0.88], flatNormals: true },
    { geometry: new THREE.OctahedronGeometry(0.13, 0), color: 0xffd55c, position: [1.26, 4.35, 0.88] },
    // Central Royal Clock Belfry Spire
    { geometry: new THREE.BoxGeometry(0.92, 1.22, 0.92), color: 0xcfc7b8, position: [0, 3.28, 0] },
    { geometry: new THREE.ConeGeometry(0.74, 1.05, 4), color: 0x8e332d, position: [0, 4.36, 0], rotation: [0, Math.PI * 0.25, 0], flatNormals: true },
    { geometry: new THREE.CylinderGeometry(0.22, 0.22, 0.09, 10), color: 0xf7cf56, position: [0, 3.38, 0.48], rotation: [Math.PI * 0.5, 0, 0] },
  ];
  parts.push(...createGableRoofParts(2.86, 2.20, 1.92, 1.12, 0x3d546a, 0xd8a83e, 0xe4dccb));
  return mergeColoredGeometries(parts);
}

function buildWheatFarmStage(stage: 0 | 1 | 2 | 3): THREE.BufferGeometry {
  // Progressive 4-stage real farming plot: plowed earth -> watered sprouts -> green stalks -> golden harvest!
  const soilColor = stage === 0 ? 0x6b4e33 : stage === 1 ? 0x493524 : 0x5a422b;
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.45, 0.08, 2.15), color: soilColor, position: [0, 0.04, 0] },
    // Corner fence posts & rustic side rails
    { geometry: new THREE.BoxGeometry(0.09, 0.44, 0.09), color: 0x62452b, position: [-1.22, 0.22, -1.06] },
    { geometry: new THREE.BoxGeometry(0.09, 0.44, 0.09), color: 0x62452b, position: [1.22, 0.22, -1.06] },
    { geometry: new THREE.BoxGeometry(0.09, 0.44, 0.09), color: 0x62452b, position: [-1.22, 0.22, 1.06] },
    { geometry: new THREE.BoxGeometry(0.09, 0.44, 0.09), color: 0x62452b, position: [1.22, 0.22, 1.06] },
    { geometry: new THREE.BoxGeometry(2.48, 0.06, 0.06), color: 0x7b5838, position: [0, 0.34, -1.06] },
    { geometry: new THREE.BoxGeometry(0.06, 0.06, 2.16), color: 0x7b5838, position: [-1.22, 0.34, 0] },
    { geometry: new THREE.BoxGeometry(0.06, 0.06, 2.16), color: 0x7b5838, position: [1.22, 0.34, 0] },
    // Rustic wooden scarecrow
    { geometry: new THREE.BoxGeometry(0.07, 1.02, 0.07), color: 0x5c4028, position: [-0.84, 0.54, -0.70] },
    { geometry: new THREE.BoxGeometry(0.56, 0.06, 0.06), color: 0x5c4028, position: [-0.84, 0.78, -0.70] },
    { geometry: new THREE.BoxGeometry(0.22, 0.28, 0.14), color: 0x8f4338, position: [-0.84, 0.72, -0.70] },
    { geometry: new THREE.BoxGeometry(0.18, 0.18, 0.18), color: 0xd9b366, position: [-0.84, 0.96, -0.70] },
    { geometry: new THREE.BoxGeometry(0.28, 0.08, 0.28), color: 0x6b4b2b, position: [-0.84, 1.08, -0.70] },
  ];

  // Plowed soil ridges always visible underneath crops
  for (let row = -3; row <= 3; row++) {
    const rz = row * 0.26;
    parts.push({ geometry: new THREE.BoxGeometry(1.98, 0.06, 0.15), color: stage === 1 ? 0x3b2a1b : 0x563d27, position: [-0.06, 0.09, rz] });
    if (stage === 1) {
      // Fresh emerald green seedlings watered by villagers!
      for (let col = -3; col <= 3; col++) {
        parts.push({
          geometry: new THREE.BoxGeometry(0.09, 0.13, 0.09),
          color: (row + col) % 2 === 0 ? 0x63b842 : 0x78ca52,
          position: [-0.06 + col * 0.27, 0.16, rz],
        });
      }
    } else if (stage === 2) {
      // Growing mid-height leafy wheat rows
      const h = 0.27 + (Math.abs(row) % 2) * 0.05;
      parts.push({
        geometry: new THREE.BoxGeometry(1.94, h, 0.13),
        color: row % 2 === 0 ? 0x76bc42 : 0x8ec94d,
        position: [-0.06, 0.10 + h * 0.5, rz],
      });
    } else if (stage === 3) {
      // Tall ripe golden wheat ready to harvest!
      const h = 0.42 + (Math.abs(row) % 2) * 0.08;
      parts.push({
        geometry: new THREE.BoxGeometry(1.96, h, 0.15),
        color: row % 2 === 0 ? 0xe5b846 : 0xd4a438,
        position: [-0.06, 0.10 + h * 0.5, rz],
      });
    }
  }

  if (stage === 3) {
    // Stacked golden harvest hay bales
    parts.push({ geometry: new THREE.BoxGeometry(0.42, 0.28, 0.32), color: 0xdab04c, position: [0.88, 0.20, 0.78], rotation: [0, 0.25, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(0.38, 0.26, 0.30), color: 0xe6be5a, position: [0.85, 0.46, 0.76], rotation: [0, -0.15, 0] });
  }
  return mergeColoredGeometries(parts);
}

function buildPowerPlant(): THREE.BufferGeometry {
  // Industrial Masonry & Steel Power Plant fueled by Gasoline with Copper Transformer Coils & Red Fuel Tank!
  return mergeColoredGeometries([
    // Reinforced concrete & dressed-stone foundation slab
    { geometry: new THREE.BoxGeometry(2.58, 0.24, 2.16), color: 0x676b70, position: [0, 0.12, 0] },
    // Main brick-and-iron generator hall
    { geometry: new THREE.BoxGeometry(1.66, 1.32, 1.54), color: 0x8a4d3f, position: [-0.30, 0.88, -0.06] },
    { geometry: new THREE.BoxGeometry(1.74, 0.14, 1.62), color: 0x3b424a, position: [-0.30, 1.56, -0.06] },
    { geometry: new THREE.BoxGeometry(1.38, 0.24, 1.24), color: 0x4c545e, position: [-0.30, 1.74, -0.06] },
    // Heavy riveted steel doors & yellow hazard frame
    { geometry: new THREE.BoxGeometry(0.54, 0.78, 0.12), color: 0x323840, position: [-0.30, 0.62, 0.74] },
    { geometry: new THREE.BoxGeometry(0.62, 0.08, 0.14), color: 0xf2bf42, position: [-0.30, 1.04, 0.74] },
    // Tall dark iron exhaust stack with copper band
    { geometry: new THREE.BoxGeometry(0.36, 2.38, 0.36), color: 0x2e343c, position: [-0.88, 1.88, -0.58] },
    { geometry: new THREE.BoxGeometry(0.44, 0.14, 0.44), color: 0xd48342, position: [-0.88, 2.66, -0.58] },
    { geometry: new THREE.BoxGeometry(0.42, 0.10, 0.42), color: 0x22262c, position: [-0.88, 3.08, -0.58] },
    // Riveted Crimson Gasoline Fuel Cistern on right deck + feed pipe
    { geometry: new THREE.BoxGeometry(0.68, 0.74, 0.96), color: 0xb83a34, position: [0.84, 0.66, -0.10] },
    { geometry: new THREE.BoxGeometry(0.72, 0.08, 1.00), color: 0x3a4048, position: [0.84, 0.44, -0.10] },
    { geometry: new THREE.BoxGeometry(0.72, 0.08, 1.00), color: 0x3a4048, position: [0.84, 0.88, -0.10] },
    { geometry: new THREE.BoxGeometry(0.42, 0.10, 0.10), color: 0xd8a63c, position: [0.56, 0.74, -0.10] },
    // Copper electrical transformer & ceramic insulator pylon
    { geometry: new THREE.BoxGeometry(0.44, 0.56, 0.44), color: 0x454e59, position: [0.84, 0.52, 0.68] },
    { geometry: new THREE.BoxGeometry(0.16, 0.36, 0.16), color: 0xd47d3a, position: [0.76, 0.96, 0.68] },
    { geometry: new THREE.BoxGeometry(0.16, 0.36, 0.16), color: 0xd47d3a, position: [0.94, 0.96, 0.68] },
    // Front turbine flywheel axle mount (hub at x=-0.30, y=1.18, z=0.88)
    { geometry: new THREE.BoxGeometry(0.22, 0.22, 0.32), color: 0xd89140, position: [-0.30, 1.24, 0.82] },
  ]);
}

function buildPowerTurbineWheel(): THREE.BufferGeometry {
  // Spinning copper-and-iron generator flywheel centered at (0,0,0) in XY plane!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(0.18, 0.18, 0.14), color: 0xf2c852, position: [0, 0, 0] },
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    parts.push({
      geometry: new THREE.BoxGeometry(0.10, 0.74, 0.08),
      color: i % 2 === 0 ? 0xd9873c : 0x4b5563,
      rotation: [0, 0, a],
    });
  }
  return mergeColoredGeometries(parts);
}

function buildElectricLamp(): THREE.BufferGeometry {
  // Tall wrought-iron vintage electric streetlamp with glowing frosted lantern globe!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.34, 0.24, 0.34), color: 0x5c6068, position: [0, 0.12, 0] },
    { geometry: new THREE.BoxGeometry(0.14, 0.56, 0.14), color: 0x2a3038, position: [0, 0.50, 0] },
    { geometry: new THREE.BoxGeometry(0.09, 1.56, 0.09), color: 0x252b33, position: [0, 1.52, 0] },
    // Ornamental twin curved arm crossbar
    { geometry: new THREE.BoxGeometry(0.56, 0.07, 0.07), color: 0x353c45, position: [0, 2.24, 0] },
    // Lantern crown cap & bright frosted bulb cage
    { geometry: new THREE.BoxGeometry(0.28, 0.08, 0.28), color: 0x222830, position: [0, 2.58, 0] },
    { geometry: new THREE.BoxGeometry(0.20, 0.26, 0.20), color: 0xfff3c8, position: [0, 2.42, 0] },
  ]);
}

function buildHospital(): THREE.BufferGeometry {
  // Whitewashed stone Hospital del Valle with prominent Red Cross emblem, teal gable roof & herb boxes!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.44, 0.24, 1.98), color: 0x86827b, position: [0, 0.12, 0] },
    { geometry: new THREE.BoxGeometry(2.24, 1.24, 1.76), color: 0xf4efe4, position: [0, 0.86, 0] },
    { geometry: new THREE.BoxGeometry(2.32, 0.10, 1.84), color: 0x5c4734, position: [0, 1.48, 0] },
    // Clean oak double door + stone steps
    { geometry: new THREE.BoxGeometry(0.56, 0.78, 0.12), color: 0x6f4d2e, position: [0, 0.64, 0.88] },
    { geometry: new THREE.BoxGeometry(0.86, 0.12, 0.34), color: 0xa29d94, position: [0, 0.08, 1.06] },
    // Bold Crimson Red Cross Medical Sign mounted on front & roof dormer!
    { geometry: new THREE.BoxGeometry(0.42, 0.14, 0.08), color: 0xd93636, position: [0, 1.24, 0.91] },
    { geometry: new THREE.BoxGeometry(0.14, 0.42, 0.08), color: 0xd93636, position: [0, 1.24, 0.91] },
    { geometry: new THREE.BoxGeometry(0.52, 0.16, 0.10), color: 0xd93636, position: [0, 1.92, 0.94] },
    { geometry: new THREE.BoxGeometry(0.16, 0.52, 0.10), color: 0xd93636, position: [0, 1.92, 0.94] },
    // Twin bright ward windows + medicinal herb boxes
    { geometry: new THREE.BoxGeometry(0.36, 0.36, 0.08), color: 0x587d8a, position: [-0.66, 0.90, 0.88] },
    { geometry: new THREE.BoxGeometry(0.36, 0.36, 0.08), color: 0x587d8a, position: [0.66, 0.90, 0.88] },
    { geometry: new THREE.BoxGeometry(0.44, 0.14, 0.16), color: 0x66492d, position: [-0.66, 0.66, 0.94] },
    { geometry: new THREE.BoxGeometry(0.36, 0.10, 0.10), color: 0x4f9952, position: [-0.66, 0.76, 0.94] },
    { geometry: new THREE.BoxGeometry(0.44, 0.14, 0.16), color: 0x66492d, position: [0.66, 0.66, 0.94] },
    { geometry: new THREE.BoxGeometry(0.36, 0.10, 0.10), color: 0x4f9952, position: [0.66, 0.76, 0.94] },
  ];
  parts.push(...createGableRoofParts(2.48, 1.94, 1.52, 0.92, 0x3b7a75, 0x4b3826, 0xf2ece0));
  return mergeColoredGeometries(parts);
}

function buildPrison(): THREE.BufferGeometry {
  // Fortified Stone Centro de Retención with dark iron-barred jail windows & heavy iron door!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.38, 0.24, 1.96), color: 0x52555c, position: [0, 0.12, 0] },
    { geometry: new THREE.BoxGeometry(2.16, 1.36, 1.72), color: 0x676b73, position: [0, 0.92, 0] },
    { geometry: new THREE.BoxGeometry(2.28, 0.16, 1.84), color: 0x494d54, position: [0, 1.66, 0] },
    // Heavy iron-bound cellhouse door
    { geometry: new THREE.BoxGeometry(0.56, 0.88, 0.14), color: 0x2a2f38, position: [0, 0.68, 0.87] },
    { geometry: new THREE.BoxGeometry(0.62, 0.10, 0.16), color: 0x1b1f26, position: [0, 1.12, 0.88] },
    // Recessed dark cell windows + vertical iron prison bars!
    { geometry: new THREE.BoxGeometry(0.42, 0.40, 0.08), color: 0x181b20, position: [-0.66, 0.96, 0.86] },
    { geometry: new THREE.BoxGeometry(0.42, 0.40, 0.08), color: 0x181b20, position: [0.66, 0.96, 0.86] },
    // Corner stone guard pilasters + iron-bar roof lantern
    { geometry: new THREE.BoxGeometry(0.32, 1.82, 0.32), color: 0x545860, position: [-1.02, 0.96, 0.78] },
    { geometry: new THREE.BoxGeometry(0.32, 1.82, 0.32), color: 0x545860, position: [1.02, 0.96, 0.78] },
    { geometry: new THREE.BoxGeometry(0.32, 1.82, 0.32), color: 0x545860, position: [-1.02, 0.96, -0.78] },
    { geometry: new THREE.BoxGeometry(0.32, 1.82, 0.32), color: 0x545860, position: [1.02, 0.96, -0.78] },
    { geometry: new THREE.BoxGeometry(0.66, 0.42, 0.66), color: 0x5d6169, position: [0, 1.94, 0] },
    { geometry: new THREE.BoxGeometry(0.76, 0.10, 0.76), color: 0x2f343c, position: [0, 2.18, 0] },
  ];
  for (const wx of [-0.66, 0.66]) {
    for (const bx of [-0.12, 0, 0.12]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.04, 0.42, 0.06), color: 0x9ca6b3, position: [wx + bx, 0.96, 0.89] });
    }
  }
  for (const mx of [-0.52, 0, 0.52]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.24, 0.20, 0.16), color: 0x7a7e87, position: [mx, 1.82, 0.84] });
    parts.push({ geometry: new THREE.BoxGeometry(0.24, 0.20, 0.16), color: 0x7a7e87, position: [mx, 1.82, -0.84] });
  }
  return mergeColoredGeometries(parts);
}

function buildMiniFencePostGeo(): THREE.BufferGeometry {
  // Waist-high rustic wooden livestock corral post!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.14, 0.58, 0.14), color: 0x7c5835, position: [0, 0.29, 0] },
    { geometry: new THREE.BoxGeometry(0.17, 0.06, 0.17), color: 0x9b7248, position: [0, 0.59, 0] },
  ]);
}

function buildMiniFenceSpanGeo(): THREE.BufferGeometry {
  // Twin horizontal corral wooden rails connecting cleanly from (0,0) to (+1,0)!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(1.02, 0.08, 0.07), color: 0x8f6740, position: [0.5, 0.46, 0] },
    { geometry: new THREE.BoxGeometry(1.02, 0.08, 0.07), color: 0x7d5734, position: [0.5, 0.22, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.52, 0.08), color: 0x75512f, position: [0.5, 0.26, 0] },
  ]);
}

function buildMiniGateGeo(): THREE.BufferGeometry {
  // Miniature rustic hinged wooden corral gate with iron latch!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.14, 0.64, 0.14), color: 0x6b4a2b, position: [-0.46, 0.32, 0] },
    { geometry: new THREE.BoxGeometry(0.14, 0.64, 0.14), color: 0x6b4a2b, position: [0.46, 0.32, 0] },
    { geometry: new THREE.BoxGeometry(0.84, 0.07, 0.06), color: 0xb08350, position: [0, 0.48, 0.03], rotation: [0, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(0.84, 0.07, 0.06), color: 0x9e7142, position: [0, 0.22, 0.03], rotation: [0, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(0.07, 0.38, 0.06), color: 0xb08350, position: [0, 0.35, 0.03], rotation: [0, 0.18, 0.65] },
    { geometry: new THREE.BoxGeometry(0.10, 0.08, 0.08), color: 0x3b424c, position: [0.36, 0.42, 0.06] },
  ]);
}

function buildHeadquarters(): THREE.BufferGeometry {
  // Fortified Stone Cuartel General with battlements, double gates, crimson-gold standards & weapon rack!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.68, 0.28, 2.20), color: 0x726f68, position: [0, 0.14, 0] },
    { geometry: new THREE.BoxGeometry(2.44, 1.44, 1.92), color: 0x8d8980, position: [0, 0.98, 0] },
    { geometry: new THREE.BoxGeometry(2.58, 0.16, 2.06), color: 0x5c5953, position: [0, 1.72, 0] },
    // Corner fortified bastion piers
    { geometry: new THREE.BoxGeometry(0.52, 2.02, 0.52), color: 0x7b7870, position: [-1.10, 1.06, 0.84] },
    { geometry: new THREE.BoxGeometry(0.52, 2.02, 0.52), color: 0x7b7870, position: [1.10, 1.06, 0.84] },
    { geometry: new THREE.BoxGeometry(0.52, 2.02, 0.52), color: 0x7b7870, position: [-1.10, 1.06, -0.84] },
    { geometry: new THREE.BoxGeometry(0.52, 2.02, 0.52), color: 0x7b7870, position: [1.10, 1.06, -0.84] },
    // Central command cupola + gilded eagle crest
    { geometry: new THREE.BoxGeometry(1.18, 0.78, 1.06), color: 0x99958c, position: [0, 2.16, -0.06] },
    { geometry: new THREE.BoxGeometry(1.32, 0.14, 1.20), color: 0x3a4d63, position: [0, 2.58, -0.06] },
    { geometry: new THREE.BoxGeometry(0.90, 0.24, 0.82), color: 0x2f4054, position: [0, 2.76, -0.06] },
    { geometry: new THREE.BoxGeometry(0.18, 0.32, 0.18), color: 0xf4c84c, position: [0, 3.04, -0.06] },
    // Heavy iron-studded gate + crimson-gold war banners
    { geometry: new THREE.BoxGeometry(0.72, 0.96, 0.14), color: 0x4f341f, position: [0, 0.74, 0.96] },
    { geometry: new THREE.BoxGeometry(0.76, 0.08, 0.16), color: 0x353c45, position: [0, 0.92, 0.97] },
    { geometry: new THREE.BoxGeometry(0.24, 0.72, 0.06), color: 0xa62f2c, position: [-0.66, 1.16, 1.00] },
    { geometry: new THREE.BoxGeometry(0.24, 0.72, 0.06), color: 0xa62f2c, position: [0.66, 1.16, 1.00] },
    { geometry: new THREE.BoxGeometry(0.12, 0.24, 0.08), color: 0xf5cb4c, position: [-0.66, 1.24, 1.01] },
    { geometry: new THREE.BoxGeometry(0.12, 0.24, 0.08), color: 0xf5cb4c, position: [0.66, 1.24, 1.01] },
  ];
  for (const mx of [-0.64, 0, 0.64]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.28, 0.24, 0.18), color: 0xaba79e, position: [mx, 1.92, 0.94] });
    parts.push({ geometry: new THREE.BoxGeometry(0.28, 0.24, 0.18), color: 0xaba79e, position: [mx, 1.92, -0.94] });
  }
  return mergeColoredGeometries(parts);
}

function buildTradeHall(): THREE.BufferGeometry {
  // Grand Lonja de Trueque: stone-pillared guild exchange with golden scales emblem, striped awning & trade goods!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.64, 0.26, 2.08), color: 0x918c83, position: [0, 0.13, 0] },
    { geometry: new THREE.BoxGeometry(2.38, 1.22, 1.72), color: 0xefe3cd, position: [0, 0.86, -0.06] },
    { geometry: new THREE.BoxGeometry(2.48, 0.12, 1.82), color: 0x5c3e24, position: [0, 1.48, -0.06] },
    // Wide arched merchant exchange entrance & golden balance-scale sign
    { geometry: new THREE.BoxGeometry(0.88, 0.84, 0.14), color: 0x3b2a1d, position: [0, 0.68, 0.82] },
    { geometry: new THREE.BoxGeometry(0.56, 0.12, 0.10), color: 0xf4c74a, position: [0, 1.26, 0.88] },
    { geometry: new THREE.BoxGeometry(0.12, 0.28, 0.08), color: 0xdba836, position: [-0.22, 1.14, 0.89] },
    { geometry: new THREE.BoxGeometry(0.12, 0.28, 0.08), color: 0xdba836, position: [0.22, 1.14, 0.89] },
    // Front colonnade pillars
    { geometry: new THREE.BoxGeometry(0.16, 1.22, 0.16), color: 0xdcd4c4, position: [-0.98, 0.86, 0.92] },
    { geometry: new THREE.BoxGeometry(0.16, 1.22, 0.16), color: 0xdcd4c4, position: [0.98, 0.86, 0.92] },
    // Stacked wine casks & trade crates on front porch
    { geometry: new THREE.BoxGeometry(0.30, 0.34, 0.30), color: 0x7d482b, position: [-0.72, 0.42, 0.96] },
    { geometry: new THREE.BoxGeometry(0.32, 0.28, 0.32), color: 0xc2954e, position: [0.72, 0.40, 0.96] },
    { geometry: new THREE.BoxGeometry(0.26, 0.24, 0.26), color: 0xa64a3e, position: [0.72, 0.66, 0.96] },
  ];
  // Crimson & ivory striped merchant awning across the front arcade
  for (let i = 0; i < 7; i++) {
    parts.push({
      geometry: new THREE.BoxGeometry(0.34, 0.08, 0.56),
      color: i % 2 === 0 ? 0xa83c36 : 0xf4ecda,
      position: [-1.02 + i * 0.34, 1.38, 1.04],
      rotation: [0.22, 0, 0],
    });
  }
  parts.push(...createGableRoofParts(2.68, 1.98, 1.54, 0.96, 0xa84c38, 0xd8a63c, 0xe8dcc4));
  return mergeColoredGeometries(parts);
}

function buildBench(): THREE.BufferGeometry {
  // Crafted wooden plaza bench with oak slats, angled backrest & wrought-iron armrests!
  return mergeColoredGeometries([
    // Iron side legs & armrests
    { geometry: new THREE.BoxGeometry(0.08, 0.36, 0.42), color: 0x2e343c, position: [-0.46, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.36, 0.42), color: 0x2e343c, position: [0.46, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.06, 0.44), color: 0x3b424c, position: [-0.46, 0.38, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.06, 0.44), color: 0x3b424c, position: [0.46, 0.38, 0] },
    // Warm oak seat planks (seat top at y = 0.26!)
    { geometry: new THREE.BoxGeometry(1.06, 0.07, 0.16), color: 0x9b6e42, position: [0, 0.24, 0.09] },
    { geometry: new THREE.BoxGeometry(1.06, 0.07, 0.16), color: 0x8a6037, position: [0, 0.24, -0.09] },
    // Backrest struts & planks
    { geometry: new THREE.BoxGeometry(0.07, 0.42, 0.07), color: 0x2e343c, position: [-0.44, 0.42, -0.19], rotation: [-0.16, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.07, 0.42, 0.07), color: 0x2e343c, position: [0.44, 0.42, -0.19], rotation: [-0.16, 0, 0] },
    { geometry: new THREE.BoxGeometry(1.06, 0.12, 0.06), color: 0x9b6e42, position: [0, 0.44, -0.20], rotation: [-0.16, 0, 0] },
    { geometry: new THREE.BoxGeometry(1.06, 0.12, 0.06), color: 0xa87a4c, position: [0, 0.58, -0.22], rotation: [-0.16, 0, 0] },
  ]);
}

function buildWindmillTower(): THREE.BufferGeometry {
  // Pure Stepped Voxel Stone-and-Timber Medieval Windmill Tower (paired with real spinning 3D voxel sails!)
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(1.92, 0.36, 1.92), color: 0x7c7870, position: [0, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(1.66, 1.44, 1.66), color: 0x999389, position: [0, 1.08, 0] },
    { geometry: new THREE.BoxGeometry(1.42, 0.14, 1.42), color: 0x4d3522, position: [0, 1.84, 0] },
    { geometry: new THREE.BoxGeometry(1.32, 1.28, 1.32), color: 0xebe0cb, position: [0, 2.52, 0] },
    // Stepped voxel slate mill cap
    { geometry: new THREE.BoxGeometry(1.48, 0.24, 1.48), color: 0x485b6d, position: [0, 3.28, 0] },
    { geometry: new THREE.BoxGeometry(1.12, 0.24, 1.12), color: 0x3e4f60, position: [0, 3.52, 0] },
    { geometry: new THREE.BoxGeometry(0.72, 0.24, 0.72), color: 0x52687c, position: [0, 3.76, 0] },
    { geometry: new THREE.BoxGeometry(0.36, 0.22, 0.36), color: 0x3b2818, position: [0, 3.98, 0] },
    // Oak mill door + voxel grain sacks
    { geometry: new THREE.BoxGeometry(0.44, 0.72, 0.14), color: 0x624328, position: [0, 0.56, 0.85] },
    { geometry: new THREE.BoxGeometry(0.34, 0.38, 0.32), color: 0xd6c49b, position: [-0.56, 0.26, 0.90] },
    { geometry: new THREE.BoxGeometry(0.28, 0.32, 0.28), color: 0xcab68b, position: [-0.30, 0.22, 1.02] },
    // Hub axle sticking forward at y = 2.95, z = 0.72 for the spinning 3D voxel sails
    { geometry: new THREE.BoxGeometry(0.20, 0.20, 0.44), color: 0x452f1d, position: [0, 2.95, 0.76] },
  ]);
}

function buildWindmillSails(): THREE.BufferGeometry {
  // 4 rotating wooden lattice arms + warm cream linen sails centered at (0,0,0) in XY plane!
  const parts: ColoredPart[] = [
    { geometry: new THREE.CylinderGeometry(0.14, 0.14, 0.14, 6), color: 0x3b2818, rotation: [Math.PI * 0.5, 0, 0] },
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Main timber spar
    parts.push({
      geometry: new THREE.BoxGeometry(0.08, 1.75, 0.06),
      color: 0x5c3f24,
      position: [-sa * 0.88, ca * 0.88, 0],
      rotation: [0, 0, a],
    });
    // Cream linen wind sail panel attached along spar
    parts.push({
      geometry: new THREE.BoxGeometry(0.42, 1.32, 0.03),
      color: 0xf4ecda,
      position: [-sa * 1.05 + ca * 0.24, ca * 1.05 + sa * 0.24, 0.03],
      rotation: [0, 0.16, a],
    });
  }
  return mergeColoredGeometries(parts);
}

function buildWell(): THREE.BufferGeometry {
  // Charming medieval dressed-stone well with shimmering blue water, slate canopy & oak bucket!
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.68, 0.76, 0.14, 8), color: 0x8e8980, position: [0, 0.07, 0] },
    { geometry: new THREE.CylinderGeometry(0.54, 0.58, 0.62, 8), color: 0x7d7971, position: [0, 0.44, 0] },
    { geometry: new THREE.CylinderGeometry(0.42, 0.42, 0.06, 8), color: 0x3987a3, position: [0, 0.74, 0] },
    { geometry: new THREE.BoxGeometry(0.09, 1.15, 0.09), color: 0x593e26, position: [-0.46, 1.02, 0] },
    { geometry: new THREE.BoxGeometry(0.09, 1.15, 0.09), color: 0x593e26, position: [0.46, 1.02, 0] },
    { geometry: new THREE.CylinderGeometry(0.04, 0.04, 0.94, 6), color: 0x47311e, position: [0, 1.12, 0], rotation: [0, 0, Math.PI * 0.5] },
    { geometry: new THREE.CylinderGeometry(0.11, 0.09, 0.18, 6), color: 0x805a37, position: [0, 0.88, 0] },
    ...createGableRoofParts(1.24, 0.86, 1.48, 0.46, 0x4b5e6f, 0x3e2a19, 0x7c5a3a),
  ]);
}

function buildWatchtower(tier: 1 | 2 | 3): THREE.BufferGeometry {
  const isWood = tier === 1;
  const isStone = tier === 2;
  const bodyCol = isWood ? 0x7b5736 : isStone ? 0x87837b : 0x343d48;
  const accentCol = isWood ? 0x523922 : isStone ? 0x625f59 : 0xe0b03b;
  const capCol = isWood ? 0x9b7248 : isStone ? 0x485d70 : 0xffd55c;
  const h = tier === 1 ? 2.65 : tier === 2 ? 3.15 : 3.55;

  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.42, 0.24, 1.42), color: isWood ? 0x757169 : accentCol, position: [0, 0.12, 0] },
  ];
  if (isWood) {
    // 4 sturdy timber legs + cross-braces + elevated lookout deck
    for (const sx of [-0.48, 0.48]) {
      for (const sz of [-0.48, 0.48]) {
        parts.push({ geometry: new THREE.BoxGeometry(0.14, h, 0.14), color: bodyCol, position: [sx, h * 0.5, sz] });
      }
    }
    parts.push({ geometry: new THREE.BoxGeometry(1.36, 0.14, 1.36), color: accentCol, position: [0, h - 0.12, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(1.40, 0.46, 0.10), color: bodyCol, position: [0, h + 0.14, 0.65] });
    parts.push({ geometry: new THREE.BoxGeometry(1.40, 0.46, 0.10), color: bodyCol, position: [0, h + 0.14, -0.65] });
    parts.push({ geometry: new THREE.BoxGeometry(0.10, 0.46, 1.40), color: bodyCol, position: [-0.65, h + 0.14, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(0.10, 0.46, 1.40), color: bodyCol, position: [0.65, h + 0.14, 0] });
  } else {
    // Solid dressed-stone or iron-and-gold fortified watchtower with battlements!
    parts.push({ geometry: new THREE.BoxGeometry(1.16, h, 1.16), color: bodyCol, position: [0, h * 0.5, 0] });
    parts.push({ geometry: new THREE.BoxGeometry(1.46, 0.22, 1.46), color: accentCol, position: [0, h, 0] });
    for (const mx of [-0.58, 0, 0.58]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.24, 0.30, 0.18), color: capCol, position: [mx, h + 0.24, 0.62] });
      parts.push({ geometry: new THREE.BoxGeometry(0.24, 0.30, 0.18), color: capCol, position: [mx, h + 0.24, -0.62] });
    }
    for (const mz of [-0.58, 0.58]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.18, 0.30, 0.24), color: capCol, position: [-0.62, h + 0.24, mz] });
      parts.push({ geometry: new THREE.BoxGeometry(0.18, 0.30, 0.24), color: capCol, position: [0.62, h + 0.24, mz] });
    }
  }
  // Fire brazier + war pennant at the lookout summit
  parts.push({ geometry: new THREE.CylinderGeometry(0.18, 0.12, 0.24, 6), color: 0x2c3036, position: [0, h + 0.22, 0] });
  parts.push({ geometry: new THREE.CylinderGeometry(0.03, 0.035, 1.15, 5), color: 0x4c3522, position: [0.56, h + 0.68, 0.56] });
  parts.push({ geometry: new THREE.BoxGeometry(0.46, 0.24, 0.04), color: tier === 3 ? 0xf5c84c : 0xa63632, position: [0.80, h + 1.06, 0.56] });
  return mergeColoredGeometries(parts);
}

function buildTavern(): THREE.BufferGeometry {
  // Cozy broad half-timbered medieval Tavern with hanging iron sign, oak barrels, warm windows & tall chimney!
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(2.44, 0.28, 1.88), color: 0x7c7870, position: [0, 0.14, 0] },
    { geometry: new THREE.BoxGeometry(2.26, 0.96, 1.66), color: 0xa69b8a, position: [0, 0.72, 0] },
    { geometry: new THREE.BoxGeometry(2.38, 0.12, 1.78), color: 0x4b331f, position: [0, 1.24, 0] },
    { geometry: new THREE.BoxGeometry(2.32, 0.88, 1.72), color: 0xefe3ce, position: [0, 1.72, 0] },
    // Arched oak double doors + warm porch awning
    { geometry: new THREE.BoxGeometry(0.56, 0.78, 0.12), color: 0x624024, position: [-0.24, 0.62, 0.85] },
    { geometry: new THREE.BoxGeometry(0.82, 0.10, 0.48), color: 0x8f4034, position: [-0.24, 1.08, 1.04], rotation: [0.22, 0, 0] },
    // Hanging wrought-iron Tavern Signpost!
    { geometry: new THREE.BoxGeometry(0.07, 0.07, 0.64), color: 0x2c3138, position: [0.76, 1.28, 1.12] },
    { geometry: new THREE.BoxGeometry(0.36, 0.28, 0.05), color: 0xd9a944, position: [0.76, 1.06, 1.34] },
    // Oak ale barrels sitting by the porch
    { geometry: new THREE.CylinderGeometry(0.15, 0.17, 0.36, 7), color: 0x6f4a2a, position: [0.44, 0.28, 0.98] },
    { geometry: new THREE.CylinderGeometry(0.15, 0.17, 0.36, 7), color: 0x7b5432, position: [0.78, 0.28, 0.95] },
    // Warm hearth chimney
    { geometry: new THREE.BoxGeometry(0.38, 1.42, 0.38), color: 0x726e66, position: [-0.78, 2.78, -0.35] },
    { geometry: new THREE.BoxGeometry(0.46, 0.11, 0.46), color: 0x58544d, position: [-0.78, 3.50, -0.35] },
  ];
  for (const sx of [-1.12, -0.38, 0.38, 1.12]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.10, 0.90, 0.10), color: 0x4b331f, position: [sx, 1.72, 0.86] });
    parts.push({ geometry: new THREE.BoxGeometry(0.10, 0.90, 0.10), color: 0x4b331f, position: [sx, 1.72, -0.86] });
  }
  parts.push(...createGableRoofParts(2.56, 1.92, 2.18, 0.98, 0x9b4436, 0x3e2a1a, 0xe8dbc4));
  return mergeColoredGeometries(parts);
}

function buildBridge(): THREE.BufferGeometry {
  // Arched stone-and-oak medieval river bridge with twin side parapets & bollards!
  const parts: ColoredPart[] = [
    // Submerged stone piers reaching down to the riverbed
    { geometry: new THREE.BoxGeometry(0.46, 1.15, 1.48), color: 0x76726a, position: [-1.15, -0.32, 0] },
    { geometry: new THREE.BoxGeometry(0.46, 1.15, 1.48), color: 0x76726a, position: [1.15, -0.32, 0] },
    // Gently arched oak plank roadway spanning 3.6 tiles across the river
    { geometry: new THREE.BoxGeometry(1.36, 0.16, 1.38), color: 0x87623d, position: [-1.10, 0.22, 0], rotation: [0, 0, 0.14] },
    { geometry: new THREE.BoxGeometry(1.24, 0.16, 1.38), color: 0x966e46, position: [0, 0.32, 0] },
    { geometry: new THREE.BoxGeometry(1.36, 0.16, 1.38), color: 0x87623d, position: [1.10, 0.22, 0], rotation: [0, 0, -0.14] },
    // Low stone side parapet walls
    { geometry: new THREE.BoxGeometry(3.45, 0.34, 0.14), color: 0x918d85, position: [0, 0.46, 0.68] },
    { geometry: new THREE.BoxGeometry(3.45, 0.34, 0.14), color: 0x918d85, position: [0, 0.46, -0.68] },
  ];
  for (const sx of [-1.62, 0, 1.62]) {
    for (const sz of [-0.68, 0.68]) {
      parts.push({ geometry: new THREE.BoxGeometry(0.24, 0.56, 0.24), color: 0xa39e95, position: [sx, 0.56, sz] });
    }
  }
  return mergeColoredGeometries(parts);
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
  // Premium Stepped Voxel Oak Tree: cubic trunk + stepped roots + layered emerald foliage blocks!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.36, 0.22, 0.36), color: 0x543922, position: [0, 0.11, 0] },
    { geometry: new THREE.BoxGeometry(0.24, 1.12, 0.24), color: 0x64452a, position: [0, 0.60, 0] },
    // Stepped voxel canopy layers (dark underside -> lush mid -> sunlit top blocks!)
    { geometry: new THREE.BoxGeometry(1.18, 0.38, 1.18), color: 0x3e6b2e, position: [0, 1.24, 0] },
    { geometry: new THREE.BoxGeometry(1.38, 0.52, 1.32), color: 0x4f8339, position: [0.06, 1.58, -0.04] },
    { geometry: new THREE.BoxGeometry(1.04, 0.44, 1.08), color: 0x629947, position: [-0.08, 1.96, 0.08] },
    { geometry: new THREE.BoxGeometry(0.62, 0.28, 0.62), color: 0x7ab455, position: [0.04, 2.24, 0.02] },
  ]);
}

function buildPineTree(): THREE.BufferGeometry {
  // Premium Stepped Voxel Pine Tree: 4 stacked cubic spruce tiers tapering to a voxel tip!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.24, 0.96, 0.24), color: 0x573b26, position: [0, 0.48, 0] },
    { geometry: new THREE.BoxGeometry(1.26, 0.46, 1.26), color: 0x2d5031, position: [0, 1.06, 0] },
    { geometry: new THREE.BoxGeometry(0.98, 0.46, 0.98), color: 0x37613b, position: [0, 1.50, 0] },
    { geometry: new THREE.BoxGeometry(0.68, 0.44, 0.68), color: 0x427444, position: [0, 1.94, 0] },
    { geometry: new THREE.BoxGeometry(0.38, 0.40, 0.38), color: 0x518850, position: [0, 2.34, 0] },
    { geometry: new THREE.BoxGeometry(0.18, 0.24, 0.18), color: 0x649e60, position: [0, 2.64, 0] },
  ]);
}

function buildBirchTree(): THREE.BufferGeometry {
  // Premium Stepped Voxel Birch Tree: ivory block trunk with charcoal bark voxels + golden-lime crown!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.20, 1.32, 0.20), color: 0xeae4d7, position: [0, 0.66, 0] },
    { geometry: new THREE.BoxGeometry(0.22, 0.09, 0.22), color: 0x363431, position: [0, 0.36, 0] },
    { geometry: new THREE.BoxGeometry(0.22, 0.08, 0.22), color: 0x363431, position: [0, 0.82, 0] },
    { geometry: new THREE.BoxGeometry(0.22, 0.07, 0.22), color: 0x363431, position: [0, 1.12, 0] },
    { geometry: new THREE.BoxGeometry(1.06, 0.44, 1.06), color: 0x7ea847, position: [0, 1.48, 0] },
    { geometry: new THREE.BoxGeometry(0.88, 0.42, 0.88), color: 0x97c156, position: [0.12, 1.84, -0.06] },
    { geometry: new THREE.BoxGeometry(0.54, 0.28, 0.54), color: 0xb1d968, position: [0.06, 2.12, 0.04] },
  ]);
}

function buildBerryBush(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.62, 0.38, 0.58), color: 0x3d6b36, position: [0, 0.19, 0] },
    { geometry: new THREE.BoxGeometry(0.46, 0.30, 0.44), color: 0x4f8243, position: [0.10, 0.38, 0.06] },
    { geometry: new THREE.BoxGeometry(0.11, 0.11, 0.11), color: 0xd93f3f, position: [0.22, 0.36, 0.24] },
    { geometry: new THREE.BoxGeometry(0.11, 0.11, 0.11), color: 0xd93f3f, position: [-0.20, 0.32, 0.22] },
    { geometry: new THREE.BoxGeometry(0.10, 0.10, 0.10), color: 0xed564f, position: [0.18, 0.48, -0.10] },
  ]);
}

function buildRockBoulder(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.84, 0.36, 0.72), color: 0x6f6c66, position: [0, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(0.58, 0.28, 0.54), color: 0x858179, position: [0.12, 0.42, 0.06] },
    { geometry: new THREE.BoxGeometry(0.42, 0.14, 0.40), color: 0x5d7a47, position: [-0.08, 0.58, -0.04] },
  ]);
}

function buildStumpGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.32, 0.22, 0.32), color: 0x62442a, position: [0, 0.11, 0] },
    { geometry: new THREE.BoxGeometry(0.24, 0.04, 0.24), color: 0xc29e68, position: [0, 0.23, 0] },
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
  private readonly windmillBladesMesh: THREE.InstancedMesh;
  private readonly turbineBladesMesh: THREE.InstancedMesh;
  private readonly relicMesh: THREE.Mesh;

  private readonly oakMesh: THREE.InstancedMesh;
  private readonly pineMesh: THREE.InstancedMesh;
  private readonly birchMesh: THREE.InstancedMesh;

  private lastBldSig = '';
  private lastPropKey = '';
  private shrinePos: { x: number; y: number; z: number } | null = null;
  private readonly windmillHubs: Array<{ x: number; y: number; z: number; phase: number }> = [];
  private readonly turbineHubs: Array<{ x: number; y: number; z: number; phase: number }> = [];

  constructor(_grainTexture: THREE.Texture, isMobile = false) {
    // BoxGeometry already has exact crisp flat face normals -> NO flatShading:true needed (keeps 10x faster vertex lighting!)
    this.mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
    });

    // GPU vertex-shader wind sway on voxel forests -> 0.00ms CPU matrix work per frame!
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
      houseS0: buildHouseStage0(),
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
      townHallL1: buildTownHallLevel1(),
      townHallL2: buildTownHallLevel2(),
      townHall: buildTownHall(),
      townHallL4: buildTownHallLevel4(),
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
      wheatFarmS0: buildWheatFarmStage(0),
      wheatFarmS1: buildWheatFarmStage(1),
      wheatFarmS2: buildWheatFarmStage(2),
      wheatFarmS3: buildWheatFarmStage(3),
      windmill: buildWindmillTower(),
      well: buildWell(),
      watchtowerL1: buildWatchtower(1),
      watchtowerL2: buildWatchtower(2),
      watchtowerL3: buildWatchtower(3),
      tavern: buildTavern(),
      bridge: buildBridge(),
      powerPlant: buildPowerPlant(),
      electricLamp: buildElectricLamp(),
      headquarters: buildHeadquarters(),
      hospital: buildHospital(),
      prison: buildPrison(),
      miniFencePost: buildMiniFencePostGeo(),
      miniFenceSpan: buildMiniFenceSpanGeo(),
      miniGate: buildMiniGateGeo(),
      tradeHall: buildTradeHall(),
      bench: buildBench(),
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

    this.windmillBladesMesh = new THREE.InstancedMesh(buildWindmillSails(), this.mat, 16);
    this.windmillBladesMesh.castShadow = !isMobile;
    this.windmillBladesMesh.receiveShadow = false;
    this.windmillBladesMesh.count = 0;
    this.windmillBladesMesh.visible = false;
    this.windmillBladesMesh.frustumCulled = false;
    this.group.add(this.windmillBladesMesh);

    this.turbineBladesMesh = new THREE.InstancedMesh(buildPowerTurbineWheel(), this.mat, 12);
    this.turbineBladesMesh.castShadow = false;
    this.turbineBladesMesh.receiveShadow = false;
    this.turbineBladesMesh.count = 0;
    this.turbineBladesMesh.visible = false;
    this.turbineBladesMesh.frustumCulled = false;
    this.group.add(this.turbineBladesMesh);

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

    // Scenic breathable forest caps (zero dense clutter when zoomed in + faster GPU shadows!)
    this.oakMesh = makeTreeInst(buildOakTree(), isMobile ? 36 : 52);
    this.pineMesh = makeTreeInst(buildPineTree(), isMobile ? 30 : 44);
    this.birchMesh = makeTreeInst(buildBirchTree(), isMobile ? 24 : 34);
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
      this.windmillHubs.length = 0;
      this.turbineHubs.length = 0;

      // Index all wall & gate cells on exact integer grid for continuous zero-gap curtain wall joining!
      const wallGrid = new Map<string, { kind: BuildingKind; tierIdx: number; x: number; y: number }>();
      const miniFenceGrid = new Set<string>();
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
        } else if (b.kind === BuildingKind.MiniFence || b.kind === BuildingKind.MiniGate) {
          miniFenceGrid.add(`${Math.round(b.x)},${Math.round(b.y)}`);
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
          if (b.stage <= 0) pushGeo(this.templates.houseS0, b.x, gy, b.y, rotY);
          else if (b.stage === 1) pushGeo(this.templates.houseS1, b.x, gy, b.y, rotY);
          else if (b.stage === 2) pushGeo(this.templates.houseS2, b.x, gy, b.y, rotY);
          else {
            const v = b.variant % 3;
            const lvl = Math.max(1, Math.min(4, b.level));
            pushGeo(this.templates[`houseL${lvl}_${v}`], b.x, gy, b.y, rotY);
          }
        } else if (b.kind === BuildingKind.TownHall) {
          const thLvl = Math.max(1, Math.min(4, b.level));
          const thKey = thLvl === 1 ? 'townHallL1' : thLvl === 2 ? 'townHallL2' : thLvl === 4 ? 'townHallL4' : 'townHall';
          pushGeo(this.templates[thKey], b.x, gy, b.y, 0);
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
        } else if (b.kind === BuildingKind.WheatFarm) {
          const farmStg = Math.max(0, Math.min(3, b.stage));
          pushGeo(this.templates[`wheatFarmS${farmStg}`], b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Windmill) {
          pushGeo(this.templates.windmill, b.x, gy, b.y, 0);
          this.windmillHubs.push({ x: b.x, y: gy + 2.95, z: b.y + 0.92, phase: b.id * 1.1 });
        } else if (b.kind === BuildingKind.Well) {
          pushGeo(this.templates.well, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Watchtower) {
          const wtLvl = Math.max(1, Math.min(3, b.level));
          pushGeo(this.templates[`watchtowerL${wtLvl}`], b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Tavern) {
          pushGeo(this.templates.tavern, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Bridge) {
          const gxR = riverSignedDistance(seed, b.x + 0.8, b.y) - riverSignedDistance(seed, b.x - 0.8, b.y);
          const gzR = riverSignedDistance(seed, b.x, b.y + 0.8) - riverSignedDistance(seed, b.x, b.y - 0.8);
          const acrossAngle = Math.atan2(gzR, gxR);
          pushGeo(this.templates.bridge, b.x, Math.max(-0.04, gy), b.y, -acrossAngle);
        } else if (b.kind === BuildingKind.PowerPlant) {
          pushGeo(this.templates.powerPlant, b.x, gy, b.y, 0);
          this.turbineHubs.push({ x: b.x - 0.30, y: gy + 1.24, z: b.y + 0.96, phase: b.id * 0.9 });
        } else if (b.kind === BuildingKind.ElectricLamp) {
          pushGeo(this.templates.electricLamp, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Headquarters) {
          pushGeo(this.templates.headquarters, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Hospital) {
          pushGeo(this.templates.hospital, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Prison) {
          pushGeo(this.templates.prison, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.MiniFence) {
          const gx = Math.round(b.x);
          const gz = Math.round(b.y);
          pushGeo(this.templates.miniFencePost, gx, gy, gz, 0);
          if (miniFenceGrid.has(`${gx + 1},${gz}`)) {
            const spanY = Math.min(gy, heightSampler(gx + 1, gz));
            pushGeo(this.templates.miniFenceSpan, gx, spanY, gz, 0);
          }
          if (miniFenceGrid.has(`${gx},${gz + 1}`)) {
            const spanY = Math.min(gy, heightSampler(gx, gz + 1));
            pushGeo(this.templates.miniFenceSpan, gx, spanY, gz, -Math.PI * 0.5);
          }
        } else if (b.kind === BuildingKind.MiniGate) {
          const gx = Math.round(b.x);
          const gz = Math.round(b.y);
          const hasNS = miniFenceGrid.has(`${gx},${gz - 1}`) || miniFenceGrid.has(`${gx},${gz + 1}`);
          const hasEW = miniFenceGrid.has(`${gx - 1},${gz}`) || miniFenceGrid.has(`${gx + 1},${gz}`);
          const rotGate = hasNS && !hasEW ? Math.PI * 0.5 : 0;
          pushGeo(this.templates.miniGate, gx, gy, gz, rotGate);
        } else if (b.kind === BuildingKind.TradeHall) {
          pushGeo(this.templates.tradeHall, b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Bench) {
          pushGeo(this.templates.bench, b.x, gy, b.y, 0);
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

    // Smoothly spin 3D Windmill Sails driven by live windSpeed!
    const sailCount = Math.min(16, this.windmillHubs.length);
    if (sailCount > 0) {
      const spinRate = 0.85 + snapshot.windSpeed * 0.95;
      for (let i = 0; i < sailCount; i++) {
        const hub = this.windmillHubs[i]!;
        DUMMY.position.set(hub.x, hub.y, hub.z);
        DUMMY.rotation.set(0, 0, -(elapsedSec * spinRate + hub.phase));
        DUMMY.scale.setScalar(1);
        DUMMY.updateMatrix();
        this.windmillBladesMesh.setMatrixAt(i, DUMMY.matrix);
      }
      this.windmillBladesMesh.count = sailCount;
      this.windmillBladesMesh.visible = true;
      this.windmillBladesMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.windmillBladesMesh.count = 0;
      this.windmillBladesMesh.visible = false;
    }

    // Spin PowerPlant generator turbines rapidly whenever the electrical grid is online!
    const turbCount = Math.min(12, this.turbineHubs.length);
    if (turbCount > 0) {
      const turbRate = snapshot.powerGridOnline ? 6.8 : 0.0;
      for (let i = 0; i < turbCount; i++) {
        const hub = this.turbineHubs[i]!;
        DUMMY.position.set(hub.x, hub.y, hub.z);
        DUMMY.rotation.set(0, 0, -(elapsedSec * turbRate + hub.phase));
        DUMMY.scale.setScalar(1);
        DUMMY.updateMatrix();
        this.turbineBladesMesh.setMatrixAt(i, DUMMY.matrix);
      }
      this.turbineBladesMesh.count = turbCount;
      this.turbineBladesMesh.visible = true;
      this.turbineBladesMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.turbineBladesMesh.count = 0;
      this.turbineBladesMesh.visible = false;
    }

    // Warm glowing amber windows on occupied homes & Taverns at dusk/night
    // Warm golden windows glow at night OR whenever residents are cozily sleeping indoors!
    const sleepingHouseIds = new Set<number>();
    for (const c of snapshot.citizens) {
      if (c.insideHome && c.homeId >= 0) sleepingHouseIds.add(c.homeId);
    }
    let winCount = 0;
    if (nightLanternStrength > 0.04 || sleepingHouseIds.size > 0 || snapshot.powerGridOnline) {
      for (const b of snapshot.buildings) {
        if (b.kind === BuildingKind.ElectricLamp && snapshot.powerGridOnline && winCount < 64) {
          const gy = heightSampler(b.x, b.y);
          DUMMY.position.set(b.x, gy + 2.42, b.y);
          DUMMY.rotation.set(0, 0, 0);
          DUMMY.scale.set(0.76, 1.0, 3.8);
          DUMMY.updateMatrix();
          this.windowGlowMesh.setMatrixAt(winCount++, DUMMY.matrix);
        } else if (b.kind === BuildingKind.Tavern && nightLanternStrength > 0.04 && winCount < 64) {
          const gy = heightSampler(b.x, b.y);
          DUMMY.position.set(b.x + 0.42, gy + 1.72, b.y + 0.89);
          DUMMY.rotation.set(0, 0, 0);
          DUMMY.scale.set(1.3, 1.1, 1);
          DUMMY.updateMatrix();
          this.windowGlowMesh.setMatrixAt(winCount++, DUMMY.matrix);
        } else if (
          (b.kind === BuildingKind.Headquarters ||
            b.kind === BuildingKind.TradeHall ||
            b.kind === BuildingKind.PowerPlant ||
            b.kind === BuildingKind.Hospital ||
            b.kind === BuildingKind.Prison) &&
          (nightLanternStrength > 0.04 || snapshot.powerGridOnline) &&
          winCount < 64
        ) {
          const gy = heightSampler(b.x, b.y);
          DUMMY.position.set(b.x, gy + 1.18, b.y + 0.94);
          DUMMY.rotation.set(0, 0, 0);
          DUMMY.scale.set(1.2, 0.9, 1);
          DUMMY.updateMatrix();
          this.windowGlowMesh.setMatrixAt(winCount++, DUMMY.matrix);
        } else if (
          b.kind === BuildingKind.House &&
          b.stage >= 3 &&
          ((nightLanternStrength > 0.04 && b.occupants > 0) || sleepingHouseIds.has(b.id)) &&
          winCount < 64
        ) {
          const gy = heightSampler(b.x, b.y);
          const rotY = ((b.id * 17) % 4) * 0.14 - 0.21;
          const cosR = Math.cos(rotY);
          const sinR = Math.sin(rotY);
          const lx = b.level >= 3 ? 0.42 : 0.33;
          const ly = b.level >= 3 ? 1.68 : 0.78;
          const lz = b.level >= 3 ? 0.84 : 0.63;
          DUMMY.position.set(b.x + lx * cosR + lz * sinR, gy + ly, b.y - lx * sinR + lz * cosR);
          DUMMY.rotation.set(0, rotY, 0);
          DUMMY.scale.setScalar(1);
          DUMMY.updateMatrix();
          this.windowGlowMesh.setMatrixAt(winCount++, DUMMY.matrix);
        }
      }
    }
    this.glowWindowMat.opacity = Math.max(
      nightLanternStrength * 0.96,
      sleepingHouseIds.size > 0 ? 0.86 : 0,
      snapshot.powerGridOnline ? 0.72 : 0,
    );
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

    // Sync every player-demolished or lumberjack-chopped tree/rock from the sim worker straight into 3D!
    const overridesChanged = chunks.syncVisualPropOverrides(snapshot.clearedProps);
    const seed = snapshot.seed;
    const editVer = getTerrainEditsVersion();
    const snapKey = `${seed}:e${editVer}:p${snapshot.clearedProps.length}:${Math.floor(minWx / 6)},${Math.ceil(maxWx / 6)},${Math.floor(minWz / 6)},${Math.ceil(maxWz / 6)}:${snapshot.buildings.length}`;
    if (!overridesChanged && snapKey === this.lastPropKey) return false;
    this.lastPropKey = snapKey;

    const bldCells = new Set<number>();
    for (const b of snapshot.buildings) {
      const bx = Math.round(b.x);
      const bz = Math.round(b.y);
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          bldCells.add(((bx + dx + 1024) << 12) | (bz + dz + 1024));
        }
      }
    }

    // Enforce breathable 2-tile scenic spacing so trees form natural groves instead of cluttered walls!
    const treeGroves = new Set<number>();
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
              const groveKey = ((Math.floor(wx / 2) + 1024) << 12) | (Math.floor(wz / 2) + 1024);
              if (treeGroves.has(groveKey)) continue;
              treeGroves.add(groveKey);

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
