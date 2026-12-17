// Run against npm run preview after npm run build, with Playwright available.
const assert = require('node:assert/strict');
const { installMusicProbe } = require('./qa-music-probe.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4173/';
const saveKey = 'gd.visual-v2.ithaca-shop.v1';
const timeout = 60_000;

const menu = page => page.frameLocator('iframe[title="Главное меню"]');
const clouds = page => page.locator('#scene-transition');
const readSave = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), saveKey);
const mapReady = page => page.waitForFunction(() =>
  !document.querySelector('main').inert && document.querySelector('#scene-transition').hidden
  // Intro completion focuses the map. The next frame synchronizes its HUD.
  && document.activeElement?.id === 'map' && !document.querySelector('#harbor-menu').hidden,
  undefined, { timeout });

async function holdHarborRequest(page) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/coast.png', async route => {
    await gate;
    await route.continue();
  });
  return release;
}

async function resume(page, checkpoint, overrides = {}) {
  const state = {
    version: 1, basket: 'leather', coins: 60, instrument: 'golden-harp', activeBait: 'bait-worm',
    nextId: 1, moonSecured: true, ownsCloak: true,
    items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 3 }], checkpoint, ...overrides,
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

const score = page => page.evaluate(() => window.readMusic());
const waves = page => page.evaluate(() => window.readWaves());
async function checkWaves(page, indoors = false) {
  await page.waitForFunction(dry => {
    const water = window.readWaves();
    return water.audible && water.loops.length === 2 && water.dry === dry;
  }, indoors ? 0 : 1, { timeout });
  const state = await waves(page);
  assert.deepEqual(state.loops, [29,41]);
  return state.plays;
}
async function musicTime(page, part) {
  await page.waitForFunction(part => {
    const track = window.readMusic();
    return track.audible && (part ? track.part === part : track.part !== 'harbour');
  }, part, { timeout });
  return (await score(page)).position;
}

async function checkPlayerMap(page) {
  const studio = process.env.VITE_STUDIO === '1';
  assert.equal(await page.locator('#studio-dock').isVisible(), studio);
  if (studio) return;
  for (const id of ['vegetation-toggle', 'settings-toggle']) {
    assert(await page.locator('#' + id).isDisabled());
  }
  await page.locator('#map').press('KeyO');
  assert.equal(await page.locator('#settings').isVisible(), false);
  assert.equal(await page.locator('#vegetation-editor').isVisible(), false);
  await page.locator('#harbor-menu').waitFor({ state: 'visible', timeout });
}

async function freshGame(page) {
  const releaseHarbor = await holdHarborRequest(page);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const mainMenu = menu(page);
  const silent = async () => !(await score(page)).running;
  await mainMenu.locator('#new-game').waitFor({ timeout });
  assert(await silent());
  assert.equal(await mainMenu.locator('#continue').isVisible(), false);
  assert.equal(await page.locator('#game-intro').isVisible(), false);
  await page.waitForFunction(() => document.querySelector('iframe[title="Главное меню"]')
    .contentDocument.querySelector('#tide').currentTime > 0);
  assert.equal(await mainMenu.locator('#tide').evaluate(video => video.videoWidth), 1920);
  await mainMenu.locator('#team').press('Enter');
  await mainMenu.getByRole('link', { name: '@ivanuxxx' }).waitFor();
  const members = mainMenu.locator("#credits .team-member");
  assert.equal(await members.count(), 6);
  assert.deepEqual(await members.locator(".team-name").allTextContents(),
    ["Иван", "Михаил", "Елена", "Вячеслав", "Екатерина"]);
  assert.equal(await mainMenu.locator('#credits a[href^="https://t.me/"]').count(), 5);
  assert.equal(await members.last().locator("a, button").count(), 0);
  assert.equal(await members.last().locator(".team-verdict").evaluate(el => el.innerHTML),
    "С позором<br>изгнан из<br>полиса");
  await members.locator("img").evaluateAll(images => Promise.all(images.map(image => image.decode())));
  assert(await mainMenu.locator('#tide').evaluate(v => v.paused));
  await page.waitForFunction(() => document.querySelector('iframe[title="Главное меню"]')
    .contentDocument.querySelector('#team-cove').currentTime > 0);
  await mainMenu.locator('#credits').press('Escape');
  await mainMenu.locator('#credits').waitFor({ state: 'hidden' });
  await mainMenu.locator('#new-game').press('Enter');
  await clouds(page).waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('#game-intro').isVisible(), false);
  releaseHarbor();
  await page.waitForFunction(() => document.querySelector('#intro-film').currentTime > 0);
  assert.equal(await page.locator('#intro-film').evaluate(v => getComputedStyle(v).objectFit), 'cover');
  assert(await page.locator('#intro-hold').evaluate(el => el.clientWidth === innerWidth && el.clientHeight === innerHeight));
  assert(await silent());
  await page.keyboard.down('Space');
  try {
    await page.waitForFunction(() => document.querySelector('#intro-logo').currentTime > 0, null, {timeout});
  } finally { await page.keyboard.up('Space'); }
  assert(await silent());
  assert.equal((await waves(page)).plays, 0);
  await page.locator('#intro-hold').waitFor({state:'hidden'});
  await mapReady(page);
  await checkPlayerMap(page);
  await musicTime(page,'harbour');
  assert.equal(await checkWaves(page), 2);
  assert.equal((await readSave(page)).checkpoint.time,0);
  const startingSave = await readSave(page);
  assert.deepEqual(startingSave.items, [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 9 }]);
  assert.equal(startingSave.coins, 0);
  assert.equal(startingSave.instrument, 'wooden-harp');
  assert.equal(startingSave.basket, 'wicker');
  assert.equal(startingSave.checkpoint.time, 0);
  const pause = page.locator('#harbor-menu');
  const prompt = page.locator('#ithaca-shop-trigger');
  assert(Math.hypot(startingSave.checkpoint.x - 117, startingSave.checkpoint.y - 103) < 1);
  assert.equal(await prompt.isVisible(), false);
  assert.equal(await page.locator('#harbor-inventory').count(), 0);
  assert.deepEqual(await pause.boundingBox(), {x:24, y:24, width:60, height:60});
  await page.keyboard.press('Escape');
  await page.locator('#pause-menu').waitFor();
  assert.equal(await page.locator('#pause-menu').getByRole('button', { name: 'Новая игра' }).count(), 0);
  const note = page.locator('#pause-music button');
  const effects = page.locator('#pause-sound button');
  await note.hover();
  await page.locator('#pause-music-volume').press('ArrowLeft');
  assert(Math.abs((await score(page)).level-.49)<1e-5);
  await effects.click();
  assert.equal((await waves(page)).level, 0);
  assert(Math.abs((await score(page)).level-.49)<1e-5);
  await effects.click();
  await note.click();
  assert((await waves(page)).level > 0);
  assert.equal((await score(page)).level,0);
  await note.click();
  assert(Math.abs((await score(page)).level-.49)<1e-5);
  await page.locator('#pause-menu').getByRole('button', { name: 'Продолжить' }).click();
  await page.locator('#pause-menu').waitFor({ state: 'hidden' });
  assert.deepEqual((await readSave(page)).items, startingSave.items);
  // Seed the trade part of this test independently of the real starter inventory.
  await pause.click();
  await page.locator('#pause-main').press('Enter');
  await mainMenu.locator('#continue').waitFor({ timeout });
  assert(await silent());
  assert.deepEqual((await waves(page)).loops, []);
  await page.evaluate(key => {
    const save = JSON.parse(localStorage.getItem(key));
    save.items.push({ id: 2, kind: 'red-mullet', x: 0, y: 0, turns: 0, count: 1 },
      { id: 3, kind: 'bait-fly', x: 1, y: 4, turns: 0, count: 5 });
    save.nextId = 3;
    Object.assign(save.checkpoint, { x: 1035, y: 272 });
    if (document.getElementById('studio-dock').hidden) {
      save.activeBait = 'bait-fly';
      save.checkpoint.time = 146;
    }
    delete save.checkpoint.firstCasts;
    localStorage.setItem(key, JSON.stringify(save));
  }, saveKey);
  await mainMenu.locator('#continue').press('Enter');
  await mapReady(page);
  await checkPlayerMap(page);
  if (process.env.VITE_STUDIO === '1') {
    const settings = page.locator('#settings-toggle');
    await settings.click();
    await page.locator('#s-tab-acoustic-fishing').click();
    await page.locator('#acoustic-fishing-bait').selectOption('bait-fly');
    await page.locator('#s-tab-day-cycle').click();
    await page.locator('#day-cycle-timeline').fill('487');
    await page.locator('#day-cycle-playback').click();
    await settings.click();
  }
  assert.equal((await readSave(page)).activeBait, 'bait-fly');
  assert((await musicTime(page)) >= 146, 'Restoring the evening should restore the soundtrack position');
  assert(Math.abs((await score(page)).level-.49)<1e-5);
  const beforeShop = await musicTime(page);
  const initialWaves = await checkWaves(page);
  await prompt.waitFor({ timeout });
  assert.equal(await prompt.locator('span').innerText(), 'ЛАВКА');
  await page.locator('#map').press('Space');
  await clouds(page).waitFor({ state: 'visible' });
  const shop = page.frameLocator('#ithaca-shop-dialog iframe');
  const leave = shop.getByRole('button', { name: 'Лодка у причала — вернуться на карту' });
  await leave.waitFor({ timeout });
  await clouds(page).waitFor({ state: 'hidden' });
  await shop.locator('#shop[style*="--shop-light: url"]').waitFor({ timeout });
  assert((await musicTime(page)) > beforeShop);
  assert.equal(await checkWaves(page, true), initialWaves);
  console.log('PASS harbour after intro, independent levels, mute, restored clock and muffled shop waves');
  assert.equal(await shop.getByRole('button', { name: /Мушка ×5, ряд/ }).getAttribute('aria-pressed'), 'true');
  const before = await readSave(page);
  await shop.getByRole('button', { name: 'Барабуля, ряд 1, столбец 1' }).press('Delete');
  await page.waitForFunction(({ key, coins }) => JSON.parse(localStorage.getItem(key)).coins === coins,
    { key: saveKey, coins: before.coins + 10 });
  await page.waitForFunction(({ key, time }) => JSON.parse(localStorage.getItem(key)).checkpoint.time > time,
    { key: saveKey, time: before.checkpoint.time });
  await shop.locator('.offer[data-kind="bait-worm"]').press('Enter');
  await page.waitForFunction(({key, coins}) => JSON.parse(localStorage.getItem(key)).coins === coins,
    { key: saveKey, coins: before.coins + 8 });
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
  assert.equal(await checkWaves(page), initialWaves);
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
  assert((await musicTime(page)) > beforeShop);
  console.log('PASS menu video, immediate clouds on a cold launch, prologue and logo, returning menu, pause controls, bait selection, sale, purchase and boat exit');
}

async function musicCycle(page) {
  await resume(page, { x: 1341, y: 758, time: 0, firstCasts: 0 });
  const harbourTime = await musicTime(page,'harbour');
  const initialWaves = await checkWaves(page);
  assert.equal((await readSave(page)).checkpoint.time,0);
  await page.locator('#fishing-cast').press('Enter');
  const stage = page.frameLocator('#acoustic-prototype-dialog iframe').locator('#inlet');
  await stage.waitFor({ timeout });
  await clouds(page).waitFor({ state: 'hidden', timeout });
  assert((await musicTime(page,'harbour')) > harbourTime);
  assert.equal((await readSave(page)).checkpoint.time,0);
  await stage.press('Space');
  assert((await musicTime(page,'day')) < 3);
  const started = await score(page);
  assert.equal(await checkWaves(page), initialWaves);
  const firstDay = started.schedule.find(v=>v.part==='day');
  const endHarbour = Math.max(...started.schedule.filter(v=>v.part==='harbour' && v.until>v.at).map(v=>v.until));
  assert(Math.abs(firstDay.offset-.2)<.01, 'Day starts at sample zero');
  assert(Math.abs(endHarbour-firstDay.at-2.1)<.01, 'Harbour fades out in 2.1 s');
  assert.equal(started.level,.5);
  // Check that the scheduled fade actually completed before measuring
  // pause sync. During the overlap both sources intentionally keep playing.
  await page.waitForFunction(key => {
    const track = window.readMusic();
    return track.part === 'day' && track.active.length === 1 && track.audible
      && JSON.parse(localStorage.getItem(key)).checkpoint.time > 0;
  }, saveKey, { timeout });
  await stage.press('KeyP');
  await page.locator('#pause-menu').waitFor();
  await page.waitForFunction(()=>!window.readMusic().running);
  const pausedAt = (await score(page)).position;
  assert(Math.abs(pausedAt - (await readSave(page)).checkpoint.time) < .5);
  await page.locator('#pause-music button').click();
  assert.equal((await score(page)).level,0);
  await page.locator('#pause-resume').press('Enter');
  await page.waitForFunction(time => window.readMusic().position > time + .3, pausedAt);
  assert(!(await score(page)).audible);
  assert.equal(await checkWaves(page), initialWaves);
  await stage.press('KeyP');
  await page.locator('#pause-music button').click();
  assert.equal((await score(page)).level,.5);
  await page.locator('#pause-main').press('Enter');
  await menu(page).locator('#continue').waitFor({ timeout });
  assert(!(await score(page)).running);

  // Restore just before dawn to exercise the real five-minute wrap on both clocks.
  await page.evaluate(key => {
    const save = JSON.parse(localStorage.getItem(key));
    save.checkpoint.time = 296;
    localStorage.setItem(key, JSON.stringify(save));
  }, saveKey);
  await menu(page).locator('#continue').press('Enter');
  await mapReady(page);
  assert((await musicTime(page,'night')) >= 296);
  // SwiftShader can render fewer than 27 frames per minute in CI. With a
  // 150 ms simulation cap per frame, the last four seconds need at least 27.
  // Allow wall time for those frames without changing the audio window.
  await page.waitForFunction(() => {
    const track = window.readMusic();
    return track.part === 'day' && track.position < 5 && track.audible
      && document.querySelector('#day-cycle-phase').textContent === 'День';
  }, undefined, { timeout: 120_000 });
  const played = (await score(page)).schedule;
  // A slow frame on restore can require a clock correction before the seam.
  const night = played.findLast(v=>v.part==='night' && v.index===7 && v.until>v.at);
  const dawn = played.find(v=>v.part==='day' && v.index===0 && v.at>=night.at && v.until>v.at);
  assert(Math.abs(night.until-dawn.at)<1/48000, 'Gapless dawn');
  console.log('PASS harbour, cast at zero, crossfade, pause, mute, menu, restored night and dawn loop');
}

async function checkFishingHud(dialog) {
  const scene = dialog.frameLocator('iframe');
  assert.equal(await dialog.locator('.acoustic-prototype-close').isVisible(), false);
  assert.equal(await scene.locator('#rhythm-test').count(), 0);
  assert.equal(await scene.locator('#sky-controls').isVisible(), false);
}

async function leaveByOar(page, dialog, key) {
  await checkFishingHud(dialog);
  const scene = dialog.frameLocator('iframe');
  const oar = scene.locator('#oar-target:not([inert])');
  await oar.waitFor({ timeout });
  assert.equal(await oar.getAttribute('aria-label'), 'Весло — вернуться на карту');
  if (key) await oar.press(key);
  else {
    // The animated boat never settles. Aim at the blade in the actual frame.
    const box = await oar.boundingBox();
    await page.mouse.move(box.x + box.width * .84, box.y + box.height * .5);
    assert(await oar.evaluate(el => el.matches(':hover') && getComputedStyle(el.nextElementSibling).filter !== 'none'));
    await page.mouse.down();
    await page.mouse.up();
  }
}

// Run the seven real casts without accelerating the float, then advance only the map clock.
async function firstTrip(page) {
  // A stale Studio choice must not hide spots or force night before a first cast.
  const key = 'gd.visual-v2.acoustic-fishing.v1';
  const preset = JSON.stringify({track:'ya-delayu-shag', liveSpots:false, moonAtNight:true});
  await page.addInitScript(({key,preset}) => {
    if (window === window.top) localStorage.setItem(key,preset);
  }, {key,preset});
  await resume(page, { x: 1341, y: 758, time: 0, firstCasts: 0 }, {
    basket: 'wicker', coins: 0, instrument: 'wooden-harp', moonSecured: false, ownsCloak: false,
    items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 7 }],
  });
  assert.equal(await page.evaluate(key => localStorage.getItem(key),key), preset);
  const durations = await page.evaluate(() => ['day', 'evening', 'night'].map(id =>
    document.getElementById('day-cycle-' + id).valueAsNumber));
  assert.deepEqual(durations, [135, 45, 120]);
  const dialog = page.locator('#acoustic-prototype-dialog');
  const stage = dialog.frameLocator('iframe').locator('#inlet');
  const status = () => stage.evaluate(() => window.IthacaLocation.status());
  const phase = name => stage.evaluate(async (_, name) => {
    const start = performance.now();
    while (window.IthacaLocation.status().phase !== name) {
      if (performance.now() - start > 24000) throw Error('Timed out waiting for ' + name + ' during ' + window.IthacaLocation.status().phase);
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  }, name);
  async function board() {
    await page.locator('#fishing-cast:enabled').waitFor({ timeout });
    await page.locator('#fishing-cast').press('Enter');
    await stage.waitFor({ timeout });
    await clouds(page).waitFor({ state: 'hidden', timeout });
    await phase('idle');
  }
  await board();
  assert.equal((await readSave(page)).checkpoint.time, 0);
  assert.equal((await status()).firstCasts, 0);
  for (let i = 1; i <= 7; i++) {
    await stage.press('Space');
    await page.waitForFunction(({key,i}) => JSON.parse(localStorage.getItem(key)).checkpoint.firstCasts === i,
      { key: saveKey, i }, { timeout: 5000 });
    const cast = await status();
    const planned = cast.waitSeconds + .75;
    if (i === 1) assert.equal(planned, 7);
    else assert(planned >= 12 && planned <= 14);
    assert.equal(cast.hookSeconds, i === 1 ? 3.5 : i === 2 ? 2.8 : 2.2);
    assert.equal((await readSave(page)).items[0]?.count ?? 0, 7 - i);
    await phase('bite');
    await phase('idle');
    console.log('PASS cast', i, 'bite', planned.toFixed(2), 'hook', cast.hookSeconds, 'worms', 7 - i);
    if (i === 1) {
      await leaveByOar(page, dialog, 'Space');
      await dialog.waitFor({ state: 'hidden', timeout });
      await clouds(page).waitFor({ state: 'hidden', timeout });
      assert.equal((await readSave(page)).checkpoint.firstCasts, 1);
      await board();
      assert.equal((await status()).firstCasts, 1);
    }
  }
  const empty = await readSave(page);
  assert.equal(empty.items.length, 0);
  assert.equal(empty.coins, 0);
  assert(empty.checkpoint.time > 0 && empty.checkpoint.time < 180);
  await stage.press('Space');
  assert.equal((await status()).phase, 'idle');
  await page.locator('#day-cycle-speed').selectOption('8', { force: true });
  await page.waitForFunction(() => document.getElementById('day-cycle-phase').textContent === 'Ночь', undefined, {timeout: 30000});
  await stage.evaluate(async el => {
    const start = performance.now();
    while (el.dataset.sky !== 'night') {
      if (performance.now() - start > 3000) throw Error('Sky did not change');
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  });
  console.log('PASS first clock, no free casts, counter persists on re-entry, first night after exhaustion');
}

// Leave in the evening, spend a whole night on the map, then arrive at night.
async function firstNightAway(page) {
  await resume(page, { x: 467, y: 624, time: 136, firstCasts: 1 }, { moonSecured: false });
  const dialog = page.locator('#acoustic-prototype-dialog');
  const scene = dialog.frameLocator('iframe');
  const shift = scene.locator('#boat-guide[data-key="shift"]');
  async function board(sky) {
    const button = page.locator('#fishing-cast:enabled');
    await button.waitFor({ state: 'visible', timeout });
    await button.press('Enter');
    await scene.locator('#inlet[data-sky="' + sky + '"]').waitFor({ timeout });
    await clouds(page).waitFor({ state: 'hidden', timeout });
  }
  async function leave() {
    await leaveByOar(page, dialog, 'Enter');
    await dialog.waitFor({ state: 'hidden', timeout });
    await clouds(page).waitFor({ state: 'hidden', timeout });
  }
  async function mapPhase(name, time) {
    await page.evaluate(name => document.querySelector('[data-time-phase="' + name + '"]').click(), name);
    await page.waitForFunction(({ key, time }) => JSON.parse(localStorage.getItem(key)).checkpoint.time === time,
      { key: saveKey, time }, { timeout: 6000 });
  }
  await board('evening');
  await leave();
  await mapPhase('night', 180);
  await mapPhase('day', 0);
  assert.equal((await readSave(page)).checkpoint.nightSeen, false, 'A night on the map used up the fishing hint');
  await mapPhase('night', 180);
  await board('night');
  await shift.waitFor({ timeout: 3000 });
  assert.equal((await readSave(page)).checkpoint.nightSeen, true);
  await leave();
  await board('night');
  assert.equal(await shift.isVisible(), false);
  console.log('PASS missed night on map preserves the hint, first night on deck shows it once even on re-entry');
}

// Use the regular studio timeline to visit the boundary without a three-minute wait.
async function nightTransition(page, nearDusk) {
  const spot = nearDusk ? {x: 1341, y: 758} : {x: 467, y: 624};
  await resume(page, { ...spot, time: 0, firstCasts: 0 }, {
    basket: 'wicker', coins: 0, instrument: 'wooden-harp', moonSecured: false, ownsCloak: false,
    items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 1 }],
  });
  const dialog = page.locator('#acoustic-prototype-dialog');
  const scene = dialog.frameLocator('iframe');
  const stage = scene.locator('#inlet');
  const shift = scene.locator('#boat-guide[data-key="shift"]');
  const status = () => stage.evaluate(() => window.IthacaLocation.status());
  const phase = async name => {
    await page.evaluate(name => document.querySelector('[data-time-phase="' + name + '"]').click(), name);
    await scene.locator('#inlet[data-sky="' + name + '"]').waitFor({ timeout: 5000 });
  };
  const board = async () => {
    await page.locator('#fishing-cast:enabled').waitFor({timeout});
    await page.locator('#fishing-cast').press('Enter');
    await stage.waitFor({timeout});
    await clouds(page).waitFor({state:'hidden',timeout});
  };
  await board();
  await stage.press('Shift');
  assert.equal((await status()).bowEquipped, false);
  // 161.4 or 156 s plus the first 7 s wait and a missed 3.5 s hook.
  await page.waitForFunction(() => !document.getElementById('day-cycle-timeline').disabled);
  await page.evaluate(value => {
    const input = document.getElementById('day-cycle-timeline');
    input.value = value;
    input.dispatchEvent(new Event('input'));
    document.getElementById('day-cycle-playback').click();
  }, nearDusk ? '538' : '520');
  await scene.locator('#inlet[data-sky="evening"]').waitFor({ timeout:5000 });
  await stage.press('Space');
  await scene.locator('#inlet[data-phase="bite"]').waitFor({timeout:14000});
  assert.equal(await stage.getAttribute('data-sky'), 'evening');
  await scene.locator('#inlet[data-phase="idle"]').waitFor({timeout:8000});
  if (!nearDusk) {
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).checkpoint.time > 171,saveKey,{timeout:8500});
    assert.equal(await stage.getAttribute('data-sky'), 'evening');
    assert.equal((await readSave(page)).checkpoint.nightSeen, false);
    console.log('PASS earlier depletion does not skip dusk even when the clock later reaches ten seconds');
    return;
  }
  await shift.waitFor({ timeout:2500 });
  const early = await score(page);
  const midnight = early.schedule.filter(v=>v.part==='night' && v.index===0 && v.until>v.at);
  assert.equal(midnight.length,1, 'Only the actual night cue survives the jump');
  assert(Math.abs(midnight[0].offset-.2)<1/48000);
  const dusk = early.schedule.filter(v=>v.part==='evening' && v.until>v.at).at(-1);
  assert(Math.abs(dusk.until-midnight[0].at-.06)<1/48000);
  console.log('PASS short dusk cancels the later cue, one night start at sample zero, 60 ms tail');
  const started = await status();
  assert(started.nightSeen && started.waveActive && started.swimmers > 0 && started.pendingArrivals > 0);
  assert.equal(await stage.getAttribute('data-sky'),'night');
  assert.equal((await readSave(page)).checkpoint.nightSeen,true);
  await stage.press('Shift');
  assert.equal((await status()).bowEquipped,true);
  assert.equal(await shift.isVisible(),false);
  await phase('day');
  const dawn = await status();
  assert(dawn.bowEquipped && dawn.waveActive);
  assert.equal(dawn.swimmers + dawn.pendingArrivals, started.swimmers + started.pendingArrivals);
  await stage.evaluate(async (_, n) => {
    const start = performance.now();
    while (window.IthacaLocation.status().swimmers <= n) {
      if (performance.now()-start > 8000) throw Error('Daybreak lost the rest of the wave');
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  },dawn.swimmers);
  await stage.press('Shift');
  assert.equal((await status()).bowEquipped,false);
  await stage.press('Shift');
  assert.equal((await status()).bowEquipped,true);
  await phase('evening');
  assert.equal((await status()).bowEquipped,true);
  await stage.press('Shift');
  await phase('night');
  assert.equal(await shift.isVisible(),false);
  console.log('PASS last attempt ends before the jump, one hint, continued wave and retained mode after dawn');

  await leaveByOar(page,dialog,'Enter');
  await dialog.waitFor({state:'hidden',timeout});
  await clouds(page).waitFor({state:'hidden',timeout});
  await page.locator('#harbor-menu').click();
  await page.locator('#pause-main').press('Enter');
  await menu(page).locator('#continue').waitFor({timeout});
  // Replenish the test basket and resume the same save in daylight at the other bay.
  await page.evaluate(key => {
    const save = JSON.parse(localStorage.getItem(key));
    save.items.push({id:++save.nextId, kind:'bait-worm', x:0, y:4, turns:0, count:1});
    Object.assign(save.checkpoint,{x:467,y:624,time:15});
    localStorage.setItem(key,JSON.stringify(save));
  },saveKey);
  await page.reload({waitUntil:'domcontentloaded'});
  await menu(page).locator('#continue').press('Enter');
  await mapReady(page);
  await board();
  await stage.press('Shift');
  assert.equal((await status()).bowEquipped,true);
  await stage.press('Shift');
  await phase('night');
  assert((await status()).waveActive);
  assert.equal(await shift.isVisible(),false);
  console.log('PASS night progress survives a reload and changing bays');
}

// Save only new coordinates between the two real scenes, retaining the actual cargo and purse.
async function shopGift(page) {
  const dock = {x: 1035, y: 272};
  await resume(page, { ...dock, time: 0, firstCasts: 7 }, {
    basket: 'wicker', coins: 0, instrument: 'wooden-harp', items: [], moonSecured: false, ownsCloak: false,
  });
  const shop = page.frameLocator('#ithaca-shop-dialog iframe');
  const offer = shop.locator('.offer[data-kind="bait-worm"]');
  const boat = shop.getByRole('button', { name: 'Лодка у причала — вернуться на карту' });
  async function visit() {
    await page.locator('main:not([inert]) #ithaca-shop-trigger:visible').press('Enter');
    await boat.waitFor({timeout});
    await clouds(page).waitFor({state: 'hidden',timeout});
  }
  async function leave() {
    await boat.press('Enter');
    await page.locator('#ithaca-shop-dialog').waitFor({state:'hidden',timeout});
    await clouds(page).waitFor({state:'hidden',timeout});
  }
  async function move(position) {
    await page.locator('#harbor-menu').click();
    await page.locator('#pause-main').press('Enter');
    const play = menu(page).locator('#continue');
    await play.waitFor({timeout});
    await page.evaluate(({key, position}) => {
      const current = JSON.parse(localStorage.getItem(key));
      Object.assign(current.checkpoint, position);
      localStorage.setItem(key, JSON.stringify(current));
    }, {key: saveKey,position});
    await play.press('Enter');
    await mapReady(page);
  }
  await visit();
  assert.equal(await offer.getAttribute('data-action'), 'gift');
  assert.match(await offer.getAttribute('aria-label'), /бесплатно/);
  await offer.press('Enter');
  await page.waitForFunction(key => !!JSON.parse(localStorage.getItem(key)).freeWormId, saveKey);
  const once = await readSave(page);
  assert.equal(once.items[0].id, once.freeWormId);
  assert.equal(once.items[0].count, 1);
  await offer.press('Enter');
  await shop.getByRole('button', {name:/Червь ×1, ряд/}).press('Delete');
  await leave();
  await visit();
  assert.equal(await offer.getAttribute('data-action'), 'refill');
  await leave();
  assert.deepEqual((await readSave(page)).items, once.items);
  assert.equal((await readSave(page)).coins, 0);
  await move({x:1341, y:758});
  const cachedShop = page.locator('#ithaca-shop-dialog iframe');
  const cast = page.locator('main:not([inert]) #fishing-cast:enabled:visible');
  assert.equal(await cachedShop.count(), 1);
  await cast.press('Enter');
  const dialog = page.locator('#acoustic-prototype-dialog');
  const scene = dialog.frameLocator('iframe');
  const stage = scene.locator('#inlet');
  await stage.waitFor({timeout});
  await clouds(page).waitFor({state:'hidden',timeout});
  assert.equal(await cachedShop.count(), 0, 'Fishing must release the hidden shop and its rendering resources');
  assert.equal(await stage.evaluate(() => window.IthacaLocation.status().state.freeWormId), once.freeWormId);
  await stage.press('Space');
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).items.length===0, saveKey);
  await scene.locator('#no-bait').waitFor({timeout});
  assert.match(await scene.locator('#no-bait').textContent(), /БЕСПЛАТНО/);
  assert.equal((await readSave(page)).freeWormId, undefined);
  await leaveByOar(page, dialog);
  await dialog.waitFor({state:'hidden', timeout});
  await clouds(page).waitFor({state:'hidden',timeout});
  assert.equal(await page.locator('#fishing-cast-hint').isVisible(), false);
  await cast.press('Enter');
  await scene.locator('#no-bait').waitFor({timeout});
  assert.match(await scene.locator('#no-bait').textContent(), /БЕСПЛАТНО/);
  await clouds(page).waitFor({state:'hidden',timeout});
  await scene.locator('#oar-target.oar-return-hint:not([inert])').waitFor({timeout});
  assert.equal(await scene.locator('.oar-return-glint').evaluate(el => getComputedStyle(el).animationName), 'none');
  await stage.press('Space');
  assert.equal(await stage.getAttribute('data-phase'), 'idle');
  await leaveByOar(page, dialog, 'Enter');
  await dialog.waitFor({state:'hidden', timeout});
  await clouds(page).waitFor({state:'hidden',timeout});
  await move(dock);
  await visit();
  assert.equal(await offer.getAttribute('data-action'), 'gift');
  await offer.click();
  await page.waitForFunction(key => !!JSON.parse(localStorage.getItem(key)).freeWormId, saveKey);
  await leave();
  const next = await readSave(page);
  assert.equal(next.coins, 0);
  assert.equal(next.items.length, 1);
  assert.equal(next.items[0].count, 1);
  assert(next.freeWormId > once.freeWormId);
  console.log('PASS single free worm, no sale, no duplicate, re-entry, missed cast, second shop visit');
}

async function fishing(page, location, checkpoint) {
  await page.addInitScript(() => performance.setResourceTimingBufferSize(1500));
  await resume(page, checkpoint);
  const before = await readSave(page);
  assert.equal(await page.locator('#ithaca-shop-trigger').isVisible(), false);
  await page.locator('#fishing-cast').waitFor({ timeout });
  await checkPlayerMap(page);
  assert.equal(await page.locator('#fishing-cast span').innerText(), 'НАЧАТЬ РЫБАЛКУ');
  if (process.env.GG_QA_SHOTS) await page.screenshot({path: process.env.GG_QA_SHOTS + '/spot-' + location + '.png'});
  const beforeFishing = await musicTime(page);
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
  assert.equal(await scene.locator('#bay-house').count(), location === 'trident' ? 1 : 0);
  assert.equal(await scene.locator('#wreck-trireme').count(), location === 'shipwreck' ? 1 : 0);
  const scenePaths = await page.evaluate(() => performance.getEntriesByType('resource')
    .map(e => new URL(e.name).pathname).filter(path => /\/(trident|shipwreck|engine)-[0-9a-f]{16}\.json$/.test(path)));
  assert.deepEqual(scenePaths.map(path => path.split('/').pop().split('-')[0]).sort(), ['engine', location]);
  assert((await musicTime(page)) > beforeFishing);
  await checkFishingHud(dialog);
  if (location === 'shipwreck') {
    assert.equal(await stage.getAttribute('data-sky'), 'night');
    await page.waitForFunction(({ key, time }) => JSON.parse(localStorage.getItem(key)).checkpoint.time > time,
      { key: saveKey, time: before.checkpoint.time });
    const restart = dialog.locator('.abyss-restart:enabled');
    await restart.waitFor({ state: 'visible', timeout });
    assert.equal(await restart.innerText(), 'Новая игра');
    assert.equal(await frame.count(), 0);
    await restart.click();
    await dialog.waitFor({ state: 'hidden', timeout });
    await clouds(page).waitFor({ state: 'hidden', timeout });
    const after = await readSave(page);
    assert.equal(after.basket, 'wicker');
    assert.equal(after.coins, 0);
    assert.equal(after.instrument, 'wooden-harp');
    assert.equal(after.ownsCloak, false);
    assert.equal(after.moonSecured, false);
    assert.deepEqual(after.items, [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 9 }]);
    assert.equal(after.nextId, 1);
    assert.equal(after.freeWormId, undefined);
    assert.equal(after.activeBait, 'bait-worm');
    assert.equal(after.checkpoint.firstCasts, 0);
    assert.equal(after.checkpoint.nightSeen, false);
    assert.equal(after.checkpoint.time, 0);
    assert(Math.hypot(after.checkpoint.x - 117, after.checkpoint.y - 103) < 1);
    assert.equal(await page.locator('#fish-counter').getAttribute('data-moon'), 'empty');
    assert.equal(await page.locator('#game-intro').isVisible(), false);
    await musicTime(page, 'harbour');
    assert.equal((await readSave(page)).checkpoint.time, 0);
    console.log('PASS shipwreck routing, natural death, restart button, new voyage at dawn with nine worms and harbour music');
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
    await leaveByOar(page, dialog);
    await dialog.waitFor({ state: 'hidden', timeout });
    await clouds(page).waitFor({ state: 'hidden' });
    assert.equal((await readSave(page)).items[0].count, 2);
    assert.equal((await readSave(page)).items[0].kind, 'bait-worm');
    await page.locator('#fishing-cast').waitFor({ timeout });
    await page.locator('#fishing-cast').click();
    await stage.waitFor({ timeout });
    await clouds(page).waitFor({ state: 'hidden', timeout });
    // The host focuses the new iframe after the transition. On slow GPUs the
    // inlet can already be visible while the pause action is still disabled.
    await page.waitForFunction(() => document.activeElement === document.querySelector('#acoustic-prototype-dialog iframe')
      && !document.querySelector('#harbor-menu').hidden, undefined, {timeout});
    await stage.press('KeyP');
    await page.locator('#pause-menu').waitFor({ timeout });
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
    const firstTripCase = [{viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'}, firstTrip];
    const giftCase = [{viewport: {width: 1920, height: 1080}, reducedMotion: 'reduce'}, shopGift];
    const nightCases = [
      [{viewport:{width:1920,height:1080},reducedMotion:'reduce'}, firstNightAway],
      [{viewport:{width:1440,height:900},reducedMotion:'reduce'}, page => nightTransition(page,true)],
      [{viewport:{width:1920,height:1080},reducedMotion:'reduce'}, page => nightTransition(page,false)],
    ];
    const cases = process.env.GG_QA_NIGHT ? nightCases : process.env.GG_QA_GIFT ? [giftCase] : process.env.GG_QA_FIRST_TRIP ? [firstTripCase] : [
      [{ viewport: { width: 1440, height: 900 } }, freshGame],
      [{ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' }, musicCycle],
      [{ viewport: process.env.GG_QA_DESKTOP ? { width: 1440, height: 900 } : { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: !process.env.GG_QA_DESKTOP },
        page => fishing(page, 'trident', { x: 1341, y: 758, time: 140 })],
      [{ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' },
        page => fishing(page, 'shipwreck', { x: 467, y: 624, time: 181 })],
    ];
    for (const [options, test] of cases) {
      const page = await browser.newPage(options);
      await page.addInitScript(installMusicProbe);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
      const traces = process.env.GG_QA_TRACES;
      if (traces) await page.context().tracing.start({screenshots:true, snapshots:true});
      try {
        await test(page);
        assert.deepEqual(errors, []);
        if (traces) await page.context().tracing.stop();
      } catch (error) {
        if (traces) await page.context().tracing.stop({path:traces+'/game-flow.zip'});
        throw error;
      }
      await page.close();
    }
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
