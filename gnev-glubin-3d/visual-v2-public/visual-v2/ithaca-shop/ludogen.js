"use strict";

// Third panel of the tavern. The host owns the wallet, clock, pause and volume.
function createLudogen(run,publish,sound,canPlay){
  const main=byId('ludogen'), $=id=>byId('lg-'+id), game={stake:5,gross:15};
  const art=Object.fromEntries([...main.querySelectorAll('img[data-sprite]')].map(img=>[img.dataset.sprite,img]));
  for(const img of main.querySelectorAll('[data-wallet]')){
    img.src=byId('wallet').querySelector('[data-art="'+img.dataset.wallet+'"]').src;
  }
  const voices=new Set();
  const dealerSound={
    play(name,rate=1,gain=1){
      if(!live)return;
      if(name.startsWith('slide'))gain/=.75;
      const voice=sound.play('ludo-'+name,0,rate,gain);
      if(!voice)return;
      voices.add(voice);
      for(const event of ['ended','pause','error'])voice.addEventListener(event,()=>voices.delete(voice),{once:true});
    },
    stop(){for(const voice of voices)voice.pause();voices.clear()}
  };
  const surface=$('play'),players=$('players');
  let ctx,lamplight;
  // Keep the group anchored to the floor, including the cup and dealer hit areas.
  const scale=.48*1.15;
  const xWorld=x=>1920+(x-1920)*scale;
  const yWorld=y=>2060+(y-2020)*scale;
  function context(node){
    const g=node.getContext('2d'),d=node.width/3840;
    g.resetTransform();g.clearRect(0,0,node.width,node.height);
    g.setTransform(d*scale,0,0,d*scale,d*xWorld(0),d*yWorld(0));
    g.imageSmoothingQuality='high';return g;
  }
  const choices=[...main.querySelectorAll('.choice')], deal=$('deal'), caption=$('caption');

  const clamp=t=>Math.max(0,Math.min(1,t));
  const ease=t=>{t=clamp(t);return t*t*t*(10+t*(-15+6*t))};
  const mix=(a,b,t)=>a+(b-a)*t;
  const slot=i=>2095+i*285;
  const plane=1353;
  let balance=run.coins, phase='boot', hovered=false, focus=-1, touch=false;
  let cached=false, time=0, round, chosen=-1, result='', pausedAt, raf, start;
  const dir=['слева','в центре','справа'];
  const speed=5, cycles=6, pause=.085/speed;
  const durations=Array(cycles).fill([.82,.76,.64,.59,.65]).flat().map(t=>t/speed);
  const stop=1.94+durations.reduce((s,n)=>s+n+pause,0);
  const resultAt=stop+1.12, lowerAt=resultAt+3, lowering=.45;
  // Cue times follow pose(), including the short rests. Don't replay an entire
  // backlog of clacks if the tab stalls or skips ahead.
  const exchangeStarts=[];
  for(let at=1.94,i=0;i<durations.length;i++){
    exchangeStarts.push(at);at+=durations[i]+pause;
  }
  function crossing(from,to){
    if(phase==='mix'){
      if(from<1.712&&to>=1.712&&to<1.94)dealerSound.play('set');
      const i=exchangeStarts.findLastIndex(t=>t<=to);
      if(i>=0&&from<exchangeStarts[i]&&to<stop){
        dealerSound.play('slide'+(i%3),.13/durations[i],i%5===0?1:.86);
      }
    }
    if(phase==='show'&&from<stop+.59&&to>=stop+.59&&to<resultAt&&chosen!==pose(stop).answer){
      dealerSound.play('lift',.91,.73);
    }
  }
  function plan(random=Math.random,prior){
    const first=prior?.answer??Math.floor(random()*3), turns=[];
    let previous=-1;
    for(let i=0;i<durations.length;i++){
      // On a replay the first exchange moves the cup that just showed the pearl.
      let pair=(prior&&i===0)?(first+(random()<.5?0:2))%3:Math.floor(random()*3);
      if(pair===previous)pair=(pair+1)%3;
      previous=pair;
      const a=pair===2?0:pair,b=pair===2?2:pair+1;
      turns.push(random()<.5?[a,b]:[b,a]);
    }
    return {first,turns,initial:prior?.list};
  }
  // ID 2 always covers the pearl. Keep the final order and current heights on
  // replay, even when the player starts again while the cups are descending.
  function pose(t,which=-1,when=Infinity){
    const opening=ease(t/.45);
    const list=[0,1,2].map(i=>{
      const old=round.initial?.[i];
      return {id:old?.id??(2+i-round.first+3)%3,x:slot(i),z:0,lift:(old?.lift??0)*(1-opening)};
    });
    const target=list[round.first];
    target.lift=(target.lift+163*opening)*(1-ease((t-1.21)/.52));
    let travel=1.94;
    for(const [i,[a,b]] of round.turns.entries()){
      if(t<travel)break;
      const f=clamp((t-travel)/durations[i]),angle=Math.PI*f;
      const v=(1-Math.cos(angle))/2;
      const h=list[a],r=list[b];
      h.x=mix(slot(a),slot(b),v);r.x=mix(slot(b),slot(a),v);
      // Outer swaps pass to either side of the stationary center cup.
      const z=(Math.abs(a-b)===2?88:57)*Math.sin(angle);
      h.z=-z;r.z=z;
      if(f<1)break;
      h.z=r.z=0;
      [list[a],list[b]]=[r,h];
      travel+=durations[i]+pause;
    }
    const answer=list.indexOf(target);
    if(which>=0&&t>=when){
      const u=t-when, height=163*(1-ease((t-lowerAt)/lowering));
      list[which].lift=height*ease(u/.45);
      if(which!==answer)target.lift=height*ease((u-.59)/.45);
    }
    return {list,target,answer};
  }
  function shadow(x,y,a,b,alpha){
    ctx.save();ctx.translate(x,y);ctx.scale(a,b);
    const c=ctx.createRadialGradient(0,0,0,0,0,1);
    c.addColorStop(0,'rgba(12,5,20,'+alpha+')');c.addColorStop(.58,'rgba(14,8,21,'+alpha*.52+')');
    c.addColorStop(1,'rgba(18,9,23,0)');ctx.fillStyle=c;ctx.fillRect(-1,-1,2,2);ctx.restore();
  }
  function furnish(){
    const d=players.width/1920;
    ctx.save();ctx.setTransform(d,0,0,d,0,0);
    const {cupboard,pithos,lamp}=lamplight.objects;
    ctx.shadowColor='#08081379';ctx.shadowBlur=5*d;
    ctx.shadowOffsetY=2*d;ctx.shadowOffsetX=3*d;
    ctx.filter='brightness(.92) saturate(.90)';
    ctx.drawImage(art.cupboard,...cupboard);
    ctx.shadowColor='transparent';
    ctx.drawImage(art.pithos,...pithos);
    ctx.shadowColor='#08081380';ctx.shadowBlur=3*d;
    ctx.shadowOffsetY=3*d;ctx.shadowOffsetX=1*d;
    ctx.drawImage(art.lamp,...lamp);
    ctx.restore();
  }
  function person(who,front){
    const hero=who==='odysseus';
    ctx.save();
    if(hero){ctx.translate(278,508);ctx.scale(1.02,1.02)}
    else{ctx.translate(2460,600);ctx.scale(.966,.966)}
    if(front)ctx.clip(new Path2D(hero?'M339 603H889V746H710L570 730L387 732L345 691Z':
        'M174 517L413 514L344 665L231 674Z'));
    if(!hero&&hovered){
      if(!front){ctx.shadowBlur=25*surface.width/3840;ctx.shadowColor='#ffd270'}
      ctx.filter='brightness(1.15) saturate(1.04)';
    }
    ctx.drawImage(art[who],0,0,1024,1536);
    ctx.restore();
  }
  function render(t,which=-1,when=Infinity,full=false){
    const {list,target,answer}=pose(t,which,when);
    const size=surface.width/3840;
    if(!cached||full){
      ctx=context(players);
      furnish();
      ctx.drawImage(art.rod,0,-166,216,2160);
      person('odysseus',false);person('ludogen',false);
      ctx.drawImage(art.table,537,1193,2766,918);
      shadow(971,1250,225,25,.75);shadow(2740,1234,109,25,.71);
      person('odysseus',true);person('ludogen',true);
    }
    ctx=context(surface);
    const depth=c=>plane+c.z;
    for(const c of list){
      const lift=c.lift/163;
      shadow(c.x,depth(c)+10,121,16,.95-.77*lift);
      const dx=(lamplight.x-xWorld(c.x)/2)/(yWorld(depth(c))/2-lamplight.y);
      ctx.save();ctx.translate(c.x-dx*c.lift*.46,depth(c)+5+c.lift*.055);
      ctx.transform(1,0,dx*.49,-.14,0,0);
      ctx.globalAlpha=(.15+.41*lamplight.power)*(1-.5*lift);
      ctx.drawImage(lamplight.cupShadow,-123,-228,246,246);ctx.restore();
    }
    if(target.lift>0){
      shadow(target.x,plane,44,12,.93);
      ctx.drawImage(art.pearl,target.x-41,plane-75,82,84);
    }
    for(const c of list.slice().sort((a,b)=>a.z-b.z)){
      const d=246*(1+c.z/3000);
      ctx.save();
      if(phase==='choose'&&focus===list.indexOf(c)){
        ctx.shadowBlur=22*size;ctx.shadowColor='#ffde88';ctx.filter='brightness(1.19)';
      }
      const x=c.x-d/2,y=depth(c)-c.lift-d*.926;
      ctx.drawImage(art.cup,x,y,d,d);ctx.restore();
      ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=.58*lamplight.power;
      ctx.drawImage(lamplight.litCup,x,y,d,d);ctx.restore();
    }
    cached=true;
    return answer;
  }
  const coin=$('purse').querySelector('.coin').outerHTML;
  function message(){
    const short=balance<game.stake;
    deal.ariaLabel=short?'Лудоген. Для ставки нужно 5 монет.':('Лудоген. Играть за '+game.stake+' монет. Выплата '+game.gross+' монет.');
    let line='';
    if(phase==='idle'||phase==='done'){
      if(short)line=result || 'Мало монет<small>Ставка '+game.stake+coin+'</small>';
      else if(hovered)line='Играть<small>Ставка '+game.stake+coin+'</small>';
      else line=result;
    }else if(phase==='choose')line='Выбери чашку';
    if(caption.dataset.line!==line){
      caption.dataset.line=line;caption.innerHTML=line;
    }
    $('offer').hidden=!hovered||short||deal.disabled;
  }
  function refresh(full=false){message();render(time,chosen,stop,full)}
  const counter=new ShopBalance(run.coins,$('coins'));
  function settle(){
    $('effects').replaceChildren();
    counter.reset(run.coins);
  }
  function change(amount){
    run.coins+=amount;
    balance=run.coins;
    publish();
    if(amount<0||reduced.matches){settle();return}
    const room=main.getBoundingClientRect();
    const flight=flyShopCoins($('purse').querySelector('.coin'),$('effects'),
      room.left+room.width*1154/1920,room.top+room.height*749/1080,false);
    counter.credit(balance,flight);
  }
  function highlight(on){
    if(!live||deal.disabled||hovered===on)return;
    if(on)dealerSound.play('hover');
    hovered=on;refresh(true);
  }
  function animating(){
    return phase==='mix'||phase==='show'||(phase==='done'&&chosen>=0);
  }
  function tick(now){
    if(!live)return;
    const before=time;
    time=Math.max(0,(now-start)/1000);
    crossing(before,time);
    if(phase==='mix'&&time>=stop){
      dealerSound.play('stop');
      time=stop;phase='choose';choices.forEach(b=>b.hidden=false);
      $('status').textContent='Выбери чашку мышью или клавишей 1, 2 или 3.';
      refresh();return;
    }
    if(phase==='show'&&time>=resultAt){
      const answer=pose(stop).answer;
      dealerSound.play(chosen===answer?'win':'miss');
      if(chosen===answer){
        change(game.gross);
        result='<span>Выигрыш '+game.gross+coin+'</span>';
      }else result='Мимо<small>Жемчужина '+dir[answer]+'</small>';
      phase='done';deal.disabled=false;
      $('status').textContent=(chosen===answer?'Верно. ':'Мимо. ')+'Баланс '+balance+'.';
      refresh(true);
    }else if(phase==='done'&&time>=lowerAt+lowering){
      dealerSound.play('set',.94,.76);
      chosen=-1;time=stop;refresh();
    }else if(phase!=='done'||time>lowerAt)render(time,chosen,stop);
    if(animating())raf=requestAnimationFrame(tick);
  }
  function play(){
    if(!live||!canPlay()||balance<game.stake||(phase!=='idle'&&phase!=='done'))return;
    cancelAnimationFrame(raf);
    dealerSound.stop();
    const prior=phase==='done'&&balance>=game.stake?pose(time,chosen,stop):undefined;
    round=plan(Math.random,prior);
    phase='mix';hovered=false;chosen=-1;focus=-1;result='';time=0;
    dealerSound.play('stake');
    deal.disabled=true;change(-game.stake);
    $('status').textContent='Ставка '+game.stake+'. Следите за жемчужиной.';
    refresh(true);start=performance.now();raf=requestAnimationFrame(tick);
  }
  function choose(i){
    if(!live||!canPlay()||phase!=='choose')return;
    dealerSound.play('cup-press');
    phase='show';chosen=i;focus=-1;
    choices.forEach(b=>b.hidden=true);
    start=performance.now()-stop*1000;refresh();raf=requestAnimationFrame(tick);
  }
  function install(){
    deal.disabled=false;
    const area=(b,x,y,w,h)=>{
      Object.assign(b.style,{left:xWorld(x)/38.4+'%',top:yWorld(y)/21.6+'%',width:w*scale/38.4+'%',height:h*scale/21.6+'%'});
    };
    area(deal,2460,600,990,1430);
    for(const node of [caption,$('offer')])area(node,795,1216,1170,245);
    let timeout;
    for(const node of [deal,$('offer')]){
      node.onpointerenter=e=>{clearTimeout(timeout);if(e.pointerType!=='touch')highlight(true)};
      node.onpointerleave=e=>{if(e.pointerType!=='touch')timeout=setTimeout(()=>highlight(false),520)};
    }
    deal.onfocus=()=>{if(deal.matches(':focus-visible'))highlight(true)};
    deal.onblur=e=>{if(e.relatedTarget!==$('offer'))highlight(false)};
    deal.onpointerdown=e=>{touch=e.pointerType==='touch'&&!hovered};
    deal.onclick=e=>{
      if(touch&&e.detail){touch=false;highlight(true);return}
      play();
    };
    $('offer').onclick=play;
    document.addEventListener('pointerdown',e=>{if(e.target!==deal&&e.target!==$('offer'))highlight(false)});
    choices.forEach((b,i)=>{
      area(b,slot(i),1108,281,300);b.onclick=()=>choose(i);
      b.onpointerenter=b.onfocus=()=>{
        if(live&&phase==='choose'&&focus!==i){
          focus=i;dealerSound.play('cup-hover');refresh();
        }
      };
      b.onpointerleave=b.onblur=()=>{if(phase==='choose'){focus=-1;refresh()}};
    });
    document.addEventListener('keydown',e=>{
      if(!live||e.repeat)return;
      if(/^Digit[123]$/.test(e.code))choose(Number(e.code.slice(-1))-1);
    });
  }
  'use strict';
  // Light and shadow geometry is in the 1920 × 1080 reference painting.
  // The light layers are independent of the cups' animation clock.
  function makeLamplight(){
    const view=(name,x,y,w,h,density=1)=>{
      const node=$(name);
      node.width=Math.round(w*density);node.height=Math.round(h*density);
      Object.assign(node.style,{left:x/19.2+'%',top:y/10.8+'%',width:w/19.2+'%',height:h/10.8+'%'});
      return node.getContext('2d');
    };
    const blank=(w,h)=>{
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(w);canvas.height=Math.ceil(h);
      return canvas.getContext('2d');
    };
    const contact=view('contact',0,920,1920,160,2);
    const cast=view('cast',0,920,1920,160);
    const wall=view('wall-light',920,0,1000,1080);
    const density=$('room').naturalWidth/1920;
    const lit=view('gilding',900,244,1020,836,density);
    const ratio=.50;
    const fire=new OilFlame(view('flame',1600-210*ratio,446-272*ratio,420*ratio,360*ratio,1/ratio));
    const rect=(name,x,y,k)=>[xWorld(x)/2,yWorld(y)/2,1024*k*scale/2,1536*k*scale/2];
    const objects={
      cupboard:[44,323,343,686],pithos:[1416,580,430,430],lamp:[1510,283.2,180,240],
      odysseus:rect('odysseus',278,508,1.02),ludogen:rect('ludogen',2460,600,.966),
      rod:[xWorld(0)/2,yWorld(-166)/2,216*scale/2,2160*scale/2],
      table:[xWorld(537)/2,yWorld(1193)/2,2766*scale/2,918*scale/2]
    };

    // Measured paths under the actual sandaled feet, legs, pot, cloth and wedges.
    // Three scales: weight under the object, tight occlusion, then the contact line.
    function seat(){
      const c=contact;
      c.setTransform(2,0,0,2,0,-1840);
      c.lineCap=c.lineJoin='round';c.strokeStyle='#060615';c.fillStyle='#080916';
      function trace(str,weight=1){
        const shape=new Path2D(str);
        for(const [width,blur,opacity,y] of [[12,4.7,.40,-1.7],[6,1.8,.56,-.42],[2.5,.55,.84,-.14]]){
          c.save();c.lineWidth=width*weight;c.filter='blur('+2*blur*weight+'px)';
          c.globalAlpha=opacity;c.translate(0,y*weight);c.stroke(shape);c.restore();
        }
      }
      function mass(path,blur,opacity){
        c.save();c.filter='blur('+blur*2+'px)';c.globalAlpha=opacity;c.fill(new Path2D(path));c.restore();
      }
      mass('M102 939H355L361 981H100Z',5,.44);
      mass('M1464 939Q1636 915 1788 950L1803 978L1435 979Z',5,.58);
      mass('M586 953L1312 948L1347 1016L1287 1032H633L519 1008Z',10,.30);
      trace('M104 982.4H145L150 981 M318 982L324 983H356');
      trace('M1426 973L1462 977L1472 975L1486 983L1498 984 M1505 976L1520 971');
      trace('M1541 965Q1603 990 1669 969 M1688 978L1710 983L1746 984L1771 981L1799 974');
      trace('M435 1018Q440 1022 446 1018',.86);
      trace('M514 1006L530 1012H561L588 1000 M536 1019L544 1020 M623 1024H632');
      trace('M651 1024L671 1030H691L702 1027 M709 1010L754 1016L774 1017L786 1015');
      trace('M1117 1013Q1139 1018 1157 1010 M1156 1030Q1186 1038 1206 1027 M1234 1024H1245');
      trace('M1299 1000H1308 M1335 1017L1343 1019L1350 1018');
      trace('M624 1046Q631 1056 663 1051L670 1048 M1252 1048Q1271 1056 1294 1049',1.18);
    }
    seat();

    // Inverse-project each visible tile strip through the sprite to the flame.
    // The footprint stays put as the tip of its shadow swings with the flame.
    function floorMask(name,foot,opacity,softness,cut=0){
      const [x,y,w,h]=objects[name],image=art[name];
      const distance=foot-944,range=1080-foot;
      // Overscan both edges so the shear never uncovers a vertical seam.
      const g=blank(2080,range+12);
      for(let i=0;i<range;i++){
        const m=1+i/distance,low=(foot-407)*i/(i+distance),high=(foot-407)*(i+1)/(i+1+distance);
        if(foot-low<y+cut)break;
        const v=(foot-y-high)*image.naturalHeight/h;
        g.drawImage(image,0,Math.max(0,v),image.naturalWidth,(high-low)*image.naturalHeight/h,
          1680+(x-1600)*m,6+i,w*m,1);
      }
      g.globalCompositeOperation='source-in';
      const fade=g.createLinearGradient(0,6,0,6+Math.min(120,1.36*range));
      fade.addColorStop(0,'#080716');fade.addColorStop(.68,'#080716c9');fade.addColorStop(1,'#08071600');
      g.fillStyle=fade;g.fillRect(0,0,g.canvas.width,g.canvas.height);
      const soft=blank(g.canvas.width,g.canvas.height);
      soft.filter='blur('+softness+'px)';soft.drawImage(g.canvas,0,0);
      return {image:soft.canvas,foot,distance,opacity};
    }
    const footprints=[
      floorMask('cupboard',982,.09,3.8),floorMask('rod',1019,.27,1.2),
      floorMask('odysseus',1022,.22,2.4),floorMask('ludogen',1021,.49,2.1),
      floorMask('table',1052,.39,1.8),floorMask('pithos',979,.33,3)
    ];
    function shadows(source,power){
      cast.resetTransform();cast.clearRect(0,0,1920,160);
      for(const {image,foot,distance,opacity} of footprints){
        const lean=(1600-source.x)/distance;
        const stretch=1+(source.y-407)/358;
        cast.setTransform(1,0,lean,stretch,-6*lean,foot-920-6*stretch);
        cast.globalAlpha=opacity*(.50+.6*power);cast.drawImage(image,-80,0);
      }
    }

    // Visual V2's stone irradiance. Sample the full background, not a moving
    // rectangle of orange. Four incident angles keep the veins, arch and frieze
    // registered while the source and the bowl's penumbra move.
    const width=wall.canvas.width,height=wall.canvas.height,origin=1920-width;
    const smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
    function wallRelief(){
      const g=blank(width,height);
      g.drawImage($('room'),-origin,0,1920,1080);
      const l=new Float32Array(width*height);
      try{
        const px=g.getImageData(0,0,width,height).data;
        for(let k=0;k<l.length;k++)l[k]=(.29*px[4*k]+.60*px[4*k+1]+.11*px[4*k+2])/255;
      }catch(error){
        if(error.name!=='SecurityError')throw error;
        l.fill(.28); // file: source only, all standalone bitmaps are inline.
      }
      return l;
    }
    function incident(l,lx,ly){
      const g=blank(width,height),image=g.createImageData(width,height),p=image.data;
      const spread=1.07+(ly-415)/41;
      for(let y=0;y<height;y++){
        const dy=ly-y;
        // The stone lintel projects beyond the wall. It catches a little bounce
        // at its lower bevel. No top crop or flat cutoff through the marble.
        const ceiling=.15+.85*smooth((y-77)/136);
        const vertical=ceiling*(1-.38*smooth((y-573)/310));
        for(let i=0;i<width;i++){
          const k=y*width+i,dx=lx-(i+origin),dist=dx*dx+dy*dy;
          const gx=i&&i+1<width?l[k+1]-l[k-1]:0;
          const gy=y&&y+1<height?l[k+width]-l[k-width]:0;
          const slope=clamp(.52+(gx*dx+gy*dy)/(65+Math.sqrt(dist))*1.65);
          const rad=1/(1+dist/32700);
          const cone=smooth((y-448)/58)*smooth(((y-446)*spread+34-Math.abs(dx))/72);
          const albedo=.34+1.62*l[k]+.28*(slope-.5);
          const energy=255*vertical*smooth(i/185)*albedo*(.57*(1-.78*cone)+.084)*rad;
          p[k*4]=energy;p[k*4+1]=energy*(.49+.052*rad);p[k*4+2]=energy*(.126+.038*rad);p[k*4+3]=255;
        }
      }
      g.putImageData(image,0,0);
      return g.canvas;
    }
    function exposures(){
      const l=wallRelief();
      return [[1587,405],[1613,405],[1587,426],[1613,426]].map(([x,y])=>incident(l,x,y));
    }
    const maps=exposures();
    const links=blank(200,190);
    links.filter='blur(1.85px)';
    links.drawImage(art.lamp,100-objects.lamp[2]/2,0,objects.lamp[2],objects.lamp[3]);
    function wallLight(source){
      const g=wall,u=clamp((source.x-1587)/26),v=clamp((source.y-405)/21);
      const weights=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v];
      g.save();
      g.globalCompositeOperation='lighter';
      g.clearRect(0,0,width,height);
      for(let i=0;i<4;i++){g.globalAlpha=weights[i];g.drawImage(maps[i],0,0)}
      // Use the real alpha of the metal, pinned at the eye of the hook.
      // The projected links stay within a few pixels of the corresponding chain.
      g.globalCompositeOperation='destination-out';g.globalAlpha=.31;
      g.translate(1600-origin,325);
      g.transform(1.076,0,(1600-source.x)*.0011,1+(415-source.y)*.0013,0,0);
      g.drawImage(links.canvas,-100,objects.lamp[1]-325);
      g.restore();
    }

    // Build per-material light masks once. The receiver's own paint supplies
    // detail, and the difference of two alpha silhouettes yields a lit rim.
    function receive(name,direction){
      const cup=name==='cup';
      const [x,y,w,h]=cup?[0,0,123,123]:objects[name];
      const g=blank(w*2,h*2),rim=blank(w*2,h*2);
      const image=art[name],W=g.canvas.width,H=g.canvas.height;
      const gold={
        lamp:    [1600,443,1600,500, ['#ffda88','#ad581d','#532607','#0c0501']],
        ludogen: [1334,642,1137,912, ['#ffb747','#e57a28','#9f4914','#341104','#060100']],
        pithos:  [1600,589,1600,755, ['#fcab49','#d46920','#5a2306','#030100','#000000']],
        table:   [1312,788,968,1020, ['#fa982e','#9a4313','#2f1000','#090300','#000000']],
        cup:     [119,0,22,121, ['#ffbb58','#b15417','#5e2303','#1c0600']]
      }[name];
      const [ax,ay,bx,by,colors]=gold;
      const paint=g.createLinearGradient(2*(ax-x+direction*5),2*(ay-y),2*(bx-x),2*(by-y));
      colors.forEach((v,i)=>paint.addColorStop(i/(colors.length-1),v));
      g.drawImage(image,0,0,W,H);
      g.globalCompositeOperation='multiply';g.fillStyle=paint;g.fillRect(0,0,W,H);
      g.globalCompositeOperation='destination-in';g.drawImage(image,0,0,W,H);
      g.globalCompositeOperation='lighter';
      const dx=name==='pithos'?direction*.37:name==='lamp'?direction*.30:.60+direction*.10;
      const dy=name==='lamp'?.38:.81-direction*.09;
      for(const [width,gain] of [[cup?4:8,.33],[cup?1.1:1.75,.97]]){
        rim.globalCompositeOperation='copy';rim.drawImage(image,0,0,W,H);
        rim.globalCompositeOperation='destination-out';rim.drawImage(image,-2*width*dx,2*width*dy,W,H);
        rim.globalCompositeOperation='source-in';rim.fillStyle=paint;rim.fillRect(0,0,W,H);
        g.globalAlpha=gain;g.drawImage(rim.canvas,0,0);
      }
      g.globalAlpha=1;
      if(name==='lamp'){
        // Light the brass links, but keep the underside of the bowl in shade.
        const spot=g.createRadialGradient(W/2+direction*15,323,4,W/2,324,326);
        spot.addColorStop(0,'#0000');spot.addColorStop(.4,'#0004');spot.addColorStop(1,'#000b');
        g.globalCompositeOperation='destination-out';g.fillStyle=spot;g.fillRect(0,0,W,H);
      }
      if(name==='pithos'){
        // The bowl shields the centre and the sleeping dog. Only oblique light
        // reaches the shoulders of the terracotta vessel, above the opening.
        g.setTransform(2,0,0,2,-2*x,-2*y);
        g.globalCompositeOperation='destination-out';
        const occlusion=g.createRadialGradient(1600-direction*12,611,43,1600-direction*12,611,146);
        occlusion.addColorStop(0,'#000');occlusion.addColorStop(1,'#0000');
        g.fillStyle=occlusion;g.fillRect(x,y,w,h);
      }
      return g.canvas;
    }
    function actors(direction){
      const g=blank(lit.canvas.width,lit.canvas.height);
      g.setTransform(density,0,0,density,-900*density,-244*density);
      // Keep the table in front of the dealer and cut his matte at its edge.
      for(const [name,alpha] of [['lamp',.91],['pithos',.54],['ludogen',.93],['table',.56]]){
        const shape=receive(name,direction);
        if(name==='table'){
          g.globalCompositeOperation='destination-out';g.globalAlpha=1;
          g.drawImage(art.table,...objects.table);
        }
        g.globalCompositeOperation='source-over';g.globalAlpha=alpha;
        g.drawImage(shape,...objects[name]);
      }
      return g.canvas;
    }
    const left=actors(-1),right=actors(1),litCup=receive('cup',0);
    const mask=blank(246,246);
    mask.filter='blur(3px)';mask.drawImage(art.cup,0,0,246,246);
    mask.filter='none';mask.globalCompositeOperation='source-in';mask.fillStyle='#16070a';mask.fillRect(0,0,246,246);
    const light={objects,litCup,cupShadow:mask.canvas,power:0,x:1600,y:407,drawAt};
    function drawAt(t,[dusk,night]){
      const f=fire.draw(t);
      const source={x:1600+.84*f.offsetX,y:446+.805*f.offsetY};
      const power=(.24+.37*dusk+.70*night)*f.power;
      Object.assign(light,source,{power});
      wallLight(source);shadows(source,power);
      wall.canvas.style.opacity=Math.min(1,power).toFixed(3);
      const k=clamp(.5+(source.x-1600)/28);
      lit.globalCompositeOperation='copy';lit.globalAlpha=1-k;lit.drawImage(left,0,0);
      lit.globalCompositeOperation='lighter';lit.globalAlpha=k;lit.drawImage(right,0,0);
      lit.canvas.style.opacity=Math.min(1,power).toFixed(3);
      // Static cups need a fresh glint while waiting for the player's choice.
      if(cached&&(!animating()||phase==='done'&&time<=lowerAt))render(time,chosen,stop);
    }
    return light;
  }

  let live=false,stamp='';
  function sync(){
    const enabled=canPlay()&&!document.hidden;
    if(enabled===live)return;
    live=enabled;
    if(!live){
      pausedAt=performance.now();cancelAnimationFrame(raf);
      hovered=false;focus=-1;touch=false;dealerSound.stop();refresh(true);
    }else{
      if(balance!==run.coins&&phase==='done')result='';
      balance=run.coins;settle();
      if(animating()){start+=performance.now()-pausedAt;raf=requestAnimationFrame(tick)}
      refresh(true);
    }
    if(!live)settle();
  }
  function reset(){
    live=false;cancelAnimationFrame(raf);dealerSound.stop();
    balance=run.coins;result='';phase='idle';time=0;round=plan();
    chosen=focus=-1;touch=hovered=false;deal.disabled=false;
    choices.forEach(b=>b.hidden=true);
    settle();
    $('status').textContent='';cached=false;stamp='';
  }
  function resize(){
    const width=Math.min($('room').naturalWidth,Math.max(720,Math.round(main.clientWidth*devicePixelRatio/16)*16));
    if(surface.width===width&&cached)return;
    players.width=surface.width=width;
    players.height=surface.height=width*9/16;
    cached=false;refresh(true);
  }
  function draw(seconds,light,still){
    const next=[Math.floor(seconds*30),...light,still].join('/');
    if(next===stamp)return;
    stamp=next;lamplight.drawAt(still?0:seconds,light);
  }
  lamplight=makeLamplight();
  for(const node of main.querySelectorAll('audio')){node.preload='auto';node.load()}
  install();reset();resize();
  draw(harbor.seconds,harbor.clock().light,reduced.matches);
  new ResizeObserver(resize).observe(main);
  document.addEventListener('visibilitychange',sync);
  return {sync,reset,draw};
}
