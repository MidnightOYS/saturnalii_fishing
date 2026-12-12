// Pass PLAYWRIGHT_MODULE to run against an isolated localhost playtest.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const source = require('../src/visual-v2/visual-preset-1.json').settings;
const url = process.env.GG_QA_URL || 'http://127.0.0.1:48257/visual-v2.html';
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname));

(async () => {
  const browser = await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  try {
    const p = await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    p.setDefaultTimeout(75000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const css = value => p.locator(value);
    const apply1 = p.getByRole('button',{name:'Применить пресет 1',exact:true});
    const save2 = p.getByRole('button',{name:'Сохранить текущие настройки в пресет 2',exact:true});
    const apply2 = p.getByRole('button',{name:'Применить пресет 2',exact:true});
    const notice = css('.ss-presets-status');
    async function download() {
      const waiting = p.waitForEvent('download');
      await css('#export-all-settings').click();
      const f = await waiting;
      return JSON.parse(await fs.readFile(await f.path(),'utf8')).settings;
    }
    await p.addInitScript(() => localStorage.setItem('gd.visual-v2.intro.v1', '1'));
    await p.goto(url);
    await css('#settings-toggle').focus();
    await css('#settings-toggle').press('Enter');
    await css('#s-tab-view').focus();
    await css('#s-tab-view').press('ArrowRight');
    assert.equal(await css('#s-tab-presets').getAttribute('aria-selected'),'true');
    assert(await apply2.isDisabled());
    await p.waitForFunction(()=>document.querySelector('#export-all-settings')?.disabled===false);
    const beforeApply = Date.now();
    await apply1.press('Enter');
    assert.equal(await notice.innerText(),'Пресет 1 применён.');
    const settings = await download();
    const { readCameraEase } = await import('../src/visual-v2/camera-zoom.ts');
    const expected = { ...source, cameraEasing: readCameraEase(source.cameraEasing) };
    const compare = (want,got,key) => {
      if (key === 'dayCycle.elapsedSeconds' && source.dayCycle.playing) {
        const d = source.dayCycle.durationsSeconds, total = d.day + d.evening + d.night;
        const delta = (got - want + total) % total;
        assert(delta <= (Date.now()-beforeApply)/1000 * source.dayCycle.rate + 2, key+' moves because playback is active: '+got+' vs '+want); return;
      }
      if (key === 'dayCycle.phase' && source.dayCycle.playing) {
        const d = source.dayCycle.durationsSeconds, elapsed = settings.dayCycle.elapsedSeconds;
        assert.equal(got, elapsed < d.day ? 'day' : elapsed < d.day + d.evening ? 'evening' : 'night'); return;
      }
      if(want && typeof want === 'object') { for(const [k,v] of Object.entries(want)) compare(v,got?.[k],key+'.'+k); return; }
      assert.equal(got,want,key);
    };
    for(const [key,value] of Object.entries(expected)) compare(value,settings[key],key);
    assert(settings.boatInertia && typeof settings.boatInertia.accelerationMs==='number','New inertia is exported');
    // Keep a real custom state, change it and restore it from an independently copied slot.
    await css('#s-tab-boat').click();
    await css('#speed').evaluate(el=>{el.value='95';el.dispatchEvent(new Event('input',{bubbles:true}));});
    await css('#boat-acceleration').evaluate(el=>{el.value='950';el.dispatchEvent(new Event('input',{bubbles:true}));});
    await css('#s-tab-presets').click();
    await save2.click(); assert((await notice.innerText()).includes('сохранены'));
    await p.reload();
    await css('#settings-toggle').click();
    await css('#s-tab-presets').click();
    await apply2.click(); assert.equal(await notice.innerText(),'Пресет 2 применён.');
    const restored = await download();
    assert.equal(restored.boat.speedPercent,95);
    assert.equal(restored.boatInertia.accelerationMs,950);
    for(const [w,h] of [[390,844],[844,390]]) {
      await p.setViewportSize({width:w,height:h});
      await css('#s-tab-presets').click();
      assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
      await apply1.scrollIntoViewIfNeeded();
      const box = await apply1.boundingBox();
      assert(box && box.width>42 && box.height>=44 && box.x>=0 && box.x+box.width<=w+1);
      await apply1.press('Enter');
      assert.equal(await notice.innerText(),'Пресет 1 применён.');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS all source JSON fields and migrated zoom thresholds, keyboard, applied scene export, custom slot after reload, inertia roundtrip, 1440/390/844, reduced motion.');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
