// Each silent fMP4 is one 720-frame shot, with an independent keyframe at its start.
(() => {
  'use strict';
  const active = new WeakMap();
  const period = 12;

  window.playTeamCove = function playTeamCove(video, blob) {
    active.get(video)?.();
    const listeners = new AbortController();
    const { signal } = listeners;
    let url;
    video.muted = video.playsInline = video.autoplay = true;
    video.loop = false;

    function attach(source) {
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(source);
      video.src = url;
    }

    function stop() {
      if (active.get(video) !== stop) return;
      active.delete(video);
      listeners.abort();
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (url) URL.revokeObjectURL(url);
    }
    active.set(video, stop);

    function fallback() {
      if (signal.aborted) return;
      listeners.abort();
      video.loop = true;
      attach(blob);
    }

    async function stream() {
      if (!window.MediaSource) return fallback();
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (signal.aborted) return;
      // Inspect only the MP4 header. Both masters have a single moof + mdat.
      const header = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
      const config = header.indexOf('avcC');
      const start = header.indexOf('moof') - 4;
      if (config < 0 || start < config + 8) return fallback();
      const codec = Array.from(bytes.subarray(config + 5, config + 8),
        value => value.toString(16).padStart(2, '0')).join('');
      const type = 'video/mp4; codecs="avc1.' + codec + '"';
      if (!MediaSource.isTypeSupported(type)) return fallback();
      const source = new MediaSource();
      const loop = bytes.subarray(start);
      video.addEventListener('error', fallback, { signal });
      source.addEventListener('sourceopen', () => {
        try {
          const track = source.addSourceBuffer(type);
          let next = 0;
          let ahead = 17;
          // On 4K drop the previous 30 MB group early. Removing part of a GOP
          // can remove every frame up to the following keyframe, so trim whole
          // cycles only, once playback is safely inside the next one.
          const retain = loop.length > 20000000 ? 13 : 25;
          function feed() {
            if (source.readyState !== 'open' || track.updating) return;
            const now = video.currentTime;
            try {
              const ranges = track.buffered;
              if (ranges.length && now - ranges.start(0) > retain) {
                track.remove(0, Math.floor((now - 1) / period) * period - .1);
              } else if (next < now + ahead) {
                track.timestampOffset = next;
                track.appendBuffer(loop);
                next += period;
              }
            } catch (error) {
              if (error.name === 'QuotaExceededError' && ahead > 4 && next > now + 4) {
                ahead = 4;
              } else fallback();
            }
          }
          track.addEventListener('error', fallback, { signal });
          track.addEventListener('updateend', feed, { signal });
          video.addEventListener('timeupdate', feed, { signal });
          track.appendBuffer(bytes.subarray(0, start));
        } catch { fallback(); }
      }, { once: true, signal });
      attach(source);
    }
    stream().catch(fallback);
    return stop;
  };
})();
