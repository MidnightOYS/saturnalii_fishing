// Keep the clock and helm on the same timeline. Ignore long stalls and hidden tabs.
export function simulationSeconds(seconds: number, hidden: boolean) {
  return hidden || !Number.isFinite(seconds) ? 0 : Math.min(.15, Math.max(0, seconds));
}

// Subdivide movement only. The rig, water, shadows and audio still update once per frame.
export function motionSteps(seconds: number) {
  return Math.max(1, Math.ceil(seconds * 60 - 1e-8));
}
