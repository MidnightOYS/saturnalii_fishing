import { voyageStorageKey } from './voyage-storage';
import { pageGraphics } from '../graphics';
import { openingFile, savedMovie, storeMovie, forgetMovie } from '../opening-cache';

// The fishing iframe has an opaque origin. Only the host can remember a
// completed viewing. The old prototype's separate "preview" flag is ignored.
const seenKey = voyageStorageKey('ithaca.shore-house.film.v1');
let seen = false;
let pending: Promise<Blob | undefined> | undefined;
let selected: ReturnType<typeof openingFile> | undefined;

function file() {
  const compact = pageGraphics().slow || innerHeight * devicePixelRatio <= 720 ||
    (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4);
  return selected ??= openingFile('visual-v2/acoustic-fishing/signal-v3-' + (compact ? 720 : 1080) + '.mp4');
}

function watched() {
  try { seen ||= localStorage.getItem(seenKey) === 'seen'; } catch { /* Session only. */ }
  return seen;
}

async function download(reload: boolean) {
  const item = file();
  if (!reload) {
    const saved = await savedMovie(item);
    if (saved) return saved;
  }
  const response = await fetch(item.path, {
    priority: 'low', cache: reload ? 'reload' : 'default', signal: AbortSignal.timeout(60000),
  });
  if (response.status !== 200) throw Error('HTTP ' + response.status);
  const clip = await response.blob();
  if (clip.size !== item.bytes) throw Error('Incomplete shore movie');
  void storeMovie(item, clip);
  return clip;
}

// Optional third download during Priliv. It never gates menu readiness or
// starts another decoder alongside the two opening movies.
export function prepareShoreFilm(reload = false): Promise<Blob | undefined> {
  if (watched()) return Promise.resolve(undefined);
  if (!pending) {
    pending = download(reload).catch(async () => {
      if (!reload) return download(true);
    }).catch(() => undefined).then(clip => {
      if (!clip) pending = undefined;
      return clip;
    });
  }
  return pending;
}

export function forgetShoreFilm(completed: boolean) {
  pending = undefined;
  if (completed) {
    seen = true;
    try { localStorage.setItem(seenKey, 'seen'); } catch { /* Session only. */ }
  }
  void forgetMovie(file());
}
