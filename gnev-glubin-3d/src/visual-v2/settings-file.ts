import { downloadJson } from '../download-json';
import { registerSettingsSection, snapshotSettings } from './settings-export';
import { mountGeneralPresets } from './settings-presets';

/** Legacy controls are their models: read current, typed values (in UI units)
 * rather than HTML defaults, cached storage, or a duplicate settings store. */
export function mountSettingsFile(form: HTMLFormElement) {
  function control(id: string) {
    const input = form.querySelector<HTMLInputElement>('#' + id);
    if (!input) throw new Error('Missing Visual V2 setting: ' + id);
    return input;
  }
  const percent = (id: string) => control(id).valueAsNumber;
  const setControls = (patch: Record<string, number | boolean | string>) => {
    const changed: (HTMLInputElement | HTMLSelectElement)[] = [];
    for (const [id, value] of Object.entries(patch)) {
      const field = form.querySelector<HTMLInputElement | HTMLSelectElement>('#' + id)!;
      if (field instanceof HTMLInputElement && typeof value === 'boolean') field.checked = value;
      else if (field instanceof HTMLSelectElement) {
        if (![...field.options].some(option => option.value === String(value))) continue;
        field.value = String(value);
      } else {
        if (field.type === 'color' && !/^#[0-9a-f]{6}$/i.test(String(value))) continue;
        field.value = String(value);
      }
      changed.push(field);
    }
    for (const field of changed) {
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    }
  };
  registerSettingsSection('camera', () => ({ zoomPercent: percent('map-zoom'), showCollisions: control('debug').checked }), v =>
    setControls({'map-zoom':v.zoomPercent, debug:v.showCollisions}));
  registerSettingsSection('boat', () => ({ speedPercent: percent('speed'), sizePercent: percent('size') }), v => {
    setControls({ speed:v.speedPercent });
    const slider = control('size');
    // Let the browser normalize the value, then let navigation reject an unsafe hull size.
    slider.value = String(v.sizePercent);
    const requested = slider.value;
    setControls({size:Number(requested)});
    if (slider.value !== requested) throw new Error('В текущем месте лодка не помещается в размере пресета. Отплывите на открытую воду и повторите.');
  });
  registerSettingsSection('vignette', () => ({
    strengthPercent: percent('vignette-strength'), color: control('vignette-color').value,
    areaPercent: percent('vignette-area'), softnessPercent: percent('vignette-softness'),
    centerXPercent: percent('vignette-x'), centerYPercent: percent('vignette-y'),
  }), v => setControls({
    'vignette-strength':v.strengthPercent,'vignette-color':v.color,'vignette-area':v.areaPercent,
    'vignette-softness':v.softnessPercent,'vignette-x':v.centerXPercent,'vignette-y':v.centerYPercent,
  }));
  registerSettingsSection('water', () => ({
    variant: Number(form.querySelector<HTMLSelectElement>('#water')!.value),
    strengthPercent: percent('water-strength'), speedPercent: percent('water-speed'),
    waveScalePercent: percent('wave-scale'), distortionPercent: percent('distortion'), glintsPercent: percent('glints'),
    foamPercent: percent('foam'), foamWidthPercent: percent('foam-width'), foamColor: control('foam-color').value,
  }), v => setControls({
    water:v.variant,'water-strength':v.strengthPercent,'water-speed':v.speedPercent,'wave-scale':v.waveScalePercent,
    distortion:v.distortionPercent,glints:v.glintsPercent,foam:v.foamPercent,'foam-width':v.foamWidthPercent,'foam-color':v.foamColor,
  }));
  registerSettingsSection('cloudShadows', () => ({
    enabled: control('cloud-shadows-enabled').checked, strengthPercent: percent('cloud-shadows-strength'),
    smallPercent: percent('cloud-shadows-small'), speedPercent: percent('cloud-shadows-speed'),
  }), v => setControls({
    'cloud-shadows-enabled':v.enabled,'cloud-shadows-strength':v.strengthPercent,
    'cloud-shadows-small':v.smallPercent,'cloud-shadows-speed':v.speedPercent,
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
  footer.append(trigger, notice);
  const presetsHost = form.querySelector<HTMLElement>('#general-presets')!;
  const presets = mountGeneralPresets(presetsHost);
  form.append(footer);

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
      presets.setReady(true);
      trigger.disabled = false;
      notice.textContent = 'Параметры игры и редактора, без спрайтов и расстановки.';
    },
    unavailable() {
      presets.setReady(false);
      trigger.disabled = true;
      notice.textContent = 'Экспорт недоступен: не удалось загрузить сцену.';
    },
  };
}
