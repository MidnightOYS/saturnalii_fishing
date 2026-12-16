// Optical regression against the actual game shader and map textures, not a mock.
// Run against npm run dev:visual-v2 (Vite dev modules); never instruments the shipped build.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { seedSaveOnFirstLoad, gotoGame } = require('./qa-game-entry.cjs');
const assert = require('node:assert/strict');
const url = process.env.GG_QA_URL || 'http://127.0.0.1:5173/visual-v2.html';
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname));
(async()=>{
const b=await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try {
const p=await b.newPage({viewport:{width:720,height:405}});
const errors=[]; p.on('pageerror',e=>errors.push(e.message));
p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,400))});
await seedSaveOnFirstLoad(p);
await p.route('**/src/visual-v2/main.ts*',async r=>{
let res=await r.fetch(),s=await res.text(),three=s.match(/from "(\/node_modules\/\.vite\/deps\/three[^"]*)"/)?.[1];if(!three)throw Error('three import');
s='import { WebGLRenderTarget as TestTarget } from "'+three+'";\n'+s;
let needle='water.render(renderer, waterTime, waterView, waterSettings);';if(!s.includes(needle))throw Error('water hook');
s=s.replace(needle,needle+`
window.qaWater = (x,y,w,h,phase,distortion,variant,time,strength = 1,foam = 0) => {
 const target = new TestTarget(200,148); const previous=renderer.getRenderTarget(); renderer.setRenderTarget(target); renderer.clear();
 water.setPhase(mapArt,{from:phase,to:phase,mix:0});water.setFauna(null,0,0);
 water.render(renderer,time,waterView.clone().set(x/2048,y/1152,w/2048,h/1152),{...waterSettings,variant,distortion,strength,waveScale:1.35,foam,glints:0});
 const pixels=new Uint8Array(200*148*4); renderer.readRenderTargetPixels(target,0,0,200,148,pixels);renderer.setRenderTarget(previous);target.dispose();
 return pixels;
};
window.qaPreparePhases=async()=>{
 for (const phase of ["day", "evening", "night"]) await preparePhase(phase);
};
window.qaNavigation=()=>{
 const under= navigation.canOccupy({x:268,y:167},0,.65);
 const base= navigation.canOccupy({x:268,y:226},0,.65);
 const dockGap= navigation.canOccupy({x:952,y:184},0,.3);
 const spawn155= navigation.canOccupy({x:1035,y:272},0,1.55);
 const byCascade = {x:1600,y:481};
 const openCascade = navigation.canOccupy(byCascade, Math.PI / 2, .65);
 const cascadeRock = navigation.canOccupy({x:1638,y:483}, Math.PI / 2, .65);
 const approach = new BoatNavigation(navigationMap, {x:1528,y:450}, 1, PROJECT_Z, boat.hullOutline);
 const approachTarget = {x:1592,y:477};
 const plansCascadeRoute = approach.steerTo(approachTarget)
   && Math.hypot(approach.destination.x - approachTarget.x, approach.destination.y - approachTarget.y) < 3;
 return {under,base,dockGap,spawn155,openCascade,cascadeRock,plansCascadeRoute};
};`);
await r.fulfill({response:res,body:s});
});
await gotoGame(p,url,{waitUntil:'domcontentloaded'});
await p.waitForFunction(()=>typeof window.qaPreparePhases === 'function');
await p.evaluate(()=>qaPreparePhases());
assert.deepEqual(await p.evaluate(()=>qaNavigation()),{
 under:true,base:false,dockGap:false,spawn155:true,openCascade:true,cascadeRock:false,plansCascadeRoute:true,
});
const reps=await p.evaluate(()=>{const out=[];
for(const [name,x,y,w,h] of [['face',1471,293,70,43],['wreck',414,826,53,28],['dry rock',245,160,29,25],['dry pier',931,168,26,12],['dry bridge',745,375,18,8],['dry Zeus',518,135,12,10],['dry trident',1835,707,9,10],['dry red sail',248,815,20,19]]){
for(const phase of ['day','evening','night'])for(const variant of [0,1]){
const a=qaWater(x,y,w,h,phase,0,variant,5),b=qaWater(x,y,w,h,phase,2,variant,5);let changed=0,avg=0;
for(let i=0;i<a.length;i+=4){let d=0; for(let j=0;j<3;j++)d+=Math.abs(a[i+j]-b[i+j]);avg+=d/3; if(d>0)changed++;}
out.push({name,phase,variant,pct:+(changed*400/a.length).toFixed(2),MAE:+(avg*4/a.length).toFixed(2)});}
}return out});console.log(JSON.stringify(reps));
for(const r of reps){if (['face','wreck'].includes(r.name)&&r.pct<55)throw Error('Weak refraction '+JSON.stringify(r));if(r.name.startsWith('dry'))assert.equal(r.pct,0,'Dry control distorted: '+JSON.stringify(r));}
// Probe both sides of the old sprite seam in the dock's native 461x371 coordinates.
await p.evaluate(() => {
  const wood = [[110,260],[132,230],[160,227],[203,338],[260,272],[310,245],[355,251],[384,237],[423,290]];
  const gaps = [[83,221],[143,215],[154,265],[245,260],[310,230],[362,240],[373,286]];
  for (const phase of ['day','evening','night']) for (const variant of [0,1]) {
    for (const [x,y] of [...wood, ...gaps]) {
      const sample = (t, distortion) => qaWater((3332+x-1)/3.75, (527+y-1)/3.75, 2/3.75, 2/3.75, phase, distortion, variant, t);
      // A large displacement can cross a brace and be clamped in both frames.
      const a = sample(1, 2), b = sample(6, 2), c = sample(3.2, .28);
      if (a.some((v,i) => v !== b[i] || v !== c[i]) !== gaps.some(([gx,gy]) => gx===x && gy===y)) {
        throw Error('Pier refraction at ' + [phase,variant,x,y].join('/'));
      }
    }
  }
});
console.log('PASS stationary dock supports and moving water gaps');
const lighthouse = await p.evaluate(() => {
 const areas = {steps:[1054.5,422.5,10,7],wall:[1068.5,443,5,12],sea:[1083,423,13,16]};
 return ['day','evening','night'].flatMap(phase => Object.entries(areas).map(([name, rect]) => {
  const still = qaWater(...rect, phase, 1.55, 1, 7, 0, 1.3);
  const moving = qaWater(...rect, phase, 1.55, 1, 7, 1, 1.3);
  const changes = still.reduce((count, value, index) => count + (Math.abs(value - moving[index]) > 3), 0);
  return {phase,name,changes};
 }));
});
for (const {phase,name,changes} of lighthouse) {
 if (name === 'sea') assert(changes > 100, phase + ' water did not move beside the lighthouse');
 else assert.equal(changes, 0, phase + ' water shader reached the lighthouse ' + name);
}
console.log(JSON.stringify({lighthouse}));
// Sample the previously exposed painted fragments, not just the old cutout.
// Compare full water strength (including glints/foam) with the undistorted art.
const trident = await p.evaluate(() => {
  const areas = {
    head: [1821,648,2,2], shaft: [1852,728,2,2],
    hangingChain: [1895.6,717,1.5,2], lowerChain: [1891.8,770,1.5,2],
    wrappedChain: [1835,788,2,2], shaftFoot: [1799,824,2,2],
    anchorStone: [1938,726,2,2], adjacentWater: [1913,744,8,7],
  };
  return ['day','evening','night'].flatMap(phase => [0,1].flatMap(variant =>
    Object.entries(areas).map(([name,rect]) => {
      const still = qaWater(...rect, phase, 2, variant, 7, 0, 1.3);
      const moving = qaWater(...rect, phase, 2, variant, 7, 1, 1.3);
      const changes = still.reduce((count,value,index) => count + (Math.abs(value-moving[index]) > 3), 0);
      return {phase,variant,name,changes};
    })));
});
for (const {phase,variant,name,changes} of trident) {
  if (name === 'adjacentWater') assert(changes > 100, phase + ' water stopped beside the chain');
  else assert.equal(changes, 0, `${phase}/${variant}: water reached ${name}`);
}
console.log(JSON.stringify({trident}));

const foam = await p.evaluate(() => {
 const areas = {
  paintedBank: [1312,119,84,29],
  carvedFaces: [1052,901,74,103],
  underPier: [914,188,78,43],
  aboveTridentWaterline: [1802,681,98,81],
  tridentBase: [1742,784,100,47],
 };
 return Object.entries(areas).map(([name, rect]) => {
  const muted = qaWater(...rect, 'day', 1, 0, 7, 1, 0);
  const bright = qaWater(...rect, 'day', 1, 0, 7, 1, 1.3);
  const changes = muted.reduce((count, value, index) => count + (Math.abs(value - bright[index]) > 3), 0);
  return {name, changes};
 });
});
for (const {name,changes} of foam) {
 if (name === 'paintedBank' || name === 'tridentBase') {
  assert(changes > 100, 'Visible surf did not respond at ' + name);
 } else {
  assert.equal(changes, 0, 'Foam reached an occluded contact at ' + name);
 }
}
console.log(JSON.stringify({foam}));
assert.deepEqual(errors,[]);
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});
