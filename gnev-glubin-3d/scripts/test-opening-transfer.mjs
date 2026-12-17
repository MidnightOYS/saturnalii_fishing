import assert from 'node:assert/strict';
import test from 'node:test';
import { transferWatch } from '../src/visual-v2/opening-transfer.ts';

const MiB = 1024 * 1024;

test('one byte every five seconds cannot keep an opening movie pending', () => {
  const check = transferWatch();
  for (let t = 1; t < 12; t++) assert.equal(check(t * 1000, Math.floor(t / 5), 18 * MiB), undefined);
  assert.equal(check(12000, 2, 18 * MiB), 'slow');
});

test('silence also times out mid-file, even if a different movie is making progress', () => {
  const film = transferWatch(), menu = transferWatch();
  assert.equal(film(12000, 2 * MiB, 18 * MiB), undefined);
  assert.equal(film(33000, 2 * MiB, 18 * MiB), undefined);
  assert.equal(menu(33000, 4 * MiB, 20 * MiB), undefined);
  assert.equal(film(34000, 2 * MiB, 18 * MiB), 'stalled');
  assert.equal(transferWatch()(22000, 0, MiB), 'stalled');
});

test('a steady download is not penalised for its duration or a small final chunk', () => {
  const check = transferWatch();
  for (let i = 1; i <= 30; i++) assert.equal(check(i * 12000, i * MiB, 30 * MiB + 15000), undefined);
  assert.equal(check(372000, 30 * MiB + 9000, 30 * MiB + 15000), undefined);
});
