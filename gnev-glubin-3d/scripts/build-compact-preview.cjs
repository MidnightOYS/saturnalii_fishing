// Pack only generated files. The artist's originals and the raw Vite build remain intact.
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
  .filter(file => !file.startsWith('.previous-release') && fs.statSync(path.join(input, file)).isFile())
  .map(file => file.replaceAll('\\', '/'));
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
// An isolated fishing frame can request only the resources in the build manifest.
function serveArt(manifest) {
  const cache = new Map();
  let idle;
  async function load(frame, port) {
    const trident = new URL(frame.src).searchParams.get('bay') === 'trident';
    const blobs = new Array(manifest.length).fill(null);
    const controller = new AbortController();
    const watcher = new MutationObserver(() => {
      if (frame.isConnected) return;
      watcher.disconnect();
      controller.abort();
      idle = setTimeout(() => cache.clear(), 60000);
    });
    watcher.observe(frame.parentElement, {childList:true});
    clearTimeout(idle);
    let next = 0;
    async function read() {
      while (next < manifest.length && !controller.signal.aborted) {
        const i = next++;
        const [file, size, mime, shipOnly] = manifest[i];
        if (trident && shipOnly) continue;
        if (!cache.has(file)) {
          const response = await fetch(file, {mode:'same-origin',signal:controller.signal});
          if (!response.ok) throw new Error(file);
          const blob = await response.blob();
          if (blob.size !== size) throw new Error(file);
          if (controller.signal.aborted) return;
          cache.set(file,blob.slice(0,size,mime));
          frame.dispatchEvent(new Event('fishing-progress'));
        }
        blobs[i] = cache.get(file);
      }
    }
    try {
      await Promise.all(Array.from({length:6},read));
      if (frame.isConnected) port.postMessage(blobs);
    } catch (error) {
      controller.abort();
      if (frame.isConnected) {
        console.error(error);
        port.postMessage(null);
      }
    } finally { port.close(); }
  }
  window.addEventListener('message', event => {
    if (event.origin !== 'null' || event.data !== 'ithaca:request-art' || !event.ports[0]) return;
    const frame = document.querySelector('#acoustic-prototype-dialog iframe');
    if (!frame || event.source !== frame.contentWindow) return;
    void load(frame,event.ports[0]);
  });
}

// Blob URLs must be created inside the sandbox for canvas and worker access.
function openScene(source, count) {
  const channel = new MessageChannel();
  channel.port1.onmessage = ({ data }) => {
    channel.port1.close();
    if (!Array.isArray(data) || data.length !== count || !data.every(b => b === null || b instanceof Blob)) {
      parent.postMessage({ type: 'open-blocked', reason: 'Не загрузились изображения рыбалки.' }, '*');
      return;
    }
    // Only the static build template and locally generated object URLs enter the document.
    // The Trident deck cannot switch bay without leaving the sandbox.
    if (new URL(location.href).searchParams.get('bay') === 'trident') {
      source = source.replace(/<img id="wreck-[^"]+" src="__ITHACA_ART_\d+__"[^>]*>/g,'');
    }
    const urls = data.map(blob => blob && URL.createObjectURL(blob));
    const html = source.replace(/__ITHACA_ART_(\d+)__/g, (_, i) => urls[i]);
    document.open();
    document.write(html);
    document.close();
  };
  parent.postMessage('ithaca:request-art', '*', [channel.port2]);
}

async function packScene(index) {
  const html = read(scene).toString('utf8');
  assert(!html.includes('__ITHACA_ART_'));
  const refs = [], manifest = [], slots = new Map(), chunks = [];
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
        if (mime === 'image/png' && original.length > 45000) {
          const label = html.slice(m.index - 100, m.index).match(/id="([^"]+)"\s+src="$/)?.[1];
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
  const template = chunks.join('');
  assert(refs.length > 0 && !/data:(image|font)\/[^;]+;base64,/.test(template));
  const trident = template.replace(/<img id="wreck-[^"]+" src="__ITHACA_ART_\d+__"[^>]*>/g,'');
  const indices = new Set([...trident.matchAll(/__ITHACA_ART_(\d+)__/g)].map(m=>Number(m[1])));
  manifest.forEach((entry,i) => { if (!indices.has(i)) entry.push(true); });
  assert(manifest.some(entry => entry[3]), 'Expected separate shipwreck art');
  assert(Buffer.byteLength(template) < 4500000, 'Fishing boot budget exceeded');
  assert(manifest.reduce((n,[,size,,ship]) => n+(ship?0:size),0) < 120000000, 'Trident art budget exceeded');
  write(scene, '<!doctype html><html lang="ru"><meta charset="utf-8"><title>Итака</title><script defer src="./boot.js"></script></html>');
  write('visual-v2/acoustic-fishing/boot.js', '(' + openScene + ')(' + JSON.stringify(template) + ',' + manifest.length + ');');
  write('fishing-art.js', '(' + serveArt + ')(' + JSON.stringify(manifest) + ');');
  return { refs: refs.length, unique: manifest.length, shared, tridentBytes: manifest.reduce((n,[,s,,ship])=>n+(ship?0:s),0), artBytes: manifest.reduce((n, [,s]) => n+s, 0) };
}
// The shop's lossless masters are also the fallback for 4K. Preserve dimensions
// and every alpha value. Measure colour error on the visible pixels only.
const shopFiles = new Set(require('../src/visual-v2/ithaca-shop/adaptive.json')
  .map(name => 'visual-v2/ithaca-shop/assets/' + name + '.webp'));
const fullSize = new Map();
async function optimizeShop(file, bytes) {
  // Avoid a second lossy encode. A simple lossless WebP has one VP8L chunk.
  if (!shopFiles.has(file) || bytes.toString('ascii', 12, 16) !== 'VP8L') return;
  const raw = b => sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const a = await raw(bytes);
  const converted = await sharp(bytes).webp({
    quality: 98, alphaQuality: 100, smartSubsample: true, effort: 4,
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
  if (psnr < 40) return;
  fullSize.set(file, {from: bytes.length, to: converted.length, psnr: +psnr.toFixed(2)});
  write(file, converted);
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
    if (isTile || (/^(?:visual-v2\/(?:sprites|fauna)\/|assets\/roman-one-).*\.png$/.test(file) && bytes.length > 45000)) {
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
      source = source.replace('</head>', '<script defer src="./fishing-art.js"></script></head>');
    }
    if (/^assets\/visual-v2-.*\.js$/.test(file)) {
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
}
sharp.cache(false);
sharp.concurrency(2);
build().catch(error => { console.error(error); process.exitCode = 1; });
