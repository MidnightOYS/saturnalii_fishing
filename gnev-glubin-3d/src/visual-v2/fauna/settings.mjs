export const EFFECTS = [
  { id: 'silver-cloud', name: 'Серебряное облако', color: '#91d7bc' },
  { id: 'striped-current', name: 'Полосатая лента', color: '#91b7e5' },
  { id: 'coral-garden', name: 'Коралловый сад', color: '#f793aa' },
];

export const ZONES = [
  { id: 'west', name: 'Западная бухта' },
  { id: 'channel', name: 'Центральный пролив' },
  { id: 'east', name: 'Восточная бухта' },
  { id: 'deep', name: 'Южная глубина' },
];

export const GLOBAL_FIELDS = [
  ['enabled', 'Подводная фауна'],
  ['opacity', 'Общая видимость', 0, 100, 1, '%'],
  ['density', 'Плотность по карте', 0, 200, 5, '%'],
  ['cap', 'Лимит групп на карте', 0, 24, 1, ''],
  ['tempo', 'Темп жизни и движения', 0, 250, 5, '%'],
  ['separation', 'Дистанция между группами', 0, 440, 10, ' ед.'],
  ['refraction', 'Преломление под водой', 0, 200, 5, '%'],
  ['waterTint', 'Тон воды на спрайтах', 0, 100, 1, '%'],
  ['seed', 'Вариант расстановки', 1, 99999, 1, ''],
];

export const EFFECT_SECTIONS = [
  ['Внешний вид', [
    ['enabled', 'Включить эффект'],
    ['size', 'Размер', 30, 250, 5, '%'],
    ['opacity', 'Видимость', 0, 100, 1, '%'],
    ['depth', 'Глубина', 0, 100, 1, '%'],
    ['members', 'Особей внутри группы', 20, 180, 5, '%'],
    ['spread', 'Разброс внутри группы', 45, 180, 5, '%'],
    ['sizeJitter', 'Разброс размера групп', 0, 70, 5, '%'],
    ['opacityJitter', 'Разброс видимости групп', 0, 80, 5, '%'],
  ]],
  ['Появление и исчезание', [
    ['count', 'Лимит групп этого вида', 0, 12, 1, ''],
    ['interval', 'Интервал попыток', .5, 120, .5, ' с'],
    ['chance', 'Шанс за попытку', 0, 100, 1, '%'],
    ['weight', 'Частота в общем миксе', 0, 200, 5, '%'],
    ['lifetime', 'Время жизни группы', 1, 180, 1, ' с'],
    ['fadeIn', 'Плавное появление', 0, 12, .25, ' с'],
    ['fadeOut', 'Плавное исчезание', 0, 15, .25, ' с'],
    ['timingJitter', 'Разброс времени', 0, 75, 5, '%'],
  ]],
  ['Движение', [
    ['speed', 'Скорость по карте', 0, 300, 5, '%'],
    ['animation', 'Темп взмахов и пульсации', 0, 250, 5, '%'],
    ['pathScale', 'Амплитуда маршрута', 0, 150, 5, '%'],
    ['speedJitter', 'Разброс скорости групп', 0, 70, 5, '%'],
  ]],
];

export const MIX_MODES = [
  ['overlap', 'Свободное смешивание'],
  ['spread', 'Разводить соседние группы'],
  ['cluster', 'Собирать разные виды рядом'],
];

const globalDefaults = {
  enabled: true, opacity: 88, density: 100, cap: 8, tempo: 100,
  separation: 130, refraction: 70, waterTint: 20, seed: 35619, mix: 'spread', guides: false,
};
const effectDefaults = {
  enabled: true, size: 100, opacity: 86, depth: 43, members: 100, spread: 100,
  sizeJitter: 15, opacityJitter: 12, count: 3, interval: 7, chance: 88, weight: 100,
  lifetime: 28, fadeIn: 2, fadeOut: 2.5, timingJitter: 18,
  speed: 100, animation: 100, pathScale: 100, speedJitter: 15,
};
const effectOverrides = {
  'silver-cloud': { depth: 41, count: 3, interval: 5.5, zones: {west: 100, channel: 70, east: 25, deep: 15} },
  'striped-current': { depth: 54, count: 3, interval: 7, opacity: 91, fadeOut: 2,
    zones: {west: 38, channel: 95, east: 90, deep: 52} },
  'coral-garden': { depth: 35, count: 2, size: 86, opacity: 94, interval: 10, lifetime: 39,
    fadeIn: 3, fadeOut: 4, zones: {west: 45, channel: 20, east: 100, deep: 82} },
};

export const PRESETS = [
  ['balanced', 'Сбалансированная гавань'],
  ['quiet', 'Редкие встречи'],
  ['shoals', 'Больше косяков'],
  ['bloom', 'Цветение медуз'],
];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const validObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function readField(value, fallback, min, max, step) {
  if (min === undefined) return typeof value === 'boolean' ? value : fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const snapped = Math.round((clamp(value, min, max) - min) / step) * step + min;
  return Number(clamp(snapped, min, max).toFixed(4));
}

/**
 * @template {object} T
 * @param {Array} fields
 * @param {object | undefined} source
 * @param {T} defaults
 * @returns {T}
 */
function normalizeFields(fields, source, defaults) {
  const clean = {...defaults};
  for (const [key, , min, max, step] of fields) {
    clean[key] = readField(source?.[key], defaults[key], min, max, step);
  }
  return clean;
}

export function normalizeSettings(input) {
  const global = normalizeFields(GLOBAL_FIELDS, input?.global, globalDefaults);
  global.mix = MIX_MODES.some(([id]) => id === input?.global?.mix) ? input.global.mix : globalDefaults.mix;
  global.guides = readField(input?.global?.guides, false);
  const effects = {};
  for (const { id } of EFFECTS) {
    const defaults = {...effectDefaults, ...effectOverrides[id]};
    const source = input?.effects?.[id];
    const fields = EFFECT_SECTIONS.flatMap(([, defs]) => defs);
    effects[id] = normalizeFields(fields, source, defaults);
    effects[id].zones = Object.fromEntries(ZONES.map(({ id: zone }) => [
      zone, readField(source?.zones?.[zone], defaults.zones[zone], 0, 100, 5),
    ]));
  }
  return {version: 1, global, effects};
}

export function readPreset(text) {
  const data = JSON.parse(text);
  if (!validObject(data) || data.version !== 1 || !validObject(data.global) || !validObject(data.effects)) {
    throw new Error('Нужен JSON пресета подводной фауны версии 1.');
  }
  return normalizeSettings(data);
}

export function preset(name) {
  const config = normalizeSettings();
  const {global, effects} = config;
  const silver = effects['silver-cloud'];
  const striped = effects['striped-current'];
  const coral = effects['coral-garden'];
  if (name === 'quiet') {
    Object.assign(global, {cap: 4, tempo: 85, opacity: 69, separation: 185});
    Object.assign(silver, {count: 2, interval: 13, weight: 80});
    Object.assign(striped, {count: 1, interval: 17, weight: 70});
    Object.assign(coral, {count: 1, interval: 21, size: 75});
  } else if (name === 'shoals') {
    Object.assign(global, {cap: 12, separation: 70, opacity: 87});
    Object.assign(silver, {count: 5, interval: 4, members: 120, weight: 125});
    Object.assign(striped, {count: 5, interval: 5.5, speed: 124});
    Object.assign(coral, {count: 1, weight: 55});
  } else if (name === 'bloom') {
    Object.assign(global, {cap: 10, mix: 'cluster', separation: 165, opacity: 91});
    Object.assign(silver, {count: 2, weight: 75});
    Object.assign(striped, {count: 2, weight: 65});
    Object.assign(coral, {count: 5, size: 108, interval: 5, weight: 145, depth: 32, fadeIn: 3.5, fadeOut: 5});
  }
  return normalizeSettings(config);
}
