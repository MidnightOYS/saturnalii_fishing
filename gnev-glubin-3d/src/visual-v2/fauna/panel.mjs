import {
  EFFECTS, ZONES, EFFECT_SECTIONS, GLOBAL_FIELDS, MIX_MODES, PRESETS,
  normalizeSettings, preset, readPreset,
} from './settings.mjs';

const STORAGE_KEY = 'gnev-glubin.visual-v2.fauna.v1';
let nextPanel = 0;

function mapDefaults() {
  const config = preset('balanced');
  config.global.enabled = false;
  return config;
}

export function loadFaunaSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (saved?.version === 1) {
      const config = normalizeSettings(saved);
      // Old presets enabled schools and jellyfish by default. Keep all other tuning.
      if (!saved.mapVisibilitySet) config.global.enabled = false;
      return config;
    }
  } catch {
    // The local preview can run with storage disabled.
  }
  return mapDefaults();
}

function persist(config) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...config, mapVisibilitySet: true }));
  } catch {
    // Import and export remain available.
  }
}

function element(tag, label, className) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  if (className) node.className = className;
  return node;
}

function details(label, open = false) {
  const group = element('details', '', 'fauna-section');
  group.open = open;
  group.append(element('summary', label));
  return group;
}

function button(label, action) {
  const node = element('button', label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

export function mountFaunaPanel(host, {initial = loadFaunaSettings(), onChange, onRestart, expandGeneral = true}) {
  const prefix = 'fauna-' + (++nextPanel);
  const fields = [];
  let config = normalizeSettings(initial);
  let snapshotKey = '';
  const menu = document.createElement('section');
  menu.className = 'fauna-settings';
  menu.setAttribute('aria-label', 'Подводная фауна');
  menu.addEventListener('input', event => event.stopPropagation());
  menu.addEventListener('change', event => event.stopPropagation());
  menu.addEventListener('keydown', event => {
    if (event.code !== 'Escape') event.stopPropagation();
  });

  function select(holder, label, options, path, first = null) {
    const input = document.createElement('select');
    input.id = prefix + '-' + path.join('-');
    const caption = element('label', label);
    caption.htmlFor = input.id;
    input.append(...options.map(([value, name]) => new Option(name, value)));
    if (first === null) {
      fields.push({input, path});
      input.addEventListener('change', () => changeAt(path, input.value));
    } else {
      input.selectedIndex = 0;
      input.addEventListener('change', () => {
        if (input.value) {
          commit(first(input.value));
          onRestart?.();
          message.textContent = 'Пресет применён.';
        }
        input.value = '';
      });
    }
    holder.append(caption, input);
  }

  function buildField(holder, path, [, label, min, max, step, unit]) {
    const input = document.createElement('input');
    input.id = prefix + '-' + path.join('-');
    const caption = element('label', label);
    caption.htmlFor = input.id;
    if (min === undefined) {
      input.type = 'checkbox';
      caption.className = 'fauna-check';
      caption.prepend(input);
      holder.append(caption);
      fields.push({input, path});
      input.addEventListener('change', () => changeAt(path, input.checked));
      return;
    }
    input.type = path.at(-1) === 'seed' ? 'number' : 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const row = element('div', '', 'fauna-row');
    const output = document.createElement('output');
    output.setAttribute('for', input.id);
    row.append(caption, output);
    holder.append(row, input);
    fields.push({input, path, output, unit});
    input.addEventListener(input.type === 'number' ? 'change' : 'input', () => {
      if (Number.isFinite(input.valueAsNumber)) changeAt(path, input.valueAsNumber);
      else refresh();
    });
  }

  function changeAt(path, value) {
    const next = structuredClone(config);
    let branch = next;
    for (const key of path.slice(0, -1)) branch = branch[key];
    branch[path.at(-1)] = value;
    commit(next);
    message.textContent = '';
  }

  function refresh() {
    for (const {input, path, output, unit} of fields) {
      const current = path.reduce((value, key) => value[key], config);
      // In overlap mode the placement algorithm never reads group separation.
      if (path[0] === 'global' && path[1] === 'separation') input.disabled = config.global.mix === 'overlap';
      if (input.type === 'checkbox') input.checked = current;
      else input.value = String(current);
      if (output) output.value = current.toLocaleString('ru-RU', {maximumFractionDigits: 2}) + unit;
    }
  }

  function commit(value) {
    config = normalizeSettings(value);
    refresh();
    persist(config);
    onChange?.(config);
  }

  function exportConfig() {
    const data = new Blob([JSON.stringify(config, null, 2) + '\n'], {type: 'application/json'});
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'gnev-glubin-fauna-preset.json';
    menu.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const general = details('Общий микс', expandGeneral);
  select(general, 'Готовые пресеты', [['', 'Выбрать пресет…'], ...PRESETS], ['preset'], preset);
  select(general, 'Распределение по карте', MIX_MODES, ['global', 'mix']);
  general.append(element('p','При свободном смешивании группы не учитывают дистанцию друг до друга.','ss-help'));
  for (const field of GLOBAL_FIELDS) buildField(general, ['global', field[0]], field);
  buildField(general, ['global', 'guides'], ['guides', 'Показать маршруты']);
  menu.append(general);

  const indicators = [];
  for (const {id, name} of EFFECTS) {
    const group = details(name);
    const stat = element('span', '', 'fauna-count');
    group.firstElementChild.append(stat);
    indicators.push({id, stat});
    for (const [label, defs] of EFFECT_SECTIONS) {
      const block = details(label, label === 'Внешний вид');
      for (const field of defs) buildField(block, ['effects', id, field[0]], field);
      group.append(block);
    }
    const zones = details('Распределение по зонам');
    for (const zone of ZONES) {
      buildField(zones, ['effects', id, 'zones', zone.id], [zone.id, zone.name, 0, 100, 5, '%']);
    }
    group.append(zones);
    menu.append(group);
  }

  const actions = element('div', '', 'fauna-actions');
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'application/json,.json';
  file.hidden = true;
  const message = element('p', '', 'fauna-message');
  message.setAttribute('role', 'status');
  file.addEventListener('change', async () => {
    if (!file.files?.length) return;
    try {
      const candidate = file.files[0];
      if (candidate.size > 65536) throw new Error('Файл пресета должен быть меньше 64 КБ.');
      commit(readPreset(await candidate.text()));
      onRestart?.();
      message.textContent = 'Пресет загружен.';
    } catch (error) {
      message.textContent = error instanceof SyntaxError ? 'Файл не читается как JSON.' : error.message;
    } finally {
      file.value = '';
    }
  });
  actions.append(
    button('Расставить группы заново', () => {
      onRestart?.();
      message.textContent = 'Группы расставлены заново.';
    }),
    button('Сбросить настройки фауны', () => {
      commit(mapDefaults());
      onRestart?.();
      message.textContent = 'Восстановлен исходный микс.';
    }),
    button('Экспорт фауны в JSON', exportConfig),
    button('Импорт пресета фауны', () => file.click()),
  );
  menu.append(actions, file, message);
  host.replaceChildren(menu);
  refresh();

  const weatherNote = element('p', 'Во время шторма фауна скрыта. После шторма вернётся выбранный микс.', 'ss-help');
  weatherNote.hidden = true;
  menu.prepend(weatherNote);
  return {
    apply(value) { commit(value); },
    setStorm(active) { weatherNote.hidden = !active; },
    showSnapshot(snapshot) {
      const key = JSON.stringify(snapshot);
      if (key === snapshotKey) return;
      snapshotKey = key;
      for (const {id, stat} of indicators) {
        const count = snapshot.counts[id] ?? 0;
        const routes = snapshot.routes[id] ?? 0;
        stat.textContent = routes ? ` · ${count}` : ' · нет открытых маршрутов';
      }
    },
  };
}
