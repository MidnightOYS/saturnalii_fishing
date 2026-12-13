import { registerSettingsSection } from "../settings-export";

export const fishingSpotRanges = {
  "scanSpeed": {"name":"Скорость прохода", "min":0, "max":300, "step":5, "initial":100},
  "centerSize": {"name":"Размер", "min":35, "max":240, "step":5, "initial":100},
  "centerBrightness": {"name":"Яркость", "min":0, "max":250, "step":5, "initial":100},
  "centerPulse": {"name":"Глубина пульсации", "min":0, "max":150, "step":5, "initial":100},
  "centerPulseRate": {"name":"Скорость пульсации", "min":0, "max":300, "step":5, "initial":100},
  "edgeBrightness": {"name":"Яркость", "min":0, "max":250, "step":5, "initial":100},
  "edgeContrast": {"name":"Контраст", "min":50, "max":200, "step":5, "initial":100},
  "edgeSpeed": {"name":"Скорость движения", "min":0, "max":300, "step":5, "initial":100}
} as const;

export const fishingSpotColors = {
  "normalColor": "#9ccdd1",
  "specialColor": "#cdb6ff",
  "lightColor": "#ffb63d"
} as const;

type RangeKey = keyof typeof fishingSpotRanges;
type ColorKey = keyof typeof fishingSpotColors;
type NumericSettings = Record<RangeKey, number>;

export interface FishingSpotSettings extends NumericSettings, Record<ColorKey, string> {
  enabled: boolean;
  testSpots: boolean;
  mode: 'edge' | 'center';
}

const storageKey = 'gnev-glubin-visual-v2-fishing-spots-v1';
const rangeKeys = Object.keys(fishingSpotRanges) as RangeKey[];
const colorKeys = Object.keys(fishingSpotColors) as ColorKey[];

export function defaultFishingSpotSettings(): FishingSpotSettings {
  const numeric = Object.fromEntries(rangeKeys.map(key => [key, fishingSpotRanges[key].initial])) as NumericSettings;
  return { ...numeric, ...fishingSpotColors, enabled: false, testSpots: false, mode: 'edge' };
}

export function readFishingSpotSettings(input: unknown): FishingSpotSettings {
  const state = defaultFishingSpotSettings();
  if (!input || typeof input !== 'object') return state;
  const saved = input as Partial<FishingSpotSettings>;
  for (const key of rangeKeys) {
    const value = saved[key];
    const { min, max, step } = fishingSpotRanges[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      state[key] = Math.min(max, Math.max(min, min + Math.round((value-min)/step)*step));
    }
  }
  for (const key of colorKeys) {
    const value = saved[key];
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) state[key] = value.toLowerCase();
  }
  if (typeof saved.enabled === 'boolean') state.enabled = saved.enabled;
  if (typeof saved.testSpots === 'boolean') state.testSpots = saved.testSpots;
  if (saved.mode === 'edge' || saved.mode === 'center') state.mode = saved.mode;
  return state;
}

export function mountFishingSpotSettings(host: HTMLElement) {
  let saved: unknown;
  try {
    const previous = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    // Keep existing tuning but start with a clear map until the player opts back in.
    saved = previous?.mapVisibilitySet ? previous : { ...previous, enabled: false };
  } catch {
    // Invalid or unavailable storage starts the panel at its defaults.
  }
  let state = readFishingSpotSettings(saved);
  // All IDs and labels are defined by the game markup and the setting schema.
  const ranges = Object.fromEntries(rangeKeys.map(key => [key, host.querySelector<HTMLInputElement>('#fish-'+key)!])) as Record<RangeKey, HTMLInputElement>;
  const outputs = Object.fromEntries(rangeKeys.map(key => [key, host.querySelector<HTMLOutputElement>('#fish-'+key+'-value')!])) as Record<RangeKey, HTMLOutputElement>;
  const colors = Object.fromEntries(colorKeys.map(key => [key, host.querySelector<HTMLInputElement>('#fish-'+key)!])) as Record<ColorKey, HTMLInputElement>;
  const enabled = host.querySelector<HTMLInputElement>('#fish-enabled')!;
  const test = host.querySelector<HTMLInputElement>('#fish-testSpots')!;
  const mode = host.querySelector<HTMLSelectElement>('#fish-mode')!;
  const reset = host.querySelector<HTMLButtonElement>('#fish-reset')!;

  const sections = Array.from(host.querySelectorAll<HTMLElement>('[data-fish-when]'));
  const hint = host.querySelector<HTMLElement>('#fish-hint')!;

  function updateReadouts() {
    // Hide only the irrelevant controls. Keep the other mode's values for the
    // next switch, including the exact-value inputs added by Studio.
    for (const section of sections) {
      section.hidden = !state.enabled || (section.dataset.fishWhen !== 'on' && section.dataset.fishWhen !== state.mode);
    }
    const message = !state.enabled ? 'Свечение выключено. Настройки обоих режимов сохранены.'
      : state.testSpots ? 'Когда игровые места отключены, эффект остаётся виден в двух тестовых зонах.'
      : 'Обычное место находится в правом проливе, особое — у затопленного корабля слева.';
    if (hint.textContent !== message) hint.textContent = message;
    for (const key of rangeKeys) outputs[key].value = state[key] + '%';
  }

  function sync() {
    for (const key of rangeKeys) ranges[key].value = String(state[key]);
    for (const key of colorKeys) colors[key].value = state[key];
    enabled.checked = state.enabled;
    test.checked = state.testSpots;
    mode.value = state.mode;
    updateReadouts();
  }

  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...state, mapVisibilitySet: true }));
    } catch {
      // The settings remain active for this session.
    }
  }

  function capture() {
    state = readFishingSpotSettings({
      ...Object.fromEntries(rangeKeys.map(key => [key, ranges[key].valueAsNumber])),
      ...Object.fromEntries(colorKeys.map(key => [key, colors[key].value])),
      enabled: enabled.checked,
      testSpots: test.checked,
      mode: mode.value,
    });
    updateReadouts();
    persist();
  }

  host.addEventListener('input', capture);
  host.addEventListener('change', capture);
  reset.addEventListener('click', () => {
    state = defaultFishingSpotSettings();
    sync();
    persist();
  });
  sync();
  registerSettingsSection("fishingSpot", () => ({ ...state }), preset => {
    state = readFishingSpotSettings(preset);
    sync();
    persist();
  });
  return { get value() { return state; } };
}
