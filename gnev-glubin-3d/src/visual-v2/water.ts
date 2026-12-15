import {
  Camera, Mesh, NoColorSpace, PlaneGeometry, Scene, ShaderMaterial, Texture, Vector3, Vector4, WebGLRenderer,
} from 'three';

import { applyPhaseArt, phaseArtShader, phaseArtUniforms, type PhaseTextures } from './phase-art';
import type { PhaseBlend } from './day-cycle';
import { createFishingSpotLayer } from './fishing-spots/runtime';
import { fishingSpotComposite, fishingSpotShader } from './fishing-spots/shader';
import { harborStreamFrame, harborStreamShader } from './harbor-stream';

export type WaterVariant = 0 | 1;

export interface WaterSettings {
  variant: WaterVariant;
  strength: number;
  waveScale: number;
  distortion: number;
  glints: number;
  foam: number;
  foamWidth: number;
  foamColor: string;
}

const vertexShader = `
varying vec2 v_mapUv;
varying vec2 v_faunaUv;
uniform vec4 u_view;

void main() {
  v_mapUv = u_view.xy + vec2(uv.x, 1.0 - uv.y) * u_view.zw;
  v_faunaUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Both modes reuse the supplied harbor shader in full-map coordinates.
const fragmentShader = `
varying vec2 v_mapUv;
varying vec2 v_faunaUv;

uniform float u_time;
uniform vec3 u_timeWater;
uniform vec3 u_timeFoam;
uniform float u_variant;
uniform float u_strength;
uniform float u_waveScale;
uniform float u_distortion;
uniform float u_glints;
uniform float u_foam;
uniform float u_foamWidth;
uniform vec3 u_foamColor;
uniform sampler2D u_coast;
uniform sampler2D u_fauna;
uniform vec4 u_view;
uniform bool u_hasFauna;
uniform float u_faunaRefraction;
uniform float u_faunaTint;

// Palette values are display RGB. They are sampled in the deep channel, the
// painted midtones and the lightest mint strokes of the concept.
const vec3 INK = vec3(2.0, 33.0, 46.0) / 255.0;
const vec3 PETROL = vec3(1.0, 60.0, 71.0) / 255.0;
const vec3 LAGOON = vec3(3.0, 74.0, 82.0) / 255.0;
const vec3 TURQUOISE = vec3(4.0, 111.0, 110.0) / 255.0;
const vec3 JADE = vec3(22.0, 174.0, 158.0) / 255.0;
const vec3 MINT = vec3(119.0, 226.0, 183.0) / 255.0;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise21(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(cell);
  float b = hash21(cell + vec2(1.0, 0.0));
  float c = hash21(cell + vec2(0.0, 1.0));
  float d = hash21(cell + 1.0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float facetNoise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  float offX = hash21(cell + vec2(1.0, 0.0));
  float offY = hash21(cell + vec2(0.0, 1.0));
  float corner = hash21(cell + step(1.0, f.x + f.y));
  float lower = corner + f.x * (offX - corner) + f.y * (offY - corner);
  float upper = corner + (1.0 - f.y) * (offX - corner) + (1.0 - f.x) * (offY - corner);
  return mix(lower, upper, step(1.0, f.x + f.y));
}

float narrowBand(float position, float width, float feather) {
  return 1.0 - smoothstep(width, width + feather, abs(position));
}

vec3 paintWater(vec2 uv, float shore, float t, float variant) {
  // Perspective compression towards the far shore. Direction changes gently
  // across the bay, unlike a single texture rotated over the whole plane.
  vec2 plane = vec2((uv.x - .50) * mix(3.2, 1.65, uv.y),
                    log(1.0 + 3.0 * uv.y) * .86);
  plane /= u_waveScale;
  float heel = sin(plane.x * 4.2 + plane.y * 6.8);
  float swell = sin(plane.x * 7.1 - plane.y * 8.6 - .32 * t);
  plane.y += heel * .047 + swell * .020;
  plane.x += .08 * sin(plane.y * 4.8 + plane.x * 2.9) - .016 * t;
  vec2 flow = plane + vec2(.0, -.011 * t);
  float warp = noise21(flow * vec2(3.2, 5.2) + vec2(18.0, 12.0));
  float facets = facetNoise(flow * vec2(13.0, 31.0) + vec2(0.0, warp * 2.7));
  float mass = noise21(flow * vec2(4.4, 11.3) + vec2(warp * .84, facets * .62));
  float stripeField = mass * .75 + facets * .25;
  float darkFacet = 1.0 - smoothstep(.35, .38, stripeField);
  float lightFacet = smoothstep(.48, .51, stripeField);
  float pinFacet = smoothstep(.63, .66, stripeField);
  float nearShore = 1.0 - smoothstep(2.0, 108.0, shore);
  float innerBay = exp(-dot((uv - vec2(.53, .66)) * vec2(1.65, 2.75),
                            (uv - vec2(.53, .66)) * vec2(1.65, 2.75)));
  vec3 color = mix(mix(INK, PETROL, .88), LAGOON, .35 + .42 * innerBay);
  color = mix(color, INK, darkFacet * (.31 + .08 * variant));
  color = mix(color, LAGOON, lightFacet * .67);
  color = mix(color, TURQUOISE, pinFacet * (.18 + .10 * variant));
  color = mix(color, TURQUOISE, nearShore * (.15 + .08 * lightFacet));

  // A second anisotropic scale cuts rare brush tips out of the large facets.
  // Very little of the open sea reaches the mint color.
  float bristle = facetNoise(flow * vec2(11.0, 83.0) +
                          vec2(facets * .38 - .13 * t, warp * 1.9));
  float chippedEdge = noise21(flow * vec2(30.0, 131.0) + vec2(15.1, 4.2));
  float clusterField = noise21(flow * vec2(5.8, 12.0) + vec2(30.0, 9.0));
  float brushPatch = smoothstep(.58 - .06 * variant, .76, clusterField);
  float paint = smoothstep(.61, .665, bristle + chippedEdge * .12);
  float brush = paint * brushPatch * (.46 + pinFacet * .23);
  float blade = smoothstep(.81 - .04 * variant, .88, bristle + chippedEdge * .065) *
                smoothstep(.58, .79, clusterField);
  float glimmer = smoothstep(.91 - .028 * variant, .97, bristle + .06 * facets) *
                  smoothstep(.68, .81, clusterField);
  color = mix(color, TURQUOISE, brush);
  color = mix(color, JADE, min(1.0, u_glints * blade * (.47 + .14 * variant)));
  color = mix(color, MINT, min(1.0, u_glints * glimmer * (.58 + .15 * variant)));
  return color;
}

vec3 washAtShore(vec3 color, vec2 uv, float shore, float t, float variant) {
  // Each contour samples the same distance field as the land. Varying the
  // widths and gaps breaks the silhouette up like foam against jagged rock.
  shore /= u_foamWidth;
  vec2 px = uv * vec2(1536.0, 856.0);
  float longBreak = noise21(px * .044 + vec2(.10 * t, -.12 * t));
  float smallBreak = noise21(px * .102 + vec2(14.0, 9.0 - .13 * t));
  float shimmer = .40 + .60 * longBreak;
  float wiggle = (longBreak - .5) * 4.8 + (smallBreak - .5) * 1.7;
  float advancing = sin(t * .75 + longBreak * 6.283) * (.78 + variant * .52);
  float aa = max(.30, .64 * fwidth(shore));
  float contact = narrowBand(shore - .94, .65, aa + .35) * (.42 + .37 * shimmer);
  float wash = narrowBand(shore - 1.7 - wiggle * .12, .36, aa + .7) * (.20 + .16 * smallBreak);
  float edge = narrowBand(shore - 2.05 - wiggle * .37 - advancing,
                          .32 + .34 * shimmer + .24 * variant, aa);
  edge *= smoothstep(.27, .63, .74 * longBreak + .26 * smallBreak);
  float wake = narrowBand(shore - 6.50 - wiggle - advancing * 1.4,
                          .48 + 1.42 * variant, aa + .45);
  wake *= smoothstep(.48 - .07 * variant, .72, .57 * longBreak + .43 * smallBreak);
  float echo = narrowBand(shore - 12.4 - wiggle * 1.15 - advancing * 2.0,
                          .50 + .62 * variant, 1.12) * smoothstep(.57, .78, longBreak);
  float halo = (1.0 - smoothstep(0.0, 22.0 + 11.0 * variant, shore)) *
               (.047 + .098 * shimmer) * u_foam;
  vec3 foamTeal = u_foamColor * u_timeFoam * (vec3(16.0, 157.0, 142.0) / vec3(144.0, 238.0, 185.0));
  vec3 foamCore = u_foamColor * u_timeFoam;
  color = mix(color, foamTeal, clamp(halo + u_foam * (.17 * contact + .34 * wake + .26 * echo), 0.0, 1.0));
  float core = max(contact * .74 + wash, edge * (.74 + variant * .08)) + wake * (.20 + .12 * variant);
  return mix(color, foamCore, clamp(core * u_foam * (.86 + .17 * variant), 0.0, .96));
}

${phaseArtShader}

vec2 toTextureUv(vec2 mapUv) {
  return vec2(mapUv.x, 1.0 - mapUv.y);
}

// G marks painted objects seen *through* the water (not opaque obstacles).
// Bend the art sampling coordinates, not just its tint. Shorter crossing waves on
// those objects make ribs, oars and facial details flex rather than slide as one.
vec3 compositeArt(vec3 water, vec2 uv, float dry, float shore, float t, float variant, float submerged) {
  vec2 wavePoint = uv * vec2(38.0, 58.0) / u_waveScale;
  float primary = wavePoint.x * .69 + wavePoint.y * 1.17 - t * 1.65;
  float crosswave = wavePoint.x * 1.27 - wavePoint.y * .67 + t * 1.21;
  vec2 wave = vec2(sin(primary), .42 * cos(crosswave))
            + vec2(.36 * cos(crosswave * .79), .21 * sin(primary * 1.80));
  vec2 surfaceShift = wave * (.0021 + variant * .0025);
  vec2 mapSize = vec2(2048.0, 1152.0);
  vec2 p = uv * mapSize / u_waveScale;
  float a = dot(p, vec2(.047, .093)) - t * 1.56;
  float b = dot(p, vec2(-.063, .038)) + t * 1.12;
  vec2 detailShift = vec2(sin(a + .48 * sin(b)) + .35 * sin(b),
                          .55 * cos(b + .29 * sin(a))) * (2.15 + 1.25 * variant) / mapSize;
  float mobility = smoothstep(0.5, 13.0, shore) * (1.0 - dry);
  vec2 shift = mix(surfaceShift, detailShift, submerged) * mobility * u_distortion;
  vec2 bent = clamp(uv + shift, 0.0, 1.0);
  // Only solid silhouettes reject a displaced sample. Checking G here used
  // to pin both the wreck and face to their original, undistorted UVs.
  float displacedDry = texture2D(u_coast, toTextureUv(bent)).b;
  bent = mix(bent, uv, smoothstep(.015, .24, displacedDry));
  vec3 painted = phaseArt(toTextureUv(bent)).rgb;

  // Baked shoreline highlights fade with the same control as the live wash.
  // The bronze, warm artificial light and deep teal brushwork retain their color.
  float mint = smoothstep(.32, .50, painted.g) * smoothstep(.09, .30, painted.g - painted.r)
      * smoothstep(.05, .20, painted.b - painted.r);
  float bakedFoam = mint * (1.0 - smoothstep(5.0, 28.0 * max(1.0, u_foamWidth), shore)) * (1.0 - dry);
  float removeFoam = bakedFoam * (.20 + .78 * (1.0 - min(u_foam, 1.0)));
  painted = mix(painted, water, removeFoam);

  float loosePaint = (.075 + .15 * variant) * mix(1.0, .55, submerged);
  vec3 layered = mix(painted, water, loosePaint * (1.0 - bakedFoam * .52));
  float waveGlint = smoothstep(.31, .72, painted.g) * (.5 + .5 * sin(primary + .35 * cos(crosswave)));
  layered += u_glints * vec3(.018, .11, .088) * u_timeFoam * waveGlint * (.28 + variant * .72) * mix(1.0, .76, submerged);
  return layered;
}

${harborStreamShader}
${fishingSpotShader}
${fishingSpotComposite}

void main() {
  vec2 uv = v_mapUv;
  // R stores square-root encoded shore distance. G identifies submerged artwork.
  // B preserves painted surfaces above the water.
  vec3 mask = texture2D(u_coast, toTextureUv(uv)).rgb;
  float dry = smoothstep(.025, .79, mask.b);
  vec3 painted = phaseArt(toTextureUv(uv)).rgb;
  vec4 fauna = vec4(0.0);
  if (u_hasFauna && dry < .999) {
    vec2 shift = vec2(sin(uv.y * 102.0 + u_time * 2.2), cos(uv.x * 79.0 + u_time * 1.6));
    shift *= u_faunaRefraction * (0.00115 * u_strength) / max(u_view.zw, vec2(.01));
    fauna = texture2D(u_fauna, clamp(v_faunaUv + shift, 0.0, 1.0));
    fauna.a *= (1.0 - dry) * (1.0 - smoothstep(.19, .9, mask.g));
    fauna.rgb = mix(fauna.rgb, fauna.rgb * vec3(.52, .87, .93) + PETROL * .24, u_faunaTint);
    fauna.rgb *= u_timeFoam;
    painted = mix(painted, fauna.rgb, fauna.a);
  }
  if (dry >= .999 || u_strength <= 0.0) {
    gl_FragColor = vec4(applyFishingSpots(paintHarborStream(painted, uv), uv, mask), 1.0);
    return;
  }
  float shore = mask.r * mask.r * 128.0;
  float variant = clamp(u_variant, 0.0, 1.0);
  float t = u_time * (.71 + variant * .34);
  vec3 color = paintWater(uv, shore, t, variant) * u_timeWater;
  color = compositeArt(color, uv, dry, shore, t, variant, mask.g);
  color = mix(color, fauna.rgb, fauna.a);
  color = washAtShore(color, uv, shore, t, variant);
  color = mix(painted, color, u_strength * (1.0 - dry));
  gl_FragColor = vec4(applyFishingSpots(paintHarborStream(color, uv), uv, mask), 1.0);
}
`;

export function createWater(art: Texture, coast: Texture) {
  // The original compositing runs in display RGB. Mask channels are raw data.
  art.colorSpace = NoColorSpace;
  coast.colorSpace = NoColorSpace;

  const fishingSpots = createFishingSpotLayer();
  const uniforms = {
    ...fishingSpots.uniforms,
    ...phaseArtUniforms(art),
    u_stream: { value: null as Texture | null },
    u_streamFrame: { value: -1 },
    u_streamTint: { value: new Vector3() },
    u_timeWater: { value: new Vector3(1, 1, 1) },
    u_timeFoam: { value: new Vector3(1, 1, 1) },
    u_coast: { value: coast },
    u_fauna: { value: null as Texture | null },
    u_hasFauna: { value: false },
    u_faunaRefraction: { value: 0 },
    u_faunaTint: { value: 0 },
    u_view: { value: new Vector4() },
    u_time: { value: 0 },
    u_variant: { value: 0 },
    u_strength: { value: 1 },
    u_waveScale: { value: 1 },
    u_distortion: { value: 1 },
    u_glints: { value: 1 },
    u_foam: { value: 1 },
    u_foamWidth: { value: 1 },
    u_foamColor: { value: new Vector3() },
  };
  const palette = {
    day: { water: new Vector3(1, 1, 1), foam: new Vector3(1, 1, 1), stream: new Vector3(.84, .98, .967) },
    evening: { water: new Vector3(.77, .77, .82), foam: new Vector3(.68, .74, .82), stream: new Vector3(.65, .81, .82) },
    night: { water: new Vector3(.62, .48, .82), foam: new Vector3(.37, .62, .90), stream: new Vector3(.46, .71, .91) },
  };
  let foamColor = '';
  const geometry = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    extensions: { derivatives: true },
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  const camera = new Camera();
  scene.add(mesh);

  return {
    prepare: (renderer: WebGLRenderer) => renderer.compileAsync(scene, camera),
    setFishingSpots: fishingSpots.setSpots,
    updateFishingSpots: fishingSpots.update,
    setPhase(textures: PhaseTextures, blend: PhaseBlend) {
      applyPhaseArt(uniforms, textures, blend);
      const from = palette[blend.from], to = palette[blend.to];
      uniforms.u_streamTint.value.copy(from.stream).lerp(to.stream, blend.mix);
      uniforms.u_timeWater.value.copy(from.water).lerp(to.water, blend.mix);
      uniforms.u_timeFoam.value.copy(from.foam).lerp(to.foam, blend.mix);
    },
    setHarborStream(texture: Texture) {
      uniforms.u_stream.value = texture;
    },
    updateHarborStream(seconds: number, reducedMotion: boolean) {
      if (uniforms.u_stream.value) uniforms.u_streamFrame.value = harborStreamFrame(seconds, reducedMotion);
    },
    setFauna(texture: Texture | null, refraction: number, tint: number) {
      uniforms.u_fauna.value = texture;
      uniforms.u_hasFauna.value = texture !== null;
      uniforms.u_faunaRefraction.value = refraction;
      uniforms.u_faunaTint.value = tint;
    },
    render(renderer: WebGLRenderer, time: number, view: Vector4, settings: WaterSettings) {
      uniforms.u_view.value.copy(view);
      uniforms.u_time.value = time;
      uniforms.u_variant.value = settings.variant;
      uniforms.u_strength.value = settings.strength;
      uniforms.u_waveScale.value = settings.waveScale;
      uniforms.u_distortion.value = settings.distortion;
      uniforms.u_glints.value = settings.glints;
      uniforms.u_foam.value = settings.foam;
      uniforms.u_foamWidth.value = settings.foamWidth;
      if (settings.foamColor !== foamColor) {
        foamColor = settings.foamColor;
        const rgb = Number.parseInt(foamColor.slice(1), 16);
        uniforms.u_foamColor.value.set((rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
      }
      renderer.render(scene, camera);
    },
    dispose() {
      uniforms.u_stream.value?.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
