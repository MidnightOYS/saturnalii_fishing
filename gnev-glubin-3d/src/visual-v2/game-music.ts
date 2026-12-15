import type { Phase } from './day-cycle';

// Each independently decodable Opus piece includes 200 ms of its neighbours
// at either end. Only play its middle, on the same Web Audio sample clock.
const pad = .2;
const harbour = { step: 18, duration: 72, files: pieces('harbour', 4) };
const cycle = {
  step: 15, duration: 300,
  files: [...pieces('day', 9), ...pieces('evening', 3), ...pieces('night', 8)],
};
function pieces(name: string, count: number) {
  return Array.from({ length: count }, (_, i) => {
    const file = name + '-' + i;
    return new URL(`./score/${file}.ogg`, import.meta.url).href;
  });
}

// The water runs on the same suspendable clock, independently of the score.
// These are the clean layers, not the louder stand-alone audition.
const waves = [
  { url: new URL('./score/wash.ogg', import.meta.url).href, duration: 41, offset: 2.5 },
  { url: new URL('./score/lapping.ogg', import.meta.url).href, duration: 29, offset: 5.833 },
];

function createWaveMix(ctx: AudioContext, level: number, indoors: boolean) {
  const input = ctx.createGain();
  const output = ctx.createGain();
  output.gain.value = level;
  output.connect(ctx.destination);

  // The shop hears the same water through the walls, with less stereo spread.
  const inside = ctx.createGain();
  const outside = ctx.createGain();
  const attenuation = 10 ** (-8.6 / 20);
  inside.gain.value = indoors ? attenuation : 0;
  outside.gain.value = indoors ? 0 : 1;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 1470;
  low.Q.value = -3;
  const stereo = ctx.createGain();
  stereo.gain.value = .55;
  const centre = ctx.createGain();
  centre.channelCount = 1;
  centre.channelCountMode = 'explicit';
  centre.gain.value = .45;
  input.connect(low).connect(stereo).connect(inside);
  low.connect(centre).connect(inside);
  inside.connect(output);
  input.connect(outside).connect(output);

  function fade(node: GainNode, target: number) {
    const now = ctx.currentTime;
    const gain = node.gain;
    const from = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(from, now);
    gain.linearRampToValueAtTime(target, now + .91);
  }
  return {
    input, output,
    setShop(open: boolean) {
      fade(outside, open ? 0 : 1);
      fade(inside, open ? attenuation : 0);
    },
  };
}

const phaseStart = { day: 0, evening: 135, night: 180 };
export function scoreTime(phase: Phase, secondsIntoPhase: number) {
  return phaseStart[phase] + secondsIntoPhase;
}
type Cue = number | 'harbour';
type Clip = { request: AbortController; buffer?: AudioBuffer; retryAt?: number };
type Lane = {
  music: typeof harbour;
  bus: GainNode;
  origin: number;
  next: number;
  voices: Map<AudioBufferSourceNode, number>;
};

/** One transport across map, shop and fishing. The menu and films own their sound. */
export function mountGameMusic() {
  let context: AudioContext | undefined;
  let contextWanted = false;
  let contextTransition: Promise<void> | undefined;
  let volume: GainNode;
  let duck: GainNode;
  let reeling = false;
  let level = .5;
  let playing = false;
  let protectUntil = 0;
  let current: Lane | undefined;
  let fading: Lane | undefined;
  const clips = new Map<string, Clip>();
  // At most the 20 compressed parts of one score (~6.7 MB). Never retain
  // five minutes of decoded PCM. Later laps also work without the network.
  const scoreBytes = new Map<string, ArrayBuffer>();
  const waveVoices = new Map<string, AudioBufferSourceNode>();
  let waveMix: ReturnType<typeof createWaveMix> | undefined;
  let waveStart: number | undefined;
  let waveLevel = .5;
  let inShop = false;

  function syncContext() {
    const ctx = context;
    const wanted = contextWanted;
    if (!ctx || contextTransition || ctx.state === 'closed' || ctx.state === (wanted ? 'running' : 'suspended')) return;
    // Chrome can report a running context with a frozen sample clock when
    // suspend overtakes resume. Keep the first resume on the gesture stack.
    contextTransition = wanted ? ctx.resume() : ctx.suspend();
    const settled = () => {
      contextTransition = undefined;
      if (contextWanted !== wanted) syncContext();
    };
    void contextTransition.then(settled, settled);
  }

  function unlock() {
    contextWanted = true;
    syncContext();
  }

  function listen(enabled: boolean) {
    for (const event of ['pointerdown', 'keydown']) {
      if (enabled) window.addEventListener(event, unlock, true);
      else window.removeEventListener(event, unlock, true);
    }
  }

  async function download(url: string, request: AbortController, priority: RequestPriority, retry: boolean) {
    // A missing response must not hold the next cue forever. Give a slow
    // connection longer to finish the body once the headers arrive.
    let timeout = setTimeout(() => request.abort(), 6000);
    try {
      const response = await fetch(url, { signal: request.signal, priority, cache: retry ? 'reload' : 'force-cache' });
      if (!response.ok) throw Error('HTTP ' + response.status);
      clearTimeout(timeout);
      timeout = setTimeout(() => request.abort(), 18000);
      return await response.arrayBuffer();
    } finally {
      clearTimeout(timeout);
    }
  }

  function load(url: string, step: number, priority: RequestPriority) {
    const ctx = context!;
    const cached = clips.get(url);
    if (cached && (!cached.retryAt || performance.now() < cached.retryAt)) return cached.buffer;
    const clip: Clip = { request: new AbortController() };
    clips.set(url, clip);
    const signal = clip.request.signal;
    void (async () => {
      try {
        const bytes = scoreBytes.get(url) ?? await download(url, clip.request, priority, !!cached);
        signal.throwIfAborted();
        // decodeAudioData transfers ownership of its input.
        const remember = cycle.files.includes(url);
        const buffer = await ctx.decodeAudioData(remember ? bytes.slice(0) : bytes);
        if (Math.abs(buffer.duration - step - 2 * pad) > .001) throw Error('Incomplete music segment');
        if (signal.aborted) return;
        if (remember) scoreBytes.set(url, bytes);
        clip.buffer = buffer;
      } catch (error) {
        // An evicted clip belongs to an old position or a previous game.
        if (clips.get(url) !== clip) return;
        scoreBytes.delete(url);
        clip.retryAt = performance.now() + 650;
        console.warn('Музыка игры', url, error);
      }
    })();
  }

  // Decode the next 30 seconds independently. One failed request cannot
  // stop preparation of the part after it, including night -> day.
  // Never wait on music to start the map, the first cast or the night.
  function prime(music: typeof harbour, index: number) {
    const { files, step } = music;
    const first = files[index % files.length];
    const next = files[(index + 1) % files.length];
    const ahead = music === cycle ? files[(index + 2) % files.length] : undefined;
    const standby = music === harbour ? cycle.files[0]
      : index % files.length >= 9 && index % files.length < 12 ? cycle.files[12] : undefined;
    for (const [url, clip] of clips) {
      if (url !== first && url !== next && url !== ahead && url !== standby && !waves.some(w => w.url === url)) {
        clip.request.abort();
        clips.delete(url);
      }
    }
    load(first, step, 'auto');
    load(next, step, 'low');
    if (ahead) load(ahead, step, 'low');
    if (standby && standby !== next && standby !== ahead) load(standby, cycle.step, 'low');
  }

  function prepare(cue: Cue) {
    if (!window.AudioContext) return;
    if (!context) {
      try { context = new AudioContext({ sampleRate: 48000 }); }
      catch (error) { console.warn('Музыка игры', error); return; }
      volume = context.createGain();
      volume.gain.value = level;
      duck = context.createGain();
      volume.connect(duck).connect(context.destination);
      context.onstatechange = () => {
        const interrupted = playing && context?.state !== 'running';
        listen(interrupted);
        if (interrupted && contextWanted) syncContext();
      };
    }
    // Called on the new game / continue gesture. No sources start under the film.
    unlock();
    if (cue === 'harbour') prime(harbour, 0);
    else prime(cycle, Math.floor(cue / cycle.step));
    if (waveLevel) for (const layer of waves) load(layer.url, layer.duration, 'low');
  }

  function playWaves(ctx: AudioContext, now: number) {
    waveStart ??= now;
    if (!waveLevel || waveVoices.size === waves.length) return;
    for (const { url, duration, offset } of waves) {
      if (waveVoices.has(url)) continue;
      const buffer = load(url, duration, 'low');
      if (!buffer) continue;
      waveMix ??= createWaveMix(ctx, waveLevel, inShop);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = pad;
      source.loopEnd = pad + duration;
      source.connect(waveMix.input);
      // A late layer joins in phase without waiting for or restarting the other.
      source.start(now, pad + (offset + now - waveStart) % duration);
      waveVoices.set(url, source);
    }
  }

  function end(lane?: Lane, fade = 0, skipDusk = false) {
    if (!lane) return;
    const now = lane.bus.context.currentTime;
    lane.bus.gain.cancelScheduledValues(now);
    if (fade) {
      lane.bus.gain.setValueAtTime(lane.bus.gain.value, now);
      lane.bus.gain.linearRampToValueAtTime(0, now + fade);
    } else lane.bus.gain.value = 0;
    for (const [source, until] of lane.voices) {
      // Cancel the already queued midnight source on a short dusk, even if
      // the original boundary was only milliseconds away.
      const queuedNight = skipDusk && Math.round(until - lane.origin) % cycle.duration > phaseStart.night;
      source.stop(queuedNight ? now : Math.min(until, now + fade));
    }
    if (!fade || !lane.voices.size) lane.bus.disconnect();
  }

  function queue(lane: Lane, now: number) {
    const { music, origin } = lane;
    const index = Math.max(0, Math.floor((now - origin) / music.step));
    prime(music, index);
    // Sources start on exact sample boundaries, independent of animation FPS.
    lane.next = Math.max(index, lane.next);
    while (lane.next <= index + 1) {
      const buffer = clips.get(music.files[lane.next % music.files.length])?.buffer;
      if (!buffer) break;
      const start = origin + lane.next * music.step;
      const when = Math.max(start, now);
      const until = start + music.step;
      const source = context!.createBufferSource();
      source.buffer = buffer;
      source.connect(lane.bus);
      lane.voices.set(source, until);
      source.onended = () => {
        source.disconnect();
        lane.voices.delete(source);
        if (!lane.voices.size && lane === fading) {
          lane.bus.disconnect();
          fading = undefined;
        }
      };
      source.start(when, pad + when - start, until - when);
      lane.next++;
    }
  }

  function playAt(cue: Cue, shortDusk = false) {
    const ctx = context;
    if (!ctx) return;
    if (!playing) {
      playing = true;
      listen(ctx.state !== 'running');
      unlock();
    }
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const music = cue === 'harbour' ? harbour : cycle;
    const position = cue === 'harbour' ? 0 : cue;
    const actual = current && (now - current.origin) % music.duration;
    const diff = Math.abs((actual ?? 0) - position);
    // Do not retrigger the opening strike or cut off the harbour fade when
    // a long render frame makes the transport temporarily lead the game.
    const drift = music === cycle && now >= protectUntil && Math.min(diff, Math.abs(music.duration - diff)) > .25;
    if (!current || music !== current.music || shortDusk || drift) {
      end(fading);
      fading = current;
      const fromHarbour = fading?.music === harbour;
      protectUntil = now + (shortDusk || fromHarbour ? 2.1 : 0);
      end(fading, shortDusk ? .06 : fromHarbour ? 2.1 : .025, shortDusk);
      const bus = ctx.createGain();
      bus.connect(volume);
      current = { music, bus, origin: now - position, next: Math.floor(position / music.step), voices: new Map() };
    }
    queue(current, now);
    playWaves(ctx, now);
  }

  function pause() {
    if (!playing) return;
    playing = false;
    listen(false);
    // Freeze both the scheduled samples and any in-progress crossfade.
    contextWanted = false;
    syncContext();
  }

  function stop() {
    pause();
    contextWanted = false;
    syncContext();
    end(current);
    end(fading);
    current = fading = undefined;
    for (const clip of clips.values()) clip.request.abort();
    clips.clear();
    scoreBytes.clear();
    for (const source of waveVoices.values()) {
      source.stop();
      source.disconnect();
    }
    waveVoices.clear();
    waveStart = undefined;
    waveMix?.output.disconnect();
    waveMix = undefined;
    inShop = false;
    if (context) {
      reeling = false;
      duck.gain.cancelScheduledValues(context.currentTime);
      duck.gain.value = 1;
    }
  }

  return {
    prepare, playAt, pause, stop,
    setReeling(active: boolean) {
      if (!context || active === reeling) return;
      reeling = active;
      // Preserve the fishing mix independently of the player's music slider.
      const now = context.currentTime;
      const gain = duck.gain;
      const from = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(from, now);
      gain.linearRampToValueAtTime(active ? .8 : 1, now + (active ? .22 : .32));
    },
    setShop(open: boolean) {
      if (open === inShop) return;
      inShop = open;
      waveMix?.setShop(open);
    },
    setSound(value: number) {
      // Match the approved balance at the default sound (70) and music (50).
      waveLevel = .5 * value / 70;
      if (waveMix) waveMix.output.gain.value = waveLevel;
    },
    setVolume(value: number) {
      level = value / 100;
      if (volume) volume.gain.value = level;
    },
  };
}
