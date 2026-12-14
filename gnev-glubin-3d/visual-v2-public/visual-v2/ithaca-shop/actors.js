"use strict";

// Seconds from opening the location. The light controls use a different clock.
const keeperStart=20, keeperPeriod=90;
const liftTime=.80, closeTime=.56, lookTime=142/60, openTime=.36, lowerTime=.82;
const gestureLength=liftTime+closeTime+lookTime+openTime+lowerTime;
const smoothStep=(a,b,t)=>{
  const u=Math.max(0,Math.min(1,(t-a)/(b-a)));
  return u*u*(3-2*u);
};

// The central folds, tunic, brooch and hair stay registered throughout.
// Register the unwarped hand drawings by the wrist and the axis of the cuff
// (original art coordinates). A single bracer sits over the joint throughout.
const handKeys=[
  ["rest",684,695,-53,360,330,
    "M230 317 Q226 299 251 298 L267 297 277 311 287 315 292 322 300 325 305 334 320 312 Q361 308 376 351 L373 365 345 396 339 396 Q331 412 305 405 L289 391 261 400 Q246 400 247 384 Q228 389 229 367 Q212 357 227 344 L261 321 267 318 248 321 Q235 332 230 317"],
  ["loosen",684,630,-47,360,330,
    "M195 242 L236 231 269 247 282 254 310 272 343 256 Q374 255 379 297 L375 307 340 333 Q326 340 303 327 L277 304 242 319 Q226 320 229 305 L255 286 221 301 Q207 298 206 285 Q188 277 199 265 L219 253 Q196 262 195 242"],
  ["release",662,606,-30,360,330,
    "M149 245 L191 227 231 233 281 253 289 247 332 223 Q358 222 368 264 L365 278 319 302 311 302 Q290 316 250 296 L226 293 195 310 Q181 312 180 300 L166 301 154 287 Q143 286 147 269 L174 257 154 261 Q145 257 149 245"],
  ["low",620,577,-12,360,330,
    "M76 239 L137 219 101 226 Q89 224 91 215 L145 203 186 209 227 226 252 231 256 227 306 208 Q333 208 336 252 L334 266 323 272 272 282 263 277 Q246 288 201 268 L171 265 142 277 Q129 281 129 267 L158 248 141 251 111 264 Q95 267 97 257 L136 234 109 244 85 250 Q75 250 76 239"],
  ["cross",553,496,5,340,330,
    "M29 115 L85 110 140 122 199 142 210 137 274 139 Q295 155 281 199 L273 209 211 198 201 194 Q176 204 131 186 L106 183 63 200 Q45 196 51 185 L75 166 48 180 Q28 181 32 160 L51 151 25 159 Q13 158 18 143 L62 133 36 131 Q26 128 29 115"],
  ["mid",579,429,13,360,300,
    "M46 64 L99 58 128 72 140 74 164 85 190 96 217 103 220 100 274 109 Q299 113 292 147 Q286 173 276 176 L210 153 204 148 Q193 157 150 136 L135 130 121 130 89 148 Q74 149 79 139 L110 117 131 111 110 112 59 132 Q47 131 51 122 L96 98 82 106 40 109 Q31 105 36 96 L92 79 119 82 96 77 57 78 Q45 76 46 64"],
  ["brooch",570,375,29,360,250,
    "M56 41 L105 47 127 58 147 64 169 79 212 103 220 100 236 114 275 131 Q286 167 250 191 L239 189 192 155 182 144 Q161 143 130 125 L109 122 77 123 Q68 124 69 110 L113 106 55 96 Q44 97 46 82 L103 84 54 77 Q39 77 41 61 L94 65 124 72 98 63 64 58 Q56 54 56 41"],
  ["turn",559,383,36,360,200,
    "M87 52 Q88 43 96 47 L139 70 157 91 167 102 192 146 205 160 214 157 264 194 Q269 222 238 249 L229 249 182 204 176 195 157 186 132 154 84 140 Q74 134 78 126 L115 130 136 136 115 119 73 104 Q64 100 68 89 L121 102 88 86 Q66 76 73 63 L116 78 92 62 Z"],
  ["rise",602,361,54,360,180,
    "M168 65 Q168 57 177 60 L212 80 232 105 245 146 254 166 260 164 301 222 Q292 245 254 251 L226 204 221 193 225 188 Q209 183 197 141 L180 133 155 129 Q148 126 152 115 L187 119 202 126 190 113 154 101 Q144 98 147 86 L176 89 157 86 Q146 80 153 71 L184 77 Q171 71 168 65 Z"],
  ["inspect",624,332,67,460,130,
    "M96 70 Q97 67 104 67 Q98 63 101 56 Q102 53 105 53 L127 52 Q121 41 123 38 L125 34 168 31 200 101 185 185 194 193 213 243 Q190 265 150 264 L137 208 139 195 Q129 181 129 162 L130 128 120 111 102 104 Q92 99 95.5 91 Q96 89 101 90 L117 92 132 98 145 113 134 92 112 83 Q97 83 96 70 Z"],
  ["extend",660,324,70,540,80,
    "M39 58 L143 57 164 160 136 202 148 228 170 288 Q142 310 113 310 L92 249 70 173 39 153 Z"],
  ["pose",696,311,80,540,80,
    "M78 40 H213 V170 L196 280 Q167 297 133 294 L107 215 82 176 Z"],
  ["bend",688,309,73,540,80,
    "M82 40 H209 V183 L195 276 Q171 294 131 296 L106 208 87 187 Z"],
  ["curl",686,309,73,540,80,
    "M80 48 H212 V173 L193 278 Q168 294 130 296 L105 205 83 180 Z"]
];

// Wrist and elbow in the room. Uneven time spacing lets the hand leave the
// belt gently, sweep quickly across the tunic and brake near the face.
const armTrack=[
  [0,684,695,789,531],
  [0.14,674,647,793,520],
  [0.23,650,602,797,512],
  [0.332,605,550,793,504],
  [0.436,566,489,782,490],
  [0.52,554,432,767,482],
  [0.597,561,382,747,485],
  [0.673,592,342,730,497],
  [0.754,638,320,720,507],
  [0.85,679,312,715,512],
  [1,696,311,714,513],
];
function keeperArmAt(t){
  // Cubic Hermite curves with shared tangent at each key and zero speed at rest.
  const k=armTrack;
  let i=0;
  while (i<k.length-2 && k[i+1][0]<t) i++;
  const [a,b]=[k[i],k[i+1]], dt=b[0]-a[0], u=(t-a[0])/dt;
  const tangent=(n,j)=>n===0 || n===k.length-1 ? 0 :
    dt*(k[n+1][j]-k[n-1][j])/(k[n+1][0]-k[n-1][0]);
  return [1,2,3,4].map(j=>a[j]+(b[j]-a[j])*u*u*(3-2*u)
    +u*(1-u)*((1-u)*tangent(i,j)-u*tangent(i+1,j)));
}

function keeperPatch(c,paint,...xy){
  c.beginPath();c.moveTo(xy[0],xy[1]);
  for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1]);
  c.closePath();c.fillStyle=paint;c.fill();
}

// The last three drawings share a crop at (620,125) in the original PNGs.
// Each pair of points brackets a knuckle, a joint or the end of a fingertip.
// Rows run from the palm to the tip. Adjacent fingers overlap when folded.
const gripLandmarks=[
  [ // open
    [[43,109,63,104],[35,92,51,80],[22.5,82.5,37,67],[10,63,27,51]],
    [[61,104,84,98],[52,77,73,65],[34,60,47,43.5],[21,37,31,26.5]],
    [[83,98,101,94],[73,64,86,54],[56.3,49.5,65,28],[30,27,43,12]],
    [[100,94,114,92],[87,58,106,46],[76,38,91,26],[56,16,72,5]]
  ],
  [ // half closed
    [[43,109,68,104],[40,100,54,78],[40,102,27,86],[33,114,15,106]],
    [[67,104,86,99],[58,82,69,60],[43,83,36.5,65],[27,95,21,83]],
    [[85,99,101,94],[70,65,84,49],[53,56,55,33],[27,56,27,41]],
    [[100,94,111,91],[86,58,106,46],[75,41,90,27],[54,17,68,6]]
  ]
];

// Where the forward drawing meets the next one. Fingers that are
// partly hidden at contact continue under their neighbour's contour.
const gripContacts=[
  [
    [[43,109,68,104],[39,102,61,81],[42,105,24,85],[26,126,9,108]],
    [[67,104,86,99],[58,84,71,61],[42,88,38,70],[25,103,19,94]],
    [[85,99,101,94],[70,65,84,49],[53,56,55,33],[25,56,25,42]],
    [[100,94,111,91],[86,58,106,46],[75,41,90,27],[54,17,68,6]]
  ],
  [
    [[43,109,68,103],[40,91,56,66],[37,93,20,80],[28,112,8,98]],
    [[67,103,84,98],[53,72,70,42],[34,73,33,50],[21,85,13,76]],
    [[83,98,100,94],[65,52,85,35],[49,54,48,29],[27,59,25,49]],
    [[99,94,111,89],[83,52,99,47],[77,42,90,32],[64,42,70,28]]
  ]
];

// Follow the arc of each joint, including the apparent shortening of the
// last phalanx as the painted nail turns away from the viewer.
function gripStrip(a,b,t){
  const turn=(x,y,u,v)=>{
    const angle=Math.atan2(y,x)+t*Math.atan2(x*v-y*u,x*u+y*v);
    const r=(1-t)*Math.hypot(x,y)+t*Math.hypot(u,v);
    return [r*Math.cos(angle),r*Math.sin(angle)];
  };
  let x=0,y=0;
  const mid=(p,j)=>(p[j]+p[j+2])/2;
  return a.map((p,i)=>{
    const q=b[i];
    if(!i){
      x=mid(p,0)*(1-t)+mid(q,0)*t;
      y=mid(p,1)*(1-t)+mid(q,1)*t;
    }else{
      const [dx,dy]=turn(mid(p,0)-mid(a[i-1],0),mid(p,1)-mid(a[i-1],1),
        mid(q,0)-mid(b[i-1],0),mid(q,1)-mid(b[i-1],1));
      x+=dx;y+=dy;
    }
    const [u,v]=turn(p[2]-p[0],p[3]-p[1],q[2]-q[0],q[3]-q[1]);
    return [x-u/2,y-v/2,x+u/2,y+v/2];
  });
}

// Lay the original ink, shading and fingernail on each moving phalanx.
// The nail stays on the last segment of the original finger throughout.
function gripPanel(c,img,a,b,p,q){
  function triangle(x,y,u,v,r,s,X,Y,U,V,R,S){
    u-=x;v-=y;r-=x;s-=y;U-=X;V-=Y;R-=X;S-=Y;
    const det=u*s-r*v;
    if(Math.abs(det)<.01)return;
    const cx=(U+R)/3,cy=(V+S)/3;
    c.save();c.translate(X,Y);
    c.beginPath();
    for(const [i,j] of [[0,0],[U,V],[R,S]]){
      const pad=.75/Math.max(1,Math.hypot(i-cx,j-cy));
      c.lineTo(i+(i-cx)*pad,j+(j-cy)*pad);
    }
    c.closePath();c.clip();
    c.transform((U*s-R*v)/det,(V*s-S*v)/det,(R*u-U*r)/det,(S*u-V*r)/det,0,0);
    c.drawImage(img,-x,-y);
    c.restore();
  }
  triangle(...a,b[0],b[1],...p,q[0],q[1]);
  triangle(...b,a[2],a[3],...q,p[2],p[3]);
}

class KeeperGesture {
  constructor() {
    this.actor=byId("merchant");
    this.rest=this.actor.querySelector(".figure");
    this.canvas=byId("keeper-gesture");
    const master=document.createElement("canvas");
    master.width=this.rest.naturalWidth;
    master.height=this.rest.naturalHeight;
    this.ctx=master.getContext("2d");
    this.viewport=this.canvas.getContext("2d");
    this.half=document.createElement("canvas");
    this.half.width=Math.round(master.width/2);
    this.half.height=Math.round(master.height/2);
  }
  prepareLayers(){
    // Build the plate just once, using the revealed belt from the raised pose.
    const layer=()=>{
      const a=document.createElement("canvas");
      a.width=this.rest.naturalWidth;
      a.height=780;
      return a.getContext("2d");
    };
    const body=layer(), head=layer(), width=body.canvas.width;
    const seam=new Path2D("M0 0 H941 V252 H519 L507 219 489 248 425 210 412 214 399 258 376 260 H0 Z");
    head.clip(seam);
    head.drawImage(this.rest,0,0);
    this.head=head.canvas;
    this.nearEye=new Path2D("M424 128 Q435 108 455 106 Q467 106 473 119 Q469 135 454 139 Q436 139 424 128 Z");
    this.farEye=new Path2D("M493 117 Q495 106 503 104 L514 103 519 110 519 118 516 125 502 129 L498 124 Z");
    this.nearLids=new Path2D("M447 127 Q456 125.8 466.4 122.8 Q465.8 131.7 455 132.4 L447 131 Z");
    this.farLids=new Path2D("M502 116 Q508 113.8 517.2 112.9 Q517 121.5 505.6 122.1 L502 121 Z");
    this.cheek=new Path2D("M500 168 L503 165 L513 164 L516 157 L523.7 157 V169 L511 175 L500 177 Z");

    body.drawImage(this.rest,0,0);
    body.save();
    body.clip(new Path2D("M240 0 H600 V252 H512 L501 203 490 230 420 196 407 207 399 255 394 261 H240 Z"));
    body.clearRect(0,0,width,270);
    body.restore();
    // A small neck overlap behind the jaw hides the join even on the deepest nod.
    body.fillStyle="#c56c3b";
    body.fill(new Path2D("M403 252 L407 210 468 190 504 205 504 234 482 233 420 216 411 244 Z"));
    body.save();
    body.clip(new Path2D("M575 627 L609 617 651 617 759 582 V787 H610 L597 740 575 719 Z"));
    body.clearRect(569,556,200,228);
    body.drawImage(byId("keeper-curl"),0,0);
    body.restore();

    // Remove the entire opening as well as the bent arm. The moving lining
    // will close the silhouette all the way from the shoulder to the belt.
    body.save();
    body.clip(new Path2D("M735 300 L683 366 647 414 669 541 647 580 618 606 V617 H759 V774 H902 V300 Z"));
    body.clearRect(610,300,300,480);
    body.restore();
    this.plate=body.canvas;

    // Sample the neutral pigment from this drawing. The larger planes on
    // the forearm use the original brush strokes, including the cast shade.
    const swatch=(x,y,w,h)=>{
      const tile=document.createElement("canvas");
      tile.width=w;tile.height=h;
      tile.getContext("2d").drawImage(this.rest,x,y,w,h,0,0,w,h);
      return this.ctx.createPattern(tile,"repeat");
    };
    this.skin=swatch(728,550,33,44);
    this.wool=swatch(653,393,30,10);
    this.bracer=new Path2D("M202 144 Q213 139 218 169 Q219 189 205 194 L220 198 263 205 274 206 Q298 178 276 139 L263 138 259 141 222 140 219 138 208 138 Z");
    this.hands=handKeys.map(([name,x,y,angle,left,top,path])=>({
      name,x,y,angle:angle*Math.PI/180,left,top,outline:new Path2D(path+" Z"),
      image:name==="rest" ? this.rest : byId("keeper-"+name)
    }));
    this.gripImages=[0,1,2].map(i=>this.gripKey(i));
    const sheet=document.createElement("canvas");
    sheet.width=248;sheet.height=420;
    this.gripWork=sheet.getContext("2d");
    this.gripWork.scale(2,2);
  }
  gripKey(index){
    const c=document.createElement("canvas");
    c.width=124;c.height=210;
    const g=c.getContext("2d"),hand=this.hands[11+index];
    g.translate(hand.left-620,hand.top-125);g.clip(hand.outline);
    g.drawImage(hand.image,-hand.left,-hand.top);
    return c;
  }
  gripFrame(fold){
    const i=fold<.5?0:1,t=fold*2-i;
    const keys=gripLandmarks[i],art=this.gripImages[i],c=this.gripWork;
    // The little finger starts first. The wrist follows its own slower arc.
    const pose=keys.map((f,j)=>gripStrip(f,gripContacts[i][j],t+(.27-.18*j)*t*(1-t)));
    const from=this.hands[11+i],to=this.hands[12+i];
    const x=from.x+(to.x-from.x)*t,y=from.y+(to.y-from.y)*t;
    const palm=(digits,wrist)=>{
      const offset=wrist-696;
      const rows=[[23+offset,209,111+offset,209],[24+offset,144,111+offset,144]];
      const knuckles=[...digits[0][0],...digits.slice(1).flatMap(d=>d[0].slice(2))];
      return digits.map((finger,j)=>{
        const bands=rows.map(([lo,y,hi])=>[lo+(hi-lo)*j/4,y,lo+(hi-lo)*(j+1)/4,y]);
        bands.push(knuckles.slice(2*j,2*j+4));
        return bands;
      });
    };
    const base=palm(pose,x),strips=palm(keys,from.x);
    c.clearRect(0,0,124,210);
    for(let j=0;j<4;j++)for(let m=0;m<2;m++)
      gripPanel(c,art,strips[j][m],strips[j][m+1],base[j][m],base[j][m+1]);
    // The nearer fingertips cover the far ones as the fingers close.
    for(let j=3;j>=0;j--)for(let m=0;m<3;m++)
      gripPanel(c,art,keys[j][m],keys[j][m+1],pose[j][m],pose[j][m+1]);

    // Resume the next painting only once the fingers have made contact.
    const ink=smoothStep(.80,.99,t);
    if(ink){
      c.save();
      c.globalCompositeOperation="destination-in";
      c.globalAlpha=1-ink;c.fillStyle="#000";c.fillRect(0,0,124,210);
      c.globalCompositeOperation="lighter";
      c.globalAlpha=ink;c.drawImage(this.gripImages[i+1],0,0);
      c.restore();
    }
    const angle=[-76,-77,-71];
    return {canvas:c.canvas,x:x-620,y:y-125,angle:angle[i]+(angle[i+1]-angle[i])*t};
  }
  // Three planes of fabric meet at the brooch. Only the free end moves.
  // The outward sweep lifts the seam. As the forearm turns, the loose
  // corner follows a little later and folds in behind the raised elbow.
  sleeve(c,p,ex,ey){
    const tuck=smoothStep(.49,.94,p);
    const lift=smoothStep(.02,.46,p)*(1-tuck);
    const tx=786+14*lift-65*smoothStep(.53,.98,p);
    const ty=438-45*lift+7*tuck;
    const edgeX=tx-21,edgeY=ty+8+4*tuck;
    const seamX=699+6*lift-30*tuck,seamY=469-41*lift-6*tuck;
    const underX=ex-70+46*tuck,underY=ey+7+12*tuck;
    c.save();
    // Never paint a second layer over the stationary brooch or the tunic.
    c.clip(new Path2D("M633 300 H898 V630 H600 V430 H633 Z"));
    c.lineJoin="round";c.lineWidth=2;c.strokeStyle="#100a08";

    // Lining behind the upper arm. Its hem stays closed when the elbow leaves.
    const back=new Path2D();
    back.moveTo(642,397);back.lineTo(tx,ty);
    back.quadraticCurveTo(tx+4,ty+47,underX,underY);
    back.quadraticCurveTo(677,584-13*lift,655,582);
    back.lineTo(619,607);back.lineTo(632,579);back.lineTo(658,548);
    back.lineTo(638,437);back.closePath();
    c.fillStyle="#100b09";c.fill(back);c.stroke(back);
    c.save();c.clip(back);
    keeperPatch(c,"#211714",621,606,663,565,underX+7,underY-24,677,567,666,577);
    keeperPatch(c,"#090605",637,522,674,544,underX+2,underY,649,480);
    c.restore();

    const upper=new Path2D();
    upper.moveTo(681,389);upper.lineTo(edgeX-2,edgeY-14);
    upper.quadraticCurveTo(ex+13,ey-51,ex+27-10*lift,ey-9);
    upper.quadraticCurveTo(ex+29-10*lift,ey+4,ex+6,ey+21);
    upper.quadraticCurveTo(ex-8,ey+32,underX,underY);
    upper.lineTo(underX-25+13*tuck,underY-18);
    upper.lineTo(679-21*tuck,449);
    upper.closePath();
    c.save();
    c.strokeStyle="#240e07";c.lineWidth=3.5;c.stroke(upper);
    c.clip(upper);c.fillStyle=this.skin;c.fill(upper);
    keeperPatch(c,"#6e2408ad",630,381,edgeX-9,edgeY,edgeX-26,edgeY+14,underX-1,underY-40,
      underX+21,underY-24,ex-22,ey-27,ex-15,ey+32,626,560);
    keeperPatch(c,"#6520086b",663,399,edgeX+8,edgeY-12,edgeX+25,edgeY+21,edgeX-7,edgeY+4,
      seamX,seamY+25,671,495);
    c.restore();

    // Two folds open out at the top and the bound edge rides over the biceps.
    const cloth=new Path2D();
    cloth.moveTo(635,365);cloth.lineTo(654,330);
    cloth.quadraticCurveTo(681,334,702-15*tuck,362-7*lift);
    cloth.lineTo(727-25*tuck,392-19*lift);
    cloth.lineTo(tx-46,ty-41+18*lift);
    cloth.lineTo(tx,ty);
    cloth.lineTo(edgeX,edgeY);cloth.lineTo(seamX+3,seamY+11);
    cloth.lineTo(seamX-10,seamY+7);cloth.lineTo(659,513-19*lift);
    cloth.lineTo(624,386);cloth.closePath();
    c.fillStyle="#3d2925";c.fill(cloth);
    c.save();c.clip(cloth);
    c.fillStyle=this.wool;c.fill(cloth);
    keeperPatch(c,"#190d0b93",631,348,727-25*tuck,392-19*lift,tx-47,ty-38,703-22*tuck,386-14*lift);
    keeperPatch(c,"#100a08",628,391,edgeX-13,edgeY-9,690,437-28*lift,702-20*tuck,474,669,421,636,412);
    keeperPatch(c,this.wool,646,411,664,421,698-22*tuck,474,655,509);
    keeperPatch(c,"#17100b",615,366,tx-51,ty-43+18*lift,tx+2,ty,tx-52,ty-40+18*lift);
    keeperPatch(c,"#95847457",702-15*tuck,361-7*lift,728-25*tuck,391-19*lift,
      tx-46,ty-44+18*lift,tx+2,ty,tx-47,ty-38+18*lift,723-24*tuck,394-19*lift);
    // The piping, underside and lip share the same control points.
    keeperPatch(c,"#88481a",658,496-20*lift,seamX-11,seamY-6,seamX,seamY-3,edgeX-7,edgeY-20,
      edgeX+2,edgeY-21,seamX,seamY+1,seamX-10,seamY-1,658,501-20*lift);
    keeperPatch(c,"#170d09",657,511-19*lift,seamX-10,seamY+6,seamX+3,seamY+9,
      edgeX-2,edgeY-4,tx,ty-2,tx,ty+22,654,525);
    c.restore();
    // Carry the stationary folds over the hinge along their original seams.
    c.save();
    c.clip(new Path2D("M616 306 H687 L689 350 L660 368 L641 363 L632 365 L641 383 L639 404 L650 446 L632 433 615 430 Z"));
    c.drawImage(this.rest,0,0);
    c.restore();
    c.restore();
  }
  forearm(c,x,y,angle,length,p){
    c.save();
    c.translate(x,y);c.rotate(angle);
    // Local X runs from the cuff towards the elbow. The narrow end remains
    // under the bracer. Round the outer elbow as it turns towards the eye.
    c.scale(length/195,1);
    const skin=new Path2D();
    skin.moveTo(31,-22);skin.lineTo(82,-31);
    skin.bezierCurveTo(111,-39,135,-54,165,-49);
    skin.quadraticCurveTo(202,-46,220,-26);
    skin.quadraticCurveTo(230,-11,222,10);
    skin.quadraticCurveTo(216,26,201,29);
    skin.bezierCurveTo(177,29,150,43,123,40);
    skin.lineTo(31,28);skin.closePath();
    c.save();
    c.clip(skin);c.fillStyle=this.skin;c.fill(skin);
    // Register the original forearm to its own bone, with bleed for the
    // moving contour. Preserve the ochre plane, dark wedge and small hatching.
    c.save();
    c.scale(1.055,1.15);
    c.rotate(Math.atan2(164,105));
    c.drawImage(this.rest,-684,-695);
    c.restore();
    c.globalAlpha=.65*smoothStep(.3,.72,p);
    keeperPatch(c,"#9f411b75",200,-35,217,-25,220,1,206,25,175,40,230,33,233,-27);
    c.restore();
    c.lineWidth=3.2;c.strokeStyle="#260e07";c.lineJoin="round";
    c.beginPath();c.moveTo(42,29);
    c.lineTo(123,40);c.bezierCurveTo(150,43,177,29,201,29);
    c.quadraticCurveTo(216,26,222,10);c.stroke();
    c.beginPath();c.moveTo(37,-23);c.lineTo(82,-31);
    c.bezierCurveTo(111,-39,135,-54,165,-49);
    c.stroke();
    c.globalAlpha=smoothStep(.1,.45,p);
    c.beginPath();c.moveTo(165,-49);c.quadraticCurveTo(202,-46,220,-26);
    c.quadraticCurveTo(230,-11,222,10);c.stroke();
    c.globalAlpha=1-smoothStep(.19,.42,p);
    const crease=new Path2D("M141 -49 Q177 -58 198 -34 Q174 -51 141 -47");
    c.fillStyle="#411709";c.fill(crease);
    c.restore();
  }
  arm(c,progress,fold,nod){
    const [wx,wy,ex,ey]=keeperArmAt(progress);
    const x=wx-10*fold+3*nod, y=wy-2*fold+5*nod;
    const slope=Math.atan2(ey-y,ex-x), size=Math.hypot(ey-y,ex-x);
    // Keep the original three paintings intact at the exact keys.
    const key=Math.round(2*fold)/2;
    if(Math.abs(fold-key)<1e-7)fold=key;
    const pose=fold===1 ? 13 : fold>=.5 ? 12 :
      [0,.063,.149,.245,.35,.459,.55,.63,.717,.79,.855,.94].findLastIndex(a=>progress>=a);
    const hand=this.hands[pose];
    this.pose=hand.name;
    this.wrist=[x,y];

    this.sleeve(c,progress,ex,ey);
    this.forearm(c,x,y,slope,size,progress);

    c.save();
    // Compensate for the individual wrist angles baked into the key drawings.
    // The hand opens from its foreshortened pose without making the cuff jump.
    const natural=[54,57,30,11,-1,-5,-13,1,-8,-1,-3,-4,4,-2][pose];
    const wrist=54-44*smoothStep(.064,.239,progress)-15*smoothStep(.218,.4,progress)
      -2*smoothStep(.47,.59,progress)+4*smoothStep(.59,.82,progress)+3*fold;
    c.translate(x,y);c.rotate(slope);
    c.fillStyle="#c56b39";c.fillRect(-10,-19,23,38);
    c.beginPath();c.rect(-228,-145,229,290);c.clip();
    if(fold!==key){
      const f=this.gripFrame(fold);
      c.rotate((wrist+f.angle)*Math.PI/180);
      c.drawImage(f.canvas,-f.x,-f.y,124,210);
    }else{
      c.rotate((wrist-natural)*Math.PI/180-hand.angle);
      c.translate(hand.left-hand.x,hand.top-hand.y);
      c.clip(hand.outline);
      c.drawImage(hand.image,-hand.left,-hand.top);
    }
    c.restore();
    c.save();
    c.translate(x,y);c.rotate(slope-.067);
    c.translate(-219,-167);
    c.clip(this.bracer);
    c.drawImage(byId("keeper-cross"),-340,-330);
    c.restore();
  }
  eyes(c,gaze){
    if (!gaze) return;
    // Keep the original lids and irises together. Register the two painted
    // expressions by their eye corners, independently of the moving hair.
    const paint=(image,opacity,leftX,leftY,rightX,rightY)=>{
      c.save();
      c.globalAlpha=opacity;
      const eye=(outline,x,y,angle,scale,sx,sy)=>{
        c.save();c.clip(outline);
        c.translate(x,y);c.rotate(angle);c.scale(scale,scale);
        c.drawImage(image,-sx,-sy);
        c.restore();
      };
      eye(this.nearEye,448.6,125.6,.135,1.22,leftX,leftY);
      eye(this.farEye,506,118.3,.24,1.28,rightX,rightY);
      c.restore();
    };
    // Hide the change of focus under a brief blink, in both directions.
    if (gaze<1) paint(byId("keeper-mid"),smoothStep(0,.42,gaze),462.9,166,517.5,148);
    if (gaze>.54) {
      const open=smoothStep(.54,1,gaze);
      paint(byId("keeper-extend"),open,466.45,150.6,521.5,133.2);
      // The forward drawing has a chestnut iris under the dark upper lid.
      // Keep that colour and catchlight as the pupil turns to the nails.
      c.save();c.globalAlpha=open;
      this.iris(c,this.nearLids,459,125.9,7.65);
      this.iris(c,this.farLids,510.8,116.3,6.1);
      c.restore();
    }
  }
  iris(c,lids,x,y,r){
    c.save();c.clip(lids);c.translate(x,y);c.scale(r,r);
    const dot=(u,v,radius,fill)=>{
      c.fillStyle=fill;c.beginPath();c.arc(u,v,radius,0,Math.PI*2);c.fill();
    };
    dot(0,0,1.04,"#27100b");
    const brown=c.createLinearGradient(0,-.52,0,.91);
    brown.addColorStop(0,"#301307");
    brown.addColorStop(.52,"#8d461a");
    brown.addColorStop(1,"#d98239");
    dot(0,0,.88,brown);
    dot(.09,-.04,.52,"#140908");
    dot(-.35,-.08,.177,"#fff4d8");
    dot(-.55,.46,.086,"#ffc673");
    c.restore();
  }
  smile(c,u){
    if(!u)return;
    // Animate the corner facing the raised hand in the head's own space.
    // The lip line and the short crease in her cheek follow a single key.
    const x=516.1+5.25*u,y=166.55-5.3*u;
    c.save();
    c.globalAlpha=smoothStep(0,.27,u);
    const skin=c.createLinearGradient(501,172,524,158);
    skin.addColorStop(0,"#de7942");skin.addColorStop(1,"#ce6735");
    c.fillStyle=skin;c.fill(this.cheek);
    c.beginPath();c.moveTo(500,173);
    c.quadraticCurveTo(508,172-u,x,y);
    c.quadraticCurveTo(509+4*u,177-u,499,178);
    c.closePath();c.fillStyle="#a34320";c.fill();
    c.beginPath();c.moveTo(499,169);
    c.bezierCurveTo(504,165,506,165-u,510+u,167.9-2.6*u);
    c.quadraticCurveTo(513,169-2.8*u,x,y);
    c.quadraticCurveTo(511,173-u,499,174.8);
    c.closePath();c.fillStyle="#66240e";c.fill();
    c.beginPath();c.moveTo(496,173.7);
    c.bezierCurveTo(504,172.6,512+u,171-3*u,x-1.6,y-.6);
    c.quadraticCurveTo(x,y-1.95,x+1,y+.04);
    c.bezierCurveTo(x-.8,y+3.4,505,175.3,496,175.4);
    c.closePath();c.fillStyle="#250905";c.fill();
    c.beginPath();c.moveTo(517+2*u,158.6-3*u);
    c.quadraticCurveTo(521+3*u,160-2.4*u,522.4+2*u,168.3-4*u);
    c.quadraticCurveTo(520+2*u,162.6-3*u,517+2*u,158.6-3*u);
    c.fillStyle="#843211";c.fill();
    c.restore();
  }
  draw(seconds,idleAngle=0){
    const t=seconds<keeperStart ? -1 : (seconds-keeperStart)%keeperPeriod;
    if (t<0 || t>=gestureLength){
      if (this.pose!==null) {
        this.pose=null;
        this.actor.classList.remove("inspecting");
        this.canvas.hidden=true;
      }
      return;
    }
    if (!this.plate) this.prepareLayers();
    this.actor.classList.add("inspecting");
    this.canvas.hidden=false;
    const hold=liftTime+closeTime, release=hold+lookTime;
    const rise=Math.max(0,Math.min(1,t/liftTime,(gestureLength-t)/lowerTime));
    const fold=smoothStep(liftTime,hold,t)*(1-smoothStep(release,release+openTime,t));
    const nod=Math.sin(Math.PI*Math.min(1,Math.max(0,(t-hold)/lookTime)))**2;
    // The hand arrives first. Her gaze shifts only once the nails face her.
    const gaze=smoothStep(hold,hold+.165,t)*(1-smoothStep(release,release+.165,t));
    const glance=smoothStep(hold+.045,hold+.39,t)*(1-smoothStep(release+.045,release+.39,t));
    const angle=(idleAngle+glance*(6.8+1.9*nod))*Math.PI/180;
    const c=this.ctx;
    c.clearRect(0,0,c.canvas.width,c.canvas.height);
    c.drawImage(this.rest,0,780,941,892,0,780,941,892);
    c.drawImage(this.plate,0,0,941,780,0,0,941,780);
    c.save();
    c.translate(453+glance*3,216+glance*2);c.rotate(angle);c.translate(-453,-216);
    c.drawImage(this.head,0,0);
    this.eyes(c,gaze);
    this.smile(c,smoothStep(hold+.18,hold+.64,t)*(1-smoothStep(release-.16,release+.19,t)));
    c.restore();
    this.arm(c,rise,fold,nod);
    // Hand off to the idle drawing while the two wrist positions still coincide.
    if (rise<.06) {
      c.save();
      c.clip(new Path2D("M633 285 H860 V780 H540 V435 H633 Z"));
      c.globalAlpha=1-smoothStep(0,.06,rise);
      c.globalCompositeOperation="destination-out";
      c.fillStyle="#000";c.fillRect(540,285,320,495);
      c.globalCompositeOperation="lighter";
      c.drawImage(this.rest,540,285,320,495,540,285,320,495);
      c.restore();
    }

    // Keep an antialiasing margin. A single large reduction shimmers on the fine ink.
    const box=this.actor.getBoundingClientRect();
    const scale=Math.min(1,1.4*box.width*devicePixelRatio/c.canvas.width);
    const w=Math.round(c.canvas.width*scale),h=Math.round(c.canvas.height*scale);
    if (!w || !h) return;
    if (this.canvas.width!==w || this.canvas.height!==h) {
      this.canvas.width=w;
      this.canvas.height=h;
      this.viewport.imageSmoothingQuality="high";
    }
    let source=c.canvas;
    if (scale<.5) {
      const ctx=this.half.getContext("2d");
      ctx.clearRect(0,0,this.half.width,this.half.height);
      ctx.drawImage(source,0,0,this.half.width,this.half.height);
      source=this.half;
    }
    this.viewport.clearRect(0,0,w,h);
    this.viewport.drawImage(source,0,0,w,h);
  }
}

class OdysseusIdle {
  constructor(actor){
    this.sheet=byId("odysseus-art");
    this.canvas=actor.querySelector(".hero-idle");
    this.scale=this.sheet.naturalWidth/888;
    this.canvas.width=this.sheet.naturalWidth;
    this.canvas.height=this.canvas.width*2;
    this.ctx=this.canvas.getContext("2d");
    this.ctx.drawImage(this.sheet,0,0,this.canvas.width,this.canvas.height,
      0,0,this.canvas.width,this.canvas.height);
    this.frame=0;
  }

  draw(seconds,still){
    const tick=Math.floor(seconds*8)%18;
    const frame=still?0:Math.min(tick,18-tick);
    if(frame===this.frame)return;
    this.frame=frame;

    // The reference pose fills the top of the atlas. Nine 264 × 360 patches
    // below it animate the head and shoulders while the rest stays in place.
    const x=312*this.scale,w=264*this.scale,h=360*this.scale;
    const index=frame-1;
    const sx=frame?(index%3)*w:x;
    const sy=frame?this.canvas.height+Math.floor(index/3)*h:0;
    this.ctx.clearRect(x,0,w,h);
    this.ctx.drawImage(this.sheet,sx,sy,w,h,x,0,w,h);
  }
}

class TavernActors {
  constructor(){
    // Trace the jaw, hair and collar in the original PNGs. The third value
    // keeps a few pixels of neck behind the moving head at the joint.
    this.hero=new OdysseusIdle(byId("odysseus"));
    this.keeper=this.joint("merchant",[453,216],[
      [0,260],[376,260],[399,258,5],[412,214,11],[425,210,10],
      [489,248,11],[507,219,9],[519,252],[941,252]
    ]);
    this.gesture=new KeeperGesture();
    this.steam=byId("cup-steam").getContext("2d");
    const puff=document.createElement("canvas");
    puff.width=puff.height=64;
    const ctx=puff.getContext("2d"), mist=ctx.createRadialGradient(32,32,0,32,32,32);
    for(const [r,a] of [[0,1],[.22,.72],[.48,.29],[.76,.07],[1,0]])
      mist.addColorStop(r,"rgba(255,249,230,"+a+")");
    ctx.fillStyle=mist;
    ctx.fillRect(0,0,64,64);
    this.puff=puff;
  }
  joint(id,pivot,edge){
    const body=byId(id).querySelector(".figure"),head=body.cloneNode();
    // The animation and its projected light share the original portrait coordinates.
    const [artWidth,artHeight]=[941,1672];
    const point=(x,y)=>(100*x/artWidth)+"% "+(100*y/artHeight)+"%";
    const seam=overlap=>edge.map(([x,y,pad=0])=>point(x,y-pad*overlap)).join(",");
    body.style.clipPath="polygon(0 100%,"+seam(1)+",100% 100%)";
    head.style.clipPath="polygon(0 0,"+seam(0)+",100% 0)";
    head.style.transformOrigin=point(...pivot);
    head.className="head";
    head.joint={pivot,edge,artWidth,artHeight};
    head.alt="";
    head.setAttribute("aria-hidden","true");
    body.after(head);
    return head;
  }
  plume(t){
    const c=this.steam,{width,height}=c.canvas;
    // One continuous source across the centre of the mug. Let each older
    // parcel drift and diffuse into the same, gradually widening ribbon.
    for(let i=0;i<140;i++){
      const age=i/140,birth=t-age*2.15;
      const eddy=4.2*birth+.7*Math.sin(1.7*birth);
      const drift=Math.sin(1.43*birth);
      const curl=age*(2-age)*(10+4*Math.sin(2.6*birth));
      const x=width/2+age*(21*drift-15)+curl*Math.sin(eddy)+4*age*Math.sin(eddy*1.95);
      const y=height*(1-age)+curl*.65*Math.cos(eddy);
      const r=19+age*(13+5*Math.sin(eddy+.5))+10*age*age;
      const dissolve=(1-age*age)**2;
      c.globalAlpha=1.28*Math.min(1,age*28)*dissolve*(.84+.16*Math.sin(4.6*birth))/r;
      c.drawImage(this.puff,x-r,y-r,2*r,2*r);
    }
  }
  draw(seconds,still){
    const tick=still?-1:Math.floor(seconds*60+1e-6);
    if(tick===this.tick)return;
    this.tick=tick;
    const t=still?0:seconds;
    const nod=x=>((1+Math.cos(x))*.5)**14;
    const b=.95*Math.sin(1.06*t+1.6)+.42*Math.sin(1.84*t)-1.5*nod(.94*t-2.6);
    this.gesture.draw(still?-1:seconds,b);
    this.hero.draw(seconds,still);
    this.keeper.style.transform="rotate("+(still?0:b)+"deg)";
    const c=this.steam;
    c.clearRect(0,0,c.canvas.width,c.canvas.height);
    this.plume(t);
  }
}
