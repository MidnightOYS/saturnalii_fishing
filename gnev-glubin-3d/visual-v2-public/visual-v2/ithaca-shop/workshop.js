"use strict";

// The flame and column have the same registration as the shop, in 1920 ×
// 1080 units. The workshop has its own wall, tool rack and central opening.
const WorkshopLighting=(()=>{
  const {buffer,box,Receiver,lightMaps,mixLamp,chainShade,project,groundContact,onFloor}=StoaLight;

  function layer(id,x,y,w,h,screen=false,scale=1){
    const g=buffer(w*scale,h*scale),c=g.canvas;
    c.id=id;c.setAttribute("aria-hidden","true");
    Object.assign(c.style,{left:x/19.2+"%",top:y/10.8+"%",width:w/19.2+"%",height:h/10.8+"%"});
    if(screen)c.style.mixBlendMode="screen";
    byId("dock-map").before(c);
    return g;
  }

  function receiver(node,kind,w,h,sprite){
    // Static materials are read back once to calculate the highlight mask.
    const r=new Receiver(node,kind,w,h,sprite,!sprite);
    // Keep daylight and lamp reflections separate at sunset.
    r.sun=buffer(w,h);
    const canvas=r.sun.canvas;
    canvas.className=r.paint.canvas.className+" arch-light";
    canvas.setAttribute("aria-hidden","true");
    r.paint.canvas.before(canvas);
    if(kind==="craftsman")r.base.setTransform(-1,0,0,1,w,0);
    return r;
  }

  function sample(x,y,w,h){
    const g=buffer(w,h,true);
    // The last four half-resolution pixels are shared by the two paintings.
    if(x+w>1920)g.drawImage(byId("dock-return"),1916-x,-y,192,1080);
    g.drawImage(byId("workshop-frame"),x*2,y*2,w*2,h*2,0,0,w,h);
    try{return g.getImageData(0,0,w,h).data}
    catch(error){
      if(error.name!=="SecurityError")throw error;
      return null;
    }
  }

  // The actual alpha of the opening supplies the thickness of the reveal.
  // Read along the ray towards open sky, stopping at the first gap in stone.
  function archRim(g){
    const {width:w,height:h}=g.canvas,p=sample(482,204,w,h);
    if(!p)return;
    const image=g.createImageData(w,h),out=image.data;
    const clear=(x,y)=>p[4*(y*w+x)+3]<28;
    for(let j=0;j<h-1;j++){
      const y=j+204;
      for(let i=1;i<w-1;i++){
        const k=4*(j*w+i),x=i+482;
        if(!p[k+3] || p[k]<p[k+2]+4)continue;
        const sign=x<960?1:-1;
        const v=ithacaClamp((604-y)/310);
        const dx=sign*Math.sqrt(1-v*v);
        let hit=0;
        for(const z of [2,6,14,24,32]){
          if(clear(i+Math.round(z*dx),j+Math.round(z*v))){hit=z;break}
        }
        if(!hit)continue;
        const bevel=1.28*(1-hit/34)**2+.13;
        const t=bevel*(.12+p[k]/465)*ease((930-y)/110+.55)*p[k+3]/255;
        out[k]=255*t;out[k+1]=188*t;out[k+2]=92*t;out[k+3]=255;
      }
    }
    g.putImageData(image,0,0);
  }

  // Project the width of the passage onto the paving. Farther into the room
  // the penumbra widens. The grazing reflection catches chips and tile lips
  // but loses most of its energy in the recessed joints.
  function flagstones(day,evening){
    const w=1920,h=168,p=sample(0,912,w,h);
    const sun=day.createImageData(w,h),dusk=evening.createImageData(w,h);
    const l=k=>p?(p[k]*.31+p[k+1]*.55+p[k+2]*.14)/255:.56;
    for(let j=1;j<h-1;j++){
      const z=j-20, u=Math.max(0,z)/148;
      for(let x=1;x<w-1;x++){
        if(z<0 && (z< -12 || x<578 || x>1341))continue;
        const k=(x+j*w)*4,tone=l(k);
        const ridge=ithacaClamp((tone-l(k+4*w))*3.8+.6*(tone-l(k-4)));
        const stone=ease((tone-.19)/.39);
        const facet=stone*(.17+.59*tone+.66*ridge);
        const offset=x-960;
        const half=376+u*258,soft=17+u*144;
        const cone=ease(.5+(half-Math.abs(offset+23*u))/(2*soft));
        const reflection=1/(1+(offset/(253+143*u))**2);
        const spread=.56+.44*reflection;
        const glancing=.18+Math.max(0,.83-u*.84)+.17*ridge;
        const shaft=cone*spread*glancing;
        // Indirect light reaches the outer tiles under both actors.
        const bounce=.105*ease((956-Math.abs(offset))/356)*(.46+u);
        const bright=facet*(shaft+bounce);
        const amber=facet*ease(.5+(365+u*131-Math.abs(offset-103*u))/(78+161*u))*
          (.54+.24*reflection)*(.92-.65*u)+.32*facet*bounce;
        sun.data[k]=bright*298;sun.data[k+1]=bright*214;sun.data[k+2]=bright*114;
        dusk.data[k]=amber*294;dusk.data[k+1]=amber*110;dusk.data[k+2]=amber*42;
        sun.data[k+3]=dusk.data[k+3]=255;
      }
    }
    for(const {data} of [sun,dusk])data.copyWithin((h-1)*w*4,(h-2)*w*4,(h-1)*w*4);
    day.putImageData(sun,0,0);evening.putImageData(dusk,0,0);
  }

  // A highlight travels over the bright facets of wood, metal and hide.
  // Cache their painted ridges once, then vary the reflected direction
  // with the luminous centre of the flame (never the animation clock).
  function polish(r){
    const {width:w,height:h}=r.base.canvas;
    const mask=buffer(w,h);
    let p;
    try{p=r.base.getImageData(0,0,w,h).data}
    catch(error){
      if(error.name!=="SecurityError")throw error;
      return;
    }
    const relief=mask.createImageData(w,h),out=relief.data;
    const l=i=>(.3*p[i]+.58*p[i+1]+.12*p[i+2])*p[i+3]/65025;
    const rack=r.kind==="rack",smith=r.kind==="craftsman";
    for(let y=2;y<h-2;y++){
      const v=y/h;
      const exposure=rack ? 1 : smith ? .66*(1-ease((v-.14)/.46)) : .73*(1-ease((v-.27)/.57));
      if(!exposure)continue;
      for(let x=2,k=(y*w+2)*4;x<w-2;x++,k+=4){
        if(!p[k+3])continue;
        const light=l(k),ridge=ithacaClamp((light-l(k-w*8)) * 2.8);
        const sheen=rack ? light**2*.65+light*ridge : light**3*.25+light*ridge;
        out[k]=255;out[k+1]=132+86*light;out[k+2]=36+80*light;
        out[k+3]=255*sheen*exposure;
      }
    }
    mask.putImageData(relief,0,0);
    r.ridges=mask.canvas;
  }
  function glint(r,source){
    if(!r.ridges)return;
    const c=r.paint,g=r.edge,{width:w,height:h}=r.ridges;
    const rack=r.kind==="rack",smith=r.kind==="craftsman";
    const bend=(source.x-1654.5)*.009+(source.y-365)*.004;
    const v=(rack ? .55 : smith ? .16 : .30)+bend;
    const gleam=g.createLinearGradient(w*.5,h*(v-.5),w*.5+h*.21,h*(v+.5));
    const bright=rack ? .95 : .76;
    for(const [u,a] of [[0,.09],[.39,.24],[.48,bright],[.52,bright],[.63,.18],[1,0]])
      gleam.addColorStop(u,"rgba(255,255,255,"+a+")");
    g.globalCompositeOperation="copy";g.drawImage(r.ridges,0,0);
    g.globalCompositeOperation="destination-in";g.fillStyle=gleam;g.fillRect(0,0,w,h);
    c.globalCompositeOperation="lighter";c.drawImage(g.canvas,0,0);c.globalCompositeOperation="source-over";
  }

  return class WorkshopLighting {
    static prepare(){
      // Carry the reflected light across the joint in the paving.
      const span=1090+188;
      return lightMaps(sample(830,120,span,960),span);
    }
    constructor(workshop,maps){
      this.scene=workshop;
      const span=1090+188;
      this.maps=maps;
      this.rim=layer("dock-reveal",482,204,956,728,true);
      this.sun=layer("dock-day",0,912,1920,168,true);
      this.amber=layer("dock-evening",0,912,1920,168,true);
      this.waterlight=layer("dock-waterlight",456,912,1008,168,true);
      this.interference=buffer(252,84);
      this.wave=this.interference.createImageData(252,84);
      this.wall=layer("dock-reflected",830,120,span,960,true);
      this.rack=layer("dock-tool-shadow",1360,506,320,286,false,2);
      this.contact=layer("dock-contact",0,912,1920,168,false,2);
      this.shadows=layer("dock-shadows",0,912,1920,168);
      this.flame=new OilFlame(layer("dock-fire",1549.5,260,210,180,false,2));
      this.tools=receiver(byId("dock-tools"),"rack",512,353);
      this.master=receiver(byId("dock-craftsman"),"craftsman",504,896);
      this.hero=receiver(workshop.hero,"odysseus",442,884,workshop.heroIdle);
      this.creels=[receiver(byId("dock-basket").querySelector("img"),"shutWicker",464,464),
        receiver(byId("dock-leather"),"shutLeather",512,512)];
    }

    async prepare() {
      await yieldLighting();
      flagstones(this.sun,this.amber);
      await yieldLighting();
      archRim(this.rim);
      this.crown=this.scene.crown;
      // Either basket may be selected by the save at the moment of entry.
      for(const r of [this.master,this.tools,...this.creels]){
        await yieldLighting();
        r.sample();
        polish(r);
      }
    }

    layout(bag){
      const size=[sceneBounds().width,sceneBounds().height,bag.kind].join("/");
      if(this.lastFloor===size)return;
      if(this.crown!==this.scene.crown){
        archRim(this.rim);
        this.crown=this.scene.crown;
      }
      for(const r of [this.master,this.tools,this.hero,bag]){
        r.rect=box(r.node,this.scene.room);
        if(!r.rect.h || !r.rect.w)return;
        r.sample();
      }
      for(const r of this.creels)r.sun.canvas.hidden=r.paint.canvas.hidden=r!==bag;
      const g=this.contact;
      g.setTransform(2,0,0,2,0,-1824);g.clearRect(0,912,1920,168);
      for(const r of [this.hero,this.master,bag])groundContact(g,r.rect,r.kind);
      this.lastFloor=size;
    }

    // The shallow moving reflection uses the bay's time, not the fire's.
    // The grout and the shape of the daylight shaft stay stationary.
    caustics(flow,strength){
      const g=this.waterlight,tick=Math.floor(flow*24);
      g.canvas.style.opacity=strength;
      if(!strength || this.tideTick===tick)return;
      this.tideTick=tick;
      const p=this.wave.data,{width:w,height:h}=this.wave;
      for(let j=0,k=0;j<h;j++){
        const d=j/h,depth=7.1*Math.log(1+d*1.8);
        const fall=ease((1-d)*1.6)*ease(d*18);
        for(let i=0;i<w;i++,k+=4){
          const u=(i/w-.5)/(1+.46*d);
          const ax=18*u+1.6*Math.sin(depth*.81-flow*.66+u*5.8);
          const field=Math.sin(1.7*depth+ax+flow*1.7)+
            .62*Math.sin(3.1*depth-ax*.82-flow*2.7)+.42*Math.sin(2.4*ax+depth-flow*1.8);
          const crest=1/(1+field*field*8);
          const amplitude=fall*ease((.486-Math.abs(u))*9)*crest;
          p[k]=128*amplitude;p[k+1]=116*amplitude;p[k+2]=86*amplitude;p[k+3]=255;
        }
      }
      this.interference.putImageData(this.wave,0,0);
      g.globalCompositeOperation="copy";
      g.drawImage(this.interference.canvas,0,0,g.canvas.width,g.canvas.height);
      g.globalCompositeOperation="multiply";
      g.drawImage(this.sun.canvas,456,0,1008,168,0,0,1008,168);
    }

    lamp(source,power){
      const c=this.wall,tools=this.tools;
      c.save();
      mixLamp(c,this.maps,source);
      c.globalAlpha=1;
      c.globalCompositeOperation="destination-out";
      // Close to the stone, the rack only displaces its edge by a few
      // pixels. Occlude the flame component, leaving ambient light in place.
      project(c,tools.base.canvas,tools.rect,source,5.2,1.8,.89);
      chainShade(c,source);
      c.restore();
      c.canvas.style.opacity=Math.min(1,power);
      const g=this.rack;
      g.setTransform(2,0,0,2,-2720,-1012);
      g.clearRect(1360,506,320,286);
      project(g,tools.base.canvas,tools.rect,source,5.2,3.8,.22+.31*power);
      g.globalCompositeOperation="source-in";g.fillStyle="#0a0716";
      g.fillRect(1360,506,320,286);g.globalCompositeOperation="source-over";
    }

    floor(bag,source,day,dusk,night){
      const g=this.shadows;
      g.setTransform(1,0,0,1,0,-912);
      g.clearRect(0,912,1920,168);
      const a=this.hero.rect,b=bag.rect,m=this.master.rect;
      const hf=a.y+.986*a.h, mf=m.y+.995*m.h;
      const bf=b.y+b.h*(bag===this.creels[0] ? .962 : .907);
      // The centre of the passage is behind all three contacts. Perspective
      // foreshortens depth on the floor, especially near the back wall.
      const sun=day+.61*dusk;
      if(sun>0){
        const origin=960-58*dusk,stretch=1+.48*dusk;
        for(const [r,foot,opacity,soles] of [[this.hero,hf,.48,4],[this.master,mf,.46,0],[bag,bf,.52,0]]){
          const {x,w,h}=r.rect;
          const dx=(x+.5*w-origin)*h/1390*stretch;
          const dy=(foot-921)*h/(r===bag?410:504)*stretch;
          onFloor(g,r,foot,dx,dy,sun*opacity,3.25+.94*dusk,soles);
        }
      }
      // The bowl hangs behind the craftsman. Only the forward projection
      // reaches the floor. A lower flame lengthens both penumbras together.
      const lamp=source.power*(.05*day+.65*dusk+.96*night);
      const reach=(950-365)/(950-source.y);
      const sway=1654.5-source.x;
      onFloor(g,this.master,mf,(20+2.3*sway)*reach,m.h*.37*reach,.58*lamp,2.95);
      onFloor(g,bag,bf,(b.x+b.w/2-source.x)*.34*reach,b.h*.32*reach,.53*lamp,3.3);
      g.globalCompositeOperation="source-in";
      g.fillStyle="#08091b";g.fillRect(0,912,1920,168);
      g.globalCompositeOperation="source-over";
    }

    draw(seconds,[dusk,night],tide=seconds){
      const day=Math.max(0,1-dusk-night);
      // The dust effect keeps the original prop on screen until fully
      // covered. Follow that visible prop rather than the paid upgrade.
      const bag=this.creels[byId("dock-leather").hidden?0:1];
      const key=[Math.floor(seconds*60),dusk,night,sceneBounds().width,sceneBounds().height,bag.kind].join("/");
      if(this.last===key)return;
      this.layout(bag);
      if(!bag.rect?.h)return;
      this.last=key;
      // Same oil and wick as in the shop, with an independent draught.
      const source=this.source=this.flame.draw(seconds+3.74);
      const fire=source.power*(.23*day+.63*dusk+.97*night);
      this.lamp(source,fire);
      this.rim.canvas.style.opacity=day+.55*dusk;
      this.sun.canvas.style.opacity=day;
      this.amber.canvas.style.opacity=dusk;
      this.caustics(tide,day+.40*dusk);
      this.floor(bag,source,day,dusk,night);
      const arch={x:960-58*dusk,y:437+225*dusk};
      const sky=day+.62*dusk;
      this.hero.sample();
      this.hero.light(arch,.46*sky,true);
      for(const r of [this.tools,this.master,bag]){
        r.light(arch,sky*(r===bag ? .31 : .28),true);
        r.light(source,fire*(r===this.tools?1.12:1.18));
        glint(r,source);
      }
    }
  };
})();

// The outer harbour is painted in the 1600 × 1470 aperture, behind both
// the bobbing hull and the marble reveal. All dimensions are native 4K pixels.
class HarborBeacon {
  layer(id,x,y,w,h,mode=""){
    const g=StoaLight.buffer(w,h,id==="beacon-coast"),c=g.canvas;
    c.id=id;
    Object.assign(c.style,{left:x/16+"%",top:y/14.7+"%",width:w/16+"%",height:h/14.7+"%"});
    if(mode==="stone")c.className="work-tone";
    if(mode==="light")c.style.mixBlendMode="screen";
    byId("dock-view").append(c);
    return g;
  }

  constructor(){
    // The arch jamb cuts the bridge exactly at the crown of the span.
    const g=this.coast=this.layer("beacon-coast",520,360,1080,524,"stone");
    const shore=byId("islet-art");
    g.imageSmoothingQuality="high";
    g.drawImage(shore,16,97,1264,526);
    // Contact along the curve of the lowest step on the landing.
    g.save();
    g.translate(480,404);
    g.scale(1,.082);
    const shade=g.createRadialGradient(0,0,128,0,0,209);
    shade.addColorStop(0,"#3b1a2ed0");
    shade.addColorStop(1,"#3b1a2e00");
    g.fillStyle=shade;
    g.fillRect(-210,-210,420,420);
    g.restore();
    g.drawImage(byId("beacon-art"),292,67,376,376);

    this.mirror=this.layer("beacon-reflection",520,854,1080,132);
    const spray=this.layer("beacon-surf",534,815,862,120);
    spray.canvas.style.height=72/14.7+"%";
    this.wash=new RockWash(spray.canvas,shore,{
      edge:[[0,545],[150,545],[280,548],[370,546],[415,549],[460,546],[680,548],
        [730,546],[876,548],[1000,548],[1180,543],[1280,546],[1370,545],[1480,543]],
      // Row 546 is the waterline. RockWash profiles are in half units.
      inset:0,scale:263/724,offset:-546*263/724
    });
    this.spill=this.layer("beacon-light",744,420,512,400,"light");
    // The lip is at (625,461) on the 1254² artwork. Keep the centre
    // opening clear, right through the bronze stand and both arcades.
    this.flame=new OilFlame(this.layer("beacon-flame",790,293,420,360));
  }

  // Bake the response to light at four extremes of the flame's motion.
  // Read the ungraded artwork once. Alpha cuts the warm light out of the
  // gaps, while the painted flutes and bronze ornament modulate the relief.
  async prepare(){
    const {width:w,height:h}=this.spill.canvas;
    this.faces=[];
    let art;
    try{art=this.coast.getImageData(224,60,w,h).data}
    catch(e){
      if(e.name!=="SecurityError")throw e;
      // Only a loose file:// preview may block readback of local PNGs.
      return;
    }
    for(const sy of [-58,-18])for(const sx of [-18,18]){
      await yieldLighting();
      const g=StoaLight.buffer(w,h),frame=g.createImageData(w,h),out=frame.data;
      for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k+=4){
        if(!art[k+3])continue;
        // Coordinates relative to the lip, in the same camera as the flame.
        const x=i-256,y=j-145,r=Math.abs(x);
        const dx=x-sx,dy=y-sy;
        const fall=1/(1+(dx*dx+dy*dy)/10600);
        const paint=(art[k]*.62+art[k+1]*.38)/255;
        const relief=(art[k]-art[k-4])*.0024;
        let light;
        if(y>=139){
          // The legs of the stand break the light along the first tread.
          const contact=ease((y-139)/28),ledge=1-ease((y-140)/32);
          const shade=.32+.68*ease((Math.abs(x+sx*.48)-22)/26);
          light=fall*(.99+ledge*1.5*shade)*(.34+.66*paint);
          light*=1-.56*contact*ease((y-177)/66);
        }else if(r<62 && y>=-6){
          // A brass rim picks up the fire directly. The flared bowl masks
          // most of the stem, except for its narrow polished edges.
          const rim=Math.exp(-Math.abs(y-2)*.24);
          const glint=Math.max(0,1-Math.abs(x-sx*.74)/41);
          light=(.12+paint**2*(1.49+glint)+rim*(1+glint*.65))*fall;
        }else{
          // Three round shafts on each side. Their inward-facing sides
          // catch the flame; the outer columns see it at a grazing angle.
          const axis=r<100?77:r<130?117:143;
          const face=ithacaClamp(.36+(axis-r)/19);
          const inner=1-ease((r-44)/67);
          const side=.12+(.32+.99*inner)*(.16+.93*face);
          const cornice=.14+1.38*inner+.45*ease((y+85)/22);
          const facing=mix(cornice,side,ease((y+66)/23));
          light=fall*(facing*1.66)*(.36+.77*paint-Math.sign(x)*relief);
        }
        const value=Math.max(0,light)*ease((256-r)/38)*ease((255-y)/28);
        out[k]=251*value;
        out[k+1]=value*(98+47*Math.min(1,value));
        out[k+2]=value*(19+32*Math.min(1,value));
        out[k+3]=art[k+3];
      }
      g.putImageData(frame,0,0);
      this.faces.push(g.canvas);
    }
  }

  illuminate(x,y,energy){
    const c=this.spill;
    const u=ithacaClamp(.5+x/36),v=ithacaClamp((y+58)/40);
    c.clearRect(0,0,512,400);
    c.globalCompositeOperation="lighter";
    this.faces.forEach((face,i)=>{
      c.globalAlpha=(i%2?u:1-u)*(i<2?1-v:v);
      c.drawImage(face,0,0);
    });
    c.canvas.style.opacity=Math.min(1,energy);
  }

  // Sample the shore in broken, foreshortened strips. The current moves
  // the wavelets; the visible core of the flame supplies their gold glints.
  reflect(flow,x,energy){
    const c=this.mirror;
    const exposure=1-.28*this.dusk-.63*this.night;
    c.clearRect(0,0,1080,132);
    for(let i=0;i<48;i++){
      const y=i*2,depth=i/48;
      const drift=Math.sin(i*1.45+flow*2.7)+.62*Math.sin(i*.68-flow*4.2);
      const lift=2.8*i+Math.abs(drift)*(3+12*depth);
      c.globalAlpha=exposure*(.15+.048*drift)*(1-depth)**2;
      c.drawImage(this.coast.canvas,0,492-lift,1080,5,drift*(4+16*depth),y,1080,2);
    }
    c.globalCompositeOperation="lighter";
    for(let i=0;i<66;i++){
      const v=i/66;
      const a=i*2.31+flow*2.7,b=i*.85-flow*3.1;
      const pulse=.5+.5*Math.sin(b+.9*Math.sin(a));
      const d=(29+v*60)*(Math.sin(a*.36)+Math.cos(b*1.57))*.56;
      const center=480+x*.7+d;
      const y=i*1.96+1.6*Math.sin(a),w=9+22*pulse+8*Math.cos(b);
      c.globalAlpha=energy*(.11+.58*pulse**2)*(1-v)**.8;
      c.fillStyle=i%4?"#f37924":"#ffca56";
      c.beginPath();
      c.moveTo(center-w,y);
      c.lineTo(center+.3*w,y-1.6*pulse);
      c.lineTo(center+w,y+.6*Math.sin(b));
      c.lineTo(center-.23*w,y+1.6*pulse);
      c.fill();
    }
    c.globalCompositeOperation="source-over";
    c.globalAlpha=1;
  }

  draw(t,[dusk,night],flow){
    const tick=Math.floor(t*30);
    if(this.tick===tick && this.night===night && this.dusk===dusk)return;
    this.tick=tick;this.dusk=dusk;this.night=night;
    const {offsetX:x,offsetY:y,power}=this.flame.draw(t*.91+11.37);
    const energy=(.135+.39*dusk+.79*night)*power;
    this.illuminate(x,y,energy);
    this.reflect(flow,x,energy);
    this.wash.paintAt(flow,[dusk,night]);
  }
}

// The workshop shares the shop inventory, time of day and camera.
class ShopWorkshop {
  constructor(harbor) {
    this.harbor=harbor;
    this.room=byId("workshop");
  }
  async prepare() {
    this.masonry();
    const maps=await WorkshopLighting.prepare();
    await yieldLighting();
    this.camera=byId("panorama");
    this.sky=byId("dock-sky").getContext("2d",{alpha:false});
    this.clouds=byId("dock-clouds").getContext("2d");
    this.water=new BayWater(byId("dock-water"),"dock-bank");
    this.water.resize(1600,710);
    await yieldLighting();
    this.ripples=byId("dock-ripples").getContext("2d");
    this.boat=byId("dock-boat");
    this.masonry();
    this.beacon=new HarborBeacon();
    await this.beacon.prepare();
    await yieldLighting();
    // Back the joint with the actual velvet and floor. Fractional CSS pans
    // can round the edges of the two composited rooms in opposite directions.
    const wall=byId("workshop-art");
    byId("room-joint").getContext("2d").drawImage(byId("workshop-frame"),0,0,8,2160,0,0,8,2160);
    this.signs();
    this.hero=byId("odysseus").cloneNode(true);
    this.hero.id="dock-odysseus";
    this.hero.className="workshop-actor";
    this.room.append(this.hero);
    this.heroIdle=new OdysseusIdle(this.hero);
    this.lighting=new WorkshopLighting(this,maps);
    await this.lighting.prepare();
    await yieldLighting();
    this.masonry();
    // Prime the adjacent view once, without starting an off-screen loop.
    if(this.harbor.clouds) this.paint(this.harbor.clock().light,flow,reduced.matches);
    return this;
  }

  // Trace the OUTSIDE of the painted stones once. A geometric ellipse would
  // lift a strip of teal marble along with the blocks and cut across its veins.
  traceVault(g) {
    const path=new Path2D();
    let data;
    try{data=g.getImageData(1000,582,1840,664).data}
    catch(error){
      if(error.name!=="SecurityError")throw error;
      // A loose file:// preview may not grant canvas readback.
      path.ellipse(1920,1246,917,670,0,Math.PI,2*Math.PI);
      return path;
    }
    const sides=[[],[]];
    for(let y=0;y<664;y++){
      for(const side of [0,1]){
        for(let i=0;i<920;i++){
          const x=side ? 1839-i : i,k=4*(y*1840+x);
          if(data[k]>124 && data[k]>data[k+2]+9 && data[k+3]>192){
            sides[side].push([1000+x+(side?2:-2),y+581]);
            break;
          }
        }
      }
    }
    path.moveTo(1007,1246);
    for(const [x,y] of [...sides[0].reverse(),...sides[1]])path.lineTo(x,y);
    path.lineTo(2831,1246);
    return path;
  }

  // Lay out the vault from the original 4K painting. The top of the papyrus
  // has a responsive inset, so move the curved courses as one rigid piece.
  masonry() {
    const paper=byId("dock-map").getBoundingClientRect();
    const room=this.room.getBoundingClientRect();
    if(!room.height)return;
    const top=Math.round((paper.top-room.top)*2160/room.height);
    if(this.crown===top)return;
    this.crown=top;
    const rise=586-top, spring=1246-rise;
    const wall=byId("workshop-art"),g=byId("workshop-frame").getContext("2d",{willReadFrequently:true});
    g.clearRect(0,0,3840,2160);
    const sx=wall.naturalWidth/3840,sy=wall.naturalHeight/2160;
    g.drawImage(wall,0,0,3840,2160);
    // Remove the old extra darkening on the last 34 pixels of wall.
    const band=g.getImageData(0,1830,3840,34);
    for(let i=0;i<34;i++){
      const end=i+.5<32.2?0:1;
      const a=end?[32.2,18,19,35,.4]:[0,16,16,33,0];
      const b=end?[35.7,23,19,42,128/255]:[32.2,18,19,35,.4];
      const f=(i+.5-a[0])/(b[0]-a[0]),alpha=mix(a[4],b[4],f);
      for(const [x0,x1] of [[32,1010],[2830,3413]])for(let x=x0;x<x1;x++)for(let c=0;c<3;c++){
        const j=4*(i*3840+x)+c;
        band.data[j]=(band.data[j]-alpha*mix(a[c+1],b[c+1],f))/(1-alpha);
      }
    }
    g.putImageData(band,0,1830);
    paintPavement(g,1,1864);
    g.save();
    // Only the area inside the outer curve moves. The rest of the wall,
    // frieze, bottom courses, seams at the sill and paving stay registered.
    this.outline??=this.traceVault(g);
    const mask=new Path2D(this.outline);
    mask.lineTo(2831,1486+rise);mask.lineTo(1007,1486+rise);mask.closePath();
    g.translate(0,-rise);g.clip(mask);g.translate(0,rise);
    g.clearRect(1000,410,1840,1076);
    const course=(y,h,dest,height)=>g.drawImage(wall,1000*sx,y*sy,1840*sx,h*sy,1000,dest,1840,height);
    course(410+rise,spring-410,410,spring-410);
    // Insert another whole pair of stones below the springing. Distribute
    // the difference over three courses, joining in the recessed mortar.
    const joint=spring+Math.round((1486-spring)/3);
    course(1486,120,spring,joint-spring);
    course(1246,240,joint,1486-joint);
    g.restore();
  }

  signs() {
    const blank=byId("price-plate").cloneNode();
    blank.removeAttribute("id");
    blank.className="price-side";
    for (const sign of this.room.querySelectorAll(".price")) {
      // The plaque activates the item on click, without transferring hover as a label would.
      sign.addEventListener("click",()=>byId(sign.dataset.item).click());
      sign.prepend(blank.cloneNode());
      sign.append(blank.cloneNode());
    }
    const atlas=byId("catch-atlas");
    const scaleX=atlas.naturalWidth/catchAtlas.w, scaleY=atlas.naturalHeight/catchAtlas.h;
    const src=IthacaTrade.art(basketTrade.kind).src.map((value,index)=>value*(index%2 ? scaleY : scaleX));
    byId("dock-basket-cost").querySelector("span").textContent=basketTrade.price;
    const ray=byId("dock-basket-cost").querySelector("canvas");
    const pen=ray.getContext("2d");
    pen.imageSmoothingQuality="high";
    pen.drawImage(atlas,...src,0,0,ray.width,ray.height);
  }

  skyAt(t,[d,n]) {
    if(this.dusk!==d || this.night!==n) {
      paintSky(d,n,this.sky);
      this.dusk=d;
      this.night=n;
    }
    const tick=Math.floor(t*30);
    if(tick===this.tick)return;
    this.tick=tick;
    const c=this.clouds;
    c.clearRect(0,0,1600,650);
    c.globalAlpha=.96;
    // Lift all four paintings by 136 harbour pixels, leaving the shop
    // window, cloud silhouettes, phase and wind speed untouched.
    const period=5390,drift=t*wind[0]%period;
    for(const {tile,x,y} of this.harbor.clouds) {
      const start=x+430+drift;
      for(const left of [start,start-period,start+period]) {
        if(left<1600 && left+tile.width>0)c.drawImage(tile,left,y-150);
      }
    }
  }

  waterline(t) {
    // Brush marks sampled from the bay meet the lowest strake. Their
    // motion follows the current rather than the roll of the boat.
    const c=this.ripples,art=byId("bay-light-art"),sx=art.naturalWidth/1600,sy=art.naturalHeight/330;
    const tick=Math.floor(t*30);
    if(this.lastWave===tick)return;
    this.lastWave=tick;
    c.clearRect(0,0,1340,62);
    for(let i=0;i<10;i++) {
      const [x,y,w,h,,,,period,delay]=this.harbor.facets[i%this.harbor.facets.length];
      const age=(t/period+delay+i*.27)%1, peak=Math.sin(Math.PI*age)**2;
      const span=(i%2?175:113)*(1+.18*peak);
      c.globalAlpha=peak*(i%3 ? .55 : .75);
      c.drawImage(art,x*sx,y*sy,w*sx,h*sy,125+i*114+(age-.5)*68-span/2,
        20+7*Math.sin(i*2.7+t*.74),span,span*h/w*.47);
    }
  }

  draw(light,flow,still) {
    // Both rooms draw only during a pan. Reversing the CSS transition
    // keeps the camera at its current position and the waves in phase.
    const moving=this.camera.inert && this.camera.getAnimations().length>0;
    if(!moving && this.camera.inert){
      this.camera.inert=false;this.harbor.ludogen?.sync();
    }
    if(!moving && this.room.inert)return false;
    this.paint(light,flow,still);
    return !moving && !this.room.inert;
  }

  paint(light,flow,still) {
    const t=still?0:this.harbor.seconds;
    this.skyAt(t,light);
    this.water.draw([280,0,1040,460],[280,1040,52,0],light,flow);
    this.waterline(flow);
    this.beacon.draw(t,light,still?0:flow);
    const bob=1.04*Math.sin(t*1.17)+.25*Math.sin(t*2.31);
    const roll=.29*Math.sin(t*.97+.5)+.07*Math.sin(t*1.73);
    this.boat.style.transform="translateY("+bob+"%) rotate("+roll+"deg)";
    this.heroIdle.draw(t,still);
    this.lighting.draw(t,light,still?0:flow);
  }
}

// One transparent sequence, rendered by bake-workshop-dust.cjs. Its
// opaque middle covers the price as well as both shapes of the basket.
class WorkshopBuild {
  constructor(sync) {
    this.sync=sync;
    this.canvas=byId("work-dust");
    this.ctx=this.canvas.getContext("2d");
    this.art=byId("work-dust-art");
    this.frame=now=>{
      const index=Math.max(0,Math.floor((now-this.start)/40));
      if (index>=64) return this.stop();
      if (index!==this.index) this.paint(index);
      if (this.covering && index>=24) {
        this.covering=false;
        this.sync();
      }
      this.raf=requestAnimationFrame(this.frame);
    };
  }

  play(sound) {
    this.voice=sound.play("workshop-build");
    if (reduced.matches || !this.art.naturalWidth) return;
    this.active=this.covering=true;
    this.start=performance.now();
    this.paint(0);
    this.canvas.hidden=false;
    this.raf=requestAnimationFrame(this.frame);
  }

  stop() {
    this.voice?.pause();
    this.voice=null;
    if (!this.active) return;
    cancelAnimationFrame(this.raf);
    this.canvas.hidden=true;
    this.active=this.covering=false;
    this.sync();
  }

  paint(index) {
    this.index=index;
    const size=this.art.naturalWidth/8;
    this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height);
    this.ctx.drawImage(this.art,(index%8)*size,Math.floor(index/8)*size,size,size,
      0,0,this.canvas.width,this.canvas.height);
  }
}
