'use strict';
const assert = require('node:assert/strict');

// Split the imported source at build time. Fail the build on a changed layout,
// rather than silently putting both sets of sprites back into the daily pack.
module.exports = function splitBays(source) {
  const trident = {}, shipwreck = {};
  const between = (from, to, replacement, owner, key) => {
    const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
    assert(start >= 0 && end > start, 'Missing bay seam: ' + from);
    if (owner) owner[key] = source.slice(start, end);
    source = source.slice(0, start) + replacement + source.slice(end);
  };
  const slot = name => '__ITHACA_BAY_' + name + '__';
  const replace = (old, value) => {
    assert(source.includes(old), 'Missing bay reference: ' + old);
    source = source.replace(old, value);
  };
  // Keep the simulations ticking, but do not invalidate full-size transparent
  // canvases on every frame when their last visible pixels have been cleared.
  replace('    ctx.clearRect(0,0,1600,900);\n    if (!this.dolly || this.night?.bow || this.bowBlend || (!run.firstPerson && run.phase !== "catch")) return;',
    '    const empty = !this.dolly || this.night?.bow || this.bowBlend || (!run.firstPerson && run.phase !== "catch");\n' +
    '    if (!empty || !this.foregroundEmpty) ctx.clearRect(0,0,1600,900);\n' +
    '    this.foregroundEmpty = !!empty;\n    if (empty) return;');
  replace('    const ctx = this.overlay;\n    this.dolly = camera.dolly;',
    '    const ctx = this.overlay;\n    this.foregroundEmpty = false;\n    this.dolly = camera.dolly;');
  replace('    drawBiteSplash,\n    drawSwimmers(ctx)',
    '    get hasSwimmers() { return !!(bow.enemies.length || biteSplash); },\n    drawBiteSplash,\n    drawSwimmers(ctx)');
  replace('  function render(elapsed = 0, frameTime = performance.now()) {',
    '  let swimmersDirty = false;\n  function render(elapsed = 0, frameTime = performance.now()) {');
  replace('    swimmers.clearRect(screenLeft - 1, 0, camera.frameWidth + 2, 900);',
    '    if (swimmersDirty) swimmers.clearRect(screenLeft - 1, 0, camera.frameWidth + 2, 900);\n' +
    '    swimmersDirty = controls.hasSwimmers;\n    if (swimmersDirty) {');
  replace('    swimmers.restore();', '    swimmers.restore();\n    }');
  replace('    bowView.clearRect(screenLeft - 1, 0, camera.frameWidth + 2, 900);',
    '    if (controls.overlayDirty) bowView.clearRect(screenLeft - 1, 0, camera.frameWidth + 2, 900);');
  replace('      const waterTop = painting.project([0, painting.horizon])[1];',
    '      this.overlayDirty = !!(equip || bow.arrows.length);\n      const waterTop = painting.project([0, painting.horizon])[1];');
  // Cull only outside the camera, with padding for full wing extension and drift.
  replace('    const x = f.start+f.dir*f.speed*t-head;',
    '    const x = f.start+f.dir*f.speed*t-head;\n' +
    '    if (x + this.span < left || x > left + width) { this.canvas.hidden = true; return; }');
  replace('      const turn=t*bird.turn+bird.phase, arc=t*.37+bird.track;',
    '      const centre = x + head - f.dir*bird.offset;\n' +
    '      if (centre < left-64 || centre > left+width+64) continue;\n' +
    '      const turn=t*bird.turn+bird.phase, arc=t*.37+bird.track;');

  const wreckLabel = source.match(/reflection:byId\("wreck-reflection"\),\s+label:"([^"]+)"/);
  assert(wreckLabel);
  const label = source.match(/<div id="sea-plates"[^>]+aria-label="([^"]+)"/)[1];
  replace(label, slot('label'));
  trident.label = label;
  shipwreck.label = wreckLabel[1];
  let clouds = 0;
  source = source.replace(/<div class="bay-cloud-group">[\s\S]*?<\/div>\s*<div class="bay-cloud-group wreck-clouds">[\s\S]*?<\/div>/g, groups => {
    const i = groups.indexOf('<div class="bay-cloud-group wreck-clouds">');
    const key = 'clouds' + clouds++;
    trident[key] = groups.slice(0, i);
    shipwreck[key] = groups.slice(i);
    return slot(key);
  });
  assert.equal(clouds, 2);
  between('<canvas id="bay-temple"', '<canvas id="bay-coast"', slot('temple'), trident, 'temple');
  between('<canvas id="wreck-sanctuary"', '<span id="wave-beacon"', slot('wrecks'), shipwreck, 'wrecks');
  between('<span id="wave-beacon"', '\n    </div>\n  </div>', slot('houses'), trident, 'houses');
  between('<div id="bay-switch"', '<img id="wreck-olives"', '');
  between('<img id="wreck-olives"', '<img id="bay-temple-day"', slot('wreckArt'), shipwreck, 'wreckArt');
  between('<img id="bay-temple-day"', '<img id="bay-depth-art"', slot('coastArt'), trident, 'coastArt');
  between('<img id="bay-reflection"', '</div>', slot('reflection'), trident, 'reflection');
  between('<video id="shore-house-film"', '<script>', slot('film'), trident, 'film');
  between('// From the distant ridge to the wrecks.', '\n</script>\n  <canvas id="swimmers"', slot('ships'), shipwreck, 'ships');
  between('class IthacaShoreHouse extends (', '\n</script>', slot('home'), trident, 'home');
  between('  mountLocations() {', '  paintStars() {', '');
  between('    const source = byId("sea");', '    this.referenceWidth = camera.panoramaWidth', [
    '    this.coast = byId("bay-coast");',
    '    this.coastPen = this.coast.getContext("2d");',
    // Both paintings use the same coordinate system as wreckPlacement().
    '    this.artWidth = 19100;',
    '    this.artHeight = 792;',
    '    mountBay(this, shore);', '',
  ].join('\n'));
  between('    this.waterlineMask = this.makeMask(this.tiles);', '    const left = this.referenceWidth/2',
    '    this.shoreLeft = 322 - 10550/artDensity;\n');
  between('      if (canvas.id==="wreck-sanctuary"', '\n    }\n    this.landmarkLight',
    '      this.paintSite?.(canvas, pen, frames, levels, dusk, night);');
  between('    if (this.camera.plates.classList.contains("wreck-bay"))', '    const c = this.camera;',
    '    this.animateSite?.(dt, lighting);\n');
  replace('    this.mountLocations();', '');
  replace('source.naturalHeight / artDensity', 'this.artHeight / artDensity');
  replace('["bay-depth-art", "bay-light-art", "bay-reflection"].map(byId)',
    '[byId("bay-depth-art"), byId("bay-light-art"), byId("bay-reflection") || byId("wreck-reflection")]');
  replace('class TridentBay {', slot('module') + '\nclass FishingBay {');
  replace('new TridentBay(camera, reduced)', 'new FishingBay(camera, reduced)');
  replace('this.house.landmark.', 'this.house?.landmark.');
  replace('this.house.place(', 'this.house?.place(');
  replace('this.house.update(', 'this.house?.update(');
  replace('!bay?.house.playing', '!bay?.house?.playing');
  replace('selectLocation?.(payload.location === "shipwreck" ? "2" : "1");',
    'if (payload.location && payload.location !== mountBay.location) throw Error("Unexpected fishing location");');
  replace('house, selectLocation, artwork) {', 'house, artwork) {');
  replace('bay?.house, bay?.selectLocation, artwork);', 'bay?.house, artwork);');
  trident.module = require('./bays/trident.cjs').toString() + '\nmountBay.location="trident";';
  shipwreck.module = require('./bays/shipwreck.cjs').toString() + '\nmountBay.location="shipwreck";';
  const slots = text => new Set([...text.matchAll(/__ITHACA_ART_(\d+)__/g)].map(m=>Number(m[1])));
  return {engine:source, trident, shipwreck, shared:slots(source),
    a:slots(Object.values(trident).join('')), b:slots(Object.values(shipwreck).join(''))};
};
