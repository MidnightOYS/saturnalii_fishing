import { readShopState, type ShopState } from '../ithaca-shop/contract';
import './prototype-host.css';

export type AcousticPrototypeMode = 'deck' | 'practice' | 'preview';
export interface AcousticPrototypeOptions {
  mode: AcousticPrototypeMode;
  state: ShopState;
  settings: unknown;
  chartId?: string;
  phase?: 'day' | 'evening' | 'night';
  onState?: (state: ShopState) => void;
  onClose?: () => void;
}

/** Full-screen host for the original illustrated Ithaca prototype. */
export function mountAcousticPrototype(assetRoot: URL) {
  const url = new URL('acoustic-fishing/index.html', assetRoot);
  const dialog = document.createElement('dialog');
  dialog.id = 'acoustic-prototype-dialog';
  dialog.setAttribute('aria-label', 'Акустическая рыбалка на Итаке');
  dialog.innerHTML = `<div class="acoustic-prototype-screen">
    <div class="acoustic-prototype-loading"><p role="status">Открываем рыбалку…</p><button type="button" class="acoustic-prototype-retry" hidden>Повторить</button></div>
    <button type="button" class="acoustic-prototype-close">На карту <span aria-hidden="true">×</span></button>
    <p class="acoustic-prototype-notice" role="status" hidden></p>
  </div>`;
  document.body.append(dialog);
  const screen = dialog.querySelector<HTMLElement>('.acoustic-prototype-screen')!;
  const loader = dialog.querySelector<HTMLElement>('.acoustic-prototype-loading')!;
  const status = loader.querySelector<HTMLElement>('p')!;
  const retry = loader.querySelector<HTMLButtonElement>('button')!;
  const closeButton = dialog.querySelector<HTMLButtonElement>('.acoustic-prototype-close')!;
  const notice = dialog.querySelector<HTMLParagraphElement>('.acoustic-prototype-notice')!;
  let frame: HTMLIFrameElement | undefined;
  let port: MessagePort | undefined;
  let options: AcousticPrototypeOptions | undefined;
  let focusBefore: HTMLElement | null = null;
  let loadTimer = 0, closeTimer = 0;

  function cleanFrame() {
    clearTimeout(loadTimer);
    clearTimeout(closeTimer);
    port?.close();
    port = undefined;
    frame?.remove();
    frame = undefined;
  }
  function finish() {
    if (!dialog.open) return;
    const callback = options?.onClose;
    options = undefined;
    cleanFrame();
    dialog.close();
    closeButton.disabled = false;
    focusBefore?.focus({ preventScroll: true });
    callback?.();
  }
  function close() {
    if (!dialog.open) return;
    if (!port) { finish(); return; }
    if (closeButton.disabled) return;
    notice.hidden = true;
    closeButton.disabled = true;
    port.postMessage({ type: 'request-close' });
    closeTimer = window.setTimeout(finish, 3000);
  }
  function fail(message: string) {
    cleanFrame();
    loader.hidden = false;
    status.textContent = message;
    retry.hidden = false;
    retry.focus({ preventScroll: true });
  }
  function load() {
    if (!dialog.open || frame) return;
    loader.hidden = false;
    status.textContent = 'Открываем рыбалку…';
    retry.hidden = true;
    closeButton.disabled = false;
    notice.hidden = true;
    frame = document.createElement('iframe');
    frame.title = 'Итака — акустическое вываживание';
    frame.sandbox.add('allow-scripts', 'allow-pointer-lock');
    frame.allow = 'autoplay *; fullscreen *; focus-without-user-activation *';
    frame.referrerPolicy = 'no-referrer';
    frame.style.visibility = 'hidden';
    frame.src = url.href;
    frame.addEventListener('error', () => fail('Не удалось открыть рыбалку. Попробуй ещё раз.'), { once: true });
    screen.prepend(frame);
    loadTimer = window.setTimeout(() => fail('Рыбалка не загрузилась. Попробуй ещё раз.'), 60_000);
  }
  window.addEventListener('message', event => {
    if (!dialog.open || !frame || port || event.source !== frame.contentWindow || event.origin !== 'null'
      || event.data?.type !== 'gd:acoustic-fishing:ready') return;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = ({ data }) => {
      if (!dialog.open || !options) return;
      if (data?.type === 'open-blocked') {
        fail(typeof data.reason === 'string' ? data.reason : 'Рыбалка сейчас недоступна.');
        return;
      }
      if (data?.type === 'state' || data?.type === 'closed') {
        const state = readShopState(data.state);
        if (state) options.onState?.(state);
      }
      if (data?.type === 'state' && frame?.style.visibility === 'hidden') {
        clearTimeout(loadTimer);
        loader.hidden = true;
        frame.style.removeProperty('visibility');
        frame.focus();
      }
      if (data?.type === 'closed') finish();
      if (data?.type === 'close-blocked') {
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
    port.postMessage({ type: 'open', mode: options!.mode, state: options!.state, settings: options!.settings, chartId: options!.chartId, phase: options!.phase });
  });
  retry.addEventListener('click', load);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  return {
    get open() { return dialog.open; },
    start(next: AcousticPrototypeOptions) {
      if (dialog.open) return false;
      options = next;
      focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      closeButton.focus({ preventScroll: true });
      load();
      return true;
    },
    close,
  };
}
