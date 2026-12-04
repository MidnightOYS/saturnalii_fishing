export type ZoomEase = {
  delay: number;
  releaseDuration: number;
  resistance: number;
  closeStart: number;
  closeRelease: number;
  openStart: number;
  useCrownThreshold: boolean;
};

export const MIN_MAP_ZOOM = 1;
export const DEFAULT_MAP_ZOOM = 1.18;
export const MAX_GAMEPLAY_ZOOM = 2.13;
export const MAX_SETTINGS_ZOOM = 4;
export const CAMERA_CLOSE_START_RANGE = [175, 209] as const;
export const CAMERA_CLOSE_RELEASE_RANGE = [194, 212] as const;

export const DEFAULT_CAMERA_EASE = { enabled: true, delay: 90, releaseDuration: 120, resistance: 60, closeStart: 198, closeRelease: 207, openStart: 120, useCrownThreshold: true };

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

// Older profiles used the 100–400% wheel range. Preserve the relative placement
// of their close-end easing instead of moving those controls to the new ceiling.
function migrateCloseThreshold(percent: number) {
  return 100 + (percent - 100) * (MAX_GAMEPLAY_ZOOM - 1) / (MAX_SETTINGS_ZOOM - 1);
}

/** Normalize persisted values to the same ranges and steps as the live controls. */
export function readCameraEase(raw: unknown) {
  const result = { ...DEFAULT_CAMERA_EASE };
  if (!raw || typeof raw !== 'object') return result;
  const value = raw as Record<string, unknown>;
  for (const key of ['enabled','useCrownThreshold'] as const) if (typeof value[key] === 'boolean') result[key] = value[key];
  for (const [key, min, max, step] of [ ['delay',0,250,5], ['releaseDuration',40,400,10], ['resistance',0,90,5], ['closeStart',...CAMERA_CLOSE_START_RANGE,1], ['closeRelease',...CAMERA_CLOSE_RELEASE_RANGE,1], ['openStart',105,180,1] ] as const) {
    const n = value[key];
    if (typeof n !== 'number' || !Number.isFinite(n)) continue;
    const migrated = (key === 'closeStart' || key === 'closeRelease') && n >= 300
      ? migrateCloseThreshold(n)
      : n;
    result[key] = clamp(min + Math.round((migrated - min) / step) * step, min, max);
  }
  result.closeRelease = Math.max(result.closeStart + 1, result.closeRelease);
  return result;
}

/**
 * Gestures cannot increase the map beyond the gameplay ceiling. If Settings
 * has already placed the camera higher, inward gestures do nothing; outward
 * gestures reduce magnification continuously, including above the ceiling.
 */
export function updateZoomGoal(goal: number, current: number, factor: number, direction: number, pendingReverse: number) {
  if (!Number.isFinite(factor) || factor <= 0) return { goal, direction, pendingReverse, accepted: false };
  const change = Math.log(factor);
  const nextDirection = Math.sign(change);
  if (!nextDirection) return { goal, direction, pendingReverse, accepted: false };
  if (nextDirection > 0 && Math.max(goal, current) > MAX_GAMEPLAY_ZOOM) {
    return { goal, direction, pendingReverse: 0, accepted: false };
  }
  const ceiling = nextDirection > 0 ? MAX_GAMEPLAY_ZOOM : MAX_SETTINGS_ZOOM;
  if (direction && nextDirection !== direction) {
    pendingReverse += change;
    if (Math.abs(pendingReverse) < .003) return { goal, direction, pendingReverse, accepted: false };
    return { goal: clamp(current * Math.exp(pendingReverse), MIN_MAP_ZOOM, ceiling), direction: nextDirection, pendingReverse: 0, accepted: true };
  }
  return { goal: clamp(goal * factor, MIN_MAP_ZOOM, ceiling), direction: nextDirection, pendingReverse: 0, accepted: true };
}

/** Advance toward the exact zoom goal with resistance only inside the end bands. */
export function stepCameraZoom(current: number, goal: number, elapsed: number, settings: ZoomEase, crownHideZoom: number) {
  const resistance = Math.max(0, Math.min(90, settings.resistance)) / 100;
  const openStart = settings.useCrownThreshold
    ? Math.max(1.05, Math.min(1.8, crownHideZoom / 100))
    : Math.max(1.05, Math.min(1.8, settings.openStart / 100));
  const openRelease = Math.max(1, Math.min(1.24, openStart - Math.min(.12, (openStart - 1) / 2)));
  const frameTime = Math.min(.05, Math.max(0, elapsed));
  let speed = 1;
  const closingInGameplay = goal > current && goal <= MAX_GAMEPLAY_ZOOM;
  if (resistance > 0 && closingInGameplay && current >= settings.closeStart / 100) {
    const start = settings.closeStart / 100;
    const end = Math.max(start + .01, settings.closeRelease / 100);
    const progress = Math.max(0, Math.min(1, (current - start) / (end - start)));
    speed = 1 - resistance * (1 - progress);
  } else if (resistance > 0 && goal < current && current <= openStart) {
    const end = Math.max(1, openStart - .24);
    const progress = Math.max(0, Math.min(1, (openStart - current) / (openStart - end)));
    speed = 1 - resistance * (1 - progress);
  }
  const releasing = resistance > 0 && ((closingInGameplay && goal >= MAX_GAMEPLAY_ZOOM && current >= settings.closeRelease / 100) ||
    (goal < current && goal <= MIN_MAP_ZOOM && current <= openRelease));
  const duration = releasing ? settings.releaseDuration / 4.6 : settings.delay;
  if (duration <= 0) return goal;
  const blend = 1 - Math.exp(-frameTime * (releasing ? 1 : speed) / (duration / 1000));
  let next = current + (goal - current) * blend;
  const closeEntry = settings.closeStart / 100;
  if (resistance > 0 && closingInGameplay && goal > closeEntry && current < closeEntry && next > closeEntry) next = closeEntry;
  if (resistance > 0 && goal < openStart && current > openStart && next <= openStart + .001) next = openStart;
  return Math.abs(goal - next) < .001 ? goal : clamp(next, MIN_MAP_ZOOM, MAX_SETTINGS_ZOOM);
}
