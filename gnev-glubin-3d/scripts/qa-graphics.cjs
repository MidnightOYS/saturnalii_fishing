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
    await continueGame(page);
    assert.equal(await page.locator('#scene').evaluate(c => c.height), height);
    const prefix = height === 2160 ? '/tiles/' : '/adaptive/' + height + '/';
    assert.equal(tiles().length, 16, 'First morning should only request day tiles');
    assert(!requests.some(path => path.includes('/dark-wreck.')));
    assert(tiles().every(path => path.includes(prefix)), tiles().join(', '));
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
    assert.equal(workshop().length, 0, 'Market must open without waiting for workshop art');
    await shop.locator('#tab-upgrades').press('Enter');
    await shop.locator('#shop[data-room=upgrades]').waitFor({timeout: 60000});
    assert.equal(workshop().length, 1);
    const adaptiveShop = requests.filter(path => /\/adaptive\/\d+\/shop\//.test(path));
    assert.deepEqual(adaptiveShop.sort(), height === 2160 ? [] :
      shopVariants.map(name => `/visual-v2/adaptive/${height}/shop/${name}.webp`).sort());
    assert.equal(requests.filter(path => path.endsWith('/dock-map.webp')).length, 1);
    if (height === 1080) await checkPortraitWorkshop(page, shop);
    assert.equal(requests.filter(path => path.includes('/adaptive/gestures/')).length, 13);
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
    await check(browser, 1440, 2, {downlink:6});
    await check(browser, 2160, 2, {downlink:10});
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
