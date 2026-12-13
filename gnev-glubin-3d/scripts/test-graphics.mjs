import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, statSync } from 'node:fs';
import { chooseGraphics, mapResolution, pixelRatio } from '../src/visual-v2/graphics.ts';

const big = { width: 1920, height: 1080, density: 2, memory: 8, cores: 8 };
test('Auto uses physical viewport pixels, with or without browser hints', () => {
  assert.equal(chooseGraphics({width: 1440, height: 900, density: 1}).height, 1080);
  assert.equal(chooseGraphics({width: 1440, height: 900, density: 2}).height, 1440);
  assert.equal(chooseGraphics({width: 2560, height: 1440, density: 1}).height, 1440);
  assert.equal(chooseGraphics({width: 3840, height: 2160, density: 1}).height, 2160);
  assert.equal(chooseGraphics({...big, connection: {downlink: 10}}).height, 2160);
});

test('Device and network limits apply independently', () => {
  assert.equal(chooseGraphics({...big, memory: 4}).height, 1440);
  assert.equal(chooseGraphics({...big, cores: 2}).height, 1080);
  assert.equal(chooseGraphics({...big, connection: {downlink: 6}}).height, 1440);
  assert.equal(chooseGraphics({...big, connection: {downlink: 3}}).height, 1080);
  assert.equal(chooseGraphics({...big, connection: {effectiveType: '3g'}}).height, 1080);
  for (const connection of [{saveData: true}, {effectiveType: '2g'}]) {
    assert.deepEqual(chooseGraphics({...big, connection}), {height: 1080, posterOnly: true, slow: true});
  }
});

test('Canvas and map sizes respect the hardware budget without enlarging CSS pixels', () => {
  assert.equal(pixelRatio(1920, 1080, 2, 1080), 1);
  assert.equal(pixelRatio(3840, 2160, 1, 1080), .5);
  assert.equal(pixelRatio(1440, 900, 2, 1440), 1.6);
  assert.equal(pixelRatio(1920, 1080, 2, 2160), 2);
  assert.equal(mapResolution(2160, 8192), 2160);
  assert.equal(mapResolution(2160, 6144), 1440);
  assert.equal(mapResolution(2160, 4096), 1080);
});

test('All phase maps, selected shop images and gesture parts have local WebP files', () => {
  const root = new URL('../visual-v2-public/visual-v2/', import.meta.url);
  const items = JSON.parse(readFileSync(new URL('../src/visual-v2/ithaca-shop/adaptive.json', import.meta.url)));
  const shop = readFileSync(new URL('ithaca-shop/index.html', root), 'utf8');
  const has = path => assert(statSync(new URL('adaptive/' + path, root)).size > 0, path);
  for (const h of [1080,1440]) {
    for (const phase of ['day','evening','night']) {
      for (let row=0; row<4; row++) for (let col=0; col<4; col++) has(h + '/' + phase + '/' + row + '-' + col + '.webp');
    }
    for (const item of items) {
      assert(shop.includes('data-art="' + item + '.webp"'));
      has(h + '/shop/' + item + '.webp');
    }
  }
  for (const [,file] of shop.matchAll(/data-art="(keeper-[a-z]+\.webp)"/g)) has('gestures/' + file);
});
