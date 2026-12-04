import { clamp, EFFECTS, normalizeSettings } from './settings.mjs';

const TAU = Math.PI * 2;
const WATER_GRID = 256;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function smooth(value) {
  const x = clamp(value, 0, 1);
  return x * x * (3 - 2 * x);
}

function sampleRoute(route, phase, scale) {
  const [x, y, rx, ry] = route.ellipse;
  const cos = Math.cos(route.angle);
  const sin = Math.sin(route.angle);
  const dx = rx * Math.cos(phase) * scale;
  const dy = ry * Math.sin(phase) * scale;
  const vx = -rx * Math.sin(phase);
  const vy = ry * Math.cos(phase);
  return {
    x: x + dx * cos - dy * sin,
    y: y + dx * sin + dy * cos,
    heading: Math.atan2(vx * sin + vy * cos, vx * cos - vy * sin),
  };
}

function spriteMembers(group) {
  const random = seededRandom(group.id === 'silver-cloud' ? 42 : 71);
  if (group.members) {
    return Array.from({length: Math.ceil(group.members.length * 1.8)}, (_, i) => {
      const member = group.members[i % group.members.length];
      if (i < group.members.length) return member;
      return {...member, x: member.x * 1.12 + (random() - .5) * 55,
        y: member.y * 1.14 + (random() - .5) * 39, width: member.width * .75,
        phase: random(), depth: Math.min(.9, member.depth + .15)};
    });
  }
  return Array.from({length: Math.ceil(group.count * 1.8)}, (_, i) => {
    const n = group.id === 'silver-cloud' ? Math.sqrt((i + 1) / (group.count * 1.15))
      : (i % group.count + .5) / group.count;
    const theta = i * 2.399963;
    const [rangeX, rangeY] = group.spread;
    const spread = i < group.count ? 1 : .83;
    const x = group.id === 'silver-cloud' ? Math.cos(theta) * n * rangeX : (1 - 2 * n) * rangeX * spread;
    const y = group.id === 'silver-cloud' ? Math.sin(theta) * n * rangeY :
      Math.sin(n * 4.9) * rangeY + (i % 3 - 1) * 14 + (i < group.count ? 0 : (random() - .5) * 30);
    return {
      species: group.species, x, y, width: group.size * (.75 + random() * .5) * spread,
      phase: random(), depth: .16 + random() * .24,
    };
  });
}

function maskSampler(image, mapWidth, mapHeight) {
  const probe = document.createElement('canvas');
  probe.width = WATER_GRID;
  probe.height = Math.ceil(WATER_GRID * mapHeight / mapWidth);
  const ctx = probe.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw new Error('Canvas 2D недоступен');
  ctx.drawImage(image, 0, 0, probe.width, probe.height);
  const pixels = ctx.getImageData(0, 0, probe.width, probe.height).data;
  return (x, y) => {
    if (x < 0 || y < 0 || x >= mapWidth || y >= mapHeight) return 0;
    const rx = Math.floor(x * probe.width / mapWidth);
    const ry = Math.floor(y * probe.height / mapHeight);
    return pixels[(ry * probe.width + rx) * 4 + 3] / 255;
  };
}

function usableRoute(route, scale, wet) {
  let total = 0;
  for (let i = 0; i < 16; i++) {
    const {x, y} = sampleRoute(route, i / 16 * TAU, scale);
    total += wet(x, y);
  }
  return total / 16 >= .72;
}

function applyView(context, view) {
  const [left, top, width, height] = view;
  const xScale = context.canvas.width / width;
  const yScale = context.canvas.height / height;
  context.setTransform(xScale, 0, 0, yScale, -left * xScale, -top * yScale);
}

function elapsedFade(age, life, up, down) {
  const fit = Math.min(1, life / Math.max(.001, up + down));
  const appear = up ? smooth(age / (up * fit)) : 1;
  const disappear = down ? smooth((life - age) / (down * fit)) : 1;
  return appear * disappear;
}

function slotIndices(members, amount) {
  return Array.from({length: amount}, (_, index) => amount < members
    ? Math.floor(index * members / amount)
    : index);
}

export function createFaunaLayer(manifest, art, mask, context, initialConfig) {
  const [mapWidth, mapHeight] = manifest.mapSize;
  const [cellW, cellH] = manifest.atlas.cell;
  const species = new Map(manifest.atlas.rows.map(row => [row.id, row]));
  const groups = manifest.groups.map(type => {
    const members = spriteMembers(type);
    const baseCount = type.count ?? type.members.length;
    return {...type, members, baseCount, jelly: Boolean(type.members), wetRoutes: []};
  });
  const wet = maskSampler(mask, mapWidth, mapHeight);
  let config = normalizeSettings(initialConfig);
  let random = seededRandom(config.global.seed);
  let instances = [];
  let clocks = new Map();
  let time = 0;
  let revision = 0;

  const variation = () => random() * 2 - 1;

  function updateRoutes() {
    for (const group of groups) {
      const spec = config.effects[group.id];
      const routeScale = spec.pathScale / 100;
      group.wetRoutes = manifest.routes.filter(route => spec.zones[route.zone] > 0 && usableRoute(route, routeScale, wet));
      const amount = Math.min(group.members.length, Math.max(1, Math.round(group.baseCount * spec.members / 100)));
      group.slots = slotIndices(group.baseCount, amount);
    }
  }

  function maxOf(id) {
    const spec = config.effects[id];
    if (!spec.enabled || !spec.weight || !spec.chance) return 0;
    return Math.min(12, Math.round(spec.count * config.global.density / 100));
  }

  function retire(group) {
    if (group.endAt !== null) return;
    group.endAt = time;
    group.tail = Math.min(config.effects[group.id].fadeOut, Math.max(0, group.life - group.age));
  }

  function living() {
    return instances.filter(instance => instance.endAt === null);
  }

  function reconcile() {
    const active = living();
    for (const type of groups) {
      const ofType = active.filter(instance => instance.id === type.id);
      for (const instance of ofType.slice(maxOf(type.id))) retire(instance);
    }
    const globalMax = config.global.density > 0 ? config.global.cap : 0;
    for (const instance of living().slice(globalMax)) retire(instance);
  }

  function chooseRoute(type, active, prime) {
    const state = config.effects[type.id];
    const { mix, separation } = config.global;
    const favored = prime && mix !== 'cluster'
      ? Math.max(...type.wetRoutes.map(route => state.zones[route.zone]))
      : 0;
    const weighted = [];
    let sum = 0;
    for (const route of type.wetRoutes) {
      if (state.zones[route.zone] < favored) continue;
      const [x, y] = route.ellipse;
      let nearest = Infinity;
      let nearestDistinct = Infinity;
      let peers = 0;
      for (const instance of active) {
        const [ix, iy] = instance.route.ellipse;
        const distance = Math.hypot(x - ix, y - iy);
        nearest = Math.min(nearest, distance);
        if (instance.id !== type.id) nearestDistinct = Math.min(nearestDistinct, distance);
        if (instance.route === route) peers++;
      }
      const range = Math.max(1, separation);
      let affinity = 1;
      if (mix === 'spread' && separation > 0) affinity = .035 + .965 * smooth(nearest / range);
      if (mix === 'cluster' && separation > 0) {
        affinity = .16 + .84 * (1 - smooth(nearestDistinct / range));
      }
      const weight = state.zones[route.zone] * affinity / (1 + peers * 2.7);
      sum += weight;
      weighted.push([route, sum]);
    }
    if (!sum) return null;
    const draw = random() * sum;
    return weighted.find(([, cumulative]) => draw < cumulative)?.[0] ?? null;
  }

  function spawn(type, prime = false) {
    const active = living();
    if (active.length >= config.global.cap || instances.length >= config.global.cap + 12) return;
    if (active.filter(instance => instance.id === type.id).length >= maxOf(type.id)) return;
    const state = config.effects[type.id];
    if (!prime && random() * 100 >= state.chance) return;
    const route = chooseRoute(type, active, prime);
    if (!route) return;
    const life = Math.max(1, state.lifetime * (1 + variation() * state.timingJitter / 100));
    const appearance = Math.min(state.fadeIn, life * .3);
    const pool = {
      id: type.id, type, route, life, age: prime ? appearance : 0, endAt: null, tail: 0,
      phase: random() * TAU, direction: random() < .5 ? -1 : 1,
      animationTime: random() * 3, sizeSample: variation(), alphaSample: random(), speedSample: variation(),
    };
    instances.push(pool);
  }

  function restart() {
    time = 0;
    random = seededRandom(config.global.seed);
    instances = [];
    clocks = new Map(groups.map(type => [type.id, {age: 0, factor: 1 + variation() * config.effects[type.id].timingJitter / 100}]));
    if (config.global.enabled) {
      for (const type of groups) spawn(type, true);
    }
    revision++;
  }

  function advance(deltaSeconds) {
    if (!config.global.enabled) return;
    const delta = clamp(deltaSeconds, 0, .1) * config.global.tempo / 100;
    if (delta <= 0) return;
    time += delta;
    for (const instance of instances) {
      const spec = config.effects[instance.id];
      const [,, rx, ry] = instance.route.ellipse;
      const average = Math.sqrt((rx * rx + ry * ry) / 2);
      const speed = instance.type.speed * spec.speed / 100 * (1 + instance.speedSample * spec.speedJitter / 100);
      instance.phase += instance.direction * delta * speed / Math.max(average, 1);
      instance.animationTime += delta * spec.animation / 100;
      instance.age += delta;
    }
    instances = instances.filter(instance => instance.age < instance.life &&
      (instance.endAt === null || time < instance.endAt + instance.tail));
    reconcile();
    const due = [];
    for (const type of groups) {
      const spec = config.effects[type.id];
      const clock = clocks.get(type.id);
      if (!maxOf(type.id) || !type.wetRoutes.length) {
        clock.age = 0;
        continue;
      }
      clock.age += delta;
      const spacing = spec.interval * clock.factor * 100 / spec.weight;
      if (clock.age < spacing) continue;
      clock.age %= spacing;
      clock.factor = Math.max(.25, 1 + variation() * spec.timingJitter / 100);
      due.push({type, priority: Math.pow(random(), 100 / spec.weight)});
    }
    due.sort((a, b) => b.priority - a.priority);
    for (const {type} of due) spawn(type);
    revision++;
  }

  function drawMember(queue, member, instance, spec, center, size, alpha) {
    const {type, phase, route, direction, animationTime} = instance;
    const localSize = size * spec.spread / 100;
    const beat = animationTime * 1.6 + member.phase * TAU;
    let x, y, angle, widthScale, side;
    if (type.jelly) {
      const breathe = 1 + type.breath * Math.sin(animationTime * 1.26);
      x = center.x + member.x * localSize * breathe + 3 * Math.sin(beat * .57) * localSize;
      y = center.y + member.y * localSize * breathe + 3 * Math.sin(beat) * localSize;
      angle = .085 * Math.sin(beat);
      widthScale = 1;
      side = 1;
    } else {
      const offsetX = member.x * localSize;
      const offsetY = (member.y + 3.2 * Math.sin(beat)) * localSize;
      const long = type.id === 'striped-current';
      const bend = long ? offsetX / Math.max(60, route.ellipse[2]) * direction : 0;
      const pathSize = spec.pathScale / 100;
      const point = long && pathSize >= .25 ? sampleRoute(route, phase + bend, pathSize) : center;
      const heading = point.heading + (direction < 0 ? Math.PI : 0);
      const cos = Math.cos(heading);
      const sin = Math.sin(heading);
      const ahead = long && pathSize >= .25 ? offsetX * (1 - pathSize) : offsetX;
      x = point.x + ahead * cos - offsetY * sin;
      y = point.y + ahead * sin + offsetY * cos;
      side = cos >= 0 ? 1 : -1;
      angle = .43 * side * sin;
      widthScale = clamp(.28 + .92 * Math.abs(cos), .28, 1);
    }
    const row = species.get(member.species);
    const frame = Math.floor((animationTime * row.fps + member.phase * row.frames) % row.frames);
    const depth = clamp(spec.depth / 100 + (member.depth - .27) * .68, 0, 1);
    const visibility = alpha * (1 - depth * .62) * (.97 + Math.sin(beat + x * .02) * .03);
    queue.push({x, y, row, scale: member.width * size / row.artWidth,
      angle, side, widthScale, frame, depth, visibility});
  }

  function render(view = [0, 0, mapWidth, mapHeight]) {
    const [left, top, width, height] = view;
    context.save();
    context.resetTransform();
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
    if (!config.global.enabled || !config.global.opacity || !instances.length) {
      context.restore();
      return false;
    }
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    applyView(context, view);
    const queue = [];
    for (const instance of instances) {
      const spec = config.effects[instance.id];
      if (!spec.enabled || !spec.opacity) continue;
      const fall = instance.endAt === null ? 1 : smooth(1 - (time - instance.endAt) / Math.max(.001, instance.tail));
      const lifetime = elapsedFade(instance.age, instance.life, spec.fadeIn, spec.fadeOut);
      const alpha = config.global.opacity * spec.opacity / 10000 * lifetime * fall *
        (1 - instance.alphaSample * spec.opacityJitter / 100);
      if (alpha < .008) continue;
      const size = spec.size / 100 * (1 + instance.sizeSample * spec.sizeJitter / 100);
      const center = sampleRoute(instance.route, instance.phase, spec.pathScale / 100);
      for (const index of instance.type.slots) drawMember(queue, instance.type.members[index], instance, spec, center, size, alpha);
    }
    queue.sort((a, b) => b.depth - a.depth || a.y - b.y);
    let drawn = false;
    for (const item of queue) {
      const radius = Math.max(cellW, cellH) * item.scale;
      if (item.x + radius < left || item.x - radius > left + width ||
          item.y + radius < top || item.y - radius > top + height) continue;
      context.save();
      context.globalAlpha = item.visibility;
      context.translate(item.x, item.y);
      context.rotate(item.angle);
      context.scale(item.side * item.widthScale, 1);
      const [px, py] = item.row.pivot;
      context.drawImage(art, item.frame * cellW, item.row.row * cellH, cellW, cellH,
        -px * item.scale, -py * item.scale, cellW * item.scale, cellH * item.scale);
      context.restore();
      drawn = true;
    }
    if (drawn) {
      context.globalCompositeOperation = 'destination-in';
      context.drawImage(mask, 0, 0, mapWidth, mapHeight);
    }
    context.restore();
    return drawn;
  }

  function guides(target, view) {
    if (!config.global.guides) return;
    target.save();
    applyView(target, view);
    target.lineWidth = view[2] / target.canvas.width * 1.5;
    target.setLineDash([5, 6]);
    for (const instance of living()) {
      if (!config.effects[instance.id].enabled) continue;
      const [x, y, rx, ry] = instance.route.ellipse;
      const scale = config.effects[instance.id].pathScale / 100;
      target.globalAlpha = .68;
      target.strokeStyle = EFFECTS.find(item => item.id === instance.id).color;
      target.beginPath();
      target.ellipse(x, y, rx * scale, ry * scale, instance.route.angle, 0, TAU);
      target.stroke();
    }
    target.restore();
  }

  updateRoutes();
  restart();
  return {
    advance, render, guides, restart,
    get revision() { return revision; },
    setConfig(value) {
      const next = normalizeSettings(value);
      const changedSeed = config.global.seed !== next.global.seed;
      const wasEnabled = config.global.enabled;
      config = next;
      updateRoutes();
      if (changedSeed || !wasEnabled && config.global.enabled) restart();
      else {
        for (const instance of living()) {
          if (!instance.type.wetRoutes.includes(instance.route)) retire(instance);
        }
        reconcile();
      }
      revision++;
    },
    snapshot() {
      const active = config.global.enabled ? living() : [];
      return {
        counts: Object.fromEntries(groups.map(group => [group.id, active.filter(item => item.id === group.id).length])),
        routes: Object.fromEntries(groups.map(group => [group.id, group.wetRoutes.length])),
      };
    },
  };
}
