import assert from 'node:assert/strict';
import test from 'node:test';
import nightCatch from './bays/night-catch.cjs';

const ray = 'common-stingray';
const moon = 'ocean-sunfish';
for (const [bait, rays, moons] of [['worm', 2, 1], ['fly', 5, 2], ['lure', 30, 8]]) {
  test(bait + ' uses one night roll per hook and leaves the rest to ordinary fish', () => {
    let calls = 0;
    const run = {castBait:'bait-' + bait, isNight:() => true, random:() => ((calls++ % 100) + .5) / 100};
    for (const secured of [false, true]) {
      run.moonSecured = secured;
      const outcomes = Array.from({length:100}, () => nightCatch(run));
      assert.equal(outcomes.filter(x => x === ray).length, rays);
      assert.equal(outcomes.filter(x => x === moon).length, secured ? 0 : moons);
      assert.equal(outcomes.filter(x => x === null).length, 100 - rays - (secured ? 0 : moons));
    }
    assert.equal(calls, 200);
  });
}

test('night is checked at the hook, with the original bait, even for consecutive rays', () => {
  let phase = 'day';
  const run = {castBait:'bait-lure', activeBait:'bait-worm', isNight:() => phase === 'night',
    lastWildCatch:11, random:() => .23};
  assert.equal(nightCatch(run), null);
  phase = 'evening';
  assert.equal(nightCatch(run), null);
  phase = 'night';
  assert.equal(nightCatch(run), ray);
  assert.equal(nightCatch(run), ray);
  run.random = () => .30;
  assert.equal(nightCatch(run), moon);
  run.moonSecured = true;
  assert.equal(nightCatch(run), null);
  phase = 'day';
  run.random = () => assert.fail('No extra roll for a daytime catch');
  assert.equal(nightCatch(run), null);
});

test('the Studio override for moon fish does not unlock daytime rays', () => {
  assert.equal(nightCatch({castBait:'bait-lure', isNight:id => id === moon, random:() => 0}), moon);
});
