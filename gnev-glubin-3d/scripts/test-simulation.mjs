import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../visual-v2-public/visual-v2/ithaca-shop/trade.js';
import { readShopState } from '../src/visual-v2/ithaca-shop/contract.ts';
import { simulationSeconds, motionSteps } from '../src/visual-v2/simulation.ts';
import { stepBoatMotion } from '../src/visual-v2/poseidon-boat/published-runtime.mjs';

function travel(fps, wall = Infinity) {
  const boat = {x: 0, y: 0, angle: 0, vx: 0, vy: 0, turnRate: 0};
  let elapsed = 0;
  for (let tick = 0; tick < fps * 10; tick++) {
    const dt = simulationSeconds(1 / fps, false);
    elapsed += dt;
    const steps = motionSteps(dt);
    for (let i = 0; i < steps; i++) {
      stepBoatMotion(boat, {x:1, y:0}, 80, false, dt / steps, (state, dx) => {
        assert(dx < 1.4);
        if (state.x + dx < wall) state.x += dx;
      }, () => true);
    }
  }
  assert(Math.abs(elapsed - 10) < 1e-8);
  return boat.x;
}

test('boat travels the same distance at 10–120 fps with bounded collision steps', () => {
  const baseline = travel(60);
  assert(baseline > 600);
  for (const fps of [10, 15, 20, 24, 30, 60, 90, 120]) {
    assert(Math.abs(travel(fps) / baseline - 1) < .02);
    assert(travel(fps, 135) < 135);
  }
  assert.equal(simulationSeconds(1, true), 0);
  assert.equal(simulationSeconds(8, false), .15);
});

test('rejects unknown, overlapping, out-of-bounds, duplicate and invalid stacks with the real shop rules', () => {
  const item = {id: 1, x: 0, y: 1, turns: 0, count: 7, kind:'bait-worm'};
  const valid = {version:1, basket:'wicker', coins:2, activeBait:'bait-worm', instrument:'wooden-harp',
    nextId:2, items:[item]};
  assert.deepEqual(readShopState(valid).items, valid.items);
  const fish = Object.keys(globalThis.VisualV2IthacaInventory.items).find(key => {
    const model = globalThis.VisualV2IthacaInventory;
    return model.items[key].basketFish && model.shapeOf(key,0).length > 1;
  });
  assert(fish);
  for (const other of [{kind:'unknown'}, {x:0,y:1}, {id:1}, {count:0},
    {kind:fish,count:2}, {kind:fish,count:1,x:4,y:4}]) {
    assert.equal(readShopState({...valid, items:[item,{...item,id:2,x:2,y:2,...other}]}),undefined);
  }
});
