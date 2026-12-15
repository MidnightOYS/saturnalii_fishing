// Run against npm run preview after npm run build, with Playwright available.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { seedSaveOnFirstLoad, gotoGame } = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4173/visual-v2.html';

async function fillsViewport(locator, { width, height }) {
  const box = await locator.boundingBox();
  assert(box, 'Expected a visible screen');
  assert(Math.abs(box.x) <= 1 && Math.abs(box.y) <= 1 &&
    Math.abs(box.width - width) <= 1 && Math.abs(box.height - height) <= 1,
  `Expected viewport coverage, got ${JSON.stringify(box)}`);
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH,
    args: ['--use-angle=' + (process.env.GG_QA_ANGLE || 'swiftshader'), '--enable-unsafe-swiftshader'],
  });
  try {
    const views = process.env.GG_QA_DESKTOP ? [{width:1920,height:1080}, {width:1440,height:900}]
      : [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }];
    for (const viewport of views) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce', hasTouch: viewport.width < 600 });
      await seedSaveOnFirstLoad(page);
      await gotoGame(page, url, { waitUntil: 'domcontentloaded' });
      const trigger = page.locator('#ithaca-shop-trigger');
      await trigger.waitFor({ timeout: 60_000 });
      await trigger.press('Enter');
      const shopDialog = page.locator('#ithaca-shop-dialog');
      const shopFrame = shopDialog.locator('iframe');
      await shopFrame.waitFor({ timeout: 65_000 });
      const shop = shopFrame.contentFrame();
      const leave = shop.getByRole('button', { name: 'Лодка у причала — вернуться на карту' });
      await fillsViewport(shopDialog, viewport);
      await fillsViewport(shopFrame, viewport);
      assert.equal(await shopDialog.locator('button:visible').count(), 0, 'No additional exit above the shop');
      await leave.waitFor({ timeout: 65_000 });
      assert.equal(await shop.locator('#leave').count(), 0);
      await page.locator('#scene-transition').waitFor({state:'hidden'});
      // Reduced motion still leaves a visible return cue; ordinary motion breathes.
      const rim = shop.locator('#bow');
      await shop.locator('#bow-target:enabled').waitFor();
      assert.notEqual(await rim.evaluate(el => getComputedStyle(el).filter), 'none');
      assert.equal(await rim.evaluate(el => getComputedStyle(el).animationName), 'none');
      await page.emulateMedia({reducedMotion:'no-preference'});
      assert.equal(await rim.evaluate(el => getComputedStyle(el).animationName), 'bow-return-glow');
      await page.emulateMedia({reducedMotion:'reduce'});

      if (viewport.width < viewport.height) {
        const scroll = shop.locator('#shop-scroll');
        const canPan = await scroll.evaluate(el => {
          const before = el.scrollLeft;
          el.scrollLeft = el.scrollWidth;
          return el.scrollLeft > before;
        });
        assert(canPan, 'Portrait artwork scrolls horizontally');
        await scroll.evaluate(el => { el.scrollLeft = 0; });
      }
      await shop.getByRole('tab').first().press('Escape');
      const pause = page.locator('#pause-menu');
      await pause.waitFor();
      assert(await shopDialog.isVisible(), 'Escape keeps the shop open below the pause menu');
      await page.locator('#harbor-menu').click();
      await pause.waitFor({state:'hidden'});
      await leave.press('Enter');
      await shopDialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.id === 'ithaca-shop-trigger');
      assert.equal(await trigger.evaluate(el => getComputedStyle(el).outlineStyle), 'none');
      if (process.env.GG_QA_SHOTS) {
        const {x,y,width,height} = await trigger.boundingBox();
        await page.screenshot({path:process.env.GG_QA_SHOTS + '/back-at-dock-' + viewport.width + '.png',
          clip:{x:x-80,y:y-30,width:width+160,height:height+135}});
      }

      await page.locator('#settings-toggle').click();
      await page.locator('#s-tab-acoustic-fishing').click();
      const play = page.getByRole('button', { name: 'Сыграть', exact: true });
      if (!(await play.isVisible())) await page.getByText('Тренировка и партитуры', { exact: true }).click();
      await play.click();
      const fishing = page.locator('#acoustic-prototype-dialog iframe');
      await fishing.waitFor({ timeout: 65_000 });
      const scene = fishing.contentFrame();
      await scene.locator('#inlet[aria-busy="false"]').waitFor({ timeout: 65_000 });
      await fillsViewport(fishing, viewport);
      await fillsViewport(scene.locator('#sea-window'), viewport);
      const stage = await scene.locator('#inlet').boundingBox();
      assert(Math.abs(stage.y) <= 1 && Math.abs(stage.height - viewport.height) <= 1,
        'The fishing artwork reaches both vertical edges');
      console.log(`Shop and fishing fill ${viewport.width}×${viewport.height}`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
