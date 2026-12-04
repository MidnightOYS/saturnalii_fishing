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
  moving: boolean; readonly footprint: readonly Point[];
  stop(): void;
  canOccupy(point: Point, heading?: number): boolean;
  update(dt: number, speed: number, direction?: Point): void;
}

const turnRate = 8; // rad/s; preserve the navigation helm's open-water yaw rate.
const collisionStep = 1.5; // map px; smaller than the minimum 4 px occupancy cell.
const rest = 1e-7;
const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to-from), Math.cos(to-from));

/** Exact average of a linear throttle ramp, including a partial final frame.
 * Slider values remain 0→top-speed and top-speed→0 durations. */
function ramp(start: number, target: number, limit: number, seconds: number, dt: number) {
  const duration = seconds * Math.abs(target - start) / limit;
  const used = Math.min(dt, duration);
  const end = duration > dt ? start + (target - start) * dt / duration : target;
  return { end, average: ((start + end) * .5 * used + target * (dt-used)) / dt };
}

/** The hull can yaw while it coasts. Sweep translation and rotation together
 * without letting the bow cut ashore. Keep tangent motion at a shoreline. */
function sweepHelm(helm: Helm, travel: Point, turn: number) {
  const x = helm.position.x, y = helm.position.y;
  let radius = 0;
  if (turn) for (const point of helm.footprint) radius = Math.max(radius, Math.hypot(point.x-x, point.y-y));
  // Hull vertices can travel along the turn arc as well as with the center.
  const steps = Math.max(1, Math.ceil((Math.hypot(travel.x,travel.y)+radius*Math.abs(turn))/collisionStep));
  const sx = travel.x/steps, sy = travel.y/steps, yaw = turn/steps;
  let clipped = false;
  helm.moving = false;
  for (let i=0; i<steps; i++) {
    const from = helm.position;
    const goal = {x:from.x+sx, y:from.y+sy};
    const targetHeading = helm.heading + yaw;
    if (helm.canOccupy(goal,targetHeading)) {
      helm.position = goal; helm.heading = targetHeading;
      continue;
    }
    // A close wall can forbid rotation without forbidding backward or sideways
    // motion. Test rotation and translation separately when the joint probe fails.
    if (yaw && helm.canOccupy(from,targetHeading)) helm.heading = targetHeading;
    if (helm.canOccupy(goal,helm.heading)) {
      helm.position = goal;
      continue;
    }
    clipped = true;
    const xStep = {x:goal.x, y:from.y}, yStep = {x:from.x, y:goal.y};
    if (Math.abs(sx)>=Math.abs(sy)) {
      if (sx&&helm.canOccupy(xStep,helm.heading)) helm.position=xStep;
      else if (sy&&helm.canOccupy(yStep,helm.heading)) helm.position=yStep;
    } else {
      if (sy&&helm.canOccupy(yStep,helm.heading)) helm.position=yStep;
      else if (sx&&helm.canOccupy(xStep,helm.heading)) helm.position=xStep;
    }
  }
  const motion={x:helm.position.x-x, y:helm.position.y-y};
  helm.moving=Math.hypot(motion.x,motion.y)>rest;
  return {motion,clipped};
}

/** Input steers the bow independently of velocity. Inertia survives yaw, with
 * directional thrust, sideways water resistance and a finite braking distance. */
export class BoatMotion {
  private velocity: Point = { x: 0, y: 0 };
  private manualInertia = false;
  reset() { this.velocity = { x: 0, y: 0 }; this.manualInertia = false; }

  update(helm: Helm, elapsed: number, limit: number, settings: BoatInertia, direction?: Point) {
    const dt = Math.min(.1, Math.max(0, elapsed));
    if (!(dt > 0) || !Number.isFinite(limit) || !(limit > 0)) {
      if (limit === 0 || !Number.isFinite(limit)) this.reset();
      helm.update(0,0);
      return;
    }
    const magnitude = direction ? Math.hypot(direction.x,direction.y) : 0;
    const manual = !!direction && Number.isFinite(magnitude) && magnitude>rest;
    const routed = !manual && !!helm.destination;
    const acceleration = settings.accelerationMs / 1000, braking = settings.brakingMs / 1000;
    const speed=Math.hypot(this.velocity.x,this.velocity.y);

    if (routed) {
      this.manualInertia = false;
      const old = helm.position, oldHeading = helm.heading;
      // Track the whole remaining navigable path (not a line across a breakwater).
      const desired = braking>0 ? Math.min(limit,Math.sqrt(2*limit/braking*helm.remainingTravel)) : limit;
      const v = ramp(speed,desired,limit,desired>=speed?acceleration:braking,dt);
      helm.update(dt,v.average);
      const dx=helm.position.x-old.x, dy=helm.position.y-old.y, moved=Math.hypot(dx,dy);
      if (!helm.destination) this.reset();
      else if (moved>rest) this.velocity={x:dx/moved*v.end,y:dy/moved*v.end};
      else if (helm.heading!==oldHeading) {
        // A routed turn occupies time but should not charge speed at infinite thrust.
        const cooled=ramp(speed,0,limit,braking,dt).end;
        this.velocity={x:Math.cos(helm.heading)*cooled,y:Math.sin(helm.heading)*cooled};
      } else this.velocity={x:0,y:0};
      return;
    }
    if (!manual && !this.manualInertia) { this.reset(); helm.update(0,0); return; }
    if (manual&&helm.destination) helm.stop();

    const dx = manual ? direction!.x/magnitude : speed>rest ? this.velocity.x/speed : Math.cos(helm.heading);
    const dy = manual ? direction!.y/magnitude : speed>rest ? this.velocity.y/speed : Math.sin(helm.heading);
    const along = this.velocity.x*dx+this.velocity.y*dy;
    const side = -this.velocity.x*dy+this.velocity.y*dx;
    let a: ReturnType<typeof ramp>;
    if (manual && along<0) {
      // Brake before the propulsive force changes sign after a reverse command.
      const stopIn = -along * braking / limit;
      if (stopIn>=dt) a=ramp(along,0,limit,braking,dt);
      else {
        const after=ramp(0,limit,limit,acceleration,dt-stopIn);
        a={end:after.end,average:(along*stopIn*.5+after.average*(dt-stopIn))/dt};
      }
    } else a=ramp(along,manual?limit:0,limit,manual&&along<limit?acceleration:braking,dt);
    const b=ramp(side,0,limit,braking,dt);
    const avg={x:a.average*dx-b.average*dy,y:a.average*dy+b.average*dx};
    const next={x:a.end*dx-b.end*dy,y:a.end*dy+b.end*dx};
    const averageSpeed=Math.hypot(avg.x,avg.y), nextSpeed=Math.hypot(next.x,next.y);
    const segment=dt*Math.min(1,limit/Math.max(averageSpeed,rest));
    const yaw=manual?angleDelta(helm.heading,Math.atan2(dy,dx)):0;
    const turn=Math.max(-dt*turnRate,Math.min(dt*turnRate,yaw));
    const {motion,clipped}=sweepHelm(helm,{x:avg.x*segment,y:avg.y*segment},turn);
    const scale=Math.min(1,limit/Math.max(nextSpeed,rest));
    if (clipped) {
      // Shore contact takes away momentum aimed at land. A glancing impact can
      // retain the part of its velocity supported by actual swept travel.
      const moved=Math.hypot(motion.x,motion.y), span=averageSpeed*segment;
      const dot=moved>rest?((motion.x*avg.x+motion.y*avg.y)/(moved*Math.max(averageSpeed,rest))):1;
      if (moved<=rest||moved<span*.999&&dot>.999) this.velocity={x:0,y:0};
      else {
        const tx=motion.x/moved, ty=motion.y/moved;
        const remaining=Math.max(0,(next.x*tx+next.y*ty)*scale);
        this.velocity={x:tx*remaining,y:ty*remaining};
      }
    } else this.velocity={x:next.x*scale,y:next.y*scale};
    this.manualInertia=manual||Math.hypot(this.velocity.x,this.velocity.y)>rest;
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
