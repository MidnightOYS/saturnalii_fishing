import { registerSettingsSection } from './settings-export';

const SAVE_KEY = 'gnev-glubin-visual-v2-day-cycle';
export const phases = ['day', 'evening', 'night'] as const;
export type Phase = typeof phases[number];
const labels: Record<Phase, string> = { day: 'День', evening: 'Вечер', night: 'Ночь' };
const settingsLimits = {
  day: { initial: 135, min: 15, max: 900 },
  evening: { initial: 45, min: 15, max: 300 },
  night: { initial: 120, min: 15, max: 900 },
};
const maxTransition = 12;
const scrubScale = 1000;

type Durations = Record<Phase, number>;
export interface PhaseBlend { from: Phase; to: Phase; mix: number }

function loadDurations(): Durations {
  let saved: Partial<Durations> | null = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null'); } catch { /* Start with defaults. */ }
  const value = (phase: Phase) => {
    const { initial, min, max } = settingsLimits[phase];
    const raw = saved?.[phase];
    return typeof raw === 'number' && Number.isFinite(raw)
      ? Math.min(max, Math.max(min, Math.round(raw))) : initial;
  };
  return { day: value('day'), evening: value('evening'), night: value('night') };
}

export function mountDayCycle(host: HTMLFieldSetElement) {
  const timeline = host.querySelector<HTMLInputElement>('#day-cycle-timeline')!;
  const caption = host.querySelector<HTMLElement>('#day-cycle-phase')!;
  const speed = host.querySelector<HTMLSelectElement>('#day-cycle-speed')!;
  const playback = host.querySelector<HTMLButtonElement>('#day-cycle-playback')!;
  const status = host.querySelector<HTMLElement>('#day-cycle-status')!;
  const retry = host.querySelector<HTMLButtonElement>('#day-cycle-retry')!;
  const durations = loadDurations();
  let elapsed = 0;
  let playing = true;
  let ready = false;
  let rate = 1;
  registerSettingsSection('dayCycle', () => ({
    durationsSeconds: { ...durations }, playing, rate, elapsedSeconds: Number(elapsed.toFixed(3)), phase: current(),
  }), preset => {
    for (const phase of phases) {
      const bound = settingsLimits[phase];
      durations[phase] = Math.min(bound.max, Math.max(bound.min, Math.round(preset.durationsSeconds[phase])));
      const input = document.getElementById('day-cycle-' + phase) as HTMLInputElement;
      const output = document.getElementById('day-cycle-' + phase + '-value') as HTMLOutputElement;
      input.valueAsNumber = durations[phase];
      output.value = input.value + ' с';
    }
    if ([...speed.options].some(option => Number(option.value) === preset.rate)) {
      rate = preset.rate;
      speed.value = String(rate);
    }
    elapsed = Math.max(0, Math.min(total() - .001, preset.elapsedSeconds));
    playing = preset.playing;
    updatePlayback();
    updateTimeline();
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(durations)); } catch { /* Storage is optional. */ }
  });

  function ticking() { return ready && playing && !document.hidden; }
  function total() { return durations.day + durations.evening + durations.night; }
  function offset(phase: Phase) {
    if (phase === 'day') return 0;
    return durations.day + (phase === 'night' ? durations.evening : 0);
  }
  function current(at = elapsed): Phase {
    if (at < durations.day) return 'day';
    return at < durations.day + durations.evening ? 'evening' : 'night';
  }
  function phaseAt(seconds: number) {
    const at = seconds % total();
    const from = current(at);
    const to = phases[(phases.indexOf(from) + 1) % phases.length];
    const remaining = offset(from) + durations[from] - at;
    const transition = Math.min(maxTransition, durations[from] * .33);
    return { from, to, remaining, transition, secondsIntoPhase: at - offset(from) };
  }
  function updatePlayback() {
    playback.textContent = playing ? 'Пауза' : 'Продолжить';
  }
  function updateTimeline() {
    const value = Math.min(scrubScale, Math.round(elapsed / total() * scrubScale));
    const fill = String(value / 10) + '%';
    if (timeline.valueAsNumber !== value) timeline.valueAsNumber = value;
    if (timeline.style.getPropertyValue('--ss-fill') !== fill) timeline.style.setProperty('--ss-fill', fill);
    const label = labels[current()];
    if (caption.textContent !== label) {
      caption.textContent = label;
      timeline.setAttribute('aria-valuetext', label);
    }
  }

  for (const phase of phases) {
    const input = host.querySelector<HTMLInputElement>('#day-cycle-' + phase)!;
    const output = host.querySelector<HTMLOutputElement>('#day-cycle-' + phase + '-value')!;
    const { min, max } = settingsLimits[phase];
    input.min = String(min);
    input.max = String(max);
    input.value = String(durations[phase]);
    output.value = input.value + ' с';
    input.addEventListener('input', () => {
      const active = current();
      const position = (elapsed - offset(active)) / durations[active];
      durations[phase] = input.valueAsNumber;
      elapsed = offset(active) + position * durations[active];
      output.value = input.value + ' с';
      updateTimeline();
    });
    input.addEventListener('change', () => {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(durations)); } catch { /* Storage is optional. */ }
    });
  }
  speed.addEventListener('change', () => { rate = Number(speed.value); });
  playback.addEventListener('click', () => {
    playing = !playing;
    updatePlayback();
  });
  timeline.addEventListener('input', () => {
    elapsed = Math.min(total() - .001, timeline.valueAsNumber / scrubScale * total());
    playing = false;
    updatePlayback();
    updateTimeline();
  });
  for (const phase of phases) {
    host.querySelector('[data-time-phase="' + phase + '"]')!.addEventListener('click', () => {
      elapsed = offset(phase);
      playing = false;
      updatePlayback();
      updateTimeline();
    });
  }
  updateTimeline();
  updatePlayback();

  const controls = [...host.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
    'input, select, button:not(#day-cycle-retry)',
  )];
  function setStatus(state: 'loading' | 'ready' | 'error') {
    ready = state === 'ready';
    for (const control of controls) control.disabled = !ready;
    status.hidden = ready;
    retry.hidden = state !== 'error';
    status.textContent = state === 'loading' ? 'Загружаем вечернюю и ночную карты…' : 'Карты времени суток не загрузились.';
  }
  setStatus('loading');
  host.disabled = false;

  return {
    setStatus,
    phaseAt,
    get elapsed() { return elapsed; },
    get ticking() { return ticking(); },
    finishShortDusk() {
      const remaining = offset('night') - elapsed;
      if (!ticking() || remaining <= 0 || remaining > 10) return false;
      elapsed = offset('night');
      updateTimeline();
      return true;
    },
    restoreTime(seconds: number, resume = false) {
      elapsed = seconds % total();
      if (resume) {
        playing = true;
        updatePlayback();
      }
      updateTimeline();
    },
    onRetry(action: () => void) { retry.addEventListener('click', action); },
    advance(dt: number, reducedMotion: boolean): PhaseBlend {
      if (ticking()) elapsed = (elapsed + dt * rate) % total();
      updateTimeline();
      const { from, to, remaining, transition } = phaseAt(elapsed);
      const t = reducedMotion ? 0 : Math.max(0, 1 - remaining / transition);
      return { from, to, mix: t * t * (3 - 2 * t) };
    },
  };
}
