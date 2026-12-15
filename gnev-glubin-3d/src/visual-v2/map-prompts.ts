import type { MapView } from './map-view';
import type { Point } from './navigation';

// Only actionable prompts use the stone Space key from the Ithaca fishing guide.
export function mountMapPrompts(
  shop: HTMLButtonElement, fishing: HTMLElement, passageHint: HTMLElement, blocked: () => boolean,
) {
  const cast = fishing.querySelector<HTMLButtonElement>('#fishing-cast')!;
  const bind = makeGuideLightBinder();
  const shopLight = bind(shop.querySelector('canvas')!);
  const castLight = bind(cast.querySelector('canvas')!);
  window.addEventListener('keydown', event => {
    if (event.code !== 'Space' || event.defaultPrevented || event.repeat || blocked()
        || event.altKey || event.ctrlKey || event.metaKey ||
        (event.target instanceof Element && event.target.closest('button, input, select, textarea, a, [contenteditable], [role="tab"]'))) return;
    const button = !fishing.hidden ? cast : !shop.hidden ? shop : undefined;
    if (!button || button.disabled) return;
    event.preventDefault();
    button.click();
  });

  const layer = shop.parentElement!;
  let previous = '';
  return (view: MapView, dock: Point | undefined, spot: Point | undefined, passage: Point | undefined, seconds: number) => {
    const showShop = !!dock && !spot;
    const showPassage = !!passage && !spot && !dock;
    if (shop.hidden === showShop) shop.hidden = !showShop;
    if (passageHint.hidden === showPassage) passageHint.hidden = !showPassage;
    const anchor = spot ?? dock ?? passage;
    if (!anchor) return;
    // The map moves under a fixed-size key. Only its world anchor is projected.
    let x = (anchor.x - view.left) * view.scale;
    const y = (anchor.y - view.top) * view.scale;
    if (showPassage) {
      const inset = passageHint.offsetWidth / 2 + 8;
      x = Math.max(inset, Math.min(view.width * view.scale - inset, x));
    }
    const position = `translate(${x}px, ${y}px) translate(-50%, ${spot ? -50 : -100}%)`;
    if (previous !== position) layer.style.transform = previous = position;
    if (showShop) shopLight(seconds);
    else if (spot) castLight(seconds);
  };
}

function makeGuideLightBinder() {
  const steps=2048, rows=240, pad=48;
  // A single continuous reflection. The narrow, pale specular ridge and
  // the warmer light scattered outside the metal share one smooth envelope.
  const strip=new Uint8ClampedArray(4*steps*rows), colors=new Uint32Array(strip.buffer);
  const light=Float32Array.from({length:steps},(_,s)=>(.5+.5*Math.cos(2*Math.PI*s/steps))**6);
  for(let r=1;r<rows;r++){
    const d=(r-160)/10;
    const rim=Math.exp(-(((d-.12)/.58)**2));
    const gold=Math.exp(-Math.abs(d-.25)/1.52);
    const spill=Math.exp(-Math.abs(d)/(d<0 ? 4.7 : 2.1))*Math.min(1,r/38,(rows-r)/20);
    for(let s=0;s<steps;s++){
      const a=light[s], k=4*(r*steps+s);
      const hot=rim*(.39+.65*a), warm=gold*(.18+.59*a), haze=spill*(.15+.47*a);
      const red=Math.min(1,hot+warm+haze);
      strip[k]=255;
      strip[k+1]=255*(hot*.91+warm*.65+haze*.49)/red;
      strip[k+2]=255*(hot*(.42+.18*a)+warm*.16+haze*.065)/red;
      strip[k+3]=255*red;
    }
  }

  // Both keycaps use the same end profile from drawStone() at quarter scale.
  // Sample it once and mirror it. Only the two straight runs change length.
  const path=document.createElementNS("http://www.w3.org/2000/svg","path");
  path.setAttribute("d","M182 112 C139 112 115 131 101 174 C66 281 31 435 12 552 C6 589 22 615 77 615");
  const sideLength=path.getTotalLength();
  const edge=Array.from({length:49},(_,i)=>{
    const p=path.getPointAtLength(sideLength*i/48);
    return {x:pad+p.x/4,y:pad+(p.y-100)/4};
  });

  function bind(canvas: HTMLCanvasElement) {
    const ctx=canvas.getContext("2d")!, {width:w,height:h}=canvas;
    const frame=ctx.createImageData(w,h), pixels=new Uint32Array(frame.data.buffer);
    const along=new Uint16Array(w*h), across=new Uint32Array(w*h);
    const nearest=new Float32Array(w*h).fill(pad*pad);
    // Start at the top centre and measure clockwise around the actual bevel.
    const middle={x:w/2,y:edge[0].y,s:0};
    const points=[middle,...edge.map(p=>({x:w-p.x,y:p.y,s:0})),...edge.map(p=>({...p,s:0})).reverse(),{...middle}];
    for(let i=1;i<points.length;i++){
      const a=points[i-1], b=points[i];
      b.s=a.s+Math.hypot(b.x-a.x,b.y-a.y);
    }
    const length=points.at(-1)!.s;
    for(let n=1;n<points.length;n++){
      const a=points[n-1], b=points[n], {x,y}=a, {x:u,y:v}=b;
      const dx=u-x,dy=v-y,inv=1/(dx*dx+dy*dy);
      const x0=Math.floor(Math.min(x,u))-pad,x1=Math.ceil(Math.max(x,u))+pad;
      const y0=Math.floor(Math.min(y,v))-pad,y1=Math.ceil(Math.max(y,v))+pad;
      for(let j=y0;j<y1;j++) for(let i=x0;i<x1;i++){
        const k=j*w+i, rx=i+.5-x, ry=j+.5-y;
        const t=Math.max(0,Math.min(1,(rx*dx+ry*dy)*inv));
        const d2=(rx-t*dx)**2+(ry-t*dy)**2;
        if(d2>=nearest[k]) continue;
        nearest[k]=d2;
        const d=Math.sqrt(d2)*(dx*ry>=dy*rx ? 1 : -1);
        const row=Math.round(160+d*10/3);
        across[k]=row<rows ? row*steps : 0;
        along[k]=Math.round((a.s+t*(b.s-a.s))*steps/length);
      }
    }

    let previous=-1;
    return function paint(seconds: number) {
      const shift=Math.round(seconds/3.8*steps)&(steps-1);
      if(shift===previous) return;
      previous=shift;
      for(let i=0;i<pixels.length;i++)
        pixels[i]=colors[across[i]+((along[i]-shift)&(steps-1))];
      ctx.putImageData(frame,0,0);
    };
  }

  return bind;
}
