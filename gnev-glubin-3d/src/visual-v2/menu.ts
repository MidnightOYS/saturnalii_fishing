import { offerRetry } from './load-retry';
import { pageGraphics } from './graphics';
import type { AudioChannel } from './pause-menu';

/** Full-screen main menu imported from the supplied Ithaca menu. */
export interface GameMenuOptions {
  newGame: () => void;
  continueGame: () => void;
  onReady?: () => void;
  onAudio: (channel: AudioChannel, level: number) => void;
  /** Re-evaluated every time the menu is shown. */
  hasSave: boolean | (() => boolean);
  saveDamaged?: () => boolean;
  /** Optional URL for an alternate copy of the menu assets. */
  assetRoot?: string;
}

export interface GameMenu {
  show(): void;
  hide(): void;
  setAudio(channel: AudioChannel, level: number): void;
  destroy(): void;
}

export function createMenuFrame(assetRoot?: string) {
  const frame = document.createElement('iframe');
  frame.title = 'Главное меню';
  frame.src = new URL('index.html', assetRoot ?? new URL('ithaca-menu/', document.baseURI)).href;
  Object.assign(frame.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%',
    border: '0', zIndex: '900', background: '#020c10',
  });
  return frame;
}

export function mountGameMenu(options: GameMenuOptions): GameMenu {
  const staged = document.querySelector<HTMLIFrameElement>('#opening-menu');
  let frame = staged ?? createMenuFrame(options.assetRoot);
  let opening = !!staged;
  let visible = true;
  let ready = !!staged;
  let destroyed = false;

  let deadline = 0;
  let warning: HTMLElement | undefined;
  function failed() {
    if (destroyed || ready || warning) return;
    clearTimeout(deadline);
    warning = offerRetry('menu-retry', 'Главное меню не загрузилось.', () => {
      warning = undefined;
      frame.remove();
      frame = frame.cloneNode(false) as HTMLIFrameElement;
      load();
    });
  }
  function load() {
    frame.addEventListener('error', failed, {once:true});
    deadline = window.setTimeout(failed, 15000);
    document.body.append(frame);
  }
  function sync() {
    if (!ready || destroyed) return;
    if (visible && staged) {
      // The menu releases its decoder while hidden. Reuse the same bytes on return.
      const tide = frame.contentDocument?.querySelector<HTMLVideoElement>('#tide');
      if (tide?.dataset.prepared && !tide.hasAttribute('src') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        tide.src = tide.dataset.prepared;
      }
    }
    const hasSave = typeof options.hasSave === 'function' ? options.hasSave() : options.hasSave;
    // Older cached menu frames also understand these hints. Keep the poster on
    // every return instead of starting another download behind the player's back.
    const profile = pageGraphics();
    const graphics = { ...profile, height: 1080, posterOnly: profile.posterOnly || !!staged?.dataset.posterOnly };
    frame.contentWindow?.postMessage({ channel: 'ithaca-menu', type: visible ? 'show' : 'hide', hasSave, damaged: options.saveDamaged?.(), graphics }, location.origin);
  }
  function onMessage(event: MessageEvent) {
    if (event.origin !== location.origin || event.source !== frame.contentWindow || event.data?.channel !== 'ithaca-menu') return;
    if (visible && event.data.type === 'shown') {
      frame.hidden = false;
      const focus = () => frame.contentWindow?.postMessage({ channel:'ithaca-menu', type:'focus' }, location.origin);
      if (opening) {
        opening = false;
        const cover = document.getElementById('priliv')!;
        cover.classList.add('leave');
        const reveal = () => {
          cover.remove();
          frame.inert = false;
          frame.title = 'Главное меню';
          focus();
          performance.mark('ithaca:menu-open');
          options.onReady?.();
        };
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) reveal();
        else window.setTimeout(reveal, 460);
      } else focus();
      return;
    }
    if (event.data.type === 'audio') {
      const { name, level } = event.data;
      if ((name === 'sound' || name === 'music') && Number.isInteger(level) && level >= 0 && level <= 100) {
        options.onAudio(name, level);
      }
      return;
    }
    if (event.data.type === 'ready') {
      if (ready) return;
      clearTimeout(deadline);
      warning?.remove();
      warning = undefined;
      ready = true;
      sync();
      options.onReady?.();
    }
    else if (visible && event.data.type === 'newGame') options.newGame();
    else if (visible && event.data.type === 'continueGame') options.continueGame();
  }
  window.addEventListener('message', onMessage);
  if (staged) staged.addEventListener('ithaca:open-menu', sync, { once: true });
  else load();
  return {
    show() { visible = true; sync(); },
    hide() { visible = false; frame.hidden = true; sync(); },
    setAudio(name, level) {
      frame.contentWindow?.postMessage({ channel: 'ithaca-menu', type: 'audio', name, level }, location.origin);
    },
    destroy() {
      destroyed = true;
      clearTimeout(deadline);
      warning?.remove();
      window.removeEventListener('message', onMessage);
      frame.remove();
    },
  };
}
