import { prepareShoreFilm } from './fishing/shore-film';
import { pageGraphics } from './graphics';
import { primeMarket } from './ithaca-shop/market-art';
import { preferredPrologue, prologuePath } from './prologue';
import { transferWatch } from './opening-transfer';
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
};

function movie(path: string): Movie {
  const file = openingFile(path);
  return { ...file, loaded: 0, total: file.bytes };
}

class MovieError extends Error {}
class SlowTransfer extends MovieError {}

function fetchMovie(item: Movie, progress: () => void, retry: boolean) {
  return new Promise<Blob>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const check = transferWatch();
    let started: number, timer: number;
    let problem: 'slow' | 'stalled' | undefined;
    function fail() {
      clearInterval(timer);
      reject(problem ? new SlowTransfer(problem) : new MovieError('Не удалось загрузить видео.'));
    }
    xhr.open('GET', item.path);
    xhr.responseType = 'blob';
    if (retry) xhr.setRequestHeader('Cache-Control', 'no-cache');
    xhr.onloadstart = () => {
      started = performance.now();
      timer = window.setInterval(() => {
        problem = check(performance.now() - started, item.loaded, item.total);
        if (!problem) return;
        xhr.abort();
      }, 1000);
    };
    xhr.onprogress = event => {
      item.loaded = event.loaded;
      progress();
    };
    xhr.onerror = xhr.onabort = xhr.ontimeout = fail;
    xhr.onload = () => {
      clearInterval(timer);
      if (xhr.status !== 200 || xhr.response?.size !== item.bytes) return fail();
      item.loaded = item.total;
      progress();
      resolve(xhr.response);
    };
    xhr.send();
  });
}

function firstFrame(source: Blob | string, target?: HTMLVideoElement) {
  const video = target ?? document.createElement('video');
  return new Promise<void>((resolve, reject) => {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    const timer = window.setTimeout(() => finish(false), 8000);
    const events = new AbortController();
    function finish(ok: boolean) {
      events.abort();
      clearTimeout(timer);
      const decoded = ok && video.readyState >= 2;
      if (decoded && target) {
        video.dataset.prepared = url;
        if (typeof source !== 'string') urls.add(url);
        resolve();
      } else {
        video.removeAttribute('src');
        video.load();
        if (typeof source !== 'string') URL.revokeObjectURL(url);
        if (decoded) resolve(); // Validate the cove without retaining another decoder.
        else reject(new MovieError('Не удалось открыть видео.'));
      }
    }
    video.addEventListener('loadeddata', () => finish(true), { signal: events.signal });
    video.addEventListener('error', () => finish(false), { signal: events.signal });
    video.muted = true;
    video.preload = 'auto';
    video.src = url;
  });
}

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function prepareMovie(item: Movie, progress: () => void, target?: () => Promise<HTMLVideoElement>) {
  const cached = await savedMovie(item);
  let blob = cached;
  if (blob) {
    item.loaded = blob.size;
    progress();
  } else {
    let retry = false;
    while (!blob) {
      item.loaded = 0;
      try {
        blob = await fetchMovie(item, progress, retry);
      } catch (error) {
        if (!navigator.onLine) { await waitForConnection(); continue; }
        // A stalled or trickling transfer calls for a smaller movie or a poster.
        if (retry || error instanceof SlowTransfer) throw error;
        retry = true;
        await delay(700);
      }
    }
  }
  const video = await target?.();
  try {
    await firstFrame(blob, video);
  } catch (error) {
    if (cached) void forgetMovie(item);
    // Some decoders accept the original MP4 but reject a Blob URL. Use the
    // same versioned address and HTTP cache, only after an actual frame error.
    if (!video) throw new MovieError('Не удалось открыть фон команды.', { cause: error });
    // The menu player lives inside an iframe with its own relative base.
    await firstFrame(new URL(item.path, document.baseURI).href, video);
    return;
  }
  if (!cached) void storeMovie(item, blob);
  if (!target) return blob;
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

async function menuWithRetry() {
  const backoff = [700, 2500];
  let failures = 0;
  for (;;) {
    try { return await prepareMenu(); }
    catch (error) {
      if (!navigator.onLine) { await waitForConnection(); failures = 0; continue; }
      if (failures === backoff.length) throw error;
      await delay(backoff[failures++]);
    }
  }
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
  const menu = menuWithRetry();
  const tide = !reduced.matches && !profile.posterOnly ? movie('ithaca-menu/tide-1080.mp4') : undefined;
  const cove = tide && movie('ithaca-menu/team/team-cove-1080.mp4');
  const filmHeight = preferredPrologue();
  const film = movie(prologuePath(filmHeight));
  const items = tide && cove ? [tide, film, cove] : [film];
  let shown = 0;
  function fill(fraction: number) {
    shown = Math.max(shown, Math.min(1, fraction));
    water.style.transform = 'translate3d(0,calc(' + ((1 - shown) * 100).toFixed(4) + '% - var(--band)),0)';
    water.setAttribute('aria-valuenow', String(Math.floor(shown * 100)));
  }
  let primed = false;
  window.addEventListener('ithaca:prime-art', () => { void primeMarket().catch(() => {}); }, { once: true });
  let degraded = false;
  function progress() {
    const total = items.reduce((sum, item) => sum + item.total, 0);
    const loaded = items.reduce((sum, item) => sum + Math.min(item.total, item.loaded), 0);
    const fraction = total ? loaded / total : 0;
    fill(.925 * fraction);
    if (!primed && !degraded && fraction >= 1 && !profile.slow && !document.hidden && import.meta.env.VITE_STUDIO !== '1') {
      primed = true;
      window.dispatchEvent(new Event('ithaca:prime-art'));
    }
  }

  // Each transfer can retry or step down without waiting for the others.
  // Never confuse an unavailable movie with a broken menu document.
  async function prepare(item: Movie, target?: () => Promise<HTMLVideoElement>): Promise<Blob | undefined> {
    try { return await prepareMovie(item, progress, target); }
    catch (error) {
      if (!(error instanceof MovieError)) throw error;
      degraded = true;
      if (item === film && filmHeight === 1080) {
        const smaller = movie(prologuePath(720));
        items[items.indexOf(film)] = smaller;
        return prepare(smaller, target);
      }
      item.loaded = item.total = 0;
      progress();
      if (item === tide) (await menu).dataset.posterOnly = 'true';
      else if (target) (await target()).dataset.unavailable = 'true';
      return undefined;
    }
  }
  const [frame, teamVideo] = await Promise.all([
    menu,
    cove && prepare(cove),
    prepare(film, async () => document.querySelector<HTMLVideoElement>('#intro-film')!),
    tide && prepare(tide, async () => (await menu).contentDocument!.querySelector<HTMLVideoElement>('#tide')!),
  ]);
  if (teamVideo) {
    frame.contentWindow!.postMessage({ channel: 'ithaca-menu', type: 'teamVideo', blob: teamVideo }, location.origin);
  }
  performance.mark('ithaca:opening-ready');
  fonts.media = 'all';
  // Keep game code and GPU work out of the movie downloads. The menu takes
  // ownership of the already prepared iframe and reveals it when it's ready.
  await import('./main');
  cover.classList.add('full');
  fill(1);
  if (!reduced.matches) await new Promise(resolve => setTimeout(resolve, 590));
  frame.dispatchEvent(new Event('ithaca:open-menu'));
}

function loadError(error: unknown) {
  console.error(error);
  notice.textContent = 'Не удалось открыть игру. Проверьте соединение и обновите страницу.';
  notice.hidden = false;
}
void start().catch(loadError);
