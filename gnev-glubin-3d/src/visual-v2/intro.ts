import { pageGraphics } from './graphics';
import './intro.css';

const REVEAL_MS = 1150;
const SLOW_LOAD_MS = 20000;
type Phase = 'film' | 'ascent' | 'logo' | 'loading' | 'reveal';

export function mountIntro(assetRoot: URL, reducedMotion: MediaQueryList, onFinish: () => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#game-intro')!;
  const film = dialog.querySelector<HTMLVideoElement>('#intro-film')!;
  const logo = dialog.querySelector<HTMLVideoElement>('#intro-logo')!;
  const audio = dialog.querySelector<HTMLButtonElement>('#intro-audio')!;
  const play = dialog.querySelector<HTMLButtonElement>('#intro-play')!;
  const skip = dialog.querySelector<HTMLButtonElement>('#intro-skip')!;
  const reload = dialog.querySelector<HTMLButtonElement>('#intro-reload')!;
  const status = dialog.querySelector<HTMLElement>('#intro-status')!;
  let phase: Phase = 'film';
  let finishedLoading = false;
  let revealAt = 0;
  let ascentAt = 0;
  let slowLoadTimer = 0;
  let ascent: Animation | undefined;
  let stopWatching = () => {};
  let retryPlayback = () => {};

  function show(next: Phase) {
    phase = next;
    dialog.dataset.phase = next;
    audio.hidden = next !== 'film' && next !== 'logo';
    play.hidden = true;
    reload.hidden = true;
    skip.hidden = next !== 'film' && next !== 'logo';
    skip.textContent = next === 'logo' ? 'Пропустить логотип' : 'Пропустить видео';
    status.textContent = next === 'loading' ? 'Загружаем гавань…' : '';
  }

  function release(video: HTMLVideoElement) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  function watch(video: HTMLVideoElement, done: () => void, stallLimit: number) {
    const events = new AbortController();
    const { signal } = events;
    let position = video.currentTime;
    let lastProgress = performance.now();
    let needsGesture = false;
    const finished = () => {
      stopWatching();
      done();
    };
    video.addEventListener('ended', finished, { signal });
    video.addEventListener('error', finished, { signal });
    document.addEventListener('visibilitychange', () => { lastProgress = performance.now(); }, { signal });
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (document.hidden || needsGesture || video.currentTime !== position) {
        position = video.currentTime;
        lastProgress = now;
      } else if (now - lastProgress > stallLimit) finished();
    }, 1000);
    stopWatching = () => {
      events.abort();
      window.clearInterval(timer);
    };
    retryPlayback = () => {
      lastProgress = performance.now();
      void video.play().then(() => {
        if (signal.aborted) return;
        needsGesture = false;
        play.hidden = true;
      }).catch(error => {
        if (signal.aborted) return;
        if (error.name !== 'NotAllowedError') {
          finished();
          return;
        }
        if (!video.muted) {
          video.muted = true;
          audio.setAttribute('aria-pressed', 'false');
          retryPlayback();
          return;
        }
        needsGesture = true;
        play.hidden = false;
      });
    };
    retryPlayback();
  }

  function finish() {
    dialog.close();
    onFinish();
  }

  function revealWhenReady() {
    if (!dialog.open || phase !== 'loading' || !finishedLoading) return;
    window.clearTimeout(slowLoadTimer);
    revealAt = performance.now();
    show('reveal');
  }

  function finishLogo() {
    if (phase !== 'logo') return;
    stopWatching();
    release(logo);
    show('loading');
    if (finishedLoading) revealWhenReady();
    else {
      status.focus({ preventScroll: true });
      slowLoadTimer = window.setTimeout(() => {
        status.textContent = 'Гавань всё ещё загружается…';
        reload.hidden = false;
      }, SLOW_LOAD_MS);
    }
  }

  function loadLogo() {
    if (logo.hasAttribute('src')) return;
    logo.preload = 'auto';
    logo.src = new URL('intro/logo.mp4', assetRoot).href;
  }

  async function enterSky() {
    if (phase !== 'film') return;
    stopWatching();
    film.pause();
    ascentAt = performance.now();
    show('ascent');
    loadLogo();
    if (!reducedMotion.matches) await animateAscent();
    if (!dialog.open) return;
    logo.muted = film.muted;
    film.hidden = true;
    release(film);
    show('logo');
    skip.focus({ preventScroll: true });
    watch(logo, finishLogo, 14000);
  }

  async function animateAscent() {
    const endFlight = () => ascent?.finish();
    try {
      ascent = film.animate([
        { transform: 'translateY(0)', opacity: 1, filter: 'none' },
        { transform: 'translateY(19%) scale(1.035)', opacity: 1, filter: 'url(#intro-motion-blur)', offset: .37 },
        { transform: 'translateY(112%) scale(1.07)', opacity: 0, filter: 'url(#intro-motion-blur)' },
      ], { duration: 360, easing: 'cubic-bezier(.58,.04,.62,1)' });
      reducedMotion.addEventListener('change', endFlight);
      await ascent.finished;
    } catch { /* Continue if the browser interrupts the animation. */ }
    finally {
      reducedMotion.removeEventListener('change', endFlight);
      ascent = undefined;
    }
  }

  function skipVideo() {
    if (phase === 'film') void enterSky();
    else if (phase === 'logo') finishLogo();
  }

  skip.addEventListener('click', skipVideo);
  reload.addEventListener('click', () => location.reload());
  dialog.addEventListener('cancel', event => { event.preventDefault(); skipVideo(); });
  play.addEventListener('click', () => retryPlayback());
  audio.addEventListener('click', () => {
    const video = phase === 'film' ? film : logo;
    video.muted = !video.muted;
    audio.setAttribute('aria-pressed', String(!video.muted));
    retryPlayback();
  });
  film.addEventListener('playing', loadLogo);

  function begin() {
    if (dialog.open) return;
    finishedLoading = false;
    film.hidden = false;
    film.muted = false;
    audio.setAttribute('aria-pressed', 'true');
    show('film');
    dialog.showModal();
    film.preload = 'auto';
    const compact = pageGraphics().slow || matchMedia('(max-width: 760px), (max-height: 500px)').matches;
    const filmUrl = new URL(compact ? 'intro/prologue-720.mp4' : 'intro/prologue.mp4', assetRoot);
    filmUrl.searchParams.set('v', 'sonilo');
    film.src = filmUrl.href;
    watch(film, () => { void enterSky(); }, 25000);
  }

  return {
    begin,
    get active() { return dialog.open; },
    get logoFrame() { return dialog.open && phase === 'logo' && logo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? logo : null; },
    cloudCover(now: number) {
      if (!dialog.open || phase === 'film') return 0;
      if (phase === 'ascent' && !reducedMotion.matches) return Math.min(1, Math.max(0, (now - ascentAt) / 320));
      if (phase !== 'reveal') return 1;
      const t = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - revealAt) / REVEAL_MS));
      if (t === 1) finish();
      return 1 - t * t * (3 - 2 * t);
    },
    loaded() {
      finishedLoading = true;
      revealWhenReady();
    },
    failed() {
      if (!dialog.open) return;
      window.clearTimeout(slowLoadTimer);
      stopWatching();
      ascent?.cancel();
      release(film);
      release(logo);
      dialog.close();
    },
  };
}
