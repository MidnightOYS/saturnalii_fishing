// Run against a localhost Visual V2 build, never against a user's browser profile.
// GG_QA_URL, PW_CHROMIUM_PATH and PLAYWRIGHT_MODULE match qa-editor-studio.cjs.
// GG_EXPECT_HANDOFFS=1 additionally asserts four integrated handoff namespaces.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { seedSaveOnFirstLoad, gotoGame } = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:48217/visual-v2.html';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw Error('Use an isolated localhost playtest.');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.PW_CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  try {
    const ctx = await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});
    const p = await ctx.newPage(); p.setDefaultTimeout(75000);
    const errors = []; p.on('pageerror', e => errors.push(e.message));
    // A settings snapshot must not depend on working localStorage, or accidentally
    // pick up unrelated data. Only the test origin and fresh context are affected.
    await seedSaveOnFirstLoad(p);
    await gotoGame(p, url);
    await p.evaluate(() => {
      localStorage.setItem('test-unrelated', 'DO_NOT_EXPORT_THIS_PRIVATE_TEST_TOKEN');
      Storage.prototype.setItem = () => { throw new DOMException('Test: storage disabled', 'SecurityError'); };
    });
    const css = s => p.locator(s);
    async function download() {
      const waiting = p.waitForEvent('download');
      await css('#export-all-settings').focus();
      await css('#export-all-settings').press('Enter');
      const file = await waiting;
      assert.match(file.suggestedFilename(), /^gnev-glubin-settings-.*\.json$/);
      const text = await fs.readFile(await file.path(), 'utf8');
      assert(text.includes('\n  "format"')); assert(!/data:image|DO_NOT_EXPORT|\.png|dataUrl|brushId|assetId|vegetation\.json/.test(text));
      const data = JSON.parse(text);
      assert.equal(data.format, 'gnev-glubin.visual-v2.settings'); assert.equal(data.schemaVersion, 1);
      assert(Number.isFinite(Date.parse(data.exportedAt)));
      return data.settings;
    }

    await css('#settings-toggle').click();
    await p.waitForFunction(() => document.getElementById('export-all-settings')?.disabled === false);
    const base = await download();
    for (const key of ['camera','boat','water','vignette','dayCycle','clouds','cloudShadows','fauna','spriteEditor'])
      assert(key in base, 'Missing ' + key);
    assert(!('wake' in base), 'Legacy wake settings are not exported');
    assert(!('boatInertia' in base), 'Legacy boat inertia settings are not exported');
    if(process.env.GG_EXPECT_HANDOFFS === '1') for(const key of ['cameraEasing','fishingSpot','nightStorm','stormSprites'])
      assert(Object.keys(base[key] || {}).length > 1, 'Missing live handoff model: ' + key);

    // Check every rendered control of the opaque plug-in models against the
    // real downloaded file, including inactive panels and disabled layers.
    const expected = {}, field = (id, value) => {expected[id] = value;};
    // Legacy controls store UI percentages; the two numeric selects expose strings in HTML.
    field('map-zoom',base.camera.zoomPercent); field('debug',base.camera.showCollisions);
    field('speed',base.boat.speedPercent); field('size',base.boat.sizePercent);
    for(const [id,k] of Object.entries({water:'variant','water-strength':'strengthPercent','water-speed':'speedPercent',
      'wave-scale':'waveScalePercent',distortion:'distortionPercent',glints:'glintsPercent',foam:'foamPercent',
      'foam-width':'foamWidthPercent','foam-color':'foamColor'})) field(id,id==='water'?String(base.water[k]):base.water[k]);
    for(const [id,k] of Object.entries({strength:'strengthPercent',color:'color',area:'areaPercent',softness:'softnessPercent',
      x:'centerXPercent',y:'centerYPercent'})) field('vignette-'+id,base.vignette[k]);
    for(const [id,k] of Object.entries({enabled:'enabled',strength:'strengthPercent',small:'smallPercent',speed:'speedPercent'}))
      field('cloud-shadows-'+id,base.cloudShadows[k]);
    for(const [phase,v] of Object.entries(base.dayCycle.durationsSeconds)) field('day-cycle-'+phase,v);
    field('day-cycle-speed',String(base.dayCycle.rate));
    for (const [k,v] of Object.entries(base.clouds)) {
      if (k === 'crownEnterCurve' || k === 'crownExitCurve') {
        assert(Array.isArray(v) && v.length===4 && v.every(n=>n>=0 && n<=1), 'Export the editable Bezier tuple');
        assert.equal(await css('#cloud-'+k.replace('Curve','')+'-point-1').count(),1);
      } else field('cloud-'+k, ['crownEnter','crownExit'].includes(k) ? v/100 : v);
    }
    function eachLeaf(prefix, obj) {
      for (const [k,v] of Object.entries(obj)) {
        const id=prefix+'-'+k;
        if(typeof v === 'object' && v !== null) eachLeaf(id,v); else field(id,v);
      }
    }
    const faunaPrefix = (await css('#fauna-settings select[id$="-global-mix"]').getAttribute('id')).replace(/-global-mix$/,'');
    eachLeaf(faunaPrefix+'-global',base.fauna.global); eachLeaf(faunaPrefix+'-effects',base.fauna.effects);
    if(base.fishingSpot) eachLeaf('fish',base.fishingSpot);
    if(base.stormSprites) eachLeaf('storm-sprites',base.stormSprites);
    if(base.cameraEasing) {
      for(const [k,v] of Object.entries(base.cameraEasing))
        field('camera-ease-'+(k === 'useCrownThreshold' ? 'use-crown' : k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())),v);
    }
    if(base.nightStorm) {
      for(const [layer,values] of Object.entries(base.nightStorm)) {
        if(layer==='syncLightning') {field('storm-sync-lightning',values);continue;}
        for(const [k,v] of Object.entries(values)) field('storm-'+layer+(k==='enabled'?'':'-'+k),v);
      }
    }
    const live=await p.evaluate(ids=>Object.fromEntries(ids.map(id=>{
      const c=document.getElementById(id);
      if(!c) return [id,'<missing>'];
      return [id,c.type==='checkbox'?c.checked:['range','number'].includes(c.type)?c.valueAsNumber:c.value];
    })),Object.keys(expected));
    assert.deepEqual(live,expected,'Every model field has a matching typed inspector value');
    console.log('PASS matching '+Object.keys(expected).length+' individual live controls against the JSON.');

    // Change one live value in *each* handoff while persistence is blocked.
    if(process.env.GG_EXPECT_HANDOFFS === '1') {
      await p.evaluate(() => {
        for(const [id,value,event] of [
          ['camera-ease-enabled',false,'change'], ['fish-testSpots',true,'change'],
          ['storm-sync-lightning',true,'change'], ['storm-sprites-strength',47,'input']]) {
          const c=document.getElementById(id);
          if(c.type==='checkbox') c.checked=value; else c.value=String(value);
          c.dispatchEvent(new Event(event,{bubbles:true}));
        }
      });
      const edits = await download();
      assert.equal(edits.cameraEasing.enabled,false); assert.equal(edits.fishingSpot.testSpots,true);
      assert.equal(edits.nightStorm.syncLightning,true); assert.equal(edits.stormSprites.strength,47);
    }

    await css('#s-tab-water').click();
    const precise=css('label[for="water-speed"]').locator('../..').locator('.ss-exact');
    await precise.fill('185'); // no direct Enter/blur: click to export must commit the same live value
    const down = p.waitForEvent('download'); await css('#export-all-settings').click();
    const got = JSON.parse(await fs.readFile(await (await down).path(),'utf8'));
    assert.equal(got.settings.water.speedPercent,185);
    await css('#s-tab-cloud').click();
    const cloudEnabled = css('#cloud-shadows-enabled'); await cloudEnabled.uncheck();
    await css('#s-tab-day-cycle').click();
    await css('[data-time-phase="night"]').click();
    await css('#day-cycle-speed').selectOption('4');
    // Input without a final change event is already used by the game. It must not
    // be misreported as a default even when the browser refuses to persist it.
    await css('#day-cycle-night').evaluate(input => {input.value='105';input.dispatchEvent(new Event('input',{bubbles:true}));});
    await css('#vegetation-toggle').click();
    await css('[data-tool="brush"]').click(); await css('#veg-tab-inspect').click();
    await css('[data-brush="radius"]').fill('111');
    await css('#veg-tab-library').click(); await css('#veg-search').fill('DO_NOT_EXPORT_THIS_PRIVATE_TEST_TOKEN');
    await css('#settings-toggle').click();
    const current = await download();
    assert.equal(current.dayCycle.durationsSeconds.night,105); assert.equal(current.dayCycle.rate,4);
    assert.equal(current.dayCycle.phase,'night'); assert.equal(current.dayCycle.playing,false);
    assert.equal(current.cloudShadows.enabled,false); assert.equal(current.water.speedPercent,185);
    assert.equal(current.spriteEditor.tool,'brush'); assert.equal(current.spriteEditor.brushRadius,111);
    assert.deepEqual(Object.keys(current.spriteEditor).sort(), ['brushDensity','brushRadius','showPlants','tool']);
    assert.equal(Object.keys(current.fauna.effects).length,3); assert('crownFullZoom' in current.clouds);

    for(const [w,h] of [[390,844],[844,390]]) {
      await p.setViewportSize({width:w,height:h});
      const box = await css('#export-all-settings').boundingBox();
      assert(box && box.x>=0 && box.y>=0 && box.x+box.width<=w+1 && box.y+box.height<=h+1 && box.height>=44);
      const result = await download(); assert.equal(result.spriteEditor.brushRadius,111);
    }
    await css('#vegetation-toggle').click(); await css('.veg-project summary').click();
    const zipped = p.waitForEvent('download'); await css('[data-action="export"]').click();
    const zip = await zipped; assert.equal(zip.suggestedFilename(),'gnev-glubin-vegetation.zip');
    const bytes = await fs.readFile(await zip.path()); assert.equal(bytes.readUInt32LE(0),0x04034b50);
    assert.deepEqual(errors,[]);
    console.log('PASS settings JSON: '+Object.keys(current).length+' live sections, version, download, blocked persistence, privacy, exact draft, clock, brush, mobile/desktop, keyboard, reduced motion and separate scene ZIP.');
  } finally { await browser.close(); }
})().catch(err => {console.error(err);process.exitCode=1;});
