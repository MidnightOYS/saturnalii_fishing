// Optional offline step after changing the master artwork. Run with sharp 0.35.
// The game and Vite serve the results directly and need no image encoder.
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const root = path.join(__dirname, '../visual-v2-public/visual-v2');
const shop = require('../src/visual-v2/ithaca-shop/adaptive.json');

// KeeperGesture draws clipped pieces in the original coordinate system.
// Retain a padded rectangle around each hand, plus the eyes, cuff or belt
// where a pose supplies another layer. Keep the original origin and RGBA.
const regions = {
  loosen: [508, 524, 784, 710], release: [464, 512, 768, 688], low: [396, 496, 736, 660],
  cross: [312, 392, 680, 584], mid: [352, 80, 704, 520], brooch: [352, 250, 688, 484],
  turn: [380, 200, 672, 492], rise: [464, 192, 704, 472], inspect: [512, 120, 720, 440],
  extend: [384, 60, 760, 432], pose: [576, 72, 800, 424], bend: [576, 72, 800, 424],
  curl: [536, 72, 800, 824],
};
async function gestures() {
  const dst = path.join(root, 'adaptive/gestures');
  await fs.mkdir(dst, { recursive: true });
  for (const [key, [left, top, width, height]] of Object.entries(regions)) {
    const name = 'keeper-' + key + '.webp';
    const original = path.join(root, 'ithaca-shop/assets', name);
    const { data, info } = await sharp(original).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const rgba = Buffer.alloc(width * height * 4);
    for (let y = top; y < height; y++) {
      data.copy(rgba, (y * width + left) * 4, (y * info.width + left) * 4, (y * info.width + width) * 4);
    }
    const asset = await sharp(rgba, {raw: {width, height, channels: 4}})
      .webp({lossless: true, exact: true}).toBuffer();
    if (!(await sharp(asset).raw().toBuffer()).equals(rgba)) throw Error('RGBA mismatch in ' + name);
    await fs.writeFile(path.join(dst, name), asset);
  }
}

async function prepare() {
  await gestures();
  const sources = [];
  for (const phase of ['day', 'evening', 'night']) {
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const tile = row + '-' + col;
        sources.push([
          phase === 'day' ? 'tiles/' + tile + '.png' : 'day-cycle/' + phase + '/tiles/' + tile + '.webp',
          phase + '/' + tile + '.webp',
        ]);
      }
    }
  }
  for (const name of shop) sources.push(['ithaca-shop/assets/' + name + '.webp', 'shop/' + name + '.webp']);

  for (const height of [1080, 1440]) {
    const queue = sources.slice();
    let before = 0, after = 0;
    async function worker() {
      while (queue.length) {
        const [source, target] = queue.shift();
        const file = path.join(root, source);
        const dst = path.join(root, 'adaptive', String(height), target);
        const image = sharp(file);
        const info = await image.metadata();
        const size = value => Math.round(value * height / 2160);
        await fs.mkdir(path.dirname(dst), { recursive: true });
        const result = await image.resize(size(info.width), size(info.height), {
          fit: 'fill', kernel: 'lanczos3', fastShrinkOnLoad: false,
        }).webp({quality: 95, alphaQuality: 100, smartSubsample: true, effort: 4}).toFile(dst);
        const original = await fs.stat(file);
        before += original.size;
        after += result.size;
      }
    }
    await Promise.all([worker(), worker()]);
    console.log(height, sources.length, before, '->', after);
  }
}
prepare().catch(error => { console.error(error); process.exitCode = 1; });
