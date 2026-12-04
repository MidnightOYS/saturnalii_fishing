const storageKey = 'gnev-glubin-visual-v2-storm-v1';

type Range = readonly [initial: number, min: number, max: number, step: number];
const slider = (initial: number, min: number, max: number, step = 1): Range => [initial, min, max, step];

export const settingsSpec = {
  downpour: { enabled: true, strength: slider(100, 0, 130), density: slider(100, 25, 180), speed: slider(100, 25, 180) },
  silver: { enabled: false, strength: slider(100, 0, 130), density: slider(100, 25, 180), speed: slider(100, 25, 180) },
  waves: { enabled: true, strength: slider(100, 0, 150), speed: slider(100, 0, 180), foam: slider(100, 0, 160) },
  glass: {
    enabled: true, strength: slider(100, 0, 100), count: slider(15, 1, 36), flow: slider(60, 0, 100),
    smallSize: slider(100, 30, 180), largeSize: slider(100, 30, 180), largeShare: slider(25, 5, 65),
    speed: slider(100, 20, 200), hold: slider(100, 15, 230), distance: slider(100, 20, 160), bend: slider(100, 0, 180),
    trail: slider(94, 0, 100), trailWidth: slider(100, 25, 190), trailLife: slider(100, 25, 220),
    refraction: slider(100, 0, 130), bokehCount: slider(5, 0, 15), bokehSize: slider(88, 30, 180),
    bokehStrength: slider(69, 0, 100), dispersion: slider(50, 0, 100),
  },
  bolt: { enabled: true, brightness: slider(100, 0, 100), interval: slider(15, 3, 70, .5) },
  distant: { enabled: true, brightness: slider(78, 0, 100), interval: slider(23, 3, 70, .5) },
} as const;

export type Layer = keyof typeof settingsSpec;
type Values<T> = { -readonly [P in keyof T]: T[P] extends Range ? number : boolean };
export type StormSettings = { [K in Layer]: Values<(typeof settingsSpec)[K]> } & { syncLightning: boolean };
export type RainSettings = StormSettings['downpour'];
export type GlassSettings = StormSettings['glass'];
export type LightningSettings = StormSettings['bolt'];

export function normalizeStormSettings(raw: unknown) {
  const values = {} as Record<string, Record<string, boolean | number>>;
  const stored = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  for (const [layer, fields] of Object.entries(settingsSpec)) {
    const source = stored[layer];
    const record = source && typeof source === 'object' ? source as Record<string, unknown> : {};
    const target: Record<string, boolean | number> = {};
    for (const [key, spec] of Object.entries(fields)) {
      const current = record[key];
      if (typeof spec === 'boolean') target[key] = typeof current === 'boolean' ? current : spec;
      else {
        const [initial, min, max, step] = spec;
        const value = typeof current === 'number' && Number.isFinite(current) ? current : initial;
        target[key] = Math.min(max, Math.max(min, min + Math.round((value - min) / step) * step));
      }
    }
    values[layer] = target;
  }
  return { ...values, syncLightning: stored.syncLightning === true } as StormSettings;
}

export function stormDefaults() { return normalizeStormSettings(undefined); }

export function readStormSettings() {
  try { return normalizeStormSettings(JSON.parse(localStorage.getItem(storageKey) ?? 'null')); }
  catch { return stormDefaults(); }
}

export function saveStormSettings(settings: StormSettings) {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); }
  catch { /* Storage is optional. */ }
}

export function amount(settings: { enabled: boolean; strength: number }) {
  return settings.enabled ? settings.strength / 100 : 0;
}
