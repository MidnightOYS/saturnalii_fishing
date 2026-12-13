"use strict";

// Only a completed purchase plays this animation. A restored purchase starts flat.
function foldPrice(plate) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const tilt = (angle,offset,easing) => ({transform:"perspective(22em) rotateX("+angle+"deg)",offset,easing});
  plate.animate([tilt(0,0,"cubic-bezier(.42,0,.82,.48)"),tilt(85,.66,"ease-out"),
    tilt(77,.81,"ease-in"),tilt(84,1,"linear")],{delay:85,duration:465,fill:"backwards"});
}

class PurchaseLight {
  constructor(image,hero,kind) {
    this.image=image;
    this.art=image.getBoundingClientRect();
    this.hero=hero.getBoundingClientRect();
    this.reduce=matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.cloak=kind==="argos-cloak";
    this.colors=this.cloak ? ["#ff3040","#ff624c","#ffac89"] : ["#ffa329","#ffca54","#ffedac"];

    // Limit the transparent surface to the path from this shelf to the shoulder.
    const a=this.art, h=this.hero;
    this.unit=h.height/535;
    const left=Math.floor(h.left+h.width*.42),top=Math.floor(a.top-h.height*.28);
    this.width=Math.ceil(a.right-left+12);
    this.height=Math.ceil(h.top+h.height*.46-top);
    const canvas=document.createElement("canvas"),ratio=Math.min(devicePixelRatio||1,2);
    canvas.className="purchase-light";
    canvas.dataset.kind=kind;
    canvas.width=Math.ceil(this.width*ratio);
    canvas.height=Math.ceil(this.height*ratio);
    Object.assign(canvas.style,{left:(left-sceneBounds().left)+"px",top:(top-sceneBounds().top)+"px",width:this.width+"px",height:this.height+"px"});
    this.ctx=canvas.getContext("2d");
    this.ctx.setTransform(ratio,0,0,ratio,-left*ratio,-top*ratio);
    this.ctx.imageSmoothingQuality="high";
    this.left=left;
    this.top=top;
    byId("effects").append(canvas);
  }

  play() {
    const start=performance.now(), duration=this.reduce ? 180 : 1490;
    const tick=now=>{
      if (!this.ctx.canvas.isConnected) return;
      const t=Math.max(0,now-start)/duration;
      if (t>=1) { this.ctx.canvas.remove(); return; }
      this.draw(t);
      requestAnimationFrame(tick);
    };
    this.draw(0);
    requestAnimationFrame(tick);
  }

  dissolve(t) {
    const c=this.ctx, {left:x,top:y,width:w,height:h}=this.art;
    c.save();
    c.globalAlpha=this.reduce ? 1-t : 1-t*t;
    c.drawImage(this.image,x,y,w,h);
    if (!this.reduce) {
      // A soft wave of colour travels diagonally through the actual silhouette.
      const edge=1.6*t-.3;
      const gradient=()=>c.createLinearGradient(x+w*(edge-.29),y+h*(edge-.29),x+w*(edge+.29),y+h*(edge+.29));
      const band=gradient(),mask=gradient();
      band.addColorStop(0,this.colors[2]+"00");
      band.addColorStop(.42,this.colors[2]+"cc");
      band.addColorStop(.58,this.colors[1]+"cc");
      band.addColorStop(1,this.colors[1]+"00");
      mask.addColorStop(.25,"#0000");
      mask.addColorStop(.75,"#000");
      c.globalAlpha=1;
      c.globalCompositeOperation="source-atop";
      c.fillStyle=band;c.fillRect(x,y,w,h);
      c.globalCompositeOperation="destination-in";
      c.fillStyle=mask;c.fillRect(x,y,w,h);
    }
    c.restore();
  }

  ray(i,t) {
    if (t<=0 || t>=1) return;
    const a=this.art,h=this.hero,c=this.ctx,u=this.unit;
    const x0=a.left+a.width*(.28+i*.1), y0=a.top+a.height*(.18+i*.16);
    const x1=h.left+h.width*(.60+i*.035), y1=h.top+h.height*(.20+i*.025);
    const lift=(this.cloak ? 130 : 68)+[18,-25,40,-9,8][i];
    const bend=[-85,32,12,-58,88][i];
    // Independent cubic paths. Each visible tail follows its own head.
    const point=p=>{
      const q=1-p;
      return [x0+(x1-x0)*p, y0*q*q*q+3*(y0-lift*u)*q*q*p+3*(y1+bend*u)*q*p*p+y1*p*p*p];
    };
    const head=t*(1.15-.15*t), tail=Math.max(0,head-.42);
    const [x,y]=point(tail),[endX,endY]=point(head);
    const path=new Path2D();
    path.moveTo(x,y);
    for(let k=1;k<=36;k++) path.lineTo(...point(tail+(head-tail)*k/36));
    // Both the head and the trail die away as the light reaches the cloak.
    const fade=Math.min(1,t/.12)*Math.min(1,(1-t)/.185)**1.12;
    c.lineCap="round";
    for (const [layer,width,opacity] of [[0,14,.075],[0,6,.22],[1,2.4,.48],[2,1.05,.82]]) {
      const color=this.colors[layer],ramp=c.createLinearGradient(x,y,endX,endY);
      ramp.addColorStop(0,color+"00");
      ramp.addColorStop(.55,color+"65");
      ramp.addColorStop(.94,color);
      ramp.addColorStop(1,color+"00");
      c.strokeStyle=ramp;c.lineWidth=width*u;c.globalAlpha=opacity*fade;
      c.stroke(path);
    }
    c.globalAlpha=1;
  }

  draw(t) {
    this.ctx.clearRect(this.left,this.top,this.width,this.height);
    if (this.reduce) return this.dissolve(t);
    if (t<.34) this.dissolve(t/.34);
    for (let i=0;i<5;i++) this.ray(i,(t-.03-i*.052)/(.72+[.02,.08,0,.06,.03][i]));
  }
}
