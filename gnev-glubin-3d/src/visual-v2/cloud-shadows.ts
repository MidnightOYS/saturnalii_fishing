import {
  AddEquation, Camera, CanvasTexture, CustomBlending, DstColorFactor, LinearFilter,
  Mesh, NoColorSpace, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Scene,
  ShaderMaterial, Vector4,
} from 'three';
import type { Vector4 as MapView, WebGLRenderer } from 'three';

export interface CloudShadowSettings {
  enabled: boolean;
  strength: number;
  small: number;
  speed: number;
}

const MASK_WIDTH = 256;
const MASK_HEIGHT = 144;
const CYCLE_SECONDS = 32;
const INITIAL_PHASE = .44;

const vertexShader = `
uniform vec4 u_view;
varying vec2 v_mapUv;

void main() {
  v_mapUv = u_view.xy + vec2(uv.x, 1.0 - uv.y) * u_view.zw;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = `
uniform sampler2D u_mask;
uniform float u_strength;
varying vec2 v_mapUv;

void main() {
  float density = texture2D(u_mask, v_mapUv).a;
  float opacity = density * u_strength;
  vec3 tint = vec3(8.0, 32.0, 57.0) / 255.0;
  gl_FragColor = vec4(tint * opacity, opacity);
}
`;

interface CloudShape {
  x: number;
  y: number;
  rx: number;
  ry: number;
  c: number;
  s: number;
  seed: number;
  softness: number;
  opacity: number;
}

// Phase offset, route height, cycles per pass, slope, radii, angle, seed and density.
const wisps = [
  [.08, .12, 1, -.38, .074, .038, -.40, 13, .83],
  [.27, .28, 2, -.26, .051, .030, -.63, 27, .88],
  [.55, .37, 1, -.34, .080, .045, -.38, 45, .90],
  [.24, .49, 1, -.23, .046, .026, -.57, 56, .74],
  [.67, .59, 2, -.31, .065, .037, -.44, 62, .93],
  [.19, .72, 1, -.36, .102, .049, -.54, 71, .94],
  [.39, .84, 1, -.23, .064, .043, -.45, 93, .83],
  [.77, .94, 2, -.34, .049, .028, -.48, 104, .77],
] as const;

function smooth(low: number, high: number, value: number) {
  const x = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return x * x * (3 - 2 * x);
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function hash(x: number, y: number) {
  const value = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801);
  return ((value ^ (value >>> 13)) >>> 0) / 4294967295;
}

function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y);
  const a = x - i, b = y - j;
  const u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}

function shape(x: number, y: number, rx: number, ry: number, angle: number, seed: number,
  softness: number, opacity: number): CloudShape {
  return { x, y, rx, ry, c: Math.cos(angle), s: Math.sin(angle), seed, softness, opacity };
}

function cloudShapes(time: number, smallAmount: number) {
  const phase = time + .015;
  const x = lerp(-.51, 1.51, phase - Math.floor(phase));
  const y = .40 - .28 * (x - .48);
  const shapes = [
    shape(x + .09, y - .18, .33, .111, -.51, 19.7, .19, .81),
    shape(x - .06, y + .09, .26, .130, -.51, 36.2, .13, 1),
    shape(x + .18, y + .31, .23, .080, -.50, 23.8, .14, .72),
  ];
  if (smallAmount === 0) return shapes;
  for (const [phase, lane, cycles, slope, rx, ry, angle, seed, density] of wisps) {
    const p = time * cycles + phase;
    const px = lerp(-.22, 1.22, p - Math.floor(p));
    const py = lane + slope * (px - .48) + .022 * Math.sin(p * 6.2831853 + seed);
    const opacity = Math.min(1, density * smallAmount);
    shapes.push(shape(px, py, rx, ry, angle, seed, .085, opacity));
    if (rx >= .064) {
      shapes.push(shape(px - rx * .57, py + ry * .33, rx * .61, ry * .80, angle - .12, seed + 1.35,
        .095, opacity * .80));
    }
  }
  return shapes;
}

function paintDensity(pixels: Uint8ClampedArray, time: number, smallAmount: number) {
  for (let index = 3; index < pixels.length; index += 4) pixels[index] = 0;
  for (const { x, y, rx, ry, c, s, seed, softness, opacity } of cloudShapes(time, smallAmount)) {
    const rxBound = 1.43 * Math.hypot(c * rx, s * ry);
    const ryBound = 1.43 * Math.hypot(s * rx, c * ry);
    const left = Math.max(0, Math.floor((x - rxBound) * MASK_WIDTH));
    const right = Math.min(MASK_WIDTH, Math.ceil((x + rxBound) * MASK_WIDTH));
    const top = Math.max(0, Math.floor((y - ryBound) * MASK_HEIGHT));
    const bottom = Math.min(MASK_HEIGHT, Math.ceil((y + ryBound) * MASK_HEIGHT));
    for (let py = top; py < bottom; py++) {
      const dy = (py + .5) / MASK_HEIGHT - y;
      for (let px = left; px < right; px++) {
        const dx = (px + .5) / MASK_WIDTH - x;
        const qx = (c * dx + s * dy) / rx, qy = (-s * dx + c * dy) / ry;
        const distanceSq = qx * qx + qy * qy;
        if (distanceSq > 1.43 * 1.43) continue;
        const nx = qx * 2.7 + seed, ny = qy * 2.4 + time * 1.65;
        const warp = .66 * noise(nx, ny) + .24 * noise(nx * 2.10 + 8, ny * 2.10)
          + .10 * noise(nx * 4.3 - 10, ny * 4.3);
        const edge = Math.sqrt(distanceSq) + (warp - .5) * .81;
        const strength = (1 - smooth(.62 - softness, .95 + softness, edge))
          * (.84 + .16 * warp) * opacity;
        const index = (py * MASK_WIDTH + px) * 4 + 3;
        pixels[index] = Math.max(pixels[index], Math.round(strength * 255));
      }
    }
  }
}

export function createCloudShadows() {
  const canvas = document.createElement('canvas');
  canvas.width = MASK_WIDTH;
  canvas.height = MASK_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const image = context.createImageData(MASK_WIDTH, MASK_HEIGHT);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;

  const uniforms = {
    u_view: { value: new Vector4() },
    u_strength: { value: 0 },
    u_mask: { value: texture },
  };
  const geometry = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    transparent: true,
    blending: CustomBlending,
    // Source RGB is already premultiplied. This multiplies scene RGB by mix(1, tint, opacity).
    blendEquation: AddEquation,
    blendSrc: DstColorFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendEquationAlpha: AddEquation,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  });
  const scene = new Scene();
  const camera = new Camera();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  let phase = INITIAL_PHASE;
  let previousPhase = NaN;
  let previousSmall = NaN;

  return {
    prepare: (renderer: WebGLRenderer) => renderer.compileAsync(scene, camera),
    render(renderer: WebGLRenderer, view: MapView, delta: number, reducedMotion: boolean,
      settings: CloudShadowSettings) {
      if (!reducedMotion) phase += delta * settings.speed / CYCLE_SECONDS;
      if (!settings.enabled || settings.strength === 0) return;
      if (phase !== previousPhase || settings.small !== previousSmall) {
        paintDensity(image.data, phase, settings.small);
        context.putImageData(image, 0, 0);
        texture.needsUpdate = true;
        previousPhase = phase;
        previousSmall = settings.small;
      }
      uniforms.u_view.value.copy(view);
      uniforms.u_strength.value = settings.strength;
      renderer.render(scene, camera);
    },
  };
}
