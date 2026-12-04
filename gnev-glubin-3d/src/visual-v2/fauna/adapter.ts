import { CanvasTexture, LinearFilter, NoColorSpace } from 'three';
import { createFaunaLayer } from './layer.mjs';
import { registerSettingsSection } from '../settings-export';
import { loadFaunaSettings, mountFaunaPanel } from './panel.mjs';

type View = [number, number, number, number];
const UPDATE_STEP = 1 / 30;

function readImage(url: URL) {
  const img = new Image();
  img.src = url.href;
  return img.decode().then(() => img);
}

export async function createVisualFauna(assetRoot: URL, host: HTMLElement) {
  // Even if atlas loading fails, the normalized settings are available for the file.
  let config = loadFaunaSettings();
  let layer: ReturnType<typeof createFaunaLayer> | undefined;
  let storming = false;
  let requested = true;
  const effective = () => storming
    ? { ...config, global: { ...config.global, enabled: false } } : config;
  const panel = mountFaunaPanel(host, {
    initial: config,
    expandGeneral: false,
    onChange(value: typeof config) {
      config = value;
      layer?.setConfig(effective());
      requested = true;
    },
    onRestart() { layer?.restart(); requested = true; },
  });
  registerSettingsSection('fauna', () => config, value => panel.apply(value));
  const root = new URL('fauna/', assetRoot);
  const response = await fetch(new URL('fauna.json', root));
  if (!response.ok) throw new Error(`Манифест фауны HTTP ${response.status}`);
  const manifest = await response.json();
  const [sprites, mask] = await Promise.all([
    readImage(new URL(manifest.atlas.file, root)),
    readImage(new URL(manifest.mask, root)),
  ]);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D недоступен');
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;

  layer = createFaunaLayer(manifest, sprites, mask, context, config);
  let timeSinceDraw = 0;
  let previousRevision = -1;
  let previousView = '';
  let hasInk = false;
  return {
    texture,
    get refraction() { return config.global.refraction / 100; },
    get waterTint() { return config.global.waterTint / 100; },
    update(dt: number, view: View, sceneCanvas: HTMLCanvasElement, reducedMotion: boolean, stormActive: boolean) {
      if (stormActive !== storming) {
        storming = stormActive;
        layer!.setConfig(effective());
        if (storming) {
          layer!.restart(); // drop existing groups and clocks, without changing the saved preferences
          context.clearRect(0, 0, canvas.width, canvas.height);
          hasInk = false;
          panel.showSnapshot(layer!.snapshot());
        }
        panel.setStorm(storming);
        requested = true;
      }
      if (storming) return false;
      if (!reducedMotion) layer!.advance(dt);
      timeSinceDraw += dt;
      const ratio = Math.min(1, 1280 / sceneCanvas.width, 720 / sceneCanvas.height);
      const width = Math.max(1, Math.round(sceneCanvas.width * ratio));
      const height = Math.max(1, Math.round(sceneCanvas.height * ratio));
      const resized = canvas.width !== width || canvas.height !== height;
      if (resized) {
        canvas.width = width;
        canvas.height = height;
      }
      const key = view.join(',');
      if (requested || resized || key !== previousView ||
          timeSinceDraw >= UPDATE_STEP && layer!.revision !== previousRevision) {
        hasInk = layer!.render(view);
        if (hasInk) texture.needsUpdate = true;
        panel.showSnapshot(layer!.snapshot());
        timeSinceDraw = 0;
        previousRevision = layer!.revision;
        previousView = key;
        requested = false;
      }
      return hasInk;
    },
    guides(target: CanvasRenderingContext2D, view: View) {
      if (!storming && config.global.enabled) layer!.guides(target, view);
    },
  };
}
