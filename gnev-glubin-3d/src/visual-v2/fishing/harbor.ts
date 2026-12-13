import type { Point } from '../navigation';
import type { Phase } from '../day-cycle';
import { harborFishingSpots, isAtFishingSpot } from '../fishing-spots/locations';
import { FISHING_CATCH_CHARTS } from './charts';
import { loadFishingInventory, writeIthacaSave, type FishingInventory } from './inventory-state';
import { mountAcousticPrototype, type AcousticPrototypeMode } from './prototype-host';
import type { mountAcousticFishingSettings } from './settings';

type Options = {
  host: HTMLElement;
  assetRoot: URL;
  width: number;
  height: number;
  settings: ReturnType<typeof mountAcousticFishingSettings>;
  onBegin: (playtest: boolean) => void;
};

export function mountHarborFishing({ host, assetRoot, width, height, settings, onBegin }: Options) {
  const button = host.querySelector<HTMLButtonElement>('#fishing-cast')!;
  const hint = host.querySelector<HTMLParagraphElement>('#fishing-cast-hint')!;
  const scene = mountAcousticPrototype(assetRoot);
  const spots = harborFishingSpots(width, height);
  let inventory: FishingInventory | undefined;
  let loadFailed = false;
  let loading = false;
  let atSpot = false;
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

  function refresh() {
    viewDirty = false;
    button.setAttribute('aria-expanded', String(scene.open));
    host.hidden = blocked || scene.open || !atSpot;
    if (host.hidden) return;
    const message = loadFailed ? 'Не удалось загрузить корзину.'
      : !inventory ? 'Загружаем корзину…'
      : !inventory.availableBait() ? 'Нет наживки. Пополни запас в лавке.'
      : moonUnavailable() ? 'Лунная рыба клюёт только ночью.'
      : '';
    button.disabled = !!message && !loadFailed;
    button.firstChild!.nodeValue = loadFailed ? 'Повторить загрузку ' : 'Начать рыбалку ';
    hint.hidden = !message;
    if (hint.textContent !== message) hint.textContent = message;
  }

  function enter(mode: AcousticPrototypeMode, chartId?: string) {
    if (!inventory || scene.open) return false;
    const live = mode === 'deck';
    if (live && (!atSpot || blocked || !settings.value.liveSpots || moonUnavailable() || !inventory.availableBait())) return false;
    onBegin(!live);
    const opened = scene.start({
      mode,
      state: inventory.getState(),
      phase,
      settings: settings.value,
      chartId,
      onState: live ? writeIthacaSave : undefined,
      onClose() {
        settings.syncEquipment();
        refresh();
        if (live) (host.hidden || button.disabled ? host.parentElement : button)?.focus({ preventScroll: true });
      },
    });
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
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.code !== 'Space' || event.repeat || event.ctrlKey || event.metaKey || event.altKey
        || host.hidden || button.disabled || (event.target instanceof HTMLElement && event.target.closest('button, input, select, textarea, a, [contenteditable], [role="tab"]'))) return;
    event.preventDefault();
    boardBoat();
  });
  window.addEventListener('storage', () => { viewDirty = true; settings.syncEquipment(); });

  return {
    spots,
    get open() { return scene.open; },
    update(position: Point, mapPhase: Phase, inputBlocked: boolean) {
      const inReach = settings.value.liveSpots && isAtFishingSpot(position, spots, width, height, settings.value.harbor.spotReach);
      if (!viewDirty && atSpot === inReach && phase === mapPhase && blocked === inputBlocked) return;
      atSpot = inReach;
      phase = mapPhase;
      if (blocked && !inputBlocked) settings.syncEquipment();
      blocked = inputBlocked;
      refresh();
    },
    preview: (track: string) => enter('preview', track),
    practice: (track: string) => enter('practice', track),
    get inventory() { return inventory; },
  };
}
