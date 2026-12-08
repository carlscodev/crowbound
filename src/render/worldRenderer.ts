import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { computeDayLighting } from '../art/palette.ts';
import { type ArchitectTool, MAX_WATER_RIPPLES, SIM_HZ } from '../core/constants.ts';
import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';
import { ChunkManager } from '../world/chunkManager.ts';
import { WorldArchitecture3D } from './buildings3d.ts';
import type { DioramaCamera } from './camera.ts';
import { LivingEntities3D } from './entities3d.ts';
import {
  createProceduralGrainTexture,
  sampleWalkHeight,
  syncTerrainEdits,
} from './geometryKit.ts';
import { GrassField3D } from './grass3d.ts';
import { TerrainSystem3D } from './terrain3d.ts';
import { type WaterShader3DHandle, createWaterShader3D } from './waterShader.ts';
import { WeatherAndPreview3D } from './weather3d.ts';

const DYNAMIC_LIGHT_POOL_SIZE = 8;

/**
 * Full 3D WebGL2 Diorama Renderer with Post-Processing (UnrealBloom + ACES Filmic),
 * Real-Time Soft Shadows, Sculpted Terrain, 2,600 Swaying 3D Grass Tufts, Physical 3D Water,
 * Drifting 3D Clouds, Gravity-Driven Slanted Rain & Lightning, Connected 6-Tier Walls,
 * Growing 4-Tier Houses, Medieval Street Lanterns & Articulated Characters.
 */
export class WorldRenderer {
  private renderer!: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private renderPass!: RenderPass;
  private bloomPass!: UnrealBloomPass;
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
  private postProcessReady = false;
  screenWidth = 1280;
  screenHeight = 720;

  async init(mount: HTMLElement): Promise<HTMLCanvasElement> {
    this.screenWidth = Math.max(1, mount.clientWidth || window.innerWidth);
    this.screenHeight = Math.max(1, mount.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(this.screenWidth, this.screenHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.10;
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

    this.hemiLight = new THREE.HemisphereLight(0xd9ecff, 0x4b5c3e, 0.94);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 78;
    const d = 22;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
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

    this.grass = new GrassField3D();
    this.scene.add(this.grass.mesh);

    this.architecture = new WorldArchitecture3D(grainTexture);
    this.scene.add(this.architecture.group);

    this.entities = new LivingEntities3D(grainTexture);
    this.scene.add(this.entities.group);

    this.weatherFx = new WeatherAndPreview3D();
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

  private ensurePostProcessing(camera: THREE.Camera): void {
    if (this.postProcessReady) return;
    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.composer.setSize(this.screenWidth, this.screenHeight);
    this.renderPass = new RenderPass(this.scene, camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.screenWidth, this.screenHeight),
      0.34, // Subtle warm glow on fires, torches, Shrine relic & night lanterns
      0.42,
      0.86, // High luminance threshold keeps terrain & houses razor-crisp!
    );
    const outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(outputPass);
    this.postProcessReady = true;
  }

  resize(width: number, height: number): void {
    this.screenWidth = Math.max(1, width);
    this.screenHeight = Math.max(1, height);
    this.renderer.setSize(this.screenWidth, this.screenHeight, false);
    if (this.postProcessReady) {
      this.composer.setSize(this.screenWidth, this.screenHeight);
      this.bloomPass.setSize(this.screenWidth, this.screenHeight);
    }
  }

  getLastDrawCalls(): number {
    return this.lastDrawCalls;
  }

  render(
    snapshot: WorldSnapshot | null,
    camera: DioramaCamera,
    selection: SelectionTarget | null,
    elapsedSec: number,
    activeTool: ArchitectTool = 'explore',
    hoverWorld: { wx: number; wz: number } | null = null,
    useBloom = true,
  ): void {
    camera.setAspect(this.screenWidth, this.screenHeight);
    this.ensurePostProcessing(camera.threeCamera);

    if (!snapshot) {
      this.renderer.render(this.scene, camera.threeCamera);
      return;
    }

    if (this.visualSeed !== snapshot.seed || !this.visualChunks) {
      this.visualSeed = snapshot.seed;
      this.visualChunks = new ChunkManager(snapshot.seed);
    }

    // Sync player-sculpted terrain edits BEFORE sampling terrain/buildings/grass!
    syncTerrainEdits(snapshot.terrainEdits);

    const lighting = computeDayLighting(snapshot.dayTime, snapshot.season);
    const nf = lighting.nightFactor;
    const wInt = snapshot.weatherIntensity;
    const flash = snapshot.lightningFlash;

    // Painterly 3D sky & atmospheric horizon fog synced to sun, season, clouds, rain & storm lightning!
    const t = ((snapshot.dayTime % 1) + 1) % 1;
    const isDawnDusk = (t > 0.20 && t < 0.36) || (t > 0.68 && t < 0.85);
    const daySky = snapshot.season === 3 ? 0xa9c3d8 : 0x7cb3df;
    const twilightSky = 0xd98a5b;
    const stormSky = 0x3b4859;
    const nightSky = 0x0e1629;

    this.skyColorObj.setHex(daySky);
    if (isDawnDusk) this.skyColorObj.lerp(new THREE.Color(twilightSky), 0.45);
    this.skyColorObj.lerp(new THREE.Color(stormSky), wInt * 0.74);
    this.skyColorObj.lerp(new THREE.Color(nightSky), nf);
    if (flash > 0.05) {
      this.skyColorObj.lerp(new THREE.Color(0xdbeaff), flash * 0.55);
    }

    this.scene.background = this.skyColorObj;
    this.fog.color.copy(this.skyColorObj);
    this.fog.density = 0.009 + nf * 0.004 + wInt * 0.0085;

    // Directional sun/moon light softened cleanly during rain/overcast and boosted briefly by lightning
    this.sunDirVec.set(lighting.sunDir[0], Math.max(0.28, lighting.sunDir[2]), -lighting.sunDir[1]).normalize();
    this.sunColorObj.setRGB(lighting.sunColor[0], lighting.sunColor[1], lighting.sunColor[2]);
    this.ambColorObj.setRGB(lighting.ambientColor[0], lighting.ambientColor[1], lighting.ambientColor[2]);

    this.sunLight.color.copy(this.sunColorObj);
    if (flash > 0.1) this.sunLight.color.lerp(new THREE.Color(0xeef6ff), flash * 0.7);
    const cloudDim = 1 - wInt * 0.46;
    this.sunLight.intensity = 2.22 * (1 - nf * 0.66) * cloudDim + flash * 1.9;
    this.sunLight.position.set(
      camera.targetX + this.sunDirVec.x * 32,
      this.sunDirVec.y * 34,
      camera.targetZ + this.sunDirVec.z * 32,
    );
    this.sunLight.target.position.set(camera.targetX, 0, camera.targetZ);
    this.sunLight.target.updateMatrixWorld();

    this.hemiLight.color.copy(this.skyColorObj).lerp(new THREE.Color(0xffffff), 0.42 * (1 - nf));
    this.hemiLight.groundColor.setHex(nf > 0.5 ? 0x1b2230 : 0x465c38);
    this.hemiLight.intensity = (0.98 - nf * 0.44) * (1 - wInt * 0.22) + flash * 0.7;

    // 1. Update sculpted 3D terrain, water channel & swaying green grass field
    this.terrain.update(camera.targetX, camera.targetZ, snapshot);
    this.grass.update(camera.targetX, camera.targetZ, snapshot, elapsedSec);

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

    // 3. Update 3D connected walls, growing houses, medieval lanterns & wind-swaying forests
    const bounds = camera.getVisibleWorldBounds(this.screenWidth, this.screenHeight);
    this.architecture.updateBuildings(snapshot, lighting.lanternStrength, elapsedSec);
    this.architecture.updateNatureProps(
      this.visualChunks,
      snapshot,
      bounds.minWx,
      bounds.maxWx,
      bounds.minWy,
      bounds.maxWy,
      elapsedSec,
    );

    // 4. Update articulated 3D citizens, raiders, animals, carriages, items, arrows & volumetric fire
    this.dynamicLightsScratch.length = 0;
    this.entities.update(snapshot, selection, elapsedSec, nf, this.dynamicLightsScratch);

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

    // 5. Update 3D clouds, gravity-driven slanted rain & 3D architect cursor ring
    this.weatherFx.update(camera.targetX, camera.targetZ, snapshot, nf, elapsedSec, activeTool, hoverWorld);

    // 6. Refresh 3D shadows at 20 Hz simulation cadence & render via post-processing pipeline
    if (this.frameCounter++ % 3 === 0) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.bloomPass.strength = 0.26 + nf * 0.24 + flash * 0.35;

    this.renderer.info.reset();
    if (useBloom && this.postProcessReady) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, camera.threeCamera);
    }
    this.lastDrawCalls = this.renderer.info.render.calls;

    // 7. Crisp world-projected single-speaker balloon
    if (snapshot.activeSpeaker && snapshot.activeSpeaker.text.length > 0) {
      const sp = snapshot.activeSpeaker;
      const gy = sampleWalkHeight(snapshot.seed, sp.x, sp.y);
      const proj = camera.projectWorldToScreen(sp.x, gy + 1.38, sp.y, this.screenWidth, this.screenHeight);
      if (
        proj.inFront &&
        proj.sx > -120 &&
        proj.sx < this.screenWidth + 120 &&
        proj.sy > 48 &&
        proj.sy < this.screenHeight - 48
      ) {
        if (sp.text !== this.lastBalloonText) {
          this.lastBalloonText = sp.text;
          this.balloonEl.textContent = sp.text;
        }
        this.balloonEl.hidden = false;
        this.balloonEl.style.transform = `translate3d(${Math.round(proj.sx)}px, ${Math.round(proj.sy)}px, 0) translate(-50%, -100%)`;
      } else {
        this.balloonEl.hidden = true;
      }
    } else {
      this.balloonEl.hidden = true;
    }
  }
}
