"use strict";

// Coordinates in the 1920 × 1080 painting. Reconstruct the plume at twice
// that density. A parcel higher up the flame left the wick earlier, so the
// same draught travels up the plume, never translating it as a rigid sprite.
class OilFlame {
  constructor(canvas){
    this.view=canvas;
    this.blur="filter" in canvas;
    if(!this.blur){
      const small=document.createElement("canvas");
      small.width=12;small.height=15;
      this.small=small.getContext("2d");
    }
    this.wick=document.createElement("canvas");
    this.wick.width=196;
    this.wick.height=240;
    this.ctx=this.wick.getContext("2d");
    this.fire=this.ctx.createImageData(196,240);
    // All pixels in one scanline sample the same four vertical noise coordinates.
    this.rows=Array.from({length:4},()=>({offset:0,mix:0}));
    this.sampleRow={offset:0,mix:0};
    const noise=this.noise=new Float32Array(256*256);
    let seed=4447;
    for(let i=0;i<noise.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      noise[i]=seed/2147483648-1;
    }
  }
  wind(x,y){
    this.setRow(this.sampleRow,y);
    return this.windX(x,this.sampleRow);
  }
  setRow(row,y){
    const v=Math.floor(y),b=y-v;
    row.offset=(v&255)<<8;
    row.mix=b*(b*(3-2*b));
  }
  windX(x,row){
    const u=Math.floor(x),i=row.offset,j=(i+256)&65535,b=row.mix;
    let a=x-u;
    a*=a*(3-2*a);
    const grid=this.noise,l=u&255,r=(u+1)&255;
    return (grid[i+l]*(1-a)+grid[i+r]*a)*(1-b)+(grid[j+l]*(1-a)+grid[j+r]*a)*b;
  }
  draw(t){
    const c=this.view,p=this.fire.data;
    const [curl,detail,turn,skin]=this.rows;
    const draft=this.wind(t*.85,14), feed=this.wind(2.4*t,18);
    const height=72+12*feed+8*this.wind(5*t,2)+6*Math.sin(6.7*t);
    let flux=0,cx=0,cy=0;
    for(let j=0;j<240;j++){
      const y=116-j*.5, h=Math.max(0,y/height);
      const age=t-y*.0056, ascent=y*.067-11*t;
      const lean=12*draft+8*this.wind(2.6*age,25);
      const spine=(.20+h*.89)*lean+(1.6+9.7*h)*this.wind(4*age,ascent*.48);
      const core=(.72+.28*ease((y+1)/10))*Math.max(1,14.4-9.4*h+3.6*this.wind(2,ascent*.36));
      const fork=3+7*this.wind(5,ascent*.58);
      const left=spine*.5-10-fork*h,right=spine*.68+10+fork*h;
      const hl=.54+.23*this.wind(4*age,7),hr=.59+.28*this.wind(4*age,3);
      // Beyond these three bands each heat term is below -.60. The surface
      // noise adds at most .448 and alpha starts at -.112. Keep the wide root
      // for y<8 and include the maximum displacement of sx from x.
      // 1.37 core widths and 12 px bound the main flame and side lobes
      // respectively, even at their maximum heat and width.
      const bend=5+5.4*h;
      const lo=y<8?-39:Math.min(spine-1.37*core,left-12,right-12)-bend;
      const hi=y<8?39:Math.max(spine+1.37*core,left+12,right+12)+bend;
      const foldFade=ease(h*4),topFade=ease((1.42-h)*5);
      this.setRow(curl,ascent*.63);
      this.setRow(detail,ascent*1.39);
      this.setRow(turn,ascent*.94);
      this.setRow(skin,ascent*2.7);
      // The wick never paints outside |x| <= 39. These columns start transparent.
      for(let i=20,k=(j*196+20)*4;i<177;i++,k+=4){
        const x=i*.5-49;
        // The near, curved bronze lip occludes the root of the flame.
        if(x<lo || x>hi || y<.90-.002*x*x || h>1.42){p[k+3]=0;continue}
        const swirl=this.windX(x*.071+age,curl);
        const ripple=this.windX(x*.14+swirl,detail);
        const sx=x+(3.2+5.4*h)*swirl+1.8*ripple;
        const twist=this.windX(1.7*age+.07*sx,turn);
        const fold=Math.abs(sx-spine-5*twist-3*swirl);
        const main=.96-.92*h-.84*((sx-spine)/core)**2-(.28+.09*swirl)*foldFade/(1+fold*fold*.14);
        const a=hl-h-.54*((sx-left)/(6.6-2*h))**2;
        const b=hr-h-.52*((sx-right)/(6.8-2*h))**2;
        const surface=.13*swirl+.118*ripple+.16*twist+.04*this.windX(x*.29+swirl,skin);
        // Merge three burning sheets, with thinner, broken curls above them.
        const heat=Math.max(main,a,b)+.16*Math.max(0,Math.min(main,Math.max(a,b))+.28)+surface;
        const root=.53-y/11-Math.abs(x)*.022+.08*swirl;
        const e=Math.max(heat,root);
        const alpha=ease((e+.112)/.32)*topFade*ease((39-Math.abs(x))*.32);
        if(!alpha){p[k+3]=0;continue}
        p[k]=231+55*e;
        p[k+1]=52+192*ease((e+.062)/.64)+17*e;
        p[k+2]=4+48*ease(e/.52)+159*ease((e-.42)/.55);
        p[k+3]=255*alpha;
        const energy=alpha*(.22+Math.max(0,e));
        flux+=energy;cx+=x*energy;cy+=y*energy;
      }
    }
    this.ctx.putImageData(this.fire,0,0);
    c.clearRect(0,0,420,360);
    // Light scattering follows the actual hot contours, including detached tips.
    c.save();
    c.globalCompositeOperation="lighter";
    if(this.blur){
      for(const [width,amount] of [[22,.48],[7,.48],[2,.36]]){
        c.filter="blur("+width+"px)";
        c.globalAlpha=amount;
        c.drawImage(this.wick,112,40);
      }
    }else{
      this.small.globalCompositeOperation="copy";
      this.small.drawImage(this.wick,0,0,12,15);
      c.globalAlpha=.54;
      c.drawImage(this.small.canvas,99,29,222,262);
    }
    c.restore();
    c.drawImage(this.wick,112,40);
    // A few very short-lived pinpricks of burning oil.
    for(let n=0;n<3;n++){
      const f=(t*.46+n*.316)%1;
      if(f>.24)continue;
      const u=f/.24;
      const x=210+36*this.wind(n,Math.floor(t*.46+n*.316))+u*27*draft+4*Math.sin(7*u);
      const y=214-u*(135+26*n);
      c.fillStyle="rgba(255,195,82,"+(.8*Math.sin(Math.PI*u))+")";
      c.beginPath();c.ellipse(x,y,1.15*(1-u*.6),2.7-u,-draft,0,2*Math.PI);c.fill();
    }
    // Integrate the luminous volume. All receivers use this one source,
    // with an exposure shoulder to keep the room from flashing.
    return {
      // Centroid relative to the wick in the flame's own 420 × 360 canvas.
      // Outdoor beacons use this directly, indoor receivers use room space.
      offsetX:2*cx/flux,offsetY:-2*cy/flux,
      x:1654.5+cx/flux*1.68,
      y:396-1.61*cy/flux,
      power:.77+.43*ease((flux-1375)/3550),
      flux
    };
  }
}

// Screen-space relief for the fixed camera. Units are half the painting's
// pixels. Depth is measured out from the back wall towards the viewer.
const StoaLight=(()=>{
  const W=1090,H=960,X=830,Y=120;
  const brackets=[
    [1023,1456,328,1074,1402],
    [887,1601,469,960,1529],
    [887,1602,615,963,1530]
  ];
  function buffer(w,h,read=false){
    const c=document.createElement("canvas");
    c.width=w;c.height=h;
    return c.getContext("2d",{willReadFrequently:read});
  }
  function layer(id,x,y,w,h,scale=1,screen=false){
    const g=buffer(w*scale,h*scale),c=g.canvas;
    c.id=id;
    Object.assign(c.style,{left:2*x+"px",top:2*y+"px",width:2*w+"px",height:2*h+"px"});
    if(screen)c.style.mixBlendMode="screen";
    world.append(c);
    return g;
  }
  function plate(){
    const a=buffer(W,H,true);
    a.translate(-X,-Y);
    a.scale(.5,.5);
    a.drawImage(byId("frame"),0,0,3840,2160);
    a.drawImage(byId("market-pavement"),0,1864);
    for(const id of ["column-volutes","column-palmettes","unlit"]){
      const img=byId(id);
      a.save();
      if(id==="unlit"){
        a.beginPath();a.ellipse(3312,735,52,102,0,0,2*Math.PI);a.clip();
      }else{
        a.translate(img.offsetLeft,img.offsetTop);
        const path=getComputedStyle(img).clipPath.match(/"([^"]+)"/);
        if(path)a.clip(new Path2D(path[1]));
        a.translate(-img.offsetLeft,-img.offsetTop);
      }
      a.drawImage(img,img.offsetLeft,img.offsetTop,img.offsetWidth,img.offsetHeight);
      a.restore();
    }
    try{return a.getImageData(0,0,W,H).data}
    catch(e){
      // A file:// preview of loose sources can deny pixel access. The
      // self-contained shop has all its images embedded and readable.
      if(e.name!=="SecurityError")throw e;
      return null;
    }
  }

  // The cup grazes the top shelf almost horizontally. Trace the rear
  // corners, bevel, rolled lip and recessed lower step from the 4K plate.
  const upperBoard=new Path2D(
    "M1041 327.5 H1434 L1450 332.5 Q1452 333 1452 336 "+
    "Q1456 336 1456 339.5 Q1456 343 1450 343 L1449 347 Q1448 352 1442 352 "+
    "H1035 Q1027 352 1027 343 Q1022 343 1022 339.5 Q1022 336 1025.5 336 "+
    "Q1025.5 333 1027 332.5 Z");
  function upperShade(lx,ly){
    const x0=888,y0=296,w=600,h=80,steps=16;
    const g=buffer(w,h,true);
    // Average the projected profile over the depth of the moulding.
    // The part farthest from the wall casts the softest shadow.
    g.globalCompositeOperation="lighter";
    for(let i=0;i<steps;i++){
      const u=(i+.5)/steps,k=.16*u;
      g.setTransform(1+k,0,0,1+k,-x0-lx*k,-y0-ly*k);
      g.filter="blur("+(1.25+3.8*u)+"px)";
      g.globalAlpha=(.63+.36*u)/steps;
      g.fill(upperBoard);
    }
    // Only the marble receives this shadow. The facing has its own light.
    g.setTransform(1,0,0,1,-x0,-y0);
    g.filter="none";g.globalAlpha=1;
    g.globalCompositeOperation="destination-out";
    g.fill(upperBoard);
    const mask=g.getImageData(0,0,w,h).data;
    return (x,y)=>x>=x0&&x<x0+w&&y>=y0&&y<y0+h
      ? 1-mask[((y-y0)*w+x-x0)*4+3]/255 : 1;
  }

  // Intersect rays with the remaining boards and all six supports.
  function transmission(x,y,lx,ly,upper){
    if(x>1610 || y>822)return 1;
    let visible=upper(x,y);
    for(const row of brackets){
      const [left,right,top,a,b]=row,bottom=top+21;
      if(row!==brackets[0] && y>bottom && y<bottom+(bottom-ly)*.33+8){
        const t=(bottom-y)/(ly-y);
        if(t>=0&&t<.29){
          const hit=x+(lx-x)*t;
          const soft=2+t*25;
          const end=ease((right-hit+soft)/(2*soft))*ease((hit-left+soft)/(2*soft));
          visible*=1-.91*end*(1-ease((t-.186)/.084));
        }
      }
      if(y>bottom && y<bottom+118){
        for(const support of [a,b]){
          const t=(support-x)/(lx-x);
          if(t>0&&t<.16){
            const dy=y+(ly-y)*t-bottom;
            visible*=1-.74*ease(dy/7)*(1-ease((dy-43)/12))*(1-ease((t-.058)/.10));
          }
        }
      }
    }
    return visible;
  }

  // Calculate the direct contribution of a displaced oil flame. Colour
  // and gradients come from the full-size master before the sky grade.
  // Bake only four nearby incident directions. Interpolate the irradiance
  // in real time, without resampling the underlying 4K scene.
  // Bake identical samples in small slices. In particular a workshop tab
  // switch must not monopolise the main thread for four full lighting maps.
  async function incident(p,lx,ly,workshop,width){
    let slice=performance.now();
    const g=buffer(width,H),frame=g.createImageData(width,H),out=frame.data;
    const upper=workshop?null:upperShade(lx,ly);
    const luminance=k=>p?(p[k]*.29+p[k+1]*.6+p[k+2]*.11)/255:.4;
    for(let j=1;j<H-1;j++){
      if (!(j%8) && performance.now()-slice>=4) {
        await yieldLighting();
        slice=performance.now();
      }
      const y=j+Y,dy=ly-y;
      const shelf=!workshop && brackets.find(row=>y>=row[2]&&y<=row[2]+79);
      for(let i=1,k=(j*width+1)*4;i<width-1;i++,k+=4){
        const x=i+X,dx=lx-x,dist=dx*dx+dy*dy;
        if(workshop && (x<1210 || (p && p[k+3]<8)))continue;
        const rad=1/(1+dist/32700);
        const l=luminance(k);
        const gx=luminance(k+4)-luminance(k-4),gy=luminance(k+4*width)-luminance(k-4*width);
        const slope=ithacaClamp(.52+(gx*dx+gy*dy)/(65+Math.sqrt(dist)) * 1.65);
        const brass=p?p[k]>p[k+2]*1.3 && p[k]>p[k+1]*1.1:l>.35;
        const fixture=x>1599&&x<(y<360?1757:1712)&&y>224&&y<460&&brass;
        const sh=shelf&&x>=shelf[0]&&x<=shelf[1]&&brass&&(y<=shelf[2]+22||
          Math.min(Math.abs(x-shelf[3]),Math.abs(x-shelf[4]))<23);
        // In the workshop the illuminated tiles meet the sloped foot
        // of the pier, not the rectangular bounds of the column texture.
        const plinth=workshop && y>=908;
        const column=plinth
          ? y<971 && x>=1706+Math.max(0,y-957)*2.35
          : x>1685 && y<972 && (x>1754 || l>.45 || brass);
        const fall=(workshop?ease((x-1210)/204):ease(i/130))*ease(j/100);
        let energy,green=.52,blue=.194;
        if(fixture){
          // The lower half is on the outside of an opaque bronze bowl.
          const below=y-395-.002*(x-1654)**2;
          const face=below<=0?1:below<6?1.25:below<25?.58:.25;
          const facing=.58+.42*ithacaClamp((dx*gx+dy*gy)/10+.5);
          energy=(.21+1.26*l+.66*l*l)*face*facing*(.62+rad*.58);
          // Small, moving reflections on the inner bevels and links.
          const shine=ithacaClamp(1-Math.abs(y-ly+.65*dx)/32);
          energy+=(.21+.53*slope)*shine*shine*l;
          green=.39+.33*l+.13*shine;blue=.06+.21*l;
        }else if(column){
          // Cylinder and smaller, concave flutes: sharp raking highlights,
          // then cool self-shadow where the stone turns away from the cup.
          const u=(x-1821)/70;
          const front=ithacaClamp((1-u)*.74);
          const grooves=ease((y-291)/19)*(1-ease((y-830)/24));
          const groove=(x-1757-(y-300)*.003)*.346;
          const ridge=grooves*(.36*Math.sin(groove)+.46*gx);
          const facing=ithacaClamp(.5-u*.66+ridge+.14*slope);
          const glint=ithacaClamp(.51+.49*Math.sin(groove+.4+.028*(lx-1654)+.007*dy));
          const sheen=grooves*glint**6*.57+slope*slope*.25;
          energy=(.08+1.06*l)*rad*front*facing*(.97+sheen)*ease((1899-x)/45)*ease((972-y)/42);
          if(plinth)energy+=l*.085*ease((1920-x)/159)*ease((y-908)/12);
          green=.44+.17*l;blue=.09+.11*l;
        }else if(sh){
          const t=y-shelf[2],edge=dx>0?ease((x-shelf[1]+24)/22):0;
          const top=t<9?(dy>0?.27:1.04):t>21?.9:.7;
          const spec=ithacaClamp(1-Math.abs(dx*.52-.76*dy+13)/48);
          energy=(.15+l*1.6+.58*l*l)*rad*(top+.57*edge)*(.66+.78*slope+.32*spec);
          green=.36+.29*l;blue=.09+.16*l;
        }else{
          // Teal marble reflects a muted warm wash. Reveal the veins and
          // lose direct light inside the cone screened by the bowl.
          const spread=1.07+(ly-365)/41;
          const cone=ease((y-398)/58)*ease(((y-396)*spread+34-Math.abs(dx))/72);
          const shade=(workshop?1:transmission(x,y,lx,ly,upper))*(1-.78*cone);
          const albedo=.34+1.62*l+.28*(slope-.5);
          energy=albedo*(.57*rad*shade+.084*rad)*(1-.38*ease((y-523)/310));
          green=.49+.052*rad;blue=.126+.038*rad;
          if(y>=932)energy=rad*(.37+.96*l+.36*slope);
          if(workshop){
            // Much of the cone is screened by the bowl. Light reflected
            // from the fluted pier still grazes the rack and paving below.
            const down=ease((y-408)/168), apron=ease((x-1298)/240);
            const returnLight=down*apron*(.075+.05*slope)*albedo;
            energy+=returnLight*(1-.57*ease((y-746)/190));
            if(y>=932){
              const centre=lx+(y-930)*.29,footprint=(x-centre)/235;
              const shear=ithacaClamp(.5+(gx*.34-gy)*3.1);
              const marble=ease((l-.16)/.43)*(.65+.37*shear+.24*slope);
              energy+=(.21+.055*shear)*marble*ease((y-932)/45)/(1+footprint*footprint);
            }
          }
        }
        energy*=fall*(workshop && p ? p[k+3]/255 : 1);
        out[k]=255*energy;out[k+1]=255*energy*green;out[k+2]=255*energy*blue;
        out[k+3]=255;
      }
    }
    if(workshop){
      // A central difference needs a one-pixel guard. Extend the last
      // valid sample so there is no unlit line at the two viewport edges.
      for(let j=1;j<H-1;j++){
        const end=(j+1)*width*4;
        out.copyWithin(end-4,end-8,end-4);
      }
      out.copyWithin((H-1)*width*4,(H-2)*width*4,(H-1)*width*4);
    }
    g.putImageData(frame,0,0);
    return g.canvas;
  }

  // A receiver keeps its own matte. In particular, the hand, hair and cup
  // are always sampled from the frame actually displayed by TavernActors.
  const box=(node,room=byId("market-room"))=>{
    const b=node.getBoundingClientRect(),rx=1920/room.clientWidth,ry=1080/room.clientHeight;
    const origin=room.getBoundingClientRect();
    return {x:(b.x-origin.x)*rx,y:(b.y-origin.y)*ry,w:b.width*rx,h:b.height*ry};
  };
  class Receiver{
    constructor(node,kind,w,h,sprite,read=false){
      this.node=node;
      this.kind=kind;
      this.sprite=sprite;
      this.actor=node.classList.contains("actor") || node.id==="dock-odysseus";
      this.base=buffer(w,h,read);
      this.edge=buffer(w,h);
      this.paint=buffer(w,h);
      const canvas=this.paint.canvas;
      canvas.setAttribute("aria-hidden","true");
      canvas.className="incident-light "+kind+"-light";
      if(this.actor){
        this.image=node.querySelector(".figure");
        this.head=node.querySelector(".head");
        node.after(canvas);
      }else{
        this.image=node;
        node.after(canvas);
      }
    }
    sample(){
      const g=this.base,{width:w,height:h}=g.canvas;
      if(this.sprite){
        if(this.sampledFrame!==this.sprite.frame){
          g.clearRect(0,0,w,h);
          g.drawImage(this.sprite.canvas,0,0,w,h);
          this.sampledFrame=this.sprite.frame;
        }
        return;
      }
      const inspect=this.kind==="merchant"&&this.node.classList.contains("inspecting");
      if(!this.actor&&this.sampled)return;
      if(!this.image.naturalWidth)return;
      g.clearRect(0,0,w,h);
      if(inspect){
        g.drawImage(byId("keeper-gesture"),0,0,w,h);
      }else if(this.actor){
        const {edge,pivot,artWidth,artHeight}=this.head.joint;
        const sx=w/artWidth,sy=h/artHeight;
        for(const upper of [false,true]){
          g.save();
          if(upper){
            const x=pivot[0]*sx,y=pivot[1]*sy;
            g.translate(x,y);
            g.rotate(parseFloat(this.head.style.transform.slice(7)) * Math.PI/180 || 0);
            g.translate(-x,-y);
          }
          g.beginPath();g.moveTo(0,upper?0:h);
          for(const [x,y,overlap=0] of edge)g.lineTo(x*sx,(upper?y:y-overlap)*sy);
          g.lineTo(w,upper?0:h);g.closePath();g.clip();
          g.drawImage(this.image,0,0,w,h);
          g.restore();
        }
      }else g.drawImage(this.image,0,0,w,h);
      this.sampled=true;
    }
    light(source,intensity,sky=false){
      const b=this.rect,c=sky && this.sun ? this.sun : this.paint,e=this.edge,art=this.base.canvas;
      const {width:w,height:h}=art;
      const mx=(source.x-b.x)*w/b.w,my=(source.y-b.y)*h/b.h;
      const dx=mx-w*.5,dy=my-h*.5,d=Math.hypot(dx,dy)||1;
      const distance=Math.hypot(source.x-b.x-b.w*.5,source.y-b.y-b.h*.5);
      const fall=sky?1:1/(1+(distance/334)**2);
      const strength=ithacaClamp(intensity*(this.actor?1.12:.9)*Math.sqrt(fall));
      c.canvas.style.opacity=strength.toFixed(3);
      if(strength<.004)return;
      // Preserve the internal painted shadows. Only facets facing the light
      // and the thin ridge facing away from their neighbours pick up gold.
      const ax=dx/d,ay=dy/d,r=(Math.abs(ax)*w+Math.abs(ay)*h)*.5;
      const grad=c.createLinearGradient(w/2+ax*r,h/2+ay*r,w/2-ax*r,h/2-ay*r);
      grad.addColorStop(0,sky?"#ffd076":"#ffb341");
      grad.addColorStop(.24,sky?"#933e11":"#ac4f14");
      grad.addColorStop(.64,"#351604");
      grad.addColorStop(1,"#040100");
      c.globalCompositeOperation="copy";
      c.drawImage(art,0,0);
      c.globalCompositeOperation="multiply";c.fillStyle=grad;c.fillRect(0,0,w,h);
      c.globalCompositeOperation="destination-in";c.drawImage(art,0,0);
      // A fine lit edge and a second, wider grazing band. Offsets are along
      // the incident ray so they follow the same flicker as the cast shadow.
      c.globalCompositeOperation="lighter";
      const size=w/b.w;
      for(const width of [this.actor?9:5,1.35]){
        e.globalCompositeOperation="copy";e.drawImage(art,0,0);
        e.globalCompositeOperation="destination-out";
        e.drawImage(art,-ax*width*size,-ay*width*size);
        e.globalCompositeOperation="source-in";e.fillStyle=grad;e.fillRect(0,0,w,h);
        c.globalAlpha=width>2?.28:.97;c.drawImage(e.canvas,0,0);
      }
      c.globalAlpha=1;
      if(this.kind==="pot"){
        // The highlight moves on the convex glaze, not across the handles.
        const u=.778+(source.x-1654)*.0011,v=.365+(source.y-365)*.0015;
        e.clearRect(0,0,w,h);e.globalCompositeOperation="source-over";
        e.save();e.translate(w*u,h*v);e.rotate(-.53);
        for(const [a,b,color] of [[.06,.124,"#ff8e3039"],[.021,.067,"#ffae5780"],[.009,.028,"#ffe2acb0"]]){
          e.fillStyle=color;e.beginPath();e.ellipse(0,0,a*w,b*h,0,0,Math.PI*2);e.fill();
        }
        e.restore();e.globalCompositeOperation="destination-in";e.drawImage(art,0,0);
        c.drawImage(e.canvas,0,0);
      }
      c.globalCompositeOperation="source-over";
    }
  }

  // Matte shadow on paving. Keep the two sandal soles registered at their
  // own points of contact instead of pivoting about the sprite rectangle.
  function onFloor(c,actor,foot,dx,dy,opacity,softness,soles=0){
    const {x,y,w,h}=actor.rect,img=actor.base.canvas;
    const floor=foot-y;
    c.save();
    c.translate(x,foot);
    c.transform(1,-soles/w,-dx/floor,-dy/floor,0,soles/2);
    c.globalAlpha=opacity;
    c.filter="blur("+softness+"px)";
    c.drawImage(img,0,-floor,w,h);
    c.restore();
  }

  // Project away from the back-left opening through the point where each
  // object meets the tiles. The sun drops towards the sill in the evening.
  function fromArch(c,actor,foot,arch,opacity,softness,soles=0){
    const {x,y,w}=actor.rect;
    const origin=900; // just beyond the stone threshold at y=925
    const scale=(foot-y)/(origin-arch.y);
    onFloor(c,actor,foot,(x+w/2-arch.x)*scale,(foot-origin)*scale,opacity,softness,soles);
  }

  // Actual floor contacts in fractions of the untrimmed sprites. A broad,
  // soft penumbra under the volume narrows at the soles, rim and corners.
  const footprints={
    odysseus:[
      [[.208,.984],[.257,.988],[.285,.988],[.327,.984],[.360,.972]],
      [[.582,.971],[.631,.981],[.664,.986],[.715,.986],[.749,.983]]
    ],
    craftsman:[
      [[.248,.991],[.292,.995],[.362,.995],[.415,.988],[.491,.979]],
      [[.635,.981],[.686,.992],[.722,.996],[.794,.995],[.834,.992]]
    ],
    shutWicker:[[[.058,.955],[.088,.962],[.847,.962],[.881,.954],[.948,.919]]],
    shutLeather:[[[.064,.898],[.094,.907],[.811,.907],[.876,.902],[.946,.855]]],
    merchant:[
      [[.188,.989],[.214,.993],[.282,.993],[.315,.99]],
      [[.546,.969],[.624,.972],[.69,.979],[.748,.98],[.775,.977]]
    ],
    wicker:[[[.067,.955],[.105,.96],[.838,.96],[.87,.955],[.93,.917]]],
    leather:[[[.062,.902],[.092,.906],[.812,.906],[.85,.902],[.916,.872]]],
    pot:[[[.29,.975],[.334,.987],[.409,.993],[.54,.994],[.647,.989],[.705,.98]]]
  };
  function groundContact(c,rect,kind){
    const {x,y,w,h}=rect;
    const trace=footprints[kind];
    const px=trace.length===2 ? h/510 : w/245;
    c.save();
    c.fillStyle="#030513";c.strokeStyle="#030513";c.lineJoin="round";c.lineCap="round";
    function stroke(points,thickness,blur,alpha,offset){
      c.globalAlpha=alpha;
      c.lineWidth=px*thickness;
      c.filter="blur("+(blur*px*2)+"px)";
      c.beginPath();
      for(const [u,v] of points)c.lineTo(x+u*w,y+v*h+offset*px);
      c.stroke();
    }
    // Diffuse occlusion also reaches the gap between the sandals, with a
    // lighter centre than the tightly seated toes and heels.
    if(trace.length===2)stroke([trace[0][1],trace[1][2]],18,10,.26,-3);
    for(const points of trace){
      stroke(points,trace.length>1?12:19,8,.35,-2.5);
      stroke(points,6,3,.46,-.9);
      stroke(points,2.7,.95,.62,-.3);
    }
    c.restore();
  }

  // Inverse projection from the visible paving to the keeper's current
  // silhouette. A ray from the lamp continues past her towards the viewer.
  // Never compress the upper body just to fit it into the bottom of frame.
  function foreground(c,strip,actor,source,power,foot){
    const b=actor.rect,img=actor.base.canvas;
    const lampFloor=954, height=lampFloor-source.y, gap=foot-lampFloor;
    const {width:w,height:h}=strip.canvas;
    const left=1920-w, slope=.034*b.h/b.w;
    strip.clearRect(0,0,w,h);
    for(let i=0;i<h;i++){
      const magnification=1+i/gap;
      const low=height*i/(gap+i),high=height*(i+1)/(gap+i+1);
      const v=(foot-b.y-high)*img.height/b.h;
      if(v<0)break;
      const x=source.x+(b.x-source.x)*magnification;
      strip.drawImage(img,0,v,img.width,(high-low)*img.height/b.h,
        x-left,i,b.w*magnification,1);
    }
    c.save();
    c.translate(left,foot+slope*(b.x+.48*b.w-left));
    c.transform(1,-slope,0,1,0,0);
    c.globalAlpha=.54*power;
    c.filter="blur(2.8px)";
    c.drawImage(strip.canvas,0,0);
    c.restore();
  }

  // From a point source at depth zL through a sprite at z to the wall:
  // p' = L + (p-L) zL/(zL-z). A finite flame creates a wider penumbra
  // for distant casters. Remove only its contribution, retaining skylight.
  function project(c,img,b,source,depth,blur,strength){
    const k=174/(174-depth);
    c.save();
    c.globalAlpha=strength;
    c.filter="blur("+blur+"px)";
    c.drawImage(img,source.x+(b.x-source.x)*k,source.y+(b.y-source.y)*k,b.w*k,b.h*k);
    c.restore();
  }

  function mixLamp(c,maps,source){
    const u=ithacaClamp((source.x-1641)/26),v=ithacaClamp((source.y-355)/21);
    const weights=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v];
    c.clearRect(0,0,c.canvas.width,c.canvas.height);
    c.globalCompositeOperation="lighter";
    for(let i=0;i<4;i++){
      c.globalAlpha=weights[i];
      c.drawImage(maps[i],0,0);
    }
    c.translate(-X,-Y);
  }

  function chainShade(c,source){
    c.save();
    c.globalCompositeOperation="destination-out";
    // Start the chain shadows below the bar. No ghost of the hook
    // above the bracket, even at the lowest position of the flame.
    c.beginPath();c.rect(1550,274,200,130);c.clip();
    c.filter="blur(1.85px)";
    c.lineWidth=2.2;
    for(const side of [-1,1]){
      c.globalAlpha=.28;
      for(let i=0;i<14;i++){
        const a=i/14,k=1+a*(.57-.25*a);
        const x=source.x+(1651+side*47*a+3*a-source.x)*k;
        const y=279+120*a+(365-source.y)*a*.31;
        c.beginPath();c.ellipse(x,y,i%2?1.6:3.3,6.1,-.41*side,0,Math.PI*2);c.stroke();
      }
    }
    c.restore();
  }

  async function lightMaps(pixels=plate(),width=W){
    const maps=[];
    for (const [x,y] of [[1641,355],[1667,355],[1641,376],[1667,376]]) {
      maps.push(await incident(pixels,x,y,width!==W,width));
    }
    return maps;
  }

  class ShopLighting{
    constructor(hero,maps){
      this.maps=maps;
      this.reflected=layer("reflected",X,Y,W,H,1,true);
      this.projection=buffer(480,104);
      this.contact=layer("contact",0,912,1920,168,2);
      this.paving=layer("paving",0,912,1920,168);
      this.flame=new OilFlame(layer("oil-fire",1549.5,260,210,180,2));
      this.keeper=new Receiver(byId("merchant"),"merchant",448,796);
      this.hero=new Receiver(byId("odysseus"),"odysseus",442,884,hero);
      this.pot=new Receiver(byId("pot"),"pot",480,506);
      this.lid=new Receiver(document.querySelector("#amphora .lid"),"lid",300,74);
      this.creels=[...byId("floor-creel").children].map(node=>new Receiver(node,"creel",360,360));
      this.goods=[];
    }
    shelves(){
      const all=document.querySelectorAll(".offer .goods");
      if(!all.length||[...all].some(img=>!img.naturalWidth))return;
      for(const img of all){
        const offer=img.closest(".offer");
        const receiver=new Receiver(img,"goods",230,Math.round(230*img.naturalHeight/img.naturalWidth));
        receiver.offer=offer;
        receiver.sill=offer.dataset.kind==="golden-harp"?328:
          ["argos-cloak","bait-lure"].includes(offer.dataset.kind)?615:469;
        this.goods.push(receiver);
      }
    }
    wall(source,t){
      const c=this.reflected;
      c.save();
      mixLamp(c,this.maps,source);
      c.globalAlpha=1;
      c.globalCompositeOperation="destination-out";
      for(const rec of this.goods){
        if(!rec.rect)continue;
        c.save();c.beginPath();c.rect(840,130,790,rec.sill-130);c.clip();
        const strength=rec.offer.classList.contains("in-hand") ? .24 : .84;
        project(c,rec.base.canvas,rec.rect,source,24,2.1,strength);
        c.restore();
      }
      project(c,this.pot.base.canvas,this.pot.rect,source,23,5,.78);
      chainShade(c,source);
      c.restore();
      c.canvas.style.opacity=Math.min(1,t).toFixed(3);
    }
    floor(source,power,dusk,night,creel,arch){
      const kind=creel===this.creels[0]?"wicker":"leather";
      const size=[kind,sceneBounds().width,sceneBounds().height].join("/");
      if(this.lastFloor!==size){
        const g=this.contact;
        g.setTransform(2,0,0,2,0,-1824);g.clearRect(0,912,1920,168);
        for(const actor of [this.hero,this.keeper,this.pot])groundContact(g,actor.rect,actor.kind);
        groundContact(g,creel.rect,kind);
        this.lastFloor=size;
      }
      const c=this.paving;
      c.clearRect(0,0,1920,168);
      c.save();c.translate(0,-912);
      const sun=1-night-.26*dusk;
      const a=this.hero.rect,m=this.keeper.rect,p=this.pot.rect;
      const base=creel.rect.y+creel.rect.h*footprints[kind][0][1][1];
      const f=a.y+.986*a.h,k=m.y+.986*m.h,r=p.y+.994*p.h;
      if(sun>0){
        fromArch(c,this.hero,f,arch,.48*sun,3.8,4);
        fromArch(c,creel,base,arch,.52*sun,3.2+1.1*dusk);
        onFloor(c,this.keeper,k,241+104*dusk,-55+25*dusk,.20*sun,4.2,6);
        onFloor(c,this.pot,r,171+95*dusk,-32+20*dusk,.24*sun,3.9);
      }
      const sway=1654-source.x,lift=source.y-365;
      foreground(c,this.projection,this.keeper,source,power,k);
      onFloor(c,this.pot,r,-170+1.4*sway,61+lift*.7,.35*power,4);
      // Tint the union of the silhouettes once. The matte remains a
      // shadow even on engines which lack the optional canvas blur.
      c.globalCompositeOperation="source-in";
      c.fillStyle="#070917";
      c.fillRect(0,912,1920,168);
      c.restore();
    }
    draw(seconds,light){
      const [dusk,night]=light;
      const tick=Math.floor(seconds*60+1e-6);
      const version=[tick,dusk,night,sceneBounds().width,sceneBounds().height,byId("shop").dataset.basket,
        byId("stock").hidden,document.querySelectorAll(".offer:not([hidden])").length].join("/");
      if(this.last===version)return;
      if(!this.goods.length)this.shelves();
      if(this.goods.length)this.last=version;
      const creel=this.creels[byId("shop").dataset.basket==="leather"?1:0];
      const active=[this.hero,creel,this.keeper,this.pot,this.lid,...this.goods];
      for(const rec of active){
        const b=box(rec.node);
        rec.rect=b.w&&b.h?b:null;
      }
      if(!creel.rect||!this.hero.rect||!this.keeper.rect||!this.pot.rect)return;
      for(const rec of active)if(rec.rect)rec.sample();
      const source=this.source=this.flame.draw(seconds);
      const power=source.power*(.24+.37*dusk+.70*night);
      const sky=1-night-.41*dusk,arch={x:44,y:238+316*dusk};
      this.wall(source,power);
      this.floor(source,power,dusk,night,creel,arch);
      for(const rec of active){
        if(!rec.rect)continue;
        if(rec===this.hero||rec===creel)rec.light(arch,sky*.42,true);
        else rec.light(source,power);
      }
    }
  }
  return {ShopLighting,buffer,box,Receiver,lightMaps,mixLamp,chainShade,project,groundContact,onFloor};
})();
const ShopLighting=StoaLight.ShopLighting;
