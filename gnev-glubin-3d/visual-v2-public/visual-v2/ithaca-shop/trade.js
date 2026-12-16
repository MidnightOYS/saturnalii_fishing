"use strict";

const Items = Object.create(null);

function shapeOf(kind, turns = 0) {
  let cells = Items[kind].cells;
  for (let i = 0; i < turns % 4; i++) {
    const bottom = Math.max(...cells.map(([, y]) => y));
    cells = cells.map(([x, y]) => [bottom - y, x]);
  }
  return cells;
}

class BasketRun {
  constructor() {
    this.pending = null;
    this.nextId = 0;
    this.items = this.startingItems();
    this.selected = null;
    this.rotation = 0;
    this.inventoryVersion = 0;
  }

  item(kind, x, y, count = 1) {
    return { id: ++this.nextId, kind, x, y, turns: 0, count };
  }
  get held() {
    if (this.pending && this.selected === this.pending.id) return this.pending;
    return this.items.find(item => item.id === this.selected);
  }
  select(id) {
    this.selected = id;
    this.rotation = this.held?.turns || 0;
    this.inventoryVersion++;
  }
  rotate() {
    if (!this.bag || !this.held || Items[this.held.kind].cells.length === 1) return;
    this.rotation = (this.rotation + 1) % 4;
    this.inventoryVersion++;
  }
  at(x, y, exceptId) {
    return this.items.find(item => item.id !== exceptId && shapeOf(item.kind, item.turns)
      .some(([dx, dy]) => item.x + dx === x && item.y + dy === y));
  }
  get gridWidth() { return 5; }
  get gridHeight() { return 5; }
  fits(item, x, y, turns) {
    return shapeOf(item.kind, turns).every(([dx, dy]) => {
      const col = x + dx, row = y + dy;
      return col >= 0 && col < this.gridWidth && row >= 0 && row < this.gridHeight && !this.at(col, row, item.id);
    });
  }
}


// Artwork positions are measured in the reference basket, whose cells are 93.8 × 80.4.
const IthacaCatches = [
  {"kind":"brown-meagre","name":"Тёмный горбыль","shape":["##","#."],"src":[12,1648,1451,1084],"angle":0,"scale":0.109273904,"centers":[[86.43304,70.26322],[109.61912,80.34536]],"mouth":[0.96,0.339]},
  {"kind":"painted-comber","name":"Каменный окунь-зебра","shape":["###","###"],"src":[12,2744,1702,924],"angle":1,"scale":0.1385425,"centers":[[140.2594,79.757],[94.443,120.1594]],"mouth":[0.974,0.49]},
  {"kind":"red-mullet","name":"Барабуля","shape":["##"],"src":[3250,2744,1839,855],"angle":1,"scale":0.084288222,"centers":[[94.05736,40.14042],[46.95958,80.65736]],"mouth":[0.91,0.598]},
  {"kind":"tub-gurnard","name":"Морской петух","shape":["##","##"],"src":[1475,1648,1469,1071],"angle":12,"scale":0.110725781,"centers":[[94.02599,80.50311],[93.69689,80.62599]],"mouth":[0.961,0.475]},
  {"kind":"pilotfish","name":"Рыба-лоцман","shape":["###"],"src":[12,3796,2145,733],"angle":-1,"scale":0.101325184,"centers":[[140.76466,40.54497],[46.55503,120.66466]],"mouth":[0.981,0.551]},
  {"kind":"john-dory","name":"Солнечник","shape":["##","##"],"src":[2304,12,1254,1254],"angle":5,"scale":0.124735243,"centers":[[94.12848,80.69663],[93.50337,80.72848]],"mouth":[0.89,0.548]},
  {"kind":"mediterranean-moray","name":"Средиземноморская мурена","shape":["#.#","#.#","###"],"src":[3570,12,1345,1169],"angle":0,"scale":0.174107143,"centers":[[140.71749,120.17669],[135.11964,120.6]],"mouth":[0.739,0.19],"facesLeft":true},
  {"kind":"long-snouted-seahorse","name":"Морской конёк","shape":["#","#"],"src":[12,12,759,1624],"angle":0,"scale":0.095104571,"centers":[[46.9,80.35245],[93.84755,40.2]],"mouth":[0.9368,0.3276]},
  {"kind":"european-anglerfish","name":"Европейский удильщик","shape":["###","###"],"src":[2956,1648,1557,1010],"angle":-2,"scale":0.151428841,"centers":[[140.49654,79.35529],[94.84471,120.39654]],"mouth":[0.074,0.536],"facesLeft":true},
  {"kind":"atlantic-lizardfish","name":"Ящероголов","shape":["##.",".##"],"src":[2169,3796,2025,777],"angle":9,"scale":0.111967275,"centers":[[143.58575,81.05477],[101.16647,115.52777]],"mouth":[0.983,0.815]},
  {"kind":"ocean-sunfish","name":"Лунная рыба","shape":["###","###","###"],"src":[992,12,1300,1300],"angle":0,"scale":0.180138568,"centers":[[140.24965,116.81709],[144.48291,120.6]],"mouth":[0.03,0.502],"facesLeft":true},
  {"kind":"common-stingray","name":"Морской кот","shape":["###","###"],"src":[1726,2744,1512,1040],"angle":0,"scale":0.156734694,"centers":[[140.4649,79.53796],[94.66204,120.3649]],"mouth":[0.298,0.683],"facesLeft":true}
];

const catchCell = {w: 93.8, h: 80.4};
const catchAtlas = {w: 5101, h: 4585};

// Rectangular cells require separate centers for 0° and 90°, but only one scale per fish.
// The opposite poses are half-turns about the center of the same footprint.
for (const fish of IthacaCatches) {
  const [[x,y],[rx,ry]] = fish.centers;
  const cols = fish.shape[0].length, rows = fish.shape.length;
  fish.poses = [
    [x,y], [rx,ry],
    [cols*catchCell.w - x, rows*catchCell.h - y],
    [rows*catchCell.w - rx, cols*catchCell.h - ry]
  ].map(([cx,cy]) => [cx, cy, fish.scale]);
}

// A legacy 3×3 catch is proof of the quest, never merchandise. Keep its shape
// above to validate old saves before freeing the occupied cells.
const isMoonFish = item => item.kind === "ocean-sunfish";
function separateMoonFish(items, moonSecured) {
  if (!items.some(isMoonFish)) return {items, moonSecured:moonSecured === true};
  return {items:items.filter(item => !isMoonFish(item)), moonSecured:true};
}

// Shared harbor and shop prices in drachmas. Stock is for the standalone demo only.
const IthacaTrade = (() => {
  const baits = {
    "bait-worm": {name:"Червь", price:2, wait:1, stock:12, effect:"Обычная поклёвка"},
    "bait-fly":  {name:"Мушка", price:4, wait:.7, stock:5, effect:"Ускоряет поклёвку"},
    "bait-lure": {name:"Блесна", price:10, wait:.5, stock:3, effect:"Быстрая поклёвка, чаще крупная рыба"}
  };
  const harp = {kind:"golden-harp", name:"Золотая арфа", price:60, effect:"Пять сердец при вываживании"};
  const prices = {"brown-meagre":12, "painted-comber":16, "red-mullet":10, "tub-gurnard":14,
    "pilotfish":12, "john-dory":14, "mediterranean-moray":18, "long-snouted-seahorse":10,
    "european-anglerfish":14, "atlantic-lizardfish":14, "common-stingray":16};
  for (const fish of IthacaCatches) {
    const cells = fish.shape.flatMap((row,y) => Array.from(row,(mark,x) => mark === "#" ? [x,y] : null).filter(Boolean));
    Items[fish.kind] = {name:fish.name, type:"fish", basketFish:fish, cells, value:prices[fish.kind]};
  }
  for (const [kind,bait] of Object.entries(baits)) {
    const art = {imageId:kind, src:[0,0,256,256], angle:0,
      poses:Array.from({length:4}, () => [catchCell.w/2,catchCell.h/2,.27])};
    Items[kind] = {name:bait.name, type:"bait", cells:[[0,0]], art};
  }

  function art(kind) { return Items[kind].basketFish || Items[kind].art; }

  // This is the location boundary. It only carries settled cargo, never pointer or animation state.
  function snapshot(run) {
    if (run.pending || run.fallen.length || run.held) throw Error("Сначала завершите укладку улова.");
    const {items,moonSecured} = separateMoonFish(run.items,run.moonSecured);
    return {version:1, basket:run.basket, coins:run.coins, instrument:run.instrument,
      activeBait:run.availableBait ?? run.activeBait ?? "bait-worm", nextId:run.nextId, moonSecured, ownsCloak:run.ownsCloak,
      cloakEquipped:run.ownsCloak && run.cloakEquipped, freeWormId:run.freeWormId,
      items:items.map(({id,kind,x,y,turns,count}) => ({id,kind,x,y,turns,count}))};
  }

  function restore(run, state) {
    if (!state || (state.version != null && state.version !== 1) || !Array.isArray(state.items) ||
        !["wicker","leather"].includes(state.basket)) throw Error("Неизвестный формат корзины.");
    const size = state.basket === "leather" ? 6 : 5;
    const coins = state.coins ?? 0, instrument = state.instrument ?? "wooden-harp";
    const activeBait = state.activeBait ?? "bait-worm";
    if (!Number.isSafeInteger(coins) || coins < 0 || !["wooden-harp","golden-harp"].includes(instrument) ||
        !Object.hasOwn(baits,activeBait) || (state.ownsCloak != null && typeof state.ownsCloak !== "boolean")) throw Error("Некорректное снаряжение Одиссея.");
    if (state.items.length > size * size) throw Error("Слишком много предметов в корзине.");
    const ids = new Set(), occupied = new Set();
    const items = state.items.map(({id,kind,x,y,turns=0,count=1}) => {
      if (!Number.isSafeInteger(id) || id<1 || ids.has(id) || !Object.hasOwn(Items,kind) ||
          !Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(turns) || turns<0 || turns>3 ||
          !Number.isSafeInteger(count) || count<1 || (Items[kind].type==="fish" && count!==1)) throw Error("Некорректный предмет в корзине.");
      ids.add(id);
      for (const [dx,dy] of shapeOf(kind,turns)) {
        const col=x+dx, row=y+dy, at=row*size+col;
        if (col<0 || row<0 || col>=size || row>=size || occupied.has(at)) throw Error("Предметы не помещаются в корзине.");
        occupied.add(at);
      }
      return {id,kind,x,y,turns,count};
    });
    const nextId = state.nextId ?? Math.max(0,...ids);
    if (!Number.isSafeInteger(nextId) || nextId < Math.max(0,...ids)) throw Error("Некорректный счётчик предметов.");
    Object.assign(run,separateMoonFish(items,state.moonSecured),{
      coins,instrument,activeBait,nextId,basket:state.basket,ownsCloak:state.ownsCloak ?? false,
      cloakEquipped:state.ownsCloak === true && (state.cloakEquipped === undefined || state.cloakEquipped === true),
      freeWormId:items.find(item => item.kind==="bait-worm" && item.id===state.freeWormId)?.id,
      offer:null,pending:null,fallen:[]});
    run.select(null);
  }
  return {baits,harp,prices,art,snapshot,restore};
})();


// Both locations use the same placement, exchange and held-item rules.
const withIthacaBasket = Base => class extends Base {
  constructor(...args) {
    super(...args);
    this.basket = "wicker";
    this.fallen = [];
    this.coins = 0;
    this.instrument = "wooden-harp";
    this.activeBait = "bait-worm";
  }

  startingItems() {
    return Object.entries(IthacaTrade.baits).map(([kind,bait],i) =>
      this.item(kind,i,4,bait.stock));
  }

  get availableBait() {
    const has = kind => this.items.some(item => item.kind === kind && item.count > 0);
    if (has(this.activeBait)) return this.activeBait;
    return Object.keys(IthacaTrade.baits).find(has) ?? null;
  }

  equipBait(item) {
    if (!this.items.includes(item) || !IthacaTrade.baits[item.kind]) return false;
    this.activeBait = item.kind;
    this.select(null);
    return true;
  }

  get gridWidth() { return this.basket === "leather" ? 6 : super.gridWidth; }
  get gridHeight() { return this.basket === "leather" ? 6 : super.gridHeight; }
  get held() { return super.held ?? this.fallen.find(item => item.id === this.selected); }

  select(id) {
    super.select(id);
    // The old grid pose locates the launch. The hand picks up the pose shown on the floor.
    if (this.fallen.some(item => item.id === id)) this.rotation = 0;
  }

  placementCell(x, y) {
    const shape = shapeOf(this.held.kind, this.rotation);
    const width = Math.max(...shape.map(([col]) => col)) + 1;
    const height = Math.max(...shape.map(([,row]) => row)) + 1;
    return [Math.min(x,this.gridWidth-width), Math.min(y,this.gridHeight-height)];
  }

  placementCells(item, x, y) {
    return shapeOf(item.kind,this.rotation).map(([dx,dy]) => {
      const col = x+dx, row = y+dy;
      const inside = col>=0 && col<this.gridWidth && row>=0 && row<this.gridHeight;
      return {col,row,inside,other:inside && this.at(col,row,item.id)};
    });
  }

  place(x, y, pointerCell) {
    const item = this.held;
    if (!this.bag || !item) return false;
    // Keyboard activation addresses a cell. Pointer drags supply the exact footprint origin.
    if (!pointerCell) {
      pointerCell = [x,y];
      [x,y] = this.placementCell(x,y);
    }
    const cells = this.placementCells(item,x,y);
    if (cells.some(cell => !cell.inside)) return false;
    const displaced = new Set(cells.map(cell => cell.other).filter(Boolean));
    const stack = cells[0].other;
    if (IthacaTrade.baits[item.kind] && stack?.kind === item.kind) {
      stack.count += item.count;
      this.items = this.items.filter(other => other !== item);
      this.fallen = this.fallen.filter(other => other !== item);
      if (this.pending === item) this.pending = null;
      this.select(this.pending?.id ?? null);
      return true;
    }
    const underPointer = this.at(...pointerCell,item.id);
    const next = displaced.size === 1 ? displaced.values().next().value :
      displaced.has(underPointer) ? underPointer : null;
    this.items = this.items.filter(other => !displaced.has(other));
    this.fallen = this.fallen.filter(other => other !== item);
    const falling = [...displaced].filter(other => other !== next);
    this.fallen.push(...falling);
    if (!this.items.includes(item)) this.items.push(item);
    Object.assign(item,{x:Math.max(0,x),y:Math.max(0,y),turns:this.rotation});
    this.pending = next ?? null;
    this.select(this.pending?.id ?? null);
    falling.forEach((_,i) => this.onFishEjected?.(i*.028));
    return true;
  }

  discard() {
    const item = this.held;
    if (!this.bag || !item || item.id===this.freeWormId) return;
    this.items = this.items.filter(other => other !== item);
    this.fallen = this.fallen.filter(other => other !== item);
    if (item === this.pending) this.pending = null;
    this.select(this.pending?.id ?? null);
  }

  freeSpaceFor(item) {
    for (let turn=0; turn<4; turn++) {
      const turns = (this.rotation+turn)%4;
      if (this.items.includes(item) && this.fits(item,item.x,item.y,turns)) {
        return {x:item.x,y:item.y,turns};
      }
      for (let y=0; y<this.gridHeight; y++) for (let x=0; x<this.gridWidth; x++) {
        if (this.fits(item,x,y,turns)) return {x,y,turns};
      }
    }
    return null;
  }
};

const argosCloak = {kind:"argos-cloak", name:"Плащ Аргоса", price:36, effect:"Костюм для Аргоса"};
// Manual sale only. Bait left on the floor is still returned on departure.
const baitResale = Object.freeze({"bait-worm":1, "bait-fly":2, "bait-lure":5});

const basketTrade = Object.freeze({kind:"common-stingray", price:2});

class IthacaShopRun extends withIthacaBasket(BasketRun) {
  constructor() {
    super();
    this.coins = 24;
    this.bag = true;
    this.ownsCloak = false;
    this.cloakEquipped = false;
    this.items.push(this.item("red-mullet",0,0), this.item("brown-meagre",2,0),
      this.item("long-snouted-seahorse",4,0), this.item("pilotfish",0,2), this.item("john-dory",3,2));
  }

  get held() { return this.offer || super.held; }

  get basketPayment() {
    return this.items.filter(item => item.kind===basketTrade.kind).slice(0,basketTrade.price);
  }

  upgradeBasket() {
    if (!this.bag || this.held || this.pending || this.fallen.length || this.basket!=="wicker") return false;
    const payment=this.basketPayment;
    if (payment.length!==basketTrade.price) return false;
    this.items=this.items.filter(item=>!payment.includes(item));
    this.basket="leather";
    this.inventoryVersion++;
    return true;
  }

  baitStack(kind) {
    return this.items.find(item => item.kind === kind && item.count > 0);
  }

  // Only a visit to the shop can supply the next free cast. No loose cargo counts as empty.
  get canTakeFreeWorm() {
    return this.bag && !this.held && !this.pending && !this.fallen.length && !this.items.length &&
      this.coins < IthacaTrade.baits["bait-worm"].price;
  }

  takeFreeWorm() {
    if (!this.canTakeFreeWorm) return null;
    const worm = this.item("bait-worm",0,this.gridHeight-1);
    this.items.push(worm);
    this.freeWormId = worm.id;
    this.activeBait = worm.kind;
    this.inventoryVersion++;
    return worm;
  }

  refill(kind) {
    const bait = IthacaTrade.baits[kind], stack = this.baitStack(kind);
    if (!this.bag || this.held || !bait || !stack || this.coins < bait.price) return null;
    stack.count++;
    this.coins -= bait.price;
    this.inventoryVersion++;
    return stack;
  }

  takeOffer(kind) {
    const bait = IthacaTrade.baits[kind];
    if (!this.bag || this.held || !bait || this.baitStack(kind) || this.coins < bait.price) return null;
    this.offer = this.item(kind,null,null);
    this.rotation = 0;
    return this.offer;
  }

  buyAt(x,y,cell) {
    const item = this.offer;
    if (!item || this.baitStack(item.kind) || this.coins < IthacaTrade.baits[item.kind].price ||
        this.placementCells(item,x,y).some(part => !part.inside)) return false;
    this.offer = null;
    this.pending = item;
    this.select(item.id);
    this.place(x,y,cell);
    this.coins -= IthacaTrade.baits[item.kind].price;
    return true;
  }

  buyCloak() {
    if (!this.bag || this.held || this.pending || this.fallen.length || this.ownsCloak || this.coins < argosCloak.price) return false;
    this.ownsCloak = this.cloakEquipped = true;
    this.coins -= argosCloak.price;
    this.inventoryVersion++;
    return true;
  }

  toggleCloak() {
    if (!this.bag || this.held || this.pending || this.fallen.length || !this.ownsCloak) return false;
    this.cloakEquipped = !this.cloakEquipped;
    this.inventoryVersion++;
    return true;
  }

  buyHarp() {
    const harp = IthacaTrade.harp;
    if (!this.bag || this.held || this.instrument === harp.kind || this.coins < harp.price) return false;
    this.instrument = harp.kind;
    this.coins -= harp.price;
    this.inventoryVersion++;
    return true;
  }

  place(x,y,pointerCell) {
    if (!super.place(x,y,pointerCell)) return false;
    // The displaced piece under the pointer stays in hand. Settle the rest
    // before showing the sale, so leaving during the animation keeps the coins.
    const {items,moonSecured} = separateMoonFish(this.fallen,this.moonSecured);
    this.moonSecured = moonSecured;
    const sold = items.filter(item => item.id!==this.freeWormId);
    this.fallen = items.filter(item => item.id===this.freeWormId);
    if (sold.length) {
      for (const item of sold)
        this.coins += (baitResale[item.kind] ?? IthacaTrade.prices[item.kind]) * item.count;
      if (sold.some(item => item.kind===this.activeBait)) this.activeBait=this.availableBait;
      this.onFloorSale?.(sold);
    }
    return true;
  }

  salePrice(item) {
    if (!this.bag || !item || !(this.items.includes(item) || this.fallen.includes(item) || this.pending === item)) return 0;
    if (item.id===this.freeWormId && item.count===1) return 0;
    return baitResale[item.kind] ?? IthacaTrade.prices[item.kind] ?? 0;
  }

  sell(item) {
    const value = this.salePrice(item);
    if (!value) return 0;
    if (IthacaTrade.baits[item.kind] && item.count > 1) {
      item.count--;
    } else {
      this.items = this.items.filter(other => other !== item);
      this.fallen = this.fallen.filter(other => other !== item);
      if (this.pending === item) this.pending = null;
      if (this.activeBait === item.kind) this.activeBait = this.availableBait;
    }
    this.select(this.pending?.id ?? null);
    this.coins += value;
    return value;
  }

  // Settle all loose cargo together. A failed exit keeps the live hand, floor and purse intact.
  leave() {
    if (!this.bag) return {count:0,coins:0};
    const hand = this.offer ? null : this.held;
    const loose = [...new Set([hand,...this.fallen,this.pending].filter(Boolean))];
    const cargo = separateMoonFish(loose,this.moonSecured);
    const plan = Object.create(this);
    plan.items = this.items.map(item => ({...item}));
    let count = 0, coins = 0;
    for (const item of cargo.items) {
      if (plan.items.some(stored => stored.id === item.id)) continue;
      const bait = IthacaTrade.baits[item.kind];
      if (bait) {
        const stack = plan.items.find(stored => stored.kind === item.kind);
        if (stack) { stack.count += item.count; continue; }
      }
      if (bait || item === hand) {
        const spot = plan.freeSpaceFor(item);
        if (spot) { plan.items.push({...item,...spot}); continue; }
        if (bait) throw Error("Освободи клетку для наживки перед уходом");
      }
      count++;
      coins += IthacaTrade.prices[item.kind];
    }
    Object.assign(this,separateMoonFish(plan.items,cargo.moonSecured));
    this.coins += coins;
    this.offer = this.pending = null;
    this.fallen = [];
    this.bag = false;
    this.select(null);
    return {count,coins};
  }
}

function chooseFishingBasket(run, basket) {
  if (basket === run.basket) return true;
  if (basket === "leather") {
    run.basket = basket;
    return true;
  }
  if (basket !== "wicker") return false;
  const size = 5;
  let occupied = 0;
  let cellCount = 0;
  const displaced = [];
  for (const item of run.items) {
    const shape = shapeOf(item.kind, item.turns);
    cellCount += shape.length;
    if (cellCount > size * size) return false;
    const lastX = size - 1 - Math.max(...shape.map(([x]) => x));
    const lastY = size - 1 - Math.max(...shape.map(([, y]) => y));
    const maskAt = (x, y) => shape.reduce((bits, [dx, dy]) => bits | (1 << ((y + dy) * size + x + dx)), 0);
    if (item.x <= lastX && item.y <= lastY) occupied |= maskAt(item.x, item.y);
    else {
      const options = [];
      for (let y = 0; y <= lastY; y++) for (let x = 0; x <= lastX; x++) {
        options.push({x, y, mask: maskAt(x, y), distance: Math.abs(item.x - x) + Math.abs(item.y - y)});
      }
      options.sort((a, b) => a.distance - b.distance);
      displaced.push({item, options, area: shape.length});
    }
  }
  displaced.sort((a, b) => b.area - a.area);
  function fit(index, used) {
    if (index === displaced.length) return true;
    const {item, options} = displaced[index];
    for (const {x, y, mask} of options) {
      if (!(mask & used) && fit(index + 1, used | mask)) {
        Object.assign(item, {x, y});
        return true;
      }
    }
    return false;
  }
  if (!fit(0, occupied)) return false;
  run.basket = basket;
  return true;
}

function fillFishingBasket(run) {
  const w = run.gridWidth, h = run.gridHeight;
  const choices = Array.from({length: w * h}, () => []);
  for (const kind of Object.keys(IthacaTrade.prices)) for (let turns = 0; turns < 4; turns++) {
    const shape = shapeOf(kind, turns);
    const width = Math.max(...shape.map(([x]) => x)) + 1;
    const height = Math.max(...shape.map(([, y]) => y)) + 1;
    const offsets = shape.map(([x, y]) => y * w + x);
    const mask = offsets.reduce((bits, i) => bits | (1n << BigInt(i)), 0n);
    for (let y = 0; y <= h - height; y++) for (let x = 0; x <= w - width; x++) {
      const origin = y * w + x;
      choices[origin + Math.min(...offsets)].push({kind, x, y, turns, mask: mask << BigInt(origin)});
    }
  }
  const previous = run.at(0, 0)?.kind;
  choices[0] = choices[0].filter(option => option.kind !== previous);
  const layout = [], deadEnds = new Set(), full = (1n << BigInt(w * h)) - 1n;
  function tile(used) {
    if (used === full) return true;
    if (deadEnds.has(used)) return false;
    let first = 0;
    while (used & (1n << BigInt(first))) first++;
    const options = choices[first], offset = Math.floor(Math.random() * options.length);
    for (let i = 0; i < options.length; i++) {
      const option = options[(i + offset) % options.length];
      if (option.mask & used) continue;
      layout.push(option);
      if (tile(used | option.mask)) return true;
      layout.pop();
    }
    deadEnds.add(used);
    return false;
  }
  const bait = run.items.filter(item => Object.hasOwn(IthacaTrade.baits, item.kind));
  const used = bait.reduce((mask, _, i) => mask | (1n << BigInt(w * h - 1 - i)), 0n);
  if (!tile(used)) return false;
  run.items = layout.map(({kind, x, y, turns}) => Object.assign(run.item(kind, x, y), {turns}));
  bait.forEach((item, i) => {
    const cell = w * h - 1 - i;
    run.items.push(Object.assign(item, {x: cell % w, y: Math.floor(cell / w), turns: 0}));
  });
  return true;
}

// The harbor and the sandboxed shop load the same catalog and basket rules.
globalThis.VisualV2IthacaInventory = Object.freeze({
  baits: IthacaTrade.baits,
  items: Items,
  atlas: catchAtlas,
  art: IthacaTrade.art,
  shapeOf,
  snapshot: IthacaTrade.snapshot,
  restore: IthacaTrade.restore,
  // Run the same geometry and catalogue validation without creating a demo basket.
  accepts(state) {
    try { IthacaTrade.restore({ select() {} },state); return true; }
    catch { return false; }
  },
  createRun: () => new IthacaShopRun(),
  chooseBasket: chooseFishingBasket,
  fillBasket: fillFishingBasket,
});
