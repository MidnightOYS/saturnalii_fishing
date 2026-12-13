import type { PhaseBlend } from './day-cycle';

declare const IthacaStone: {
  carve(button: HTMLButtonElement, stone: HTMLImageElement, bounds: DOMRect, font: FontFace): void;
  light(root: HTMLElement, matrix: SVGFEColorMatrixElement, dusk: number, night: number): void;
};

export function preparePauseStone(card: HTMLElement) {
  const face = card.querySelector<HTMLImageElement>('.pause-stone')!;
  const matrix = card.querySelector<SVGFEColorMatrixElement>('feColorMatrix')!;
  const buttons = Array.from(card.querySelectorAll('button'));
  const glyphs = buttons.map(button => button.textContent).join('');
  const images = Promise.all(Array.from(card.querySelectorAll('img'), img => img.decode()));
  const lettering = '60px "Caesar Dressing Cyrillic"';

  async function carve() {
    try {
      // Canvas retains fallback glyphs. Wait for the current Cyrillic face on
      // every open or resize, including after a stylesheet was replaced.
      const [[font]] = await Promise.all([document.fonts.load(lettering, glyphs), images]);
      if (font?.status !== 'loaded' || !document.fonts.has(font)) return;
      card.classList.add('carved');
      if (!card.offsetWidth) return;
      const rect = face.getBoundingClientRect();
      for (const button of buttons) IthacaStone.carve(button, face, rect, font);
    } catch (error) {
      console.warn('Не загрузились шрифт или текстуры меню', error);
    }
  }
  void carve();
  new ResizeObserver(carve).observe(card);
  function illuminate(time: PhaseBlend) {
    const weight = (phase: PhaseBlend['from']) =>
      (time.from === phase ? 1 - time.mix : 0) + (time.to === phase ? time.mix : 0);
    IthacaStone.light(card, matrix, weight('evening'), weight('night'));
    void carve();
  }
  return { illuminate };
}
