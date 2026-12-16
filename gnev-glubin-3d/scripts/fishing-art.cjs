// These functions are serialized into the host and the sandbox, respectively.
// The sandbox never supplies a path. It can only request the build's manifest.
function serveArt(manifest) {
  const cache = new Map();
  let idle;
  async function fetchArt([file,size,mime], signal, priority, refresh) {
    const response = await fetch(file, {mode:'same-origin',signal,priority,cache:refresh?'reload':'default'});
    if (!response.ok) throw new Error(file + ' HTTP ' + response.status);
    const blob = await response.blob();
    if (blob.size !== size) throw new Error(file + ' bytes ' + blob.size + '/' + size);
    return blob.slice(0,size,mime);
  }

  // Keys are immutable per build. A warm request and an active frame share one
  // transfer. Never send a speculative response to a frame from another trip.
  const pending = new Map();
  let active, generation = 0, target;
  function request(entry, background, refresh=false) {
    const [file,,,group] = entry;
    if (cache.has(file)) return Promise.resolve(cache.get(file));
    const existing = pending.get(file);
    if (existing && !existing.controller.signal.aborted) return existing.promise;
    const controller = new AbortController();
    const item = {controller,group};
    item.promise = fetchArt(entry,controller.signal,background?'low':'auto',refresh).then(blob=>{
      if (!controller.signal.aborted && pending.get(file)===item) cache.set(file,blob);
      return blob;
    }).finally(()=>{ if (pending.get(file)===item) pending.delete(file); });
    pending.set(file,item);
    return item.promise;
  }
  // A few original textures are also used by the shop. Only serve exact
  // URLs in this build's shared set. No bay-specific or night assets here.
  const shared = new Map(manifest.filter(([file,,,group]) => !group && file.includes('/ithaca-shop/'))
    .map(entry => [new URL(entry[0], document.baseURI).href, entry]));
  window.addEventListener('ithaca:shared-art', ({ detail }) => {
    const entry = shared.get(detail.url);
    if (entry) detail.task = request(entry, detail.background).catch(error => {
      if (error.name === 'AbortError') throw error;
      return request(entry, detail.background, true);
    });
  });
  // A bounded head start for both destinations. Reuse the same promises as
  // the shop and each bay, without parsing the engine or decoding any images.
  window.addEventListener('ithaca:prime-art', async () => {
    const water = [...shared.values()].filter(([file])=>/\/bay-(depth|light)-art\.webp$/.test(file));
    const engine = manifest.find(([file,,,group])=>!group && /\/engine-[a-f0-9]+\.json$/.test(file));
    let budget = 4600000;
    for (const entry of [...water,engine]) {
      if (!entry || active || target || document.hidden || entry[1]>budget) break;
      budget -= entry[1];
      try { await request(entry,true); }
      catch { break; } // The interactive path can retry just this item.
    }
  }, {once:true});
  function evictLater() {
    clearTimeout(idle);
    idle = setTimeout(()=>{ if (!active && !target) cache.clear(); },60000);
  }
  function select(bay) {
    generation++;
    target = bay;
    clearTimeout(idle);
    for (const {controller,group} of pending.values()) {
      // A brief suspension stops the queue but lets in-flight downloads finish.
      if ((bay==='trident' || bay==='shipwreck') && group && group!==bay) controller.abort();
    }
    if (!bay) evictLater();
  }
  window.addEventListener('ithaca:prepare-fishing', ({detail:bay}) => {
    if (active || bay===target) return;
    select(bay);
    if (!bay) return;
    const current = generation;
    // Once the market and workshop are ready, stream shared assets then both
    // day packs. Only the selected bay is ever assembled in the live frame.
    const both = bay==='both';
    const work = manifest.filter(([file,,,group]) =>
      (!group || (both ? group==='trident' || group==='shipwreck' : group===bay)) && !cache.has(file))
      .sort((a,b)=>(both ? -1 : 1)*(Number(!!b[3])-Number(!!a[3])) || b[1]-a[1]);
    async function read() {
      while (current===generation && work.length) {
        const entry=work.shift();
        try { await request(entry,true); }
        catch { /* Optional. The interactive path retries missing files. */ }
      }
    }
    // Leave room for scrolling, map uploads and the progression of the intro.
    void Promise.all([read(),read()]);
  });

  function connect(frame, port) {
    const bay = new URL(frame.src).searchParams.get('bay') === 'shipwreck' ? 'shipwreck' : 'trident';
    const split = frame.hasAttribute('data-first-day');
    if (split) frame.dataset.nightPending = 'true';
    active = frame;
    select(bay);
    const watcher = new MutationObserver(() => {
      if (frame.isConnected) return;
      watcher.disconnect();
      port.close();
      if (frame!==active) return;
      active = undefined;
      select(null);
      for (const item of pending.values()) item.controller.abort();
    });
    watcher.observe(frame.parentElement, {childList:true});
    function retryNight() {
      if (!frame.isConnected) return;
      frame.addEventListener('retry-night-art', () => load(true), { once:true });
      frame.dispatchEvent(new Event('night-art-error'));
    }
    async function load(night) {
      const blobs = new Array(manifest.length).fill(null);
      let failed = false;
      const valid = () => !failed && frame===active && frame.isConnected;
      let next = 0;
      async function read() {
        while (next < manifest.length && valid()) {
          const i = next++;
          const entry = manifest[i], group = entry[3];
          if (group && group!=='night' && group!==bay) continue;
          if (split && (group==='night') !== night) continue;
          // Retry only the failed file. Keep all other transfers and decoded
          // slots, even if the original request started during the approach.
          for (let attempt=0; valid(); attempt++) {
            try {
              blobs[i] = await request(entry,night,attempt>0);
              break;
            } catch (error) {
              if (!valid()) return;
              if (attempt>=2 || error.name==='AbortError') throw error;
              await new Promise(resolve=>setTimeout(resolve,attempt ? 900 : 300));
            }
          }
          if (valid()) frame.dispatchEvent(new Event('fishing-progress'));
        }
      }
      const timer = night ? setTimeout(()=>{
        for (const item of pending.values()) if (item.group==='night') item.controller.abort();
      },90000) : 0;
      try {
        await Promise.all(Array.from({length:night ? 3 : 6},read));
        if (valid()) port.postMessage({blobs,night,split,bay});
      } catch (error) {
        failed = true;
        if (frame!==active || !frame.isConnected) return;
        console.warn('Ithaca fishing art',bay,error);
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
function assembleBay(engine, fragments) {
  return engine.replace(/__ITHACA_BAY_([a-zA-Z0-9]+)__/g, (_, key)=>fragments[key]||'');
}

function openScene(assemble) {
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
    if (!Array.isArray(blobs) || blobs.length < 3 || !blobs.every(b => b === null || b instanceof Blob)) {
      parent.postMessage({ type: 'open-blocked', reason: 'Не загрузились изображения рыбалки.' }, '*');
      port.close();
      return;
    }
    // The host sends three layout entries after the art slots. Read their
    // positions from the actual response so a cached loader cannot impose
    // another release's artwork count on this scene.
    const count = blobs.length - 3;
    if (data.night) {
      try { await installNight(blobs); port.postMessage('night-ready'); port.close(); }
      catch { port.postMessage('night-error'); }
      return;
    }
    const selected = new URL(location.href).searchParams.get('bay')==='shipwreck' ? 'shipwreck' : 'trident';
    let source;
    try {
      if (data.bay!==selected) throw Error('Bay mismatch');
      const [engine,locationData] = await Promise.all([
        blobs[count].text(), blobs[count+(selected==='trident'?1:2)].text(),
      ]);
      const fragments = JSON.parse(locationData);
      source = assemble(JSON.parse(engine), fragments);
    } catch {
      parent.postMessage({type:'open-blocked',reason:'Не загрузилась бухта.'},'*');
      port.close();
      return;
    }
    // All unfilled slots now belong to night-only images. Give them no src
    // until the daytime deck is usable, so they cannot delay window.load.
    if (data.split) source = source.replace(/src="__ITHACA_ART_(\d+)__"/g,
      (tag, i) => blobs[i] ? tag : 'data-night-slot="' + i + '"');
    const urls = blobs.slice(0,count).map(blob => blob && URL.createObjectURL(blob));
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
module.exports = { serveArt, openScene, assembleBay };
