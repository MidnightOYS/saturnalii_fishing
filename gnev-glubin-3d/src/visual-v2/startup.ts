import { pageGraphics } from './graphics';
import { createMenuFrame } from './menu';

// These are generated from the same public files Vite ships. No HEAD requests
// or guesses when Content-Length is missing on a cache hit.
declare const __ITHACA_MOVIE_BYTES__: Record<string, number>;
const cover = document.getElementById('priliv')!;
const water = document.getElementById('priliv-water')!;
const notice = document.getElementById('menu-retry')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const urls = new Set<string>();
const profile = pageGraphics();

addEventListener('pagehide', event => {
  if (!event.persisted) for (const url of urls) URL.revokeObjectURL(url);
});

type Movie = {
  path: string; total: number; loaded: number;
  url?: string; ready?: boolean; retry?: boolean;
};

function movie(path: string): Movie {
  return { path, loaded: 0, total: __ITHACA_MOVIE_BYTES__[path.split('?')[0]] };
}

async function background() {
  if (reduced.matches || profile.posterOnly) return;
  let uhd = profile.height === 2160;
  if (uhd && navigator.mediaCapabilities?.decodingInfo) {
    try {
      const result = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: {
        contentType: 'video/mp4; codecs="avc1.640034"', width: 3840, height: 2160,
        bitrate: 13700000, framerate: 60,
      }});
      uhd = result.supported && result.smooth;
    } catch { uhd = false; }
  }
  return movie(uhd ? 'ithaca-menu/tide-4k.mp4' : 'ithaca-menu/tide-1080.mp4');
}

function fetchMovie(item: Movie, progress: () => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let timer: number;
    const touch = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => xhr.abort(), 22000);
    };
    const fail = () => {
      clearTimeout(timer);
      item.retry = true;
      reject(new Error('Не удалось загрузить видео.'));
    };
    xhr.open('GET', item.path);
    xhr.responseType = 'blob';
    if (item.retry) xhr.setRequestHeader('Cache-Control', 'no-cache');
    xhr.onloadstart = touch;
    xhr.onprogress = event => {
      touch();
      if (event.lengthComputable && event.total) item.total = event.total;
      item.loaded = event.loaded;
      progress();
    };
    xhr.onerror = xhr.onabort = xhr.ontimeout = fail;
    xhr.onload = () => {
      clearTimeout(timer);
      if (xhr.status !== 200 || !xhr.response?.size || xhr.response.size !== item.total) return fail();
      item.loaded = xhr.response.size;
      item.url = URL.createObjectURL(xhr.response);
      urls.add(item.url!);
      progress();
      resolve();
    };
    xhr.send();
  });
}

function firstFrame(item: Movie, video: HTMLVideoElement) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => finish(false), 20000);
    const events = new AbortController();
    function finish(ok: boolean) {
      events.abort();
      clearTimeout(timer);
      if (ok && video.readyState >= 2) {
        video.dataset.prepared = item.url;
        item.ready = true;
        resolve();
      } else {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(item.url!);
        urls.delete(item.url!);
        item.url = undefined;
        item.loaded = 0;
        item.retry = true;
        reject(new Error('Не удалось открыть видео.'));
      }
    }
    video.addEventListener('loadeddata', () => finish(true), { signal: events.signal });
    video.addEventListener('error', () => finish(false), { signal: events.signal });
    video.muted = true;
    video.preload = 'auto';
    video.src = item.url!;
  });
}

function prepareMenu() {
  const frame = createMenuFrame();
  frame.id = 'opening-menu';
  frame.inert = true;
  frame.title = 'Подготовка меню';
  return new Promise<HTMLIFrameElement>((resolve, reject) => {
    const events = new AbortController();
    function fail() {
      if (events.signal.aborted) return;
      clearTimeout(timer);
      events.abort();
      frame.remove();
      reject(new Error('Не удалось открыть меню.'));
    }
    const timer = window.setTimeout(fail, 18000);
    window.addEventListener('message', async event => {
      if (event.source !== frame.contentWindow || event.origin !== location.origin ||
          event.data?.channel !== 'ithaca-menu' || event.data.type !== 'ready') return;
      const doc = frame.contentDocument;
      if (!doc?.querySelector('#tide')) return fail();
      try {
        const song = doc.querySelector<HTMLAudioElement>('#song');
        if (song) song.preload = 'auto';
        await Promise.all([doc.fonts.ready, ...Array.from(doc.images, image => image.decode())]);
      } catch { return fail(); }
      if (events.signal.aborted) return;
      clearTimeout(timer);
      events.abort();
      resolve(frame);
    }, { signal: events.signal });
    frame.addEventListener('error', fail, { signal: events.signal });
    document.body.append(frame);
  });
}

function retry(message: string, action: () => void) {
  notice.querySelector('p')!.textContent = message;
  const button = notice.querySelector('button')!;
  notice.hidden = false;
  button.onclick = () => {
    button.onclick = null;
    notice.hidden = true;
    action();
  };
  button.focus({ preventScroll: true });
}

async function start() {
  const fonts = document.querySelector<HTMLLinkElement>('#game-fonts')!;
  // Phones keep the original streaming launch.
  if (matchMedia('(pointer:coarse) and (max-width:760px)').matches) {
    cover.remove();
    fonts.media = 'all';
    await import('./main');
    return;
  }
  const compact = profile.slow || matchMedia('(max-width:760px), (max-height:500px)').matches;
  const film = movie('visual-v2/intro/' + (compact ? 'prologue-720.mp4' : 'prologue.mp4') + '?v=sonilo');
  const tide = await background();
  const items = tide ? [tide, film] : [film];
  let frame: HTMLIFrameElement | undefined;
  let shown = 0;
  function fill(fraction: number) {
    shown = Math.max(shown, Math.min(1, fraction));
    water.style.transform = 'translate3d(0,calc(' + ((1 - shown) * 100).toFixed(4) + '% - var(--band)),0)';
    water.setAttribute('aria-valuenow', String(Math.floor(shown * 100)));
  }
  function progress() {
    const loaded = items.reduce((sum, item) => sum + Math.min(item.total, item.loaded), 0);
    fill(.925 * loaded / items.reduce((sum, item) => sum + item.total, 0));
  }
  async function attempt() {
    const menu = frame ? Promise.resolve(frame) : prepareMenu().then(value => frame = value);
    const results = await Promise.allSettled([menu, ...items.map(async item => {
      if (item.ready) return;
      if (!item.url) await fetchMovie(item, progress);
      const doc = item === film ? document : (await menu).contentDocument!;
      await firstFrame(item, doc.querySelector<HTMLVideoElement>(item === film ? '#intro-film' : '#tide')!);
    })]);
    const failed = results.find(result => result.status === 'rejected');
    if (failed) return retry(failed.reason.message, () => { void attempt().catch(loadError); });
    performance.mark('ithaca:opening-ready');
    fonts.media = 'all';
    // Keep game code and GPU work out of the movie downloads. The menu takes
    // ownership of the already prepared iframe and reveals it when it's ready.
    await import('./main');
    cover.classList.add('full');
    fill(1);
    if (!reduced.matches) await new Promise(resolve => setTimeout(resolve, 590));
    frame!.dispatchEvent(new Event('ithaca:open-menu'));
  }
  await attempt();
}

function loadError(error: unknown) {
  console.error(error);
  retry('Не удалось открыть игру.', () => location.reload());
}
void start().catch(loadError);
