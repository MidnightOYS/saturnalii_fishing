import type { Vector4 } from 'three';
import type { GlassSettings } from './settings';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
function ease(lo: number, hi: number, n: number) {
  const x = clamp((n - lo) / (hi - lo));
  return x * x * (3 - 2 * x);
}

function pupilImage(variant: number) {
  const canvas = document.createElement('canvas');
  const size = 100;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const pixels = ctx.createImageData(size, size);
  const iridescence = [0, .63, 1, .14][variant];
  const feather = [.044, .079, .055, .115][variant];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x - 49.5) / 40, py = (y - 49.5) / 40;
      const r = Math.hypot(px, py);
      const bloom = 1 - ease(.99, 1.17, r);
      const interior = 1 - ease(.96 - feather, 1.02 + feather, r);
      const lower = ease(-.27, .73, py - px * .4);
      const rim = Math.exp(-Math.pow((r - .965) / (.032 + feather * .68), 2));
      const redRim = Math.exp(-Math.pow((Math.hypot(px, py + .03) - .943) / .037, 2));
      const blueRim = Math.exp(-Math.pow((Math.hypot(px, py - .017) - .999) / .045, 2));
      const rings = Math.sin(r * 115 + Math.sin(px * 13 + py * 15) * 1.15);
      const grain = Math.sin(px * 813.79 + py * 351.67) * Math.sin(py * 693.17 - px * 132.72);
      const band = variant === 2 ? Math.exp(-Math.pow((py + .77 + px * .10) / .105, 2)) * (1 - lower) : 0;
      const center = 94 + py * 16 + rings * 4 + grain * 15;
      const cap = (y * size + x) * 4;
      pixels.data[cap] = center + redRim * 70 * (1 - lower * .47) * iridescence + band * 99;
      pixels.data[cap + 1] = center + 9 + rim * (65 + lower * 62) * iridescence + band * 114;
      pixels.data[cap + 2] = center + 17 + blueRim * 106 * iridescence + rim * lower * 55 + band * 152;
      pixels.data[cap + 3] = 255 * clamp((.18 + grain * .011) * interior
        + rim * (.24 + lower * .13) + blueRim * .09 + band * .15 + bloom * .04);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

interface Bead {
  x: number;
  y: number;
  radius: number;
  seed: number;
  time: number;
  hold: number;
  life: number;
  path: number;
  run: number;
  speed: number;
}

export function createGlassDrops(ctx: CanvasRenderingContext2D) {
  let randomSeed = 0xD6A31;
  const random = () => {
    randomSeed = (Math.imul(randomSeed, 1664525) + 1013904223) >>> 0;
    return randomSeed / 4294967296;
  };
  const bokeh = Array.from({ length: 4 }, (_, n) => pupilImage(n));
  const edgeX = () => random() < .39 ? .08 + random() * .84
    : random() < .5 ? .046 + random() * .235 : .719 + random() * .235;
  const newBead = (index: number): Bead => {
    const stream = index % 4 === 0;
    const radius = 1.6 + random() * 4.1;
    const run = .84 + random() * 1.28;
    const hold = .48 + random() * 2.45;
    return {
      x: edgeX(), y: .04 + random() * (stream ? .29 : .70), seed: random(), radius, time: 0,
      run, hold, life: hold + run + (stream ? 1.35 : .55) + random() * .9,
      path: stream ? .42 + random() * .44 : .12 + random() * .39,
      speed: .78 + random() * .58,
    };
  };
  const beads = Array.from({ length: 36 }, (_, index) => {
    const bead = newBead(index);
    bead.time = .18 + random() * (bead.life - .25);
    return bead;
  });
  const discs = Array.from({ length: 15 }, (_, index) => ({
    x: edgeX(), y: .04 + random() * .90, radius: index % 4 === 0 ? 17 + random() * 15 : 5 + random() * 14,
    life: 4 + random() * 8, time: .4 + random() * 7, seed: random(),
  }));

  function step(dt: number, settings: GlassSettings) {
    for (const [index, bead] of beads.entries()) {
      bead.time += dt;
      if (bead.time > timing(bead, settings).end) Object.assign(bead, newBead(index), { time: -.25 - random() * 1.7 });
    }
    for (const disc of discs) {
      disc.time += dt;
      if (disc.time > disc.life) {
        disc.time = -.65 - random() * 1.7;
        disc.x = edgeX();
        disc.y = .035 + random() * .92;
        disc.seed = random();
      }
    }
  }

  function timing(bead: Bead, settings: GlassSettings) {
    const hold = bead.hold * settings.hold / 100;
    const run = bead.run / (1.24 * bead.speed * settings.speed / 100);
    return { hold, run, end: hold + run + bead.life - bead.hold - bead.run };
  }

  function refract(x: number, y: number, rx: number, ry: number, w: number, h: number,
    power: number, map: HTMLCanvasElement | undefined, view: Vector4) {
    if (map && power > 0) {
      const ratioX = map.width * view.z / w, ratioY = map.height * view.w / h;
      const sampleW = rx * (2.08 - power * .68) * ratioX;
      const sampleH = ry * (2.12 - power * .67) * ratioY;
      const cx = map.width * view.x + x * ratioX;
      const cy = map.height * view.y + y * ratioY;
      ctx.save();
      ctx.globalAlpha *= Math.min(1, power);
      ctx.drawImage(map, cx - sampleW * (.50 - power * .1), cy - sampleH * (.50 - power * .05),
        sampleW, sampleH, -1.04, -1.06, 2.08, 2.12);
      ctx.restore();
    }
    const bevel = ctx.createLinearGradient(-.52, -.96, .44, 1);
    bevel.addColorStop(0, 'rgba(190,224,238,.53)');
    bevel.addColorStop(.31, 'rgba(105,158,177,.17)');
    bevel.addColorStop(.64, 'rgba(11,29,44,.44)');
    bevel.addColorStop(1, 'rgba(89,173,199,.60)');
    ctx.fillStyle = bevel;
    ctx.fillRect(-1.1, -1.1, 2.2, 2.2);
  }

  function slidePath(bead: Bead, progress: number, w: number, h: number, settings: GlassSettings) {
    const u = 1 - progress;
    const bend = (bead.seed - .5) * settings.bend / 100;
    const c1 = bend * .106;
    const c2 = -bend * .056;
    const c3 = bend * .025;
    const x = bead.x + 3 * u * u * progress * c1 + 3 * u * progress * progress * c2 + progress ** 3 * c3;
    const dx = 3 * u * u * c1 + 6 * u * progress * (c2 - c1) + 3 * progress * progress * (c3 - c2);
    const distance = bead.path * settings.distance / 100;
    return { x: x * w, y: (bead.y + progress * distance) * h, dx: dx * w, dy: distance * h };
  }

  function drawSmoothFilm(bead: Bead, head: ReturnType<typeof slidePath>, p: number,
    w: number, h: number, radius: number, alpha: number, settings: GlassSettings, hold: number, run: number) {
    const behind = bead.time - (radius > 4.5 ? 2.45 : 1.10) * settings.trailLife / 100;
    const from = ease(hold, hold + run, behind);
    const span = (p - from) / 3;
    if (span < .002) return;
    const tail = slidePath(bead, from, w, h, settings);
    const waterFilm = ctx.createLinearGradient(0, tail.y, 0, head.y);
    waterFilm.addColorStop(0, 'rgba(125,179,198,0)');
    waterFilm.addColorStop(.33, 'rgba(137,174,189,.13)');
    waterFilm.addColorStop(.77, 'rgba(170,213,225,.22)');
    waterFilm.addColorStop(1, 'rgba(180,212,222,.45)');
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    const trace = (offset: number) => {
      ctx.beginPath();
      ctx.moveTo(tail.x + offset, tail.y);
      ctx.bezierCurveTo(tail.x + tail.dx * span + offset, tail.y + tail.dy * span,
        head.x - head.dx * span + offset, head.y - head.dy * span, head.x + offset, head.y);
    };
    trace(0);
    ctx.lineWidth = Math.max(.65, radius * .32) * settings.trailWidth / 100;
    ctx.strokeStyle = waterFilm;
    ctx.stroke();
    trace(.55);
    ctx.lineWidth = Math.max(.35, radius * .16);
    ctx.globalAlpha *= .50;
    ctx.strokeStyle = 'rgba(8,21,30,.49)';
    ctx.stroke();
    ctx.restore();
  }

  function drawRivuletHead(head: ReturnType<typeof slidePath>, radius: number, speed: number,
    alpha: number, w: number, h: number, power: number, map: HTMLCanvasElement | undefined, view: Vector4) {
    const rx = radius * (1 - speed * .26);
    const ry = radius * (1 + speed * .53);
    const neck = .18 * speed;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(head.x, head.y);
    ctx.rotate(-Math.atan2(head.dx, head.dy) * speed);
    ctx.scale(rx, ry);
    ctx.beginPath();
    ctx.moveTo(-.08, -.89 - neck);
    ctx.bezierCurveTo(.27, -.91 - neck, .36, -.55, .50, -.36);
    ctx.bezierCurveTo(.75, -.03, .95, .38, .68, .75);
    ctx.bezierCurveTo(.42, 1.11, -.26, 1.12, -.61, .84);
    ctx.bezierCurveTo(-.95, .55, -.82, .09, -.61, -.24);
    ctx.bezierCurveTo(-.41, -.50, -.36, -.86 - neck, -.08, -.89 - neck);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    refract(head.x, head.y, rx, ry, w, h, power, map, view);
    const depth = ctx.createRadialGradient(.21, .46, .06, .08, .35, .89);
    depth.addColorStop(0, 'rgba(103,159,181,.18)');
    depth.addColorStop(.59, 'rgba(11,31,45,.03)');
    depth.addColorStop(1, 'rgba(7,22,32,.42)');
    ctx.fillStyle = depth;
    ctx.fillRect(-1.1, -1.2, 2.2, 2.4);
    ctx.restore();
    ctx.lineWidth = Math.max(.06, .60 / rx);
    ctx.strokeStyle = 'rgba(9,24,34,.88)';
    ctx.stroke();

    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-.48, .10);
    ctx.bezierCurveTo(-.55, .20, -.57, .41, -.49, .53);
    ctx.strokeStyle = 'rgba(218,244,249,.79)';
    ctx.lineWidth = Math.max(.09, .69 / rx);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(.12, .87);
    ctx.quadraticCurveTo(.43, .81, .55, .60);
    ctx.strokeStyle = 'rgba(120,196,219,.72)';
    ctx.lineWidth = Math.max(.10, .78 / rx);
    ctx.stroke();
    ctx.restore();
  }

  function draw(amount: number, settings: GlassSettings, w: number, h: number, flash: number,
    map: HTMLCanvasElement | undefined, view: Vector4) {
    const scale = Math.min(1.25, Math.max(.65, Math.sqrt(w / 860)));
    for (let i = 0; i < settings.bokehCount; i++) {
      const disc = discs[i];
      const alpha = ease(0, 1.05, disc.time) * (1 - ease(disc.life - 1.4, disc.life, disc.time));
      if (alpha < .012) continue;
      const radius = disc.radius * settings.bokehSize / 100 * scale;
      const x = disc.x * w, y = (disc.y + disc.time * .0014) * h;
      const light = clamp(alpha * (settings.bokehStrength / 100 + flash * .24) * amount * (.53 + disc.seed * .56));
      const split = settings.dispersion / 100;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((disc.seed - .5) * 2.5);
      ctx.globalAlpha = light * (1 - split);
      ctx.drawImage(bokeh[i % 4 === 2 ? 3 : 0], -radius, -radius, radius * 2, radius * 2);
      ctx.globalAlpha = light * split;
      ctx.drawImage(bokeh[i % 5 === 0 ? 2 : 1], -radius, -radius, radius * 2, radius * 2);
      ctx.restore();
    }

    for (let index = 0; index < settings.count; index++) {
      const bead = beads[index];
      const { hold, run, end } = timing(bead, settings);
      const alpha = ease(0, .21, bead.time) * (1 - ease(end - .48, end, bead.time)) * amount;
      if (alpha < .012) continue;
      const moving = index < settings.count * settings.flow / 100;
      const phase = moving ? clamp((bead.time - hold) / run) : 0;
      const p = ease(0, 1, phase);
      const velocity = 4 * phase * (1 - phase);
      const head = slidePath(bead, p, w, h, settings);
      const large = ((index * 7) % 20) / 20 < settings.largeShare / 100;
      const radius = large ? (5.2 + bead.seed * 5.5) * settings.largeSize : bead.radius * settings.smallSize;
      const size = radius / 100 * scale * (.76 + .24 * ease(.04, Math.max(.05, hold), bead.time));
      if (moving && settings.trail > 0)
        drawSmoothFilm(bead, head, p, w, h, size, settings.trail / 100 * alpha, settings, hold, run);
      drawRivuletHead(head, size, velocity, alpha * (.91 + .09 * flash), w, h, settings.refraction / 100, map, view);
    }
  }

  return { step, draw };
}
