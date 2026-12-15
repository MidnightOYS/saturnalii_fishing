const { constants, copyFileSync, createReadStream, createWriteStream, mkdirSync, mkdtempSync, rmSync, openSync, fstatSync, readSync, writeSync,
  ftruncateSync, closeSync, renameSync, unlinkSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { execFileSync } = require('node:child_process');

const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createGunzip } = require('node:zlib');

const defaultOutput = resolve(__dirname, '../.generated/acoustic-fishing.html');
const assetRoot = resolve(__dirname, '../assets/acoustic-fishing');
const archiveParts = ['01', '02', '03', '04'].map(part => resolve(assetRoot, `ithaca-${part}.html.gz`));

function copyScene(source, destination) {
  if (process.platform === 'darwin') execFileSync('/bin/cp', ['-c', resolve(source), resolve(destination)]);
  else copyFileSync(source, destination, constants.COPYFILE_FICLONE);
}

function installFishingScene(source, output = defaultOutput) {
  const temp = output + `.${process.pid}.import`;
  const sourceFile = openSync(source, 'r');
  let offset, tail;
  try {
    const size = fstatSync(sourceFile).size;
    // All changed source code is near the end. Leave the embedded artwork and media
    // on the original filesystem blocks when the filesystem supports copy-on-write.
    offset = Math.max(0, size - 5 * 1024 * 1024);
    const bytes = Buffer.alloc(size - offset);
    for (let read = 0; read < bytes.length;) {
      const chunk = readSync(sourceFile, bytes, read, bytes.length - read, offset + read);
      if (!chunk) throw new Error('Исходный файл изменился во время импорта.');
      read += chunk;
    }
    tail = bytes.toString('utf8');
    const firstScript = bytes.indexOf(Buffer.from('// Пробные значения одной вылазки.'));
    if (firstScript < 0 || !tail.includes('globalThis.ITHACA_ACOUSTIC_BUILD=true') ||
        !tail.includes('window.IthacaLocation = {') || !tail.includes('</body>')) {
      throw new Error('Этот импорт ожидает полный акустический прототип Итаки с поддержкой IthacaLocation.');
    }
    offset += firstScript;
    tail = bytes.subarray(firstScript).toString('utf8');
  } finally { closeSync(sourceFile); }

  function edit(marker, replacement) {
    const first = tail.indexOf(marker);
    if (first < 0 || first !== tail.lastIndexOf(marker)) throw new Error('Изменилась точка подключения: ' + marker);
    tail = tail.replace(marker, () => replacement);
  }

  // Preserve the artist's mask, lighting, and aim geometry. Replace the
  // standalone preview player (no source, localStorage inside a sandbox).
  const start = tail.indexOf('class IthacaShoreHouse {');
  const end = tail.indexOf('\n</script>', start);
  const house = tail.slice(start, end);
  const mask = house.indexOf('    const mask = document.createElement("canvas");');
  const events = house.indexOf('    this.film.addEventListener("ended"');
  const place = house.indexOf('  place([left, shoreWidth');
  const play = house.indexOf('  start() {');
  const film = house.indexOf('    this.film = byId("shore-house-film");');
  if (!(start > 0 && end > start && film > 0 && mask > film && events > mask && place > events && play > place))
    throw Error('Unexpected shore house layout');
  edit(house, 'class IthacaShoreHouse extends (' + require('./bays/shore-film.cjs') + ') {\n' +
    '  constructor(landmark) {\n    super();\n' +
    house.slice(house.indexOf('    this.landmark = landmark;'), film) +
    house.slice(mask, events) + '  }\n' +
    house.slice(place, play).replace('return !this.site.hidden && !this.spent',
      'return this.ready && !this.site.hidden && !this.spent') + '}');

  const fishingAudioOverrides = require('./acoustic-fishing-tuning.cjs')(edit);
  require('./acoustic-fishing-seams.cjs')(edit);
  // The original embedded assignment contains the two samples being replaced.
  // Remove those payloads while retaining the other fishing UI recordings.
  const recordingsScript = /<script>Object\.assign\(WaveRecordings,(\{[\s\S]*?\})\);<\/script>/;
  const recordingsMatch = tail.match(recordingsScript);
  if (!recordingsMatch) throw new Error('Не найдена таблица записей акустической рыбалки.');
  const recordings = JSON.parse(recordingsMatch[1]);
  if (!recordings['rod-swish'] || !recordings['float-plop']) throw new Error('Не найдены исходные записи взмаха удочки и поплавка.');
  delete recordings['rod-swish'];
  delete recordings['float-plop'];
  tail = tail.replace(recordingsScript, `<script>Object.assign(WaveRecordings,${JSON.stringify(recordings)});</script>`);
  edit('</body>', `<link rel="stylesheet" href="fullscreen.css">\n${fishingAudioOverrides}\n<script src="bridge.js"></script>\n</body>`);

  mkdirSync(dirname(output), { recursive: true });
  try {
    copyScene(source, temp);
    const file = openSync(temp, 'r+');
    try {
      const bytes = Buffer.from(tail);
      for (let written = 0; written < bytes.length;) {
        const chunk = writeSync(file, bytes, written, bytes.length - written, offset + written);
        if (!chunk) throw new Error('Не удалось записать сцену.');
        written += chunk;
      }
      ftruncateSync(file, offset + bytes.length);
    } finally { closeSync(file); }
    renameSync(temp, output);
  } catch (error) {
    try { unlinkSync(temp); } catch {}
    throw error;
  }
}

async function prepareBundledFishingScene(output) {
  const parent = dirname(output);
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(resolve(parent, 'acoustic-source-'));
  const source = resolve(dir, 'ithaca.html');
  async function* archive() {
    for (const part of archiveParts) yield* createReadStream(part);
  }
  try {
    await pipeline(Readable.from(archive()), createGunzip(), createWriteStream(source));
    installFishingScene(source, output);
    return output;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { copyScene, prepareBundledFishingScene };
if (require.main === module) {
  if (!process.argv[2]) throw new Error('npm run import:fishing-scene -- /path/to/Итака.html');
  installFishingScene(process.argv[2]);
  console.log('Сцена Итаки добавлена в локальную сборку Visual V2.');
}
