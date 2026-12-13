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

export function mountGameMenu(options: GameMenuOptions): GameMenu {
  let frame = document.createElement('iframe');
  frame.title = 'Главное меню';
  frame.src = new URL('index.html', options.assetRoot ?? new URL('ithaca-menu/', document.baseURI)).href;
  Object.assign(frame.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%',
    border: '0', zIndex: '900', background: '#020c10',
  });
  let visible = true;
  let ready = false;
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
    const hasSave = typeof options.hasSave === 'function' ? options.hasSave() : options.hasSave;
    frame.contentWindow?.postMessage({ channel: 'ithaca-menu', type: visible ? 'show' : 'hide', hasSave, damaged: options.saveDamaged?.(), graphics: pageGraphics() }, location.origin);
  }
  function onMessage(event: MessageEvent) {
    if (event.origin !== location.origin || event.source !== frame.contentWindow || event.data?.channel !== 'ithaca-menu') return;
    if (visible && event.data.type === 'shown') {
      frame.hidden = false;
      frame.contentWindow?.postMessage({ channel:'ithaca-menu', type:'focus' }, location.origin);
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
  load();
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
