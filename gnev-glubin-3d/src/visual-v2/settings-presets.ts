import builtIn from './visual-preset-1.json';
import { applySettings, isSettingsFile, snapshotSettings } from './settings-export';

const storageKey = 'gnev-glubin-visual-v2-global-presets-v1';
type File = ReturnType<typeof snapshotSettings>;
type Slot = 2 | 3;
function load(): Partial<Record<Slot, File>> {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    return { 2: isSettingsFile(raw?.[2]) ? raw[2] : undefined, 3: isSettingsFile(raw?.[3]) ? raw[3] : undefined };
  } catch { return {}; }
}

export function mountGeneralPresets(host: HTMLElement) {
  let ready = false;
  const saved = load();
  const status = document.createElement('p');
  status.className = 'ss-help ss-presets-status';
  status.setAttribute('role','status');
  status.textContent = 'Загружаем настройки сцены…';
  const actions: { apply: HTMLButtonElement; save?: HTMLButtonElement; label: HTMLElement; id: 1 | Slot }[] = [];
  function button(text: string, label: string) {
    const el = document.createElement('button');
    el.className = 'ss-action'; el.type = 'button'; el.textContent = text; el.setAttribute('aria-label', label);
    return el;
  }
  function commitDraft() {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && host.closest('form')?.contains(active)) active.blur();
  }
  function refresh() {
    for (const { id, label, apply, save } of actions) {
      const file = id === 1 ? builtIn : saved[id];
      label.textContent = id === 1 ? 'Настройки гавани · 4 декабря 2026' : file ? 'Сохранённые настройки' : 'Свободный слот';
      apply.disabled = !ready || !file;
      if (save && id !== 1) {
        save.disabled = !ready;
        save.textContent = file ? 'Перезаписать' : 'Сохранить текущие';
        save.setAttribute('aria-label', file ? 'Перезаписать пресет ' + id : 'Сохранить текущие настройки в пресет ' + id);
      }
    }
  }
  const cards = document.createElement('div'); cards.className = 'ss-preset-list';
  for (const id of [1,2,3] as const) {
    const row = document.createElement('section'); row.className = 'ss-preset-card';
    const title = document.createElement('h4'); title.className = 'ss-subhead'; title.textContent = 'Пресет ' + id;
    const label = document.createElement('p'); label.className = 'ss-help';
    const apply = button('Применить','Применить пресет ' + id);
    const save = id === 1 ? undefined : button('Сохранить текущие','Сохранить текущие настройки в пресет ' + id);
    const controls = document.createElement('div'); controls.className = 'ss-preset-actions'; controls.append(apply);
    if (save) controls.append(save);
    apply.addEventListener('click', () => {
      if (!ready) return;
      try {
        commitDraft();
        const file = id === 1 ? builtIn : saved[id];
        const result = applySettings(file);
        status.textContent = result.skipped.length
          ? 'Пресет ' + id + ' применён не полностью: недоступные разделы пропущены.'
          : 'Пресет ' + id + ' применён.';
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'Не удалось применить пресет.';
      }
    });
    if (id !== 1 && save) save.addEventListener('click', () => {
      if (!ready) return;
      try {
        commitDraft();
        const file = snapshotSettings();
        localStorage.setItem(storageKey,JSON.stringify({...saved,[id]:file}));
        saved[id] = file;
        status.textContent = 'Текущие параметры сохранены в пресет ' + id + ' на этом устройстве.';
        refresh();
      } catch { status.textContent = 'Не удалось сохранить пресет: локальное хранилище недоступно.'; }
    });
    row.append(title,label,controls); cards.append(row);
    actions.push({apply,save,label,id});
  }
  host.append(cards,status);
  refresh();
  return {
    setReady(value: boolean) {
      ready = value; refresh();
      status.textContent = value ? 'Пресеты не меняют размещённые объекты и спрайты карты.' : 'Сцена не загрузилась; пресеты недоступны.';
    },
  };
}
