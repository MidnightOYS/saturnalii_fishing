import { normalizeStormSettings, readStormSettings, saveStormSettings, settingsSpec, stormDefaults, type Layer } from './settings';
import { registerSettingsSection } from '../settings-export';
import './panel.css';

const names: Record<Layer, string> = {
  downpour: 'Сплошной ливень', silver: 'Серебряная стена', waves: 'Накат и откат',
  glass: 'Ручейки на объективе', bolt: 'Разряд в кадре', distant: 'Вспышка за скалами',
};

const labels: Record<string, string> = {
  strength: 'Интенсивность', density: 'Плотность', speed: 'Скорость', foam: 'Яркость пены',
  count: 'Количество резких капель', flow: 'Доля стекающих капель',
  smallSize: 'Размер мелких капель', largeSize: 'Размер крупных капель', largeShare: 'Доля крупных капель',
  hold: 'Задержка перед стеканием', distance: 'Длина пути капли', bend: 'Изгиб траектории',
  trail: 'Яркость мокрого следа', trailWidth: 'Толщина мокрого следа', trailLife: 'Время видимости следа',
  refraction: 'Сила преломления', bokehCount: 'Количество размытых капель',
  bokehSize: 'Размер размытых капель', bokehStrength: 'Яркость размытых капель', dispersion: 'Цветная кайма',
  brightness: 'Яркость вспышки', interval: 'Средний интервал вспышек',
};
const quantity = new Set(['count', 'bokehCount']);

export function mountStormPanel(form: HTMLFormElement) {
  const values = readStormSettings();
  const host = document.createElement('fieldset');
  host.id = 'storm-settings';
  host.className = 'storm-panel';
  const legend = document.createElement('legend');
  legend.textContent = 'Шторм';
  host.append(legend);
  const help = (text: string) => {
    const node = document.createElement('p');
    node.className = 'ss-help';
    node.textContent = text;
    return node;
  };
  host.append(help('Шторм появляется вместе с ночной картой. Для проверки выберите «Время суток → Ночь». Два слоя дождя можно включать вместе.'));


  const sync: (() => void)[] = [];
  for (const layer of Object.keys(settingsSpec) as Layer[]) {
    const section = document.createElement('section');
    section.className = 'ss-layer';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'storm-' + layer;
    const label = document.createElement('label');
    label.className = 'checkbox';
    label.append(checkbox, names[layer]);
    const details = document.createElement('details');
    details.className = 'ss-detail';
    const summary = document.createElement('summary');
    summary.className = 'ss-summary';
    summary.textContent = 'Параметры';
    summary.setAttribute('aria-label', 'Параметры слоя «' + names[layer] + '»');
    const fields = document.createElement('div');
    fields.className = 'ss-detail-inner';
    details.append(summary, fields);
    section.append(label);
    if (layer === 'waves') section.append(help('Настраивает прибой и пену. Когда спрайтовые волны отключены в разделе «Вода», добавляет волны и на открытой воде.'));
    if (layer === 'glass') section.append(help('Капли и их следы на объективе. Этот слой не меняет поверхность воды.'));
    section.append(details);
    host.append(section);
    const current = values[layer] as Record<string, boolean | number>;

    checkbox.addEventListener('change', () => {
      current.enabled = checkbox.checked;
      updateEnabled();
      saveStormSettings(values);
    });
    function updateEnabled() {
      checkbox.checked = Boolean(current.enabled);
      for (const control of fields.querySelectorAll<HTMLInputElement>('input[type=range]')) control.disabled = !checkbox.checked;
    }
    sync.push(updateEnabled);

    for (const [key, spec] of Object.entries(settingsSpec[layer])) {
      if (typeof spec === 'boolean') continue;
      const [, min, max, step] = spec;
      const field = document.createElement('div');
      field.className = 'ss-field';
      const row = document.createElement('div');
      row.className = 'range-label';
      const caption = document.createElement('label');
      const control = document.createElement('input');
      control.type = 'range';
      control.id = 'storm-' + layer + '-' + key;
      control.min = String(min);
      control.max = String(max);
      control.step = String(step);
      caption.htmlFor = control.id;
      caption.textContent = labels[key];
      control.setAttribute('aria-label', names[layer] + ' — ' + labels[key]);
      const output = document.createElement('output');
      output.htmlFor.add(control.id);
      const unit = key === 'interval' ? ' с' : quantity.has(key) ? '' : '%';
      const paint = () => {
        output.value = control.value + unit;
        control.style.setProperty('--ss-fill', ((control.valueAsNumber - min) / (max - min) * 100) + '%');
      };
      control.addEventListener('input', () => {
        current[key] = control.valueAsNumber;
        paint();
      });
      control.addEventListener('change', () => saveStormSettings(values));
      sync.push(() => {
        control.value = String(current[key]);
        paint();
      });
      row.append(caption, output);
      field.append(row, control);
      fields.append(field);
    }
  }

  const actions = document.createElement('div');
  actions.className = 'storm-actions';
  const simultaneous = document.createElement('input');
  simultaneous.type = 'checkbox';
  simultaneous.id = 'storm-sync-lightning';
  const simultaneousLabel = document.createElement('label');
  simultaneousLabel.className = 'checkbox';
  simultaneousLabel.append(simultaneous, 'Синхронизировать молнии');
  simultaneous.addEventListener('change', () => {
    values.syncLightning = simultaneous.checked;
    saveStormSettings(values);
  });
  sync.push(() => { simultaneous.checked = values.syncLightning; });
  host.append(simultaneousLabel, help('По отдельности молнии используют свои интервалы. При синхронизации, когда наступает один из интервалов, оба включённых слоя срабатывают вместе.'));
  const test = document.createElement('button');
  test.type = 'button';
  test.className = 'ss-action';
  test.textContent = 'Проверить молнии';
  test.disabled = true;
  test.id = 'storm-lightning-test';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'ss-action';
  reset.textContent = 'Сбросить слои шторма';
  reset.title = 'Спрайтовые волны сбрасываются отдельно в разделе «Вода»';
  reset.addEventListener('click', () => {
    const defaults = stormDefaults();
    for (const key of Object.keys(settingsSpec) as Layer[]) Object.assign(values[key], defaults[key]);
    values.syncLightning = defaults.syncLightning;
    sync.forEach(update => update());
    saveStormSettings(values);
  });
  actions.append(test, reset);
  host.append(actions);
  sync.forEach(update => update());
  registerSettingsSection('nightStorm', () => values, preset => {
    const next = normalizeStormSettings(preset);
    for (const key of Object.keys(settingsSpec) as Layer[]) Object.assign(values[key], next[key]);
    values.syncLightning = next.syncLightning;
    sync.forEach(update => update());
    saveStormSettings(values);
  });
  form.append(host);
  return {
    values,
    setNight(night: boolean) {
      const disabled = !night || !(values.bolt.enabled && values.bolt.brightness > 0 || values.distant.enabled && values.distant.brightness > 0);
      if (test.disabled !== disabled) test.disabled = disabled;
    },
    onTest(action: () => void) { test.addEventListener('click', action); },
  };
}
