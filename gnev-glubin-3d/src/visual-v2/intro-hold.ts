import './intro-hold.css';

const HOLD_MS = 1200;
const FLASH_MS = 110;

// Decode the two short samples during the prologue. Only a user gesture can
// open the output device. A missing or late effect never delays the action.
function holdSounds(root: URL, level: () => number) {
  let buffers: (AudioBuffer | undefined)[] | undefined;
  let context: AudioContext | undefined;
  let token = 0;
  let retired = false;
  const voices = new Map<AudioBufferSourceNode, GainNode>();

  function prepare() {
    retired = false;
    if (buffers || !level() || !window.OfflineAudioContext) return;
    let decoder: OfflineAudioContext;
    try { decoder = new OfflineAudioContext(2, 1, 48000); }
    catch { return; }
    buffers = [];
    for (const [i, name] of ['hold', 'complete'].entries()) {
      void fetch(new URL('intro/skip-' + name + '.m4a', root))
        .then(response => response.arrayBuffer())
        .then(bytes => decoder.decodeAudioData(bytes))
        .then(buffer => { buffers![i] = buffer; })
        .catch(() => { /* Visual feedback remains available offline. */ });
    }
  }

  function retireIfIdle() {
    if (retired && !voices.size && context) {
      void context.close().catch(() => {});
      context = undefined;
    }
  }

  function silence() {
    token++;
    for (const [voice, gain] of voices) {
      const now = voice.context.currentTime;
      gain.gain.setTargetAtTime(0, now, .008);
      voice.stop(now + .054);
    }
  }

  async function play(index: number) {
    if (index === 0) silence();
    if (!level() || !window.AudioContext) return;
    const id = token;
    const start = performance.now();
    try {
      const ctx = context ??= new AudioContext({latencyHint: 'interactive'});
      if (ctx.state !== 'running') await ctx.resume();
      const elapsed = (performance.now() - start) / 1000;
      const buffer = buffers?.[index];
      if (!buffer || token !== id || elapsed > .09 || document.hidden || !level()) return;
      const voice = ctx.createBufferSource();
      const gain = ctx.createGain();
      voice.buffer = buffer;
      gain.gain.value = level() * .9;
      voice.connect(gain).connect(ctx.destination);
      voices.set(voice, gain);
      voice.onended = () => {
        voices.delete(voice);
        voice.disconnect();
        gain.disconnect();
        retireIfIdle();
      };
      voice.start(ctx.currentTime, index === 0 ? elapsed : 0);
    } catch { /* The browser may refuse audio output. */ }
  }

  return {
    prepare, silence, play,
    retire() { retired = true; retireIfIdle(); },
  };
}

export function mountIntroHold(dialog: HTMLDialogElement, assets: URL, reduce: MediaQueryList,
  level: () => number, skipFilm: () => void) {
  const stage = dialog.querySelector<HTMLElement>('#intro-hold')!;
  const hit = stage.querySelector<HTMLButtonElement>('.ik-hit')!;
  const arcs = [...stage.querySelectorAll<SVGPathElement>('.ik-arc')];
  const sparks = [...stage.querySelectorAll<SVGGElement>('.ik-star')];
  let lengths: number[] | undefined;
  const sound = holdSounds(assets, level);
  let owner: number | string | undefined;
  let heldKey = '';
  let start = 0, progress = 0, raf = 0, hideTimer = 0, finishTimer = 0;

  function draw(value: number) {
    progress = Math.max(0, Math.min(1, value));
    const pixels = lengths ??= arcs.map(arc => arc.getTotalLength());
    arcs.forEach((arc, i) => {
      arc.style.strokeDashoffset = String(1 - progress);
      const point = arc.getPointAtLength(progress * pixels[i]);
      sparks[i].setAttribute('transform', 'translate(' + point.x + ' ' + point.y + ')');
    });
  }

  function hint() {
    if (stage.hidden || stage.dataset.phase !== 'idle') return;
    stage.dataset.hint = 'yes';
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => { stage.dataset.hint = 'no'; }, 3000);
  }

  function cancel() {
    if (owner === undefined) return;
    owner = undefined;
    cancelAnimationFrame(raf);
    sound.silence();
    stage.dataset.phase = 'cancel';
    const since = performance.now();
    const from = progress;
    const duration = reduce.matches ? 0 : 85 + 85 * from;
    function retract() {
      const fraction = duration ? Math.min(1, (performance.now() - since) / duration) : 1;
      draw(from * (1 - fraction) ** 2);
      if (fraction < 1) raf = requestAnimationFrame(retract);
      else {
        stage.dataset.phase = 'idle';
        hint();
      }
    }
    retract();
  }

  function complete() {
    if (owner === undefined || stage.hidden) return;
    if (document.hidden) return cancel();
    owner = undefined;
    cancelAnimationFrame(raf);
    draw(1);
    stage.dataset.phase = 'done';
    void sound.play(1);
    finishTimer = window.setTimeout(skipFilm, FLASH_MS);
  }

  function tick() {
    if (document.hidden) return cancel();
    const value = (performance.now() - start) / HOLD_MS;
    if (value >= 1) return complete();
    draw(value);
    raf = requestAnimationFrame(tick);
  }

  function begin(id: string | number) {
    if (stage.hidden || document.hidden || owner !== undefined || stage.dataset.phase === 'done') return;
    owner = id;
    start = performance.now();
    clearTimeout(hideTimer);
    cancelAnimationFrame(raf);
    stage.dataset.hint = 'no';
    stage.dataset.phase = 'hold';
    draw(0);
    void sound.play(0);
    raf = requestAnimationFrame(tick);
  }

  function release(id: string | number) {
    if (id !== owner) return;
    if (performance.now() - start >= HOLD_MS) complete();
    else cancel();
  }

  hit.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || owner !== undefined) return;
    hit.setPointerCapture(event.pointerId);
    begin(event.pointerId);
  });
  hit.addEventListener('pointerup', event => release(event.pointerId));
  for (const name of ['pointercancel', 'lostpointercapture'] as const) {
    hit.addEventListener(name, event => { if (owner === event.pointerId) cancel(); });
  }
  hit.addEventListener('contextmenu', event => event.preventDefault());
  hit.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') hint(); });
  hit.addEventListener('blur', cancel);
  dialog.addEventListener('cancel', event => { event.preventDefault(); cancel(); });

  // Keep the initiating key captured through the logo and map handoff.
  const keyOf = (e: KeyboardEvent) => e.code === 'Space' || e.key === ' ' ? 'Space' : e.key;
  window.addEventListener('keydown', event => {
    const key = keyOf(event);
    if (dialog.open && key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
      return;
    }
    if (heldKey && key === heldKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!dialog.open || stage.hidden || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.target !== hit && event.target instanceof HTMLButtonElement) return;
    if (key !== 'Space' && !(key === 'Enter' && event.target === hit)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat || heldKey || owner !== undefined) return;
    heldKey = key;
    begin(key);
  }, true);
  window.addEventListener('keyup', event => {
    if (!heldKey || keyOf(event) !== heldKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    release(heldKey);
    heldKey = '';
  }, true);

  function loseFocus() {
    heldKey = '';
    if (owner !== undefined) cancel();
    else sound.silence();
  }
  window.addEventListener('blur', loseFocus);
  window.addEventListener('pagehide', loseFocus);
  document.addEventListener('visibilitychange', () => { if (document.hidden) loseFocus(); });

  return {
    open() {
      stage.hidden = false;
      stage.dataset.phase = 'idle';
      sound.prepare();
      hint();
    },
    close() {
      if (stage.hidden) return;
      if (stage.dataset.phase !== 'done') sound.silence();
      sound.retire();
      owner = undefined;
      stage.hidden = true;
      stage.dataset.hint = 'no';
      stage.dataset.phase = 'idle';
      clearTimeout(hideTimer);
      clearTimeout(finishTimer);
      cancelAnimationFrame(raf);
    },
  };
}
