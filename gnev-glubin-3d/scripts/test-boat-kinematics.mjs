// node --experimental-transform-types --test scripts/test-boat-kinematics.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoatNavigation } from '../src/visual-v2/navigation.ts';
import { BoatMotion, DEFAULT_BOAT_INERTIA } from '../src/visual-v2/boat-motion.ts';

const PROJECTION=1100/Math.hypot(1100,850);
const width=800, height=700;
const coast={width,height,data:new Uint8ClampedArray(width*height*4)};
const right={x:1,y:0}, down={x:0,y:1}, diagonal={x:1,y:1};
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
const create=(spawn={x:200,y:200},scale=1,obstacles=[])=>({
  nav:new BoatNavigation({width,height,coast,obstacles},spawn,scale,PROJECTION), motion:new BoatMotion(),
});
function step(scene,seconds,hz,input,speed=100,settings=DEFAULT_BOAT_INERTIA) {
  const count=Math.floor(seconds*hz+1e-8);
  for(let i=0;i<count;i++)scene.motion.update(scene.nav,1/hz,speed,settings,input);
  const leftover=seconds-count/hz;
  if(leftover>1e-8)scene.motion.update(scene.nav,leftover,speed,settings,input);
}

test('650 ms thrust and 500 ms drag are dt-stable and settle completely',()=>{
  let end;
  const settings=DEFAULT_BOAT_INERTIA;
  for(const hz of [20,30,60,120,165]){
    const scene=create();
    step(scene,1,hz,right);
    near(scene.nav.position.x,267.5);
    step(scene,.35,hz);
    assert(scene.nav.moving);
    step(scene,.15,hz);
    near(scene.nav.position.x,292.5);
    const prev={...scene.nav.position};
    step(scene,1,hz);
    assert.deepEqual(scene.nav.position,prev);
    assert.equal(scene.nav.moving,false);
    if(end)near(prev.x,end.x);end=prev;
  }
});

test('yaw begins immediately without cancelling prior momentum',()=>{
  for(const hz of [20,30,60,120]){
    const scene=create();
    step(scene,1,hz,right);
    const from={...scene.nav.position};
    scene.motion.update(scene.nav,1/hz,100,DEFAULT_BOAT_INERTIA,down);
    assert(scene.nav.heading>0&&scene.nav.heading<Math.PI/2);
    assert(scene.nav.position.x>from.x+.6*100/hz);
    assert(scene.nav.position.y>from.y);
    step(scene,.8,hz,down);
    near(scene.nav.heading,Math.PI/2);
    near(scene.nav.position.x,from.x+25);
  }
});

test('reversing first burns off forward speed, then pulls back',()=>{
  const scene=create();
  step(scene,1,60,right);
  const x=scene.nav.position.x;
  step(scene,.5,60,{x:-1,y:0});
  near(scene.nav.position.x,x+25);
  step(scene,.65,60,{x:-1,y:0});
  near(scene.nav.position.x,x-7.5);
});

test('0 ms means immediate thrust/release; reset and 0 speed do not resume residual motion',()=>{
  const scene=create(), settings={accelerationMs:0,brakingMs:0};
  scene.motion.update(scene.nav,.05,100,settings,right);
  near(scene.nav.position.x,205);
  scene.motion.update(scene.nav,.05,100,settings);
  near(scene.nav.position.x,205);
  step(scene,.8,60,right);
  scene.motion.update(scene.nav,.05,0,DEFAULT_BOAT_INERTIA);
  const from=scene.nav.position.x;
  step(scene,.5,60);
  near(scene.nav.position.x,from);
  step(scene,.3,60,right);
  scene.motion.reset();
  const after=scene.nav.position.x;
  step(scene,.7,60);
  near(scene.nav.position.x,after);
});

test('hull sweep at 260% respects a thin wall during quick frames and glancing coast',()=>{
  const obstacles=[[{x:350,y:80},{x:354,y:80},{x:354,y:620},{x:350,y:620}]];
  for(const scale of [.55,1,2.6]){
    const scene=create({x:180,y:200},scale,obstacles);
    const limit=500, settings={accelerationMs:0,brakingMs:2500};
    for(let i=0;i<5;i++){
      scene.motion.update(scene.nav,.05,limit,settings,right);
      assert(scene.nav.footprint.every(p=>p.x<350));
    }
    const before=scene.nav.position.y;
    for(let i=0;i<14;i++){
      scene.motion.update(scene.nav,.05,limit,settings,i<4?diagonal:undefined);
      assert(scene.nav.canOccupy(scene.nav.position,scene.nav.heading));
      assert(scene.nav.footprint.every(p=>p.x<350));
    }
    assert(scene.nav.position.y>before+5);
  }
});

test('route arrives on target without overshooting; manual input replaces an active route',()=>{
  const scene=create();
  assert(scene.nav.steerTo({x:450,y:200}));
  for(let i=0;i<280;i++){
    scene.motion.update(scene.nav,1/60,145,DEFAULT_BOAT_INERTIA);
    assert(scene.nav.position.x<=450+1e-6);
  }
  near(scene.nav.position.x,450,.01);
  assert.equal(scene.nav.destination,null);
  assert.equal(scene.nav.steerTo({x:500,y:250}),true);
  scene.motion.update(scene.nav,1/60,145,DEFAULT_BOAT_INERTIA,down);
  assert.equal(scene.nav.destination,null);
});
