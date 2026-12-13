import type { Direction, NativeMotion } from './published-runtime.mjs';
import { stepBoatMotion } from './published-runtime.mjs';

type Passable = (x: number, z: number, heading: number) => boolean;

// Small sweeps retain sliding along the edge without crossing a thin pier or shoreline.
const COAST_SLIDE_ANGLES = [Math.PI / 8, Math.PI / 4, 3 * Math.PI / 8];
function moveAlongCoast(
  motion: NativeMotion,
  dx: number,
  dz: number,
  canOccupy: Passable,
) {
  const increments = Math.ceil(Math.hypot(dx, dz));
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


// The normal helm turns first and can only propel the boat forwards. When a
// contact blocks that turn, let the oars push off without swinging the hull
// through the obstacle. Each push uses the same full-hull collision test.
export function stepCoastMotion(
  boat: NativeMotion, direction: Direction, speed: number, dt: number, canOccupy: Passable,
) {
  const x = boat.x, z = boat.y, angle = boat.angle;
  stepBoatMotion(boat, direction, speed, false, dt,
    (state, dx, dz) => moveAlongCoast(state, dx, dz, canOccupy), canOccupy);
  if (!dt || (!direction.x && !direction.y) || boat.angle !== angle) return;
  const length = Math.hypot(direction.x, direction.y);
  const ux = direction.x / length, uz = direction.y / length;
  if ((boat.x - x) * ux + (boat.y - z) * uz > speed * dt * .04) return;
  if (ux * Math.cos(angle) + uz * Math.sin(angle) > .9999) return;
  // Row at half speed until the ordinary steering can turn again.
  boat.x = x;
  boat.y = z;
  moveAlongCoast(boat, ux * speed * dt * .5, uz * speed * dt * .5, canOccupy);
  boat.vx = (boat.x - x) / dt;
  boat.vy = (boat.y - z) / dt;
  boat.acceleration = 0;
  boat.rowing = Math.hypot(boat.vx, boat.vy) > 5;
}
