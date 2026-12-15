// Run with Node after npm run build. Standalone Chrome tests, never a saved browser profile.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function check(browser, url, scenario, width, height, expected) {
  const page = await browser.newPage({ viewport: {width, height},
    reducedMotion: scenario === 'reduced' ? 'reduce' : 'no-preference' });
  const errors = [], clips = new Set();
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', request => {
    const file = new URL(request.url()).pathname.split('/').pop();
    if (/^(sunlit-\d+|logo)\.mp4$/.test(file)) clips.add(file);
  });
  const slow = scenario === 'hold';
  let release;
  if (slow) {
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/coast.png', async route => { await gate; await route.continue(); });
  }
  if (scenario === 'error') await page.route('**/sunlit-*.mp4', route => route.abort());
  await page.addInitScript(slow => {
    if (window !== top) return;
    Object.defineProperty(navigator, 'connection', {value: slow ? {downlink: 2, effectiveType: '3g'} : {downlink: 32, effectiveType: '4g'}});
    Object.defineProperty(navigator, 'hardwareConcurrency', {value: slow ? 2 : 12});
    Object.defineProperty(navigator, 'deviceMemory', {value: slow ? 2 : 8});
    const qa = window.__intro = {openings: [], starts: 0, ended: 0, positions: [], muted: []};
    const Audio = window.Audio;
    window.Audio = class extends Audio {
      constructor(...args) {
        super(...args);
        this.addEventListener('playing', () => {
          if (this.currentSrc.endsWith('/sunlit-reveal.m4a')) qa.openings.push(performance.now());
        });
      }
    };
    document.addEventListener('DOMContentLoaded', () => {
      const dialog = document.querySelector('#game-intro');
      const logo = document.querySelector('#intro-logo');
      logo.addEventListener('playing', () => {
        qa.starts++;
        qa.muted.push(logo.muted);
      });
      logo.addEventListener('ended', () => qa.ended++);
      new MutationObserver(entries => {
        for (const entry of entries) {
          if ([...entry.addedNodes].some(el => el.id === 'scene-transition')) qa.positions.push(logo.currentTime);
          if (entry.attributeName === 'data-phase' && dialog.dataset.phase === 'reveal') qa.reveal = performance.now();
        }
      }).observe(dialog, {childList:true, attributes:true, attributeFilter:['data-phase']});
    });
  }, slow);
  const menu = page.frameLocator('iframe[title="Главное меню"]');
  const film = () => page.waitForFunction(() => document.querySelector('#intro-film').currentTime > .1);
  const skip = page.locator('#intro-hold');
  async function skipPrologue() {
    await skip.waitFor();
    await page.keyboard.down('Space');
    try { await skip.waitFor({state:'hidden',timeout:12000}); }
    finally { await page.keyboard.up('Space'); }
  }
  const ready = () => page.waitForFunction(() =>
    !document.querySelector('#game-intro').open && !document.querySelector('main').inert &&
    document.querySelector('#scene-transition').hidden && !document.querySelector('#harbor-menu').hidden,
    null, {timeout: 60000});
  const read = () => page.evaluate(() => window.__intro);
  try {
    await page.goto(url, {waitUntil:'domcontentloaded'});
    await menu.locator('#new-game').waitFor();
    if (scenario === 'muted') {
      await menu.locator('#sound button').click();
      await menu.locator('#sound button[aria-pressed=false]').waitFor();
    }
    await menu.locator('#new-game').press('Enter');
    await film();
    if (scenario === 'normal') {
      // Only shorten the prologue. The entire title must run at its native rate.
      await page.waitForFunction(() => !!JSON.parse(localStorage.getItem('gd.visual-v2.ithaca-shop.v1'))?.checkpoint);
      await page.evaluate(() => { const v = document.querySelector('#intro-film'); v.currentTime = v.duration - 1; });
    } else {
      if (scenario === 'skip') {
        await page.keyboard.press('Space');
        await page.keyboard.press('Escape');
        await page.mouse.click(100, 100);
        assert.equal(await page.locator('#game-intro').getAttribute('data-phase'), 'film');
      }
      await skipPrologue();
    }
    if (slow) {
      await page.waitForSelector('#game-intro[data-phase="loading"] .cloud-banks[data-sky="day"]:not([hidden])');
      await page.waitForTimeout(650);
      assert.equal(await page.locator('#scene-transition .horizon').evaluate(el => getComputedStyle(el).opacity), '1');
      assert.deepEqual((await read()).openings, []);
      assert.equal(await page.locator('#intro-logo[src]').count(), 0);
      release();
    }
    if (scenario === 'skip') {
      await page.waitForFunction(() => document.querySelector('#intro-logo').currentTime > .2);
      await page.keyboard.press('Escape');
      await page.mouse.click(100, 100);
      assert.equal(await skip.isVisible(), false);
      await page.keyboard.down('Space');
      try { await ready(); } finally { await page.keyboard.up('Space'); }
      assert.equal(await page.locator('#ithaca-shop-dialog').isVisible(), false);
    }
    await ready();
    const qa = await read();
    assert.deepEqual([...clips], expected ? ['sunlit-' + expected + '.mp4'] : []);
    assert.equal(await page.locator('#game-intro video[src]').count(), 0);
    assert.equal(await page.locator('body > #scene-transition[hidden]').count(), 1);
    if (scenario === 'muted') assert.deepEqual(qa.muted, [true]);
    const played = ['normal', 'muted', 'hold', 'skip'].includes(scenario);
    assert.equal(qa.ended, Number(played));
    if (played) assert(qa.starts >= 1);
    if (scenario === 'normal' || scenario === 'skip' || slow) {
      assert.equal(qa.openings.length, 1);
      assert(Math.abs(qa.reveal - qa.openings[0]) < 200);
      assert(qa.positions[0] > 2.50 && qa.positions[0] < 3.15);
    }
    if (['muted', 'reduced'].includes(scenario)) assert.deepEqual(qa.openings, []);
    console.log('PASS', scenario, width, [...clips], JSON.stringify(qa));
    if (scenario === 'normal') {
      await page.keyboard.press('Escape');
      await page.locator('#pause-main').press('Enter');
      await menu.locator('#new-game').click();
      await film();
      await skipPrologue();
      await ready();
      const again = await read();
      assert.equal(again.ended, 2);
      assert.equal(again.openings.length, 2);
      console.log('PASS cached start', JSON.stringify(again));
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(scenario, [...clips], JSON.stringify(await read()), errors);
    throw error;
  } finally { release?.(); await page.close(); }
}

async function run() {
  const {preview} = await import('vite');
  const server = await preview({configFile:false, build:{outDir:'dist'},
    preview:{host:'127.0.0.1', port:4186, strictPort:false, open:false}});
  const browser = await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH,
    args:process.env.GG_QA_ANGLE ? ['--use-angle=' + process.env.GG_QA_ANGLE] : []});
  try {
    for (const args of [
      ['normal',1920,1080,1080], ['hold',2560,1440,1080],
      ['skip',1440,900,1080], ['error',1440,900,1080], ['reduced',1440,900,0],
      ['muted',2560,1440,1440], ['muted',3840,2160,2160],
    ]) await check(browser, server.resolvedUrls.local[0], ...args);
  } finally { await browser.close(); await server.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
