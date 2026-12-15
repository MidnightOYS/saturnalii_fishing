export type GraphicsHeight = 1080 | 1440 | 2160;
type Connection = { effectiveType?: string; downlink?: number; saveData?: boolean };
type Hints = {
  width: number;
  height: number;
  density: number;
  cores?: number;
  memory?: number;
  connection?: Connection;
};

function networkHints(connection?: Connection) {
  const mbps = connection?.downlink ?? 0;
  const type = connection?.effectiveType;
  const posterOnly = !!connection?.saveData || type === 'slow-2g' || type === '2g';
  const slow = posterOnly || type === '3g' || (mbps > 0 && mbps <= 4);
  // A fresh Chromium profile can report 4G with a low estimate until the
  // first map download. Only the shop may warm serially in that case.
  const shopSlots = !slow ? 2 : !posterOnly && type === '4g' ? 1 : 0;
  return { mbps, slow, posterOnly, shopSlots };
}

export function currentNetwork() {
  return networkHints((navigator as Navigator & { connection?: Connection }).connection);
}

/** Browser hints are optional. No benchmark download and no persistent device identifier. */
export function chooseGraphics({ width, height, density, cores, memory, connection }: Hints) {
  const x = width * density, y = height * density;
  const screen = x > 2880 || y > 1800 ? 2160 : x > 1920 || y > 1200 ? 1440 : 1080;
  const limited = (value: number | undefined, limit: number) => value != null && value > 0 && value <= limit;
  const hardware = limited(memory, 2) || limited(cores, 2) ? 1080 :
    limited(memory, 4) || limited(cores, 4) ? 1440 : 2160;
  const { mbps, slow, posterOnly } = networkHints(connection);
  const network = slow ? 1080 : mbps > 0 && mbps < 8 ? 1440 : 2160;
  return { height: Math.min(screen, hardware, network) as GraphicsHeight, posterOnly, slow };
}

// Freeze the choice for this page. Swapping the phase maps mid-session would
// temporarily double GPU memory and could stall a cast or a scene change.
let profile: ReturnType<typeof chooseGraphics> | undefined;
export function pageGraphics() {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: Connection };
  return profile ??= chooseGraphics({
    width: innerWidth, height: innerHeight, density: devicePixelRatio || 1,
    cores: nav.hardwareConcurrency, memory: nav.deviceMemory, connection: nav.connection,
  });
}

export function pixelRatio(width: number, height: number, dpr: number, limit: GraphicsHeight) {
  return Math.min(dpr || 1, 2, limit * 16 / (9 * Math.max(1, width)), limit / Math.max(1, height));
}

// The fixed 213% camera shows roughly half of the source map in each direction.
export function mapResolution(height: GraphicsHeight, maxTexture: number): GraphicsHeight {
  if (height === 2160 && maxTexture >= 7680) return 2160;
  if (height >= 1440 && maxTexture >= 5120) return 1440;
  return 1080;
}
