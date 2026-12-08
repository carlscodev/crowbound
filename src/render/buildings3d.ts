import * as THREE from 'three';
import { BuildingKind, PropKind } from '../core/constants.ts';
import type { WorldSnapshot } from '../core/types.ts';
import type { ChunkManager } from '../world/chunkManager.ts';
import { tileToChunk } from '../world/chunkGenerator.ts';
import {
  type ColoredPart,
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

  // Left and right overhanging sloped roof planes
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

  // Heavy oak ridge beam along the crest
  parts.push({
    geometry: new THREE.BoxGeometry(0.12, 0.12, depth + 0.32),
    color: trimColor,
    position: [0, baseY + ridgeHeight + 0.05, 0],
  });

  // Exact precision 6-triangle gable prism (zero poke-through, ultra-lightweight vertices!)
  const hw = halfW - 0.10;
  const h = ridgeHeight - 0.04;
  const hd = Math.max(0.12, (depth - 0.18) * 0.5);
  const y0 = baseY - 0.02;
  const yTop = y0 + h;
  const triPos = new Float32Array([
    // Front triangle (+z)
    -hw, y0, hd,  hw, y0, hd,  0, yTop, hd,
    // Back triangle (-z)
    hw, y0, -hd,  -hw, y0, -hd,  0, yTop, -hd,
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
      parts.push({
        geometry: new THREE.BoxGeometry(0.11, 0.85, 0.11),
        color: 0x5c422c,
        position: [sx, 0.68, sz],
      });
    }
  }
  parts.push({
    geometry: new THREE.BoxGeometry(1.36, 0.08, 0.10),
    color: 0xa68256,
    position: [0, 0.82, 0.55],
  });
  parts.push({
    geometry: new THREE.BoxGeometry(0.08, 0.95, 0.08),
    color: 0x6f5034,
    position: [-0.25, 0.65, -0.54],
    rotation: [0, 0, -0.58],
  });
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
      parts.push({
        geometry: new THREE.BoxGeometry(0.11, 0.92, 0.11),
        color: 0x4f3824,
        position: [sx, 0.70, sz],
      });
    }
  }
  for (const rz of [-0.48, 0, 0.48]) {
    parts.push({
      geometry: new THREE.BoxGeometry(0.95, 0.07, 0.08),
      color: 0x7b5a3c,
      position: [-0.34, 1.38, rz],
      rotation: [0, 0, 0.68],
    });
    parts.push({
      geometry: new THREE.BoxGeometry(0.95, 0.07, 0.08),
      color: 0x7b5a3c,
      position: [0.34, 1.38, rz],
      rotation: [0, 0, -0.68],
    });
  }
  return mergeColoredGeometries(parts);
}

function buildHouseStage3(roofColor: number, shutterColor: number): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.56, 0.28, 1.40), color: 0x868178, position: [0, 0.14, 0] },
    { geometry: new THREE.BoxGeometry(1.62, 0.08, 1.46), color: 0x6d6961, position: [0, 0.04, 0] },
    { geometry: new THREE.BoxGeometry(1.42, 0.92, 1.24), color: 0xe6d9c3, position: [0, 0.74, 0] },
    { geometry: new THREE.BoxGeometry(1.48, 0.09, 1.30), color: 0x4c3522, position: [0, 0.30, 0] },
    { geometry: new THREE.BoxGeometry(1.48, 0.09, 1.30), color: 0x4c3522, position: [0, 1.18, 0] },
    { geometry: new THREE.BoxGeometry(0.36, 0.64, 0.09), color: 0x6a492e, position: [-0.28, 0.60, 0.62] },
    { geometry: new THREE.BoxGeometry(0.46, 0.10, 0.22), color: 0x999389, position: [-0.28, 0.06, 0.74] },
    { geometry: new THREE.BoxGeometry(0.34, 0.30, 0.07), color: 0x3b4956, position: [0.30, 0.78, 0.62] },
    { geometry: new THREE.BoxGeometry(0.08, 0.32, 0.08), color: shutterColor, position: [0.09, 0.78, 0.63] },
    { geometry: new THREE.BoxGeometry(0.08, 0.32, 0.08), color: shutterColor, position: [0.51, 0.78, 0.63] },
    { geometry: new THREE.BoxGeometry(0.42, 0.11, 0.14), color: 0x67482d, position: [0.30, 0.57, 0.68] },
    { geometry: new THREE.BoxGeometry(0.10, 0.09, 0.09), color: 0x528044, position: [0.22, 0.65, 0.69] },
    { geometry: new THREE.BoxGeometry(0.09, 0.09, 0.09), color: 0xc94f4a, position: [0.31, 0.66, 0.69] },
    { geometry: new THREE.BoxGeometry(0.09, 0.09, 0.09), color: 0xe6b94c, position: [0.40, 0.65, 0.69] },
    { geometry: new THREE.BoxGeometry(0.07, 0.28, 0.30), color: 0x3b4956, position: [0.71, 0.78, 0.0] },
    { geometry: new THREE.BoxGeometry(0.28, 0.92, 0.28), color: 0x77726b, position: [0.44, 1.72, -0.22] },
    { geometry: new THREE.BoxGeometry(0.34, 0.09, 0.34), color: 0x5f5b55, position: [0.44, 2.18, -0.22] },
  ];

  for (const sx of [-0.70, 0.02, 0.70]) {
    parts.push({ geometry: new THREE.BoxGeometry(0.09, 0.92, 0.09), color: 0x4c3522, position: [sx, 0.74, 0.61] });
    parts.push({ geometry: new THREE.BoxGeometry(0.09, 0.92, 0.09), color: 0x4c3522, position: [sx, 0.74, -0.61] });
  }

  parts.push(...createGableRoofParts(1.66, 1.44, 1.20, 0.78, roofColor, 0x46311f, 0xdfd1b8));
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

function buildPalisade(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(1.06, 0.10, 0.18), color: 0x543a24, position: [0, 0.36, 0] },
    { geometry: new THREE.BoxGeometry(1.06, 0.10, 0.18), color: 0x543a24, position: [0, 0.78, 0] },
  ];
  for (let i = 0; i < 4; i++) {
    const x = -0.36 + i * 0.24;
    const h = 1.05 + (i % 2) * 0.10;
    parts.push({ geometry: new THREE.CylinderGeometry(0.09, 0.11, h, 6), color: 0x7a5738, position: [x, h * 0.5, 0] });
    parts.push({ geometry: new THREE.ConeGeometry(0.09, 0.22, 6), color: 0x9b754e, position: [x, h + 0.10, 0] });
  }
  return mergeColoredGeometries(parts);
}

function buildGate(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(0.32, 1.68, 0.32), color: 0x67492e, position: [-0.72, 0.84, 0] },
    { geometry: new THREE.BoxGeometry(0.32, 1.68, 0.32), color: 0x67492e, position: [0.72, 0.84, 0] },
    { geometry: new THREE.BoxGeometry(1.96, 0.24, 0.42), color: 0x553b25, position: [0, 1.62, 0] },
    { geometry: new THREE.ConeGeometry(0.32, 0.38, 4), color: 0x4f6170, position: [-0.72, 1.92, 0], rotation: [0, Math.PI * 0.25, 0] },
    { geometry: new THREE.ConeGeometry(0.32, 0.38, 4), color: 0x4f6170, position: [0.72, 1.92, 0], rotation: [0, Math.PI * 0.25, 0] },
    { geometry: new THREE.BoxGeometry(0.14, 0.20, 0.14), color: 0xf6c45b, position: [0, 1.34, 0] },
  ];
  return mergeColoredGeometries(parts);
}

function buildMineEntrance(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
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
  ];
  return mergeColoredGeometries(parts);
}

function buildTribeTent(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.ConeGeometry(0.88, 1.38, 7), color: 0xba9b6e, position: [0, 0.69, 0], flatNormals: true },
    { geometry: new THREE.CylinderGeometry(0.62, 0.76, 0.22, 7), color: 0x9c4238, position: [0, 0.34, 0], flatNormals: true },
    { geometry: new THREE.BoxGeometry(0.32, 0.56, 0.14), color: 0x261d17, position: [0, 0.28, 0.68] },
    { geometry: new THREE.CylinderGeometry(0.03, 0.04, 0.52, 5), color: 0x5c422a, position: [-0.06, 1.44, 0], rotation: [0, 0, 0.28] },
    { geometry: new THREE.CylinderGeometry(0.03, 0.04, 0.52, 5), color: 0x5c422a, position: [0.06, 1.44, 0], rotation: [0, 0, -0.28] },
  ];
  return mergeColoredGeometries(parts);
}

function buildTribeFire(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    parts.push({
      geometry: new THREE.DodecahedronGeometry(0.14, 0),
      color: 0x747068,
      position: [Math.cos(a) * 0.42, 0.09, Math.sin(a) * 0.42],
      flatNormals: true,
    });
  }
  for (let i = 0; i < 3; i++) {
    parts.push({
      geometry: new THREE.CylinderGeometry(0.06, 0.07, 0.68, 6),
      color: 0x452d1b,
      position: [0, 0.16, 0],
      rotation: [0.32, (i * Math.PI) / 3, 1.24],
    });
  }
  return mergeColoredGeometries(parts);
}

function buildOakTree(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.11, 0.19, 1.10, 7), color: 0x62442a, position: [0, 0.55, 0] },
    { geometry: new THREE.DodecahedronGeometry(0.76, 1), color: 0x4f7d3a, position: [0, 1.56, 0], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.56, 1), color: 0x619146, position: [0.36, 1.38, 0.22], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.54, 1), color: 0x446e32, position: [-0.34, 1.34, -0.24], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.46, 1), color: 0x74a652, position: [-0.14, 1.88, 0.18], flatNormals: true },
  ]);
}

function buildPineTree(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.09, 0.16, 0.90, 6), color: 0x573b26, position: [0, 0.45, 0] },
    { geometry: new THREE.ConeGeometry(0.78, 1.05, 7), color: 0x335837, position: [0, 1.20, 0], flatNormals: true },
    { geometry: new THREE.ConeGeometry(0.60, 0.95, 7), color: 0x3c683f, position: [0, 1.78, 0], flatNormals: true },
    { geometry: new THREE.ConeGeometry(0.40, 0.80, 7), color: 0x497b49, position: [0, 2.30, 0], flatNormals: true },
  ]);
}

function buildBirchTree(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.08, 0.12, 1.25, 7), color: 0xe6e0d3, position: [0, 0.62, 0] },
    { geometry: new THREE.BoxGeometry(0.18, 0.07, 0.18), color: 0x383633, position: [0, 0.38, 0] },
    { geometry: new THREE.BoxGeometry(0.16, 0.06, 0.16), color: 0x383633, position: [0, 0.82, 0] },
    { geometry: new THREE.DodecahedronGeometry(0.64, 1), color: 0x84ae4d, position: [0, 1.62, 0], flatNormals: true },
    { geometry: new THREE.DodecahedronGeometry(0.48, 1), color: 0x9bc45a, position: [0.28, 1.92, -0.14], flatNormals: true },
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

/**
 * Merges an array of (templateGeometry, matrix) pairs into ONE single BufferGeometry
 * so ALL 50+ medieval buildings & stockpiles draw in just 1 WebGL2 draw call (+1 shadow)!
 */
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

interface TreeEntry {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  phase: number;
}

const DUMMY = new THREE.Object3D();

/**
 * Ultra-Low-Draw-Call 3D World Architecture & Nature System:
 * - ALL 50+ medieval buildings, palisades, gates, Shrine, Smithy, Mines & stockpiles bake into ONE
 *   merged mesh (1 main + 1 shadow draw call!) whenever town architecture changes.
 * - ALL static rocks, berry bushes & stumps bake into ONE merged mesh (1 main + 1 shadow draw call!).
 * - Wind-swaying Oak, Pine & Birch forests render via 3 compact InstancedMeshes!
 */
export class WorldArchitecture3D {
  readonly group = new THREE.Group();

  private readonly mat: THREE.MeshStandardMaterial;
  private readonly glowWindowMat: THREE.MeshBasicMaterial;
  private readonly relicMat: THREE.MeshStandardMaterial;

  private readonly templates: Record<string, THREE.BufferGeometry>;
  private readonly buildingsMesh: THREE.Mesh;
  private readonly staticPropsMesh: THREE.Mesh;
  private readonly windowGlowMesh: THREE.InstancedMesh;
  private readonly relicMesh: THREE.Mesh;

  private readonly oakMesh: THREE.InstancedMesh;
  private readonly pineMesh: THREE.InstancedMesh;
  private readonly birchMesh: THREE.InstancedMesh;

  private cachedTrees: TreeEntry[] = [];
  private lastBldSig = '';
  private lastPropKey = '';
  private shrinePos: { x: number; y: number; z: number } | null = null;

  constructor(grainTexture: THREE.Texture) {
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.06,
      bumpMap: grainTexture,
      bumpScale: 0.02,
    });

    this.glowWindowMat = new THREE.MeshBasicMaterial({
      color: 0xffc663,
      transparent: true,
      opacity: 0,
    });

    this.relicMat = new THREE.MeshStandardMaterial({
      color: 0xffe27a,
      emissive: 0xffae34,
      emissiveIntensity: 1.05,
      roughness: 0.22,
      metalness: 0.72,
      flatShading: true,
    });

    this.templates = {
      houseS1: buildHouseStage1(),
      houseS2: buildHouseStage2(),
      houseSlate: buildHouseStage3(0x4b5d6c, 0x3f5e78),
      houseTerra: buildHouseStage3(0xa5563e, 0x4e6c45),
      houseThatch: buildHouseStage3(0xc29e58, 0x7c4836),
      townHall: buildTownHall(),
      shrine: buildShrine(),
      smithy: buildSmithy(),
      granary: buildGranary(),
      lumberYard: buildLumberYard(),
      marketBlue: buildMarketStall(0x42688e),
      marketRed: buildMarketStall(0xa0453e),
      palisade: buildPalisade(),
      gate: buildGate(),
      mine: buildMineEntrance(),
      tribeTent: buildTribeTent(),
      tribeFire: buildTribeFire(),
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
      const m = new THREE.InstancedMesh(geom, this.mat, max);
      m.castShadow = true;
      m.receiveShadow = true;
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };

    this.oakMesh = makeTreeInst(buildOakTree(), 180);
    this.pineMesh = makeTreeInst(buildPineTree(), 160);
    this.birchMesh = makeTreeInst(buildBirchTree(), 120);
  }

  updateBuildings(snapshot: WorldSnapshot, nightLanternStrength: number, elapsedSec: number): void {
    const seed = snapshot.seed;
    let sig = `${seed}:${snapshot.buildings.length}`;
    for (const b of snapshot.buildings) {
      sig += `|${b.id},${b.kind},${b.stage},${Math.floor(b.stockQty / 18)}`;
    }

    if (sig !== this.lastBldSig) {
      this.lastBldSig = sig;
      const batch: Array<{ geom: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
      let shrineFound: { x: number; y: number; z: number } | null = null;

      const pushTemplate = (key: string, x: number, y: number, z: number, rotY = 0, scale = 1): void => {
        const g = this.templates[key];
        if (!g) return;
        DUMMY.position.set(x, y, z);
        DUMMY.rotation.set(0, rotY, 0);
        DUMMY.scale.setScalar(scale);
        DUMMY.updateMatrix();
        batch.push({ geom: g, matrix: DUMMY.matrix.clone() });
      };

      for (const b of snapshot.buildings) {
        const gy = sampleTerrainHeight(seed, b.x, b.y);
        let rotY = 0;
        if (b.kind === BuildingKind.Palisade || b.kind === BuildingKind.Gate) {
          rotY = Math.atan2(b.x, b.y);
        } else if (b.kind === BuildingKind.MineEntrance) {
          rotY = Math.atan2(-b.x, -b.y);
        } else if (b.kind === BuildingKind.House) {
          rotY = ((b.id * 17) % 4) * 0.14 - 0.21;
        }

        if (b.kind === BuildingKind.House) {
          if (b.stage <= 1) pushTemplate('houseS1', b.x, gy, b.y, rotY);
          else if (b.stage === 2) pushTemplate('houseS2', b.x, gy, b.y, rotY);
          else {
            const v = b.variant % 3;
            pushTemplate(v === 0 ? 'houseSlate' : v === 1 ? 'houseTerra' : 'houseThatch', b.x, gy, b.y, rotY);
          }
        } else if (b.kind === BuildingKind.TownHall) {
          pushTemplate('townHall', b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Shrine) {
          pushTemplate('shrine', b.x, gy, b.y, 0);
          shrineFound = { x: b.x, y: gy, z: b.y };
        } else if (b.kind === BuildingKind.Smithy) {
          pushTemplate('smithy', b.x, gy, b.y, 0);
          const piles = Math.min(4, Math.ceil(b.stockQty / 4));
          for (let i = 0; i < piles; i++) {
            pushTemplate('stockIron', b.x + 0.96 + (i % 2) * 0.34, gy + Math.floor(i / 2) * 0.16, b.y + 0.42, i * 0.4);
          }
        } else if (b.kind === BuildingKind.Granary) {
          pushTemplate('granary', b.x, gy, b.y, 0);
          const crates = Math.min(6, Math.ceil(b.stockQty / 10));
          for (let i = 0; i < crates; i++) {
            pushTemplate('stockCrate', b.x - 0.68 + (i % 3) * 0.34, gy + Math.floor(i / 3) * 0.24, b.y + 0.92, i * 0.2);
          }
        } else if (b.kind === BuildingKind.LumberYard) {
          pushTemplate('lumberYard', b.x, gy, b.y, 0);
          const crates = Math.min(5, Math.ceil(b.stockQty / 12));
          for (let i = 0; i < crates; i++) {
            pushTemplate('stockCrate', b.x - 0.72 + (i % 3) * 0.36, gy + Math.floor(i / 3) * 0.24, b.y + 0.88, 0.15, 1.05);
          }
        } else if (b.kind === BuildingKind.MarketStall) {
          pushTemplate(b.variant % 2 === 0 ? 'marketBlue' : 'marketRed', b.x, gy, b.y, 0);
        } else if (b.kind === BuildingKind.Palisade) {
          pushTemplate('palisade', b.x, gy, b.y, rotY);
        } else if (b.kind === BuildingKind.Gate) {
          pushTemplate('gate', b.x, gy, b.y, rotY);
        } else if (b.kind === BuildingKind.MineEntrance) {
          pushTemplate('mine', b.x, gy, b.y, rotY);
        } else if (b.kind === BuildingKind.TribeTent) {
          pushTemplate('tribeTent', b.x, gy, b.y, (b.id * 1.3) % (Math.PI * 2));
        } else if (b.kind === BuildingKind.TribeFire) {
          pushTemplate('tribeFire', b.x, gy, b.y, 0);
        }
      }

      this.shrinePos = shrineFound;
      this.buildingsMesh.geometry.dispose();
      this.buildingsMesh.geometry = bakeBatchedMesh(batch);
    }

    // Floating spinning golden relic inside the Shrine sanctuary
    if (this.shrinePos) {
      this.relicMesh.visible = true;
      this.relicMesh.position.set(
        this.shrinePos.x,
        this.shrinePos.y + 1.42 + Math.sin(elapsedSec * 2.4) * 0.08,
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
          const gy = sampleTerrainHeight(seed, b.x, b.y);
          const rotY = ((b.id * 17) % 4) * 0.14 - 0.21;
          const cosR = Math.cos(rotY);
          const sinR = Math.sin(rotY);
          const lx = 0.30;
          const lz = 0.66;
          DUMMY.position.set(b.x + lx * cosR + lz * sinR, gy + 0.78, b.y - lx * sinR + lz * cosR);
          DUMMY.rotation.set(0, rotY, 0);
          DUMMY.scale.setScalar(1);
          DUMMY.updateMatrix();
          this.windowGlowMesh.setMatrixAt(winCount++, DUMMY.matrix);
        }
      }
    }
    this.glowWindowMat.opacity = nightLanternStrength * 0.92;
    this.windowGlowMesh.count = winCount;
    this.windowGlowMesh.visible = winCount > 0;
    if (winCount > 0) this.windowGlowMesh.instanceMatrix.needsUpdate = true;
  }

  updateNatureProps(
    chunks: ChunkManager,
    seed: number,
    minWx: number,
    maxWx: number,
    minWz: number,
    maxWz: number,
    elapsedSec: number,
  ): void {
    const snapKey = `${seed}:${Math.floor(minWx / 4)},${Math.ceil(maxWx / 4)},${Math.floor(minWz / 4)},${Math.ceil(maxWz / 4)}`;
    if (snapKey !== this.lastPropKey) {
      this.lastPropKey = snapKey;
      const trees: TreeEntry[] = [];
      const staticBatch: Array<{ geom: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];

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
              const v = ch.propVariant[idx] ?? 0;
              const px = wx + 0.5 + ((v & 1) - 0.5) * 0.24;
              const pz = wz + 0.5 + (((v >> 1) & 1) - 0.5) * 0.24;
              const py = sampleTerrainHeight(seed, px, pz);
              const rotY = v * 1.57 + ((wx * 13 + wz * 29) & 7) * 0.35;

              if (kind === PropKind.OakTree || kind === PropKind.PineTree || kind === PropKind.BirchTree) {
                trees.push({
                  kind,
                  x: px,
                  y: py,
                  z: pz,
                  scale: 0.88 + v * 0.11,
                  rotY,
                  phase: wx * 0.55 + wz * 0.42,
                });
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

      this.cachedTrees = trees;
      this.staticPropsMesh.geometry.dispose();
      this.staticPropsMesh.geometry = bakeBatchedMesh(staticBatch);
      this.staticPropsMesh.visible = staticBatch.length > 0;
    }

    // Wind-swaying 3D Oak, Pine & Birch InstancedMeshes
    let oakC = 0;
    let pineC = 0;
    let birchC = 0;
    for (const t of this.cachedTrees) {
      const swayX = Math.sin(elapsedSec * 1.35 + t.phase) * 0.045;
      const swayZ = Math.cos(elapsedSec * 1.15 + t.phase * 0.7) * 0.032;
      DUMMY.position.set(t.x, t.y - 0.04, t.z);
      DUMMY.rotation.set(swayX, t.rotY, swayZ);
      DUMMY.scale.setScalar(t.scale);
      DUMMY.updateMatrix();
      if (t.kind === PropKind.OakTree && oakC < 180) {
        this.oakMesh.setMatrixAt(oakC++, DUMMY.matrix);
      } else if (t.kind === PropKind.PineTree && pineC < 160) {
        this.pineMesh.setMatrixAt(pineC++, DUMMY.matrix);
      } else if (t.kind === PropKind.BirchTree && birchC < 120) {
        this.birchMesh.setMatrixAt(birchC++, DUMMY.matrix);
      }
    }

    this.oakMesh.count = oakC;
    this.oakMesh.visible = oakC > 0;
    if (oakC > 0) this.oakMesh.instanceMatrix.needsUpdate = true;

    this.pineMesh.count = pineC;
    this.pineMesh.visible = pineC > 0;
    if (pineC > 0) this.pineMesh.instanceMatrix.needsUpdate = true;

    this.birchMesh.count = birchC;
    this.birchMesh.visible = birchC > 0;
    if (birchC > 0) this.birchMesh.instanceMatrix.needsUpdate = true;
  }
}
