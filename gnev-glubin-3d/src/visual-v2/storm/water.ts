import { Camera, Mesh, PlaneGeometry, Scene, ShaderMaterial, Texture, Vector2, Vector4, WebGLRenderer } from 'three';
import { amount, type StormSettings } from './settings';

const vertexShader = `
varying vec2 v_uv;
uniform vec4 u_view;
void main() {
  v_uv = u_view.xy + vec2(uv.x, 1.0 - uv.y) * u_view.zw;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = `
varying vec2 v_uv;
uniform sampler2D u_mask;
uniform float u_waveTime;
uniform float u_rainTime;
uniform float u_surf;
uniform vec2 u_rain;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise21(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}

float band(float x, float width, float feather) {
  return 1.0 - smoothstep(width, width + feather, abs(x));
}

vec4 over(vec4 dst, vec3 color, float alpha) {
  alpha = clamp(alpha, 0.0, 1.0);
  float covered = dst.a + (1.0 - dst.a) * alpha;
  return vec4((dst.rgb * dst.a * (1.0 - alpha) + color * alpha) / max(covered, .001), covered);
}

vec2 rollingSwell(vec2 p, float time) {
  float drift = noise21(p * .0024 + vec2(time * .035, 2.8));
  float turn = sin(p.x * .007 - p.y * .004 + time * .24);
  float lane = p.y * .951 + p.x * .309 + (drift - .5) * 90.0 + turn * 10.0 + time * 38.0;
  float row = floor(lane / 96.0 + .5);
  float arc = sin(p.x * .0089 + row * 2.46 + time * .24) * 13.5;
  arc += sin(p.x * .020 + row * .79 - time * .19) * 4.0;
  float edge = lane - row * 96.0 + arc;
  float aa = clamp(fwidth(lane) * .67, .6, 5.2);
  float fetch = noise21(vec2(p.x * .009 + row * .713 - time * .13, row * 1.231));
  float rise = .07 + .93 * smoothstep(.23, .79, fetch);
  float ripple = noise21(p * .032 + vec2(-time * .19, time * .07));
  float width = mix(1.05, 2.8, rise) * (.79 + ripple * .35);
  float crest = band(edge, width, aa + 1.8);
  float wake = band(edge - 4.7 - ripple * 2.7, width * 1.7, aa + 4.8);
  float shoulder = band(edge - 11.0, width * 2.4, aa + 7.8);
  return vec2((crest * .85 + wake * .24) * rise * (.76 + ripple * .24), shoulder * rise);
}

float rainRipples(vec2 p, float t, float scale) {
  vec2 box = floor(p / scale);
  float id = hash21(box + 19.13);
  vec2 origin = .14 + vec2(hash21(box + 47.7), hash21(box + 12.63)) * .72;
  float age = fract(t * (1.12 + id * .8) + id * 20.23);
  vec2 hit = (fract(p / scale) - origin) * vec2(1.0, 1.65);
  float reach = .032 + age * (.17 + id * .10);
  float ring = band(length(hit) - reach, .015, .034);
  float spot = 1.0 - smoothstep(.027, .09, length(hit));
  float pop = mix(ring, spot, 1.0 - smoothstep(.03, .17, age));
  return pop * (1.0 - smoothstep(.28, .9, age)) * smoothstep(.35, .9, id);
}

void main() {
  vec2 p = v_uv * vec2(2048.0, 1152.0);
  vec3 mask = texture2D(u_mask, vec2(v_uv.x, 1.0 - v_uv.y)).rgb;
  float shore = mask.r * mask.r * 128.0;
  if (mask.b > 0.15) discard;

  float waterMask = 1.0 - smoothstep(.025, .15, mask.b);
  vec4 result = vec4(0.0);
  if (u_surf > .001) {
    vec2 waves = rollingSwell(p, u_waveTime);
    float trough = waves.y * smoothstep(8.0, 72.0, shore);
    result = over(result, vec3(.022, .052, .10), trough * .38 * u_surf);
    result = over(result, vec3(.13, .39, .55), waves.y * .22 * u_surf);
    result = over(result, vec3(.73, .90, .98), waves.x * .85 * u_surf);
  }
  if (u_rain.x > .001) {
    float splash = rainRipples(p, u_rainTime, 25.0);
    result = over(result, vec3(.60, .82, .91), splash * .46 * u_rain.x);
  }
  if (u_rain.y > .001) {
    float splash = rainRipples(p + vec2(12.7, 32.5), u_rainTime * 1.12, 20.0);
    result = over(result, vec3(.62, .83, .91), splash * .46 * u_rain.y);
  }
  gl_FragColor = vec4(result.rgb, result.a * waterMask);
}
`;

export function createWaterWeather(mask: Texture) {
  const uniforms = {
    u_mask: { value: mask },
    u_view: { value: new Vector4() },
    u_waveTime: { value: 0 },
    u_rainTime: { value: 0 },
    u_surf: { value: 0 },
    u_rain: { value: new Vector2() },
  };
  const scene = new Scene();
  const camera = new Camera();
  const material = new ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  return (renderer: WebGLRenderer, view: Vector4, waveTime: number, rainTime: number, weight: number, settings: StormSettings, openWater: boolean) => {
    const waves = openWater ? amount(settings.waves) : 0;
    const rain = amount(settings.downpour);
    const silver = amount(settings.silver);
    if (weight <= .001 || waves + rain + silver <= .001) return;
    uniforms.u_view.value.copy(view);
    uniforms.u_waveTime.value = waveTime;
    uniforms.u_rainTime.value = rainTime;
    uniforms.u_surf.value = waves * weight;
    uniforms.u_rain.value.set(rain * weight, silver * weight);
    renderer.render(scene, camera);
  };
}
