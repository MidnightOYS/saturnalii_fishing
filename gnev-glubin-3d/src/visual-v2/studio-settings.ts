import './studio-settings.css';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
}

/** Present the existing live controls, never clone them or own their values. */
export function initStudioSettings(form: HTMLFormElement) {
  if (form.classList.contains('ss-ready')) return;
  const find = <T extends HTMLElement = HTMLElement>(id: string) => form.querySelector<T>('#' + id)!;
  // Resolve the original direct fieldsets before constructing the new navigation.
  const source = Array.from(form.children).filter((node): node is HTMLFieldSetElement => node instanceof HTMLFieldSetElement);
  const boat = find('map-zoom').closest('fieldset')!, water = find('water').closest('fieldset')!;
  const vignette = find('vignette-strength').closest('fieldset')!, wake = find('wake-glide-enabled').closest('fieldset')!;
  const fauna = find('fauna-settings').closest('fieldset')!;
  const otherRoots = Array.from(form.children).filter((node): node is HTMLElement => node instanceof HTMLElement && !(node instanceof HTMLFieldSetElement));
  const originalControls = Array.from(form.querySelectorAll('input, select, button, output'));
  const allIds = new Map(Array.from(form.querySelectorAll<HTMLElement>('[id]')).map(x => [x.id, x]));
  const origin = (id: string) => allIds.get(id)!;

  form.classList.add('ss-ready','studio-ui');
  const top = el('header','ss-head');
  const heading = el('div','ss-heading');
  const kicker = el('div','ss-eyebrow','Инспектор сцены');
  const h = el('h2','ss-title','Настройки');
  h.id = 'studio-settings-title';
  form.setAttribute('aria-labelledby',h.id);
  heading.append(kicker,h);
  const close = el('button','ss-close'); close.type = 'button'; close.dataset.studioClose = '';
  close.setAttribute('aria-label','Закрыть настройки'); close.title='Закрыть настройки (Esc)';
  close.innerHTML = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  top.append(heading,close);
  const nav = el('div','ss-tabs'); nav.setAttribute('role','tablist'); nav.setAttribute('aria-label','Разделы настроек');
  const scroll = el('div','ss-scroll');
  // 21st.dev / Özer Özer Segmented Control (MIT): one shared selection pill,
  // roving keyboard focus and no motion on first measurement.
  const marker = el('span','ss-marker'); marker.setAttribute('aria-hidden','true'); nav.append(marker);
  let currentTab = 0;
  let previousOffset = -1;
  function paintTab() {
    const b = tabs[currentTab]?.button;
    if (!b || b.offsetWidth === 0) return;
    if (previousOffset === -1) nav.classList.remove('ss-animate');
    marker.style.transform = 'translateX('+b.offsetLeft+'px)';
    marker.style.width = b.offsetWidth+'px';
    nav.dataset.indicator = 'ready';
    previousOffset = b.offsetLeft;
  }
  const tabs: { button: HTMLButtonElement, panel: HTMLElement }[] = [];
  function show(index: number, focus = false) {
    for (const [i,{button,panel}] of tabs.entries()) {
      const current = i === index;
      button.setAttribute('aria-selected',String(current)); button.tabIndex = current ? 0 : -1;
      panel.hidden = !current;
    }
    currentTab = index;
    if (previousOffset !== -1) nav.classList.add('ss-animate');
    scroll.scrollTop = 0;
    paintTab();
    if (focus) tabs[index].button.focus({ preventScroll: true });
    const target = tabs[index].button;
    if (target.offsetLeft < nav.scrollLeft || target.offsetLeft + target.offsetWidth > nav.scrollLeft + nav.clientWidth) {
      nav.scrollLeft = target.offsetLeft - nav.clientWidth/2 + target.offsetWidth/2;
    }
  }
  function tab(key: string, title: string) {
    const button = el('button','ss-tab',title); button.type = 'button'; button.id = 's-tab-'+key;
    button.setAttribute('role','tab'); button.setAttribute('aria-controls','s-page-'+key);
    const panel = el('section','ss-page'); panel.hidden = true; button.tabIndex = -1; button.setAttribute('aria-selected','false'); panel.id = 's-page-'+key;
    panel.setAttribute('role','tabpanel'); panel.setAttribute('aria-labelledby',button.id); panel.tabIndex = 0;
    const i = tabs.push({button,panel}) - 1;
    button.addEventListener('click',() => show(i));
    button.addEventListener('keydown',e => {
      const next = e.key==='ArrowRight' ? (i + 1) % tabs.length : e.key==='ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key==='Home' ? 0 : e.key==='End' ? tabs.length-1 : -1;
      if (next !== -1) { e.preventDefault(); e.stopPropagation(); show(next,true); }
    });
    nav.append(button); scroll.append(panel); return panel;
  }
  function group(parent: HTMLElement, title: string, text?: string) {
    const section = el('section','ss-group');
    section.append(el('h3','ss-subhead',title));
    if (text) section.append(el('p','ss-help',text));
    parent.append(section); return section;
  }
  function details(parent: HTMLElement, title: string, text?: string) {
    const disclosure = el('details','ss-detail');
    const summary = el('summary','ss-summary',title);
    const inner = el('div','ss-detail-inner'); if (text) inner.append(el('p','ss-help',text));
    disclosure.append(summary,inner); parent.append(disclosure); return inner;
  }
  const outSync=new Map<HTMLOutputElement,{last:string,input:HTMLInputElement,sync:()=>void}>();
  const outputObserver = new MutationObserver(records=>{
    for(const entry of records) {
      const o=entry.target instanceof HTMLOutputElement ? entry.target : entry.target.parentElement?.closest('output');
      const update=o && outSync.get(o);
      if(update && update.last!==update.input.value) {update.last=update.input.value;update.sync();}
    }
  });
  const bindings = new WeakMap<HTMLInputElement,() => void>();
  const availability = new MutationObserver(records => {
    for (const {target} of records) {
      bindings.get(target as HTMLInputElement)?.();
    }
  });
  function exactControl(input:HTMLInputElement, output:HTMLOutputElement, label:HTMLElement, unitText = '%', divisor = 1) {
    // 21st.dev / Origin UI Slider with Input (MIT): native range with a paired
    // exact value. Edits commit through the original input, not a second store.
    const wrap=el('span','ss-number');
    const exact=el('input','ss-exact');
    exact.type='text'; exact.inputMode='decimal'; exact.autocomplete='off'; exact.spellcheck=false;
    const title = label.querySelector('label')?.textContent || input.id;
    exact.setAttribute('aria-label',title+': точное значение'+(unitText==='%'?', в процентах':unitText?' ('+unitText+')':''));
    const updateBounds=() => {
      exact.disabled=input.disabled;
      exact.title='Точное значение: '+ Number(input.min)/divisor+'–'+Number(input.max)/divisor+unitText;
    };
    const unit=el('span','ss-unit',unitText); unit.setAttribute('aria-hidden','true');
    wrap.append(exact,unit); label.append(wrap); output.classList.add('ss-output');
    const width=Math.max(String(Number(input.min)/divisor).length,String(Number(input.max)/divisor).length,input.step.includes('.') || divisor!==1 ? 4 : 2);
    exact.style.width = width + '.25ch';
    updateBounds();
    bindings.set(input,updateBounds);
    availability.observe(input,{attributes:true,attributeFilter:['disabled','min','max']});
    let edited=false;
    const sync=(force = false) => {
      if(force || !edited || document.activeElement!==exact) {
        const value = Number((input.valueAsNumber/divisor).toFixed(4)).toLocaleString('ru-RU',{useGrouping:false,maximumFractionDigits:4});
        if(exact.value!==value) exact.value=value;
      }
      const span=Number(input.max)-Number(input.min);
      const progress=span ? (input.valueAsNumber-Number(input.min))*100/span : 0;
      input.style.setProperty('--ss-fill',progress+'%');
    };
    sync(true);
    function commit() {
      const value=exact.value.trim().replace(',','.');
      const number=Number(value)*divisor;
      const apply=edited && !input.matches(':disabled');
      edited=false;
      if (apply && value !== '' && Number.isFinite(number) && number !== input.valueAsNumber) {
        const previous = input.value;
        // The native range sanitizes/clamps to min, max and step.
        input.value=String(number);
        if(input.value!==previous) {
          input.dispatchEvent(new Event('input',{bubbles:true}));
          input.dispatchEvent(new Event('change',{bubbles:true}));
        }
      }
      sync(true);
    }
    exact.addEventListener('focus',() => exact.select());
    exact.addEventListener('input',e=>{edited=true; e.stopPropagation();});
    exact.addEventListener('change',e=>e.stopPropagation());
    exact.addEventListener('keydown',e => {
      if (e.key==='Enter') {e.preventDefault();e.stopPropagation();exact.blur();}
      if (e.key==='Escape') {e.preventDefault();e.stopPropagation();edited=false;sync(true);exact.blur();}
    });
    exact.addEventListener('blur',commit);
    input.addEventListener('input',()=>sync());
    // Game resets, collision rejection and mouse-wheel zoom update the existing
    // output programmatically, without emitting a fresh input event.
    outSync.set(output,{last:input.value,input,sync});
    outputObserver.observe(output,{childList:true,subtree:true,characterData:true});
  }
  function range(parent: HTMLElement, id: string, prominent = false, unit = '%') {
    const input=origin(id) as HTMLInputElement, output=origin(id+'-value') as HTMLOutputElement;
    const label=output.closest('.range-label') as HTMLElement;
    exactControl(input,output,label,unit);
    const field=el('div','ss-field'+(prominent?' ss-feature':'')); field.append(label,input); parent.append(field);
  }
  function decoratePluginControls(host:HTMLElement) {
    const refresh=()=>{
      const root=host.querySelector<HTMLDetailsElement>(':scope > details.cloud-section');
      if(root && !root.dataset.studioGrouped) {
        root.dataset.studioGrouped='true'; root.open=true;
        const fields=root.querySelector<HTMLElement>(':scope > .cloud-fields')!;
        const [files,presets]=fields.querySelectorAll<HTMLElement>(':scope > .cloud-actions');
        if(files && presets){
          const head=el('p','ss-preset-label','Быстрые пресеты');fields.prepend(head,presets);
          const more=details(fields,'Файлы и сброс'); more.append(files);
        }
      }
      for(const input of host.querySelectorAll<HTMLInputElement>('input[type=range]')) {
        const row=input.previousElementSibling;
        const output=row?.querySelector<HTMLOutputElement>('output');
        if(!(row instanceof HTMLElement)|| !output || outSync.has(output))continue;
        // Cloud appearance durations are stored in centiseconds, shown in seconds.
        // Fauna timing ranges are already in seconds; other controls are literal.
        const unit=output.value.replace(/^[+−-]?[\d.,\s  ]+/,'').trim();
        exactControl(input,output,row,unit, ['cloud-crownEnter','cloud-crownExit'].includes(input.id) ? 100 : 1);
      }
    };
    refresh();
    // Both plug-ins replace the contents of their mount point once, asynchronously.
    new MutationObserver(refresh).observe(host,{childList:true});
  }
  function attachCheckbox(parent: HTMLElement, id: string) {
    const label=origin(id).closest('label')!; parent.append(label);
  }
  function color(parent: HTMLElement, id: string) { parent.append(origin(id).closest('.color-label')!); }
  function action(parent: HTMLElement, id: string) { const btn=origin(id); btn.classList.add('ss-action'); parent.append(btn); }
  function captionedChoice(parent: HTMLElement, id: string) {
    const input=origin(id);
    const row=el('div','ss-choice'); row.append(form.querySelector('label[for="'+id+'"]')!,input); parent.append(row);
  }
  const camera = tab('view','Вид');
  const presets = tab('presets','Пресеты');
  group(presets,'Общие пресеты','Снимок параметров всех разделов. Пресет 1 содержит настройки из исходного JSON; новые параметры, которых в нём не было, остаются как есть.').id = 'general-presets';
  const waves = tab('water','Вода'), vessel = tab('boat','Лодка'), life = tab('fauna','Фауна');
  const cameraBasic = group(camera,'Камера','Камера держится за лодкой и останавливается у границ карты. Колесо и щипок приближают до 213%; больше можно выставить здесь.');
  range(cameraBasic,'map-zoom',true);
  action(cameraBasic,'reset-view');
  const zoomHelp = el('p','ss-help'); zoomHelp.id = 'camera-ease-hint'; cameraBasic.append(zoomHelp);
  attachCheckbox(cameraBasic,'camera-ease-enabled');
  range(cameraBasic,'camera-ease-delay',false,'мс');
  range(cameraBasic,'camera-ease-release-duration',false,'мс');
  range(cameraBasic,'camera-ease-resistance');
  range(cameraBasic,'camera-ease-close-start');
  range(cameraBasic,'camera-ease-close-release');
  attachCheckbox(cameraBasic,'camera-ease-use-crown');
  range(cameraBasic,'camera-ease-open-start');
  action(cameraBasic,'camera-ease-reset');
  const lens = group(camera,'Виньетка','При интенсивности 0% края карты не затемняются.'); range(lens,'vignette-strength'); color(lens,'vignette-color');
  const lensMore = details(lens,'Форма и положение'); ['area','softness','x','y'].forEach(k => range(lensMore,'vignette-'+k));
  const overlays = details(camera,'Отладка','Служебные слои поверх игровой карты.'); attachCheckbox(overlays,'debug');
  const flow = group(waves,'Поверхность','При интенсивности 0% остаётся рисунок карты. Скорость 0% останавливает движение шейдера, не скрывая его.'); captionedChoice(flow,'water');
  ['water-strength','water-speed','wave-scale'].forEach(k => range(flow,k));
  const optic = details(flow,'Свет и искажения'); range(optic,'distortion'); range(optic,'glints');
  const coast=group(waves,'Береговая пена','Цвет и ширина полосы базового шейдера. Пена исчезает вместе с ним.'); range(coast,'foam'); range(coast,'foam-width'); color(coast,'foam-color');
  const hull = group(vessel,'Лодка'); range(hull,'speed'); range(hull,'size'); hull.append(origin('size-status')); action(hull,'reset-boat');
  const inertia = group(vessel,'Инерция','Тяга разгоняет лодку, вода постепенно гасит скорость. При повороте лодка сохраняет ход. 0 мс убирает задержку отклика.');
  range(inertia,'boat-acceleration',false,'мс');
  range(inertia,'boat-braking',false,'мс');
  const trail=group(vessel,'След лодки','Три слоя рисуются общим шейдером. Для каждого отдельно задаются ширина, яркость и включение.');
  const wakeLabels: Record<string,string> = { glide:'Расходящиеся гребни', foam:'Пена за кормой', oars:'Дуги от вёсел' };
  for(const key of ['glide','foam','oars']) {
    const c=origin('wake-'+key+'-enabled'), originalLayer=c.closest<HTMLElement>('.wake-layer')!;
    const slot=el('div','ss-layer');
    trail.append(slot); attachCheckbox(slot,c.id);
    c.closest('label')!.lastChild!.textContent = wakeLabels[key];
    range(slot,'wake-'+key+'-scale'); range(slot,'wake-'+key+'-opacity');
  }
  action(trail,'reset-wake');
  const pods = group(life,'Подводная фауна','Общие лимит и плотность действуют на все виды. В каждом виде можно отдельно задать частоту, количество и зоны появления.');
  pods.append(origin('fauna-settings'));
  decoratePluginControls(origin('fauna-settings'));

  // Existing or future custom fieldsets keep their original elements, IDs and listeners.
  const owned = new Set([boat, water, wake, vignette, fauna]);
  const stormField = find<HTMLFieldSetElement>('storm-sprites-settings');
  const stormWaves = group(waves,'Спрайтовые волны','Ночью заменяют процедурные волны на открытой воде. При силе 0% волны здесь исчезают; береговая пена и дождь настраиваются отдельно в разделе «Шторм».');
  attachCheckbox(stormWaves,'storm-sprites-enabled');
  captionedChoice(stormWaves,'storm-sprites-mode');
  range(stormWaves,'storm-sprites-strength');
  range(stormWaves,'storm-sprites-speed');
  stormWaves.append(origin('storm-sprites-status'));
  action(stormWaves,'storm-sprites-reset');
  owned.add(stormField);
  const cycleField = find<HTMLFieldSetElement>('day-cycle-settings');
  const cycle = tab('day-cycle','Время суток');
  const cycleControls = group(cycle,'Ход суток','Выбор фазы или промотка ставят время на паузу. Чтобы снова запустить часы, нажмите «Продолжить».');
  cycleControls.append(...Array.from(cycleField.children).filter(node => !node.matches('legend,.day-cycle-duration')));
  const cycleDuration = group(cycle,'Длительность фаз','Секунды при скорости ×1. Ускорение меняет ход часов, а не сохранённую длительность.');
  for (const phase of ['day','evening','night']) range(cycleDuration,'day-cycle-'+phase,false,'с');
  owned.add(cycleField);
  const shadowField = allIds.get('cloud-shadows-enabled')?.closest('fieldset');
  if(shadowField) owned.add(shadowField);
  const cloudsRoot=otherRoots.find(node=>node.id==='cloud-settings');
  if(cloudsRoot || shadowField) {
    const clouds=tab('cloud','Облака');
    if(cloudsRoot) {
      group(clouds,'Облака','Дымка на карте и объёмный венец по краям.').append(cloudsRoot);
      decoratePluginControls(cloudsRoot);
    }
    if(shadowField){
      const shadow=group(clouds,'Тени облаков','Отдельный слой теней: работает и без дымки или венца. Вечером тени слабее, ночью едва заметны.');
      attachCheckbox(shadow,'cloud-shadows-enabled');
      for(const input of Array.from(shadowField.querySelectorAll<HTMLInputElement>('input[type=range]'))) {
        if(allIds.has(input.id+'-value'))range(shadow,input.id);
      }
    }
  }
  const keep = source.filter(x=>!owned.has(x));
  // Existing known fieldsets may gain controls in simultaneous future feature merges.
  const extra = source.filter(x=>owned.has(x) && x.querySelector('input,select,button,output,textarea'));
  if (extra.length) {
    const area=tab('more','Ещё');
    for(const node of extra) area.append(node);
  }
  keep.forEach((node,i) => {
    const title = node.querySelector(':scope > legend')?.textContent?.trim() || 'Дополнительно';
    tab('extra-'+i,title).append(node);
    if (node.id === 'storm-settings') decoratePluginControls(node);
  });
  let otherIndex = keep.length;
  function preserveRoot(node:HTMLElement) {
    if(node.id==='fish-settings'){
      tab('fishing-spots','Рыбные места').append(node);
      decoratePluginControls(node);
    } else if(node.id==='cloud-settings'){
      const clouds=tab('cloud','Облака');
      group(clouds,'Облака','Дымка на карте и объёмный венец по краям.').append(node);
      decoratePluginControls(node);
    } else {
      const title=node.getAttribute('aria-label')||node.querySelector(':scope > legend,:scope > h2,:scope > h3')?.textContent?.trim()||'Прочее';
      const other=tab('plugin-'+otherIndex++,title);
      other.append(node);
    }
  }
  otherRoots.filter(node=>node!==cloudsRoot).forEach(preserveRoot);
  form.replaceChildren(top,nav,scroll);
  // Accept new top-level addon hosts/fieldsets after setup too (without touching
  // nested plugin-owned DOM or reconstructing controls/mount points).
  new MutationObserver(entries=>{
    for(const entry of entries) for(const node of entry.addedNodes) {
      if(node instanceof HTMLElement && node.parentElement===form && node.matches('fieldset,section,[id$="-settings"]')) preserveRoot(node);
    }
    paintTab();
  }).observe(form,{childList:true});
  // A control not belonging to any original fieldset still remains reachable.
  const orphaned = originalControls.filter(node=>!form.contains(node));
  if (orphaned.length) {
    const area=tab('legacy','Прочее');
    area.append(...orphaned);
  }
  show(0);
  new ResizeObserver(paintTab).observe(nav);
  // Opening from [hidden] requires its own sizing pass; the observer alone may
  // be deferred until after the first visible frame on a busy WebGL canvas.
  new MutationObserver(()=>{if(!form.hidden)paintTab();}).observe(form,{attributes:true,attributeFilter:['hidden']});
}
