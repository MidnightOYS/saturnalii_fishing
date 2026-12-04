import { downloadJson } from '../download-json';
import { registerSettingsSection, snapshotSettings } from './settings-export';

/** Legacy controls are their models: read current, typed values (in UI units)
 * rather than HTML defaults, cached storage, or a duplicate settings store. */
export function mountSettingsFile(form: HTMLFormElement) {
  function control(id: string) {
    const input = form.querySelector<HTMLInputElement>('#' + id);
    if (!input) throw new Error('Missing Visual V2 setting: ' + id);
    return input;
  }
  const percent = (id: string) => control(id).valueAsNumber;
  registerSettingsSection('camera', () => ({ zoomPercent: percent('map-zoom'), showCollisions: control('debug').checked }));
  registerSettingsSection('boat', () => ({ speedPercent: percent('speed'), sizePercent: percent('size') }));
  registerSettingsSection('vignette', () => ({
    strengthPercent: percent('vignette-strength'), color: control('vignette-color').value,
    areaPercent: percent('vignette-area'), softnessPercent: percent('vignette-softness'),
    centerXPercent: percent('vignette-x'), centerYPercent: percent('vignette-y'),
  }));
  registerSettingsSection('water', () => ({
    variant: Number(form.querySelector<HTMLSelectElement>('#water')!.value),
    strengthPercent: percent('water-strength'), speedPercent: percent('water-speed'),
    waveScalePercent: percent('wave-scale'), distortionPercent: percent('distortion'), glintsPercent: percent('glints'),
    foamPercent: percent('foam'), foamWidthPercent: percent('foam-width'), foamColor: control('foam-color').value,
  }));
  registerSettingsSection('cloudShadows', () => ({
    enabled: control('cloud-shadows-enabled').checked, strengthPercent: percent('cloud-shadows-strength'),
    smallPercent: percent('cloud-shadows-small'), speedPercent: percent('cloud-shadows-speed'),
  }));

  const footer = document.createElement('footer');
  footer.className = 'ss-export';
  const trigger = document.createElement('button');
  trigger.id = 'export-all-settings';
  trigger.type = 'button';
  trigger.className = 'ss-action';
  trigger.textContent = 'Скачать все настройки · JSON';
  trigger.disabled = true;
  const notice = document.createElement('small');
  notice.id = 'settings-file-status'; notice.setAttribute('role', 'status');
  notice.textContent = 'Загружаем настройки сцены…';
  trigger.setAttribute('aria-describedby', notice.id);
  footer.append(trigger, notice); form.append(footer);

  trigger.addEventListener('click', () => {
    try {
      // Safari may leave the exact-value input focused when a button is clicked.
      // Let the owning control validate/commit its draft; never parse it twice.
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && form.contains(active)) active.blur();
      const file = snapshotSettings();
      const timestamp = file.exportedAt.replace(/:/g, '-').replace(/\.\d{3}Z$/, 'Z');
      downloadJson('gnev-glubin-settings-' + timestamp + '.json', file);
      notice.textContent = 'JSON подготовлен к скачиванию.';
    } catch {
      notice.textContent = 'Не удалось подготовить JSON. Попробуйте ещё раз.';
    }
  });
  return {
    ready() {
      trigger.disabled = false;
      notice.textContent = 'Параметры игры и редактора, без спрайтов и расстановки.';
    },
    unavailable() {
      trigger.disabled = true;
      notice.textContent = 'Экспорт недоступен: не удалось загрузить сцену.';
    },
  };
}
