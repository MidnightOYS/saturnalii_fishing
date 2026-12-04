import { registerSettingsSection } from '../settings-export';

export interface StormSpriteSettings {
  enabled: boolean;
  mode: 'swell' | 'breaker';
  strength: number;
  speed: number;
}

const saveKey = 'gnev-glubin-visual-v2-storm-sprites-v1';
const defaults: StormSpriteSettings = { enabled: true, mode: 'swell', strength: 76, speed: 100 };

function loadSettings(): StormSpriteSettings {
  let saved: Partial<StormSpriteSettings> | null = null;
  try { saved = JSON.parse(localStorage.getItem(saveKey) ?? 'null'); } catch { /* Optional storage. */ }
  return {
    enabled: typeof saved?.enabled === 'boolean' ? saved.enabled : defaults.enabled,
    mode: saved?.mode === 'breaker' ? 'breaker' : 'swell',
    strength: limit(saved?.strength, defaults.strength, 0, 100),
    speed: limit(saved?.speed, defaults.speed, 25, 175),
  };
}

function limit(value: number | undefined, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value)) : fallback;
}

export function mountStormSpriteSettings(host: HTMLFieldSetElement) {
  const enabled = host.querySelector<HTMLInputElement>('#storm-sprites-enabled')!;
  const mode = host.querySelector<HTMLSelectElement>('#storm-sprites-mode')!;
  const strength = host.querySelector<HTMLInputElement>('#storm-sprites-strength')!;
  const speed = host.querySelector<HTMLInputElement>('#storm-sprites-speed')!;
  const strengthOutput = host.querySelector<HTMLOutputElement>('#storm-sprites-strength-value')!;
  const speedOutput = host.querySelector<HTMLOutputElement>('#storm-sprites-speed-value')!;
  const status = host.querySelector<HTMLElement>('#storm-sprites-status')!;
  const reset = host.querySelector<HTMLButtonElement>('#storm-sprites-reset')!;
  const values = loadSettings();
  registerSettingsSection('stormSprites', () => values, preset => {
    values.enabled = preset.enabled;
    values.mode = preset.mode === 'breaker' ? 'breaker' : 'swell';
    values.strength = limit(preset.strength, defaults.strength, 0, 100);
    values.speed = limit(preset.speed, defaults.speed, 25, 175);
    sync();
    persist();
  });
  let unavailable = false;
  function dependencies() {
    enabled.disabled = reset.disabled = unavailable;
    mode.disabled = strength.disabled = speed.disabled = unavailable || !values.enabled;
  }

  function outputs() {
    strengthOutput.value = strength.value + '%';
    speedOutput.value = speed.value + '%';
    dependencies();
  }
  function sync() {
    enabled.checked = values.enabled;
    mode.value = values.mode;
    strength.valueAsNumber = values.strength;
    speed.valueAsNumber = values.speed;
    outputs();
  }
  function read() {
    values.enabled = enabled.checked;
    values.mode = mode.value === 'breaker' ? 'breaker' : 'swell';
    values.strength = strength.valueAsNumber;
    values.speed = speed.valueAsNumber;
    outputs();
  }
  function persist() {
    try { localStorage.setItem(saveKey, JSON.stringify(values)); } catch { /* Optional storage. */ }
  }
  for (const control of [enabled, mode, strength, speed]) {
    control.addEventListener('input', read);
    control.addEventListener('change', () => { read(); persist(); });
  }
  reset.addEventListener('click', () => { Object.assign(values, defaults); sync(); persist(); });
  sync();

  return {
    values,
    setStatus(message: string) {
      status.textContent = message;
      status.hidden = !message;
      unavailable = Boolean(message);
      dependencies();
    },
  };
}
