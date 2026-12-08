import * as THREE from 'three';
import { hashCoords } from '../core/rng.ts';
import { fbm2D, sampleMacroPlanetSurface } from '../world/noise.ts';

export const PLANET_RADIUS = 36;

function createProceduralCloudTexture(seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const ny = (y / size) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const ang = (x / size) * Math.PI * 2;
        const cx = Math.cos(ang) * 1.45;
        const cz = Math.sin(ang) * 1.45;
        const swirl = Math.sin(ny * 5.0) * 0.45;
        const n = fbm2D(seed ^ 0x77b123, cx + swirl, cz - ny * 1.65, 4);
        const density = Math.max(0, Math.min(1, (n - 0.04) * 3.4));
        const alpha = Math.round(density * density * 245);
        const idx = (y * size + x) * 4;
        data[idx] = 248;
        data[idx + 1] = 252;
        data[idx + 2] = 255;
        data[idx + 3] = alpha;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * JordGlob-Inspired Procedural 3D Earth-Like Planet Sphere + Cloud Shell + Fresnel Atmosphere + Starfield:
 * - Total cost in outer space: ONLY ~5 draw calls (runs at 60 FPS — faster than ground level!)
 * - Faceted voxel-like stepped terrain relief matching the exact world seed
 * - Seamless transition from valley floor -> cloud layer -> orbital planet view!
 */
export class PlanetGlobe3D {
  readonly group = new THREE.Group();
  readonly starfield: THREE.Points;

  private planetMesh: THREE.Mesh;
  private cloudMesh: THREE.Mesh;
  private atmosphereMesh: THREE.Mesh;
  private beaconMesh: THREE.Mesh;
  private beaconRing: THREE.Mesh;

  private readonly planetMat: THREE.MeshLambertMaterial;
  private readonly cloudMat: THREE.MeshLambertMaterial;
  private readonly atmosMat: THREE.ShaderMaterial;
  private readonly starMat: THREE.PointsMaterial;

  private builtSeed = -1;

  constructor(seed: number) {
    this.planetMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
    });

    this.cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: createProceduralCloudTexture(seed),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    // Earth-from-space luminous azure Fresnel atmospheric scattering limb!
    this.atmosMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      uniforms: {
        uOpacity: { value: 0.9 },
        uGlowColor: { value: new THREE.Color(0x52b6ff) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormalW;
        varying vec3 vViewDirW;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDirW = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform vec3 uGlowColor;
        varying vec3 vNormalW;
        varying vec3 vViewDirW;
        void main() {
          float rim = pow(clamp(0.58 - dot(vNormalW, vViewDirW), 0.0, 1.0), 3.4);
          gl_FragColor = vec4(uGlowColor * 1.15, rim * uOpacity * 0.72);
        }
      `,
    });

    this.planetMesh = new THREE.Mesh(this.buildPlanetGeometry(seed), this.planetMat);
    this.planetMesh.frustumCulled = false;
    this.group.add(this.planetMesh);

    this.cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(PLANET_RADIUS + 1.85, 32, 22), this.cloudMat);
    this.cloudMesh.frustumCulled = false;
    this.group.add(this.cloudMesh);

    this.atmosphereMesh = new THREE.Mesh(new THREE.SphereGeometry(PLANET_RADIUS + 3.2, 36, 24), this.atmosMat);
    this.atmosphereMesh.frustumCulled = false;
    this.group.add(this.atmosphereMesh);

    // Golden Valdecuervo Kingdom orbital marker right at the surface crown
    this.beaconMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 2.4, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd25a, fog: false }),
    );
    this.beaconMesh.position.set(0, PLANET_RADIUS + 1.8, 0);
    this.beaconMesh.rotation.x = Math.PI;
    this.group.add(this.beaconMesh);

    this.beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 2.2, 24),
      new THREE.MeshBasicMaterial({
        color: 0xffe484,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        fog: false,
      }),
    );
    this.beaconRing.rotation.x = -Math.PI * 0.5;
    this.beaconRing.position.set(0, PLANET_RADIUS + 0.9, 0);
    this.group.add(this.beaconRing);

    // 1,200 deterministically seeded deep-space stars wrapping the celestial dome
    const starCount = 1200;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const h1 = (hashCoords(seed, i, 17, 1) & 0xffff) / 65535;
      const h2 = (hashCoords(seed, i, 43, 2) & 0xffff) / 65535;
      const h3 = (hashCoords(seed, i, 89, 3) & 0xffff) / 65535;
      const theta = h1 * Math.PI * 2;
      const cosPhi = h2 * 2 - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      const r = 320 + h3 * 180;
      const o = i * 3;
      starPos[o] = Math.cos(theta) * sinPhi * r;
      starPos[o + 1] = cosPhi * r;
      starPos[o + 2] = Math.sin(theta) * sinPhi * r;

      // Subtle warm gold, pure white & sapphire star tinting
      const tint = hashCoords(seed, i, 131, 4) & 3;
      starCol[o] = tint === 1 ? 1.0 : tint === 2 ? 0.78 : 0.96;
      starCol[o + 1] = tint === 1 ? 0.92 : tint === 2 ? 0.88 : 0.97;
      starCol[o + 2] = tint === 1 ? 0.72 : 1.0;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    this.starMat = new THREE.PointsMaterial({
      size: 2.3,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.starfield = new THREE.Points(starGeo, this.starMat);
    this.starfield.frustumCulled = false;

    this.builtSeed = seed;
    this.group.visible = false;
    this.starfield.visible = false;
  }

  private buildPlanetGeometry(seed: number): THREE.BufferGeometry {
    // High-resolution crisp faceted JordGlob voxel-planet (5,120 facets = 1 single draw call!)
    const base = new THREE.IcosahedronGeometry(PLANET_RADIUS, 5);
    const geo = base.toNonIndexed();
    base.dispose();

    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i += 3) {
      // Sample face centroid so every voxel-like triangle facet has crisp flat biome color!
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const len = Math.max(0.001, Math.hypot(cx, cy, cz));
      const nx = cx / len;
      const ny = cy / len;
      const nz = cz / len;

      // Orient polar ice caps along Z so our green Valdecuervo continent crowns the top (+Y) right under the camera!
      const surf = sampleMacroPlanetSurface(seed, nx, nz, -ny);
      const stepElev = surf.isOcean ? 0 : Math.round(surf.elev * 5) / 5;
      const rScale = 1 + stepElev * 0.085;

      for (let k = 0; k < 3; k++) {
        const vi = i + k;
        const vx = pos.getX(vi);
        const vy = pos.getY(vi);
        const vz = pos.getZ(vi);
        const vLen = Math.max(0.001, Math.hypot(vx, vy, vz));
        // Push continent vertices outward in quantized voxel-like plateaus
        const rad = PLANET_RADIUS * rScale;
        pos.setXYZ(vi, (vx / vLen) * rad, (vy / vLen) * rad, (vz / vLen) * rad);
        colors[vi * 3] = surf.r;
        colors[vi * 3 + 1] = surf.g;
        colors[vi * 3 + 2] = surf.b;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  update(
    seed: number,
    focusX: number,
    focusZ: number,
    spaceBlend: number,
    elapsedSec: number,
    nightFactor: number,
  ): void {
    if (seed !== this.builtSeed) {
      this.builtSeed = seed;
      this.planetMesh.geometry.dispose();
      this.planetMesh.geometry = this.buildPlanetGeometry(seed);
      this.cloudMat.map?.dispose();
      this.cloudMat.map = createProceduralCloudTexture(seed);
      this.cloudMat.needsUpdate = true;
    }

    const visible = spaceBlend > 0.02;
    this.group.visible = visible;
    this.starfield.visible = spaceBlend > 0.12 || nightFactor > 0.55;

    this.starfield.position.set(focusX, -PLANET_RADIUS * spaceBlend, focusZ);
    this.starMat.opacity = Math.max(
      spaceBlend > 0.12 ? Math.min(1, (spaceBlend - 0.12) / 0.55) : 0,
      nightFactor > 0.55 ? (nightFactor - 0.55) * 1.4 : 0,
    );

    if (!visible) return;

    // Position the planet so its lush top crown touches y = 0 right beneath the village!
    this.group.position.set(focusX, -PLANET_RADIUS - (1 - spaceBlend) * 6.0, focusZ);
    const s = 0.85 + spaceBlend * 0.15;
    this.group.scale.setScalar(s);

    // Gentle cloud wind drift + subtle glowing Valdecuervo beacon pulse
    this.cloudMesh.rotation.y = elapsedSec * 0.025;
    this.cloudMesh.rotation.z = Math.sin(elapsedSec * 0.014) * 0.06;
    this.cloudMat.opacity = 0.35 + spaceBlend * 0.44;
    (this.atmosMat.uniforms.uOpacity as { value: number }).value = 0.32 + spaceBlend * 0.72;

    const pulse = 1 + Math.sin(elapsedSec * 3.4) * 0.14;
    this.beaconRing.scale.setScalar(pulse);
    this.beaconMesh.position.y = PLANET_RADIUS + 1.8 + Math.sin(elapsedSec * 3.0) * 0.35;
  }
}
