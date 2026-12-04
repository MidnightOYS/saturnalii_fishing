import { normalizeCurve, smoothCurve, type CloudCurve } from './easing';

const range = <K extends string>(key: K, label: string, value: number, min: number, max: number, unit = '%', step = 1) =>
  ({ kind: 'range', key, label, value, min, max, unit, step } as const);
const toggle = <K extends string>(key: K, label: string, value: boolean) =>
  ({ kind: 'toggle', key, label, value } as const);
const color = <K extends string>(key: K, label: string, value: string) =>
  ({ kind: 'color', key, label, value } as const);
const select = <K extends string>(key: K, label: string, value: string, options: readonly (readonly [string, string])[]) =>
  ({ kind: 'select', key, label, value, options } as const);

export const fogZones = ['northWest', 'northEast', 'bay', 'wreck'] as const;
const zoneControls = <T extends typeof fogZones[number]>(zone: T) => [
  toggle(`${zone}Enabled` as const, 'Показывать группу', true),
  range(`${zone}X` as const, 'Сдвиг X', 0, -50, 50),
  range(`${zone}Y` as const, 'Сдвиг Y', 0, -50, 50),
  range(`${zone}Scale` as const, 'Размер группы', 100, 25, 250),
  range(`${zone}Opacity` as const, 'Видимость группы', 100, 0, 100),
] as const;

export const cloudGroups = [
  { layer: 'fog', title: 'Внешний вид', controls: [
    toggle('fogEnabled', 'Показывать заводь', true),
    range('fogOpacity', 'Непрозрачность', 91, 0, 100),
    range('fogDensity', 'Плотность', 71, 0, 100),
    range('fogScale', 'Общий размер', 100, 35, 220),
    range('fogLength', 'Длина лент', 100, 30, 240),
    range('fogWidth', 'Ширина лент', 100, 25, 250),
    range('fogDetail', 'Фактура и прожилки', 82, 0, 100),
    range('fogSoftness', 'Мягкость краёв', 100, 25, 180),
    range('fogProtection', 'Просветы над ориентирами', 100, 0, 100),
    color('fogHighlight', 'Светлый тон', '#fcedd0'),
    color('fogMidtone', 'Полутон', '#b0b3a5'),
    color('fogShadow', 'Тон теней', '#4f616b'),
  ] },
  { layer: 'fog', title: 'Положение и ветер', controls: [
    range('fogX', 'Сдвиг всего слоя по X', 0, -65, 65),
    range('fogY', 'Сдвиг всего слоя по Y', 0, -65, 65),
    range('fogDrift', 'Амплитуда дрейфа', 100, 0, 350),
    range('fogWindSpeed', 'Скорость ветра', 43, 0, 350),
    range('fogWindAngle', 'Направление ветра', -5, -180, 180, '°'),
    toggle('fogFreeze', 'Заморозить движение', false),
  ] },
  { layer: 'fog', title: 'Левый верхний шлейф', controls: zoneControls('northWest') },
  { layer: 'fog', title: 'Правый верхний шлейф', controls: zoneControls('northEast') },
  { layer: 'fog', title: 'Правая заводь', controls: zoneControls('bay') },
  { layer: 'fog', title: 'Дымка у кораблекрушения', controls: zoneControls('wreck') },
  { layer: 'crown', title: 'Внешний вид и объём', controls: [
    toggle('crownEnabled', 'Показывать венец', true),
    select('crownShape', 'Форма облаков', 'vignette', [['vignette', 'Округлая виньетка'], ['banks', 'Четыре гряды']]),
    range('crownOpacity', 'Непрозрачность', 100, 0, 100),
    range('crownDensity', 'Плотность объёма', 83, 0, 200),
    range('crownReach', 'Заполнение периметра', 100, 30, 210),
    range('crownHeight', 'Высота над картой', 100, 60, 170),
    range('crownThickness', 'Толщина слоя по высоте', 100, 35, 180),
    range('crownSwells', 'Выраженность клубов', 100, 0, 175),
    range('crownClumpSize', 'Размер клубов и рисунка', 100, 45, 205),
    range('crownDetail', 'Фактура объёма', 100, 0, 160),
    range('crownSoftness', 'Мягкость краёв', 100, 35, 185),
    color('crownHighlight', 'Светлый тон', '#f7e5c4'),
    color('crownShadow', 'Тон теней', '#7d8a88'),
    range('crownLight', 'Интенсивность света', 100, 20, 160),
    range('crownShadowDepth', 'Глубина затенения', 100, 0, 180),
    range('crownLightAzimuth', 'Направление света', -151, -180, 180, '°'),
    range('crownLightElevation', 'Высота света', 49, 15, 85, '°'),
  ] },
  { layer: 'crown', title: 'Границы и положение', controls: [
    select('crownAnchor', 'Привязка периметра', 'overview', [['overview', 'Края экрана на общем плане'], ['map', 'Границы всей карты']]),
    range('crownNorth', 'Заполнение сверху', 100, 0, 200),
    range('crownEast', 'Заполнение справа', 100, 0, 200),
    range('crownSouth', 'Заполнение снизу', 100, 0, 200),
    range('crownWest', 'Заполнение слева', 100, 0, 200),
    range('crownNorthOffset', 'Сдвиг верхней гряды внутрь', 0, -25, 25),
    range('crownEastOffset', 'Сдвиг правой гряды внутрь', 0, -25, 25),
    range('crownSouthOffset', 'Сдвиг нижней гряды внутрь', 0, -25, 25),
    range('crownWestOffset', 'Сдвиг левой гряды внутрь', 0, -25, 25),
    range('crownX', 'Общий сдвиг X', 0, -35, 35),
    range('crownY', 'Общий сдвиг Y', 0, -35, 35),
    range('crownClearCenter', 'Защита центральной зоны', 0, 0, 100),
  ] },
  { layer: 'crown', title: 'Движение, зум и появление', controls: [
    range('crownWindSpeed', 'Скорость ветра', 43, 0, 350),
    range('crownWindAngle', 'Направление ветра', -5, -180, 180, '°'),
    range('crownDrift', 'Амплитуда дрейфа гряд', 10, 0, 120),
    toggle('crownFreeze', 'Заморозить движение', false),
    range('crownTravel', 'Глубина захода из-за кадра', 25, 0, 60),
    range('crownFullZoom', 'Полный венец до масштаба', 100, 100, 200),
    range('crownHideZoom', 'Венец исчезает при масштабе', 120, 101, 390),
    range('crownEnter', 'Время появления', 90, 8, 300, ' с', 1),
    range('crownExit', 'Время ухода', 90, 8, 300, ' с', 1),
    toggle('crownVariation', 'Новый рисунок при каждом полном возвращении', true),
    range('crownSeed', 'Номер постоянного рисунка', 275, 1, 4093, ''),
  ] },
  { layer: 'crown', title: 'Качество рендера', controls: [
    range('crownResolution', 'Разрешение облачного слоя', 50, 20, 80),
    range('crownMotionResolution', 'Разрешение при переходе', 34, 15, 80),
    range('crownSamples', 'Шаги вдоль луча', 24, 8, 36, ''),
    range('crownLightSamples', 'Выборки самозатенения', 2, 0, 2, ''),
    range('crownMaxBuffer', 'Макс. сторона буфера', 768, 256, 1536, ' px', 32),
    range('crownRenderFps', 'Лимит облачного рендера', 30, 0, 60, ' FPS'),
  ] },
] as const;

export type CloudControl = typeof cloudGroups[number]['controls'][number];
type ScalarSettings = {
  [C in CloudControl as C['key']]: C['kind'] extends 'range' ? number : C['kind'] extends 'toggle' ? boolean : string;
};
export type CloudSettings = ScalarSettings & { crownEnterCurve: CloudCurve; crownExitCurve: CloudCurve };
type Values = Record<keyof ScalarSettings, number | boolean | string>;
const controls: CloudControl[] = cloudGroups.flatMap(group => [...group.controls]) as CloudControl[];
export const DEFAULT_CLOUD_SETTINGS: CloudSettings = {
  ...Object.fromEntries(controls.map(control => [control.key, control.value])) as ScalarSettings,
  crownEnterCurve: smoothCurve, crownExitCurve: smoothCurve,
};
const key = 'gnev-glubin-visual-v2-clouds-v1';

export function normalizeCloudSettings(value: unknown): CloudSettings {
  const clean = { ...DEFAULT_CLOUD_SETTINGS } as Values;
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  for (const control of controls) {
    const raw = source[control.key];
    if (control.kind === 'toggle' && typeof raw === 'boolean') clean[control.key] = raw;
    if (control.kind === 'color' && typeof raw === 'string' && /^#[\da-f]{6}$/i.test(raw)) clean[control.key] = raw.toLowerCase();
    if (control.kind === 'select' && typeof raw === 'string' && control.options.some(([option]) => option === raw)) clean[control.key] = raw;
    if (control.kind === 'range' && typeof raw === 'number' && Number.isFinite(raw)) {
      const snapped = Math.round((raw - control.min) / control.step) * control.step + control.min;
      clean[control.key] = Math.min(control.max, Math.max(control.min, snapped));
    }
  }
  clean.crownHideZoom = Math.max(Number(clean.crownHideZoom), Number(clean.crownFullZoom) + 1);
  // A v1 preset that specified a crown predates the shape selector. Preserve its
  // silhouette; a fresh installation (and an explicit reset) gets the vignette.
  if (!Object.hasOwn(source, 'crownShape') && controls.some(c => c.key.startsWith('crown') && Object.hasOwn(source, c.key))) clean.crownShape = 'banks';
  return { ...clean as ScalarSettings, crownEnterCurve: normalizeCurve(source.crownEnterCurve), crownExitCurve: normalizeCurve(source.crownExitCurve) };
}

export function readCloudSettings(): CloudSettings {
  try {
    return normalizeCloudSettings(JSON.parse(localStorage.getItem(key) ?? 'null'));
  } catch {
    return { ...DEFAULT_CLOUD_SETTINGS };
  }
}

export function saveCloudSettings(settings: CloudSettings): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
