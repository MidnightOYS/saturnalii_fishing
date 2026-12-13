// These functions are serialized into the host and the sandbox, respectively.
// The sandbox never supplies a path. It can only request the build's manifest.
function serveArt(manifest) {
  const cache = new Map();
  let idle;
  async function fetchArt([file,size,mime], signal, priority) {
    const response = await fetch(file, {mode:'same-origin',signal,priority});
    if (!response.ok) throw new Error(file);
    const blob = await response.blob();
    if (blob.size !== size) throw new Error(file);
    return blob.slice(0,size,mime);
  }

  // At the first active prompt, overlap six common images with the approach.
  // Never speculate on the selected bay or fetch during the menu.
  const warm = new Map();
  window.addEventListener('ithaca:near-fishing', () => {
    const controller = new AbortController();
    const common = manifest.filter(entry=>!entry[3]).sort((a,b)=>b[1]-a[1]);
    for (const entry of common.slice(0,6)) {
      if (!cache.has(entry[0])) warm.set(entry[0],fetchArt(entry,controller.signal,'low').catch(()=>null));
    }
    setTimeout(() => { controller.abort(); warm.clear(); },30000);
  }, {once:true});

  function connect(frame, port) {
    const trident = new URL(frame.src).searchParams.get('bay') === 'trident';
    const split = frame.hasAttribute('data-first-day');
    if (split) frame.dataset.nightPending = 'true';
    let controller;
    const watcher = new MutationObserver(() => {
      if (frame.isConnected) return;
      watcher.disconnect();
      controller?.abort();
      port.close();
      idle = setTimeout(() => cache.clear(), 60000);
    });
    watcher.observe(frame.parentElement, {childList:true});
    clearTimeout(idle);

    function retryNight() {
      if (!frame.isConnected) return;
      frame.addEventListener('retry-night-art', () => load(true), { once:true });
      frame.dispatchEvent(new Event('night-art-error'));
    }
    async function load(night) {
      const blobs = new Array(manifest.length).fill(null);
      controller = new AbortController();
      const {signal} = controller;
      let next = 0;
      async function read() {
        while (next < manifest.length && !signal.aborted) {
          const i = next++;
          const [file,,,group] = manifest[i];
          if (trident && group === 'wreck') continue;
          if (split && (group === 'night') !== night) continue;
          if (!cache.has(file)) {
            const blob = await warm.get(file) || await fetchArt(manifest[i],signal,night?'low':'auto');
            warm.delete(file);
            if (signal.aborted) return;
            cache.set(file,blob);
            frame.dispatchEvent(new Event('fishing-progress'));
          }
          blobs[i] = cache.get(file);
        }
      }
      const timer = night ? setTimeout(()=>controller.abort(),90000) : 0;
      try {
        await Promise.all(Array.from({length:night ? 3 : 6},read));
        if (frame.isConnected) port.postMessage({blobs,night,split});
      } catch (error) {
        controller.abort();
        if (!frame.isConnected) return;
        if (night) retryNight();
        else port.postMessage(null);
      } finally {
        clearTimeout(timer);
        if (!split) port.close();
      }
    }
    if (split) port.onmessage = ({data}) => {
      if (!frame.isConnected) return;
      if (data === 'load-night') void load(true);
      if (data === 'night-error') retryNight();
      if (data === 'night-ready') {
        delete frame.dataset.nightPending;
        port.close();
      }
    };
    void load(false);
  }
  window.addEventListener('message', event => {
    if (event.origin !== 'null' || event.data !== 'ithaca:request-art' || !event.ports[0]) return;
    const frame = document.querySelector('#acoustic-prototype-dialog iframe');
    if (!frame || event.source !== frame.contentWindow) return;
    connect(frame,event.ports[0]);
  });
}

// Blob URLs belong to the sandbox so that canvas and workers can read them.
function openScene(source, count) {
  const channel = new MessageChannel();
  const port = channel.port1;
  async function installNight(blobs) {
    const images = [...document.querySelectorAll('img[data-night-slot]')];
    await Promise.all(images.map(image => new Promise((resolve,reject) => {
      if (image.naturalWidth) return resolve();
      if (image.src) URL.revokeObjectURL(image.src);
      image.onload = resolve;
      image.onerror = reject;
      image.src = URL.createObjectURL(blobs[image.dataset.nightSlot]);
    })));
    for (const image of images) image.onload = image.onerror = null;
    window.dispatchEvent(new Event('night-art-ready'));
  }
  port.onmessage = async ({ data }) => {
    const blobs = data?.blobs;
    if (!Array.isArray(blobs) || blobs.length !== count || !blobs.every(b => b === null || b instanceof Blob)) {
      parent.postMessage({ type: 'open-blocked', reason: 'Не загрузились изображения рыбалки.' }, '*');
      port.close();
      return;
    }
    if (data.night) {
      try { await installNight(blobs); port.postMessage('night-ready'); port.close(); }
      catch { port.postMessage('night-error'); }
      return;
    }
    if (new URL(location.href).searchParams.get('bay') === 'trident') {
      source = source.replace(/<img id="wreck-[^"]+" src="__ITHACA_ART_\d+__"[^>]*>/g,'');
    }
    // All unfilled slots now belong to night-only images. Give them no src
    // until the daytime deck is usable, so they cannot delay window.load.
    if (data.split) source = source.replace(/src="__ITHACA_ART_(\d+)__"/g,
      (tag, i) => blobs[i] ? tag : 'data-night-slot="' + i + '"');
    const urls = blobs.map(blob => blob && URL.createObjectURL(blob));
    const html = source.replace(/__ITHACA_ART_(\d+)__/g, (_, i) => urls[i]);
    source = '';
    document.open();
    if (data.split) window.addEventListener('load', () => port.postMessage('load-night'), {once:true});
    else port.close();
    document.write(html);
    document.close();
  };
  parent.postMessage('ithaca:request-art', '*', [channel.port2]);
}
module.exports = { serveArt, openScene };
