import type { ScenePreload } from '../scene-preload';
import type { MenuBridge } from '../pause-menu';
import type { Point } from '../navigation';
import type { Phase, PhaseBlend } from '../day-cycle';
import { harborFishingSpots, fishingSpotAt, type FishingSpot } from '../fishing-spots/locations';
import type { SceneTransition } from '../scene-transition';
import { FISHING_CATCH_CHARTS } from './charts';
import { loadFishingInventory, readHarborCheckpoint, type FishingInventory } from './inventory-state';
import { mountAcousticPrototype, type AcousticPrototypeMode, type AcousticPrototypeOptions } from './prototype-host';
import type { mountAcousticFishingSettings } from './settings';

type Options = {
  preload: ScenePreload;
  host: HTMLElement;
  bridge: MenuBridge;
  assetRoot: URL;
  width: number;
  height: number;
  settings: ReturnType<typeof mountAcousticFishingSettings>;
  transition: SceneTransition;
  getTime: () => PhaseBlend;
  onBegin: (playtest: boolean) => void;
  onState: NonNullable<AcousticPrototypeOptions['onState']>;
  onDeath: () => void;
};

export function mountHarborFishing({ preload, host, bridge, assetRoot, width, height, settings, transition, getTime, onBegin, onDeath, onState }: Options) {
  const button = host.querySelector<HTMLButtonElement>('#fishing-cast')!;
  const hint = host.querySelector<HTMLParagraphElement>('#fishing-cast-hint')!;
  const scene = mountAcousticPrototype(assetRoot, transition, bridge);
  const spots = harborFishingSpots(width, height);
  let inventory: FishingInventory | undefined;
  let loadFailed = false;
  let loading = false;
  let atSpot: FishingSpot | undefined;
  let retryAt: FishingSpot | undefined;
  let phase: Phase = 'day';
  let blocked = true;
  let viewDirty = true;

  function load() {
    if (loading || inventory) return;
    loading = true;
    loadFailed = false;
    viewDirty = true;
    void loadFishingInventory(assetRoot).then(loaded => {
      inventory = loaded;
      settings.syncEquipment();
    }).catch(() => { loadFailed = true; }).finally(() => {
      loading = false;
      viewDirty = true;
    });
  }
  load();

  function moonUnavailable() {
    const { track, moonAtNight } = settings.value;
    return moonAtNight && phase !== 'night' && FISHING_CATCH_CHARTS.find(chart => chart.id === track)?.fish === 'ocean-sunfish';
  }

  function noBaitHint(basket: FishingInventory) {
    const { items, coins } = basket.getState();
    return !items.length && coins < basket.wormPrice
      ? 'В лавке можно бесплатно взять одного червя.' : 'Нет наживки. Пополни запас в лавке.';
  }

  function refresh() {
    viewDirty = false;
    button.setAttribute('aria-expanded', String(scene.open));
    host.hidden = blocked || scene.open || !atSpot;
    if (host.hidden) return;
    const message = loadFailed ? 'Не удалось загрузить корзину.'
      : !inventory ? 'Загружаем корзину…'
      : !inventory.availableBait() ? noBaitHint(inventory)
      : moonUnavailable() ? 'Лунная рыба клюёт только ночью.'
      : '';
    button.disabled = !!message && !loadFailed;
    const retry = loadFailed || (!message && retryAt && retryAt === atSpot);
    const label = retry ? 'Повторить загрузку' : 'Начать рыбалку';
    button.querySelector('span')!.textContent = label.toUpperCase();
    button.setAttribute('aria-label', label);
    hint.hidden = !message;
    if (hint.textContent !== message) hint.textContent = message;
  }

  function enter(mode: AcousticPrototypeMode, chartId?: string) {
    if (!inventory || scene.open) return false;
    const live = mode === 'deck';
    if (live && (!atSpot || blocked || !settings.value.liveSpots || moonUnavailable() || !inventory.availableBait())) return false;
    const checkpoint = live ? readHarborCheckpoint() : undefined;
    const opened = scene.start({
      mode,
      state: inventory.getState(),
      getTime,
      location: atSpot?.location ?? 'trident',
      firstDay: live && !checkpoint?.nightSeen && import.meta.env.VITE_STUDIO !== '1',
      settings: live ? {
        ...settings.value, firstCasts: checkpoint?.firstCasts, nightSeen: checkpoint?.nightSeen, wormPrice: inventory.wormPrice,
      } : settings.value,
      chartId,
      onState: live ? onState : undefined,
      onDeath: live ? onDeath : undefined,
      onClose(failed) {
        retryAt = failed && live ? atSpot : undefined;
        settings.syncEquipment();
        refresh();
        if (live) (host.hidden || button.disabled ? host.parentElement : button)?.focus({ preventScroll: true });
      },
    });
    if (opened) onBegin(!live);
    refresh();
    return opened;
  }

  function boardBoat() {
    if (loadFailed) { load(); return; }
    enter('deck', settings.value.track || undefined);
  }

  button.setAttribute('aria-controls', 'acoustic-prototype-dialog');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', boardBoat);
  for (const event of ['pointerdown', 'pointerup', 'pointercancel', 'click']) {
    host.addEventListener(event, e => e.stopPropagation());
  }
  window.addEventListener('storage', () => { viewDirty = true; settings.syncEquipment(); });

  return {
    spots,
    get activeSpot() { return host.hidden ? undefined : atSpot; },
    get open() { return scene.open; },
    get visible() { return scene.visible; },
    get nightPending() { return scene.nightPending; },
    update(position: Point, mapPhase: Phase, inputBlocked: boolean) {
      // Approach distance is only a preload hint, never a gameplay trigger.
      if (!inputBlocked && settings.value.liveSpots) {
        const near = fishingSpotAt(position, spots, width, height, settings.value.harbor.spotReach * 1.65);
        preload.approach(near?.location);
      }
      const inReach = settings.value.liveSpots
        ? fishingSpotAt(position, spots, width, height, settings.value.harbor.spotReach)
        : undefined;
      if (!viewDirty && atSpot === inReach && phase === mapPhase && blocked === inputBlocked) return;
      if (inReach !== retryAt) retryAt = undefined;
      atSpot = inReach;
      phase = mapPhase;
      if (blocked && !inputBlocked) settings.syncEquipment();
      blocked = inputBlocked;
      refresh();
    },
    updateTime: scene.updateTime,
    setControls: scene.setControls,
    leave: scene.leave,
    preview: (track: string) => enter('preview', track),
    practice: (track: string) => enter('practice', track),
    get inventory() { return inventory; },
  };
}
