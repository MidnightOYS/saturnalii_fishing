import type { Point } from '../navigation';

export interface FishingSpot extends Point {
  radius: number;
  special?: boolean;
}

const locations = [
  { x: .655, y: .658, radius: .097, special: false },
  { x: .228, y: .542, radius: .073, special: true },
] as const;

export const fishingSpotVerticalScale = .98;

export function harborFishingSpots(mapWidth: number, mapHeight: number): FishingSpot[] {
  return locations.map(({ x, y, radius, special }) => ({
    x: x * mapWidth,
    y: y * mapHeight,
    radius: radius * mapWidth,
    special,
  }));
}

export function isAtFishingSpot(
  point: Point, spots: readonly FishingSpot[], mapWidth: number, mapHeight: number, reach: number,
) {
  return spots.some(spot =>
    Math.hypot(point.x - spot.x, (point.y - spot.y) * fishingSpotVerticalScale * mapWidth / mapHeight)
      <= spot.radius * reach,
  );
}
