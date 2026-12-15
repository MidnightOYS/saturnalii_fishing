'use strict';

const SAVE_KEY = 'gd.visual-v2.ithaca-shop.v1';
const STARTER_SAVE = {
  version: 1,
  basket: 'wicker',
  coins: 0,
  instrument: 'wooden-harp',
  activeBait: 'bait-worm',
  nextId: 1,
  moonSecured: false,
  ownsCloak: false,
  items: [{ id: 1, kind: 'bait-worm', x: 0, y: 4, turns: 0, count: 1 }],
};

/** Seed only a fresh isolated test context; a legitimate save survives reloads. */
async function seedSaveOnFirstLoad(target, overrides = {}) {
  await target.addInitScript(({ key, save }) => {
    if (window !== window.top) return;
    try {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(save));
    } catch { /* Opaque-origin child frames do not need the host test save. */ }
  }, { key: SAVE_KEY, save: { ...STARTER_SAVE, ...overrides } });
}

async function continueGame(page) {
  const continueButton = page.frameLocator('iframe[title="Главное меню"]').locator('#continue');
  await continueButton.waitFor({ state: 'visible', timeout: 60_000 });
  await continueButton.click();
  await page.waitForFunction(() => {
    const map = document.querySelector('main');
    const transition = document.querySelector('#scene-transition');
    const pause = document.querySelector('#harbor-menu');
    return !!map && !map.inert && (!transition || transition.hidden) && !!pause && !pause.hidden;
  }, null, { timeout: 60_000 });
}

async function gotoGame(page, url, options) {
  await page.goto(url, options);
  await continueGame(page);
}

async function reloadGame(page, options) {
  await page.reload(options);
  await continueGame(page);
}

module.exports = { seedSaveOnFirstLoad, continueGame, gotoGame, reloadGame };
