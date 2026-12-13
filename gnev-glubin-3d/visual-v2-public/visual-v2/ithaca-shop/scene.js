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
  const density=Math.min(4,Math.max(3,2*devicePixelRatio));
  for (const button of document.querySelectorAll(".lintel button")) {
    const rect=button.getBoundingClientRect(), style=getComputedStyle(button);
    const w=Math.round(rect.width*density), h=Math.round(rect.height*density);
    if(!w||!h)continue;
    let [ink,cut]=button.querySelectorAll("canvas");
    if(ink?.width===w&&ink.height===h)continue;
    if(!ink){
      ink=document.createElement("canvas");
      ink.setAttribute("aria-hidden","true");
      cut=ink.cloneNode();
      button.append(ink,cut);
      button.classList.add("etched");
    }
    const size=parseFloat(style.fontSize)*density;
    const c=ink.getContext("2d");
    ink.width=cut.width=w;
    ink.height=cut.height=h;
    c.font=size+"px "+style.fontFamily;
    c.letterSpacing=style.letterSpacing==="normal"?"0px":parseFloat(style.letterSpacing)*density+"px";
    c.textAlign="center";
    const label=button.textContent.trim(), m=c.measureText(label);
    c.fillStyle="#290801";
    c.fillText(label,w/2,(h+m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2);

    // Recessed chisel facets: the top and left inside edges are in shade;
    // a thin rim below catches sunlight. Let the actual marble show through.
    const pen=cut.getContext("2d",{willReadFrequently:true});
    pen.filter="blur("+Math.max(.65,size*.0065)+"px)";
    pen.drawImage(ink,0,0);
    pen.filter="none";
    const mask=pen.getImageData(0,0,w,h).data;
    const layer=pen.createImageData(w,h), out=layer.data;
    const a=i=>mask[i+3]/255;
    const step=Math.max(2,Math.round(size*.039));
    const offset=4*(step*w+Math.round(.48*step));
    const fine=4*(Math.ceil(step*.45)*w+Math.ceil(step*.25));
    for(let i=offset;i<mask.length-offset;i+=4){
      const center=a(i), up=.48*a(i-fine)+.52*a(i-offset), down=.48*a(i+fine)+.52*a(i+offset);
      if(!center&&!up&&!down)continue;
      const dark=center*(1-up)*.83+(1-center)*down*.11;
      const light=(1-center)*up*1.12+center*(1-down)*.23;
      const f=light-dark;
      out[i]=f>0?255:32;
      out[i+1]=f>0?245:12;
      out[i+2]=f>0?219:5;
      out[i+3]=255*Math.abs(f);
    }
    pen.putImageData(layer,0,0);
    // Pick up the veining from the section of cornice directly underneath.
    c.globalCompositeOperation="source-atop";
    c.globalAlpha=.29;
    c.filter="contrast(2.6) brightness(.42) sepia(.52)";
    const scene=sceneBounds();
    const sx=3840/scene.width,sy=2160/scene.height;
    c.drawImage(byId("frame"),(rect.x-scene.x)*sx,(rect.y-scene.y)*sy,
      rect.width*sx,rect.height*sy,0,0,w,h);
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

function setShopViewport({width,height}) {
  if (!Number.isFinite(width) || width<=0 || !Number.isFinite(height) || height<=0) return;
  const viewport=byId("shop-scroll");
  const firstPortraitSize=width<height && !viewport.hasAttribute("data-panning");
  viewport.style.inlineSize=width+"px";
  viewport.style.blockSize=height+"px";
  viewport.toggleAttribute("data-panning",width<height);
  if (firstPortraitSize) viewport.scrollLeft=(viewport.scrollWidth-width)/2;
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

// Only the lit portion moves. The underlying grout and the sill stay registered.
function paintFloor(d,n){
  floor.clearRect(0,0,2320,310);
  if(!(d+n))return;
  floor.save();
  floor.beginPath();floor.moveTo(0,4);floor.lineTo(500,5);floor.lineTo(503,22);
  floor.lineTo(645,23);floor.lineTo(674,15);floor.lineTo(2320,15);
  floor.lineTo(2320,310);floor.lineTo(0,310);floor.closePath();floor.clip();
  floor.drawImage(byId("overcast"),0,0);
  floor.globalCompositeOperation="destination-out";
  // Clip the outside of the pass on naturally shaded tiles.
  const blend=floor.createLinearGradient(1950,0,2320,0);
  blend.addColorStop(0,"transparent");blend.addColorStop(1,"black");
  floor.fillStyle=blend;floor.fillRect(1950,0,370,310);
  const fade=floor.createLinearGradient(0,248,0,305);
  fade.addColorStop(0,"transparent");fade.addColorStop(1,"black");
  floor.fillStyle=fade;floor.fillRect(0,248,2320,62);
  const close=ithacaClamp(.63*d+n);
  if(n<1){
    floor.save();
    floor.translate(200,68);
    floor.transform(1,.067,0,1,0,0);
    floor.scale(2540*(1-close)+100,225*(1-close)+35);
    const cone=floor.createRadialGradient(0,0,0,0,0,1);
    cone.addColorStop(0,"black");cone.addColorStop(.63,"black");cone.addColorStop(1,"transparent");
    floor.fillStyle=cone;floor.globalAlpha=(1-n)*(1-.11*d);floor.fillRect(-1,-1,2,2);
    floor.restore();
  }
  floor.restore();
  floor.canvas.style.opacity=String(ease((d+n)/.28));
}

function grade([d,n]){
  const sun=Math.max(0,1-d-n);
  const m=bayLightGrades.day.map((v,i)=>v*sun+bayLightGrades.evening[i]*d+bayLightGrades.night[i]*n);
  byId("matrix").setAttribute("values",m.map(x=>x.toFixed(5)).join(" ")+" 0 0 0 1 0");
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

async function loadArt(port) {
  const images=[...document.querySelectorAll("img[data-art]")];
  if (!port) {
    await Promise.all(images.map(async image=>{
      image.src="assets/"+image.dataset.art;
      await image.decode();
    }));
    return;
  }
  const waiting=new Map(images.map(image=>[image.dataset.art,image]));
  await new Promise((resolve,reject)=>{
    let decoded=0;
    port.onmessage=async ({data})=>{
      if (data?.type==="viewport") { setShopViewport(data); return; }
      if (data?.type!=="art") return;
      const image=waiting.get(data.name);
      if (!image) return;
      waiting.delete(data.name);
      if (!(data.bytes instanceof ArrayBuffer)) {
        reject(new Error("Ошибка загрузки изображения "+data.name));
        return;
      }
      // The isolated frame must create the image URL itself for readable canvases.
      image.src=URL.createObjectURL(new Blob([data.bytes],{type:"image/webp"}));
      try {
        await image.decode();
        if (++decoded===images.length) resolve();
      } catch (error) { reject(error); }
    };
    port.postMessage({type:"load-art",names:[...waiting.keys()]});
  });
}

async function start() {
  const port=await connectShop();
  try {
    await Promise.all([document.fonts.ready,loadArt(port)]);
    water=new BayWater(byId("bay-water"));
    water.resize(576,565);
    size();
    harbor.start();
    openShop(port,setSceneActive);
    new ResizeObserver(size).observe(byId("shop"));
    size();
    render(0,true);
    world.style.visibility="visible";
    document.body.dataset.ready="true";
    if (port) port.postMessage({type:"loaded"});
    else setSceneActive(true);
  } catch (error) {
    console.error(error);
    byId("shop-start").textContent="Лавка не загрузилась. Обнови страницу или открой её снова.";
    port?.postMessage({type:"load-error"});
  }
}

start();
