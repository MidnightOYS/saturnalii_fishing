// Keep only complete, playable copies. A different edit of one video must not
// invalidate the other or depend on the HTTP cache size of a particular browser.
declare const __ITHACA_MOVIES__: Record<string, { bytes: number; version: string }>;

export function openingFile(file: string) {
  const { bytes, version } = __ITHACA_MOVIES__[file];
  return { path: file + '?v=' + version, bytes };
}

type FileInfo = ReturnType<typeof openingFile>;
const bucket = 'ithaca-opening-v1';

async function read(file: FileInfo) {
  const cache = await caches.open(bucket);
  const response = await cache.match(file.path);
  if (!response) return;
  const blob = await response.blob();
  if (blob.size === file.bytes && blob.type === 'video/mp4') return blob;
  await cache.delete(file.path);
}

// An unavailable or stuck browser store should never hold the loading screen.
export async function savedMovie(file: FileInfo) {
  let timer: number | undefined;
  try {
    if (!isSecureContext || !('caches' in window)) return;
    return await Promise.race([
      read(file),
      new Promise<undefined>(resolve => { timer = window.setTimeout(resolve, 900); }),
    ]);
  } catch { return; }
  finally { clearTimeout(timer); }
}

export async function storeMovie(file: FileInfo, blob: Blob) {
  try {
    if (!isSecureContext || !('caches' in window) || blob.size !== file.bytes) return;
    const cache = await caches.open(bucket);
    const url = new URL(file.path, document.baseURI);
    // Snapshot the keys before writing. Leave all other films and profiles alone.
    const previous = await cache.keys(url, { ignoreSearch: true });
    await cache.put(url, new Response(blob, {headers: {'Content-Type': 'video/mp4'}}));
    for (const old of previous) {
      if (old.url !== url.href) await cache.delete(old);
    }
  } catch { /* No quota or storage disabled. Playback does not need a cache. */ }
}

export async function forgetMovie(file: FileInfo) {
  try { await (await caches.open(bucket)).delete(file.path); }
  catch { /* The network copy can still replace it. */ }
}
