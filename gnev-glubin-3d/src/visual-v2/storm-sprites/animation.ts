export type SpriteName = 'swell' | 'breaker' | 'foam' | 'spindrift';

export const atlases = {
  swell: { index: 0, frames: 48, pivotY: 107 },
  breaker: { index: 1, frames: 48, pivotY: 112 },
  foam: { index: 2, frames: 32, pivotY: 103 },
  spindrift: { index: 3, frames: 32, pivotY: 110 },
} satisfies Record<SpriteName, { index: number; frames: number; pivotY: number }>;

export const atlasNames = Object.keys(atlases) as SpriteName[];
export const atlasLayout = { width: 448, height: 224, columns: 8 };
export const mapLayout = { width: 1600, height: 900 };
export const initialTime = 3.18;

export type Stamp = (
  name: SpriteName, pose: number, x: number, y: number, width: number,
  scaleY: number, angle: number, opacity: number, mirror?: boolean,
) => void;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const phase = (time: number, duration: number, offset: number) => (time / duration + offset) % 1;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const pulse = (x: number, on: number, peak: number, tail: number, off: number) =>
  smooth(on, peak, x) * (1 - smooth(tail, off, x));
const noise = (i: number) => ((Math.sin(i * 12.9898 + 78.233) * 43758.5453) % 1 + 1) % 1;

const swellLanes = [
  [14,27,268,.20],[265,69,286,.75],[565,172,314,.42],[890,124,411,.17],
  [75,294,391,.86],[280,336,491,.32],[42,502,396,.56],[248,565,408,.09],
  [882,323,466,.77],[1025,402,397,.21],[835,531,559,.49],[1040,597,527,.92],
  [1282,476,341,.33],[1177,638,514,.26],[703,258,332,.08],
];
const breakSites = [
  [220,385,510,.36,-.22],[344,503,440,.76,-.35],[180,660,388,.61,-.18],
  [1074,372,414,.92,-.26],[914,515,470,.23,-.27],[1109,599,522,.53,-.23],
  [1266,694,510,.84,-.16],[662,237,301,.13,-.29],[737,160,287,.69,-.22],
];
export const spriteCapacity = swellLanes.length * 2 + breakSites.length * 4;

export function heavySwell(stamp: Stamp, time: number, strength: number, base = 1) {
  for (const [i, [ox, oy, width, offset]] of swellLanes.entries()) {
    const p = phase(time, 5.3 + noise(i) * 2.1, offset);
    const peak = pulse(p, 0, .26, .56, 1);
    const x = ox + mix(-64, 125, p);
    const y = oy + mix(-40, 177, p);
    const size = width * (.74 + .30 * strength) * mix(.82, 1.12, p);
    const angle = -.29 + noise(i + 9) * .18;
    const alpha = peak * strength * (.67 + .29 * noise(i + 13)) * base;
    stamp('swell', p, x, y, size, 1 + .18 * strength, angle, alpha, i % 4 === 0);
    if (base > .8 && i % 3 === 0) {
      stamp('foam', smooth(.46, .93, p), x - 43, y + 23, size * .72, .64, angle,
        pulse(p, .41, .62, .71, 1) * strength * .37);
    }
  }
}

export function breakingSea(stamp: Stamp, time: number, strength: number) {
  heavySwell(stamp, time, strength, .40);
  for (const [i, [ox, oy, width, offset, angle]] of breakSites.entries()) {
    const p = phase(time, 4.35 + noise(i + 30) * 1.9, offset);
    const arrival = smooth(0, 1, p);
    const x = ox + arrival * 122 - 67;
    const y = oy + arrival * 140 - 78;
    const size = width * (.74 + .30 * strength);
    const lip = smooth(.18, .61, p);
    stamp('swell', p, x - 18, y + 12, size * 1.12, 1, angle, pulse(p, 0, .21, .33, .69) * strength * .80);
    stamp('breaker', lip, x, y, size, .85 + .15 * strength, angle,
      pulse(p, .11, .36, .48, .79) * strength * 1.44, i % 4 === 0);
    stamp('foam', smooth(.43, .99, p), x - 43, y + 31, size * .99, .69, angle + .04,
      pulse(p, .39, .66, .76, 1) * strength * .99);
    stamp('spindrift', smooth(.34, .81, p), x + 34 + p * 94, y - 17 + p * 24, size * .66, .86,
      angle, pulse(p, .31, .52, .61, .89) * strength * .80);
  }
}
