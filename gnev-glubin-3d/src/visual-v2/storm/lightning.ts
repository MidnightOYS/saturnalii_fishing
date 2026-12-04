import type { LightningSettings, StormSettings } from './settings';

interface Point { x: number; y: number; }
interface Strike { age: number; remaining: number; interval: number; x: number; paths: Point[][]; }

function makeState(): Strike {
  return { age: Infinity, remaining: 0, interval: 0, x: .76, paths: [] };
}

function segment(start: Point, end: Point, count: number, wander: number) {
  return Array.from({ length: count + 1 }, (_, index) => {
    const t = index / count;
    const wobble = index > 0 && index < count ? (Math.random() - .5) * wander : 0;
    return { x: start.x + (end.x - start.x) * t + wobble, y: start.y + (end.y - start.y) * t };
  });
}

export function createLightning(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const bolt = makeState(), distant = makeState();
  let width = 1, height = 1, ratio = 1;
  let dirty = false;
  let queued = false;
  let lastManual = -Infinity;

  function resize(w: number, h: number, dpr: number) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    ratio = Math.min(dpr, 1.5, Math.sqrt(3_500_000 / (width * height)));
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    dirty = false;
  }

  function nextStrike(state: Strike, settings: LightningSettings) {
    state.remaining = settings.interval * (.83 + Math.random() * .34);
  }

  function trigger(state: Strike, settings: LightningSettings, direct: boolean) {
    if (!settings.enabled || settings.brightness <= 0) return;
    state.age = 0;
    nextStrike(state, settings);
    if (!direct) return;

    state.x = .23 + Math.random() * .57;
    const end = { x: state.x - .10 + Math.random() * .13, y: .43 + Math.random() * .23 };
    const leader = segment({ x: state.x, y: -.02 }, end, 16, .055);
    state.paths = [
      leader,
      segment(leader[5], { x: leader[5].x - .115, y: leader[5].y + .24 }, 7, .049),
      segment(leader[8], { x: leader[8].x + .128, y: leader[8].y + .21 }, 6, .039),
      segment(leader[11], { x: leader[11].x - .066, y: leader[11].y + .18 }, 5, .033),
    ];
  }

  function advance(state: Strike, settings: LightningSettings, dt: number, initial: number) {
    state.age += dt;
    if (!settings.enabled || settings.brightness <= 0) {
      state.age = Infinity;
      state.interval = 0;
      return false;
    }
    if (!state.interval) state.remaining = settings.interval * initial;
    else if (state.interval !== settings.interval) state.remaining *= settings.interval / state.interval;
    state.interval = settings.interval;
    state.remaining -= dt;
    return state.remaining <= 0;
  }

  function trace(points: Point[]) {
    ctx.beginPath();
    for (const [i, point] of points.entries()) {
      if (i === 0) ctx.moveTo(point.x * width, point.y * height);
      else ctx.lineTo(point.x * width, point.y * height);
    }
  }

  function paint(state: Strike, settings: LightningSettings, direct: boolean, weight: number, reduced: boolean) {
    if (!settings.enabled || !Number.isFinite(state.age)) return 0;
    const age = state.age;
    const gain = reduced
      ? Math.min(1, age / .20) * Math.max(0, 1 - (age - .2) / .52) * .30
      : Math.exp(-age * (direct ? 6.1 : 3.9));
    const light = gain * settings.brightness / 100 * weight;
    if (light < .005) return 0;

    const x = width * (direct ? state.x : .81);
    const y = height * (direct ? .18 : .11);
    const glow = ctx.createRadialGradient(x, y, 0, x, y, width * (direct ? .49 : .77));
    glow.addColorStop(0, 'rgba(218,229,255,' + (light * .76) + ')');
    glow.addColorStop(.28, 'rgba(127,168,222,' + (light * .42) + ')');
    glow.addColorStop(1, 'rgba(121,160,236,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    if (!direct) {
      const horizon = ctx.createRadialGradient(width * .86, height * .15, 0, width * .86, height * .15, width * .24);
      horizon.addColorStop(0, 'rgba(246,227,255,' + (light * .70) + ')');
      horizon.addColorStop(1, 'rgba(210,172,255,0)');
      ctx.fillStyle = horizon;
      ctx.fillRect(0, 0, width, height);
      return light * .74;
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [index, points] of state.paths.entries()) {
      const branchLight = light * (index === 0 ? 1 : .58);
      const size = Math.max(1, width / 850) * (index === 0 ? 1.5 : .73);
      trace(points);
      ctx.strokeStyle = 'rgba(112,155,255,' + (branchLight * .22) + ')';
      ctx.lineWidth = size * 9;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(189,219,255,' + (branchLight * .47) + ')';
      ctx.lineWidth = size * 3.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,' + Math.min(1, branchLight * 1.22) + ')';
      ctx.lineWidth = size;
      ctx.stroke();
    }
    return light * .79;
  }

  function render(dt: number, weight: number, settings: StormSettings, reduced: boolean) {
    if (dirty) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      dirty = false;
    }
    if (weight <= .001) {
      queued = false;
      bolt.age = distant.age = Infinity;
      bolt.interval = distant.interval = 0;
      return 0;
    }
    const boltReady = advance(bolt, settings.bolt, dt, .53);
    const distantReady = advance(distant, settings.distant, dt, .84);
    if (queued || (!reduced && settings.syncLightning && (boltReady || distantReady))) {
      trigger(distant, settings.distant, false);
      trigger(bolt, settings.bolt, true);
    } else if (!reduced) {
      if (boltReady) trigger(bolt, settings.bolt, true);
      if (distantReady) trigger(distant, settings.distant, false);
    }
    queued = false;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const a = paint(distant, settings.distant, false, weight, reduced);
    const b = paint(bolt, settings.bolt, true, weight, reduced);
    dirty = a + b > 0;
    return Math.min(1, a + b);
  }

  return {
    resize, render,
    preview() {
      const now = performance.now();
      if (now - lastManual < 1250) return;
      lastManual = now;
      queued = true;
    },
  };
}
