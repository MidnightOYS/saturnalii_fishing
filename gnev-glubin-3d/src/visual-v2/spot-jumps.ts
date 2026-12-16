import { Camera, Mesh, PlaneGeometry, Scene, ShaderMaterial, Vector4, VideoTexture, type Color, type WebGLRenderer } from 'three';
import { fishingSpotVerticalScale, type FishingSpot } from './fishing-spots/locations';
import type { MapView } from './map-view';
import type { BoatNavigation, Point } from './navigation';
import { idle } from './scene-preload';

const lanes = [
  [-.24, -.56], [.27, -.55], [.23, .65], [-.23, .65],
  [-.58, .09], [.58, .09], [0, -.60], [0, .69],
];

interface Clip {
  name: string;
  video: HTMLVideoElement;
  texture: VideoTexture;
  sounds: (AudioBuffer | undefined)[];
  take: number;
  ready: boolean;
}

interface Jump extends Point {
  clip: Clip;
  spot: FishingSpot;
  size: number;
  mirror: boolean;
  pan: number;
}

function transparentCorner(video: HTMLVideoElement) {
  // Some VP9 decoders accept the file but silently flatten the alpha channel.
  try {
    const probe = document.createElement('canvas');
    probe.width = probe.height = 1;
    const ctx = probe.getContext('2d')!;
    ctx.drawImage(video, 0, 0, 1, 1, 0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data[3] < 5;
  } catch { return false; }
}

function visible(view: MapView, x: number, y: number) {
  return x > view.left + 60 && x < view.left + view.width - 60 &&
    y > view.top + 42 && y < view.top + view.height - 25;
}

function landing(spot: FishingSpot, view: MapView, nav: BoatNavigation, lastLane: number) {
  const options = [];
  for (const [lane, [u, v]] of lanes.entries()) {
    if (lane === lastLane) continue;
    const x = spot.x + u * spot.radius;
    const y = spot.y + v * spot.radius * 1152 / (2048 * fishingSpotVerticalScale);
    if (!visible(view, x, y)) continue;
    if (Math.abs(x - spot.x) < 115 && Math.abs(y - spot.y) < 46) continue;
    // The arc rises above the splash line, leaving more room on its far side.
    const dy = y - nav.position.y;
    if (Math.abs(x - nav.position.x) < 85 && dy > -46 && dy < 54) continue;
    if (nav.waterClearance({ x, y }) < 50) continue;
    options.push({ x, y, lane });
  }
  return options[Math.floor(Math.random() * options.length)];
}

export function createSpotJumps(root: URL, sceneTint: Color, effects: () => GainNode | undefined) {
  const uniforms = {
    videoFrame: { value: null as VideoTexture | null }, daylight: { value: sceneTint },
    rect: { value: new Vector4() }, mirror: { value: 0 },
  };
  const shader = new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
    vertexShader: `
      uniform vec4 rect;
      uniform float mirror;
      varying vec2 vUV;
      void main() {
        vUV = vec2(mix(uv.x, 1. - uv.x, mirror), uv.y);
        gl_Position = vec4(rect.xy + position.xy * rect.zw, 0., 1.);
      }`,
    fragmentShader: `
      uniform sampler2D videoFrame;
      uniform vec3 daylight;
      varying vec2 vUV;
      void main() {
        vec4 c = texture2D(videoFrame, vUV);
        if (c.a < .009) discard;
        gl_FragColor = vec4(c.rgb * daylight, c.a);
      }`,
  });
  const scene = new Scene(), camera = new Camera();
  const mesh = new Mesh(new PlaneGeometry(1, 1), shader);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const clips: Clip[] = [];
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let active: Jump | undefined;
  let sound: AudioBufferSourceNode | undefined;
  let lastSpot: FishingSpot | undefined;
  let lastLane = -1, lastFish = 1;
  let awake = false, preparing = false, soundsQueued = false;
  let delay = 0;

  function stopSound() {
    sound?.stop();
    sound = undefined;
  }

  function playSound(clip: Clip) {
    const output = effects();
    const jump = active;
    const offset = clip.video.currentTime;
    const buffer = clip.sounds[clip.take];
    if (!output || !buffer || output.context.state !== 'running' || !output.gain.value ||
        jump?.clip !== clip || clip.video.paused || sound || offset >= buffer.duration) return;
    const ctx = output.context;
    const source = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    source.buffer = buffer;
    gain.gain.value = 10 ** ((-4 - 2 * Math.abs(jump.pan)) / 20);
    const span = (clip.name === 'pilotfish' ? 57 : 47) * jump.size;
    const spread = span / 960 * .78 * (jump.mirror ? -1 : 1);
    const turn = clip.name === 'pilotfish' ? .6925 : .6275;
    pan.pan.value = jump.pan - spread;
    pan.pan.setValueAtTime(jump.pan + spread, ctx.currentTime + Math.max(0, turn - offset));
    source.connect(gain).connect(pan).connect(output);
    source.onended = () => { source.disconnect(); gain.disconnect(); pan.disconnect(); };
    source.start(0, offset);
    sound = source;
  }

  function cancel() {
    if (!active) return;
    const video = active.clip.video;
    active = undefined;
    stopSound();
    video.pause();
    if (video.readyState && !video.error) video.currentTime = 0;
  }

  function pause() {
    awake = false;
    cancel();
  }

  async function asset(file: string) {
    const response = await fetch(new URL('spot-jumps/' + file, root), { signal, priority: 'low' });
    if (!response.ok) throw new Error(file);
    return response;
  }

  function prepare(renderer: WebGLRenderer) {
    preparing = false;
    if (!awake || signal.aborted || document.hidden) return;
    const probe = document.createElement('video');
    if (!probe.canPlayType('video/webm; codecs="vp9"')) return;
    void renderer.compileAsync(scene, camera).catch(() => {});
    for (const name of ['pilotfish', 'painted-comber']) {
      const video = document.createElement('video');
      video.muted = video.playsInline = true;
      video.preload = 'auto';
      const clip: Clip = { name, video, texture: new VideoTexture(video), sounds: [], take: 1, ready: false };
      clips.push(clip);
      video.onloadeddata = () => { clip.ready = transparentCorner(video); };
      video.onplaying = () => playSound(clip);
      video.onwaiting = () => { if (active?.clip === clip) stopSound(); };
      video.onerror = () => { clip.ready = false; if (active?.clip === clip) cancel(); };
      void asset(name + '.webm').then(response => response.blob()).then(blob => {
        if (!signal.aborted) video.src = URL.createObjectURL(blob);
      }).catch(() => { /* An optional clip must never block the map. */ });
    }
  }

  function prepareSounds(output: GainNode) {
    soundsQueued = true;
    for (const clip of clips) for (const [take, suffix] of ['a', 'b'].entries()) {
      void asset(clip.name + '-' + suffix + '.wav').then(response => response.arrayBuffer())
        .then(bytes => output.context.decodeAudioData(bytes))
        .then(buffer => { if (!signal.aborted) clip.sounds[take] = buffer; })
        .catch(() => { /* The other samples can still play. */ });
    }
  }

  function dispose() {
    pause();
    lifetime.abort();
    for (const { video, texture } of clips) {
      texture.dispose();
      if (video.src) URL.revokeObjectURL(video.src);
      video.removeAttribute('src');
      video.load();
    }
    clips.length = 0;
    uniforms.videoFrame.value = null;
    mesh.geometry.dispose();
    shader.dispose();
  }
  window.addEventListener('pagehide', event => event.persisted ? pause() : dispose(), { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }, { signal });

  function render(renderer: WebGLRenderer, view: MapView, spots: readonly FishingSpot[], nav: BoatNavigation, dt: number) {
    if (signal.aborted || document.hidden) return;
    if (!awake) {
      awake = true;
      delay = .85 + Math.random() * .85;
      if (!clips.length && !preparing) {
        preparing = true;
        idle(() => prepare(renderer));
      }
    }
    if (!soundsQueued && clips.length) {
      const output = effects();
      if (output) prepareSounds(output);
    }
    delay -= dt;
    if (active) {
      const { clip, spot, x, y, size, mirror } = active;
      if (!clip.ready || clip.video.ended || !spots.includes(spot) || !visible(view, x, y)) return cancel();
      if (clip.video.readyState < 2 || clip.video.seeking) return;
      // The midpoint of the two splashes is (256, 176) in the 512 × 288 source.
      uniforms.rect.value.set(2 * (x - view.left) / view.width - 1, 1 - 2 * (y - 8 * size - view.top) / view.height,
        256 * size / view.width, 144 * size / view.height);
      uniforms.mirror.value = Number(mirror);
      uniforms.videoFrame.value = clip.texture;
      renderer.render(scene, camera);
      return;
    }
    if (delay > 0) return;
    delay = .55;
    const idx = clips[1 - lastFish]?.ready ? 1 - lastFish : lastFish;
    const clip = clips[idx];
    if (!clip?.ready) return;
    const zones = spots.filter(s => visible(view, s.x, s.y));
    const spot = zones.find(s => s !== lastSpot) ?? zones[0];
    if (!spot) return;
    const point = landing(spot, view, nav, lastLane);
    if (!point) return;
    const pan = (2 * (point.x - view.left) / view.width - 1) * .78;
    const jump = { ...point, clip, spot, pan, size: spot.special ? .90 : .98, mirror: Math.random() < .5 };
    active = jump;
    lastLane = point.lane;
    lastFish = idx;
    lastSpot = spot;
    clip.take = 1 - clip.take;
    delay = (7 + Math.random() * 3.5) / 1.30;
    void clip.video.play().catch(() => { if (active === jump) cancel(); });
  }

  return { render, pause, dispose };
}
