"use strict";

// Coordinates are in vessel widths, with the origin at the lip and +z towards
// the viewer. The near and far arms can pass on opposite sides of the catch.
const shaftSegments=136, armSegments=shaftSegments+6;
class OctopusArm {
  constructor(profile,root,side,high,lag,rate,phase,thickness,near) {
    Object.assign(this,{profile,root,side,high,lag,rate,phase,thickness,near});
    this.reach=0;
    this.x=this.y=0;
    this.rx=this.ry=.14;
  }

  static profiles(skin){
    // Separate paintings share one texture. Follow the alpha boundary of
    // each row so the raised cups stay attached while the arm bends.
    const sample=document.createElement("canvas"), c=sample.getContext("2d");
    const w=sample.width=skin.naturalWidth,h=sample.height=skin.naturalHeight;
    c.drawImage(skin,0,0);
    const pixels=c.getImageData(0,0,w,h).data;
    const rows=[[5,227],[229,425],[426,625],[626,817],[818,1023]];
    return rows.map(([first,last])=>Array.from({length:armSegments+1},(_,i)=>{
      const cap=Math.max(0,i-shaftSegments)*Math.PI/(2*(armSegments-shaftSegments));
      const u=(104+1394*Math.min(1,i/shaftSegments)+25*Math.sin(cap))/1536;
      const x=Math.floor(w*u);
      let top=Math.floor(first*h/1024), bottom=Math.floor(last*h/1024);
      while(top<bottom && pixels[4*(x+top*w)+3]<88)top++;
      while(bottom>top && pixels[4*(x+bottom*w)+3]<88)bottom--;
      return {u,center:(top+bottom+1)/2/h,span:(bottom-top+3)/h,cap};
    }));
  }

  pose(aim,open,time,dt,still,grip,pan=0){
    const {root,side,rate,phase,near,lag}=this;
    const beat=still?phase:phase+time*rate;
    const pulse=Math.sin(beat), sway=Math.cos(beat*.73);
    const close=grip>0;
    const reach=aim ? ease((open-.12-lag*.001)/(.64-lag*.001)) : 0;
    const chase=still?1:1-Math.exp(-dt/(close?17:lag));
    if(aim){
      this.x+=(aim.x-this.x)*chase;
      this.y+=(aim.y-this.y)*chase;
      this.rx+=(Math.max(.082,Math.min(.48,aim.rx))-this.rx)*chase;
      this.ry+=(Math.max(.08,Math.min(.47,aim.ry))-this.ry)*chase;
    }
    this.reach+=(reach-this.reach)*(still?1:1-Math.exp(-dt/(reach<this.reach?25:lag*.76)));
    const extend=Math.min(this.reach,open*1.68)*(1-grip**3);
    if(extend<.025)return null;

    // Approach the nearest edge first. A large fish can touch the lip
    // earlier than a single bait. Never scale up an already curled tip.
    const gap=Math.hypot(Math.max(0,Math.abs(this.x)-this.rx),Math.max(0,-this.y-this.ry));
    const curl=ease((this.reach-.50)/.44)*Math.max(ease((.39-gap)/.34),grip);
    const middle=Math.abs(root)<.01, depth=near ? .094:-.09;
    const base=near ? .016:-.011;
    const lift=this.high*.71+.02*pulse;
    const dx=this.x-root, dy=this.y+lift+(near ? .18:-.26)*this.ry;
    const reachLimit=.69+.39*this.high+.027*pulse;
    const ratio=Math.min(1,reachLimit/Math.max(.001,Math.hypot(dx,dy)));
    const points=Array.from({length:11},(_,i)=>{
      const u=i/10, along=u*u*(2-u);
      return [root+ratio*dx*along+.012*sway*Math.sin(Math.PI*u),
        mix(base,-lift,ease(u/.53))+ratio*dy*along,mix(-.026,depth,along)];
    });
    if(curl>0){
      // Turn around the outside of the catch. Keep the elbow near its
      // root even when the target crosses to the other side of the pot.
      const slip=(1-grip)*(.022*sway+.01*Math.sin(beat*1.67));
      const spread=(middle ? .073:near ? this.rx*.88+.066:this.rx*.55+.035)*(1-.35*grip);
      const outside=this.x+side*spread+slip;
      const lead=root-side*.028;
      const clearance=middle ? this.ry+.065:near ? this.ry*.36+.081:this.ry*.53+.08;
      const top=Math.max(-1.25,Math.min(-this.high*.83-.023*pulse,this.y-clearance-.025*sway));
      const turn=Math.min(this.y+this.ry*(middle ? -.61:near ? .11:-.22)+.028*pulse,.95);
      // Only hook as far as the gap between this wrist and its stem
      // permits. In a narrow grip the tip rests against the fish instead.
      const room=ease((side*(outside-root)-.07)/.19);
      const wrist=(middle ? .083:near ? Math.min(.208,.42*this.rx+.07):.05)*(.08+.92*room);
      const grasp=[
        [root,base,-.026],
        [root+slip*.71,top*.37,-.038],
        [lead+slip,top*.77,-.046],
        [mix(lead,outside,.12),top+.015*sway,-.041],
        [mix(lead,outside,.57),top-.038-.016*pulse,depth*.23],
        [outside,top+.036,depth*.65],
        [outside+side*.022,mix(top,turn,.64),depth],
        [outside,turn-.008,depth+.019*pulse],
        [outside-side*wrist*.37,turn+.018,depth+.018*sway],
        [outside-side*wrist*.75,turn+.015,depth+.018*sway],
        [outside-side*wrist,turn-.003-.01*pulse,depth]
      ];
      for(let i=0;i<points.length;i++)
        for(let j=0;j<3;j++)points[i][j]=mix(points[i][j],grasp[i][j],curl);
    }
    return this.tube(points,extend,beat,(1-grip)*(.2+.8*curl),pan);
  }

  snatch(box,t,pan){
    // Unlike the tracked hand, the landing point is known. Sweep left
    // over the handle, then lower the wrist and close it on contact.
    this.reach=0;
    const {x,y,rx,ry,reach,dive}=box;
    if(reach<.02 || dive>.985)return null;
    const beat=t*this.rate+this.phase, root=this.root;
    const arch=-(this.high+.035+.039*Math.sin(beat))*(1-.46*dive);
    const bend=ease((reach-.7)/.3)*(1-dive);
    const palm=x-rx*.82*bend;
    const high=mix(arch,Math.min(arch,y-ry-.10),reach);
    const tip=mix(high,y+ry*.16*bend,reach);
    const end=mix(root,palm,1-(1-reach)**2);
    const drift=Math.min(.14,(tip-high)*.15)*Math.sin(beat+2*reach);
    const points=[
      [root,0,-.026],
      [root-.035,high*.68,-.025],
      [mix(root,end,.21),high*1.09,-.016],
      [mix(root,end,.48),high+.028*Math.sin(beat),.012],
      [mix(root,end,.73)+drift*.48,mix(high,tip,.10),.018],
      [mix(root,end,.92)+drift,mix(high,tip,.32),.02],
      [end+drift*.63,mix(high,tip,.63),.018],
      [end-.034*bend,tip-ry*.68*bend,.015],
      [end,tip+ry*.12*bend,.012],
      [end+rx*.49*bend,tip+ry*.23*bend,.01],
      [end+rx*.98*bend,tip-.02*bend,0]
    ];
    // Unwind over the rim before the catch crosses the root on the way in.
    const unwind=ease((x+.57)/.35);
    if(unwind)points.forEach((point,i)=>{
      const u=i/(points.length-1);
      point[0]=mix(point[0],mix(root,x,u)-.048*Math.sin(Math.PI*u),unwind);
      point[1]=mix(point[1],y*u,unwind);
    });
    return this.tube(points,Math.min(1,reach*2.7)*(1-dive),beat,.26,pan);
  }

  tube(points,extend,beat,motion,pan=0){
    const {root}=this;
    // Sample a clamped cubic B-spline by arc length so suction cups
    // keep their spacing around bends, even on a tight turn over the lip.
    points.unshift(points[0],points[0]);
    points.push(points.at(-1),points.at(-1));
    const knots=[],lengths=[];
    let length=0;
    for(let j=1;j<points.length-2;j++){
      const a=points[j-1], b=points[j], c=points[j+1], d=points[j+2];
      for(let k=0;k<=(j===points.length-3?10:9);k++){
        const s=k/10,u=1-s;
        const p=b.map((v,l)=>(a[l]*u**3+v*(4-6*s*s+3*s**3)+c[l]*(4-6*u*u+3*u**3)+d[l]*s**3)/6);
        const last=knots.at(-1);
        if(last)length+=Math.hypot(p[0]-last[0],p[1]-last[1]);
        lengths.push(length);knots.push(p);
      }
    }
    const rings=[];
    // The projected centre line has a minimum turning radius even while
    // following a fast reversal. This keeps neighbouring cross sections
    // from folding through one another on the inside of a bend.
    const width=this.thickness*Math.min(1,Math.sqrt(length/.84));
    const capRadius=width*.335;
    let j=1,angle=0,prevX=0,prevY=0,scale=extend;
    for(const [i,section] of this.profile.entries()){
      const f=Math.min(1,i/shaftSegments);
      const dist=(length-capRadius)*f+capRadius*Math.sin(section.cap);
      while(j<lengths.length-1 && dist>lengths[j])j++;
      const part=(dist-lengths[j-1])/Math.max(.00001,lengths[j]-lengths[j-1]);
      let [x,y,z]=knots[j-1].map((v,n)=>v+(knots[j][n]-v)*part);
      const wave=Math.sin(f*9-beat*1.4)*Math.sin(f*Math.PI)*motion;
      x+=.015*wave;
      y+=.006*wave;
      const radius=width*(.335+.665*(1-f)**1.34);
      const dx=x-prevX,dy=y-prevY;
      prevX=x;prevY=y;
      if(i){
        const prev=rings[i-1],step=Math.hypot(dx,dy);
        const want=Math.atan2(dy,dx);
        const delta=Math.atan2(Math.sin(want-angle),Math.cos(want-angle));
        const limit=Math.min(.27,step/Math.max(radius*2.55,.058));
        angle=i===1 ? want : angle+Math.max(-limit,Math.min(limit,delta));
        x=prev.x+step*Math.cos(angle);
        y=prev.y+step*Math.sin(angle);
      }
      const zView=(z+.014*wave)*extend, r=radius*Math.cos(section.cap)*extend**.75;
      // An off-centre grab can move the far wrist outside the viewport.
      // Keep the entire stroke in bounds by shortening it about its root.
      const edge=(1.435-1.6*r)*(1-zView/3);
      const offset=pan*(1-zView/3);
      if(Math.abs(x+offset)>edge)scale=Math.min(scale,(Math.sign(x+offset)*edge-offset-root)/(x-root));
      if(Math.abs(y)>edge)scale=Math.min(scale,edge/Math.abs(y));
      rings.push({x,y,z:zView,r,section});
    }
    for(const p of rings){
      p.x=root+(p.x-root)*scale;
      p.y*=scale;
    }
    return rings;
  }

  // The cut between the two depth passes must be in free space. Use the
  // actual screen bounds (including rotation, grab offset and sale flight),
  // not the lagged target of the arm. If it cannot clear the item, stay behind.
  inFront(rings,box){
    if(!rings || !box || (!this.near && box.reach===undefined))return armSegments;
    let previousClear=false;
    for(let i=Math.ceil(shaftSegments*.56);i<shaftSegments-2;i++){
      const p=rings[i], k=3/(3-p.z);
      const gap=Math.max(Math.abs(p.x*k-box.x)-box.rx, Math.abs(p.y*k-box.y)-box.ry);
      const clear=gap>p.r*1.65+.012;
      if(previousClear && clear)return i;
      previousClear=clear;
    }
    return armSegments;
  }
}

// A swept, lit half-cylinder facing the camera. Each material is sampled
// along the length of its own limb. View-space normals also light the wet
// underside from the point source just below the aperture.
class ArmSurface {
  constructor(canvas,skin){
    this.canvas=canvas;
    this.skin=skin;
    this.gl=canvas.getContext("webgl",{alpha:true,antialias:true,premultipliedAlpha:true});
    if(!this.gl){this.flat=canvas.getContext("2d");return;}
    this.prepareOrFallback();
    if(!this.gl)return;
    canvas.addEventListener("webglcontextlost",e=>e.preventDefault());
    canvas.addEventListener("webglcontextrestored",()=>this.prepareOrFallback());
  }
  prepareOrFallback(){
    try { this.prepare(); }
    catch(error) {
      // A canvas that already owns a WebGL context cannot switch to 2D in place.
      console.warn("Режим Canvas 2D для щупалец",error);
      const replacement=this.canvas.cloneNode(false);
      this.canvas.replaceWith(replacement);
      this.canvas=replacement;
      this.gl=null;
      this.flat=replacement.getContext("2d");
    }
  }
  prepare(){
    const gl=this.gl, program=gl.createProgram();
    const compile=(type,source)=>{
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
    };
    compile(gl.VERTEX_SHADER,`
      uniform float pan;
      attribute vec3 center, tangent;
      attribute vec4 profile;
      attribute vec2 turn;
      varying vec3 normal, position;
      varying vec2 uv;
      void main(){
        vec3 axis=normalize(tangent);
        vec3 side=normalize(vec3(-axis.y,axis.x,0.0));
        vec3 face=cross(axis,side);
        normal=side*turn.x+face*turn.y;
        position=center+normal*profile.x;
        vec2 screen=position.xy*(3.0/(3.0-position.z));
        gl_Position=vec4((screen.x+pan)/1.45,-screen.y/1.45,-position.z,1.0);
        uv=vec2(profile.y,profile.z+profile.w*turn.x);
      }`);
    compile(gl.FRAGMENT_SHADER,`
      precision mediump float;
      uniform sampler2D skin;
      uniform vec2 lighting;
      varying vec3 normal,position;
      varying vec2 uv;
      void main(){
        vec4 tex=texture2D(skin,uv,-.64);
        if(tex.a<.15)discard;
        vec3 n=normalize(normal);
        vec3 ray=vec3(0.,.04,.03)-position;
        float light=lighting.x/(1.+31.*dot(ray,ray));
        vec3 l=normalize(ray);
        float diffuse=max(0.,dot(n,l));
        float spec=pow(max(0.,dot(n,normalize(vec3(0.,0.,1.)+l))),18.);
        float edge=pow(1.-max(0.,n.z),2.);
        vec3 rgb=tex.rgb*(.81+.34*max(0.,dot(n,vec3(-.5,-.4,.74))))*lighting.y;
        rgb=mix(rgb,vec3(.105,.035,.15),.75*edge);
        rgb+=vec3(.22,1.,.46)*light*(.17+diffuse*.80+edge*.95+spec);
        float immersion=(1.-smoothstep(.072,.164,uv.x))*lighting.x;
        rgb=mix(rgb,vec3(.27,1.,.57),immersion*.73);
        float alpha=tex.a*smoothstep(.067,.089,uv.x);
        gl_FragColor=vec4(rgb*alpha,alpha);
      }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    this.lighting=gl.getUniformLocation(program,"lighting");
    this.panLocation=gl.getUniformLocation(program,"pan");
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    this.buffer=new Float32Array((armSegments+1)*13*12);
    gl.bufferData(gl.ARRAY_BUFFER,this.buffer.byteLength,gl.DYNAMIC_DRAW);
    for(const [name,count,offset] of [["center",3,0],["tangent",3,3],["profile",4,6],["turn",2,10]]){
      const idx=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(idx);
      gl.vertexAttribPointer(idx,count,gl.FLOAT,false,48,offset*4);
    }
    const indices=[];
    for(let i=0;i<armSegments;i++)for(let j=0;j<12;j++){
      const v=i*13+j;
      indices.push(v,v+1,v+13,v+1,v+14,v+13);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);
    const texture=document.createElement("canvas");
    texture.width=2048;texture.height=1024;
    texture.getContext("2d").drawImage(this.skin,0,0,texture.width,texture.height);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }
  clear(intensity,brightness,pan){
    const g=this.gl,w=this.canvas.width;
    if(g){
      g.viewport(0,0,w,w);
      g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
      g.uniform2f(this.lighting,intensity,brightness);
      g.uniform1f(this.panLocation,pan);
    }else{
      this.flat.setTransform(1,0,0,1,0,0);
      this.flat.clearRect(0,0,w,w);
      this.flat.setTransform(w/2.9,0,0,w/2.9,w/2+w*pan/2.9,w/2);
      this.energy=intensity;
    }
  }

  tintSoftware(){
    if(!this.flat)return;
    const c=this.flat;
    c.save();
    c.globalCompositeOperation="source-atop";
    c.globalAlpha=Math.min(1,this.energy);
    const light=c.createRadialGradient(0,.028,.005,0,0,.25);
    light.addColorStop(0,"#46ff94e6");light.addColorStop(1,"#06ba4900");
    c.fillStyle=light;
    c.fillRect(-.28,-.28,.56,.56);
    c.restore();
  }

  limb(arm,rings,start,end){
    if(!rings || start>=end)return;
    const gl=this.gl, data=this.buffer;
    if(!gl)return this.software(arm,rings,start,end);
    let at=start*13*12;
    const begin=at;
    for(let i=start;i<=end;i++){
      const p=rings[i], a=rings[Math.max(0,i-1)], b=rings[Math.min(armSegments,i+1)];
      const {u,center,span}=p.section;
      const twist=.012*Math.sin(u*6+arm.phase);
      for(let j=0;j<=12;j++){
        const angle=(j-6)*Math.PI/12;
        data.set([p.x,p.y,p.z,b.x-a.x,b.y-a.y,b.z-a.z,p.r,u,center+twist*span,-arm.side*span*.5,
          Math.sin(angle),Math.cos(angle)],at);
        at+=12;
      }
    }
    gl.bufferSubData(gl.ARRAY_BUFFER,begin*4,data.subarray(begin,at));
    gl.drawElements(gl.TRIANGLES,(end-start)*12*6,gl.UNSIGNED_SHORT,start*12*6*2);
  }

  // Retain the same articulated pose and occlusion on machines without WebGL.
  software(arm,rings,start,end){
    const c=this.flat, img=this.skin, w=img.naturalWidth,h=img.naturalHeight;
    for(let i=start;i<end;i++){
      const a=rings[i],b=rings[i+1],{u,center,span}=a.section;
      const k=3/(3-a.z),l=3/(3-b.z);
      const dx=b.x*l-a.x*k,dy=b.y*l-a.y*k;
      c.save();
      c.globalAlpha=ease((u-.067)/.022);
      c.translate(a.x*k,a.y*k);
      c.rotate(Math.atan2(dy,dx));c.scale(1,-arm.side);
      c.drawImage(img,u*w,(center-span*.5)*h,(b.section.u-u)*w,span*h,
        -.0015,-a.r*k,Math.hypot(dx,dy)+.003,a.r*2*k);
      c.restore();
    }
  }
}

class AbyssOctopus {
  constructor(){
    this.well=byId("well").getContext("2d");
    this.pool=byId("ichor").getContext("2d");
    const skin=byId("arm-atlas"), profiles=OctopusArm.profiles(skin);
    this.arms=[
      new OctopusArm(profiles[1],-.105,-1,.324,92,2.52,1.67,.037,false),
      new OctopusArm(profiles[3], .10,  1,.285,68,2.01,4.35,.036,false),
      new OctopusArm(profiles[0],-.189,-1,.176,47,2.88,3.54,.041,true),
      new OctopusArm(profiles[4], .182, 1,.205,75,3.22,5.25,.041,true),
      new OctopusArm(profiles[2], .002,-1,.24,56,2.35,.24,.035,true)
    ];
    this.surface=new ArmSurface(byId("tentacles"),skin);
  }

  submerge(){
    for(const arm of this.arms)arm.reach=0;
  }

  resize(mouth){
    if (!mouth.width) return;
    const {left,top}=sceneBounds();
    const w=2.9*mouth.width;
    const pixels=Math.round(Math.min(w*Math.min(2,Math.max(1.45,devicePixelRatio)),1570));
    for(const canvas of [this.surface.canvas,this.well.canvas]){
      if(canvas.width!==pixels)canvas.width=canvas.height=pixels;
      Object.assign(canvas.style,{left:(mouth.x-left-w/2)+"px",top:(mouth.y-top-w/2)+"px",
        width:w+"px",height:w+"px"});
    }
  }

  liquid(time,level){
    // Opaque liquid beneath the moving lid. Only its emission depends on distance.
    const c=this.pool, w=c.canvas.width/2,h=c.canvas.height/2;
    c.setTransform(w,0,0,h,w,h);
    c.globalAlpha=1;
    const depth=c.createLinearGradient(0,-1,0,1);
    depth.addColorStop(0,"#013929");
    depth.addColorStop(.38,"#04754a");
    depth.addColorStop(.78,"#0cbd65");
    depth.addColorStop(1,"#04613d");
    c.fillStyle=depth;
    c.fillRect(-1,-1,2,2);
    const core=c.createRadialGradient(.05*Math.sin(time*1.7),.12,.02,0,0,1.06);
    core.addColorStop(0,"#e1ffbf");
    core.addColorStop(.42,"#a1ff8a");
    core.addColorStop(.8,"#16ee83");
    core.addColorStop(1,"#044f3d");
    c.globalAlpha=.16+.84*level;
    c.fillStyle=core;
    c.fillRect(-1,-1,2,2);

    // Narrow, moving reflections break up the surface even with the lid barely raised.
    for(let i=0;i<11;i++){
      const phase=i*2.39+time*(.65+i%3*.12);
      const x=.81*Math.sin(i*1.83)+.044*Math.cos(phase);
      const y=.53*Math.cos(i*2.13)+.085*Math.sin(phase);
      const span=.035+.034*(1+Math.sin(phase));
      c.beginPath();
      c.moveTo(x-span,y);
      c.quadraticCurveTo(x,y+.046,x+span,y-.018);
      c.quadraticCurveTo(x,y+.17,x-span,y);
      c.globalAlpha=.22+.14*Math.cos(phase)+.12*level;
      c.fillStyle="#caffcb";c.fill();
    }
    // Short, offset rings follow each point where a limb meets the surface.
    for(const arm of this.arms){
      const beat=time*arm.rate+arm.phase;
      const f=(beat*.24)%1;
      const radius=.07+f*(.14+.15*arm.reach);
      c.beginPath();
      c.ellipse(arm.root/.258,arm.near ? .28 : -.33,radius,radius*.92,0,beat,beat+4.8);
      c.globalAlpha=(1-f)*(.45+.46*level);
      c.strokeStyle="#caffae";c.lineWidth=.035;c.stroke();
    }
    // The meniscus catches light along the ceramic edge.
    c.globalAlpha=.62+.36*level;
    c.strokeStyle="#8fffa8";c.lineWidth=.044;
    c.beginPath();c.ellipse(0,.01,.97,.9,0,.12,Math.PI-.15);c.stroke();
  }

  illuminate(time,level,pan){
    const c=this.well, width=c.canvas.width;
    c.setTransform(width/2.9,0,0,width/2.9,width/2+width*pan/2.9,width/2);
    c.save();
    // Only the hollow of the neck emits light. The clay under the
    // foreground lip is held out, including the handles and the body.
    c.beginPath();c.moveTo(-.47,-.65);c.lineTo(.47,-.65);c.lineTo(.47,0);
    c.ellipse(0,0,.257,.044,0,0,Math.PI);c.lineTo(-.47,0);c.clip();
    c.globalAlpha=level;
    c.globalCompositeOperation="lighter";
    const mist=c.createRadialGradient(0,.018,0,0,.018,.37);
    mist.addColorStop(0,"#47f9738f");mist.addColorStop(.42,"#00ce694e");
    mist.addColorStop(1,"#00dc9600");c.fillStyle=mist;c.fillRect(-.4,-.37,.8,.42);
    // The ribbons taper as they rise, with a different period and phase
    // across the opening. The pool breaks into short arcs between the roots.
    for(let i=0;i<9;i++){
      const beat=time*(1.12+i*.055)+i*3.94, x=(i-4)*.048;
      const h=.15+.11*Math.sin(beat)+.16*(1-Math.abs(x)*4);
      const shift=Math.cos(beat)*.047;
      const fog=c.createLinearGradient(0,0,0,-h);
      fog.addColorStop(0,"#8cff913f");fog.addColorStop(.47,"#56ff8119");fog.addColorStop(1,"#36c48700");
      c.fillStyle=fog;
      c.beginPath();c.moveTo(x-.038,.02);
      c.bezierCurveTo(x-.04+shift,-h*.5,x-shift,-h*.75,x+shift*1.6,-h);
      c.bezierCurveTo(x-shift,-h*.7,x+.042+shift,-h*.46,x+.036,.02);
      c.fill();
      c.beginPath();c.ellipse(0,0,.238,.039,0,beat,beat+.41);
      c.strokeStyle="#baffae88";c.lineWidth=.004;c.stroke();
    }
    for(let i=0;i<32;i++){
      const f=(time*(.49+i%5*.122)+i*.38196)%1;
      const x=Math.sin(23.17*i)*.202*(1-f*.34)+.031*Math.sin(time*2.7+f*7+i);
      const y=-f*(.17+.052*(i%6));
      c.globalAlpha=level*(1-f);
      c.fillStyle=i%3?"#aaffb5":"#46ed97";
      c.beginPath();c.ellipse(x,y,.0027+i%3*.0008,.003+.005*f,0,0,Math.PI*2);c.fill();
    }
    c.restore();
  }

  draw(mouth,target,open,time,dt,still,grip,goals){
    const {surface,well}=this;
    const t=still?0:time/1000;
    const energy=ease((open-.10)/.78)*(.9+.046*Math.sin(t*5)+.045*Math.sin(t*3.71)+.25*grip);
    const ambient=1-light[1]*.32-light[0]*.1;
    // Shift both depth passes together to cover the floor left of the
    // vessel, with the same pixel density and without moving the lip.
    const pan=goals.size ? .7 : 0;
    if(this.pan!==pan){
      this.pan=pan;
      surface.canvas.style.translate=well.canvas.style.translate=(-100*pan/2.9)+"% 0";
    }
    surface.clear(energy,ambient,pan);
    well.setTransform(1,0,0,1,0,0);
    well.clearRect(0,0,well.canvas.width,well.canvas.height);
    this.liquid(t,Math.min(1,energy));
    if(open<.01){this.submerge();return;}
    this.illuminate(t,Math.min(1,energy),pan);
    const box=target?{x:(target.x-mouth.x)/mouth.width,y:(target.y-mouth.y)/mouth.width,
      rx:target.width*.5/mouth.width,ry:target.height*.5/mouth.width}:null;
    const aim=box?{...box}:null;
    if(aim){
      const magnitude=Math.hypot(aim.x,aim.y);
      if(magnitude>1.085){aim.x*=1.085/magnitude;aim.y*=1.085/magnitude;}
    }
    // Bases always sit behind the catch. Only a wrist that has rounded
    // its silhouette can cross in front, even while the lid is opening.
    const front=[];
    for(const arm of this.arms){
      const cargo=goals.get(arm);
      const rings=cargo ? arm.snatch(cargo,t,pan) : arm.pose(aim,open,t,dt,still,grip,pan);
      const split=arm.inFront(rings,cargo||box);
      surface.limb(arm,rings,0,split);
      if(split<armSegments)front.push({arm,rings,split});
    }
    surface.tintSoftware();
    well.setTransform(1,0,0,1,0,0);
    well.drawImage(surface.canvas,0,0);
    surface.clear(energy,ambient,pan);
    for(const {arm,rings,split} of front)surface.limb(arm,rings,split-1,armSegments);
    surface.tintSoftware();
  }
}

// Recorded contacts in credit-stack.wav, relative to the start of flight.
const coinArrivals = [446,516,578,668,712,813];

// The shop settles a spill in place(). These sprites have no hit targets
// or inventory IDs that can be picked up again. Work in mouth-relative
// coordinates so a resize during the catch keeps the grasp registered.
class FloorSale {
  constructor(tiles,board,n,mouth,arms,now,freeAt) {
    const cell=board.width/n, w=mouth.width;
    const compact=Math.min(1,Math.sqrt(4.5/tiles.length));
    const scatter=[-16,16,-11,22,6,-18,11,-8,19];
    this.drops=[];
    this.start=now;
    let lastImpact=0;
    for(const [i,{item,sprite}] of tiles.entries()){
      const f=IthacaTrade.art(item.kind), [cx,cy,scale]=f.poses[item.turns];
      const x0=(board.left+(item.x+cx/catchCell.w)*cell-mouth.x)/w;
      const y0=(board.top+(item.y+cy/catchCell.h)*board.height/n-mouth.y)/w;
      const width=f.src[2]*scale*cell/catchCell.w/w;
      const height=width*f.src[3]/f.src[2];
      const size=compact*Math.min(1,.54/width,.39/height);
      const tilt=scatter[i%scatter.length], angle=(f.angle+tilt)*Math.PI/180;
      const sin=Math.abs(Math.sin(angle)), cos=Math.abs(Math.cos(angle));
      const rx=(width*cos+height*sin)*size/2, ry=(width*sin+height*cos)*size/2;
      const {x,y}=this.landing(rx,ry,i);
      // One ballistic hop. The vertical speed at impact sets the rebound.
      const lift=.48+.08*(i%3), g=20;
      const flight=(lift+Math.sqrt(lift*lift+2*g*(y-y0)))/g;
      const delay=i*16;
      lastImpact=Math.max(lastImpact,delay+flight*1000);
      sprite.className="meal floor-loot";
      sprite.style.rotate=f.angle+"deg";
      const rotation=90*(item.turns===3?-1:item.turns);
      this.drops.push({sprite,x0,y0,x,y,rx,ry,width,height,size,tilt,angle:f.angle,rotation,flight,lift,g,delay});
    }
    // Nearest first. Dispatch one arm per item and reuse it only once
    // the previous catch has gone below the lip.
    this.drops.sort((a,b)=>Math.hypot(a.x,a.y)-Math.hypot(b.x,b.y));
    const order=arms.slice().sort((a,b)=>b.root-a.root);
    const first=Math.max(now+lastImpact-85,freeAt);
    const reach=205, haul=393, stagger=43;
    const waveTime=reach+haul+stagger*(order.length-1);
    this.drops.forEach((drop,i)=>{
      const wave=Math.floor(i/order.length), rank=i%order.length;
      const count=Math.min(order.length,this.drops.length-wave*order.length);
      drop.arm=order[order.length-count+rank];
      drop.begin=first+wave*waveTime+rank*stagger;
      drop.grab=drop.begin+reach;
      drop.end=drop.grab+haul;
      drop.sound=rank===0;
    });
    this.end=this.drops.at(-1).end;
  }

  landing(rx,ry,index) {
    // Pack irregular, slightly overlapping silhouettes on the paving.
    // Sample depth as well as distance along the floor, avoiding a row.
    let best=Infinity,spot;
    for(let i=0;i<110;i++){
      const x=-.53-rx-((i*37)%109)/109*(1.51-2*rx);
      const bottom=.85+.26*((i*17+index*7)%29)/28;
      const y=bottom-ry;
      let cost=(x+1.04)**2+.58*(bottom-.98-.11*Math.sin(index*2.35+.9))**2;
      for(const other of this.drops){
        const spacing=Math.hypot((x-other.x)/(rx+other.rx),(y-other.y)/(ry+other.ry));
        cost+=40*Math.max(0,.81-spacing)**2;
      }
      if(cost<best){best=cost;spot={x,y};}
    }
    return spot;
  }

  draw(time,mouth,goals,sound) {
    let open=0;
    for(const d of this.drops){
      if(time>=d.end){d.sprite.remove();continue;}
      const t=Math.max(0,(time-this.start-d.delay)/1000);
      const fall=ithacaClamp(t/d.flight), bounce=Math.max(0,t-d.flight);
      const reach=ease((time-d.begin)/(d.grab-d.begin));
      const pull=ithacaClamp((time-d.grab)/(d.end-d.grab));
      const lift=ithacaClamp(pull/.64), dive=ease((pull-.64)/.36);
      let x=mix(d.x0,d.x,fall), y;
      if(fall<1)y=d.y0-d.lift*t+.5*d.g*t*t;
      else y=d.y+Math.min(0,bounce*(.5*d.g*bounce-.125*(d.g*d.flight-d.lift)));
      let angle=mix(d.rotation,d.tilt,ease(fall)) + 6*Math.exp(-bounce*20)*Math.sin(39*bounce);
      let k=mix(1,d.size,ease(fall));
      open=Math.max(open,ease((time-d.begin+92)/102));
      if(time>=d.begin){
        if(d.sound && time>=d.grab){sound.play("shop-sell");d.sound=false;}
        // Snap off the floor, arc over the rim, then disappear into the pool.
        x=d.x*(1-.955*ease(lift))*(1-dive);
        y=mix(mix(y,-.16,1-(1-lift)**2),.016,dive);
        angle+=Math.sign(d.tilt)*(26*lift+31*dive);
        k*=(1-.27*lift)*(1-.99*dive);
        const a=(d.angle+angle)*Math.PI/180;
        const sin=Math.abs(Math.sin(a)),cos=Math.abs(Math.cos(a));
        goals.set(d.arm,{x,y,reach,dive,rx:k*(d.width*cos+d.height*sin)/2,ry:k*(d.width*sin+d.height*cos)/2});
      }
      const s=d.sprite.style;
      const scene=sceneBounds();
      s.left=mouth.x-scene.left+x*mouth.width+"px";s.top=mouth.y-scene.top+y*mouth.width+"px";
      s.width=d.width*mouth.width+"px";
      s.transform="scale("+k+") rotate("+angle+"deg)";
      s.opacity=String(1-dive*dive);
    }
    return open;
  }
}

class MerchantAmphora {
  constructor(sound) {
    this.sound = sound;
    this.pot = byId("amphora");
    this.price = byId("sale-price");
    this.walletCoin = byId("wallet").querySelector(".coin");
    this.priceCoin = this.walletCoin.cloneNode(true);
    this.octopus = new AbyssOctopus();
    this.effects = byId("effects");
    this.open = 0;
    this.target = null;
    this.meal = null;
    this.sales = [];
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const resize=()=>{this.octopus.resize(this.mouth());this.wake();};
    new ResizeObserver(resize).observe(this.pot);
    resize();
  }

  mouth() {
    const r = this.pot.getBoundingClientRect();
    return {x:r.left+r.width*.496,y:r.top+r.height*.062,width:r.width};
  }

  interaction(x,y) {
    const r = this.pot.getBoundingClientRect(), mouth = this.mouth();
    const over = x>=r.left && x<=r.right && y>=r.top-r.height*.12 && y<=r.bottom;
    const distance = Math.hypot((x-mouth.x)*.85,y-mouth.y);
    return {over, open:over ? 1 : Math.max(0,1-distance/(mouth.width*1.6))};
  }

  follow(item,price,x,y,sprite) {
    if (!price) { this.clear(); return false; }
    const {over,open} = this.interaction(x,y);
    // Hit testing stays under the cursor. The arms track the visible catch,
    // including the grab offset of long or rotated inventory pieces.
    const box=sprite?.getBoundingClientRect();
    this.target = box?.width ? {x:box.left+box.width/2,y:box.top+box.height/2,width:box.width,height:box.height,open} :
      {x,y,width:this.mouth().width*.35,height:this.mouth().width*.35,open};
    const action = IthacaTrade.baits[item.kind] ?
      (over ? "Продать 1 шт" : "Цена за 1 шт") : (over ? "Продать" : "Цена");
    const quote = action + " · " + price;
    if (this.quote !== quote) {
      this.quote = quote;
      this.price.replaceChildren(quote,this.priceCoin);
    }
    this.pot.classList.add("quoting");
    this.pot.classList.toggle("ready",over);
    this.wake();
    return over;
  }

  clear() {
    if (!this.target) return;
    this.target = null;
    this.quote = null;
    this.pot.classList.remove("ready","quoting");
    this.price.textContent = "Сбрасывайте сюда предметы для продажи";
    this.wake();
  }

  collect(tiles,board,n) {
    if (!tiles.length) return null;
    if(this.reduce.matches){
      this.sound.play("shop-sell");
      this.sound.play("shop-credit");
      return null;
    }
    const now=performance.now(), mouth=this.mouth();
    const sale=new FloorSale(tiles,board,n,mouth,this.octopus.arms,now,this.sales.at(-1)?.end||0);
    this.sales.push(sale);
    this.pot.classList.add("collecting");
    for(const d of sale.drops)this.effects.append(d.sprite);
    sale.draw(now,mouth,new Map(),this.sound);
    this.wake();
    return {start:sale.end,duration:coinArrivals.at(-1)};
  }

  clearFloor() {
    for(const sale of this.sales)for(const d of sale.drops)d.sprite.remove();
    this.sales.length=0;
    this.pot.classList.remove("collecting");
    this.wake();
  }

  wake() {
    if (!this.frame) this.frame = requestAnimationFrame(t => this.draw(t));
  }

  reset() {
    this.clear();
    this.clearFloor();
    this.meal?.animation.cancel();
    this.meal = null;
    this.open = 0;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pot.classList.remove("consuming");
    this.pot.style.removeProperty("--open");
    this.effects.replaceChildren();
    const mouth=this.mouth();
    if (mouth.width) this.octopus.draw(mouth,null,0,0,0,true,0,new Map());
  }

  draw(time) {
    this.frame=0;
    const dt=Math.max(1,Math.min(64,time-(this.lastFrame??time-16)));
    this.lastFrame=time;
    const mouth=this.mouth(),still=this.reduce.matches;
    if (!mouth.width) return;
    let target=this.target, grip=0;
    if(this.meal){
      const {ghost,animation,duration}=this.meal;
      const t=ithacaClamp((animation.currentTime||0)/duration);
      const r=ghost.getBoundingClientRect();
      target={x:r.left+r.width/2,y:r.top+r.height/2,width:r.width,height:r.height,open:1};
      grip=ease((t-.24)/.76);
    }
    const goals=new Map();
    let floorOpen=0;
    if(this.sales.length){
      this.sales=this.sales.filter(sale=>{
        floorOpen=Math.max(floorOpen,sale.draw(time,mouth,goals,this.sound));
        if(time<sale.end)return true;
        this.creditCoins();
        return false;
      });
      if(!this.sales.length)this.pot.classList.remove("collecting");
    }
    const goal=Math.max(target?.open||0,floorOpen);
    // The light and arms leave first. A heavy lid follows the last tip.
    const speed=this.meal||floorOpen?32:goal>this.open?74:94;
    this.open+=(goal-this.open)*(still?1:1-Math.exp(-dt/speed));
    if(Math.abs(this.open-goal)<.005)this.open=goal;
    this.pot.style.setProperty("--open",this.open.toFixed(3));
    // A fresh item in the hand over the board must not call out the spare
    // arms while the lid opens or closes for a floor sale.
    if(!target?.open)target=null;
    this.octopus.draw(mouth,target,this.open,time,dt,still,grip,goals);
    if(this.sales.length || this.meal || this.open!==goal || (this.open>0 && !still))this.wake();
  }

  swallow(sprite,x,y,width) {
    this.sound.play("shop-sell");
    if (this.reduce.matches) { this.sound.play("shop-credit"); return null; }
    const mouth=this.mouth(), duration=440;
    const {left,top}=sceneBounds();
    const ghost=document.createElement("canvas");
    ghost.className="meal"; ghost.width=sprite.width; ghost.height=sprite.height;
    ghost.getContext("2d").drawImage(sprite,0,0);
    Object.assign(ghost.style,{left:(x-left)+"px",top:(y-top)+"px",width:width+"px",rotate:sprite.style.rotate});
    this.effects.append(ghost);
    const dx=mouth.x-x,dy=mouth.y-y,w=mouth.width;
    const frame=(offset,x,y,k,angle,opacity=1)=>({offset,opacity,left:(x-left)+"px",top:(y-top)+"px",
      transform:"scale("+k+") rotate("+angle+"deg)"});
    // A small recoil, a lift over the lip and a quick plunge. Sample the
    // animated rectangle in draw() so the grip cannot slip off a rotated fish.
    const animation=ghost.animate([
      frame(0,x,y,1,0),
      frame(.21,x+dx*.06,y+dy*.08-.035*w,1.015,-4),
      frame(.63,x+dx*.84,mouth.y-.14*w,.7,12),
      frame(.85,mouth.x,mouth.y-.046*w,.32,35),
      frame(1,mouth.x,mouth.y+.012*w,.016,55,0)
    ],{duration,easing:"ease-in-out",fill:"forwards"});
    this.meal={ghost,animation,time:performance.now(),duration};
    this.pot.classList.add("consuming");
    this.wake();
    animation.onfinish=()=>{
      if (!ghost.isConnected) return;
      ghost.remove();
      if(this.meal?.ghost===ghost){
        this.meal=null;
        // The wrist has passed below the rim. Do not let it spring out
        // again while the lid still has a few frames left to close.
        this.octopus.submerge();
        this.pot.classList.remove("consuming");
        this.wake();
      }
      this.creditCoins();
    };
    return {start:this.meal.time+duration,duration:coinArrivals.at(-1)};
  }

  creditCoins() {
    const a=this.pot.getBoundingClientRect();
    this.sound.play("shop-credit");
    flyShopCoins(this.walletCoin,this.effects,a.left+a.width/2,a.top+a.height*.12,this.reduce.matches);
  }
}

// Both the amphora and the dealer pay into a local wallet, in room coordinates.
function flyShopCoins(walletCoin,effects,x,y,still) {
    const b=walletCoin.getBoundingClientRect();
    if (!b.width) return;
    const {left,top}=effects.getBoundingClientRect();
    const dx=b.left+b.width/2-x,dy=b.top+b.height/2-y;
    for (let i=0;i<(still?1:coinArrivals.length);i++) {
      const p=walletCoin.cloneNode(true);
      p.classList.add("spark");
      Object.assign(p.style,{left:(x-left)+"px",top:(y-top)+"px"});effects.append(p);
      const spread=(i%5-2)*8;
      const delay=i*44;
      const duration=still ? 100 : coinArrivals[i]-delay;
      const flight=p.animate([{transform:"scale(.5)",opacity:0},
        {transform:"translate("+spread+"px,-12px) scale(1)",opacity:1,offset:.14},
        {transform:"translate("+(dx*.54+spread*1.5)+"px,"+(dy*.45-30-i%4*5)+"px)",opacity:1,offset:.58},
        {transform:"translate("+dx+"px,"+dy+"px) scale(.3)",opacity:0}],
        {duration,delay,fill:"both",easing:"ease-in-out"});
      flight.onfinish=()=>p.remove();
    }
    return {start:performance.now(),duration:coinArrivals.at(-1)};
}
