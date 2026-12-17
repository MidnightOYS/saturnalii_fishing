(() => {
  'use strict';

  if (window.parent === window) return;

  let api = null;
  let port = null;
  let readySent = false;
  let isOpen = false;
  let hasDied = false;
  let deckOar = null;
  let lastSnapshot = '';

  function send(message) {
    try {
      if (port) port.postMessage(message);
      else window.parent.postMessage(message, '*');
    } catch { /* The host may have navigated while the fishing scene was open. */ }
  }

  function status() {
    try { return api?.status?.() ?? null; } catch { return null; }
  }

  function emitDeath() {
    if (hasDied) return;
    hasDied = true;
    isOpen = false;
    send({ type: 'died' });
  }

  function emitStatus(force = false) {
    if (hasDied) return;
    const current = status();
    if (!current) return;
    if (current.dead) {
      emitDeath();
      return;
    }
    deckOar?.classList.toggle('oar-return-hint', !!current.oarReturnHint);
    const message = {
      type: 'state',
      state: current.state ?? null,
      phase: current.phase ?? null,
      finished: !!current.finished,
      bag: !!current.bag,
      currentFish: current.currentFish ?? null,
      chartId: current.chartId ?? null,
      firstCasts: current.firstCasts,
      nightSeen: current.nightSeen,
      caught: current.caught ?? 0,
      repelled: current.repelled ?? 0,
    };
    const fingerprint = JSON.stringify(message);
    if (force || fingerprint !== lastSnapshot) {
      lastSnapshot = fingerprint;
      send(message);
    }
  }

  function ensureApi() {
    if (api || !window.IthacaLocation || typeof window.IthacaLocation.open !== 'function' ||
        typeof window.IthacaLocation.status !== 'function') return !!api;
    api = window.IthacaLocation;
    if (!readySent) {
      readySent = true;
      send({ type: 'gd:acoustic-fishing:ready' });
      emitStatus(true);
      window.setInterval(() => { if (isOpen) emitStatus(); }, 180);
    }
    return true;
  }

  function normalizeOpen(data) {
    return {
      state: data.state,
      settings: data.settings,
      phase: data.phase,
      location: data.location,
      time: data.time,
      intent: data.intent ?? data.mode ?? 'cast',
      track: data.track ?? data.chartId ?? '',
      chartId: data.chartId,
    };
  }

  function bindOarExit() {
    // Reuse the moving, clipped hit target and the scene's existing hover and press sounds.
    const oar = document.getElementById('oar-target');
    if (!oar) return;
    deckOar = oar;
    oar.removeAttribute('aria-hidden');
    oar.setAttribute('role', 'button');
    oar.setAttribute('aria-label', 'Весло — вернуться на карту');
    oar.tabIndex = 0;
    const painting = oar.nextElementSibling;
    const wood = painting?.querySelector('img');
    if (wood && !painting.querySelector('.oar-return-glint')) {
      const glint = new Image();
      glint.alt = '';
      glint.className = 'oar-return-glint';
      glint.src = wood.currentSrc || wood.src;
      painting.append(glint);
    }
    oar.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.code !== 'Space') return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) oar.click();
    });
    oar.addEventListener('click', event => {
      if (isOpen && !oar.inert && event.button === 0 && !window.GDFishingScene.paused) handleClose();
    });
  }

  function handleOpen(data) {
    if (isOpen || hasDied) return;
    if (!ensureApi()) {
      send({ type: 'open-blocked', reason: 'Лодочная сцена ещё не готова.' });
      return;
    }
    const payload = normalizeOpen(data);
    if (payload.settings && typeof payload.settings === 'object') {
      window.GDFishingScene = window.GDFishingScene || {};
      window.GDFishingScene.settings = payload.settings;
    }
    let result;
    try { result = api.open(payload); }
    catch (error) {
      send({ type: 'open-blocked', reason: error instanceof Error ? error.message : 'Не удалось открыть рыбалку.' });
      return;
    }
    Promise.resolve(result).then(value => {
      if (value === false || value?.ok === false) {
        send({ type: 'open-blocked', reason: value?.reason ?? 'Рыбалка сейчас недоступна.' });
        return;
      }
      isOpen = true;
      if (payload.intent === 'deck') bindOarExit();
      emitStatus(true);
    }).catch(error => send({ type: 'open-blocked', reason: error instanceof Error ? error.message : 'Не удалось открыть рыбалку.' }));
  }

  function handleClose() {
    if (hasDied || window.GDFishingScene.screening) return;
    if (!ensureApi()) {
      send({ type: 'close-blocked', reason: 'Лодочная сцена ещё не готова.' });
      return;
    }
    let result;
    try { result = api.requestClose?.(); }
    catch (error) {
      send({ type: 'close-blocked', reason: error instanceof Error ? error.message : 'Не удалось сохранить улов.' });
      return;
    }
    Promise.resolve(result).then(value => {
      if (hasDied || value?.dead) {
        emitDeath();
        return;
      }
      if (value === false || value?.ok === false || !value) {
        send({ type: 'close-blocked', reason: value?.reason ?? 'Сначала завершите укладку улова.' });
        emitStatus(true);
        return;
      }
      isOpen = false;
      const current = status();
      const finalState = value.state ?? current?.state ?? null;
      send({ type: 'closed', state: finalState, firstCasts: current?.firstCasts,
        nightSeen: current?.nightSeen, phase: value.phase ?? null, finished: !!value.finished });
      emitStatus(true);
    }).catch(error => send({ type: 'close-blocked', reason: error instanceof Error ? error.message : 'Не удалось сохранить улов.' }));
  }

  window.GDFishingScene = {
    leave: handleClose, died: emitDeath,
    abyssFilm() {
      this.screening = true;
      send({ type: 'abyss-film' });
    },
    shoreFilm(event) {
      this.screening = event === 'start';
      send({ type: 'shore-film', event });
    },
    publish() { if (isOpen) emitStatus(); },
  };

  function receive(data) {
    if (!data || typeof data !== 'object') return;
    const type = data.type;
    if (type === 'controls' && data.value) {
      const wasPaused = window.GDFishingScene.paused;
      const { sound, music, paused } = data.value;
      Object.assign(window.GDFishingScene, { sound, music, paused });
      if (wasPaused !== paused && isOpen) api?.setPaused(paused);
      return;
    }
    if (type === 'gd:acoustic-fishing:connect') {
      const nextPort = data.port ?? null;
      if (nextPort && typeof nextPort.postMessage === 'function') {
        port = nextPort;
        port.onmessage = event => receive(event.data);
        port.start?.();
        send({ type: 'connected' });
      }
      return;
    }
    if (type === 'gd:acoustic-fishing:open' || type === 'open' || type === 'gd:acoustic-fishing:connect-open') {
      handleOpen(data);
      return;
    }
    if (type === 'gd:acoustic-fishing:request-close' || type === 'request-close') {
      handleClose();
      return;
    }
    if (type === 'shore-viewport') {
      document.getElementById('shore-house-film')?.toggleAttribute('data-windowed', data.windowed === true);
      return;
    }
    if (type === 'shore-clip' && data.clip instanceof Blob) {
      api?.prepareShoreFilm?.(data.clip);
      return;
    }
    if (type === 'argos-cloak-art' && isOpen && data.art instanceof Blob) {
      void api.setArgosCloakArt?.(data.art).catch(error => console.warn('Не отрисовался плащ Аргоса.', error));
      return;
    }
    if (type === 'time' && isOpen) api.setTime?.(data.time);
  }

  window.addEventListener('message', event => {
    if (event.source !== window.parent) return;
    if (event.ports?.[0] && event.data?.type === 'gd:acoustic-fishing:connect') {
      port = event.ports[0];
      port.onmessage = message => receive(message.data);
      port.start?.();
      send({ type: 'connected' });
      return;
    }
    receive(event.data);
  });

  document.addEventListener('keydown', event => {
    if (window.GDFishingScene.screening) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    if (event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.code !== 'Escape' && event.code !== 'KeyP') return;
    const current = status();
    if (!isOpen || !current) return;

    const study = document.querySelector('#rhythm-test[open]');
    if (study && study.contains(event.target)) {
      study.open = false;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.code === 'Escape' && (current.bag || current.basketVisible || document.pointerLockElement)) return;
    if (current.endVisible && !current.finished) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    send({ type: 'pause-menu' });
  }, true);

  function waitForApi() {
    if (ensureApi()) return;
    let attempts = 0;
    const poll = window.setInterval(() => {
      attempts++;
      if (ensureApi() || attempts >= 600) {
        window.clearInterval(poll);
        if (!readySent) send({ type: 'open-blocked', reason: 'Лодочная сцена не запустилась.' });
      }
    }, 50);
  }

  if (document.readyState === 'complete') waitForApi();
  else window.addEventListener('load', waitForApi, { once: true });
})();
