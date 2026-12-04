import { makeCloudCurve } from './curve-editor';
import {
  cloudGroups, DEFAULT_CLOUD_SETTINGS, normalizeCloudSettings, readCloudSettings, saveCloudSettings,
  type CloudControl, type CloudSettings,
} from './settings';

export function mountCloudSettings(host: HTMLElement) {
  let current = readCloudSettings();
  let revision = 0;
  let layoutRequests = 0;
  const curveSync: (() => void)[] = [];
  const elements = new Map<CloudControl['key'], {
    control: CloudControl;
    input: HTMLInputElement | HTMLSelectElement;
    output?: HTMLOutputElement;
  }>();

  const status = document.createElement('p');
  status.className = 'cloud-status';
  status.setAttribute('role', 'status');
  status.hidden = true;

  function report(message: string) {
    status.textContent = message;
    status.hidden = !message;
  }

  function apply(next: unknown) {
    current = normalizeCloudSettings(next);
    revision++;
    sync();
    report(saveCloudSettings(current) ? '' : 'Браузер заблокировал сохранение. Можно экспортировать настройки в JSON.');
  }

  function sync() {
    for (const refresh of curveSync) refresh();
    for (const [key, { control, input, output }] of elements) {
      const value = current[key];
      // A fixed layout seed is ignored whenever a new random crown is requested.
      if (key === 'crownSeed') input.disabled = current.crownVariation;
      if (key === 'crownHideZoom' && input instanceof HTMLInputElement) {
        input.min = String(current.crownFullZoom + 1);
      }
      if (control.kind === 'toggle' && input instanceof HTMLInputElement) {
        input.checked = value === true;
      } else {
        input.value = String(value);
      }
      if (output && control.kind === 'range') {
        const numeric = Number(value);
        output.value = (control.unit === ' с' ? (numeric / 100).toLocaleString('ru') : String(numeric)) + control.unit;
      }
    }
  }

  function makeInput(control: CloudControl, section: HTMLElement) {
    if (control.key === 'crownEnter' || control.key === 'crownExit') {
      const key = control.key, curveKey = key === 'crownEnter' ? 'crownEnterCurve' : 'crownExitCurve';
      const chart = makeCloudCurve(key === 'crownEnter', curve => apply({ ...current, [curveKey]: curve }), duration => apply({ ...current, [key]: duration }));
      curveSync.push(() => chart.sync(current[curveKey], current[key]));
      section.append(chart.root); return;
    }
    const id = `cloud-${control.key}`;
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = control.label;

    let input: HTMLInputElement | HTMLSelectElement;
    let output: HTMLOutputElement | undefined;
    if (control.kind === 'select') {
      input = document.createElement('select');
      for (const [value, name] of control.options) input.append(new Option(name, value));
      section.append(label, input);
    } else {
      input = document.createElement('input');
      input.type = control.kind === 'toggle' ? 'checkbox' : control.kind;
      if (control.kind === 'range') {
        input.min = String(control.min);
        input.max = String(control.max);
        input.step = String(control.step);
        output = document.createElement('output');
        output.htmlFor = id;
        const row = document.createElement('div');
        row.className = 'range-label';
        row.append(label, output);
        section.append(row, input);
      } else if (control.kind === 'toggle') {
        label.className = 'checkbox';
        label.prepend(input);
        section.append(label);
      } else {
        const row = document.createElement('div');
        row.className = 'color-label';
        row.append(label, input);
        section.append(row);
      }
    }
    input.id = id;
    input.addEventListener('input', () => {
      const value = input instanceof HTMLInputElement
        ? control.kind === 'toggle' ? input.checked : control.kind === 'range' ? input.valueAsNumber : input.value
        : input.value;
      apply({ ...current, [control.key]: value });
    });
    elements.set(control.key, { control, input, output });
  }

  function button(label: string, action: () => void) {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.addEventListener('click', action);
    return node;
  }

  function details(title: string, open = false) {
    const panel = document.createElement('details');
    panel.className = 'cloud-section';
    panel.open = open;
    const summary = document.createElement('summary');
    summary.textContent = title;
    const fields = document.createElement('div');
    fields.className = 'cloud-fields';
    panel.append(summary, fields);
    return { panel, fields };
  }

  const root = details('Облака');
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  file.addEventListener('change', async () => {
    const inputFile = file.files?.[0];
    file.value = '';
    if (!inputFile) return;
    try {
      if (inputFile.size > 64 * 1024) throw new Error('size');
      const preset = JSON.parse(await inputFile.text());
      if (preset?.schema !== 1 || !preset.settings || typeof preset.settings !== 'object' ||
          Array.isArray(preset.settings) || !Object.keys(preset.settings).some(name => Object.hasOwn(DEFAULT_CLOUD_SETTINGS, name))) {
        throw new Error('format');
      }
      apply(preset.settings);
      layoutRequests++;
      if (status.hidden) report('Настройки загружены.');
    } catch {
      report('Не удалось прочитать пресет облаков. Выберите JSON, экспортированный из настроек.');
    }
  });

  const files = document.createElement('div');
  files.className = 'cloud-actions';
  const presets = document.createElement('div');
  presets.className = 'cloud-actions';
  const presetRoot = new URL('cloud-presets/', new URL('visual-v2/', document.baseURI));
  for (const [fileName, label] of [
    ['01-base.json', 'Базовый'],
    ['02-open-center.json', 'Открытый центр'],
    ['03-evening.json', 'Вечерний'],
  ]) {
    presets.append(button(label, async () => {
      try {
        const response = await fetch(new URL(fileName, presetRoot));
        if (!response.ok) throw new Error('fetch');
        const preset = await response.json();
        if (preset?.schema !== 1 || !preset.settings || typeof preset.settings !== 'object') throw new Error('format');
        apply(preset.settings);
        layoutRequests++;
        if (status.hidden) report(`Пресет «${label}» загружен.`);
      } catch {
        report(`Не удалось загрузить пресет «${label}».`);
      }
    }));
  }
  files.append(
    button('Экспорт облаков в JSON', () => {
      const text = JSON.stringify({ schema: 1, settings: current }, null, 2);
      const url = URL.createObjectURL(new Blob([text + '\n'], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'gnev-glubin-clouds.json';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }),
    button('Импорт пресета облаков', () => file.click()),
    button('Сбросить облака', () => {
      apply(DEFAULT_CLOUD_SETTINGS);
      layoutRequests++;
    }),
  );
  root.fields.append(files, presets, file, status);
  for (const [layer, title] of [['fog', 'Тихая заводь'], ['crown', 'Сплошной венец']] as const) {
    const group = details(title);
    const groups = cloudGroups.filter(item => item.layer === layer);
    for (const [index, section] of groups.entries()) {
      const block = details(section.title, index === 0);
      if (section.controls.some(control => control.key === 'crownHideZoom')) {
        const note = document.createElement('p'); note.className = 'ss-help';
        note.textContent = 'При приближении венец уходит между двумя порогами. Порог исчезновения должен быть выше порога полного венца минимум на 1%. Для постоянного рисунка отключите случайный вариант.';
        block.fields.append(note);
      }
      for (const control of section.controls) makeInput(control, block.fields);
      group.fields.append(block.panel);
    }
    const actions = document.createElement('div');
    actions.className = 'cloud-actions';
    if (layer === 'crown') {
      actions.append(button('Обновить рисунок', () => {
        if (!current.crownVariation) {
          const value = crypto.getRandomValues(new Uint32Array(1))[0] % 4092;
          const seed = ((current.crownSeed + value) % 4093) + 1;
          apply({ ...current, crownSeed: seed });
        }
        layoutRequests++;
      }));
    }
    actions.append(button('Сбросить слой', () => {
      const next = { ...current };
      for (const section of groups) {
        for (const control of section.controls) Object.assign(next, { [control.key]: control.value });
      }
      if (layer === 'crown') {
        next.crownEnterCurve = DEFAULT_CLOUD_SETTINGS.crownEnterCurve;
        next.crownExitCurve = DEFAULT_CLOUD_SETTINGS.crownExitCurve;
        layoutRequests++;
      }
      apply(next);
    }));
    group.fields.append(actions);
    root.fields.append(group.panel);
  }
  host.replaceChildren(root.panel);
  sync();

  return {
    apply(value: unknown) { apply(value); },
    get value(): CloudSettings { return current; },
    get revision() { return revision; },
    get layoutRequests() { return layoutRequests; },
  };
}

export type CloudPanel = ReturnType<typeof mountCloudSettings>;
