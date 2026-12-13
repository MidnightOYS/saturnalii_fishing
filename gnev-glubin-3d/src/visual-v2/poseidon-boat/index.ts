import { Group, Vector2, Vector3 } from 'three';
import type { Material, Object3D, Texture } from 'three';
import { animateHull, BoatWater, createCrew, HullWaterline, stepBoatMotion } from './published-runtime.mjs';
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
  sprint?: boolean;
  blocked?: boolean;
  isNight?: boolean;
  dogStanding?: boolean;
  scale?: number;
  speedMultiplier?: number;
  reducedMotion?: boolean;
}

const ZERO = { x: 0, y: 0 };
const SPRINT_COST = 40;
const SPRINT_DURATION = 0.7;
const SPRINT_COOLDOWN = 0.85;
const STAMINA_CAPACITY = 100;
const STAMINA_PER_SECOND = 18;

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

function clipSubmergedHull(material: Material) {
  const original = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    original.call(material, shader, renderer);
    shader.vertexShader = 'varying float boatWorldY;\n' +
      shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        boatWorldY = (modelMatrix * vec4(transformed, 1.0)).y;
      `);
    shader.fragmentShader = 'varying float boatWorldY;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', `
        if (boatWorldY < 0.0) discard;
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

// The handoff moves in increments of at most four source units. On a raster coast,
// project the blocked increment onto a nearby passable direction to retain side slip.
const COAST_SLIDE_ANGLES = [Math.PI / 8, Math.PI / 4, 3 * Math.PI / 8];
function moveAlongCoast(
  motion: NativeMotion,
  dx: number,
  dz: number,
  canOccupy: BoatOptions['canOccupy'],
) {
  const increments = Math.ceil(Math.hypot(dx, dz) / 4);
  if (!increments) return;
  dx /= increments;
  dz /= increments;

  function move(x: number, z: number) {
    if (!canOccupy(x, z, motion.angle)) return false;
    motion.x = x;
    motion.y = z;
    return true;
  }

  for (let i = 0; i < increments; i++) {
    if (move(motion.x + dx, motion.y + dz)) continue;
    for (const angle of COAST_SLIDE_ANGLES) {
      const along = Math.cos(angle) ** 2;
      const across = Math.sin(angle) * Math.cos(angle);
      if (move(motion.x + dx * along - dz * across, motion.y + dz * along + dx * across) ||
          move(motion.x + dx * along + dz * across, motion.y + dz * along - dx * across)) break;
    }
  }
}

export function createPoseidonBoat(options: BoatOptions) {
  const crewRoot = new Group();
  const waterRoot = new Group();
  const { boat, character, updateDog, hullReady, ready: crewReady } = createCrew(crewRoot, clipSubmergedHull);
  const unitScale = { value: 1 };
  let runtimeReady = false;
  let outline: readonly (readonly [number, number])[] = [];
  let boatScale = 1;
  let clock = 0;
  let stamina = STAMINA_CAPACITY;
  let sprintUntil = 0;
  let nextSprint = 0;
  let sprintDirection = ZERO;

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
    sprintUntil = clock;
  }

  function reset(pose: WorldPose) {
    Object.assign(world, emptyMotion(pose));
    Object.assign(native, world, { x: world.x / unitScale.value, y: world.y / unitScale.value });
    stamina = STAMINA_CAPACITY;
    clock = sprintUntil = nextSprint = 0;
    visual.bobTime = 0;
    visual.hullMotion = emptyHullMotion();
    wake.reset();
    update(0);
    Object.assign(world, { x: pose.x, y: pose.z });
  }

  function update(seconds: number, {
    direction = ZERO, sprint = false, blocked = false, isNight = false,
    dogStanding = false, scale = boatScale, speedMultiplier = 1, reducedMotion = false,
  }: BoatInput = {}) {
    if (!runtimeReady || !Number.isFinite(seconds) || seconds < 0) return;
    const dt = Math.min(seconds, 0.06);
    if (blocked) stop();
    if (!blocked && sprint && stamina >= SPRINT_COST && clock >= nextSprint) {
      sprintDirection = direction.x || direction.y
        ? { ...direction }
        : { x: Math.cos(native.angle), y: Math.sin(native.angle) };
      stamina -= SPRINT_COST;
      sprintUntil = clock + SPRINT_DURATION;
      nextSprint = clock + SPRINT_COOLDOWN;
    }
    clock += dt;
    const sprinting = clock < sprintUntil;
    if (!sprinting) stamina = Math.min(STAMINA_CAPACITY, stamina + STAMINA_PER_SECOND * dt);
    if (!blocked) {
      stepBoatMotion(native, sprinting ? sprintDirection : direction, 80 * speedMultiplier, sprinting, dt,
        (state, dx, dz) => moveAlongCoast(state, dx, dz, canOccupy), canOccupy);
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
        waterline.contour, visual.hullMotion.surge, boat.rotation.x, boat.rotation.z, sprinting);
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
    update,
    stop,
    reset,
    get hullOutline() { return outline; },
  };
}
