import test from 'node:test';
import assert from 'node:assert/strict';
import { voyageStorageKey } from '../src/visual-v2/fishing/voyage-storage.ts';

const inventory = 'gd.visual-v2.ithaca-shop.v1';
const movie = 'ithaca.shore-house.film.v1';

test('ordinary and unrecognised links keep the original save and film history', () => {
  for (const search of ['', '?source=group', '?event=', '?event=basket-10', '?event=unknown']) {
    for (const key of [inventory, movie]) assert.equal(voyageStorageKey(key, search), key);
  }
});

test('one stable basket contest slot across reloads, independent of tracking parameters', () => {
  const keys = [inventory, movie].map(key => voyageStorageKey(key, '?event=basket-1'));
  assert.equal(new Set([inventory, movie, ...keys]).size, 4);
  for (const [i, key] of [inventory, movie].entries()) {
    assert.equal(voyageStorageKey(key, '?source=group&event=basket-1&ref=post'), keys[i]);
    assert(!keys[i].startsWith(key + '.recovery.'));
  }
});
