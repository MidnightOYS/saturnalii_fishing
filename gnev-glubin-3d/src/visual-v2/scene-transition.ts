import { Vector3, Vector4, WebGLRenderer } from 'three';
import type { CloudPanel } from './clouds/panel';
import { createCloudPass } from './clouds/render';
import './scene-transition.css';

export interface SceneTransition {
  readonly active: boolean;
  prepare(): void;
  run(swap: () => void | Promise<void>, options?: { initialCover?: number; reveal?: boolean }): Promise<void>;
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
  let preparing = false;
  let prepared = false;
  let active = false;
  let width = 0;
  let height = 0;

  function prepare() {
    if (preparing) return;
    preparing = true;
    try {
      renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false });
      renderer.autoClear = false;
      renderer.setClearColor(0, 0);
      clouds = createCloudPass(renderer, panel);
      void clouds.prepareTransition().then(() => { prepared = true; }).catch(() => {});
    } catch { /* The same cover and swap work without a second WebGL context. */ }
  }

  function draw(now: number, dt: number, cover: number) {
    if (!prepared || !renderer || !clouds || renderer.getContext().isContextLost()) {
      canvas.classList.add('scene-transition--fallback');
      canvas.style.opacity = String(cover);
      return;
    }
    if (canvas.clientWidth !== width || canvas.clientHeight !== height) {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      renderer.setSize(width, height, false);
    }
    canvas.classList.remove('scene-transition--fallback');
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
    prepare,
    async run(swap, { initialCover = 0, reveal = true } = {}) {
      if (active) return;
      active = true;
      canvas.hidden = false;
      try {
        const from = reducedMotion.matches ? 1 : initialCover;
        draw(performance.now(), 0, from);
        prepare();
        await animate(from, 1, 570 * (1 - initialCover));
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
          if (reveal) await animate(1, 0, 810);
        }
      } finally {
        canvas.hidden = true;
        active = false;
      }
    },
  };
}
