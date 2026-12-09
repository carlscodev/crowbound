import * as THREE from 'three';
import { type ArchitectTool, FloorTileKind } from '../core/constants.ts';
import type { WorldSnapshot } from '../core/types.ts';
import { riverSignedDistance } from '../world/noise.ts';
import { isRiverReclaimed } from '../world/riverReclaim.ts';
import { MAX_WALL_BATCH_CELLS } from '../world/wallGeometry.ts';
import { mergeColoredGeometries, sampleFloorEdit, sampleTerrainHeight } from './geometryKit.ts';

export interface WallPreviewCell {
  x: number;
  y: number;
  status: 'ok' | 'funds' | 'blocked';
}

const C_WALL_OK = new THREE.Color(0x5eeea0);
const C_WALL_FUNDS = new THREE.Color(0xf7cf56);
const C_WALL_BLOCKED = new THREE.Color(0xf05c5c);

const CLOUD_COUNT = 14;
const RAIN_COUNT_DESKTOP = 300;
const RAIN_COUNT_MOBILE = 200;
const DUMMY = new THREE.Object3D();
const COL = new THREE.Color();
const C_CLOUD_TWILIGHT = new THREE.Color(0xf7b28a);
const C_CLOUD_STORM = new THREE.Color(0x5b6778);
const C_CLOUD_NIGHT = new THREE.Color(0x1f283b);

/**
 * Atmospheric 3D Weather & Architect Preview System:
 * - Soft drifting low-poly 3D clouds tinted by sunrise/day/sunset/storm/night (1 draw call)
 * - Gravity-driven slanted 3D rain streaks responding to live windSpeed & windAngle (1 draw call only when raining!)
 * - Crisp 3D ground cursor ring for Build / Move / Upgrade / Demolish / Sculpt tools (hidden in Explore mode)
 */
export class WeatherAndPreview3D {
  readonly group = new THREE.Group();

  private readonly cloudMat: THREE.MeshLambertMaterial;
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly rainMat: THREE.MeshBasicMaterial;
  private readonly rainMesh: THREE.InstancedMesh;
  private readonly previewMat: THREE.MeshBasicMaterial;
  private readonly previewMesh: THREE.Mesh;
  private readonly wallPreviewMat: THREE.MeshBasicMaterial;
  private readonly wallPreviewMesh: THREE.InstancedMesh;

  private readonly rainSeeds: Float32Array;
  private readonly maxRain: number;

  constructor(isMobile = false, rainCount = isMobile ? RAIN_COUNT_MOBILE : RAIN_COUNT_DESKTOP) {
    this.maxRain = rainCount;
    this.cloudMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    // Premium stepped multi-block voxel clouds (Stonehearth / Cube World style!)
    const cloudGeo = mergeColoredGeometries([
      { geometry: new THREE.BoxGeometry(2.6, 0.56, 1.5), color: 0xffffff, position: [0, 0, 0] },
      { geometry: new THREE.BoxGeometry(1.5, 0.52, 1.2), color: 0xf4f8fc, position: [-0.45, 0.36, 0.1] },
      { geometry: new THREE.BoxGeometry(1.1, 0.44, 0.95), color: 0xffffff, position: [0.65, 0.28, -0.15] },
      { geometry: new THREE.BoxGeometry(1.9, 0.32, 1.1), color: 0xe2ecf5, position: [0.1, -0.24, 0] },
    ]);
    this.cloudMesh = new THREE.InstancedMesh(cloudGeo, this.cloudMat, CLOUD_COUNT);
    this.cloudMesh.castShadow = false;
    this.cloudMesh.receiveShadow = false;
    this.cloudMesh.frustumCulled = false;
    this.group.add(this.cloudMesh);

    this.rainMat = new THREE.MeshBasicMaterial({
      color: 0xd6ecff,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    const dropGeo = new THREE.BoxGeometry(0.044, 1.25, 0.044);
    this.rainMesh = new THREE.InstancedMesh(dropGeo, this.rainMat, this.maxRain);
    this.rainMesh.castShadow = false;
    this.rainMesh.receiveShadow = false;
    this.rainMesh.visible = false;
    this.rainMesh.frustumCulled = false;
    this.group.add(this.rainMesh);

    this.rainSeeds = new Float32Array(this.maxRain * 3);
    let h = 133791;
    for (let i = 0; i < this.maxRain; i++) {
      h = (h * 1664525 + 1013904223) >>> 0;
      this.rainSeeds[i * 3] = ((h & 0xffff) / 65535 - 0.5) * 40;
      h = (h * 1664525 + 1013904223) >>> 0;
      this.rainSeeds[i * 3 + 1] = ((h & 0xffff) / 65535) * 18;
      h = (h * 1664525 + 1013904223) >>> 0;
      this.rainSeeds[i * 3 + 2] = ((h & 0xffff) / 65535 - 0.5) * 40;
    }

    this.previewMat = new THREE.MeshBasicMaterial({
      color: 0x76e39b,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.previewMesh = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.96, 32), this.previewMat);
    this.previewMesh.rotation.x = -Math.PI * 0.5;
    this.previewMesh.visible = false;
    this.previewMesh.renderOrder = 6;
    this.group.add(this.previewMesh);

    // 1-draw-call live glowing voxel preview for dragged multi-tile walls (line, rect, circle, octagon, freehand)
    this.wallPreviewMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    });
    this.wallPreviewMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.94, 1.36, 0.94),
      this.wallPreviewMat,
      MAX_WALL_BATCH_CELLS,
    );
    this.wallPreviewMesh.count = 0;
    this.wallPreviewMesh.visible = false;
    this.wallPreviewMesh.frustumCulled = false;
    this.wallPreviewMesh.renderOrder = 7;
    this.group.add(this.wallPreviewMesh);
  }

  update(
    focusX: number,
    focusZ: number,
    snapshot: WorldSnapshot,
    nightFactor: number,
    elapsedSec: number,
    activeTool: ArchitectTool,
    hoverWorld: { wx: number; wz: number } | null,
    heightSampler: (wx: number, wz: number) => number = (x, z) => sampleTerrainHeight(snapshot.seed, x, z),
    wallPreviewCells?: readonly WallPreviewCell[],
  ): void {
    const wxDir = Math.cos(snapshot.windAngle);
    const wzDir = Math.sin(snapshot.windAngle);
    const wInt = snapshot.weatherIntensity;

    // 1. Drifting high-altitude 3D clouds reacting to wind & storm buildup (zero allocations!)
    const t = ((snapshot.dayTime % 1) + 1) % 1;
    const isTwilight = (t > 0.21 && t < 0.34) || (t > 0.68 && t < 0.84);
    COL.setHex(0xffffff);
    if (isTwilight) COL.lerp(C_CLOUD_TWILIGHT, 0.55);
    COL.lerp(C_CLOUD_STORM, wInt * 0.72);
    COL.lerp(C_CLOUD_NIGHT, nightFactor * 0.85);
    this.cloudMat.color.copy(COL);
    this.cloudMat.opacity = Math.min(0.92, 0.32 + wInt * 0.54);

    const cloudSpan = 76;
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const seedA = ((i * 73) % 100) / 100;
      const seedB = ((i * 41 + 17) % 100) / 100;
      const drift = elapsedSec * (0.45 + snapshot.windSpeed * 0.55);
      const rawX = (seedA * cloudSpan + drift * wxDir) % cloudSpan;
      const rawZ = (seedB * cloudSpan + drift * wzDir) % cloudSpan;
      const cx = focusX + (rawX < 0 ? rawX + cloudSpan : rawX) - cloudSpan * 0.5;
      const cz = focusZ + (rawZ < 0 ? rawZ + cloudSpan : rawZ) - cloudSpan * 0.5;
      const cy = 13.5 + (i % 4) * 1.35;
      const s = (1.35 + (i % 3) * 0.45) * (0.85 + wInt * 0.55);

      DUMMY.position.set(cx, cy, cz);
      DUMMY.rotation.set(0, i * 0.7, 0);
      DUMMY.scale.set(s, s * (0.85 + wInt * 0.35), s);
      DUMMY.updateMatrix();
      this.cloudMesh.setMatrixAt(i, DUMMY.matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;

    // 2. Gravity-driven slanted 3D falling rain streaks (ONLY visible when raining/storming!)
    const rainStrength = Math.max(0, (wInt - 0.36) / 0.64);
    if (rainStrength > 0.03) {
      const activeDrops = Math.max(110, Math.floor(this.maxRain * rainStrength));
      const slantX = wxDir * snapshot.windSpeed * 0.16;
      const slantZ = wzDir * snapshot.windSpeed * 0.16;
      const fallSpeed = 22 + snapshot.windSpeed * 4;

      this.rainMat.opacity = 0.35 + rainStrength * 0.42;
      for (let i = 0; i < activeDrops; i++) {
        const bx = this.rainSeeds[i * 3]!;
        const by = this.rainSeeds[i * 3 + 1]!;
        const bz = this.rainSeeds[i * 3 + 2]!;
        const y = 18 - ((by + elapsedSec * fallSpeed) % 18);
        const rx = focusX + bx + (18 - y) * slantX;
        const rz = focusZ + bz + (18 - y) * slantZ;

        DUMMY.position.set(rx, y, rz);
        DUMMY.rotation.set(slantZ, 0, -slantX);
        DUMMY.scale.set(1, 0.8 + rainStrength * 0.65, 1);
        DUMMY.updateMatrix();
        this.rainMesh.setMatrixAt(i, DUMMY.matrix);
      }
      this.rainMesh.count = activeDrops;
      this.rainMesh.visible = true;
      this.rainMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    // 3. Tactile 3D Ground Preview Cursor Ring for Architect Tools
    // 3. Live 3D glowing voxel wall batch preview (when dragging a wall shape) or single-tile cursor ring
    const previewLen = wallPreviewCells ? Math.min(MAX_WALL_BATCH_CELLS, wallPreviewCells.length) : 0;
    if (previewLen > 0 && wallPreviewCells) {
      const pulse = 1 + Math.sin(elapsedSec * 7.5) * 0.04;
      for (let i = 0; i < previewLen; i++) {
        const cell = wallPreviewCells[i]!;
        const gy = heightSampler(cell.x, cell.y);
        DUMMY.position.set(cell.x, gy + 0.68, cell.y);
        DUMMY.rotation.set(0, 0, 0);
        DUMMY.scale.set(1, pulse, 1);
        DUMMY.updateMatrix();
        this.wallPreviewMesh.setMatrixAt(i, DUMMY.matrix);
        this.wallPreviewMesh.setColorAt(
          i,
          cell.status === 'blocked' ? C_WALL_BLOCKED : cell.status === 'funds' ? C_WALL_FUNDS : C_WALL_OK,
        );
      }
      this.wallPreviewMesh.count = previewLen;
      this.wallPreviewMesh.instanceMatrix.needsUpdate = true;
      if (this.wallPreviewMesh.instanceColor) this.wallPreviewMesh.instanceColor.needsUpdate = true;
      this.wallPreviewMesh.visible = true;
      this.previewMesh.visible = false;
    } else {
      this.wallPreviewMesh.count = 0;
      this.wallPreviewMesh.visible = false;
      if (activeTool !== 'explore' && hoverWorld) {
        const isGridSnap = activeTool === 'build_wall' || activeTool === 'build_gate';
        const px = isGridSnap ? Math.round(hoverWorld.wx) : hoverWorld.wx;
        const pz = isGridSnap ? Math.round(hoverWorld.wz) : hoverWorld.wz;
        const py = heightSampler(px, pz) + 0.09;

        const isSculpt =
          activeTool === 'sculpt_flatten' || activeTool === 'sculpt_raise' || activeTool === 'sculpt_lower';
        const isReclaim = activeTool === 'reclaim_river';
        const isFound = activeTool === 'found';
        const isChop = activeTool === 'chop_tree';
        const isSmallBuild =
          activeTool === 'build_lantern' || activeTool === 'build_electric_lamp' || activeTool === 'build_bench';
        const isBuildTool = activeTool.startsWith('build_');
        const radius = isFound
          ? 6.5
          : isSculpt
            ? 3.2
            : isReclaim
              ? 2.6
              : isChop
                ? 2.2
                : isGridSnap
                  ? 0.65
                  : isSmallBuild
                    ? 0.55
                    : activeTool === 'build_hq' || activeTool === 'build_tradehall' || activeTool === 'build_powerplant'
                      ? 1.35
                      : 1.05;

        let buildBlocked = false;
        if (isBuildTool) {
          const floorOv = sampleFloorEdit(px, pz);
          const dryOverride = isRiverReclaimed(px, pz) || (floorOv !== FloorTileKind.None && floorOv !== FloorTileKind.LavaChannel);
          const rDist = dryOverride ? 1.5 : riverSignedDistance(snapshot.seed, px, pz);
          if (activeTool === 'build_bridge') {
            buildBlocked = rDist > 1.8;
          } else if (rDist < 0.15) {
            buildBlocked = true;
          } else {
            const minGap = isSmallBuild || isGridSnap ? 0.85 : 1.55;
            for (const b of snapshot.buildings) {
              if (Math.hypot(b.x - px, b.y - pz) < minGap) {
                buildBlocked = true;
                break;
              }
            }
          }
        }

        const colorHex =
          activeTool === 'demolish' || buildBlocked
            ? 0xf05c5c
            : isChop
              ? 0xf59e42
              : isReclaim
                ? 0x45e8b6
                : activeTool === 'upgrade' || isFound
                  ? 0xf7cf56
                  : isSculpt
                    ? 0x76c2f5
                    : 0x5eeea0;

        this.previewMat.color.setHex(colorHex);
        this.previewMesh.position.set(px, py, pz);
        this.previewMesh.scale.setScalar(radius * (1 + Math.sin(elapsedSec * 5.5) * 0.03));
        this.previewMesh.visible = true;
      } else {
        this.previewMesh.visible = false;
      }
    }
  }
}
