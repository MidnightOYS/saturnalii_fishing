import { Vector2, Vector3, Vector4 } from 'three';
import type { FishingSpotSettings } from './settings';

export interface FishingSpot {
  /** Visual V2 logical map coordinates with the origin at top left. */
  x: number;
  y: number;
  /** Horizontal radius in the same logical map pixels. */
  radius: number;
  special?: boolean;
}

const maxSpots = 8;
const TAU = Math.PI * 2;

function readColor(target: Vector3, value: string) {
  const rgb = Number.parseInt(value.slice(1), 16);
  target.set((rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
}

export function createFishingSpotLayer() {
  const uniforms = {
    u_fishMode: { value: 1 },
    u_fishNormalColor: { value: new Vector3() },
    u_fishSpecialColor: { value: new Vector3() },
    u_fishLightColor: { value: new Vector3() },
    u_fishTime: { value: 0 },
    u_fishSweep: { value: .34 },
    u_fishOrbit: { value: 0 },
    u_fishPulsePhase: { value: 0 },
    u_fishCenter: { value: new Vector3(1, 1, 1) },
    u_fishEdge: { value: new Vector2(1, 1) },
    u_fishCount: { value: 0 },
    u_fishLocations: { value: Array.from({ length: maxSpots }, () => new Vector4()) },
    u_fishDarkness: { value: 0 },
  };
  const previews = [new Vector4(.655, .658, .097, 0), new Vector4(.228, .542, .073, 1)];
  let live: Vector4[] = [];
  let previousState: FishingSpotSettings | undefined;
  let previousLocations: Vector4[] | undefined;

  function setSpots(spots: readonly FishingSpot[], mapWidth: number, mapHeight: number) {
    live = [];
    if (!Number.isFinite(mapWidth) || !Number.isFinite(mapHeight) || mapWidth <= 0 || mapHeight <= 0) return;
    for (const { x, y, radius, special } of spots) {
      if (![x, y, radius].every(Number.isFinite) || x < 0 || x > mapWidth || y < 0 || y > mapHeight || radius <= 0) continue;
      live.push(new Vector4(x / mapWidth, y / mapHeight, Math.min(.25, radius / mapWidth), Number(special === true)));
      if (live.length >= maxSpots) break;
    }
  }

  function update(settings: FishingSpotSettings, dt: number, darkness: number) {
    if (previousState !== settings) {
      previousState = settings;
      uniforms.u_fishMode.value = settings.mode === 'center' ? 2 : 1;
      readColor(uniforms.u_fishNormalColor.value, settings.normalColor);
      readColor(uniforms.u_fishSpecialColor.value, settings.specialColor);
      readColor(uniforms.u_fishLightColor.value, settings.lightColor);
      uniforms.u_fishCenter.value.set(settings.centerSize / 100, settings.centerBrightness / 100, settings.centerPulse / 100);
      uniforms.u_fishEdge.value.set(settings.edgeBrightness / 100, settings.edgeContrast / 100);
    }
    const locations = live.length ? live : settings.testSpots ? previews : live;
    if (previousLocations !== locations) {
      previousLocations = locations;
      locations.forEach((value, index) => uniforms.u_fishLocations.value[index].copy(value));
    }
    uniforms.u_fishCount.value = settings.enabled ? locations.length : 0;
    uniforms.u_fishDarkness.value = darkness;
    uniforms.u_fishTime.value += dt;
    uniforms.u_fishSweep.value = (uniforms.u_fishSweep.value + dt * .49 * settings.scanSpeed / 100) % 1;
    uniforms.u_fishOrbit.value = (uniforms.u_fishOrbit.value + dt * 2.08 * settings.edgeSpeed / 100) % TAU;
    uniforms.u_fishPulsePhase.value = (uniforms.u_fishPulsePhase.value + dt * 2.65 * settings.centerPulseRate / 100) % TAU;
  }

  return { uniforms, setSpots, update };
}
