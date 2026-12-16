'use strict';

/** Injects the host bridge into the original acoustic page's private control closure. */
module.exports = function patchScene(edit) {
  if (typeof edit !== 'function') throw new TypeError('patchScene expects an edit(marker, replacement) function.');

  // Keep the camera inside the panorama as the player aims closer to the boat.
  edit('  bowAimBounds() {', '  bowAimBounds(zoom = this.bowZoom) {');
  edit('const halfW = this.frameWidth / (2 * this.bowZoom), halfH = 450 / this.bowZoom;',
    'const halfW = this.frameWidth / (2 * zoom), halfH = 450 / zoom;');
  edit('    this.zoom = ithacaMix(1, ithacaMix(1.13, this.bowZoom, weapon), k);\n    const aim = this.bowAimBounds();',
    `    const bowZoom = ithacaMix(this.bowZoom, 1.5, Math.max(0, this.pitch));
    this.zoom = ithacaMix(1, ithacaMix(1.13, bowZoom, weapon), k);
    const aim = this.bowAimBounds(bowZoom);`);
  edit('this.horizon + 230, top + h - halfH', 'this.horizon + 340, top + h - halfH');

  // Scale canvas backing stores only. Input, fishing positions and timers stay in design units.
  edit('const w = Math.max(2, Math.min(2560, Math.round(box.width * Math.min(devicePixelRatio, 2))));',
    `const budget = Number(new URLSearchParams(location.search).get("render-height"));
    const limit = [1080, 1440, 2160].includes(budget) ? budget : 2160;
    const density = Math.min(devicePixelRatio || 1, limit / Math.max(1, box.height));
    const w = Math.max(2, Math.min(2560, Math.round(box.width * Math.min(density, 2))));`);
  edit('Math.min(artwork.nativeStageWidth, Math.round(box.width * devicePixelRatio))',
    'Math.min(artwork.nativeStageWidth, Math.round(box.width * density))');
  edit('Math.min(3840, Math.round(byId("sea-window").clientWidth * devicePixelRatio))',
    'Math.min(3840, Math.round(byId("sea-window").clientWidth * density))');
  edit('if (bay) bay.resize(box.width * devicePixelRatio / 1600);',
    'if (bay) bay.resize(box.width * density / 1600);');

  // The water reuses its last frame while paused or still. Keep its pixels
  // when the browser recomposites the zoomed scene.
  edit('this.canvas.getContext("webgl", {alpha:false, antialias:false, depth:false, stencil:false})',
    'this.canvas.getContext("webgl", {alpha:true, antialias:false, depth:false, stencil:false, preserveDrawingBuffer:true})');
  edit('      this.uniforms = Object.fromEntries(["view","shore","light","flowTime"].map(k => [k,gl.getUniformLocation(program,k)]));',
    `      if (gl.getError() !== gl.NO_ERROR) { this.useCanvas2D(); return; }
      this.uniforms = Object.fromEntries(["view","shore","light","flowTime"].map(k => [k,gl.getUniformLocation(program,k)]));`);
  edit('  useCanvas2D() {\n    this.gl = null;',
    '  useCanvas2D() {\n    if (this.fallback) return;\n    this.gl = null;');
  edit('  draw(view, shore, lighting, time) {',
    '  draw(view, shore, lighting, time, casting = false) {');
  edit('    this.water.draw([left,top,width,900/c.zoom],this.shore,lighting,this.elapsedFlow);',
    '    this.water.draw([left,top,width,900/c.zoom],this.shore,lighting,this.elapsedFlow,c.run.phase === "cast");');
  edit('    if (this.last && state.every((v,i) => v === this.last[i])) return;\n    this.last = state;',
    `    if (this.last && state.every((v,i) => v === this.last[i])) return;
    const viewChanged = !this.last || view.some((value, i) => value !== this.last[i]);
    this.last = state;`);
  edit('    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);',
    `    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // Check during a cast even before the camera starts moving.
    if (gl.isContextLost() || ((casting || viewChanged) && gl.getError() !== gl.NO_ERROR)) {
      this.useCanvas2D();
      this.draw(view, shore, lighting, time);
    }`);

  // The host can provide the first daytime deck before the night illustrations.
  edit('if ([...stage.querySelectorAll("img")].some(img => !img.naturalWidth))',
    'if ([...stage.querySelectorAll("img:not([data-night-slot])")].some(img => !img.naturalWidth))');
  edit('const bow = new BoatBow(painting, actors), bowArt = new IthacaNightBow(document);',
    `const bow = new BoatBow(painting, actors);
  let bowArt = new IthacaNightBow(document);
  let pendingScale;
  if (bowArt.art?.hasAttribute("data-night-slot")) {
    window.addEventListener("night-art-ready", () => {
      // Recompute atlas coordinates from the real image dimensions.
      bowArt = new IthacaNightBow(document);
      if (pendingScale) bowArt.prepareTextures(pendingScale);
    }, {once:true});
  }`);
  edit('prepareBowTextures(scale) { bowArt.prepareTextures(scale); }',
    `prepareBowTextures(scale) {
      pendingScale = scale;
      if (bowArt.art?.naturalWidth) bowArt.prepareTextures(scale);
    }`);

  // Composite the cloak once, then animate and light the dressed tile exactly
  // like the original painting. The bare dog keeps its existing canvas.
  edit('  function drawArgos(ctx, time) {\n    if (time === 0) { drawTile(ctx, dog); return; }',
    `  let dressedDog;
  async function setArgosCloakArt(blob) {
    if (dressedDog) return;
    const overlay = await createImageBitmap(blob);
    try {
      const {x, y, canvas: original} = dog;
      if (overlay.width !== original.width || overlay.height !== original.height) {
        throw new Error("Размер плаща не совпадает с рисунком Аргоса.");
      }
      const canvas = original.cloneNode();
      const pen = canvas.getContext("2d");
      pen.drawImage(original, 0, 0);
      pen.translate(-x, -y);
      pen.clip(rail);
      pen.drawImage(overlay, x, y);
      dressedDog = {canvas, x, y};
    } finally { overlay.close(); }
  }

  function drawArgos(ctx, time) {
    const tile = run.cloakEquipped && dressedDog ? dressedDog : dog;
    if (time === 0) { drawTile(ctx, tile); return; }`);
  edit('    drawPaintedBands(ctx, dog, 16,', '    drawPaintedBands(ctx, tile, 16,');
  edit('  return {\n    nativeStageWidth: Math.round(1600 / scale),',
    '  return {\n    setArgosCloakArt,\n    nativeStageWidth: Math.round(1600 / scale),');

  // Run once before the first render, outside gameplay and its clocks.
  edit('  if (set) controls.prepareNightView(bowView);',
    `  if (set && byId("night-bow-art")?.naturalWidth) controls.prepareNightView(bowView);
  if (set) {
    // Keep the coast composited as the view zooms in. Warm both source
    // images on the existing foreground while the transition covers it.
    camera.plates.style.willChange = "transform";
    const pen = actors.overlay;
    for (const sprite of [byId("cast-pole"), actors.assets["rod-hand"]]) {
      if (!sprite?.naturalWidth) continue;
      pen.drawImage(sprite, 0, 0, sprite.naturalWidth / 2, sprite.naturalHeight / 2);
    }
    pen.clearRect(0, 0, pen.canvas.width, pen.canvas.height);
  }`);

  // The standalone deck embeds a second copy of the old trade table.
  edit(' "ocean-sunfish":40,', '');
  // A landed moon fish is a story flag in either bay, never a basket item.
  // Practice and failed fights are handled by resolveFight before land().
  edit('  get pinnedCatch() {',
    `  land() {
    if (this.fish !== "ocean-sunfish") return super.land();
    this.fish = null;
    this.enter("idle");
    if (this.moonSecured) return;
    this.moonSecured = true;
    this.caught++;
    this.inventoryVersion++;
    window.GDFishingScene?.publish?.();
  }

  get pinnedCatch() {
    if (this.moonSecured && this.rhythmFishAt(this.rhythmIndex) === "ocean-sunfish") return false;`);
  edit('kind !== "ocean-sunfish" || this.isNight()',
    'kind !== "ocean-sunfish" || (!this.moonSecured && this.isNight())');
  // Studio basket autofill must not manufacture a quest item either.
  edit('for (const {kind} of IthacaCatches) for (let turns=0; turns<4; turns++) {',
    'for (const {kind} of IthacaCatches) if (kind !== "ocean-sunfish") for (let turns=0; turns<4; turns++) {');
  edit('      if (item.kind === "ocean-sunfish") this.moonSecured = true;\n', '');
  edit('        if (this.phase === "catch" && item.kind === "ocean-sunfish") this.moonSecured = true;\n', '');

  // A shop gift lasts until the next cast. The basket cannot discard it on the boat.
  edit('  discard() {\n    const item = this.held;\n    if (!this.bag || !item) return;\n    this.items = this.items.filter(other => other !== item);',
    `  discard() {
    const item = this.held;
    if (!this.bag || !item || item.id===this.freeWormId) return;
    this.items = this.items.filter(other => other !== item);`);

  edit('      noBait.hidden = !empty || !onDeck || urgent;',
    `      noBait.hidden = !empty || !onDeck || urgent;
      if (empty && !run.bag && !stop) window.GDFishingScene?.publish?.();
      if (!noBait.hidden) {
        const free = !run.items.length && run.coins < window.GDFishingScene?.settings?.wormPrice;
        const hint = free ? "В ЛАВКЕ МОЖНО ВЗЯТЬ ЧЕРВЯ БЕСПЛАТНО" : "НЕТ НАЖИВКИ. ЗАГЛЯНИ В ЛАВКУ";
        if (noBait.textContent !== hint) noBait.textContent = hint;
      }`);

  edit('      house.start();', '      house.start(bow);');
  edit('      // Show the released arrow while the first film frame is decoding.',
    '      bay.house.drawFlight();');
  // Freeze both the simulation and the independent rhythm clock. Never charge
  // the elapsed time in the menu to the next frame.
  edit('  function tick(now) {\n    if (document.hidden) return;',
    `  function tick(now) {
    if (document.hidden) return;
    if (window.GDFishingScene?.paused) {
      lastTime = null;
      frame = requestAnimationFrame(tick);
      return;
    }`);
  edit('    else music.resume();', '    else if (!window.GDFishingScene?.paused) music.resume();');

  edit('  get equipped() { return this.bow; }', `  get equipped() { return this.bow; }
  get light() { return this.hostLight ?? super.light; }`);
  edit('    if (this.phaseTime + 1e-8 >= this.timing[this.phase]) {',
    '    if (!this.hostLight && this.phaseTime + 1e-8 >= this.timing[this.phase]) {');

  // Unlock the deck action for this playthrough. Lighting is independent of the current view.
  edit('    if (phase !== "night") { this.lowerBow(); this.arrows.length = 0; }',
    '    if (!this.bowAvailable) { this.lowerBow(); this.arrows.length = 0; }');
  edit('  toggleBow(center) {',
    `  get bowAvailable() { return this.phase === "night" || !!this.nightSeen; }
  toggleBow(center) {`);
  edit('    if (this.inputBlocked || this.phase !== "night") return false;',
    '    if (this.inputBlocked || !this.bowAvailable) return false;');
  edit('    if (blocked() || !bow.equipped || !bow.drawing || bow.phase !== "night") return;',
    '    if (blocked() || !bow.equipped || !bow.drawing || !bow.bowAvailable) return;');
  edit('    const weapon = this.bow.phase === "night" ? ithacaEase(this.bowBlend) : 0;',
    '    const weapon = this.bow.bowAvailable ? ithacaEase(this.bowBlend) : 0;');

  // Phase changes reset phaseTime. Queued arrivals instead use the continuous scene clock,
  // so dawn cannot erase or restart a group. Only night may schedule a new group.
  edit('    return this.phase === "night" && !this.over &&',
    '    return !this.over &&');
  edit(`    this.arrivals.length = 0;
    this.enemies = this.captor ? [this.captor] : [];`,
    `    if (!this.nightSeen) {
      this.arrivals.length = 0;
      this.enemies = this.captor ? [this.captor] : [];
    }`);
  edit('      at, kind, sector:this.reverseSectors ? lastBoatSector-sector : sector',
    '      at:this.time - this.phaseTime + at, kind, sector:this.reverseSectors ? lastBoatSector-sector : sector');
  edit('    this.reverseSectors = !this.reverseSectors;',
    `    this.arrivals.sort((a,b) => a.at - b.at);
    this.reverseSectors = !this.reverseSectors;`);
  edit('    if (this.nextWave < boatWaveTimes.length && this.phaseTime + 1e-8 >= boatWaveTimes[this.nextWave]) {',
    `    if (this.phase === "night" && this.nextWave < boatWaveTimes.length &&
        this.phaseTime + 1e-8 >= boatWaveTimes[this.nextWave]) {`);
  edit('    while (this.arrivals.length && this.phaseTime + 1e-8 >= this.arrivals[0].at) {',
    '    while (this.arrivals.length && this.time + 1e-8 >= this.arrivals[0].at) {');
  edit(`    if (this.phase !== "night") return;
    this.releaseArrivals();`,
    `    if (this.phase !== "night" && !this.enemies.length && !this.arrivals.length && !this.arrows.length) return;
    this.releaseArrivals();`);

  // A hosted deck has one fixed bay until the player returns to the map.
  edit('  mountLocations() {', '  mountLocations() {\n    if (new URL(location.href).searchParams.get("bay")==="trident") return;');
  edit('if (pen===this.sail.pen)', 'if (pen===this.sail?.pen)');
  edit(`    // Keep the display surface GPU-backed after sampling the sail and foam.
    // Switching to software mid-flight also resamples the stationary hull.
    const pen = canvas.getContext("2d",{willReadFrequently:false});`,
    `    // The light blend repaints the wreck before the sail and foam read it
    // back. Keep that canvas in software to avoid synchronizing with the GPU.
    const pen = canvas.getContext("2d",{willReadFrequently:canvas.id === "wreck-trireme"});`);
  edit('function mountBoatControls(run, painting, rhythmBoard, openWater = point => point[1] > painting.horizon, house) {',
    'function mountBoatControls(run, painting, rhythmBoard, openWater = point => point[1] > painting.horizon, house, selectLocation, artwork) {');
  edit('const controls = mountBoatControls(run, camera, rhythmBoard, bay ? point => bay.openWater(point) : undefined, bay?.house);',
    'const controls = mountBoatControls(run, camera, rhythmBoard, bay ? point => bay.openWater(point) : undefined, bay?.house, bay?.selectLocation, artwork);');
  edit(`    for (const button of buttons) button.addEventListener("click", () => {
      const bow = this.camera.bow;
      if (toolbar.hidden || bow.inputBlocked || this.house.playing) return;
      byId("inlet").focus({preventScroll:true});
      const bay = bays[button.dataset.location];
      if (this.tiles===bay.tiles) return;`,
    `    this.selectLocation = location => {
      const bow = this.camera.bow, bay = bays[location];
      if (!bay || this.tiles===bay.tiles) return;`);
  edit('for (const item of buttons) item.setAttribute("aria-pressed",String(item===button));',
    'for (const item of buttons) item.setAttribute("aria-pressed",String(item.dataset.location===location));');
  edit(`      this.draw(bow.light,bow.phase,0);
    });
  }
  paintStars() {`,
    `      this.draw(bow.light,bow.phase,0);
    };
    for (const button of buttons) button.addEventListener("click", () => {
      if (toolbar.hidden || this.camera.bow.inputBlocked || this.house.playing) return;
      byId("inlet").focus({preventScroll:true});
      this.selectLocation(button.dataset.location);
    });
  }
  paintStars() {`);

  edit('    const trackValue = run.automaticCatch ? -1 : run.rhythmIndex;',
    `    const trackValue = run.automaticCatch ? -1 : run.rhythmIndex;
    const showEnding = bow.over && end.hidden && !window.GDFishingScene?.died;`);
  edit('&& !(bow.over && end.hidden)) return;', '&& !showEnding) return;');
  edit('    if (bow.over && end.hidden) {', '    if (showEnding) {');
  edit(`      else if (event.type === "shore" || event.type === "over") {
        releasePointer();
        clearFishing();
      }`,
    `      else if (event.type === "shore" || event.type === "over") {
        releasePointer();
        clearFishing();
        if (event.type === "over") window.GDFishingScene?.died?.();
      }`);

  edit(
    '  const guideLights = acoustic && makeGuideLights(guide);',
    `  const guideLights = acoustic && makeGuideLights(guide);
  if (acoustic) {
    function bindGuideButton(key, label, action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "boat-guide-action";
      button.setAttribute("aria-label", label);
      key.append(button);
      button.addEventListener("click", () => {
        if (guide.hidden) return;
        stage.focus({preventScroll:true});
        action();
      });
    }
    bindGuideButton(guide.querySelector("#guide-cast kbd"), "Закинуть удочку", act);
    bindGuideButton(guide.querySelector("#guide-shift"), "Достать лук", () => {
      sound.unlock();
      toggleBow();
    });
  }`
  );

  edit(
    '  if (acoustic) {\n    window.IthacaLocation = {',
    `  if (acoustic) {
    function snapshotForHost() {
      try {
        const state = IthacaTrade.snapshot(run);
        const activeBait = state.activeBait || run.activeBait || "bait-worm";
        return {...state, activeBait, freeWormId: run.freeWormId,
          ownsCloak: run.ownsCloak === true, cloakEquipped: run.cloakEquipped === true};
      } catch { return null; }
    }
    function setHostTime(time) {
      const phases = ["day", "evening", "night"];
      if (!time || !phases.includes(time.from) || !phases.includes(time.to) || !Number.isFinite(time.mix)) return false;
      const mix = Math.max(0, Math.min(1, time.mix));
      const weight = phase => (time.from === phase ? 1 - mix : 0) + (time.to === phase ? mix : 0);
      bow.hostLight = [weight("evening"), weight("night")];
      if (bow.phase !== time.from) {
        if (bow.phase === "night") firstAttack = false;
        if (time.from === "night" && bow.liveDeck) bow.nightSeen = true;
        bow.setPhase(time.from, true);
        if (!bow.equipped) releasePointer();
        playSounds();
        sync();
        window.GDFishingScene?.publish?.();
      }
      return true;
    }
    window.IthacaLocation = {`
  );

  edit(
    '        sync();\n      }\n    };\n  }\n  for (const button of skyButtons)',
    `        run.ownsCloak = state?.ownsCloak === true;
        run.cloakEquipped = run.ownsCloak && (state.cloakEquipped === undefined || state.cloakEquipped === true);
        run.freeWormId = state?.freeWormId;
        sync();
      },
      async setArgosCloakArt(blob) {
        if (run.cloakEquipped) await artwork?.setArgosCloakArt?.(blob);
      },
      status() {
        const end = byId("night-end"), basketDialog = byId("bag");
        const occupiedCells = run.items.reduce((cells, item) => cells + Items[item.kind].cells.length, 0);
        return {
          phase: run.phase,
          oarReturnHint: run.outOfBait || occupiedCells >= .8 * run.gridWidth * run.gridHeight,
          firstCasts: run.firstCasts,
          nightSeen: !!bow.nightSeen,
          waveActive: bow.waveActive,
          waveNumber: bow.nextWave,
          pendingArrivals: bow.arrivals.length,
          swimmers: bow.enemies.length,
          waitSeconds: run.waitSeconds,
          hookSeconds: run.hookSeconds,
          finished: !!run.finished || !!bow.over,
          dead: !!bow.over,
          bag: !!run.bag,
          basketVisible: !!basketDialog && !basketDialog.hidden,
          endVisible: !!end && !end.hidden,
          firstPerson: !!run.firstPerson,
          bowEquipped: !!bow.equipped,
          gameMouse: viewport.classList.contains("game-mouse"),
          inventoryVersion: run.inventoryVersion,
          caught: run.caught,
          repelled: run.repelled,
          currentFish: run.pending?.kind ?? run.fish ?? null,
          chartId: run.rhythmFight?.chart?.id ?? null,
          state: snapshotForHost()
        };
      },
      prepareShoreFilm(clip) { house?.prepare(clip); },
      setPaused(paused) {
        if (paused) {
          loseFocus();
          music.pause();
          house?.suspend(true);
        } else {
          if (!document.hidden) music.resume();
          house?.suspend(false);
          if (!run.bag) stage.focus({preventScroll:true});
        }
      },
      setTime: setHostTime,
      open(payload = {}) {
        if (!payload || typeof payload !== "object") return {ok:false, reason:"Некорректная команда."};
        if (run.phase !== "idle" || run.bag || bow.equipped || blocked()) {
          return {ok:false, reason:"Сначала завершите текущую рыбалку и закройте корзину."};
        }
        const settings = payload.settings && typeof payload.settings === "object" ? payload.settings : {};
        window.GDFishingScene = window.GDFishingScene || {};
        window.GDFishingScene.settings = settings;
        run.firstCasts = Number.isInteger(settings.firstCasts) ? settings.firstCasts : undefined;
        if (typeof IthacaAcoustic.configure === "function") IthacaAcoustic.configure(settings);
        if (payload.state) {
          try {
            IthacaLocation.importState(payload.state);
          } catch (error) {
            return {ok:false, reason:error instanceof Error ? error.message : "Не удалось загрузить корзину."};
          }
        }
        bow.liveDeck = payload.intent === "deck";
        bow.nightSeen = bow.liveDeck && settings.nightSeen === true;
        firstAttack = !bow.nightSeen;
        const hosted = setHostTime(payload.time);
        const requestedPhase = payload.phase || settings.phase;
        if (hosted) {
          document.documentElement.dataset.hostedFishing = "true";
          sky.setAttribute("aria-label", "Музыка рыбалки");
          selectLocation?.(payload.location === "shipwreck" ? "2" : "1");
        } else if (["day", "evening", "night"].includes(requestedPhase)) {
          bow.setPhase(requestedPhase, true);
          playSounds();
        }
        const intent = payload.intent || payload.mode || "cast";
        const trackId = payload.track || payload.chartId || settings.track || "";
        let trackIndex = -1;
        if (trackId) {
          trackIndex = run.rhythmCharts.findIndex(chart => chart.id === trackId);
          if (trackIndex < 0) return {ok:false, reason:"Партитура не найдена."};
        } else if (intent === "preview" || intent === "practice") {
          trackIndex = Math.max(0, run.rhythmCharts.findIndex(chart => chart.id === "axel-f"));
        }
        if (trackIndex >= 0) {
          if (!run.chooseRhythmFish(trackIndex)) return {ok:false, reason:"Не удалось выбрать партитуру."};
        } else {
          run.chooseRhythmFish(-1);
        }
        if (intent === "preview") {
          const chart = run.rhythmCharts[trackIndex >= 0 ? trackIndex : run.rhythmIndex];
          const previewButton = soundPanel?.querySelector("[data-listen]");
          if (previewButton && !previewButton.disabled) previewButton.click();
          else {
            void music.unlock().then(() => {
              if (!music.ctx || music.ctx.state !== "running") return;
              music.stop();
              const start = music.ctx.currentTime + .06;
              const lead = chart.beats?.[0] ?? 2.45;
              for (const note of chart.notes) music.pluck(chart, note.lane, start + note.time - lead);
            });
          }
          sync();
          return {ok:true, intent, state:snapshotForHost()};
        }
        if (intent === "practice") {
          if (run.phase !== "idle" || run.bag || bow.equipped || blocked()) {
            return {ok:false, reason:"Тренировка сейчас недоступна."};
          }
          void music.unlock();
          run.landing = [960, 525];
          run.startRhythm();
          if (run.rhythmFight) run.rhythmFight.practice = true;
          sync();
          stage.focus({preventScroll:true});
          return {ok:true, intent, state:snapshotForHost()};
        }
        if (intent !== "cast" && intent !== "deck") return {ok:false, reason:"Неизвестный режим рыбалки."};
        if (intent === "deck") {
          sync();
          return {ok:true, intent, state:snapshotForHost(), phase:run.phase};
        }
        if (run.outOfBait) return {ok:false, reason:"Нет наживки."};
        act();
        return {ok:run.phase === "cast", intent, state:snapshotForHost(), phase:run.phase};
      },
      requestClose() {
        if (bow.over) return {ok:false, dead:true};
        if (bow.pounce) return {ok:false, reason:"Нападение ещё продолжается."};
        if (run.finished) {
          const state = snapshotForHost();
          return state ? {ok:true, state, phase:run.phase, finished:true} : {ok:false, reason:"Не удалось сохранить корзину."};
        }
        if (run.bag) {
          run.toggleBag();
          sync();
        }
        if (run.bag || run.phase === "catch") {
          return {ok:false, reason:"Сначала разместите или отпустите новый улов."};
        }
        if (bow.equipped) toggleBow();
        else if (run.firstPerson) leaveFirstPerson();
        else if (run.phase !== "idle") {
          run.escape("");
          sync();
        }
        const state = snapshotForHost();
        if (!state) return {ok:false, reason:"Корзина ещё не готова к сохранению."};
        return {ok:true, state, phase:run.phase, finished:false};
      }
    };
  }
  for (const button of skyButtons)`
  );

  edit('byId("night-again").addEventListener("click", () => location.reload());',
    'byId("night-again").addEventListener("click", () => { if (window.GDFishingScene?.leave) window.GDFishingScene.leave(); else location.reload(); });');

  edit('    if (bow.equipped) return;\n    const lane = rhythmKeys.indexOf(event.code);',
    `    if (bow.equipped) return;
    // The exported basket uses a click outside the rim. Offer the same
    // empty-handed exit to keyboard players in the embedded scene.
    if (acoustic && run.bag && event.code === "Escape") {
      event.preventDefault();
      if (!event.repeat && !run.held && !inventory.drag) toggleBasket();
      return;
    }
    const lane = rhythmKeys.indexOf(event.code);`);
};
