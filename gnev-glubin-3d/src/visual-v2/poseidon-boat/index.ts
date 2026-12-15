import { Group, Vector2, Vector3 } from 'three';
import { stepCoastMotion } from './coast-motion';
import { motionSteps } from '../simulation';
import type { Material, Object3D, Texture } from 'three';
import { animateHull, BoatWater, createCrew, HullWaterline } from './published-runtime.mjs';
import type { Direction, NativeMotion } from './published-runtime.mjs';

export { createRowingAudio } from './rowing-audio';

interface WorldPose {
  x: number;
  z: number;
  angle: number;
}

interface WaterMask {
  texture: Texture;
  width: number;
  height: number;
  projectZ: number;
}

interface BoatOptions {
  length: number;
  initial: WorldPose;
  canOccupy(x: number, z: number, angle: number): boolean;
  isWater?(x: number, z: number): boolean;
  waterClearance?(x: number, z: number): number;
  waterMask?: WaterMask;
  onOarStroke?(speed: number): void;
}

interface BoatInput {
  /** World direction. The y component is Three.js Z. */
  direction?: Direction;
  blocked?: boolean;
  isNight?: boolean;
  dogStanding?: boolean;
  scale?: number;
  speedMultiplier?: number;
  reducedMotion?: boolean;
}

const ZERO = { x: 0, y: 0 };

function emptyMotion({ x, z, angle }: WorldPose): NativeMotion {
  return { x, y: z, angle, vx: 0, vy: 0, turnRate: 0, acceleration: 0, rowing: false };
}

function emptyHullMotion() {
  return {
    speed: null,
    surge: 0,
    roll: { value: 0, velocity: 0 },
    pitch: { value: 0, velocity: 0 },
    heave: { value: 0, velocity: 0 },
  };
}

function maskEffect(material: Material, mask: WaterMask) {
  const scale = new Vector2(1 / mask.width, -mask.projectZ / mask.height);
  material.onBeforeCompile = shader => {
    shader.uniforms.harborMask = { value: mask.texture };
    shader.uniforms.harborMaskScale = { value: scale };
    const customShader = 'vertexShader' in material;
    const positionLine = customShader ? 'void main() {' : '#include <project_vertex>';
    const vertexPosition = customShader ? 'position' : 'transformed';
    shader.vertexShader = 'varying vec2 harborWaterXZ;\n' +
      shader.vertexShader.replace(positionLine, `${positionLine}
        harborWaterXZ = (modelMatrix * vec4(${vertexPosition}, 1.0)).xz;`);
    shader.fragmentShader = `
      varying vec2 harborWaterXZ;
      uniform sampler2D harborMask;
      uniform vec2 harborMaskScale;
      ` + shader.fragmentShader.replace('#include <colorspace_fragment>', `
        vec2 harborUV = harborWaterXZ * harborMaskScale + vec2(0.5);
        if (any(lessThan(harborUV, vec2(0.0))) || any(greaterThan(harborUV, vec2(1.0)))) discard;
        gl_FragColor.a *= 1.0 - smoothstep(0.025, 0.73, texture2D(harborMask, harborUV).b);
        #include <colorspace_fragment>
      `);
  };
}

// The water and wake passes run before the crew. Cutting the liner at sea level
// exposes those earlier passes through the floor, even on a perfectly still sea.
// _HULL_INTERIOR is constant across each face: keep the liner and fittings solid,
// and cut only the outside shell at the world plane after pitch, roll and heave.
function clipSubmergedHull(material: Material) {
  const original = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    original.call(material, shader, renderer);
    shader.vertexShader = 'attribute float _hull_interior;\nvarying float boatClipDistance;\nvarying vec3 boatInteriorPosition;\nvarying float boatInterior;\n' +
      shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        boatClipDistance = _hull_interior > 0.5 ? 1.0 : (modelMatrix * vec4(transformed, 1.0)).y;
        boatInteriorPosition = position;
        boatInterior = _hull_interior;
      `);
    shader.fragmentShader = 'varying float boatClipDistance;\nvarying vec3 boatInteriorPosition;\nvarying float boatInterior;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', `
        if (boatClipDistance < 0.0) discard;
        // A small baked-in approximation of occlusion in the lower liner.
        // It follows the hull through pitch and roll, and costs no shadow pass.
        float liner = smoothstep(0.5, 0.9, boatInterior);
        float recess = 1.0 - smoothstep(0.13, 0.57, boatInteriorPosition.y);
        vec2 seatOffset = boatInteriorPosition.xz / vec2(0.24, 0.38);
        float seatShade = exp(-dot(seatOffset, seatOffset) * 2.0);
        outgoingLight *= 1.0 - liner * recess * (0.18 + 0.10 * seatShade);
        #include <opaque_fragment>
      `);
  };
}

// A small circumscribed polygon is conservative for the path planner and the collision checks.
function hullOutline(hull: Object3D, waterline: HullWaterline, scale: number) {
  const step = Math.PI / 6;
  const normals = Array.from({ length: 12 }, (_, i) => new Vector2(Math.cos(i * step), Math.sin(i * step)));
  const support = normals.map(() => -Infinity);
  const local = new Vector3();
  hull.updateMatrix();
  for (const { point } of waterline.vertices.keys()) {
    local.copy(point).applyMatrix4(hull.matrix);
    normals.forEach(({ x, y }, i) => {
      support[i] = Math.max(support[i], (x * local.x + y * local.z) * scale);
    });
  }
  return normals.map((normal, i) => {
    const j = (i + 1) % normals.length;
    const next = normals[j];
    const x = (support[i] * next.y - support[j] * normal.y) / Math.sin(step);
    const z = (support[j] * normal.x - support[i] * next.x) / Math.sin(step);
    return [x, z] as const;
  });
}

export function createPoseidonBoat(options: BoatOptions) {
  const crewRoot = new Group();
  const waterRoot = new Group();
  const { boat, character, updateDog, setDogCloak, hullReady, ready: crewReady } = createCrew(crewRoot, clipSubmergedHull);
  const unitScale = { value: 1 };
  let runtimeReady = false;
  let outline: readonly (readonly [number, number])[] = [];
  let boatScale = 1;

  const canOccupy = (x: number, z: number, angle: number) =>
    options.canOccupy(x * unitScale.value, z * unitScale.value, angle);
  const isWater = (x: number, z: number) =>
    options.isWater?.(x * unitScale.value, z * unitScale.value) ?? true;

  const waterline = new HullWaterline(crewRoot);
  const wake = new BoatWater(waterRoot, {
    unitScale,
    isWater,
    distanceToCoast: (x, z) => options.waterClearance
      ? options.waterClearance(x * unitScale.value, z * unitScale.value) / unitScale.value
      : isWater(x, z) ? Infinity : 0,
    maskMaterial: material => {
      if (options.waterMask) maskEffect(material, options.waterMask);
    },
  });
  const visual = { boat, baseBoatScale: boat.scale.x, bobTime: 0, hullMotion: emptyHullMotion() };
  boat.rotation.order = 'YXZ';
  const world = emptyMotion(options.initial);
  const native = { ...world };
  const motion: Readonly<NativeMotion> = world;

  const ready = Promise.all([crewReady, hullReady]).then(([, hull]) => {
    const { hullLength } = boat.userData;
    unitScale.value = options.length / (hullLength * visual.baseBoatScale);
    crewRoot.scale.setScalar(unitScale.value);
    waterRoot.scale.setScalar(unitScale.value);
    waterline.setHull(hull);
    outline = hullOutline(hull, waterline, visual.baseBoatScale * unitScale.value);
    runtimeReady = true;
    reset({ x: world.x, z: world.y, angle: world.angle });
  });

  function stop() {
    Object.assign(native, { vx: 0, vy: 0, turnRate: 0, acceleration: 0, rowing: false });
    Object.assign(world, { vx: 0, vy: 0, turnRate: 0, acceleration: 0, rowing: false });
  }

  function reset(pose: WorldPose) {
    Object.assign(world, emptyMotion(pose));
    Object.assign(native, world, { x: world.x / unitScale.value, y: world.y / unitScale.value });
    visual.bobTime = 0;
    visual.hullMotion = emptyHullMotion();
    wake.reset();
    update(0);
    Object.assign(world, { x: pose.x, y: pose.z });
  }

  function update(seconds: number, {
    direction = ZERO, blocked = false, isNight = false,
    dogStanding = false, scale = boatScale, speedMultiplier = 1, reducedMotion = false,
  }: BoatInput = {}) {
    if (!runtimeReady || !Number.isFinite(seconds) || seconds < 0) return;
    const dt = Math.min(seconds, 0.06);
    if (blocked) stop();
    if (!blocked) {
      const steps = motionSteps(seconds);
      for (let i = 0; i < steps; i++) {
        stepCoastMotion(native, direction, 80 * speedMultiplier, seconds / steps, canOccupy);
      }
    }

    Object.assign(world, native, {
      x: native.x * unitScale.value, y: native.y * unitScale.value,
      vx: native.vx * unitScale.value, vy: native.vy * unitScale.value,
      acceleration: native.acceleration * unitScale.value,
    });
    const speed = Math.hypot(native.vx, native.vy);
    boatScale = scale;
    boat.scale.setScalar(visual.baseBoatScale * scale);
    animateHull.call(visual, native, speed, dt, reducedMotion);
    waterline.update();
    if (reducedMotion && waterRoot.visible) wake.reset();
    waterRoot.visible = !reducedMotion;
    if (!reducedMotion) {
      wake.update(native, boat.scale.x, speed, dt, dt > 0, isNight, boat.userData.hullLength,
        waterline.contour, visual.hullMotion.surge, boat.rotation.x, boat.rotation.z, false);
    }
    updateDog(reducedMotion ? 0 : dt, native.turnRate, speed, dogStanding);
    character.update(dt, speed, native.rowing);
    if (!reducedMotion) wake.updateOars(native, boat.scale.x, character, dt);
    if (dt > 0 && character.oarEnteredWater) options.onOarStroke?.(speed);
  }

  return {
    crew: crewRoot,
    water: waterRoot,
    motion,
    ready,
    setDogCloak,
    update,
    stop,
    reset,
    get hullOutline() { return outline; },
  };
}
