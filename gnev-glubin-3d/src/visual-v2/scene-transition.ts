import { Vector3, Vector4, WebGLRenderer } from 'three';
import type { CloudPanel } from './clouds/panel';
import { createCloudPass } from './clouds/render';
import './scene-transition.css';

export interface SceneTransition {
  readonly active: boolean;
  run(swap: () => void | Promise<void>): Promise<void>;
}

const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));

export function createSceneTransition(panel: CloudPanel, reducedMotion: MediaQueryList, tint: Vector3): SceneTransition {
  const canvas = document.createElement('canvas');
  canvas.id = 'scene-transition';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  document.body.append(canvas);
  const view = new Vector4(0, 0, 1, 1);
  let renderer: WebGLRenderer | undefined;
  let clouds: ReturnType<typeof createCloudPass> | undefined;
  let active = false;
  let width = 0;
  let height = 0;

  function draw(now: number, dt: number, cover: number) {
    if (!renderer || !clouds || renderer.getContext().isContextLost()) {
      canvas.style.background = 'var(--gd-deep-water)';
      canvas.style.opacity = String(cover);
      return;
    }
    if (canvas.clientWidth !== width || canvas.clientHeight !== height) {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      renderer.setSize(width, height, false);
    }
    canvas.style.removeProperty('background');
    canvas.style.removeProperty('opacity');
    renderer.clear();
    clouds.render(now, dt, view, 1, reducedMotion.matches, tint, cover, true);
  }

  async function animate(from: number, to: number, duration: number) {
    const start = performance.now();
    let last = start;
    let fraction = 0;
    do {
      const now = await nextFrame();
      fraction = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - start) / duration));
      const eased = fraction * fraction * (3 - 2 * fraction);
      draw(now, Math.min(.05, Math.max(0, (now - last) / 1000)), from + (to - from) * eased);
      last = now;
    } while (fraction < 1);
  }

  return {
    get active() { return active; },
    async run(swap) {
      if (active) return;
      active = true;
      canvas.hidden = false;
      try {
        if (!renderer && !clouds) {
          try {
            renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false });
            renderer.autoClear = false;
            renderer.setClearColor(0, 0);
            clouds = createCloudPass(renderer, panel);
          } catch { /* The same cover and swap still work if a second context is unavailable. */ }
        }
        await animate(0, 1, 570);
        let coverFrame = 0;
        let last = performance.now();
        const hold = (now: number) => {
          draw(now, Math.min(.05, Math.max(0, (now - last) / 1000)), 1);
          last = now;
          coverFrame = requestAnimationFrame(hold);
        };
        coverFrame = requestAnimationFrame(hold);
        try { await swap(); }
        finally {
          cancelAnimationFrame(coverFrame);
          await animate(1, 0, 810);
        }
      } finally {
        canvas.hidden = true;
        active = false;
      }
    },
  };
}
