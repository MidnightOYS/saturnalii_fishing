import { pageGraphics } from './graphics';

// Only the movies are capped. Map textures and the canvas retain the display profile.
export type PrologueHeight = 720 | 1080;

export function prologuePath(height: PrologueHeight) {
  return height === 720 ? 'visual-v2/intro/prologue-720.mp4' : 'visual-v2/intro/prologue.mp4';
}

export function preferredPrologue(): PrologueHeight {
  return pageGraphics().slow || matchMedia('(max-width:760px), (max-height:500px)').matches ? 720 : 1080;
}
