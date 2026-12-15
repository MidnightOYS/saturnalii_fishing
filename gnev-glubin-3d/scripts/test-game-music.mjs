import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountGameMusic } from '../src/visual-v2/game-music.ts';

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
  const window = new EventTarget();
  const globals = { window, AudioContext };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  window.AudioContext = AudioContext;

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
