import { registerSettingsSection } from '../settings-export';
import { FISHING_BALANCE_DESCRIPTORS, normalizeFishingBalance } from './model';
import {
  chartFor, chartOverrideJson, FISHING_CATCH_CHARTS, FISHING_CHARTS, normalizeChartOverrides,
} from './charts';
import type { BaitKind } from './inventory-state';

const storageKey = 'gd.visual-v2.acoustic-fishing.v1';

const harborRanges = {
  spotReach: { label: 'Дальность заброса от центра места', min: .25, max: 1.5, step: .01, unit: '×', initial: 1 },
  wormWait: { label: 'Ожидание с червём', min: .1, max: 3, step: .01, unit: '×', initial: 1 },
  flyWait: { label: 'Ожидание с мушкой', min: .1, max: 3, step: .01, unit: '×', initial: .7 },
  lureWait: { label: 'Ожидание с блесной', min: .1, max: 3, step: .01, unit: '×', initial: .5 },
  lureCommonWeight: { label: 'Вес обычной рыбы при ловле на блесну', min: .1, max: 20, step: .1, unit: '×', initial: 1 },
  lureLargeWeight: { label: 'Вес крупной трудной рыбы при ловле на блесну', min: .1, max: 20, step: .1, unit: '×', initial: 4 },
} as const;

type HarborRange = keyof typeof harborRanges;
type VoiceMode = 'equipped' | 'clay' | 'harp';
type Basket = 'wicker' | 'leather';

function normalize(input: unknown) {
  const saved = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const rawHarbor = saved.harbor && typeof saved.harbor === 'object' ? saved.harbor as Record<string, unknown> : {};
  const harbor = Object.fromEntries(Object.entries(harborRanges).map(([key, { initial, min, max, step }]) => {
    const value = rawHarbor[key];
    return [key, typeof value === 'number' && Number.isFinite(value)
      ? Number(Math.max(min, Math.min(max, min + Math.round((value - min) / step) * step)).toFixed(4))
      : initial];
  })) as Record<HarborRange, number>;
  const voice: VoiceMode = saved.voice === 'clay' || saved.voice === 'harp' ? saved.voice : 'equipped';
  return {
    harbor,
    voice,
    sound: saved.sound !== false,
    liveSpots: saved.liveSpots !== false,
    moonAtNight: saved.moonAtNight !== false,
    track: FISHING_CATCH_CHARTS.find(chart => chart.id === saved.track)?.id ?? '',
    balance: normalizeFishingBalance(saved.balance),
    charts: normalizeChartOverrides(saved.charts),
  };
}

export type HarborFishingSettings = ReturnType<typeof normalize>;

type SettingsActions = {
  preview: (trackId: string) => boolean;
  practice: (trackId: string) => boolean;
  chooseBasket: (kind: Basket) => boolean;
  basket: () => Basket | undefined;
  equipBait: (kind: BaitKind) => boolean;
  bait: () => BaitKind | undefined;
  fishName: (kind: string) => string | undefined;
  fillBasket: () => boolean;
};

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', label = '') {
  const element = document.createElement(tag);
  element.className = className;
  if (label) element.textContent = label;
  return element;
}

export function mountAcousticFishingSettings(host: HTMLElement, actions: SettingsActions) {
  // A Studio preview can force a nocturnal catch before the first cast starts the clock.
  const studio = import.meta.env.VITE_STUDIO === '1';
  let saved: unknown;
  if (studio) {
    try { saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null'); } catch { /* Defaults are available offline. */ }
  }
  let state = normalize(saved);
  const controls: Array<() => void> = [];
  const status = make('p', 'ss-help');
  status.setAttribute('role', 'status');

  function update(patch: Partial<HarborFishingSettings> = {}) {
    state = normalize({ ...state, ...patch });
    for (const sync of controls) sync();
    if (!studio) return;
    try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* This session still uses the settings. */ }
  }

  function section(title: string, collapsible = false) {
    if (collapsible) {
      const field = make('details', 'ss-group ss-detail');
      field.append(make('summary', 'ss-summary', title));
      const content = make('div', 'ss-detail-inner');
      field.append(content);
      host.append(field);
      return content;
    }
    const group = make('section', 'ss-group');
    group.append(make('h3', 'ss-subhead', title));
    host.append(group);
    return group;
  }

  function select(parent: HTMLElement, id: string, title: string, choices: [string, string][]) {
    const row = make('div', 'ss-choice');
    const label = make('label', '', title);
    const input = make('select');
    label.htmlFor = input.id = 'acoustic-fishing-' + id;
    for (const [value, name] of choices) input.add(new Option(name, value));
    row.append(label, input);
    parent.append(row);
    return input;
  }

  function checkbox(parent: HTMLElement, title: string, read: () => boolean, write: (checked: boolean) => void) {
    const label = make('label', 'checkbox');
    const input = make('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => write(input.checked));
    controls.push(() => { input.checked = read(); });
    label.append(input, ' ' + title);
    parent.append(label);
  }

  function range(
    parent: HTMLElement, key: string, spec: {label: string; min: number; max: number; step: number; unit: string},
    read: () => number, write: (value: number) => void,
  ) {
    const field = make('div', 'ss-field');
    const row = make('div', 'range-label');
    const label = make('label', '', spec.label);
    const output = make('output');
    const input = make('input');
    input.type = 'range';
    input.id = 'acoustic-fishing-' + key;
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    label.htmlFor = input.id;
    output.htmlFor.add(input.id);
    output.id = input.id + '-value';
    row.append(label, output);
    field.append(row, input);
    parent.append(field);
    controls.push(() => {
      input.valueAsNumber = read();
      output.value = String(read()) + (spec.unit ? ' ' + spec.unit : '');
    });
    input.addEventListener('input', () => write(input.valueAsNumber));
  }

  function button(parent: HTMLElement, title: string, act: () => void) {
    const node = make('button', 'ss-action', title);
    node.type = 'button';
    node.addEventListener('click', act);
    parent.append(node);
    return node;
  }

  const general = section('Улов и снасть');
  const track = select(general, 'track', 'Рыба', [
    ['', 'Случайная'], ...FISHING_CATCH_CHARTS.map(chart => [chart.id, chart.title] as [string, string]),
  ]);
  track.addEventListener('change', () => update({ track: track.value }));
  controls.push(() => { track.value = state.track; });
  const voice = select(general, 'voice', 'Тембр', [
    ['equipped', 'По снасти из лавки'], ['clay', 'Глина'], ['harp', 'Арфа'],
  ]);
  voice.addEventListener('change', () => update({ voice: voice.value as VoiceMode }));
  controls.push(() => { voice.value = state.voice; });
  checkbox(general, 'Звук рыбалки', () => state.sound, sound => update({ sound }));
  checkbox(general, 'Ограничивать число промахов сердцами', () => state.balance.heartsEnabled, heartsEnabled =>
    update({ balance: { ...state.balance, heartsEnabled } }));
  checkbox(general, 'Лунная рыба клюёт только ночью', () => state.moonAtNight, moonAtNight => update({ moonAtNight }));
  const basket = select(general, 'basket', 'Корзина', [['wicker', 'Лоза · 5×5'], ['leather', 'Кожа ската · 6×6']]);
  basket.addEventListener('change', () => {
    status.textContent = actions.chooseBasket(basket.value as Basket) ? 'Корзина заменена.' : 'Корзину сейчас нельзя заменить. Проверьте, помещается ли улов в 5×5.';
    syncEquipment();
  });
  const bait = select(general, 'bait', 'Наживка', [['bait-worm', 'Червь'], ['bait-fly', 'Мушка'], ['bait-lure', 'Блесна']]);
  bait.addEventListener('change', () => {
    status.textContent = actions.equipBait(bait.value as BaitKind) ? 'Наживка выбрана.' : 'В корзине нет выбранной наживки.';
    syncEquipment();
  });

  const water = section('Заброс, поклёвка и наживка', true);
  checkbox(water, 'Игровые рыбные места', () => state.liveSpots, liveSpots => update({ liveSpots }));
  for (const [key, spec] of Object.entries(harborRanges) as [HarborRange, (typeof harborRanges)[HarborRange]][]) {
    range(water, key, spec, () => state.harbor[key], value => update({ harbor: { ...state.harbor, [key]: value } }));
  }
  const rhythm = section('Ритм и сложность', true);
  rhythm.append(make('p', 'ss-help', 'Границы попадания совпадают с верхним и нижним краем оправы гнезда.'));
  const feedback = section('Движение лески и рыбы', true);
  const acoustics = section('Акустические сигналы', true);
  for (const key of Object.keys(FISHING_BALANCE_DESCRIPTORS) as (keyof typeof FISHING_BALANCE_DESCRIPTORS)[]) {
    const spec = FISHING_BALANCE_DESCRIPTORS[key];
    if (spec.min === undefined || spec.max === undefined || spec.step === undefined) continue;
    const group = /^(cast|wait|hook)/.test(key) ? water
      : /gain|audio|muted|cue|volume/i.test(key) ? acoustics
      : /^(rod|fish|surge|idleSurge|reel|distance|tension|side|approach)/i.test(key) ? feedback
      : rhythm;
    const scale = spec.unit === '%' ? 100 : 1;
    range(group, key, {
      label: spec.label, min: spec.min * scale, max: spec.max * scale, step: spec.step * scale,
      unit: spec.unit ?? '',
    }, () => Number(state.balance[key]) * scale, value =>
      update({ balance: { ...state.balance, [key]: value / scale } }));
  }
  for (const node of [feedback, acoustics]) if (!node.childElementCount) node.parentElement?.remove();

  const study = section('Тренировка и партитуры', true);
  const studyTrack = select(study, 'study-track', 'Партитура',
    FISHING_CHARTS.map(chart => [chart.id, chart.title]));
  studyTrack.value = 'axel-f';
  const studyActions = make('div', 'ss-actions');
  button(studyActions, 'Прослушать', () => {
    status.textContent = actions.preview(studyTrack.value) ? 'Играет выбранная партитура.' : 'Прослушивание сейчас недоступно.';
  });
  button(studyActions, 'Сыграть', () => {
    if (!actions.practice(studyTrack.value)) status.textContent = 'Тренировка сейчас недоступна.';
  });
  study.append(studyActions);

  const editor = make('details', 'ss-detail');
  editor.append(make('summary', 'ss-summary', 'Редактировать партитуру'));
  const score = make('textarea', 'fishing-score');
  score.rows = 9;
  score.spellcheck = false;
  score.setAttribute('aria-label', 'Партитура в JSON');
  editor.append(make('p', 'ss-help', 'Темп, длина, пульс, высоты и события. В событиях дорожки 0, 1 и 2 соответствуют Q, W и E.'), score);
  function showScore() {
    const base = FISHING_CHARTS.find(chart => chart.id === studyTrack.value);
    score.value = base ? JSON.stringify(JSON.parse(state.charts[base.id] ?? chartOverrideJson(base)), null, 2) : '';
  }
  studyTrack.addEventListener('change', showScore);
  button(editor, 'Применить партитуру', () => {
    const id = studyTrack.value;
    const candidate = normalizeChartOverrides({ [id]: score.value })[id];
    if (!candidate) {
      status.textContent = 'Проверьте JSON, длину партитуры и диапазоны нот.';
      return;
    }
    update({ charts: { ...state.charts, [id]: candidate } });
    showScore();
    status.textContent = 'Партитура сохранена.';
  });
  button(editor, 'Сбросить партитуру', () => {
    const charts = { ...state.charts };
    delete charts[studyTrack.value];
    update({ charts });
    showScore();
    status.textContent = 'Восстановлена исходная партитура.';
  });
  study.append(editor);

  const tools = section('Проверка корзины и сброс', true);
  button(tools, 'Заменить улов тестовой рыбой', () => {
    status.textContent = actions.fillBasket() ? 'Тестовый улов в корзине.' : 'Не удалось заполнить корзину.';
  });
  button(tools, 'Сбросить настройки рыбалки', () => {
    state = normalize(null);
    update();
    showScore();
    status.textContent = 'Восстановлены исходные параметры.';
  });
  host.append(status);

  function syncEquipment() {
    const kind = actions.basket();
    basket.disabled = !kind;
    if (kind) basket.value = kind;
    const activeBait = actions.bait();
    bait.disabled = !activeBait;
    if (activeBait) bait.value = activeBait;
    for (const chart of FISHING_CATCH_CHARTS) {
      const name = actions.fishName(chart.fish);
      const option = [...track.options].find(item => item.value === chart.id);
      if (name && option) option.textContent = name;
    }
  }
  for (const sync of controls) sync();
  syncEquipment();
  showScore();
  if (studio) registerSettingsSection('acousticFishing', () => ({
    ...state,
    charts: Object.fromEntries(FISHING_CHARTS.map(chart =>
      [chart.id, state.charts[chart.id] ?? chartOverrideJson(chart)])),
  }), next => {
    state = normalize(next);
    update();
    showScore();
    status.textContent = '';
  });

  return {
    get value() { return state; },
    chart(id: string) { return chartFor(id, state.charts[id]); },
    syncEquipment,
  };
}
