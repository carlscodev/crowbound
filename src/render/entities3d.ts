import * as THREE from 'three';
import {
  BodyBuild,
  BuildingKind,
  CitizenActivity,
  FxBurstKind,
  HeldItemKind,
  LivestockSpecies,
  MAX_LIVESTOCK,
  MarineSpecies,
  PetSpecies,
  RoleId,
  SexAge,
  WildlifeSpecies,
} from '../core/constants.ts';
import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';
import {
  mergeColoredGeometries,
  sampleTerrainHeight,
  sampleWalkHeight,
} from './geometryKit.ts';
import {
  computeHybridFootTarget,
  createIkScratch,
  solveTwoBoneIkSagittal,
} from './hybridIk.ts';

const DUMMY = new THREE.Object3D();
const COL = new THREE.Color();
const IK_TMP = createIkScratch();

function createRadialGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 1, size * 0.5, size * 0.5, size * 0.5);
    grad.addColorStop(0.0, 'rgba(255, 232, 166, 0.92)');
    grad.addColorStop(0.28, 'rgba(255, 168, 72, 0.48)');
    grad.addColorStop(0.68, 'rgba(255, 120, 38, 0.14)');
    grad.addColorStop(1.0, 'rgba(255, 90, 20, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const ROLE_COLORS: Record<RoleId, number> = {
  [RoleId.Alcalde]: 0x355885,
  [RoleId.Guardia]: 0x3e6b54,
  [RoleId.Comerciante]: 0xa6443d,
  [RoleId.Constructor]: 0xc28a3d,
  [RoleId.Cazador]: 0x45693d,
  [RoleId.Recolector]: 0x8a613c,
  [RoleId.Pescador]: 0x4d778c,
  [RoleId.Aprendiz]: 0xc9b58e,
};

const ROLE_HAT_COLORS: Record<RoleId, number> = {
  [RoleId.Alcalde]: 0xd8ad45,
  [RoleId.Guardia]: 0x9aa9b8,
  [RoleId.Comerciante]: 0x7a2b2b,
  [RoleId.Constructor]: 0x6b4b2e,
  [RoleId.Cazador]: 0x2f4d2b,
  [RoleId.Recolector]: 0x5c422c,
  [RoleId.Pescador]: 0xd4b672,
  [RoleId.Aprendiz]: 0x70563c,
};

const SKIN_TONES = [0xf5d4b8, 0xecc4a0, 0xd9a67d, 0xc0865c, 0x9c6542, 0x73472c] as const;
const HAIR_TONES = [0x3b2618, 0x1e1b20, 0x7c3e24, 0xd4a246, 0x5c3c24, 0x9a5c32] as const;
const FEMALE_DRESS_ACCENTS = [0xc95a6b, 0x5c85a6, 0x6ca164, 0xc79248, 0x8b63a3, 0xb85648] as const;
const BODY_BUILD_SCALES: Record<BodyBuild, readonly [number, number]> = {
  [BodyBuild.Slim]: [0.84, 1.02],
  [BodyBuild.Athletic]: [1.02, 1.03],
  [BodyBuild.Sturdy]: [1.22, 0.98],
  [BodyBuild.Tall]: [0.95, 1.15],
  [BodyBuild.Short]: [1.04, 0.87],
};

// ---------------- PREMIUM MICRO-VOXEL CHARACTER PARTS ----------------

function buildVoxelTorsoGeo(): THREE.BufferGeometry {
  // Male stepped medieval voxel tunic + leather belt + golden buckle (white tintable base!)
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.32, 0.34, 0.22), color: 0xffffff, position: [0, 0.02, 0] },
    { geometry: new THREE.BoxGeometry(0.34, 0.07, 0.24), color: 0x4a3420, position: [0, -0.10, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.06, 0.25), color: 0xe8be54, position: [0, -0.10, 0.01] },
    { geometry: new THREE.BoxGeometry(0.36, 0.08, 0.23), color: 0xebe6dd, position: [0, 0.16, 0] },
  ]);
}

function buildFemaleVoxelTorsoGeo(): THREE.BufferGeometry {
  // Distinct Female voxel bodice + cinched sash waist + flared medieval skirt/dress hem!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.28, 0.22, 0.20), color: 0xffffff, position: [0, 0.08, 0] },
    { geometry: new THREE.BoxGeometry(0.25, 0.06, 0.21), color: 0xf4ece0, position: [0, 0.18, 0.01] },
    { geometry: new THREE.BoxGeometry(0.30, 0.06, 0.22), color: 0xd9a844, position: [0, -0.04, 0] },
    // Flared layered dress skirt
    { geometry: new THREE.BoxGeometry(0.36, 0.14, 0.28), color: 0xf5f5f5, position: [0, -0.13, 0] },
    { geometry: new THREE.BoxGeometry(0.42, 0.14, 0.32), color: 0xe6e6e6, position: [0, -0.25, 0] },
  ]);
}

function buildFemaleVoxelHairGeo(): THREE.BufferGeometry {
  // Distinct Female longer cascading voxel hair + twin side locks + braided bun!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.32, 0.10, 0.32), color: 0xffffff, position: [0, 0.02, 0] },
    // Cascading back tresses reaching shoulder blades
    { geometry: new THREE.BoxGeometry(0.32, 0.28, 0.10), color: 0xefefef, position: [0, -0.14, -0.14] },
    // Soft side locks framing the face
    { geometry: new THREE.BoxGeometry(0.07, 0.22, 0.10), color: 0xf4f4f4, position: [-0.15, -0.09, 0.06] },
    { geometry: new THREE.BoxGeometry(0.07, 0.22, 0.10), color: 0xf4f4f4, position: [0.15, -0.09, 0.06] },
    // Decorative back bun & ribbon accent
    { geometry: new THREE.BoxGeometry(0.14, 0.14, 0.10), color: 0xe8e8e8, position: [0, -0.02, -0.20] },
    { geometry: new THREE.BoxGeometry(0.26, 0.045, 0.06), color: 0xe3626a, position: [0, 0.08, 0.13] },
  ]);
}

function buildPistolGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.055, 0.07, 0.24), color: 0x383f48, position: [0, 0.05, 0.08] },
    { geometry: new THREE.BoxGeometry(0.05, 0.13, 0.07), color: 0x6e4828, position: [0, -0.04, -0.02], rotation: [0.22, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.03, 0.03, 0.06), color: 0xdcb44e, position: [0, 0.08, 0.18] },
  ]);
}

function buildRifleGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.05, 0.055, 0.56), color: 0x333a42, position: [0, 0.04, 0.24] },
    { geometry: new THREE.BoxGeometry(0.06, 0.10, 0.36), color: 0x734a27, position: [0, -0.01, -0.02] },
    { geometry: new THREE.BoxGeometry(0.055, 0.12, 0.14), color: 0x5c3a1e, position: [0, -0.03, -0.22] },
    { geometry: new THREE.BoxGeometry(0.035, 0.04, 0.04), color: 0xe8c456, position: [0, 0.08, 0.48] },
  ]);
}

// ---------------- PURE VOXEL BARNYARD LIVESTOCK (HEN, ROOSTER, COW, SHEEP, PIG) ----------------

function buildHenGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.22, 0.18, 0.28), color: 0xf4ede0, position: [0, 0.17, 0] },
    { geometry: new THREE.BoxGeometry(0.14, 0.14, 0.14), color: 0xfaf5eb, position: [0, 0.28, 0.14] },
    { geometry: new THREE.BoxGeometry(0.06, 0.05, 0.08), color: 0xe69c2e, position: [0, 0.27, 0.24] },
    { geometry: new THREE.BoxGeometry(0.04, 0.07, 0.08), color: 0xd43832, position: [0, 0.37, 0.14] },
    { geometry: new THREE.BoxGeometry(0.10, 0.12, 0.08), color: 0xe4dac8, position: [0, 0.24, -0.16] },
    { geometry: new THREE.BoxGeometry(0.04, 0.10, 0.04), color: 0xd98b24, position: [-0.06, 0.05, 0.02] },
    { geometry: new THREE.BoxGeometry(0.04, 0.10, 0.04), color: 0xd98b24, position: [0.06, 0.05, 0.02] },
  ]);
}

function buildRoosterGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.24, 0.20, 0.30), color: 0x8f3a28, position: [0, 0.20, 0] },
    { geometry: new THREE.BoxGeometry(0.16, 0.16, 0.16), color: 0xb85232, position: [0, 0.34, 0.15] },
    { geometry: new THREE.BoxGeometry(0.06, 0.05, 0.09), color: 0xefa530, position: [0, 0.33, 0.26] },
    { geometry: new THREE.BoxGeometry(0.05, 0.11, 0.12), color: 0xe32d2d, position: [0, 0.46, 0.15] },
    { geometry: new THREE.BoxGeometry(0.12, 0.22, 0.12), color: 0x244f3c, position: [0, 0.32, -0.18], rotation: [-0.35, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.04, 0.12, 0.04), color: 0xd98b24, position: [-0.06, 0.06, 0.02] },
    { geometry: new THREE.BoxGeometry(0.04, 0.12, 0.04), color: 0xd98b24, position: [0.06, 0.06, 0.02] },
  ]);
}

function buildCowGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.46, 0.42, 0.78), color: 0xf4f0e8, position: [0, 0.48, 0] },
    // Classic dark dairy cow spots
    { geometry: new THREE.BoxGeometry(0.48, 0.20, 0.26), color: 0x2a2726, position: [0, 0.52, -0.12] },
    { geometry: new THREE.BoxGeometry(0.48, 0.16, 0.20), color: 0x2a2726, position: [0, 0.44, 0.22] },
    // Cow head, pink muzzle & short horns
    { geometry: new THREE.BoxGeometry(0.32, 0.30, 0.30), color: 0xf0ebe2, position: [0, 0.62, 0.46] },
    { geometry: new THREE.BoxGeometry(0.24, 0.14, 0.12), color: 0xe8a5a8, position: [0, 0.54, 0.62] },
    { geometry: new THREE.BoxGeometry(0.06, 0.12, 0.06), color: 0xd8cdb8, position: [-0.15, 0.80, 0.44] },
    { geometry: new THREE.BoxGeometry(0.06, 0.12, 0.06), color: 0xd8cdb8, position: [0.15, 0.80, 0.44] },
    { geometry: new THREE.BoxGeometry(0.18, 0.10, 0.18), color: 0xeba7ac, position: [0, 0.24, -0.12] },
    // 4 sturdy legs
    { geometry: new THREE.BoxGeometry(0.11, 0.30, 0.11), color: 0x3b3532, position: [-0.14, 0.15, 0.26] },
    { geometry: new THREE.BoxGeometry(0.11, 0.30, 0.11), color: 0x3b3532, position: [0.14, 0.15, 0.26] },
    { geometry: new THREE.BoxGeometry(0.11, 0.30, 0.11), color: 0x3b3532, position: [-0.14, 0.15, -0.26] },
    { geometry: new THREE.BoxGeometry(0.11, 0.30, 0.11), color: 0x3b3532, position: [0.14, 0.15, -0.26] },
  ]);
}

function buildSheepGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    // Fluffy cream-white wool block body
    { geometry: new THREE.BoxGeometry(0.42, 0.36, 0.56), color: 0xf7f4ec, position: [0, 0.36, 0] },
    { geometry: new THREE.BoxGeometry(0.36, 0.10, 0.46), color: 0xede8dc, position: [0, 0.56, 0] },
    // Dark charcoal face + wool crown
    { geometry: new THREE.BoxGeometry(0.22, 0.22, 0.24), color: 0x383432, position: [0, 0.44, 0.34] },
    { geometry: new THREE.BoxGeometry(0.24, 0.10, 0.18), color: 0xf7f4ec, position: [0, 0.56, 0.30] },
    { geometry: new THREE.BoxGeometry(0.08, 0.22, 0.08), color: 0x2f2b29, position: [-0.12, 0.11, 0.18] },
    { geometry: new THREE.BoxGeometry(0.08, 0.22, 0.08), color: 0x2f2b29, position: [0.12, 0.11, 0.18] },
    { geometry: new THREE.BoxGeometry(0.08, 0.22, 0.08), color: 0x2f2b29, position: [-0.12, 0.11, -0.18] },
    { geometry: new THREE.BoxGeometry(0.08, 0.22, 0.08), color: 0x2f2b29, position: [0.12, 0.11, -0.18] },
  ]);
}

function buildPigGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.36, 0.30, 0.54), color: 0xf09fa4, position: [0, 0.29, 0] },
    { geometry: new THREE.BoxGeometry(0.28, 0.26, 0.26), color: 0xf5acb0, position: [0, 0.32, 0.32] },
    { geometry: new THREE.BoxGeometry(0.16, 0.12, 0.09), color: 0xd97b82, position: [0, 0.28, 0.47] },
    { geometry: new THREE.BoxGeometry(0.07, 0.08, 0.05), color: 0xe68d94, position: [-0.12, 0.44, 0.32] },
    { geometry: new THREE.BoxGeometry(0.07, 0.08, 0.05), color: 0xe68d94, position: [0.12, 0.44, 0.32] },
    { geometry: new THREE.BoxGeometry(0.08, 0.16, 0.08), color: 0xd9848b, position: [-0.12, 0.08, 0.17] },
    { geometry: new THREE.BoxGeometry(0.08, 0.16, 0.08), color: 0xd9848b, position: [0.12, 0.08, 0.17] },
    { geometry: new THREE.BoxGeometry(0.08, 0.16, 0.08), color: 0xd9848b, position: [-0.12, 0.08, -0.17] },
    { geometry: new THREE.BoxGeometry(0.08, 0.16, 0.08), color: 0xd9848b, position: [0.12, 0.08, -0.17] },
  ]);
}

function buildVoxelHeadGeo(): THREE.BufferGeometry {
  // Expressive Stonehearth/Hytale micro-voxel head with pixel eyes, brows & tiny voxel nose!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.28, 0.28, 0.28), color: 0xffffff, position: [0, 0, 0] },
    // Crisp dark pixel eyes on +Z face
    { geometry: new THREE.BoxGeometry(0.045, 0.055, 0.02), color: 0x1c1e24, position: [-0.065, 0.01, 0.145] },
    { geometry: new THREE.BoxGeometry(0.045, 0.055, 0.02), color: 0x1c1e24, position: [0.065, 0.01, 0.145] },
    // Tiny specular eye highlights
    { geometry: new THREE.BoxGeometry(0.018, 0.018, 0.024), color: 0xffffff, position: [-0.055, 0.026, 0.146] },
    { geometry: new THREE.BoxGeometry(0.018, 0.018, 0.024), color: 0xffffff, position: [0.075, 0.026, 0.146] },
    // Tiny voxel nose
    { geometry: new THREE.BoxGeometry(0.04, 0.04, 0.03), color: 0xe2b494, position: [0, -0.025, 0.15] },
  ]);
}

function buildVoxelHatGeo(): THREE.BufferGeometry {
  // Stepped micro-voxel cap / hair / helmet / royal Elegido crown
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.32, 0.11, 0.32), color: 0xffffff, position: [0, 0.02, 0] },
    { geometry: new THREE.BoxGeometry(0.24, 0.08, 0.24), color: 0xefefef, position: [0, 0.11, -0.01] },
    { geometry: new THREE.BoxGeometry(0.32, 0.09, 0.08), color: 0xdedede, position: [0, -0.05, -0.13] },
  ]);
}

// ---------------- PURE VOXEL ANIMALS, CARRIAGE & FLAPPING CROWS ----------------

function buildDogGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.24, 0.22, 0.46), color: 0xa66b3a, position: [0, 0.24, 0] },
    { geometry: new THREE.BoxGeometry(0.20, 0.20, 0.22), color: 0xb87b46, position: [0, 0.35, 0.26] },
    { geometry: new THREE.BoxGeometry(0.12, 0.10, 0.12), color: 0x3b281c, position: [0, 0.30, 0.39] },
    { geometry: new THREE.BoxGeometry(0.04, 0.04, 0.02), color: 0x1a1c20, position: [-0.055, 0.38, 0.375] },
    { geometry: new THREE.BoxGeometry(0.04, 0.04, 0.02), color: 0x1a1c20, position: [0.055, 0.38, 0.375] },
    { geometry: new THREE.BoxGeometry(0.06, 0.10, 0.06), color: 0x764825, position: [-0.08, 0.46, 0.24] },
    { geometry: new THREE.BoxGeometry(0.06, 0.10, 0.06), color: 0x764825, position: [0.08, 0.46, 0.24] },
    { geometry: new THREE.BoxGeometry(0.22, 0.06, 0.08), color: 0xc93f39, position: [0, 0.29, 0.16] },
    { geometry: new THREE.BoxGeometry(0.07, 0.18, 0.07), color: 0x8f592d, position: [0, 0.38, -0.26] },
    { geometry: new THREE.BoxGeometry(0.07, 0.18, 0.07), color: 0x8c562c, position: [-0.08, 0.09, 0.15] },
    { geometry: new THREE.BoxGeometry(0.07, 0.18, 0.07), color: 0x8c562c, position: [0.08, 0.09, 0.15] },
    { geometry: new THREE.BoxGeometry(0.07, 0.18, 0.07), color: 0x8c562c, position: [-0.08, 0.09, -0.15] },
    { geometry: new THREE.BoxGeometry(0.07, 0.18, 0.07), color: 0x8c562c, position: [0.08, 0.09, -0.15] },
  ]);
}

function buildCatGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.18, 0.16, 0.34), color: 0xd98a3f, position: [0, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(0.16, 0.16, 0.16), color: 0xe69c52, position: [0, 0.27, 0.19] },
    { geometry: new THREE.BoxGeometry(0.03, 0.03, 0.02), color: 0x1a1c20, position: [-0.04, 0.29, 0.275] },
    { geometry: new THREE.BoxGeometry(0.03, 0.03, 0.02), color: 0x1a1c20, position: [0.04, 0.29, 0.275] },
    { geometry: new THREE.BoxGeometry(0.05, 0.07, 0.05), color: 0xc2722c, position: [-0.055, 0.37, 0.18] },
    { geometry: new THREE.BoxGeometry(0.05, 0.07, 0.05), color: 0xc2722c, position: [0.055, 0.37, 0.18] },
    { geometry: new THREE.BoxGeometry(0.05, 0.24, 0.05), color: 0xc2722c, position: [0, 0.32, -0.18] },
    { geometry: new THREE.BoxGeometry(0.05, 0.12, 0.05), color: 0xbe7430, position: [-0.06, 0.06, 0.10] },
    { geometry: new THREE.BoxGeometry(0.05, 0.12, 0.05), color: 0xbe7430, position: [0.06, 0.06, 0.10] },
    { geometry: new THREE.BoxGeometry(0.05, 0.12, 0.05), color: 0xbe7430, position: [-0.06, 0.06, -0.10] },
    { geometry: new THREE.BoxGeometry(0.05, 0.12, 0.05), color: 0xbe7430, position: [0.06, 0.06, -0.10] },
  ]);
}

function buildDeerGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.30, 0.30, 0.68), color: 0x9e6f45, position: [0, 0.46, 0] },
    { geometry: new THREE.BoxGeometry(0.16, 0.36, 0.18), color: 0x9e6f45, position: [0, 0.70, 0.26] },
    { geometry: new THREE.BoxGeometry(0.18, 0.18, 0.28), color: 0xab7c50, position: [0, 0.88, 0.36] },
    // Crisp stepped voxel branching antlers!
    { geometry: new THREE.BoxGeometry(0.04, 0.28, 0.04), color: 0xdfd2ba, position: [-0.08, 1.08, 0.32] },
    { geometry: new THREE.BoxGeometry(0.04, 0.28, 0.04), color: 0xdfd2ba, position: [0.08, 1.08, 0.32] },
    { geometry: new THREE.BoxGeometry(0.14, 0.04, 0.04), color: 0xe6dac4, position: [-0.14, 1.14, 0.34] },
    { geometry: new THREE.BoxGeometry(0.14, 0.04, 0.04), color: 0xe6dac4, position: [0.14, 1.14, 0.34] },
    { geometry: new THREE.BoxGeometry(0.04, 0.12, 0.04), color: 0xe6dac4, position: [-0.19, 1.22, 0.34] },
    { geometry: new THREE.BoxGeometry(0.04, 0.12, 0.04), color: 0xe6dac4, position: [0.19, 1.22, 0.34] },
    { geometry: new THREE.BoxGeometry(0.10, 0.10, 0.10), color: 0xf4eee2, position: [0, 0.54, -0.36] },
    { geometry: new THREE.BoxGeometry(0.07, 0.38, 0.07), color: 0x7c5332, position: [-0.10, 0.19, 0.24] },
    { geometry: new THREE.BoxGeometry(0.07, 0.38, 0.07), color: 0x7c5332, position: [0.10, 0.19, 0.24] },
    { geometry: new THREE.BoxGeometry(0.07, 0.38, 0.07), color: 0x7c5332, position: [-0.10, 0.19, -0.24] },
    { geometry: new THREE.BoxGeometry(0.07, 0.38, 0.07), color: 0x7c5332, position: [0.10, 0.19, -0.24] },
  ]);
}

function buildBoarGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.36, 0.30, 0.54), color: 0x574336, position: [0, 0.27, 0] },
    { geometry: new THREE.BoxGeometry(0.28, 0.24, 0.24), color: 0x4b392e, position: [0, 0.27, 0.32] },
    { geometry: new THREE.BoxGeometry(0.16, 0.10, 0.10), color: 0x7d6152, position: [0, 0.22, 0.45] },
    { geometry: new THREE.BoxGeometry(0.04, 0.11, 0.04), color: 0xf2ead7, position: [-0.11, 0.24, 0.46] },
    { geometry: new THREE.BoxGeometry(0.04, 0.11, 0.04), color: 0xf2ead7, position: [0.11, 0.24, 0.46] },
    { geometry: new THREE.BoxGeometry(0.08, 0.14, 0.08), color: 0x3b2c23, position: [-0.12, 0.07, 0.16] },
    { geometry: new THREE.BoxGeometry(0.08, 0.14, 0.08), color: 0x3b2c23, position: [0.12, 0.07, 0.16] },
    { geometry: new THREE.BoxGeometry(0.08, 0.14, 0.08), color: 0x3b2c23, position: [-0.12, 0.07, -0.16] },
    { geometry: new THREE.BoxGeometry(0.08, 0.14, 0.08), color: 0x3b2c23, position: [0.12, 0.07, -0.16] },
  ]);
}

function buildWolfGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.26, 0.26, 0.62), color: 0x5c636b, position: [0, 0.30, 0] },
    { geometry: new THREE.BoxGeometry(0.22, 0.22, 0.26), color: 0x6c737c, position: [0, 0.40, 0.34] },
    { geometry: new THREE.BoxGeometry(0.12, 0.10, 0.16), color: 0x454b52, position: [0, 0.36, 0.49] },
    { geometry: new THREE.BoxGeometry(0.04, 0.04, 0.02), color: 0xffc84a, position: [-0.06, 0.42, 0.475] },
    { geometry: new THREE.BoxGeometry(0.04, 0.04, 0.02), color: 0xffc84a, position: [0.06, 0.42, 0.475] },
    { geometry: new THREE.BoxGeometry(0.06, 0.10, 0.06), color: 0x454b52, position: [-0.07, 0.54, 0.32] },
    { geometry: new THREE.BoxGeometry(0.06, 0.10, 0.06), color: 0x454b52, position: [0.07, 0.54, 0.32] },
    { geometry: new THREE.BoxGeometry(0.08, 0.08, 0.30), color: 0x4e545c, position: [0, 0.34, -0.38] },
    { geometry: new THREE.BoxGeometry(0.07, 0.24, 0.07), color: 0x474d54, position: [-0.09, 0.12, 0.22] },
    { geometry: new THREE.BoxGeometry(0.07, 0.24, 0.07), color: 0x474d54, position: [0.09, 0.12, 0.22] },
    { geometry: new THREE.BoxGeometry(0.07, 0.24, 0.07), color: 0x474d54, position: [-0.09, 0.12, -0.22] },
    { geometry: new THREE.BoxGeometry(0.07, 0.24, 0.07), color: 0x474d54, position: [0.09, 0.12, -0.22] },
  ]);
}

function buildHorseGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.46, 0.42, 0.96), color: 0x7c4a28, position: [0, 0.62, 0] },
    { geometry: new THREE.BoxGeometry(0.24, 0.46, 0.26), color: 0x734222, position: [0, 0.92, 0.42] },
    { geometry: new THREE.BoxGeometry(0.22, 0.22, 0.40), color: 0x693b1d, position: [0, 1.08, 0.62] },
    { geometry: new THREE.BoxGeometry(0.08, 0.44, 0.12), color: 0x2b1a10, position: [0, 0.98, 0.30] },
    { geometry: new THREE.BoxGeometry(0.10, 0.42, 0.12), color: 0x2b1a10, position: [0, 0.56, -0.52] },
    { geometry: new THREE.BoxGeometry(0.32, 0.34, 0.10), color: 0x3b2618, position: [0, 0.72, 0.32] },
    { geometry: new THREE.BoxGeometry(0.11, 0.48, 0.11), color: 0x5c341a, position: [-0.14, 0.24, 0.34] },
    { geometry: new THREE.BoxGeometry(0.11, 0.48, 0.11), color: 0x5c341a, position: [0.14, 0.24, 0.34] },
    { geometry: new THREE.BoxGeometry(0.11, 0.48, 0.11), color: 0x5c341a, position: [-0.14, 0.24, -0.34] },
    { geometry: new THREE.BoxGeometry(0.11, 0.48, 0.11), color: 0x5c341a, position: [0.14, 0.24, -0.34] },
  ]);
}

function buildWagonBodyGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.94, 0.12, 1.28), color: 0x7c5734, position: [0, 0.38, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.42, 1.28), color: 0x6a492b, position: [-0.45, 0.62, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.42, 1.28), color: 0x6a492b, position: [0.45, 0.62, 0] },
    { geometry: new THREE.BoxGeometry(0.94, 0.42, 0.08), color: 0x5e4025, position: [0, 0.62, -0.62] },
    { geometry: new THREE.BoxGeometry(0.94, 0.46, 0.09), color: 0x5e4025, position: [0, 0.64, 0.62] },
    // Arched pioneer canvas wagon canopy ribs!
    { geometry: new THREE.BoxGeometry(0.90, 0.08, 0.92), color: 0xeee4cf, position: [0, 1.18, -0.06] },
    { geometry: new THREE.BoxGeometry(0.06, 0.36, 0.92), color: 0xe3d7be, position: [-0.44, 0.98, -0.06] },
    { geometry: new THREE.BoxGeometry(0.06, 0.36, 0.92), color: 0xe3d7be, position: [0.44, 0.98, -0.06] },
    { geometry: new THREE.BoxGeometry(0.06, 0.06, 0.92), color: 0x543a22, position: [-0.24, 0.48, 1.02] },
    { geometry: new THREE.BoxGeometry(0.06, 0.06, 0.92), color: 0x543a22, position: [0.24, 0.48, 1.02] },
    { geometry: new THREE.BoxGeometry(1.12, 0.07, 0.07), color: 0x383e45, position: [0, 0.28, 0.38] },
    { geometry: new THREE.BoxGeometry(1.12, 0.07, 0.07), color: 0x383e45, position: [0, 0.28, -0.38] },
  ]);
}

function buildVoxelWheelGeo(): THREE.BufferGeometry {
  // Crisp stepped voxel wagon wheel (pure boxes!)
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.08, 0.48, 0.10), color: 0x4d341f, position: [0, 0, 0.20] },
    { geometry: new THREE.BoxGeometry(0.08, 0.48, 0.10), color: 0x4d341f, position: [0, 0, -0.20] },
    { geometry: new THREE.BoxGeometry(0.08, 0.10, 0.48), color: 0x4d341f, position: [0, 0.20, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.10, 0.48), color: 0x4d341f, position: [0, -0.20, 0] },
    { geometry: new THREE.BoxGeometry(0.06, 0.42, 0.05), color: 0x6f4d2e },
    { geometry: new THREE.BoxGeometry(0.06, 0.05, 0.42), color: 0x6f4d2e },
    { geometry: new THREE.BoxGeometry(0.10, 0.11, 0.11), color: 0x3a3f46 },
  ]);
}

function buildArrowGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.035, 0.035, 0.60), color: 0xc29e68 },
    { geometry: new THREE.BoxGeometry(0.07, 0.07, 0.12), color: 0xd0d8e0, position: [0, 0, 0.32] },
    { geometry: new THREE.BoxGeometry(0.10, 0.03, 0.14), color: 0xd8463e, position: [0, 0, -0.26] },
  ]);
}

function buildBowGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.04, 0.26, 0.05), color: 0x7c532e, position: [0, 0, 0.08] },
    { geometry: new THREE.BoxGeometry(0.04, 0.14, 0.05), color: 0x7c532e, position: [0, 0.18, 0.03] },
    { geometry: new THREE.BoxGeometry(0.04, 0.14, 0.05), color: 0x7c532e, position: [0, -0.18, 0.03] },
    { geometry: new THREE.BoxGeometry(0.018, 0.44, 0.018), color: 0xeae2ce, position: [0, 0, -0.02] },
  ]);
}

function buildTorchGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.055, 0.40, 0.055), color: 0x5c3f24, position: [0, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(0.085, 0.12, 0.085), color: 0x3b2718, position: [0, 0.38, 0] },
  ]);
}

function buildWaterBucketGeo(): THREE.BufferGeometry {
  // Hollow open-topped oak stave bucket with iron hoops so animated sloshing water inside is clearly visible!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.22, 0.04, 0.22), color: 0x6e4a28, position: [0, -0.10, 0] },
    { geometry: new THREE.BoxGeometry(0.24, 0.22, 0.04), color: 0x865b33, position: [0, 0.01, 0.10] },
    { geometry: new THREE.BoxGeometry(0.24, 0.22, 0.04), color: 0x865b33, position: [0, 0.01, -0.10] },
    { geometry: new THREE.BoxGeometry(0.04, 0.22, 0.20), color: 0x7b532e, position: [-0.10, 0.01, 0] },
    { geometry: new THREE.BoxGeometry(0.04, 0.22, 0.20), color: 0x7b532e, position: [0.10, 0.01, 0] },
    // Iron rim hoops & bail handle
    { geometry: new THREE.BoxGeometry(0.26, 0.035, 0.26), color: 0x3a424c, position: [0, 0.07, 0] },
    { geometry: new THREE.BoxGeometry(0.26, 0.035, 0.26), color: 0x3a424c, position: [0, -0.05, 0] },
    { geometry: new THREE.BoxGeometry(0.24, 0.03, 0.03), color: 0x4b5460, position: [0, 0.18, 0] },
  ]);
}

function buildFuelCanGeo(): THREE.BufferGeometry {
  // Red steel gasoline jerrycan with top handle & brass pouring spout
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.18, 0.24, 0.12), color: 0xc43b34, position: [0, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.14, 0.05, 0.04), color: 0x9c2a24, position: [0, 0.14, 0] },
    { geometry: new THREE.BoxGeometry(0.05, 0.08, 0.05), color: 0xe6be4a, position: [0.07, 0.14, 0], rotation: [0, 0, -0.45] },
  ]);
}

function buildWineGobletGeo(): THREE.BufferGeometry {
  // Golden festival wine chalice filled with ruby wine
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.09, 0.03, 0.09), color: 0xdca836, position: [0, -0.08, 0] },
    { geometry: new THREE.BoxGeometry(0.04, 0.08, 0.04), color: 0xe8ba46, position: [0, -0.03, 0] },
    { geometry: new THREE.BoxGeometry(0.11, 0.09, 0.11), color: 0xf4cb54, position: [0, 0.05, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.03, 0.08), color: 0x8e1d32, position: [0, 0.09, 0] },
  ]);
}

function buildTroutGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.10, 0.10, 0.34), color: 0x5c9eb5, position: [0, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.09, 0.05, 0.28), color: 0xd6e8ee, position: [0, -0.04, 0] },
    { geometry: new THREE.BoxGeometry(0.04, 0.07, 0.10), color: 0xe08242, position: [0, 0.07, -0.02] },
    { geometry: new THREE.BoxGeometry(0.04, 0.12, 0.10), color: 0x498499, position: [0, 0, -0.22] },
  ]);
}

function buildCarpGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.13, 0.12, 0.36), color: 0xe87b32, position: [0, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.14, 0.09, 0.12), color: 0xf6ebd4, position: [0, 0.01, 0.05] },
    { geometry: new THREE.BoxGeometry(0.05, 0.14, 0.12), color: 0xf09446, position: [0, 0, -0.23] },
  ]);
}

function buildRiverTurtleGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.28, 0.10, 0.32), color: 0x3b6e3f, position: [0, 0.04, 0] },
    { geometry: new THREE.BoxGeometry(0.20, 0.06, 0.22), color: 0x4f8a4c, position: [0, 0.11, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.09, 0.14), color: 0x679e54, position: [0, 0.04, 0.21] },
    { geometry: new THREE.BoxGeometry(0.12, 0.04, 0.08), color: 0x5c914b, position: [-0.17, 0.01, 0.10] },
    { geometry: new THREE.BoxGeometry(0.12, 0.04, 0.08), color: 0x5c914b, position: [0.17, 0.01, 0.10] },
    { geometry: new THREE.BoxGeometry(0.10, 0.04, 0.08), color: 0x5c914b, position: [-0.16, 0.01, -0.11] },
    { geometry: new THREE.BoxGeometry(0.10, 0.04, 0.08), color: 0x5c914b, position: [0.16, 0.01, -0.11] },
  ]);
}

function buildRiverCrabGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.22, 0.08, 0.16), color: 0xd44938, position: [0, 0.05, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.08, 0.10), color: 0xe65c47, position: [-0.14, 0.08, 0.12] },
    { geometry: new THREE.BoxGeometry(0.08, 0.08, 0.10), color: 0xe65c47, position: [0.14, 0.08, 0.12] },
    { geometry: new THREE.BoxGeometry(0.32, 0.03, 0.04), color: 0xb5392a, position: [0, 0.03, -0.02] },
    { geometry: new THREE.BoxGeometry(0.30, 0.03, 0.04), color: 0xb5392a, position: [0, 0.03, 0.05] },
  ]);
}

function buildVoxelCrowGeo(): THREE.BufferGeometry {
  // Iconic soaring Valdecuervo Voxel Crow!
  return mergeColoredGeometries([
    { geometry: new THREE.BoxGeometry(0.16, 0.12, 0.36), color: 0x1b1e26, position: [0, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.12, 0.10, 0.12), color: 0x242834, position: [0, 0.04, 0.20] },
    { geometry: new THREE.BoxGeometry(0.05, 0.05, 0.10), color: 0xdba83d, position: [0, 0.02, 0.30] },
    { geometry: new THREE.BoxGeometry(0.46, 0.04, 0.18), color: 0x1e222c, position: [-0.28, 0.04, 0.02] },
    { geometry: new THREE.BoxGeometry(0.46, 0.04, 0.18), color: 0x1e222c, position: [0.28, 0.04, 0.02] },
    { geometry: new THREE.BoxGeometry(0.16, 0.04, 0.14), color: 0x161920, position: [0, 0, -0.24] },
  ]);
}

/**
 * Premium Voxel + Hybrid 2-Bone IK Living Entities Renderer:
 * - 10-part articulated voxel humanoids solved with analytic Law-of-Cosines 2-Bone IK
 *   for ground-slope foot planting, natural knee/elbow flexion, dual-arm cargo carry,
 *   bow draw, torch holding, and overhead work/combat strikes!
 * - Pure voxel animals with slope-aligned body pitch, Pioneer Horse Supply Wagon with canvas arch,
 *   10 soaring Valdecuervo voxel crows, volumetric voxel fires, additive glow halos & Pioneer Beacon.
 */
export class LivingEntities3D {
  readonly group = new THREE.Group();

  private readonly stdMat: THREE.MeshLambertMaterial;
  private readonly whiteStdMat: THREE.MeshLambertMaterial;
  private readonly flameOuterMat: THREE.MeshBasicMaterial;
  private readonly flameCoreMat: THREE.MeshBasicMaterial;
  private readonly glowHaloMat: THREE.MeshBasicMaterial;
  private readonly smokeMat: THREE.MeshBasicMaterial;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private readonly shockMat: THREE.MeshBasicMaterial;
  private readonly beaconBeamMat: THREE.MeshBasicMaterial;

  // Articulated 10-Part Hybrid IK Voxel Humanoid InstancedMeshes (Distinct Male & Female Voxel Skins!)
  private readonly torsoMesh: THREE.InstancedMesh;
  private readonly femaleTorsoMesh: THREE.InstancedMesh;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly hatMesh: THREE.InstancedMesh;
  private readonly femaleHairMesh: THREE.InstancedMesh;
  private readonly upperLimbMesh: THREE.InstancedMesh;
  private readonly lowerLimbMesh: THREE.InstancedMesh;

  // Visible 3D Voxel Hand-Held Item InstancedMeshes
  private readonly carryItemMesh: THREE.InstancedMesh;
  private readonly toolWeaponMesh: THREE.InstancedMesh;
  private readonly pistolItemMesh: THREE.InstancedMesh;
  private readonly rifleItemMesh: THREE.InstancedMesh;
  private readonly bowItemMesh: THREE.InstancedMesh;
  private readonly torchItemMesh: THREE.InstancedMesh;
  private readonly waterBucketMesh: THREE.InstancedMesh;
  private readonly bucketWaterMesh: THREE.InstancedMesh;
  private readonly fuelCanMesh: THREE.InstancedMesh;
  private readonly wineGobletMesh: THREE.InstancedMesh;

  // Voxel Animals, Barnyard Livestock, Marine Creatures, Water Droplets, Wagon & Soaring Valdecuervo Crows
  private readonly dogMesh: THREE.InstancedMesh;
  private readonly catMesh: THREE.InstancedMesh;
  private readonly henMesh: THREE.InstancedMesh;
  private readonly roosterMesh: THREE.InstancedMesh;
  private readonly cowMesh: THREE.InstancedMesh;
  private readonly sheepMesh: THREE.InstancedMesh;
  private readonly pigMesh: THREE.InstancedMesh;
  private readonly deerMesh: THREE.InstancedMesh;
  private readonly boarMesh: THREE.InstancedMesh;
  private readonly wolfMesh: THREE.InstancedMesh;
  private readonly troutMesh: THREE.InstancedMesh;
  private readonly carpMesh: THREE.InstancedMesh;
  private readonly turtleMesh: THREE.InstancedMesh;
  private readonly crabMesh: THREE.InstancedMesh;
  private readonly waterDropMesh: THREE.InstancedMesh;
  private readonly horseMesh: THREE.InstancedMesh;
  private readonly wagonMesh: THREE.InstancedMesh;
  private readonly wheelMesh: THREE.InstancedMesh;
  private readonly cargoOreMesh: THREE.InstancedMesh;
  private readonly crowMesh: THREE.InstancedMesh;

  // Voxel Fire, Glow Halos, Smoke, Arrows, Chosen Halos, Power Shockwaves & Pioneer Waypoint Beacon
  private readonly flameOuterMesh: THREE.InstancedMesh;
  private readonly flameCoreMesh: THREE.InstancedMesh;
  private readonly glowHaloMesh: THREE.InstancedMesh;
  private readonly emberMesh: THREE.InstancedMesh;
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly arrowMesh: THREE.InstancedMesh;
  private readonly bulletMesh: THREE.InstancedMesh;
  private readonly haloMesh: THREE.InstancedMesh;
  private readonly shockMesh: THREE.InstancedMesh;
  private readonly pioneerBeaconMesh: THREE.Mesh;

  private readonly prevPos = new Map<string, { x: number; z: number; yaw: number; speed: number }>();

  constructor(_grainTexture: THREE.Texture) {
    // Pure voxel BoxGeometries already carry exact flat face normals -> vertex-lit Lambert = 10x faster on mobile GPUs!
    this.stdMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
    });

    this.whiteStdMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      color: 0xffffff,
    });

    const plainWhiteMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
    });

    this.flameOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff6b1c,
      transparent: true,
      opacity: 0.90,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.flameCoreMat = new THREE.MeshBasicMaterial({
      color: 0xfff0a8,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.glowHaloMat = new THREE.MeshBasicMaterial({
      map: createRadialGlowTexture(),
      color: 0xffb85c,
      transparent: true,
      opacity: 0.54,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.smokeMat = new THREE.MeshBasicMaterial({
      color: 0xdcdcd6,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });

    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.shockMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.beaconBeamMat = new THREE.MeshBasicMaterial({
      color: 0xffd55c,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const addInst = (
      geom: THREE.BufferGeometry,
      mat: THREE.Material,
      max: number,
      castShadow = true,
      receiveShadow = true,
    ): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(geom, mat, max);
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };

    const MAX_HUMANS = 96;
    this.torsoMesh = addInst(buildVoxelTorsoGeo(), this.whiteStdMat, MAX_HUMANS, true, true);
    this.femaleTorsoMesh = addInst(buildFemaleVoxelTorsoGeo(), this.whiteStdMat, MAX_HUMANS, true, true);
    this.headMesh = addInst(buildVoxelHeadGeo(), this.whiteStdMat, MAX_HUMANS, false, true);
    this.hatMesh = addInst(buildVoxelHatGeo(), this.whiteStdMat, MAX_HUMANS, false, true);
    this.femaleHairMesh = addInst(buildFemaleVoxelHairGeo(), this.whiteStdMat, MAX_HUMANS, false, true);
    this.upperLimbMesh = addInst(new THREE.BoxGeometry(0.095, 0.19, 0.095), plainWhiteMat, MAX_HUMANS * 4, false, true);
    this.lowerLimbMesh = addInst(new THREE.BoxGeometry(0.088, 0.19, 0.095), plainWhiteMat, MAX_HUMANS * 4, false, true);

    this.carryItemMesh = addInst(new THREE.BoxGeometry(0.24, 0.20, 0.22), plainWhiteMat, MAX_HUMANS, false, true);
    this.toolWeaponMesh = addInst(new THREE.BoxGeometry(0.06, 0.62, 0.06), plainWhiteMat, MAX_HUMANS, false, true);
    this.pistolItemMesh = addInst(buildPistolGeo(), this.stdMat, 32, false, true);
    this.rifleItemMesh = addInst(buildRifleGeo(), this.stdMat, 32, false, true);
    this.bowItemMesh = addInst(buildBowGeo(), this.stdMat, 32, false, true);
    this.torchItemMesh = addInst(buildTorchGeo(), this.stdMat, 48, false, true);
    this.waterBucketMesh = addInst(buildWaterBucketGeo(), this.stdMat, 32, false, true);
    const bucketWaterMat = new THREE.MeshBasicMaterial({ color: 0x46c8ff, transparent: true, opacity: 0.9 });
    this.bucketWaterMesh = addInst(new THREE.BoxGeometry(0.17, 0.14, 0.17), bucketWaterMat, 32, false, false);
    this.fuelCanMesh = addInst(buildFuelCanGeo(), this.stdMat, 16, false, true);
    this.wineGobletMesh = addInst(buildWineGobletGeo(), this.stdMat, 32, false, true);

    this.dogMesh = addInst(buildDogGeo(), this.stdMat, 16, false, true);
    this.catMesh = addInst(buildCatGeo(), this.stdMat, 16, false, true);
    this.henMesh = addInst(buildHenGeo(), this.stdMat, MAX_LIVESTOCK, false, true);
    this.roosterMesh = addInst(buildRoosterGeo(), this.stdMat, 16, false, true);
    this.cowMesh = addInst(buildCowGeo(), this.stdMat, 16, true, true);
    this.sheepMesh = addInst(buildSheepGeo(), this.stdMat, 16, false, true);
    this.pigMesh = addInst(buildPigGeo(), this.stdMat, 16, false, true);
    this.deerMesh = addInst(buildDeerGeo(), this.stdMat, 32, false, true);
    this.boarMesh = addInst(buildBoarGeo(), this.stdMat, 24, false, true);
    this.wolfMesh = addInst(buildWolfGeo(), this.stdMat, 24, false, true);
    this.troutMesh = addInst(buildTroutGeo(), this.stdMat, 16, false, false);
    this.carpMesh = addInst(buildCarpGeo(), this.stdMat, 16, false, false);
    this.turtleMesh = addInst(buildRiverTurtleGeo(), this.stdMat, 12, false, false);
    this.crabMesh = addInst(buildRiverCrabGeo(), this.stdMat, 12, false, false);
    const dropMat = new THREE.MeshBasicMaterial({ color: 0x5cd4ff, transparent: true, opacity: 0.92 });
    this.waterDropMesh = addInst(new THREE.BoxGeometry(0.07, 0.13, 0.07), dropMat, 48, false, false);

    this.horseMesh = addInst(buildHorseGeo(), this.stdMat, 6, true, true);
    this.wagonMesh = addInst(buildWagonBodyGeo(), this.stdMat, 6, true, true);
    this.wheelMesh = addInst(buildVoxelWheelGeo(), this.stdMat, 24, false, true);
    this.cargoOreMesh = addInst(new THREE.BoxGeometry(0.22, 0.18, 0.22), plainWhiteMat, 24, false, true);
    this.crowMesh = addInst(buildVoxelCrowGeo(), this.stdMat, 12, false, false);

    // Pure voxel cube flames, sparks & smoke!
    this.flameOuterMesh = addInst(new THREE.BoxGeometry(0.22, 0.26, 0.22), this.flameOuterMat, 96, false, false);
    this.flameCoreMesh = addInst(new THREE.BoxGeometry(0.13, 0.18, 0.13), this.flameCoreMat, 96, false, false);
    this.glowHaloMesh = addInst(new THREE.PlaneGeometry(1.0, 1.0), this.glowHaloMat, 96, false, false);
    this.emberMesh = addInst(new THREE.BoxGeometry(0.065, 0.065, 0.065), this.flameCoreMat, 128, false, false);
    this.smokeMesh = addInst(new THREE.BoxGeometry(0.26, 0.24, 0.26), this.smokeMat, 64, false, false);
    this.arrowMesh = addInst(buildArrowGeo(), this.stdMat, 32, false, false);
    const bulletMat = new THREE.MeshBasicMaterial({ color: 0xffe46b });
    this.bulletMesh = addInst(new THREE.BoxGeometry(0.055, 0.055, 0.42), bulletMat, 32, false, false);
    this.haloMesh = addInst(new THREE.RingGeometry(0.36, 0.48, 24), this.haloMat, 16, false, false);
    this.shockMesh = addInst(new THREE.BoxGeometry(1.2, 0.8, 1.2), this.shockMat, 16, false, false);

    // Sleek floating golden 3D voxel diamond waypoint (hovers above rally destination while pioneers march!)
    this.pioneerBeaconMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), this.beaconBeamMat);
    this.pioneerBeaconMesh.visible = false;
    this.group.add(this.pioneerBeaconMesh);
  }

  private resolvePose(
    key: string,
    targetX: number,
    targetZ: number,
    fallbackFacing: number,
    dtSec: number,
  ): { x: number; z: number; yaw: number; speed: number } {
    const prev = this.prevPos.get(key);
    if (!prev) {
      const y0 = fallbackFacing >= 0 ? Math.PI * 0.4 : -Math.PI * 0.4;
      const entry = { x: targetX, z: targetZ, yaw: y0, speed: 0 };
      this.prevPos.set(key, entry);
      return entry;
    }
    const dx = targetX - prev.x;
    const dz = targetZ - prev.z;
    const distSq = dx * dx + dz * dz;
    const invDt = 1 / Math.max(0.008, dtSec);
    if (distSq > 12.25) {
      prev.x = targetX;
      prev.z = targetZ;
      prev.speed = 0;
    } else {
      const alpha = Math.min(1, Math.max(0.12, dtSec * 14));
      const stepX = dx * alpha;
      const stepZ = dz * alpha;
      prev.x += stepX;
      prev.z += stepZ;
      const instSpeed = Math.hypot(stepX, stepZ) * invDt;
      prev.speed = prev.speed * 0.72 + instSpeed * 0.28;
    }
    if (distSq > 0.00025) {
      const target = Math.atan2(dx, dz);
      let diff = target - prev.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      prev.yaw += diff * Math.min(1, Math.max(0.16, dtSec * 12));
    }
    return prev;
  }

  update(
    snapshot: WorldSnapshot,
    selection: SelectionTarget | null,
    elapsedSec: number,
    dtSec: number,
    nightFactor: number,
    cameraYaw: number,
    cameraPitch: number,
    dynamicLightsOut: Array<{ x: number; y: number; z: number; color: number; intensity: number; distance: number }>,
    heightSampler: (wx: number, wz: number) => number = (x, z) => sampleTerrainHeight(snapshot.seed, x, z),
    walkHeightSampler: (wx: number, wz: number) => number = (x, z) => sampleWalkHeight(snapshot.seed, x, z),
  ): void {
    let humanCount = 0;
    let maleTorsoCount = 0;
    let femaleTorsoCount = 0;
    let maleHatCount = 0;
    let femaleHairCount = 0;
    let upperLimbCount = 0;
    let lowerLimbCount = 0;
    let carryCount = 0;
    let toolCount = 0;
    let pistolCount = 0;
    let rifleCount = 0;
    let bowCount = 0;
    let torchCount = 0;
    let bucketCount = 0;
    let bucketWaterCount = 0;
    let fuelCanCount = 0;
    let wineCount = 0;
    let flameCount = 0;
    let glowCount = 0;
    let emberCount = 0;
    let smokeCount = 0;
    let haloCount = 0;
    let shockCount = 0;

    this.glowHaloMat.opacity = 0.42 + nightFactor * 0.48;

    const pushGlowHalo = (gx: number, gy: number, gz: number, radius: number, groundPool = false): void => {
      if (glowCount >= 96) return;
      DUMMY.position.set(gx, gy, gz);
      if (groundPool) {
        DUMMY.rotation.set(-Math.PI * 0.5, 0, 0);
      } else {
        DUMMY.rotation.set(-cameraPitch, cameraYaw, 0, 'YXZ');
      }
      DUMMY.scale.setScalar(radius);
      DUMMY.updateMatrix();
      this.glowHaloMesh.setMatrixAt(glowCount++, DUMMY.matrix);
    };

    const pushFire = (fx: number, fy: number, fz: number, scale: number, phase: number, groundY?: number): void => {
      if (flameCount >= 96) return;
      const flickA = 0.86 + Math.sin(elapsedSec * 15.0 + phase) * 0.16;
      const flickB = 0.88 + Math.cos(elapsedSec * 19.5 + phase * 1.4) * 0.14;
      const idx = flameCount++;

      DUMMY.position.set(fx, fy + 0.10 * scale, fz);
      DUMMY.rotation.set(0, elapsedSec * 2.6 + phase, 0);
      DUMMY.scale.set(scale * flickA, scale * 1.45 * flickB, scale * flickA);
      DUMMY.updateMatrix();
      this.flameOuterMesh.setMatrixAt(idx, DUMMY.matrix);

      DUMMY.position.set(fx, fy + 0.08 * scale, fz);
      DUMMY.rotation.set(0, -elapsedSec * 3.8 + phase, 0);
      DUMMY.scale.set(scale * 0.72 * flickB, scale * 1.2 * flickA, scale * 0.72 * flickB);
      DUMMY.updateMatrix();
      this.flameCoreMesh.setMatrixAt(idx, DUMMY.matrix);

      pushGlowHalo(fx, fy + 0.14 * scale, fz, scale * (1.35 + nightFactor * 0.65) * flickA, false);
      if (groundY !== undefined && nightFactor > 0.18) {
        pushGlowHalo(fx, groundY + 0.06, fz, scale * 3.4, true);
      }

      if (emberCount < 128) {
        const ep = (elapsedSec * 1.1 + phase * 0.37) % 1;
        const ex = fx + Math.sin(ep * 10 + phase) * 0.16 * scale;
        const ey = fy + 0.18 * scale + ep * 0.95 * scale;
        const ez = fz + Math.cos(ep * 9 + phase) * 0.16 * scale;
        const es = (1 - ep * 0.7) * scale;
        DUMMY.position.set(ex, ey, ez);
        DUMMY.rotation.set(0, ep * 4, 0);
        DUMMY.scale.setScalar(es);
        DUMMY.updateMatrix();
        this.emberMesh.setMatrixAt(emberCount++, DUMMY.matrix);
      }
    };

    const pushVoxelHumanoidIK = (opts: {
      key: string;
      x: number;
      z: number;
      facing: number;
      animPhase: number;
      swing: number;
      scale: number;
      widthScale?: number;
      isFemale?: boolean;
      bodyColor: number;
      skinColor: number;
      hatColor: number;
      legColor: number;
      heldItem: HeldItemKind;
      hasTorch: boolean;
      isChosen: boolean;
      activity?: CitizenActivity;
      activityPhase?: number;
      waterLevel?: number;
      swimming?: boolean;
    }): void => {
      if (humanCount >= 96 || upperLimbCount + 4 > 384 || lowerLimbCount + 4 > 384) return;
      const pose = this.resolvePose(opts.key, opts.x, opts.z, opts.facing, dtSec);
      const px = pose.x;
      const pz = pose.z;
      const yaw = pose.yaw;
      const s = opts.scale;
      const gy = walkHeightSampler(px, pz);
      const act = opts.activity ?? CitizenActivity.None;
      const waterLvl = opts.waterLevel ?? 0;
      const isSwimming = opts.swimming === true;

      const isSeated = act === CitizenActivity.SitBench || act === CitizenActivity.DrinkWine;
      const isEatFast = act === CitizenActivity.EatFast;
      const isEatSlow = act === CitizenActivity.EatSlow;
      const isFishEasy = act === CitizenActivity.FishEasy;
      const isFishHard = act === CitizenActivity.FishHard;
      const isWatering = act === CitizenActivity.WaterCrops;
      const isRefuel = act === CitizenActivity.RefuelPlant;
      const isConverse = act === CitizenActivity.Converse;

      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const rightX = cosY;
      const rightZ = -sinY;

      // Hybrid movement blend (0 = idle/seated, 1 = brisk stride)
      const moveWeight = isSwimming ? 0 : isSeated ? 0 : Math.min(1, pose.speed * 0.55 + (opts.swing > 0.05 ? 0.2 : 0));
      const hipHeight = 0.36 * s;
      const thighLen = 0.19 * s;
      const shinLen = 0.19 * s;

      // 1. Sample EXACT world terrain heights beneath left & right step targets for true Hybrid Foot Planting IK!
      const leftStep = computeHybridFootTarget(opts.animPhase, moveWeight, 0.22 * s, 0.14 * s, hipHeight, 0);
      const rightStep = computeHybridFootTarget(opts.animPhase + Math.PI, moveWeight, 0.22 * s, 0.14 * s, hipHeight, 0);

      const lFootWorldX = px - rightX * 0.095 * s + sinY * leftStep.tz;
      const lFootWorldZ = pz - rightZ * 0.095 * s + cosY * leftStep.tz;
      const rFootWorldX = px + rightX * 0.095 * s + sinY * rightStep.tz;
      const rFootWorldZ = pz + rightZ * 0.095 * s + cosY * rightStep.tz;

      const lGroundDelta = Math.max(-0.18 * s, Math.min(0.18 * s, walkHeightSampler(lFootWorldX, lFootWorldZ) - gy));
      const rGroundDelta = Math.max(-0.18 * s, Math.min(0.18 * s, walkHeightSampler(rFootWorldX, rFootWorldZ) - gy));

      // Pelvis drops smoothly on slopes or onto wooden bench when seated!
      const lowestFootDelta = Math.min(lGroundDelta, rGroundDelta);
      const breath = Math.sin(elapsedSec * 2.8 + opts.x) * 0.012 * s;
      const strideBob = Math.abs(Math.sin(opts.animPhase)) * 0.032 * s * moveWeight;
      const fishTug = isFishHard ? Math.sin(elapsedSec * 16 + opts.x * 3) : 0;
      const swimBob = Math.sin(elapsedSec * 4.2 + opts.x * 1.7) * 0.028 * s;
      // Swimmers float authentically chest-deep right in the river waterline (-0.05)!
      const pelvisY = isSwimming
        ? -0.14 * s + swimBob
        : isSeated
          ? gy + 0.25 * s + breath * 0.5
          : gy + hipHeight + Math.min(0, lowestFootDelta * 0.65) + strideBob + breath - (isFishHard ? 0.05 * s : 0);

      // Expressive torso pitch/roll per live activity!
      let torsoPitch = moveWeight * 0.11 + (opts.swing > 0.05 ? Math.sin(opts.swing * Math.PI) * 0.24 : 0);
      let torsoRoll = Math.sin(opts.animPhase) * 0.045 * moveWeight;
      if (isSwimming) {
        // Horizontal freestyle crawl: body prone in water, shoulders rolling rhythmically with each stroke!
        torsoPitch = 1.18 + Math.sin(opts.animPhase * 2) * 0.06;
        torsoRoll = Math.sin(opts.animPhase) * 0.28;
      } else if (isFishHard) {
        torsoPitch = -0.26 + fishTug * 0.12;
        torsoRoll = fishTug * 0.10;
      } else if (isWatering || isRefuel) {
        torsoPitch = 0.24;
      } else if (isSeated) {
        torsoPitch = act === CitizenActivity.DrinkWine ? -0.08 + Math.sin(elapsedSec * 3.5 + opts.x) * 0.06 : -0.04;
        torsoRoll = act === CitizenActivity.DrinkWine ? Math.sin(elapsedSec * 2.8 + opts.z) * 0.06 : 0;
      } else if (isEatFast) {
        torsoPitch = 0.12 + Math.sin(elapsedSec * 15) * 0.05;
      }
      const torsoYaw = yaw + Math.cos(opts.animPhase) * 0.07 * moveWeight;

      const idx = humanCount++;
      const wScale = opts.widthScale ?? 1.0;

      // Distinct Male vs Female Voxel Torso (flared dress skirt for women, belted tunic for men!)
      DUMMY.position.set(px, pelvisY + 0.18 * s, pz);
      DUMMY.rotation.set(torsoPitch, torsoYaw, torsoRoll, 'YXZ');
      DUMMY.scale.set(s * wScale, s, s * wScale);
      DUMMY.updateMatrix();
      if (opts.isFemale && femaleTorsoCount < 96) {
        const fi = femaleTorsoCount++;
        this.femaleTorsoMesh.setMatrixAt(fi, DUMMY.matrix);
        this.femaleTorsoMesh.setColorAt(fi, COL.setHex(opts.bodyColor));
      } else if (maleTorsoCount < 96) {
        const mi = maleTorsoCount++;
        this.torsoMesh.setMatrixAt(mi, DUMMY.matrix);
        this.torsoMesh.setColorAt(mi, COL.setHex(opts.bodyColor));
      }

      // Head Look-At & Eating/Talking IK!
      const headLookYaw =
        yaw +
        (isConverse
          ? Math.sin(elapsedSec * 4.2 + idx) * 0.14
          : Math.sin(elapsedSec * 1.1 + idx * 1.7) * 0.18 * (1 - moveWeight * 0.6));
      let headLookPitch = opts.swing > 0.05 ? 0.16 : Math.sin(elapsedSec * 1.6 + idx) * 0.05;
      if (isSwimming) headLookPitch = -0.26 + Math.sin(opts.animPhase) * 0.07;
      else if (isEatFast) headLookPitch = 0.14 + Math.sin(elapsedSec * 18 + idx) * 0.16;
      else if (isEatSlow) headLookPitch = 0.08 + Math.sin(elapsedSec * 5.2 + idx) * 0.08;
      else if (isWatering) headLookPitch = 0.30;
      else if (isFishHard) headLookPitch = -0.14 + fishTug * 0.10;
      else if (act === CitizenActivity.DrinkWine) headLookPitch = -0.18 + Math.sin(elapsedSec * 3.6 + idx) * 0.14;
      else if (isConverse) headLookPitch = Math.sin(elapsedSec * 5.8 + idx) * 0.09;

      const headFwd = isSwimming ? 0.36 * s : torsoPitch * 0.22 * s;
      const headY = isSwimming ? pelvisY + 0.30 * s : pelvisY + 0.50 * s;
      DUMMY.position.set(px + sinY * headFwd, headY, pz + cosY * headFwd);
      DUMMY.rotation.set(headLookPitch, headLookYaw, 0, 'YXZ');
      DUMMY.scale.setScalar(s);
      DUMMY.updateMatrix();
      this.headMesh.setMatrixAt(idx, DUMMY.matrix);
      this.headMesh.setColorAt(idx, COL.setHex(opts.skinColor));

      // Distinct Female Long Hair/Bun vs Male Hair/Helmet/Golden Crown locked to Head Look-At transform
      DUMMY.position.set(px + sinY * headFwd, headY + 0.12 * s, pz + cosY * headFwd);
      DUMMY.rotation.set(headLookPitch, headLookYaw, 0, 'YXZ');
      DUMMY.scale.set(s * (opts.isChosen ? 1.12 : 1.0), s * (opts.isChosen ? 0.85 : 1.0), s * (opts.isChosen ? 1.12 : 1.0));
      DUMMY.updateMatrix();
      if (opts.isFemale && !opts.isChosen && femaleHairCount < 96) {
        const hi = femaleHairCount++;
        this.femaleHairMesh.setMatrixAt(hi, DUMMY.matrix);
        this.femaleHairMesh.setColorAt(hi, COL.setHex(opts.hatColor));
      } else if (maleHatCount < 96) {
        const hi = maleHatCount++;
        this.hatMesh.setMatrixAt(hi, DUMMY.matrix);
        this.hatMesh.setColorAt(hi, COL.setHex(opts.isChosen ? 0xf7cf4c : opts.hatColor));
      }

      // 2. ANALYTIC 2-BONE LEG IK (True 90-degree Seated Bench IK, Swimming Flutter Kicks or Ground-Slope Planting!)
      const bootColor = 0x2a211b;
      const legSpecs: readonly [number, number, number][] = isSwimming
        ? [
            [-0.095 * s, -0.34 * s, 0.04 * s + Math.sin(opts.animPhase * 2.0) * 0.11 * s],
            [0.095 * s, -0.34 * s, 0.04 * s + Math.sin(opts.animPhase * 2.0 + Math.PI) * 0.11 * s],
          ]
        : isSeated
          ? [
              [-0.095 * s, 0.24 * s, -0.20 * s],
              [0.095 * s, 0.24 * s, -0.20 * s],
            ]
          : [
              [-0.095 * s, leftStep.tz, leftStep.ty + lGroundDelta - (pelvisY - (gy + hipHeight))],
              [0.095 * s, rightStep.tz, rightStep.ty + rGroundDelta - (pelvisY - (gy + hipHeight))],
            ];
      for (const [sideX, targetZ, targetY] of legSpecs) {
        solveTwoBoneIkSagittal(targetZ, targetY, thighLen, shinLen, 1, IK_TMP);
        const hx = px + rightX * sideX;
        const hz = pz + rightZ * sideX;

        const uIdx = upperLimbCount++;
        DUMMY.position.set(hx + sinY * IK_TMP.upperMidZ, pelvisY + IK_TMP.upperMidY, hz + cosY * IK_TMP.upperMidZ);
        DUMMY.rotation.set(IK_TMP.upperPitch, yaw, 0, 'YXZ');
        DUMMY.scale.set(s * 0.96, s * 1.02, s * 0.96);
        DUMMY.updateMatrix();
        this.upperLimbMesh.setMatrixAt(uIdx, DUMMY.matrix);
        this.upperLimbMesh.setColorAt(uIdx, COL.setHex(opts.legColor));

        const lIdx = lowerLimbCount++;
        DUMMY.position.set(hx + sinY * IK_TMP.lowerMidZ, pelvisY + IK_TMP.lowerMidY, hz + cosY * IK_TMP.lowerMidZ);
        DUMMY.rotation.set(IK_TMP.lowerPitch, yaw, 0, 'YXZ');
        DUMMY.scale.set(s * 0.94, s * 1.02, s * 1.08);
        DUMMY.updateMatrix();
        this.lowerLimbMesh.setMatrixAt(lIdx, DUMMY.matrix);
        this.lowerLimbMesh.setColorAt(lIdx, COL.setHex(bootColor));
      }

      // 3. ANALYTIC 2-BONE ARM IK (Upper Arm + Bent Elbow + Forearm/Hand!)
      const shoulderY = isSwimming ? pelvisY + 0.14 * s : pelvisY + 0.31 * s;
      const shoulderFwd = isSwimming ? 0.22 * s : 0;
      const upperArmLen = 0.165 * s;
      const foreArmLen = 0.165 * s;

      const isWaterBucket = opts.heldItem === HeldItemKind.WaterBucket;
      const isFuelCan = opts.heldItem === HeldItemKind.FuelCan;
      const isWineGoblet = opts.heldItem === HeldItemKind.WineGoblet || act === CitizenActivity.DrinkWine;
      const isCarryingCargo =
        opts.heldItem === HeldItemKind.Wood ||
        opts.heldItem === HeldItemKind.Stone ||
        opts.heldItem === HeldItemKind.Iron ||
        opts.heldItem === HeldItemKind.Meat ||
        opts.heldItem === HeldItemKind.Fish ||
        opts.heldItem === HeldItemKind.Food ||
        opts.heldItem === HeldItemKind.Pelts;
      const isBow = opts.heldItem === HeldItemKind.Bow;
      const isPistol = opts.heldItem === HeldItemKind.Pistol;
      const isRifle = opts.heldItem === HeldItemKind.Rifle;

      // Left hand target
      let leftHandZ = -Math.sin(opts.animPhase) * 0.18 * s * moveWeight;
      let leftHandY = -0.28 * s + Math.abs(Math.sin(opts.animPhase)) * 0.04 * s * moveWeight;
      if (isSwimming) {
        leftHandZ = (0.08 + Math.sin(opts.animPhase) * 0.26) * s;
        leftHandY = (-0.04 + Math.cos(opts.animPhase) * 0.12) * s;
      } else if (opts.hasTorch || opts.heldItem === HeldItemKind.Torch) {
        leftHandZ = 0.25 * s;
        leftHandY = 0.04 * s + Math.sin(elapsedSec * 4.5 + idx) * 0.02 * s;
      } else if (isWatering) {
        leftHandZ = 0.28 * s;
        leftHandY = -0.02 * s;
      } else if (isWaterBucket || isCarryingCargo) {
        leftHandZ = 0.24 * s;
        leftHandY = -0.10 * s;
      } else if (isFishHard) {
        leftHandZ = (0.18 + fishTug * 0.12) * s;
        leftHandY = (0.04 + Math.abs(fishTug) * 0.10) * s;
      } else if (isBow) {
        leftHandZ = 0.28 * s;
        leftHandY = -0.02 * s;
      } else if (isConverse) {
        leftHandZ = 0.18 * s;
        leftHandY = (-0.08 + Math.sin(elapsedSec * 6.0 + idx) * 0.09) * s;
      } else if (isSeated) {
        leftHandZ = 0.16 * s;
        leftHandY = -0.16 * s;
      }

      // Right hand target (Expressive Eating Fast/Slow, Easy/Hard Fishing, Pouring Water Bucket, Wine Toast!)
      let rightHandZ = Math.sin(opts.animPhase) * 0.18 * s * moveWeight;
      let rightHandY = -0.28 * s + Math.abs(Math.sin(opts.animPhase)) * 0.04 * s * moveWeight;
      if (isSwimming) {
        rightHandZ = (0.08 - Math.sin(opts.animPhase) * 0.26) * s;
        rightHandY = (-0.04 - Math.cos(opts.animPhase) * 0.12) * s;
      } else if (isEatFast) {
        const chew = 0.5 + 0.5 * Math.sin(elapsedSec * 16 + idx);
        rightHandZ = (0.15 + chew * 0.08) * s;
        rightHandY = (-0.06 + chew * 0.22) * s;
      } else if (isEatSlow) {
        const bite = 0.5 + 0.5 * Math.sin(elapsedSec * 4.6 + idx);
        rightHandZ = (0.16 + bite * 0.06) * s;
        rightHandY = (-0.10 + bite * 0.20) * s;
      } else if (isFishHard) {
        rightHandZ = (0.16 + fishTug * 0.16) * s;
        rightHandY = (0.08 + Math.abs(fishTug) * 0.18) * s;
      } else if (isFishEasy) {
        rightHandZ = 0.24 * s;
        rightHandY = (-0.04 + Math.sin(elapsedSec * 3.4 + idx) * 0.05) * s;
      } else if (isWatering) {
        rightHandZ = 0.28 * s;
        rightHandY = 0.02 * s;
      } else if (isWineGoblet) {
        const toast = 0.5 + 0.5 * Math.sin(elapsedSec * 3.6 + idx);
        rightHandZ = (0.18 + toast * 0.06) * s;
        rightHandY = (-0.06 + toast * 0.22) * s;
      } else if (isFuelCan) {
        rightHandZ = isRefuel ? 0.26 * s : 0.16 * s;
        rightHandY = isRefuel ? 0.02 * s : -0.18 * s;
      } else if (opts.swing > 0.05) {
        const sw = Math.sin(opts.swing * Math.PI);
        rightHandZ = (0.12 + sw * 0.22) * s;
        rightHandY = (-0.06 + sw * 0.32) * s;
      } else if (isWaterBucket || isCarryingCargo) {
        rightHandZ = 0.24 * s;
        rightHandY = -0.10 * s;
      } else if (isBow) {
        rightHandZ = 0.08 * s;
        rightHandY = -0.01 * s;
      } else if (isConverse) {
        rightHandZ = 0.20 * s;
        rightHandY = (-0.06 + Math.cos(elapsedSec * 5.6 + idx) * 0.10) * s;
      } else if (isSeated) {
        rightHandZ = 0.16 * s;
        rightHandY = -0.16 * s;
      } else if (opts.heldItem !== HeldItemKind.None) {
        rightHandZ = 0.17 * s + Math.sin(opts.animPhase) * 0.08 * s * moveWeight;
        rightHandY = -0.17 * s;
      }

      let resolvedRightHandX = px + rightX * 0.22 * s;
      let resolvedRightHandY = shoulderY - 0.24 * s;
      let resolvedRightHandZ = pz + rightZ * 0.22 * s;
      let resolvedLeftHandX = px - rightX * 0.22 * s;
      let resolvedLeftHandY = shoulderY - 0.24 * s;
      let resolvedLeftHandZ = pz - rightZ * 0.22 * s;
      let rightLowerPitch = 0;

      const armTargets: readonly [number, number, number, boolean][] = [
        [-0.215 * s, leftHandZ, leftHandY, false],
        [0.215 * s, rightHandZ, rightHandY, true],
      ];
      for (const [sideX, targetZ, targetY, isRight] of armTargets) {
        solveTwoBoneIkSagittal(targetZ, targetY, upperArmLen, foreArmLen, -1, IK_TMP);
        const sx = px + rightX * sideX + sinY * shoulderFwd;
        const sz = pz + rightZ * sideX + cosY * shoulderFwd;

        const uIdx = upperLimbCount++;
        DUMMY.position.set(sx + sinY * IK_TMP.upperMidZ, shoulderY + IK_TMP.upperMidY, sz + cosY * IK_TMP.upperMidZ);
        DUMMY.rotation.set(IK_TMP.upperPitch, yaw, 0, 'YXZ');
        DUMMY.scale.set(s * 0.86, s * 0.94, s * 0.86);
        DUMMY.updateMatrix();
        this.upperLimbMesh.setMatrixAt(uIdx, DUMMY.matrix);
        this.upperLimbMesh.setColorAt(uIdx, COL.setHex(opts.bodyColor));

        const lIdx = lowerLimbCount++;
        DUMMY.position.set(sx + sinY * IK_TMP.lowerMidZ, shoulderY + IK_TMP.lowerMidY, sz + cosY * IK_TMP.lowerMidZ);
        DUMMY.rotation.set(IK_TMP.lowerPitch, yaw, 0, 'YXZ');
        DUMMY.scale.set(s * 0.80, s * 0.92, s * 0.80);
        DUMMY.updateMatrix();
        this.lowerLimbMesh.setMatrixAt(lIdx, DUMMY.matrix);
        this.lowerLimbMesh.setColorAt(lIdx, COL.setHex(opts.skinColor));

        if (isRight) {
          resolvedRightHandX = sx + sinY * IK_TMP.endZ;
          resolvedRightHandY = shoulderY + IK_TMP.endY;
          resolvedRightHandZ = sz + cosY * IK_TMP.endZ;
          rightLowerPitch = IK_TMP.lowerPitch;
        } else {
          resolvedLeftHandX = sx + sinY * IK_TMP.endZ;
          resolvedLeftHandY = shoulderY + IK_TMP.endY;
          resolvedLeftHandZ = sz + cosY * IK_TMP.endZ;
        }
      }

      // 4. Attach Visible 3D Voxel Items directly onto the IK-Solved Hands (stowed cleanly while swimming!)
      if (isSwimming) {
        // Both arms free for freestyle crawl strokes
      } else if (isWaterBucket && bucketCount < 32) {
        const bx = (resolvedLeftHandX + resolvedRightHandX) * 0.5;
        const by = (resolvedLeftHandY + resolvedRightHandY) * 0.5 + 0.02 * s;
        const bz = (resolvedLeftHandZ + resolvedRightHandZ) * 0.5;
        const pourTilt = isWatering ? 0.98 : Math.sin(opts.animPhase * 2) * 0.10 * moveWeight;
        DUMMY.position.set(bx, by, bz);
        DUMMY.rotation.set(pourTilt, yaw, 0, 'YXZ');
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.waterBucketMesh.setMatrixAt(bucketCount++, DUMMY.matrix);

        // Animated visible sloshing aqua water inside the bucket scaling down to the last drop (waterLevel 1 -> 0)!
        if (waterLvl > 0.04 && bucketWaterCount < 32) {
          const slosh = Math.sin(elapsedSec * 9.5 + idx) * 0.08 * (0.4 + moveWeight);
          const waterH = Math.max(0.12, waterLvl);
          DUMMY.position.set(
            bx + sinY * (isWatering ? 0.06 * s : 0),
            by + (-0.07 + waterH * 0.075) * s,
            bz + cosY * (isWatering ? 0.06 * s : 0),
          );
          DUMMY.rotation.set(pourTilt + slosh, yaw, slosh * 0.7, 'YXZ');
          DUMMY.scale.set(s, s * waterH, s);
          DUMMY.updateMatrix();
          this.bucketWaterMesh.setMatrixAt(bucketWaterCount++, DUMMY.matrix);
        }
      } else if (isFuelCan && fuelCanCount < 16) {
        DUMMY.position.set(resolvedRightHandX, resolvedRightHandY + 0.02 * s, resolvedRightHandZ);
        DUMMY.rotation.set(isRefuel ? 0.78 : 0.12, yaw, 0, 'YXZ');
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.fuelCanMesh.setMatrixAt(fuelCanCount++, DUMMY.matrix);
      } else if (isWineGoblet && wineCount < 32) {
        DUMMY.position.set(resolvedRightHandX, resolvedRightHandY + 0.06 * s, resolvedRightHandZ);
        DUMMY.rotation.set(0.15, yaw, 0, 'YXZ');
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.wineGobletMesh.setMatrixAt(wineCount++, DUMMY.matrix);
      } else if (isBow && bowCount < 32) {
        DUMMY.position.set(resolvedLeftHandX, resolvedLeftHandY + 0.04 * s, resolvedLeftHandZ);
        DUMMY.rotation.set(0, yaw, 0);
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.bowItemMesh.setMatrixAt(bowCount++, DUMMY.matrix);
      } else if (isPistol && pistolCount < 32) {
        DUMMY.position.set(resolvedRightHandX, resolvedRightHandY + 0.06 * s, resolvedRightHandZ);
        DUMMY.rotation.set(0, yaw, 0, 'YXZ');
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.pistolItemMesh.setMatrixAt(pistolCount++, DUMMY.matrix);
      } else if (isRifle && rifleCount < 32) {
        DUMMY.position.set(resolvedRightHandX, resolvedRightHandY + 0.08 * s, resolvedRightHandZ);
        DUMMY.rotation.set(-0.08, yaw, 0, 'YXZ');
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.rifleItemMesh.setMatrixAt(rifleCount++, DUMMY.matrix);
      } else if ((isCarryingCargo || isEatFast || isEatSlow) && carryCount < 96) {
        const ci = carryCount++;
        const itemColor =
          opts.heldItem === HeldItemKind.Wood
            ? 0x8a5f36
            : opts.heldItem === HeldItemKind.Stone
              ? 0x8e8d87
              : opts.heldItem === HeldItemKind.Iron
                ? 0xa8bfd4
                : opts.heldItem === HeldItemKind.Meat
                  ? 0xb5443a
                  : opts.heldItem === HeldItemKind.Fish
                    ? 0x7cb5c7
                    : opts.heldItem === HeldItemKind.Food || isEatFast || isEatSlow
                      ? 0xd6a754
                      : 0xa68963;
        const isEating = isEatFast || isEatSlow;
        const sx = isEating ? 0.65 : opts.heldItem === HeldItemKind.Wood ? 1.55 : opts.heldItem === HeldItemKind.Fish ? 1.35 : 1.0;
        const sy = isEating ? 0.65 : opts.heldItem === HeldItemKind.Fish ? 0.55 : 0.95;
        DUMMY.position.set(
          isEating ? resolvedRightHandX : (resolvedLeftHandX + resolvedRightHandX) * 0.5,
          isEating ? resolvedRightHandY + 0.03 * s : (resolvedLeftHandY + resolvedRightHandY) * 0.5 + 0.04 * s,
          isEating ? resolvedRightHandZ : (resolvedLeftHandZ + resolvedRightHandZ) * 0.5,
        );
        DUMMY.rotation.set(0, yaw, 0);
        DUMMY.scale.set(sx * s, sy * s, (isEating ? 0.65 : 0.9) * s);
        DUMMY.updateMatrix();
        this.carryItemMesh.setMatrixAt(ci, DUMMY.matrix);
        this.carryItemMesh.setColorAt(ci, COL.setHex(itemColor));
      } else if (
        (opts.heldItem === HeldItemKind.Axe ||
          opts.heldItem === HeldItemKind.Pickaxe ||
          opts.heldItem === HeldItemKind.Mallet ||
          opts.heldItem === HeldItemKind.Sword ||
          opts.heldItem === HeldItemKind.Spear ||
          opts.heldItem === HeldItemKind.SacredStaff ||
          opts.heldItem === HeldItemKind.FishingRod) &&
        toolCount < 96
      ) {
        const ti = toolCount++;
        const isLong =
          opts.heldItem === HeldItemKind.Spear ||
          opts.heldItem === HeldItemKind.SacredStaff ||
          opts.heldItem === HeldItemKind.FishingRod;
        const tCol =
          opts.heldItem === HeldItemKind.SacredStaff
            ? 0xf7cb52
            : opts.heldItem === HeldItemKind.Sword || opts.heldItem === HeldItemKind.Spear
              ? 0xc4d0dc
              : opts.heldItem === HeldItemKind.FishingRod
                ? 0x8c663e
                : 0x7b858f;
        const rodWhip = isFishHard
          ? fishTug * 0.52
          : isFishEasy
            ? Math.sin(elapsedSec * 3.4 + idx) * 0.12
            : 0;
        DUMMY.position.set(resolvedRightHandX, resolvedRightHandY + (isLong ? 0.24 : 0.12) * s, resolvedRightHandZ);
        DUMMY.rotation.set(0.55 + rightLowerPitch * 0.85 + rodWhip, yaw, isFishHard ? fishTug * 0.24 : 0, 'YXZ');
        DUMMY.scale.set(s, s * (isLong ? 1.75 : 1.05), s);
        DUMMY.updateMatrix();
        this.toolWeaponMesh.setMatrixAt(ti, DUMMY.matrix);
        this.toolWeaponMesh.setColorAt(ti, COL.setHex(tCol));

        if (opts.heldItem === HeldItemKind.SacredStaff) {
          pushFire(resolvedRightHandX, resolvedRightHandY + 0.72 * s, resolvedRightHandZ, 0.55, px + pz);
        }
      }

      // Lit Voxel Torch locked cleanly onto the IK-solved Left Hand (extinguished while swimming!)
      if (!isSwimming && (opts.hasTorch || opts.heldItem === HeldItemKind.Torch) && torchCount < 48) {
        DUMMY.position.set(resolvedLeftHandX, resolvedLeftHandY + 0.04 * s, resolvedLeftHandZ);
        DUMMY.rotation.set(0.18, yaw, 0, 'YXZ');
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.torchItemMesh.setMatrixAt(torchCount++, DUMMY.matrix);
        pushFire(resolvedLeftHandX, resolvedLeftHandY + 0.44 * s, resolvedLeftHandZ, 0.58, px * 2.1 + pz);

        if (dynamicLightsOut.length < 6) {
          dynamicLightsOut.push({
            x: resolvedLeftHandX,
            y: resolvedLeftHandY + 0.55,
            z: resolvedLeftHandZ,
            color: 0xff9d42,
            intensity: 2.1,
            distance: 8.5,
          });
        }
      }

      // Golden Chosen One Aura Ring on ground!
      if (opts.isChosen && haloCount < 16) {
        const hi = haloCount++;
        const pulse = 1.0 + Math.sin(elapsedSec * 3.4) * 0.08;
        DUMMY.position.set(px, gy + 0.05, pz);
        DUMMY.rotation.set(-Math.PI * 0.5, 0, elapsedSec * 1.1);
        DUMMY.scale.setScalar(pulse * 1.25);
        DUMMY.updateMatrix();
        this.haloMesh.setMatrixAt(hi, DUMMY.matrix);
        this.haloMesh.setColorAt(hi, COL.setHex(0xffd25a));

        if (dynamicLightsOut.length < 6) {
          dynamicLightsOut.push({ x: px, y: gy + 1.1, z: pz, color: 0xffd268, intensity: 1.9, distance: 8.0 });
        }
      }
    };

    // 1. Citizens (Distinct Male/Female Skins, Individual Skin/Hair Genes, Body Builds & Elder Silver Hair!)
    for (const c of snapshot.citizens) {
      if (c.insideHome) continue;
      const isChild = c.sexAge === SexAge.Child;
      const isFemale = c.sexAge === SexAge.Woman;
      const isElder = c.ageYears >= 64;
      const gene = c.skinGene || (c.id * 2654435761) >>> 0;
      const [buildW, buildH] = isChild ? [0.92, 0.72] : (BODY_BUILD_SCALES[c.bodyBuild] ?? [1.0, 1.0]);
      const skinHex = SKIN_TONES[gene % SKIN_TONES.length] ?? 0xe8c4a4;
      const hairHex = isElder
        ? 0xdce0e6
        : isFemale
          ? (HAIR_TONES[(gene >>> 4) % HAIR_TONES.length] ?? 0x4b2f1c)
          : c.role === RoleId.Guardia || c.role === RoleId.Alcalde
            ? (ROLE_HAT_COLORS[c.role] ?? 0x5c422c)
            : (HAIR_TONES[(gene >>> 4) % HAIR_TONES.length] ?? 0x4b2f1c);
      const roleBase = c.isChosen
        ? 0xd9a83c
        : isFemale
          ? (FEMALE_DRESS_ACCENTS[(gene >>> 12) % FEMALE_DRESS_ACCENTS.length] ?? (ROLE_COLORS[c.role] ?? 0x995566))
          : (ROLE_COLORS[c.role] ?? 0x667788);
      pushVoxelHumanoidIK({
        key: `c:${c.id}`,
        x: c.x,
        z: c.y,
        facing: c.facing,
        animPhase: c.animPhase,
        swing: c.actionSwing,
        scale: buildH,
        widthScale: buildW,
        isFemale,
        bodyColor: roleBase,
        skinColor: skinHex,
        hatColor: hairHex,
        legColor: isFemale ? 0x4d3a2f : 0x3b3129,
        heldItem: c.heldItem,
        hasTorch: c.hasTorch,
        isChosen: c.isChosen,
        activity: c.activity,
        activityPhase: c.activityPhase,
        waterLevel: c.waterLevel,
        swimming: c.swimming,
      });
    }

    // 2. Hostile Raiders (now swim horizontally through rivers too!)
    for (const r of snapshot.raiders) {
      pushVoxelHumanoidIK({
        key: `r:${r.id}`,
        x: r.x,
        z: r.y,
        facing: r.facing,
        animPhase: r.animPhase,
        swing: r.actionSwing,
        scale: 1.04,
        bodyColor: 0x262124,
        skinColor: 0xc99c7a,
        hatColor: 0x6e1f22,
        legColor: 0x1b181a,
        heldItem: r.swimming ? HeldItemKind.None : r.weapon === 4 ? HeldItemKind.Bow : r.weapon === 2 ? HeldItemKind.Spear : HeldItemKind.Sword,
        hasTorch: r.hasTorch && !r.swimming,
        isChosen: false,
        swimming: r.swimming,
      });
    }

    // 3. Rival Tribe Members
    for (const m of snapshot.tribeMembers) {
      pushVoxelHumanoidIK({
        key: `t:${m.id}`,
        x: m.x,
        z: m.y,
        facing: m.facing,
        animPhase: m.animPhase,
        swing: 0,
        scale: 1.0,
        bodyColor: 0x8f4c36,
        skinColor: 0xc89974,
        hatColor: 0xb88b4e,
        legColor: 0x473427,
        heldItem: HeldItemKind.Spear,
        hasTorch: false,
        isChosen: false,
      });
    }

    // Quadruped slope-pitch helper for natural hill climbing!
    const slopePitch = (x: number, z: number, yaw: number, halfLen: number): number => {
      const sY = Math.sin(yaw) * halfLen;
      const cY = Math.cos(yaw) * halfLen;
      const yF = walkHeightSampler(x + sY, z + cY);
      const yB = walkHeightSampler(x - sY, z - cY);
      return Math.max(-0.45, Math.min(0.45, Math.atan2(yB - yF, halfLen * 2)));
    };

    // 4. Voxel Pets (Dogs & Cats)
    let dogCount = 0;
    let catCount = 0;
    for (const p of snapshot.pets) {
      const pose = this.resolvePose(`p:${p.id}`, p.x, p.y, p.facing, dtSec);
      const gy = walkHeightSampler(pose.x, pose.z);
      const bounce = Math.abs(Math.sin(p.animPhase)) * 0.04 + (p.alertTicks > 0 ? Math.abs(Math.sin(elapsedSec * 16)) * 0.08 : 0);
      const pitch = slopePitch(pose.x, pose.z, pose.yaw, 0.24);
      DUMMY.position.set(pose.x, gy + bounce, pose.z);
      DUMMY.rotation.set(pitch, pose.yaw, 0, 'YXZ');
      DUMMY.scale.setScalar(1);
      DUMMY.updateMatrix();
      if (p.species === PetSpecies.Dog && dogCount < 16) {
        this.dogMesh.setMatrixAt(dogCount++, DUMMY.matrix);
      } else if (p.species === PetSpecies.Cat && catCount < 16) {
        this.catMesh.setMatrixAt(catCount++, DUMMY.matrix);
      }
    }

    // 4b. Pure-Voxel Barnyard Livestock (Hens, Roosters, Cows, Sheep & Pigs!)
    let henCount = 0;
    let roosterCount = 0;
    let cowCount = 0;
    let sheepCount = 0;
    let pigCount = 0;
    for (const l of snapshot.livestock) {
      const pose = this.resolvePose(`l:${l.id}`, l.x, l.y, l.facing, dtSec);
      const gy = walkHeightSampler(pose.x, pose.z);
      const bounce = Math.abs(Math.sin(l.animPhase)) * (l.species <= LivestockSpecies.Rooster ? 0.045 : 0.03);
      const pitch = slopePitch(pose.x, pose.z, pose.yaw, 0.25);
      DUMMY.position.set(pose.x, gy + bounce, pose.z);
      DUMMY.rotation.set(pitch, pose.yaw, 0, 'YXZ');
      DUMMY.scale.setScalar(1);
      DUMMY.updateMatrix();
      if (l.species === LivestockSpecies.Hen && henCount < MAX_LIVESTOCK) {
        this.henMesh.setMatrixAt(henCount++, DUMMY.matrix);
      } else if (l.species === LivestockSpecies.Rooster && roosterCount < 16) {
        this.roosterMesh.setMatrixAt(roosterCount++, DUMMY.matrix);
      } else if (l.species === LivestockSpecies.Cow && cowCount < 16) {
        this.cowMesh.setMatrixAt(cowCount++, DUMMY.matrix);
      } else if (l.species === LivestockSpecies.Sheep && sheepCount < 16) {
        this.sheepMesh.setMatrixAt(sheepCount++, DUMMY.matrix);
      } else if (l.species === LivestockSpecies.Pig && pigCount < 16) {
        this.pigMesh.setMatrixAt(pigCount++, DUMMY.matrix);
      }
    }

    // 5. Voxel Wildlife (Slope-aligned Deer drinking at shore, Boars, Wolves)
    let deerCount = 0;
    let boarCount = 0;
    let wolfCount = 0;
    for (const w of snapshot.wildlife) {
      const pose = this.resolvePose(`w:${w.id}`, w.x, w.y, w.facing, dtSec);
      const gy = walkHeightSampler(pose.x, pose.z);
      const bounce = Math.abs(Math.sin(w.animPhase)) * 0.05;
      const pitch = (w.drinking ? 0.36 : 0) + slopePitch(pose.x, pose.z, pose.yaw, 0.32);
      DUMMY.position.set(pose.x, gy + bounce - (w.drinking ? 0.05 : 0), pose.z);
      DUMMY.rotation.set(pitch, pose.yaw, 0, 'YXZ');
      DUMMY.scale.setScalar(1);
      DUMMY.updateMatrix();
      if (w.species === WildlifeSpecies.Deer && deerCount < 32) {
        this.deerMesh.setMatrixAt(deerCount++, DUMMY.matrix);
      } else if (w.species === WildlifeSpecies.Boar && boarCount < 24) {
        this.boarMesh.setMatrixAt(boarCount++, DUMMY.matrix);
      } else if (w.species === WildlifeSpecies.Wolf && wolfCount < 24) {
        this.wolfMesh.setMatrixAt(wolfCount++, DUMMY.matrix);
      }
    }

    // 6. Voxel Horse-Drawn Supply & Ore Carriage (Canvas Wagon + Draft Horse + 4 Rotating Voxel Wheels!)
    let cartCount = 0;
    let wheelCount = 0;
    let oreCount = 0;
    for (const cart of snapshot.carriages) {
      if (cartCount >= 6) break;
      const pose = this.resolvePose(`cart:${cart.id}`, cart.x, cart.y, cart.facing, dtSec);
      const cx = pose.x;
      const cz = pose.z;
      const yaw = pose.yaw;
      const gy = walkHeightSampler(cx, cz);
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const rightX = cosY;
      const rightZ = -sinY;
      const wPitch = slopePitch(cx, cz, yaw, 0.55);

      DUMMY.position.set(cx, gy, cz);
      DUMMY.rotation.set(wPitch, yaw, 0, 'YXZ');
      DUMMY.scale.setScalar(1);
      DUMMY.updateMatrix();
      this.wagonMesh.setMatrixAt(cartCount, DUMMY.matrix);

      const hBob = Math.abs(Math.sin(cart.horsePhase)) * 0.06;
      const hx = cx + sinY * 1.52;
      const hz = cz + cosY * 1.52;
      const hy = walkHeightSampler(hx, hz);
      const hPitch = slopePitch(hx, hz, yaw, 0.44) + Math.sin(cart.horsePhase) * 0.05;
      DUMMY.position.set(hx, hy + hBob, hz);
      DUMMY.rotation.set(hPitch, yaw, 0, 'YXZ');
      DUMMY.scale.setScalar(1);
      DUMMY.updateMatrix();
      this.horseMesh.setMatrixAt(cartCount, DUMMY.matrix);

      const wheelOffsets: readonly [number, number][] = [
        [-0.54, 0.38],
        [0.54, 0.38],
        [-0.54, -0.38],
        [0.54, -0.38],
      ];
      for (const [wxOff, wzOff] of wheelOffsets) {
        if (wheelCount >= 24) break;
        DUMMY.position.set(
          cx + rightX * wxOff + sinY * wzOff,
          gy + 0.27,
          cz + rightZ * wxOff + cosY * wzOff,
        );
        DUMMY.rotation.set(cart.wheelPhase, yaw, 0, 'YXZ');
        DUMMY.scale.setScalar(1);
        DUMMY.updateMatrix();
        this.wheelMesh.setMatrixAt(wheelCount++, DUMMY.matrix);
      }

      const piles = Math.min(4, Math.max(cart.state > 0 ? 2 : 0, Math.ceil(cart.cargoQty / 3)));
      for (let p = 0; p < piles && oreCount < 24; p++) {
        const ox = ((p % 2) - 0.5) * 0.34;
        const oz = (Math.floor(p / 2) - 0.5) * 0.38;
        DUMMY.position.set(cx + rightX * ox + sinY * oz, gy + 0.56, cz + rightZ * ox + cosY * oz);
        DUMMY.rotation.set(0, yaw + p * 0.4, 0);
        // Stacked wood timber logs, stone quarry boulders, iron ore & gasoline drums!
        const cargoCol = p === 0 ? 0x8a5f36 : p === 1 ? 0x8f8c84 : p === 2 ? 0xa9c0d6 : 0xc43b34;
        DUMMY.scale.set(p === 0 ? 1.45 : 1.0, p === 0 ? 0.72 : 1.0, 1.0);
        DUMMY.updateMatrix();
        this.cargoOreMesh.setMatrixAt(oreCount, DUMMY.matrix);
        this.cargoOreMesh.setColorAt(oreCount, COL.setHex(cargoCol));
        oreCount++;
      }

      if (cart.state > 0 || !snapshot.founded) {
        const lx = cx + sinY * 0.68;
        const lz = cz + cosY * 0.68;
        pushFire(lx, gy + 0.98, lz, 0.56, cart.id * 5, gy);
        if (dynamicLightsOut.length < 6) {
          dynamicLightsOut.push({ x: lx, y: gy + 1.2, z: lz, color: 0xffa848, intensity: 2.2, distance: 8.5 });
        }
      }
      cartCount++;
    }

    // 6b. Swimming River Marine Creatures (Trout, Carp, River Turtles & Crabs)
    let troutCount = 0;
    let carpCount = 0;
    let turtleCount = 0;
    let crabCount = 0;
    for (const m of snapshot.marine) {
      const mYaw = m.facing + Math.sin(elapsedSec * 7.5 + m.phase) * 0.18;
      const surfaceY = -0.14;
      const leapY = m.jump > 0.02 ? m.jump * 0.72 : 0;
      const my =
        m.species === MarineSpecies.RiverCrab
          ? Math.max(-0.18, heightSampler(m.x, m.y) + 0.02)
          : surfaceY + (m.species === MarineSpecies.RiverTurtle ? 0.03 : -0.05) + leapY;
      const pitch = m.jump > 0.05 ? Math.cos(m.jump * Math.PI) * 0.5 : 0;
      DUMMY.position.set(m.x, my, m.y);
      DUMMY.rotation.set(pitch, mYaw, 0, 'YXZ');
      DUMMY.scale.setScalar(1.0);
      DUMMY.updateMatrix();
      if (m.species === MarineSpecies.Trout && troutCount < 16) {
        this.troutMesh.setMatrixAt(troutCount++, DUMMY.matrix);
      } else if (m.species === MarineSpecies.Carp && carpCount < 16) {
        this.carpMesh.setMatrixAt(carpCount++, DUMMY.matrix);
      } else if (m.species === MarineSpecies.RiverTurtle && turtleCount < 12) {
        this.turtleMesh.setMatrixAt(turtleCount++, DUMMY.matrix);
      } else if (m.species === MarineSpecies.RiverCrab && crabCount < 12) {
        this.crabMesh.setMatrixAt(crabCount++, DUMMY.matrix);
      }
    }

    // 6c. Live Falling 3D Water Droplets poured from Water Buckets onto Crops!
    let dropCount = 0;
    for (const d of snapshot.waterDrops) {
      if (dropCount >= 48) break;
      const gy = heightSampler(d.x, d.y);
      DUMMY.position.set(d.x, gy + Math.max(0.04, d.z), d.y);
      DUMMY.rotation.set(0, elapsedSec * 4 + dropCount, 0);
      DUMMY.scale.setScalar(1.0);
      DUMMY.updateMatrix();
      this.waterDropMesh.setMatrixAt(dropCount++, DUMMY.matrix);
    }

    // 7. Soaring 3D Voxel Crows circling smoothly above Valdecuervo!
    const crowCount = 10;
    const flockCenterX = snapshot.founded ? snapshot.settlementX : snapshot.pioneerTargetX;
    const flockCenterZ = snapshot.founded ? snapshot.settlementY : snapshot.pioneerTargetY;
    for (let i = 0; i < crowCount; i++) {
      const orbitR = 7.5 + (i % 4) * 3.4;
      const speed = 0.24 + (i % 3) * 0.07;
      const ang = elapsedSec * speed + i * 1.17;
      const cx = flockCenterX + Math.cos(ang) * orbitR;
      const cz = flockCenterZ + Math.sin(ang) * orbitR;
      const cy = 8.4 + (i % 3) * 1.65 + Math.sin(elapsedSec * 1.8 + i) * 0.55;
      const heading = -ang;
      const flapScaleY = 0.85 + Math.sin(elapsedSec * 11 + i * 2.1) * 0.35;
      DUMMY.position.set(cx, cy, cz);
      DUMMY.rotation.set(0.08, heading, 0.24, 'YXZ');
      DUMMY.scale.set(1, flapScaleY, 1);
      DUMMY.updateMatrix();
      this.crowMesh.setMatrixAt(i, DUMMY.matrix);
    }

    // 8. Building Fires, Animated House Interior Ovens, Bright Streetlamps, Electric Grid Lights & Smoke
    for (const b of snapshot.buildings) {
      const gy = heightSampler(b.x, b.y);
      if (b.kind === BuildingKind.TownHall && b.level <= 1) {
        // Campamento Pionero warm central founding campfire!
        pushFire(b.x + 0.15, gy + 0.22, b.y + 0.65, 1.02, b.id + 4.1, gy);
        if (dynamicLightsOut.length < 6) {
          dynamicLightsOut.push({ x: b.x + 0.15, y: gy + 1.25, z: b.y + 0.65, color: 0xffa642, intensity: 2.7, distance: 12.0 });
        }
      } else if (b.kind === BuildingKind.House && b.stage >= 1 && (b.stage <= 2 || b.occupants > 0)) {
        // Animated flickering baking oven flame INSIDE every built/under-construction house!
        const rotY = ((b.id * 17) % 4) * 0.14 - 0.21;
        const s = b.level >= 2 ? 1.14 : 1.0;
        const cosR = Math.cos(rotY);
        const sinR = Math.sin(rotY);
        const lx = 0.38 * s;
        const lz = -0.20 * s;
        const fx = b.x + lx * cosR + lz * sinR;
        const fz = b.y - lx * sinR + lz * cosR;
        pushFire(fx, gy + 0.44, fz, 0.42, b.id * 2.3);
      } else if (b.kind === BuildingKind.Shrine) {
        pushFire(b.x - 0.82, gy + 0.72, b.y + 0.72, 0.82, b.id, gy);
        pushFire(b.x + 0.82, gy + 0.72, b.y + 0.72, 0.82, b.id + 3.1, gy);
        pushGlowHalo(b.x, gy + 1.48, b.y, 1.65 + nightFactor * 0.8, false);
        if (dynamicLightsOut.length < 6) {
          dynamicLightsOut.push({ x: b.x, y: gy + 1.5, z: b.y + 0.4, color: 0xffb34e, intensity: 2.5, distance: 11.0 });
        }
      } else if (b.kind === BuildingKind.Smithy) {
        pushFire(b.x - 0.54, gy + 0.64, b.y + 0.08, 0.78, b.id + 1.4, gy);
        if (dynamicLightsOut.length < 6) {
          dynamicLightsOut.push({ x: b.x - 0.4, y: gy + 1.1, z: b.y + 0.2, color: 0xff7c2e, intensity: 2.4, distance: 10.0 });
        }
      } else if (b.kind === BuildingKind.TribeFire) {
        pushFire(b.x, gy + 0.22, b.y, 1.05, b.id + 7.2, gy);
      } else if (b.kind === BuildingKind.MineEntrance) {
        const rotY = Math.atan2(-b.x, -b.y);
        pushFire(b.x + Math.sin(rotY) * 0.75, gy + 1.05, b.y + Math.cos(rotY) * 0.75, 0.65, b.id + 2.3);
      } else if (b.kind === BuildingKind.TorchPost) {
        const rotY = (b.id * 1.1) % (Math.PI * 2);
        const lx = b.x + Math.cos(rotY) * 0.20;
        const lz = b.y - Math.sin(rotY) * 0.20;
        pushFire(lx, gy + 1.48, lz, 0.68, b.id * 2.7, gy);
        pushGlowHalo(lx, gy + 0.08, lz, 4.4 + nightFactor * 1.8, true);
        if (dynamicLightsOut.length < 6) {
          dynamicLightsOut.push({ x: lx, y: gy + 1.72, z: lz, color: 0xffbd5c, intensity: 3.1, distance: 13.5 });
        }
      } else if (b.kind === BuildingKind.ElectricLamp) {
        if (snapshot.powerGridOnline) {
          // Bright warm-white powered electric streetlamp flooding the dark night!
          pushGlowHalo(b.x, gy + 2.42, b.y, 1.85 + nightFactor * 1.25, false);
          pushGlowHalo(b.x, gy + 0.08, b.y, 6.2 + nightFactor * 2.8, true);
          if (dynamicLightsOut.length < 6) {
            dynamicLightsOut.push({ x: b.x, y: gy + 2.48, z: b.y, color: 0xfff0c8, intensity: 4.2, distance: 17.5 });
          }
        }
      } else if (b.kind === BuildingKind.PowerPlant && snapshot.powerGridOnline) {
        pushGlowHalo(b.x - 0.30, gy + 1.24, b.y + 0.96, 1.45 + nightFactor * 0.7, false);
        if (dynamicLightsOut.length < 6) {
          dynamicLightsOut.push({ x: b.x, y: gy + 1.65, z: b.y + 0.9, color: 0xffd27a, intensity: 2.6, distance: 12.0 });
        }
      } else if (b.kind === BuildingKind.Watchtower) {
        const th = b.level === 1 ? 2.95 : b.level === 2 ? 3.45 : 3.85;
        pushFire(b.x, gy + th, b.y, 0.68, b.id * 3.3);
      } else if (b.kind === BuildingKind.Tavern) {
        pushFire(b.x + 0.76, gy + 1.20, b.y + 1.34, 0.48, b.id * 1.9, gy);
        if (dynamicLightsOut.length < 6 && nightFactor > 0.25) {
          dynamicLightsOut.push({ x: b.x + 0.4, y: gy + 1.6, z: b.y + 1.1, color: 0xffb354, intensity: 2.4, distance: 10.5 });
        }
      }

      // Rising Voxel Chimney Smoke from occupied Stage-3 Houses, Smithy, Tavern, PowerPlant & Campfire!
      const emitsSmoke =
        (b.kind === BuildingKind.House && b.stage >= 3 && b.occupants > 0) ||
        b.kind === BuildingKind.Smithy ||
        b.kind === BuildingKind.Tavern ||
        (b.kind === BuildingKind.PowerPlant && snapshot.powerGridOnline) ||
        (b.kind === BuildingKind.TownHall && b.level <= 1);
      if (emitsSmoke && smokeCount + 3 <= 64) {
        const cx =
          b.kind === BuildingKind.PowerPlant
            ? b.x - 0.88
            : b.kind === BuildingKind.Smithy
              ? b.x - 0.54
              : b.kind === BuildingKind.Tavern
                ? b.x - 0.78
                : b.kind === BuildingKind.TownHall
                  ? b.x + 0.15
                  : b.level >= 4
                    ? b.x - 0.72
                    : b.level === 3
                      ? b.x + 0.62
                      : b.x + 0.40;
        const cz =
          b.kind === BuildingKind.PowerPlant
            ? b.y - 0.58
            : b.kind === BuildingKind.Smithy
              ? b.y - 0.34
              : b.kind === BuildingKind.Tavern
                ? b.y - 0.35
                : b.kind === BuildingKind.TownHall
                  ? b.y + 0.65
                  : b.level >= 4
                    ? b.y - 0.35
                    : b.y - 0.32;
        const cy =
          b.kind === BuildingKind.PowerPlant
            ? gy + 3.16
            : b.kind === BuildingKind.Smithy
              ? gy + 2.30
              : b.kind === BuildingKind.Tavern
                ? gy + 3.60
                : b.kind === BuildingKind.TownHall
                  ? gy + 0.68
                  : b.level >= 4
                    ? gy + 3.75
                    : b.level === 3
                      ? gy + 3.42
                      : gy + 2.25;
        const windDriftX = Math.cos(snapshot.windAngle) * (0.28 + snapshot.windSpeed * 0.38);
        const windDriftZ = Math.sin(snapshot.windAngle) * (0.28 + snapshot.windSpeed * 0.38);
        for (let s = 0; s < 3; s++) {
          const sp = (elapsedSec * 0.36 + b.id * 0.27 + s * 0.33) % 1;
          DUMMY.position.set(
            cx + Math.sin(sp * 5 + b.id) * 0.16 + sp * windDriftX,
            cy + sp * 1.55,
            cz + Math.cos(sp * 4 + b.id) * 0.14 + sp * windDriftZ,
          );
          DUMMY.rotation.set(0, sp * 2.2, 0);
          DUMMY.scale.setScalar(0.55 + sp * 1.15);
          DUMMY.updateMatrix();
          this.smokeMesh.setMatrixAt(smokeCount++, DUMMY.matrix);
        }
      }
    }

    // 8b. Active Dynamic 3D World Fires (Lava ignition / wildfire — doused by Rain, Wells & Villagers!)
    for (let i = 0; i < snapshot.fires.length; i++) {
      const fire = snapshot.fires[i]!;
      const gy = walkHeightSampler(fire.x, fire.y);
      const fScale = 0.72 + fire.intensity * 0.78;
      pushFire(fire.x, gy + 0.14, fire.y, fScale, i * 3.7, gy);
      if (dynamicLightsOut.length < 6) {
        dynamicLightsOut.push({
          x: fire.x,
          y: gy + 0.9,
          z: fire.y,
          color: 0xff6e24,
          intensity: 2.6 * fire.intensity,
          distance: 10.5,
        });
      }
      if (smokeCount < 64) {
        const sp = (elapsedSec * 0.55 + i * 0.29) % 1;
        DUMMY.position.set(fire.x + Math.sin(sp * 6 + i) * 0.16, gy + 0.45 + sp * 1.65, fire.y);
        DUMMY.rotation.set(0, sp * 2.5, 0);
        DUMMY.scale.setScalar(0.55 + sp * 1.05);
        DUMMY.updateMatrix();
        this.smokeMesh.setMatrixAt(smokeCount++, DUMMY.matrix);
      }
    }

    // 9. Dusk & Night Floating Meadow Fireflies
    if (nightFactor > 0.25) {
      for (let f = 0; f < 14 && emberCount < 128; f++) {
        const ang = f * 1.9 + elapsedSec * 0.22;
        const rad = 4.5 + (f % 5) * 2.6;
        const fx = flockCenterX + Math.cos(ang) * rad;
        const fz = flockCenterZ + Math.sin(ang * 0.85) * rad;
        const fy = walkHeightSampler(fx, fz) + 0.65 + Math.sin(elapsedSec * 2.5 + f) * 0.35;
        DUMMY.position.set(fx, fy, fz);
        DUMMY.rotation.set(0, 0, 0);
        DUMMY.scale.setScalar(0.85 + Math.sin(elapsedSec * 6 + f * 2) * 0.35);
        DUMMY.updateMatrix();
        this.emberMesh.setMatrixAt(emberCount++, DUMMY.matrix);
      }
    }

    // 10. Flying Voxel Arrows & High-Speed Golden Pistol/Rifle Bullets!
    let arrowCount = 0;
    let bulletCount = 0;
    for (const proj of snapshot.projectiles) {
      const gy = walkHeightSampler(proj.x, proj.y);
      const yaw = Math.atan2(proj.vx, proj.vy);
      const horizSpeed = Math.max(0.1, Math.hypot(proj.vx, proj.vy));
      const pitch = -Math.atan2(proj.vz, horizSpeed);
      DUMMY.position.set(proj.x, gy + Math.max(0.08, proj.z), proj.y);
      DUMMY.rotation.set(pitch, yaw, 0, 'YXZ');
      if (proj.kind === 2 && bulletCount < 32) {
        DUMMY.scale.setScalar(1.0);
        DUMMY.updateMatrix();
        this.bulletMesh.setMatrixAt(bulletCount++, DUMMY.matrix);
      } else if (arrowCount < 32) {
        DUMMY.scale.setScalar(1.15);
        DUMMY.updateMatrix();
        this.arrowMesh.setMatrixAt(arrowCount++, DUMMY.matrix);
      }
    }

    // 11. Divine Power Shockwaves
    for (const fx of snapshot.fxBursts) {
      if (shockCount >= 16) break;
      const dur = Math.max(1, fx.endTick - fx.startTick);
      const progress = Math.max(0, Math.min(1, (snapshot.tick - fx.startTick) / dur));
      const gy = walkHeightSampler(fx.x, fx.y);
      const r = 0.6 + progress * 4.4;
      const fxCol =
        fx.kind === FxBurstKind.DawnHeal
          ? 0x72f0a8
          : fx.kind === FxBurstKind.SacredFire
            ? 0xff7b29
            : fx.kind === FxBurstKind.WarRally
              ? 0xffc84a
              : fx.kind === FxBurstKind.Abundance
                ? 0x72c8ff
                : 0xffe4a0;

      DUMMY.position.set(fx.x, gy + 0.14, fx.y);
      DUMMY.rotation.set(0, elapsedSec * 1.5, 0);
      DUMMY.scale.set(r, r * 0.35 * (1 - progress * 0.4), r);
      DUMMY.updateMatrix();
      this.shockMesh.setMatrixAt(shockCount, DUMMY.matrix);
      this.shockMesh.setColorAt(shockCount, COL.setHex(fxCol));
      shockCount++;
    }

    // 12. Golden Pioneer Waypoint Marker (floating diamond while marching + subtle ground ring before founding)
    if (!snapshot.founded) {
      const bx = snapshot.pioneerTargetX;
      const bz = snapshot.pioneerTargetY;
      const by = walkHeightSampler(bx, bz);
      let leadDist = 0;
      if (snapshot.citizens.length > 0) {
        const c0 = snapshot.citizens[0]!;
        leadDist = Math.hypot(c0.x - bx, c0.y - bz);
      }
      if (leadDist > 1.65) {
        this.pioneerBeaconMesh.visible = true;
        this.pioneerBeaconMesh.position.set(bx, by + 2.4 + Math.sin(elapsedSec * 4.2) * 0.22, bz);
        this.pioneerBeaconMesh.rotation.y = elapsedSec * 2.2;
        this.pioneerBeaconMesh.scale.setScalar(1.0);
      } else {
        this.pioneerBeaconMesh.visible = false;
      }
      if (haloCount < 16) {
        const hi = haloCount++;
        DUMMY.position.set(bx, by + 0.08, bz);
        DUMMY.rotation.set(-Math.PI * 0.5, 0, elapsedSec * 0.9);
        DUMMY.scale.setScalar(2.4 + Math.sin(elapsedSec * 3.4) * 0.12);
        DUMMY.updateMatrix();
        this.haloMesh.setMatrixAt(hi, DUMMY.matrix);
        this.haloMesh.setColorAt(hi, COL.setHex(0xffd55c));
      }
    } else {
      this.pioneerBeaconMesh.visible = false;
    }

    // 13. Active Selection Ground Halo Ring
    if (selection && haloCount < 16) {
      let sx = 0;
      let sz = 0;
      let sScale = 1.0;
      let found = false;
      if (selection.kind === 'citizen') {
        const it = snapshot.citizens.find((c) => c.id === selection.id);
        if (it) {
          const p = this.prevPos.get(`c:${it.id}`);
          sx = p ? p.x : it.x;
          sz = p ? p.z : it.y;
          found = true;
        }
      } else if (selection.kind === 'raider') {
        const it = snapshot.raiders.find((r) => r.id === selection.id);
        if (it) {
          const p = this.prevPos.get(`r:${it.id}`);
          sx = p ? p.x : it.x;
          sz = p ? p.z : it.y;
          found = true;
        }
      } else if (selection.kind === 'carriage') {
        const it = snapshot.carriages.find((c) => c.id === selection.id);
        if (it) {
          const p = this.prevPos.get(`cart:${it.id}`);
          sx = p ? p.x : it.x;
          sz = p ? p.z : it.y;
          sScale = 2.4;
          found = true;
        }
      } else if (selection.kind === 'building') {
        const it = snapshot.buildings.find((b) => b.id === selection.id);
        if (it) { sx = it.x; sz = it.y; sScale = 2.6; found = true; }
      } else if (selection.kind === 'tribeMember') {
        const it = snapshot.tribeMembers.find((m) => m.id === selection.id);
        if (it) {
          const p = this.prevPos.get(`t:${it.id}`);
          sx = p ? p.x : it.x;
          sz = p ? p.z : it.y;
          found = true;
        }
      } else if (selection.kind === 'pet') {
        const it = snapshot.pets.find((p) => p.id === selection.id);
        if (it) {
          const p = this.prevPos.get(`p:${it.id}`);
          sx = p ? p.x : it.x;
          sz = p ? p.z : it.y;
          sScale = 0.85;
          found = true;
        }
      } else if (selection.kind === 'livestock') {
        const it = snapshot.livestock.find((l) => l.id === selection.id);
        if (it) {
          const p = this.prevPos.get(`l:${it.id}`);
          sx = p ? p.x : it.x;
          sz = p ? p.z : it.y;
          sScale = 0.95;
          found = true;
        }
      } else if (selection.kind === 'wildlife') {
        const it = snapshot.wildlife.find((w) => w.id === selection.id);
        if (it) {
          const p = this.prevPos.get(`w:${it.id}`);
          sx = p ? p.x : it.x;
          sz = p ? p.z : it.y;
          sScale = 1.1;
          found = true;
        }
      }
      if (found) {
        const gy = walkHeightSampler(sx, sz);
        const hi = haloCount++;
        DUMMY.position.set(sx, gy + 0.07, sz);
        DUMMY.rotation.set(-Math.PI * 0.5, 0, -elapsedSec * 1.4);
        DUMMY.scale.setScalar(sScale * (1 + Math.sin(elapsedSec * 5) * 0.05));
        DUMMY.updateMatrix();
        this.haloMesh.setMatrixAt(hi, DUMMY.matrix);
        this.haloMesh.setColorAt(hi, COL.setHex(0xb4d4f5));
      }
    }

    const commit = (m: THREE.InstancedMesh, count: number, hasColor = false): void => {
      m.count = count;
      m.visible = count > 0;
      if (count > 0) {
        m.instanceMatrix.needsUpdate = true;
        if (hasColor && m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    };

    commit(this.torsoMesh, maleTorsoCount, true);
    commit(this.femaleTorsoMesh, femaleTorsoCount, true);
    commit(this.headMesh, humanCount, true);
    commit(this.hatMesh, maleHatCount, true);
    commit(this.femaleHairMesh, femaleHairCount, true);
    commit(this.upperLimbMesh, upperLimbCount, true);
    commit(this.lowerLimbMesh, lowerLimbCount, true);
    commit(this.carryItemMesh, carryCount, true);
    commit(this.toolWeaponMesh, toolCount, true);
    commit(this.pistolItemMesh, pistolCount, false);
    commit(this.rifleItemMesh, rifleCount, false);
    commit(this.bowItemMesh, bowCount, false);
    commit(this.torchItemMesh, torchCount, false);
    commit(this.waterBucketMesh, bucketCount, false);
    commit(this.bucketWaterMesh, bucketWaterCount, false);
    commit(this.fuelCanMesh, fuelCanCount, false);
    commit(this.wineGobletMesh, wineCount, false);

    commit(this.dogMesh, dogCount, false);
    commit(this.catMesh, catCount, false);
    commit(this.henMesh, henCount, false);
    commit(this.roosterMesh, roosterCount, false);
    commit(this.cowMesh, cowCount, false);
    commit(this.sheepMesh, sheepCount, false);
    commit(this.pigMesh, pigCount, false);
    commit(this.deerMesh, deerCount, false);
    commit(this.boarMesh, boarCount, false);
    commit(this.wolfMesh, wolfCount, false);
    commit(this.troutMesh, troutCount, false);
    commit(this.carpMesh, carpCount, false);
    commit(this.turtleMesh, turtleCount, false);
    commit(this.crabMesh, crabCount, false);
    commit(this.waterDropMesh, dropCount, false);

    commit(this.horseMesh, cartCount, false);
    commit(this.wagonMesh, cartCount, false);
    commit(this.wheelMesh, wheelCount, false);
    commit(this.cargoOreMesh, oreCount, true);
    commit(this.crowMesh, crowCount, false);

    commit(this.flameOuterMesh, flameCount, false);
    commit(this.flameCoreMesh, flameCount, false);
    commit(this.glowHaloMesh, glowCount, false);
    commit(this.emberMesh, emberCount, false);
    commit(this.smokeMesh, smokeCount, false);
    commit(this.arrowMesh, arrowCount, false);
    commit(this.bulletMesh, bulletCount, false);
    commit(this.haloMesh, haloCount, true);
    commit(this.shockMesh, shockCount, true);
  }
}
