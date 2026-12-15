import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountGameMusic } from '../src/visual-v2/game-music.ts';

function installContext(t, AudioContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const window = new EventTarget();
  const globals = { window, AudioContext };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  window.AudioContext = AudioContext;
}

test('pause and continue wait for the in-flight audio context transition', async t => {
  const pending = [];
  class AudioContext {
    state = 'suspended';
    createGain() {
      return { gain: { value: 1 }, connect: node => node };
    }
    transition(state) {
      return new Promise(resolve => pending.push({ state, finish: () => {
        this.state = state;
        this.onstatechange();
        resolve();
      } }));
    }
    resume() { return this.transition('running'); }
    suspend() { return this.transition('suspended'); }
  }
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
  installContext(t, AudioContext);

  const music = mountGameMusic();
  music.prepare(296);
  assert.deepEqual(pending.map(op => op.state), ['running']);
  music.playAt(296);
  music.pause();
  assert.deepEqual(pending.map(op => op.state), ['running']);

  pending.shift().finish();
  await Promise.resolve();
  assert.deepEqual(pending.map(op => op.state), ['suspended']);
  music.playAt(296);
  assert.deepEqual(pending.map(op => op.state), ['suspended']);

  pending.shift().finish();
  await Promise.resolve();
  assert.deepEqual(pending.map(op => op.state), ['running']);
  pending.shift().finish();
  await Promise.resolve();
  assert.deepEqual(pending, []);
});

test('night survives a stalled cue and the entire score loops offline', async t => {
  const starts = [], requests = new Map();
  let ctx, wall = 0;
  class AudioContext {
    state = 'running';
    currentTime = 0;
    constructor() { ctx = this; }
    createGain() { return { gain: { value: 1 }, connect: node => node }; }
    async decodeAudioData(bytes) {
      return { duration: 15.4, id: new Uint8Array(structuredClone(bytes, { transfer: [bytes] }))[0] };
    }
    createBufferSource() {
      return { connect() {}, start(at, offset, duration) {
        starts.push({ id: this.buffer.id, at, offset, duration });
      } };
    }
  }
  installContext(t, AudioContext);
  t.mock.method(performance, 'now', () => wall);
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (url, {signal}) => {
    const [, phase, piece] = url.match(/(day|evening|night)-(\d+)\.ogg/);
    const id = {day:0, evening:9, night:12}[phase] + Number(piece);
    requests.set(id, (requests.get(id) ?? 0) + 1);
    if (id === 14 && requests.get(id) === 1) {
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    }
    return {ok:true, arrayBuffer: async () => Uint8Array.of(id).buffer};
  });
  const music = mountGameMusic();
  music.setSound(0);
  music.prepare(195);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  assert(requests.has(15), 'next piece can load before a stalled one');
  for (let second = 0; second <= 600; second++) {
    wall = second * 1000;
    ctx.currentTime = second;
    if (second) t.mock.timers.tick(1000);
    await settle();
    music.playAt((195 + second) % 300);
    await settle();
  }
  assert.equal(requests.get(14), 2);
  assert.equal(requests.size, 20);
  assert.equal([...requests.values()].reduce((a,b) => a+b), 21, 'no downloads on repeat');
  assert.equal(starts.length, 42);
  for (const [i, cue] of starts.entries()) {
    assert.equal(cue.id, (13 + i) % 20);
    assert.equal(cue.at, i * 15);
    assert.equal(cue.duration, 15);
    assert(Math.abs(cue.offset - .2) < 1 / 48000);
  }
});
