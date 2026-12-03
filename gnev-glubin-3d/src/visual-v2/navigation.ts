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
const diagonal = Math.SQRT2;
// The largest octile/Euclidean ratio occurs halfway between an axis and a diagonal.
const octileCorrection = Math.cos(Math.PI / 8);
const steps = [
  [-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1],
  [-1, -1, diagonal], [-1, 1, diagonal], [1, -1, diagonal], [1, 1, diagonal],
] as const;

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
  private radius: number;
  private route: Point[] = [];
  position: Point;
  heading = 0;
  moving = false;

  constructor(map: NavigationMap, spawn: Point, radius: number) {
    this.map = map;
    this.columns = Math.ceil(map.width / cellSize);
    this.rows = Math.ceil(map.height / cellSize);
    this.clearance = this.buildClearance();
    this.radius = radius;
    const safeSpawn = this.canOccupy(spawn) ? spawn
      : this.nearestCell(spawn, Math.hypot(map.width, map.height));
    if (!safeSpawn) throw new Error('В гавани не нашлось свободного места для лодки.');
    this.position = { ...safeSpawn };
  }

  get destination(): Point | null {
    return this.route[this.route.length - 1] ?? null;
  }

  stop() {
    this.route = [];
    this.moving = false;
  }

  setRadius(radius: number) {
    if (!Number.isFinite(radius) || radius < 0 || !this.canOccupy(this.position, radius)) return false;
    const destination = this.destination;
    const grows = radius > this.radius;
    this.radius = radius;
    if (destination && grows) this.steerTo(destination);
    return true;
  }

  canOccupy(point: Point, radius = this.radius) {
    const { x, y } = point;
    return Number.isFinite(x) && Number.isFinite(y)
      && x >= radius && y >= radius && x < this.map.width - radius && y < this.map.height - radius
      && this.clearance[this.cellAt(point)] > radius;
  }

  steerTo(point: Point) {
    this.stop();
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const snapDistance = Math.max(42, this.radius * 1.65);
    const target = this.canOccupy(point) ? point : this.nearestCell(point, snapDistance);
    if (!target) return false;
    if (this.canTravel(this.position, target)) {
      this.route = [target];
      return true;
    }
    this.route = this.findRoute(target, snapDistance);
    return this.route.length !== 0;
  }

  update(dtSeconds: number, speedWorldPerSecond: number, direction?: Point) {
    this.moving = false;
    let budget = Math.min(dtSeconds, .1) * speedWorldPerSecond;
    if (!Number.isFinite(budget) || budget <= 0) return;

    const magnitude = direction ? Math.hypot(direction.x, direction.y) : 0;
    if (direction && magnitude > 0) {
      this.stop();
      const unit = { x: direction.x / magnitude, y: direction.y / magnitude };
      while (budget > 0) {
        const step = Math.min(budget, movementStep);
        if (!this.moveBy(unit.x * step, unit.y * step, true)) break;
        budget -= step;
      }
      return;
    }

    while (budget > 0 && this.route.length > 0) {
      const target = this.route[0];
      const remaining = distance(this.position, target);
      if (remaining < .01) {
        this.route.shift();
        continue;
      }
      const step = Math.min(remaining, budget, movementStep);
      if (!this.moveBy((target.x - this.position.x) * step / remaining,
        (target.y - this.position.y) * step / remaining, false)) {
        this.route = [];
        break;
      }
      budget -= step;
    }
  }

  private moveBy(dx: number, dy: number, slide: boolean) {
    const from = this.position;
    let next = { x: from.x + dx, y: from.y + dy };
    if (!this.canTravel(from, next)) {
      if (!slide) return false;
      const alongX = { x: next.x, y: from.y };
      const alongY = { x: from.x, y: next.y };
      if (dx !== 0 && this.canTravel(from, alongX)) next = alongX;
      else if (dy !== 0 && this.canTravel(from, alongY)) next = alongY;
      else return false;
    }
    this.position = next;
    this.heading = Math.atan2(next.y - from.y, next.x - from.x);
    this.moving = true;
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

  private nearestCell(point: Point, limit: number) {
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
        if (separation < bestDistance && this.canOccupy(candidate)) {
          nearest = candidate;
          bestDistance = separation;
        }
      }
    }
    return nearest;
  }

  private canTravel(from: Point, to: Point) {
    if (!this.canOccupy(from) || !this.canOccupy(to)) return false;
    let x = Math.floor(from.x / cellSize);
    let y = Math.floor(from.y / cellSize);
    const targetX = Math.floor(to.x / cellSize);
    const targetY = Math.floor(to.y / cellSize);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const stepX = Math.sign(dx);
    const stepY = Math.sign(dy);
    const deltaX = cellSize / Math.abs(dx);
    const deltaY = cellSize / Math.abs(dy);
    let timeX = ((x + Number(stepX > 0)) * cellSize - from.x) / dx;
    let timeY = ((y + Number(stepY > 0)) * cellSize - from.y) / dy;
    const canCross = (column: number, row: number) => this.clearance[row * this.columns + column] > this.radius;

    // Visit every cell intersected by the segment, including both sides of a crossed grid corner.
    while (x !== targetX || y !== targetY) {
      const nextX = x === targetX ? Infinity : timeX;
      const nextY = y === targetY ? Infinity : timeY;
      if (Math.abs(nextX - nextY) < 1e-8) {
        if (!canCross(x + stepX, y) || !canCross(x, y + stepY)) return false;
        x += stepX;
        y += stepY;
        timeX += deltaX;
        timeY += deltaY;
      } else if (nextX < nextY) {
        x += stepX;
        timeX += deltaX;
      } else {
        y += stepY;
        timeY += deltaY;
      }
      if (!canCross(x, y)) return false;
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

    // Two chamfer passes locate the closest blocked cell in the octile metric.
    const diagonalCost = cellSize * diagonal;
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
    const start = this.cellAt(this.position);
    const goal = this.cellAt(target);
    const scores = new Float32Array(this.clearance.length).fill(Infinity);
    const closed = new Uint8Array(scores.length);
    const parents = new Int32Array(scores.length).fill(-1);
    const queue = new SearchQueue();
    scores[start] = 0;
    queue.push({ cell: start, priority: 0 });

    let closest = start;
    let closestDistance = distance(this.pointAt(start), target);
    let entry = queue.pop();
    while (entry) {
      const cell = entry.cell;
      if (!closed[cell]) {
        closed[cell] = 1;
        const center = this.pointAt(cell);
        const separation = distance(center, target);
        if (separation < closestDistance) {
          closest = cell;
          closestDistance = separation;
        }
        if (cell === goal) {
          closest = goal;
          break;
        }

        for (const [dx, dy, cost] of steps) {
          const next = { x: center.x + dx * cellSize, y: center.y + dy * cellSize };
          if (!this.canOccupy(next)) continue;
          if (dx !== 0 && dy !== 0 && (!this.canOccupy({ x: center.x, y: next.y })
            || !this.canOccupy({ x: next.x, y: center.y }))) continue;
          const neighbor = this.cellAt(next);
          const score = scores[cell] + cost * cellSize;
          if (closed[neighbor] || score >= scores[neighbor]) continue;
          scores[neighbor] = score;
          parents[neighbor] = cell;
          queue.push({ cell: neighbor, priority: score + distance(next, target) });
        }
      }
      entry = queue.pop();
    }

    if (closestDistance > snapDistance || (closest === start && closest !== goal)) return [];

    const reverse = [closest === goal ? target : this.pointAt(closest)];
    for (let cell = closest; cell !== -1; cell = parents[cell]) {
      reverse.push(this.pointAt(cell));
    }
    const route = reverse.reverse();
    const simplified: Point[] = [];
    let cursor = this.position;
    for (let index = 0; index < route.length; index++) {
      while (index + 1 < route.length && this.canTravel(cursor, route[index + 1])) index++;
      if (!this.canTravel(cursor, route[index])) return [];
      cursor = route[index];
      simplified.push(cursor);
    }
    return simplified;
  }
}
