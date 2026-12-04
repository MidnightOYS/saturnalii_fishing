// Run with Node 24+: node --test scripts/test-camera-zoom.mjs
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import {
  DEFAULT_CAMERA_EASE as defaults, DEFAULT_MAP_ZOOM, MAX_GAMEPLAY_ZOOM, MAX_SETTINGS_ZOOM,
  readCameraEase, stepCameraZoom, updateZoomGoal,
} from '../src/visual-v2/camera-zoom.ts';

// Vite resolves extensionless TS imports; scope the native Node equivalent to
// this test module's only source import, without changing production settings.
const importHook = registerHooks({
  resolve(specifier, context, next) {
    const ts = specifier === './camera-zoom' && context.parentURL?.endsWith('/visual-v2/map-view.ts');
    return next(ts ? specifier + '.ts' : specifier, context);
  },
});
const { MapView } = await import('../src/visual-v2/map-view.ts');
importHook.deregister();

const tick = (z, goal, options = defaults, crown = 120) => stepCameraZoom(z, goal, 1/60, options, crown);

test('smooth, monotonic approach and exact endpoints at 30, 60 and 120 fps', () => {
  for (const [from, goal] of [[1, MAX_GAMEPLAY_ZOOM], [MAX_GAMEPLAY_ZOOM, 1], [3.7, 3.2], [3.4, MAX_GAMEPLAY_ZOOM]]) {
    for (const fps of [30, 60, 120]) {
      let zoom = from;
      for (let frame = 0; frame < fps * 5; frame++) {
        const next = stepCameraZoom(zoom, goal, 1 / fps, defaults, 120);
        assert.ok(goal > from ? next >= zoom && next <= goal : next <= zoom && next >= goal);
        if (!frame) assert.notEqual(next, goal);
        zoom = next;
      }
      assert.equal(zoom, goal);
    }
  }
});

test('edge resistance slows entry, release accelerates; zero resistance disables both', () => {
  const free = { ...defaults, resistance: 0 };
  assert.ok(tick(1.98, MAX_GAMEPLAY_ZOOM) < tick(1.98, MAX_GAMEPLAY_ZOOM, free));
  assert.ok(tick(2.07, MAX_GAMEPLAY_ZOOM) > tick(2.07, MAX_GAMEPLAY_ZOOM, free));
  assert.ok(tick(1.20, 1) > tick(1.20, 1, free));
  assert.ok(tick(1.05, 1) < tick(1.05, 1, free));
  assert.equal(tick(2.80, 2.45), tick(2.80, 2.45, free));
});

test('cloud-linked threshold follows crown; selecting manual ignores the cloud threshold', () => {
  assert.notEqual(tick(1.50, 1, defaults, 150), tick(1.50, 1, defaults, 120));
  const manual = { ...defaults, useCrownThreshold: false, openStart: 140 };
  assert.equal(tick(1.40, 1, manual, 150), tick(1.40, 1, manual, 105));
});

test('wheel and pinch use the gameplay limit and discard residual travel on reversal', () => {
  const tiny = updateZoomGoal(MAX_GAMEPLAY_ZOOM, 2.09, .999, 1, 0);
  assert.equal(tiny.accepted, false);
  const reverse = updateZoomGoal(tiny.goal, 2.09, .98, tiny.direction, tiny.pendingReverse);
  assert.ok(reverse.accepted && reverse.goal < 2.09 && reverse.direction === -1);
  assert.equal(updateZoomGoal(1.1, 1.05, .1, -1, 0).goal, 1);
  assert.equal(updateZoomGoal(2.10, 2.02, 2, 1, 0).goal, MAX_GAMEPLAY_ZOOM);
  assert.equal(updateZoomGoal(1, 1, Infinity, 0, 0).accepted, false);
});

test('settings override is stable on wheel-in and zooms out continuously until gameplay range', () => {
  for (const [ceiling, factor] of [[2.14, 1.1], [2.55, 1.25], [MAX_SETTINGS_ZOOM, 2]]) {
    const unchanged = updateZoomGoal(ceiling, ceiling, factor, 0, 0);
    assert.deepEqual(unchanged, { goal: ceiling, direction: 0, pendingReverse: 0, accepted: false });
    const opening = updateZoomGoal(ceiling, ceiling, .999, 0, 0);
    assert.equal(opening.goal, ceiling * .999);
    assert.equal(opening.accepted, true);
    assert.equal(updateZoomGoal(opening.goal, ceiling, factor, -1, 0).accepted, false);
    assert.ok(tick(ceiling, opening.goal) >= opening.goal);
  }
  assert.equal(updateZoomGoal(2.0, 2.0, 2, 0, 0).goal, MAX_GAMEPLAY_ZOOM);
});

test('legacy easing percentages migrate once without dropping user settings', () => {
  assert.deepEqual(readCameraEase(null), defaults);
  assert.deepEqual(readCameraEase({ closeStart: 360, closeRelease: 385 }), defaults);
  const imported = readCameraEase({ closeStart: 346, closeRelease: 391, delay: 145, resistance: 75 });
  assert.deepEqual(imported, { ...defaults, delay: 145, resistance: 75, closeStart: 193, closeRelease: 210 });
  assert.deepEqual(readCameraEase(JSON.parse(JSON.stringify(imported))), imported);
  const corrupt = readCameraEase({ closeStart: 390, closeRelease: 315, delay: Infinity, resistance: '20', openStart: 199, releaseDuration: 126, enabled: false });
  assert.deepEqual(corrupt, { ...defaults, enabled: false, closeStart: 209, closeRelease: 210, openStart: 180, releaseDuration: 130 });
  assert.equal(readCameraEase({ closeRelease: 400 }).closeRelease, 212);
});

test('visual map starts and resets at exactly 118%; 400% is available only in the settings path', () => {
  const view = new MapView(7680, 4320);
  assert.equal(view.zoomLevel, DEFAULT_MAP_ZOOM);
  assert.equal(view.zoomLevel, 1.18);
  view.setZoom(MAX_SETTINGS_ZOOM);
  assert.equal(view.zoomLevel, 4);
  view.setZoom(Infinity);
  assert.equal(view.zoomLevel, 4);
  view.setZoom(6);
  assert.equal(view.zoomLevel, 4);
  view.reset();
  assert.equal(view.zoomLevel, 1.18);
});

test('boat is centered independently on both axes except when the map clips that axis', () => {
  const mw = 7680, mh = 4320, view = new MapView(mw, mh);
  const approx = (value, wanted) => assert.ok(Math.abs(value - wanted) < 1e-8, `${value} != ${wanted}`);
  for (const [w, h] of [[1440, 900], [2560, 540], [390, 844], [768, 768], [1, 1]]) {
    view.resize(w, h);
    for (const zoom of [1, 1.18, 2.13, 4]) {
      view.setZoom(zoom);
      for (const [x, y] of [[mw/2, mh/2], [100, mh/2], [mw/2, 70], [mw-1, mh-1], [0, 0]]) {
        view.centerOn({ x, y });
        const actual = view.worldPoint({ x: w / 2, y: h / 2 });
        approx(actual.x, Math.min(mw - view.width / 2, Math.max(view.width / 2, x)));
        approx(actual.y, Math.min(mh - view.height / 2, Math.max(view.height / 2, y)));
        assert.ok(view.left >= 0);
        assert.ok(view.top >= 0);
        assert.ok(view.left + view.width <= mw + 1e-8);
        assert.ok(view.top + view.height <= mh + 1e-8);
      }
    }
  }
});
