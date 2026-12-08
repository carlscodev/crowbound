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
  syncTerrainEdits,
} from './geometryKit.ts';
import { GrassField3D } from './grass3d.ts';
import { TerrainSystem3D } from './terrain3d.ts';
import { type WaterShader3DHandle, createWaterShader3D } from './waterShader.ts';
import { WeatherAndPreview3D, type WallPreviewCell } from './weather3d.ts';

const DYNAMIC_LIGHT_POOL_SIZE = 3;

const C_TWILIGHT_SKY = new THREE.Color(0xd98a5b);
const C_STORM_SKY = new THREE.Color(0x3b4859);
const C_NIGHT_SKY = new THREE.Color(0x162440);
const C_MOON_LIGHT = new THREE.Color(0x93b9f2);
const C_FLASH_SKY = new THREE.Color(0xdbeaff);
const C_FLASH_SUN = new THREE.Color(0xeef6ff);
const C_WHITE = new THREE.Color(0xffffff);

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
  private readonly pointLights: THREE.PointLight[] = [];

  private terrain!: TerrainSystem3D;
  private grass!: GrassField3D;
  private waterShader!: WaterShader3DHandle;
  private architecture!: WorldArchitecture3D;
  private entities!: LivingEntities3D;
  private weatherFx!: WeatherAndPreview3D;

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
  private isMobile = false;
  screenWidth = 1280;
  screenHeight = 720;

  async init(mount: HTMLElement): Promise<HTMLCanvasElement> {
    this.screenWidth = Math.max(1, mount.clientWidth || window.innerWidth);
    this.screenHeight = Math.max(1, mount.clientHeight || window.innerHeight);
    this.isMobile =
      Math.min(this.screenWidth, this.screenHeight) < 620 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    const largeViewport = this.screenWidth * this.screenHeight > 900_000;
    const maxDpr = this.isMobile ? 1.0 : largeViewport ? 1.05 : 1.2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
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

    this.hemiLight = new THREE.HemisphereLight(0xd9ecff, 0x4b5c3e, 0.96);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.15);
    this.sunLight.castShadow = true;
    const shadowRes = this.isMobile ? 512 : 1024;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 74;
    const d = this.isMobile ? 19 : 22;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    for (let i = 0; i < DYNAMIC_LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight(0xffa445, 0, 9.5, 1.7);
      pl.castShadow = false;
      this.scene.add(pl);
      this.pointLights.push(pl);
    }

    const grainTexture = createProceduralGrainTexture();
    this.waterShader = createWaterShader3D();
    this.terrain = new TerrainSystem3D(grainTexture, this.waterShader);
    this.scene.add(this.terrain.terrainMesh);
    this.scene.add(this.terrain.waterMesh);

    this.grass = new GrassField3D(this.isMobile);
    this.scene.add(this.grass.mesh);

    this.architecture = new WorldArchitecture3D(grainTexture, this.isMobile);
    this.scene.add(this.architecture.group);

    this.entities = new LivingEntities3D(grainTexture);
    this.scene.add(this.entities.group);

    this.weatherFx = new WeatherAndPreview3D(this.isMobile);
    this.scene.add(this.weatherFx.group);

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

    if (!snapshot) {
      this.renderer.render(this.scene, camera.threeCamera);
      return;
    }

    if (this.visualSeed !== snapshot.seed || !this.visualChunks) {
      this.visualSeed = snapshot.seed;
      this.visualChunks = new ChunkManager(snapshot.seed);
    }

    syncTerrainEdits(snapshot.terrainEdits);

    const lighting = computeDayLighting(snapshot.dayTime, snapshot.season);
    const nf = lighting.nightFactor;
    const wInt = snapshot.weatherIntensity;
    const flash = snapshot.lightningFlash;

    // Zero-allocation sky & atmospheric horizon fog synced to sun, season, clouds, rain & lightning
    const t = ((snapshot.dayTime % 1) + 1) % 1;
    const isDawnDusk = (t > 0.20 && t < 0.36) || (t > 0.68 && t < 0.85);
    const daySky = snapshot.season === 3 ? 0xa9c3d8 : 0x7cb3df;

    this.skyColorObj.setHex(daySky);
    if (isDawnDusk) this.skyColorObj.lerp(C_TWILIGHT_SKY, 0.45);
    this.skyColorObj.lerp(C_STORM_SKY, wInt * 0.74);
    this.skyColorObj.lerp(C_NIGHT_SKY, nf);
    if (flash > 0.05) {
      this.skyColorObj.lerp(C_FLASH_SKY, flash * 0.55);
    }

    this.scene.background = this.skyColorObj;
    this.fog.color.copy(this.skyColorObj);
    this.fog.density = 0.009 + nf * 0.004 + wInt * 0.0085;

    this.sunDirVec.set(lighting.sunDir[0], Math.max(0.28, lighting.sunDir[2]), -lighting.sunDir[1]).normalize();
    this.sunColorObj.setRGB(lighting.sunColor[0], lighting.sunColor[1], lighting.sunColor[2]);
    this.ambColorObj.setRGB(lighting.ambientColor[0], lighting.ambientColor[1], lighting.ambientColor[2]);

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

    // 1. Update sculpted 3D terrain, water channel & swaying green grass field (using O(1) height lookup!)
    const seed = snapshot.seed;
    const terrainChanged = this.terrain.update(camera.targetX, camera.targetZ, snapshot);
    const fastH = (wx: number, wz: number): number => this.terrain.sampleFastHeight(seed, wx, wz);
    const fastWalkH = (wx: number, wz: number): number => this.terrain.sampleFastWalkHeight(seed, wx, wz);

    this.grass.update(camera.targetX, camera.targetZ, snapshot, elapsedSec, fastH);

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

    // 3. Update 3D connected walls, growing houses, medieval lanterns & GPU-wind forests
    const bounds = camera.getVisibleWorldBounds(this.screenWidth, this.screenHeight);
    const bldChanged = this.architecture.updateBuildings(snapshot, lighting.lanternStrength, elapsedSec, fastH);
    const propsChanged = this.architecture.updateNatureProps(
      this.visualChunks,
      snapshot,
      bounds.minWx,
      bounds.maxWx,
      bounds.minWy,
      bounds.maxWy,
      elapsedSec,
      fastH,
    );

    // 4. Update 60 FPS interpolated 3D citizens, raiders, animals, carriages, items, arrows & fire halos
    this.dynamicLightsScratch.length = 0;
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

    const fireBoost = 0.62 + nf * 1.25 + wInt * 0.25;
    const flick = 0.92 + Math.sin(elapsedSec * 12.5) * 0.08;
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

    // 6. Refresh 3D shadow map on geometry edits or cleanly at 5 Hz cadence for moving entities
    if (terrainChanged || bldChanged || propsChanged || this.frameCounter % 12 === 0) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.frameCounter++;

    // Single-pass direct WebGL2 MSAA render (no multi-pass EffectComposer stall!)
    this.renderer.info.reset();
    this.renderer.render(this.scene, camera.threeCamera);
    this.lastDrawCalls = this.renderer.info.render.calls;

    // 7. Crisp world-projected single-speaker balloon
    if (snapshot.activeSpeaker && snapshot.activeSpeaker.text.length > 0) {
      const sp = snapshot.activeSpeaker;
      const gy = fastWalkH(sp.x, sp.y);
      const proj = camera.projectWorldToScreen(sp.x, gy + 1.38, sp.y, this.screenWidth, this.screenHeight);
      if (
        proj.inFront &&
        proj.sx > 16 &&
        proj.sx < this.screenWidth - 16 &&
        proj.sy > 58 &&
        proj.sy < this.screenHeight - 54
      ) {
        if (sp.text !== this.lastBalloonText) {
          this.lastBalloonText = sp.text;
          this.balloonEl.textContent = sp.text;
        }
        const safeMargin = Math.min(124, Math.floor(this.screenWidth * 0.36));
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
