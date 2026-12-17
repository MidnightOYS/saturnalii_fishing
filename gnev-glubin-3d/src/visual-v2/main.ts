import {
  CanvasTexture, Color, DirectionalLight, HemisphereLight, LinearFilter,
  Mesh, OrthographicCamera, PlaneGeometry, Scene,
  ShaderMaterial, SRGBColorSpace, Texture, Vector3, Vector4, WebGLRenderer,
} from 'three';
import { offerRetry } from './load-retry';
import { simulationSeconds } from './simulation';
import { mapResolution, pageGraphics, pixelRatio } from './graphics';
import { createCloudShadows, type CloudShadowSettings } from './cloud-shadows';
import { BoatNavigation, type Point } from './navigation';
import { harborObstacles, inletHintAt, shopPier, shopPromptAt } from './harbor-navigation';
import { createPoseidonBoat, createRowingAudio } from './poseidon-boat';
import dockWater from '../../art/visual-v2/dock-water.json';
import { createSpotJumps } from './spot-jumps';
import { createWater, type WaterSettings, type WaterVariant } from './water';
import { createStormSprites } from './storm-sprites/render';
import { mountStormSpriteSettings } from './storm-sprites/settings';
import { mountDayCycle, phases, type Phase, type PhaseBlend } from './day-cycle';
import { applyPhaseArt, phaseArtShader, phaseArtUniforms, pictureTexture, type PhaseTextures } from './phase-art';
import { MapView } from './map-view';
import { registerSettingsSection } from './settings-export';
import { DEFAULT_CAMERA_EASE, DEFAULT_MAP_ZOOM, MAX_GAMEPLAY_ZOOM, CAMERA_CLOSE_RELEASE_RANGE, readCameraEase, stepCameraZoom, updateZoomGoal } from './camera-zoom';
import { createVisualFauna } from './fauna/adapter';
import { VegetationEditor } from './vegetation';
import { vegetationCompositions } from './vegetation-compositions';
import { VegetationSprites } from './vegetation-sprites';
import { createTowerFire } from './tower-fire';
import { harborStreamTexture } from './harbor-stream';
import { mountCloudSettings } from './clouds/panel';
import { createCloudPass } from './clouds/render';
import './fauna/panel.css';
import './clouds/panel.css';
import './style.css';
import './studio.css';
import './shop-marker.css';
import { studioIcon } from './studio-icons';
import { initStudioSettings } from './studio-settings';
import { mountFishingSpotSettings } from './fishing-spots/settings';
import { mountAcousticFishingSettings } from './fishing/settings';
import { mountHarborFishing } from './fishing/harbor';
import { damagedSave, loadFishingInventory, readHarborCheckpoint, readIthacaSave, saveHarborCheckpoint, watchVoyage, writeIthacaSave } from './fishing/inventory-state';
import { mountMapPrompts } from './map-prompts';
import { mountPauseMenu, type AudioChannel, type SceneControls } from './pause-menu';
import { mountGameMenu } from './menu';
import { createSceneTransition } from './scene-transition';
import { createStorm, stormWeight } from './storm';
import { mountStormPanel } from './storm/panel';
import { mountSettingsFile } from './settings-file';
import { idle, scenePreload } from './scene-preload';
import { mountIthacaShop } from './ithaca-shop/host';
import { mountIntro } from './intro';
import { mountGameMusic, scoreTime } from './game-music';

const WIDTH = 2048;
const HEIGHT = 1152;
const TILE_WIDTH = 1920;
const TILE_HEIGHT = 1080;
const TILE_COUNT = 4;
const ASSET_ROOT = new URL('visual-v2/', document.baseURI);
const SPAWN = { x: 1035, y: 272 };
// The open channel above the arena, west of the statue.
const NEW_GAME = { x: 117, y: 103 };
const preload = scenePreload();
const BOAT_LENGTH = 62;
const PROJECT_Z = Math.sin(Math.atan2(1100, 850));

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
  const deadline = window.setTimeout(() => image.removeAttribute('src'), 45000);
  return image.decode().then(() => image).finally(() => clearTimeout(deadline));
}

function canvas2d(width: number, height: number, read = false) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: read });
  if (!context) throw new Error('Canvas 2D недоступен');
  return context;
}

async function readTiles(phase: Phase, maxTexture: number, submerged: SpriteArt[] = []) {
  const resolution = mapResolution(pageGraphics().height, maxTexture);
  const tileHeight = resolution / 2;
  const tileWidth = tileHeight * 16 / 9;
  const width = maxTexture >= 3840 ? tileWidth : tileWidth / 2;
  const height = maxTexture >= 3840 ? tileHeight : tileHeight / 2;
  const atlas = canvas2d(width * TILE_COUNT, height * TILE_COUNT);
  atlas.imageSmoothingQuality = 'high';
  // Limit simultaneous decodes to one row, especially for full-size 4K art.
  for (let row = 0; row < TILE_COUNT; row += 1) {
    await Promise.all(Array.from({ length: TILE_COUNT }, async (_, column) => {
      const master = phase === 'day' ? `tiles/${row}-${column}.png` :
        `day-cycle/${phase}/tiles/${row}-${column}.webp`;
      const image = resolution === 2160 ? await readImage(master) :
        await readImage(`adaptive/${resolution}/${phase}/${row}-${column}.webp`).catch(() => readImage(master));
      if ((image.width !== tileWidth || image.height !== tileHeight) &&
          (image.width !== TILE_WIDTH || image.height !== TILE_HEIGHT)) {
        throw new Error(`Некорректный размер участка карты ${phase} ${row}-${column}`);
      }
      atlas.drawImage(image, column * width, row * height, width, height);
    }));
  }
  const scale = atlas.canvas.width / WIDTH;
  for (const { sprite, image } of submerged) {
    atlas.drawImage(image, sprite.x * scale, sprite.y * scale, sprite.width * scale, sprite.height * scale);
  }
  const texture = new CanvasTexture(atlas.canvas);
  if (phase !== 'day') {
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
  }
  return texture;
}

interface SpriteArt {
  sprite: HarborSprite;
  image: HTMLImageElement | HTMLCanvasElement;
}

async function withMapRetry<T>(phase: Phase, load: () => Promise<T>): Promise<T> {
  const name = {day:'дня', evening:'вечера', night:'ночи'}[phase];
  for (;;) {
    try { return await load(); }
    catch (error) {
      console.warn('Карта времени суток', phase, error);
      await new Promise<void>(resolve => offerRetry('phase-retry-' + phase,
        'Не удалось загрузить карту для ' + name + '.', resolve));
    }
  }
}

function overlayFile(sprite: HarborSprite, phase: Phase) {
  return phase === 'day' || sprite.submerged ? sprite.file : `day-cycle/${phase}/sprites/${sprite.id}.webp`;
}

async function readSprites(phase: Phase) {
  const response = await fetch(new URL('sprites.json', ASSET_ROOT));
  if (!response.ok) throw new Error(`Слои гавани: HTTP ${response.status}`);
  const metadata: HarborSprite[] = await response.json();
  const spriteArt: SpriteArt[] = await Promise.all(metadata
    .filter(sprite => !(sprite.submerged && sprite.baked))
    .sort((a, b) => a.depth - b.depth)
    .map(async sprite => ({ sprite, image: await readImage(overlayFile(sprite, phase)) })));
  const spriteObstacles = metadata.filter(sprite => sprite.collision.length >= 3)
    .map(sprite => sprite.collision.map(([x, y]) => ({ x, y })));
  return { spriteArt, spriteObstacles };
}

// The original cutout includes some sea, while the tile contains the ends
// of the beams. Restore the complete painting below the animated water and
// leave only the wood and quay in the high-resolution foreground sprite.
const dockOpenings = new Path2D(Object.values(dockWater).map(points => 'M' + points + 'Z').join(' '));

function splitDock(atlas: CanvasTexture, dock: HarborSprite, image: HTMLImageElement | HTMLCanvasElement) {
  const underlay: HTMLCanvasElement = atlas.image;
  const scale = underlay.width / WIDTH;
  underlay.getContext('2d')!.drawImage(image, dock.x * scale, dock.y * scale, dock.width * scale, dock.height * scale);
  const overlay = canvas2d(image.width, image.height);
  overlay.drawImage(image, 0, 0);
  overlay.globalCompositeOperation = 'destination-out';
  overlay.fill(dockOpenings);
  return overlay.canvas;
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
const mapUi = viewport.closest('main')!;
const menuButton = element<HTMLButtonElement>('harbor-menu');
const mixer = { sound: 70, music: 50 };
const gameMusic = mountGameMusic();
function musicAt(seconds: number) {
  const phase = dayCycle.phaseAt(seconds);
  return scoreTime(phase.from, phase.secondsIntoPhase);
}
let syncMixer = () => {};
let menuVisible = true;
let launching = false;
let sceneBlocked = () => true;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const transition = createSceneTransition(reducedMotion, ASSET_ROOT);
const intro = mountIntro(ASSET_ROOT, reducedMotion, transition, () => mixer.sound / 100, () => {
  mapUi.inert = false;
  viewport.focus({ preventScroll: true });
});
const status = element<HTMLParagraphElement>('status');
const settings = element<HTMLFormElement>('settings');
const settingsToggle = element<HTMLButtonElement>('settings-toggle');
let fishing: ReturnType<typeof mountHarborFishing> | undefined;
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
// Game builds still use the map models and saved compositions, but have no Studio controls.
const studioEnabled = import.meta.env.VITE_STUDIO === '1';
element('studio-dock').hidden = !studioEnabled;
settingsToggle.disabled = !studioEnabled;
editorToggle.disabled = true;
settings.classList.add('studio-panel');
function showSettings(show: boolean, focusTab = false) {
  if (show && !editorPanel.hidden) editorToggle.click();
  settings.hidden = !show;
  settingsToggle.setAttribute('aria-expanded', String(show));
  if (show && focusTab) settings.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  if (!show) {
    settingsToggle.focus({ preventScroll: true });
  }
}
if (studioEnabled) {
  settingsToggle.insertAdjacentHTML('afterbegin', studioIcon('sliders'));
  editorToggle.insertAdjacentHTML('afterbegin', studioIcon('leaf'));
  settings.addEventListener('click', event => { if ((event.target as Element).closest('[data-studio-close]')) showSettings(false); });
  editorToggle.addEventListener('click', () => { if (!settings.hidden) showSettings(false); });
  settingsToggle.addEventListener('click', event => showSettings(settings.hidden, event.detail === 0));
  window.addEventListener('keydown', event => {
    if (sceneBlocked()) return;
    if (event.code === 'Escape' && !settings.hidden) showSettings(false);
    if (event.code === 'KeyO' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey &&
        !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLSelectElement) &&
        !(event.target instanceof HTMLTextAreaElement)) {
      showSettings(settings.hidden, true);
    }
  });
}
for (const input of settings.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
  if (input.closest('#day-cycle-settings, #storm-sprites-settings') || input.id.startsWith('camera-ease-')) continue;
  const output = element<HTMLOutputElement>(`${input.id}-value`);
  input.addEventListener('input', () => { output.value = `${input.value}%`; });
}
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
const fishingSpotSettings = mountFishingSpotSettings(element('fish-settings'));
const fishingSpotDarkness = { day: 0, evening: .45, night: 1 } as const;
const stormSpriteSettings = studioEnabled ? mountStormSpriteSettings(element<HTMLFieldSetElement>('storm-sprites-settings')) : undefined;

function mountVegetationCompositions(editor: VegetationEditor) {
  const select = element<HTMLSelectElement>('veg-map-composition');
  const status = element<HTMLElement>('veg-composition-status');
  const names = Object.keys(vegetationCompositions) as (keyof typeof vegetationCompositions)[];
  for (const id of names) select.add(new Option(vegetationCompositions[id].label, id));
  select.add(new Option('Без композиции', 'none'));

  const initial = new URL(location.href).searchParams.get('vegetation');
  select.value = initial === 'none' ? initial : names.find(name => name === initial) ?? 'groves';

  function applySelection() {
    const key = names.find(name => name === select.value);
    editor.applyComposition(key ?? 'none');
  }

  select.addEventListener('change', () => {
    applySelection();
    const url = new URL(location.href);
    url.searchParams.set('vegetation', select.value);
    history.replaceState(history.state, '', url);
  });
  return editor.ready.then(() => {
    applySelection();
    select.disabled = false;
    select.removeAttribute('aria-describedby');
    status.hidden = true;
  }).catch(error => {
    status.textContent = 'Композиции не загрузились. Обновите страницу для повторной попытки.';
    console.warn('Композиции растительности', error);
  });
}

const movementKeys = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
]);

function boatPoint(x: number, z: number): Point {
  return { x: x + WIDTH / 2, y: z * PROJECT_Z + HEIGHT / 2 };
}

function boatPose(point: Point, heading = 0) {
  const angle = Math.atan2(Math.sin(heading) / PROJECT_Z, Math.cos(heading));
  return { x: point.x - WIDTH / 2, z: (point.y - HEIGHT / 2) / PROJECT_Z, angle };
}

async function start(initialTime: number) {
  const initialPhase = dayCycle.phaseAt(initialTime).from;
  const sceneCanvas = element<HTMLCanvasElement>('scene');
  const overlay = element<HTMLCanvasElement>('overlay');
  const overlayContext = overlay.getContext('2d');
  if (!overlayContext) throw new Error('Canvas 2D недоступен');

  const renderer = new WebGLRenderer({ canvas: sceneCanvas, alpha: false, antialias: true });
  renderer.autoClear = false;
  renderer.outputColorSpace = SRGBColorSpace;
  const mapView = new MapView(WIDTH, HEIGHT);
  const initialZoom = studioEnabled ? DEFAULT_MAP_ZOOM : MAX_GAMEPLAY_ZOOM;
  mapView.setZoom(initialZoom);
  const clouds = createCloudPass(renderer, cloudPanel);
  registerSettingsSection('clouds', () => cloudPanel.value, value => cloudPanel.apply(value));
  const waterView = new Vector4();
  const cloudShadows = createCloudShadows();
  // Link the expensive day programs during I/O. Waiting for the first draw
  // otherwise stalls video decoding on a cold driver shader cache.
  const programs: Promise<unknown>[] = [];
  if (renderer.extensions.has('KHR_parallel_shader_compile')) {
    if (cloudPanel.value.fogEnabled) programs.push(clouds.prepareFog());
    if (cloudShadows) programs.push(cloudShadows.prepare(renderer));
  }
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
  for (const control of [waterSelect, foamColor, ...Object.values(waterControls)]) {
    control.addEventListener('input', updateWaterSettings);
  }
  updateWaterSettings();
  let storm: ReturnType<typeof createStorm> | undefined;
  let pendingFit = false;
  function fit() {
    // Resizing clears the WebGL buffer. Keep the last painted frame during pause.
    if (document.querySelector('#pause-menu[open]')) { pendingFit = true; return; }
    pendingFit = false;
    const { clientWidth, clientHeight } = viewport;
    const ratio = pixelRatio(clientWidth, clientHeight, window.devicePixelRatio, pageGraphics().height);
    renderer.setPixelRatio(ratio);
    renderer.setSize(clientWidth, clientHeight, false);
    overlay.width = sceneCanvas.width;
    overlay.height = sceneCanvas.height;
    mapView.resize(clientWidth, clientHeight);
    storm?.resize(clientWidth, clientHeight, ratio);
  }
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(viewport);

  mapView.centerOn(SPAWN);

  const faunaHost = element<HTMLElement>('fauna-settings');
  const faunaLoading = createVisualFauna(ASSET_ROOT, faunaHost).catch(error => {
    faunaHost.textContent = 'Подводная фауна не загрузилась.';
    console.warn('Подводная фауна', error);
    return null;
  });
  const [{ spriteArt, spriteObstacles, atlas }, coastImage, waterMask, inventory] = await Promise.all([
    withMapRetry(initialPhase, async () => {
      const { spriteArt, spriteObstacles } = await readSprites(initialPhase);
      const submerged = initialPhase === 'day' ? spriteArt.filter(({sprite}) => sprite.submerged) : [];
      const atlas = await readTiles(initialPhase, renderer.capabilities.maxTextureSize, submerged);
      const dock = spriteArt.find(item => item.sprite.id === 'dock');
      if (dock) dock.image = splitDock(atlas, dock.sprite, dock.image);
      return { spriteArt, spriteObstacles, atlas };
    }),
    readImage('coast.png'),
    readImage('water-mask.png?v=dock-2'),
    loadFishingInventory(ASSET_ROOT),
  ]);
  const sprites = makeOverlaySprites(spriteArt.filter(({ sprite }) => !sprite.submerged));
  const bridge = sprites.find(sprite => sprite.id === 'stone-bridge');
  let towerFire: ReturnType<typeof createTowerFire> | undefined;
  if (bridge) {
    try {
      const images = Object.fromEntries(await Promise.all(phases.map(async phase => [
        phase, await readImage(`day-cycle/${phase}/sprites/tower-fire.webp`),
      ]))) as Record<Phase, HTMLImageElement>;
      towerFire = createTowerFire(images, HEIGHT);
      towerFire.mesh.position.sub(bridge.mesh.position);
      towerFire.mesh.renderOrder = bridge.mesh.renderOrder + .1;
      bridge.mesh.add(towerFire.mesh);
    } catch (error) {
      console.warn('Огонь башни', error);
    }
  }

  const coastContext = canvas2d(WIDTH, HEIGHT, true);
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
  if (renderer.extensions.has('KHR_parallel_shader_compile')) programs.push(water.prepare(renderer));
  const harborStreamReady = readImage('sprites/harbor-stream.webp')
    .then(image => water.setHarborStream(harborStreamTexture(image, renderer.capabilities)))
    .catch(error => console.warn('Каскад гавани', error));
  let stormSprites: Awaited<ReturnType<typeof createStormSprites>> | undefined;
  let stormSpritesReady: Promise<void> | undefined;
  // The storm is an editor preview only. No canvases, shaders, downloads
  // or per-frame weather passes on the player map, even with old presets.
  if (studioEnabled && stormSpriteSettings && stormPanel) {
    stormSpriteSettings.setStatus('Загружаем спрайты волн…');
    stormSpritesReady = createStormSprites(ASSET_ROOT, maskTexture, renderer.capabilities.maxTextureSize).then(pass => {
      stormSprites = pass;
      stormSpriteSettings.setStatus('');
    }).catch(error => {
      stormSpriteSettings.setStatus('Спрайты волн не загрузились. Обновите страницу для повторной попытки.');
      console.warn('Спрайты волн', error);
    });
    storm = createStorm(maskTexture, overlay, stormPanel.values);
    storm.resize(viewport.clientWidth, viewport.clientHeight, renderer.getPixelRatio());
    stormPanel.onTest(storm.preview);
  }
  const mapArt: PhaseTextures = { day: atlas, evening: atlas, night: atlas };
  const installed = new Set<Phase>([initialPhase]);
  const loading = new Map<Phase, Promise<void>>();
  function preparePhase(phase: Phase) {
    if (installed.has(phase)) return Promise.resolve();
    const current = loading.get(phase);
    if (current) return current;
    const pending = withMapRetry(phase, async () => {
      const submerged = phase === 'day' ? spriteArt.filter(({sprite}) => sprite.submerged) : [];
      const map = await readTiles(phase, renderer.capabilities.maxTextureSize, submerged);
      try {
        const [overlays] = await Promise.all([
          Promise.all(sprites.map(sprite => readImage(overlayFile(sprite, phase)))),
          vegetationSprites.prepare(phase),
        ]);
        // Publish the full phase together. A failed layer must never show a mixed map.
        mapArt[phase] = map;
        sprites.forEach((sprite, i) => {
          const image = sprite.id === 'dock' ? splitDock(map, sprite, overlays[i]) : overlays[i];
          sprite.art[phase] = pictureTexture(image);
        });
        installed.add(phase);
        previousBlend = undefined;
      } catch (error) {
        map.dispose();
        throw error;
      }
    }).finally(() => loading.delete(phase));
    loading.set(phase, pending);
    return pending;
  }
  async function prepareClock(seconds: number) {
    const plan = dayCycle.phaseAt(seconds);
    await preparePhase(plan.from);
    if (plan.remaining <= plan.transition + 2) await preparePhase(plan.to);
  }
  const obstacles = [...harborObstacles, ...spriteObstacles];
  const navigationMap = { width: WIDTH, height: HEIGHT, coast, obstacles };
  let collisionOverlay: HTMLCanvasElement | undefined;
  let boatScale = sizeInput.valueAsNumber / 100;
  let navigation: BoatNavigation;
  let audioContext: AudioContext | undefined;
  let effectsGain: GainNode | undefined;
  let rowingAudio: ReturnType<typeof createRowingAudio> | undefined;
  let rowingLoad: Promise<void> | undefined;
  let moonCue: AudioBuffer | undefined;
  function playMoonCue() {
    const output = effectsGain;
    if (!moonCue || !output || output.context.state !== 'running' || !output.gain.value || document.hidden) return;
    const source = output.context.createBufferSource();
    const level = output.context.createGain();
    level.gain.value = .62;
    source.buffer = moonCue;
    source.connect(level).connect(output);
    source.onended = () => { source.disconnect(); level.disconnect(); };
    source.start();
  }

  function enableEffects() {
    if (!window.AudioContext) return;
    if (!audioContext) {
      audioContext = new AudioContext();
      effectsGain = audioContext.createGain();
      effectsGain.gain.value = mixer.sound / 100;
      effectsGain.connect(audioContext.destination);
      // Decode once off the critical path. Never play a delayed cue on restore.
      const ctx = audioContext;
      void fetch(new URL('fish-counter/moonlit.m4a', ASSET_ROOT), { priority: 'low' })
        .then(async response => {
          if (response.ok) moonCue = await ctx.decodeAudioData(await response.arrayBuffer());
        }).catch(() => { /* An optional effect must not block a catch. */ });
    }
    if (audioContext.state === 'suspended') void audioContext.resume().catch(() => {});
  }
  function enableRowingAudio() {
    enableEffects();
    if (!audioContext || !effectsGain) return;
    rowingAudio ??= createRowingAudio(audioContext, effectsGain);
    rowingLoad ??= rowingAudio?.load().catch(error => {
      rowingLoad = undefined;
      console.warn('Звук гребли', error);
    });
  }

  const boat = createPoseidonBoat({
    length: BOAT_LENGTH,
    initial: boatPose(SPAWN),
    canOccupy: (x, z, angle) => navigation.canManeuver(
      boatPoint(x, z), Math.atan2(Math.sin(angle) * PROJECT_Z, Math.cos(angle)),
    ),
    isWater: (x, z) => navigation?.isWater(boatPoint(x, z)) ?? true,
    waterClearance: (x, z) => navigation?.waterClearance(boatPoint(x, z)) ?? Infinity,
    waterMask: { texture: maskTexture, width: WIDTH, height: HEIGHT, projectZ: PROJECT_Z },
    onOarStroke: speed => { if (mixer.sound) rowingAudio?.playOarStroke(speed); },
  });
  const [fauna] = await Promise.all([faunaLoading, boat.ready]);
  navigation = new BoatNavigation(navigationMap, SPAWN, boatScale, PROJECT_Z, boat.hullOutline);
  boat.reset(boatPose(navigation.position));
  mapView.centerOn(navigation.position);

  const boatScene = new Scene();
  const wakeScene = new Scene();
  const camera = new OrthographicCamera(-WIDTH / 2, WIDTH / 2, HEIGHT / 2, -HEIGHT / 2, 1, 3800);
  camera.position.set(0, 1100, 850);
  camera.lookAt(0, 0, 0);
  const sunlight = new DirectionalLight(0xffdfae, 2.3);
  sunlight.position.set(-5, 9, -4);
  const ambient = new HemisphereLight(0xffe6c6, 0x73999c, 1.8);
  boatScene.add(boat.crew, sunlight, ambient);
  wakeScene.add(boat.water);
  const lights = {
    day: { direct: 2.3, ambient: 1.8, tint: new Color(1, 1, 1), sun: new Color(0xffdfae) },
    evening: { direct: 1.2, ambient: 1.18, tint: new Color(.73, .58, .54), sun: new Color(0xffb583) },
    night: { direct: .56, ambient: .83, tint: new Color(.37, .49, .68), sun: new Color(0x9cc7ff) },
  };
  const sceneTint = new Color();
  const spotJumps = createSpotJumps(ASSET_ROOT, sceneTint, () => effectsGain);
  // The wood's fill reads the same mutable phase colour as the map.
  // Crew loading has already resolved; bind once, no new clock or per-frame traversal.
  boat.crew.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material.userData.ithacaTint) material.userData.ithacaTint.value = sceneTint;
    }
  });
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
    if (sceneCanvas.dataset.phase !== blend.from) sceneCanvas.dataset.phase = blend.from;
    const from = lights[blend.from], to = lights[blend.to];
    sunlight.intensity = from.direct + (to.direct - from.direct) * blend.mix;
    ambient.intensity = from.ambient + (to.ambient - from.ambient) * blend.mix;
    sunlight.color.copy(from.sun).lerp(to.sun, blend.mix);
    sceneTint.copy(from.tint).lerp(to.tint, blend.mix);
    vegetation.setDaylight(sceneTint);
    cloudTint.copy(cloudTints[blend.from]).lerp(cloudTints[blend.to], blend.mix);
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
  const vegetationSprites = new VegetationSprites(HEIGHT, renderer.capabilities.maxTextureSize, initialPhase);
  const vegetation = new VegetationEditor({
    panel: element<HTMLElement>('vegetation-editor'),
    toggle: element<HTMLButtonElement>('vegetation-toggle'),
    map: viewport,
    view: mapView,
    coast,
    screenPoint: event => screenPoint(event),
    sprites: vegetationSprites,
  });
  spriteScene.add(vegetation.root, vegetationSprites.root);
  const vegetationReady = mountVegetationCompositions(vegetation).then(() => { editorToggle.disabled = !studioEnabled; });

  let shopHost: ReturnType<typeof mountIthacaShop> | undefined;
  let gameTime: PhaseBlend = { from: 'day', to: 'day', mix: 0 };
  let gameStarted = false;
  let firstFramePending = false;
  let nextSave = 0;
  function syncMapInput() {
    const blocked = menuVisible || intro.active || pause.paused || !!shopHost?.open || !!fishing?.open;
    if (mapUi.inert !== blocked) mapUi.inert = blocked;
  }
  sceneBlocked = () => mapUi.inert || transition.active || exitingToMenu;
  const keys = new Set<string>();
  function boatControlsBlocked() {
    return sceneBlocked() || !settings.hidden ||
      !editorPanel.hidden || document.hidden;
  }
  function isBoatKey(event: KeyboardEvent) {
    if (event.defaultPrevented || boatControlsBlocked() || event.altKey || event.ctrlKey || event.metaKey) return false;
    const target = event.target instanceof Element ? event.target : null;
    if (movementKeys.has(event.code) && target?.closest('#fishing-cast, #ithaca-shop-trigger')) return true;
    return !target?.closest('input, textarea, select, button, a, [contenteditable], [role="tab"], .studio-panel');
  }
  window.addEventListener('keydown', event => {
    if (!movementKeys.has(event.code) || !isBoatKey(event)) return;
    event.preventDefault();
    keys.add(event.code);
    enableRowingAudio();
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => {
    keys.clear();
  });

  const zoomInput = element<HTMLInputElement>('map-zoom');
  const zoomOutput = element<HTMLOutputElement>('map-zoom-value');
  const easeEnabled = element<HTMLInputElement>('camera-ease-enabled');
  const easeKey = 'gd.visual-v2.camera-ease.v1';
  let ease = { ...DEFAULT_CAMERA_EASE };
  try { ease = readCameraEase(JSON.parse(localStorage.getItem(easeKey) || 'null')); }
  catch { /* Defaults also work when storage is disabled or corrupt. */ }
  registerSettingsSection('cameraEasing', () => ({ ...ease }), value => {
    ease = readCameraEase(value);
    syncEaseUI();
    persistEase();
    if (!ease.enabled || ease.delay === 0 || reducedMotion.matches) applyGoalImmediately();
  });
  easeEnabled.checked = ease.enabled;
  const useCrownInput = element<HTMLInputElement>('camera-ease-use-crown');
  useCrownInput.checked = ease.useCrownThreshold;
  const easeFields = [['camera-ease-delay','delay'],['camera-ease-release-duration','releaseDuration'],['camera-ease-resistance','resistance'],['camera-ease-close-start','closeStart'],['camera-ease-close-release','closeRelease'],['camera-ease-open-start','openStart']] as const;
  function syncEaseUI() {
    const release = element<HTMLInputElement>('camera-ease-close-release');
    release.min = String(Math.max(CAMERA_CLOSE_RELEASE_RANGE[0], ease.closeStart + 1));
    for (const [id,key] of easeFields) {
      const input = element<HTMLInputElement>(id);
      input.value = String(ease[key]);
      element<HTMLOutputElement>(id+'-value').value = `${ease[key]}${key === 'delay' || key === 'releaseDuration' ? ' мс' : '%'}`;
    }
    easeEnabled.checked = ease.enabled;
    useCrownInput.checked = ease.useCrownThreshold;
    const active = ease.enabled && !reducedMotion.matches;
    const edge = active && ease.delay > 0 && ease.resistance > 0;
    for (const [id,key] of easeFields) {
      const input = element<HTMLInputElement>(id);
      input.disabled = key === 'delay' ? !active : key === 'resistance' ? !active || !ease.delay : !edge || (key === 'openStart' && ease.useCrownThreshold);
      const exact = input.closest('.ss-field')?.querySelector<HTMLInputElement>('.ss-exact');
      if (exact) exact.disabled = input.disabled;
    }
    useCrownInput.disabled = !edge;
    const exact = release.closest('.ss-field')?.querySelector<HTMLInputElement>('.ss-exact');
    if (exact) exact.title = `Точное значение: ${release.min}–${release.max}%`;
    const help = element('camera-ease-hint');
    if (reducedMotion.matches) help.textContent = 'Системное сокращение движения включено: масштаб меняется сразу.';
    else if (!active || ease.delay === 0) help.textContent = 'Масштаб меняется сразу. Для плавного перехода включи инерцию и задай плавность больше 0 мс.';
    else if (!edge) help.textContent = 'Сопротивление выключено. Масштаб меняется плавно, но без ускорения у предела.';
    else help.textContent = `При прокрутке камера сначала замедляется, затем доходит до 100% или ${Math.round(MAX_GAMEPLAY_ZOOM * 100)}%. ${ease.useCrownThreshold ? 'При отдалении порог берётся из настройки облаков «Скрыть при зуме», в пределах 105–180%.' : 'При отдалении используется ручной порог.'} Ползунок «Масштаб карты» меняет масштаб сразу.`;
  }
  syncEaseUI();
  function persistEase() { try { localStorage.setItem(easeKey, JSON.stringify(ease)); } catch { /* Settings still work for this session. */ } }
  easeFields.forEach(([id]) => element<HTMLInputElement>(id).addEventListener('input', persistValues));
  easeEnabled.addEventListener('change', persistValues);
  useCrownInput.addEventListener('change', persistValues);
  function persistValues() {
    ease.enabled = easeEnabled.checked;
    for (const [id,key] of easeFields) ease[key] = element<HTMLInputElement>(id).valueAsNumber;
    ease.useCrownThreshold = useCrownInput.checked;
    ease.closeRelease = Math.max(ease.closeStart + 1, ease.closeRelease);
    syncEaseUI();
    persistEase();
    if (!ease.enabled || ease.delay === 0 || reducedMotion.matches) applyGoalImmediately();
  }
  element('camera-ease-reset').addEventListener('click', () => {
    ease = { ...DEFAULT_CAMERA_EASE };
    syncEaseUI();
    persistValues();
  });
  let zoomGoal = mapView.zoomLevel;
  let inputDirection = 0;
  let pendingReverse = 0;
  function zoomToBoat(level: number) {
    mapView.setZoom(level);
    mapView.centerOn(navigation.position);
  }
  function applyGoalImmediately() {
    zoomToBoat(zoomGoal);
    updateZoomControl();
  }
  function queueZoom(factor: number) {
    const updated = updateZoomGoal(zoomGoal, mapView.zoomLevel, factor, inputDirection, pendingReverse);
    zoomGoal = updated.goal;
    inputDirection = updated.direction;
    pendingReverse = updated.pendingReverse;
    if (updated.accepted && (!ease.enabled || ease.delay === 0 || reducedMotion.matches)) applyGoalImmediately();
  }
  function updateZoomControl() {
    const value = String(Math.round(mapView.zoomLevel * 100));
    if (zoomInput.value !== value) zoomInput.value = value;
    if (zoomOutput.value !== `${value}%`) zoomOutput.value = `${value}%`;
  }
  updateZoomControl();
  zoomInput.disabled = !studioEnabled;
  if (studioEnabled) zoomInput.addEventListener('input', () => {
    zoomGoal = zoomInput.valueAsNumber / 100;
    inputDirection = 0;
    pendingReverse = 0;
    applyGoalImmediately();
  });

  // Map gestures never steer. Zoom controls are available only in the Studio build.
  const touchPointers = new Map<number, Point>();
  const touchDistance = () => {
    const [a, b] = Array.from(touchPointers.values());
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    if (!studioEnabled) return;
    const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const delta = Math.max(-180, Math.min(180, event.deltaY * multiplier));
    if (delta) queueZoom(Math.exp(-delta * (event.ctrlKey ? .009 : .003)));
  }, { passive: false });

  // Desktop Safari sends trackpad pinches as gesture events instead of Ctrl+wheel.
  let pinchScale = 1;
  viewport.addEventListener('gesturestart', event => {
    event.preventDefault();
    pinchScale = 1;
  }, { passive: false });
  viewport.addEventListener('gesturechange', event => {
    event.preventDefault();
    if (!studioEnabled || touchPointers.size) return;
    const { scale } = event as Event & { scale: number };
    if (!Number.isFinite(scale) || scale <= 0) return;
    if (scale !== pinchScale) queueZoom(scale / pinchScale);
    pinchScale = scale;
  }, { passive: false });

  viewport.addEventListener('contextmenu', event => event.preventDefault());
  if (studioEnabled) {
    viewport.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch' || (event.target instanceof Element && event.target.closest('button'))) return;
      touchPointers.set(event.pointerId, screenPoint(event));
      viewport.setPointerCapture(event.pointerId);
    });
    viewport.addEventListener('pointermove', event => {
      if (!touchPointers.has(event.pointerId)) return;
      const previous = touchDistance();
      touchPointers.set(event.pointerId, screenPoint(event));
      const next = touchDistance();
      if (previous > 4 && next > 4 && Math.abs(next - previous) > .3) queueZoom(next / previous);
    });
    const endTouch = (event: PointerEvent) => touchPointers.delete(event.pointerId);
    viewport.addEventListener('pointerup', endTouch);
    viewport.addEventListener('pointercancel', endTouch);
    viewport.addEventListener('lostpointercapture', endTouch);
  }

  const shopTrigger = element<HTMLButtonElement>('ithaca-shop-trigger');
  const clearSceneInput = () => {
    spotJumps.pause();
    keys.clear();
    boat.stop();
    touchPointers.clear();
  };
  let exitingToMenu = false;
  const controls = (): SceneControls => ({ paused: pause.paused, ...mixer });
  function syncControls() {
    shopHost?.setControls(controls());
    fishing?.setControls(controls());
  }
  function canPause() {
    return gameStarted && !menuVisible && !intro.active && !transition.active && !exitingToMenu && !fishing?.screening
      && settings.hidden && editorPanel.hidden;
  }
  const pause = mountPauseMenu({
    canOpen: canPause,
    getTime: () => gameTime,
    onPause(paused) {
      keys.clear();
      if (paused) {
        gameMusic.pause();
        persistProgress();
      }
      syncControls();
      if (!paused) {
        if (pendingFit) fit();
        syncMapInput();
        if (!fishing?.open && !shopHost?.open) viewport.focus({ preventScroll: true });
      }
    },
    onAudio(channel, level) {
      mixer[channel] = level;
      syncMixer();
      menu.setAudio(channel, level);
    },
    onExit: () => { void exitToMenu(); },
  });
  const menuBridge = { open: pause.open, controls };
  syncMixer = () => {
    if (effectsGain) effectsGain.gain.value = mixer.sound / 100;
    gameMusic.setVolume(mixer.music);
    gameMusic.setSound(mixer.sound);
    pause.setAudio('music', mixer.music);
    pause.setAudio('sound', mixer.sound);
    syncControls();
  };
  syncMixer();
  shopHost = mountIthacaShop(shopTrigger, ASSET_ROOT, transition, () => gameTime, clearSceneInput, menuBridge, preload);
  let firstCasts: number | undefined;
  let nightSeen = false;
  let firstOuting = false;
  const harborFishing = mountHarborFishing({
    preload,
    host: element('harbor-fishing'),
    bridge: menuBridge,
    assetRoot: ASSET_ROOT,
    width: WIDTH,
    height: HEIGHT,
    settings: acousticFishingSettings,
    transition,
    getTime: () => gameTime,
    onReeling: gameMusic.setReeling,
    onState(state, progress) {
      const firstCast = firstCasts === 0 && !!progress.firstCasts;
      const casts = progress.firstCasts;
      if (firstCasts !== undefined && casts !== undefined) firstCasts = Math.max(firstCasts, casts);
      if (firstCast && !pause.paused && dayCycle.ticking) gameMusic.playAt(musicAt(dayCycle.elapsed));
      // Only a night spent at a fishing spot counts for the shared Shift tutorial.
      nightSeen ||= progress.nightSeen;
      // Debit happens on cast. Wait for the result, including basket placement, then check only once.
      if (firstOuting && firstCasts && progress.idle && !state.items.some(item => item.kind.startsWith('bait-'))) {
        firstOuting = false;
        if (!nightSeen && !pause.paused && !harborFishing.nightPending && dayCycle.finishShortDusk()) {
          gameMusic.playAt(musicAt(dayCycle.elapsed), true);
        }
      }
      const firstMoon = state.moonSecured && !moonCaught;
      writeIthacaSave(state, checkpoint());
      if (firstMoon && moonCaught) playMoonCue();
    },
    async onDeath() {
      gameMusic.stop();
      gameMusic.prepare('harbour');
      resetRun();
      // A voyage resumed at night may not have loaded the daylight map yet.
      await prepareClock(0);
      status.textContent = 'Одиссей погиб. Начался новый поход.';
      status.hidden = false;
      clearTimeout(deathNotice);
      deathNotice = window.setTimeout(() => { status.hidden = true; }, 7000);
    },
    onBegin(practice) {
      shopHost?.releasePreparedFrame();
      firstOuting = !practice && firstCasts === 0;
      if (practice && !settings.hidden) showSettings(false);
      clearSceneInput();
    },
  });
  fishing = harborFishing;
  let liveFishingSpots = acousticFishingSettings.value.liveSpots;
  if (liveFishingSpots) water.setFishingSpots(harborFishing.spots, WIDTH, HEIGHT);
  const prompts = mountMapPrompts(
    shopTrigger, element('harbor-fishing'), element('harbor-passage-hint'), boatControlsBlocked,
  );
  for (const name of ['pointerdown', 'pointerup', 'pointercancel', 'click', 'lostpointercapture']) {
    shopTrigger.addEventListener(name, event => event.stopPropagation());
  }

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
  function placeBoat(position: Point, facing?: Point) {
    clearSceneInput();
    const heading = facing ? Math.atan2(facing.y - position.y, facing.x - position.x) : 0;
    navigation.reset(position, heading);
    boat.reset(boatPose(navigation.position, heading));
    sizeStatus.hidden = true;
    mapView.centerOn(navigation.position);
  }
  element('reset-boat').addEventListener('click', () => placeBoat(SPAWN));

  function checkpoint() {
    return { ...navigation.position, time: dayCycle.elapsed, firstCasts, nightSeen };
  }
  function persistProgress() {
    if (gameStarted) saveHarborCheckpoint(checkpoint());
  }
  window.addEventListener('pagehide', persistProgress);
  // Start watching after choosing a voyage so menu preloading does not fetch an old outfit.
  const counter = element('fish-counter');
  let moonCaught = false;
  function showMoon(caught: boolean) {
    moonCaught = caught;
    counter.dataset.moon = caught ? 'caught' : 'empty';
  }
  let stopWatchingVoyage: (() => void) | undefined;
  let deathNotice = 0;
  function resetRun() {
    enableEffects();
    clearTimeout(deathNotice);
    status.hidden = true;
    if (!settings.hidden) showSettings(false);
    if (!editorPanel.hidden) editorToggle.click();
    zoomGoal = initialZoom;
    inputDirection = 0;
    pendingReverse = 0;
    placeBoat(NEW_GAME, shopPier);
    applyGoalImmediately();
    firstCasts = 0;
    nightSeen = false;
    firstOuting = false;
    dayCycle.restoreTime(0, true);
    gameTime = dayCycle.advance(0, reducedMotion.matches);
    gameStarted = true;
    transition.prepare(gameTime.from);
    inventory.startRun(checkpoint());
    stopWatchingVoyage ??= watchVoyage(boat.setDogCloak, showMoon);
    firstFramePending = intro.active;
    acousticFishingSettings.syncEquipment();
  }
  function restoreRun() {
    enableEffects();
    const save = readHarborCheckpoint();
    if (save && save.x < WIDTH && save.y < HEIGHT) placeBoat(save);
    firstCasts = save?.firstCasts;
    nightSeen = save?.nightSeen === true;
    dayCycle.restoreTime(save?.time ?? 0);
    gameTime = dayCycle.advance(0, reducedMotion.matches);
    gameStarted = true;
    persistProgress();
    stopWatchingVoyage ??= watchVoyage(boat.setDogCloak, showMoon);
    acousticFishingSettings.syncEquipment();
  }
  async function exitToMenu() {
    if (exitingToMenu || transition.active) return;
    exitingToMenu = true;
    try {
      // Let the active scene settle its inventory before returning to the main menu.
      if (shopHost?.open && !await shopHost.leave()) return;
      if (harborFishing.open && !await harborFishing.leave()) return;
      clearSceneInput();
      persistProgress();
      gameMusic.stop();
      stopWatchingVoyage?.();
      stopWatchingVoyage = undefined;
      void boat.setDogCloak(false);
      menuVisible = true;
      preload.approach();
      syncMapInput();
      menu.show();
    } finally { exitingToMenu = false; }
  }
  element('reset-view').addEventListener('click', () => {
    zoomGoal = initialZoom;
    inputDirection = 0;
    pendingReverse = 0;
    applyGoalImmediately();
  });

  let lastMotionPreference = reducedMotion.matches;
  function syncMotionPreference() {
    if (reducedMotion.matches === lastMotionPreference) return;
    lastMotionPreference = reducedMotion.matches;
    syncEaseUI();
    if (lastMotionPreference) applyGoalImmediately();
  }
  reducedMotion.addEventListener('change', syncMotionPreference);
  let lastTime = performance.now();
  let time = 0;
  let waterTime = 0;
  let previousView = '';
  let wasBoatBlocked = true;
  const warmShop = () => {
    if (!harborFishing.open) shopHost?.prepare();
  };
  document.addEventListener('visibilitychange', () => {
    lastTime = performance.now();
    if (document.hidden) {
      gameMusic.pause();
      clearSceneInput();
      persistProgress();
    }
  });
  // In the game the next phase streams ahead of the blend. Studio allows arbitrary scrubbing.
  async function startClock() {
    await vegetationSprites.ready.catch(() => {});
    await prepareClock(initialTime);
    if (studioEnabled) for (const phase of phases) await preparePhase(phase);
    dayCycle.setStatus('ready');
  }
  const phaseArtReady = startClock();
  if (renderer.extensions.has('KHR_parallel_shader_compile')) {
    programs.push(renderer.compileAsync(boatScene, camera), renderer.compileAsync(wakeScene, camera),
      renderer.compileAsync(spriteScene, spriteCamera));
  }
  function frame(now: number) {
    // Some hosts defer the change event even though MediaQueryList.matches is already current.
    syncMotionPreference();
    const elapsed = simulationSeconds((now - lastTime) / 1000, document.hidden);
    const dt = Math.min(.05, elapsed);
    lastTime = now;
    syncMapInput();
    const showPause = canPause();
    if (menuButton.hidden === showPause) {
      menuButton.hidden = !showPause;
      counter.hidden = !showPause;
    }
    if (sceneBlocked() || document.hidden || reducedMotion.matches || !liveFishingSpots) spotJumps.pause();
    if (pause.paused || harborFishing.screening) {
      if (harborFishing.screening) gameMusic.pause();
      requestAnimationFrame(frame);
      return;
    }
    // Exploring either bay, visiting the shop or opening the deck cannot spend the first day.
    const running = gameStarted && !menuVisible && !intro.active && firstCasts !== 0;
    const plan = dayCycle.phaseAt(dayCycle.elapsed);
    if (gameStarted && !menuVisible && !intro.active) {
      if (!installed.has(plan.from)) void preparePhase(plan.from);
      if (plan.remaining <= 60 && !installed.has(plan.to)) void preparePhase(plan.to);
    }
    // Do not start a wave if its background download still needs a retry.
    const waiting = (plan.to === 'night' && plan.remaining <= 11 && harborFishing.nightPending)
      || !installed.has(plan.from)
      || (plan.remaining <= plan.transition + 1.5 && !installed.has(plan.to));
    const blend = waiting ? gameTime : dayCycle.advance(running ? elapsed : 0, reducedMotion.matches);
    const audible = gameStarted && !menuVisible && (!intro.active || intro.revealing);
    if (audible && !document.hidden && !waiting && dayCycle.ticking) {
      gameMusic.setShop(!!shopHost?.open);
      gameMusic.playAt(firstCasts === 0 ? 'harbour' : musicAt(dayCycle.elapsed));
    } else gameMusic.pause();
    if (blend.from !== gameTime.from) transition.prepare(blend.from);
    gameTime = blend;
    harborFishing.updateTime(blend);
    shopHost?.updateTime(blend);
    if (gameStarted && !menuVisible && !intro.active && now >= nextSave) {
      persistProgress();
      nextSave = now + 1500;
    }
    // Warm up one real frame after the reset, then let the video decoder
    // have the GPU until the daytime cloud banks start to lift.
    if (menuVisible || shopHost?.open || harborFishing.visible || intro.deferRendering(firstFramePending)) {
      cloudTint.copy(cloudTints[blend.from]).lerp(cloudTints[blend.to], blend.mix);
      requestAnimationFrame(frame);
      return;
    }
    if (ease.enabled && !reducedMotion.matches && ease.delay > 0 && Math.abs(mapView.zoomLevel - zoomGoal) > .0005) {
      const current = mapView.zoomLevel;
      const next = stepCameraZoom(current, zoomGoal, elapsed, ease, cloudPanel.value.crownHideZoom);
      zoomToBoat(next);
      if (next !== current) updateZoomControl();
    } else if (mapView.zoomLevel !== zoomGoal) {
      applyGoalImmediately();
    }
    if (!reducedMotion.matches) {
      time += dt;
      waterTime += dt * waterSpeedInput.valueAsNumber / 100;
    }
    applyTimeOfDay(blend);
    vegetationSprites.root.visible = vegetation.showPlants;
    vegetationSprites.update(time, blend, reducedMotion.matches);
    towerFire?.update(now / 1000, blend, reducedMotion.matches);
    water.updateHarborStream(now / 1000, reducedMotion.matches);
    if (studioEnabled) {
      storm?.update(dt, blend, reducedMotion.matches);
      stormPanel?.setNight(stormWeight(blend) > .05);
    }
    Object.assign(effectiveShadows, cloudSettings);
    effectiveShadows.strength *= shadowFactors[blend.from] +
      (shadowFactors[blend.to] - shadowFactors[blend.from]) * blend.mix;
    const blocked = boatControlsBlocked();
    const held = (letter: string, arrow: string) => Number(keys.has(letter) || keys.has(arrow));
    const direction = {
      x: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
      y: held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp'),
    };
    const speedMultiplier = speedInput.valueAsNumber / 100;
    if (blocked && !wasBoatBlocked) clearSceneInput();
    wasBoatBlocked = blocked;
    direction.y /= PROJECT_Z;
    boat.update(elapsed, {
      direction, speedMultiplier, blocked, scale: boatScale,
      reducedMotion: reducedMotion.matches,
      isNight: (blend.mix < .5 ? blend.from : blend.to) === 'night',
    });
    const { x, y: z, angle } = boat.motion;
    navigation.track(boatPoint(x, z), Math.atan2(Math.sin(angle) * PROJECT_Z, Math.cos(angle)));

    const { y } = navigation.position;
    mapView.centerOn(navigation.position);
    harborFishing.update(navigation.position, blend.from, blocked);
    const dock = settings.hidden && editorPanel.hidden ? shopPromptAt(navigation.position) : undefined;
    const passage = blocked ? undefined : inletHintAt(navigation.position);
    prompts(mapView, dock, harborFishing.activeSpot, passage, reducedMotion.matches ? 0 : now / 1000);
    if (liveFishingSpots !== acousticFishingSettings.value.liveSpots) {
      liveFishingSpots = acousticFishingSettings.value.liveSpots;
      water.setFishingSpots(liveFishingSpots ? harborFishing.spots : [], WIDTH, HEIGHT);
    }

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
      let activeWeather = false;
      if (studioEnabled && stormPanel && stormSpriteSettings) {
        const weather = stormPanel.values;
        const waveLayer = stormSprites && stormSpriteSettings.values.enabled ? stormSpriteSettings.values : weather.waves;
        activeWeather = stormWeight(blend) > .001 && (
          [weather.downpour, weather.silver, waveLayer, weather.glass].some(v => v.enabled && v.strength > 0) ||
          [weather.bolt, weather.distant].some(v => v.enabled && v.brightness > 0));
      }
      const visible = fauna.update(dt, faunaView, sceneCanvas, reducedMotion.matches, activeWeather);
      water.setFauna(visible ? fauna.texture : null, fauna.refraction, fauna.waterTint);
    }
    const fromDarkness = fishingSpotDarkness[blend.from];
    const darkness = fromDarkness + (fishingSpotDarkness[blend.to] - fromDarkness) * blend.mix;
    water.updateFishingSpots(fishingSpotSettings.value, reducedMotion.matches ? 0 : dt, darkness);
    renderer.clear();
    water.render(renderer, waterTime, waterView, waterSettings);
    if (!blocked && liveFishingSpots && !reducedMotion.matches) {
      spotJumps.render(renderer, mapView, harborFishing.spots, navigation, elapsed);
    }
    if (studioEnabled && stormSpriteSettings) {
      stormSprites?.render(renderer, waterView, dt, blend, stormSpriteSettings.values, reducedMotion.matches);
      storm?.renderWater(renderer, waterView, !stormSprites?.replacesOpenWater);
    }
    renderer.render(wakeScene, camera);
    for (const sprite of sprites) sprite.mesh.visible = y >= sprite.depth;
    vegetation.setBoatY(y, true);
    vegetationSprites.setBoatY(y, true);
    renderer.render(spriteScene, spriteCamera);
    renderer.clearDepth();
    renderer.render(boatScene, camera);
    for (const sprite of sprites) sprite.mesh.visible = y < sprite.depth;
    vegetation.setBoatY(y, false);
    vegetationSprites.setBoatY(y, false);
    renderer.render(spriteScene, spriteCamera);
    cloudShadows?.render(renderer, waterView, dt, reducedMotion.matches, effectiveShadows);
    clouds.render(now, dt, waterView, mapView.zoomLevel, reducedMotion.matches, cloudTint);
    if (studioEnabled && !intro.active) storm?.renderScreen(dt, reducedMotion.matches, waterView, mapArt.night.image);

    overlayContext!.resetTransform();
    overlayContext!.clearRect(0, 0, overlay.width, overlay.height);
    fauna?.guides(overlayContext!, faunaView);
    const scaleX = overlay.width / width;
    const scaleY = overlay.height / height;
    overlayContext!.setTransform(scaleX, 0, 0, scaleY, -left * scaleX, -top * scaleY);
    if (studioEnabled && debugInput.checked) {
      collisionOverlay ??= prepareCollisionOverlay(coast, obstacles);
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
    if (firstFramePending && !document.hidden && !renderer.getContext().isContextLost()) {
      firstFramePending = false;
      intro.loaded();
      idle(warmShop);
    }
    requestAnimationFrame(frame);
  }
  frame(performance.now());
  await Promise.all([phaseArtReady, stormSpritesReady, vegetationReady, harborStreamReady,
    Promise.allSettled(programs)]);
  return { resetRun, restoreRun, syncMapInput, prepareClock, warmShop };
}

const stormPanel = studioEnabled ? mountStormPanel(settings) : undefined;
const acousticFishingSettings = mountAcousticFishingSettings(element('acoustic-fishing-settings'), {
  preview: track => fishing?.preview(track) ?? false,
  practice: track => fishing?.practice(track) ?? false,
  basket: () => fishing?.inventory?.getState().basket,
  chooseBasket: basket => fishing?.inventory?.chooseBasket(basket) ?? false,
  bait: () => fishing?.inventory?.getState().activeBait,
  equipBait: bait => fishing?.inventory?.equipBait(bait) ?? false,
  fishName: kind => fishing?.inventory?.fish(kind)?.name,
  fillBasket: () => fishing?.inventory?.fillBasket() ?? false,
});
initStudioSettings(settings);
const settingsFile = mountSettingsFile(settings);
const cloudPanel = mountCloudSettings(element('cloud-settings'));
const cloudTint = new Vector3(1, 1, 1);
function reportStartupError(error: unknown) {
  const hadIntro = intro.active;
  intro.failed();
  settingsFile.unavailable();
  gameMusic.stop();
  status.textContent = 'Гавань не загрузилась. Обновите страницу и проверьте, доступен ли WebGL.';
  status.hidden = false;
  menuVisible = false;
  menu.hide();
  mapUi.inert = false;
  if (hadIntro) status.focus({ preventScroll: true });
  console.error(error);
}
// A single promise is shared by the looping menu, prologue and Continue.
let gameReady: Promise<Awaited<ReturnType<typeof start>>> | undefined;
function prepareHarbor(time: number) {
  return gameReady ??= start(time).then(game => {
    settingsFile.ready();
    performance.mark('ithaca:map-prepared');
    return game;
  });
}
function menuReady() {
  const time = readHarborCheckpoint()?.time ?? 0;
  transition.prepare(dayCycle.phaseAt(time).from);
  if (!preload.menuEnabled) return;
  // Only after the menu is usable. The active launch can claim the same map promise.
  preload.warmBays();
  const warm = () => idle(() => {
    if (!menuVisible || launching || gameReady) return;
    if (document.hidden) {
      document.addEventListener('visibilitychange', warm, { once: true });
      return;
    }
    void prepareHarbor(time).then(game => {
      if (menuVisible && !launching) idle(game.warmShop);
    }).catch(() => { /* Launch handles a failed map, without dismissing the menu. */ });
  });
  setTimeout(warm, 700);
}
async function launch(newGame: boolean) {
  if (launching || !menuVisible) return;
  if (!newGame && !readIthacaSave()) {
    menu.show();
    return;
  }
  launching = true;
  const saved = newGame ? undefined : readHarborCheckpoint();
  const startTime = saved?.time ?? 0;
  gameMusic.prepare(newGame || saved?.firstCasts === 0 ? 'harbour' : musicAt(startTime));
  transition.prepare(dayCycle.phaseAt(startTime).from);
  preload.suspend(true);
  const loading = prepareHarbor(startTime).catch(reportStartupError);
  try {
    if (newGame) {
      await transition.run(() => {
        if (!menuVisible) return;
        intro.begin();
        menuVisible = false;
        menu.hide();
      }, { initialCover: .32, reveal: false });
      const game = await loading;
      if (!game) return;
      await game.prepareClock(0);
      game.resetRun();
    } else {
      let restored = false;
      await transition.run(async () => {
        const game = await loading;
        if (!game) return;
        await game.prepareClock(startTime);
        game.restoreRun();
        menuVisible = false;
        menu.hide();
        game.syncMapInput();
        restored = true;
      }, { initialCover: .32 });
      if (restored) {
        viewport.focus({ preventScroll: true });
        const game = await loading;
        if (game) idle(game.warmShop);
      }
    }
  } finally {
    launching = false;
    preload.suspend(false);
  }
}
const menu = mountGameMenu({
  newGame: () => { void launch(true); },
  continueGame: () => { void launch(false); },
  onReady: menuReady,
  onAudio(channel: AudioChannel, level) {
    if (mixer[channel] === level) return;
    mixer[channel] = level;
    syncMixer();
  },
  hasSave: () => !!readIthacaSave(),
  saveDamaged: damagedSave,
});
