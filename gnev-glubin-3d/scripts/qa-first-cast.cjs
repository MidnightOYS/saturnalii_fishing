// Run against a local build with Chrome and Playwright. Timings are diagnostic,
// not pass/fail thresholds: frame cadence depends on GPU and monitor refresh.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { continueGame } = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4174/';
assert.equal(new URL(url).hostname, '127.0.0.1');

async function run(width, height) {
  // Start a new browser for each measurement to include first-use rendering costs.
  const browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH,
    args: process.env.GG_QA_ANGLE ? ['--use-angle=' + process.env.GG_QA_ANGLE] : [],
  });
  try {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    await page.addInitScript(() => {
      if (window !== window.top) return;
      localStorage.setItem('gd.visual-v2.ithaca-shop.v1', JSON.stringify({
        version: 1, basket: 'wicker', coins: 0, instrument: 'wooden-harp', activeBait: 'bait-worm',
        nextId: 1, moonSecured: false, ownsCloak: false,
        items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 7 }],
        checkpoint: { x: 1341, y: 758, time: 0, firstCasts: 0 },
      }));
    });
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
    await frame.waitForFunction(() => window.IthacaLocation.status().phase === 'bite', null, { timeout: 6000 });
    await page.keyboard.press('Space');
    await frame.waitForFunction(() => window.IthacaLocation.status().phase === 'fight', null, { timeout: 5000 });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ width, height, enter, ...result }));
  } finally { await browser.close(); }
}

(async () => {
  for (const [width, height] of [[1920, 1080], [1440, 900]]) await run(width, height);
})().catch(error => { console.error(error); process.exitCode = 1; });
