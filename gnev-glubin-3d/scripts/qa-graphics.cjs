const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const shopVariants = require('../src/visual-v2/ithaca-shop/adaptive.json');
const { seedSaveOnFirstLoad, continueGame } = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4173/';
assert.equal(new URL(url).hostname, '127.0.0.1');

async function check(browser, height, density, connection) {
  const page = await browser.newPage({viewport: {width: 1920, height: 1080}, deviceScaleFactor: density,
    reducedMotion: connection.saveData ? 'no-preference' : 'reduce'});
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  page.on('request', r => requests.push(new URL(r.url()).pathname));
  try {
    await seedSaveOnFirstLoad(page);
    await page.addInitScript(connection => {
      performance.setResourceTimingBufferSize(1500);
      Object.defineProperties(navigator, {
        deviceMemory: {value: 8}, hardwareConcurrency: {value: 8}, connection: {value: connection},
      });
    }, connection);
    await page.goto(url, {waitUntil:'domcontentloaded'});
    const menu = page.frameLocator('iframe[title="Главное меню"]');
    await menu.locator('#continue').waitFor();
    assert.equal(await menu.locator('#tide').getAttribute('src'), null);
    const tiles = () => requests.filter(path => /\/(tiles|day|evening|night)\/\d-\d\.(png|webp)$/.test(path));
    assert.equal(tiles().length, 0);
    // The initial resolution stays 1080p even if the estimate improves.
    if (connection.effectiveType === '4g') await page.evaluate(() => { navigator.connection.downlink = 10; });
    await continueGame(page);
    assert.equal(await page.locator('#scene').evaluate(c => c.height), height);
    const prefix = height === 2160 ? '/tiles/' : '/adaptive/' + height + '/';
    assert.equal(tiles().length, 16, 'First morning should only request day tiles');
    assert(!requests.some(path => path.includes('/dark-wreck.')));
    assert(tiles().every(path => path.includes(prefix)), tiles().join(', '));
    // One profile waits on the map. The other opens at once, before the
    // preparation has necessarily finished. Save-Data never warms the room.
    const warmed = height === 1440 || connection.effectiveType === '4g';
    if (warmed) {
      await page.waitForFunction(() => ['market','workshop'].every(section =>
        performance.getEntriesByName('ithaca:shop-' + section).length), null, {timeout: 60000});
      assert.equal(await page.locator('#ithaca-shop-dialog').isVisible(), false);
      const hidden = page.frameLocator('#ithaca-shop-dialog iframe');
      assert.deepEqual(await hidden.locator('#workshop').evaluate(room =>
        [room.clientWidth,room.clientHeight]),[1920,1080]);
      // A zero-size closed dialog would bake an empty wall and leave the
      // expensive masonry and lighting pass for the first click.
      assert(await hidden.locator('#dock-reveal').evaluate(canvas => {
        const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
        for(let i=3;i<pixels.length;i+=4) if(pixels[i])return true;
        return false;
      }));
      assert.equal(await hidden.locator('#beacon-coast').count(), 1);
      assert.equal(await hidden.locator('#dock-odysseus').count(), 1);
    }
    await page.keyboard.press('Escape');
    await page.locator('#pause-resume.etched').waitFor();
    const stone = await page.locator('.pause-stone').evaluate(s => s.naturalWidth);
    assert.equal(stone, height === 1080 ? 1032 : 2064);
    if (process.env.GG_QA_SHOTS) {
      await page.screenshot({path: process.env.GG_QA_SHOTS + '/auto-' + height + '.png', scale: 'css'});
    }
    await page.locator('#pause-resume').press('Enter');
    await page.locator('#ithaca-shop-trigger').click();
    const shop = page.frameLocator('#ithaca-shop-dialog iframe');
    await shop.locator('#bow-target:enabled').waitFor({timeout: 60000});
    await page.locator('#scene-transition').waitFor({state:'hidden',timeout:60000});
    const frame = await shop.locator('#frame').evaluate(im => [im.naturalWidth, im.naturalHeight]);
    assert.deepEqual(frame, [Math.round(height * 16/9), height]);
    const workshop = () => requests.filter(path => path.endsWith('/workshop-art.webp'));
    if (connection.saveData) assert.equal(workshop().length, 0, 'Respect Save-Data');
    else assert(workshop().length <= 1, 'Only one workshop request during warm-up');
    const upgrades = shop.locator('#tab-upgrades');
    if (warmed) await upgrades.evaluate(tab => {
      // This listener runs after the actual game handler, on the same click.
      tab.addEventListener('click', () => {
        if (document.querySelector('#shop').dataset.room === 'upgrades' &&
            document.querySelector('#section-status').hidden) performance.mark('qa:immediate-upgrades');
      }, {once:true});
    });
    await upgrades.press('Enter');
    if (warmed) assert.equal(await upgrades.evaluate(() =>
      performance.getEntriesByName('qa:immediate-upgrades').length), 1);
    await shop.locator('#shop[data-room=upgrades]').waitFor({timeout: 60000});
    assert.equal(workshop().length, 1);
    const dealer = shop.locator('#tab-ludogen');
    const dealerArt = () => requests.filter(path => path.endsWith('/ludo-base.webp'));
    if (connection.saveData) assert.equal(dealerArt().length, 0);
    if (warmed) {
      await shop.locator('#ludogen[data-ready=true]').waitFor({state:'attached',timeout:60000});
      assert.equal(dealerArt().length, 1);
    }
    await dealer.press('Enter');
    await shop.locator('#shop[data-room=ludogen] #panorama:not([inert])').waitFor();
    assert.equal(dealerArt().length, 1);
    assert.equal(await shop.locator('#lg-room').evaluate(img=>img.naturalHeight),height);
    await upgrades.press('Enter');
    await shop.locator('#shop[data-room=upgrades] #panorama:not([inert])').waitFor();
    const expected = shopVariants.filter(name => connection.saveData || name !== 'work-dust-art');
    const reduced = requests.filter(path => /\/adaptive\/\d+\/shop\//.test(path));
    assert.deepEqual(reduced.sort(),height === 2160 ? [] :
      expected.map(name => '/visual-v2/adaptive/' + height + '/shop/' + name + '.webp').sort());
    assert.equal(requests.filter(path => path.endsWith('/dock-map.webp')).length, 1);
    if (height === 1080) await checkPortraitWorkshop(page, shop);
    if (connection.saveData) await page.waitForFunction(() => {
      return performance.getEntriesByType('resource').filter(entry => entry.name.includes('/adaptive/gestures/')).length === 13;
    });
    assert.equal(requests.filter(path => path.includes('/adaptive/gestures/')).length, connection.saveData ? 13 : 0);
    assert.deepEqual(errors, []);
    console.log('PASS',height,'display density',density,connection,'16 day tiles, pause, shop and workshop',frame);
  } finally { await page.close(); }
}

async function checkPortraitWorkshop(page, shop) {
  await page.setViewportSize({width: 390, height: 844});
  await shop.locator('#shop-scroll[data-panning]').waitFor();
  await shop.locator('#tab-upgrades').press('ArrowLeft');
  await shop.locator('#tab-market[aria-selected="true"]').waitFor();
  await shop.locator('#tab-market').press('ArrowRight');
  await shop.locator('#tab-upgrades[aria-selected="true"]').waitFor();
  const frame = page.frames().find(frame => frame.url().includes('/ithaca-shop/index.html'));
  assert(frame);
  await frame.waitForFunction(() => {
    const viewport = document.getElementById('shop-scroll');
    const map = document.getElementById('dock-map');
    const {left, right} = map.getBoundingClientRect();
    return map.naturalWidth === 880 && left >= 0 && right <= viewport.clientWidth;
  });
  await shop.locator('#shop-scroll').evaluate(viewport => { viewport.scrollLeft = viewport.scrollWidth / 3; });
  assert(await shop.locator('.lintel').evaluate(nav => {
    const {left, right} = nav.getBoundingClientRect();
    return left >= -1 && right <= document.getElementById('shop-scroll').clientWidth + 1;
  }));
  await shop.locator('#tab-upgrades').press('ArrowLeft');
  await shop.locator('#tab-market[aria-selected="true"]').waitFor();
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH,
    args: ['--use-angle=' + (process.env.GG_QA_ANGLE || 'swiftshader'), '--enable-unsafe-swiftshader'],
  });
  try {
    await check(browser, 1080, 2, {saveData:true});
    await check(browser, 1080, 2, {effectiveType:'4g',downlink:1.55});
    await check(browser, 1440, 2, {downlink:6});
    await check(browser, 2160, 2, {downlink:10});
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
