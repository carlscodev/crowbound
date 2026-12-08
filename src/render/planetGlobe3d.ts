import * as THREE from 'three';
import { hashCoords } from '../core/rng.ts';
import { fbm2D } from '../world/noise.ts';

export const PLANET_RADIUS = 36;

const SURFACE_W = 1024;
const SURFACE_H = 512;
const CLOUD_W = 1024;
const CLOUD_H = 512;

// Realistic subtle axial tilt: South Pole ice sits gracefully at the bottom (-Y), while the entire
// front hemisphere facing the orbital camera displays rich Earth-like oceans, coral reefs, green continents & golden deserts!
const POLE_X = 0.14;
const POLE_Y = 0.96;
const POLE_Z = -0.24;

function mixScalar(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function srgbToLinear(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.04045 ? clamped / 12.92 : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface PlanetSurfaceMaps {
  albedo: THREE.DataTexture;
  data: THREE.DataTexture;
}

/**
 * Multi-scale tectonic continent & alpine mountain field evaluated directly on the 3D unit sphere
 * (zero pole pinching, zero longitude seams). +Y crown stays a fertile temperate continent for Valdecuervo!
 */
function samplePlanetField(
  seed: number,
  nx: number,
  ny: number,
  nz: number,
): { land: boolean; elev: number; depth: number; relief: number; volcano: number } {
  // Domain-warped tectonic plates for authentic Earth-like peninsulas, bays, inland seas & island chains
  const warpX = fbm2D(seed ^ 0x19a3d1, nx * 1.4 + nz * 0.9 + 2.7, ny * 1.4 - nx * 0.5 - 1.3, 3) * 0.58;
  const warpY = fbm2D(seed ^ 0x71c42b, ny * 1.4 - nz * 0.8 - 3.1, nz * 1.4 + nx * 0.6 + 4.2, 3) * 0.58;

  const u = nx * 1.55 + nz * 0.88 + warpX;
  const v = ny * 1.55 - nz * 0.62 + nx * 0.32 + warpY;
  let c = fbm2D(seed ^ 0x3b71a9, u, v, 5);
  // Keep Valdecuervo's +Y landing crown as a lush green landmass with surrounding seas nearby
  c += Math.max(0, ny - 0.74) * 1.25;

  // Sharp ridged alpine mountain ranges (1 - |noise|) for crisp sunlit cordilleras from orbit!
  const ridgeRaw = fbm2D(seed ^ 0x9e3779b9, nx * 3.6 + nz * 1.2 + warpX * 0.6, ny * 3.6 - nz * 0.9 + warpY * 0.6, 4);
  const ridged = Math.pow(Math.max(0, 1.0 - Math.abs(ridgeRaw * 1.85)), 2.2);
  const macroHills = fbm2D(seed ^ 0x5f3759df, nx * 2.4 - nz * 1.3, ny * 2.4 + nx * 1.1, 3) * 0.5 + 0.5;
  const relief = Math.max(0, Math.min(1, ridged * 0.74 + macroHills * 0.34));

  const volcNoise = fbm2D(seed ^ 0xd1b54a32, nx * 5.8 + 11.4, nz * 5.8 - ny * 4.2, 2);

  if (c > 0.025) {
    const baseElev = Math.min(1, (c - 0.025) * 1.85);
    const elev = Math.min(1, baseElev * 0.55 + relief * Math.min(1, baseElev * 2.4) * 0.55);
    const volcano = elev > 0.62 && volcNoise > 0.46 ? Math.min(1, (volcNoise - 0.46) * 4.2) : 0;
    return { land: true, elev, depth: 0, relief, volcano };
  }
  return {
    land: false,
    elev: 0,
    depth: Math.min(1, (0.025 - c) * 2.35),
    relief: 0,
    volcano: 0,
  };
}

/**
 * Bakes high-res 1024x512 equirectangular Earth-from-orbit surface maps with EXACT 1:1 UV alignment
 * to `sphereUv(N)` (lon = (x / W - 0.5) * 2pi -> u = atan(z, x) / 2pi + 0.5).
 * Data map packs: R = signed elevation (bump & bathymetry), G = ocean mask, B = ice/snow mask, A = volcanic glow.
 */
function createPlanetSurfaceMaps(seed: number): PlanetSurfaceMaps {
  const albedo = new Uint8Array(SURFACE_W * SURFACE_H * 4);
  const data = new Uint8Array(SURFACE_W * SURFACE_H * 4);

  for (let y = 0; y < SURFACE_H; y++) {
    const lat = (y / (SURFACE_H - 1) - 0.5) * Math.PI;
    const ny = Math.sin(lat);
    const cr = Math.cos(lat);
    for (let x = 0; x < SURFACE_W; x++) {
      // EXACT match to GLSL atan(n.z, n.x) / (2*pi) + 0.5!
      const lon = (x / SURFACE_W - 0.5) * Math.PI * 2;
      const nx = Math.cos(lon) * cr;
      const nz = Math.sin(lon) * cr;

      const surf = samplePlanetField(seed, nx, ny, nz);
      const poleDot = nx * POLE_X + ny * POLE_Y + nz * POLE_Z;
      const poleLat = Math.abs(poleDot);
      const iceEdgeNoise = fbm2D(seed ^ 0x4a7f21, nx * 5.2, nz * 5.2 + ny * 3.1, 3) * 0.065;
      // Authentic Antarctic ice cap on the South Pole (-Y) so the front & Valdecuervo crown stay lush & alive!
      const southPolarIce = smoothstep01(-0.80, -0.92, poleDot + iceEdgeNoise);
      const signedElev = surf.land ? surf.elev : -Math.max(0.015, surf.depth);

      let r: number;
      let g: number;
      let b: number;
      let snowMask = 0;

      if (!surf.land) {
        const d = surf.depth;
        const reef = Math.pow(1 - d, 4.2);
        const shelf = Math.pow(1 - d, 1.85);
        // Deep abyssal navy -> sapphire ocean -> luminous turquoise coral reef shelves!
        r = 0.010 + 0.040 * shelf + 0.145 * reef;
        g = 0.048 + 0.175 * shelf + 0.355 * reef;
        b = 0.155 + 0.275 * shelf + 0.250 * reef;

        // Subtle southern polar sea-ice floes
        const seaIce = smoothstep01(-0.86, -0.95, poleDot + iceEdgeNoise);
        if (seaIce > 0.01) {
          r = mixScalar(r, 0.86, seaIce);
          g = mixScalar(g, 0.91, seaIce);
          b = mixScalar(b, 0.97, seaIce);
          snowMask = seaIce;
        }
      } else {
        // 100% SMOOTH continuous biome blending (ZERO hard zebra/stair-step color jumps!)
        const mWarp = fbm2D(seed ^ 0x319a7d, nx * 1.9 - nz * 1.1, ny * 1.9 + nx * 0.8, 2) * 0.55;
        const moisture = fbm2D(
          seed ^ 0x51ed270b,
          nx * 2.1 + nz * 0.8 + mWarp + 5.3,
          ny * 2.1 - nx * 0.7 - mWarp - 2.1,
          4,
        );
        const grain = fbm2D(seed ^ 0x2545f491, nx * 12.5 - nz * 4.7, ny * 12.5 + nx * 4.3, 4);
        const fineDetail = fbm2D(seed ^ 0x88b31f, nx * 24.0 + ny * 9.0, nz * 24.0 - nx * 7.0, 2);

        const aridBelt = Math.exp(-Math.pow((poleLat - 0.32) / 0.24, 2));
        const dryness = smoothstep01(0.24, -0.22, moisture - aridBelt * 0.18 + grain * 0.12);
        const lushness = smoothstep01(-0.04, 0.38, moisture + grain * 0.10);
        const redEarth = smoothstep01(-0.15, 0.42, grain + fineDetail * 0.35);

        // Start in rich temperate valley green -> smoothly blend deep rainforest -> olive savanna -> Sahara sand!
        r = mixScalar(0.155, 0.072, lushness);
        g = mixScalar(0.325, 0.215, lushness);
        b = mixScalar(0.125, 0.090, lushness);

        // Smooth savanna transition
        const savanna = smoothstep01(0.15, 0.65, dryness) * (1 - smoothstep01(0.55, 0.95, dryness));
        r = mixScalar(r, 0.345, savanna * 0.72);
        g = mixScalar(g, 0.405, savanna * 0.72);
        b = mixScalar(b, 0.185, savanna * 0.72);

        // Smooth Saharan golden-ochre & terracotta desert transition
        const desert = smoothstep01(0.45, 0.92, dryness);
        const desR = mixScalar(0.67, 0.55, redEarth);
        const desG = mixScalar(0.56, 0.41, redEarth);
        const desB = mixScalar(0.36, 0.26, redEarth);
        r = mixScalar(r, desR, desert);
        g = mixScalar(g, desG, desert);
        b = mixScalar(b, desB, desert);

        // Warm golden sand beaches hugging low coastlines
        const beach = smoothstep01(0.085, 0.0, surf.elev);
        if (beach > 0.01) {
          r = mixScalar(r, 0.73, beach * 0.52);
          g = mixScalar(g, 0.65, beach * 0.52);
          b = mixScalar(b, 0.47, beach * 0.52);
        }

        // Sculpted alpine granite mountain spines & snow summits
        const rock = smoothstep01(0.48, 0.76, surf.elev + fineDetail * 0.06);
        if (rock > 0.01) {
          const stoneShade = 0.34 + fineDetail * 0.08;
          r = mixScalar(r, stoneShade * 1.04, rock);
          g = mixScalar(g, stoneShade * 1.01, rock);
          b = mixScalar(b, stoneShade * 0.98, rock);
        }

        // Organic land micro-variation
        const tint = 1.0 + grain * 0.16 + fineDetail * 0.08;
        r *= tint;
        g *= tint;
        b *= tint * 0.98;

        const alpineSnow = smoothstep01(0.72, 0.88, surf.elev + grain * 0.07);
        snowMask = Math.max(southPolarIce, alpineSnow);
        if (snowMask > 0.01) {
          r = mixScalar(r, 0.92, snowMask);
          g = mixScalar(g, 0.95, snowMask);
          b = mixScalar(b, 0.99, snowMask);
        }

        // Dark basalt volcanic caldera rims
        if (surf.volcano > 0.1) {
          r = mixScalar(r, 0.17, surf.volcano * 0.6);
          g = mixScalar(g, 0.14, surf.volcano * 0.6);
          b = mixScalar(b, 0.14, surf.volcano * 0.6);
        }
      }

      const i = (y * SURFACE_W + x) * 4;
      albedo[i] = Math.round(srgbToLinear(r) * 255);
      albedo[i + 1] = Math.round(srgbToLinear(g) * 255);
      albedo[i + 2] = Math.round(srgbToLinear(b) * 255);
      albedo[i + 3] = 255;

      const isLiquidOcean = !surf.land && snowMask < 0.5;
      data[i] = Math.round((signedElev + 1) * 0.5 * 255);
      data[i + 1] = isLiquidOcean ? 255 : 0;
      data[i + 2] = Math.round(snowMask * 255);
      data[i + 3] = Math.round(surf.volcano * 255);
    }
  }

  const makeTex = (bytes: Uint8Array): THREE.DataTexture => {
    const tex = new THREE.DataTexture(bytes, SURFACE_W, SURFACE_H, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.flipY = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return { albedo: makeTex(albedo), data: makeTex(data) };
}

/**
 * High-res 1024x512 seamless spherical cumulus & trade-wind cyclone cloud sheet
 * using the EXACT same equirectangular lon/lat projection as `sphereUv(N)` so clouds
 * and their projected shadows on oceans & continents lock together seamlessly!
 */
function createProceduralCloudTexture(seed: number): THREE.DataTexture {
  const bytes = new Uint8Array(CLOUD_W * CLOUD_H * 4);

  for (let y = 0; y < CLOUD_H; y++) {
    const lat = (y / (CLOUD_H - 1) - 0.5) * Math.PI;
    const ny = Math.sin(lat);
    const cr = Math.cos(lat);
    for (let x = 0; x < CLOUD_W; x++) {
      const lon = (x / CLOUD_W - 0.5) * Math.PI * 2;
      const sx = Math.cos(lon) * cr;
      const sz = Math.sin(lon) * cr;

      // Swirling cyclone curl-like domain warp + wispy trade-wind bands
      const warpA = fbm2D(seed ^ 0x1f3d5b, sx * 2.1 + 3.1, sz * 2.1 + ny * 1.9 + 7.7, 3);
      const warpB = fbm2D(seed ^ 0x62c1a7, ny * 2.3 - sx * 1.5, sz * 2.3 + warpA * 1.4, 3);
      const puffs = fbm2D(
        seed ^ 0x77b123,
        sx * 3.1 + warpA * 1.85,
        ny * 3.3 + warpB * 1.35 - sz * 0.9 + 4.2,
        5,
      );
      const wisps = fbm2D(seed ^ 0x91e10da5, sx * 7.2 + warpB * 2.2, sz * 7.2 - ny * 4.5, 3);

      const poleLat = Math.abs(sx * POLE_X + ny * POLE_Y + sz * POLE_Z);
      const stormBelts = 0.88 + 0.22 * Math.cos(poleLat * Math.PI * 2.5) - poleLat * 0.10;
      const raw = (puffs * 0.5 + 0.5) * stormBelts + wisps * 0.14 + warpA * 0.09;
      // Swirling wispy trade-wind cyclones & cumulus streets with clear windows onto oceans & continents!
      let density = Math.max(0, Math.min(1, (raw - 0.38) * 3.1));
      density = Math.pow(density, 1.18);

      const i = (y * CLOUD_W + x) * 4;
      bytes[i] = 255;
      bytes[i + 1] = 255;
      bytes[i + 2] = 255;
      bytes[i + 3] = Math.round(density * 255);
    }
  }

  const tex = new THREE.DataTexture(bytes, CLOUD_W, CLOUD_H, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const PLANET_VERT = /* glsl */ `
  attribute float aElev;
  attribute float aOcean;
  varying vec3 vNormalW;
  varying vec3 vUnitN;
  varying vec3 vPosW;
  void main() {
    vec3 n = normalize(normal);
    // Crisp subtle planetary relief: smooth spherical ocean, sculpted continents & alpine peaks!
    float lift = aOcean > 0.5 ? 0.0 : 0.14 + aElev * 1.18;
    vec3 p = position + n * lift;
    vec4 worldPos = modelMatrix * vec4(p, 1.0);
    vPosW = worldPos.xyz;
    vUnitN = n;
    vNormalW = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PLANET_FRAG = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform sampler2D uData;
  uniform sampler2D uCloud;
  uniform float uCloudDrift;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbient;
  uniform float uNight;
  uniform float uTime;
  uniform float uExposure;

  varying vec3 vNormalW;
  varying vec3 vUnitN;
  varying vec3 vPosW;

  float hash13(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float vnoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash13(i);
    float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }
  vec2 sphereUv(vec3 n) {
    return vec2(atan(n.z, n.x) * 0.15915494 + 0.5, asin(clamp(n.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  }

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 U = normalize(vUnitN);
    vec3 V = normalize(cameraPosition - vPosW);
    vec3 L = normalize(uSunDir);

    vec2 uv = sphereUv(U);
    vec3 albedo = texture2D(uAlbedo, uv).rgb;
    vec4 data = texture2D(uData, uv);
    float signedElev = data.r * 2.0 - 1.0;
    float isOcean = data.g;
    float iceMask = data.b;
    float volcGlow = data.a;

    // Analytical per-pixel mountain & shoreline normal bump-mapping from height map!
    vec3 shadeN = N;
    if (isOcean < 0.5) {
      vec2 texel = vec2(1.0 / 1024.0, 1.0 / 512.0);
      float hL = texture2D(uData, uv - vec2(texel.x, 0.0)).r;
      float hR = texture2D(uData, uv + vec2(texel.x, 0.0)).r;
      float hD = texture2D(uData, uv - vec2(0.0, texel.y)).r;
      float hU = texture2D(uData, uv + vec2(0.0, texel.y)).r;
      vec3 T = normalize(vec3(-N.z, 0.0, N.x) + vec3(0.0001, 0.0, 0.0));
      vec3 B = normalize(cross(T, N));
      float bumpStrength = 7.2 * (1.0 - iceMask * 0.45);
      shadeN = normalize(N + T * (hL - hR) * bumpStrength + B * (hD - hU) * bumpStrength);
    }

    float macroNdl = dot(N, L);
    float ndl = dot(shadeN, L);
    float day = smoothstep(-0.16, 0.24, macroNdl);
    float diff = clamp(ndl, 0.0, 1.0);
    float wrap = clamp((ndl + 0.18) / 1.18, 0.0, 1.0);

    // Subtle multi-scale surface micro-grain so continents never look flat or plastic
    float microA = vnoise(vPosW * 0.28);
    float microB = vnoise(vPosW * 1.15);
    albedo *= 0.91 + microA * 0.14 + microB * 0.05;

    vec3 sun = uSunColor;
    vec3 amb = uAmbient;
    vec3 lit;

    if (isOcean > 0.5) {
      float depth = clamp(-signedElev, 0.0, 1.0);
      vec3 deepSea = vec3(0.004, 0.022, 0.082);
      vec3 midSea = vec3(0.014, 0.095, 0.215);
      vec3 reefSea = vec3(0.055, 0.340, 0.385);
      vec3 water = mix(deepSea, midSea, pow(1.0 - depth, 1.35));
      water = mix(water, reefSea, pow(1.0 - depth, 4.2));

      // Grazing Fresnel sky reflection gives the liquid sphere real photographic depth
      float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.6);
      water = mix(water, vec3(0.20, 0.44, 0.72) * (0.24 + 0.76 * day), fres * 0.52);

      // Sharp ocean-only sparkling solar specular reflection!
      vec3 H = normalize(L + V);
      float waveRough = vnoise(vPosW * 4.2) * 0.55 + vnoise(vPosW * 11.5) * 0.45;
      float spec = pow(max(dot(N, H), 0.0), 360.0 + waveRough * 180.0) * (0.34 + waveRough * 0.28);
      float broadGlint = pow(max(dot(N, H), 0.0), 32.0) * 0.045;
      lit = water * (amb * 0.82 + sun * clamp(macroNdl, 0.0, 1.0) * 0.94) +
            sun * (spec + broadGlint) * smoothstep(0.15, 0.58, day);
    } else {
      lit = albedo * (amb * 0.54 + sun * wrap * 1.08);
      if (iceMask > 0.2) {
        float sparkle = vnoise(vPosW * 8.0);
        lit += vec3(0.05, 0.07, 0.11) * iceMask * day * (0.45 + sparkle * 0.55);
      }

      // Warm twilight bounce right across the sunset terminator
      float sunsetBand = exp(-pow(macroNdl * 3.4, 2.0));
      lit += albedo * vec3(1.0, 0.48, 0.22) * sunsetBand * 0.24;

      // Night hemisphere: twinkling golden coastal city-light constellations + glowing volcanoes!
      float night = 1.0 - day;
      float coast = 1.0 - smoothstep(0.0, 0.34, max(0.0, signedElev));
      if (night > 0.02 && coast > 0.02) {
        float cluster = vnoise(vPosW * 1.85);
        float spark = vnoise(vPosW * 5.2);
        float lights = smoothstep(0.62, 0.85, cluster) + smoothstep(0.80, 0.96, spark) * 0.85;
        float twinkle = 0.84 + 0.16 * sin(uTime * 2.4 + vPosW.x * 11.0 + vPosW.z * 9.0);
        lit += vec3(1.0, 0.72, 0.32) * lights * night * coast * (1.0 - iceMask) * twinkle * 1.25;
      }
      if (volcGlow > 0.05) {
        float pulse = 0.78 + 0.22 * sin(uTime * 3.1 + vPosW.x * 5.0);
        lit += vec3(1.0, 0.34, 0.06) * volcGlow * (0.35 + 1.35 * night) * pulse;
      }
    }

    // Real projected cloud shadows offset subtly away from the Sun onto continents & oceans below!
    vec2 shadowOffset = vec2(-L.x * 0.0085, -L.y * 0.0055);
    vec2 cUv = vec2(uv.x + uCloudDrift, uv.y) + shadowOffset;
    float cShadow = texture2D(uCloud, cUv).a;
    lit *= 1.0 - smoothstep(0.18, 0.82, cShadow) * 0.28 * smoothstep(0.0, 0.35, day);

    // Inner Rayleigh aerial perspective: luminous azure limb on day side, warm amber scatter on terminator!
    float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.85);
    float term = exp(-pow(macroNdl * 3.0, 2.0));
    vec3 rimCol = vec3(0.20, 0.52, 0.96) * (0.10 + 0.90 * day) + vec3(1.0, 0.52, 0.24) * term * 0.46;
    lit += rimCol * rim * (0.78 - uNight * 0.24);

    gl_FragColor = vec4(max(lit, vec3(0.0)) * uExposure, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CLOUD_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vUnitN;
  varying vec3 vPosW;
  void main() {
    vUnitN = normalize(normal);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vPosW = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const CLOUD_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uOpacity;
  uniform float uDrift;

  varying vec3 vNormalW;
  varying vec3 vUnitN;
  varying vec3 vPosW;

  vec2 sphereUv(vec3 n) {
    return vec2(atan(n.z, n.x) * 0.15915494 + 0.5, asin(clamp(n.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  }

  void main() {
    vec3 U = normalize(vUnitN);
    vec2 uv = sphereUv(U);
    vec2 uvA = vec2(uv.x + uDrift, uv.y);
    float a = texture2D(uMap, uvA).a;
    float b = texture2D(uMap, vec2(uv.x * 1.6 + uDrift * 1.45 + 0.37, uv.y)).a;
    float alpha = max(a, b * 0.48);
    alpha = smoothstep(0.18, 0.78, alpha) * uOpacity;
    if (alpha < 0.01) discard;

    // Directional cumulus self-shading (lit bright sunward cloud tops + soft shadowed edges)
    vec3 N = normalize(vNormalW);
    vec3 L = normalize(uSunDir);
    vec2 lightShift = vec2(L.x * 0.009, L.y * 0.006);
    float litSample = texture2D(uMap, uvA + lightShift).a;
    float puff = clamp(0.72 + (a - litSample) * 2.8, 0.36, 1.24);

    float ndl = dot(N, L);
    float light = clamp(ndl * 0.92 + 0.18, 0.0, 1.0);
    vec3 col = vec3(0.95, 0.97, 1.0) * (0.06 + 0.98 * light) * puff * uSunColor;

    // Warm rose-amber sunset clouds right across the day/night terminator!
    float term = exp(-pow(ndl * 3.5, 2.0));
    col += vec3(1.0, 0.52, 0.26) * term * 0.32;

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const ATMO_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDirW = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const ATMO_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uSunDir;
  uniform float uSunPower;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  void main() {
    // BackSide outer atmosphere shell (R=40.1 around R=36.0 planet):
    // Z-buffer occludes viewDot > 0.44 behind the solid planet; visible optical thickness rises smoothly from 0 at outer space to 1.0 at the horizon!
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDirW);
    vec3 L = normalize(uSunDir);
    float viewDot = clamp(dot(-N, V), 0.0, 1.0);
    float rim = pow(clamp(viewDot / 0.46, 0.0, 1.0), 2.8);
    float sunSide = clamp(dot(N, L) * 0.72 + 0.28, 0.0, 1.0);
    vec3 azure = vec3(0.24, 0.60, 1.0);
    vec3 col = azure * (0.18 + 0.96 * sunSide);
    float term = exp(-pow(dot(N, L) * 3.8, 2.0));
    col += vec3(1.0, 0.56, 0.28) * term * 0.28 * uSunPower;
    gl_FragColor = vec4(col, rim * uOpacity);
  }
`;

const STAR_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aTint;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uPixelRatio;
  varying vec3 vTint;
  varying float vTwinkle;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float twinkle = 0.72 + 0.28 * sin(uTime * (0.45 + aPhase) + aPhase * 6.2831);
    gl_PointSize = max(1.0, aSize * (1180.0 / max(1.0, -mv.z)) * uPixelRatio * twinkle);
    vTint = aTint;
    vTwinkle = twinkle * uOpacity;
  }
`;

const STAR_FRAG = /* glsl */ `
  varying vec3 vTint;
  varying float vTwinkle;
  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    if (d > 0.5) discard;
    float core = smoothstep(0.45, 0.06, d);
    float halo = smoothstep(0.5, 0.0, d) * 0.34;
    vec3 col = vTint * (core + halo);
    gl_FragColor = vec4(col, (core + halo * 0.55) * vTwinkle);
    #include <colorspace_fragment>
  }
`;

/**
 * Studio AAA JordGlob Orbital Planet Renderer:
 * - High-res 1024x512 exact-aligned equirectangular Earth maps (abyssal oceans, turquoise coral reefs,
 *   golden beaches, lush emerald valleys, Sahara desert bands, granite alpine peaks & tilted polar ice)
 * - Analytical per-pixel fragment normal bump-mapping for razor-sharp 3D mountain ridges from orbit
 * - Sparkling ocean-only solar specular glint, sunset terminator glow, night city-light constellations & volcanoes
 * - Realistic low-orbit 1024x512 swirling cumulus cloud deck casting aligned shadows on the surface below
 * - Velvety Rayleigh outer atmospheric limb halo + 3,200 deep-space stars with a Milky Way galactic band
 * Total cost in orbit: ~6 draw calls = 60 FPS!
 */
export class PlanetGlobe3D {
  readonly group = new THREE.Group();
  readonly starfield: THREE.Points;

  private planetMesh: THREE.Mesh;
  private cloudMesh: THREE.Mesh;
  private atmosphereMesh: THREE.Mesh;
  private beaconMesh: THREE.Mesh;
  private beaconRing: THREE.Mesh;
  private beaconHalo: THREE.Mesh;
  private readonly beaconRingMat: THREE.MeshBasicMaterial;

  private readonly planetMat: THREE.ShaderMaterial;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly atmosMat: THREE.ShaderMaterial;
  private readonly starMat: THREE.ShaderMaterial;

  private builtSeed = -1;

  constructor(seed: number) {
    const surface = createPlanetSurfaceMaps(seed);
    const cloudTexture = createProceduralCloudTexture(seed);

    this.planetMat = new THREE.ShaderMaterial({
      vertexShader: PLANET_VERT,
      fragmentShader: PLANET_FRAG,
      uniforms: {
        uAlbedo: { value: surface.albedo },
        uData: { value: surface.data },
        uCloud: { value: cloudTexture },
        uCloudDrift: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.35).normalize() },
        uSunColor: { value: new THREE.Color(1.0, 0.96, 0.90).multiplyScalar(1.65) },
        uAmbient: { value: new THREE.Color(0.20, 0.26, 0.36) },
        uNight: { value: 0 },
        uTime: { value: 0 },
        uExposure: { value: 1.06 },
      },
    });

    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMap: { value: cloudTexture },
        uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.35).normalize() },
        uSunColor: { value: new THREE.Color(1.0, 0.97, 0.92).multiplyScalar(1.38) },
        uOpacity: { value: 0.82 },
        uDrift: { value: 0 },
      },
    });

    this.atmosMat = new THREE.ShaderMaterial({
      vertexShader: ATMO_VERT,
      fragmentShader: ATMO_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      toneMapped: false,
      uniforms: {
        uOpacity: { value: 0.86 },
        uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.35).normalize() },
        uSunPower: { value: 1 },
      },
    });

    this.planetMesh = new THREE.Mesh(this.buildPlanetGeometry(seed), this.planetMat);
    this.planetMesh.frustumCulled = false;
    this.group.add(this.planetMesh);

    // Authentic low-altitude troposphere cloud deck hugging continents closely!
    this.cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(PLANET_RADIUS + 1.55, 112, 72), this.cloudMat);
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.renderOrder = 1;
    this.group.add(this.cloudMesh);

    // Silky outer Rayleigh atmospheric scattering halo
    this.atmosphereMesh = new THREE.Mesh(new THREE.SphereGeometry(PLANET_RADIUS + 4.1, 72, 48), this.atmosMat);
    this.atmosphereMesh.frustumCulled = false;
    this.atmosphereMesh.renderOrder = 2;
    this.group.add(this.atmosphereMesh);

    // Golden Valdecuervo Kingdom orbital marker right above the landing crown
    this.beaconMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.85, 2.4, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd662, fog: false, toneMapped: false }),
    );
    this.beaconMesh.position.set(0, PLANET_RADIUS + 2.4, 0);
    this.beaconMesh.rotation.x = Math.PI;
    this.group.add(this.beaconMesh);

    this.beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 2.1, 40),
      new THREE.MeshBasicMaterial({
        color: 0xffe68c,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    this.beaconRingMat = this.beaconRing.material as THREE.MeshBasicMaterial;
    this.beaconRing.rotation.x = -Math.PI * 0.5;
    this.beaconRing.position.set(0, PLANET_RADIUS + 1.25, 0);
    this.beaconRing.renderOrder = 3;
    this.group.add(this.beaconRing);

    this.beaconHalo = new THREE.Mesh(
      new THREE.SphereGeometry(1.25, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffc64d,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    this.beaconHalo.position.set(0, PLANET_RADIUS + 1.35, 0);
    this.beaconHalo.renderOrder = 3;
    this.group.add(this.beaconHalo);

    // Deterministically seeded deep-space stars (3,200 stars: isotropic field + subtle Milky Way galactic band!)
    const starCount = 3200;
    const starPos = new Float32Array(starCount * 3);
    const starSize = new Float32Array(starCount);
    const starPhase = new Float32Array(starCount);
    const starTint = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const h1 = (hashCoords(seed, i, 17, 1) & 0xffff) / 65535;
      const h2 = (hashCoords(seed, i, 43, 2) & 0xffff) / 65535;
      const h3 = (hashCoords(seed, i, 89, 3) & 0xffff) / 65535;
      const h4 = (hashCoords(seed, i, 131, 4) & 0xffff) / 65535;
      const theta = h1 * Math.PI * 2;
      const inMilkyWay = i >= 2250;
      const cosPhi = inMilkyWay ? (h2 + h3 - 1.0) * 0.24 : h2 * 2 - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      const r = 340 + h3 * 220;
      let sx = Math.cos(theta) * sinPhi * r;
      let sy = cosPhi * r;
      let sz = Math.sin(theta) * sinPhi * r;

      if (inMilkyWay) {
        // Tilt Milky Way galactic plane diagonally across the orbital sky
        const tilt = 0.62;
        const nyRot = sy * Math.cos(tilt) - sz * Math.sin(tilt);
        const nzRot = sy * Math.sin(tilt) + sz * Math.cos(tilt);
        sy = nyRot;
        sz = nzRot;
      }

      const o = i * 3;
      starPos[o] = sx;
      starPos[o + 1] = sy;
      starPos[o + 2] = sz;

      const bright = Math.pow(h4, inMilkyWay ? 4.2 : 3.1);
      starSize[i] = (inMilkyWay ? 0.45 : 0.55) + bright * (inMilkyWay ? 1.85 : 2.7);
      starPhase[i] = h3;

      const tint = hashCoords(seed, i, 211, 5) & 3;
      if (tint === 1) {
        starTint[o] = 1.0;
        starTint[o + 1] = 0.86;
        starTint[o + 2] = 0.64;
      } else if (tint === 2) {
        starTint[o] = 0.66;
        starTint[o + 1] = 0.82;
        starTint[o + 2] = 1.0;
      } else {
        starTint[o] = 0.96;
        starTint[o + 1] = 0.97;
        starTint[o + 2] = 1.0;
      }
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
    starGeo.setAttribute('aTint', new THREE.BufferAttribute(starTint, 3));

    const pixelRatio =
      typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.25) : 1;
    this.starMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uPixelRatio: { value: pixelRatio },
      },
    });
    this.starfield = new THREE.Points(starGeo, this.starMat);
    this.starfield.frustumCulled = false;

    this.builtSeed = seed;
    this.group.visible = false;
    this.starfield.visible = false;
  }

  private buildPlanetGeometry(seed: number): THREE.BufferGeometry {
    const geo = new THREE.SphereGeometry(PLANET_RADIUS, 160, 96);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const count = pos.count;
    const elevs = new Float32Array(count);
    const oceans = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const len = Math.max(0.001, Math.hypot(vx, vy, vz));
      const nx = vx / len;
      const ny = vy / len;
      const nz = vz / len;

      const surf = samplePlanetField(seed, nx, ny, nz);
      elevs[i] = surf.land ? Math.max(0.02, surf.elev) : Math.max(0.02, surf.depth);
      oceans[i] = surf.land ? 0 : 1;
    }

    geo.setAttribute('aElev', new THREE.BufferAttribute(elevs, 1));
    geo.setAttribute('aOcean', new THREE.BufferAttribute(oceans, 1));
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
    sunDir?: THREE.Vector3,
  ): void {
    if (seed !== this.builtSeed) {
      this.builtSeed = seed;
      this.planetMesh.geometry.dispose();
      this.planetMesh.geometry = this.buildPlanetGeometry(seed);
      const surface = createPlanetSurfaceMaps(seed);
      (this.planetMat.uniforms.uAlbedo!.value as THREE.Texture).dispose();
      (this.planetMat.uniforms.uData!.value as THREE.Texture).dispose();
      this.planetMat.uniforms.uAlbedo!.value = surface.albedo;
      this.planetMat.uniforms.uData!.value = surface.data;
      const oldCloud = this.cloudMat.uniforms.uMap!.value as THREE.Texture | null;
      oldCloud?.dispose();
      const cloudTexture = createProceduralCloudTexture(seed);
      this.cloudMat.uniforms.uMap!.value = cloudTexture;
      this.planetMat.uniforms.uCloud!.value = cloudTexture;
    }

    const visible = spaceBlend > 0.02;
    this.group.visible = visible;
    this.starfield.visible = spaceBlend > 0.12 || nightFactor > 0.55;

    this.starMat.uniforms.uOpacity!.value = Math.max(
      spaceBlend > 0.12 ? Math.min(1, (spaceBlend - 0.12) / 0.55) : 0,
      nightFactor > 0.55 ? Math.min(1, (nightFactor - 0.55) * 1.4) : 0,
    );
    this.starMat.uniforms.uTime!.value = elapsedSec;
    this.starfield.position.set(focusX, -PLANET_RADIUS * spaceBlend, focusZ);

    if (!visible) return;

    // Cinematic orbital lighting angle: blend world sun with a crisp 3/4 orbital rim so day/night terminator always gleams!
    const rawSun = sunDir ?? new THREE.Vector3(0.45, 0.78, 0.35);
    const sunX = rawSun.x * 0.85 + 0.35;
    const sunY = rawSun.y * 0.75 + 0.25;
    const sunZ = rawSun.z * 0.85 + 0.25;
    const sunLen = Math.max(0.001, Math.hypot(sunX, sunY, sunZ));
    const nxSun = sunX / sunLen;
    const nySun = sunY / sunLen;
    const nzSun = sunZ / sunLen;

    const night = Math.min(1, Math.max(0, nightFactor));
    const daylight = 1 - night;
    (this.planetMat.uniforms.uSunDir!.value as THREE.Vector3).set(nxSun, nySun, nzSun);
    (this.cloudMat.uniforms.uSunDir!.value as THREE.Vector3).set(nxSun, nySun, nzSun);
    (this.atmosMat.uniforms.uSunDir!.value as THREE.Vector3).set(nxSun, nySun, nzSun);

    this.planetMat.uniforms.uNight!.value = night;
    this.planetMat.uniforms.uTime!.value = elapsedSec;
    this.planetMat.uniforms.uExposure!.value = 1.08;
    (this.planetMat.uniforms.uAmbient!.value as THREE.Color).setRGB(
      0.045 + daylight * 0.15,
      0.065 + daylight * 0.19,
      0.115 + daylight * 0.25,
    );
    (this.planetMat.uniforms.uSunColor!.value as THREE.Color)
      .setRGB(1.0, 0.96, 0.89)
      .multiplyScalar(0.45 + daylight * 1.65);
    (this.cloudMat.uniforms.uSunColor!.value as THREE.Color)
      .setRGB(1.0, 0.97, 0.92)
      .multiplyScalar(0.32 + daylight * 1.18);
    this.atmosMat.uniforms.uSunPower!.value = 0.30 + daylight * 0.70;

    // Position the planet so its lush top crown touches y = 0 right beneath the village!
    this.group.position.set(focusX, -PLANET_RADIUS - (1 - spaceBlend) * 6.0, focusZ);
    const s = 0.85 + spaceBlend * 0.15;
    this.group.scale.setScalar(s);

    // Lock cloud drift between cloud shell and surface shadows so they move in perfect tandem!
    const drift = elapsedSec * 0.0042;
    this.cloudMat.uniforms.uDrift!.value = drift;
    this.planetMat.uniforms.uCloudDrift!.value = drift;
    this.cloudMat.uniforms.uOpacity!.value = 0.72 + spaceBlend * 0.18;

    this.atmosMat.uniforms.uOpacity!.value = (0.36 + spaceBlend * 0.56) * (0.6 + daylight * 0.4);

    const pulse = 1 + Math.sin(elapsedSec * 3.4) * 0.14;
    this.beaconRing.scale.setScalar(pulse);
    this.beaconRingMat.opacity = (0.55 + spaceBlend * 0.4) * (0.7 + Math.sin(elapsedSec * 3.4) * 0.3);
    this.bobBeacon(elapsedSec);
  }

  private bobBeacon(elapsedSec: number): void {
    this.beaconMesh.position.y = PLANET_RADIUS + 2.4 + Math.sin(elapsedSec * 3.0) * 0.35;
    this.beaconHalo.position.y = this.beaconMesh.position.y - 1.05;
  }
}
