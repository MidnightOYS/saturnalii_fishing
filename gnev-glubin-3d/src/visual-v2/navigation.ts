export interface Point {
  x: number;
  y: number;
}

interface NavigationMap {
  width: number;
  height: number;
  coast: Pick<ImageData, 'data' | 'width' | 'height'>;
  obstacles: readonly (readonly Point[])[];
}


const cellSize = 4;
const halfDiagonal = cellSize * Math.SQRT2 / 2;
const movementStep = cellSize / 2;
const octileCorrection = Math.cos(Math.PI / 8);
const directions = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
] as const;
const headings = directions.map(([x, y]) => Math.atan2(y, x));
function angleDelta(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function polygonTouchesCell(point: Point, polygon: readonly Point[]) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[previous];
    const b = polygon[index];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const fraction = lengthSquared === 0 ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
    if (Math.hypot(point.x - a.x - fraction * dx, point.y - a.y - fraction * dy) <= halfDiagonal) {
      return true;
    }
    if ((a.y > point.y) !== (b.y > point.y) && point.x < a.x + dx * (point.y - a.y) / dy) {
      inside = !inside;
    }
  }
  return inside;
}

interface SearchEntry {
  cell: number;
  priority: number;
}

class SearchQueue {
  private entries: SearchEntry[] = [];

  push(entry: SearchEntry) {
    const entries = this.entries;
    let index = entries.length;
    entries.push(entry);
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (entries[parent].priority <= entry.priority) break;
      entries[index] = entries[parent];
      index = parent;
    }
    entries[index] = entry;
  }

  pop(): SearchEntry | undefined {
    const entries = this.entries;
    const first = entries[0];
    const last = entries.pop();
    if (entries.length === 0 || !last) return first;

    let index = 0;
    while (index * 2 + 1 < entries.length) {
      let child = index * 2 + 1;
      if (child + 1 < entries.length && entries[child + 1].priority < entries[child].priority) child++;
      if (last.priority <= entries[child].priority) break;
      entries[index] = entries[child];
      index = child;
    }
    entries[index] = last;
    return first;
  }
}

export class BoatNavigation {
  private readonly map: NavigationMap;
  private readonly columns: number;
  private readonly rows: number;

  private readonly clearance: Float32Array;
  private readonly blocked: Uint8Array;
  private scale: number;
  private route: Point[] = [];
  private routeIndex = 0;
  position: Point;
  heading = 0;
  private readonly hullRadius: number;

  constructor(
    map: NavigationMap, spawn: Point, scale: number, private readonly projection: number,
    private readonly hull: readonly (readonly [number, number])[],
  ) {
    this.hullRadius = Math.max(...hull.map(([forward, lateral]) => Math.hypot(forward, lateral)));
    this.map = map;
    this.columns = Math.ceil(map.width / cellSize);
    this.rows = Math.ceil(map.height / cellSize);
    this.blocked = new Uint8Array(this.columns * this.rows);
    this.clearance = this.buildClearance();
    this.scale = scale;
    this.position = this.safeSpawn(spawn);
  }

  reset(spawn: Point, heading = 0) {
    this.stop();
    this.heading = heading;
    this.position = this.safeSpawn(spawn);
  }

  private safeSpawn(spawn: Point) {
    const { width, height } = this.map;
    const safeSpawn = this.canManeuver(spawn) ? spawn : this.nearestCell(spawn, Math.hypot(width, height), [this.heading], true);
    if (!safeSpawn) throw new Error('В гавани не нашлось свободного места для лодки.');
    return { ...safeSpawn };
  }

  get destination(): Point | null {
    return this.route[this.route.length - 1] ?? null;
  }

  get footprint() {
    return this.projectHull(this.position, this.heading, this.scale);
  }

  stop() {
    this.route = [];
    this.routeIndex = 0;
  }

  setScale(scale: number) {
    if (!Number.isFinite(scale) || scale <= 0 || !this.canManeuver(this.position, this.heading, scale)) return false;
    const destination = this.destination;
    const grows = scale > this.scale;
    this.scale = scale;
    if (destination && grows) this.steerTo(destination);
    return true;
  }

  private projectHull(point: Point, heading: number, scale: number) {
    const forwardX = Math.cos(heading);
    const forwardZ = Math.sin(heading) / this.projection;
    const worldScale = scale / Math.hypot(forwardX, forwardZ);
    return this.hull.map(([forward, lateral]) => ({
      x: point.x + (forward * forwardX - lateral * forwardZ) * worldScale,
      y: point.y + (forward * forwardZ + lateral * forwardX) * worldScale * this.projection,
    }));
  }

  isWater(point: Point) {
    return point.x >= 0 && point.x < this.map.width && point.y >= 0 && point.y < this.map.height
      && !this.blocked[this.cellAt(point)];
  }

  waterClearance(point: Point) {
    return this.isWater(point) ? Math.max(0, this.clearance[this.cellAt(point)]) : 0;
  }

  canOccupy(point: Point, heading = this.heading, scale = this.scale) {
    const { x, y } = point;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= this.map.width || y >= this.map.height) return false;
    const cell = this.cellAt(point);
    if (this.clearance[cell] > this.hullRadius * scale) return true;
    if (this.blocked[cell]) return false;

    const polygon = this.projectHull(point, heading, scale);
    const xs = polygon.map(vertex => vertex.x);
    const ys = polygon.map(vertex => vertex.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    const right = Math.max(...xs);
    const bottom = Math.max(...ys);
    if (left < 0 || top < 0 || right >= this.map.width || bottom >= this.map.height) return false;

    for (let row = Math.floor(top / cellSize); row <= Math.floor(bottom / cellSize); row++) {
      for (let column = Math.floor(left / cellSize); column <= Math.floor(right / cellSize); column++) {
        const cell = row * this.columns + column;
        if (this.blocked[cell] && polygonTouchesCell(this.pointAt(cell), polygon)) return false;
      }
    }
    return true;
  }

  // A pose must leave at least one short, navigable keyboard exit. This also
  // repairs old checkpoints wedged in tiny pockets of the rasterised coast.
  canManeuver(point: Point, heading = this.heading, scale = this.scale) {
    if (!this.canOccupy(point, heading, scale)) return false;
    if (this.clearance[this.cellAt(point)] > this.hullRadius * scale + cellSize) return true;
    return directions.some(([dx, dy]) =>
      this.canOccupy({ x: point.x + dx * movementStep, y: point.y + dy * movementStep }, heading, scale)
      && this.canOccupy({ x: point.x + dx * .5, y: point.y + dy * .5 }, heading, scale));
  }

  steerTo(point: Point) {
    this.stop();
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    if (distance(this.position, point) < .01) return true;
    if (this.canConnect(this.position, this.heading, point)) {
      this.route = [point];
      return true;
    }
    const snapDistance = Math.max(42, this.hullRadius * this.scale * 1.65);
    const target = headings.some(heading => this.canOccupy(point, heading))
      ? point : this.nearestCell(point, snapDistance);
    if (!target) return false;
    this.route = this.findRoute(target, snapDistance);
    return this.route.length !== 0;
  }

  track(position: Point, heading: number) {
    this.position = position;
    this.heading = heading;
  }

  routeTarget(): Point | undefined {
    while (this.routeIndex < this.route.length &&
           distance(this.position, this.route[this.routeIndex]) <= 3) {
      this.routeIndex++;
    }
    if (this.routeIndex >= this.route.length) {
      this.stop();
      return;
    }
    // Combine short grid steps where the hull can turn and sail directly.
    const lookAhead = Math.min(this.routeIndex + 12, this.route.length - 1);
    for (let next = lookAhead; next > this.routeIndex; next--) {
      if (this.canConnect(this.position, this.heading, this.route[next])) {
        this.routeIndex = next;
        break;
      }
    }
    return this.route[this.routeIndex];
  }

  private canTurn(point: Point, from: number, to: number) {
    if (this.clearance[this.cellAt(point)] > this.hullRadius * this.scale) return true;
    if (!this.canOccupy(point, to)) return false;
    const delta = angleDelta(from, to);
    const samples = Math.ceil(Math.abs(delta) * this.hullRadius * this.scale / movementStep);
    for (let index = 1; index < samples; index++) {
      if (!this.canOccupy(point, from + delta * index / samples)) return false;
    }
    return true;
  }

  private cellAt({ x, y }: Point) {
    return Math.floor(y / cellSize) * this.columns + Math.floor(x / cellSize);
  }

  private pointAt(cell: number) {
    return {
      x: (cell % this.columns + .5) * cellSize,
      y: (Math.floor(cell / this.columns) + .5) * cellSize,
    };
  }

  private nearestCell(point: Point, limit: number, possibleHeadings = headings, requireExit = false) {
    const left = Math.max(0, Math.floor((point.x - limit) / cellSize));
    const top = Math.max(0, Math.floor((point.y - limit) / cellSize));
    const right = Math.min(this.columns - 1, Math.floor((point.x + limit) / cellSize));
    const bottom = Math.min(this.rows - 1, Math.floor((point.y + limit) / cellSize));
    let nearest: Point | null = null;
    let bestDistance = limit;
    for (let row = top; row <= bottom; row++) {
      for (let column = left; column <= right; column++) {
        const candidate = this.pointAt(row * this.columns + column);
        const separation = distance(candidate, point);
        if (separation < bestDistance && possibleHeadings.some(heading => requireExit
          ? this.canManeuver(candidate, heading) : this.canOccupy(candidate, heading))) {
          nearest = candidate;
          bestDistance = separation;
        }
      }
    }
    return nearest;
  }

  private canConnect(from: Point, currentHeading: number, to: Point, heading?: number) {
    const length = distance(from, to);
    if (length < 1e-5) return true;
    const travelHeading = heading ?? Math.atan2(to.y - from.y, to.x - from.x);
    if (!this.canOccupy(to, travelHeading) || !this.canTurn(from, currentHeading, travelHeading)) return false;
    if (!this.canOccupy(from, travelHeading)) return false;
    const samples = Math.ceil(length / movementStep);
    for (let index = 1; index < samples; index++) {
      const t = index / samples;
      const sample = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      if (!this.canOccupy(sample, travelHeading)) return false;
    }
    return true;
  }

  private buildClearance() {
    const { coast, obstacles, width, height } = this.map;
    const columns = this.columns;
    const field = new Float32Array(columns * this.rows).fill(Infinity);
    const cellByPixelX = Int32Array.from({ length: coast.width },
      (_, x) => Math.floor(x * width / (coast.width * cellSize)));
    for (let y = 0; y < coast.height; y++) {
      const cellRow = Math.floor(y * height / (coast.height * cellSize)) * columns;
      for (let x = 0, channel = y * coast.width * 4 + 1; x < coast.width; x++, channel += 4) {
        if (coast.data[channel] > 127) field[cellRow + cellByPixelX[x]] = 0;
      }
    }

    for (const polygon of obstacles) {
      if (polygon.length < 3) continue;
      const xs = polygon.map(point => point.x);
      const ys = polygon.map(point => point.y);
      const left = Math.max(0, Math.floor((Math.min(...xs) - halfDiagonal) / cellSize));
      const right = Math.min(columns - 1, Math.floor((Math.max(...xs) + halfDiagonal) / cellSize));
      const top = Math.max(0, Math.floor((Math.min(...ys) - halfDiagonal) / cellSize));
      const bottom = Math.min(this.rows - 1, Math.floor((Math.max(...ys) + halfDiagonal) / cellSize));
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const index = y * columns + x;
          if (polygonTouchesCell(this.pointAt(index), polygon)) field[index] = 0;
        }
      }
    }

    for (let index = 0; index < field.length; index++) this.blocked[index] = Number(field[index] === 0);

    // Two chamfer passes locate the closest blocked cell in the octile metric.
    const diagonalCost = cellSize * Math.SQRT2;
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < columns; x++) {
        const index = y * columns + x;
        let value = field[index];
        if (x > 0) value = Math.min(value, field[index - 1] + cellSize);
        if (y > 0) {
          value = Math.min(value, field[index - columns] + cellSize);
          if (x > 0) value = Math.min(value, field[index - columns - 1] + diagonalCost);
          if (x + 1 < columns) value = Math.min(value, field[index - columns + 1] + diagonalCost);
        }
        field[index] = value;
      }
    }
    for (let y = this.rows - 1; y >= 0; y--) {
      for (let x = columns - 1; x >= 0; x--) {
        const index = y * columns + x;
        let value = field[index];
        if (x + 1 < columns) value = Math.min(value, field[index + 1] + cellSize);
        if (y + 1 < this.rows) {
          value = Math.min(value, field[index + columns] + cellSize);
          if (x > 0) value = Math.min(value, field[index + columns - 1] + diagonalCost);
          if (x + 1 < columns) value = Math.min(value, field[index + columns + 1] + diagonalCost);
        }
        field[index] = value;
      }
    }
    // Convert centre-to-centre distances into conservative clearance for any point inside a cell.
    return field.map((value, index) => {
      const { x, y } = this.pointAt(index);
      const edge = Math.min(x, y, width - x, height - y) - cellSize / 2;
      return Math.min(edge, value * octileCorrection - 2 * halfDiagonal);
    });
  }


  private findRoute(target: Point, snapDistance: number) {
    const headingCount = headings.length;
    const start = this.clearance.length * headingCount;
    const scores = new Float32Array(start + 1).fill(Infinity);
    const closed = new Uint8Array(start + 1);
    const parents = new Int32Array(start + 1).fill(-1);
    const queue = new SearchQueue();
    scores[start] = 0;
    queue.push({ cell: start, priority: distance(this.position, target) });
    let closest = start;
    let closestDistance = distance(this.position, target);
    let finish = false;
    let nextShortcut = closestDistance - 32;

    let entry = queue.pop();
    while (entry) {
      const state = entry.cell;
      if (!closed[state]) {
        closed[state] = 1;
        const cell = state === start ? this.cellAt(this.position) : Math.floor(state / headingCount);
        const point = state === start ? this.position : this.pointAt(cell);
        const heading = state === start ? this.heading : headings[state % headingCount];
        const separation = distance(point, target);
        if (separation < closestDistance) {
          closest = state;
          closestDistance = separation;
        }
        if (separation < cellSize * 2 || separation < nextShortcut) {
          nextShortcut = separation - 32;
          finish = this.canConnect(point, heading, target);
          if (finish) {
            closest = state;
            break;
          }
        }

        for (const [index, direction] of directions.entries()) {
          const column = cell % this.columns + direction[0];
          const row = Math.floor(cell / this.columns) + direction[1];
          if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) continue;
          const neighbor = row * this.columns + column;
          const nextPoint = this.pointAt(neighbor);
          const nextState = neighbor * headingCount + index;
          const nextHeading = headings[index];
          const turnCost = Math.abs(angleDelta(heading, nextHeading));
          const turningRoom = Math.max(0, this.hullRadius * this.scale + 16 - this.clearance[neighbor]);
          const score = scores[state] + distance(point, nextPoint) * (1 + turningRoom * .09) + turnCost * 2;
          if (closed[nextState] || score >= scores[nextState]
              || !this.canConnect(point, heading, nextPoint, nextHeading)) continue;
          scores[nextState] = score;
          parents[nextState] = state;
          queue.push({ cell: nextState, priority: score + distance(nextPoint, target) * 2.4 });
        }
      }
      entry = queue.pop();
    }

    if (!finish && (closest === start || closestDistance > snapDistance)) return [];
    const route: Point[] = [];
    for (let state = closest; state !== start; state = parents[state]) {
      route.push(this.pointAt(Math.floor(state / headingCount)));
    }
    route.reverse();
    if (finish) route.push(target);
    return route;
  }
}
