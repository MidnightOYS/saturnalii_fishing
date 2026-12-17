import { prepareShoreFilm, forgetShoreFilm } from './shore-film';
import { offerRetry } from '../load-retry';
import { pageGraphics } from '../graphics';
import type { MenuBridge, SceneControls } from '../pause-menu';
import type { PhaseBlend } from '../day-cycle';
import type { FishingLocation } from '../fishing-spots/locations';
import { readShopState, type ShopState } from '../ithaca-shop/contract';
import { waitUnderClouds, type SceneTransition } from '../scene-transition';
import { clearDefeatedVoyage, readFirstCasts } from './inventory-state';
import argosCloakUrl from '../../../assets/acoustic-fishing/argos-cloak.webp?url&no-inline';
import './prototype-host.css';

export type AcousticPrototypeMode = 'deck' | 'practice' | 'preview';
export interface AcousticPrototypeOptions {
  mode: AcousticPrototypeMode;
  firstDay?: boolean;
  state: ShopState;
  settings: unknown;
  chartId?: string;
  getTime: () => PhaseBlend;
  location: FishingLocation;
  onState?: (state: ShopState, progress: { firstCasts?: number; nightSeen: boolean; idle: boolean }) => void;
  onDeath?: () => Promise<void>;
  onClose?: (failed?: boolean) => void;
}

/** Full-screen host for the original illustrated Ithaca prototype. */
export function mountAcousticPrototype(assetRoot: URL, transition: SceneTransition, bridge: MenuBridge, onReeling: (active: boolean) => void) {
  const url = new URL('acoustic-fishing/index.html', assetRoot);
  const dialog = document.createElement('dialog');
  dialog.id = 'acoustic-prototype-dialog';
  dialog.setAttribute('aria-label', 'Акустическая рыбалка на Итаке');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML = `<div class="acoustic-prototype-screen">
    <button type="button" class="acoustic-prototype-close" hidden>На карту <span aria-hidden="true">×</span></button>
    <p class="acoustic-prototype-notice" role="status" hidden></p>
    <div class="abyss-ending" hidden tabindex="-1">
      <button type="button" class="abyss-restart" disabled>Новая игра</button>
    </div>
  </div>`;
  document.body.append(dialog);
  const screen = dialog.querySelector<HTMLElement>('.acoustic-prototype-screen')!;
  const closeButton = dialog.querySelector<HTMLButtonElement>('.acoustic-prototype-close')!;
  const notice = dialog.querySelector<HTMLParagraphElement>('.acoustic-prototype-notice')!;
  const ending = dialog.querySelector<HTMLElement>('.abyss-ending')!;
  const restartButton = ending.querySelector<HTMLButtonElement>('button')!;
  let abyss = false;
  let restartSounds: { brush: HTMLAudioElement; press: HTMLAudioElement } | undefined;
  let frame: HTMLIFrameElement | undefined;
  let port: MessagePort | undefined;
  let options: AcousticPrototypeOptions | undefined;
  let focusBefore: HTMLElement | null = null;
  let opening: Promise<void> | undefined;
  let exiting = false;
  let screening = false;
  let entryFailed = false;
  let finishLeave: ((success: boolean) => void) | undefined;
  let completeLoad: (() => void) | undefined;
  let lastTime: PhaseBlend | undefined;
  let loadTimer = 0, closeTimer = 0;
  let nightRetry: HTMLElement | undefined;
  let cloakArt: Promise<Blob | undefined> | undefined;

  function loadCloakArt() {
    cloakArt ??= fetch(argosCloakUrl).then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.blob();
    }).catch(error => {
      cloakArt = undefined;
      console.warn('Не загрузился рисунок плаща Аргоса.', error);
      return undefined;
    });
    return cloakArt;
  }

  function loaded() {
    clearTimeout(loadTimer);
    completeLoad?.();
    completeLoad = undefined;
  }
  // A sandboxed frame can keep a stale display mode after the host toggles F11.
  const windowed = matchMedia('(display-mode: browser)');
  function updateFilmFit() {
    port?.postMessage({ type: 'shore-viewport', windowed: windowed.matches });
  }
  function cleanFrame(holdEnding = false) {
    windowed.removeEventListener('change', updateFilmFit);
    screening = holdEnding;
    ending.hidden = !holdEnding;
    abyss = false;
    onReeling(false);
    loaded();
    clearTimeout(closeTimer);
    port?.close();
    port = undefined;
    nightRetry?.remove();
    nightRetry = undefined;
    frame?.remove();
    frame = undefined;
    lastTime = undefined;
  }
  function playRestartSound(name: 'brush' | 'press') {
    const sound = restartSounds?.[name];
    const volume = bridge.controls().sound / 100;
    if (!sound || !volume || (name === 'brush' && !sound.paused && sound.currentTime < .10)) return;
    sound.volume = volume;
    sound.currentTime = 0;
    void sound.play().catch(() => undefined);
  }

  let pressed = false;
  function showRestart() {
    notice.hidden = closeButton.hidden = true;
    restartButton.disabled = true;
    pressed = false;
    // Keep the host open and the game suspended, release the entire combat frame.
    cleanFrame(true);
    ending.focus({ preventScroll: true });
    const fade = restartButton.animate([{ opacity: 0 }, { opacity: 1 }], {
      delay: 350, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200,
      easing: 'ease-in-out', fill: 'backwards',
    });
    fade.onfinish = () => {
      if (ending.hidden || exiting) return;
      restartButton.disabled = false;
      restartButton.focus({ preventScroll: true });
    };
  }
  restartButton.addEventListener('pointerenter', () => playRestartSound('brush'));
  restartButton.addEventListener('pointerdown', event => { pressed = event.isPrimary && event.button === 0; });
  restartButton.addEventListener('pointercancel', () => { pressed = false; });
  restartButton.addEventListener('keydown', event => {
    if (event.repeat && (event.key === ' ' || event.key === 'Enter')) event.preventDefault();
  });
  restartButton.addEventListener('click', event => {
    if (restartButton.disabled || document.hidden || (event.detail > 0 && !pressed)) return;
    restartButton.disabled = true;
    playRestartSound('press');
    finish(true);
  });

  function finish(fatal = false) {
    if (!options || exiting) return;
    exiting = true;
    onReeling(false);
    const { onDeath, onClose } = options;
    const returnFocus = focusBefore;
    const restart = fatal ? onDeath?.() : undefined;
    clearTimeout(closeTimer);
    loaded();
    const swap = () => {
      cleanFrame();
      dialog.close();
      options = undefined;
    };
    void (async () => {
      try {
        await opening?.catch(() => undefined);
        await transition.run(async () => {
          swap();
          await restart;
        });
      } finally {
        if (options) swap();
        exiting = false;
        closeButton.disabled = false;
        finishLeave?.(!fatal);
        finishLeave = undefined;
        requestAnimationFrame(() => {
          if (options || exiting) return;
          returnFocus?.focus({ preventScroll: true });
          onClose?.();
        });
      }
    })();
  }
  function close() {
    if (!dialog.open || exiting || screening) return;
    if (!port) { finish(); return; }
    if (closeButton.disabled) return;
    notice.hidden = true;
    closeButton.disabled = true;
    port.postMessage({ type: 'request-close' });
    closeTimer = window.setTimeout(() => finish(), 3000);
  }
  function fail(message: string) {
    if (message) console.warn(message);
    if (!completeLoad) { finish(); return; }
    // Return under this same cover. The map already has a usable Space key.
    entryFailed = !!message;
    cleanFrame();
    dialog.close();
  }
  function load() {
    if (!dialog.open || !options || frame) return;
    closeButton.hidden = true;
    notice.hidden = true;
    frame = document.createElement('iframe');
    frame.title = options.location === 'shipwreck' ? 'Рыбалка у затопленного корабля' : 'Рыбалка у Трезубца';
    frame.sandbox.add('allow-scripts', 'allow-pointer-lock');
    frame.allow = 'autoplay *; fullscreen *; focus-without-user-activation *';
    frame.referrerPolicy = 'no-referrer';
    frame.style.visibility = 'hidden';
    // The scene skips creating its developer controls when rhythm-test is off.
    const source = new URL(url);
    source.searchParams.set('render-height', String(pageGraphics().height));
    source.searchParams.set('bay', options.location);
    if (options.mode === 'deck') source.searchParams.set('rhythm-test', '0');
    if (options.firstDay && options.getTime().from === 'day') frame.dataset.firstDay = 'true';
    frame.addEventListener('night-art-error', () => {
      nightRetry?.remove();
      nightRetry = offerRetry('fishing-night-retry', 'Ночные рисунки не загрузились.',
        () => frame?.dispatchEvent(new Event('retry-night-art')));
    });
    const owner = frame;
    frame.src = source.href;
    frame.addEventListener('error', () => {
      if (frame === owner) fail('Не удалось открыть рыбалку.');
    }, { once: true });
    const ready = new Promise<void>(resolve => { completeLoad = resolve; });
    screen.prepend(frame);
    function progress() {
      if (frame !== owner || !completeLoad) return;
      clearTimeout(loadTimer);
      loadTimer = window.setTimeout(() => fail('Рыбалка не загрузилась. Попробуй ещё раз.'), 60_000);
    }
    frame.addEventListener('fishing-progress', progress);
    progress();
    return ready;
  }
  function openUnderCover() {
    if (transition.active || opening || !options || frame || exiting) return;
    entryFailed = false;
    opening = transition.run(async () => {
      closeButton.hidden = true;
      dialog.show();
      const ready = load();
      if (ready) await waitUnderClouds(ready, () => fail(''));
    });
    void opening.then(() => {
      opening = undefined;
      if (exiting || !ending.hidden) return;
      if (!frame) {
        const previous = options;
        options = undefined;
        focusBefore?.focus({ preventScroll: true });
        previous?.onClose?.(entryFailed);
        return;
      }
      closeButton.hidden = options?.mode === 'deck';
      frame.focus();
    }, error => {
      opening = undefined;
      console.error(error);
      finish();
    });
  }
  window.addEventListener('message', event => {
    if (!dialog.open || !options || !frame || port || exiting || event.source !== frame.contentWindow || event.origin !== 'null') return;
    if (event.data?.type === 'open-blocked') {
      fail(typeof event.data.reason === 'string' ? event.data.reason : 'Рыбалка сейчас недоступна.');
      return;
    }
    if (event.data?.type !== 'gd:acoustic-fishing:ready') return;
    const channel = new MessageChannel();
    port = channel.port1;
    const shore = options.location === 'trident' && options.mode === 'deck';
    let retried = false;
    async function sendFilm(reload = false) {
      const clip = await prepareShoreFilm(reload);
      if (clip && !exiting && port === channel.port1) {
        port.postMessage({ type: 'shore-clip', clip });
      }
    }
    port.onmessage = ({ data }) => {
      if (!dialog.open || !options || exiting || port !== channel.port1) return;
      // Ignore late snapshots and close requests once a lethal attack has begun.
      if (abyss && data?.type !== 'died') return;
      if (data?.type === 'abyss-film') {
        screening = true;
        clearTimeout(closeTimer);
        if (options.mode === 'deck') {
          abyss = true;
          clearDefeatedVoyage();
          restartSounds ??= {
            brush: new Audio('./ithaca-menu/brush.wav'),
            press: new Audio('./ithaca-menu/press.wav'),
          };
        }
        return;
      }
      if (data?.type === 'shore-film' && shore) {
        if (data.event === 'start') screening = true;
        if (data.event === 'ended' && screening) {
          screening = false;
          forgetShoreFilm(true);
        }
        if (data.event === 'failed') {
          screening = false;
          forgetShoreFilm(false);
          if (!retried) {
            retried = true;
            void sendFilm(true);
          }
        }
        return;
      }
      if (data?.type === 'pause-menu') { bridge.open(); return; }
      if (data?.type === 'died') {
        if (abyss) showRestart();
        else finish(true);
        return;
      }
      if (data?.type === 'open-blocked') {
        fail(typeof data.reason === 'string' ? data.reason : 'Рыбалка сейчас недоступна.');
        return;
      }
      if (data?.type === 'state' || data?.type === 'closed') {
        onReeling(data.type === 'state' && data.phase === 'fight');
        const state = readShopState(data.state);
        if (state) options.onState?.(state, {
          firstCasts: readFirstCasts(data.firstCasts),
          nightSeen: data.nightSeen === true,
          idle: data.type === 'state' && data.phase === 'idle' && data.bag === false,
        });
      }
      if (data?.type === 'state' && frame?.style.visibility === 'hidden') {
        frame.style.removeProperty('visibility');
        loaded();
      }
      if (data?.type === 'closed') finish();
      if (data?.type === 'close-blocked') {
        finishLeave?.(false);
        finishLeave = undefined;
        clearTimeout(closeTimer);
        closeButton.disabled = false;
        if (typeof data.reason === 'string') {
          notice.textContent = data.reason;
          notice.hidden = false;
        }
        frame?.focus();
      }
    };
    frame.contentWindow?.postMessage({ type: 'gd:acoustic-fishing:connect' }, '*', [channel.port2]);
    const { mode, state, settings, chartId, location, getTime } = options;
    lastTime = getTime();
    port.postMessage({ type: 'controls', value: bridge.controls() });
    port.postMessage({ type: 'open', mode, state, settings, chartId, location, time: lastTime });
    if (shore) {
      windowed.addEventListener('change', updateFilmFit);
      updateFilmFit();
      void sendFilm();
    }
    if (mode === 'deck' && state.ownsCloak && state.cloakEquipped) {
      // Share the cached blob with the sandbox so its canvas stays origin-clean.
      // The cosmetic can finish loading after the deck opens.
      void loadCloakArt().then(art => {
        if (art && !exiting && port === channel.port1) {
          port.postMessage({ type: 'argos-cloak-art', art });
        }
      });
    }
  });
  closeButton.addEventListener('click', close);
  dialog.addEventListener('keydown', event => {
    if (event.code !== 'Escape') return;
    event.preventDefault();
    close();
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  return {
    get open() { return !!options || exiting; },
    get visible() { return dialog.open; },
    get screening() { return screening; },
    get nightPending() { return frame?.dataset.nightPending === 'true'; },
    start(next: AcousticPrototypeOptions) {
      if (options || exiting || transition.active) return false;
      options = next;
      if (next.mode === 'deck' && next.state.ownsCloak && next.state.cloakEquipped) void loadCloakArt();
      focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      openUnderCover();
      return true;
    },
    updateTime(time: PhaseBlend) {
      if (!port || exiting || (lastTime?.from === time.from && lastTime?.to === time.to && lastTime?.mix === time.mix)) return;
      lastTime = time;
      port.postMessage({ type: 'time', time });
    },
    setControls(value: SceneControls) {
      if (!dialog.open || exiting) return;
      port?.postMessage({ type: 'controls', value });
      if (!value.paused) frame?.focus();
    },
    async leave() {
      if (screening || exiting || finishLeave || closeButton.disabled) return false;
      return new Promise<boolean>(resolve => { finishLeave = resolve; close(); });
    },
    close,
  };
}
