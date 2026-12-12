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
    this.rimMasks = Object.fromEntries(Object.entries(basketMasks).map(([name,[width,height,data]]) =>
      [name,{width,height,bytes:Uint8Array.from(atob(data), byte => byte.charCodeAt(0))}]
    ));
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
      const pen = sprite.getContext("2d");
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
    const mask = this.rimMasks[this.run.basket === "leather" ? "leather-lining" : "basket-linen"];
    const bit = Math.floor(v*mask.height)*mask.width + Math.floor(u*mask.width);
    return Boolean(mask.bytes[bit >> 3] & (1 << (bit & 7)));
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

// Recorded contacts in credit-stack.wav, relative to the start of flight.
const coinArrivals = [446,516,578,668,712,813];

class MerchantAmphora {
  constructor(sound) {
    this.sound = sound;
    this.pot = byId("amphora");
    this.price = byId("sale-price");
    this.walletCoin = byId("wallet").querySelector(".coin");
    this.priceCoin = this.walletCoin.cloneNode(true);
    this.canvas = byId("tentacles");
    this.pen = this.canvas.getContext("2d");
    this.effects = byId("effects");
    this.open = 0;
    this.target = null;
    this.meal = null;
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.ratio = Math.min(2,devicePixelRatio);
    this.canvas.width = Math.max(1,Math.round(rect.width*this.ratio));
    this.canvas.height = Math.max(1,Math.round(rect.height*this.ratio));
    this.pen.setTransform(this.ratio,0,0,this.ratio,0,0);
  }

  mouth() {
    const r = this.pot.getBoundingClientRect();
    return {x:r.left+r.width*.5,y:r.top+r.height*.09,width:r.width};
  }

  interaction(x,y) {
    const r = this.pot.getBoundingClientRect(), mouth = this.mouth();
    const over = x>=r.left && x<=r.right && y>=r.top-r.height*.12 && y<=r.bottom;
    const distance = Math.hypot((x-mouth.x)*.85,y-mouth.y);
    return {over, open:over ? 1 : Math.max(0,1-distance/(mouth.width*1.6))};
  }

  follow(item,price,x,y) {
    if (!price) { this.clear(); return false; }
    const {over,open} = this.interaction(x,y);
    this.target = {x,y,open};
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

  wake() {
    if (!this.frame) this.frame = requestAnimationFrame(t => this.draw(t));
  }

  draw(time) {
    this.frame = 0;
    const ctx = this.pen, mouth = this.mouth();
    const bounds = this.canvas.getBoundingClientRect();
    ctx.clearRect(0,0,this.canvas.width/this.ratio,this.canvas.height/this.ratio);
    ctx.save();
    ctx.translate(-bounds.left, -bounds.top);
    let target = this.target;
    if (this.meal) {
      const t = Math.min(1,(time-this.meal.time)/this.meal.duration);
      const ease = 1-(1-t)**2;
      target = {x:this.meal.x+(mouth.x-this.meal.x)*ease,
        y:this.meal.y+(mouth.y-this.meal.y)*ease-mouth.width*.16*Math.sin(t*Math.PI),open:1};
      if (t===1) this.meal = null;
    }
    const goal = target?.open || 0;
    const dt = Math.min(64,Math.max(1,time-(this.lastFrame || time-16)));
    this.lastFrame = time;
    this.open = this.reduce.matches ? goal : this.open + (goal-this.open)*(1-Math.exp(-dt/65));
    if (Math.abs(goal-this.open)<.006) this.open = goal;
    this.pot.style.setProperty("--open",this.open.toFixed(3));
    if (this.open > .008) {
      const w = mouth.width;
      const dx = Math.min(w,Math.max(-w,(target?.x??mouth.x)-mouth.x));
      const dy = Math.min(w*.55,Math.max(-w*1.15,(target?.y??mouth.y)-mouth.y));
      for (let arm=0;arm<5;arm++) {
        const side = (arm-2)/2, wave = this.reduce.matches ? arm : time*.004+arm*1.7;
        const baseX=mouth.x+side*w*.17, baseY=mouth.y+Math.abs(side)*w*.009;
        const endX=mouth.x+(dx+side*w*.095+Math.sin(wave)*w*.035)*this.open;
        const endY=mouth.y+(dy-w*(.12+.05*Math.cos(wave)))*this.open;
        const c1x=baseX+side*w*.25*this.open, c1y=baseY-w*(.46+.055*arm)*this.open;
        const c2x=endX-side*w*.19*this.open,c2y=endY+w*.16*this.open;
        const points=[{x:baseX,y:baseY,r:w*.037*this.open}];
        for (let i=1;i<=21;i++) {
          const t=i/21,u=1-t;
          points.push({
            x:u*u*u*baseX+3*u*u*t*c1x+3*u*t*t*c2x+t*t*t*endX,
            y:u*u*u*baseY+3*u*u*t*c1y+3*u*t*t*c2y+t*t*t*endY,
            r:w*(.034*(1-t)+.003)*this.open
          });
        }
        ctx.lineCap="round";
        // Paint the whole silhouette before the wet highlight and the row of suckers.
        for (const [offset,color,size] of [[0,"#261928",2.5],[0,"#78445e",1.94],[-.35,"#c28f9d",.6]]) {
          ctx.strokeStyle=color;
          for (let i=1;i<points.length;i++) {
            const a=points[i-1],b=points[i];
            ctx.beginPath();ctx.moveTo(a.x+a.r*offset,a.y);ctx.lineTo(b.x+b.r*offset,b.y);
            ctx.lineWidth=Math.max(.35,b.r*size);ctx.stroke();
          }
        }
        for (let i=3;i<18;i+=3) {
          const {x,y,r}=points[i];
          ctx.beginPath();ctx.ellipse(x+r*.6,y,r*.45,r*.29,-.5,0,Math.PI*2);
          ctx.fillStyle="#ebb897";ctx.fill();
          ctx.beginPath();ctx.arc(x+r*.6,y,r*.15,0,Math.PI*2);ctx.fillStyle="#683e55";ctx.fill();
        }
      }
    }
    ctx.restore();
    if (this.meal || this.open!==goal || (this.open>0 && !this.reduce.matches)) this.wake();
  }

  reset() {
    this.clear();
    this.meal = null;
    this.open = 0;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pot.style.removeProperty("--open");
    this.effects.replaceChildren();
    this.pen.clearRect(0,0,this.canvas.width/this.ratio,this.canvas.height/this.ratio);
  }

  swallow(sprite,x,y,width) {
    this.sound.play("shop-sell");
    if (this.reduce.matches) return null;
    const mouth=this.mouth(), duration=440;
    const bounds=this.effects.getBoundingClientRect();
    const ghost=document.createElement("canvas");
    ghost.className="meal"; ghost.width=sprite.width; ghost.height=sprite.height;
    ghost.getContext("2d").drawImage(sprite,0,0);
    Object.assign(ghost.style,{left:(x-bounds.left)+"px",top:(y-bounds.top)+"px",width:width+"px",rotate:sprite.style.rotate});
    this.effects.append(ghost);
    const dx=mouth.x-x,dy=mouth.y-y;
    const animation=ghost.animate([{transform:"scale(1)",opacity:1},
      {transform:"translate("+dx*.68+"px,"+(dy*.68-mouth.width*.09)+"px) scale(.7)",opacity:1,offset:.55},
      {transform:"translate("+dx+"px,"+(dy+mouth.width*.03)+"px) scale(.05)",opacity:0}],
      {duration,easing:"ease-in",fill:"forwards"});
    this.meal={x,y,time:performance.now(),duration};
    this.wake();
    animation.onfinish=()=>{
      if (!ghost.isConnected) return;
      ghost.remove();
      this.particles(this.pot,this.walletCoin,true);
    };
    return {start:this.meal.time+duration, duration:coinArrivals.at(-1)};
  }

  particles(from,to,coins=false) {
    const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
    if (!b.width || this.reduce.matches) return;
    const bounds=this.effects.getBoundingClientRect();
    if (coins) this.sound.play("shop-credit");
    const x=a.left+a.width/2,y=a.top+a.height*(coins ? .12 : .45);
    const dx=b.left+b.width/2-x,dy=b.top+b.height/2-y;
    for (let i=0;i<(coins?coinArrivals.length:15);i++) {
      const p=coins ? this.walletCoin.cloneNode(true) : document.createElement("i");
      p.classList.add("spark");
      Object.assign(p.style,{left:(x-bounds.left)+"px",top:(y-bounds.top)+"px"});this.effects.append(p);
      const spread=(i%5-2)*(coins?8:15);
      const delay=i*(coins?44:16);
      const duration=coins ? coinArrivals[i]-delay : 560+i%4*35;
      const flight=p.animate([{transform:"scale(.5)",opacity:0},
        {transform:"translate("+spread+"px,-12px) scale(1)",opacity:1,offset:.14},
        {transform:"translate("+(dx*.54+spread*1.5)+"px,"+(dy*.45-30-i%4*5)+"px)",opacity:1,offset:.58},
        {transform:"translate("+dx+"px,"+dy+"px) scale(.3)",opacity:0}],
        {duration,delay,fill:"both",easing:"ease-in-out"});
      flight.onfinish=()=>p.remove();
    }
  }
}

const byId = id => document.getElementById(id);
const shopHints = {
  "golden-harp":"Под её напев ловить легче",
  "bait-worm":"Старая добрая наживка",
  "bait-fly":"С ней поклёвки ждать недолго",
  "bait-lure":"Её блеск манит ценную рыбу",
  "argos-cloak":"Плащ на зависть Церберу"
};

// The run owns the spendable balance. Only the displayed digits wait for incoming coins.
class ShopBalance {
  constructor(total) {
    this.output=byId("coins");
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
  }

  emptyHandOutside() { return false; }
  floorLabel(item) { return IthacaTrade.prices[item.kind] ? "ПРОДАСТСЯ" : "ПОДОБРАТЬ"; }

  paintDrag() {
    super.paintDrag();
    const d = this.drag;
    d.sell = this.amphora.follow(d.item,this.run.salePrice(d.item),d.x,d.y);
    if (IthacaTrade.baits[d.item.kind]) this.carried.dataset.count = d.sell ? 1 : d.item.count;
    this.cue.hidden = true;
    if (d.id !== undefined) this.panNearEdge(d.x);
  }

  panNearEdge(x) {
    if (this.panFrame) return;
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

function openShop() {
  const run = new IthacaShopRun();
  const initialState = IthacaTrade.snapshot(run);
  const standalone = window.parent === window;
  let port;
  let lastState;
  const coin=byId("wallet").querySelector(".coin"), warning=byId("packing-warning");
  const levels={"fish-eject":.435,"fish-hover":.24,"shop-hover":.27,"shop-buy":.51,"shop-sell":.59,"shop-credit":.52};
  const voices = new Set(), timers = new Set();
  const sound = {
    play(name,delay=0,rate=1) {
      const recording=byId("sfx-"+name);
      if (!recording) return;
      const play=()=>{
        const voice=recording.cloneNode();
        voice.volume=levels[name] ?? .48;
        voice.preservesPitch=false;
        voice.playbackRate=rate;
        voices.add(voice);
        voice.addEventListener("ended",()=>voices.delete(voice),{once:true});
        voice.play().catch(()=>voices.delete(voice));
      };
      if (!delay) { play(); return; }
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
  const stock=byId("stock");
  const baits=Object.entries(IthacaTrade.baits).map(([kind,bait])=>({kind,...bait}));
  const offers=[IthacaTrade.harp, ...baits, argosCloak];
  const buttons=new Map();
  const side=coin.querySelector("img").cloneNode();
  side.className="price-side";
  for (const product of offers) {
    const kind=product.kind, bait=IthacaTrade.baits[kind];
    const button=document.createElement("button");
    button.type="button"; button.className="offer"; button.dataset.kind=kind;
    const img=byId(kind).cloneNode(); img.removeAttribute("id"); img.draggable=false;
    img.className="goods";
    const price=document.createElement("span"); price.className="price";
    const value=document.createElement("span"); value.textContent=product.price;
    price.append(side.cloneNode(),value,coin.cloneNode(true),side.cloneNode());
    const display=document.createElement("span"); display.className="display";
    const note=document.createElement("span"); note.className="shop-note";
    note.textContent=shopHints[kind];
    display.append(img,note);
    button.append(price,display); stock.append(button);
    buttons.set(product,button);
    button.addEventListener("pointerenter",()=>{
      if (run.bag && !view.drag && !run.held && !button.disabled) sound.play("shop-hover",0,.96+Math.random()*.08);
    });
    if (bait) button.addEventListener("pointerdown",e=>{
      if (e.button!==0 || !e.isPrimary || !run.bag || button.dataset.action!=="drag") return;
      e.preventDefault();e.stopPropagation();
      view.liftOffer(kind,e,button);
    });
    button.addEventListener("click",event=>{
      if (!run.bag || run.held || view.drag || run.coins<product.price) return;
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
      } else if (kind===argosCloak.kind) {
        if (!run.buyCloak()) return;
      } else {
        if (!run.buyHarp()) return;
        amphora.particles(img,byId("odysseus"));
      }
      sound.play("shop-buy");
      view.refresh();
      if (stack) view.flyToStack(img,stack);
    });
  }
  function updateMarket() {
    byId("shop").dataset.basket=run.basket;
    warning.hidden=true;
    if (!run.bag || run.coins!==view.balance.total) view.balance.reset(run.coins);
    for (const [product,button] of buttons) {
      const {kind}=product;
      const owned=kind===argosCloak.kind ? run.ownsCloak : run.instrument===kind;
      let action=owned ? "owned" : "buy";
      if (IthacaTrade.baits[kind]) action=run.baitStack(kind) ? "refill" : "drag";
      button.dataset.action=action;
      button.hidden=button.disabled=owned;
      button.classList.toggle("expensive",!owned && run.coins<product.price);
      button.setAttribute("aria-label",product.name+" · цена в драхмах "+product.price+" · "+shopHints[kind]);
    }
    if (run.bag) publishState();
  }
  function publishState() {
    if (!port || run.pending || run.fallen.length || run.held) return;
    const state=IthacaTrade.snapshot(run);
    const serialized=JSON.stringify(state);
    if (serialized===lastState) return;
    lastState=serialized;
    port.postMessage({type:"state",state});
  }
  view.onRefresh=updateMarket;
  view.refresh();

  byId("amphora").addEventListener("click",()=>{
    view.sellHeld();
  });

  const controls=[byId("bag"),stock,amphora.pot,byId("leave"),document.querySelector(".lintel")];

  function leave() {
    try { run.leave(); }
    catch (error) {
      warning.textContent=error.message;
      warning.hidden=false;
      port?.postMessage({type:"close-blocked"});
      return null;
    }
    view.endDrag();
    byId("bag").hidden=true;
    view.refresh();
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
    run.bag=true;
    view.balance.reset(run.coins);
    byId("departure").hidden=true; byId("bag").hidden=false;
    for (const el of controls) el.inert=false;
    byId("shop").dataset.basket=run.basket;
    view.version=undefined;
    view.refresh();
    document.querySelector(".lintel [aria-current]").focus({preventScroll:true});
  }

  function restoreState(state) {
    IthacaTrade.restore(run,state);
    if (run.items.some(item=>item.kind==="common-stingray")) run.basket="leather";
    view.endDrag();
    amphora.reset();
    sound.stop();
  }

  function connect(event) {
    if (event.source!==window.parent || event.data?.type!=="gd:ithaca-shop:connect" || event.ports.length!==1) return;
    window.removeEventListener("message",connect);
    port=event.ports[0];
    port.onmessage=({data})=>{
      if (data?.type==="request-close") { leave(); return; }
      if (data?.type==="viewport") {
        const {width,height}=data;
        if (Number.isFinite(width) && width>0 && Number.isFinite(height) && height>0) {
          view.viewport.style.inlineSize=width+"px";
          view.viewport.style.blockSize=height+"px";
          view.viewport.toggleAttribute("data-panning",width<720 && width<height);
        }
        return;
      }
      if (data?.type!=="open") return;
      if (data.state!==undefined) {
        try { restoreState(data.state); }
        catch { restoreState(initialState);lastState=undefined; }
      }
      enter();
    };
  }

  if (!standalone) {
    window.addEventListener("message",connect);
    window.parent.postMessage({type:"gd:ithaca-shop:ready"},"*");
  }

  byId("leave").addEventListener("click",leave);
  byId("return").addEventListener("click",enter);
  document.addEventListener("keydown",e=>{
    if (!run.bag || e.repeat) return;
    if (e.code==="KeyR") { e.preventDefault();view.rotate(); }
    if (e.code==="Escape") {
      e.preventDefault();
      if (view.drag && !view.drag.fresh) view.cancel();
      else if (run.held && !view.drag) { run.select(null);view.refresh(); }
      else leave();
    }
    if (e.code==="Delete" && e.target.matches(".cell,.fallen-fish") && !view.drag) {
      const item=view.fishAtTarget(e.target);
      if (!item) return;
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
window.addEventListener("load",openShop);
