const { constants, copyFileSync, createReadStream, createWriteStream, mkdirSync, mkdtempSync, rmSync, openSync, fstatSync, readSync,
  closeSync, renameSync, unlinkSync } = require('node:fs');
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
    // Edit only the script tail in memory. The art prefix is streamed separately.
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
  require('./acoustic-fishing-seams.cjs')(edit, tail);
  // The original embedded assignment contains the samples being replaced.
  // Remove those payloads while retaining the other fishing UI recordings.
  for (const [name,source] of [['shoal-down','shoal-fall.wav'],['abyss-hit','abyss-wound.wav'],['abyss-down','abyss-fall.wav']]) {
    const marker = new RegExp('"' + name + '": "([a-zA-Z0-9+/=]+)"');
    const master = tail.match(marker)?.[1];
    if (!master) throw Error('Missing recording ' + name);
    const audio = require('node:fs').readFileSync(resolve(assetRoot, source));
    tail = tail.replace(master, () => audio.toString('base64'));
  }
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
    writeScene(source, temp, offset, tail);
    renameSync(temp, output);
  } catch (error) {
    try { unlinkSync(temp); } catch {}
    throw error;
  }
}

// Replace the superseded swimmer sheets while copying the bundled
// HTML. Use bounded chunks even for multi-megabyte data URLs. The source archives stay untouched.
function writeScene(source, destination, end, tail) {
  const {readFileSync,writeFileSync} = require('node:fs');
  const input = openSync(source,'r');
  try {
    const output = openSync(destination,'wx');
    try {
      const buf = Buffer.allocUnsafe(1024*1024);
      let cursor = 0;
      function until(marker, copy=true) {
        const token = marker && Buffer.from(marker);
        while (cursor<end) {
          const n=readSync(input,buf,0,Math.min(buf.length,end-cursor),cursor);
          if (!n) throw Error('Truncated scene');
          const match=token ? buf.subarray(0,n).indexOf(token) : -1;
          const count=match>=0 ? match : token ? Math.max(1,n-token.length+1) : n;
          if (copy && count) writeFileSync(output,buf.subarray(0,count));
          cursor+=count;
          if (match>=0) { cursor+=token.length; return; }
        }
        if (token) throw Error('Missing swimmer asset marker '+marker);
      }
      function pair(slot, id, art) {
        for(const kind of ['shoal','abyss']){
          until('<img id="wave-'+kind+slot+'" src="data:image/webp;base64,');
          until('" alt="">',false);
          const version = kind==='shoal'?1:art==='fangs'?4:3;
          const file=resolve(assetRoot,kind+'-'+art+'-v'+version+'.webp');
          writeFileSync(output,'<img id="wave-'+kind+id+'" src="data:image/webp;base64,'+
            readFileSync(file).toString('base64')+'" alt="">');
        }
      }
      pair('','','rig');
      pair('-dodge','-carry','carry');
      // Both swimmers use jointed art. Drop the atlas table and the eager row decoder.
      until('const WaveSheets = {');
      until('prepareWaveRows(document.getElementById("wave-" + name), WaveSheets[name].side);',false);
      until('}',false);
      pair('-grab','-grab','capture');
      pair('-lunge','-fangs','fangs');
      until(null);
      writeFileSync(output,tail);
    } finally { closeSync(output); }
  } finally { closeSync(input); }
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
