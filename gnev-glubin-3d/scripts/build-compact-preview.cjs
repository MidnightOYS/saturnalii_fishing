// Pack the generated Vite output without editing the source assets.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const sharp = require(process.env.SHARP_MODULE || 'sharp');

const release = process.argv.includes('--release');
const input = release ? '.generated/visual-v2-raw' : 'dist';
if (release) fs.copyFileSync(path.join(input,'visual-v2.html'),path.join(input,'index.html'));
fs.mkdirSync('.generated', { recursive: true });
const folder = fs.mkdtempSync('.generated/compact-');
const output = folder + '/game';
const scene = 'visual-v2/acoustic-fishing/index.html';
const prefix = 'visual-v2/acoustic-fishing/art/';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => fs.readFileSync(path.join(input, file));
const files = fs.readdirSync(input, { recursive: true })
  .filter(file => file.replaceAll('\\', '/') !== 'visual-v2/intro/logo.mp4')
  .filter(file => !file.startsWith('.previous-release') && fs.statSync(path.join(input, file)).isFile())
  .map(file => file.replaceAll('\\', '/'))
  // The player map has no storm renderer. Keep the four atlases in Studio only.
  .filter(file => process.env.VITE_STUDIO === '1' || !file.startsWith('visual-v2/storm-sprites/'));
const encoded = new Map(), changed = [], emitted = new Set();
let total = 0;
function write(file, content) {
  assert(!emitted.has(file), 'Duplicate output ' + file);
  emitted.add(file);
  const target = path.join(output, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  total += Buffer.byteLength(content);
}
async function convert(bytes, name) {
  // Retain every original whose pixels or dimensions differ, including hidden RGB.
  const hash = sha(bytes);
  if (encoded.has(hash)) return encoded.get(hash);
  const meta = await sharp(bytes).metadata();
  if (meta.depth !== 'uchar' || meta.hasProfile || meta.pages > 1 || meta.orientation > 1) return;
  const options = { lossless: true, exact: true, effort: 3 };
  const compressed = await sharp(bytes).webp(options).toBuffer();
  if (compressed.length >= bytes.length) return;
  const raw = b => sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const a = await raw(bytes), b = await raw(compressed);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height || !a.data.equals(b.data)) return;
  encoded.set(hash, compressed);
  changed.push({ name, width: a.info.width, height: a.info.height, from: bytes.length, to: compressed.length });
  return compressed;
}
const { serveArt, openScene, assembleBay } = require('./fishing-art.cjs');

async function packScene(index) {
  const html = read(scene).toString('utf8');
  assert(!html.includes('__ITHACA_ART_'));
  const refs = [], manifest = [], slots = new Map(), chunks = [];
  let optimized = 0, saved = 0;
  const pattern = /data:(image\/(?:png|webp)|font\/otf);base64,/g;
  let m, last = 0, shared = 0;
  while ((m = pattern.exec(html))) {
    const start = pattern.lastIndex;
    const end = html.slice(start).search(/[^a-zA-Z0-9/+=]/) + start;
    assert(end > start);
    const original = Buffer.from(html.slice(start, end), 'base64');
    assert(original.toString('base64') === html.slice(start, end));
    const hash = sha(original);
    let mime = m[1];
    if (!slots.has(hash)) {
      let file = index.get(hash), bytes = original;
      if (file) shared++;
      else {
        const tag = html.slice(m.index - 155,m.index).split('<').pop();
        const label = tag.match(/id="([^"]+)"/)?.[1];
        // Restrict perceptual encoding to illustration layers, never data masks.
        if (mime.startsWith('image/') && original.length > 420000 &&
          (/^(?:rod-hand|boat-set|creel-interior|sea|rhythm-panel-|wreck-|bay-(?!depth|light)|bow-ready|arrow-perspective)/.test(label || '') ||
           tag.includes('data-bow-region=') || tag.includes('data-bay-coast'))) {
          const result = await compressArt(original,96,40);
          if (result) {
            bytes = result.bytes;
            mime = 'image/webp';
            optimized++;
            saved += original.length - bytes.length;
          }
        }
        if (mime === 'image/png' && original.length > 45000) {
          const webp = await convert(original, 'fishing/' + (label || refs.length));
          if (webp) { bytes = webp; mime = 'image/webp'; }
        }
        file = prefix + sha(bytes) + '.' + mime.split('/')[1];
        write(file, bytes);
      }
      slots.set(hash, manifest.length);
      manifest.push(['./' + file, fullSize.get(file)?.to ?? bytes.length, mime]);
    }
    const token = '__ITHACA_ART_' + slots.get(hash) + '__';
    chunks.push(html.slice(last, m.index), token);
    refs.push(hash);
    pattern.lastIndex = last = end;
  }
  chunks.push(html.slice(last));
  // This early script precedes the importer's editable tail. Wait for the
  // actual image URL instead of fetching the page from inside the sandbox.
  const wave = 'async function prepareWaveRows(image, side) {';
  const template = chunks.join('').replace(wave, wave + `
  if (!image.hasAttribute('src')) {
    image.addEventListener('load', () => prepareWaveRows(image, side), {once:true});
    return;
  }`);
  assert(template.includes("() => prepareWaveRows(image, side)"));
  assert(refs.length > 0 && !/data:(image|font)\/[^;]+;base64,/.test(template));
  const {engine, trident, shipwreck, shared:base, a, b} = require('./fishing-bays.cjs')(template);
  const night = new Set();
  for (const [tag,slot] of template.matchAll(/<img\b[^>]*\bsrc="__ITHACA_ART_(\d+)__"[^>]*>/g)) {
    if (/data-bow-region=|id="(?:wave-(?:shoal|abyss)[^"]*|bow-ready|arrow-perspective)"/.test(tag)) night.add(Number(slot));
  }
  assert.equal(night.size,28,'Night artwork layout changed');
  manifest.forEach((entry,i) => {
    assert(base.has(i) || a.has(i) || b.has(i), 'Unassigned artwork ' + i);
    if (night.has(i)) entry.push('night');
    else if (!base.has(i) && a.has(i) !== b.has(i)) entry.push(a.has(i) ? 'trident' : 'shipwreck');
  });
  for (const [site, fragments] of Object.entries({trident, shipwreck})) {
    const html = assembleBay(engine, fragments);
    assert(!html.includes('__ITHACA_BAY_'), 'Unfilled slots in ' + site);
    assert.equal(html.includes('id="sea"'), site === 'trident');
    assert.equal(html.includes('id="bay-house"'), site === 'trident');
    assert.equal(html.includes('id="wreck-trireme"'), site === 'shipwreck');
    assert.equal(html.includes('id="wreck-olives"'), site === 'shipwreck');
    const used = new Set([...html.matchAll(/__ITHACA_ART_(\d+)__/g)].map(m=>Number(m[1])));
    manifest.forEach(([file,,,group], i) => assert.equal(used.has(i), !group || group==='night' || group===site, site + ' ' + file));
  }
  const imageCount = manifest.length;
  for (const [name, content, group] of [['engine', engine, ''], ['trident', trident, 'trident'], ['shipwreck', shipwreck, 'shipwreck']]) {
    const bytes = Buffer.from(JSON.stringify(content));
    const file = 'visual-v2/acoustic-fishing/' + name + '-' + sha(bytes).slice(0,16) + '.json';
    write(file, bytes);
    manifest.push(['./' + file, bytes.length, 'application/json', group]);
  }
  for (const group of ['trident','shipwreck']) assert(manifest.some(e=>e[3]===group && e[2].startsWith('image/')));
  assert(Buffer.byteLength(template) < 4500000, 'Fishing boot budget exceeded');
  const sizeOf = group => manifest.slice(0,imageCount).reduce((n,[,size,,kind])=>n+((kind||'')===group?size:0),0);
  const commonBytes = sizeOf('');
  const dayBytes = commonBytes + sizeOf('trident');
  assert(dayBytes < 54000000, 'First daytime entry exceeded the artwork budget: '+dayBytes);
  const boot = '(' + openScene + ')(' + assembleBay + ');';
  const art = '(' + serveArt + ')(' + JSON.stringify(manifest) + ');';
  write(scene, '<!doctype html><html lang="ru"><meta charset="utf-8"><title>Итака</title><script defer src="./boot.js?v=' + sha(boot).slice(0,16) + '"></script></html>');
  write('visual-v2/acoustic-fishing/boot.js', boot);
  write('fishing-art.js', art);
  return { manifestVersion:sha(art).slice(0,16), refs:refs.length, unique:manifest.length, shared, dayBytes,
    commonBytes, tridentBytes:sizeOf('trident'), shipwreckBytes:sizeOf('shipwreck'), nightBytes:sizeOf('night'),
    artBytes:manifest.reduce((n,[,s])=>n+s,0),
    optimized, saved };
}
// The shop's lossless masters are also the fallback for 4K. Preserve dimensions
// and every alpha value. Measure colour error on the visible pixels only.
const shopFiles = new Set(require('../src/visual-v2/ithaca-shop/adaptive.json')
  .map(name => 'visual-v2/ithaca-shop/assets/' + name + '.webp'));
const fullSize = new Map();
async function compressArt(bytes, quality, minPsnr) {
  // Avoid a second lossy encode. A simple lossless WebP has one VP8L chunk.
  const png = bytes.toString('ascii',1,4) === 'PNG';
  if (!png && bytes.toString('ascii', 12, 16) !== 'VP8L') return;
  if (png) {
    const meta = await sharp(bytes).metadata();
    if (meta.depth !== 'uchar' || meta.hasProfile || meta.pages > 1 || meta.orientation > 1) return;
  }
  const raw = b => sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const a = await raw(bytes);
  const converted = await sharp(bytes).webp({
    quality, alphaQuality: 100, smartSubsample: true, effort: quality === 98 ? 4 : 3,
  }).toBuffer();
  if (converted.length > .85 * bytes.length) return;
  const b = await raw(converted);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) return;
  let error = 0, visible = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const alpha = a.data[i + 3];
    if (alpha !== b.data[i + 3]) return;
    if (!alpha) continue;
    const weight = (alpha / 255) ** 2;
    visible += weight;
    for (let c = i; c < i + 3; c++) error += weight * (a.data[c] - b.data[c]) ** 2;
  }
  const psnr = 10 * Math.log10(3 * visible * 255 ** 2 / Math.max(1, error));
  if (psnr < minPsnr) return;
  return {bytes:converted, psnr:+psnr.toFixed(2)};
}

async function optimizeShop(file, bytes) {
  if (!shopFiles.has(file)) return;
  // The full-size catch sheet is shared by the shop and both fishing spots.
  const result = file.endsWith('/catch-atlas-shop.webp')
    ? await compressArt(bytes,96,38) : await compressArt(bytes,98,40);
  if (!result) return;
  fullSize.set(file, {from:bytes.length, to:result.bytes.length, psnr:result.psnr});
  write(file, result.bytes);
}

async function build() {
  assert(files.includes('index.html') && files.includes('visual-v2.html') && files.includes(scene));
  const names = new Map(), index = new Map();
  const tiles = files.filter(f => /^visual-v2\/tiles\/\d+-\d+\.png$/.test(f));
  assert.equal(tiles.length, 16);
  // Vegetation imports are PNG-specific. Keep these, control masks and cursors unchanged.
  for (const file of files) {
    if (!/\.(?:otf|webp|png)$/.test(file)) continue;
    const bytes = read(file);
    const isTile = tiles.includes(file);
    if (isTile || (/^visual-v2\/(?:sprites|fauna)\/.*\.png$/.test(file) && bytes.length > 45000)) {
      const converted = await convert(bytes, file);
      assert(!isTile || converted, 'Day tiles must stay in the same format as each other');
      if (converted) {
        const target = file.replace(/\.png$/, '.webp');
        assert(!files.includes(target));
        names.set(file, target);
        write(target, converted);
        continue;
      }
    }
    await optimizeShop(file, bytes);
    index.set(sha(bytes), file);
  }
  const pack = await packScene(index);
  const packBoatModel = require('./pack-boat-model.cjs');
  let modelSavings = 0;
  for (const file of files.filter(f => /^assets\/(?:boat-dog|fishing-boat|oar|odysseus|quiver)-[\w-]+\.glb$/.test(f))) {
    const original = read(file);
    const reduced = packBoatModel(original);
    if (reduced === original) continue;
    const target = file.replace(/\.glb$/, '-' + sha(reduced).slice(0,10) + '.glb');
    names.set(file,target);
    modelSavings += original.length - reduced.length;
    write(target,reduced);
  }
  const missing = new Set([...names.keys()].filter(f => !tiles.includes(f)));
  let tileReferences = 0;
  for (const file of files) {
    if (names.has(file) || emitted.has(file)) continue;
    const bytes = read(file);
    if (!/\.(js|css|json|html)$/.test(file)) { write(file, bytes); continue; }
    let source = bytes.toString('utf8');
    if (file === 'index.html' || file === 'visual-v2.html') {
      assert(source.includes('</head>'));
      source = source.replace('</head>', '<script defer src="./fishing-art.js?v=' + pack.manifestVersion + '"></script></head>');
    }
    if (/^assets\/(?:visual-v2|main)-.*\.js$/.test(file)) {
      source = source.replace(/(tiles\/\$\{\w+\}-\$\{\w+\})\.png/g, (_, stem) => {
        tileReferences++;
        return stem + '.webp';
      });
    }
    for (const [original, target] of names) {
      if (tiles.includes(original)) continue;
      const name = path.basename(original);
      if (source.includes(name)) {
        source = source.replaceAll(name, path.basename(target));
        missing.delete(original);
      }
    }
    write(file, source);
  }
  assert.equal(tileReferences, 1);
  assert.deepEqual([...missing], []);
  const before = files.reduce((n, file) => n + fs.statSync(path.join(input, file)).size, 0);
  const stats = { before, after: total, saved: before - total, pack, modelSavings, exact: changed.length,
    nativeShopFiles: fullSize.size,
    nativeShopSavings: [...fullSize.values()].reduce((n, item) => n + item.from - item.to, 0),
    imageSavings: changed.reduce((n, item) => n + item.from - item.to, 0) };
  if (release) {
    // Only swap completed builds in the application root. Keep the last output for recovery.
    assert.equal(path.resolve(process.cwd()),path.resolve(__dirname,'..'));
    // The following raw build replaces this backup in Vite's own output tree.
    const backup = path.join(input,'.previous-release');
    if (fs.existsSync('dist')) {
      assert(!fs.lstatSync('dist').isSymbolicLink() && fs.statSync('dist').isDirectory());
      fs.renameSync('dist',backup);
    }
    try { fs.renameSync(output,'dist'); }
    catch (error) {
      if (fs.existsSync(backup)) fs.renameSync(backup,'dist');
      throw error;
    }
  }
  console.log(release ? 'dist' : output, stats);
  fs.writeFileSync(folder + '/results.json', JSON.stringify({ ...stats, changed, fullSize: Object.fromEntries(fullSize) }, null, 2));
  if (release) {
    // Drop the intermediate copy after publishing dist, retaining the rollback backup.
    for (const entry of fs.readdirSync(input)) {
      if (entry !== '.previous-release') {
        fs.rmSync(path.join(input, entry), { recursive: true, force: true });
      }
    }
  }
}
sharp.cache(false);
sharp.concurrency(2);
build().catch(error => { console.error(error); process.exitCode = 1; });
