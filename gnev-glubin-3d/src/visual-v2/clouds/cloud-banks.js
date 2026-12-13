// The camera rises over the lit edge, then passes between the two banks.
// The opaque horizon alone gates the scene swap. Nearer planes can coast to
// rest, or continue straight into the descent on a quick load.
const rise = 760;
const fall = 850;
const easeIn = 'cubic-bezier(.36,.02,.57,1)';
const easeOut = 'cubic-bezier(.13,.62,.18,1)';
const fly = 'cubic-bezier(.48,.02,.43,.98)';
const pose = (x, y, z = 1, opacity = 1) => ({
  transform: 'translate3d(' + x + '%, ' + y + '%, 0) scale(' + z + ')', opacity,
});

// The crest is nearest. It passes under the camera before the two distant
// silhouettes settle. All planes use their own perspective origin.
const flight = {
  west:  [pose(-47, 59, .93, 0), pose(3, -5, 1.08), pose(-153, 28, 1.48,0), 0, 1300],
  east:  [pose(41, 66, .96, 0),  pose(-4,-6, 1.14), pose(154, 30, 1.54,0), 72, 1430],
  crest: [pose(-3, 10, 1), pose(0,-54,1.18), pose(-6, 104, 1.37,0), 0, 1300],
  wisp:  [pose(-52, 118, .78, 0), pose(-19, 34, .94, .34), pose(110,-80,1.48,0), 395, 1610],
  light: [pose(0, 0, .35, 0), pose(0, 0, 1.45, .79), pose(0, 0, 1.95, 0), 170, 1150],
};

export function createCloudBanks(sourcesFor, reducedMotion) {
  const cover = document.createElement('div');
  cover.id = 'scene-transition';
  cover.className = 'cloud-banks';
  cover.hidden = true;
  cover.setAttribute('aria-hidden', 'true');
  document.body.append(cover);
  const horizon = document.createElement('div');
  horizon.className = 'horizon';
  cover.append(horizon);
  const sky = document.createElement('div');
  sky.className = 'sunrise';
  const art = new Image();
  sky.append(art);
  horizon.append(sky);
  const planes = {};
  for (const key of ['wisp', 'west', 'east', 'crest', 'light']) {
    const node = key === 'light' ? document.createElement('div') : new Image();
    node.className = key;
    planes[key] = node;
    cover.append(node);
  }
  let requested = 'day', generation = 0, ready = false, active = false;
  function prepare(phase = requested) {
    requested = phase;
    // Keep every layer of an active crossing on the same sky.
    if (active) return;
    if (cover.dataset.sky === phase && ['loading','ready'].includes(cover.dataset.art)) return;
    const token = ++generation;
    cover.dataset.sky = phase;
    ready = false;
    if (reducedMotion.matches) {
      cover.dataset.art = 'still';
      return;
    }
    const sources = sourcesFor(phase);
    cover.dataset.art = 'loading';
    const loads = Object.entries({ sun: art, ...planes }).map(([key, img]) => {
      if (!(img instanceof HTMLImageElement)) return;
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      img.src = sources[key];
      return img.decode();
    });
    // Warm up outside the critical path. A cold or failed fetch must never
    // delay the reveal, including when a player enters immediately.
    Promise.all(loads).then(() => {
      if (token !== generation) return;
      ready = true;
      cover.dataset.art = 'ready';
      if (!active && !instant()) {
        cover.classList.add('warming');
        requestAnimationFrame(() => requestAnimationFrame(() => cover.classList.remove('warming')));
      }
    }, () => {
      if (token === generation) cover.dataset.art = 'unavailable';
    });
  }

  const animations = [];
  function track(target, frames, duration, delay = 0, fill = 'backwards') {
    const effect = target.animate(frames, { duration, delay, fill });
    animations.push(effect);
    return effect;
  }
  function stop() {
    for (const effect of animations) effect.cancel();
    animations.length = 0;
  }
  const instant = () => reducedMotion.matches || document.hidden || !cover.animate;
  function approach(illustrated, initial) {
    if (instant()) return;
    if (illustrated) {
      for (const [key, [start, peak, , delay, end]] of Object.entries(flight)) {
        const apex = key === 'crest' ? 442 : key === 'west' ? 585 : 727;
        const rest = pose(0, 0, 1, key === 'wisp' ? .53 : key === 'light' ? .26 : 1);
        const effect = track(planes[key], [
          { ...start, easing: easeIn },
          ...(['east','west'].includes(key) ? [{ opacity: 1, offset: .19 }] : []),
          { ...peak, offset: (apex - delay) / (end - delay), easing: easeOut },
          rest,
        ], end - delay, delay);
        if (initial) effect.currentTime = initial * rise;
      }
      const sun = track(sky, [
        { ...pose(0,-3,1.08,0), easing: 'ease-out' },
        { opacity: 0, offset: .47, easing: fly },
        { opacity: 1, offset: .94 },
        pose(0,0),
      ], rise);
      if (initial) sun.currentTime = initial * rise;
    }
    const skyEffect = track(horizon, [
      { opacity: 0, easing: 'ease-in' }, { opacity: .06, offset: .2, easing: fly }, { opacity: 1, offset: .55 }, { opacity: 1 },
    ], illustrated ? rise : 150);
    if (initial) skyEffect.currentTime = initial * skyEffect.effect.getTiming().duration;
    return skyEffect.finished;
  }

  async function depart(illustrated) {
    if (instant()) return;
    // Sample current fractional positions once. No frame polling and no jump
    // when the game is ready before the slowest bank has come to rest.
    const starts = {};
    if (illustrated) {
      for (const [key, node] of Object.entries(planes)) {
        const { transform, opacity } = getComputedStyle(node);
        starts[key] = { transform, opacity: Number(opacity) };
      }
    }
    stop();
    if (illustrated) {
      for (const [key, start] of Object.entries(starts)) {
        const delay = { crest:0, west:0, east:42, wisp:0, light:0 }[key];
        const frames = [{ ...start, easing: fly }, flight[key][2]];
        // The middle banks briefly rise into the light, then pass the camera
        // after the new shore is visible in the opening between them.
        if (key === 'east' || key === 'west') {
          frames.splice(1, 0,
            { ...pose(0,-4,1.14), offset:.36, easing:'cubic-bezier(.58,.04,.37,1)' },
            { opacity:1, offset:.76 });
        }
        if (key === 'light') frames.splice(1, 0, {...pose(0, 0, 1.35, .78), offset:.33, easing: 'ease-out'});
        track(planes[key], frames, fall - delay, delay, 'both');
      }
      track(sky, [
        { ...pose(0,0), easing: fly }, { ...pose(0,-6,1.13,0), offset:.37 }, pose(0,-6,1.13,0),
      ], fall, 0, 'both');
    }
    await track(horizon, [
      { opacity: 1 }, {opacity: 1, offset:.35, easing: fly}, { opacity: 0, offset:.77 }, { opacity: 0 },
    ], illustrated ? fall : 160, 0, 'both').finished;
  }

  return {
    prepare,
    get active() { return active; },
    async run(swap, { initialCover = 0, reveal = true } = {}) {
      if (active) return;
      prepare();
      active = true;
      // Never block a switch on a network request. A late texture set is
      // eligible for the next run only, even when it finishes mid-transition.
      const illustrated = ready && !reducedMotion.matches;
      sky.hidden = !illustrated;
      for (const plane of Object.values(planes)) plane.hidden = !illustrated;
      cover.dataset.mode = illustrated ? 'art' : 'light';
      cover.hidden = false;
      try {
        await approach(illustrated, initialCover);
        if (!instant()) await new Promise(resolve => requestAnimationFrame(resolve));
        try { await swap(); }
        finally { if (reveal) await depart(illustrated); }
      } finally {
        stop();
        cover.hidden = true;
        active = false;
        if (requested !== cover.dataset.sky) prepare();
      }
    },
  };
}
