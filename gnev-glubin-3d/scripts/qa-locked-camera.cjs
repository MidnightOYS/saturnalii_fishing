const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { seedSaveOnFirstLoad, gotoGame } = require('./qa-game-entry.cjs');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:48261/visual-v2.html';
assert.equal(new URL(url).hostname, '127.0.0.1');

async function watch(p) {
  const err=[], sprites=[];
  p.on('pageerror', e => err.push(e.message));
  p.on('console', m=> {if(m.type()==='error')err.push(m.text());});
  p.on('request', r=>{if(/visual-v2\/wake\/wake-0[123]/.test(r.url())) sprites.push(r.url());});
  await seedSaveOnFirstLoad(p);
  await p.addInitScript(() => {
    const probe = window.__qaViewport = {bounds:null, hull:[], frame:0};
    const C = CanvasRenderingContext2D.prototype;
    const set = C.setTransform, begin=C.beginPath, move=C.moveTo, line=C.lineTo, close=C.closePath;
    let path=[];
    C.setTransform=function(...a){
      if(this.canvas.id==='overlay'&&a.length===6&&a[0]>0&&a[3]>0) {
        probe.bounds={left:-a[4]/a[0],top:-a[5]/a[3],w:this.canvas.width/a[0],h:this.canvas.height/a[3]};
        probe.frame++;
      }
      return set.apply(this,a);
    };
    C.beginPath=function(...a){ if(this.canvas.id==='overlay')path=[]; return begin.apply(this,a); };
    C.moveTo=function(x,y){ if(this.canvas.id==='overlay')path.push([x,y]);return move.call(this,x,y); };
    C.lineTo=function(x,y){ if(this.canvas.id==='overlay')path.push([x,y]);return line.call(this,x,y); };
    C.closePath=function(...a){ if(this.canvas.id==='overlay'&&path.length>=4)probe.hull=path.slice();return close.apply(this,a); };
  });
  await gotoGame(p, url);
  await p.waitForFunction(()=>window.__qaViewport?.frame>3, null, {timeout:80000});
  return { err, sprites };
}
async function set(p,id,value) {
  await p.locator('#'+id).evaluate((el,val)=>{if(el.type==='checkbox') el.checked=val;
    else el.value=String(val);el.dispatchEvent(new Event('input',{bubbles:true}));}, value);
}
async function sample(p) {
  return p.evaluate(()=>window.__qaViewport);
}
function within(b) {
  const e=.01;
  assert(b.left>=-e && b.top>=-e && b.left+b.w<=2048+e && b.top+b.h<=1152+e, JSON.stringify(b));
}
function midpoint(h) {
  const xs=h.map(a=>a[0]), ys=h.map(a=>a[1]);
  return [(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2];
}
async function wheel(p,n,delta) {
  await p.mouse.move(220,190);
  for(let i=0;i<n;i++) await p.mouse.wheel(0,delta);
  await p.waitForTimeout(100);
}
async function run(){
 const browser=await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle='+(process.env.GG_QA_ANGLE || (process.env.GG_QA_GPU==='metal'?'metal':'swiftshader'))]});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900},hasTouch:true,reducedMotion:'reduce'});
  const monitor=await watch(p), zoom=p.locator('#map-zoom');
  const studio = process.env.VITE_STUDIO === '1';
  const initial = studio ? '118' : '213';
  assert.equal(await zoom.inputValue(), initial);
  within((await sample(p)).bounds);
  if (studio) {
    await wheel(p,10,-450);assert.equal(await zoom.inputValue(),'213');
    await set(p,'map-zoom',285);assert.equal(await zoom.inputValue(),'285');
    await wheel(p,8,-400);assert.equal(await zoom.inputValue(),'285');
    await wheel(p,1,80);const zoomedOut=+await zoom.inputValue(); assert(zoomedOut<285&&zoomedOut>=213);
    await wheel(p,12,-220);assert.equal(+await zoom.inputValue(),zoomedOut);
    await wheel(p,5,220);await wheel(p,10,-220);assert.equal(await zoom.inputValue(),'213');
  } else {
    assert(await zoom.isDisabled());
    for (const [width,height] of [[1919,946], [1920,1080], [1440,900]]) {
      await p.setViewportSize({width,height});
      const scale = 2.13 * Math.max(width/2048, height/1152);
      await p.waitForFunction(([w,h]) => {
        const bounds = window.__qaViewport.bounds;
        return Math.abs(bounds.w-w)<.02 && Math.abs(bounds.h-h)<.02;
      }, [width/scale, height/scale]);
      const before = (await sample(p)).bounds;
      if (process.env.GG_QA_SHOTS) await p.screenshot({path:process.env.GG_QA_SHOTS+'/fixed-map-'+width+'.png'});
      await wheel(p,3,420);
      await p.mouse.click(width * .58, height * .59);
      await p.mouse.move(width * .62, height * .62);
      await p.mouse.down();
      await p.mouse.move(width * .7, height * .58, {steps:5});
      await p.mouse.up();
      await p.touchscreen.tap(Math.round(width * .57), Math.round(height * .61));
      await p.locator('#map').evaluate(el=>{
        el.dispatchEvent(new Event('gesturestart', {cancelable:true}));
        el.dispatchEvent(Object.assign(new Event('gesturechange', {cancelable:true}), {scale:.5}));
      });
      const frame = (await sample(p)).frame;
      await p.waitForFunction(last=>window.__qaViewport.frame >= last+14,frame);
      assert.deepEqual((await sample(p)).bounds,before);
      await wheel(p,3,-420);
      assert.deepEqual((await sample(p)).bounds,before);
      assert.equal(await zoom.inputValue(), initial);
      console.log('PASS',width,height,'fixed 213%, click, drag, tap and zoom gestures do not move the boat or camera');
    }
  }
  if (studio) {
    await set(p,'debug',true);
    await p.waitForFunction(()=>window.__qaViewport.hull.length>=4);
  }
  // Release builds do not create the collision layer. Follow their actual camera and save.
  const center=b=>[b.left+b.w/2,b.top+b.h/2];
  const a=await sample(p);
  assert.notEqual(a.bounds.w,0);
  const aCenter=center(a.bounds), aMid=studio ? midpoint(a.hull) : aCenter;
  if (!studio) assert.equal(a.hull.length,0);
  assert(Math.abs(aMid[0]-aCenter[0])<24&&Math.abs(aMid[1]-aCenter[1])<24,{aMid,aCenter});
  await p.mouse.move(240,190);await p.mouse.down({button:'right'});await p.mouse.move(430,220);await p.mouse.up({button:'right'});
  const noPan=await sample(p);assert.deepEqual(noPan.bounds,a.bounds);
  await p.locator('#map').focus();
  await p.keyboard.down('KeyD');
  try {
    await p.waitForFunction(([initialX, initialFrame])=> {
      const o=window.__qaViewport;
      const xs=o.hull.map(a=>a[0]);
      const cx=xs.length ? (Math.min(...xs)+Math.max(...xs))/2 : o.bounds.left+o.bounds.w/2;
      return o.frame>=initialFrame+8 && cx>=initialX+8;
    },[aMid[0],a.frame],{timeout:80000});
  } finally { await p.keyboard.up('KeyD'); }
  await p.waitForTimeout(150);
  const m=await sample(p), bMid=studio ? midpoint(m.hull) : center(m.bounds);
  if (!studio) {
    await p.waitForFunction(x=>JSON.parse(localStorage.getItem('gd.visual-v2.ithaca-shop.v1')).checkpoint.x>x+5,aMid[0]);
  }
  assert(Math.hypot(aMid[0]-bMid[0],aMid[1]-bMid[1])>5,'boat should move via real control');
  within(m.bounds);
  assert(Math.abs(bMid[0]-(m.bounds.left+m.bounds.w/2))<24&&Math.abs(bMid[1]-(m.bounds.top+m.bounds.h/2))<24,'boat stays centered away from clipping edge');
  await p.locator('#reset-view').evaluate(el=>el.click());assert.equal(await zoom.inputValue(),initial);
  assert.deepEqual(monitor.sprites,[]);assert.deepEqual(monitor.err,[]);
  console.log('PASS reset, no pan, keyboard movement, camera follows the boat, map boundaries, no JS/WebGL errors');
  if (!studio) return;

  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});
  const mob=await watch(mobile), cdp=await mobile.context().newCDPSession(mobile);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:155,y:342,id:1},{x:235,y:342,id:2}]});
  for(let i=0;i<9;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:155-i*12,y:342,id:1},{x:235+i*12,y:342,id:2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await mobile.waitForFunction(()=>document.querySelector('#map-zoom').value==='213');
  within((await sample(mobile)).bounds);assert.deepEqual(mob.err,[]);assert.deepEqual(mob.sprites,[]);
  console.log('PASS two real CDP touch contacts pinch to 213, portrait bounds, no JS/WebGL errors');
 } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
