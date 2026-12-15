import type { ScenePreload } from '../scene-preload';
import { currentNetwork, pageGraphics } from '../graphics';
import adaptive from './adaptive.json';
import { readIthacaSave, writeIthacaSave } from '../fishing/inventory-state';
import type { MenuBridge, SceneControls } from '../pause-menu';
import type { PhaseBlend } from '../day-cycle';
import type { SceneTransition } from '../scene-transition';
import type { ShopCommand } from './contract';
import './host.css';

export function mountIthacaShop(
  trigger: HTMLButtonElement, assetRoot: URL, transition: SceneTransition,
  getTime: () => PhaseBlend, onEnter: () => void, bridge: MenuBridge, preload: ScenePreload,
) {
  const shopUrl = new URL('ithaca-shop/index.html', assetRoot);
  const dialog = document.createElement('dialog');
  dialog.id = 'ithaca-shop-dialog';
  dialog.setAttribute('aria-label', 'Лавка Итаки');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML = `
    <div class="ithaca-shop-screen">
      <div class="ithaca-shop-loading" hidden>
        <span role="status">Открываем лавку…</span>
        <button type="button" class="ithaca-shop-cancel">Вернуться на карту</button>
      </div>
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
  const opening = dialog.querySelector<HTMLElement>('.ithaca-shop-loading')!;
  const cancel = opening.querySelector('button')!;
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
  const files = new Map<string, Promise<Blob>>();
  const variants = new Set(adaptive.map(name => name + '.webp'));
  let loadTimer = 0;
  let leaveTimer = 0;
  let settleOpen: (() => void) | undefined;
  let sendingTime: PhaseBlend | undefined;

  function send(command: ShopCommand) {
    port?.postMessage(command);
  }

  preload.throttleShop(wait => send({ type: 'throttle', wait }));

  function syncViewport() {
    if (!port) return;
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

  let evictionTimer = 0;
  function resetFrame() {
    clearTimeout(evictionTimer);
    artRequest?.abort();
    artRequest = undefined;
    files.clear();
    ready = false;
    port?.close();
    port = undefined;
    frame?.remove();
    frame = undefined;
  }

  // Limit inactivity, not time spent actually downloading artwork.
  function progress() {
    if (!settleOpen) return;
    clearTimeout(loadTimer);
    loadTimer = window.setTimeout(failLoad, 45000);
  }

  function finishOpen() {
    clearTimeout(loadTimer);
    const finish = settleOpen;
    settleOpen = undefined;
    finish?.();
  }

  function failLoad() {
    if (!settleOpen) { if (!dialog.open) resetFrame(); return; }
    opening.hidden = true;
    resetFrame();
    error.hidden = false;
    finishOpen();
  }

  function recoverLeave() {
    if (!finishLeave) return;
    finishLeave(false);
    finishLeave = undefined;
    resetFrame();
    error.querySelector('p')!.textContent = 'Лавка не ответила. Доступно последнее сохранение.';
    error.hidden = false;
    retry.focus();
  }

  async function fetchArt(name: string, signal: AbortSignal) {
    const height = pageGraphics().height;
    const sources = [new URL('assets/' + name, shopUrl)];
    if (name.startsWith('keeper-')) sources.unshift(new URL('adaptive/gestures/' + name, assetRoot));
    else if (height < 2160 && variants.has(name)) sources.unshift(new URL('adaptive/' + height + '/shop/' + name, assetRoot));
    for (const url of sources) {
      signal.throwIfAborted();
      try {
        const shared: { url: string; background: boolean; task?: Promise<Blob> } = {
          url: url.href, background: !dialog.open,
        };
        window.dispatchEvent(new CustomEvent('ithaca:shared-art', { detail: shared }));
        if (shared.task) return await shared.task;
        const response = await fetch(url, { signal, redirect: 'error', priority: dialog.open ? 'auto' : 'low' });
        if (response.ok && response.headers.get('Content-Type')?.startsWith('image/')) return await response.blob();
      } catch { /* Try the native image unless this frame was retired. */ }
    }
    throw new Error('Не загружен рисунок лавки ' + name);
  }

  function loadArt(names: unknown, channel: MessagePort, batch: number, rank: number) {
    if (!artRequest || !Number.isSafeInteger(batch) || !Array.isArray(names) || names.length > 64
      || names.some(name => typeof name !== 'string' || !/^[a-z0-9-]+\.webp$/.test(name))) return;
    const { signal } = artRequest;
    for (const name of new Set<string>(names)) {
      preload.add(async () => {
        if (signal.aborted || channel !== port) return;
        const task = files.get(name) ?? fetchArt(name, signal);
        files.set(name, task);
        let blob;
        try { blob = await task; }
        catch { if (files.get(name) === task) files.delete(name); }
        if (signal.aborted || channel !== port) return;
        progress();
        channel.postMessage({ type: 'art', batch, name, blob });
      }, signal, rank);
    }
  }

  function loadShop() {
    artRequest = new AbortController();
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
    clearTimeout(evictionTimer);
    onEnter();
    preload.shop(true);
    if (!frame) loadShop();
    await transition.run(async () => {
      if (!dialog.open) dialog.show();
      trigger.setAttribute('aria-expanded', 'true');
      error.querySelector('p')!.textContent = 'Лавка не загрузилась.';
      error.hidden = true;
      sendingTime = undefined;
      opening.hidden = ready;
      if (!frame) loadShop();
      const opened = new Promise<void>(resolve => {
        settleOpen = resolve;
        progress();
        if (ready) enterShop();
        else syncViewport();
      });
      // A late download must never hold the clouds indefinitely. Keep a
      // working way back while the real inventory and offers become ready.
      if (ready) await opened;
    });
    if (ready && frame) {
      frame.focus();
      send({ type: 'focus' });
    } else if (!error.hidden) retry.focus();
    else if (!opening.hidden) cancel.focus();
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
        if (settleOpen) { finishOpen(); resetFrame(); }
        opening.hidden = true;
        dialog.close();
        preload.shop(false);
        evictionTimer = window.setTimeout(() => { if (!dialog.open) resetFrame(); }, 60000);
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
    connection.onmessageerror = () => {
      if (connection !== port) return;
      if (settleOpen) failLoad();
      else recoverLeave();
    };
    connection.onmessage = ({ data }) => {
      if (connection !== port) return;
      if (data?.type === 'load-art') {
        loadArt(data.names, connection, data.batch, data.rank === 1 ? 1 : data.rank === 2 ? 2 : 0);
        return;
      }
      if (data?.type === 'invalid-art') {
        files.delete(data.name);
        return;
      }
      if (data?.type === 'warm') {
        if (data.section === 'market' || data.section === 'workshop') performance.mark('ithaca:shop-' + data.section);
        if (data.section !== 'market') preload.common();
        return;
      }
      if (data?.type === 'load-error') { failLoad(); return; }
      // A prepared frame has no inventory until the actual visit.
      if (data?.type === 'loaded' && !ready) {
        ready = true;
        if (settleOpen && dialog.open) enterShop();
        return;
      }
      if (!dialog.open) return;
      if (data?.type === 'opened') {
        opening.hidden = true;
        frame?.style.removeProperty('visibility');
        finishOpen();
        if (!transition.active && !closing) { frame?.focus(); send({ type: 'focus' }); }
        return;
      }
      if (!ready || settleOpen) return;
      if (data?.type === 'pause-menu') { bridge.open(); return; }
      if (data?.type === 'leave-blocked') { finishLeave?.(false); finishLeave = undefined; return; }
      if (data?.type === 'state' || data?.type === 'closed') {
        const result = writeIthacaSave(data.state);
        saveStatus.textContent = result === 'memory' ? 'Прогресс сохранится до закрытия страницы.' : '';
      }
      if (data?.type === 'closed') {
        clearTimeout(leaveTimer);
        void closeShop().then(() => { finishLeave?.(true); finishLeave = undefined; });
      }
    };
    frame.contentWindow?.postMessage({ type: 'gd:ithaca-shop:connect' }, '*', [channel.port2]);
    syncViewport();
    // On a slow connection the frame is only created on explicit entry.
    // Once there, prepare both rooms unless the player is saving data.
    send({ type: 'prepare', background: !currentNetwork().posterOnly && import.meta.env.VITE_STUDIO !== '1' });
    send({ type: 'throttle', wait: preload.waiting });
  });

  cancel.addEventListener('click', () => { void closeShop(); });
  trigger.addEventListener('click', () => { if (!dialog.open) void showShop(); });
  retry.addEventListener('click', () => { void showShop(); });
  exit.addEventListener('click', () => { void closeShop(); });
  dialog.addEventListener('cancel', event => event.preventDefault());

  return {
    prepare() {
      if (!preload.shopEnabled || frame || dialog.open) return;
      loadShop();
      // A full prologue lasts longer than the ordinary one-minute revisit window.
      evictionTimer = window.setTimeout(() => { if (!dialog.open) resetFrame(); }, 180000);
    },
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
        leaveTimer = window.setTimeout(recoverLeave, 4000);
        finishLeave = result => { clearTimeout(leaveTimer); resolve(result); };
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
