// node --experimental-transform-types --test scripts/test-boat-motion.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { BoatNavigation } from '../src/visual-v2/navigation.ts';
import { BoatMotion, DEFAULT_BOAT_INERTIA, readBoatInertia, wakeBasis } from '../src/visual-v2/boat-motion.ts';
const projection = 1100 / Math.hypot(1100,850);
const cosine = Math.sqrt(1-projection**2);
const coast = {width:500,height:300,data:new Uint8ClampedArray(500*300*4)};
const map = {width:500,height:300,coast,obstacles:[]};
const fresh = () => ({ nav:new BoatNavigation(map,{x:100,y:140},1,projection), motion:new BoatMotion() });
const right = {x:1,y:0};
const eps = (a,b,tol=1e-6) => assert.ok(Math.abs(a-b) < tol, a+' vs '+b);
test('input sanitization supports zero, finite capped milliseconds and legacy defaults',()=>{
  assert.deepEqual(readBoatInertia({accelerationMs:0,brakingMs:-50}),{accelerationMs:0,brakingMs:0});
  assert.deepEqual(readBoatInertia({accelerationMs:99,brakingMs:3500}),{accelerationMs:100,brakingMs:3000});
  assert.deepEqual(readBoatInertia({accelerationMs:NaN}),DEFAULT_BOAT_INERTIA);
});
test('accelerates, coasts to an actual stop, independent of frame rate',()=>{
  for (const fps of [20,30,60,120]) {
    const {nav,motion}=fresh();const settings={accelerationMs:1000,brakingMs:500};
    const run=(n,input)=>{for(let i=0;i<n;i++)motion.update(nav,1/fps,100,settings,input)};
    run(fps/2,right);eps(nav.position.x,112.5);
    run(fps/2,right);eps(nav.position.x,150);
    run(fps/2);eps(nav.position.x,175);run(fps*2);eps(nav.position.x,175);
  }
});
test('0 ms is immediate, reset carries no velocity, coast cannot cross a wall',()=>{
  const {nav,motion}=fresh(), zero={accelerationMs:0,brakingMs:0};
  motion.update(nav,.05,100,zero,right);eps(nav.position.x,105);
  motion.update(nav,.05,100,zero);eps(nav.position.x,105);
  for(let i=0;i<30;i++)motion.update(nav,.05,100,DEFAULT_BOAT_INERTIA,right);
  motion.reset();const x=nav.position.x;motion.update(nav,.05,100,DEFAULT_BOAT_INERTIA);eps(nav.position.x,x);
  const wall=new BoatNavigation({...map,obstacles:[[{x:200,y:0},{x:212,y:0},{x:212,y:300},{x:200,y:300}]]},{x:100,y:140},1,projection);
  const physics=new BoatMotion(), opts={accelerationMs:0,brakingMs:3000};
  for(let i=0;i<12;i++)physics.update(wall,.05,100,opts,right);
  for(let i=0;i<70;i++)physics.update(wall,.05,100,opts);
  assert(wall.position.x>158 && wall.position.x<170);assert(wall.canOccupy(wall.position));
});
test('tap route slows before the final point; never overshoots or starts coasting afterwards',()=>{
  const {nav,motion}=fresh();assert(nav.steerTo({x:285,y:140}));
  const deltas=[];for(let i=0;i<360;i++){const x=nav.position.x;motion.update(nav,1/60,120,DEFAULT_BOAT_INERTIA);if(nav.position.x>x)deltas.push(nav.position.x-x);assert(nav.position.x<=285+1e-6);}
  eps(nav.position.x,285,.01);assert.equal(nav.destination,null);assert(deltas.at(-3)<Math.max(...deltas)*.4);
});
test('the three atlas tips stay on the projected +Z stern at every heading and scale',()=>{
  for(const heading of Array.from({length:32},(_,i)=>i*Math.PI/16)) for(const scale of [.55,1,1.55,3]) {
    const boat=new Group();boat.position.set(132.5,1.5,64);boat.scale.setScalar(scale);
    boat.rotation.set(.013,Math.atan2(-Math.cos(heading),-Math.sin(heading)/projection),-.02,'YXZ');
    boat.updateMatrix();
    const b=wakeBasis(boat.matrix.elements,2048,1152,projection,cosine,31);
    const socket=new Vector3(0,0,31).applyMatrix4(boat.matrix);
    eps(b.x,1024+socket.x);eps(b.y,576+socket.y*cosine-socket.z*projection);
    const unit={x:Math.cos(heading),y:-Math.sin(heading)};
    assert(b.xx*unit.x+b.xy*unit.y>0);
    for(const style of [.4,.75,1,2.2]) {
      const k=62*1.6/320*style;
      for(const atlasX of [0,80,224,295,296]){
        const d=(atlasX-296)*k*(b.xx*unit.x+b.xy*unit.y);
        assert(d<=0);
      }
    }
  }
});
test('a mid-run turn keeps positive forward travel; opposite helm brakes before reversing',()=>{
  for(const turn of [{x:0,y:1},{x:-1,y:0}]) {
    const {nav,motion}=fresh();const dt=1/60;
    for(let i=0;i<60;i++)motion.update(nav,dt,80,DEFAULT_BOAT_INERTIA,right);
    const initial={...nav.position};motion.update(nav,dt,80,DEFAULT_BOAT_INERTIA,turn);
    assert(nav.position.x>initial.x);
    for(let i=0;i<105;i++)motion.update(nav,dt,80,DEFAULT_BOAT_INERTIA,turn);
    if(turn.y)assert(nav.position.y>initial.y+40);else assert(nav.position.x<initial.x-15);
  }
});
