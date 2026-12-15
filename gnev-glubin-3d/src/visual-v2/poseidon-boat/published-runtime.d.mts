import type { Group, Material, Object3D, Vector3 } from 'three';

export interface NativeMotion {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  turnRate: number;
  acceleration: number;
  rowing: boolean;
}

export type Direction = Pick<NativeMotion, 'x' | 'y'>;
export type MaterialHook = (material: Material) => void;

export interface Terrain {
  unitScale: { value: number };
  isWater(x: number, z: number): boolean;
  distanceToCoast(x: number, z: number): number;
  maskMaterial: MaterialHook;
}

export function createCrew(root: Group, clipHullMaterial: MaterialHook): {
  boat: Group;
  character: {
    update(dt: number, speed: number, rowing: boolean): void;
    oarEnteredWater: boolean;
  };
  hullReady: Promise<Object3D>;
  ready: Promise<unknown>;
  setDogCloak(equipped: boolean): Promise<void>;
  updateDog(dt: number, turnRate: number, speed: number, standing: boolean): void;
};

type WaterlinePoint = { x: number; z: number; angle: number };

export class HullWaterline {
  constructor(root: Group);
  vertices: Map<{ point: Vector3 }, Vector3>;
  contour: WaterlinePoint[];
  setHull(hull: Object3D): void;
  update(): void;
}

export class BoatWater {
  constructor(root: Group, terrain: Terrain);
  reset(): void;
  update(
    motion: NativeMotion,
    boatScale: number,
    speed: number,
    dt: number,
    moving: boolean,
    isNight: boolean,
    hullLength: number,
    contour: WaterlinePoint[],
    surge: number,
    roll: number,
    pitch: number,
    sprinting: boolean,
  ): void;
  updateOars(
    motion: NativeMotion,
    boatScale: number,
    character: ReturnType<typeof createCrew>['character'],
    dt: number,
  ): void;
}

export function stepBoatMotion(
  motion: NativeMotion,
  direction: Direction,
  topSpeed: number,
  sprinting: boolean,
  dt: number,
  move: (motion: NativeMotion, dx: number, dz: number) => void,
  canOccupy: (x: number, z: number, angle: number) => boolean,
): void;

interface Spring {
  value: number;
  velocity: number;
}

export function animateHull(
  this: {
    boat: Group;
    baseBoatScale: number;
    bobTime: number;
    hullMotion: { speed: number | null; surge: number; roll: Spring; pitch: Spring; heave: Spring };
  },
  motion: NativeMotion,
  speed: number,
  dt: number,
  reducedMotion: boolean,
): void;
