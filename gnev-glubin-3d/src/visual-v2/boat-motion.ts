import type { Point } from './navigation';

export interface BoatInertia { accelerationMs: number; brakingMs: number; }
export const DEFAULT_BOAT_INERTIA: BoatInertia = { accelerationMs: 650, brakingMs: 500 };

export function readBoatInertia(raw: unknown): BoatInertia {
  const values = raw && typeof raw === 'object' ? raw as Partial<BoatInertia> : {};
  const time = (n: unknown, fallback: number) => typeof n === 'number' && Number.isFinite(n)
    ? Math.max(0, Math.min(3000, Math.round(n / 50) * 50)) : fallback;
  return { accelerationMs: time(values.accelerationMs, DEFAULT_BOAT_INERTIA.accelerationMs),
    brakingMs: time(values.brakingMs, DEFAULT_BOAT_INERTIA.brakingMs) };
}

interface Helm {
  position: Point; heading: number; destination: Point | null; remainingTravel: number;
  update(dt: number, speed: number, direction?: Point): void;
}

/** Exact average of a linear throttle ramp, including a partial final frame. */
function ramp(start: number, target: number, limit: number, seconds: number, dt: number) {
  const duration = seconds * Math.abs(target - start) / limit;
  const used = Math.min(dt, duration);
  const end = duration > dt ? start + (target - start) * dt / duration : target;
  return { end, average: ((start + end) * .5 * used + target * (dt-used)) / dt };
}

/** Navigation still sweeps all hull translations and rotations (including coasting). */
export class BoatMotion {
  private speed = 0;
  private keyboard = false;
  private course = { x: 1, y: 0 };
  reset() { this.speed = 0; this.keyboard = false; }

  update(helm: Helm, elapsed: number, limit: number, settings: BoatInertia, direction?: Point) {
    const dt = Math.min(.1, Math.max(0, elapsed));
    if (!(dt > 0) || !(limit > 0)) { helm.update(0, 0); return; }
    const manual = !!direction && !!(direction.x || direction.y);
    const routed = !manual && !!helm.destination;
    const coasting = !manual && !routed && this.keyboard;
    if (!manual && !routed && !coasting) { this.reset(); helm.update(0, 0); return; }
    const acceleration = settings.accelerationMs / 1000, braking = settings.brakingMs / 1000;
    const old = { ...helm.position };
    if (routed) {
      this.keyboard = false;
      // Use the rest of the whole path, not distance across a wall to its endpoint.
      const desired = braking > 0 ? Math.min(limit, Math.sqrt(2 * limit / braking * helm.remainingTravel)) : limit;
      const v = ramp(this.speed, desired, limit, desired >= this.speed ? acceleration : braking, dt);
      helm.update(dt, v.average);
      this.speed = helm.destination ? v.end : 0;
      const dx = helm.position.x-old.x, dy = helm.position.y-old.y, moved = Math.hypot(dx,dy);
      if (moved > 1e-8) this.course = {x:dx/moved,y:dy/moved};
      else this.speed = 0;
      return;
    }
    const n = manual ? Math.hypot(direction!.x,direction!.y) : 1;
    const dx = manual ? direction!.x/n : this.course.x, dy = manual ? direction!.y/n : this.course.y;
    // Keep sideways momentum when changing course. Reversing the controls first
    // removes the old forward velocity, then starts accelerating in reverse.
    const vx = this.course.x*this.speed, vy = this.course.y*this.speed;
    const along = vx*dx+vy*dy, side = -vx*dy+vy*dx;
    let a: ReturnType<typeof ramp>;
    if (manual && along < 0) {
      const stopIn = -along * braking / limit;
      if (stopIn >= dt) a = ramp(along,0,limit,braking,dt);
      else {
        const after = ramp(0,limit,limit,acceleration,dt-stopIn);
        a = {end:after.end,average:(along*stopIn*.5+after.average*(dt-stopIn))/dt};
      }
    } else a = ramp(along,manual ? limit : 0,limit,manual && along < limit ? acceleration : braking,dt);
    const b = ramp(side,0,limit,braking,dt);
    const average = { x:a.average*dx-b.average*dy, y:a.average*dy+b.average*dx };
    const next = { x:a.end*dx-b.end*dy, y:a.end*dy+b.end*dx };
    const avgSpeed = Math.hypot(average.x,average.y);
    helm.update(dt,Math.min(limit, avgSpeed),average);
    this.speed = Math.min(limit,Math.hypot(next.x,next.y));
    if (this.speed > 1e-7) {
      const norm = Math.hypot(next.x,next.y);
      this.course = {x:next.x/norm,y:next.y/norm};
    }
    // A turn in place or blocked wall must not bank thrust. On a diagonal
    // shore slide, take the accepted tangent instead of storing an inland drift.
    const mx = helm.position.x-old.x, my = helm.position.y-old.y, moved = Math.hypot(mx,my);
    if (moved < 1e-8) this.speed = 0;
    else if (avgSpeed > 0 && (mx*average.x+my*average.y)/(moved*avgSpeed) < .99)
      this.course = {x:mx/moved,y:my/moved};
    this.keyboard = manual || this.speed > 1e-7;
  }
}

/** Project the real GLB stern and its water-plane axes into the map sprite scene.
 * The scanned hull points towards local -Z; frame X runs toward its narrow right tip.
 * Matrix rows are in sprite (right/up) coordinates, not downward map coordinates. */
export function wakeBasis(m: ArrayLike<number>, mapWidth: number, mapHeight: number, sinElev: number,
  cosElev: number, halfLength: number) {
  const projectY = (i: number) => m[i+1] * cosElev - m[i+2] * sinElev;
  return {
    x: mapWidth / 2 + m[12] + halfLength * m[8],
    y: mapHeight / 2 + projectY(12) + halfLength * projectY(8),
    xx: -m[8], xy: -projectY(8), yx: -m[0], yy: -projectY(0),
  };
}
