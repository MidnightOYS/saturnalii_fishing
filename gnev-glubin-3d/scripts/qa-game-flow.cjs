// Run against npm run preview after npm run build, with Playwright available.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4173/';
const saveKey = 'gd.visual-v2.ithaca-shop.v1';
const timeout = 60_000;

const menu = page => page.frameLocator('iframe[title="Главное меню"]');
const clouds = page => page.locator('#scene-transition');
const readSave = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), saveKey);
const mapReady = page => page.waitForFunction(() =>
  !document.querySelector('main').inert && document.querySelector('#scene-transition').hidden
  && document.activeElement?.id === 'map', undefined, { timeout });

async function holdHarborRequest(page) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/coast.png', async route => {
    await gate;
    await route.continue();
  });
  return release;
}

async function resume(page, checkpoint) {
  const state = {
    version: 1, basket: 'leather', coins: 60, instrument: 'golden-harp', activeBait: 'bait-worm',
    nextId: 1, moonSecured: true, ownsCloak: true,
    items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 3 }], checkpoint,
  };
  await page.addInitScript(({ key, state }) => {
    if (window === window.top && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
  }, { key: saveKey, state });
  const releaseHarbor = await holdHarborRequest(page);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const resumeGame = menu(page).locator('#continue');
  await resumeGame.waitFor({ timeout });
  assert.equal(await menu(page).locator('#tide').getAttribute('src'), null);
  await resumeGame.press('Enter');
  await clouds(page).waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await resumeGame.isVisible(), true);
  releaseHarbor();
  await mapReady(page);
  assert.equal(await page.locator('#game-intro').isVisible(), false);
}

async function freshGame(page) {
  const releaseHarbor = await holdHarborRequest(page);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const mainMenu = menu(page);
  await mainMenu.locator('#new-game').waitFor({ timeout });
  assert.equal(await mainMenu.locator('#continue').isVisible(), false);
  assert.equal(await page.locator('#game-intro').isVisible(), false);
  await page.waitForFunction(() => document.querySelector('iframe[title="Главное меню"]')
    .contentDocument.querySelector('#tide').currentTime > 0);
  assert.equal(await mainMenu.locator('#tide').evaluate(video => video.videoWidth), 1920);
  await mainMenu.locator('#team').press('Enter');
  await mainMenu.getByRole('link', { name: 'Проект на GitHub' }).waitFor();
  await mainMenu.locator('#credits').press('Escape');
  await mainMenu.locator('#new-game').press('Enter');
  await clouds(page).waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('#game-intro').isVisible(), false);
  releaseHarbor();
  const skip = page.locator('#intro-skip');
  await page.waitForFunction(() => document.querySelector('#intro-film').currentTime > 0);
  await skip.press('Enter');
  await page.waitForFunction(() => document.querySelector('#intro-logo').currentTime > 0);
  await skip.press('Enter');
  await mapReady(page);
  const startingSave = await readSave(page);
  assert(startingSave.items.length > 1);
  assert(startingSave.checkpoint.time < 8);
  const pause = page.locator('#harbor-menu');
  const prompt = page.locator('#ithaca-shop-trigger');
  await prompt.waitFor({ timeout });
  assert.equal(await page.locator('#harbor-inventory').count(), 0);
  assert.deepEqual(await pause.boundingBox(), {x:40, y:40, width:60, height:60});
  assert.equal(await prompt.locator('span').innerText(), 'ЛАВКА');
  await page.keyboard.press('Escape');
  await page.locator('#pause-menu').waitFor();
  assert.equal(await page.locator('#pause-menu').getByRole('button', { name: 'Новая игра' }).count(), 0);
  await page.locator('#pause-menu').getByRole('button', { name: 'Продолжить' }).click();
  await page.locator('#pause-menu').waitFor({ state: 'hidden' });
  assert.deepEqual((await readSave(page)).items, startingSave.items);
  const settings = page.locator('#settings-toggle');
  await settings.click();
  await page.locator('#s-tab-acoustic-fishing').click();
  await page.locator('#acoustic-fishing-bait').selectOption('bait-fly');
  assert.equal((await readSave(page)).activeBait, 'bait-fly');
  await page.locator('#s-tab-day-cycle').click();
  await page.locator('#day-cycle-timeline').fill('487');
  await page.locator('#day-cycle-playback').click();
  await settings.click();
  await prompt.waitFor({ timeout });
  await page.locator('#map').press('Space');
  await clouds(page).waitFor({ state: 'visible' });
  const shop = page.frameLocator('#ithaca-shop-dialog iframe');
  const leave = shop.getByRole('button', { name: 'Лодка у причала — вернуться на карту' });
  await leave.waitFor({ timeout });
  await clouds(page).waitFor({ state: 'hidden' });
  await shop.locator('#shop[style*="--shop-light: url"]').waitFor({ timeout });
  assert.equal(await shop.getByRole('button', { name: /Мушка ×5, ряд/ }).getAttribute('aria-pressed'), 'true');
  const before = await readSave(page);
  await shop.getByRole('button', { name: 'Барабуля, ряд 1, столбец 1' }).press('Delete');
  await page.waitForFunction(({ key, coins }) => JSON.parse(localStorage.getItem(key)).coins === coins,
    { key: saveKey, coins: before.coins + 6 });
  await page.waitForFunction(({ key, time }) => JSON.parse(localStorage.getItem(key)).checkpoint.time > time,
    { key: saveKey, time: before.checkpoint.time });
  await shop.locator('.offer[data-kind="bait-worm"]').press('Enter');
  await page.waitForFunction(({key, coins}) => JSON.parse(localStorage.getItem(key)).coins === coins,
    { key: saveKey, coins: before.coins + 3 });
  const shopping = await readSave(page);
  assert(shopping.items.find(item => item.kind === 'bait-worm').count >
    before.items.find(item => item.kind === 'bait-worm').count);
  // The actual cut-out moves with the drawing. Click its hull, away from the water.
  const hull = await leave.boundingBox();
  await page.mouse.move(hull.x + hull.width * .4, hull.y + hull.height * .6);
  assert(await leave.evaluate(el => el.matches(':hover')));
  await page.mouse.down();
  await page.mouse.up();
  await page.locator('#ithaca-shop-dialog').waitFor({ state: 'hidden' });
  await clouds(page).waitFor({ state: 'hidden' });
  assert.equal((await readSave(page)).coins, shopping.coins);
  assert.deepEqual((await readSave(page)).items, shopping.items);
  assert.equal((await readSave(page)).items.some(item => item.kind === 'red-mullet'), false);
  await prompt.waitFor({ timeout });
  assert(await page.locator('#map').isVisible());
  await pause.click();
  await page.locator('#pause-main').press('Enter');
  await mainMenu.locator('#continue').waitFor({ timeout });
  await mainMenu.locator('#continue').press('Enter');
  await mapReady(page);
  assert.equal((await readSave(page)).coins, shopping.coins);
  assert.deepEqual((await readSave(page)).items, shopping.items);
  console.log('PASS menu video, immediate clouds on a cold launch, prologue and logo, returning menu, pause controls, bait selection, sale, purchase and boat exit');
}

async function fishing(page, location, checkpoint) {
  await resume(page, checkpoint);
  const before = await readSave(page);
  assert.equal(await page.locator('#ithaca-shop-trigger').isVisible(), false);
  await page.locator('#fishing-cast').waitFor({ timeout });
  assert.equal(await page.locator('#fishing-cast span').innerText(), 'НАЧАТЬ РЫБАЛКУ');
  if (process.env.GG_QA_SHOTS) await page.screenshot({path: process.env.GG_QA_SHOTS + '/spot-' + location + '.png'});
  if (location === 'trident') await page.locator('#fishing-cast').click();
  else await page.locator('#map').press('Space');
  const dialog = page.locator('#acoustic-prototype-dialog');
  const frame = dialog.locator('iframe');
  await frame.waitFor({ timeout });
  await clouds(page).waitFor({ state: 'hidden', timeout });
  const scene = frame.contentFrame();
  const stage = scene.locator('#inlet');
  await stage.waitFor({ timeout });
  assert.equal(await scene.locator('#sea-plates').evaluate(el => el.classList.contains('wreck-bay')), location === 'shipwreck');
  assert.equal(await scene.locator('#bay-switch').isVisible(), false);
  if (location === 'shipwreck') {
    assert.equal(await stage.getAttribute('data-sky'), 'night');
    await page.waitForFunction(({ key, time }) => JSON.parse(localStorage.getItem(key)).checkpoint.time > time,
      { key: saveKey, time: before.checkpoint.time });
    await dialog.waitFor({ state: 'hidden', timeout });
    await clouds(page).waitFor({ state: 'hidden', timeout });
    const after = await readSave(page);
    assert.equal(after.basket, 'wicker');
    assert.equal(after.coins, 0);
    assert.equal(after.instrument, 'wooden-harp');
    assert.equal(after.ownsCloak, false);
    assert.equal(after.moonSecured, false);
    assert.deepEqual(after.items.map(({ kind, count }) => ({ kind, count })), [{ kind: 'bait-worm', count: 1 }]);
    assert(after.checkpoint.time < 8);
    assert(Math.abs(after.checkpoint.x - checkpoint.x) > 400);
    assert.match(await page.locator('#status').innerText(), /бесплатной наживкой/);
    console.log('PASS shipwreck routing, night persists in fishing, natural monster death, and one-bait restart');
  } else {
    assert.equal(await stage.getAttribute('data-sky'), 'evening');
    await stage.press('KeyP');
    await page.locator('#pause-menu').waitFor({ timeout });
    if (process.env.GG_QA_SHOTS) await page.screenshot({path:process.env.GG_QA_SHOTS + '/pause-fishing.png'});
    await page.locator('#pause-resume').press('Enter');
    await page.locator('#pause-menu').waitFor({ state: 'hidden' });
    assert(await stage.isVisible());
    assert.equal(await stage.getAttribute('data-sky'), 'evening');
    await stage.press('Space');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).items[0]?.count === 2, saveKey);
    await dialog.getByRole('button', { name: 'На карту' }).press('Enter');
    await dialog.waitFor({ state: 'hidden', timeout });
    await clouds(page).waitFor({ state: 'hidden' });
    assert.equal((await readSave(page)).items[0].count, 2);
    assert.equal((await readSave(page)).items[0].kind, 'bait-worm');
    await page.locator('#fishing-cast').waitFor({ timeout });
    await page.locator('#fishing-cast').click();
    await stage.waitFor({ timeout });
    await clouds(page).waitFor({ state: 'hidden', timeout });
    await stage.press('KeyP');
    await page.locator('#pause-main').press('Enter');
    await menu(page).locator('#continue').waitFor({timeout});
    assert.equal((await readSave(page)).items[0].count, 2);
    console.log('PASS trident routing, evening lighting, bait updates on return to map and exit to menu');
  }
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH,
    args: [`--use-angle=${process.env.GG_QA_ANGLE || 'swiftshader'}`, '--enable-unsafe-swiftshader'],
  });
  try {
    for (const [options, test] of [
      [{ viewport: { width: 1440, height: 900 } }, freshGame],
      [{ viewport: process.env.GG_QA_DESKTOP ? { width: 1440, height: 900 } : { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: !process.env.GG_QA_DESKTOP },
        page => fishing(page, 'trident', { x: 1341, y: 758, time: 130 })],
      [{ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' },
        page => fishing(page, 'shipwreck', { x: 467, y: 624, time: 166 })],
    ]) {
      const page = await browser.newPage(options);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
      await test(page);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
