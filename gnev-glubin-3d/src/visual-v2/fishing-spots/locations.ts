import type { Point } from '../navigation';

export type FishingLocation = 'trident' | 'shipwreck';

export interface FishingSpot extends Point {
  radius: number;
  special: boolean;
  location: FishingLocation;
}

const locations = [
  { x: .655, y: .658, radius: .097, special: false, location: 'trident' },
  { x: .228, y: .542, radius: .073, special: true, location: 'shipwreck' },
] as const;

export const fishingSpotVerticalScale = .98;

export function harborFishingSpots(mapWidth: number, mapHeight: number): FishingSpot[] {
  return locations.map(({ x, y, radius, special, location }) => ({
    x: x * mapWidth,
    y: y * mapHeight,
    radius: radius * mapWidth,
    special,
    location,
  }));
}

export function fishingSpotAt(
  point: Point, spots: readonly FishingSpot[], mapWidth: number, mapHeight: number, reach: number,
) {
  return spots.find(spot =>
    Math.hypot(point.x - spot.x, (point.y - spot.y) * fishingSpotVerticalScale * mapWidth / mapHeight)
      <= spot.radius * reach,
  );
}
