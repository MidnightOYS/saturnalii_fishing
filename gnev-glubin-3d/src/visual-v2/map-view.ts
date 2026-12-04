import type { Point } from './navigation';

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export class MapView {
  private zoom = 1;
  private pixelsPerUnit = 1;
  private screenWidth: number;
  private screenHeight: number;
  private center: Point;

  constructor(private readonly mapWidth: number, private readonly mapHeight: number) {
    this.screenWidth = mapWidth;
    this.screenHeight = mapHeight;
    this.center = { x: mapWidth / 2, y: mapHeight / 2 };
  }

  get scale() { return this.pixelsPerUnit * this.zoom; }
  get zoomLevel() { return this.zoom; }
  get width() { return this.screenWidth / this.scale; }
  get height() { return this.screenHeight / this.scale; }
  get left() { return this.center.x - this.width / 2; }
  get top() { return this.center.y - this.height / 2; }

  resize(width: number, height: number) {
    this.screenWidth = Math.max(1, width);
    this.screenHeight = Math.max(1, height);
    this.pixelsPerUnit = Math.max(this.screenWidth / this.mapWidth, this.screenHeight / this.mapHeight);
    this.constrain();
  }

  reset() {
    this.zoom = 1;
    this.center = { x: this.mapWidth / 2, y: this.mapHeight / 2 };
    this.constrain();
  }

  worldPoint(screen: Point) {
    return { x: this.left + screen.x / this.scale, y: this.top + screen.y / this.scale };
  }

  zoomAt(factor: number, screen: Point) {
    const before = this.worldPoint(screen);
    this.zoom = clamp(this.zoom * factor, 1, 4);
    const after = this.worldPoint(screen);
    this.center.x += before.x - after.x;
    this.center.y += before.y - after.y;
    this.constrain();
  }

  pan(dx: number, dy: number) {
    this.center.x -= dx / this.scale;
    this.center.y -= dy / this.scale;
    this.constrain();
  }

  private constrain() {
    const halfWidth = Math.min(this.width, this.mapWidth) / 2;
    const halfHeight = Math.min(this.height, this.mapHeight) / 2;
    this.center.x = clamp(this.center.x, halfWidth, this.mapWidth - halfWidth);
    this.center.y = clamp(this.center.y, halfHeight, this.mapHeight - halfHeight);
  }
}
