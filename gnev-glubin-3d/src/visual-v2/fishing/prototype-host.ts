import { offerRetry } from '../load-retry';
import { pageGraphics } from '../graphics';
import type { MenuBridge, SceneControls } from '../pause-menu';
import type { PhaseBlend } from '../day-cycle';
import type { FishingLocation } from '../fishing-spots/locations';
import { readShopState, type ShopState } from '../ithaca-shop/contract';
import type { SceneTransition } from '../scene-transition';
import { readFirstCasts } from './inventory-state';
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
  onDeath?: () => void;
  onClose?: () => void;
}

/** Full-screen host for the original illustrated Ithaca prototype. */
export function mountAcousticPrototype(assetRoot: URL, transition: SceneTransition, bridge: MenuBridge, onReeling: (active: boolean) => void) {
  const url = new URL('acoustic-fishing/index.html', assetRoot);
  const dialog = document.createElement('dialog');
  dialog.id = 'acoustic-prototype-dialog';
  dialog.setAttribute('aria-label', 'Акустическая рыбалка на Итаке');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML = `<div class="acoustic-prototype-screen">
    <div class="acoustic-prototype-error" hidden><p role="status"></p><button type="button">Повторить</button></div>
    <button type="button" class="acoustic-prototype-close" hidden>На карту <span aria-hidden="true">×</span></button>
    <p class="acoustic-prototype-notice" role="status" hidden></p>
  </div>`;
  document.body.append(dialog);
  const screen = dialog.querySelector<HTMLElement>('.acoustic-prototype-screen')!;
  const errorPanel = dialog.querySelector<HTMLElement>('.acoustic-prototype-error')!;
  const status = errorPanel.querySelector<HTMLElement>('p')!;
  const retry = errorPanel.querySelector<HTMLButtonElement>('button')!;
  const closeButton = dialog.querySelector<HTMLButtonElement>('.acoustic-prototype-close')!;
  const notice = dialog.querySelector<HTMLParagraphElement>('.acoustic-prototype-notice')!;
  let frame: HTMLIFrameElement | undefined;
  let port: MessagePort | undefined;
  let options: AcousticPrototypeOptions | undefined;
  let focusBefore: HTMLElement | null = null;
  let opening: Promise<void> | undefined;
  let exiting = false;
  let finishLeave: ((success: boolean) => void) | undefined;
  let completeLoad: (() => void) | undefined;
  let lastTime: PhaseBlend | undefined;
  let loadTimer = 0, closeTimer = 0;
  let nightRetry: HTMLElement | undefined;

  function loaded() {
    clearTimeout(loadTimer);
    completeLoad?.();
    completeLoad = undefined;
  }
  function cleanFrame() {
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
  function finish(fatal = false) {
    if (!options || exiting) return;
    exiting = true;
    onReeling(false);
    const { onDeath, onClose } = options;
    const returnFocus = focusBefore;
    if (fatal) onDeath?.();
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
        await transition.run(swap);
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
    if (!dialog.open || exiting) return;
    if (!port) { finish(); return; }
    if (closeButton.disabled) return;
    notice.hidden = true;
    closeButton.disabled = true;
    port.postMessage({ type: 'request-close' });
    closeTimer = window.setTimeout(() => finish(), 3000);
  }
  function fail(message: string) {
    cleanFrame();
    errorPanel.hidden = false;
    status.textContent = message;
  }
  function load() {
    if (!dialog.open || !options || frame) return;
    errorPanel.hidden = true;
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
    frame.src = source.href;
    frame.addEventListener('error', () => fail('Не удалось открыть рыбалку. Попробуй ещё раз.'), { once: true });
    screen.prepend(frame);
    function progress() {
      if (!completeLoad && port) return;
      clearTimeout(loadTimer);
      loadTimer = window.setTimeout(() => fail('Рыбалка не загрузилась. Попробуй ещё раз.'), 60_000);
    }
    frame.addEventListener('fishing-progress', progress);
    progress();
    return new Promise<void>(resolve => { completeLoad = resolve; });
  }
  function openUnderCover() {
    if (transition.active || opening || !options || frame || exiting) return;
    opening = transition.run(() => {
      if (!dialog.open) {
        closeButton.hidden = true;
        errorPanel.hidden = true;
        dialog.show();
      }
      return load();
    });
    void opening.then(() => {
      opening = undefined;
      if (exiting) return;
      // Only previews and a failed load need the separate exit control.
      closeButton.hidden = options?.mode === 'deck' && errorPanel.hidden;
      if (frame) frame.focus();
      else retry.focus({ preventScroll: true });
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
    port.onmessage = ({ data }) => {
      if (!dialog.open || !options || exiting || port !== channel.port1) return;
      if (data?.type === 'pause-menu') { bridge.open(); return; }
      if (data?.type === 'died') {
        finish(true);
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
  });
  retry.addEventListener('click', openUnderCover);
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
    get nightPending() { return frame?.dataset.nightPending === 'true'; },
    start(next: AcousticPrototypeOptions) {
      if (options || exiting || transition.active) return false;
      options = next;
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
      if (exiting || finishLeave || closeButton.disabled) return false;
      return new Promise<boolean>(resolve => { finishLeave = resolve; close(); });
    },
    close,
  };
}
