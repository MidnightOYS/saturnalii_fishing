/** Hand-placed roots in the 2048 × 1152 Visual V2 world, not screen pixels. */
export type VegetationSpecies = 'olive' | 'cypresses' | 'flowers';
export type VegetationPlacement = {
  species: VegetationSpecies;
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
  hidden?: boolean;
};

export const vegetationCompositions: Record<'groves' | 'procession' | 'terraces', {
  label: string;
  placements: VegetationPlacement[];
}> = {
  groves: {
    label: 'Прибрежные рощи',
    placements: [
      // Keep hidden placements in their original slots so saved plant IDs stay stable.
      // Western shore, outside the circular sanctuary.
      { species: 'olive', x: 70, y: 380, scale: 0.9, hidden: true },
      { species: 'cypresses', x: 180, y: 420, scale: 0.72 },
      { species: 'flowers', x: 125, y: 375, hidden: true },
      { species: 'flowers', x: 380, y: 395, scale: 0.9 },
      // Keep slots 4 and 5 in all three compositions to preserve saved IDs at Zeus.
      { species: 'olive', x: 550, y: 255, scale: 1, flip: true, hidden: true },
      { species: 'flowers', x: 600, y: 280, scale: 0.9, hidden: true },
      // Central headland and foreground frame the carved faces.
      { species: 'cypresses', x: 850, y: 555, scale: 1 },
      { species: 'flowers', x: 795, y: 535, hidden: true },
      { species: 'flowers', x: 835, y: 750, scale: 0.9 },
      { species: 'olive', x: 420, y: 1140, scale: 0.9, flip: true },
      { species: 'flowers', x: 605, y: 1090, hidden: true },
      { species: 'cypresses', x: 1130, y: 1100, scale: 0.82 },
      { species: 'flowers', x: 970, y: 1070 },
      // Eastern cliffs and lower rim.
      { species: 'olive', x: 1960, y: 480, scale: 0.9, hidden: true },
      { species: 'cypresses', x: 1900, y: 530, scale: 0.72, flip: true, hidden: true },
      { species: 'flowers', x: 1970, y: 375 },
      { species: 'olive', x: 1850, y: 1100, scale: 0.88, flip: true },
      { species: 'flowers', x: 2000, y: 1040, scale: 0.9, hidden: true },
    ],
  },
  procession: {
    label: 'Аллея кипарисов',
    placements: [
      { species: 'cypresses', x: 65, y: 340, scale: 0.9 },
      { species: 'flowers', x: 135, y: 375 },
      { species: 'cypresses', x: 450, y: 1120, scale: 0.75, flip: true },
      { species: 'flowers', x: 350, y: 320, scale: 0.85 },
      { species: 'olive', x: 570, y: 300, scale: 1, hidden: true },
      { species: 'flowers', x: 600, y: 280, hidden: true },
      { species: 'cypresses', x: 795, y: 535, scale: 1 },
      { species: 'flowers', x: 850, y: 555 },
      { species: 'cypresses', x: 835, y: 750, scale: 0.7, flip: true },
      { species: 'flowers', x: 1000, y: 1110, scale: 0.85 },
      { species: 'cypresses', x: 605, y: 1090, scale: 0.84 },
      { species: 'olive', x: 1050, y: 1120, scale: 0.85, flip: true },
      { species: 'flowers', x: 1130, y: 1100 },
      { species: 'cypresses', x: 1970, y: 375, scale: 0.9 },
      { species: 'flowers', x: 1960, y: 480, scale: 0.85 },
      { species: 'olive', x: 2000, y: 1040, scale: 0.8, flip: true },
      { species: 'cypresses', x: 1850, y: 1100, scale: 0.84 },
      { species: 'flowers', x: 1900, y: 530 },
    ],
  },
  terraces: {
    label: 'Цветущие террасы',
    placements: [
      { species: 'olive', x: 70, y: 380, scale: 0.85, flip: true },
      { species: 'flowers', x: 65, y: 340 },
      { species: 'flowers', x: 180, y: 420, scale: 0.9 },
      { species: 'flowers', x: 350, y: 320 },
      { species: 'cypresses', x: 550, y: 255, scale: 1, hidden: true },
      { species: 'flowers', x: 570, y: 300, scale: 0.9, hidden: true },
      { species: 'olive', x: 850, y: 555, scale: 1 },
      { species: 'flowers', x: 795, y: 535 },
      { species: 'flowers', x: 800, y: 610, scale: 0.9 },
      { species: 'flowers', x: 835, y: 750 },
      { species: 'cypresses', x: 420, y: 1140, scale: 0.78, flip: true },
      { species: 'flowers', x: 605, y: 1090 },
      { species: 'olive', x: 1130, y: 1100, scale: 0.85 },
      { species: 'flowers', x: 970, y: 1070 },
      { species: 'cypresses', x: 1960, y: 480, scale: 0.84 },
      { species: 'flowers', x: 1970, y: 375 },
      { species: 'flowers', x: 1900, y: 530, scale: 0.9 },
      { species: 'olive', x: 1850, y: 1100, scale: 0.85, flip: true },
      { species: 'flowers', x: 2000, y: 1040 },
    ],
  },
};
