import * as THREE from 'three';
import { MAX_WATER_RIPPLES } from '../core/constants.ts';

const WATER_VERTEX_3D = /* glsl */ `
attribute vec4 aWaterMeta; // x = shoreDist (0..1), yz = smooth flowDir, w = bedDepth

uniform float uTime;
uniform float uRippleCount;
uniform vec4 uRipples[${MAX_WATER_RIPPLES}]; // xy = worldXZ, z = ageSec, w = strength

varying vec3 vWorldPos;
varying vec4 vWaterMeta;
varying float vRippleCrest;
varying vec2 vRippleGrad;

void main() {
  vec3 pos = position;
  vec2 wp = pos.xz;
  float shore = clamp(aWaterMeta.x, 0.0, 1.0);

  // Subtle organic flowing surface wave
  float baseWave =
    sin(wp.x * 1.35 + uTime * 1.85 + cos(wp.y * 0.95 - uTime * 1.1)) * 0.022 +
    cos(wp.y * 1.75 - uTime * 1.45 + sin(wp.x * 1.1)) * 0.016;

  float rippleY = 0.0;
  float crest = 0.0;
  vec2 grad = vec2(0.0);

  int count = int(uRippleCount);
  if (count > 0) {
    for (int i = 0; i < ${MAX_WATER_RIPPLES}; i++) {
      if (i >= count) break;
      vec4 rp = uRipples[i];
      float age = rp.z;
      if (age < 0.0 || age > 3.8 || rp.w <= 0.01) continue;
      vec2 delta = wp - rp.xy;
      float d2 = dot(delta, delta);
      if (d2 > 22.0) continue;
      float dist = sqrt(d2);
      float waveFront = age * 1.55;
      float band = exp(-pow((dist - waveFront) * 2.1, 2.0));
      float inner = exp(-pow((dist - waveFront * 0.6) * 2.9, 2.0)) * 0.6;
      float env = exp(-age * 0.88) * exp(-dist * 0.36) * rp.w;
      float phase = dist * 13.0 - age * 11.5;
      float wv = sin(phase) * (band + inner) * env;
      rippleY += wv * 0.09;
      crest += max(0.0, wv) * 1.0 + band * env * 0.65;
      if (dist > 0.002) {
        grad += (delta / dist) * cos(phase) * (band + inner) * env;
      }
    }
  }

  pos.y += baseWave * mix(0.25, 1.0, shore) + rippleY;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWaterMeta = aWaterMeta;
  vRippleCrest = crest;
  vRippleGrad = grad;

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const WATER_FRAGMENT_3D = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uSkyColor;
uniform float uNightFactor;
uniform float uRippleCount;
uniform vec4 uRipples[${MAX_WATER_RIPPLES}];

varying vec3 vWorldPos;
varying vec4 vWaterMeta;
varying float vRippleCrest;
varying vec2 vRippleGrad;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p) {
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  float v = 0.58 * vnoise(p);
  p = rot * p * 2.07 + vec2(13.7, 7.3);
  v += 0.42 * vnoise(p);
  return v;
}

void main() {
  float shoreDist = clamp(vWaterMeta.x, 0.0, 1.0);
  vec2 flowDir = normalize(vWaterMeta.yz + vec2(0.0001, 0.0));
  float depth = clamp(vWaterMeta.w, 0.0, 1.0);
  float edgeFade = smoothstep(0.015, 0.16, depth);
  if (edgeFade < 0.004) discard;

  // Crisp per-pixel contact ripples for fine concentric splash rings
  vec2 wp = vWorldPos.xz;
  vec2 rDisp = vec2(0.0);
  float rCrest = vRippleCrest * 0.35;
  int count = int(uRippleCount);
  if (count > 0) {
    for (int i = 0; i < ${MAX_WATER_RIPPLES}; i++) {
      if (i >= count) break;
      vec4 rp = uRipples[i];
      float age = rp.z;
      if (age < 0.0 || age > 3.8 || rp.w <= 0.01) continue;
      vec2 delta = wp - rp.xy;
      float d2 = dot(delta, delta);
      if (d2 > 14.0) continue;
      float dist = sqrt(d2);
      float wf = age * 1.55;
      float ring = exp(-pow((dist - wf) * 2.5, 2.0));
      float inner = exp(-pow((dist - wf * 0.62) * 3.2, 2.0)) * 0.65;
      float env = exp(-age * 0.90) * exp(-dist * 0.40) * rp.w;
      float w = sin(dist * 14.5 - age * 12.0) * (ring + inner) * env;
      vec2 radial = dist > 0.002 ? delta / dist : vec2(0.0);
      rDisp += radial * w * 0.28;
      rCrest += max(0.0, w) * 1.0 + ring * env * 0.65;
    }
  }

  vec2 sp = wp + rDisp;
  mat2 rotA = mat2(0.87, -0.49, 0.49, 0.87);
  mat2 rotB = mat2(0.54, 0.84, -0.84, 0.54);
  vec2 pA = rotA * (sp * 1.15) - flowDir * uTime * 0.42;
  vec2 pB = rotB * (sp * 1.48) - flowDir * uTime * 0.28;

  float nA = fbm2(pA);
  float nB = fbm2(pB + vec2(4.1, 8.7));

  // Perturbed 3D surface normal for Fresnel sky reflection & sun specular glint
  vec3 N = normalize(vec3(
    (nA - 0.5) * 0.24 - vRippleGrad.x * 0.35 - rDisp.x * 0.6,
    1.0,
    (nB - 0.5) * 0.24 - vRippleGrad.y * 0.35 - rDisp.y * 0.6
  ));

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);

  float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.2);
  float spec = pow(max(dot(N, H), 0.0), mix(72.0, 40.0, uNightFactor));

  // Beer-Lambert crystal shallow turquoise -> rich emerald-cerulean -> deep alpine sapphire
  vec3 shallowCol = vec3(0.22, 0.70, 0.66);
  vec3 midCol = vec3(0.09, 0.44, 0.54);
  vec3 deepCol = vec3(0.04, 0.18, 0.32);

  vec3 waterCol = mix(shallowCol, midCol, smoothstep(0.04, 0.42, depth));
  waterCol = mix(waterCol, deepCol, smoothstep(0.36, 0.96, depth));

  // Organic dual-crest caustics visible in clear shallows
  float crest = smoothstep(0.56, 0.94, 1.0 - abs(nA - nB) * 2.2);
  float caustics = crest * mix(0.85, 0.32, shoreDist) * edgeFade;

  vec3 dayLight = mix(uAmbientColor * 1.15, uSunColor * 0.96, 0.52);
  vec3 col = waterCol * dayLight;
  col += mix(vec3(0.86, 0.98, 0.95), vec3(0.45, 0.62, 0.85), uNightFactor) * caustics * mix(0.30, 0.12, uNightFactor);

  // Fresnel sky reflection & sparkling solar/lunar specular highlights
  col = mix(col, uSkyColor * mix(1.16, 0.88, uNightFactor), fresnel * 0.60);
  col += uSunColor * spec * mix(0.92, 0.48, uNightFactor);

  // Silky lacy shoreline foam hugging the real waterline (zero jagged opaque squares!)
  float foamNoise = nA * 0.6 + nB * 0.4;
  float shoreZone = smoothstep(0.02, 0.10, depth) * (1.0 - smoothstep(0.11, 0.28 + foamNoise * 0.10, depth));
  float shoreBand = smoothstep(0.32, 0.76, shoreZone + (foamNoise - 0.45) * 0.55) * shoreZone;

  vec3 foamColor = mix(vec3(0.93, 0.97, 0.96), vec3(0.50, 0.62, 0.78), uNightFactor);
  float totalFoam = clamp(shoreBand * 0.72 + rCrest * 0.80 * edgeFade, 0.0, 0.92);
  col = mix(col, foamColor, totalFoam);

  float alpha = edgeFade * mix(0.42, 0.93, smoothstep(0.04, 0.52, depth));
  alpha = max(alpha, totalFoam * 0.86);

  gl_FragColor = vec4(col, alpha);
}
`;

export interface WaterShader3DHandle {
  material: THREE.ShaderMaterial;
  ripplesArray: THREE.Vector4[];
  update: (
    timeSec: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    ambientColor: THREE.Color,
    skyColor: THREE.Color,
    nightFactor: number,
    ripplesFlat: Float32Array,
    rippleCount: number,
  ) => void;
}

export function createWaterShader3D(): WaterShader3DHandle {
  const ripplesArray: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_WATER_RIPPLES; i++) {
    ripplesArray.push(new THREE.Vector4(0, 0, 99, 0));
  }

  const material = new THREE.ShaderMaterial({
    vertexShader: WATER_VERTEX_3D,
    fragmentShader: WATER_FRAGMENT_3D,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3) },
      uSunColor: { value: new THREE.Color(0xfff4e0) },
      uAmbientColor: { value: new THREE.Color(0xa2ab9e) },
      uSkyColor: { value: new THREE.Color(0x7fa9c9) },
      uNightFactor: { value: 0 },
      uRippleCount: { value: 0 },
      uRipples: { value: ripplesArray },
    },
  });

  return {
    material,
    ripplesArray,
    update(timeSec, sunDir, sunColor, ambientColor, skyColor, nightFactor, ripplesFlat, rippleCount) {
      material.uniforms.uTime!.value = timeSec;
      (material.uniforms.uSunDir!.value as THREE.Vector3).copy(sunDir);
      (material.uniforms.uSunColor!.value as THREE.Color).copy(sunColor);
      (material.uniforms.uAmbientColor!.value as THREE.Color).copy(ambientColor);
      (material.uniforms.uSkyColor!.value as THREE.Color).copy(skyColor);
      material.uniforms.uNightFactor!.value = nightFactor;
      const count = Math.min(MAX_WATER_RIPPLES, rippleCount);
      material.uniforms.uRippleCount!.value = count;
      for (let i = 0; i < count; i++) {
        const o = i * 4;
        ripplesArray[i]!.set(
          ripplesFlat[o] ?? 0,
          ripplesFlat[o + 1] ?? 0,
          ripplesFlat[o + 2] ?? 99,
          ripplesFlat[o + 3] ?? 0,
        );
      }
    },
  };
}
