/** One loop shared by the map, the fishing deck and the shop. */
export function mountGameMusic(track: HTMLAudioElement) {
  let clock: number | null = null;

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
      track.volume = level / 100;
      track.muted = level === 0;
    },
  };
}
