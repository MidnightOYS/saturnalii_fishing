import './pause-menu.css';
import type { PhaseBlend } from './day-cycle';
import { preparePauseStone } from './pause-stone';

declare function mountIthacaMixer(root: HTMLElement, options: {
  material: { src: string; glass: string; activeGlass: string; clear: boolean };
  onLevel: (channel: AudioChannel, level: number, changed: boolean) => void;
}): { setLevel(channel: AudioChannel, level: number): void; close(): void };

export type AudioChannel = 'sound' | 'music';
export type SceneControls = { paused: boolean; sound: number; music: number };
export type MenuBridge = { open: () => void; controls: () => SceneControls };

export function mountPauseMenu(options: {
  canOpen: () => boolean;
  getTime: () => PhaseBlend;
  onPause: (paused: boolean) => void;
  onAudio: (channel: AudioChannel, level: number) => void;
  onExit: () => void;
}) {
  const trigger = document.querySelector<HTMLButtonElement>('#harbor-menu')!;
  const dialog = document.querySelector<HTMLDialogElement>('#pause-menu')!;
  const audio = dialog.querySelector<HTMLElement>('.pause-audio')!;
  const card = dialog.querySelector<HTMLElement>('.pause-card')!;
  const stone = preparePauseStone(card);
  let volume = 70;
  const samples = {
    brush: new Audio('./visual-v2/ithaca-shop/assets/stone-brush.wav'),
    press: new Audio('./visual-v2/ithaca-shop/assets/stone-press.wav'),
  };
  function play(kind: keyof typeof samples) {
    if (!volume) return;
    const voice = samples[kind].cloneNode() as HTMLAudioElement;
    voice.volume = (kind === 'brush' ? .21 : .28) * volume / 100;
    voice.preservesPitch = false;
    voice.playbackRate = kind === 'brush' ? .965 + Math.random() * .07 : .98 + Math.random() * .04;
    void voice.play().catch(() => {});
  }
  for (const button of card.querySelectorAll('button')) {
    button.addEventListener('pointerenter', () => play('brush'));
    button.addEventListener('click', () => play('press'));
  }

  const mixer = mountIthacaMixer(audio, {
    material: {
      src: new URL('./pause-amphora.webp', import.meta.url).href,
      clear: true,
      glass: 'rgb(0 0 0 / 5%)',
      activeGlass: 'rgb(0 0 0 / 15%)',
    },
    onLevel(channel, level, changed) {
      if (channel === 'sound') volume = level;
      if (changed) options.onAudio(channel, level);
    },
  });
  const setAudio = mixer.setLevel;

  // Bring the same painted button into the native modal's focus scope.
  function moveButton(open: boolean) {
    if (open) dialog.append(trigger);
    else dialog.before(trigger);
    // Resolve the previous rotation after moving between rendering layers.
    trigger.getBoundingClientRect();
    trigger.setAttribute('aria-expanded', String(open));
    const label = open ? 'Закрыть меню' : 'Пауза';
    trigger.setAttribute('aria-label', label);
    trigger.title = label + ' (Esc, P)';
  }
  function open() {
    if (dialog.open || trigger.hidden || !options.canOpen()) return;
    dialog.showModal();
    stone.illuminate(options.getTime());
    options.onPause(true);
    moveButton(true);
  }
  function close() {
    if (!dialog.open) return;
    mixer.close();
    dialog.close();
    moveButton(false);
    options.onPause(false);
  }
  trigger.addEventListener('click', () => dialog.open ? close() : open());
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  dialog.querySelector('#pause-resume')!.addEventListener('click', close);
  dialog.querySelector('#pause-main')!.addEventListener('click', () => {
    close();
    options.onExit();
  });
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code !== 'Escape' && event.code !== 'KeyP') return;
    if (!dialog.open && (trigger.hidden || !options.canOpen() ||
        (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')))) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) dialog.open ? close() : open();
  }, true);

  return { open, close, setAudio, get paused() { return dialog.open; } };
}
