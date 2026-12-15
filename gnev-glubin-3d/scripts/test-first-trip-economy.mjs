import assert from 'node:assert/strict';
import test from 'node:test';
import '../visual-v2-public/visual-v2/ithaca-shop/trade.js';

const trade = globalThis.VisualV2IthacaInventory;
const worm = 'bait-worm';
const giftRun = (coins = 0, kind) => {
  const run = trade.createRun();
  trade.restore(run, {
    version: 1, coins, basket: 'wicker', nextId: 1, activeBait: worm,
    items: kind ? [{ id: 1, kind, x: 0, y: 0, turns: 0, count: 1 }] : [],
  });
  return run;
};

test('The last drachma is preserved. Fish, bait, a loose catch or enough money exclude the gift', () => {
  for (const coins of [0, 1]) {
    const run = giftRun(coins);
    const gift = run.takeFreeWorm();
    assert.equal(gift.count, 1);
    assert.equal(run.coins, coins);
    assert.equal(run.takeFreeWorm(), null);
    const reloaded = trade.createRun();
    trade.restore(reloaded, JSON.parse(JSON.stringify(trade.snapshot(run))));
    assert.equal(reloaded.sell(reloaded.items[0]), 0);
    reloaded.select(gift.id);
    reloaded.discard();
    assert.equal(reloaded.items.length, 1);
    assert.equal(reloaded.coins, coins);
  }
  assert.equal(giftRun(2).takeFreeWorm(), null);
  for (const kind of [worm, 'bait-fly', 'bait-lure', 'red-mullet']) {
    assert.equal(giftRun(0, kind).takeFreeWorm(), null);
  }
  const loose = giftRun(0, 'red-mullet');
  loose.fallen.push(loose.items.pop());
  assert.equal(loose.takeFreeWorm(), null);
});

test('Five common fish pay for the harp and one more worm', () => {
  const run = giftRun();
  for (const kind of ['red-mullet', 'brown-meagre', 'pilotfish', 'tub-gurnard', 'john-dory']) {
    const item = run.item(kind, 0, 0);
    run.items.push(item);
    assert(run.sell(item) > 0);
  }
  assert.equal(run.coins, 62);
  assert(run.buyHarp());
  assert.equal(run.coins, 2);
  assert.equal(run.takeFreeWorm(), null);
  assert(run.takeOffer(worm));
  assert(run.buyAt(0, 0, [0, 0]));
  assert.equal(run.coins, 0);
  assert.equal(run.instrument, 'golden-harp');
  assert.equal(run.items[0].count, 1);
  assert.equal(run.salePrice(run.items[0]), 1);
});

test('Argos: purchase once, then change the outfit for free across visits and old saves', () => {
  const run = giftRun(35, worm);
  assert.equal(run.buyCloak(), false);
  assert.equal(run.toggleCloak(), false);
  assert.equal(run.coins, 35);
  run.coins = 36;
  assert(run.buyCloak());
  assert.equal(run.coins, 0);
  assert(run.ownsCloak && run.cloakEquipped);
  assert(run.toggleCloak());
  const saved = JSON.parse(JSON.stringify(trade.snapshot(run)));
  assert.equal(saved.cloakEquipped, false);
  const visit = giftRun();
  trade.restore(visit, saved);
  assert(visit.ownsCloak && !visit.cloakEquipped);
  assert(visit.toggleCloak());
  assert(visit.cloakEquipped);
  assert.equal(visit.coins, 0);
  visit.coins = 72;
  assert.equal(visit.buyCloak(), false);
  assert.equal(visit.coins, 72);
  delete saved.cloakEquipped;
  trade.restore(visit, saved);
  assert(visit.cloakEquipped);
  trade.restore(visit, { ...saved, ownsCloak:false, cloakEquipped:true });
  assert.equal(visit.cloakEquipped, false);
});
