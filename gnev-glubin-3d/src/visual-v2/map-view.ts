import type { Point } from './navigation';
import { DEFAULT_MAP_ZOOM, MAX_SETTINGS_ZOOM, MIN_MAP_ZOOM } from './camera-zoom';

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export class MapView {
  private zoom = DEFAULT_MAP_ZOOM;
  private pixelsPerUnit = 1;
  private screenWidth: number;
  private screenHeight: number;
  private center: Point;
  private readonly mapWidth: number;
  private readonly mapHeight: number;

  constructor(mapWidth: number, mapHeight: number) {
    this.mapWidth = mapWidth;
    this.mapHeight = mapHeight;
    this.screenWidth = mapWidth;
    this.screenHeight = mapHeight;
    this.center = { x: mapWidth / 2, y: mapHeight / 2 };
  }

  get scale() { return this.pixelsPerUnit * this.zoom; }
  get zoomLevel() { return this.zoom; }
  get width() { return Math.min(this.mapWidth, this.screenWidth / this.scale); }
  get height() { return Math.min(this.mapHeight, this.screenHeight / this.scale); }
  get left() { return this.center.x - this.width / 2; }
  get top() { return this.center.y - this.height / 2; }

  resize(width: number, height: number) {
    this.screenWidth = Math.max(1, width);
    this.screenHeight = Math.max(1, height);
    this.pixelsPerUnit = Math.max(this.screenWidth / this.mapWidth, this.screenHeight / this.mapHeight);
    this.constrain();
  }

  reset() {
    this.zoom = DEFAULT_MAP_ZOOM;
    this.center = { x: this.mapWidth / 2, y: this.mapHeight / 2 };
    this.constrain();
  }

  /** Set exact physical zoom; the settings range is wider than gameplay. */
  setZoom(level: number) {
    if (!Number.isFinite(level)) return;
    this.zoom = clamp(level, MIN_MAP_ZOOM, MAX_SETTINGS_ZOOM);
    this.constrain();
  }

  /** Center the target except where doing so would reveal beyond the map. */
  centerOn(target: Point) {
    this.center.x = target.x;
    this.center.y = target.y;
    this.constrain();
  }

  worldPoint(screen: Point) {
    return { x: this.left + screen.x / this.scale, y: this.top + screen.y / this.scale };
  }

  zoomAt(factor: number, screen: Point) {
    const before = this.worldPoint(screen);
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.zoom = clamp(this.zoom * factor, MIN_MAP_ZOOM, MAX_SETTINGS_ZOOM);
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
    const halfWidth = this.width / 2;
    const halfHeight = this.height / 2;
    this.center.x = clamp(this.center.x, halfWidth, this.mapWidth - halfWidth);
    this.center.y = clamp(this.center.y, halfHeight, this.mapHeight - halfHeight);
  }
}
