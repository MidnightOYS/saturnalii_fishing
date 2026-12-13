// Dev-server integration smoke: PLAYWRIGHT_MODULE=/.../playwright GG_QA_URL=http://127.0.0.1:48257/visual-v2.html node scripts/qa-cloud-curves.cjs
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { seedSaveOnFirstLoad, gotoGame, reloadGame } = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:48257/visual-v2.html';
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname));
(async () => {
  const b = await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH, args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  try {
    const p = await b.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
    p.setDefaultTimeout(75000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (/VALIDATE_STATUS|SHADER_INFO_LOG|Shader Error/i.test(m.text())) errors.push(m.text()); });
    await seedSaveOnFirstLoad(p);
    await gotoGame(p, url);
    const css = s => p.locator(s);
    async function open(id) {
      await id.evaluate(el => {let d=el.parentElement; while(d) {if(d.tagName==='DETAILS')d.open=true;d=d.parentElement;}});
      await id.scrollIntoViewIfNeeded();
    }
    const show = async () => { await css('#settings-toggle').focus(); await css('#settings-toggle').press('Enter'); await css('#s-tab-cloud').click(); };
    await show();
    const mode = css('#cloud-crownShape'), point = css('#cloud-crownEnter-point-1'), seconds = css('#cloud-crownEnter');
    await open(mode); assert.equal(await mode.inputValue(),'vignette');
    await mode.selectOption('banks'); await mode.selectOption('vignette');
    await open(point); await point.focus();
    await point.press('ArrowRight'); await point.press('Shift+ArrowUp');
    const storage = () => p.evaluate(()=>JSON.parse(localStorage.getItem('gnev-glubin-visual-v2-clouds-v1')));
    assert.deepEqual((await storage()).crownEnterCurve, [.29,.1,.35,1]);
    await seconds.fill('1.24'); await seconds.press('Enter'); assert.equal((await storage()).crownEnter,124);
    const box = await point.boundingBox(); await p.mouse.move(box.x+box.width/2, box.y+box.height/2);
    await p.mouse.down(); await p.mouse.move(box.x+box.width/2+15,box.y+box.height/2-9,{steps:4}); await p.mouse.up();
    const saved = await storage(); assert(saved.crownEnterCurve[0]>.29 && saved.crownEnterCurve[1]>.1);
    const dir = process.env.GG_QA_ARTIFACTS;
    if (dir) { require('node:fs').mkdirSync(dir,{recursive:true}); await p.screenshot({path:dir+'/cloud-desktop.png'}); }
    await reloadGame(p); await show(); await open(point);
    assert.deepEqual((await storage()).crownEnterCurve,saved.crownEnterCurve); assert.equal(await seconds.inputValue(),'1.24');
    for (const [width,height] of [[390,844],[844,390]]) {
      await p.setViewportSize({width,height}); await open(point);
      const chart = await css('.cloud-curve').first().boundingBox(); assert(chart.x>=0 && chart.x+chart.width<=width);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth===window.innerWidth));
      await point.press('ArrowLeft'); if(dir) await p.screenshot({path:dir+'/cloud-'+width+'.png'});
    }
    await css('.cloud-curve select').last().selectOption('2');
    assert.deepEqual((await storage()).crownExitCurve,[.12,.65,.35,1]);
    const checks = await p.evaluate(async ()=>{
      const { normalizeCloudSettings, DEFAULT_CLOUD_SETTINGS } = await import('/src/visual-v2/clouds/settings.ts');
      const { stepCrown,easedValue,curveTimeAt,curveChoices } = await import('/src/visual-v2/clouds/easing.ts');
      const old = normalizeCloudSettings({crownEnter:108,crownExit:8}); const malformed = normalizeCloudSettings({crownShape:'junk',crownEnterCurve:['4'],crownExitCurve:[-9,1,1,9]});
      let worst=0, reversal=true;
      for(const [,curve] of curveChoices){
        for(const hz of [24,60,144]){
          let v=0;
          for(let t=1;t<=hz;t++){const next=stepCrown(v,1,1/hz,1,curve); worst=Math.max(worst,Math.abs(next-easedValue(curve,t/hz))); v=next;}
          for(let t=1;t<=hz;t++){const next=stepCrown(v,0,1/hz,1,curve); worst=Math.max(worst,Math.abs(next-(1-easedValue(curve,t/hz))));v=next;}
        }
        let v=.38;
        for(const g of [.9,.1,.85,0,1]) {
          const next=stepCrown(v,g,.01,.9,curve); reversal &&= Math.abs(next-v)<.1 && Math.sign(next-v)===Math.sign(g-v); v=next;
        }
        worst=Math.max(worst,Math.abs(curveTimeAt(curve,easedValue(curve,.3))-.3));
      }
      return {old,malformed,worst,reversal,fresh:DEFAULT_CLOUD_SETTINGS.crownShape};
    });
    assert.equal(checks.old.crownShape,'banks');assert.equal(checks.old.crownEnter,108);assert.equal(checks.old.crownExit,8);
    assert.equal(checks.malformed.crownShape,'vignette');assert.deepEqual(checks.malformed.crownExitCurve,[0,1,1,1]);assert.equal(checks.fresh,'vignette');
    assert(checks.reversal);assert(checks.worst<.0005,'curve error '+checks.worst);assert.deepEqual(errors,[]);
    console.log('PASS actual Studio mode/drag/keyboard/seconds/reload, separate exit, desktop/portrait/landscape (reduced motion), legacy preset, curves at 24/60/144Hz; max error:', checks.worst);
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
