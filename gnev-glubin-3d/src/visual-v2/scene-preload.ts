import type { FishingLocation } from './fishing-spots/locations';
import { currentNetwork } from './graphics';

export function idle(callback: () => void, timeout = 500) {
  if ('requestIdleCallback' in window) window.requestIdleCallback(callback, { timeout });
  else setTimeout(callback, 40);
}

// One queue for the lifetime of the map. Only ports belonging to live frames
// may consume the results. Foreground navigation never waits for this queue.
export function scenePreload() {
  // Resolution stays fixed. Re-read the bandwidth estimate after map loading.
  const player = import.meta.env.VITE_STUDIO !== '1';
  const enabled = () => player && !currentNetwork().slow;
  let nearby: FishingLocation | undefined;
  let shopActive = false;
  let common = false;
  let warmBays = false;
  let interrupted = false;
  let sent: string | null = null;
  let queue: { run: () => Promise<void>; signal: AbortSignal; rank: number }[] = [];
  let running = 0;
  let scheduled = false;

  let onThrottle: ((wait: boolean) => void) | undefined;
  const shouldWait = () => !shopActive && !!(nearby || interrupted || document.hidden);
  function pump() {
    scheduled = false;
    queue = queue.filter(job => !job.signal.aborted);
    if (!queue.length || shouldWait()) return;
    // Fill the available slots in one idle turn. On a busy GPU an idle
    // callback for every individual image used to cost up to half a second.
    const slots = shopActive ? 6 : currentNetwork().shopSlots;
    while (queue.length && running < slots) {
      const job = queue.shift()!;
      running++;
      void job.run().finally(() => {
        running--;
        if (shopActive && common && !running && !queue.length) sync();
        else resume();
      });
    }
  }
  function resume() {
    if (!queue.length || scheduled) return;
    scheduled = true;
    if (shopActive) queueMicrotask(pump);
    else idle(pump, 125);
  }
  function sync() {
    onThrottle?.(shouldWait());
    // An idle open shop has no more foreground artwork to compete with.
    // Continue warming the bays while the player trades or reads upgrades.
    const shopBusy = shopActive && (!common || running > 0 || queue.length > 0);
    const next = enabled() && !shopBusy && !interrupted && !document.hidden
      ? nearby ?? (common ? (warmBays ? 'both' : 'common') : null) : null;
    if (next !== sent) {
      sent = next;
      window.dispatchEvent(new CustomEvent('ithaca:prepare-fishing', { detail: next }));
    }
    resume();
  }
  document.addEventListener('visibilitychange', sync);
  return {
    get menuEnabled() { return player && !currentNetwork().posterOnly; },
    warmBays() { warmBays = true; sync(); },
    get shopEnabled() { return player && currentNetwork().shopSlots > 0; },
    get waiting() { return shouldWait(); },
    throttleShop(callback: (wait: boolean) => void) { onThrottle = callback; },
    add(run: () => Promise<void>, signal: AbortSignal, rank: number) {
      queue.push({ run, signal, rank });
      queue.sort((a, b) => a.rank - b.rank);
      if (shopActive && sent) sync();
      else resume();
    },
    shop(open: boolean) {
      shopActive = open;
      sync();
      // A pending idle callback must not delay an explicit visit.
      if (open && queue.length) pump();
    },
    suspend(value: boolean) { interrupted = value; sync(); },
    common() { if (!common) { common = true; sync(); } },
    approach(target?: FishingLocation) {
      if (nearby !== target) { nearby = target; sync(); }
    },
  };
}

export type ScenePreload = ReturnType<typeof scenePreload>;
