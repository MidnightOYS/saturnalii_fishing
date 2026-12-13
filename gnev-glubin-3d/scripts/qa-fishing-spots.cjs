// Build Visual V2 first. Launch in an isolated Chromium profile; no game data is changed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { seedSaveOnFirstLoad, gotoGame, reloadGame } = require('./qa-game-entry.cjs');
const dist = path.resolve(__dirname, '../dist');
const root = fs.existsSync(path.join(dist, 'visual-v2.html')) ? dist : path.join(dist, 'visual-v2');
const desktop = process.env.GG_QA_DESKTOP === '1';
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.webp':'image/webp' };
const server = createServer((req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {res.writeHead(404).end();return;}
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH, args:['--use-angle=' + (process.env.GG_QA_ANGLE || 'swiftshader'),'--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage({viewport:desktop ? {width:1920,height:1080} : {width:864,height:540}, reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {if(m.type() === 'error') errors.push(m.text());});
    page.on('response', r => {if(r.status() >= 400) errors.push(r.status()+' '+r.url());});
    // Take an A/B sample in the actual water draw of a SINGLE frame. Changing
    // only the spot count rules out motion, fauna or weather creating a false diff.
    await seedSaveOnFirstLoad(page);
    await page.addInitScript(() => {
      window.sampleFish = () => new Promise(resolve => {window.takeFishSample = resolve;});
      for (const kind of [window.WebGLRenderingContext, window.WebGL2RenderingContext].filter(Boolean)) {
        const original = kind.prototype.drawElements;
        kind.prototype.drawElements = function(...args) {
          if (!window.takeFishSample) return original.apply(this,args);
          const p=this.getParameter(this.CURRENT_PROGRAM), count=p && this.getUniformLocation(p,'u_fishCount');
          if (!count) return original.apply(this,args);
          const cb=window.takeFishSample; window.takeFishSample=null;
          const get=name=>this.getUniform(p, this.getUniformLocation(p,name));
          const w=this.drawingBufferWidth, h=this.drawingBufferHeight;
          const pixels=()=>{const out=new Uint8Array(w*h*4);this.readPixels(0,0,w,h,this.RGBA,this.UNSIGNED_BYTE,out);return out;};
          const n=this.getUniform(p,count);
          this.uniform1i(count,0);original.apply(this,args);const before=pixels();
          this.uniform1i(count,n);original.apply(this,args);const after=pixels();
          let delta=0, energy=0;
          for (let i=0;i<after.length;i+=4) {const d=Math.abs(after[i]-before[i])+Math.abs(after[i+1]-before[i+1])+Math.abs(after[i+2]-before[i+2]); if(d>8) delta++; energy+=d;}
          cb({count:n, fauna:get('u_hasFauna'), mode:get('u_fishMode'), time:get('u_fishTime'), sweep:get('u_fishSweep'), darkness:get('u_fishDarkness'), delta, energy});
        };
      }
    });
    const url=`http://127.0.0.1:${server.address().port}/visual-v2.html`;
    const settings=page.locator('#settings-toggle');const openFish=async()=>{await settings.click();await page.locator('#s-tab-fishing-spots').click();};
    const sample=()=>page.evaluate(()=>Promise.race([window.sampleFish(),new Promise((_,no)=>setTimeout(()=>no(Error('No water draw')),45000))]));
    await gotoGame(page, url); await openFish();
    assert(!await page.locator('#fish-enabled').isChecked());
    const initial = await sample();
    assert.equal(initial.count, 0);
    assert.equal(initial.delta, 0);
    assert.equal(initial.fauna, false);
    console.log('PASS default map without markings, orbit, fish or jellyfish');
    await page.locator('#fish-enabled').check();
    assert(await page.locator('#fish-edgeSpeed').isVisible());assert(!await page.locator('#fish-centerSize').isVisible());
    await page.locator('#fish-testSpots').check();
    const edge=await sample(); assert.equal(edge.count,2);assert.equal(edge.mode,1);assert(edge.delta>50);console.log('PASS edge',edge);
    await page.locator('#fish-mode').selectOption('center');
    assert(await page.locator('#fish-centerSize').isVisible()); assert(!await page.locator('#fish-edgeSpeed').isVisible());
    const exact=page.locator('label[for="fish-centerSize"]').locator('..').locator('.ss-exact');
    await exact.fill('175');await exact.press('Enter');assert.equal(await page.locator('#fish-centerSize').inputValue(),'175');
    const center=await sample(); assert.equal(center.mode,2);assert(center.delta>50);assert.notEqual(edge.energy,center.energy);assert.equal(edge.time,center.time);assert.equal(edge.sweep,center.sweep);console.log('PASS center / reduced motion',center);
    await page.locator('#s-tab-water').click();await page.locator('#water-strength').fill('0');
    const still=await sample();assert(still.delta>50);console.log('PASS still water',still);
    await page.locator('#s-tab-day-cycle').click();const night=page.locator('[data-time-phase="night"]'); await night.click();
    const dark=await sample();assert(dark.darkness>.95);assert(dark.delta>50);console.log('PASS night',dark);
    await page.setViewportSize(desktop ? {width:1440,height:900} : {width:390,height:844});await page.locator('#s-tab-fishing-spots').click();
    const bb=await page.locator('#settings').boundingBox();assert(bb.x>=0&&bb.x+bb.width<=page.viewportSize().width+1);
    await page.locator('#fish-enabled').focus();await page.keyboard.press('Space');
    assert(!await page.locator('#fish-mode').isVisible());const off=await sample();assert.equal(off.count,0);assert.equal(off.delta,0);
    await page.keyboard.press('Space');await page.keyboard.press('Escape');
    assert.equal(await settings.getAttribute('aria-expanded'),'false');assert(await settings.evaluate(x=>x===document.activeElement));
    await reloadGame(page);await openFish();assert.equal(await page.locator('#fish-mode').inputValue(),'center');assert.equal(await page.locator('#fish-centerSize').inputValue(),'175');assert(await page.locator('#fish-testSpots').isChecked());
    await page.locator('#fish-reset').click();assert.equal(await page.locator('#fish-mode').inputValue(),'edge');assert.equal(await page.locator('#fish-centerSize').inputValue(),'100');assert(!await page.locator('#fish-testSpots').isChecked());
    assert.deepEqual(errors,[]);console.log('PASS keyboard / persistence / reset / page, HTTP and shader errors');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
