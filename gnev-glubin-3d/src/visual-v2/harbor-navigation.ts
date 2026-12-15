import outlines from '../../art/visual-v2/harbor-outlines.json' with { type: 'json' };
import type { Point } from './navigation';

// Harbor outlines are traced at 1024 px, half the width of the game map.
export const harborObstacles = [
  ...Object.values(outlines.navigation_only),
  outlines.landmark_shoreline.lighthouse_stone,
].map(outline => outline.split(' ').map(pair => {
  const [x, y] = pair.split(',').map(Number);
  return { x: x * 2, y: y * 2 };
}));

const inletMouth = { x: 1579, y: 120 };
const inletHintReach = 102; // World distance from the entrance, independent of camera zoom.

export function inletHintAt(position: Point): Point | undefined {
  if (Math.hypot(position.x - inletMouth.x, position.y - inletMouth.y) <= inletHintReach) return inletMouth;
}
