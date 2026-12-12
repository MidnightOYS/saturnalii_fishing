import { readShopState, type ShopItem, type ShopState } from '../ithaca-shop/contract';

export const ITHACA_SAVE_KEY = 'gd.visual-v2.ithaca-shop.v1';

export type BaitKind = ShopState['activeBait'];
type BasketRun = {
  items: ShopItem[];
  activeBait: BaitKind;
  availableBait: BaitKind | null;
};

interface TradeModel {
  items: Record<string, { basketFish?: { name: string } } | undefined>;
  snapshot(run: BasketRun): ShopState;
  restore(run: BasketRun, raw: ShopState): void;
  createRun(): BasketRun;
  chooseBasket(run: BasketRun, basket: ShopState['basket']): boolean;
  fillBasket(run: BasketRun): boolean;
}

let memorySave: ShopState | undefined;
let storageAvailable = true;

export function readIthacaSave(): ShopState | undefined {
  if (storageAvailable) {
    try { memorySave = readShopState(JSON.parse(localStorage.getItem(ITHACA_SAVE_KEY) ?? 'null')); }
    catch { /* Continue with the last in-memory save. */ }
  }
  return memorySave && structuredClone(memorySave);
}

export function writeIthacaSave(raw: unknown) {
  const state = readShopState(raw);
  if (!state) return 'invalid';
  memorySave = state;
  try {
    localStorage.setItem(ITHACA_SAVE_KEY, JSON.stringify(state));
    storageAvailable = true;
    return 'saved';
  } catch {
    storageAvailable = false;
    return 'memory';
  }
}

export type FishingInventory = ReturnType<typeof createFishingInventory>;

function createFishingInventory(model: TradeModel) {
  function readBasket() {
    const saved = readIthacaSave();
    const basket = model.createRun();
    if (saved) {
      try { model.restore(basket, saved); }
      catch { /* The same starter basket is used if the shop rejects a damaged save. */ }
    }
    return basket;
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
    getState, equipBait, chooseBasket, fillBasket,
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
    script.src = new URL('ithaca-shop/trade.js', assetRoot).href;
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
