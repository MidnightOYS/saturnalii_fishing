import { createCloudBanks } from './clouds/cloud-banks.js';
import type { Phase } from './day-cycle';
import { pageGraphics } from './graphics';
import './scene-transition.css';
import './clouds/evening/light.css';
import './clouds/night/light.css';

export interface SceneTransition {
  readonly active: boolean;
  prepare(phase: Phase): void;
  overLogo(dialog: HTMLDialogElement): {
    seek(ms: number): void;
    hold(): void;
    setPaused(value: boolean): void;
    reveal(): Promise<void>;
    release(): void;
  };
  run(swap: () => void | Promise<void>, options?: { initialCover?: number; reveal?: boolean }): Promise<void>;
}

export function createSceneTransition(reducedMotion: MediaQueryList, assets: URL): SceneTransition {
  const level = pageGraphics().height;
  function sources(phase: Phase) {
    const folder = phase === 'day' ? '' : phase + '/';
    const root = new URL('sunrise/' + folder + level + '/', assets);
    return Object.fromEntries(['sun', 'west', 'east', 'crest', 'wisp']
      .map(name => [name, new URL(name + '.webp', root).href]));
  }
  return createCloudBanks(sources, reducedMotion);
}
