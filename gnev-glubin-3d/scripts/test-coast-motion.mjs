import { test } from 'node:test';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { BoatNavigation } from '../src/visual-v2/navigation.ts';
import { stepCoastMotion } from '../src/visual-v2/poseidon-boat/coast-motion.ts';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const projection = Math.sin(Math.atan2(1100, 850));
// Captured from the shipped model at BOAT_LENGTH=62, hull size 100%.
const scale = 1.170916304192883;
const hull = [
  [31.4260529, -0.1846673],
  [31.3133334, 0.0105685],
  [13.8583761, 10.0881929],
  [-12.9281053, 10.0881929],
  [-30.4372172, -0.0206976],
  [-30.5739471, -0.2575207],
  [-30.5739471, -0.5732351],
  [-30.4372166, -0.8100593],
  [-12.9280995, -10.9189527],
  [13.7860289, -10.9189527],
  [31.328478, -0.790815],
  [31.4260529, -0.6218103],
];
const directions = [[0,1],[1,1],[-1,1],[1,0],[-1,0],[0,-1],[1,-1],[-1,-1]];
const point = (x,z) => ({x: x * scale, y: z * scale * projection});
const heading = a => Math.atan2(Math.sin(a) * projection, Math.cos(a));

test('bridge contacts have a keyboard exit and saved positions remain navigable', async () => {
  const {data, info} = await sharp('visual-v2-public/visual-v2/coast.png').ensureAlpha()
    .raw().toBuffer({resolveWithObject:true});
  const obstacles = require('../visual-v2-public/visual-v2/sprites.json')
    .filter(sprite => !sprite.submerged).map(sprite => sprite.collision.map(([x,y])=>({x,y})));
  const map = {width:2048, height:1152, coast:{data,width:info.width,height:info.height}, obstacles};
  const nav = new BoatNavigation(map,{x:1035,y:272},1,projection,hull);
  const pass = (x,z,a) => nav.canManeuver(point(x,z),heading(a));
  function step(boat,dir) {
    stepCoastMotion(boat,dir,80,1/60,pass);
    assert(nav.canOccupy(point(boat.x,boat.y), heading(boat.angle)), 'hull crossed an obstacle');
  }
  let approaches = 0;
  for (let x=640; x<=918; x+=9) for (const dx of [-1,0,1]) {
    const input = {x:dx,y:-1/projection};
    const boat = {x:x/scale,y:534/scale/projection,angle:Math.atan2(input.y,dx),
      vx:0,vy:0,turnRate:0,acceleration:0,rowing:false};
    if (!pass(boat.x,boat.y,boat.angle)) continue;
    approaches++;
    for (let i=0;i<145;i++) step(boat,input);
    const contact = point(boat.x,boat.y);
    nav.reset(contact);
    assert(nav.canManeuver(nav.position));
    let exits = 0;
    for (const [x,y] of directions) {
      const probe = {...boat, vx:0,vy:0,turnRate:0};
      for (let i=0;i<95;i++) step(probe,{x,y:y/projection});
      if (Math.hypot(probe.x-boat.x,probe.y-boat.y)>5) exits++;
    }
    assert(exits>0, 'stuck at '+JSON.stringify(contact));
  }
  assert(approaches>=30);
});

test('stern can back out of a narrow channel without turning or changing idle position', () => {
  const boat = {x:0,y:0,angle:0,vx:0,vy:0,turnRate:0,acceleration:0,rowing:false};
  const pass = (x,y,angle) => x<=0 && Math.abs(y)<1 && Math.abs(angle)<1e-6;
  for (let i=0;i<30;i++) stepCoastMotion(boat,{x:0,y:0},80,1/60,pass);
  assert.equal(boat.x,0);
  for (let i=0;i<60;i++) stepCoastMotion(boat,{x:-1,y:0},80,1/60,pass);
  assert(boat.x < -15);
  assert.equal(boat.angle,0);
});
