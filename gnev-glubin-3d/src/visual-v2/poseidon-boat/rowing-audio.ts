const strokeUrls = [
  new URL('./assets/rowing-stroke-1.wav', import.meta.url),
  new URL('./assets/rowing-stroke-2.wav', import.meta.url),
  new URL('./assets/rowing-stroke-3.wav', import.meta.url),
];

export function createRowingAudio(context: AudioContext, output: AudioNode = context.destination) {
  let buffers: AudioBuffer[] = [];
  let loading: Promise<void> | undefined;
  let previous: AudioBuffer | undefined;

  function load() {
    loading ??= Promise.all(strokeUrls.map(async url => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load ${url.pathname} (${response.status})`);
      return context.decodeAudioData(await response.arrayBuffer());
    })).then(decoded => { buffers = decoded; }).catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
    return loading;
  }

  function playOarStroke(speed: number) {
    if (context.state !== 'running' || globalThis.document?.hidden) return;
    const choices = buffers.filter(buffer => buffer !== previous);
    const buffer = choices[Math.floor(Math.random() * choices.length)];
    if (!buffer) return;
    previous = buffer;

    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 0.95 + Math.random() * 0.1;
    gain.gain.value = 0.22 + 0.22 * Math.min(speed / 145, 1);
    source.connect(gain).connect(output);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  return { load, playOarStroke };
}
