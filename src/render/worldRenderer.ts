import * as THREE from 'three';
import { computeDayLighting } from '../art/palette.ts';
import { type ArchitectTool, MAX_WATER_RIPPLES, SIM_HZ } from '../core/constants.ts';
import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';
import { ChunkManager } from '../world/chunkManager.ts';
import { WorldArchitecture3D } from './buildings3d.ts';
import type { DioramaCamera } from './camera.ts';
import { LivingEntities3D } from './entities3d.ts';
import {
  createProceduralGrainTexture,
  syncFloorEdits,
  syncTerrainEdits,
} from './geometryKit.ts';
import { GrassField3D } from './grass3d.ts';
import { PlanetGlobe3D } from './planetGlobe3d.ts';
import {
  QUALITY_PRESETS,
  QualityGovernor,
  type QualityPreset,
  detectQualityTier,
  probeGpuName,
} from './quality.ts';
import { TerrainSystem3D } from './terrain3d.ts';
import { type WaterShader3DHandle, createWaterShader3D } from './waterShader.ts';
import { WeatherAndPreview3D, type WallPreviewCell } from './weather3d.ts';
import { syncRiverReclaim } from '../world/riverReclaim.ts';

const C_SUNRISE_SKY = new THREE.Color(0xf49d72);
const C_SUNRISE_GOLD = new THREE.Color(0xf6c982);
const C_SUNSET_SKY = new THREE.Color(0xe86b42);
const C_DUSK_VIOLET = new THREE.Color(0x52346b);
const C_STORM_SKY = new THREE.Color(0x3b4859);
const C_NIGHT_SKY = new THREE.Color(0x162440);
const C_MOON_LIGHT = new THREE.Color(0x9ac0f5);
const C_FLASH_SKY = new THREE.Color(0xdbeaff);
const C_FLASH_SUN = new THREE.Color(0xeef6ff);
const C_WHITE = new THREE.Color(0xffffff);
const C_SUN_ORB_GOLD = new THREE.Color(0xffe9a0);
const C_SUN_ORB_CORAL = new THREE.Color(0xff7d42);
const C_DEEP_SPACE = new THREE.Color(0x030712);

/**
 * Distant mountain curtain: a cheap jagged ridge ring far beyond the playable grid.
 * Sits in the fog so the horizon reads as a living valley instead of a hard mesh edge.
 */
function createDistantRidge(radius: number, peakBase: number, peakVar: number, tint: THREE.Color): THREE.Mesh {
  const segments = 168;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const ridge =
      Math.sin(a * 3.0 + 0.7) * 0.5 + Math.sin(a * 5.0 + 2.1) * 0.3 + Math.sin(a * 11.0 + 4.4) * 0.2;
    const peak = peakBase + ridge * peakVar;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    positions.push(x, -6, z);
    positions.push(x, peak, z);
    c.copy(tint).multiplyScalar(0.86 + ridge * 0.12);
    colors.push(c.r, c.g, c.b);
    c.copy(tint).multiplyScalar(1.02 + ridge * 0.1);
    colors.push(c.r, c.g, c.b);
    if (i < segments) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

/**
 * High-Performance 60 FPS 3D WebGL2 Diorama Renderer:
 * - Single-pass native MSAA rendering with ACES Filmic tone mapping (zero multi-pass bloom lag!)
 * - Warm additive radial glow halos + ground light pools in 1 draw call
 * - Fast Lambert shading across terrain, grass, buildings, forests & articulated characters
 * - GPU vertex-shader wind on grass & trees + O(1) bilinear terrain height sampling
 * - Adaptive DPR & shadow resolution for smooth mobile & desktop play.
 */
export class WorldRenderer {
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private fog!: THREE.FogExp2;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private sunOrbMesh!: THREE.Mesh;
  private sunOrbMat!: THREE.MeshBasicMaterial;
  private moonOrbMesh!: THREE.Mesh;
  private readonly pointLights: THREE.PointLight[] = [];

  private readonly preset: QualityPreset;
  private readonly quality: QualityGovernor;

  private terrain!: TerrainSystem3D;
  private grass!: GrassField3D;
  private waterShader!: WaterShader3DHandle;
  private architecture!: WorldArchitecture3D;
  private entities!: LivingEntities3D;
  private weatherFx!: WeatherAndPreview3D;
  private planetGlobe!: PlanetGlobe3D;
  private readonly distantRidges: THREE.Mesh[] = [];

  private balloonEl!: HTMLDivElement;
  private lastBalloonText = '';

  private visualChunks: ChunkManager | null = null;
  private visualSeed = -1;

  private readonly ripplesScratch = new Float32Array(MAX_WATER_RIPPLES * 4);
  private readonly sunDirVec = new THREE.Vector3();
  private readonly sunColorObj = new THREE.Color();
  private readonly ambColorObj = new THREE.Color();
  private readonly skyColorObj = new THREE.Color();
  private readonly dynamicLightsScratch: Array<{
    x: number;
    y: number;
    z: number;
    color: number;
    intensity: number;
    distance: number;
  }> = [];

  private lastDrawCalls = 0;
  private frameCounter = 0;
  private shadowRefreshes = 0;
  private isMobile = false;
  private warmedUp = false;
  private gpuName = 'unknown';
  screenWidth = 1280;
  screenHeight = 720;

  constructor() {
    this.isMobile =
      Math.min(window.innerWidth || 1280, window.innerHeight || 720) < 620 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    this.gpuName = probeGpuName();
    this.preset = QUALITY_PRESETS[detectQualityTier(this.gpuName, this.isMobile)];
    this.quality = new QualityGovernor(this.preset, {
      onScale: () => this.applyRenderScale(),
      onDegrade: () => this.applyDegrade(),
    });
  }

  /** Quality tier, live render scale and the GPU string — for the QA harness and diagnostics. */
  getQuality(): {
    tier: string;
    presetTier: string;
    scale: number;
    dpr: number;
    degraded: boolean;
    gpu: string;
    antialias: boolean;
    shadowRes: number;
    grassTufts: number;
  } {
    return {
      tier: this.quality.tier,
      presetTier: this.preset.tier,
      scale: Math.round(this.quality.renderScale * 1000) / 1000,
      dpr: Math.round(this.renderer.getPixelRatio() * 1000) / 1000,
      degraded: this.quality.hasDegraded,
      gpu: this.gpuName,
      antialias: this.preset.antialias,
      shadowRes: this.preset.shadowRes,
      grassTufts: this.preset.grassTufts,
    };
  }

  private applyRenderScale(): void {
    if (!this.renderer) return;
    const dpr = this.quality.effectiveDpr(window.devicePixelRatio || 1);
    if (Math.abs(dpr - this.renderer.getPixelRatio()) < 0.001) return;
    this.renderer.setPixelRatio(dpr);
  }

  private applyDegrade(): void {
    this.renderer.shadowMap.enabled = false;
    if (this.sunLight) this.sunLight.castShadow = false;
    if (this.grass) this.grass.mesh.count = Math.min(this.grass.mesh.count, Math.floor(this.preset.grassTufts / 2));
    for (let i = 1; i < this.pointLights.length; i++) this.pointLights[i]!.intensity = 0;
    for (const ridge of this.distantRidges) ridge.visible = false;
  }

  async init(mount: HTMLElement): Promise<HTMLCanvasElement> {
    this.screenWidth = Math.max(1, mount.clientWidth || window.innerWidth);
    this.screenHeight = Math.max(1, mount.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.preset.antialias,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(this.quality.effectiveDpr(window.devicePixelRatio || 1));
    this.renderer.setSize(this.screenWidth, this.screenHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    mount.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.skyColorObj.setHex(0x88b4d8);
    this.scene.background = this.skyColorObj;
    this.fog = new THREE.FogExp2(0x88b4d8, 0.0105);
    this.scene.fog = this.fog;

    // Layered distant ridges: the valley keeps going past the playable terrain.
    if (this.preset.ridges) {
      this.distantRidges.push(
        createDistantRidge(138, 17, 12, new THREE.Color(0x6d7f74)),
        createDistantRidge(196, 26, 17, new THREE.Color(0x71879b)),
        createDistantRidge(268, 38, 22, new THREE.Color(0x8098ad)),
      );
      for (const ridge of this.distantRidges) this.scene.add(ridge);
    }

    this.hemiLight = new THREE.HemisphereLight(0xd9ecff, 0x4b5c3e, 0.96);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.15);
    this.sunLight.castShadow = true;
    const shadowRes = this.preset.shadowRes;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 96;
    const d = this.preset.shadowExtent;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const poolSize = this.preset.dynamicLights;
    for (let i = 0; i < poolSize; i++) {
      const pl = new THREE.PointLight(0xffb454, 0, 14.0, 1.45);
      pl.castShadow = false;
      this.scene.add(pl);
      this.pointLights.push(pl);
    }

    // Glowing voxel Sun & Moon orbs arcing smoothly across the valley sky
    this.sunOrbMat = new THREE.MeshBasicMaterial({ color: 0xffe9a0, fog: false });
    this.sunOrbMesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 3.2), this.sunOrbMat);
    this.sunOrbMesh.frustumCulled = false;
    this.scene.add(this.sunOrbMesh);

    const moonMat = new THREE.MeshBasicMaterial({ color: 0xe8f1ff, fog: false });
    this.moonOrbMesh = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.3, 2.3), moonMat);
    this.moonOrbMesh.frustumCulled = false;
    this.scene.add(this.moonOrbMesh);

    const grainTexture = createProceduralGrainTexture();
    this.waterShader = createWaterShader3D();
    this.terrain = new TerrainSystem3D(grainTexture, this.waterShader);
    this.scene.add(this.terrain.terrainMesh);
    this.scene.add(this.terrain.waterMesh);

    this.grass = new GrassField3D(this.preset.grassTufts, this.preset.grassSpan);
    this.scene.add(this.grass.mesh);

    this.architecture = new WorldArchitecture3D(grainTexture, this.isMobile);
    this.scene.add(this.architecture.group);

    this.entities = new LivingEntities3D(grainTexture);
    this.scene.add(this.entities.group);

    this.weatherFx = new WeatherAndPreview3D(this.isMobile, this.preset.rainCount);
    this.scene.add(this.weatherFx.group);

    this.planetGlobe = new PlanetGlobe3D(149207);
    this.scene.add(this.planetGlobe.group);
    this.scene.add(this.planetGlobe.starfield);

    this.balloonEl = document.createElement('div');
    this.balloonEl.className = 'world-speech-balloon';
    this.balloonEl.hidden = true;
    mount.appendChild(this.balloonEl);

    window.addEventListener('resize', () => {
      this.resize(window.innerWidth, window.innerHeight);
    });

    return canvas;
  }

  resize(width: number, height: number): void {
    this.screenWidth = Math.max(1, width);
    this.screenHeight = Math.max(1, height);
    this.renderer.setSize(this.screenWidth, this.screenHeight, false);
  }

  getLastDrawCalls(): number {
    return this.lastDrawCalls;
  }

  /** Perf: live renderer counters + scene inventory, hardware-independent. */
  getRenderStats(): {
    calls: number;
    triangles: number;
    points: number;
    lines: number;
    geometries: number;
    textures: number;
    programs: number;
    pixelRatio: number;
    drawSize: { w: number; h: number };
    pointLights: number;
    shadowMapSize: number;
    terrainRebuilds: number;
    shadowRefreshes: number;
    terrainCalls: number;
    terrainMs: number;
    terrainPaints: number;
    terrainPaintMs: number;
    terrainGridMs: number;
    terrainNormalsMs: number;
    terrainWaterMs: number;
  } {
    const info = this.renderer.info;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      points: info.render.points,
      lines: info.render.lines,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      pixelRatio: this.renderer.getPixelRatio(),
      drawSize: { w: size.x, h: size.y },
      pointLights: this.pointLights.length,
      shadowMapSize: this.sunLight?.shadow.mapSize.x ?? 0,
      terrainRebuilds: this.terrain?.rebuilds ?? 0,
      shadowRefreshes: this.shadowRefreshes,
      terrainCalls: this.terrain?.updateCalls ?? 0,
      terrainMs: Math.round((this.terrain?.updateMs ?? 0) * 100) / 100,
      terrainPaints: this.terrain?.paints ?? 0,
      terrainPaintMs: Math.round((this.terrain?.paintMs ?? 0) * 100) / 100,
      terrainGridMs: Math.round((this.terrain?.rebuildGridMs ?? 0) * 10) / 10,
      terrainNormalsMs: Math.round((this.terrain?.rebuildNormalsMs ?? 0) * 10) / 10,
      terrainWaterMs: Math.round((this.terrain?.rebuildWaterMs ?? 0) * 10) / 10,
    };
  }

  /** QA probe: what the visual chunk field thinks a world point is. */
  probeTile(wx: number, wy: number): { water: boolean; walkable: boolean } {
    const chunks = this.visualChunks;
    if (!chunks) return { water: false, walkable: true };
    return { water: chunks.isWater(wx, wy, 0), walkable: chunks.isWalkable(wx, wy, 0) };
  }

  private readonly fxOff = {
    grass: false,
    water: false,
    weather: false,
    entities: false,
    shadows: false,
    ridges: false,
    clouds: false,
    stars: false,
  };

  /** Perf lab: force a full terrain geometry rebuild on the next frame. */
  debugRebuildTerrain(): void {
    this.terrain.debugInvalidateGeometry();
  }

  /** Perf lab: isolate scene subsystems to attribute cost. Not used by gameplay. */
  debugSetFx(flags: Partial<Record<'grass' | 'water' | 'weather' | 'entities' | 'shadows' | 'ridges' | 'clouds' | 'stars', boolean>>): void {
    Object.assign(this.fxOff, flags);
  }

  private profilePhases = false;
  private readonly phaseMs = new Map<string, number>();
  private phaseMarkTs = 0;
  private phaseFrames = 0;

  /** Perf lab: per-phase wall time inside render(), averaged per frame. */
  debugProfile(on: boolean): void {
    this.profilePhases = on;
    this.phaseMs.clear();
    this.phaseFrames = 0;
    this.phaseMarkTs = performance.now();
  }

  getPhaseProfile(): Record<string, number> {
    const out: Record<string, number> = {};
    const frames = Math.max(1, this.phaseFrames);
    for (const [name, ms] of this.phaseMs) out[name] = Math.round((ms / frames) * 100) / 100;
    return out;
  }

  private markPhase(name: string): void {
    if (!this.profilePhases) return;
    const now = performance.now();
    // "Lap" semantics: the time just spent goes to the phase that just finished.
    this.phaseMs.set(name, (this.phaseMs.get(name) ?? 0) + (now - this.phaseMarkTs));
    this.phaseMarkTs = now;
  }

  /** Reset the lap clock without recording anything (frame start / frame end). */
  private resetPhaseClock(): void {
    if (!this.profilePhases) return;
    this.phaseMarkTs = performance.now();
  }

  /** Perf lab: pin the pixel ratio, bypassing the governor, to measure fill scaling. */
  debugForceScale(scale: number): void {
    this.quality.lockScale(scale);
    this.applyRenderScale();
  }

  /** Perf lab: pin the marine/entity/prop child groups individually. */
  debugEntityParts(): { name: string; visible: boolean; children: number }[] {
    return this.entities.group.children.map((c) => ({
      name: c.name || c.type,
      visible: c.visible,
      children: c.children.length,
    }));
  }

  render(
    snapshot: WorldSnapshot | null,
    camera: DioramaCamera,
    selection: SelectionTarget | null,
    elapsedSec: number,
    dtSec = 1 / 60,
    activeTool: ArchitectTool = 'explore',
    hoverWorld: { wx: number; wz: number } | null = null,
    wallPreviewCells?: readonly WallPreviewCell[],
  ): void {
    camera.setAspect(this.screenWidth, this.screenHeight);
    this.resetPhaseClock();

    if (!snapshot) {
      this.renderer.render(this.scene, camera.threeCamera);
      return;
    }

    if (this.visualSeed !== snapshot.seed || !this.visualChunks) {
      this.visualSeed = snapshot.seed;
      this.visualChunks = new ChunkManager(snapshot.seed);
    }

    syncTerrainEdits(snapshot.terrainEdits);
    syncRiverReclaim(snapshot.riverReclaim);
    syncFloorEdits(snapshot.floorEdits);

    const spaceBlend = camera.getSpaceBlend();
    const inPureSpace = camera.distance >= 70;
    const showGrass = camera.distance < 42;
    const showEntities = camera.distance < 58;
    const showLocalWorld = !inPureSpace;

    const lighting = computeDayLighting(snapshot.dayTime, snapshot.season);
    const nf = lighting.nightFactor;
    const wInt = snapshot.weatherIntensity;
    const flash = snapshot.lightningFlash;

    // Zero-allocation sky & atmospheric horizon fog with rich rose-gold Sunrise & fiery coral-violet Sunset
    const t = ((snapshot.dayTime % 1) + 1) % 1;
    const daySky = snapshot.season === 3 ? 0xa9c3d8 : 0x7cb3df;
    this.skyColorObj.setHex(daySky);

    let twilightStrength = 0;
    if (t >= 0.16 && t <= 0.40) {
      // Smooth golden-rose sunrise glow
      const peak = t < 0.27 ? (t - 0.16) / 0.11 : (0.40 - t) / 0.13;
      const k = Math.max(0, Math.min(1, peak));
      twilightStrength = k;
      this.skyColorObj.lerp(C_SUNRISE_GOLD, k * 0.46);
      this.skyColorObj.lerp(C_SUNRISE_SKY, k * 0.56);
    } else if (t >= 0.64 && t <= 0.89) {
      // Dramatic fiery coral-orange sunset fading into deep twilight violet
      const peak = t < 0.76 ? (t - 0.64) / 0.12 : (0.89 - t) / 0.13;
      const k = Math.max(0, Math.min(1, peak));
      twilightStrength = k;
      if (t < 0.78) {
        this.skyColorObj.lerp(C_SUNSET_SKY, k * 0.74);
      } else {
        const vk = Math.min(1, (t - 0.78) / 0.11);
        this.skyColorObj.lerp(C_SUNSET_SKY, (1 - vk) * 0.64);
        this.skyColorObj.lerp(C_DUSK_VIOLET, vk * 0.76);
      }
    }

    this.skyColorObj.lerp(C_STORM_SKY, wInt * 0.74);
    this.skyColorObj.lerp(C_NIGHT_SKY, Math.min(1, nf * (1 - twilightStrength * 0.25)));
    if (flash > 0.05) {
      this.skyColorObj.lerp(C_FLASH_SKY, flash * 0.55);
    }
    if (spaceBlend > 0.01) {
      this.skyColorObj.lerp(C_DEEP_SPACE, Math.min(1, spaceBlend * 1.15));
    }

    this.scene.background = this.skyColorObj;
    this.fog.color.copy(this.skyColorObj);
    this.fog.density = (0.0056 + nf * 0.0028 + wInt * 0.0068) * Math.max(0, 1 - spaceBlend * 1.25);

    // Distant ridges ride the same sky tint, so dawn, dusk and night all read as one valley.
    for (let i = 0; i < this.distantRidges.length; i++) {
      const ridge = this.distantRidges[i];
      if (!ridge) continue;
      const mat = ridge.material as THREE.MeshBasicMaterial;
      mat.color.copy(this.skyColorObj).lerp(C_WHITE, 0.55 - i * 0.05);
    }

    this.sunDirVec.set(lighting.sunDir[0], Math.max(0.22, lighting.sunDir[2]), -lighting.sunDir[1]).normalize();
    this.sunColorObj.setRGB(lighting.sunColor[0], lighting.sunColor[1], lighting.sunColor[2]);
    this.ambColorObj.setRGB(lighting.ambientColor[0], lighting.ambientColor[1], lighting.ambientColor[2]);

    // Position visible voxel Sun & Moon orbs along the sky dome arc (hidden in orbital space view)
    const isDayArc = t >= 0.19 && t <= 0.83;
    this.sunOrbMesh.visible = isDayArc && wInt < 0.78 && !inPureSpace;
    if (this.sunOrbMesh.visible) {
      this.sunOrbMesh.position.set(
        camera.targetX + this.sunDirVec.x * 58,
        Math.max(4.5, this.sunDirVec.y * 54),
        camera.targetZ + this.sunDirVec.z * 58,
      );
      this.sunOrbMesh.rotation.set(elapsedSec * 0.12, elapsedSec * 0.2, 0);
      this.sunOrbMat.color.copy(C_SUN_ORB_GOLD).lerp(C_SUN_ORB_CORAL, twilightStrength * 0.85);
    }
    this.moonOrbMesh.visible = !isDayArc && wInt < 0.78 && !inPureSpace;
    if (this.moonOrbMesh.visible) {
      this.moonOrbMesh.position.set(
        camera.targetX + this.sunDirVec.x * 56,
        Math.max(6.0, this.sunDirVec.y * 52),
        camera.targetZ + this.sunDirVec.z * 56,
      );
      this.moonOrbMesh.rotation.set(0, elapsedSec * 0.14, 0);
    }

    this.sunLight.color.copy(this.sunColorObj);
    if (nf > 0.25) {
      // Crisp cool silver-blue moonlight tint so night architecture stays clearly readable & atmospheric!
      this.sunLight.color.lerp(C_MOON_LIGHT, nf * 0.52);
    }
    if (flash > 0.1) this.sunLight.color.lerp(C_FLASH_SUN, flash * 0.7);
    const cloudDim = 1 - wInt * 0.36;
    this.sunLight.intensity = Math.max(0.92 * cloudDim, 2.18 * (1 - nf * 0.50) * cloudDim) + flash * 1.9;
    this.sunLight.position.set(
      camera.targetX + this.sunDirVec.x * 32,
      this.sunDirVec.y * 34,
      camera.targetZ + this.sunDirVec.z * 32,
    );
    this.sunLight.target.position.set(camera.targetX, 0, camera.targetZ);
    this.sunLight.target.updateMatrixWorld();

    this.hemiLight.color.copy(this.skyColorObj).lerp(C_WHITE, 0.42 * (1 - nf) + nf * 0.34);
    this.hemiLight.groundColor.setHex(nf > 0.5 ? 0x2e4054 : 0x465c38);
    this.hemiLight.intensity = Math.max(0.76, (1.06 - nf * 0.24) * (1 - wInt * 0.18)) + flash * 0.7;

    // Update JordGlob 3D Earth-like Planet Sphere + Cloud Layer + Atmosphere + Deep-Space Starfield!
    this.markPhase('lighting');
    this.planetGlobe.update(
      snapshot.seed,
      camera.targetX,
      camera.targetZ,
      spaceBlend,
      elapsedSec,
      nf,
      this.sunDirVec,
    );
    this.markPhase('planet');

    // Progressive Layered LOD: outer space disables ALL flat local terrain/entities/ridges/shadows (~6 draw calls = 60 FPS!)
    this.terrain.terrainMesh.visible = showLocalWorld;
    this.grass.mesh.visible = showLocalWorld && showGrass;
    this.architecture.group.visible = showLocalWorld;
    this.entities.group.visible = showLocalWorld && showEntities;
    this.weatherFx.group.visible = showLocalWorld;
    for (let i = 0; i < this.distantRidges.length; i++) {
      const ridge = this.distantRidges[i];
      if (ridge) ridge.visible = showLocalWorld && spaceBlend < 0.45;
    }

    let terrainChanged = false;
    let bldChanged = false;
    let propsChanged = false;
    const seed = snapshot.seed;
    const fastH = (wx: number, wz: number): number => this.terrain.sampleFastHeight(seed, wx, wz);
    const fastWalkH = (wx: number, wz: number): number => this.terrain.sampleFastWalkHeight(seed, wx, wz);

    if (showLocalWorld) {
      // 1. Update sculpted 3D terrain, water channel & swaying green grass field (using O(1) height lookup!)
      this.markPhase('visibility');
      terrainChanged = this.terrain.update(camera.targetX, camera.targetZ, snapshot);
      this.terrain.waterMesh.visible = (this.terrain.waterMesh.geometry.index?.count ?? 0) > 0;
      this.markPhase('terrain');

      if (showGrass) {
        this.grass.update(camera.targetX, camera.targetZ, snapshot, elapsedSec, fastH);
      }
      this.markPhase('grass');

      // 2. Pack real-time physical water contact ripples for the 3D water shader
      const rippleCount = Math.min(MAX_WATER_RIPPLES, snapshot.waterRipples.length);
      for (let i = 0; i < rippleCount; i++) {
        const rp = snapshot.waterRipples[i]!;
        const o = i * 4;
        this.ripplesScratch[o] = rp.x;
        this.ripplesScratch[o + 1] = rp.y;
        this.ripplesScratch[o + 2] = Math.max(0, (snapshot.tick - rp.tick) / SIM_HZ);
        this.ripplesScratch[o + 3] = rp.strength;
      }
      this.waterShader.update(
        elapsedSec,
        this.sunDirVec,
        this.sunColorObj,
        this.ambColorObj,
        this.skyColorObj,
        nf,
        this.ripplesScratch,
        rippleCount,
      );
      this.markPhase('water');

      // 3. Update 3D connected walls, growing houses, medieval lanterns & GPU-wind forests
      // Strictly clamp nature props inside the 52x52 rendered terrain mesh so zero rocks/trees ever float past edges!
      const bounds = camera.getVisibleWorldBounds(this.screenWidth, this.screenHeight);
      const terrainSnapX = Math.round(camera.targetX / 6) * 6;
      const terrainSnapZ = Math.round(camera.targetZ / 6) * 6;
      const clampMinX = Math.max(bounds.minWx, terrainSnapX - 24);
      const clampMaxX = Math.min(bounds.maxWx, terrainSnapX + 24);
      const clampMinZ = Math.max(bounds.minWy, terrainSnapZ - 24);
      const clampMaxZ = Math.min(bounds.maxWy, terrainSnapZ + 24);
      bldChanged = this.architecture.updateBuildings(snapshot, lighting.lanternStrength, elapsedSec, fastH);
      propsChanged = this.architecture.updateNatureProps(
        this.visualChunks,
        snapshot,
        clampMinX,
        clampMaxX,
        clampMinZ,
        clampMaxZ,
        elapsedSec,
        fastH,
      );
      this.markPhase('buildings');

      // 4. Update 60 FPS interpolated 3D citizens, raiders, animals, carriages, items, arrows & fire halos
      this.dynamicLightsScratch.length = 0;
      if (showEntities) {
        this.entities.update(
          snapshot,
          selection,
          elapsedSec,
          dtSec,
          nf,
          camera.yaw,
          camera.pitch,
          this.dynamicLightsScratch,
          fastH,
          fastWalkH,
        );
      }
      this.markPhase('entities');

      const fireBoost = 0.78 + nf * 1.65 + wInt * 0.28;
      const flick = 0.94 + Math.sin(elapsedSec * 12.5) * 0.06;
      for (let i = 0; i < this.pointLights.length; i++) {
        const pl = this.pointLights[i]!;
        const src = this.dynamicLightsScratch[i];
        if (src) {
          pl.position.set(src.x, src.y, src.z);
          pl.color.setHex(src.color);
          pl.intensity = src.intensity * fireBoost * flick;
          pl.distance = src.distance;
        } else {
          pl.intensity = 0;
        }
      }

      // 5. Update 3D clouds, gravity-driven slanted rain, single cursor ring & dragged wall geometry ghost preview
      this.weatherFx.update(
        camera.targetX,
        camera.targetZ,
        snapshot,
        nf,
        elapsedSec,
        activeTool,
        hoverWorld,
        fastH,
        wallPreviewCells,
      );
      this.markPhase('weather');

      // 6. Refresh 3D shadow map on geometry edits or cleanly at a tier-dependent cadence for moving entities
      if (terrainChanged || bldChanged || propsChanged || this.frameCounter % this.preset.shadowCadence === 0) {
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowRefreshes++;
      }
    } else {
      this.terrain.waterMesh.visible = false;
      for (let i = 0; i < this.pointLights.length; i++) {
        this.pointLights[i]!.intensity = 0;
      }
    }
    this.frameCounter++;

    this.markPhase('prep');
    // Adaptive quality: one sample per real frame; the governor decides when to change.
    this.quality.sample(dtSec * 1000, performance.now());
    this.markPhase('quality');

    // One-time shader warm-up: link every program the visible scene needs *before* the
    // animation is running, so the first seconds read as motion instead of compile stalls.
    if (!this.warmedUp && showLocalWorld) {
      this.warmedUp = true;
      this.renderer.compile(this.scene, camera.threeCamera);
    }

    // Perf lab overrides (no effect in normal play: all flags false).
    if (this.fxOff.grass) this.grass.mesh.visible = false;
    if (this.fxOff.water) this.terrain.waterMesh.visible = false;
    if (this.fxOff.weather) this.weatherFx.group.visible = false;
    if (this.fxOff.entities) this.entities.group.visible = false;
    if (this.fxOff.ridges) for (const r of this.distantRidges) r.visible = false;
    if (this.fxOff.stars) this.planetGlobe.starfield.visible = false;
    if (this.fxOff.clouds) for (const child of this.planetGlobe.group.children) child.visible = false;
    if (this.fxOff.shadows) {
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
    } else if (!this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.renderer.shadowMap.needsUpdate = true;
    }

    // Single-pass direct WebGL2 MSAA render (no multi-pass EffectComposer stall!)
    this.renderer.info.reset();
    this.markPhase('fx');
    this.renderer.render(this.scene, camera.threeCamera);
    this.markPhase('draw');
    // Stop the clock here: the gap to the next frame is vsync idle, not render cost.
    if (this.profilePhases) {
      this.phaseFrames++;
      this.resetPhaseClock();
    }
    this.lastDrawCalls = this.renderer.info.render.calls;

    if (!showEntities) {
      this.balloonEl.hidden = true;
      return;
    }

    // 7. Crisp world-projected speech balloon (priority: live 2-citizen AI conversation -> ambient speaker)
    let bubbleX = 0;
    let bubbleY = 0;
    let bubbleText = '';
    let isAiConvo = false;

    const conv = snapshot.activeConversation;
    if (conv && snapshot.tick <= conv.untilTick) {
      const isTurnB = conv.activeTurn === 1;
      bubbleX = conv.x;
      bubbleY = conv.y;
      const spName = isTurnB ? conv.speakerBName : conv.speakerAName;
      const line = isTurnB ? conv.lineB : conv.lineA;
      const tag = conv.source === 'remote' ? ' · IA' : '';
      bubbleText = `${spName}${tag}: «${line}»`;
      isAiConvo = true;
    } else if (snapshot.activeSpeaker && snapshot.activeSpeaker.text.length > 0) {
      bubbleX = snapshot.activeSpeaker.x;
      bubbleY = snapshot.activeSpeaker.y;
      bubbleText = snapshot.activeSpeaker.text;
    }

    if (bubbleText.length > 0) {
      const gy = fastWalkH(bubbleX, bubbleY);
      const proj = camera.projectWorldToScreen(bubbleX, gy + 1.44, bubbleY, this.screenWidth, this.screenHeight);
      if (
        proj.inFront &&
        proj.sx > 16 &&
        proj.sx < this.screenWidth - 16 &&
        proj.sy > 58 &&
        proj.sy < this.screenHeight - 54
      ) {
        if (bubbleText !== this.lastBalloonText) {
          this.lastBalloonText = bubbleText;
          this.balloonEl.textContent = bubbleText;
        }
        this.balloonEl.classList.toggle('is-ai-convo', isAiConvo);
        const safeMargin = Math.min(138, Math.floor(this.screenWidth * 0.38));
        const clampedSx = Math.max(safeMargin, Math.min(this.screenWidth - safeMargin, proj.sx));
        this.balloonEl.hidden = false;
        this.balloonEl.style.transform = `translate3d(${Math.round(clampedSx)}px, ${Math.round(proj.sy)}px, 0) translate(-50%, -100%)`;
      } else {
        this.balloonEl.hidden = true;
      }
    } else {
      this.balloonEl.hidden = true;
    }
  }
}
