"use strict";

class AcousticBasketView {
  constructor(run, atlas, sound, closeBasket) {
    this.run = run;
    this.atlas = atlas;
    this.sound = sound;
    this.hoveredFish = null;
    this.dialog = byId("bag");
    this.board = byId("board");
    this.cells = byId("cells");
    this.cargo = byId("cargo-art");
    this.floor = byId("fallen-catch");
    this.floorNodes = new Map();
    this.carried = byId("carried-fish");
    this.sprites = new WeakMap();
    this.rimMasks = new WeakMap();
    this.cue = byId("discard-cue");
    this.buttons = [];
    this.buildGrid();
    window.addEventListener("pointerdown", e => {
      if (!e.isPrimary || e.button !== 0 || e.target.closest?.("[data-leave-shop]")) return;
      this.backdropPointer = this.emptyHandOutside(e) ? e.pointerId : null;
      if (this.drag?.fresh) {
        if (document.pointerLockElement) return;
        this.move(e);
        this.drag.press = {id:e.pointerId, x:e.clientX, y:e.clientY, discard:this.drag.discard};
      } else if (this.dialog.contains(e.target)) this.pickUp(e);
    });
    window.addEventListener("pointermove", e => {
      if (!e.isPrimary || document.pointerLockElement) return;
      this.pointerX=e.clientX; this.pointerY=e.clientY;
      if (this.drag || (!this.dialog.hidden && this.dialog.contains(e.target))) this.move(e);
    });
    window.addEventListener("pointerup", e => this.release(e));
    // Chorded mouse buttons produce pointerup only when the last button is released.
    window.addEventListener("mouseup", e => {
      if (e.button === 0 && this.drag?.mouse) this.release(e);
    });
    window.addEventListener("contextmenu", e => {
      if (this.dialog.hidden || (!this.drag && !this.dialog.contains(e.target))) return;
      e.preventDefault();
      if (this.drag?.rotatedOnPress) this.drag.rotatedOnPress = false;
      else this.rotate();
    });
    window.addEventListener("pointercancel", e => {
      if (e.pointerId === this.backdropPointer) this.backdropPointer = null;
      if (this.drag?.fresh || this.drag?.id === e.pointerId) this.cancel();
    });
    this.dialog.addEventListener("lostpointercapture", e => {
      if (this.drag?.id !== e.pointerId) return;
      // Some browsers release capture after the secondary button's context menu.
      // The primary grip is still down. Window listeners continue the same drag.
      if (!(e.buttons & 1)) this.cancel();
    });
    window.addEventListener("click", e => {
      if (e.button !== 0 || e.target.closest?.("[data-leave-shop]")) return;
      const backdropPointer = this.backdropPointer;
      this.backdropPointer = null;
      if (e.detail && backdropPointer != null && (!(e.pointerId > 0) || e.pointerId === backdropPointer) &&
          this.emptyHandOutside(e)) {
        e.preventDefault(); e.stopPropagation();
        closeBasket();
        return;
      }
      if (!this.drag?.fresh || !this.dialog.contains(e.target)) return;
      e.preventDefault(); e.stopPropagation();
      const d = this.drag, press = d.press;
      d.press = null;
      if (e.detail) {
        // A release from fishing or a drag across the rim is not a new click.
        if (!press || (e.pointerId > 0 && e.pointerId !== press.id) ||
            Math.hypot(e.clientX-press.x,e.clientY-press.y) > 6) return;
        this.move(e);
        if (d.discard !== press.discard) return;
      } else {
        const cell = e.target.closest?.(".cell");
        if (!cell) return;
        this.showCell(cell);
        this.drop([Number(cell.dataset.x),Number(cell.dataset.y)]);
        return;
      }
      this.drop();
    }, true);
    this.dialog.addEventListener("click", e => {
      if (this.ignoreClick && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      const b = e.target.closest(".cell");
      if (b) this.activate(Number(b.dataset.x), Number(b.dataset.y));
      const fallen = e.target.closest(".fallen-fish");
      if (fallen && !e.detail) {
        this.run.select(Number(fallen.dataset.item));
        this.sound.play("fish-take");
        this.buttons[0].focus();
      }
    }, true);
    this.cells.addEventListener("focusin", e => {
      if (e.target.matches(":focus-visible")) this.showCell(e.target);
    });
    const directions = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    this.cells.addEventListener("keydown", e => {
      const direction=directions[e.code];
      if (!direction || !e.target.matches(".cell")) return;
      e.preventDefault();
      const x=Math.min(this.run.gridWidth-1,Math.max(0,Number(e.target.dataset.x)+direction[0]));
      const y=Math.min(this.run.gridHeight-1,Math.max(0,Number(e.target.dataset.y)+direction[1]));
      this.buttons[y*this.run.gridWidth+x].focus();
    });
    this.board.addEventListener("pointerleave", () => {
      if (!this.drag) { this.hoveredFish = null; this.showCell(null); }
    });
    window.addEventListener("blur", () => this.cancel());
    window.addEventListener("resize", () => {
      if (this.drag?.fresh) this.positionFresh();
      else this.cancel();
      if (this.floorNodes.size) this.renderFallen();
    });
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.cancel(); });
  }

  buildGrid() {
    const {gridWidth: w, gridHeight: h} = this.run;
    this.buttons = [];
    const grid = document.createDocumentFragment();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "cell"; b.dataset.x = x; b.dataset.y = y;
      grid.append(b); this.buttons.push(b);
    }
    this.cells.replaceChildren(grid);
    this.cells.style.gridTemplateColumns = "repeat(" + w + ", 1fr)";
    this.cells.style.gridTemplateRows = "repeat(" + h + ", 1fr)";
  }

  focusPlacement() {
    (this.run.pending ? this.dialog : this.buttons[0]).focus({preventScroll: true});
  }

  get tabStops() {
    return this.buttons.concat([...this.floorNodes.values()].filter(button => button.style.visibility !== "hidden"));
  }

  spriteFor(item, turns) {
    const fish = IthacaTrade.art(item.kind);
    let sprite = this.sprites.get(item);
    if (!sprite) {
      // Reuse the same surface in the basket, in hand and on the floor.
      const [x,y,w,h] = fish.src;
      sprite = document.createElement("canvas");
      sprite.className = "basket-sprite";
      sprite.width=w; sprite.height=h;
      // CPU-backed stills keep fine outlines smooth when scaled from 2K to a few cells.
      const pen = sprite.getContext("2d",{willReadFrequently:true});
      pen.imageSmoothingQuality = "high";
      if (fish.imageId) {
        pen.drawImage(byId(fish.imageId),0,0,w,h);
      } else {
        // Fish measurements refer to the unscaled source atlas.
        const scaleX = this.atlas.naturalWidth/catchAtlas.w, scaleY = this.atlas.naturalHeight/catchAtlas.h;
        pen.drawImage(this.atlas,x*scaleX,y*scaleY,w*scaleX,h*scaleY,0,0,w,h);
      }
      this.sprites.set(item,sprite);
    }
    sprite.style.rotate = (fish.angle + 90*turns) + "deg";
    return sprite;
  }

  refresh() {
    const r = this.run;
    const visible = r.bag && !this.dialog.hidden;
    if (this.version === r.inventoryVersion && this.visible === visible) return;
    this.version = r.inventoryVersion; this.visible = visible;
    byId("bag-toggle")?.setAttribute("aria-expanded", String(visible));
    if (!visible) {
      this.hoveredFish = null; this.endDrag(); this.mark();
      this.floor.replaceChildren(); this.floorNodes.clear();
      this.dialog.classList.remove("has-fallen","skip-open-animation");
      this.backdropPointer = null;
      return;
    }
    if (r.fallen.length) this.dialog.classList.add("has-fallen");
    if (this.buttons.length !== r.gridWidth*r.gridHeight) this.buildGrid();
    this.dialog.setAttribute("aria-label", r.pending ? "Рыбацкая корзина · " + Items[r.pending.kind].name : "Рыбацкая корзина");
    const newCatch = r.pending && this.drag?.item !== r.pending;
    if (newCatch) this.beginCarry(r.pending);
    for (const b of this.buttons) {
      const x = Number(b.dataset.x), y = Number(b.dataset.y), item = r.at(x,y);
      b.classList.toggle("occupied", Boolean(item));
      const bait = item && IthacaTrade.baits[item.kind];
      b.classList.toggle("active-bait", !!bait && item.kind === r.availableBait);
      if (bait) {
        b.setAttribute("aria-pressed", String(item.kind === r.availableBait));
        b.title = bait.name + " ×" + item.count + " · " + bait.effect + " · Щелчок — выбрать";
      } else {
        b.removeAttribute("aria-pressed");
        b.title = item ? Items[item.kind].name : "";
      }
      b.setAttribute("aria-label", (bait ? bait.name + " ×" + item.count : item ? Items[item.kind].name : "Пусто") + ", ряд " + (y+1) + ", столбец " + (x+1));
      if (item) b.setAttribute("aria-keyshortcuts","Delete");
      else b.removeAttribute("aria-keyshortcuts");
    }
    const art = document.createDocumentFragment();
    for (const item of r.items) {
      if (this.drag?.item === item) continue;
      const f=IthacaTrade.art(item.kind), [cx,cy,scale]=f.poses[item.turns];
      const node = document.createElement("div");
      node.className = IthacaTrade.baits[item.kind] ? "stored-bait" : "stored-fish";
      node.dataset.item = item.id;
      if (IthacaTrade.baits[item.kind]) node.dataset.count = item.count;
      node.append(this.spriteFor(item,item.turns));
      Object.assign(node.style,{left: 100*(item.x+cx/catchCell.w)/r.gridWidth + "%",
        top: 100*(item.y+cy/catchCell.h)/r.gridHeight + "%", width: 100*f.src[2]*scale/(catchCell.w*r.gridWidth) + "%"});
      art.append(node);
    }
    this.cargo.replaceChildren(art);
    this.renderFallen();
    if (this.drag) {
      const sprite=this.spriteFor(this.drag.item,r.rotation);
      if (this.carried.firstChild!==sprite) this.carried.replaceChildren(sprite);
      if (newCatch) this.positionFresh();
      else this.paintDrag();
    } else if (this.cell) this.showCell(this.cell);
    else this.mark();
  }

  floorLabel() { return "ПРОПАДЁТ"; }

  renderFallen() {
    const r = this.run;
    for (const [item,node] of this.floorNodes) {
      if (r.fallen.includes(item)) continue;
      node.remove(); this.floorNodes.delete(item);
    }
    if (!r.fallen.length) return;
    const board = this.board.getBoundingClientRect(), frame = this.dialog.getBoundingClientRect();
    const rim = this.board.parentElement.getBoundingClientRect();
    const cellWidth = board.width/r.gridWidth, cellHeight = board.height/r.gridHeight;
    const arrivals = [];
    for (const item of r.fallen) {
      let node = this.floorNodes.get(item);
      if (!node) {
        node = document.createElement("button");
        node.type = "button"; node.className = "fallen-fish"; node.dataset.item = item.id;
        node.setAttribute("aria-label", Items[item.kind].name + " · " + this.floorLabel(item).toLowerCase());
        const label = document.createElement("span");
        label.textContent = this.floorLabel(item); node.append(label);
        this.floor.append(node); this.floorNodes.set(item,node);
        arrivals.push([item,node]);
      }
      const f = IthacaTrade.art(item.kind), [,,w,h] = f.src;
      const angle = f.angle*Math.PI/180;
      const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
      const width = w*cos+h*sin, height = w*sin+h*cos;
      const scale = f.poses[0][2]*cellWidth/catchCell.w;
      const room = Math.max(12,frame.bottom-rim.bottom-frame.height*.02-node.firstChild.offsetHeight-4);
      node.style.flexBasis = width*Math.min(scale,room/height) + "px";
      node.style.aspectRatio = width + " / " + height;
      const lifted = this.drag?.item === item;
      node.style.visibility = lifted ? "hidden" : "";
      if (lifted) continue;
      const sprite = this.spriteFor(item,0);
      node.style.setProperty("--sprite-width",100*w/width + "%");
      if (node.lastChild !== sprite) node.append(sprite);
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [item,node] of arrivals) {
      const [cx,cy] = IthacaTrade.art(item.kind).poses[item.turns];
      const end = node.getBoundingClientRect();
      const dx = board.left+(item.x+cx/catchCell.w)*cellWidth-end.left-end.width/2;
      const dy = board.top+(item.y+cy/catchCell.h)*cellHeight-end.top-end.height/2;
      this.animateFall(node,dx,dy,frame.height);
    }
  }

  animateFall(node, dx, dy, height) {
    // A small upward impulse, constant gravity and one damped bounce on the floor.
    const gravity = 3.8*height, lift = .24*height;
    const impact = Math.sqrt(lift*lift + 2*gravity*Math.max(0,-dy));
    const flight = (lift+impact)/gravity, rebound = impact*.18;
    const duration = flight + 2*rebound/gravity;
    const frames = Array.from({length:31}, (_,i) => {
      const time = duration*i/30, after = time-flight;
      const y = time<flight ? dy-lift*time+gravity*time*time/2 : -rebound*after+gravity*after*after/2;
      const x = dx*Math.max(0,1-time/flight);
      return {transform:"translate("+x+"px,"+y+"px)"};
    });
    node.animate(frames,{duration:duration*1000,easing:"linear"});
  }

  showCell(button) {
    this.cell = button;
    if (!this.run.held || !button) { this.mark(); return; }
    const r = this.run, [col,row] = r.placementCell(Number(button.dataset.x), Number(button.dataset.y));
    if (this.drag?.fresh) {
      const b=this.board.getBoundingClientRect(), [cx,cy]=this.drag.f.poses[r.rotation];
      this.drag.x=b.left+(col+cx/catchCell.w)*b.width/r.gridWidth;
      this.drag.y=b.top+(row+cy/catchCell.h)*b.height/r.gridHeight;
      this.paintDrag();
    } else if (!this.drag) this.mark(col,row);
  }

  mark(x, y) {
    for (const b of this.marked || []) b.classList.remove("fits-catch", "partial-catch", "blocked-catch");
    this.marked = [];
    const r = this.run;
    if (x === undefined || !r.bag || !r.held) return;
    const cells = r.placementCells(r.held,x,y);
    const clear = cells.every(cell => cell.inside && !cell.other);
    for (const {col,row,inside,other} of cells) {
      if (!inside) continue;
      const b = this.buttons[row*r.gridWidth+col];
      b.classList.add(other ? "blocked-catch" : clear ? "fits-catch" : "partial-catch");
      this.marked.push(b);
    }
  }

  activate(x, y) {
    const r = this.run, item = r.at(x,y);
    if (r.held) {
      this.place(x,y);
      this.rememberPointer(this.pointerX,this.pointerY);
    }
    else if (item) {
      if (!r.equipBait(item)) r.select(item.id);
      this.sound.play("fish-take");
    }
    this.refresh();
  }

  fishAtTarget(target) {
    const floor = target?.closest?.(".fallen-fish");
    if (floor) return this.run.fallen.find(item => item.id === Number(floor.dataset.item));
    const cell = target?.closest?.(".cell");
    return cell ? this.run.at(Number(cell.dataset.x),Number(cell.dataset.y)) : null;
  }

  rememberPointer(x, y) {
    const target = Number.isFinite(x) && Number.isFinite(y) && document.elementFromPoint(x,y);
    this.hoveredFish = this.fishAtTarget(target);
  }

  place(x, y, pointerCell) {
    if (!this.run.place(x,y,pointerCell)) return false;
    this.sound.play("fish-place");
    return true;
  }

  beginCarry(item, e = null) {
    const r=this.run, f=IthacaTrade.art(item.kind), bait=IthacaTrade.baits[item.kind];
    this.cue.textContent = bait ? "ВЫБРОСИТЬ" : item.kind === "john-dory" ? "ОПУСТИТЬ" : "ОТПУСТИТЬ";
    this.drag = {item, f, fresh:item === r.pending,
      id:e?.pointerId, mouse:e?.pointerType === "mouse", offsetX:0, offsetY:0};
    if (bait) this.carried.dataset.count = item.count;
    else delete this.carried.dataset.count;
    this.ignoreClick = false;
    this.dialog.classList.add("carrying");
    this.dialog.classList.toggle("fresh-in-hand", this.drag.fresh);
    if (this.drag.fresh) this.dialog.classList.add("skip-open-animation");
    this.carried.hidden = false;
  }

  positionFresh() {
    const b=this.board.getBoundingClientRect(), d=this.drag;
    const overGrid=this.pointerX>=b.left && this.pointerX<b.right && this.pointerY>=b.top && this.pointerY<b.bottom;
    d.x=overGrid ? this.pointerX : b.left+b.width/2;
    d.y=overGrid ? this.pointerY : b.top+b.height/2;
    d.press=null;
    this.paintDrag();
  }

  pickUp(e) {
    if (!this.run.bag || this.drag) return;
    this.ignoreClick = false;
    const item = this.fishAtTarget(e.target);
    if (!item) return;
    e.preventDefault();
    const r = this.run;
    if (r.selected !== item.id) r.select(item.id);
    this.beginCarry(item,e);
    this.sound.play("fish-take");
    const box = this.board.getBoundingClientRect(), cw = box.width/r.gridWidth, ch = box.height/r.gridHeight;
    const d=this.drag, [cx,cy]=d.f.poses[r.rotation];
    d.x=e.clientX; d.y=e.clientY;
    if (IthacaTrade.baits[item.kind] && r.items.includes(item)) d.baitTap = [d.x,d.y];
    if (!r.fallen.includes(item)) {
      d.offsetX=box.left + item.x*cw + cx*cw/catchCell.w - d.x;
      d.offsetY=box.top + item.y*ch + cy*ch/catchCell.h - d.y;
    }
    this.dialog.setPointerCapture(e.pointerId);
    this.version = undefined;
    this.refresh();
    this.dialog.focus({preventScroll:true});
  }

  move(e) {
    if (!this.drag) {
      const button = e.target.closest(".cell");
      const fish = this.fishAtTarget(e.target);
      if (fish && fish !== this.hoveredFish && e.pointerType !== "touch") this.sound.play("fish-hover");
      this.hoveredFish = fish;
      this.showCell(button);
      return;
    }
    if (this.drag.fresh) {
      const d=this.drag;
      if (d.press && Math.hypot(e.clientX-d.press.x,e.clientY-d.press.y)>6) d.press=null;
      d.x=e.clientX; d.y=e.clientY;
      this.paintDrag();
      return;
    }
    if (this.drag.id !== e.pointerId) return;
    if (this.drag.baitTap && Math.hypot(e.clientX-this.drag.baitTap[0], e.clientY-this.drag.baitTap[1])>5) {
      this.drag.baitTap = null;
    }
    if (this.drag.mouse && !(e.buttons & 1)) {
      if (e.button === 0) this.release(e);
      else this.cancel();
      return;
    }
    // Pressing a second mouse button during pointer capture is a pointermove.
    if (e.button === 2) {
      if (e.buttons & 2) {
        this.drag.rotatedOnPress = true;
        this.rotate();
      }
      return;
    }
    this.drag.x=e.clientX; this.drag.y=e.clientY;
    this.paintDrag();
  }

  emptyHandOutside(e) {
    return this.run.bag && !this.dialog.hidden && !this.run.held && !this.drag &&
      !e.target.closest?.(".cell,.fallen-fish") && !this.overWeave(e.clientX,e.clientY);
  }

  overWeave(x, y) {
    const linen = this.run.basket === "leather" ? byId("leather-lining") : this.dialog.querySelector(".basket-linen");
    const b = linen.getBoundingClientRect();
    const u = (x-b.left)/b.width, v = (y-b.top)/b.height;
    if (!(u>=0 && u<1 && v>=0 && v<1)) return false;
    if (!this.rimMasks.has(linen)) {
      const sample = document.createElement("canvas");
      sample.width=180; sample.height=Math.round(180*linen.naturalHeight/linen.naturalWidth);
      const ctx=sample.getContext("2d",{willReadFrequently:true});
      ctx.drawImage(linen,0,0,sample.width,sample.height);
      this.rimMasks.set(linen,ctx.getImageData(0,0,sample.width,sample.height));
    }
    const {width,height,data}=this.rimMasks.get(linen);
    return data[(Math.floor(v*height)*width+Math.floor(u*width))*4+3]>=96;
  }

  paintDrag() {
    const d = this.drag, r = this.run, t = r.rotation;
    const box = this.board.getBoundingClientRect();
    const dialog = this.dialog.getBoundingClientRect();
    const cw = box.width/r.gridWidth, ch = box.height/r.gridHeight;
    if (!cw || !ch) return;
    const cx=d.x+d.offsetX, cy=d.y+d.offsetY;
    const outside = (rect) => d.x<rect.left || d.x>=rect.right || d.y<rect.top || d.y>=rect.bottom;
    d.discard = !this.overWeave(d.x,d.y);
    this.cue.hidden = !d.discard;
    if (d.discard) {
      const margin = this.cue.offsetWidth / 2 + 4;
      this.cue.style.left = Math.max(margin, Math.min(dialog.width - margin, d.x - dialog.left)) + "px";
      this.cue.style.setProperty("--pointer-y", (d.y - dialog.top) + "px");
    }
    d.target = null;
    if (!outside(box)) {
      const [ax,ay] = d.f.poses[t];
      d.target = [Math.round((cx-box.left)/cw-ax/catchCell.w), Math.round((cy-box.top)/ch-ay/catchCell.h)];
      d.pointerCell = [Math.floor((d.x-box.left)/cw),Math.floor((d.y-box.top)/ch)];
    }
    this.mark(...(d.target || []));
    this.carried.style.width=(d.f.src[2]*d.f.poses[t][2]*cw/catchCell.w)+"px";
    this.carried.style.left=(cx-dialog.left)+"px";
    this.carried.style.top=(cy-dialog.top)+"px";
  }

  rotate() {
    const previous = this.run.rotation;
    this.run.rotate();
    if (this.run.rotation !== previous) this.sound.play("fish-turn");
    this.refresh();
  }

  endDrag() {
    const d = this.drag;
    this.drag=null; this.cell=null;
    this.dialog.classList.remove("carrying","fresh-in-hand");
    this.carried.hidden=this.cue.hidden=true;
    if (this.carried.firstChild) this.carried.replaceChildren();
    if (d?.id != null && this.dialog.hasPointerCapture(d.id)) this.dialog.releasePointerCapture(d.id);
  }

  cancel() {
    this.backdropPointer = null;
    if (!this.drag) return false;
    if (this.drag.fresh) { this.drag.press=null; return false; }
    this.ignoreClick = true;
    this.endDrag();
    this.run.select(this.run.pending?.id ?? null);
    this.rememberPointer(this.pointerX,this.pointerY);
    this.refresh();
    return true;
  }

  release(e) {
    const d=this.drag;
    if (!d || d.fresh || e.button!==0 || (e.pointerId!==undefined && d.id!==e.pointerId)) return;
    if (d.baitTap && Math.hypot(e.clientX-d.baitTap[0], e.clientY-d.baitTap[1])<=5) {
      this.ignoreClick = true;
      this.endDrag();
      this.run.equipBait(d.item);
      this.refresh();
      return;
    }
    d.x=e.clientX; d.y=e.clientY;
    this.paintDrag();
    this.ignoreClick = true;
    this.drop();
  }

  drop(pointerCell = this.drag.pointerCell) {
    const d=this.drag, r=this.run;
    const placed = !d.discard && d.target && this.place(...d.target,pointerCell);
    if (d.fresh && !d.discard && !placed) return;
    this.endDrag();
    this.pointerX=d.x; this.pointerY=d.y;
    if (d.discard) r.discard();
    else if (!placed) r.select(r.pending?.id ?? null);
    this.rememberPointer(d.x,d.y);
    this.refresh();
  }
}

const byId = id => document.getElementById(id);
const shopHints = {
  "golden-harp":"Под её напев ловить легче",
  "bait-worm":"Старая добрая наживка",
  "bait-fly":"С ней поклёвки ждать недолго",
  "bait-lure":"Её блеск манит ценную рыбу",
  "argos-cloak":"Купить и надеть на Аргоса"
};

const artworkCenters = new WeakMap();
function paintedCenter(image) {
  if (artworkCenters.has(image)) return artworkCenters.get(image);
  if (!image.naturalWidth) return ["50%","50%"];
  const canvas=document.createElement("canvas");
  const w=canvas.width=256,h=canvas.height=Math.round(w*image.naturalHeight/image.naturalWidth);
  const c=canvas.getContext("2d",{willReadFrequently:true});
  c.drawImage(image,0,0,w,h);
  const {data}=c.getImageData(0,0,w,h);
  let left=w,right=0,top=h,bottom=0;
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    if (data[(y*w+x)*4+3]<25) continue;
    left=Math.min(left,x); right=Math.max(right,x+1);
    top=Math.min(top,y); bottom=Math.max(bottom,y+1);
  }
  const center=[50*(left+right)/w+"%",50*(top+bottom)/h+"%"];
  artworkCenters.set(image,center);
  return center;
}

// Measure facing silhouettes at the top corner, without CSS shadows or clear margins.
// Only the narrow strips next to the gap need to be sampled, and only on resize.
function watchWalletPosition() {
  const wallet=byId("wallet"), panel=wallet.parentElement, stone=wallet.querySelector(".stone");
  const scale=2;
  function edge(image,box,right) {
    const rect=image.getBoundingClientRect();
    const canvas=document.createElement("canvas");
    const width=canvas.width=Math.ceil(box.width*scale*.25);
    const height=canvas.height=Math.ceil(box.height*scale);
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    const x=right ? width-rect.width*scale : (rect.left-box.left)*scale;
    ctx.drawImage(image,x,(rect.top-box.top)*scale,rect.width*scale,rect.height*scale);
    const {data}=ctx.getImageData(0,0,width,height);
    const rows=[];
    for (let y=0;y<height;y++) {
      for (let inset=0;inset<width;inset++) {
        const col=right ? width-1-inset : inset;
        if (data[(y*width+col)*4+3]<128) continue;
        rows.push({y,inset});
        break;
      }
    }
    return rows;
  }
  function align() {
    const box=wallet.getBoundingClientRect(), frame=panel.getBoundingClientRect();
    if (!box.height || !frame.width) return;
    const gap=parseFloat(getComputedStyle(wallet).getPropertyValue("--gap"))*scale;
    const rim=byId("shop").dataset.basket==="leather" ? byId("leather-lining") : panel.querySelector(".basket-linen");
    const side=edge(rim,{width:frame.width,top:box.top-gap/scale,height:box.height+2*gap/scale},true);
    const face=edge(stone,box,false);
    // The closest pixels can lie on different rows where both corners slope.
    let offset=-Infinity;
    for (const a of face) for (const b of side) {
      const dy=Math.abs(a.y+gap-b.y);
      if (dy<=gap) offset=Math.max(offset,Math.sqrt(gap*gap-dy*dy)-a.inset-b.inset);
    }
    if (Number.isFinite(offset)) wallet.style.left=(frame.width+offset/scale)+"px";
  }
  const observer=new ResizeObserver(align);
  for (const el of [byId("shop"),panel,wallet]) observer.observe(el);
}

// The run owns the spendable balance. Only the displayed digits wait for incoming coins.
// The run owns the spendable balance. Only the displayed digits wait for incoming coins.
class ShopBalance {
  constructor(total,output=byId("coins")) {
    this.output=output;
    this.output.replaceChildren();
    this.reset(total);
  }

  reset(total) {
    cancelAnimationFrame(this.frame);
    this.frame=0;
    this.incoming=[];
    this.total=total;
    this.draw(total);
  }

  credit(total,flight) {
    if (!flight) return this.reset(total);
    this.incoming.push({...flight,amount:total-this.total});
    this.total=total;
    if (!this.frame) this.frame=requestAnimationFrame(t=>this.tick(t));
  }

  tick(time) {
    this.incoming=this.incoming.filter(c=>time<c.start+c.duration);
    let value=this.total;
    for (const c of this.incoming) {
      const t=Math.max(0,(time-c.start)/c.duration);
      const remaining=c.amount*(1-t*t*(3-2*t));
      // Count through whole numbers, then roll the last coin into place.
      value-=remaining>=1 ? Math.ceil(remaining) : remaining;
    }
    this.draw(value);
    this.frame=this.incoming.length ? requestAnimationFrame(t=>this.tick(t)) : 0;
  }

  draw(value) {
    const next=String(Math.ceil(value)), current=String(Math.floor(value)).padStart(next.length);
    const fraction=value-Math.floor(value);
    while (this.output.childElementCount>next.length) this.output.lastChild.remove();
    for (let i=0;i<next.length;i++) {
      const digit=this.output.children[i] || this.output.appendChild(document.createElement("span"));
      if (digit.textContent!==current[i]) digit.textContent=current[i];
      if (current[i]===next[i]) {
        if (digit.hasAttribute("data-next")) {
          digit.removeAttribute("data-next");
          digit.style.transform=digit.style.width="";
        }
      } else {
        digit.dataset.next=next[i];
        digit.style.transform="translateY("+(-100*fraction)+"%)";
        digit.style.width=current[i]===" " ? (.56*fraction)+"em" : "";
      }
    }
  }
}

class ShopBasketView extends AcousticBasketView {
  constructor(run,sound,amphora) {
    super(run,byId("catch-atlas"),sound,()=>{});
    this.amphora = amphora;
    this.viewport = byId("shop-scroll");
    this.balance = new ShopBalance(run.coins);
    run.onFloorSale = sold => {
      const tiles = sold.map(item=>({item, sprite:this.spriteFor(item,0)}));
      const flight = amphora.collect(tiles,this.board.getBoundingClientRect(),run.gridWidth);
      this.balance.credit(run.coins,flight);
    };
  }

  emptyHandOutside() { return false; }
  floorLabel(item) { return IthacaTrade.prices[item.kind] ? "ПРОДАСТСЯ" : "ПОДОБРАТЬ"; }

  paintDrag() {
    super.paintDrag();
    const d = this.drag;
    d.sell = this.amphora.follow(d.item,this.run.salePrice(d.item),d.x,d.y,this.carried.firstElementChild);
    if (IthacaTrade.baits[d.item.kind]) this.carried.dataset.count = d.sell ? 1 : d.item.count;
    this.cue.hidden = true;
    if (d.id !== undefined) this.panNearEdge(d.x);
  }

  panNearEdge(x) {
    if (this.panFrame || reduced.matches) return;
    const edge = 32;
    const {left,right} = this.viewport.getBoundingClientRect();
    const {scrollLeft,scrollWidth,clientWidth} = this.viewport;
    const direction = x < left + edge && scrollLeft > 0 ? -1 :
      x > right - edge && scrollLeft < scrollWidth - clientWidth ? 1 : 0;
    if (!direction) return;
    this.panFrame = requestAnimationFrame(() => {
      this.panFrame = 0;
      this.viewport.scrollLeft += direction * 8;
      if (this.drag) this.paintDrag();
    });
  }

  flyToStack(image, stack) {
    const target = this.cargo.querySelector('[data-item="'+stack.id+'"] .basket-sprite');
    if (!target || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const a=image.getBoundingClientRect(), b=target.getBoundingClientRect();
    const x=a.left+a.width/2, y=a.top+a.height/2;
    const dx=b.left+b.width/2-x, dy=b.top+b.height/2-y;
    const copy=image.cloneNode();
    copy.className="refill";
    const effects=byId("effects"), bounds=effects.getBoundingClientRect();
    Object.assign(copy.style,{left:(x-bounds.left)+"px",top:(y-bounds.top)+"px",width:a.width+"px"});
    effects.append(copy);
    const flight=copy.animate([
      {transform:"translate(0,0) scale(1)"},
      {transform:"translate("+dx*.48+"px,"+(dy*.48-a.height*.85)+"px) scale(.86)",offset:.48},
      {transform:"translate("+dx+"px,"+dy+"px) scale("+b.width/a.width+")"}
    ],{duration:380,easing:"cubic-bezier(.27,.05,.22,1)"});
    flight.onfinish=()=>{
      copy.remove();
      if (target.isConnected) target.animate([{scale:1.28},{scale:1}], {duration:185,easing:"ease-out"});
    };
    flight.oncancel=()=>copy.remove();
  }

  endDrag() {
    cancelAnimationFrame(this.panFrame);
    this.panFrame = 0;
    super.endDrag();
    this.amphora?.clear();
    document.querySelector(".offer.in-hand")?.classList.remove("in-hand");
  }

  liftOffer(kind,event,button) {
    if (this.drag || this.run.held) return;
    const item = this.run.takeOffer(kind);
    if (!item) return;
    this.beginCarry(item,event);
    Object.assign(this.drag,{shop:true,x:event.clientX,y:event.clientY});
    this.carried.replaceChildren(this.spriteFor(item,0));
    this.dialog.setPointerCapture(event.pointerId);
    button.classList.add("in-hand");
    this.sound.play("fish-take");
    this.paintDrag();
  }

  cancel() {
    if (this.drag?.shop) this.run.offer = null;
    return super.cancel();
  }

  sellHeld() {
    const r = this.run, item = r.held;
    if (!item) return false;
    const sprite = this.spriteFor(item,r.rotation);
    const rect = sprite.getBoundingClientRect(), mouth = this.amphora.mouth();
    const x = this.drag?.x ?? (rect.width ? rect.left+rect.width/2 : mouth.x);
    const y = this.drag?.y ?? (rect.height ? rect.top+rect.height/2 : mouth.y);
    const width = this.carried.offsetWidth || rect.width || mouth.width*.6;
    const price = r.sell(item);
    if (!price) return false;
    // A displaced stack has no cell to return to. Keep its remainder under the cursor.
    if (r.pending !== item) this.endDrag();
    const flight=this.amphora.swallow(sprite,x,y,width);
    this.balance.credit(r.coins,flight);
    this.refresh();
    return true;
  }

  drop(pointerCell=this.drag.pointerCell) {
    const d=this.drag, r=this.run;
    if (d.shop) {
      const bought = d.target && r.buyAt(...d.target,pointerCell);
      r.offer = null;
      this.endDrag();
      if (bought) this.sound.play("shop-buy");
      else r.select(null);
      this.refresh();
    } else if (d.sell) {
      this.sellHeld();
    } else if (d.discard) {
      if (!d.fresh) this.cancel();
    } else super.drop(pointerCell);
  }

  refresh() {
    super.refresh();
    this.onRefresh?.();
  }
}

function openShop(port, setSceneActive, background=false) {
  const run = new IthacaShopRun();
  const standalone = !port;
  let lastState;
  let active=standalone;
  const coin=byId("wallet").querySelector(".coin"), warning=byId("packing-warning");
  const levels={"fish-eject":.435,"fish-hover":.24,"shop-hover":.27,"shop-buy":.51,"shop-sell":.59,"shop-credit":.52,"stone-brush":.21,"stone-press":.28,"workshop-build":.5,"oar-hover":.87,"oar-press":.87};
  let soundVolume=1, menuOpen=false;
  const voices = new Set(), timers = new Set();
  const sound = {
    play(name,delay=0,rate=1,gain=1) {
      if (!soundVolume || menuOpen) return;
      const recording=byId("sfx-"+name);
      if (!recording) return;
      const play=()=>{
        const voice=recording.cloneNode();
        voice.volume=(levels[name] ?? (name.startsWith("ludo-")?.75:.48))*soundVolume*gain;
        voice.preservesPitch=false;
        voice.playbackRate=rate;
        voices.add(voice);
        voice.addEventListener("ended",()=>voices.delete(voice),{once:true});
        voice.addEventListener("pause",()=>voices.delete(voice),{once:true});
        voice.play().catch(()=>voices.delete(voice));
        return voice;
      };
      if (!delay) return play();
      const timer=setTimeout(()=>{timers.delete(timer);play();},delay*1000);
      timers.add(timer);
    },
    stop() {
      for (const timer of timers) clearTimeout(timer);
      for (const voice of voices) voice.pause();
      timers.clear(); voices.clear();
    }
  };
  run.onFishEjected = delay => sound.play("fish-eject",delay);
  const amphora = new MerchantAmphora(sound);
  const view = new ShopBasketView(run,sound,amphora);
  // Match the oar in both bays. Only actual pointer motion starts the
  // brushing sound, never the heave of the hull under a stationary cursor.
  const bow=byId("bow-target");
  let onBow=false;
  bow.addEventListener("pointerleave",()=>{onBow=false;});
  bow.addEventListener("pointerdown",()=>{onBow=true;});
  bow.addEventListener("pointermove",e=>{
    if (onBow || bow.disabled || !e.isPrimary || e.buttons || e.pointerType==="touch") return;
    onBow=true;
    sound.play("oar-hover",0,.965+Math.random()*.07);
  });
  bow.addEventListener("click",e=>{
    if (e.button===0 && !bow.disabled && canNavigate() && leave()) {
      sound.play("oar-press",0,.98+Math.random()*.04);
    }
  });
  const stock=byId("stock"), tabs=[...document.querySelectorAll(".lintel [role=tab]")];
  const closed=byId("section-status");
  const camera=byId("panorama"), market=byId("market-room"), workshop=byId("workshop");
  const repair=new WorkshopBuild(updateMarket);
  const dockBasket=byId("dock-basket"), dockPrice=byId("dock-basket-cost");
  const boat=byId("dock-boat");
  const side=byId("price-plate").cloneNode();
  side.removeAttribute("id");
  side.className="price-side";
  const canNavigate=()=>run.bag && !view.drag && !run.held;
  const clearNotice=()=>byId("shop").querySelector(".low-funds")?.remove();

  function lowFunds(image,message="Мало денег") {
    clearNotice();
    const text=document.createElement("output");
    text.className="low-funds";
    text.textContent=message;
    [text.style.left,text.style.top]=paintedCenter(image);
    const anchor=image.closest(".display") ?? image.parentElement;
    anchor.append(text);
    // Keep the painted centre fixed. The CSS translate positions the label.
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      text.animate([
        {transform:"rotate(0deg)"},
        {transform:"rotate(4deg)",offset:.25},
        {transform:"rotate(-3deg)",offset:.73},
        {transform:"rotate(0deg)"}
      ],{duration:500,iterations:4,easing:"ease-in-out"});
    }
    const fade=text.animate([{opacity:0},{opacity:1,offset:.04},{opacity:1,offset:.86},{opacity:0}],2000);
    fade.onfinish=()=>text.remove();
  }

  const third=byId("ludogen"),viewport=byId("shop-scroll");
  const positions=new Map();
  let preparingGame;
  function canPlay(){
    return active && !menuOpen &&
      !camera.inert && !third.inert && canNavigate();
  }
  function prepareGame(){
    return preparingGame ??= loadDealerArt(port).then(async()=>{
      await yieldLighting();
      paintPavement(byId("lg-pavement").getContext("2d"),2);
      const wall=byId("lg-room");
      byId("ludogen-joint").getContext("2d").drawImage(wall,0,0,wall.naturalWidth/480,wall.naturalHeight,0,0,8,2160);
      harbor.ludogen=createLudogen(run,updateMarket,sound,canPlay);
      third.dataset.ready="true";
      performance.mark("ithaca:shop-ludogen");
    }).catch(error=>{preparingGame=undefined;throw error});
  }
  function finishPan(){
    if(camera.getAnimations().length)return;
    camera.inert=false;
    harbor.ludogen?.sync();
  }
  camera.addEventListener("transitionend",finishPan);
  camera.addEventListener("transitioncancel",finishPan);
  if(background)void prepareGame().catch(()=>{});
  function showSection(section, immediate=false) {
    for (const tab of tabs) {
      const selected=tab.dataset.section===section;
      tab.tabIndex=selected ? 0 : -1;
      tab.setAttribute("aria-selected",String(selected));
    }
    const shop=byId("shop"),previous=shop.dataset.room;
    if(section!=="upgrades")repair.stop();
    clearNotice();
    closed.hidden=true;
    if(section!=="market")clearPurchases();
    shop.toggleAttribute("data-instant",immediate);
    if(viewport.hasAttribute("data-panning")&&previous!==section){
      if(previous)positions.set(previous,viewport.scrollLeft);
      const extra=viewport.scrollWidth-viewport.clientWidth;
      const start=section==="upgrades"?0:section==="ludogen"?dealerScroll(viewport):extra/2;
      viewport.scrollLeft=section==="market"?(positions.get(section)??start):start;
    }
    shop.dataset.room=section;
    market.inert=section!=="market";
    workshop.inert=section!=="upgrades";
    third.inert=section!=="ludogen";
    camera.inert=!immediate&&camera.getAnimations().length>0;
    shop.removeAttribute("data-instant");
    harbor.ludogen?.sync();
  }

  let sectionRequest=0;
  async function selectSection(tab) {
    if (!canNavigate()) return;
    sound.play("stone-press",0,.98+Math.random()*.04);
    const request=++sectionRequest;
    const game=tab.dataset.section==="ludogen";
    if ((game||tab.dataset.section==="upgrades") && (!harbor.workshop||(game&&!harbor.ludogen))) {
      closed.hidden=true;
      const notice=setTimeout(()=>{
        if (request!==sectionRequest || !active) return;
        closed.textContent=game?"Загружаем зал Лудогена…":"Загружаем мастерскую…";
        closed.hidden=false;
      },160);
      try {
        await Promise.all([harbor.workshop||prepareWorkshop(port),game&&prepareGame()]);
      } catch {
        if (request===sectionRequest && active) {
          closed.textContent=game?"Зал не загрузился. Снова нажми «Лудоген».":"Мастерская не загрузилась. Снова нажми «Улучшения».";
          closed.hidden=false;
        }
        return;
      } finally {
        clearTimeout(notice);
      }
      if (request!==sectionRequest || !active) return;
      closed.hidden=true;
      if (!canNavigate()) return;
    }
    if (tab.dataset.section==="upgrades") warmDust(port);
    showSection(tab.dataset.section);
  }

  for (const [index,tab] of tabs.entries()) {
    tab.addEventListener("pointerenter",()=>{
      if (canNavigate()) sound.play("stone-brush",0,.965+Math.random()*.07);
    });
    tab.addEventListener("click",()=>selectSection(tab));
    tab.addEventListener("keydown",event=>{
      const move=({ArrowLeft:-1,ArrowRight:1,Home:-index,End:tabs.length-index-1})[event.key];
      if (move===undefined || !canNavigate()) return;
      event.preventDefault();
      const next=tabs[(index+move+tabs.length)%tabs.length];
      selectSection(next);
      next.focus({preventScroll:true});
    });
  }


  for (const item of [boat,dockBasket]) item.addEventListener("pointerenter",()=>{
    if (canNavigate() && !item.disabled) sound.play("shop-hover",0,.96+Math.random()*.08);
  });
  boat.addEventListener("click",()=>{
    if (canNavigate()) lowFunds(boat.querySelector("img"),"Мало минералов");
  });
  dockBasket.addEventListener("click",()=>{
    if (!canNavigate() || repair.active || run.basket!=="wicker") return;
    if (!run.upgradeBasket()) {
      lowFunds(dockBasket.querySelector("img"),"Мало скатов");
      return;
    }
    if (document.activeElement===dockBasket) tabs[1].focus({preventScroll:true});
    clearNotice();
    repair.play(sound);
    view.refresh();
  });
  const baits=Object.entries(IthacaTrade.baits).map(([kind,bait])=>({kind,...bait}));
  const offers=[IthacaTrade.harp, ...baits, argosCloak];
  const buttons=new Map();
  for (const product of offers) {
    const kind=product.kind, bait=IthacaTrade.baits[kind];
    const button=document.createElement("button");
    button.type="button"; button.className="offer"; button.dataset.kind=kind;
    const img=byId(kind).cloneNode(); img.removeAttribute("id"); img.draggable=false;
    img.className="goods";
    const price=document.createElement("span"); price.className="price";
    const value=document.createElement("span"); value.textContent=String(product.price);
    price.append(side.cloneNode(),value,coin.cloneNode(true),side.cloneNode());
    const display=document.createElement("span"); display.className="display";
    const art=document.createElement("span"); art.className="product-art";
    const note=document.createElement("span"); note.className="shop-note";
    note.textContent=shopHints[kind];
    art.append(img); display.append(art,note);
    button.append(price,display); stock.append(button);
    let tag;
    if (!bait && kind!==argosCloak.kind) {
      tag=document.createElement("span");
      tag.className="sold-tag"; tag.dataset.kind=kind;
      tag.setAttribute("aria-hidden","true");
      const blank=price.cloneNode();
      blank.append(side.cloneNode(),side.cloneNode());
      tag.append(blank); stock.append(tag);
    }
    buttons.set(product,{button,tag,value,note});
    button.addEventListener("pointerenter",()=>{
      if (run.bag && !view.drag && !run.held && !button.disabled) sound.play("shop-hover",0,.96+Math.random()*.08);
    });
    if (bait) button.addEventListener("pointerdown",e=>{
      if (e.button!==0 || !e.isPrimary || !run.bag || button.dataset.action!=="drag") return;
      e.preventDefault();e.stopPropagation();
      if (run.coins<product.price) { lowFunds(img); return; }
      view.liftOffer(kind,e,button);
    });
    if (kind===argosCloak.kind) button.addEventListener("keydown",event=>{
      if (event.repeat && event.key==="Enter") event.preventDefault();
    });
    button.addEventListener("click",event=>{
      if (!run.bag || run.held || view.drag) return;
      if (kind===argosCloak.kind && run.ownsCloak) {
        // A double-click on the purchase must not immediately take the cloak off.
        if ((event.pointerType==="mouse" && event.detail===2) || !run.toggleCloak()) return;
        sound.play("stone-press");
        view.refresh();
        return;
      }
      if (kind==="bait-worm" && run.canTakeFreeWorm) {
        const worm=run.takeFreeWorm();
        sound.play("shop-buy");
        view.refresh();
        view.flyToStack(img,worm);
        return;
      }
      if (run.coins<product.price) { lowFunds(img); return; }
      let stack;
      if (bait) {
        if (button.dataset.action==="drag") {
          if (event.detail) return;
          const item=run.takeOffer(kind);
          if (!item) return;
          const spot=run.freeSpaceFor(item);
          if (!spot) {
            run.offer=null;
            warning.textContent="Освободи клетку для наживки";
            warning.hidden=false;
            return;
          }
          if (!run.buyAt(spot.x,spot.y,[spot.x,spot.y])) return;
        }
        else {
          stack=run.refill(kind);
          if (!stack) return;
        }
      } else {
        if (!(kind===argosCloak.kind ? run.buyCloak() : run.buyHarp())) return;
        if (!reduced.matches) new PurchaseLight(img,byId("odysseus"),kind).play();
      }
      sound.play("shop-buy");
      view.refresh();
      if (stack) view.flyToStack(img,stack);
      if (tag) foldPrice(tag.firstElementChild);
    });
  }
  function updateMarket() {
    byId("shop").dataset.basket=run.basket;
    const upgraded=run.basket==="leather";
    const showLeather=upgraded && !repair.covering;
    dockBasket.hidden=dockPrice.hidden=showLeather;
    byId("dock-leather").hidden=!showLeather;
    dockBasket.disabled=upgraded || !canNavigate();
    bow.disabled=!canNavigate();
    const short=run.basketPayment.length<basketTrade.price;
    if (!short && !upgraded) warmDust(port);
    dockPrice.classList.toggle("expensive",!upgraded && short);
    dockBasket.setAttribute("aria-label","Расширить корзину до 6×6 за двух скатов"+(short?" · Мало скатов":""));
    warning.hidden=true;
    if (!run.bag || run.coins!==view.balance.total) view.balance.reset(run.coins);
    for (const [product,{button,tag,value,note}] of buttons) {
      const {kind}=product;
      if (kind===argosCloak.kind) {
        if (run.ownsCloak) {
          const equipped=run.cloakEquipped;
          value.textContent=equipped ? "Снять" : "Надеть";
          note.textContent=equipped ? "Плащ на Аргосе" : "Аргос без плаща";
          button.dataset.action=equipped ? "unequip" : "equip";
          button.classList.remove("expensive");
          button.setAttribute("aria-label",product.name+" · "+value.textContent);
          button.setAttribute("aria-pressed",String(equipped));
          continue;
        }
        button.removeAttribute("aria-pressed");
      }
      const owned=run.instrument===kind;
      let action=owned ? "owned" : "buy";
      if (IthacaTrade.baits[kind]) action=run.baitStack(kind) ? "refill" : "drag";
      const free=kind==="bait-worm" && run.canTakeFreeWorm;
      const price=free ? 0 : product.price;
      value.textContent=String(price);
      note.textContent=free ? "Один червь бесплатно" : shopHints[kind];
      button.dataset.action=free ? "gift" : action;
      button.hidden=button.disabled=owned;
      if (tag) tag.hidden=!owned;
      button.classList.toggle("expensive",!owned && run.coins<price);
      const funds=run.coins<price ? " · Мало денег" : "";
      button.setAttribute("aria-label",free ? "Взять одного червя бесплатно" :
        product.name+" · цена в драхмах "+price+" · "+shopHints[kind]+funds);
    }
    if (run.bag) publishState();
  }
  function publishState() {
    if (!port || !active || run.pending || run.fallen.length || run.held) return;
    const state=IthacaTrade.snapshot(run);
    const serialized=JSON.stringify(state);
    if (serialized===lastState) return;
    lastState=serialized;
    port.postMessage({type:"state",state});
  }
  view.onRefresh=updateMarket;
  view.refresh();
  watchWalletPosition();

  byId("amphora").addEventListener("click",()=>{
    view.sellHeld();
  });

  const controls=[camera,document.querySelector(".lintel")];

  function clearPurchases() {
    clearNotice();
    for (const canvas of document.querySelectorAll("#effects .purchase-light")) canvas.remove();
    for (const plate of stock.querySelectorAll(".sold-tag .price"))
      for (const movement of plate.getAnimations()) movement.cancel();
  }

  function leave() {
    if (!active) return null;
    try { run.leave(); }
    catch (error) {
      warning.textContent=error.message;
      warning.hidden=false;
      return null;
    }
    view.endDrag();
    repair.stop();
    clearPurchases();
    if (standalone) {
      byId("bag").hidden=true;
      setSceneActive(false);
    }
    view.refresh();
    sectionRequest++;
    active=false;
    harbor.ludogen?.sync();
    sound.stop();
    amphora.reset();
    for (const el of controls) el.inert=true;
    const state=IthacaTrade.snapshot(run);
    if (port) {
      lastState=JSON.stringify(state);
      port.postMessage({type:"closed",state});
    } else if (standalone) {
      byId("settlement").replaceChildren("В кошельке · "+run.coins,coin.cloneNode(true));
      byId("departure").hidden=false;
      byId("return").focus();
      window.dispatchEvent(new CustomEvent("ithaca:leave",{detail:state}));
    }
    return state;
  }

  function enter() {
    active=standalone;
    run.bag=true;
    view.balance.reset(run.coins);
    byId("departure").hidden=true; byId("bag").hidden=false;
    for (const el of controls) el.inert=false;
    byId("shop").dataset.basket=run.basket;
    view.version=undefined;
    harbor.ludogen?.reset();
    showSection("market",true);
    view.refresh();
    setSceneActive(true);
    if (standalone) tabs[0].focus({preventScroll:true});
  }

  function restoreState(state) {
    IthacaTrade.restore(run,state);
    view.endDrag();
    amphora.reset();
    sound.stop();
  }

  if (port) {
    port.onmessage=({data})=>{
      if (data?.type==="controls") {
        soundVolume=data.value.sound/100;
        menuOpen=data.value.paused;
        harbor.ludogen?.sync();
        if (!soundVolume || menuOpen) sound.stop();
        if (active) setSceneActive(!menuOpen);
        return;
      }
      if (data?.type==="leave") {
        if (!leave()) port.postMessage({type:"leave-blocked"});
        return;
      }
      if (data?.type==="time") { harbor.setSharedTime(data.time); return; }
      if (data?.type==="viewport") { setShopViewport(data); return; }
      if (data?.type==="covered") { setSceneActive(false); harbor.ludogen?.sync(); return; }
      if (data?.type==="focus") {
        tabs.find(tab=>tab.tabIndex===0)?.focus({preventScroll:true});
        return;
      }
      if (data?.type!=="open") return;
      try { restoreState(data.state); }
      catch { port.postMessage({type:"load-error"}); return; }
      if (data.time) harbor.setSharedTime(data.time);
      enter();
      port.postMessage({type:"opened"});
      active=true;
      warmGesture(port);
      publishState();
    };
  }

  byId("return").addEventListener("click",enter);
  document.addEventListener("keydown",e=>{
    if (!run.bag || e.repeat || menuOpen) return;
    if (active && port && !e.altKey && !e.ctrlKey && !e.metaKey &&
        (e.code==="KeyP" || (e.code==="Escape" && !view.drag && !run.held))) {
      e.preventDefault();
      port.postMessage({type:"pause-menu"});
      return;
    }
    if (e.code==="KeyR") { e.preventDefault();view.rotate(); }
    if (e.code==="Escape") {
      e.preventDefault();
      if (view.drag && !view.drag.fresh) view.cancel();
      else if (run.held && !view.drag) { run.select(null);view.refresh(); }
    }
    if (e.code==="Delete" && e.target.matches(".cell,.fallen-fish") && !view.drag) {
      const item=view.fishAtTarget(e.target);
      if (!item || !run.salePrice(item)) return;
      e.preventDefault();
      run.select(item.id);
      view.sellHeld();
    }
  });
  if (standalone) window.IthacaLocation={
    exportState:()=>IthacaTrade.snapshot(run),
    importState(state) {
      if (run.held || run.fallen.length) throw Error("Сначала завершите укладку улова");
      restoreState(state);
      enter();
    },
    leave
  };
}
