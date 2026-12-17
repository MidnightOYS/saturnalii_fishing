// Run alongside qa-game-flow with Visual V2 running on the local server.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { seedSaveOnFirstLoad, gotoGame } = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4173/visual-v2.html';
const saveKey = 'gd.visual-v2.ithaca-shop.v1';

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH,
    args: ['--use-angle=' + (process.env.GG_QA_ANGLE || 'swiftshader'), '--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    // Record actual playback in this isolated browser. Preload requests alone
    // do not prove that the correct interactions play the right recordings.
    await page.addInitScript(() => {
      if (window !== window.top && !location.pathname.endsWith('/ithaca-menu/index.html')) return;
      if (window === window.top) {
        // Old local settings should keep the tuning but opt out of map decoration.
        localStorage.setItem('gnev-glubin-visual-v2-fishing-spots-v1', JSON.stringify({ enabled: true, edgeSpeed: 155 }));
        localStorage.setItem('gnev-glubin.visual-v2.fauna.v1', JSON.stringify({ version: 1, global: { enabled: true, opacity: 65 }, effects: {} }));
      }
      window.stoneSounds = [];
      window.steelSounds = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (...args) {
        const playback = play.apply(this, args);
        const sample = this.src.match(/\/(stone-brush|stone-press|brush|press)\.wav/);
        if (sample) playback.then(() => window.stoneSounds.push(sample[1]), () => {});
        const steel = this.src.match(/\/steel-(hover|open|close)\.wav/);
        if (steel) playback.then(() => window.steelSounds.push(steel[1]), () => {});
        return playback;
      };
    });
    await seedSaveOnFirstLoad(page);
    await gotoGame(page, url, {waitUntil:'domcontentloaded'});
    const trigger = page.locator('#harbor-menu');
    const shop = page.locator('#ithaca-shop-trigger');
    const panel = page.locator('#pause-menu');
    const map = page.locator('#map');
    const shot = async name => {
      if (process.env.GG_QA_SHOTS) await page.screenshot({path: process.env.GG_QA_SHOTS + '/' + name + '.png'});
    };
    await shop.waitFor();
    assert.equal(await shop.locator('kbd').textContent(), 'ПРОБЕЛ');
    const noRing = async locator => {
      await locator.focus();
      assert.equal(await locator.evaluate(el => getComputedStyle(el).outlineStyle), 'none');
    };
    await noRing(shop);
    await map.focus();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('#fish-enabled').isChecked(), false);
    assert.equal(await page.locator('#fauna-settings input[id$="-global-enabled"]').isChecked(), false);
    assert.equal(await page.locator('#fish-edgeSpeed').inputValue(), '155');
    assert.equal(await page.locator('#fauna-settings input[id$="-global-opacity"]').inputValue(), '65');
    await shot('harbor-dock');
    const studio = process.env.VITE_STUDIO === '1';
    if (!studio) assert.equal(await page.locator('#map-zoom').inputValue(), '213');
    // Simulate replacing a style sheet while pause is closed, with its font still loading.
    await page.waitForSelector('.pause-card.carved', { state: 'attached' });
    let releaseFont;
    const gate = new Promise(resolve => { releaseFont = resolve; });
    await page.route('**/font.otf?pause-font-qa', async route => { await gate; await route.continue(); });
    await page.evaluate(() => {
      for (const sheet of document.styleSheets) {
        const pos = Array.from(sheet.cssRules).findIndex(rule =>
          rule instanceof CSSFontFaceRule && rule.cssText.includes('Caesar Dressing Cyrillic'));
        if (pos < 0) continue;
        sheet.deleteRule(pos);
        const url = new URL('ithaca-menu/font.otf?pause-font-qa', document.baseURI);
        sheet.insertRule('@font-face{font-family:"Caesar Dressing Cyrillic";src:url("' + url + '");font-display:swap;}', pos);
        return;
      }
      throw Error('Missing Caesar Dressing Cyrillic');
    });
    try {
      await trigger.click();
      await panel.waitFor();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await panel.locator('#pause-resume canvas').count(), 0, 'Do not engrave the fallback font');
    } finally { releaseFont(); }
    await page.evaluate(() => document.fonts.ready);
    const checkpoint = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).checkpoint, saveKey);
    const before = await checkpoint();
    const card = page.locator('.pause-card.carved');
    await card.locator('button.etched').first().waitFor();
    assert.equal(await card.locator('button.etched').count(), 5);
    for (const id of ['pause-resume','pause-bestiary','pause-main']) {
      const font = await card.locator('#' + id + ' canvas').first().evaluate(c => c.getContext('2d').font);
      assert.match(font, /Caesar Dressing Cyrillic/);
    }
    console.log('PASS Cyrillic engraving after a delayed stylesheet font');
    assert.deepEqual(await card.locator('.pause-stone').evaluate(img=>[img.naturalWidth,img.naturalHeight]),[1032,1080]);
    const detail = async name => {
      if (process.env.GG_QA_SHOTS) {
        const {x,y,width,height} = await card.boundingBox();
        await page.screenshot({clip:{x:x-32,y:y-32,width:width+64,height:height+64},path:process.env.GG_QA_SHOTS + '/' + name + '.png'});
      }
    };
    for (const [width,height] of [[1920,1080],[1440,900]]) {
      await page.setViewportSize({width,height});
      const box = await card.boundingBox();
      assert.deepEqual(await trigger.boundingBox(), {x:24, y:24, width:60, height:60});
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
      assert(box.x > 0 && box.y > 0 && box.x + box.width <= width && box.y + box.height <= height);
      assert(box.x > 100 || box.y > 100);
      assert.equal(await card.evaluate(node => node.scrollWidth <= node.clientWidth), true);
      const icons = await card.locator('button img:visible').evaluateAll(imgs => imgs.map(i => [i.naturalWidth, i.naturalHeight, i.getBoundingClientRect().width]));
      assert.equal(icons.length, 2);
      for (const [w,h,size] of icons) assert(w === 60 && h === 60 && size > 0);
      if (width === 1920) {
        assert(Math.abs(box.width - 516) < 1 && Math.abs(box.height - 540) < 1);
        assert.equal(icons[0][2],60);
        const first = await card.locator('button img:visible').first().boundingBox();
        const last = await card.locator('button img:visible').last().boundingBox();
        assert(Math.abs(last.x - first.x - 120) < 1);
        assert(Math.abs(first.y - box.y - 410) < 1);
      }
      await shot('pause-' + width);
      await panel.locator('[data-channel="sound"]').hover();
      await detail('vase-' + width);
      await page.mouse.move(10, 10);
      await panel.locator('#pause-sound-volume').waitFor({state:'hidden'});
      await detail('stone-' + width);
      console.log('PASS pause panel, trigger, both icons', width, height, box);
    }
    assert(await page.locator('#pause-bestiary').isDisabled());
    const resume = panel.getByRole('button', {name:'Продолжить', exact:true});
    await resume.press('Tab');
    assert(await page.locator('#pause-hint').isVisible());
    for (const name of ['sound','music']) {
      const button = panel.locator('[data-channel="' + name + '"]');
      await button.hover();
      const slider = panel.locator('#pause-' + name + '-volume');
      await slider.waitFor();
      const vessel = await slider.boundingBox();
      const icon = await button.boundingBox();
      assert(name === 'sound' ? vessel.x + vessel.width <= icon.x : vessel.x >= icon.x + icon.width);
      assert(vessel.y < icon.y && vessel.y + vessel.height > icon.y + icon.height);
      const frame = button.locator('..').locator('.amphora');
      assert.deepEqual(await frame.evaluate(img => [img.naturalWidth, img.naturalHeight]), [304,464]);
      const initial = Number(await slider.inputValue());
      const glass = () => button.locator('..').locator('.track canvas').evaluate(canvas =>
        canvas.getContext('2d').getImageData(canvas.width/2, canvas.height*.3, 1, 1).data[3]);
      const resting = await glass();
      assert(resting > 45 && resting < 86, 'Translucent glass against marble: ' + resting);
      await detail('vase-rest-' + name);
      await slider.hover();
      assert(await glass() >= resting, 'The glass tints when active');
      await detail('vase-hover-' + name);
      await page.mouse.wheel(0, 100);
      await page.waitForFunction(({id,value}) => document.getElementById(id).valueAsNumber === value,
        {id:'pause-' + name + '-volume', value:initial-5});
      await detail('stone-' + name);
      await page.mouse.move(vessel.x+vessel.width/2, vessel.y+vessel.height*.3);
      await page.mouse.down();
      await page.mouse.move(vessel.x+vessel.width/2, vessel.y+vessel.height*.6);
      const moving = await glass();
      assert(moving >= resting);
      await detail('vase-drag-' + name);
      await page.mouse.up();
      await page.mouse.move(10,10);
      await page.waitForTimeout(420);
      assert.equal(await glass(), resting);
      await detail('vase-released-' + name);
      console.log('PASS glass alpha (idle, drag, release)', name, resting, moving, await glass());
      await slider.press('ArrowRight');
      const adjusted = await slider.inputValue();
      assert(Math.abs(Number(adjusted) - 35) <= 2);
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'),'false');
      assert(await button.locator('.muted canvas').first().isVisible());
      assert(!await button.locator('.enabled canvas').first().isVisible());
      await button.press('Enter');
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.equal(await slider.inputValue(), adjusted);
      const main = page.frameLocator('iframe[title="Главное меню"]');
      // Audio state crosses the iframe via postMessage.
      await main.locator('#' + name + '-volume[aria-valuetext="' + adjusted + '%"]').waitFor({state:'attached'});
    }
    await page.waitForFunction(() => window.stoneSounds.includes('stone-brush') && window.stoneSounds.includes('stone-press'));
    console.log('PASS gold stone, hover and click playback, both volume vessels, keyboard and drag');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(1650);
    assert.deepEqual(await checkpoint(),before);
    await resume.press('Enter');
    await panel.waitFor({state:'hidden'});
    await page.waitForFunction(() => document.querySelector('#scene').width === 1440);
    for (const phase of ['evening','night','day']) {
      await page.locator('[data-time-phase="' + phase + '"]').evaluate(el => el.click());
      await page.waitForFunction(phase=>document.getElementById('scene').dataset.phase===phase,phase);
      await trigger.click();
      await card.waitFor();
      assert.equal(await card.evaluate(node => node.style.getPropertyValue('--moon')), phase === 'night' ? '1' : '0');
      await panel.locator('#pause-main').hover();
      await detail('stone-' + phase);
      await page.keyboard.press('Escape');
      await panel.waitFor({state:'hidden'});
    }
    await page.evaluate(() => { window.steelSounds.length = 0; });
    await trigger.hover();
    await page.waitForFunction(() => window.steelSounds.includes('hover'));
    await trigger.click();
    await page.waitForFunction(() => window.steelSounds.includes('open'));
    await trigger.click();
    await page.waitForFunction(() => window.steelSounds.includes('close'));
    assert.deepEqual(await page.evaluate(() => window.steelSounds), ['hover', 'open', 'close']);
    const original = await shop.boundingBox();
    await page.mouse.move(770, 510);
    await page.mouse.wheel(0, -320);
    if (studio) {
      await page.waitForFunction(x => Math.abs(document.querySelector('#ithaca-shop-trigger').getBoundingClientRect().x - x) > 2, original.x);
    } else assert.equal((await shop.boundingBox()).x, original.x);
    assert.equal((await shop.boundingBox()).width, original.width);
    await shot('harbor-zoom');
    await map.focus();
    await page.keyboard.down('s');
    try { await shop.waitFor({state:'hidden',timeout:12000}); } finally { await page.keyboard.up('s'); }
    await map.press('Space');
    assert(!await page.locator('#ithaca-shop-dialog').isVisible());
    assert(!await page.locator('#acoustic-prototype-dialog').isVisible());
    await page.locator('#reset-boat').evaluate(el => el.click());
    await shop.waitFor({ timeout: 10000 });
    await shop.click();
    const iframe = page.frameLocator('#ithaca-shop-dialog iframe');
    const leave = iframe.getByRole('button',{name:'Лодка у причала — вернуться на карту'});
    await leave.waitFor({ timeout: 65000 });
    await page.locator('#scene-transition').waitFor({state:'hidden'});
    await leave.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await shot('shop-open');
    await noRing(leave);
    await leave.press('Escape');
    await panel.waitFor();
    await panel.locator('[data-channel="sound"]').hover();
    await shot('pause-shop');
    await resume.click();
    await panel.waitFor({state:'hidden'});
    assert(await leave.isVisible());
    await leave.press('Escape');
    await panel.waitFor();
    await page.locator('#pause-main').click();
    const menu = page.frameLocator('iframe[title="Главное меню"]');
    await menu.locator('#continue').waitFor({timeout:30000});
    assert(!await page.locator('#ithaca-shop-dialog').isVisible());
    assert.equal((await page.evaluate(key=>JSON.parse(localStorage.getItem(key)), saveKey)).items[0].kind, 'bait-worm');
    await noRing(menu.locator('#continue'));
    await menu.locator('#team').hover();
    await menu.locator('#team').click();
    const handle = menu.locator('#credits a').first();
    await handle.hover();
    const hand = await handle.evaluate(el => getComputedStyle(el).cursor);
    assert.match(hand, /ithaca-menu\/hand\.png/);
    assert.equal(hand, await menu.locator('#credits-close').evaluate(el => getComputedStyle(el).cursor));
    await menu.locator('#credits-close').click();
    await menu.locator('#music button').hover();
    assert.deepEqual(await menu.locator('#music .amphora').evaluate(img=>[img.naturalWidth,img.naturalHeight]),[720,1100]);
    await shot('original-mixer');
    const sounds = await menu.locator('#music').evaluate(() => window.stoneSounds);
    assert(sounds.includes('brush'));
    assert(!sounds.includes('press'));
    console.log('PASS main menu hover sound without click');
    const vessel = menu.locator('#music-volume');
    const cursor = () => vessel.evaluate(el => getComputedStyle(el).cursor);
    await vessel.hover();
    assert.match(await cursor(), /cursor-grab\.png/);
    await page.mouse.down();
    try {
      await page.mouse.move(20, 20);
      assert.match(await cursor(), /cursor-grip\.png/);
    } finally { await page.mouse.up(); }
    assert.match(await cursor(), /cursor-grab\.png/);
    await menu.locator('#music button').hover();
    await vessel.press('End');
    await menu.locator('#continue').press('Enter');
    await page.locator('#scene-transition').waitFor({state:'hidden',timeout:30000});
    await trigger.click();
    assert.equal(await panel.locator('#pause-music-volume').inputValue(), '100');
    assert.deepEqual(errors,[]);
    console.log('PASS paused time, toggles, proximity, empty water, dock and return to menu');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
