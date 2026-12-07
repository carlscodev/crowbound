import { Shader, Texture, UniformGroup } from 'pixi.js';

export const MAX_POINT_LIGHTS = 8;

const LIT_VERTEX = `#version 300 es
precision highp float;

in vec2 aPosition;
in vec2 aUV;
in vec4 aTint;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

out vec2 vUV;
out vec4 vTint;
out vec2 vLocalPos;

void main() {
  vUV = aUV;
  vTint = aTint;
  vLocalPos = aPosition;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

/**
 * 2D Normal-Mapped Day/Night Lighting & Warm Night Lantern Point-Light Shader.
 * Samples paired procedural albedo + tangent-space normal atlases in a single pass.
 */
const LIT_FRAGMENT = `#version 300 es
precision highp float;

in vec2 vUV;
in vec4 vTint;
in vec2 vLocalPos;

uniform sampler2D uAlbedo;
uniform sampler2D uNormal;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform float uLanternStrength;
uniform float uLightCount;
uniform vec4 uLights[${MAX_POINT_LIGHTS}]; // xy = localPos px, z = radius px, w = intensity

out vec4 fragColor;

void main() {
  vec4 albedo = texture(uAlbedo, vUV);
  float alpha = albedo.a * vTint.a;
  if (alpha < 0.01) discard;

  // Un-premultiply albedo if needed and apply per-quad tint
  vec3 baseRgb = (albedo.rgb / max(albedo.a, 0.001)) * vTint.rgb;

  // Decode paired 2D normal atlas
  vec3 rawN = texture(uNormal, vUV).rgb;
  vec3 N = normalize(rawN * 2.0 - 1.0);

  // Soft wrap directional lighting from sun / moon
  float ndl = dot(N, normalize(uSunDir));
  float wrapDiff = clamp((ndl + 0.22) / 1.22, 0.0, 1.0);

  vec3 lit = baseRgb * (uAmbientColor + uSunColor * wrapDiff * 0.72);

  // Warm night lanterns & campfires (normal-aware local illumination with fast squared-distance cull)
  if (uLanternStrength > 0.01 && uLightCount > 0.5) {
    vec3 warmAccum = vec3(0.0);
    int count = int(uLightCount);
    for (int i = 0; i < ${MAX_POINT_LIGHTS}; i++) {
      if (i >= count) break;
      vec4 light = uLights[i];
      vec2 toL = light.xy - vLocalPos;
      float r = max(light.z, 1.0);
      float distSq = dot(toL, toL);
      if (distSq >= r * r) continue;
      float dist = sqrt(distSq);
      float att = 1.0 - dist / r;
      att = att * att;
      vec3 lDir = normalize(vec3(toL, 64.0));
      float lNdl = clamp(dot(N, lDir) * 0.65 + 0.35, 0.0, 1.0);
      warmAccum += vec3(1.0, 0.72, 0.36) * att * lNdl * light.w;
    }
    lit += baseRgb * warmAccum * uLanternStrength * 0.96;
  }

  fragColor = vec4(lit * alpha, alpha);
}
`;

export interface NormalLitShaderHandle {
  shader: Shader;
  uniforms: UniformGroup;
  updateLighting: (
    sunDir: readonly [number, number, number],
    sunColor: readonly [number, number, number],
    ambientColor: readonly [number, number, number],
    lanternStrength: number,
    lightsFlat: Float32Array,
    lightCount: number,
  ) => void;
}

export function createNormalLitShader(albedoTex: Texture, normalTex: Texture): NormalLitShaderHandle {
  const uniforms = new UniformGroup({
    uSunDir: { value: new Float32Array([0.45, -0.42, 0.78]), type: 'vec3<f32>' },
    uSunColor: { value: new Float32Array([1.0, 0.96, 0.88]), type: 'vec3<f32>' },
    uAmbientColor: { value: new Float32Array([0.64, 0.67, 0.62]), type: 'vec3<f32>' },
    uLanternStrength: { value: 0, type: 'f32' },
    uLightCount: { value: 0, type: 'f32' },
    uLights: { value: new Float32Array(MAX_POINT_LIGHTS * 4), type: 'vec4<f32>', size: MAX_POINT_LIGHTS },
  });

  const shader = Shader.from({
    gl: {
      vertex: LIT_VERTEX,
      fragment: LIT_FRAGMENT,
    },
    resources: {
      uAlbedo: albedoTex.source,
      uNormal: normalTex.source,
      lightingUniforms: uniforms,
    },
  });

  return {
    shader,
    uniforms,
    updateLighting(sunDir, sunColor, ambientColor, lanternStrength, lightsFlat, lightCount) {
      const sDir = uniforms.uniforms.uSunDir as Float32Array;
      sDir[0] = sunDir[0];
      sDir[1] = sunDir[1];
      sDir[2] = sunDir[2];

      const sCol = uniforms.uniforms.uSunColor as Float32Array;
      sCol[0] = sunColor[0];
      sCol[1] = sunColor[1];
      sCol[2] = sunColor[2];

      const aCol = uniforms.uniforms.uAmbientColor as Float32Array;
      aCol[0] = ambientColor[0];
      aCol[1] = ambientColor[1];
      aCol[2] = ambientColor[2];

      uniforms.uniforms.uLanternStrength = lanternStrength;
      uniforms.uniforms.uLightCount = Math.min(MAX_POINT_LIGHTS, lightCount);

      const dstLights = uniforms.uniforms.uLights as Float32Array;
      dstLights.set(lightsFlat.subarray(0, MAX_POINT_LIGHTS * 4));
      uniforms.update();
    },
  };
}

/**
 * Unlit premultiplied alpha batch shader for shadows, additive warm glows, and icons.
 */
const UNLIT_VERTEX = `#version 300 es
precision highp float;

in vec2 aPosition;
in vec2 aUV;
in vec4 aTint;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

out vec2 vUV;
out vec4 vTint;

void main() {
  vUV = aUV;
  vTint = aTint;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

const UNLIT_FRAGMENT = `#version 300 es
precision highp float;

in vec2 vUV;
in vec4 vTint;

uniform sampler2D uAlbedo;

out vec4 fragColor;

void main() {
  vec4 tex = texture(uAlbedo, vUV);
  float a = tex.a * vTint.a;
  if (a < 0.01) discard;
  vec3 rgb = (tex.rgb / max(tex.a, 0.001)) * vTint.rgb;
  fragColor = vec4(rgb * a, a);
}
`;

export function createUnlitAtlasShader(albedoTex: Texture): Shader {
  return Shader.from({
    gl: {
      vertex: UNLIT_VERTEX,
      fragment: UNLIT_FRAGMENT,
    },
    resources: {
      uAlbedo: albedoTex.source,
    },
  });
}
