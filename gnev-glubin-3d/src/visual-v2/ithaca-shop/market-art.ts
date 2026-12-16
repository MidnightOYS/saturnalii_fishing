import { currentNetwork, pageGraphics } from '../graphics';
import adaptive from './adaptive.json';

const variants = new Set(adaptive.map(name => name + '.webp'));
export function marketSource(name: string, root: URL) {
  const height = pageGraphics().height;
  if (name.startsWith('keeper-')) return new URL('adaptive/gestures/' + name, root);
  if (height < 2160 && variants.has(name)) return new URL('adaptive/' + height + '/shop/' + name, root);
  return new URL('ithaca-shop/assets/' + name, root);
}

// Just the five inputs of StoaLight.plate(). The frame takes ownership of
// pending transfers too. No extra decoder, iframe, canvas or inventory here.
const early = new Map<string, Promise<Blob | undefined>>();
let claimed = false;
export async function primeMarket() {
  const root = new URL('visual-v2/', document.baseURI);
  for (const name of ['stoa-frame', 'floor-common', 'column-volutes', 'column-palmettes', 'unlit']) {
    if (claimed || document.hidden || currentNetwork().slow) break;
    const url = marketSource(name + '.webp', root);
    const task = fetch(url, { priority: 'low', redirect: 'error', signal: AbortSignal.timeout(10000) })
      .then(response => response.ok && response.headers.get('Content-Type')?.startsWith('image/')
        ? response.blob() : undefined).catch(() => undefined);
    early.set(url.href, task);
    if (!await task) break;
  }
}

export function takeMarketImage(url: URL) {
  claimed = true;
  const task = early.get(url.href);
  early.delete(url.href);
  return task;
}
