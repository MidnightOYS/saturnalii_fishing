import { readShopState, type ShopCommand } from './contract';
import './host.css';

const saveKey = 'gd.visual-v2.ithaca-shop.v1';

export function mountIthacaShop(trigger: HTMLButtonElement, assetRoot: URL, onEnter: () => void) {
  const shopUrl = new URL('ithaca-shop/index.html', assetRoot);
  const dialog = document.createElement('dialog');
  dialog.id = 'ithaca-shop-dialog';
  dialog.setAttribute('aria-label', 'Лавка Итаки');
  dialog.innerHTML = `
    <div class="ithaca-shop-bar">
      <p class="ithaca-shop-scroll-hint">Прокрути лавку вбок</p>
      <p class="ithaca-shop-save-status" role="status"></p>
      <button class="ithaca-shop-back" type="button" autofocus>На карту</button>
    </div>
    <div class="ithaca-shop-screen">
      <div class="ithaca-shop-loading">
        <p role="status"></p>
        <button type="button" hidden>Повторить</button>
      </div>
    </div>`;
  document.body.append(dialog);
  trigger.setAttribute('aria-controls', dialog.id);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');

  const exit = dialog.querySelector<HTMLButtonElement>('.ithaca-shop-back')!;
  const screen = dialog.querySelector<HTMLElement>('.ithaca-shop-screen')!;
  const loading = dialog.querySelector<HTMLElement>('.ithaca-shop-loading')!;
  const status = loading.querySelector('p')!;
  const retry = loading.querySelector('button')!;
  const saveStatus = dialog.querySelector<HTMLElement>('.ithaca-shop-save-status')!;

  let state = readSavedShop();
  let frame: HTMLIFrameElement | undefined;
  let port: MessagePort | undefined;
  let loadTimer: number | undefined;
  let closeTimer: number | undefined;

  function readSavedShop() {
    try { return readShopState(JSON.parse(localStorage.getItem(saveKey) ?? 'null')); }
    catch { return undefined; }
  }

  function save(raw: unknown) {
    const next = readShopState(raw);
    if (!next) return;
    const serialized = JSON.stringify(next);
    if (JSON.stringify(state) === serialized) return;
    state = next;
    try {
      localStorage.setItem(saveKey, serialized);
      saveStatus.textContent = '';
    } catch {
      saveStatus.textContent = 'Прогресс лавки сохранится до закрытия страницы.';
    }
  }

  function send(command: ShopCommand) {
    port?.postMessage(command);
  }

  function syncViewport() {
    if (!dialog.open) return;
    // Mobile WebKit can widen the framed document to fit its contents.
    const { width, height } = screen.getBoundingClientRect();
    if (width > 0 && height > 0) send({ type: 'viewport', width, height });
  }

  new ResizeObserver(syncViewport).observe(screen);

  function enterShop() {
    clearTimeout(loadTimer);
    loading.hidden = true;
    if (!frame) return;
    frame.style.removeProperty('visibility');
    frame.focus();
    syncViewport();
    send({ type: 'open', state });
  }

  function loadShop() {
    if (frame) return;
    loading.hidden = false;
    status.textContent = 'Открываем лавку…';
    retry.hidden = true;
    frame = document.createElement('iframe');
    frame.title = 'Лавка у причала';
    frame.sandbox.add('allow-scripts');
    frame.allow = 'focus-without-user-activation *';
    frame.referrerPolicy = 'no-referrer';
    frame.style.visibility = 'hidden';
    frame.src = shopUrl.href;
    screen.prepend(frame);
    loadTimer = window.setTimeout(() => {
      frame?.remove();
      frame = undefined;
      status.textContent = 'Лавка не загрузилась.';
      retry.hidden = false;
    }, 20_000);
  }

  function resetClose() {
    clearTimeout(closeTimer);
    closeTimer = undefined;
    exit.disabled = false;
  }

  function closeShop() {
    resetClose();
    dialog.close();
    trigger.setAttribute('aria-expanded', 'false');
  }

  function requestClose() {
    if (!port) {
      closeShop();
      return;
    }
    if (closeTimer !== undefined) return;
    exit.disabled = true;
    send({ type: 'request-close' });
    closeTimer = window.setTimeout(closeShop, 3_000);
  }

  window.addEventListener('message', event => {
    if (!frame || port || event.source !== frame.contentWindow || event.origin !== 'null'
      || event.data?.type !== 'gd:ithaca-shop:ready') return;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = ({ data }) => {
      if (!dialog.open) return;
      switch (data?.type) {
        case 'state':
          save(data.state);
          break;
        case 'closed':
          save(data.state);
          closeShop();
          break;
        case 'close-blocked':
          resetClose();
          frame?.focus();
          break;
      }
    };
    frame.contentWindow?.postMessage({ type: 'gd:ithaca-shop:connect' }, '*', [channel.port2]);
    clearTimeout(loadTimer);
    if (dialog.open) enterShop();
  });

  trigger.addEventListener('click', () => {
    if (dialog.open) return;
    onEnter();
    trigger.focus({ preventScroll: true });
    dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    if (port) enterShop();
    else loadShop();
  });
  exit.addEventListener('click', requestClose);
  retry.addEventListener('click', loadShop);
  dialog.addEventListener('close', () => {
    if (!dialog.open) trigger.focus({ preventScroll: true });
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    requestClose();
  });

  return { get open() { return dialog.open; } };
}
