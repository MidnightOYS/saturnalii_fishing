import { pageGraphics } from './graphics';
import type { SceneTransition } from './scene-transition';
import './intro.css';

const COVER_START = 2.64;
const SLOW_LOAD_MS = 20000;
type Phase = 'film' | 'logo' | 'loading' | 'reveal';

// Check the decoder before assigning a URL. Never download a second profile.
async function logoHeight() {
  const { height } = pageGraphics();
  if (height === 1080 || !navigator.mediaCapabilities?.decodingInfo) return height;
  const uhd = height === 2160;
  try {
    const info = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: {
      contentType: uhd ? 'video/mp4; codecs="avc1.640034"' : 'video/mp4; codecs="avc1.640033"',
      height, width: uhd ? 3840 : 2560, bitrate: uhd ? 22000000 : 10000000, framerate: 60,
    } });
    return info.supported && info.smooth ? height : 1080;
  } catch { return height; }
}

export function mountIntro(assetRoot: URL, reducedMotion: MediaQueryList, transition: SceneTransition,
  volume: () => number, onFinish: () => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#game-intro')!;
  const film = dialog.querySelector<HTMLVideoElement>('#intro-film')!;
  const logo = dialog.querySelector<HTMLVideoElement>('#intro-logo')!;
  const audio = dialog.querySelector<HTMLButtonElement>('#intro-audio')!;
  const play = dialog.querySelector<HTMLButtonElement>('#intro-play')!;
  const skip = dialog.querySelector<HTMLButtonElement>('#intro-skip')!;
  const reload = dialog.querySelector<HTMLButtonElement>('#intro-reload')!;
  const status = dialog.querySelector<HTMLElement>('#intro-status')!;
  const reveal = new Audio();
  let banks: ReturnType<SceneTransition['overLogo']> | undefined;
  let phase: Phase = 'film';
  let rendered = false;
  let skipped = false;
  let muted = false;
  let slowLoadTimer = 0;
  let sequence = 0;
  let preparing: Promise<void> | undefined;
  let stopWatching = () => {};
  let retryPlayback = () => {};
  const still = () => reducedMotion.matches || pageGraphics().posterOnly;
  const source = (name: string) => new URL('intro/' + name, assetRoot).href;

  function show(next: Phase) {
    phase = next;
    dialog.dataset.phase = next;
    audio.hidden = skip.hidden = next !== 'film' && next !== 'logo';
    play.hidden = reload.hidden = true;
    skip.textContent = next === 'logo' ? 'Пропустить логотип' : 'Пропустить видео';
    status.textContent = '';
  }

  function release(media: HTMLMediaElement) {
    if (!media.hasAttribute('src')) return;
    media.pause();
    media.removeAttribute('src');
    media.load();
  }

  function syncSound() {
    const gain = volume();
    for (const media of [film, logo, reveal]) {
      media.volume = gain;
      media.muted = muted || !gain;
    }
    audio.setAttribute('aria-pressed', String(!film.muted));
    audio.disabled = !gain;
    if (!reveal.muted && !still() && !reveal.hasAttribute('src')) {
      reveal.preload = 'auto';
      reveal.src = source('sunlit-reveal.m4a');
    }
  }

  function prepareLogo() {
    if (still()) return;
    const run = sequence;
    return preparing ??= logoHeight().then(height => {
      if (run !== sequence || !dialog.open || still() || (phase !== 'film' && phase !== 'logo')) return;
      logo.preload = 'auto';
      logo.src = source('sunlit-' + height + '.mp4');
    });
  }

  function finish() {
    if (!dialog.open) return;
    dialog.close();
    onFinish();
  }

  function revealWhenReady() {
    if (!dialog.open || phase !== 'loading' || !rendered || document.hidden) return;
    window.clearTimeout(slowLoadTimer);
    show('reveal');
    const crossing = banks;
    if (!crossing || still()) {
      crossing?.release();
      banks = undefined;
      release(reveal);
      finish();
      return;
    }
    // The movie contains only the logo mix. This sound follows the real
    // opening, even if the player spent several seconds behind the clouds.
    if (!skipped && !reveal.muted && reveal.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      void reveal.play().catch(() => release(reveal));
    } else release(reveal);
    void crossing.reveal().finally(() => {
      if (banks !== crossing) return;
      banks = undefined;
      finish();
    });
  }

  function finishLogo() {
    if (phase !== 'logo' || !dialog.open) return;
    stopWatching();
    if (!still()) {
      banks ??= transition.overLogo(dialog);
      banks.hold();
    } else {
      banks?.release();
      banks = undefined;
    }
    show('loading');
    film.hidden = true;
    release(film);
    release(logo);
    delete logo.dataset.ready;
    status.focus({ preventScroll: true });
    slowLoadTimer = window.setTimeout(() => {
      status.textContent = 'Гавань всё ещё загружается…';
      reload.hidden = false;
    }, SLOW_LOAD_MS);
    revealWhenReady();
  }

  function paint(video: HTMLVideoElement, time: number) {
    if (video === film) {
      // Dissolve the last half-second of the actual prologue into frame zero.
      if (still() || !logo.dataset.ready || !Number.isFinite(film.duration)) return;
      const t = Math.min(1, Math.max(0, (film.duration - time) / .54));
      if (t < 1) film.style.opacity = String(t * t * (3 - 2 * t));
      return;
    }
    if (time < COVER_START || still() || document.hidden) return;
    banks ??= transition.overLogo(dialog);
    banks.seek((time - COVER_START) * 1000);
  }

  function watch(video: HTMLVideoElement, done: () => void, stallLimit: number) {
    const events = new AbortController();
    const { signal } = events;
    let position = video.currentTime;
    let lastProgress = performance.now();
    let needsGesture = false;
    const finished = () => {
      if (signal.aborted) return;
      stopWatching();
      done();
    };
    video.addEventListener('ended', finished, { signal });
    video.addEventListener('error', finished, { signal });
    const nativeFrames = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    let handle = 0;
    function frame(_now: number, info?: VideoFrameCallbackMetadata) {
      if (signal.aborted) return;
      paint(video, info?.mediaTime ?? video.currentTime);
      handle = nativeFrames ? video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame);
    }
    frame(performance.now());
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
      if (nativeFrames) video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
      retryPlayback = () => {};
    };
    retryPlayback = () => {
      if (document.hidden || signal.aborted) return;
      lastProgress = performance.now();
      void video.play().then(() => {
        if (signal.aborted) return;
        needsGesture = false;
        play.hidden = true;
      }).catch(error => {
        if (signal.aborted || document.hidden || error.name === 'AbortError') return;
        if (error.name !== 'NotAllowedError') return finished();
        if (!video.muted) {
          muted = true;
          syncSound();
          retryPlayback();
          return;
        }
        needsGesture = true;
        play.hidden = false;
      });
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) video.pause();
      else if (!needsGesture) retryPlayback();
    }, { signal });
    if (video.error) finished();
    else retryPlayback();
  }

  async function enterLogo() {
    if (phase !== 'film' || !dialog.open) return;
    stopWatching();
    film.pause();
    show('logo');
    if (still()) return finishLogo();
    const run = sequence;
    await prepareLogo();
    if (run !== sequence || !dialog.open || dialog.dataset.phase !== 'logo') return;
    if (still() || !logo.hasAttribute('src')) return finishLogo();
    skip.focus({ preventScroll: true });
    watch(logo, finishLogo, 14000);
  }

  function skipVideo() {
    if (phase === 'film') void enterLogo();
    else if (phase === 'logo') {
      skipped = true;
      finishLogo();
    }
  }

  skip.addEventListener('click', skipVideo);
  reload.addEventListener('click', () => location.reload());
  dialog.addEventListener('cancel', event => { event.preventDefault(); skipVideo(); });
  play.addEventListener('click', () => retryPlayback());
  audio.addEventListener('click', () => {
    muted = !muted;
    syncSound();
    retryPlayback();
  });
  film.addEventListener('playing', () => { void prepareLogo(); });
  logo.addEventListener('loadeddata', () => { logo.dataset.ready = 'true'; });
  logo.addEventListener('playing', () => {
    film.hidden = true;
    release(film);
  });
  reveal.addEventListener('ended', () => release(reveal));
  reveal.addEventListener('error', () => release(reveal));
  document.addEventListener('visibilitychange', () => {
    if (phase === 'reveal') {
      banks?.setPaused(document.hidden);
      if (document.hidden) reveal.pause();
      else if (reveal.hasAttribute('src') && !reveal.ended) void reveal.play().catch(() => release(reveal));
    }
    revealWhenReady();
  });
  reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches || !dialog.open) return;
    if (phase === 'logo') finishLogo();
    if (phase === 'reveal') { banks?.release(); release(reveal); }
  });

  function begin() {
    if (dialog.open) return;
    sequence++;
    preparing = undefined;
    rendered = skipped = muted = false;
    film.hidden = false;
    film.style.opacity = '';
    release(reveal);
    syncSound();
    show('film');
    dialog.showModal();
    film.preload = 'auto';
    const compact = pageGraphics().slow || matchMedia('(max-width: 760px), (max-height: 500px)').matches;
    film.src = source(compact ? 'prologue-720.mp4?v=sonilo' : 'prologue.mp4?v=sonilo');
    watch(film, () => { void enterLogo(); }, 25000);
  }

  return {
    begin,
    get active() { return dialog.open; },
    // A cold shader compilation must not interrupt a logo already playing.
    deferRendering(first: boolean) {
      return dialog.open && phase !== 'reveal' && (!first || phase === 'logo');
    },
    loaded() {
      rendered = true;
      revealWhenReady();
    },
    failed() {
      if (!dialog.open) return;
      sequence++;
      window.clearTimeout(slowLoadTimer);
      stopWatching();
      banks?.release();
      banks = undefined;
      release(film);
      release(logo);
      release(reveal);
      delete logo.dataset.ready;
      dialog.close();
    },
  };
}
