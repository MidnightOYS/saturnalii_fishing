import { createCloudBanks } from './clouds/cloud-banks.js';
import { pageGraphics } from './graphics';
import './scene-transition.css';

export interface SceneTransition {
  readonly active: boolean;
  prepare(): void;
  run(swap: () => void | Promise<void>, options?: { initialCover?: number; reveal?: boolean }): Promise<void>;
}

export function createSceneTransition(reducedMotion: MediaQueryList, assets: URL): SceneTransition {
  const root = new URL('sunrise/' + pageGraphics().height + '/', assets);
  const sources = Object.fromEntries(['sun', 'west', 'east', 'crest', 'wisp']
    .map(name => [name, new URL(name + '.webp', root).href]));
  return createCloudBanks(sources, reducedMotion);
}
