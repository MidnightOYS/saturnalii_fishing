import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoatNavigation } from '../src/visual-v2/navigation.ts';

const width = 320;
const height = 260;
const wall = [{ x: 160, y: 30 }, { x: 168, y: 30 }, { x: 168, y: 170 }, { x: 160, y: 170 }];
const outline = [[19, 0], [12, 7], [-14, 6], [-18, 0], [-14, -6], [12, -7]];

function makeNavigation() {
  const coast = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  return new BoatNavigation({ width, height, coast, obstacles: [wall] }, { x: 86, y: 110 }, 1, .8, outline);
}

test('click route steers a moving hull around an obstruction', () => {
  const nav = makeNavigation();
  const destination = { x: 241, y: 110 };
  assert(nav.steerTo(destination));
  let passedWall = false;
  for (let frame = 0; frame < 300; frame++) {
    const target = nav.routeTarget();
    if (!target) break;
    const { x, y } = nav.position;
    const dx = target.x - x;
    const dy = target.y - y;
    const distance = Math.hypot(dx, dy);
    const step = Math.min(1, 2 / distance);
    const next = { x: x + step * dx, y: y + step * dy };
    const heading = Math.atan2(dy, dx);
    assert(nav.canOccupy(next, heading));
    if (next.x >= 160 && next.x <= 168 && next.y > 170) passedWall = true;
    nav.track(next, heading);
  }
  assert(passedWall);
  assert.equal(nav.destination, null);
  assert(Math.hypot(nav.position.x - destination.x, nav.position.y - destination.y) <= 3);
});

test('passability uses the supplied hull and scales it around the tracked pose', () => {
  const nav = makeNavigation();
  assert(nav.isWater({ x: 136, y: 110 }));
  assert(!nav.isWater({ x: 164, y: 110 }));
  nav.track({ x: 136, y: 110 }, 0);
  assert(nav.canOccupy(nav.position));
  assert.equal(nav.footprint[0].x, 155);
  assert(!nav.setScale(2));
  nav.reset({ x: 86, y: 110 });
  assert(nav.setScale(2));
  assert.equal(nav.footprint[0].x, 124);
});
