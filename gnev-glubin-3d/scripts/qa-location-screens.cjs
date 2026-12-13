// Run against npm run preview after npm run build, with Playwright available.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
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
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce', hasTouch: viewport.width < 600 });
      await page.addInitScript(() => {
        if (window === window.top) localStorage.setItem('gd.visual-v2.intro.v1', '1');
      });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const trigger = page.locator('#ithaca-shop-trigger');
      await trigger.waitFor({ timeout: 60_000 });
      await trigger.press('Enter');
      const shopDialog = page.locator('#ithaca-shop-dialog');
      const shopFrame = shopDialog.locator('iframe');
      await shopFrame.waitFor({ timeout: 65_000 });
      const shop = shopFrame.contentFrame();
      const leave = shop.getByRole('button', { name: 'Покинуть лавку' });
      await fillsViewport(shopDialog, viewport);
      await fillsViewport(shopFrame, viewport);
      assert.equal(await shopDialog.locator('button:visible').count(), 0, 'No additional exit above the shop');
      const exitBox = await leave.boundingBox();
      assert(exitBox.y > viewport.height * .7 && exitBox.y + exitBox.height <= viewport.height);
      if (viewport.width < viewport.height) {
        const scroll = shop.locator('#shop-scroll');
        const canPan = await scroll.evaluate(el => {
          const before = el.scrollLeft;
          el.scrollLeft = el.scrollWidth;
          return el.scrollLeft > before;
        });
        assert(canPan, 'Portrait artwork scrolls horizontally');
        assert.deepEqual(await leave.boundingBox(), exitBox, 'The exit stays at the bottom while panning');
      }
      await shop.getByRole('tab').first().press('Escape');
      assert(await shopDialog.isVisible(), 'Escape keeps the shop open');
      await leave.press('Enter');
      await shopDialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.id === 'ithaca-shop-trigger');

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
