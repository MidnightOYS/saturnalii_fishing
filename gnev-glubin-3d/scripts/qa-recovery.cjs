// Fault injection only in fresh Playwright profiles against loopback.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const {seedSaveOnFirstLoad,continueGame} = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:4173/';
assert.equal(new URL(url).hostname,'127.0.0.1');
const key = 'gd.visual-v2.ithaca-shop.v1';
const options = {viewport:{width:1440,height:900},reducedMotion:'reduce'};

async function checkOpeningCache(browser) {
  const page = await browser.newPage({viewport: options.viewport});
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', {
    value: {effectiveType:'4g', downlink:20}
  }));
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 }));
  const files = [];
  page.on('request', request => {
    const movie = new URL(request.url());
    if (movie.protocol === 'http:' && movie.pathname.endsWith('.mp4')) files.push(movie.pathname);
  });
  const button = page.frameLocator('iframe[title="Главное меню"]').locator('#new-game');
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await button.waitFor();
  assert.deepEqual(files.sort(), ['/ithaca-menu/team/team-cove-1080.mp4', '/ithaca-menu/tide-1080.mp4', '/visual-v2/acoustic-fishing/signal-v3-1080.mp4', '/visual-v2/intro/prologue.mp4']);
  const cacheReady = () => page.waitForFunction(async () =>
    (await (await caches.open('ithaca-opening-v1')).keys()).length === 4, null, {polling:100});
  await cacheReady();
  const film = page.locator('#intro-film');
  assert(await film.evaluate(v => v.videoHeight === 1080 && v.readyState >= 2 &&
    Math.abs(v.duration - 2213 / 24) < .05 && v.paused && v.currentTime === 0));
  files.length = 0;
  await page.reload({waitUntil:'domcontentloaded'});
  await button.waitFor();
  assert.deepEqual(files, [], 'All four movies should survive reload');
  await page.evaluate(async () => {
    const cache = await caches.open('ithaca-opening-v1');
    const key = (await cache.keys()).find(entry => entry.url.includes('prologue.mp4'));
    await cache.put(key, new Response('broken', {headers:{'Content-Type':'video/mp4'}}));
  });
  await page.reload({waitUntil:'domcontentloaded'});
  await button.waitFor();
  assert.deepEqual(files, ['/visual-v2/intro/prologue.mp4'], 'Replace just the broken movie');
  assert(await page.locator('#intro-film').evaluate(v => v.readyState >= 2 && v.paused && v.currentTime === 0));
  await page.close();
  console.log('PASS warm launch and individual movie recovery');
}

async function checkOpeningFallback(browser) {
  const page = await browser.newPage({viewport: {width: 1536, height: 864}, deviceScaleFactor: 2});
  const movies = [];
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', {value: {effectiveType:'4g', downlink:30}});
    Object.defineProperty(navigator, 'deviceMemory', {value: 8});
    Object.defineProperty(navigator, 'hardwareConcurrency', {value: 8});
  });
  page.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (path.endsWith('.mp4')) movies.push(path.split('/').pop());
  });
  await page.route(/\/(tide-1080|prologue)\.mp4\?/, r => r.abort());
  await page.goto(url, {waitUntil:'domcontentloaded'});
  const menu = page.frameLocator('iframe[title="Главное меню"]');
  await menu.locator('#new-game').waitFor();
  assert.equal(await menu.locator('#tide').getAttribute('src'), null);
  assert.equal(await page.locator('#intro-film').evaluate(v => v.videoHeight), 720);
  assert(!movies.some(f => /4k|1440|2160/.test(f)));
  assert.equal(movies.filter(f => f === 'prologue-720.mp4').length, 1);
  assert.equal(movies.filter(f => f === 'team-cove-1080.mp4').length, 1);
  assert.equal(movies.filter(f => f === 'tide-1080.mp4').length, 2);
  await menu.locator('#new-game').press('Enter');
  await page.waitForFunction(() => document.querySelector('#intro-film').currentTime > .1);
  await page.close();
  console.log('PASS failed backdrop uses poster, failed prologue steps down on a high-density display');
}

async function checkDirectPlayback(browser) {
  const page = await browser.newPage({viewport: options.viewport});
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = source => create(source instanceof Blob && source.type === 'video/mp4'
      ? new Blob(['invalid'], {type: 'video/mp4'}) : source);
  });
  await page.goto(url, {waitUntil:'domcontentloaded'});
  const menu = page.frameLocator('iframe[title="Главное меню"]');
  await menu.locator('#new-game').waitFor();
  const tide = menu.locator('#tide');
  assert.equal(await tide.evaluate(v => new URL(v.src).pathname), '/ithaca-menu/tide-1080.mp4');
  assert(await tide.evaluate(v => v.readyState >= 2 && v.videoWidth === 1920));
  const film = page.locator('#intro-film');
  assert(await film.evaluate(v => v.readyState >= 2 && v.paused && v.currentTime === 0 &&
    new URL(v.src).pathname.startsWith('/visual-v2/intro/prologue')));
  await page.close();
  console.log('PASS direct MP4 fallback for the parent and embedded menu');
}

async function checkMenu(browser) {
  const page = await browser.newPage(options);
  const damaged = '{"version":1,"items":[';
  await page.addInitScript(({key,damaged})=>{
    if (window===window.top && localStorage.getItem(key)===null) localStorage.setItem(key,damaged);
  },{key,damaged});
  await page.route('**/ithaca-menu/index.html',r=>r.fulfill({status:404,body:''}),{times:1});
  await page.goto(url,{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('#priliv button').count(),0);
  const menu = page.frameLocator('iframe[title="Главное меню"]');
  await menu.locator('#bad-save').waitFor();
  assert.equal(await menu.locator('#continue').isVisible(),false);
  await page.reload({waitUntil:'domcontentloaded'});
  await menu.locator('#bad-save').waitFor();
  assert.deepEqual(await page.evaluate(key=>[localStorage.getItem(key),
    localStorage.getItem(key+'.recovery.1'), localStorage.getItem(key+'.recovery.2')],key),[damaged,damaged,null]);
  await page.close();
  console.log('PASS menu retry, corrupt save still available after reload');
}

async function checkMap(browser,phase,time,asset) {
  const page=await browser.newPage(options);
  const requests=[];
  const errors=[];
  page.on('request',req=>requests.push(req.url()));
  page.on('pageerror',err=>errors.push(err.message));
  await seedSaveOnFirstLoad(page);
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.evaluate(({key,time})=>{
    const save=JSON.parse(localStorage.getItem(key));
    save.checkpoint={x:1035,y:272,time,firstCasts:2};
    localStorage.setItem(key,JSON.stringify(save));
  },{key,time});
  let fail=true;
  const target = new RegExp(asset);
  await page.route(target,route=>fail?route.abort():route.continue());
  const go = continueGame(page);
  await page.locator('#phase-retry-'+phase+' button').waitFor({timeout:35000});
  fail=false;
  await page.locator('#phase-retry-'+phase+' button').click();
  await go;
  await page.waitForFunction(({key,time})=>JSON.parse(localStorage.getItem(key)).checkpoint.time>time,{key,time},{timeout:15000});
  assert(!requests.some(path=>/\/visual-v2\/(?:tiles|adaptive\/\d+\/day)\/\d-\d\.(png|webp)$/.test(path)), 'wrong phase downloaded');
  assert.equal(await page.locator('.load-retry').count(),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',phase,asset,'retry and clock');
}

async function checkWorkshopInFlight(browser) {
  const page=await browser.newPage(options);
  let release, requests=0;
  const gate=new Promise(resolve=>{ release=resolve; });
  try {
    await seedSaveOnFirstLoad(page);
    await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{downlink:10}}));
    // A real image load can finish before a hidden frame's decode callback.
    await page.addInitScript(()=>{
      if (!location.pathname.endsWith('/ithaca-shop/index.html')) return;
      const decode=HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode=function(){
        if (this.id==='prow') {
          this.dataset.testPending='true';
          return new Promise(()=>{});
        }
        return decode.call(this);
      };
    });
    await page.route('**/workshop-art.webp',async route=>{
      requests++;
      await gate;
      await route.continue();
    });
    const first=page.waitForRequest('**/workshop-art.webp',{timeout:60000});
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await continueGame(page);
    await first;
    await page.locator('#ithaca-shop-trigger').press('Enter');
    const shop=page.frameLocator('#ithaca-shop-dialog iframe');
    const market=shop.locator('#tab-market');
    const upgrades=shop.locator('#tab-upgrades');
    await shop.locator('#bow-target:enabled').waitFor({timeout:60000});
    await page.locator('#scene-transition').waitFor({state:'hidden',timeout:60000});
    assert(await shop.locator('#prow').evaluate(img=>img.dataset.testPending==='true' && img.complete && img.naturalWidth>0));
    await upgrades.press('Enter');
    await shop.locator('#section-status').filter({hasText:'Загружаем'}).waitFor();
    await market.press('Enter');
    release();
    await page.waitForFunction(()=>performance.getEntriesByName('ithaca:shop-workshop').length,null,{timeout:60000});
    assert.equal(await shop.locator('#shop').getAttribute('data-room'),'market');
    assert(await shop.locator('#section-status').isHidden());
    await upgrades.press('Enter');
    await shop.locator('#shop[data-room=upgrades]').waitFor();
    assert.equal(requests,1);
    assert.equal(await shop.locator('#dock-odysseus').count(),1);
    console.log('PASS market usable during workshop download, single request, no late switch');
  } finally { release(); await page.close(); }
}

async function checkShop(browser) {
  const page=await browser.newPage({...options,viewport:{width:1920,height:1080}});
  // Explicit on-demand path. The background + early visit is covered separately.
  await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true}}));
  await seedSaveOnFirstLoad(page);
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await continueGame(page);
  let hold=true, requests=0;
  await page.route('**/workshop-art.webp',r=>{requests++;return hold?r.abort():r.continue();});
  await page.locator('#ithaca-shop-trigger').press('Enter');
  const shop = page.frameLocator('#ithaca-shop-dialog iframe');
  await shop.locator('#bow-target:enabled').waitFor({timeout:60000});
  await page.locator('#scene-transition').waitFor({state:'hidden',timeout:60000});
  assert.equal(requests,0);
  const tab=shop.locator('#tab-upgrades');
  await tab.press('Enter');
  await shop.locator('#section-status').filter({hasText:'не загрузилась'}).waitFor();
  hold=false;
  await tab.press('Enter');
  await shop.locator('#shop[data-room=upgrades]').waitFor();
  await shop.locator('#tab-market').press('Enter');
  await shop.locator('#bow-target').press('Enter');
  await page.locator('#ithaca-shop-dialog').waitFor({state:'hidden'});
  await page.close();
  console.log('PASS delayed workshop loading, failed workshop retry, return to map');
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH,
    args:['--use-angle='+(process.env.GG_QA_ANGLE || 'swiftshader'),'--enable-unsafe-swiftshader']});
  try {
    await checkOpeningCache(browser);
    await checkOpeningFallback(browser);
    await checkDirectPlayback(browser);
    await checkMenu(browser);
    await checkMap(browser,'evening',140,'/evening/(tiles/)?0-0[.]webp');
    await checkMap(browser,'night',187,'/night/(tiles/)?0-1[.]webp');
    await checkMap(browser,'night',187,'/night/sprites/dock[.]webp');
    await checkShop(browser);
    await checkWorkshopInFlight(browser);
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
