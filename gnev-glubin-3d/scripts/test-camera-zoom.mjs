// Run with Node 24+: node --test scripts/test-camera-zoom.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CAMERA_EASE as defaults, readCameraEase, stepCameraZoom, updateZoomGoal } from '../src/visual-v2/camera-zoom.ts';

const tick = (z, goal, options = defaults, crown = 120) => stepCameraZoom(z, goal, 1/60, options, crown);
test('smooth, monotonic approach and exact endpoints at 30, 60 and 120 fps', () => {
  for (const goal of [1,4]) for (const fps of [30,60,120]) {
    let z = goal === 4 ? 1 : 4;
    for (let frame=0;frame<fps*5;frame++) {
      const next = stepCameraZoom(z,goal,1/fps,defaults,120);
      assert.ok(goal===4 ? next>=z && next<=4 : next<=z && next>=1);
      if (!frame) assert.notEqual(next, goal);
      z=next;
    }
    assert.equal(z,goal);
  }
});
test('edge resistance slows entry, release accelerates; zero resistance disables both', () => {
  const free = {...defaults,resistance:0};
  assert.ok(tick(3.60,4) < tick(3.60,4,free));
  assert.ok(tick(3.85,4) > tick(3.85,4,free));
  assert.ok(tick(1.20,1) > tick(1.20,1,free));
  assert.ok(tick(1.05,1) < tick(1.05,1,free));
});
test('cloud-linked threshold follows crown; selecting manual ignores the cloud threshold', () => {
  assert.notEqual(tick(1.50,1,defaults,150), tick(1.50,1,defaults,120));
  const manual = {...defaults,useCrownThreshold:false,openStart:140};
  assert.equal(tick(1.40,1,manual,150),tick(1.40,1,manual,105));
});
test('reverse input discards residual travel; subthreshold wheel jitter is accumulated', () => {
  const tiny=updateZoomGoal(4,3.55,.999,1,0);
  assert.equal(tiny.accepted,false);
  const reverse=updateZoomGoal(tiny.goal,3.55,.98,tiny.direction,tiny.pendingReverse);
  assert.ok(reverse.accepted && reverse.goal<3.55 && reverse.direction===-1);
  assert.equal(updateZoomGoal(1.1,1.05,.1,-1,0).goal,1);
  assert.equal(updateZoomGoal(3.9,3.95,2,1,0).goal,4);
});
test('loaded profile matches slider precision and ordering even when corrupt', () => {
  assert.deepEqual(readCameraEase(null),defaults);
  const saved=readCameraEase({closeStart:390,closeRelease:315,delay:Infinity,resistance:'20',openStart:199,releaseDuration:126,enabled:false});
  assert.deepEqual(saved,{...defaults,enabled:false,closeStart:390,closeRelease:391,openStart:180,releaseDuration:130});
  assert.equal(readCameraEase({closeRelease:400}).closeRelease,399);
});
