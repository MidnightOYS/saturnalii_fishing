// CSS cubic-bezier coordinates. Both axes stay in [0, 1], so their Béziers
// remain monotone and can be inverted even when the handles cross.
export type CloudCurve = readonly [number, number, number, number];
export const smoothCurve: CloudCurve = [.28, 0, .35, 1];
export const curveChoices: ReadonlyArray<readonly [string, CloudCurve]> = [
  ['Мягко', smoothCurve], ['Равномерно', [0, 0, 1, 1]], ['Быстрый старт', [.12, .65, .35, 1]],
  ['Медленный старт', [.6, 0, .9, .45]],
];
const clamp = (v: number) => Math.min(1, Math.max(0, v));
export function normalizeCurve(value: unknown): CloudCurve {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(n => typeof n === 'number' && Number.isFinite(n))) return [...smoothCurve];
  return value.map(n => Math.round(clamp(n) * 1000) / 1000) as unknown as CloudCurve;
}
function cubic(t: number, a: number, b: number) {
  const u = 1 - t;
  return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
}
function inverse(q: number, a: number, b: number) {
  if (q <= 0 || q >= 1) return clamp(q);
  let lo = 0, hi = 1;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (cubic(mid, a, b) < q) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
export function easedValue(curve: CloudCurve, time: number) {
  return cubic(inverse(time, curve[0], curve[2]), curve[1], curve[3]);
}
export function curveTimeAt(curve: CloudCurve, value: number) {
  return cubic(inverse(value, curve[1], curve[3]), curve[0], curve[2]);
}
// Move along the selected envelope in elapsed seconds; inverting the visible
// value avoids a discontinuity on reversal, scrubbing, or live curve edits.
export function stepCrown(progress: number, goal: number, dt: number, duration: number, curve: CloudCurve) {
  if (goal === progress || dt <= 0) return progress;
  const entering = goal > progress;
  const time = curveTimeAt(curve, entering ? progress : 1 - progress);
  const fraction = easedValue(curve, Math.min(1, time + dt / duration));
  const next = entering ? Math.min(goal, fraction) : Math.max(goal, 1 - fraction);
  return Math.abs(next - goal) < 1e-8 ? goal : next;
}
