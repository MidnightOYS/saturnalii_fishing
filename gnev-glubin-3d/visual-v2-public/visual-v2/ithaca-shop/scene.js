"use strict";

// Rasterise at the display's physical resolution once per size. Downsampling
// a scaled DOM image twice hides the thin feathers and lightning at 1080p.
function drawCoastDetail(canvas,art,strength,from=0){
  const r=canvas.getBoundingClientRect();
  const w=Math.max(1,Math.round(r.width*devicePixelRatio));
  const h=Math.max(1,Math.round(r.height*devicePixelRatio));
  if(canvas.width===w && canvas.height===h)return;
  canvas.width=w;
  canvas.height=h;
  const c=canvas.getContext("2d",{willReadFrequently:true});
  c.imageSmoothingQuality="high";
  c.drawImage(art,0,0,w,h);
  let frame;
  try {
    frame=c.getImageData(0,0,w,h);
  } catch(error) {
    // When the unpacked sources are opened via file:, some browsers only
    // allow the scaled draw. The standalone build embeds the original art.
    if(error.name==="SecurityError")return;
    throw error;
  }
  const pixels=frame.data,source=pixels.slice(),row=w*4;
  for(let y=Math.max(1,Math.floor(from*h));y<h-1;y++){
    for(let i=y*row+4;i<(y+1)*row-4;i+=4){
      if(!source[i+3])continue;
      // Preserve coverage at the edges of the eagle, bolt and cliff.
      const k=strength*Math.min(source[i-1],source[i+7],source[i-row+3],source[i+row+3])/1020;
      for(let j=i;j<i+3;j++){
        const d=source[j]*4-source[j-4]-source[j+4]-source[j-row]-source[j+row];
        pixels[j]+=Math.max(-24,Math.min(24,k*d));
      }
    }
  }
  c.putImageData(frame,0,0);
}

function drawShopDetails(){
  const coast=byId("isle"),ledge=byId("ledge");
  drawCoastDetail(byId("zeus"),byId("zeus-art"),.64);
  drawCoastDetail(coast,byId("isle-art"),.54,.56);
  ledge.width=coast.width;
  ledge.height=coast.height;
  ledge.getContext("2d").drawImage(coast,0,0);
  carveMenu();
}

function carveMenu(){
  if (byId("shop-scroll").hasAttribute("data-panning")) return;
  const scene=sceneBounds();
  for (const button of document.querySelectorAll(".lintel button")) {
    IthacaStone.carve(button,byId("frame"),scene);
  }
}

const ithacaClamp=x=>Math.min(1,Math.max(0,x));
const ease=x=>{x=ithacaClamp(x);return x*x*(3-2*x)};
const mix=(a,b,t)=>a+(b-a)*t;
const lights=[[0,0],[1,0],[0,1]];
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const world=byId("world");
const sky=byId("heavens").getContext("2d",{alpha:false});
const clouds=byId("clouds").getContext("2d");
const floor=byId("sunlight").getContext("2d");
const harbor=new ShopHarbor();
let water,stamp=-1,light=[0,0],frameRequest=0;
let elapsed=0,current=bayCurrent.day,flow=0,previous;

function sceneBounds() { return byId("shop").getBoundingClientRect(); }

function dealerScroll(viewport){
  const extra=viewport.scrollWidth-viewport.clientWidth;
  return extra/2+Math.min(extra*.07,viewport.clientWidth*.19);
}
function setShopViewport({width,height}) {
  if (!Number.isFinite(width) || width<=0 || !Number.isFinite(height) || height<=0) return;
  const viewport=byId("shop-scroll");
  const firstPortraitSize=width<height && !viewport.hasAttribute("data-panning");
  viewport.style.inlineSize=width+"px";
  viewport.style.blockSize=height+"px";
  viewport.style.setProperty("--shop-viewport-inline",width+"px");
  viewport.toggleAttribute("data-panning",width<height);
  if (firstPortraitSize && byId("shop").dataset.room!=="upgrades") {
    viewport.scrollLeft=byId("shop").dataset.room==="ludogen"?dealerScroll(viewport):(viewport.scrollWidth-width)/2;
  }
}

function size(){
  const {width,height}=sceneBounds();
  if (!width || !height) return;
  const sx=width/3840,sy=height/2160;
  world.style.transform="scale("+sx+","+sy+")";
  // Hold the foot of the plinth on the rock when previewing on a laptop.
  byId("zeus").style.transform="scaleY("+Math.min(1.13,sx/sy)+")";
  drawShopDetails();
  harbor.workshop?.masonry();
}

const blendRGB=(day,dusk,night,d,n)=>"rgb("+day.map((v,i)=>
  Math.round(v*(1-d-n)+dusk[i]*d+night[i]*n)).join(",")+")";

function paintSky(d,n,ctx=sky){
  const {width:w,height:h}=ctx.canvas;
  const g=ctx.createLinearGradient(0,0,0,h);
  const c=(a,b,f)=>blendRGB(a,b,f,d,n);
  g.addColorStop(0,c([49,120,216],[72,77,132],[9,21,44]));
  g.addColorStop(.42,c([89,161,246],[158,115,148],[19,41,71]));
  g.addColorStop(.77,c([149,204,252],[249,163,111],[47,73,109]));
  g.addColorStop(1,c([209,228,246],[255,210,148],[64,87,116]));
  ctx.fillStyle=g; ctx.fillRect(0,0,w,h);
  if(d){
    const glow=ctx.createRadialGradient(w/16,h*.692,1,w/16,h*.692,h*.601);
    glow.addColorStop(0,"#ffdf9a");glow.addColorStop(1,"#ffb07000");
    ctx.globalAlpha=d*.86;ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
  }
  if(n){
    let s=12177;
    const random=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296};
    for(let i=0;i<Math.round(230*w*h/(576*1060));i++){
      const x=random()*w,y=random()*h*.792;
      ctx.globalAlpha=n*(.21+random()*.78)*(1-(y/(h*.793))**2);
      ctx.fillStyle=i%6?"#e5f4ff":"#ffdfbd";
      ctx.beginPath();ctx.arc(x,y,.5+random()**3*1.95,0,2*Math.PI);ctx.fill();
    }
  }
  ctx.globalAlpha=1;
}

function paintClouds(t){
  clouds.clearRect(0,0,576,1060);
  harbor.paintClouds(clouds,t);
}

// One 11520×296 pavement in world coordinates. Leave holes for the two
// thresholds and column bases. Never restart the joints at a doorway.
function paintPavement(g,index,top=0){
  const sheet=byId("common-pavement"),span=sheet.naturalWidth/3;
  g.save();g.translate(0,top);
  const mask=new Path2D();
  mask.rect(0,0,3840,296);
  if(index===0)mask.addPath(new Path2D("M499 0H675L674 3L642 11H499Z"));
  if(index===1)mask.rect(1010,0,1820,2);
  if(index<2)mask.addPath(new Path2D("M3413 0H3840V77L3476 79L3413 50Z"));
  if(index>0)mask.addPath(new Path2D("M0 0H"+(index===1?31:37)+"V72L30 77H0Z"));
  g.clip(mask,"evenodd");
  g.drawImage(sheet,index*span,0,span,sheet.naturalHeight,0,0,3840,296);
  // Matching contact falloff on both sides of each column.
  for(const x of [index>0?-180:null,index<2?3660:null]){
    if(x===null)continue;
    g.save();g.translate(x,76);g.scale(338,53);
    const grad=g.createRadialGradient(0,0,0,0,0,1);
    grad.addColorStop(0,"#140c1caf");grad.addColorStop(.54,"#140c1c50");grad.addColorStop(1,"#140c1c00");
    g.fillStyle=grad;g.fillRect(-1,-1,2,2);g.restore();
  }
  g.restore();
}

// The sunbeam is an additive layer with no grout of its own.
function paintFloor(d,n){
  floor.clearRect(0,0,2320,310);
  if(n<1)floor.drawImage(byId("floor-rays"),0,14,2320,296);
  floor.canvas.style.opacity=String(Math.max(0,1-n-.63*d));
}

function grade([d,n]){
  const m=IthacaStone.light(byId("shop"),byId("matrix"),d,n);
  world.style.setProperty("--light",d+n?"url(#sun-grade)":"none");
  harbor.ambient(m,d,n);
  paintSky(d,n);paintFloor(d,n);
  byId("zeus").style.filter=n?"brightness("+(1+.32*n)+")":"none";
}

function render(dt,force=false,clockDt=dt){
  const still=reduced.matches;
  if (!still) harbor.seconds+=clockDt;
  const next=harbor.clock().light;
  if (light[0]!==next[0] || light[1]!==next[1]) {
    light=next;
    force=true;
  }
  if (force) grade(light);
  const speed=harbor.speed(light);
  current+=(speed-current)*(1-Math.exp(-dt/1.35));
  if (!still) { flow+=dt*current; elapsed+=dt; }
  harbor.draw(water,dt,light,flow,current,still);
  const tick=Math.floor(elapsed*30);
  if (stamp!==tick || force) {
    stamp=tick;
    paintClouds(elapsed);
    const bob=4.2*Math.sin(elapsed*1.17)+1.2*Math.sin(elapsed*2.31);
    const angle=.29*Math.sin(elapsed*.97+.5)+.07*Math.sin(elapsed*1.73);
    byId("bow").style.transform="translateY("+bob+"px) rotate("+angle+"deg)";
  }
}

function frame(now) {
  const dt=previous===undefined ? 0 : Math.max(0,(now-previous)/1000);
  previous=now;
  render(Math.min(.15,dt),false,dt);
  frameRequest=requestAnimationFrame(frame);
}

function setSceneActive(active) {
  byId("shop").toggleAttribute("data-scene-active",active);
  if (active && !frameRequest) {
    size();
    frameRequest=requestAnimationFrame(frame);
  } else if (!active && frameRequest) {
    cancelAnimationFrame(frameRequest);
    frameRequest=0;
    previous=undefined;
  }
}

function connectShop() {
  if (window.parent===window) return Promise.resolve(null);
  return new Promise(resolve=>{
    const connect=event=>{
      if (event.source!==window.parent || event.data?.type!=="gd:ithaca-shop:connect" || event.ports.length!==1) return;
      window.removeEventListener("message",connect);
      resolve(event.ports[0]);
    };
    window.addEventListener("message",connect);
    window.parent.postMessage({type:"gd:ithaca-shop:ready"},"*");
  });
}

// Capture the original art once, before the stock and basket views clone nodes.
const artImages=[...document.querySelectorAll("img[data-art]")];
const workshopImages=artImages.filter(img=>img.closest("#workshop"));
const ludogenImages=artImages.filter(img=>img.closest("#ludogen"));
const gestures=artImages.filter(img=>img.id.startsWith("keeper-"));
const marketImages=artImages.filter(img=>!ludogenImages.includes(img) && !workshopImages.includes(img) && !gestures.includes(img) && img.id!=="work-dust-art");
let batch=0;

// Chromium can defer the decode promise of an occluded frame. Prefer the
// decoded pixels, but a completed load with real dimensions is also drawable.
// A timeout alone must never turn a missing or broken image into a success.
async function decodeArt(image) {
  let timer;
  const events=new AbortController();
  const loaded=new Promise((resolve,reject)=>{
    const done=()=>{
      timer=setTimeout(()=>{
        if (image.complete && image.naturalWidth && image.naturalHeight) resolve();
        else reject(new Error("Не удалось открыть "+image.dataset.art));
      },1200);
    };
    if (image.complete && image.naturalWidth) done();
    else image.addEventListener("load",done,{once:true,signal:events.signal});
    image.addEventListener("error",reject,{once:true,signal:events.signal});
  });
  try { await Promise.race([image.decode(),loaded]); }
  finally { events.abort(); clearTimeout(timer); }
}

async function loadArt(port,images,rank=0) {
  const pending=images.filter(image=>!image.naturalWidth);
  if (!pending.length) return;
  if (!port) {
    await Promise.all(pending.map(async image=>{
      image.src="assets/"+image.dataset.art;
      await image.decode();
    }));
    return;
  }
  const id=++batch;
  const waiting=new Map(pending.map(image=>[image.dataset.art,image]));
  let timer;
  let receive;
  try {
    await new Promise((resolve,reject)=>{
      const progress=()=>{
        clearTimeout(timer);
        timer=setTimeout(()=>reject(new Error("Нет ответа при загрузке рисунков.")),45000);
      };
      receive=async ({data})=>{
        if (data?.batch!==id) return;
        if (data.type==="progress") { progress(); return; }
        if (data.type!=="art") return;
        const image=waiting.get(data.name);
        if (!image) return;
        progress();
        if (!(data.blob instanceof Blob)) {
          reject(new Error("Ошибка загрузки изображения "+data.name));
          return;
        }
        try {
          if (image.src.startsWith("blob:")) URL.revokeObjectURL(image.src);
          image.src=URL.createObjectURL(data.blob);
          await decodeArt(image);
          waiting.delete(data.name);
          if (!waiting.size) resolve();
        } catch (error) {
          port.postMessage({type:"invalid-art",name:data.name});
          reject(error);
        }
      };
      port.addEventListener("message",receive);
      port.start();
      progress();
      port.postMessage({type:"load-art",batch:id,names:[...waiting.keys()],rank});
    });
  } finally {
    clearTimeout(timer);
    port.removeEventListener("message",receive);
  }
}

// Yield between small groups of scanlines. The host can suspend the bake
// when the player approaches a bay or when a foreground transition starts.
let resumeLighting, lightingPaused;
async function yieldLighting() {
  if (globalThis.scheduler?.yield) await scheduler.yield();
  else await new Promise(resolve=>setTimeout(resolve,0));
  if (lightingPaused) await lightingPaused;
}

// A visit and a speculative load share the entire room, including its
// lighting and water. Publish only a fully assembled room to the frame loop.
let preparingWorkshop, dust, gestureArt;
let dealerArt;
function loadDealerArt(port){
  return dealerArt??=loadArt(port,ludogenImages,1).catch(error=>{
    dealerArt=undefined;
    throw error;
  });
}
function prepareWorkshop(port) {
  return preparingWorkshop ??= loadArt(port,workshopImages,1).then(async ()=>{
    await yieldLighting();
    harbor.workshop=await new ShopWorkshop(harbor).prepare();
  }).catch(error=>{
    preparingWorkshop=undefined;
    throw error;
  });
}
function warmDust(port) {
  if (reduced.matches) return;
  dust ??= loadArt(port,[byId("work-dust-art")],2).catch(()=>{ dust=undefined; });
}
function warmGesture(port) {
  if (reduced.matches) return;
  gestureArt ??= loadArt(port,gestures,2).then(()=>{
    harbor.actors.gesture=new KeeperGesture();
  }).catch(()=>{ gestureArt=undefined; });
}
async function start() {
  const port=scenePort=await connectShop();
  try {
    let background=false;
    port?.addEventListener("message",({data})=>{
      if (data?.type!=="throttle") return;
      if (data.wait) lightingPaused??=new Promise(resolve=>{ resumeLighting=resolve; });
      else { resumeLighting?.(); lightingPaused=resumeLighting=undefined; }
    });
    if (port) port.onmessage=({data})=>{
      if (data?.type==="viewport") setShopViewport(data);
      if (data?.type==="prepare") background=data.background;
    };
    // Only the masonry and paving contribute to the precomputed light maps.
    // Compute the same four samples while the other market images arrive.
    const plate = [byId("frame"),byId("column-volutes"),byId("column-palmettes"),byId("unlit"),byId("common-pavement")];
    const plateReady = loadArt(port,plate);
    const lighting = plateReady.then(async ()=>{
      await yieldLighting();
      paintPavement(byId("market-pavement").getContext("2d"),0);
      return StoaLight.lightMaps();
    });
    const room = Promise.all([plateReady,document.fonts.ready,
      loadArt(port,marketImages.filter(image=>!plate.includes(image)))]);
    const [maps] = await Promise.all([lighting,room.then(()=>{
      if (background) {
        // Start fetching the adjacent room while the market lighting bakes.
        // Entering the market never waits for the workshop.
        void prepareWorkshop(port).then(()=>{
          port.postMessage({type:"warm",section:"workshop"});
        },()=>port.postMessage({type:"warm",section:"unavailable"}));
        // Share the menu/prologue queue and its throttle with the workshop.
        // Failure here never blocks entering the market. A visit can retry.
        void loadDealerArt(port).catch(()=>{});
      }
    })]);
    await yieldLighting();
    water=new BayWater(byId("bay-water"));
    water.resize(576,565);
    await yieldLighting();
    size();
    harbor.start(maps);
    await yieldLighting();
    openShop(port,setSceneActive,background);
    new ResizeObserver(size).observe(byId("shop"));
    await yieldLighting();
    // Prepare one still frame. Only the host's open command starts the
    // animation clock, applies a save, or enables publishing purchases.
    render(0,true);
    port?.postMessage({type:"warm",section:"market"});
    world.style.visibility="visible";
    document.body.dataset.ready="true";
    if (port) port.postMessage({type:"loaded"});
    else { setSceneActive(true); warmGesture(port); }
  } catch (error) {
    if (!port) console.error(error);
    byId("shop-start").textContent="Лавка не загрузилась. Обнови страницу или открой её снова.";
    port?.postMessage({type:"load-error"});
  }
}
reduced.addEventListener("change",()=>{ if (harbor.actors) warmGesture(scenePort); });
let scenePort;
start();
