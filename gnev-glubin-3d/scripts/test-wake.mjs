import assert from 'node:assert/strict';
import test from 'node:test';
import { Color, Texture } from 'three';
import { WakeTrail, createWake } from '../src/visual-v2/wake.ts';

const layer = (scale=100, opacity=70, enabled=true)=>({scale,opacity,enabled});
const settings = { glide:layer(),foam:layer(90,35),oars:layer(75,25) };
function frame(x,y,extra={}) {
  return {
    stern:{x,y,xx:1,xy:0,yx:0,yy:1},boatScale:1,boatLength:62,motion:.96,moving:true,
    dt:1/60,reducedMotion:false,settings,...extra
  };
}
const visiblePath = (trail)=>trail.curves.find(curve=>curve.length>1);

test('current continuous head is exact; past knots stay in place through a turn',()=>{
  const trail=new WakeTrail();
  for(let i=0;i<60;i++)trail.update(frame(200+i*1.6,200));
  const firstTrip=visiblePath(trail), oldKnot=firstTrip[Math.floor(firstTrip.length/3)];
  for(let i=1;i<=38;i++){
    const a=i/38*Math.PI/2;
    trail.update(frame(294+38*Math.sin(a),200+38*(1-Math.cos(a))));
  }
  const route=visiblePath(trail);
  assert.ok(Math.abs(route[0].x-332)<.00001);
  assert.ok(Math.abs(route[0].y-238)<.00001);
  assert.ok(route.includes(oldKnot),'old water does not slide or rotate with the hull');
  assert.ok(route.some(n=>n.y===200));
  assert.ok(route.some(n=>n.y>210&&n.y<230));
  for(let n=0;n<route.length-1;n++)
    assert.ok(Math.hypot(route[n].x-route[n+1].x,route[n].y-route[n+1].y)<4);
});

test('a stopped turning hull lays no new knots, and its old wake expires',()=>{
  const trail=new WakeTrail();
  for(let i=0;i<60;i++)trail.update(frame(200+i*1.6,200));
  const stop=visiblePath(trail)[0];
  for(let i=0;i<25;i++)trail.update(frame(stop.x+Math.sin(i)*18,stop.y+17,{moving:false}));
  const last=visiblePath(trail)[0];
  assert.equal(last.x,stop.x); assert.equal(last.y,stop.y);
  for(let i=0;i<180;i++)trail.update(frame(stop.x,stop.y,{moving:false}));
  assert.deepEqual(trail.curves,[]);
});

test('scale is recorded per emission and teleport clears instead of making a bridge',()=>{
  const trail=new WakeTrail();
  for(let i=0;i<24;i++)trail.update(frame(200+i*1.4,200));
  for(let i=24;i<40;i++)trail.update(frame(200+i*1.4,200,{boatScale:2}));
  const knots=visiblePath(trail);
  assert.equal(knots[0].unit,124);
  assert.ok(knots.some(n=>n.unit===62));
  trail.update(frame(950,860));
  assert.deepEqual(trail.curves,[]);
  for(let i=0;i<10;i++)trail.update(frame(950+i*1.7,860));
  assert.ok(visiblePath(trail).every(n=>n.x>=950));
});

test('one dynamic mesh, one mask, no atlas, compatible controls and reduced motion',()=>{
  const mask=new Texture();
  const wake=createWake(mask,2048,1152);
  const [mesh]=wake.scene.children;
  assert.equal(wake.scene.children.length,1);
  assert.equal(mesh.material.uniforms.u_mask.value,mask);
  assert.equal(Object.keys(mesh.material.uniforms).filter(k=>k.toLowerCase().includes("atlas")).length,0);
  for(let i=0;i<40;i++)wake.update(frame(200+i*1.3,200));
  assert.ok(mesh.geometry.drawRange.count>40);
  const before=mesh.material.uniforms.u_time.value;
  wake.setLight(new Color(.37,.49,.68));
  assert.equal(mesh.material.uniforms.u_light.value.b,.68);
  wake.update(frame(252,200,{
    reducedMotion:true,settings:{glide:layer(220,0),foam:layer(90,35,false),oars:layer(75,0)}
  }));
  assert.equal(mesh.geometry.drawRange.count,0);
  assert.equal(mesh.material.uniforms.u_time.value,before);
  wake.reset(); assert.equal(mesh.geometry.drawRange.count,0);wake.dispose();
  assert.equal(wake.scene.children.length,0);
});

test('oar strokes alternate and their birth points stay fixed after the boat stops', () => {
  const trail = new WakeTrail();
  for (let i = 0; i < 80; i++) trail.update(frame(200 + i * 1.6, 200));
  const strokes = [...trail.strokes];
  assert.ok(strokes.length >= 3);
  assert.ok(strokes.every((stroke, i) => stroke.side === (i % 2 ? -1 : 1)));

  for (let i = 0; i < 20; i++) {
    trail.update(frame(326 + i, 200, { moving: false, stern: { x: 326 + i, y: 200, xx: 0, xy: 1, yx: -1, yy: 0 } }));
  }
  assert.deepEqual(trail.strokes, strokes);
  for (let i = 0; i < 180; i++) trail.update(frame(326, 200, { moving: false }));
  assert.deepEqual(trail.strokes, []);
});

test('both oar sides face the camera and can render without the hull trail', () => {
  const wake = createWake(new Texture(), 2048, 1152);
  const [mesh] = wake.scene.children;
  const oarsOnly = { glide: layer(100, 0), foam: layer(100, 0), oars: layer(100, 100) };
  for (let i = 0; i < 68; i++) wake.update(frame(200 + i * 1.6, 200, { settings: oarsOnly }));
  const { count } = mesh.geometry.drawRange;
  const { position, a_wake, a_oar } = mesh.geometry.attributes;
  const sides = new Set();
  for (let i = 0; i < count; i += 3) {
    const abx = position.getX(i + 1) - position.getX(i);
    const aby = position.getY(i + 1) - position.getY(i);
    const acx = position.getX(i + 2) - position.getX(i);
    const acy = position.getY(i + 2) - position.getY(i);
    assert.ok(abx * acy - aby * acx > 0);
    assert.equal(a_oar.getX(i), 1);
    sides.add(Math.sign(a_wake.getW(i)));
  }
  assert.deepEqual(sides, new Set([1, -1]));
  wake.dispose();
});
