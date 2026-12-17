import { voyageStorageKey } from './voyage-storage';
import { readShopState, type ShopItem, type ShopState } from '../ithaca-shop/contract';

export const ITHACA_SAVE_KEY = voyageStorageKey('gd.visual-v2.ithaca-shop.v1');

export interface HarborCheckpoint {
  x: number;
  y: number;
  time: number;
  /** Absent on legacy saves. Zero keeps the harbor at dawn. */
  firstCasts?: number;
  /** First night on the fishing deck in either bay. Nights elsewhere do not count. */
  nightSeen?: boolean;
}

export function readFirstCasts(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 7
    ? value : undefined;
}

export type BaitKind = ShopState['activeBait'];
type BasketRun = {
  items: ShopItem[];
  activeBait: BaitKind;
  availableBait: BaitKind | null;
};

interface TradeModel {
  baits: Record<BaitKind, { price: number }>;
  items: Record<string, { name: string; basketFish?: { name: string } } | undefined>;
  shapeOf(kind: string, turns: number): [number, number][];
  snapshot(run: BasketRun): ShopState;
  restore(run: BasketRun, raw: ShopState): void;
  createRun(): BasketRun;
  chooseBasket(run: BasketRun, basket: ShopState['basket']): boolean;
  fillBasket(run: BasketRun): boolean;
}

type IthacaSave = ShopState & { checkpoint?: HarborCheckpoint };
let memorySave: IthacaSave | undefined;
let storageAvailable = true;
let damaged = false;
export function damagedSave() { return damaged; }

function rejectSave(source: string) {
  damaged = true;
  memorySave = undefined;
  try {
    const prefix = ITHACA_SAVE_KEY + '.recovery.';
    // Never overwrite an earlier recovery copy, even on a later failed run.
    if (!Object.keys(localStorage).some(key => key.startsWith(prefix) && localStorage.getItem(key) === source)) {
      let index = 1;
      while (localStorage.getItem(prefix + index) !== null) index++;
      localStorage.setItem(prefix + index, source);
    }
  } catch {
    // Preserve the damaged original if a backup cannot be written.
    storageAvailable = false;
  }
  return undefined;
}

function readSave() {
  if (storageAvailable) {
    try {
      const source = localStorage.getItem(ITHACA_SAVE_KEY);
      let raw;
      try { raw = source === null ? null : JSON.parse(source); }
      catch { return rejectSave(source!); }
      const state = readShopState(raw);
      if (source !== null && !state) return rejectSave(source);
      damaged = false;
      if (!state) memorySave = undefined;
      else {
        const checkpoint = raw.checkpoint;
        memorySave = checkpoint && [checkpoint.x, checkpoint.y, checkpoint.time].every(Number.isFinite)
          && checkpoint.x >= 0 && checkpoint.y >= 0 && checkpoint.time >= 0
          ? { ...state, checkpoint: {
            x: checkpoint.x, y: checkpoint.y, time: checkpoint.time, firstCasts: readFirstCasts(checkpoint.firstCasts),
            nightSeen: checkpoint.nightSeen === true,
          } }
          : state;
      }
    } catch { /* Continue with the last in-memory save. */ }
  }
  return memorySave;
}

const voyageListeners = new Set<(state?: ShopState) => void>();

/** A fatal attack ends this voyage even if the player reloads before restarting. */
export function clearDefeatedVoyage() {
  memorySave = undefined;
  damaged = false;
  try { localStorage.removeItem(ITHACA_SAVE_KEY); }
  catch { storageAvailable = false; }
  for (const sync of voyageListeners) sync();
}

/** One initial update and real equipment or goal changes only; no storage reads in the render loop. */
export function watchVoyage(apply: (equipped: boolean) => void, showMoon: (caught: boolean) => void) {
  let previousMoon: boolean | undefined;
  let previous: boolean | undefined;
  function sync(state?: ShopState) {
    const caught = state?.moonSecured === true;
    if (caught !== previousMoon) {
      previousMoon = caught;
      showMoon(caught);
    }
    const equipped = state?.ownsCloak === true && state.cloakEquipped === true;
    if (equipped === previous) return;
    previous = equipped;
    apply(equipped);
  }
  function onStorage(event: StorageEvent) {
    if (event.key === ITHACA_SAVE_KEY || event.key === null) sync(readIthacaSave());
  }
  sync(readIthacaSave());
  voyageListeners.add(sync);
  window.addEventListener('storage', onStorage);
  return () => {
    voyageListeners.delete(sync);
    window.removeEventListener('storage', onStorage);
  };
}

function writeSave(state: ShopState, checkpoint?: HarborCheckpoint) {
  memorySave = { ...state, checkpoint };
  damaged = false;
  if (storageAvailable) {
    try { localStorage.setItem(ITHACA_SAVE_KEY, JSON.stringify(memorySave)); }
    catch { storageAvailable = false; }
  }
  for (const sync of voyageListeners) sync(state);
  return storageAvailable ? 'saved' : 'memory';
}

export function readIthacaSave(): ShopState | undefined {
  return readShopState(readSave());
}

export function readHarborCheckpoint() {
  return readSave()?.checkpoint;
}

export function writeIthacaSave(raw: unknown, checkpoint = readHarborCheckpoint()) {
  const state = readShopState(raw);
  if (!state || damaged) return 'invalid';
  // A stale frame must not undo the catch. Only startRun writes a fresh voyage.
  state.moonSecured ||= memorySave?.moonSecured === true;
  return writeSave(state, checkpoint);
}

export function saveHarborCheckpoint(checkpoint: HarborCheckpoint) {
  const state = readIthacaSave();
  if (state) writeSave(state, checkpoint);
}

export type FishingInventory = ReturnType<typeof createFishingInventory>;

function createFishingInventory(model: TradeModel) {
  function readBasket() {
    const saved = readIthacaSave();
    const basket = model.createRun();
    model.restore(basket, saved ?? {
      version: 1, basket: 'wicker', coins: 0, instrument: 'wooden-harp', activeBait: 'bait-worm',
      nextId: 0, moonSecured: false, ownsCloak: false, items: [],
    });
    return basket;
  }

  function startRun(checkpoint: HarborCheckpoint) {
    // The standalone shop has a demo inventory. A real voyage always starts empty except for bait.
    writeSave({
      version: 1, basket: 'wicker', coins: 0, instrument: 'wooden-harp', activeBait: 'bait-worm',
      nextId: 1, moonSecured: false, ownsCloak: false,
      items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 9 }],
    }, checkpoint);
  }

  function getState() {
    return model.snapshot(readBasket());
  }

  function equipBait(kind: BaitKind) {
    const basket = readBasket();
    if (!basket.items.some(item => item.kind === kind)) return false;
    basket.activeBait = kind;
    writeIthacaSave(model.snapshot(basket));
    return true;
  }

  function chooseBasket(kind: ShopState['basket']) {
    const basket = readBasket();
    if (!model.chooseBasket(basket, kind)) return false;
    writeIthacaSave(model.snapshot(basket));
    return true;
  }

  function fillBasket() {
    const basket = readBasket();
    if (!model.fillBasket(basket)) return false;
    writeIthacaSave(model.snapshot(basket));
    return true;
  }

  return {
    getState, equipBait, chooseBasket, fillBasket, startRun,
    wormPrice: model.baits['bait-worm'].price,
    itemName: (kind: string) => model.items[kind]?.name,
    itemShape: (kind: string, turns: number) => model.items[kind] ? model.shapeOf(kind, turns) : [],
    availableBait: () => readBasket().availableBait,
    fish: (kind: string) => model.items[kind]?.basketFish,
  };
}

let loadingInventory: Promise<FishingInventory> | undefined;

/** Load the catalog as a classic script so it also works in the shop's opaque-origin iframe. */
export function loadFishingInventory(assetRoot: URL) {
  loadingInventory ??= new Promise<FishingInventory>((resolve, reject) => {
    const host = globalThis as typeof globalThis & { VisualV2IthacaInventory?: TradeModel };
    if (host.VisualV2IthacaInventory) {
      resolve(createFishingInventory(host.VisualV2IthacaInventory));
      return;
    }
    const script = document.createElement('script');
    script.src = new URL('ithaca-shop/trade.js?v=moon-1', assetRoot).href;
    script.onload = () => {
      if (host.VisualV2IthacaInventory) resolve(createFishingInventory(host.VisualV2IthacaInventory));
      else reject(new Error('Каталог корзины недоступен.'));
    };
    script.onerror = () => reject(new Error('Каталог корзины не загрузился.'));
    document.head.append(script);
  }).catch((error: unknown) => {
    loadingInventory = undefined;
    throw error;
  });
  return loadingInventory;
}
