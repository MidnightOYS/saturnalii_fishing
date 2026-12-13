import { pageGraphics } from '../graphics';
import adaptive from './adaptive.json';
import { readIthacaSave, writeIthacaSave } from '../fishing/inventory-state';
import type { MenuBridge, SceneControls } from '../pause-menu';
import type { PhaseBlend } from '../day-cycle';
import type { SceneTransition } from '../scene-transition';
import type { ShopCommand } from './contract';
import './host.css';

export function mountIthacaShop(
  trigger: HTMLButtonElement, assetRoot: URL, transition: SceneTransition,
  getTime: () => PhaseBlend, onEnter: () => void, bridge: MenuBridge,
) {
  const shopUrl = new URL('ithaca-shop/index.html', assetRoot);
  const dialog = document.createElement('dialog');
  dialog.id = 'ithaca-shop-dialog';
  dialog.setAttribute('aria-label', 'Лавка Итаки');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML = `
    <div class="ithaca-shop-screen">
      <p class="ithaca-shop-save-status" role="status"></p>
      <div class="ithaca-shop-error" hidden>
        <p role="status">Лавка не загрузилась.</p>
        <button type="button" class="ithaca-shop-retry">Повторить</button>
        <button type="button" class="ithaca-shop-back">Покинуть лавку</button>
      </div>
    </div>`;
  document.body.append(dialog);
  trigger.setAttribute('aria-controls', dialog.id);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');

  const screen = dialog.querySelector<HTMLElement>('.ithaca-shop-screen')!;
  const error = dialog.querySelector<HTMLElement>('.ithaca-shop-error')!;
  const retry = dialog.querySelector<HTMLButtonElement>('.ithaca-shop-retry')!;
  const exit = dialog.querySelector<HTMLButtonElement>('.ithaca-shop-back')!;
  const saveStatus = dialog.querySelector<HTMLElement>('.ithaca-shop-save-status')!;
  let frame: HTMLIFrameElement | undefined;
  let port: MessagePort | undefined;
  let ready = false;
  let closing = false;
  let finishLeave: ((success: boolean) => void) | undefined;
  let artRequest: AbortController | undefined;
  let loadTimer = 0;
  let settleOpen: (() => void) | undefined;
  let sendingTime: PhaseBlend | undefined;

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
    syncViewport();
    const time = getTime();
    sendingTime = time;
    send({ type: 'controls', value: bridge.controls() });
    send({ type: 'open', state: readIthacaSave(), time });
  }

  function finishOpen() {
    clearTimeout(loadTimer);
    const finish = settleOpen;
    settleOpen = undefined;
    finish?.();
  }

  function failLoad() {
    if (!settleOpen) return;
    artRequest?.abort();
    artRequest = undefined;
    ready = false;
    port?.close();
    port = undefined;
    frame?.remove();
    frame = undefined;
    error.hidden = false;
    finishOpen();
  }

  function loadArt(names: unknown, channel: MessagePort) {
    // The sandboxed canvas can read only assets supplied over this port.
    if (artRequest || !Array.isArray(names) || names.length > 64
      || names.some(name => typeof name !== 'string' || !/^[a-z0-9-]+\.webp$/.test(name))) return;
    artRequest = new AbortController();
    const { signal } = artRequest;
    const height = pageGraphics().height;
    const variants = new Set(adaptive.map(name => name + '.webp'));
    void Promise.all([...new Set<string>(names)].map(async name => {
      let bytes: ArrayBuffer | undefined;
      const sources = [new URL(`assets/${name}`, shopUrl)];
      if (name.startsWith('keeper-')) sources.unshift(new URL(`adaptive/gestures/${name}`, assetRoot));
      else if (height < 2160 && variants.has(name)) {
        sources.unshift(new URL(`adaptive/${height}/shop/${name}`, assetRoot));
      }
      for (const url of sources) {
        if (signal.aborted) return;
        try {
          const response = await fetch(url, { signal, redirect: 'error' });
          if (!response.ok) continue;
          bytes = await response.arrayBuffer();
          break;
        } catch { /* Retry a missing variant with the master before reporting failure. */ }
      }
      if (!signal.aborted) channel.postMessage({ type: 'art', name, bytes }, bytes ? [bytes] : []);
    }));
  }

  function loadShop() {
    frame = document.createElement('iframe');
    frame.title = 'Лавка у причала';
    frame.sandbox.add('allow-scripts');
    frame.allow = 'focus-without-user-activation *';
    frame.referrerPolicy = 'no-referrer';
    frame.style.visibility = 'hidden';
    frame.src = shopUrl.href;
    frame.addEventListener('error', failLoad, { once: true });
    screen.prepend(frame);
  }

  async function showShop() {
    if (transition.active) return;
    onEnter();
    await transition.run(async () => {
      if (!dialog.open) dialog.show();
      trigger.setAttribute('aria-expanded', 'true');
      error.hidden = true;
      sendingTime = undefined;
      await new Promise<void>(resolve => {
        settleOpen = resolve;
        loadTimer = window.setTimeout(failLoad, 20000);
        if (ready) enterShop();
        else loadShop();
      });
      if (frame) frame.style.removeProperty('visibility');
    });
    if (frame) {
      frame.focus();
      send({ type: 'focus' });
    } else retry.focus();
  }

  async function closeShop() {
    if (!dialog.open || closing) return;
    closing = true;
    try {
      // A quick keyboard exit can arrive before the opening transition ends.
      while (transition.active) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      await transition.run(() => {
        send({ type: 'covered' });
        if (frame) frame.style.visibility = 'hidden';
        dialog.close();
        trigger.setAttribute('aria-expanded', 'false');
        saveStatus.textContent = '';
      });
      trigger.focus({ preventScroll: true });
    } finally {
      closing = false;
    }
  }

  window.addEventListener('message', event => {
    if (!frame || port || event.source !== frame.contentWindow || event.origin !== 'null'
      || event.data?.type !== 'gd:ithaca-shop:ready') return;
    const channel = new MessageChannel();
    const connection = channel.port1;
    port = connection;
    connection.onmessage = ({ data }) => {
      if (!dialog.open || connection !== port) return;
      if (data?.type === 'load-art') { loadArt(data.names, connection); return; }
      if (data?.type === 'load-error') { failLoad(); return; }
      if (data?.type === 'loaded' && !ready) {
        ready = true;
        enterShop();
        return;
      }
      if (data?.type === 'opened') { finishOpen(); return; }
      if (!ready || settleOpen) return;
      if (data?.type === 'pause-menu') { bridge.open(); return; }
      if (data?.type === 'leave-blocked') { finishLeave?.(false); finishLeave = undefined; return; }
      if (data?.type === 'state' || data?.type === 'closed') {
        const result = writeIthacaSave(data.state);
        saveStatus.textContent = result === 'memory' ? 'Прогресс сохранится до закрытия страницы.' : '';
      }
      if (data?.type === 'closed') void closeShop().then(() => { finishLeave?.(true); finishLeave = undefined; });
    };
    frame.contentWindow?.postMessage({ type: 'gd:ithaca-shop:connect' }, '*', [channel.port2]);
    syncViewport();
  });

  trigger.addEventListener('click', () => { if (!dialog.open) void showShop(); });
  retry.addEventListener('click', () => { void showShop(); });
  exit.addEventListener('click', () => { void closeShop(); });
  dialog.addEventListener('cancel', event => event.preventDefault());

  return {
    get open() { return dialog.open; },
    setControls(value: SceneControls) {
      if (!dialog.open || !ready) return;
      send({ type: 'controls', value });
      if (!value.paused) frame?.focus();
    },
    async leave() {
      if (!ready || !port) { await closeShop(); return true; }
      if (closing || finishLeave) return false;
      return new Promise<boolean>(resolve => {
        finishLeave = resolve;
        send({ type: 'leave' });
      });
    },
    updateTime(time: PhaseBlend) {
      if (!dialog.open || !sendingTime) return;
      if (time.from === sendingTime.from && time.to === sendingTime.to && Math.abs(time.mix - sendingTime.mix) < .001) return;
      sendingTime = time;
      send({ type: 'time', time });
    },
  };
}
