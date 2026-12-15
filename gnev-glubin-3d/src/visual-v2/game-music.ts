/** One loop shared by the map, the fishing deck and the shop. */
export function mountGameMusic(track: HTMLAudioElement) {
  let clock: number | null = null;
  let volume = track.volume;
  let reeling = false;
  let duckGain = 1;
  let fadeFrame = 0;

  function fadeMusic(target: number, duration: number) {
    cancelAnimationFrame(fadeFrame);
    if (duckGain === target) return;
    const from = duckGain;
    const start = performance.now();
    function step(now: number) {
      const progress = Math.max(0, Math.min(1, (now - start) / duration));
      duckGain = progress < 1 ? from + (target - from) * progress : target;
      track.volume = volume * duckGain;
      if (progress < 1) fadeFrame = requestAnimationFrame(step);
    }
    fadeFrame = requestAnimationFrame(step);
  }

  function align() {
    if (clock === null) return;
    const position = track.duration ? clock % track.duration : clock;
    // Allow normal decoder latency. Never seek on each animation frame.
    const drift = Math.abs(track.currentTime - position);
    if (drift > .25 && (!track.duration || track.duration - drift > .25)) track.currentTime = position;
  }
  function cancelRetry() {
    window.removeEventListener('keydown', play, true);
    window.removeEventListener('pointerdown', play, true);
  }
  function play() {
    cancelRetry();
    if (clock === null) return;
    align();
    void track.play().catch(error => {
      if (error.name === 'NotAllowedError' && clock !== null) {
        window.addEventListener('keydown', play, true);
        window.addEventListener('pointerdown', play, true);
      } else if (error.name !== 'AbortError') {
        console.warn('Музыка игры', error);
      }
    });
  }
  // Loading, buffering or a blocked autoplay may have delayed playback.
  track.addEventListener('playing', align);

  return {
    playAt(seconds: number) {
      const previous = clock;
      clock = seconds;
      if (previous === null) play();
      // The clock can jump to night or reset after death.
      else if (seconds < previous || seconds - previous > .25) align();
    },
    stop() {
      if (clock === null) return;
      cancelRetry();
      track.pause();
      // The decoder can run ahead while a long frame delays the pause key.
      // Freeze on the same game time that the checkpoint will restore.
      align();
      clock = null;
    },
    setVolume(level: number) {
      volume = level / 100;
      track.volume = volume * duckGain;
      track.muted = level === 0;
    },
    setReeling(active: boolean) {
      if (active === reeling) return;
      reeling = active;
      if (!active) fadeMusic(1, 320);
      else if (Math.random() < 1 / 3) fadeMusic(.4, 220);
    },
  };
}
