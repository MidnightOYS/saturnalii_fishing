import { readIthacaSave, writeIthacaSave } from '../fishing/inventory-state';
import type { ShopCommand } from './contract';
import './host.css';

export function mountIthacaShop(trigger: HTMLButtonElement, assetRoot: URL, onEnter: () => void) {
  const shopUrl = new URL('ithaca-shop/index.html', assetRoot);
  const dialog = document.createElement('dialog');
  dialog.id = 'ithaca-shop-dialog';
  dialog.setAttribute('aria-label', 'Лавка Итаки');
  dialog.innerHTML = `
    <div class="ithaca-shop-screen">
      <p class="ithaca-shop-save-status" role="status"></p>
      <div class="ithaca-shop-loading">
        <p role="status"></p>
        <button type="button" class="ithaca-shop-retry" hidden>Повторить</button>
        <button class="ithaca-shop-back" type="button" autofocus>Покинуть лавку</button>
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
  const retry = loading.querySelector<HTMLButtonElement>('.ithaca-shop-retry')!;
  const saveStatus = dialog.querySelector<HTMLElement>('.ithaca-shop-save-status')!;

  let frame: HTMLIFrameElement | undefined;
  let port: MessagePort | undefined;
  let ready = false;
  let opening = false;
  let artRequest: AbortController | undefined;
  let loadTimer: number | undefined;

  function save(raw: unknown) {
    const result = writeIthacaSave(raw);
    if (result === 'saved') saveStatus.textContent = '';
    else if (result === 'memory') {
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
    if (!frame || opening) return;
    clearTimeout(loadTimer);
    opening = true;
    frame.style.visibility = 'hidden';
    loading.hidden = false;
    status.textContent = 'Открываем лавку…';
    syncViewport();
    send({ type: 'open', state: readIthacaSave() });
    loadTimer = window.setTimeout(failLoad, 10_000);
  }

  function revealShop() {
    if (!frame || !opening) return;
    clearTimeout(loadTimer);
    opening = false;
    loading.hidden = true;
    frame.style.removeProperty('visibility');
    frame.focus();
    send({ type: 'focus' });
  }

  function unloadShop() {
    clearTimeout(loadTimer);
    artRequest?.abort();
    artRequest = undefined;
    ready = false;
    opening = false;
    port?.close();
    port = undefined;
    frame?.remove();
    frame = undefined;
  }

  function failLoad() {
    unloadShop();
    status.textContent = 'Лавка не загрузилась.';
    retry.hidden = false;
  }

  function loadArt(names: unknown, channel: MessagePort) {
    // Canvas and WebGL read pixel data inside the opaque iframe. Only serve
    // WebP files from this shop's static asset directory over its private port.
    if (artRequest || !Array.isArray(names) || names.length > 64
      || names.some(name => typeof name !== 'string' || !/^[a-z0-9-]+\.webp$/.test(name))) return;
    artRequest = new AbortController();
    const { signal } = artRequest;
    void Promise.all([...new Set<string>(names)].map(async name => {
      let bytes: ArrayBuffer | undefined;
      try {
        const response = await fetch(new URL(`assets/${name}`, shopUrl), { signal, redirect: 'error' });
        if (response.ok) bytes = await response.arrayBuffer();
      } catch {
        // Missing or unavailable artwork is handled by the scene's retry flow.
      }
      if (!signal.aborted) channel.postMessage({ type: 'art', name, bytes }, bytes ? [bytes] : []);
    }));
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
    loadTimer = window.setTimeout(failLoad, 60_000);
  }

  function closeShop() {
    if (frame) frame.style.visibility = 'hidden';
    dialog.close();
    trigger.setAttribute('aria-expanded', 'false');
  }

  window.addEventListener('message', event => {
    if (!frame || port || event.source !== frame.contentWindow || event.origin !== 'null'
      || event.data?.type !== 'gd:ithaca-shop:ready') return;
    const channel = new MessageChannel();
    const connection = channel.port1;
    port = connection;
    connection.onmessage = ({ data }) => {
      if (!dialog.open) return;
      if (data?.type === 'load-art') { loadArt(data.names, connection); return; }
      if (data?.type === 'load-error') { failLoad(); return; }
      if (data?.type === 'loaded' && !ready) {
        ready = true;
        enterShop();
        return;
      }
      if (data?.type === 'opened') { revealShop(); return; }
      if (!ready || opening) return;
      switch (data?.type) {
        case 'state':
          save(data.state);
          break;
        case 'closed':
          save(data.state);
          closeShop();
          break;
      }
    };
    frame.contentWindow?.postMessage({ type: 'gd:ithaca-shop:connect' }, '*', [channel.port2]);
    syncViewport();
  });

  trigger.addEventListener('click', () => {
    if (dialog.open) return;
    onEnter();
    trigger.focus({ preventScroll: true });
    dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    if (ready) enterShop();
    else loadShop();
  });
  exit.addEventListener('click', () => {
    unloadShop();
    closeShop();
  });
  retry.addEventListener('click', loadShop);
  dialog.addEventListener('close', () => {
    if (!dialog.open) trigger.focus({ preventScroll: true });
  });
  dialog.addEventListener('cancel', event => event.preventDefault());

  return { get open() { return dialog.open; } };
}
