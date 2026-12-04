import type { Vector4 } from 'three';
import { amount, type RainSettings, type StormSettings } from './settings';
import { createGlassDrops } from './glass';

const rainPresets = [
  { density: 1, slope: -.39, speed: 610, length: 1.10, opacity: .43, width: 1, gust: .14 },
  { density: 1.24, slope: -.19, speed: 670, length: .84, opacity: .37, width: .87, gust: .10 },
] as const;
const rainColors = ['111,161,190', '161,199,219', '200,223,233'] as const;

interface Streak { x: number; y: number; speed: number; length: number; opacity: number; }

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function createScreenWeather(
  canvas: HTMLCanvasElement,
) {
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(0x5ea51);
  const streaks: Streak[][][] = rainPresets.map(() => rainColors.map(() => Array.from({ length: 430 }, () => ({
    x: random(), y: random(), speed: .57 + random() * .91,
    length: .5 + random() * 1.2, opacity: random(),
  }))));
  const glass = createGlassDrops(ctx);
  let width = 1, height = 1, dpr = 1, time = 0, cleared = true;
  function resize(nextWidth: number, nextHeight: number, pixelRatio: number) {
    width = Math.max(1, nextWidth);
    height = Math.max(1, nextHeight);
    dpr = Math.min(pixelRatio, 1.5, Math.sqrt(3_500_000 / (width * height)));
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    cleared = false;
  }

  function wind(preset: number) {
    const rain = rainPresets[preset];
    const gust = .65 * Math.sin(time * 1.55) + .35 * Math.sin(time * 2.93 + 1.4);
    return { slope: rain.slope - gust * rain.gust, speed: rain.speed * (1 + gust * rain.gust) };
  }

  function step(dt: number, settings: StormSettings) {
    if (dt <= 0) return;
    time += dt;
    for (const [preset, layer] of [settings.downpour, settings.silver].entries()) {
      if (amount(layer) <= .001) continue;
      const windNow = wind(preset);
      streaks[preset].forEach((plane, index) => {
        for (const streak of plane) {
          const velocity = windNow.speed * (.57 + index * .34) * streak.speed * dt * layer.speed / 100;
          streak.x += velocity * windNow.slope / width;
          streak.y += velocity / height;
          if (streak.x < -.15 || streak.x > 1.15) {
            streak.x = streak.x < 0 ? 1.15 : -.15;
            streak.y = random();
          } else if (streak.y > 1.13) {
            streak.y = -.13;
            streak.x = random() * 1.23 - .04;
          }
        }
      });
    }
    if (amount(settings.glass) > .001) glass.step(dt, settings.glass);
  }

  function drawRain(strength: number, preset: number, layer: RainSettings, quiet: boolean) {
    const rain = rainPresets[preset];
    const breeze = wind(preset);
    const unit = Math.max(.69, Math.min(1.33, Math.sqrt(width / 840)));
    const counts = [235, 165, 58];
    const lengths = [19, 36, 57];
    const rainPower = quiet ? strength * .78 : strength;
    ctx.lineCap = 'round';
    streaks[preset].forEach((plane, index) => {
      const count = Math.min(plane.length, Math.ceil(counts[index] * rain.density * layer.density / 100 * Math.pow(width / 750, .73) * (.35 + .65 * rainPower)));
      const thick = (0.66 + index * .39) * rain.width * unit;
      const paint = (bright: boolean) => {
        ctx.beginPath();
        for (let i = 0; i < count; i++) {
          const streak = plane[i];
          if ((streak.opacity > .37) !== bright) continue;
          const x = streak.x * width, y = streak.y * height;
          const length = streak.length * lengths[index] * rain.length * unit;
          const tilt = breeze.slope * (.88 + index * .10) + (streak.opacity - .5) * .11;
          ctx.moveTo(x, y);
          ctx.lineTo(x + tilt * length, y + length);
        }
        ctx.lineWidth = thick * (bright ? 1 : .79);
        ctx.strokeStyle = 'rgba(' + rainColors[index] + ',' +
          (rain.opacity * rainPower * (bright ? .76 : .39) * (.86 + index * .14)) + ')';
        ctx.stroke();
      };
      paint(false);
      paint(true);
    });
  }

  return {
    resize,
    step,
    draw(settings: StormSettings, weight: number, quiet: boolean, flash: number, map: HTMLCanvasElement | undefined, view: Vector4) {
      const rain = amount(settings.downpour) * weight;
      const silver = amount(settings.silver) * weight;
      const lens = amount(settings.glass) * weight;
      const empty = rain <= .001 && silver <= .001 && lens <= .001;
      if (cleared && empty) return;
      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      cleared = empty;
      if (empty) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (rain > .001) drawRain(rain, 0, settings.downpour, quiet);
      if (silver > .001) drawRain(silver, 1, settings.silver, quiet);
      if (lens > .001) glass.draw(lens, settings.glass, width, height, flash, map, view);
    },
  };
}
