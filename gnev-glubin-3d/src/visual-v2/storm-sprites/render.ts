import {
  Camera, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter,
  LinearMipmapLinearFilter, Mesh, PlaneGeometry, Scene, ShaderMaterial, SRGBColorSpace,
  Texture, TextureLoader, Vector2, Vector4, WebGLRenderer,
} from 'three';
import type { PhaseBlend } from '../day-cycle';
import {
  atlasLayout, atlasNames, atlases, breakingSea, heavySwell, initialTime, mapLayout, spriteCapacity, type Stamp,
} from './animation';
import type { StormSpriteSettings } from './settings';

const vertexShader = `
attribute vec4 i_placement;
attribute vec4 i_style;
attribute vec2 i_pivot;

uniform vec4 u_view;
uniform vec2 u_map;
varying vec2 v_map;
varying vec2 v_cell;
varying vec3 v_style;

void main() {
  v_cell = vec2(uv.x, 1.0 - uv.y);
  vec2 local = (v_cell - vec2(.5, i_pivot.x)) * i_placement.zw;
  local.x *= i_pivot.y;
  float c = cos(i_style.x), s = sin(i_style.x);
  v_map = (i_placement.xy + mat2(c, s, -s, c) * local) / u_map;
  vec2 screen = (v_map - u_view.xy) / u_view.zw;
  gl_Position = vec4(screen.x * 2.0 - 1.0, 1.0 - screen.y * 2.0, 0.0, 1.0);
  v_style = i_style.yzw;
}
`;

const fragmentShader = `
uniform sampler2D u_mask;
uniform sampler2D u_swell;
uniform sampler2D u_breaker;
uniform sampler2D u_foam;
uniform sampler2D u_spindrift;
uniform vec2 u_cell;
uniform float u_columns;
uniform float u_weight;
varying vec2 v_map;
varying vec2 v_cell;
varying vec3 v_style;

vec2 frameUV(float frame, float rows) {
  vec2 origin = vec2(mod(frame, u_columns), floor(frame / u_columns));
  vec2 pixel = origin * u_cell + mix(vec2(.5), u_cell - .5, v_cell);
  vec2 uv = pixel / (u_cell * vec2(u_columns, rows));
  return vec2(uv.x, 1.0 - uv.y);
}

vec4 interpolate(sampler2D atlas, float rows) {
  float frame = floor(v_style.y);
  float next = min(frame + 1.0, rows * u_columns - 1.0);
  vec4 a = texture2D(atlas, frameUV(frame, rows));
  vec4 b = texture2D(atlas, frameUV(next, rows));
  float t = fract(v_style.y);
  float alpha = mix(a.a, b.a, t);
  vec3 color = mix(a.rgb * a.a, b.rgb * b.a, t) / max(alpha, .0001);
  return vec4(color, alpha);
}

void main() {
  if (any(lessThan(v_map, vec2(0.0))) || any(greaterThan(v_map, vec2(1.0)))) discard;
  vec3 mask = texture2D(u_mask, vec2(v_map.x, 1.0 - v_map.y)).rgb;
  float water = 1.0 - smoothstep(5.0 / 255.0, 76.0 / 255.0, mask.b);
  if (water <= .001) discard;
  float feature = 1.0 - .95 * smoothstep(8.0 / 255.0, 68.0 / 255.0, mask.g);
  vec4 art;
  if (v_style.z < .5) art = interpolate(u_swell, 6.0);
  else if (v_style.z < 1.5) art = interpolate(u_breaker, 6.0);
  else if (v_style.z < 2.5) art = interpolate(u_foam, 4.0);
  else art = interpolate(u_spindrift, 4.0);
  gl_FragColor = vec4(art.rgb, art.a * v_style.x * water * feature * u_weight);
  #include <colorspace_fragment>
}
`;

export async function createStormSprites(assetRoot: URL, waterMask: Texture, maxTextureSize: number) {
  if (maxTextureSize < atlasLayout.width * atlasLayout.columns) {
    throw new Error('Видеокарта не поддерживает размер атласов волн');
  }
  const loader = new TextureLoader();
  const results = await Promise.allSettled(atlasNames.map(async name => {
    const texture = await loader.loadAsync(new URL('storm-sprites/' + name + '.webp', assetRoot).href);
    texture.colorSpace = SRGBColorSpace;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    return texture;
  }));
  const textures = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  if (textures.length !== atlasNames.length) {
    textures.forEach(texture => texture.dispose());
    throw new Error('Не удалось загрузить спрайты волн');
  }

  const plane = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = plane.index;
  geometry.attributes = plane.attributes;
  function attribute(name: string, stride: number) {
    const buffer = new InstancedBufferAttribute(new Float32Array(spriteCapacity * stride), stride);
    buffer.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, buffer);
    return buffer;
  }
  const placement = attribute('i_placement', 4);
  const style = attribute('i_style', 4);
  const pivot = attribute('i_pivot', 2);
  geometry.instanceCount = 0;

  const uniforms = {
    u_view: { value: new Vector4() },
    u_map: { value: new Vector2(mapLayout.width, mapLayout.height) },
    u_cell: { value: new Vector2(atlasLayout.width, atlasLayout.height) },
    u_columns: { value: atlasLayout.columns },
    u_weight: { value: 0 },
    u_mask: { value: waterMask },
    u_swell: { value: textures[0] },
    u_breaker: { value: textures[1] },
    u_foam: { value: textures[2] },
    u_spindrift: { value: textures[3] },
  };
  const material = new ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false,
    toneMapped: false, side: DoubleSide, forceSinglePass: true,
  });
  const scene = new Scene();
  const camera = new Camera();
  const mesh = new Mesh(geometry, material);
  mesh.name = 'Visual V2 storm sprites';
  mesh.frustumCulled = false;
  scene.add(mesh);

  let time = initialTime;
  const stamp: Stamp = (name, pose, x, y, width, scaleY, angle, opacity, mirror = false) => {
    if (opacity <= .002 || width < 1) return;
    const i = geometry.instanceCount++;
    const atlas = atlases[name];
    placement.setXYZW(i, x, y, width, width * atlasLayout.height / atlasLayout.width * scaleY);
    style.setXYZW(i, angle, Math.min(1, opacity), Math.min(1, Math.max(0, pose)) * (atlas.frames - 1), atlas.index);
    pivot.setXY(i, atlas.pivotY / atlasLayout.height, mirror ? -1 : 1);
  };
  return {
    // A selected sprite style owns open water even at zero strength.
    // Shore break and rain ripples are independent passes; disabling the
    // style (or failure to load its atlases) restores the procedural fallback.
    replacesOpenWater: false,
    render(renderer: WebGLRenderer, view: Vector4, dt: number, phase: PhaseBlend,
      settings: StormSpriteSettings, reducedMotion: boolean) {
      const weight = (phase.from === 'night' ? 1 - phase.mix : 0) + (phase.to === 'night' ? phase.mix : 0);
      this.replacesOpenWater = settings.enabled;
      if (!settings.enabled || settings.strength <= 0 || weight <= .001) return;
      if (!reducedMotion) time += dt * settings.speed / 100;
      geometry.instanceCount = 0;
      const paint = settings.mode === 'breaker' ? breakingSea : heavySwell;
      paint(stamp, time, Math.pow(settings.strength / 100, .81));
      placement.needsUpdate = style.needsUpdate = pivot.needsUpdate = true;
      uniforms.u_view.value.copy(view);
      uniforms.u_weight.value = weight;
      renderer.render(scene, camera);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      textures.forEach(texture => texture.dispose());
    },
  };
}
