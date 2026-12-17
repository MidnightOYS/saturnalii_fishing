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
  // Use the same wake margin for both canvas invalidation and sprite culling.
  // Keep the grab sequence visible even when the original swimmer left frame.
  replace('  drawSchool(ctx,bow) {',
    `  onScreen(e,camera) {
    const radius = this.width(e) * camera.zoom;
    return Math.abs(e.x * camera.zoom + camera.dx - 800) <= camera.frameWidth / 2 + radius;
  }
  drawSchool(ctx,bow) {`);
  replace('    const camera=bow.camera, left=((1600-camera.frameWidth)/2-camera.dx)/camera.zoom;\n    const right=left+camera.frameWidth/camera.zoom;',
    '    const camera=bow.camera;');
  replace('      const margin=this.width(e);\n      if (e.x+margin<left || e.x-margin>right) continue;',
    '      if (!this.onScreen(e,camera)) continue;');
  // Keep the full pixel density and lighting, but only composite the strip of
  // sea containing visible swimmers. Bite spray and the rescue use the full view.
  replace('    drawBiteSplash,\n    drawSwimmers(ctx)',
    `    swimmerBounds() {
      if (biteSplash || bow.captor) return [0,900];
      let top=900, bottom=0;
      for (const e of bow.enemies) {
        if (e===bow.pounce?.enemy || !actors.onScreen(e, painting)) continue;
        const y=e.y*painting.zoom+painting.dy, r=actors.width(e)*painting.zoom;
        // Allow for emergence, dodges, the impact burst and wake.
        top=Math.min(top,y-1.10*r-4);
        bottom=Math.max(bottom,y+.14*r+4);
      }
      return top<bottom ? [Math.max(0,top),Math.min(900,bottom)] : null;
    },
    drawBiteSplash,
    drawSwimmers(ctx)`);
  replace('    for (const ctx of [swimmers, ...(controls.effects?.contexts || [])]) {',
    `    swimmerHeight = h;
    swimmerWidth = w;
    swimmerTop = -1;
    swimmers.canvas.width = fullW;
    // Allocate the usual strip over the approach before the first wave.
    fitSwimmers([360,360]);
    for (const ctx of controls.effects?.contexts || []) {`);
  replace('  function render(elapsed = 0, frameTime = performance.now()) {',
    `  let swimmerWidth, swimmerHeight, swimmerTop = -1, swimmersDirty = false;
  function fitSwimmers(bounds) {
    const canvas=swimmers.canvas, h=swimmerHeight;
    const top=Math.floor(bounds[0]*h/900), bottom=Math.ceil(bounds[1]*h/900);
    const span=(bottom-top)/h;
    // Reuse a few fixed sizes. Move only by whole backing pixels, and only
    // when the next drawing would cross an edge of the current window.
    const small=Math.ceil(h*.40), medium=Math.ceil(h*.66);
    // Leave room between the grow and shrink thresholds when aiming.
    const fitsSmall=span<=(swimmersDirty && canvas.height>small ? .31 : .36);
    const fitsMedium=span<=(swimmersDirty && canvas.height>medium ? .56 : .61);
    const height=fitsSmall ? small : fitsMedium ? medium : h;
    const resize=height!==canvas.height;
    if (resize || swimmerTop<0 || top<swimmerTop || bottom>swimmerTop+height) {
      swimmerTop=Math.max(0,Math.min(h-height,Math.round((top+bottom-height)/2)));
      if (resize) canvas.height=height;
      canvas.style.height=(100*height/h)+"%";
      canvas.style.transform="translateY("+(100*swimmerTop/height)+"%)";
      swimmers.setTransform(swimmerWidth/1600,0,0,h/900,(canvas.width-swimmerWidth)/2,-swimmerTop);
    }
    if (!resize && swimmersDirty) clearSwimmers();
  }
  function clearSwimmers() {
    swimmers.save();
    swimmers.resetTransform();
    swimmers.clearRect(0,0,swimmers.canvas.width,swimmers.canvas.height);
    swimmers.restore();
  }
  function render(elapsed = 0, frameTime = performance.now()) {`);
  replace('    swimmers.clearRect(screenLeft - 1, 0, camera.frameWidth + 2, 900);',
    `    const bounds=controls.swimmerBounds();
    if (bounds) fitSwimmers(bounds);
    else if (swimmersDirty) clearSwimmers();
    swimmersDirty=!!bounds;
    if (bounds) {`);
  replace('    controls.drawBiteSplash(swimmers, frameTime);\n    swimmers.restore();',
    '    controls.drawBiteSplash(swimmers, frameTime);\n    swimmers.restore();\n    }');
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
  // A complex clip over animated SVG gradients can stall the first attack
  // on Chromium. Keep the same eyelid path as an alpha mask at native size.
  replace('<clipPath id="wreck-lids">\n                  <path ', '<mask id="wreck-lids" mask-type="alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="760" height="560">\n                  <path fill="white" ');
  replace('</clipPath>\n                <radialGradient id="wreck-sclera"', '</mask>\n                <radialGradient id="wreck-sclera"');
  replace('<g clip-path="url(#wreck-lids)">', '<g mask="url(#wreck-lids)">');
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
