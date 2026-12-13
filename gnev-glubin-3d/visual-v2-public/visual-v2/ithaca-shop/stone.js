"use strict";

// One set of sky colours, incised marks and polished edges for the shop and pause menu.
const IthacaStone = (() => {
  const bayLightGrades = {
    day: [1,0,0,0,0, 0,1,0,0,0, 0,0,1,0,0],
    evening: [.96,.14,.02,0,.012, .12,.58,.04,0,.018, .08,.07,.50,0,.065],
    night: [.17,.065,.01,0,.010, .08,.21,.03,0,.027, .09,.17,.22,0,.068]
  };

  function light(root, matrix, dusk, night) {
    const sun=Math.max(0,1-dusk-night);
    const m=bayLightGrades.day.map((v,i)=>v*sun+bayLightGrades.evening[i]*dusk+bayLightGrades.night[i]*night);
    matrix.setAttribute("values",m.map(x=>x.toFixed(5)).join(" ")+" 0 0 0 1 0");
    root.style.setProperty("--moon",String(night));
    root.style.setProperty("--cut-light",dusk||night?"url(#"+matrix.parentElement.id+")":"none");
    root.style.setProperty("--carve-shadow",night?
      "brightness("+(1-.72*night)+") saturate("+(1-.75*night)+")":"none");
    return m;
  }

  const carvedFonts = new WeakMap();
  function carve(button, stone, scene, font) {
    const density=Math.min(4,Math.max(3,2*devicePixelRatio));
    const icon=button.querySelector("img");
    if (icon && !icon.naturalWidth) return;
    const rect=button.getBoundingClientRect(), style=getComputedStyle(button);
    const w=Math.round(rect.width*density), h=Math.round(rect.height*density);
    if(!w||!h)return;
    let [ink,cut]=button.querySelectorAll("canvas");
    if(ink?.width===w&&ink.height===h&&carvedFonts.get(ink)===font)return;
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
    c.font=size+"px "+(font?.family ?? style.fontFamily);
    if (font) carvedFonts.set(ink, font);
    c.letterSpacing=style.letterSpacing==="normal"?"0px":parseFloat(style.letterSpacing)*density+"px";
    c.textAlign="center";
    const label=button.textContent.trim(), m=c.measureText(label);
    c.fillStyle="#290801";
    if (icon) {
      c.drawImage(icon,0,0,w,h);
      c.globalCompositeOperation="source-in";
      c.fillRect(0,0,w,h);
    } else c.fillText(label,w/2,(h+m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2);

    const sx=(stone.naturalWidth || stone.width)/scene.width;
    const sy=(stone.naturalHeight || stone.height)/scene.height;
    carveFace(ink,cut,size,stone,(rect.x-scene.x)*sx,(rect.y-scene.y)*sy,rect.width*sx,rect.height*sy);
  }

  function carveFace(ink,cut,size,stone,x,y,sw,sh) {
    const c=ink.getContext("2d"),w=ink.width,h=ink.height;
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
    c.drawImage(stone,x,y,sw,sh,0,0,w,h);
  }

  return { carve, carveFace, light, day: bayLightGrades.day };
})();
