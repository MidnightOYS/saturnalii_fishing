import {
  Box3, CanvasTexture, DirectionalLight, Group, HemisphereLight, LinearFilter,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PlaneGeometry, Scene,
  SRGBColorSpace, Texture, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BoatNavigation, type Point } from './navigation';
import { createWater, type WaterVariant } from './water';
import './style.css';

const WIDTH = 2048;
const HEIGHT = 1152;
const TILE_WIDTH = 1920;
const TILE_HEIGHT = 1080;
const TILE_COUNT = 4;
const ASSET_ROOT = new URL('visual-v2/', document.baseURI);
const SPAWN = { x: 1035, y: 272 };
const BOAT_LENGTH = 62;
const BOAT_RADIUS = 33;
const BOAT_SPEED = 145;
const ELEVATION = Math.atan2(1100, 850);

interface HarborSprite {
  id: string;
  file: string;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  collision: [number, number][];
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

function readTiles(maxTextureSize: number, displayWidth: number) {
  const divisor = maxTextureSize >= 7680 && displayWidth > 3840 ? 1 : maxTextureSize >= 3840 ? 2 : 4;
  const width = TILE_WIDTH / divisor;
  const height = TILE_HEIGHT / divisor;
  const atlas = canvas2d(width * TILE_COUNT, height * TILE_COUNT);
  atlas.imageSmoothingQuality = 'high';
  return Promise.all(Array.from({ length: TILE_COUNT ** 2 }, async (_, index) => {
    const row = Math.floor(index / TILE_COUNT);
    const column = index % TILE_COUNT;
    const image = await readImage(`tiles/${row}-${column}.png`);
    if (image.width !== TILE_WIDTH || image.height !== TILE_HEIGHT) {
      throw new Error(`Размер тайла ${row}-${column} должен быть 1920×1080`);
    }
    atlas.drawImage(image, column * width, row * height, width, height);
  })).then(() => new CanvasTexture(atlas.canvas));
}

async function makeOverlaySprites() {
  const response = await fetch(new URL('sprites.json', ASSET_ROOT));
  if (!response.ok) throw new Error(`Слои гавани: HTTP ${response.status}`);
  const metadata: HarborSprite[] = await response.json();
  return Promise.all(metadata.sort((a, b) => a.depth - b.depth).map(async (sprite, index) => {
    const texture = new Texture(await readImage(sprite.file));
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    const material = new MeshBasicMaterial({
      map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    });
    const mesh = new Mesh(new PlaneGeometry(sprite.width, sprite.height), material);
    mesh.position.set(sprite.x + sprite.width / 2, HEIGHT - sprite.y - sprite.height / 2, 0);
    mesh.renderOrder = index;
    return { ...sprite, mesh };
  }));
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

settings.addEventListener('submit', event => event.preventDefault());
settingsToggle.addEventListener('click', () => {
  settings.hidden = !settings.hidden;
  settingsToggle.setAttribute('aria-expanded', String(!settings.hidden));
});
for (const input of [foamInput, speedInput, sizeInput]) {
  const output = element<HTMLOutputElement>(`${input.id}-value`);
  input.addEventListener('input', () => { output.value = `${input.value}%`; });
}

const directions: Record<string, Point> = {
  KeyA: { x: -1, y: 0 }, ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  KeyW: { x: 0, y: -1 }, ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 }, ArrowDown: { x: 0, y: 1 },
};

async function start() {
  const sceneCanvas = element<HTMLCanvasElement>('scene');
  const overlay = element<HTMLCanvasElement>('overlay');
  overlay.width = WIDTH;
  overlay.height = HEIGHT;
  const overlayContext = overlay.getContext('2d');
  if (!overlayContext) throw new Error('Canvas 2D недоступен');

  const renderer = new WebGLRenderer({ canvas: sceneCanvas, alpha: false, antialias: true });
  renderer.autoClear = false;
  renderer.outputColorSpace = SRGBColorSpace;
  function fit() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(viewport.clientWidth, viewport.clientHeight, false);
  }
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(viewport);

  const [atlas, coastImage, sprites, boat] = await Promise.all([
    readTiles(renderer.capabilities.maxTextureSize, sceneCanvas.width),
    readImage('coast.png'),
    makeOverlaySprites(),
    makeBoat(),
  ]);

  const coastContext = canvas2d(WIDTH, HEIGHT);
  coastContext.drawImage(coastImage, 0, 0, WIDTH, HEIGHT);
  const coast = coastContext.getImageData(0, 0, WIDTH, HEIGHT);
  const coastTexture = new Texture(coastImage);
  coastTexture.minFilter = LinearFilter;
  coastTexture.generateMipmaps = false;
  coastTexture.needsUpdate = true;
  const water = createWater(atlas, coastTexture);

  const obstacles = sprites.map(sprite => sprite.collision.map(([x, y]) => ({ x, y })));
  const navigationMap = { width: WIDTH, height: HEIGHT, coast, obstacles };
  const collisionOverlay = prepareCollisionOverlay(coast, obstacles);
  let boatScale = sizeInput.valueAsNumber / 100;
  let navigation = new BoatNavigation(navigationMap, SPAWN, BOAT_RADIUS * boatScale);

  const boatScene = new Scene();
  const camera = new OrthographicCamera(-WIDTH / 2, WIDTH / 2, HEIGHT / 2, -HEIGHT / 2, 1, 3800);
  camera.position.set(0, 1100, 850);
  camera.lookAt(0, 0, 0);
  const sunlight = new DirectionalLight(0xffdfae, 2.3);
  sunlight.position.set(-5, 9, -4);
  boatScene.add(boat, sunlight, new HemisphereLight(0xffe6c6, 0x73999c, 1.8));
  const spriteScene = new Scene();
  const spriteCamera = new OrthographicCamera(0, WIDTH, HEIGHT, 0, 0.1, 50);
  spriteCamera.position.z = 10;
  spriteScene.add(...sprites.map(sprite => sprite.mesh));

  const keys = new Set<string>();
  window.addEventListener('keydown', event => {
    if (!directions[event.code] || event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement || event.target instanceof HTMLButtonElement) return;
    event.preventDefault();
    keys.add(event.code);
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  let rejected: Point | undefined;
  let rejectedAt = 0;
  viewport.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    const rect = viewport.getBoundingClientRect();
    const point = {
      x: (event.clientX - rect.left) / rect.width * WIDTH,
      y: (event.clientY - rect.top) / rect.height * HEIGHT,
    };
    rejected = navigation.steerTo(point) ? undefined : point;
    rejectedAt = performance.now();
  });

  sizeInput.addEventListener('input', () => {
    const requestedScale = sizeInput.valueAsNumber / 100;
    if (navigation.setRadius(BOAT_RADIUS * requestedScale)) {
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
    navigation = new BoatNavigation(navigationMap, SPAWN, BOAT_RADIUS * boatScale);
    sizeStatus.hidden = true;
    rejected = undefined;
  });

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let lastTime = performance.now();
  let time = 0;
  let bowAngle = 0;
  function frame(now: number) {
    const dt = Math.min(.05, (now - lastTime) / 1000);
    lastTime = now;
    if (!reducedMotion.matches) time += dt;
    const direction = { x: 0, y: 0 };
    for (const key of keys) {
      direction.x += directions[key].x;
      direction.y += directions[key].y;
    }
    navigation.update(dt, BOAT_SPEED * speedInput.valueAsNumber / 100,
      direction.x || direction.y ? direction : undefined);

    const { x, y } = navigation.position;
    const projectZ = Math.sin(ELEVATION);
    const projectedHeight = Math.cos(ELEVATION);
    const bob = Math.sin(time * 2.6) * 1.5 * boatScale;
    const heading = navigation.heading;
    const desiredAngle = Math.atan2(-Math.cos(heading), -Math.sin(heading) / projectZ);
    const turn = Math.atan2(Math.sin(desiredAngle - bowAngle), Math.cos(desiredAngle - bowAngle));
    bowAngle += turn * (1 - Math.exp(-dt * 10));
    boat.position.set(x - WIDTH / 2, bob, (y - HEIGHT / 2 + bob * projectedHeight) / projectZ);
    boat.rotation.set(Math.sin(time * 1.8) * .014, bowAngle, Math.cos(time * 2.15) * .024, 'YXZ');
    boat.scale.setScalar(boatScale);

    renderer.clear();
    water.render(renderer, time, Number(waterSelect.value) as WaterVariant,
      foamInput.valueAsNumber / 100);
    for (const sprite of sprites) sprite.mesh.visible = y >= sprite.depth;
    renderer.render(spriteScene, spriteCamera);
    renderer.clearDepth();
    renderer.render(boatScene, camera);
    for (const sprite of sprites) sprite.mesh.visible = y < sprite.depth;
    renderer.render(spriteScene, spriteCamera);

    overlayContext!.clearRect(0, 0, WIDTH, HEIGHT);
    if (debugInput.checked) {
      overlayContext!.drawImage(collisionOverlay, 0, 0);
      overlayContext!.strokeStyle = '#fce5b6';
      overlayContext!.lineWidth = 2;
      overlayContext!.beginPath();
      overlayContext!.arc(x, y, BOAT_RADIUS * boatScale, 0, Math.PI * 2);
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
    status.hidden = true;
    requestAnimationFrame(frame);
  }
  frame(performance.now());
}

start().catch(error => {
  status.textContent = 'Гавань не загрузилась. Обновите страницу и проверьте, доступен ли WebGL.';
  console.error(error);
});
