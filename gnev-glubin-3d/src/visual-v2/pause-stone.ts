import { pageGraphics } from './graphics';
import type { PhaseBlend } from './day-cycle';

declare const IthacaStone: {
  carveFace(ink: HTMLCanvasElement, cut: HTMLCanvasElement, size: number, stone: HTMLImageElement,
    x: number, y: number, width: number, height: number): void;
  light(root: HTMLElement, matrix: SVGFEColorMatrixElement, dusk: number, night: number): void;
};

// The 12 px overhang preserves the breve above Й. Carve the two mute
// silhouettes separately so the mixer only has to change aria-pressed.
function engrave(button: HTMLButtonElement, slab: HTMLImageElement, mark?: HTMLImageElement) {
  const density = 4, pad = 12;
  const w = button.offsetWidth, h = button.offsetHeight + 2 * pad;
  const ink = document.createElement('canvas');
  ink.width = w * density;
  ink.height = h * density;
  ink.setAttribute('aria-hidden', 'true');
  const cut = ink.cloneNode() as HTMLCanvasElement;
  const c = ink.getContext('2d')!;
  c.fillStyle = '#290801';
  if (mark) {
    c.drawImage(mark, 0, pad * density, ink.width, mark.naturalHeight * density);
    c.globalCompositeOperation = 'source-in';
    c.fillRect(0, 0, ink.width, ink.height);
  } else {
    c.font = 60 * density + 'px "Caesar Dressing Cyrillic"';
    c.textAlign = 'center';
    c.fillText(button.textContent!.trim(), ink.width / 2, (pad + 52.75) * density);
  }
  const frame = slab.getBoundingClientRect(), rect = button.getBoundingClientRect();
  const scale = slab.naturalWidth / frame.width, pixels = slab.naturalWidth / slab.offsetWidth;
  IthacaStone.carveFace(ink, cut, 60 * density, slab,
    (rect.x - frame.x) * scale, (rect.y - frame.y) * scale - pad * pixels, w * pixels, h * pixels);
  const target = mark?.parentElement ?? button;
  target.querySelectorAll('canvas').forEach(canvas => canvas.remove());
  target.append(ink, cut);
  button.classList.add('etched');
}

export function preparePauseStone(card: HTMLElement) {
  const face = card.querySelector<HTMLImageElement>('.pause-stone')!;
  const matrix = card.querySelector<SVGFEColorMatrixElement>('feColorMatrix')!;
  const buttons = Array.from(card.querySelectorAll('button'));
  const glyphs = buttons.map(button => button.textContent).join('');
  const large = pageGraphics().height > 1080;
  face.src = './visual-v2/pause/' + (large ? 'gold-large' : 'gold') + '.webp';
  const images = Promise.all(Array.from(card.querySelectorAll('img'), img => {
    // The closed dialog and the alternate mute icons never intersect the
    // viewport. Start their requests only now, when the map is initialized.
    img.loading = 'eager';
    return img.decode();
  }));
  let carvedFont: FontFace | undefined;

  function fit() {
    const fit = Math.min(2, Math.max(1, Math.min(innerWidth / 1920, innerHeight / 1080)),
      (innerWidth - 24) / card.offsetWidth, (innerHeight - 24) / card.offsetHeight);
    card.style.setProperty('--fit', String(Math.max(.05, fit)));
  }
  async function carve() {
    try {
      const [[font]] = await Promise.all([document.fonts.load('60px "Caesar Dressing Cyrillic"', glyphs), images]);
      if (font?.status !== 'loaded' || !document.fonts.has(font)) return;
      card.classList.add('carved');
      if (!card.offsetWidth || carvedFont === font) return;
      for (const button of buttons) {
        const marks = button.querySelectorAll('img');
        if (marks.length) marks.forEach(mark => engrave(button, face, mark));
        else engrave(button, face);
      }
      carvedFont = font;
    } catch (error) {
      console.warn('Не загрузились шрифт или текстуры меню', error);
    }
  }
  void carve();
  window.addEventListener('resize', fit);
  function illuminate(time: PhaseBlend) {
    fit();
    const weight = (phase: PhaseBlend['from']) =>
      (time.from === phase ? 1 - time.mix : 0) + (time.to === phase ? time.mix : 0);
    IthacaStone.light(card, matrix, weight('evening'), weight('night'));
    // Keep an identity filter that can be chained with the muted icon's highlight.
    if (card.style.getPropertyValue('--cut-light') === 'none') card.style.setProperty('--cut-light', 'brightness(1)');
    void carve();
  }
  return { illuminate };
}
