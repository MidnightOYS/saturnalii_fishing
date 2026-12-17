// Run against a local build with Chrome and Playwright. Timings are diagnostic,
// not pass/fail thresholds: frame cadence depends on GPU and monitor refresh.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { continueGame } = require('./qa-game-entry.cjs');
const nightArtCount = 28;
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4174/';
assert.equal(new URL(url).hostname, '127.0.0.1');

async function run(width, height, reducedMotion = 'no-preference', instrument = 'wooden-harp') {
  // Start a new browser for each measurement to include first-use rendering costs.
  const browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH,
    args: process.env.GG_QA_ANGLE ? ['--use-angle=' + process.env.GG_QA_ANGLE] : [],
  });
  try {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
    const errors = [];
    // In the release build, hold one real night sprite until the daytime
    // hook succeeds. This must not block opening, casting or starting a fight.
    let releaseNight, requested = false;
    if (process.env.GG_QA_DELAY_NIGHT) {
      const file = require('node:fs').readFileSync('dist/fishing-art.js', 'utf8');
      const manifest = JSON.parse(file.slice(file.lastIndexOf('})([') + 3, file.lastIndexOf(');')));
      const night = manifest.filter(entry => entry[3] === 'night');
      assert.equal(night.length, nightArtCount);
      const gate = new Promise(resolve => { releaseNight = resolve; });
      await page.route('**/' + night[0][0].split('/').pop(), async route => {
        requested = true;
        await gate;
        await route.continue();
      });
    }
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    await page.addInitScript(instrument => {
      if (window !== window.top) return;
      localStorage.setItem('gd.visual-v2.ithaca-shop.v1', JSON.stringify({
        version: 1, basket: 'wicker', coins: 0, instrument, activeBait: 'bait-worm',
        nextId: 1, moonSecured: false, ownsCloak: false,
        items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 7 }],
        checkpoint: { x: 1341, y: 758, time: 0, firstCasts: 0 },
      }));
    }, instrument);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await continueGame(page);
    const start = performance.now();
    await page.locator('#fishing-cast:enabled').press('Enter');
    const stage = page.frameLocator('#acoustic-prototype-dialog iframe').locator('#inlet');
    await stage.waitFor({ timeout: 80000 });
    await page.locator('#scene-transition').waitFor({ state: 'hidden', timeout: 60000 });
    const enter = Math.round(performance.now() - start);
    const frame = page.frames().find(f => f.url().includes('/acoustic-fishing/index.html'));
    assert(frame);
    await stage.focus();
    await frame.evaluate(() => {
      window.__castSample = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Cast did not complete')), 12000);
        function begin(event) {
          if (event.code !== 'Space') return;
          window.removeEventListener('keydown', begin, true);
          const times = [];
          function sample(now) {
            times.push(now);
            if (now - times[0] < 3200) return requestAnimationFrame(sample);
            clearTimeout(timeout);
            const intervals = times.slice(1).map((t, i) => t - times[i]);
            const status = window.IthacaLocation.status();
            resolve({
              fps: Math.round(intervals.length * 10000 / (now - times[0])) / 10,
              slowFrames: intervals.filter(t => t > 50.5).length,
              maxMs: Math.round(Math.max(...intervals)), firstCasts: status.firstCasts,
            });
          }
          requestAnimationFrame(sample);
        }
        window.addEventListener('keydown', begin, true);
      });
    });
    await page.keyboard.press('Space');
    const result = await frame.evaluate(() => window.__castSample);
    assert.equal(result.firstCasts, 1);
    await frame.waitForFunction(() => window.IthacaLocation.status().phase === 'bite', null, { timeout: 10000 });
    await page.keyboard.press('Space');
    await frame.waitForFunction(() => window.IthacaLocation.status().phase === 'fight', null, { timeout: 5000 });
    const voice = instrument === 'golden-harp' ? 'harp' : 'clay';
    await frame.locator('#rhythm-board[data-preset="' + voice + '"]').waitFor();
    const windows = await frame.evaluate(() => {
      const board = new AcousticRhythmBoard(document.createElement('canvas'));
      const rimByVoice = { clay: [582, 752], harp: [589, 765] };
      return Object.entries(rimByVoice).flatMap(([voice, rim]) => {
        board.setVoice(voice);
        return [1, 2, 3].map(difficulty => {
          const chart = { difficulty, notes: [{ lane: 0, time: 1 }], duration: 2 };
          const makeFight = () => new BoatRhythmFight('gilthead', chart, () => 0, () => {}, null, voice);
          const { earlyWindow, lateWindow, noteLead } = makeFight();
          board.prepareChart(chart, noteLead);
          const offsets = [-earlyWindow - .001, -earlyWindow, .03, lateWindow, lateWindow + .001];
          const judgments = offsets.map(offset => {
            const fight = makeFight();
            fight.hit(0, 1 + offset);
            return fight.lastFeedback.grade;
          });
          const yAt = offset => board.lane(0, 1 + offset / board.preview).y;
          return { voice, difficulty, judgments, edges: [yAt(-earlyWindow), yAt(lateWindow)], rim: rim.map(panelY) };
        });
      });
    });
    for (const { voice, difficulty, judgments, edges, rim } of windows) {
      assert.deepEqual(judgments, ['miss', 'good', 'perfect', 'good', 'miss']);
      assert(edges.every((edge, i) => Math.abs(edge - rim[i]) < 1e-8), voice + ' difficulty ' + difficulty);
    }
    if (releaseNight) {
      assert(requested, 'Expected a separate request for night art');
      const selector = '#acoustic-prototype-dialog iframe[data-night-pending]';
      assert.equal(await page.locator(selector).count(), 1);
      releaseNight();
      await page.locator(selector).waitFor({ state: 'detached', timeout: 30000 });
      assert.equal(await frame.evaluate(() => [...document.querySelectorAll('img[data-night-slot]')]
        .filter(image => image.naturalWidth && image.naturalHeight).length), nightArtCount);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ width, height, enter, ...result }));
  } finally { await browser.close(); }
}

(async () => {
  await run(1920, 1080);
  await run(1440, 900, 'no-preference', 'golden-harp');
  await run(600, 900, 'reduce');
})().catch(error => { console.error(error); process.exitCode = 1; });
