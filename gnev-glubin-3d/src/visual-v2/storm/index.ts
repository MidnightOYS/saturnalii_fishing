import type { Texture, Vector4, WebGLRenderer } from 'three';
import type { PhaseBlend } from '../day-cycle';
import { createLightning } from './lightning';
import { createScreenWeather } from './screen';
import { createWaterWeather } from './water';
import type { StormSettings } from './settings';

export function stormWeight(phase: PhaseBlend) {
  return (phase.from === 'night' ? 1 - phase.mix : 0) + (phase.to === 'night' ? phase.mix : 0);
}

function screenLayer(before: HTMLCanvasElement) {
  const canvas = document.createElement('canvas');
  canvas.className = 'storm-screen';
  canvas.setAttribute('aria-hidden', 'true');
  before.before(canvas);
  return canvas;
}

export function createStorm(mask: Texture, overlay: HTMLCanvasElement, settings: StormSettings) {
  const light = createLightning(screenLayer(overlay));
  const screen = createScreenWeather(screenLayer(overlay));
  const drawWater = createWaterWeather(mask);
  let waveTime = 0;
  let rainTime = 0;
  let weight = 0;

  return {
    resize(width: number, height: number, dpr: number) {
      screen.resize(width, height, dpr);
      light.resize(width, height, dpr);
    },
    preview: light.preview,
    update(dt: number, phase: PhaseBlend, reduced: boolean) {
      weight = stormWeight(phase);
      if (weight <= .001 || reduced) return;
      waveTime += dt * settings.waves.speed / 100;
      rainTime += dt;
      screen.step(dt, settings);
    },
    renderWater(renderer: WebGLRenderer, view: Vector4, openWater = true) {
      drawWater(renderer, view, waveTime, rainTime, weight, settings, openWater);
    },
    renderScreen(dt: number, reduced: boolean, view: Vector4, source: unknown) {
      const flash = light.render(dt, weight, settings, reduced);
      const atlas = source instanceof HTMLCanvasElement ? source : undefined;
      screen.draw(settings, weight, reduced, flash, atlas, view);
    },
  };
}
