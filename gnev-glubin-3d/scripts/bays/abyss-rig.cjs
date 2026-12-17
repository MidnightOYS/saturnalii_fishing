// Inserted into both self-contained fishing scenes. One painting from
// elbow to elbow, two rigid forearms. Art coordinates are in the 1536x1024 sheet.
module.exports = class AbyssRig {
  constructor(image, grip, carry, fangs) {
    this.image = image;
    this.grip = grip;
    this.carry = carry;
    this.fangs = fangs;
    this.elbow=[664,3];
    this.grab={
      upper:[0,0,953,1024,473,662], far:[954,0,582,289,1047,171],
      near:[954,289,254,285,165,1360,176], scale:.00213,
      reach:[360,4],other:[-381,-3], hold:[306,1042,171,34]
    };
    this.cut = [
      [0,0,1536,539,768,339],
      [0,540,700,484,135,630],
      [836,540,700,484,1401,630]
    ];
    // A bitmap made directly from an img can still be lazily decoded by
    // Chrome during the first stroke. Materialize its native pixels once.
    const warm = async () => {
      try { await image.decode(); } catch { if(!image.naturalWidth) return; }
      const prepare = () => {
        const sheet=document.createElement('canvas');
        sheet.width=image.naturalWidth; sheet.height=image.naturalHeight;
        const ctx=sheet.getContext('2d',{willReadFrequently:true});
        if(ctx){
          ctx.drawImage(image,0,0);
          this.sheet=sheet;
        }
        this.prepare();
        if (this.surface !== undefined) return;
        this.surface = this.setupSurface();
        if (!this.surface) return;
        // Submit the first mesh while idle. Drivers can defer shader work and
        // buffer allocation until the first draw. Never wait for the GPU here.
        const rest = {x:0,y:0,z:0,ca:1,sa:0,ct:1,st:0};
        this.surface({open:0, arm:[rest,rest]}).getContext("webgl")?.flush();
      };
      if(window.requestIdleCallback) window.requestIdleCallback(prepare,{timeout:800});
      else setTimeout(prepare,0);
    };
    if (image.naturalWidth) warm();
    else image.addEventListener("load", warm, {once:true});
  }
  // Bind the chest to the neck and blend into each clavicle and humerus.
  // Local units refer to the unscaled painting, centred on its root.
  skin(s,u,v) {
    const side=u<0?-1:1, span=Math.abs(u), link=s.arm[side<0?0:1];
    let x=span,y=v,z=0;
    if(span>142){
      const blend=ithacaEase((span-142)/215);
      const swing=ithacaEase((span-253)/250);
      const r=span-275, h=v+60;
      const rx=r*link.ca-h*link.sa,ry=r*link.sa+h*link.ca;
      const rx2=rx*link.ct;
      z=(link.z+rx*link.st*swing)*blend;
      x+=blend*(link.x+(rx2-r)*swing);
      y+=blend*(link.y+(ry-h)*swing);
      const scale=1710/(1710-z);
      x=235+(x-235)*scale;
      y=(y+80)*scale-80;
    }
    return this.jaw(s.open,u,v,side*x,y);
  }
  jaw(open,u,v,x,y) {
    const span=Math.abs(u),mouth=(1-ithacaEase((span-29)/69))*open;
    if(mouth>0){
      const jaw=ithacaEase((v+79)/11)*(1-ithacaEase((v+12)/139));
      const hinge=jaw*mouth;
      y+=hinge*(74+.062*v)-mouth*9;
      x*=1+.117*mouth;
    }
    return [x,y];
  }
  unskin(s,x,y){
    let u=x,v=y;
    for(let i=0;i<10;i++){
      const [a,b]=this.skin(s,u,v),ex=x-a,ey=y-b;
      if(ex*ex+ey*ey<.05) break;
      u+=ex;
      v+=ey/(s.open>0 && Math.abs(u)<65 && v<-30 && v>-105 ? 1+s.open*6 : 1);
    }
    return [u,v];
  }
  setupSurface(){
    const node=document.createElement('canvas');
    node.width=864;node.height=392;
    node.addEventListener("webglcontextlost",event=>{event.preventDefault();this.surface=false;});
    node.addEventListener("webglcontextrestored",()=>{this.surface=undefined;});
    const gl=node.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:true,preserveDrawingBuffer:true,depth:false});
    if(!gl)return false;
    const program=gl.createProgram();
    const shader=(type,source)=>{
      const part=gl.createShader(type);
      gl.shaderSource(part,source);gl.compileShader(part);
      gl.attachShader(program,part);gl.deleteShader(part);
    };
    // Mirror skin() in the vertex shader. The grid, shoulder weights and full
    // jaw displacement are fixed. Only the two arm poses and mouth opening
    // change between swimmers. The CPU keeps skin() for exact arrow contacts.
    shader(gl.VERTEX_SHADER,`
      attribute vec2 point;
      attribute vec4 weights;
      uniform vec3 leftShift, rightShift;
      uniform vec4 leftTurn, rightTurn;
      uniform float jawOpen;
      varying vec2 uv;
      void main() {
        uv = (point + vec2(768.,339.)) / vec2(1536.,1024.);
        bool left = point.x < 0.;
        vec3 shift = left ? leftShift : rightShift;
        vec4 turn = left ? leftTurn : rightTurn;
        vec2 p = vec2(abs(point.x),point.y);
        vec2 arm = p - vec2(275.,-60.);
        vec2 rotated = mat2(turn.x,turn.y,-turn.y,turn.x) * arm;
        float z = (shift.z + rotated.x * turn.w * weights.y) * weights.x;
        rotated.x *= turn.z;
        p += weights.x * (shift.xy + (rotated - arm) * weights.y);
        vec2 pivot = vec2(235.,-80.);
        p = pivot + (p - pivot) * (1710. / (1710. - z));
        if (left) p.x = -p.x;
        p += weights.zw * jawOpen;
        gl_Position = vec4(p.x/865.,(-134.-p.y)/392.,0.,1.);
      }`);
    shader(gl.FRAGMENT_SHADER,'precision mediump float;uniform sampler2D plate;varying vec2 uv;void main(){gl_FragColor=texture2D(plate,uv);}');
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))return false;
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,this.sheet || this.image);
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    const xs=Array.from({length:65},(_,i)=>(i-32)*24);
    const ys=Array.from({length:this.quick?22:24},(_,i)=>i*23-339)
      .concat(this.lipRows||[-80,-78,-74,-70,-68,-64,-58,-44,-14,199]).sort((a,b)=>a-b);
    const elements=[],verts=new Float32Array(xs.length*ys.length*6);
    const stride=xs.length;
    for(let i=0;i<ys.length-1;i++)for(let j=0;j<stride-1;j++){
      const at=i*stride+j;
      elements.push(at,at+stride,at+1,at+1,at+stride,at+stride+1);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(elements),gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    let j=0;
    for (const y of ys) for (const x of xs) {
      // Both mouths move linearly in open. Each species supplies its own jaw.
      const [jx,jy]=this.jaw(1,x,y,x,y);
      verts[j++]=x; verts[j++]=y;
      verts[j++]=ithacaEase((Math.abs(x)-142)/215);
      verts[j++]=ithacaEase((Math.abs(x)-253)/250);
      verts[j++]=jx-x; verts[j++]=jy-y;
    }
    gl.bufferData(gl.ARRAY_BUFFER,verts,gl.STATIC_DRAW);
    const attribute=(name,count,offset)=>{
      const loc=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc,count,gl.FLOAT,false,24,offset);
    };
    attribute('point',2,0);
    attribute('weights',4,8);
    const jaw=gl.getUniformLocation(program,'jawOpen');
    const bindArm=side=>{
      const shift=gl.getUniformLocation(program,side+'Shift');
      const turn=gl.getUniformLocation(program,side+'Turn');
      return arm=>{
        gl.uniform3f(shift,arm.x,arm.y,arm.z);
        gl.uniform4f(turn,arm.ca,arm.sa,arm.ct,arm.st);
      };
    };
    const left=bindArm('left'),right=bindArm('right');
    return s=>{
      left(s.arm[0]); right(s.arm[1]);
      gl.uniform1f(jaw,s.open);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES,elements.length,gl.UNSIGNED_SHORT,0);
      return node;
    };
  }
  snarl(ctx,open){
    if(open<.026)return;
    const gap=67*open;
    ctx.save();ctx.translate(0,-75-8*open);
    ctx.globalAlpha*=Math.min(1,open*5);
    ctx.beginPath();
    ctx.moveTo(-41,9);
    ctx.quadraticCurveTo(-31,-13,-23,-10);
    ctx.bezierCurveTo(-5,-6,9,-7,26,-10);
    ctx.quadraticCurveTo(35,-7,41,9);
    ctx.bezierCurveTo(42,14+gap*.45,28,5+gap,22,4+gap);
    ctx.quadraticCurveTo(0,gap-2,-26,gap+5);
    ctx.quadraticCurveTo(-39,12+gap*.5,-41,9);ctx.closePath();
    ctx.fillStyle='#140906';ctx.fill();ctx.clip();
    if(this.fangs?.naturalWidth){
      ctx.drawImage(this.fangs,-42,-13,84,gap+23);
    }
    ctx.restore();
  }
  pose(e,w) {
    // Approach the same stroke from below the water. After the last hit
    // retain its phase and let the existing stroke run out of momentum.
    const quick=!!this.quick;
    const dying = e.sinkAge !== null;
    const age = dying ? e.age-e.sinkAge+.22*(1-Math.exp(-e.sinkAge/.22)) : e.age;
    // Before the regular stroke clock starts, carry the initial push
    // through the surface with the same angular speed at the join.
    const emerging=quick && age<1.34;
    const stroke=(emerging?-1:1)*boatSwimPhase({kind:e.kind,seed:e.seed,age:emerging?2.68-age:age});
    const t = 2*Math.PI*stroke + .048*Math.sin(stroke*2.7);
    const rise = ithacaEase(age/(quick ? 0.88:1.34));
    const submerge = ithacaEase((e.sink-.08)/.92);
    const pulse = (x,up,down) => ithacaEase(x/up)*(1-ithacaEase((x-up)/down));
    const surface = quick ? pulse(age,.615,.512) : pulse(age,.78,.56);
    const recoil = pulse(e.hurtAge,.095,.285);
    const last = e.wounds.at(-1);
    const sideHit = last ? Math.sign(last.u-.5) : 0;
    const dodge = e.dodge ? boatDodgeOffset(e)/e.dodge.distance : 0;
    const easeArms = ithacaEase(e.sink/.64);
    const strain = dying ? pulse(e.sinkAge,.46,.88) : 0;
    // Recoil is a translation and a short roll. Never stretch a struck part.
    const roll = (quick ? 0.053:.029)*Math.sin(t-.36)+.005*Math.sin(3*t-.25)
      + .055*sideHit*recoil + .17*dodge + .29*easeArms*(sideHit||1);
    const cx = 500+(quick?16:9)*Math.sin(t-.97)+28*dodge+10*sideHit*recoil;
    // Scale around the waterline in the same frame used by the hit mask.
    // The approach, wake, lodged arrows and separate rescue shot keep their units.
    const scaleBody = quick ? 2.02 : 1.42;
    const baseY = (quick?636:603)+(quick?9:7)*Math.sin(2*t-1.10)+3*Math.sin(t+.38)
      + 339*(1-rise)-(quick?32:123)*surface+12*recoil-(quick?16:24)*strain+375*submerge;
    const cy = 690+(baseY-690)*scaleBody;
    const k = (quick ? .596 : .625)*scaleBody;
    const c = k*Math.cos(roll), s = k*Math.sin(roll);
    const parts = [{x:cx,y:cy,c,s}], hands = [];
    if(this.surface===undefined&&this.image.naturalWidth)this.surface=this.setupSurface();
    const open=ithacaEase(e.hurtAge/.13)*(1-ithacaEase((e.hurtAge-.195)/.339));
    const skin={open,arm:[]};
    for (let i=0;i<2;++i) {
      const side = i===0 ? -1 : 1, u = t+i*Math.PI;
      const phase=u+(quick ? 0.23:.135)*Math.sin(u-.49);
      const pressure=.5-.5*Math.cos(phase+1.32);
      const pull=.5+.5*Math.cos(phase-.24);
      const raise=Math.cos(phase+.54);
      const active=1-easeArms;
      const flinch=side===sideHit?recoil:0;
      const lift=active*(-(quick ? 0.16:.127)*raise-.041+.067*Math.sin(2*phase-.6))+.07*easeArms-.128*flinch;
      const twist=.11+.29*Math.sin(phase+.235)*active;
      skin.arm[i]={x:-22-31*Math.sin(phase-.92)*active-29*flinch,
        y:-16-36*raise*active-33*flinch+30*easeArms,
        z:34+72*Math.cos(phase-.95)*active-96*flinch,
        ca:Math.cos(lift),sa:Math.sin(lift),ct:Math.cos(twist),st:Math.sin(twist)};
      const [u0,v0]=this.surface?this.skin(skin,side*this.elbow[0],this.elbow[1]):[side*this.elbow[0],this.elbow[1]];
      const ex=cx+c*u0-s*v0, ey=cy+s*u0+c*v0;
      const sweep = (quick ? 0.425:.34)+(quick ? 0.462:.367)*Math.cos(phase-.23)+.057*Math.sin(phase*2);
      const angle = roll+side*(ithacaMix(sweep,-.23,easeArms)-.062
        + .075*surface+.095*recoil+.23*strain-.15*side*dodge);
      const scale = (this.forearmScale ?? 1)*k*((quick ? 0.884:.929)+.105*Math.cos(phase-.94)+.029*pull);
      const a = scale*Math.cos(angle), b = scale*Math.sin(angle);
      parts.push({x:ex,y:ey,c:a,s:b});
      const contact = Math.min(1,Math.max(.15,(690-ey)/Math.max(1,a*242-b*side*220)));
      hands[i] = (ex-(a*side*220+b*242)*contact)/1000;
      hands[i+2] = .49*pressure*pressure;
    }
    return {parts,hands,skin,atlas:this,w,left:e.x-.5*w,top:e.y-.69*w,mix:0,transition:1,
      plantX:e.dodge ? hands[e.dodge.side>0?0:1] : undefined};
  }
  project(part,u,v) {
    return [part.x + u*part.c - v*part.s, part.y + u*part.s + v*part.c];
  }
  // Draw only the tiny first-hit paths and fang clip on the CPU. The main
  // canvas still owns the waterline, opacity and lighting. Align backing
  // pixels so we can composite the detail without rescaling it.
  detail(ctx,x,y,radius,paint) {
    const m=ctx.getTransform(), px=m.a*x+m.c*y+m.e, py=m.b*x+m.d*y+m.f;
    const pad=Math.ceil(radius*Math.hypot(m.a,m.b))+3, w=2*pad;
    const left=Math.round(px)-pad, top=Math.round(py)-pad;
    const pen=this.detailPen ||= document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    const tile=pen.canvas;
    if(tile.width<w || tile.height<w) tile.width=tile.height=Math.ceil(w/64)*64;
    pen.resetTransform();
    pen.clearRect(0,0,w,w);
    pen.setTransform(m.a,m.b,m.c,m.d,m.e-left,m.f-top);
    paint(pen);
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(tile,0,0,w,w,left,top,w,w);
    ctx.restore();
  }
  paint(ctx,p,art,enemy,now) {
    if (!this.image.naturalWidth) return;
    ctx.save();
    ctx.translate(p.left,p.top);
    ctx.scale(p.w/1000,p.w/1000);
    for (let i=0;i<p.parts.length;i++) {
      const q=p.parts[i], [x,y,w,h,px,py]=this.cut[i];
      ctx.save();
      ctx.transform(q.c,q.s,-q.s,q.c,q.x,q.y);
      if(i===0&&this.surface){
        ctx.drawImage(this.surface(p.skin),-865,-526,1730,784);
        if(p.skin.open>=.026){
          this.detail(ctx,this.quick?45:0,-50,this.quick?150:110,pen=>this.snarl(pen,p.skin.open));
        }
      }else ctx.drawImage(this.sheet || this.image,x,y,w,h,x-px,y-py,w,h);
      ctx.restore();
      if(art){
        for (const hit of enemy.wounds) {
          if(hit.joint!==i)continue;
          ctx.save();
          ctx.scale(1000/p.w,1000/p.w);
          ctx.translate(-p.left,-p.top);
          const age=now-hit.at, anchor=art.attachment(p,hit);
          this.detail(ctx,anchor[0],anchor[1],p.w*(age<.46 ? .375 : .13),
            pen=>art.embeddedArrow(pen,p,hit,age,anchor));
          ctx.restore();
        }
      }
    }
    ctx.restore();
  }
  // Switch at the submerged turn. When the claw closes its fingers, Argos
  // and the grasp are a single painting. The wrist leads the elbow as he lifts.
  capture(ctx,bow,art) {
    const e=bow.captor, clock=bow.rescueAge;
    const t=ithacaClamp((clock-boatGrabDive)/(boatGrabTime-boatGrabDive));
    const dog=boatLayout.dog, h=dog.height;
    const ramp=(a,b)=>ithacaEase((t-a)/(b-a));
    const rise=ramp(.012,.268), reach=ramp(.155,.338), hold=ramp(.309,.321);
    const lift=ramp(.356,.618), haul=ramp(.40,.85), down=ramp(.628,.99);
    const heave=Math.sin(Math.PI*lift);
    const dx=.72*haul-.04*heave, dy=-.81*lift+2.42*down;
    const lean=-.34*lift+.55*ramp(.64,.935)+.06*heave;
    const water=dog.top+h*(1.027-.40*haul);
    const surfaceX=dog.center+h*(dx+.30);
    const size=h*2.15;
    const tilt=.102*(1-reach)-.074*lift-.15*down;
    const g=this.grab, scale=g.scale;
    const body={
      x:dx+.425+.35*(1-rise)+.13*(1-reach)+.022*lift,
      y:.650+2*(1-rise)-(this.quick ? 0.245:.40)*lift+2.22*down+.012*Math.sin(5.2*t),
      c:scale*Math.cos(tilt),s:scale*Math.sin(tilt)
    };
    const [ex,ey]=this.project(body,...g.reach);
    const [fx,fy]=this.project(body,...g.other);
    const farAngle=1.43*(1-reach)-.26+.2*lift;
    const far={x:fx,y:fy,c:.00115*Math.cos(farAngle),s:.00115*Math.sin(farAngle)};
    const mark=(joint,part)=>{
      for (const hit of e.wounds) {
        if(hit.joint!==joint) continue;
        const u=joint ? (joint===1?1:-1)*Math.min(385,Math.abs(hit.a)*.73) : .45*hit.a-108;
        const v=joint ? .15*hit.b : .85*hit.b-186;
        art.embeddedArrow(ctx,{w:1.75},hit,bow.time-hit.at,this.project(part,u,v));
      }
    };
    const sprite=(part,x,y,w,height,px,py)=>{
      ctx.save();
      ctx.transform(part.c,part.s,-part.s,part.c,part.x,part.y);
      ctx.drawImage(this.grip,x,y,w,height,x-px,y-py,w,height);
      ctx.restore();
    };
    ctx.save();
    art.clipWater(ctx,surfaceX,water,size,clock);
    ctx.translate(dog.center,dog.top);
    ctx.scale(h,h);
    sprite(body,...g.upper);
    mark(0,body);
    sprite(far,...g.far);
    mark(1,far);
    const alpha=ctx.globalAlpha;
    const cloak=this.cloaked(), origin=g.hold[cloak?1:0];
    const factor=.00156;
    const c=factor*Math.cos(lean),s=factor*Math.sin(lean);
    const grip={x:dx,y:dy+.676,c,s};
    const [wx,wy]=this.project(grip,g.hold[2],g.hold[3]);
    const span=Math.hypot(ex-wx,ey-wy);
    const sweep=1-ramp(.161,.316);
    const angle=Math.atan2(ey-wy,ex-wx)-1.21*sweep;
    const shaft=.00228;
    const near={x:ex,y:ey,c:shaft*Math.cos(angle),s:shaft*Math.sin(angle)};
    if(hold<1) {
      ctx.save();
      ctx.scale(1/h,1/h);
      ctx.translate(-dog.center,-dog.top);
      this.drawDog(ctx);
      ctx.restore();
    }
    // Rotate around the same elbow on both sides of the grasp. Only the
    // exposed length of forearm changes with foreshortening.
    ctx.save();
    ctx.translate(ex,ey);
    ctx.rotate(angle);
    const wrist=-span-.028;
    const [x0,y0,handW,armH,mid,end,cap]=g.near;
    // The wrist turns relative to the fingers during the lift. Overlap the
    // two paintings along a rounded joint so neither cut edge can peek out.
    if(hold>0){
      const r=this.quick ? .108 : .143;
      ctx.beginPath();
      ctx.moveTo(wrist,0);
      ctx.quadraticCurveTo(wrist,-r,wrist+r,-r);
      ctx.lineTo(.5,-.6);ctx.lineTo(.5,.6);ctx.lineTo(wrist+r,r);
      ctx.quadraticCurveTo(wrist,r,wrist,0);
      ctx.clip();
    }
    const cuff=hold*(this.quick ? 23 : 47);
    ctx.drawImage(this.grip,x0+handW-10+cuff,y0,end-x0-handW+12-cuff,armH,wrist,-mid*shaft,-wrist-76*shaft,armH*shaft);
    ctx.drawImage(this.grip,end,y0,cap,armH,-78*shaft,-mid*shaft,cap*shaft,armH*shaft);
    if(hold<1){
      ctx.globalAlpha=alpha*(1-hold);
      ctx.drawImage(this.grip,x0,y0,handW,armH,wrist-(handW-10)*shaft,-mid*shaft,handW*shaft,armH*shaft);
    }
    ctx.restore();
    if(hold>0){
      ctx.save();
      ctx.globalAlpha=alpha*hold;
      ctx.transform(c,s,-s,c,dx,dy+.676);
      const mid=g.hold[3];
      ctx.beginPath();
      ctx.moveTo(-225,-457);ctx.lineTo(153,-457);ctx.lineTo(153,mid-82);
      ctx.bezierCurveTo(228,mid-58,228,mid+58,153,mid+82);
      ctx.lineTo(153,567);ctx.lineTo(-225,567);ctx.closePath();
      ctx.clip();
      ctx.drawImage(this.carry,origin-225,0,435,1024,-225,-457,435,1024);
      ctx.restore();
    }
    mark(2,near);
    ctx.restore();
    art.waterContact(ctx,surfaceX,water,size,clock,down);
  }
  // One small alpha map, reused across every pose and both arms.
  prepare() {
    if (this.mask || !this.image.naturalWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width=384; canvas.height=256;
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(this.sheet || this.image,0,0,384,256);
    const data=ctx.getImageData(0,0,384,256).data;
    this.mask = new Uint8Array(384*256);
    for(let i=0;i<this.mask.length;i++) this.mask[i]=data[i*4+3];
  }
  hit(p,x,y) {
    this.prepare();
    if (!this.mask) return null;
    const u=(x-p.left)/p.w, v=(y-p.top)/p.w;
    for (let i=p.parts.length-1;i>=0;i--) {
      const q=p.parts[i], dx=u*1000-q.x, dy=v*1000-q.y;
      const sq=q.c*q.c+q.s*q.s;
      let a=(dx*q.c+dy*q.s)/sq, b=(dy*q.c-dx*q.s)/sq;
      // The leading fingers sweep across the upper arm. Ignore everything
      // beyond the wrist, then test the anatomy behind it at the same point.
      if(i>0 && .83*(i===1?a:-a)+.56*b>148)continue;
      if(i===0&&this.surface)[a,b]=this.unskin(p.skin,a,b);
      const [l,t,w,h,cx,cy]=this.cut[i], sx=cx+a, sy=cy+b;
      if(sx<l || sx>=l+w || sy<t || sy>=t+h) continue;
      if(this.mask[Math.floor(sy/4)*384+Math.floor(sx/4)]<110) continue;
      return {u,v,atlas:'abyss',depth:ithacaClamp((v-.16)/.55),joint:i,a,b};
    }
    return null;
  }
  anchor(p,wound) {
    const [a,b]=wound.joint===0&&this.surface?this.skin(p.skin,wound.a,wound.b):[wound.a,wound.b];
    const [x,y]=this.project(p.parts[wound.joint],a,b);
    return [p.left+x*p.w/1000,p.top+y*p.w/1000];
  }
};
