import * as THREE from 'three';
import { computeDayLighting } from '../art/palette.ts';
import { MAX_WATER_RIPPLES, SIM_HZ } from '../core/constants.ts';
import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';
import { ChunkManager } from '../world/chunkManager.ts';
import { WorldArchitecture3D } from './buildings3d.ts';
import type { DioramaCamera } from './camera.ts';
import { LivingEntities3D } from './entities3d.ts';
import { createProceduralGrainTexture, sampleWalkHeight } from './geometryKit.ts';
import { TerrainSystem3D } from './terrain3d.ts';
import { type WaterShader3DHandle, createWaterShader3D } from './waterShader.ts';

const DYNAMIC_LIGHT_POOL_SIZE = 6;

/**
 * True 3D WebGL2 Diorama Renderer powered by Three.js:
 * - Real-time soft directional sun/moon shadows & hemisphere sky fill
 * - Sculpted continuous 3D terrain + worn dirt footpaths + physical displaced 3D river shader
 * - Handcrafted 3D medieval buildings, Shrine, Smithy, Mines, wind-swaying forests & rocks
 * - Articulated 3D citizens, raiders, pets, wildlife, horse carriages & visible 3D hand-held items
 * - Dynamic flickering 3D point lights for torches, braziers, forge & Chosen golden aura
 * - Single-speaker crisp Retina world-space speech balloon projected from 3D head position
 */
export class WorldRenderer {
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private fog!: THREE.FogExp2;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private readonly pointLights: THREE.PointLight[] = [];

  private terrain!: TerrainSystem3D;
  private waterShader!: WaterShader3DHandle;
  private architecture!: WorldArchitecture3D;
  private entities!: LivingEntities3D;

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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    mount.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.skyColorObj.setHex(0x88b4d8);
    this.scene.background = this.skyColorObj;
    this.fog = new THREE.FogExp2(0x88b4d8, 0.0115);
    this.scene.fog = this.fog;

    // Sky/Ground Hemisphere Light + Real-Time Shadow-Casting Directional Sun/Moon
    this.hemiLight = new THREE.HemisphereLight(0xd9ecff, 0x4b5c3e, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.15);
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

    // Pooled 3D flickering fire & torch PointLights
    for (let i = 0; i < DYNAMIC_LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight(0xffa445, 0, 8, 1.8);
      pl.castShadow = false;
      this.scene.add(pl);
      this.pointLights.push(pl);
    }

    const grainTexture = createProceduralGrainTexture();
    this.waterShader = createWaterShader3D();
    this.terrain = new TerrainSystem3D(grainTexture, this.waterShader);
    this.scene.add(this.terrain.terrainMesh);
    this.scene.add(this.terrain.waterMesh);

    this.architecture = new WorldArchitecture3D(grainTexture);
    this.scene.add(this.architecture.group);

    this.entities = new LivingEntities3D(grainTexture);
    this.scene.add(this.entities.group);

    // Crisp Retina world-projected single-speaker balloon overlay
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

    const lighting = computeDayLighting(snapshot.dayTime, snapshot.season);
    const nf = lighting.nightFactor;

    // Rich painterly 3D sky & atmospheric horizon fog synced to time-of-day
    const t = ((snapshot.dayTime % 1) + 1) % 1;
    const isDawnDusk = (t > 0.20 && t < 0.36) || (t > 0.68 && t < 0.85);
    const daySky = snapshot.season === 3 ? 0xa9c3d8 : 0x7db2dc;
    const twilightSky = 0xd98a5b;
    const nightSky = 0x10182b;

    this.skyColorObj.setHex(daySky);
    if (isDawnDusk) {
      this.skyColorObj.lerp(new THREE.Color(twilightSky), 0.45);
    }
    this.skyColorObj.lerp(new THREE.Color(nightSky), nf);
    this.scene.background = this.skyColorObj;
    this.fog.color.copy(this.skyColorObj);
    this.fog.density = 0.0095 + nf * 0.0045;

    // Directional sun/moon arc casting dynamic real-time 3D shadows across the valley
    this.sunDirVec.set(lighting.sunDir[0], Math.max(0.28, lighting.sunDir[2]), -lighting.sunDir[1]).normalize();
    this.sunColorObj.setRGB(lighting.sunColor[0], lighting.sunColor[1], lighting.sunColor[2]);
    this.ambColorObj.setRGB(lighting.ambientColor[0], lighting.ambientColor[1], lighting.ambientColor[2]);

    this.sunLight.color.copy(this.sunColorObj);
    this.sunLight.intensity = 2.25 * (1 - nf * 0.66);
    this.sunLight.position.set(
      camera.targetX + this.sunDirVec.x * 32,
      this.sunDirVec.y * 34,
      camera.targetZ + this.sunDirVec.z * 32,
    );
    this.sunLight.target.position.set(camera.targetX, 0, camera.targetZ);
    this.sunLight.target.updateMatrixWorld();

    this.hemiLight.color.copy(this.skyColorObj).lerp(new THREE.Color(0xffffff), 0.45 * (1 - nf));
    this.hemiLight.groundColor.setHex(nf > 0.5 ? 0x1b2230 : 0x4e5f3d);
    this.hemiLight.intensity = 0.96 - nf * 0.44;

    // 1. Update sculpted 3D terrain & companion water channel
    this.terrain.update(camera.targetX, camera.targetZ, snapshot);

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

    // 3. Update 3D buildings, diegetic stockpiles, Shrine relic & wind-swaying trees
    const bounds = camera.getVisibleWorldBounds(this.screenWidth, this.screenHeight);
    this.architecture.updateBuildings(snapshot, lighting.lanternStrength, elapsedSec);
    this.architecture.updateNatureProps(
      this.visualChunks,
      snapshot.seed,
      bounds.minWx,
      bounds.maxWx,
      bounds.minWy,
      bounds.maxWy,
      elapsedSec,
    );

    // 4. Update articulated 3D citizens, raiders, animals, horse carriages, items & volumetric fire
    this.dynamicLightsScratch.length = 0;
    this.entities.update(snapshot, selection, elapsedSec, nf, this.dynamicLightsScratch);

    // Sync flickering 3D point lights (stronger at dusk/night for cozy firelight pools!)
    const fireBoost = 0.55 + nf * 1.15;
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

    // 5. Refresh 3D shadow map at 20 Hz simulation cadence (every 3rd frame) for buttery mobile FPS
    if (this.frameCounter++ % 3 === 0) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.render(this.scene, camera.threeCamera);
    this.lastDrawCalls = this.renderer.info.render.calls;

    // 6. Project single active speaker's 3D head coordinates onto crisp world-space balloon
    if (snapshot.activeSpeaker && snapshot.activeSpeaker.text.length > 0) {
      const sp = snapshot.activeSpeaker;
      const gy = sampleWalkHeight(snapshot.seed, sp.x, sp.y);
      const proj = camera.projectWorldToScreen(sp.x, gy + 1.38, sp.y, this.screenWidth, this.screenHeight);
      if (proj.inFront && proj.sx > -120 && proj.sx < this.screenWidth + 120 && proj.sy > 48 && proj.sy < this.screenHeight - 48) {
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
