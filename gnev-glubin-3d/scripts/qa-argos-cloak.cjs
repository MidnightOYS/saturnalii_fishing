// Run against npm run preview after npm run build, with Playwright available.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { continueGame, seedSaveOnFirstLoad } = require('./qa-game-entry.cjs');

const url = process.env.GG_QA_URL || 'http://127.0.0.1:4173/';
const saveKey = 'gd.visual-v2.ithaca-shop.v1';
const timeout = 60_000;
const dock = { x: 1035, y: 272 };
const trident = { x: 1341, y: 758 };
const shipwreck = { x: 467, y: 624 };
const cloakAsset = /\/argos-cloak(?:-[\w-]+)?\.(?:m?js|glb)$/;
const deckCloakAsset = /\/assets\/argos-cloak-[\w-]+\.webp$/;
const menu = page => page.frameLocator('iframe[title="Главное меню"]');
const waitForMap = page => page.waitForFunction(() =>
  !document.querySelector('main').inert && document.querySelector('#scene-transition').hidden
  && !document.querySelector('#harbor-menu').hidden, null, { timeout });
const readSave = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), saveKey);

async function observeCloak(page) {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const scenes = new Set();
    const lastDraw = new WeakMap();
    // Three.js exposes the constructed scenes and renderer through its devtools event.
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene) scenes.add(detail);
      if (detail.domElement?.id !== 'scene') return;
      const render = detail.renderBufferDirect;
      detail.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
        render.call(this, camera, scene, geometry, material, object, group);
        if (object.name === 'ArgosCloak') lastDraw.set(object, camera);
      };
    });
    window.qaArgosCloaks = () => {
      const cloaks = [];
      for (const scene of scenes) scene.traverse(object => {
        if (object.name !== 'ArgosCloak') return;
        cloaks.push({
          id: object.uuid,
          visible: object.visible,
          rigged: object.isSkinnedMesh && object.parent?.isSkinnedMesh
            && object.skeleton === object.parent.skeleton,
          drawn: lastDraw.has(object),
        });
      });
      return cloaks;
    };
    window.qaArgosScreenPoint = () => {
      for (const scene of scenes) {
        const cloak = scene.getObjectByName('ArgosCloak');
        const camera = cloak && lastDraw.get(cloak);
        if (!camera) continue;
        const { x, y } = cloak.localToWorld(cloak.boundingSphere.center.clone()).project(camera);
        const bounds = document.querySelector('#scene').getBoundingClientRect();
        return { x: bounds.left + (x + 1) * bounds.width / 2, y: bounds.top + (1 - y) * bounds.height / 2 };
      }
    };
  });
}

async function checkCloak(page, visible, expectedId) {
  await page.waitForFunction(visible => {
    const cloaks = window.qaArgosCloaks();
    return cloaks.length === 1 && cloaks[0].visible === visible && (!visible || cloaks[0].drawn);
  }, visible, { timeout });
  const [cloak] = await page.evaluate(() => window.qaArgosCloaks());
  assert.equal(cloak.rigged, true, 'The map mesh must use the boat dog’s skeleton');
  if (expectedId) assert.equal(cloak.id, expectedId, 'The map must reuse its existing cloak');
  return cloak.id;
}

async function pauseToMenu(page) {
  await page.locator('#harbor-menu').press('Enter');
  await page.locator('#pause-main').press('Enter');
  await menu(page).locator('#continue').waitFor({ timeout });
}

async function resumeAt(page, position) {
  await pauseToMenu(page);
  // Set only the checkpoint so this scenario can begin at the two actual prompts.
  await page.evaluate(({ key, position }) => {
    const save = JSON.parse(localStorage.getItem(key));
    Object.assign(save.checkpoint, position);
    localStorage.setItem(key, JSON.stringify(save));
  }, { key: saveKey, position });
  await continueGame(page);
}

async function openShop(page) {
  await page.locator('#ithaca-shop-trigger:visible').press('Enter', { timeout });
  const dialog = page.locator('#ithaca-shop-dialog');
  const shop = dialog.frameLocator('iframe');
  const exit = shop.locator('#bow-target:enabled');
  await exit.waitFor({ timeout });
  await page.locator('#scene-transition').waitFor({ state: 'hidden', timeout });
  return {
    offer: shop.locator('.offer[data-kind="argos-cloak"]'),
    async leave() {
      await exit.press('Enter');
      await dialog.waitFor({ state: 'hidden', timeout });
      await waitForMap(page);
    },
  };
}

async function checkSave(page, ownsCloak, cloakEquipped, coins) {
  const fields = { ownsCloak, cloakEquipped, coins };
  await page.waitForFunction(({ key, fields }) => {
    const save = JSON.parse(localStorage.getItem(key));
    if (!save) return false;
    // A brand new voyage may omit the field until its first save update.
    if (!save.ownsCloak) save.cloakEquipped ??= false;
    return Object.entries(fields).every(([field, value]) => save[field] === value);
  }, { key: saveKey, fields }, { timeout });
}

async function checkFishing(page, cloakEquipped, location) {
  await resumeAt(page, { ...(location === 'shipwreck' ? shipwreck : trident), time: 20 });
  const startingWormCount = (await readSave(page)).items.find(item => item.kind === 'bait-worm').count;
  await page.locator('#fishing-cast:visible').press('Enter', { timeout });
  const dialog = page.locator('#acoustic-prototype-dialog');
  const deck = dialog.frameLocator('iframe');
  const stage = deck.locator('#inlet[aria-busy="false"]');
  await stage.waitFor({ timeout });
  await page.locator('#scene-transition').waitFor({ state: 'hidden', timeout });
  const { ownsCloak, cloakEquipped: equipped } = await stage.evaluate(() => window.IthacaLocation.status().state);
  assert.equal(ownsCloak, true);
  assert.equal(equipped, cloakEquipped);
  await stage.evaluate(async (_, expected) => {
    const canvas = document.querySelector('#crew');
    const pen = canvas.getContext('2d');
    const x = canvas.width / 1600, y = canvas.height / 900;
    const deadline = performance.now() + 5000;
    // Sample the back of the dog on the painted crew canvas in design units.
    // Daylight filters are applied to the canvas later, so the pixels are stable.
    do {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const { data } = pen.getImageData(1011 * x, 533 * y, 56 * x, 30 * y);
      let opaque = 0, red = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 240) continue;
        opaque++;
        if (data[i] > 80 && data[i] > data[i + 1] * 1.8 && data[i + 1] < 100) red++;
      }
      if (opaque > data.length / 8 && (red / opaque > .35) === expected) return;
    } while (performance.now() < deadline);
    throw new Error(`The deck did not paint the ${expected ? 'equipped' : 'bare'} dog`);
  }, cloakEquipped);
  const shots = process.env.GG_QA_SHOTS;
  if (shots && cloakEquipped) {
    await page.screenshot({ path: path.join(shots, `argos-fishing-${location}-${page.viewportSize().width}.png`) });
  }
  await stage.press('Space');
  await page.waitForFunction(({ key, count }) => {
    const save = JSON.parse(localStorage.getItem(key));
    return save && (save.items.find(item => item.kind === 'bait-worm')?.count ?? 0) === count;
  }, { key: saveKey, count: startingWormCount - 1 }, { timeout });
  await deck.locator('#oar-target:not([inert])').press('Enter', { timeout });
  await dialog.waitFor({ state: 'hidden', timeout });
  await waitForMap(page);
  await checkSave(page, true, cloakEquipped, 14);
}

async function restart(page) {
  await pauseToMenu(page);
  await menu(page).locator('#new-game').press('Enter');
  await page.waitForFunction(() => document.querySelector('#intro-film').currentTime > 0, null, { timeout });
  await page.keyboard.down('Space');
  try {
    await page.locator('#game-intro').waitFor({ state: 'hidden', timeout });
  } finally { await page.keyboard.up('Space'); }
  await waitForMap(page);
}

async function captureCloak(page) {
  const shots = process.env.GG_QA_SHOTS;
  if (!shots) return;
  const { x, y } = await page.evaluate(() => window.qaArgosScreenPoint());
  const { width, height } = page.viewportSize();
  const clip = {
    x: Math.max(0, Math.min(width - 140, Math.round(x - 70))),
    y: Math.max(0, Math.min(height - 104, Math.round(y - 52))),
    width: 140,
    height: 104,
  };
  const screenshot = await page.screenshot({ clip, scale: 'css' });
  await require('sharp')(screenshot).resize({ width: 700 }).toFile(path.join(shots, `argos-cloak-${width}.png`));
}

async function runCase(page) {
  const errors = [];
  const requests = [];
  const deckRequests = [];
  const deckResponses = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if (cloakAsset.test(pathname)) requests.push(request.url());
    if (deckCloakAsset.test(pathname)) deckRequests.push(request.url());
  });
  page.on('response', response => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    if (deckCloakAsset.test(new URL(response.url()).pathname)) deckResponses.push(response);
  });
  await observeCloak(page);
  await seedSaveOnFirstLoad(page, {
    coins: 50,
    items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 3 }],
    checkpoint: { ...dock, time: 20, firstCasts: 7 },
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await continueGame(page);
  let shop = await openShop(page);
  assert.equal(await shop.offer.getAttribute('data-action'), 'buy');
  assert.deepEqual(await page.evaluate(() => window.qaArgosCloaks()), []);
  assert.deepEqual(requests, [], 'Showing the shop offer must not load the boat cloak');

  const loaded = page.waitForResponse(response => cloakAsset.test(new URL(response.url()).pathname), { timeout });
  await shop.offer.press('Enter');
  await checkSave(page, true, true, 14);
  assert.equal(await shop.offer.getAttribute('aria-pressed'), 'true');
  await shop.leave();
  const cloakId = await checkCloak(page, true);
  const chunk = await loaded;
  assert.equal(requests.length, 1);
  assert.match(new URL(chunk.url()).pathname, /\/assets\/argos-cloak-[\w-]+\.js$/);
  const bytes = (await chunk.body()).byteLength;
  assert(bytes > 0 && bytes < 32_000, `Expected a small cloak chunk, got ${bytes} bytes`);
  await captureCloak(page);
  console.log(`PASS Argos purchase draws the cloak after loading one ${bytes}-byte chunk`);

  shop = await openShop(page);
  await shop.offer.press('Enter');
  await checkSave(page, true, false, 14);
  assert.equal(await shop.offer.getAttribute('aria-pressed'), 'false');
  await shop.leave();
  await checkCloak(page, false, cloakId);
  await checkFishing(page, false, 'trident');
  assert.deepEqual(deckRequests, [], 'An unequipped fishing entry must skip the painted cloak');
  await resumeAt(page, dock);

  shop = await openShop(page);
  assert.equal(await shop.offer.getAttribute('data-action'), 'equip');
  await shop.offer.press('Enter');
  await checkSave(page, true, true, 14);
  await shop.leave();
  await checkCloak(page, true, cloakId);
  await checkFishing(page, true, 'trident');
  assert.equal(deckResponses.length, 1);
  const deckBytes = (await deckResponses[0].body()).byteLength;
  assert(deckBytes > 0 && deckBytes < 32_000, `Expected a small deck cloak, got ${deckBytes} bytes`);
  await checkCloak(page, true, cloakId);
  await checkFishing(page, true, 'shipwreck');
  await checkCloak(page, true, cloakId);
  assert.equal(requests.length, 1, 'Revisiting shop and fishing must reuse the loaded cloak');
  assert.equal(deckRequests.length, 1, 'Both bays must reuse the same painted cloak');
  console.log(`PASS A ${deckBytes}-byte painted cloak is drawn in both bays and skipped when unequipped`);

  const requestCount = requests.length;
  // Give the browser a fast connection hint so menu preparation can run even
  // when a clean localhost profile starts with a low speed estimate.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.overrideNetworkState', {
    offline: false, latency: 0, downloadThroughput: 5_000_000, uploadThroughput: 5_000_000,
    connectionType: 'ethernet',
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  if (process.env.VITE_STUDIO !== '1') {
    await page.waitForFunction(() => performance.getEntriesByName('ithaca:map-prepared', 'mark').length > 0,
      null, { timeout });
    assert.equal(requests.length, requestCount, 'Preparing the menu map from an owned save must not preload the cloak');
    assert.deepEqual(await page.evaluate(() => window.qaArgosCloaks()), []);
  }
  await continueGame(page);
  await checkSave(page, true, true, 14);
  await checkCloak(page, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.evaluate(key => {
    const save = JSON.parse(localStorage.getItem(key));
    delete save.cloakEquipped;
    localStorage.setItem(key, JSON.stringify(save));
  }, saveKey);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await continueGame(page);
  const reloadedCloak = await checkCloak(page, true);

  const restored = await readSave(page);
  await page.evaluate(key => {
    // Writing from a second same-origin document dispatches a real StorageEvent.
    const otherDocument = document.createElement('iframe');
    otherDocument.id = 'qa-argos-storage';
    otherDocument.hidden = true;
    document.body.append(otherDocument);
    otherDocument.contentWindow.localStorage.removeItem(key);
  }, saveKey);
  await checkCloak(page, false, reloadedCloak);
  assert.equal(await readSave(page), null);
  await page.locator('#qa-argos-storage').evaluate((frame, { key, restored }) => {
    frame.contentWindow.localStorage.setItem(key, JSON.stringify(restored));
    frame.remove();
  }, { key: saveKey, restored });
  await checkCloak(page, true, reloadedCloak);
  await restart(page);
  await checkSave(page, false, false, 0);
  await checkCloak(page, false, reloadedCloak);
  assert.deepEqual(errors, []);
  console.log('PASS Owned save preloading, restore, legacy save, storage deletion and new game');
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH,
    args: [`--use-angle=${process.env.GG_QA_ANGLE || 'swiftshader'}`, '--enable-unsafe-swiftshader'],
  });
  const narrow = process.env.GG_QA_NARROW === '1';
  try {
    const page = await browser.newPage({
      viewport: narrow ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      reducedMotion: 'reduce',
      hasTouch: narrow,
    });
    const traces = process.env.GG_QA_TRACES;
    if (traces) await page.context().tracing.start({ screenshots: true, snapshots: true });
    try {
      await runCase(page);
      if (traces) await page.context().tracing.stop();
    } catch (error) {
      if (traces) await page.context().tracing.stop({ path: `${traces}/argos-cloak.zip` });
      throw error;
    }
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
