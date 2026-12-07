import { Shader, UniformGroup } from 'pixi.js';
import { MAX_WATER_RIPPLES } from '../core/constants.ts';

const WATER_VERTEX = `#version 300 es
precision highp float;

in vec2 aPosition;
in vec2 aUV;
in vec2 aWorld;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

out vec2 vUV;
out vec2 vWorld;

void main() {
  vUV = aUV;
  vWorld = aWorld;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

/**
 * Unshaded translucent WebGL2 water shader active ONLY on chunks containing river/lake channels.
 * - UV.x encodes distance-to-shore (0 at bank -> 1 deep center)
 * - UV.y encodes river tangent flow angle
 * - Organic hash-based value noise + rotated dual-directional caustic crests (no lattice grids)
 * - Real-time physical contact ripples (uRipples[16]): expanding damped concentric waves,
 *   caustic refraction distortion, and bright splash rings when any human, animal, carriage,
 *   projectile, or tap contacts the water!
 */
const WATER_FRAGMENT = `#version 300 es
precision highp float;

in vec2 vUV;
in vec2 vWorld;

uniform float uTime;
uniform vec3 uAmbientColor;
uniform vec3 uSunColor;
uniform float uNightFactor;
uniform float uRippleCount;
uniform vec4 uRipples[${MAX_WATER_RIPPLES}]; // xy = worldTile, z = ageSec, w = strength

out vec4 fragColor;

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

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.56;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 2; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.07 + vec2(13.7, 7.3);
    a *= 0.44;
  }
  return v;
}

void main() {
  float shoreDist = clamp(vUV.x, 0.0, 1.0);
  float flowAngle = vUV.y;
  vec2 flowDir = vec2(cos(flowAngle), sin(flowAngle));

  // Evaluate physical water contact waves from humans, animals, carriages, fishing & splashes
  vec2 rippleDisp = vec2(0.0);
  float rippleCrest = 0.0;
  int rCount = int(uRippleCount);
  if (rCount > 0) {
    for (int i = 0; i < ${MAX_WATER_RIPPLES}; i++) {
      if (i >= rCount) break;
      vec4 rp = uRipples[i];
      float age = rp.z;
      if (age < 0.0 || age > 3.6 || rp.w <= 0.01) continue;
      vec2 delta = vWorld - rp.xy;
      float distSq = dot(delta, delta);
      if (distSq > 17.64) continue;
      float dist = sqrt(distSq);

      float waveFront = age * 1.45;
      float band = exp(-pow((dist - waveFront) * 2.4, 2.0));
      float innerRing = exp(-pow((dist - waveFront * 0.62) * 3.1, 2.0)) * 0.65;
      float env = exp(-age * 0.92) * exp(-dist * 0.45) * rp.w;
      float wave = sin(dist * 14.0 - age * 11.5) * (band + innerRing) * env;

      vec2 radial = dist > 0.001 ? delta / dist : vec2(0.0);
      rippleDisp += radial * wave * 0.28;
      rippleCrest += max(0.0, wave) * 1.1 + (band * env * 0.68);
    }
  }

  vec2 samplePos = vWorld + rippleDisp;

  // Organic domain warp so currents bend smoothly without grid periodicity
  vec2 warp = vec2(
    fbm(samplePos * 0.48 + vec2(uTime * 0.13, -uTime * 0.09)),
    fbm(samplePos * 0.48 + vec2(-uTime * 0.08 + 5.2, uTime * 0.14 + 1.9))
  );

  mat2 rotA = mat2(0.87, -0.49, 0.49, 0.87);
  mat2 rotB = mat2(0.54, 0.84, -0.84, 0.54);
  vec2 pA = rotA * (samplePos * 1.18 + warp * 0.78) - flowDir * uTime * 0.38;
  vec2 pB = rotB * (samplePos * 1.42 - warp * 0.68) - flowDir * uTime * 0.25;

  float nA = fbm(pA);
  float nB = fbm(pB + vec2(4.1, 8.7));

  float crest = 1.0 - abs(nA - nB) * 2.35;
  crest = smoothstep(0.54, 0.93, crest);
  float patchMask = smoothstep(0.30, 0.75, fbm(samplePos * 0.52 - flowDir * uTime * 0.16));
  float caustics = crest * patchMask * mix(1.0, 0.42, shoreDist);

  // Rich emerald/turquoise shallows -> deep river teal-slate
  vec3 shallowCol = vec3(0.24, 0.63, 0.57);
  vec3 midCol = vec3(0.15, 0.44, 0.48);
  vec3 deepCol = vec3(0.08, 0.23, 0.33);

  vec3 baseWater = mix(shallowCol, midCol, smoothstep(0.0, 0.46, shoreDist));
  baseWater = mix(baseWater, deepCol, smoothstep(0.40, 1.0, shoreDist));

  // Shoreline organic foam ribbon near shoreDist -> 0
  float foamNoise = fbm(samplePos * 2.2 - flowDir * uTime * 0.34 + warp * 0.9);
  float foamEdge = 1.0 - smoothstep(0.02, 0.28 + foamNoise * 0.16, shoreDist);
  float foamBand = smoothstep(0.36, 0.76, foamEdge + foamNoise * 0.25) * (1.0 - smoothstep(0.22, 0.44, shoreDist));

  vec3 dayTint = mix(uAmbientColor * 1.22, uSunColor * 0.96, 0.45);
  vec3 col = baseWater * dayTint;

  vec3 crestTint = mix(vec3(0.88, 0.96, 0.94), vec3(0.58, 0.72, 0.88), uNightFactor);
  col += crestTint * caustics * mix(0.30, 0.16, uNightFactor);

  // Subtle sky reflection shimmer reusing dual caustic noise (zero extra fbm cost)
  float skyShimmer = smoothstep(0.60, 0.90, (nA + nB) * 0.5 + rippleCrest * 0.25);
  col += mix(uSunColor * 0.12, vec3(0.18, 0.25, 0.38) * 0.18, uNightFactor) * skyShimmer;

  vec3 foamColor = mix(vec3(0.90, 0.94, 0.92), vec3(0.46, 0.54, 0.66), uNightFactor);
  float totalFoam = clamp(foamBand * 0.76 + rippleCrest * 0.85, 0.0, 0.92);
  col = mix(col, foamColor, totalFoam);

  float alpha = mix(0.76, 0.96, smoothstep(0.0, 0.34, shoreDist));
  alpha = max(alpha, totalFoam * 0.9);

  fragColor = vec4(col * alpha, alpha);
}
`;

export interface WaterShaderHandle {
  shader: Shader;
  uniforms: UniformGroup;
  update: (
    timeSec: number,
    ambientColor: readonly [number, number, number],
    sunColor: readonly [number, number, number],
    nightFactor: number,
    ripplesFlat: Float32Array,
    rippleCount: number,
  ) => void;
}

export function createWaterShader(): WaterShaderHandle {
  const uniforms = new UniformGroup({
    uTime: { value: 0, type: 'f32' },
    uAmbientColor: { value: new Float32Array([0.64, 0.67, 0.62]), type: 'vec3<f32>' },
    uSunColor: { value: new Float32Array([1.0, 0.96, 0.88]), type: 'vec3<f32>' },
    uNightFactor: { value: 0, type: 'f32' },
    uRippleCount: { value: 0, type: 'f32' },
    uRipples: { value: new Float32Array(MAX_WATER_RIPPLES * 4), type: 'vec4<f32>', size: MAX_WATER_RIPPLES },
  });

  const shader = Shader.from({
    gl: {
      vertex: WATER_VERTEX,
      fragment: WATER_FRAGMENT,
    },
    resources: {
      waterUniforms: uniforms,
    },
  });

  return {
    shader,
    uniforms,
    update(timeSec, ambientColor, sunColor, nightFactor, ripplesFlat, rippleCount) {
      uniforms.uniforms.uTime = timeSec;
      const amb = uniforms.uniforms.uAmbientColor as Float32Array;
      amb[0] = ambientColor[0];
      amb[1] = ambientColor[1];
      amb[2] = ambientColor[2];
      const sun = uniforms.uniforms.uSunColor as Float32Array;
      sun[0] = sunColor[0];
      sun[1] = sunColor[1];
      sun[2] = sunColor[2];
      uniforms.uniforms.uNightFactor = nightFactor;
      uniforms.uniforms.uRippleCount = Math.min(MAX_WATER_RIPPLES, rippleCount);
      const dst = uniforms.uniforms.uRipples as Float32Array;
      dst.set(ripplesFlat.subarray(0, MAX_WATER_RIPPLES * 4));
      uniforms.update();
    },
  };
}
