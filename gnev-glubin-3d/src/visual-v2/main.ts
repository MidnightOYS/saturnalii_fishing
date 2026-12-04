import {
  Box3, CanvasTexture, Color, DirectionalLight, Group, HemisphereLight, LinearFilter,
  Mesh, MeshStandardMaterial, OrthographicCamera, PlaneGeometry, Scene,
  ShaderMaterial, SRGBColorSpace, Texture, Vector3, Vector4, WebGLRenderer,
} from 'three';
import { createCloudShadows, type CloudShadowSettings } from './cloud-shadows';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BoatNavigation, type Point } from './navigation';
import { createWater, type WaterSettings, type WaterVariant } from './water';
import { mountDayCycle, type Phase, type PhaseBlend } from './day-cycle';
import { applyPhaseArt, phaseArtShader, phaseArtUniforms, pictureTexture, type PhaseTextures } from './phase-art';
import { MapView } from './map-view';
import { createVisualFauna } from './fauna/adapter';
import { VegetationEditor } from './vegetation';
import { mountCloudSettings } from './clouds/panel';
import { createCloudPass } from './clouds/render';
import './fauna/panel.css';
import './clouds/panel.css';
import './style.css';
import './studio.css';
import { studioIcon } from './studio-icons';
import { initStudioSettings } from './studio-settings';

const WIDTH = 2048;
const HEIGHT = 1152;
const TILE_WIDTH = 1920;
const TILE_HEIGHT = 1080;
const TILE_COUNT = 4;
const ASSET_ROOT = new URL('visual-v2/', document.baseURI);
const SPAWN = { x: 1035, y: 272 };
const BOAT_LENGTH = 62;
const BOAT_SPEED = 145;
const WAKE_SAVE_KEY = 'gnev-glubin-visual-v2-wake';
const WAKE_FRAME_RATE = 12;
const ELEVATION = Math.atan2(1100, 850);
const PROJECT_Z = Math.sin(ELEVATION);
const WAKE_LAYERS = [
  { id: 'glide', file: 'wake/wake-01-glide.png', name: 'Тихий ход', scale: 100, opacity: 70, frame: 0 },
  { id: 'foam', file: 'wake/wake-02-foam.png', name: 'Пенный кильватер', scale: 90, opacity: 35, frame: 4 },
  { id: 'oars', file: 'wake/wake-03-oars.png', name: 'Гребки', scale: 75, opacity: 25, frame: 8 },
] as const;
const WAKE_FRAME_WIDTH = 320;
const WAKE_FRAME_HEIGHT = 160;
const WAKE_ATLAS_FRAMES = 12;
const WAKE_STERN_X = 296;

interface WakeSetting {
  enabled: boolean;
  scale: number;
  opacity: number;
}

type WakeSettings = Record<(typeof WAKE_LAYERS)[number]['id'], WakeSetting>;

function readWakeSettings(): WakeSettings {
  const defaults = Object.fromEntries(WAKE_LAYERS.map(layer => [layer.id, {
    enabled: true, scale: layer.scale, opacity: layer.opacity,
  }])) as WakeSettings;
  try {
    const saved = JSON.parse(localStorage.getItem(WAKE_SAVE_KEY) ?? 'null') as Partial<WakeSettings> | null;
    if (!saved) return defaults;
    for (const layer of WAKE_LAYERS) {
      const value = saved[layer.id];
      if (!value || typeof value !== 'object') continue;
      defaults[layer.id] = {
        enabled: typeof value.enabled === 'boolean' ? value.enabled : true,
        scale: Number.isFinite(value.scale) ? Math.min(220, Math.max(40, value.scale)) : layer.scale,
        opacity: Number.isFinite(value.opacity) ? Math.min(100, Math.max(0, value.opacity)) : layer.opacity,
      };
    }
  } catch {
    return defaults;
  }
  return defaults;
}

function persistWakeSettings(value: WakeSettings) {
  try { localStorage.setItem(WAKE_SAVE_KEY, JSON.stringify(value)); } catch { /* Storage can be disabled. */ }
}

interface HarborSprite {
  id: string;
  file: string;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  collision: [number, number][];
  submerged?: boolean;
  baked?: boolean;
}

function element<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

function readImage(file: string) {
  const image = new Image();
  image.src = new URL(file, ASSET_ROOT).href;
  return image.decode().then(() => image);
}

function canvas2d(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D недоступен');
  return context;
}

async function readTiles(maxTextureSize: number, displayWidth: number, submerged: SpriteArt[]) {
  const divisor = maxTextureSize >= 7680 && displayWidth > 3840 ? 1 : maxTextureSize >= 3840 ? 2 : 4;
  const width = TILE_WIDTH / divisor;
  const height = TILE_HEIGHT / divisor;
  const atlas = canvas2d(width * TILE_COUNT, height * TILE_COUNT);
  atlas.imageSmoothingQuality = 'high';
  await Promise.all(Array.from({ length: TILE_COUNT ** 2 }, async (_, index) => {
    const row = Math.floor(index / TILE_COUNT);
    const column = index % TILE_COUNT;
    const image = await readImage(`tiles/${row}-${column}.png`);
    if (image.width !== TILE_WIDTH || image.height !== TILE_HEIGHT) {
      throw new Error(`Размер тайла ${row}-${column} должен быть 1920×1080`);
    }
    atlas.drawImage(image, column * width, row * height, width, height);
  }));
  const scale = atlas.canvas.width / WIDTH;
  for (const { sprite, image } of submerged) {
    atlas.drawImage(image, sprite.x * scale, sprite.y * scale, sprite.width * scale, sprite.height * scale);
  }
  return new CanvasTexture(atlas.canvas);
}

interface SpriteArt {
  sprite: HarborSprite;
  image: HTMLImageElement;
}

async function readSprites(): Promise<SpriteArt[]> {
  const response = await fetch(new URL('sprites.json', ASSET_ROOT));
  if (!response.ok) throw new Error(`Слои гавани: HTTP ${response.status}`);
  const metadata: HarborSprite[] = await response.json();
  return Promise.all(metadata.sort((a, b) => a.depth - b.depth).map(async sprite => ({
    sprite, image: await readImage(sprite.file),
  })));
}

async function readPhaseTiles(phase: Exclude<Phase, 'day'>, maxTextureSize: number, displayWidth: number) {
  const divisor = maxTextureSize >= 3840 && displayWidth > 960 ? 2 : 4;
  const width = TILE_WIDTH / divisor;
  const height = TILE_HEIGHT / divisor;
  const atlas = canvas2d(width * TILE_COUNT, height * TILE_COUNT);
  atlas.imageSmoothingQuality = 'high';
  for (let row = 0; row < TILE_COUNT; row += 1) {
    await Promise.all(Array.from({ length: TILE_COUNT }, async (_, column) => {
      const file = `day-cycle/${phase}/tiles/${row}-${column}.webp`;
      const image = await readImage(file);
      if (image.width !== TILE_WIDTH || image.height !== TILE_HEIGHT) {
        throw new Error(`${file}: ожидается тайл 1920×1080`);
      }
      atlas.drawImage(image, column * width, row * height, width, height);
    }));
  }
  const texture = new CanvasTexture(atlas.canvas);
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function makeOverlaySprites(art: SpriteArt[]) {
  return art.map(({ sprite, image }, index) => {
    const day = pictureTexture(image);
    const art = { day, evening: day, night: day };
    const uniforms = phaseArtUniforms(day);
    const material = new ShaderMaterial({
      uniforms,
      vertexShader: `
        varying vec2 v_uv;
        void main() {
          v_uv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 v_uv;
        ${phaseArtShader}
        void main() {
          gl_FragColor = phaseArt(v_uv);
        }
      `,
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    });
    const mesh = new Mesh(new PlaneGeometry(sprite.width, sprite.height), material);
    mesh.position.set(sprite.x + sprite.width / 2, HEIGHT - sprite.y - sprite.height / 2, 0);
    mesh.renderOrder = index;
    return { ...sprite, mesh, art, uniforms };
  });
}

async function makeWakeLayers(waterMask: Texture) {
  const scene = new Scene();
  const layers = await Promise.all(WAKE_LAYERS.map(async layer => {
    const image = await readImage(layer.file);
    if (image.width !== WAKE_FRAME_WIDTH * WAKE_ATLAS_FRAMES || image.height !== WAKE_FRAME_HEIGHT) {
      throw new Error(`${layer.name}: ожидается атлас 3840×160`);
    }
    const texture = new Texture(image);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    const material = new ShaderMaterial({
      uniforms: {
        u_atlas: { value: texture },
        u_mask: { value: waterMask },
        u_frame: { value: layer.frame },
        u_opacity: { value: layer.opacity / 100 },
        u_motion: { value: 0 },
        u_light: { value: new Color() },
      },
      vertexShader: `
        varying vec2 v_spriteUv;
        varying vec2 v_mapUv;
        void main() {
          vec4 mapPosition = modelMatrix * vec4(position, 1.0);
          v_spriteUv = uv;
          v_mapUv = vec2(mapPosition.x / ${WIDTH.toFixed(1)}, 1.0 - mapPosition.y / ${HEIGHT.toFixed(1)});
          gl_Position = projectionMatrix * viewMatrix * mapPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D u_atlas;
        uniform sampler2D u_mask;
        uniform float u_frame;
        uniform float u_opacity;
        uniform float u_motion;
        uniform vec3 u_light;
        varying vec2 v_spriteUv;
        varying vec2 v_mapUv;
        void main() {
          float cell = 1.0 / ${WAKE_ATLAS_FRAMES.toFixed(1)};
          float safeX = clamp(v_spriteUv.x, 0.002, 0.998);
          vec2 atlasUv = vec2((u_frame + safeX) * cell, v_spriteUv.y);
          vec4 sprite = texture2D(u_atlas, atlasUv);
          vec3 mask = texture2D(u_mask, vec2(v_mapUv.x, 1.0 - v_mapUv.y)).rgb;
          float dry = smoothstep(0.025, 0.79, mask.b);
          float onWater = 1.0 - dry;
          float alpha = sprite.a * u_opacity * u_motion * onWater;
          if (alpha < 0.003) discard;
          gl_FragColor = vec4(sprite.rgb * u_light, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new Mesh(new PlaneGeometry(WAKE_FRAME_WIDTH, WAKE_FRAME_HEIGHT), material);
    mesh.renderOrder = 0;
    scene.add(mesh);
    return { ...layer, mesh, material };
  }));
  return { scene, layers };
}

async function makeBoat() {
  const { scene: model } = await new GLTFLoader().loadAsync(new URL('odysseus-boat.glb', ASSET_ROOT).href);
  // The scanned timber needs a diffuse response under the harbor's direct lighting.
  model.traverse(object => {
    if (object instanceof Mesh && object.material instanceof MeshStandardMaterial) {
      object.material.metalness = Math.min(object.material.metalness, .25);
    }
  });
  const bounds = new Box3().setFromObject(model);
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  const root = new Group();
  model.position.sub(new Vector3(center.x, bounds.min.y + size.y * .17, center.z));
  const art = new Group();
  art.add(model);
  art.scale.setScalar(BOAT_LENGTH / Math.max(size.x, size.z));
  root.add(art);
  return root;
}

function prepareCollisionOverlay(coast: ImageData, obstacles: Point[][]) {
  const context = canvas2d(WIDTH, HEIGHT);
  const land = context.createImageData(WIDTH, HEIGHT);
  for (let i = 0; i < coast.data.length; i += 4) {
    if (coast.data[i + 1] < 128) continue;
    land.data.set([246, 208, 140, 66], i);
  }
  context.putImageData(land, 0, 0);
  context.strokeStyle = '#ff9d95';
  context.fillStyle = '#ff9d9570';
  context.lineWidth = 2;
  for (const polygon of obstacles) {
    if (!polygon.length) continue;
    context.beginPath();
    context.moveTo(polygon[0].x, polygon[0].y);
    for (const { x, y } of polygon.slice(1)) context.lineTo(x, y);
    context.closePath();
    context.fill();
    context.stroke();
  }
  return context.canvas;
}

const viewport = element<HTMLDivElement>('map');
const status = element<HTMLParagraphElement>('status');
const settings = element<HTMLFormElement>('settings');
const settingsToggle = element<HTMLButtonElement>('settings-toggle');
const waterSelect = element<HTMLSelectElement>('water');
const foamInput = element<HTMLInputElement>('foam');
const speedInput = element<HTMLInputElement>('speed');
const sizeInput = element<HTMLInputElement>('size');
const debugInput = element<HTMLInputElement>('debug');
const sizeStatus = element<HTMLParagraphElement>('size-status');
const waterSpeedInput = element<HTMLInputElement>('water-speed');
const vignetteStrength = element<HTMLInputElement>('vignette-strength');
const vignetteColor = element<HTMLInputElement>('vignette-color');
const vignetteArea = element<HTMLInputElement>('vignette-area');
const vignetteSoftness = element<HTMLInputElement>('vignette-softness');
const vignetteX = element<HTMLInputElement>('vignette-x');
const vignetteY = element<HTMLInputElement>('vignette-y');
const vignette = element('vignette');
const waterControls = {
  strength: element<HTMLInputElement>('water-strength'),
  waveScale: element<HTMLInputElement>('wave-scale'),
  distortion: element<HTMLInputElement>('distortion'),
  glints: element<HTMLInputElement>('glints'),
  foam: foamInput,
  foamWidth: element<HTMLInputElement>('foam-width'),
};
const foamColor = element<HTMLInputElement>('foam-color');

settings.addEventListener('submit', event => event.preventDefault());
const editorPanel = element<HTMLElement>('vegetation-editor');
const editorToggle = element<HTMLButtonElement>('vegetation-toggle');
settings.classList.add('studio-panel');
settingsToggle.insertAdjacentHTML('afterbegin', studioIcon('sliders'));
editorToggle.insertAdjacentHTML('afterbegin', studioIcon('leaf'));
editorToggle.disabled = true;
function showSettings(show: boolean) {
  if (show && !editorPanel.hidden) editorToggle.click();
  settings.hidden = !show;
  settingsToggle.setAttribute('aria-expanded', String(show));
  if (!show) settingsToggle.focus({ preventScroll: true });
}
settings.addEventListener('click', event => { if ((event.target as Element).closest('[data-studio-close]')) showSettings(false); });
editorToggle.addEventListener('click', () => { if (!settings.hidden) showSettings(false); });
settingsToggle.addEventListener('click', () => showSettings(settings.hidden));
window.addEventListener('keydown', event => {
  if (event.code === 'Escape' && !settings.hidden) showSettings(false);
  if (event.code === 'KeyO' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey &&
      !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLSelectElement)) {
    showSettings(settings.hidden);
  }
});
for (const input of settings.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
  if (input.closest('#day-cycle-settings')) continue;
  const output = element<HTMLOutputElement>(`${input.id}-value`);
  input.addEventListener('input', () => { output.value = `${input.value}%`; });
}
let wakeSettings = readWakeSettings();
function renderWakeSettings() {
  for (const layer of WAKE_LAYERS) {
    const value = wakeSettings[layer.id];
    const enabled = element<HTMLInputElement>(`wake-${layer.id}-enabled`);
    const scale = element<HTMLInputElement>(`wake-${layer.id}-scale`);
    const opacity = element<HTMLInputElement>(`wake-${layer.id}-opacity`);
    enabled.checked = value.enabled;
    scale.value = String(value.scale);
    opacity.value = String(value.opacity);
    element<HTMLOutputElement>(`${scale.id}-value`).value = `${value.scale}%`;
    element<HTMLOutputElement>(`${opacity.id}-value`).value = `${value.opacity}%`;
  }
}
function captureWakeSettings() {
  for (const layer of WAKE_LAYERS) {
    wakeSettings[layer.id] = {
      enabled: element<HTMLInputElement>(`wake-${layer.id}-enabled`).checked,
      scale: element<HTMLInputElement>(`wake-${layer.id}-scale`).valueAsNumber,
      opacity: element<HTMLInputElement>(`wake-${layer.id}-opacity`).valueAsNumber,
    };
  }
  persistWakeSettings(wakeSettings);
}
renderWakeSettings();
settings.addEventListener('input', event => {
  if (event.target instanceof HTMLInputElement && event.target.id.startsWith('wake-')) captureWakeSettings();
});
function updateVignette() {
  const area = vignetteArea.valueAsNumber;
  const inner = 100 - area;
  vignette.style.setProperty('--vignette-color', vignetteColor.value);
  vignette.style.setProperty('--vignette-strength', String(vignetteStrength.valueAsNumber / 100));
  vignette.style.setProperty('--vignette-inner', `${inner}%`);
  vignette.style.setProperty('--vignette-outer', `${inner + area * vignetteSoftness.valueAsNumber / 100}%`);
  vignette.style.setProperty('--vignette-x', `${vignetteX.value}%`);
  vignette.style.setProperty('--vignette-y', `${vignetteY.value}%`);
}
for (const input of [vignetteStrength, vignetteColor, vignetteArea, vignetteSoftness, vignetteX, vignetteY]) {
  input.addEventListener('input', updateVignette);
}
updateVignette();

const dayCycle = mountDayCycle(element<HTMLFieldSetElement>('day-cycle-settings'));

const directions: Record<string, Point> = {
  KeyA: { x: -1, y: 0 }, ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  KeyW: { x: 0, y: -1 }, ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 }, ArrowDown: { x: 0, y: 1 },
};

async function start() {
  const sceneCanvas = element<HTMLCanvasElement>('scene');
  const overlay = element<HTMLCanvasElement>('overlay');
  const overlayContext = overlay.getContext('2d');
  if (!overlayContext) throw new Error('Canvas 2D недоступен');

  const renderer = new WebGLRenderer({ canvas: sceneCanvas, alpha: false, antialias: true });
  renderer.autoClear = false;
  renderer.outputColorSpace = SRGBColorSpace;
  const mapView = new MapView(WIDTH, HEIGHT);
  const clouds = createCloudPass(renderer, mountCloudSettings(element('cloud-settings')));
  const waterView = new Vector4();
  const cloudShadows = createCloudShadows();
  const cloudEnabled = element<HTMLInputElement>('cloud-shadows-enabled');
  const cloudStrength = element<HTMLInputElement>('cloud-shadows-strength');
  const cloudSmall = element<HTMLInputElement>('cloud-shadows-small');
  const cloudSpeed = element<HTMLInputElement>('cloud-shadows-speed');
  const cloudSettings: CloudShadowSettings = {
    enabled: cloudEnabled.checked,
    strength: cloudStrength.valueAsNumber / 100,
    small: cloudSmall.valueAsNumber / 100,
    speed: cloudSpeed.valueAsNumber / 100,
  };
  function updateCloudSettings() {
    cloudSettings.enabled = cloudEnabled.checked;
    cloudSettings.strength = cloudStrength.valueAsNumber / 100;
    cloudSettings.small = cloudSmall.valueAsNumber / 100;
    cloudSettings.speed = cloudSpeed.valueAsNumber / 100;
  }
  for (const control of [cloudEnabled, cloudStrength, cloudSmall, cloudSpeed]) {
    control.addEventListener('input', updateCloudSettings);
  }
  const waterSettings: WaterSettings = {
    variant: 0, strength: 1, waveScale: 1, distortion: 1, glints: 1, foam: 1, foamWidth: 1,
    foamColor: foamColor.value,
  };
  function updateWaterSettings() {
    for (const key of Object.keys(waterControls) as (keyof typeof waterControls)[]) {
      waterSettings[key] = waterControls[key].valueAsNumber / 100;
    }
    waterSettings.variant = Number(waterSelect.value) as WaterVariant;
    waterSettings.foamColor = foamColor.value;
  }
  settings.addEventListener('input', updateWaterSettings);
  updateWaterSettings();
  function fit() {
    const { clientWidth, clientHeight } = viewport;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(clientWidth, clientHeight, false);
    overlay.width = sceneCanvas.width;
    overlay.height = sceneCanvas.height;
    mapView.resize(clientWidth, clientHeight);
  }
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(viewport);

  const faunaHost = element<HTMLElement>('fauna-settings');
  const faunaLoading = createVisualFauna(ASSET_ROOT, faunaHost).catch(error => {
    faunaHost.textContent = 'Подводная фауна не загрузилась.';
    console.warn('Подводная фауна', error);
    return null;
  });
  const [spriteArt, coastImage, waterMask, boat] = await Promise.all([
    readSprites(),
    readImage('coast.png'),
    readImage('water-mask.png'),
    makeBoat(),
  ]);
  const atlas = await readTiles(renderer.capabilities.maxTextureSize, sceneCanvas.width,
    spriteArt.filter(({ sprite }) => sprite.submerged && !sprite.baked));
  const sprites = makeOverlaySprites(spriteArt.filter(({ sprite }) => !sprite.submerged));

  const coastContext = canvas2d(WIDTH, HEIGHT);
  coastContext.drawImage(coastImage, 0, 0, WIDTH, HEIGHT);
  const coast = coastContext.getImageData(0, 0, WIDTH, HEIGHT);
  const maskTexture = new Texture(waterMask);
  if (waterMask.width > renderer.capabilities.maxTextureSize) {
    const reduced = canvas2d(WIDTH, HEIGHT);
    reduced.drawImage(waterMask, 0, 0, WIDTH, HEIGHT);
    maskTexture.image = reduced.canvas;
  }
  maskTexture.minFilter = LinearFilter;
  maskTexture.generateMipmaps = false;
  maskTexture.needsUpdate = true;
  const water = createWater(atlas, maskTexture);
  const mapArt: PhaseTextures = { day: atlas, evening: atlas, night: atlas };
  async function loadPhaseArt() {
    dayCycle.setStatus('loading');
    const allocated: Texture[] = [];
    async function readPhase(phase: Exclude<Phase, 'day'>) {
      const map = await readPhaseTiles(phase, renderer.capabilities.maxTextureSize, viewport.clientWidth);
      allocated.push(map);
      const overlays = await Promise.all(sprites.map(async sprite => {
        const image = await readImage(`day-cycle/${phase}/sprites/${sprite.id}.webp`);
        return image;
      }));
      return { map, overlays };
    }
    try {
      const evening = await readPhase('evening');
      const night = await readPhase('night');
      for (const [phase, result] of [['evening', evening], ['night', night]] as const) {
        mapArt[phase] = result.map;
        sprites.forEach((sprite, index) => {
          sprite.art[phase] = pictureTexture(result.overlays[index]);
        });
      }
      dayCycle.setStatus('ready');
    } catch (error) {
      allocated.forEach(texture => texture.dispose());
      dayCycle.setStatus('error');
      console.warn('Карты времени суток', error);
    }
  }
  dayCycle.onRetry(() => { void loadPhaseArt(); });
  const fauna = await faunaLoading;
  const wakes = await makeWakeLayers(maskTexture);
  let wakeMotion = 0;

  const obstacles = sprites.map(sprite => sprite.collision.map(([x, y]) => ({ x, y })));
  const navigationMap = { width: WIDTH, height: HEIGHT, coast, obstacles };
  const collisionOverlay = prepareCollisionOverlay(coast, obstacles);
  let boatScale = sizeInput.valueAsNumber / 100;
  let navigation = new BoatNavigation(navigationMap, SPAWN, boatScale, PROJECT_Z);
  let previousWakePosition = { ...navigation.position };

  const boatScene = new Scene();
  const camera = new OrthographicCamera(-WIDTH / 2, WIDTH / 2, HEIGHT / 2, -HEIGHT / 2, 1, 3800);
  camera.position.set(0, 1100, 850);
  camera.lookAt(0, 0, 0);
  const sunlight = new DirectionalLight(0xffdfae, 2.3);
  sunlight.position.set(-5, 9, -4);
  const ambient = new HemisphereLight(0xffe6c6, 0x73999c, 1.8);
  boatScene.add(boat, sunlight, ambient);
  const lights = {
    day: { direct: 2.3, ambient: 1.8, tint: new Color(1, 1, 1), sun: new Color(0xffdfae) },
    evening: { direct: 1.2, ambient: 1.18, tint: new Color(.73, .58, .54), sun: new Color(0xffb583) },
    night: { direct: .56, ambient: .83, tint: new Color(.37, .49, .68), sun: new Color(0x9cc7ff) },
  };
  const sceneTint = new Color();
  const cloudTint = new Vector3();
  const cloudTints = {
    day: new Vector3(1, 1, 1), evening: new Vector3(.74, .62, .62), night: new Vector3(.32, .42, .61),
  };
  const effectiveShadows = { ...cloudSettings };
  const shadowFactors = { day: 1, evening: .62, night: .22 };
  let previousBlend: PhaseBlend | undefined;
  function applyTimeOfDay(blend: PhaseBlend) {
    if (previousBlend && blend.from === previousBlend.from && blend.to === previousBlend.to &&
        blend.mix === previousBlend.mix) return;
    previousBlend = blend;
    const from = lights[blend.from], to = lights[blend.to];
    sunlight.intensity = from.direct + (to.direct - from.direct) * blend.mix;
    ambient.intensity = from.ambient + (to.ambient - from.ambient) * blend.mix;
    sunlight.color.copy(from.sun).lerp(to.sun, blend.mix);
    sceneTint.copy(from.tint).lerp(to.tint, blend.mix);
    vegetation.setDaylight(sceneTint);
    cloudTint.copy(cloudTints[blend.from]).lerp(cloudTints[blend.to], blend.mix);
    for (const layer of wakes.layers) layer.material.uniforms.u_light.value.copy(sceneTint);
    for (const sprite of sprites) applyPhaseArt(sprite.uniforms, sprite.art, blend);
    water.setPhase(mapArt, blend);
  }
  const spriteScene = new Scene();
  const spriteCamera = new OrthographicCamera(0, WIDTH, HEIGHT, 0, 0.1, 50);
  spriteCamera.position.z = 10;
  spriteScene.add(...sprites.map(sprite => sprite.mesh));
  const screenPoint = (event: MouseEvent) => {
    const rect = viewport.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const vegetation = new VegetationEditor({
    panel: element<HTMLElement>('vegetation-editor'),
    toggle: element<HTMLButtonElement>('vegetation-toggle'),
    map: viewport,
    view: mapView,
    coast,
    screenPoint: event => screenPoint(event),
  });
  editorToggle.disabled = false;
  spriteScene.add(vegetation.root);

  const keys = new Set<string>();
  window.addEventListener('keydown', event => {
    if (!directions[event.code] || event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement || event.target instanceof HTMLButtonElement || (event.target instanceof Element && !!event.target.closest('.studio-panel'))) return;
    event.preventDefault();
    keys.add(event.code);
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  const zoomInput = element<HTMLInputElement>('map-zoom');
  const zoomOutput = element<HTMLOutputElement>('map-zoom-value');
  function updateZoomControl() {
    zoomInput.value = String(Math.round(mapView.zoomLevel * 100));
    zoomOutput.value = `${zoomInput.value}%`;
  }
  zoomInput.addEventListener('input', () => {
    mapView.zoomAt(zoomInput.valueAsNumber / 100 / mapView.zoomLevel,
      { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 });
    updateZoomControl();
  });
  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const delta = Math.max(-180, Math.min(180, event.deltaY * multiplier));
    mapView.zoomAt(Math.exp(-delta * (event.ctrlKey ? .009 : .003)), screenPoint(event));
    updateZoomControl();
  }, { passive: false });

  // Safari sends trackpad pinches as gesture events instead of Ctrl+wheel.
  let pinchScale = 1;
  viewport.addEventListener('gesturestart', event => {
    event.preventDefault();
    pinchScale = 1;
  }, { passive: false });
  viewport.addEventListener('gesturechange', event => {
    event.preventDefault();
    const gesture = event as MouseEvent & { scale: number };
    if (!Number.isFinite(gesture.scale) || gesture.scale <= 0) return;
    mapView.zoomAt(gesture.scale / pinchScale, screenPoint(gesture));
    updateZoomControl();
    pinchScale = gesture.scale;
  }, { passive: false });

  let pan: (Point & { pointerId: number }) | undefined;
  viewport.addEventListener('contextmenu', event => event.preventDefault());
  viewport.addEventListener('pointermove', event => {
    if (pan?.pointerId !== event.pointerId) return;
    const point = screenPoint(event);
    mapView.pan(point.x - pan.x, point.y - pan.y);
    pan = { ...point, pointerId: event.pointerId };
  });
  viewport.addEventListener('lostpointercapture', event => {
    if (pan?.pointerId !== event.pointerId) return;
    pan = undefined;
    delete viewport.dataset.panning;
  });

  let rejected: Point | undefined;
  let rejectedAt = 0;
  viewport.addEventListener('pointerdown', event => {
    if (!event.isPrimary) return;
    viewport.focus({ preventScroll: true });
    if (event.button === 1 || event.button === 2 || (event.button === 0 && event.shiftKey)) {
      event.preventDefault();
      pan = { ...screenPoint(event), pointerId: event.pointerId };
      viewport.setPointerCapture(event.pointerId);
      viewport.dataset.panning = '';
      return;
    }
    if (event.button !== 0) return;
    const point = mapView.worldPoint(screenPoint(event));
    rejected = navigation.steerTo(point) ? undefined : point;
    rejectedAt = performance.now();
  });

  sizeInput.addEventListener('input', () => {
    const requestedScale = sizeInput.valueAsNumber / 100;
    if (navigation.setScale(requestedScale)) {
      boatScale = requestedScale;
      sizeStatus.hidden = true;
      return;
    }
    sizeInput.value = String(Math.round(boatScale * 100));
    element<HTMLOutputElement>('size-value').value = `${sizeInput.value}%`;
    sizeStatus.textContent = 'Для увеличения лодки отплывите на открытую воду.';
    sizeStatus.hidden = false;
  });
  element('reset-boat').addEventListener('click', () => {
    navigation = new BoatNavigation(navigationMap, SPAWN, boatScale, PROJECT_Z);
    sizeStatus.hidden = true;
    rejected = undefined;
    wakeMotion = 0;
    previousWakePosition = { ...navigation.position };
  });
  element('reset-wake').addEventListener('click', () => {
    wakeSettings = Object.fromEntries(WAKE_LAYERS.map(layer => [layer.id, {
      enabled: true, scale: layer.scale, opacity: layer.opacity,
    }])) as WakeSettings;
    renderWakeSettings();
    persistWakeSettings(wakeSettings);
  });
  element('reset-view').addEventListener('click', () => {
    mapView.reset();
    updateZoomControl();
  });

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let lastTime = performance.now();
  let time = 0;
  let waterTime = 0;
  let previousView = '';
  document.addEventListener('visibilitychange', () => { lastTime = performance.now(); });
  void loadPhaseArt();
  function frame(now: number) {
    const elapsed = Math.max(0, (now - lastTime) / 1000);
    const dt = Math.min(.05, elapsed);
    lastTime = now;
    if (!reducedMotion.matches) {
      time += dt;
      waterTime += dt * waterSpeedInput.valueAsNumber / 100;
    }
    const blend = dayCycle.advance(elapsed, reducedMotion.matches);
    applyTimeOfDay(blend);
    Object.assign(effectiveShadows, cloudSettings);
    effectiveShadows.strength *= shadowFactors[blend.from] +
      (shadowFactors[blend.to] - shadowFactors[blend.from]) * blend.mix;
    const direction = { x: 0, y: 0 };
    for (const key of keys) {
      direction.x += directions[key].x;
      direction.y += directions[key].y;
    }
    navigation.update(dt, BOAT_SPEED * speedInput.valueAsNumber / 100,
      direction.x || direction.y ? direction : undefined);

    const { x, y } = navigation.position;
    const dx = x - previousWakePosition.x;
    const dy = y - previousWakePosition.y;
    previousWakePosition = { x, y };
    const forwardSpeed = dt > 0 ? (dx * Math.cos(navigation.heading) + dy * Math.sin(navigation.heading)) / dt : 0;
    const targetWakeMotion = Math.min(1, Math.max(0, forwardSpeed / 65));
    const wakeResponse = targetWakeMotion > wakeMotion ? .12 : .4;
    wakeMotion += (targetWakeMotion - wakeMotion) * (1 - Math.exp(-dt / wakeResponse));
    for (const layer of wakes.layers) {
      const state = wakeSettings[layer.id];
      layer.material.uniforms.u_opacity.value = state.enabled ? state.opacity / 100 : 0;
      layer.material.uniforms.u_motion.value = wakeMotion;
      layer.material.uniforms.u_frame.value = reducedMotion.matches
        ? layer.frame
        : (layer.frame + Math.floor(time * WAKE_FRAME_RATE)) % WAKE_ATLAS_FRAMES;
      const worldPerPixel = BOAT_LENGTH * 1.6 / WAKE_FRAME_WIDTH * boatScale * state.scale / 100;
      const sternX = x - Math.cos(navigation.heading) * 30 * boatScale;
      const sternY = y - Math.sin(navigation.heading) * 30 * boatScale;
      const centerX = sternX + Math.cos(navigation.heading) * (WAKE_STERN_X - WAKE_FRAME_WIDTH / 2) * worldPerPixel;
      const centerY = sternY + Math.sin(navigation.heading) * (WAKE_STERN_X - WAKE_FRAME_WIDTH / 2) * worldPerPixel;
      layer.mesh.scale.setScalar(state.scale / 100 * boatScale);
      layer.mesh.position.set(centerX, HEIGHT - centerY, 1);
      layer.mesh.rotation.z = -navigation.heading;
    }
    const projectedHeight = Math.cos(ELEVATION);
    const bob = Math.sin(time * 2.6) * 1.5 * boatScale;
    const heading = navigation.heading;
    const bowAngle = Math.atan2(-Math.cos(heading), -Math.sin(heading) / PROJECT_Z);
    boat.position.set(x - WIDTH / 2, bob, (y - HEIGHT / 2 + bob * projectedHeight) / PROJECT_Z);
    boat.rotation.set(Math.sin(time * 1.8) * .014, bowAngle, Math.cos(time * 2.15) * .024, 'YXZ');
    boat.scale.setScalar(boatScale);

    const { left, top, width, height } = mapView;
    const viewKey = `${left},${top},${width},${height}`;
    if (viewKey !== previousView) {
      camera.setViewOffset(WIDTH, HEIGHT, left, top, width, height);
      spriteCamera.setViewOffset(WIDTH, HEIGHT, left, top, width, height);
      waterView.set(left / WIDTH, top / HEIGHT, width / WIDTH, height / HEIGHT);
      previousView = viewKey;
    }
    const faunaView: [number, number, number, number] = [left, top, width, height];
    if (fauna) {
      const visible = fauna.update(dt, faunaView, sceneCanvas, reducedMotion.matches);
      water.setFauna(visible ? fauna.texture : null, fauna.refraction, fauna.waterTint);
    }
    renderer.clear();
    water.render(renderer, waterTime, waterView, waterSettings);
    for (const sprite of sprites) sprite.mesh.visible = y >= sprite.depth;
    vegetation.setBoatY(y, true);
    renderer.render(spriteScene, spriteCamera);
    renderer.render(wakes.scene, spriteCamera);
    renderer.clearDepth();
    renderer.render(boatScene, camera);
    for (const sprite of sprites) sprite.mesh.visible = y < sprite.depth;
    vegetation.setBoatY(y, false);
    renderer.render(spriteScene, spriteCamera);
    cloudShadows?.render(renderer, waterView, dt, reducedMotion.matches, effectiveShadows);
    clouds.render(now, dt, waterView, mapView.zoomLevel, reducedMotion.matches, cloudTint);

    overlayContext!.resetTransform();
    overlayContext!.clearRect(0, 0, overlay.width, overlay.height);
    fauna?.guides(overlayContext!, faunaView);
    const scaleX = overlay.width / width;
    const scaleY = overlay.height / height;
    overlayContext!.setTransform(scaleX, 0, 0, scaleY, -left * scaleX, -top * scaleY);
    if (debugInput.checked) {
      overlayContext!.drawImage(collisionOverlay, 0, 0);
      overlayContext!.strokeStyle = '#fce5b6';
      overlayContext!.lineWidth = 2;
      const [bow, ...sides] = navigation.footprint;
      overlayContext!.beginPath();
      overlayContext!.moveTo(bow.x, bow.y);
      for (const point of sides) overlayContext!.lineTo(point.x, point.y);
      overlayContext!.closePath();
      overlayContext!.stroke();
    }
    const destination = navigation.destination;
    const marker = destination ?? (now - rejectedAt < 480 ? rejected : undefined);
    if (marker) {
      overlayContext!.strokeStyle = destination ? '#f6d08c' : '#ff9d95';
      overlayContext!.lineWidth = 2.5;
      overlayContext!.beginPath();
      overlayContext!.arc(marker.x, marker.y, 9, 0, Math.PI * 2);
      overlayContext!.stroke();
    }
    requestAnimationFrame(frame);
  }
  frame(performance.now());
}

initStudioSettings(settings);
start().catch(error => {
  status.textContent = 'Гавань не загрузилась. Обновите страницу и проверьте, доступен ли WebGL.';
  status.hidden = false;
  console.error(error);
});
