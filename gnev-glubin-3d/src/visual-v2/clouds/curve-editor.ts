import { curveChoices, type CloudCurve } from './easing';

const svgNS = 'http://www.w3.org/2000/svg';
function path(css: string) {
  const element = document.createElementNS(svgNS, 'path');
  element.setAttribute('class', css);
  element.setAttribute('vector-effect', 'non-scaling-stroke');
  return element;
}
/** Two native buttons above a scalable plot: drag, or use arrows with focus. */
export function makeCloudCurve(enter: boolean, update: (curve: CloudCurve) => void, setSeconds: (value: number) => void) {
  let curve: CloudCurve = [0, 0, 1, 1];
  let duration = .9;
  const name = enter ? 'Появление' : 'Уход';
  const base = enter ? 'cloud-crownEnter' : 'cloud-crownExit';
  const root = document.createElement('fieldset');
  root.className = 'cloud-curve';
  const legend = document.createElement('legend'); legend.textContent = name;
  const presets = document.createElement('select');
  presets.setAttribute('aria-label', name + ': форма кривой');
  presets.append(new Option('Своя кривая', 'custom'));
  presets.options[0].disabled = true;
  curveChoices.forEach(([label], i) => presets.append(new Option(label, String(i))));
  presets.addEventListener('change', () => { const selected = curveChoices[Number(presets.value)]; if (selected) update(selected[1]); });
  const durationLabel = document.createElement('label');
  durationLabel.textContent = 'Длительность, с';
  durationLabel.htmlFor = base;
  const seconds = document.createElement('input');
  seconds.type = 'number'; seconds.id = base; seconds.min = '.08'; seconds.max = '3'; seconds.step = '.01'; seconds.inputMode = 'decimal';
  seconds.setAttribute('aria-label', name + ': длительность в секундах');
  const commitTime = () => {
    const raw = seconds.valueAsNumber;
    if (Number.isFinite(raw)) setSeconds(Math.min(300, Math.max(8, Math.round(raw * 100))));
    seconds.value = String(duration);
  };
  seconds.addEventListener('change', commitTime);
  seconds.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') seconds.value = String(duration); else commitTime();
    }
  });
  const controls = document.createElement('div'); controls.className = 'cloud-curve-controls';
  controls.append(presets, durationLabel, seconds);

  const chart = document.createElement('div'); chart.className = 'cloud-curve-chart';
  const plane = document.createElement('div'); plane.className = 'cloud-curve-plane'; chart.append(plane);
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  const grid = path('cloud-curve-grid'); grid.setAttribute('d', 'M0 50H100 M50 0V100');
  const arms = path('cloud-curve-arms'), line = path('cloud-curve-line');
  svg.append(grid, arms, line); plane.append(svg);
  const help = document.createElement('p'); help.className = 'cloud-curve-help'; help.id = base + '-hint';
  help.textContent = 'По горизонтали время, по вертикали видимость. Тяните точки или двигайте их стрелками. Shift: шаг 10%.';
  let active: { pointerId: number; index: number } | null = null;
  const pointNames = ['Начальный наклон', 'Конечный наклон'];
  const yy = (y: number) => enter ? 1 - y : y;
  const handles = pointNames.map((pointName, i) => {
    const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'cloud-curve-point';
    handle.id = base + '-point-' + (i + 1); handle.setAttribute('aria-describedby', help.id);
    // Keep the grab offset when a touch lands near, but not exactly on, a handle.
    let dx = 0, dy = 0;
    handle.addEventListener('pointerdown', e => {
      if (e.button !== 0 || active) return;
      const r = plane.getBoundingClientRect();
      dx = curve[i * 2] - (e.clientX - r.left) / r.width;
      dy = yy(curve[i * 2 + 1]) - (e.clientY - r.top) / r.height;
      active = { pointerId: e.pointerId, index: i };
      handle.focus({ preventScroll: true }); handle.setPointerCapture(e.pointerId);
      e.preventDefault(); e.stopPropagation();
    });
    function setPoint(x: number, y: number) {
      const next = [...curve] as [number, number, number, number];
      next[i * 2] = x; next[i * 2 + 1] = y; update(next);
    }
    handle.addEventListener('pointermove', e => {
      if (active?.pointerId !== e.pointerId || active.index !== i) return;
      const r = plane.getBoundingClientRect();
      setPoint((e.clientX - r.left) / r.width + dx, yy((e.clientY - r.top) / r.height + dy));
      e.stopPropagation();
    });
    handle.addEventListener('lostpointercapture', e => { if (active?.pointerId === e.pointerId) active = null; });
    handle.addEventListener('keydown', e => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const step = e.shiftKey ? .1 : .01;
      setPoint(curve[i*2] + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0),
        curve[i*2+1] + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0) * (enter ? 1 : -1));
    });
    plane.append(handle); return { handle, pointName };
  });
  root.append(legend, controls, chart, help);
  return { root, sync(value: CloudCurve, centiseconds: number) {
    curve = value; duration = centiseconds / 100;
    seconds.value = String(duration);
    const match = curveChoices.findIndex(([, c]) => c.every((v, i) => v === curve[i]));
    presets.value = match < 0 ? 'custom' : String(match);
    const [x1,y1,x2,y2] = curve;
    const a = '0 ' + yy(0) * 100, b = '100 ' + yy(1) * 100;
    const c = x1*100 + ' ' + yy(y1)*100, d = x2*100 + ' ' + yy(y2)*100;
    line.setAttribute('d', 'M'+a+'C'+c+','+d+','+b);
    arms.setAttribute('d', 'M'+a+'L'+c+' M'+b+'L'+d);
    handles.forEach(({ handle, pointName }, i) => {
      const x = curve[i*2]*100, y = yy(curve[i*2+1])*100;
      handle.style.left = x+'%'; handle.style.top = y+'%';
      handle.setAttribute('aria-label', name + ', ' + pointName + ': время ' + Math.round(x) + '%, видимость ' + Math.round(100-y) + '%');
    });
  } };
}
