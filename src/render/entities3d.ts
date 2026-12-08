import * as THREE from 'three';
import {
  BuildingKind,
  FxBurstKind,
  HeldItemKind,
  PetSpecies,
  RoleId,
  SexAge,
  WildlifeSpecies,
} from '../core/constants.ts';
import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';
import {
  type ColoredPart,
  mergeColoredGeometries,
  sampleTerrainHeight,
  sampleWalkHeight,
} from './geometryKit.ts';

const DUMMY = new THREE.Object3D();
const COL = new THREE.Color();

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

function buildDogGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(0.24, 0.22, 0.48), color: 0xa66b3a, position: [0, 0.24, 0] },
    { geometry: new THREE.BoxGeometry(0.18, 0.18, 0.22), color: 0xb57845, position: [0, 0.34, 0.26] },
    { geometry: new THREE.BoxGeometry(0.10, 0.09, 0.12), color: 0x3d2a1d, position: [0, 0.30, 0.38] },
    // Pointed ears + red collar + tail
    { geometry: new THREE.ConeGeometry(0.05, 0.12, 4), color: 0x784a26, position: [-0.07, 0.45, 0.24] },
    { geometry: new THREE.ConeGeometry(0.05, 0.12, 4), color: 0x784a26, position: [0.07, 0.45, 0.24] },
    { geometry: new THREE.BoxGeometry(0.21, 0.05, 0.08), color: 0xc23e38, position: [0, 0.29, 0.17] },
    { geometry: new THREE.BoxGeometry(0.06, 0.06, 0.22), color: 0x8f592d, position: [0, 0.34, -0.28], rotation: [0.65, 0, 0] },
    // 4 legs
    { geometry: new THREE.BoxGeometry(0.06, 0.18, 0.06), color: 0x8c562c, position: [-0.08, 0.09, 0.15] },
    { geometry: new THREE.BoxGeometry(0.06, 0.18, 0.06), color: 0x8c562c, position: [0.08, 0.09, 0.15] },
    { geometry: new THREE.BoxGeometry(0.06, 0.18, 0.06), color: 0x8c562c, position: [-0.08, 0.09, -0.15] },
    { geometry: new THREE.BoxGeometry(0.06, 0.18, 0.06), color: 0x8c562c, position: [0.08, 0.09, -0.15] },
  ];
  return mergeColoredGeometries(parts);
}

function buildCatGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(0.18, 0.16, 0.34), color: 0xd98a3f, position: [0, 0.18, 0] },
    { geometry: new THREE.BoxGeometry(0.15, 0.14, 0.16), color: 0xe69c52, position: [0, 0.26, 0.19] },
    { geometry: new THREE.ConeGeometry(0.04, 0.09, 4), color: 0xc2722c, position: [-0.05, 0.36, 0.18] },
    { geometry: new THREE.ConeGeometry(0.04, 0.09, 4), color: 0xc2722c, position: [0.05, 0.36, 0.18] },
    { geometry: new THREE.CylinderGeometry(0.025, 0.03, 0.26, 5), color: 0xc2722c, position: [0, 0.30, -0.18], rotation: [-0.35, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.05, 0.12, 0.05), color: 0xbe7430, position: [-0.06, 0.06, 0.10] },
    { geometry: new THREE.BoxGeometry(0.05, 0.12, 0.05), color: 0xbe7430, position: [0.06, 0.06, 0.10] },
    { geometry: new THREE.BoxGeometry(0.05, 0.12, 0.05), color: 0xbe7430, position: [-0.06, 0.06, -0.10] },
    { geometry: new THREE.BoxGeometry(0.05, 0.12, 0.05), color: 0xbe7430, position: [0.06, 0.06, -0.10] },
  ];
  return mergeColoredGeometries(parts);
}

function buildDeerGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(0.30, 0.30, 0.68), color: 0x9e6f45, position: [0, 0.44, 0] },
    { geometry: new THREE.BoxGeometry(0.16, 0.36, 0.18), color: 0x9e6f45, position: [0, 0.66, 0.28], rotation: [0.22, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.18, 0.17, 0.28), color: 0xab7c50, position: [0, 0.84, 0.38] },
    // Sculpted 3D branching antlers
    { geometry: new THREE.CylinderGeometry(0.018, 0.024, 0.34, 5), color: 0xd9cbb2, position: [-0.09, 1.04, 0.34], rotation: [0.1, 0, 0.38] },
    { geometry: new THREE.CylinderGeometry(0.018, 0.024, 0.34, 5), color: 0xd9cbb2, position: [0.09, 1.04, 0.34], rotation: [0.1, 0, -0.38] },
    { geometry: new THREE.CylinderGeometry(0.014, 0.016, 0.16, 4), color: 0xe3d6be, position: [-0.17, 1.12, 0.38], rotation: [0.4, 0, -0.3] },
    { geometry: new THREE.CylinderGeometry(0.014, 0.016, 0.16, 4), color: 0xe3d6be, position: [0.17, 1.12, 0.38], rotation: [0.4, 0, 0.3] },
    // White deer tail + 4 slender legs
    { geometry: new THREE.BoxGeometry(0.09, 0.10, 0.10), color: 0xf2ece0, position: [0, 0.52, -0.36] },
    { geometry: new THREE.BoxGeometry(0.06, 0.36, 0.06), color: 0x7c5332, position: [-0.10, 0.18, 0.24] },
    { geometry: new THREE.BoxGeometry(0.06, 0.36, 0.06), color: 0x7c5332, position: [0.10, 0.18, 0.24] },
    { geometry: new THREE.BoxGeometry(0.06, 0.36, 0.06), color: 0x7c5332, position: [-0.10, 0.18, -0.24] },
    { geometry: new THREE.BoxGeometry(0.06, 0.36, 0.06), color: 0x7c5332, position: [0.10, 0.18, -0.24] },
  ];
  return mergeColoredGeometries(parts);
}

function buildBoarGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(0.36, 0.30, 0.54), color: 0x574336, position: [0, 0.26, 0] },
    { geometry: new THREE.BoxGeometry(0.28, 0.22, 0.24), color: 0x4b392e, position: [0, 0.26, 0.32] },
    { geometry: new THREE.BoxGeometry(0.16, 0.10, 0.10), color: 0x7d6152, position: [0, 0.22, 0.45] },
    // Curved ivory tusks
    { geometry: new THREE.ConeGeometry(0.025, 0.13, 4), color: 0xf0e8d5, position: [-0.11, 0.23, 0.44], rotation: [0.45, 0, 0.35] },
    { geometry: new THREE.ConeGeometry(0.025, 0.13, 4), color: 0xf0e8d5, position: [0.11, 0.23, 0.44], rotation: [0.45, 0, -0.35] },
    { geometry: new THREE.BoxGeometry(0.08, 0.14, 0.08), color: 0x3b2c23, position: [-0.12, 0.07, 0.16] },
    { geometry: new THREE.BoxGeometry(0.08, 0.14, 0.08), color: 0x3b2c23, position: [0.12, 0.07, 0.16] },
    { geometry: new THREE.BoxGeometry(0.08, 0.14, 0.08), color: 0x3b2c23, position: [-0.12, 0.07, -0.16] },
    { geometry: new THREE.BoxGeometry(0.08, 0.14, 0.08), color: 0x3b2c23, position: [0.12, 0.07, -0.16] },
  ];
  return mergeColoredGeometries(parts);
}

function buildWolfGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.BoxGeometry(0.26, 0.26, 0.62), color: 0x5c636b, position: [0, 0.30, 0] },
    { geometry: new THREE.BoxGeometry(0.20, 0.20, 0.26), color: 0x6c737c, position: [0, 0.40, 0.34] },
    { geometry: new THREE.BoxGeometry(0.11, 0.10, 0.16), color: 0x454b52, position: [0, 0.36, 0.49] },
    { geometry: new THREE.ConeGeometry(0.05, 0.13, 4), color: 0x454b52, position: [-0.07, 0.54, 0.32] },
    { geometry: new THREE.ConeGeometry(0.05, 0.13, 4), color: 0x454b52, position: [0.07, 0.54, 0.32] },
    { geometry: new THREE.BoxGeometry(0.08, 0.08, 0.30), color: 0x4e545c, position: [0, 0.34, -0.38], rotation: [-0.28, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.06, 0.24, 0.06), color: 0x474d54, position: [-0.09, 0.12, 0.22] },
    { geometry: new THREE.BoxGeometry(0.06, 0.24, 0.06), color: 0x474d54, position: [0.09, 0.12, 0.22] },
    { geometry: new THREE.BoxGeometry(0.06, 0.24, 0.06), color: 0x474d54, position: [-0.09, 0.12, -0.22] },
    { geometry: new THREE.BoxGeometry(0.06, 0.24, 0.06), color: 0x474d54, position: [0.09, 0.12, -0.22] },
  ];
  return mergeColoredGeometries(parts);
}

function buildHorseGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    // Strong chestnut draft horse torso
    { geometry: new THREE.BoxGeometry(0.44, 0.42, 0.96), color: 0x7a4826, position: [0, 0.62, 0] },
    // Arched muscular neck + head + dark mane & tail
    { geometry: new THREE.BoxGeometry(0.24, 0.44, 0.26), color: 0x734222, position: [0, 0.88, 0.44], rotation: [0.35, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.22, 0.22, 0.40), color: 0x693b1d, position: [0, 1.02, 0.64], rotation: [0.22, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.42, 0.14), color: 0x2b1a10, position: [0, 0.94, 0.34], rotation: [0.35, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.10, 0.42, 0.12), color: 0x2b1a10, position: [0, 0.56, -0.52], rotation: [0.25, 0, 0] },
    // Leather harness collar
    { geometry: new THREE.BoxGeometry(0.32, 0.34, 0.10), color: 0x3b2618, position: [0, 0.70, 0.32] },
    // 4 sturdy draft legs
    { geometry: new THREE.BoxGeometry(0.10, 0.48, 0.10), color: 0x5c341a, position: [-0.14, 0.24, 0.34] },
    { geometry: new THREE.BoxGeometry(0.10, 0.48, 0.10), color: 0x5c341a, position: [0.14, 0.24, 0.34] },
    { geometry: new THREE.BoxGeometry(0.10, 0.48, 0.10), color: 0x5c341a, position: [-0.14, 0.24, -0.34] },
    { geometry: new THREE.BoxGeometry(0.10, 0.48, 0.10), color: 0x5c341a, position: [0.14, 0.24, -0.34] },
  ];
  return mergeColoredGeometries(parts);
}

function buildWagonBodyGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    // Heavy oak wagon bed
    { geometry: new THREE.BoxGeometry(0.92, 0.12, 1.28), color: 0x7c5734, position: [0, 0.38, 0] },
    // Slatted wooden side & end walls
    { geometry: new THREE.BoxGeometry(0.08, 0.42, 1.28), color: 0x6a492b, position: [-0.44, 0.62, 0] },
    { geometry: new THREE.BoxGeometry(0.08, 0.42, 1.28), color: 0x6a492b, position: [0.44, 0.62, 0] },
    { geometry: new THREE.BoxGeometry(0.92, 0.42, 0.08), color: 0x5e4025, position: [0, 0.62, -0.62] },
    { geometry: new THREE.BoxGeometry(0.92, 0.46, 0.09), color: 0x5e4025, position: [0, 0.64, 0.62] },
    // Twin wooden hitch shafts connecting to draft horse
    { geometry: new THREE.BoxGeometry(0.06, 0.06, 0.92), color: 0x543a22, position: [-0.24, 0.48, 1.02] },
    { geometry: new THREE.BoxGeometry(0.06, 0.06, 0.92), color: 0x543a22, position: [0.24, 0.48, 1.02] },
    // Iron axle bars
    { geometry: new THREE.BoxGeometry(1.12, 0.07, 0.07), color: 0x383e45, position: [0, 0.28, 0.38] },
    { geometry: new THREE.BoxGeometry(1.12, 0.07, 0.07), color: 0x383e45, position: [0, 0.28, -0.38] },
  ];
  return mergeColoredGeometries(parts);
}

function buildSpokedWheelGeo(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [
    { geometry: new THREE.TorusGeometry(0.26, 0.04, 6, 12), color: 0x4d341f, rotation: [0, Math.PI * 0.5, 0] },
    { geometry: new THREE.CylinderGeometry(0.06, 0.06, 0.09, 6), color: 0x3a3f46, rotation: [0, 0, Math.PI * 0.5] },
    { geometry: new THREE.BoxGeometry(0.03, 0.48, 0.04), color: 0x6f4d2e },
    { geometry: new THREE.BoxGeometry(0.03, 0.04, 0.48), color: 0x6f4d2e },
  ];
  return mergeColoredGeometries(parts);
}

function buildArrowGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.015, 0.015, 0.62, 5), color: 0xc29e68, rotation: [Math.PI * 0.5, 0, 0] },
    { geometry: new THREE.ConeGeometry(0.042, 0.14, 4), color: 0xd0d8e0, position: [0, 0, 0.34], rotation: [Math.PI * 0.5, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.09, 0.02, 0.14), color: 0xd8463e, position: [0, 0, -0.26] },
  ]);
}

function buildBowGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.TorusGeometry(0.22, 0.024, 5, 10, Math.PI), color: 0x7c532e, rotation: [0, Math.PI * 0.5, -Math.PI * 0.5] },
    { geometry: new THREE.CylinderGeometry(0.008, 0.008, 0.44, 4), color: 0xeae2ce, position: [0, 0, -0.02] },
  ]);
}

function buildTorchGeo(): THREE.BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new THREE.CylinderGeometry(0.028, 0.022, 0.42, 5), color: 0x5c3f24, position: [0, 0.18, 0] },
    { geometry: new THREE.CylinderGeometry(0.048, 0.034, 0.12, 6), color: 0x3b2718, position: [0, 0.38, 0] },
  ]);
}

/**
 * Articulated 3D Living Entities Renderer:
 * - Citizens, Raiders & Rival Tribe Members with smooth 3D turning, swinging legs/arms,
 *   distinct role outfits & headgear, and real 3D visible hand-held resources/weapons/torches.
 * - 3D Dogs, Cats, Antlered Deer (tilting head to drink!), Tusked Boars, Wolves.
 * - 3D Horse-Drawn Ore Carriage with rotating spoked wheels & visible mined ore cargo.
 * - Volumetric 3D Fire, Rising Embers, Chimney Smoke, Flying Arrows, Chosen Halos & Shockwaves.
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

  // Articulated Humanoid InstancedMeshes (all people rendered in 5 draw calls!)
  private readonly torsoMesh: THREE.InstancedMesh;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly hatMesh: THREE.InstancedMesh;
  private readonly limbMesh: THREE.InstancedMesh;

  // Visible 3D Hand-Held Item InstancedMeshes (4 draw calls!)
  private readonly carryItemMesh: THREE.InstancedMesh;
  private readonly toolWeaponMesh: THREE.InstancedMesh;
  private readonly bowItemMesh: THREE.InstancedMesh;
  private readonly torchItemMesh: THREE.InstancedMesh;

  // 3D Animals & Horse Carriage
  private readonly dogMesh: THREE.InstancedMesh;
  private readonly catMesh: THREE.InstancedMesh;
  private readonly deerMesh: THREE.InstancedMesh;
  private readonly boarMesh: THREE.InstancedMesh;
  private readonly wolfMesh: THREE.InstancedMesh;
  private readonly horseMesh: THREE.InstancedMesh;
  private readonly wagonMesh: THREE.InstancedMesh;
  private readonly wheelMesh: THREE.InstancedMesh;
  private readonly cargoOreMesh: THREE.InstancedMesh;

  // 3D Volumetric Fire, Additive Glow Halos, Smoke, Arrows, Chosen Aura Halos & Power Shockwaves
  private readonly flameOuterMesh: THREE.InstancedMesh;
  private readonly flameCoreMesh: THREE.InstancedMesh;
  private readonly glowHaloMesh: THREE.InstancedMesh;
  private readonly emberMesh: THREE.InstancedMesh;
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly arrowMesh: THREE.InstancedMesh;
  private readonly haloMesh: THREE.InstancedMesh;
  private readonly shockMesh: THREE.InstancedMesh;

  private readonly prevPos = new Map<string, { x: number; z: number; yaw: number }>();

  constructor(_grainTexture: THREE.Texture) {
    this.stdMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
    });

    this.whiteStdMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
    });

    this.flameOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff6b1c,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.flameCoreMat = new THREE.MeshBasicMaterial({
      color: 0xfff0a8,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.glowHaloMat = new THREE.MeshBasicMaterial({
      map: createRadialGlowTexture(),
      color: 0xffb85c,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.smokeMat = new THREE.MeshBasicMaterial({
      color: 0xd8d8d4,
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
    this.torsoMesh = addInst(new THREE.CylinderGeometry(0.14, 0.19, 0.44, 7), this.whiteStdMat, MAX_HUMANS, true, true);
    this.headMesh = addInst(new THREE.SphereGeometry(0.145, 8, 7), this.whiteStdMat, MAX_HUMANS, false, true);
    this.hatMesh = addInst(new THREE.CylinderGeometry(0.11, 0.16, 0.13, 7), this.whiteStdMat, MAX_HUMANS, false, true);
    this.limbMesh = addInst(new THREE.BoxGeometry(0.085, 0.28, 0.085), this.whiteStdMat, MAX_HUMANS * 4, false, true);

    this.carryItemMesh = addInst(new THREE.BoxGeometry(0.22, 0.18, 0.20), this.whiteStdMat, MAX_HUMANS, false, true);
    this.toolWeaponMesh = addInst(new THREE.BoxGeometry(0.055, 0.62, 0.055), this.whiteStdMat, MAX_HUMANS, false, true);
    this.bowItemMesh = addInst(buildBowGeo(), this.stdMat, 32, false, true);
    this.torchItemMesh = addInst(buildTorchGeo(), this.stdMat, 48, false, true);

    this.dogMesh = addInst(buildDogGeo(), this.stdMat, 16, false, true);
    this.catMesh = addInst(buildCatGeo(), this.stdMat, 16, false, true);
    this.deerMesh = addInst(buildDeerGeo(), this.stdMat, 32, true, true);
    this.boarMesh = addInst(buildBoarGeo(), this.stdMat, 24, false, true);
    this.wolfMesh = addInst(buildWolfGeo(), this.stdMat, 24, false, true);

    this.horseMesh = addInst(buildHorseGeo(), this.stdMat, 6, true, true);
    this.wagonMesh = addInst(buildWagonBodyGeo(), this.stdMat, 6, true, true);
    this.wheelMesh = addInst(buildSpokedWheelGeo(), this.stdMat, 24, false, true);
    this.cargoOreMesh = addInst(new THREE.DodecahedronGeometry(0.14, 0), this.whiteStdMat, 24, false, true);

    this.flameOuterMesh = addInst(new THREE.OctahedronGeometry(0.16, 0), this.flameOuterMat, 96, false, false);
    this.flameCoreMesh = addInst(new THREE.OctahedronGeometry(0.095, 0), this.flameCoreMat, 96, false, false);
    this.glowHaloMesh = addInst(new THREE.PlaneGeometry(1.0, 1.0), this.glowHaloMat, 96, false, false);
    this.emberMesh = addInst(new THREE.OctahedronGeometry(0.042, 0), this.flameCoreMat, 128, false, false);
    this.smokeMesh = addInst(new THREE.IcosahedronGeometry(0.19, 0), this.smokeMat, 64, false, false);
    this.arrowMesh = addInst(buildArrowGeo(), this.stdMat, 32, false, false);
    this.haloMesh = addInst(new THREE.RingGeometry(0.36, 0.48, 24), this.haloMat, 16, false, false);
    this.shockMesh = addInst(new THREE.SphereGeometry(1.0, 12, 10), this.shockMat, 16, false, false);
  }

  /**
   * Smoothly interpolates rendered 3D position & facing yaw at full 60 FPS between 10 Hz worker snapshots
   * (eliminating 10 Hz visual steppiness while staying strictly deterministic in the simulation worker!).
   */
  private resolvePose(
    key: string,
    targetX: number,
    targetZ: number,
    fallbackFacing: number,
    dtSec: number,
  ): { x: number; z: number; yaw: number } {
    const prev = this.prevPos.get(key);
    if (!prev) {
      const y0 = fallbackFacing >= 0 ? Math.PI * 0.4 : -Math.PI * 0.4;
      const entry = { x: targetX, z: targetZ, yaw: y0 };
      this.prevPos.set(key, entry);
      return entry;
    }
    const dx = targetX - prev.x;
    const dz = targetZ - prev.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 12.25) {
      // Teleport / village founding snap
      prev.x = targetX;
      prev.z = targetZ;
    } else {
      const alpha = Math.min(1, Math.max(0.12, dtSec * 14));
      prev.x += dx * alpha;
      prev.z += dz * alpha;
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
    let limbCount = 0;
    let carryCount = 0;
    let toolCount = 0;
    let bowCount = 0;
    let torchCount = 0;
    let flameCount = 0;
    let glowCount = 0;
    let emberCount = 0;
    let smokeCount = 0;
    let haloCount = 0;
    let shockCount = 0;

    this.glowHaloMat.opacity = 0.36 + nightFactor * 0.44;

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
      DUMMY.rotation.set(Math.sin(elapsedSec * 7 + phase) * 0.2, elapsedSec * 3.0 + phase, 0);
      DUMMY.scale.set(scale * flickA, scale * 1.45 * flickB, scale * flickA);
      DUMMY.updateMatrix();
      this.flameOuterMesh.setMatrixAt(idx, DUMMY.matrix);

      DUMMY.position.set(fx, fy + 0.08 * scale, fz);
      DUMMY.rotation.set(0, -elapsedSec * 4.2 + phase, 0);
      DUMMY.scale.set(scale * 0.72 * flickB, scale * 1.2 * flickA, scale * 0.72 * flickB);
      DUMMY.updateMatrix();
      this.flameCoreMesh.setMatrixAt(idx, DUMMY.matrix);

      // Soft warm bloom halo around every flame (1 draw call total — zero UnrealBloomPass lag!)
      pushGlowHalo(fx, fy + 0.14 * scale, fz, scale * (1.35 + nightFactor * 0.65) * flickA, false);
      if (groundY !== undefined && nightFactor > 0.18) {
        pushGlowHalo(fx, groundY + 0.06, fz, scale * 3.4, true);
      }

      // Rising incandescent embers
      for (let e = 0; e < 1 && emberCount < 128; e++) {
        const ep = (elapsedSec * 1.1 + phase * 0.37) % 1;
        const ex = fx + Math.sin(ep * 10 + phase) * 0.16 * scale;
        const ey = fy + 0.18 * scale + ep * 0.95 * scale;
        const ez = fz + Math.cos(ep * 9 + phase) * 0.16 * scale;
        const es = (1 - ep * 0.7) * scale;
        DUMMY.position.set(ex, ey, ez);
        DUMMY.rotation.set(0, ep * 6, 0);
        DUMMY.scale.setScalar(es);
        DUMMY.updateMatrix();
        this.emberMesh.setMatrixAt(emberCount++, DUMMY.matrix);
      }
    };

    const pushHumanoid = (opts: {
      key: string;
      x: number;
      z: number;
      facing: number;
      animPhase: number;
      swing: number;
      scale: number;
      bodyColor: number;
      skinColor: number;
      hatColor: number;
      legColor: number;
      heldItem: HeldItemKind;
      hasTorch: boolean;
      isChosen: boolean;
    }): void => {
      if (humanCount >= 96 || limbCount + 4 > 384) return;
      const pose = this.resolvePose(opts.key, opts.x, opts.z, opts.facing, dtSec);
      const px = pose.x;
      const pz = pose.z;
      const yaw = pose.yaw;
      const gy = walkHeightSampler(px, pz);
      const s = opts.scale;
      const stride = Math.sin(opts.animPhase) * 0.52;
      const bob = Math.abs(Math.sin(opts.animPhase)) * 0.045 * s;

      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const rightX = cosY;
      const rightZ = -sinY;

      const idx = humanCount++;

      // Torso
      DUMMY.position.set(px, gy + 0.44 * s + bob, pz);
      DUMMY.rotation.set(0, yaw, 0);
      DUMMY.scale.setScalar(s);
      DUMMY.updateMatrix();
      this.torsoMesh.setMatrixAt(idx, DUMMY.matrix);
      this.torsoMesh.setColorAt(idx, COL.setHex(opts.bodyColor));

      // Head
      DUMMY.position.set(px, gy + 0.78 * s + bob, pz);
      DUMMY.rotation.set(0, yaw, 0);
      DUMMY.scale.setScalar(s);
      DUMMY.updateMatrix();
      this.headMesh.setMatrixAt(idx, DUMMY.matrix);
      this.headMesh.setColorAt(idx, COL.setHex(opts.skinColor));

      // Hat / Helmet / Hood / Golden Crown
      DUMMY.position.set(px, gy + 0.90 * s + bob, pz);
      DUMMY.rotation.set(0, yaw, 0);
      DUMMY.scale.set(s * (opts.isChosen ? 1.15 : 1.0), s * (opts.isChosen ? 0.72 : 1.0), s * (opts.isChosen ? 1.15 : 1.0));
      DUMMY.updateMatrix();
      this.hatMesh.setMatrixAt(idx, DUMMY.matrix);
      this.hatMesh.setColorAt(idx, COL.setHex(opts.isChosen ? 0xf5c84c : opts.hatColor));

      // 2 Legs (striding smoothly)
      const legOffsets: readonly [number, number][] = [
        [-0.085 * s, stride],
        [0.085 * s, -stride],
      ];
      for (const [side, ang] of legOffsets) {
        const li = limbCount++;
        DUMMY.position.set(px + rightX * side, gy + 0.16 * s, pz + rightZ * side);
        DUMMY.rotation.set(ang, yaw, 0);
        DUMMY.scale.set(s, s * 1.05, s);
        DUMMY.updateMatrix();
        this.limbMesh.setMatrixAt(li, DUMMY.matrix);
        this.limbMesh.setColorAt(li, COL.setHex(opts.legColor));
      }

      // Left & Right Arms (swinging + overhead action swing!)
      const leftArmAng = opts.hasTorch ? -1.05 : -stride * 0.7;
      const rightArmAng = opts.swing > 0.05 ? -0.95 - Math.sin(opts.swing * Math.PI) * 1.25 : stride * 0.7 - (opts.heldItem !== HeldItemKind.None ? 0.42 : 0);

      const armDefs: readonly [number, number][] = [
        [-0.21 * s, leftArmAng],
        [0.21 * s, rightArmAng],
      ];
      for (const [side, ang] of armDefs) {
        const li = limbCount++;
        DUMMY.position.set(px + rightX * side, gy + 0.48 * s + bob, pz + rightZ * side);
        DUMMY.rotation.set(ang, yaw, 0);
        DUMMY.scale.set(s * 0.88, s * 0.96, s * 0.88);
        DUMMY.updateMatrix();
        this.limbMesh.setMatrixAt(li, DUMMY.matrix);
        this.limbMesh.setColorAt(li, COL.setHex(opts.bodyColor));
      }

      // Visible 3D Hand-Held Item in Right Hand
      const handRx = px + rightX * 0.24 * s + sinY * 0.22 * s;
      const handRy = gy + 0.44 * s + bob + (opts.swing > 0.05 ? Math.sin(opts.swing * Math.PI) * 0.22 : 0);
      const handRz = pz + rightZ * 0.24 * s + cosY * 0.22 * s;

      if (opts.heldItem === HeldItemKind.Bow && bowCount < 32) {
        DUMMY.position.set(handRx, handRy + 0.08 * s, handRz);
        DUMMY.rotation.set(0, yaw, 0);
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.bowItemMesh.setMatrixAt(bowCount++, DUMMY.matrix);
      } else if (
        (opts.heldItem === HeldItemKind.Wood ||
          opts.heldItem === HeldItemKind.Stone ||
          opts.heldItem === HeldItemKind.Iron ||
          opts.heldItem === HeldItemKind.Meat ||
          opts.heldItem === HeldItemKind.Fish ||
          opts.heldItem === HeldItemKind.Food ||
          opts.heldItem === HeldItemKind.Pelts) &&
        carryCount < 96
      ) {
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
                    : opts.heldItem === HeldItemKind.Food
                      ? 0xd6a754
                      : 0xa68963;
        const sx = opts.heldItem === HeldItemKind.Wood ? 1.55 : opts.heldItem === HeldItemKind.Fish ? 1.35 : 1.0;
        const sy = opts.heldItem === HeldItemKind.Fish ? 0.55 : 0.95;
        DUMMY.position.set(px + sinY * 0.24 * s, gy + 0.44 * s + bob, pz + cosY * 0.24 * s);
        DUMMY.rotation.set(0, yaw, 0);
        DUMMY.scale.set(sx * s, sy * s, 0.9 * s);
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
        DUMMY.position.set(handRx, handRy + (isLong ? 0.24 : 0.10) * s, handRz);
        DUMMY.rotation.set(0.35 + rightArmAng * 0.65, yaw, 0);
        DUMMY.scale.set(s, s * (isLong ? 1.75 : 1.05), s);
        DUMMY.updateMatrix();
        this.toolWeaponMesh.setMatrixAt(ti, DUMMY.matrix);
        this.toolWeaponMesh.setColorAt(ti, COL.setHex(tCol));

        if (opts.heldItem === HeldItemKind.SacredStaff) {
          pushFire(handRx, handRy + 0.72 * s, handRz, 0.55, px + pz);
        }
      }

      // Lit Torch held in Left Hand (expeditions, night guards, raiders!)
      if ((opts.hasTorch || opts.heldItem === HeldItemKind.Torch) && torchCount < 48) {
        const tx = px - rightX * 0.24 * s + sinY * 0.22 * s;
        const ty = gy + 0.52 * s + bob;
        const tz = pz - rightZ * 0.24 * s + cosY * 0.22 * s;
        DUMMY.position.set(tx, ty, tz);
        DUMMY.rotation.set(0.22, yaw, 0);
        DUMMY.scale.setScalar(s);
        DUMMY.updateMatrix();
        this.torchItemMesh.setMatrixAt(torchCount++, DUMMY.matrix);
        pushFire(tx, ty + 0.42 * s, tz, 0.58, px * 2.1 + pz);

        if (dynamicLightsOut.length < 3) {
          dynamicLightsOut.push({ x: tx, y: ty + 0.55, z: tz, color: 0xff9d42, intensity: 1.9, distance: 6.5 });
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

        if (dynamicLightsOut.length < 3) {
          dynamicLightsOut.push({ x: px, y: gy + 1.1, z: pz, color: 0xffd268, intensity: 1.8, distance: 7.0 });
        }
      }
    };

    // 1. Citizens
    for (const c of snapshot.citizens) {
      const isChild = c.sexAge === SexAge.Child;
      pushHumanoid({
        key: `c:${c.id}`,
        x: c.x,
        z: c.y,
        facing: c.facing,
        animPhase: c.animPhase,
        swing: c.actionSwing,
        scale: isChild ? 0.72 : 1.0,
        bodyColor: c.isChosen ? 0xd9a83c : (ROLE_COLORS[c.role] ?? 0x667788),
        skinColor: c.id % 2 === 0 ? 0xe6c2a2 : 0xd2a47f,
        hatColor: ROLE_HAT_COLORS[c.role] ?? 0x4f3a26,
        legColor: 0x3b3129,
        heldItem: c.heldItem,
        hasTorch: c.hasTorch,
        isChosen: c.isChosen,
      });
    }

    // 2. Hostile Raiders
    for (const r of snapshot.raiders) {
      pushHumanoid({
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
        heldItem: r.weapon === 4 ? HeldItemKind.Bow : r.weapon === 2 ? HeldItemKind.Spear : HeldItemKind.Sword,
        hasTorch: r.hasTorch,
        isChosen: false,
      });
    }

    // 3. Rival Tribe Members
    for (const m of snapshot.tribeMembers) {
      pushHumanoid({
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

    // 4. Pets (Dogs & Cats)
    let dogCount = 0;
    let catCount = 0;
    for (const p of snapshot.pets) {
      const pose = this.resolvePose(`p:${p.id}`, p.x, p.y, p.facing, dtSec);
      const gy = walkHeightSampler(pose.x, pose.z);
      const bounce = Math.abs(Math.sin(p.animPhase)) * 0.04 + (p.alertTicks > 0 ? Math.abs(Math.sin(elapsedSec * 16)) * 0.08 : 0);
      DUMMY.position.set(pose.x, gy + bounce, pose.z);
      DUMMY.rotation.set(0, pose.yaw, 0);
      DUMMY.scale.setScalar(1);
      DUMMY.updateMatrix();
      if (p.species === PetSpecies.Dog && dogCount < 16) {
        this.dogMesh.setMatrixAt(dogCount++, DUMMY.matrix);
      } else if (p.species === PetSpecies.Cat && catCount < 16) {
        this.catMesh.setMatrixAt(catCount++, DUMMY.matrix);
      }
    }

    // 5. Wildlife (Antlered Deer drinking at shore, Tusked Boars, Wolves)
    let deerCount = 0;
    let boarCount = 0;
    let wolfCount = 0;
    for (const w of snapshot.wildlife) {
      const pose = this.resolvePose(`w:${w.id}`, w.x, w.y, w.facing, dtSec);
      const gy = walkHeightSampler(pose.x, pose.z);
      const bounce = Math.abs(Math.sin(w.animPhase)) * 0.05;
      const drinkTilt = w.drinking ? 0.38 : 0;
      DUMMY.position.set(pose.x, gy + bounce - (w.drinking ? 0.05 : 0), pose.z);
      DUMMY.rotation.set(drinkTilt, pose.yaw, 0);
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

    // 6. Horse-Drawn Ore Carriages (Draft Horse + Timber Wagon + 4 Rotating Spoked Wheels + Ore Cargo!)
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

      // Wagon chassis
      DUMMY.position.set(cx, gy, cz);
      DUMMY.rotation.set(0, yaw, 0);
      DUMMY.scale.setScalar(1);
      DUMMY.updateMatrix();
      this.wagonMesh.setMatrixAt(cartCount, DUMMY.matrix);

      // Trotting chestnut draft horse hitched cleanly ahead of the wagon!
      const hBob = Math.abs(Math.sin(cart.horsePhase)) * 0.06;
      const hx = cx + sinY * 1.52;
      const hz = cz + cosY * 1.52;
      const hy = walkHeightSampler(hx, hz);
      DUMMY.position.set(hx, hy + hBob, hz);
      DUMMY.rotation.set(Math.sin(cart.horsePhase) * 0.05, yaw, 0);
      DUMMY.scale.setScalar(1);
      DUMMY.updateMatrix();
      this.horseMesh.setMatrixAt(cartCount, DUMMY.matrix);

      // 4 Rotating Spoked 3D Wheels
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
        DUMMY.rotation.set(cart.wheelPhase, yaw, 0);
        DUMMY.scale.setScalar(1);
        DUMMY.updateMatrix();
        this.wheelMesh.setMatrixAt(wheelCount++, DUMMY.matrix);
      }

      // Visible 3D Mined Iron & Stone Ore stacked inside the wagon!
      const piles = Math.min(4, Math.ceil(cart.cargoQty / 3));
      for (let p = 0; p < piles && oreCount < 24; p++) {
        const ox = ((p % 2) - 0.5) * 0.34;
        const oz = (Math.floor(p / 2) - 0.5) * 0.38;
        DUMMY.position.set(
          cx + rightX * ox + sinY * oz,
          gy + 0.54,
          cz + rightZ * ox + cosY * oz,
        );
        DUMMY.rotation.set(p * 0.7, p * 1.2, 0);
        DUMMY.scale.setScalar(1);
        DUMMY.updateMatrix();
        this.cargoOreMesh.setMatrixAt(oreCount, DUMMY.matrix);
        this.cargoOreMesh.setColorAt(oreCount, COL.setHex(p % 2 === 0 ? 0xa9c0d6 : 0x87857f));
        oreCount++;
      }

      // Glowing front wagon torch lantern during expeditions
      if (cart.state > 0) {
        const lx = cx + sinY * 0.68;
        const lz = cz + cosY * 0.68;
        pushFire(lx, gy + 0.98, lz, 0.62, cart.id * 5, gy);
        if (dynamicLightsOut.length < 3) {
          dynamicLightsOut.push({ x: lx, y: gy + 1.2, z: lz, color: 0xffa848, intensity: 2.1, distance: 7.5 });
        }
      }

      cartCount++;
    }

    // 7. Building Fires (Shrine twin braziers, Smithy hearth, Mine torch, Tribe bonfire, Street Lanterns) & Smoke
    for (const b of snapshot.buildings) {
      const gy = heightSampler(b.x, b.y);
      if (b.kind === BuildingKind.Shrine) {
        pushFire(b.x - 0.82, gy + 0.72, b.y + 0.72, 0.82, b.id, gy);
        pushFire(b.x + 0.82, gy + 0.72, b.y + 0.72, 0.82, b.id + 3.1, gy);
        pushGlowHalo(b.x, gy + 1.48, b.y, 1.55 + nightFactor * 0.7, false);
        if (dynamicLightsOut.length < 3) {
          dynamicLightsOut.push({ x: b.x, y: gy + 1.5, z: b.y + 0.4, color: 0xffb34e, intensity: 2.3, distance: 9.0 });
        }
      } else if (b.kind === BuildingKind.Smithy) {
        pushFire(b.x - 0.54, gy + 0.64, b.y + 0.08, 0.78, b.id + 1.4, gy);
        if (dynamicLightsOut.length < 3) {
          dynamicLightsOut.push({ x: b.x - 0.4, y: gy + 1.1, z: b.y + 0.2, color: 0xff7c2e, intensity: 2.2, distance: 8.0 });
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
        pushFire(lx, gy + 1.48, lz, 0.56, b.id * 2.7, gy);
        if (dynamicLightsOut.length < 3) {
          dynamicLightsOut.push({ x: lx, y: gy + 1.62, z: lz, color: 0xffb34d, intensity: 2.3, distance: 9.5 });
        }
      }

      // Rising 3D Chimney Smoke from occupied Stage-3 Houses & Smithy!
      if (
        ((b.kind === BuildingKind.House && b.stage >= 3 && b.occupants > 0) || b.kind === BuildingKind.Smithy) &&
        smokeCount + 3 <= 64
      ) {
        const cx =
          b.kind === BuildingKind.Smithy
            ? b.x - 0.54
            : b.level >= 4
              ? b.x - 0.72
              : b.level === 3
                ? b.x + 0.62
                : b.x + 0.44;
        const cz =
          b.kind === BuildingKind.Smithy
            ? b.y - 0.34
            : b.level >= 4
              ? b.y - 0.35
              : b.y - 0.22;
        const cy =
          b.kind === BuildingKind.Smithy
            ? gy + 2.30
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
          DUMMY.rotation.set(sp * 2, sp * 3, 0);
          DUMMY.scale.setScalar(0.55 + sp * 1.15);
          DUMMY.updateMatrix();
          this.smokeMesh.setMatrixAt(smokeCount++, DUMMY.matrix);
        }
      }
    }

    // 8. Dusk & Night Floating Meadow Fireflies
    if (nightFactor > 0.25) {
      for (let f = 0; f < 14 && emberCount < 128; f++) {
        const ang = f * 1.9 + elapsedSec * 0.22;
        const rad = 4.5 + (f % 5) * 2.6;
        const fx = Math.cos(ang) * rad;
        const fz = Math.sin(ang * 0.85) * rad;
        const fy = walkHeightSampler(fx, fz) + 0.65 + Math.sin(elapsedSec * 2.5 + f) * 0.35;
        DUMMY.position.set(fx, fy, fz);
        DUMMY.rotation.set(0, 0, 0);
        DUMMY.scale.setScalar(0.85 + Math.sin(elapsedSec * 6 + f * 2) * 0.35);
        DUMMY.updateMatrix();
        this.emberMesh.setMatrixAt(emberCount++, DUMMY.matrix);
      }
    }

    // 9. Flying 3D Arrows following real ballistic gravity parabola!
    let arrowCount = 0;
    for (const proj of snapshot.projectiles) {
      if (arrowCount >= 32) break;
      const gy = walkHeightSampler(proj.x, proj.y);
      const yaw = Math.atan2(proj.vx, proj.vy);
      const horizSpeed = Math.max(0.1, Math.hypot(proj.vx, proj.vy));
      const pitch = -Math.atan2(proj.vz, horizSpeed);
      DUMMY.position.set(proj.x, gy + Math.max(0.08, proj.z), proj.y);
      DUMMY.rotation.set(pitch, yaw, 0);
      DUMMY.scale.setScalar(1.15);
      DUMMY.updateMatrix();
      this.arrowMesh.setMatrixAt(arrowCount++, DUMMY.matrix);
    }

    // 10. Divine Power 3D Shockwave Domes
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

      DUMMY.position.set(fx.x, gy + 0.12, fx.y);
      DUMMY.rotation.set(0, elapsedSec * 1.5, 0);
      DUMMY.scale.set(r, r * 0.45 * (1 - progress * 0.4), r);
      DUMMY.updateMatrix();
      this.shockMesh.setMatrixAt(shockCount, DUMMY.matrix);
      this.shockMesh.setColorAt(shockCount, COL.setHex(fxCol));
      shockCount++;
    }

    // 11. Active Selection Ground Halo Ring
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

    commit(this.torsoMesh, humanCount, true);
    commit(this.headMesh, humanCount, true);
    commit(this.hatMesh, humanCount, true);
    commit(this.limbMesh, limbCount, true);
    commit(this.carryItemMesh, carryCount, true);
    commit(this.toolWeaponMesh, toolCount, true);
    commit(this.bowItemMesh, bowCount, false);
    commit(this.torchItemMesh, torchCount, false);

    commit(this.dogMesh, dogCount, false);
    commit(this.catMesh, catCount, false);
    commit(this.deerMesh, deerCount, false);
    commit(this.boarMesh, boarCount, false);
    commit(this.wolfMesh, wolfCount, false);

    commit(this.horseMesh, cartCount, false);
    commit(this.wagonMesh, cartCount, false);
    commit(this.wheelMesh, wheelCount, false);
    commit(this.cargoOreMesh, oreCount, true);

    commit(this.flameOuterMesh, flameCount, false);
    commit(this.flameCoreMesh, flameCount, false);
    commit(this.glowHaloMesh, glowCount, false);
    commit(this.emberMesh, emberCount, false);
    commit(this.smokeMesh, smokeCount, false);
    commit(this.arrowMesh, arrowCount, false);
    commit(this.haloMesh, haloCount, true);
    commit(this.shockMesh, shockCount, true);
  }
}
