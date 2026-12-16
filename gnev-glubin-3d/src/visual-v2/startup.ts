import { prepareShoreFilm } from './fishing/shore-film';
import { pageGraphics } from './graphics';
import { primeMarket } from './ithaca-shop/market-art';
import { prologuePath, selectPrologue, smallerPrologue } from './prologue';
import { createMenuFrame } from './menu';
import { openingFile, savedMovie, storeMovie, forgetMovie } from './opening-cache';

const cover = document.getElementById('priliv')!;
const water = document.getElementById('priliv-water')!;
const notice = document.getElementById('menu-retry')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const urls = new Set<string>();
const profile = pageGraphics();

addEventListener('pagehide', event => {
  if (!event.persisted) for (const url of urls) URL.revokeObjectURL(url);
});

type Movie = ReturnType<typeof openingFile> & {
  total: number; loaded: number;
  blob?: Blob; fromCache?: boolean; ready?: boolean; retry?: boolean;
};

function movie(path: string): Movie {
  const file = openingFile(path);
  return { ...file, loaded: 0, total: file.bytes };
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
  return new Promise<Blob>((resolve, reject) => {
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
      progress();
      resolve(xhr.response);
    };
    xhr.send();
  });
}

class FrameError extends Error {}

function firstFrame(blob: Blob, target?: HTMLVideoElement) {
  const video = target ?? document.createElement('video');
  return new Promise<void>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const timer = window.setTimeout(() => finish(false), 20000);
    const events = new AbortController();
    function finish(ok: boolean) {
      events.abort();
      clearTimeout(timer);
      const decoded = ok && video.readyState >= 2;
      if (decoded && target) {
        video.dataset.prepared = url;
        urls.add(url);
        resolve();
      } else {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(url);
        if (decoded) resolve(); // Validate the cove, but keep no idle decoder.
        else reject(new FrameError('Не удалось открыть видео.'));
      }
    }
    video.addEventListener('loadeddata', () => finish(true), { signal: events.signal });
    video.addEventListener('error', () => finish(false), { signal: events.signal });
    video.muted = true;
    video.preload = 'auto';
    video.src = url;
  });
}

async function prepareMovie(item: Movie, progress: () => void, target?: () => Promise<HTMLVideoElement>) {
  if (item.ready) return;
  if (!item.blob && !item.retry) {
    item.blob = await savedMovie(item);
    if (item.blob) {
      item.fromCache = true;
      item.loaded = item.blob.size;
      progress();
    }
  }
  // A failed iframe can be retried without losing downloaded video data.
  for (;;) {
    const blob = item.blob ??= await fetchMovie(item, progress);
    const video = await target?.();
    try {
      await firstFrame(blob, video);
      if (target) item.blob = undefined;
      item.ready = true;
      if (!item.fromCache) void storeMovie(item, blob);
      return;
    } catch (error) {
      item.blob = undefined;
      item.loaded = 0;
      item.retry = true;
      // Even a full-size local copy can be corrupt. Only that case gets one
      // automatic network attempt. Network failures use the batch backoff.
      if (!item.fromCache) throw error;
      item.fromCache = false;
      void forgetMovie(item);
    }
  }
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
        await Promise.all([doc.fonts.ready, ...Array.from(doc.images, image =>
          image.closest('#credits') ? image.decode().catch(() => {}) : image.decode())]);
      } catch { return fail(); }
      if (events.signal.aborted) return;
      clearTimeout(timer);
      events.abort();
      resolve(frame);
    }, { signal: events.signal });
    frame.addEventListener('load', () => {
      // A 404 response in an iframe fires load rather than error.
      if (!frame.contentDocument?.querySelector('#tide')) fail();
    }, { signal: events.signal });
    frame.addEventListener('error', fail, { signal: events.signal });
    document.body.append(frame);
  });
}

// No demo controls. On a transient error retry only incomplete items. In
// offline mode a single online listener resumes the same batch, without polling.
async function waitForConnection() {
  if (navigator.onLine) return;
  notice.textContent = 'Ждём подключения к интернету…';
  notice.hidden = false;
  await new Promise<void>(resolve => window.addEventListener('online', () => resolve(), { once: true }));
  notice.hidden = true;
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
  void prepareShoreFilm();
  const [tide, selected] = await Promise.all([background(), selectPrologue()]);
  let filmHeight = selected;
  let film = movie(prologuePath(filmHeight));
  // One profile for both silent backgrounds. Save-Data and reduced motion
  // use the poster instead of downloading either video.
  const cove = tide && movie(tide.path.includes('tide-4k.') ?
    'ithaca-menu/team/team-cove-4k.mp4' : 'ithaca-menu/team/team-cove-1080.mp4');
  const items = tide && cove ? [tide, film, cove] : [film];
  let coveFailures = 0;
  let frame: HTMLIFrameElement | undefined;
  let shown = 0;
  function fill(fraction: number) {
    shown = Math.max(shown, Math.min(1, fraction));
    water.style.transform = 'translate3d(0,calc(' + ((1 - shown) * 100).toFixed(4) + '% - var(--band)),0)';
    water.setAttribute('aria-valuenow', String(Math.floor(shown * 100)));
  }
  let primed = false;
  window.addEventListener('ithaca:prime-art', () => { void primeMarket().catch(() => {}); }, { once: true });
  function progress() {
    const loaded = items.reduce((sum, item) => sum + Math.min(item.total, item.loaded), 0);
    const fraction = loaded / items.reduce((sum, item) => sum + item.total, 0);
    fill(.925 * fraction);
    // Speculative transfers are deliberately outside the menu readiness barrier.
    if (!primed && fraction >= 1 && !profile.slow && !document.hidden && import.meta.env.VITE_STUDIO !== '1') {
      primed = true;
      window.dispatchEvent(new Event('ithaca:prime-art'));
    }
  }
  const backoff = [700, 2500];
  let failures = 0;
  for (;;) {
    const menu = frame ? Promise.resolve(frame) : prepareMenu().then(value => frame = value);
    const results = await Promise.allSettled([menu, ...items.map(async item => {
      if (item === cove) {
        try { await prepareMovie(item, progress); }
        catch (error) {
          // A broken optional background must not lock players out of the game.
          if (!navigator.onLine || ++coveFailures < 2) throw error;
          item.ready = true;
          item.loaded = item.total;
          progress();
        }
        return;
      }
      return prepareMovie(item, progress, async () => {
        const doc = item === film ? document : (await menu).contentDocument!;
        return doc.querySelector<HTMLVideoElement>(item === film ? '#intro-film' : '#tide')!;
      });
    })]);
    // Retry a transient transfer fault once at the same resolution. A failed
    // decoder cannot use another copy of the same file. Keep all other movies.
    const filmIndex = items.indexOf(film);
    const result = results[filmIndex + 1];
    const smaller = smallerPrologue(filmHeight);
    if (result.status === 'rejected' && smaller && navigator.onLine &&
        (result.reason instanceof FrameError || (film.retry && failures > 0))) {
      filmHeight = smaller;
      film = items[filmIndex] = movie(prologuePath(filmHeight));
      failures = 0;
      continue;
    }
    const failed = results.find(result => result.status === 'rejected');
    if (failed) {
      if (!navigator.onLine) {
        failures = 0;
        await waitForConnection();
        continue;
      }
      if (failures === backoff.length) throw failed.reason;
      await new Promise(resolve => setTimeout(resolve, backoff[failures++]));
      continue;
    }
    break;
  }
  if (cove?.blob) {
    frame!.contentWindow!.postMessage({ channel: 'ithaca-menu', type: 'teamVideo', blob: cove.blob }, location.origin);
    cove.blob = undefined;
  }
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

function loadError(error: unknown) {
  console.error(error);
  notice.textContent = 'Не удалось открыть игру. Проверьте соединение и обновите страницу.';
  notice.hidden = false;
}
void start().catch(loadError);
