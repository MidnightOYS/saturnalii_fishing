export type ZoomEase = {
  delay: number;
  releaseDuration: number;
  resistance: number;
  closeStart: number;
  closeRelease: number;
  openStart: number;
  useCrownThreshold: boolean;
};

export const DEFAULT_CAMERA_EASE = { enabled: true, delay: 90, releaseDuration: 120, resistance: 60, closeStart: 360, closeRelease: 385, openStart: 120, useCrownThreshold: true };

/** Normalize persisted values to the same ranges and steps as the live controls. */
export function readCameraEase(raw: unknown) {
  const result = { ...DEFAULT_CAMERA_EASE };
  if (!raw || typeof raw !== 'object') return result;
  const value = raw as Record<string, unknown>;
  for (const key of ['enabled','useCrownThreshold'] as const) if (typeof value[key] === 'boolean') result[key] = value[key];
  for (const [key, min, max, step] of [ ['delay',0,250,5], ['releaseDuration',40,400,10], ['resistance',0,90,5], ['closeStart',300,390,1], ['closeRelease',350,399,1], ['openStart',105,180,1] ] as const) {
    const n = value[key];
    if (typeof n === 'number' && Number.isFinite(n)) result[key] = Math.max(min, Math.min(max, min + Math.round((n-min)/step)*step));
  }
  result.closeRelease = Math.max(result.closeStart + 1, result.closeRelease);
  return result;
}

export function updateZoomGoal(goal: number, current: number, factor: number, direction: number, pendingReverse: number) {
  const change = Math.log(factor);
  const nextDirection = Math.sign(change);
  if (!nextDirection) return { goal, direction, pendingReverse, accepted: false };
  if (direction && nextDirection !== direction) {
    pendingReverse += change;
    if (Math.abs(pendingReverse) < .003) return { goal, direction, pendingReverse, accepted: false };
    return { goal: Math.max(1, Math.min(4, current * Math.exp(pendingReverse))), direction: nextDirection, pendingReverse: 0, accepted: true };
  }
  return { goal: Math.max(1, Math.min(4, goal * factor)), direction: nextDirection, pendingReverse: 0, accepted: true };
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
  if (resistance > 0 && goal > current && current >= settings.closeStart / 100) {
    const start = settings.closeStart / 100;
    const end = Math.max(start + .01, settings.closeRelease / 100);
    const progress = Math.max(0, Math.min(1, (current - start) / (end - start)));
    speed = 1 - resistance * (1 - progress);
  } else if (resistance > 0 && goal < current && current <= openStart) {
    const end = Math.max(1, openStart - .24);
    const progress = Math.max(0, Math.min(1, (openStart - current) / (openStart - end)));
    speed = 1 - resistance * (1 - progress);
  }
  const releasing = resistance > 0 && ((goal >= 4 && current >= settings.closeRelease / 100) ||
    (goal <= 1 && current <= openRelease));
  const duration = releasing ? settings.releaseDuration / 4.6 : settings.delay;
  if (duration <= 0) return goal;
  const blend = 1 - Math.exp(-frameTime * (releasing ? 1 : speed) / (duration / 1000));
  let next = current + (goal - current) * blend;
  const closeEntry = settings.closeStart / 100;
  if (resistance > 0 && goal > closeEntry && current < closeEntry && next > closeEntry) next = closeEntry;
  if (resistance > 0 && goal < openStart && current > openStart && next <= openStart + .001) next = openStart;
  return Math.abs(goal - next) < .001 ? goal : Math.max(1, Math.min(4, next));
}
