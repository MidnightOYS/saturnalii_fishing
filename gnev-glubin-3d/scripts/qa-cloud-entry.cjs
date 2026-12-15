// Fault injection on loopback only. Exercise the real cover, not reduced motion.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const {seedSaveOnFirstLoad, gotoGame} = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4174/';
assert.equal(new URL(url).hostname, '127.0.0.1');

async function visit(browser, bay) {
  const page = await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'no-preference'});
  page.setDefaultTimeout(75000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let release, requests = 0;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    await seedSaveOnFirstLoad(page);
    await page.addInitScript(bay => {
      Object.defineProperty(navigator,'connection',{value:{saveData:true}});
      if (bay && window === window.top) {
        const key = 'gd.visual-v2.ithaca-shop.v1';
        const checkpoint = {x:467,y:624,time:0,firstCasts:0};
        localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),checkpoint}));
      }
    },bay);
    const file = bay ? '**/shipwreck-*.json' : '**/stoa-frame.webp';
    await page.route(file, async route => {
      requests++;
      if (bay && requests === 1) return route.abort();
      await gate;
      if (bay && requests <= 3) return route.fulfill({status:503,body:''});
      if (bay && requests === 4) return route.fulfill({status:200,body:'truncated'});
      return route.continue();
    });
    await gotoGame(page,url,{waitUntil:'domcontentloaded'});
    const prompt = page.locator(bay ? '#fishing-cast:enabled' : '#ithaca-shop-trigger');
    await prompt.waitFor();
    await page.waitForFunction(()=>document.querySelector('#scene-transition').dataset.art==='ready');
    const first = page.waitForRequest(file);
    await page.locator('#map').press('Space');
    await first;
    const clouds = page.locator('#scene-transition');
    await page.locator(bay ? '#acoustic-prototype-dialog[open]' : '#ithaca-shop-dialog[open]').waitFor();
    await page.waitForTimeout(1400);
    assert(await clouds.isVisible());
    assert.equal(await clouds.getAttribute('data-mode'),'art');
    assert.equal(await clouds.locator('.horizon').evaluate(el=>getComputedStyle(el).opacity),'1');
    assert.equal(await page.locator('.ithaca-shop-loading,.ithaca-shop-error,.acoustic-prototype-error').count(),0);
    assert.equal(await page.getByText('Вернуться на карту',{exact:true}).count(),0);
    if (process.env.GG_CLOUD_SHOTS) await page.screenshot({path:process.env.GG_CLOUD_SHOTS+'/'+(bay?'bay':'shop')+'-cloud.png'});
    release();
    await clouds.waitFor({state:'hidden'});
    if (bay) {
      await prompt.waitFor();
      assert.equal(requests,3);
      assert.match(await prompt.innerText(),/ПОВТОРИТЬ/);
      const canvas = prompt.locator('kbd canvas');
      assert(await canvas.isVisible());
      const a = await canvas.evaluate(el=>el.toDataURL());
      await page.waitForTimeout(220);
      assert.notEqual(await canvas.evaluate(el=>el.toDataURL()),a);
      if (process.env.GG_CLOUD_SHOTS) await page.screenshot({path:process.env.GG_CLOUD_SHOTS+'/retry-space.png'});
      await page.locator('#map').press('Space');
      const inlet = page.frameLocator('#acoustic-prototype-dialog iframe').locator('#inlet');
      await inlet.waitFor();
      await clouds.waitFor({state:'hidden'});
      assert.equal(requests,5);
      assert(await inlet.evaluate(()=>document.querySelector('#sea-plates').classList.contains('wreck-bay')));
      console.log('PASS dropped request, bounded retry, gleaming Space on map, transparent retry of a truncated bay file');
    } else {
      const boat = page.frameLocator('#ithaca-shop-dialog iframe').locator('#bow-target:enabled');
      assert(await boat.isVisible());
      assert.equal(requests,1);
      await boat.press('Enter');
      await page.locator('#ithaca-shop-dialog').waitFor({state:'hidden'});
      await clouds.waitFor({state:'hidden'});
      await prompt.waitFor();
      console.log('PASS opaque illustrated clouds on a cold slow shop, interactive shop and return');
    }
    assert.deepEqual(errors,[]);
  } finally { release(); await page.close(); }
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH,
    args:['--use-angle='+(process.env.GG_QA_ANGLE || 'swiftshader'),'--enable-unsafe-swiftshader']});
  try { await visit(browser,false); await visit(browser,true); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
