import type { SceneControls } from '../pause-menu';
import type { PhaseBlend } from '../day-cycle';

export type ShopState = {
  version: 1;
  basket: 'wicker' | 'leather';
  coins: number;
  instrument: 'wooden-harp' | 'golden-harp';
  activeBait: 'bait-worm' | 'bait-fly' | 'bait-lure';
  nextId: number;
  freeWormId?: number;
  moonSecured: boolean;
  ownsCloak: boolean;
  /** Older saves record the purchase only; an owned cloak starts equipped. */
  cloakEquipped?: boolean;
  items: ShopItem[];
};

export type ShopItem = {
  id: number;
  kind: string;
  x: number;
  y: number;
  turns: number;
  count: number;
};

export type ShopCommand =
  | { type: 'open'; state?: ShopState; time: PhaseBlend }
  | { type: 'time'; time: PhaseBlend }
  | { type: 'viewport'; width: number; height: number }
  | { type: 'controls'; value: SceneControls }
  | { type: 'prepare'; background: boolean }
  | { type: 'throttle'; wait: boolean }
  | { type: 'focus' | 'covered' | 'leave' };

function isInteger(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function readShopState(value: unknown): ShopState | undefined {
  if (!value || typeof value !== 'object') return;
  const { version, basket, coins, instrument, activeBait, nextId, freeWormId, moonSecured, ownsCloak, cloakEquipped, items } =
    value as Partial<Record<keyof ShopState, unknown>>;
  if (version !== 1 || (basket !== 'wicker' && basket !== 'leather') || !isInteger(coins, 0)
    || (instrument !== 'wooden-harp' && instrument !== 'golden-harp')
    || (activeBait !== 'bait-worm' && activeBait !== 'bait-fly' && activeBait !== 'bait-lure')
    || !isInteger(nextId, 0) || !Array.isArray(items)) return;

  const catalog = (globalThis as typeof globalThis & {
    VisualV2IthacaInventory?: { accepts(value: unknown): boolean };
  }).VisualV2IthacaInventory;
  if (catalog && !catalog.accepts(value)) return;
  const cells = basket === 'leather' ? 6 : 5;
  if (items.length > cells * cells) return;
  const ids = new Set<number>();
  const inventory: ShopItem[] = [];
  let secured = moonSecured === true;
  for (const item of items) {
    if (!item || typeof item !== 'object') return;
    const { id, kind, x, y, turns, count } = item as Partial<Record<keyof ShopItem, unknown>>;
    if (!isInteger(id, 1, nextId) || ids.has(id) || typeof kind !== 'string' || !/^[a-z-]{1,32}$/.test(kind)
      || !isInteger(x, 0, cells - 1) || !isInteger(y, 0, cells - 1)
      || !isInteger(turns, 0, 3) || !isInteger(count, 1)) return;
    ids.add(id);
    // Legacy baskets are validated before converting the catch into voyage progress.
    if (kind === 'ocean-sunfish') secured = true;
    else inventory.push({ id, kind, x, y, turns, count });
  }
  return { version, basket, coins, instrument, activeBait, nextId, moonSecured: secured,
    freeWormId: isInteger(freeWormId, 1, nextId) && inventory.some(item =>
      item.id === freeWormId && item.kind === 'bait-worm') ? freeWormId : undefined,
    ownsCloak: ownsCloak === true,
    cloakEquipped: ownsCloak === true && (cloakEquipped === undefined || cloakEquipped === true),
    items: inventory };
}
