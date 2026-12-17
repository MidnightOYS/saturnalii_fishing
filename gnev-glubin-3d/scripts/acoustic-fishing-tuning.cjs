const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

module.exports = function patchFishingTuning(edit) {
  const num = (key, fallback) => `gdFishingNumber("${key}", ${fallback})`;
  edit('const Balance = {', `function gdFishingNumber(key, fallback, section = "balance") {
  const value = window.GDFishingScene?.settings?.[section]?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function gdFishingVolume(channel = "sound") {
  const scene = window.GDFishingScene;
  return scene?.paused || scene?.settings?.sound === false ? 0 : (scene?.[channel] ?? 100) / 100;
}
const Balance = {`);

  const rhythmConstants = [
    ['boatRhythmPerfect', '.045', 'perfectWindowSeconds'],
    ['boatRhythmPassingRate', '.65', 'passingRate'],
  ];
  for (const [name, fallback, key] of rhythmConstants) {
    edit(`const ${name} = ${fallback};`, `let ${name} = ${fallback};`);
  }
  edit('class BoatRhythmFight {', `function gdReadFishingThresholds() {
  ${rhythmConstants.map(([name, fallback, key]) => `${name} = ${num(key, fallback)};`).join('\n  ')}
}
function gdNoteLeadSeconds(chart) {
  return [${num('noteLeadEasySeconds', '2.35')}, ${num('noteLeadMediumSeconds', '1.9')}, ${num('noteLeadHardSeconds', '1.55')}][chart.difficulty - 1] || 1.9;
}
class BoatRhythmFight {`);
  edit('  constructor(kind, chart, clock, onJudgment, missLimit = null) {',
    '  constructor(kind, chart, clock, onJudgment, missLimit = null, voice = "clay") {');
  edit('    this.kind = kind;\n    this.chart = chart;\n    this.clock = clock;',
    '    gdReadFishingThresholds();\n    this.kind = kind;\n    this.chart = chart;\n    this.clock = clock;');
  edit('const boatRhythmEarly = .100;\nconst boatRhythmLate = .140;\n', '');
  edit('const boatRhythmAssist = .050;\n', '');
  edit(`    this.assist = globalThis.ITHACA_ACOUSTIC_BUILD === true ? boatRhythmAssist : 0;
    this.earlyWindow = boatRhythmEarly + this.assist;
    this.lateWindow = boatRhythmLate + this.assist;`,
    '    this.noteLead = gdNoteLeadSeconds(chart);\n    this.setHitWindow(voice);');
  // The painted rim excludes its drop shadow. Values use the original panel coordinates.
  edit('farY:52, strikeY:669, rx:83, ry:86,', 'farY:52, strikeY:669, rx:83, ry:86, hitRim:[582,752],');
  edit('farY:51, strikeY:678, rx:86, ry:88,', 'farY:51, strikeY:678, rx:86, ry:88, hitRim:[589,765],');
  edit('  recordFeedback(feedback) {', `  setHitWindow(voice) {
    const { farY, strikeY, hitRim: [top, bottom] } = acousticPanelArt[voice] ?? acousticPanelArt.clay;
    const secondsPerPixel = this.noteLead / (strikeY - farY);
    this.earlyWindow = (strikeY - top) * secondsPerPixel;
    this.lateWindow = (bottom - strikeY) * secondsPerPixel;
  }

  recordFeedback(feedback) {`);
  edit(`    const assisted = delta < -boatRhythmEarly - 1e-8 || delta > boatRhythmLate + 1e-8;
    this.recordFeedback({lane, at, success: true, grade, reason: "press", delta, note, assisted});`,
    '    this.recordFeedback({lane, at, success: true, grade, reason: "press", delta, note});');
  edit('(fight, feedback) => this.onRhythmJudgment?.(fight, feedback), this.rhythmMissLimit);',
    '(fight, feedback) => this.onRhythmJudgment?.(fight, feedback), this.rhythmMissLimit, this.rhythmVoice);');
  edit('    fight.setMissLimit(this.rhythmMissLimit);',
    '    fight.setHitWindow(id);\n    fight.setMissLimit(this.rhythmMissLimit);');
  edit(`  prepareChart(chart) {
    if (this.chart === chart) return;
    this.chart = chart;
    this.preview = [2.35,1.9,1.55][chart.difficulty-1] || 1.9;`, `  prepareChart(chart, preview) {
    if (this.chart === chart && this.preview === preview) return;
    this.chart = chart;
    this.preview = preview;`);
  edit('    this.prepareChart(fight.chart);', '    this.prepareChart(fight.chart, fight.noteLead);');

  const sourceValues = [
    ['get castDuration() { return .75; }', `get castDuration() { return ${num('castSeconds', '.75')}; }`],
    ['this.between(Balance.waitMin, Balance.waitMax);\n      this.enter("cast");',
      `this.between(${num('waitMinSeconds', 'Balance.waitMin')}, ${num('waitMaxSeconds', 'Balance.waitMax')});\n      this.enter("cast");`],
    ['this.phaseAge >= Balance.hookWindow', `this.phaseAge >= (this.hookSeconds ?? ${num('hookWindowSeconds', 'Balance.hookWindow')})`],
    ['lane === 1 ? -.43 * this.direction : .78 * (lane - 1);',
      `lane === 1 ? ${num('sideCenterTarget', '-.43')} * this.direction : ${num('sideEdgeTarget', '.78')} * (lane - 1);`],
    ['beat ? .16 + .78 * Math.exp(-4.3 * (now - beat.time)) : .08;',
      `beat ? ${num('surgeBase', '.16')} + ${num('surgePeak', '.78')} * Math.exp(-${num('surgeDecay', '4.3')} * (now - beat.time)) : ${num('idleSurge', '.08')};`],
    ['Math.exp(-4.8 * (now - this.lastHit))', `Math.exp(-${num('reelingDecay', '4.8')} * (now - this.lastHit))`],
    ['.13 + .36 * this.surge + .18 * this.reeling;', `${num('tensionBase', '.13')} + ${num('tensionSurge', '.36')} * this.surge + ${num('tensionReeling', '.18')} * this.reeling;`],
    ['this.sideTarget, 1 - Math.exp(-3.2 * elapsed)', `this.sideTarget, 1 - Math.exp(-${num('sideResponse', '3.2')} * elapsed)`],
    ['-this.side * (.35 + .5 * this.reeling), 1 - Math.exp(-7 * elapsed)', `-this.side * (${num('rodLean', '.35')} + ${num('rodReelLean', '.5')} * this.reeling), 1 - Math.exp(-${num('rodResponse', '7')} * elapsed)`],
    ['1 - .96 * approach, 1 - Math.exp(-6 * elapsed)', `1 - ${num('distanceGain', '.96')} * approach, 1 - Math.exp(-${num('distanceResponse', '6')} * elapsed)`],
    ['this.songTime - .032', `this.songTime - ${num('inputGraceSeconds', '.032')}`],
    ['{swing: .52, splash: .92}', `{get swing() { return Math.max(.001, ${num('castSwingFraction', '.52')}); }, get splash() { return Math.max(.641, ${num('castSplashFraction', '.92')}); }}`],
    ['this.waitSeconds *= IthacaTrade.baits[stack.kind].wait;', `const key = {"bait-worm":"wormWait","bait-fly":"flyWait","bait-lure":"lureWait"}[stack.kind];
        this.waitSeconds *= gdFishingNumber(key, IthacaTrade.baits[stack.kind].wait, "harbor");
        if (stack.id === this.freeWormId) this.freeWormId = undefined;
        this.hookSeconds = undefined;
        if (this.firstCasts != null && this.firstCasts < 7) {
          this.firstCasts++;
          if (stack.kind === "bait-worm") {
            // Measure to the bite from Space, including the cast animation.
            const delay = this.firstCasts === 1 ? 7 : this.between(12, 14);
            this.waitSeconds = Math.max(0, delay - this.castDuration);
            this.hookSeconds = this.firstCasts === 1 ? 3.5 : this.firstCasts === 2 ? 2.8 : 2.2;
          }
        } else if (stack.kind === "bait-worm") {
          // After the opening seven, keep the normal roll and bait multiplier.
          this.waitSeconds += 3;
        }`],
    // Send the debit together with the counter instead of waiting for the next polling tick.
    ['this.activeBait = this.availableBait;\n        this.inventoryVersion++;',
      'this.activeBait = this.availableBait;\n        this.inventoryVersion++;\n        window.GDFishingScene?.publish?.();'],
    ['return largeAndDifficult ? 4 : 1;', 'return largeAndDifficult ? gdFishingNumber("lureLargeWeight", 4, "harbor") : gdFishingNumber("lureCommonWeight", 1, "harbor");'],
    ['run.isNight = () => bow.phase === "night";', 'run.isNight = (kind = "ocean-sunfish") => bow.phase === "night" || (kind === "ocean-sunfish" && window.GDFishingScene?.settings?.moonAtNight === false);'],
    ['const snap=.055;', `const snap=${num('audioSnapSeconds', '.055')};`],
    ['this.audioClock && ahead>0\n', 'this.audioClock && ahead>0 && fight.earlyWindow>snap\n'],
    ['gain.gain.value=.71;', `gain.gain.value=gdFishingVolume("music")*${num('hitGain', '1.42')};`],
    // All note presses share a bus, including the filtered miss. Leave ambient
    // sounds alone. The transfer is linear below .88 and softens only hot peaks.
    ['gain.connect(ctx.destination);this.sounds.add(src);', `
      if (!this.noteBus) {
        const input = ctx.createGain(), ceiling = ctx.createWaveShaper();
        input.gain.value = .25;
        ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => {
          const x = (i - 2048) / 512;
          const over = Math.abs(x) - .88;
          return over <= 0 ? x : Math.sign(x) * (.88 + .10 * Math.tanh(over / .10));
        });
        input.connect(ceiling).connect(ctx.destination);
        this.noteBus = input;
      }
      gain.connect(this.noteBus);
      this.sounds.add(src);`],
    ['filter.frequency.value=1100;filter.Q.value=.65;', `filter.frequency.value=${num('mutedCutoffHz', '1100')};filter.Q.value=${num('mutedQ', '.65')};`],
    ['gain.gain.setValueAtTime(.48,when);gain.gain.exponentialRampToValueAtTime(.001,when+.16);',
      `const level = gdFishingVolume("music")*${num('mutedGain', '.96')};
        gain.gain.setValueAtTime(level,when);
        if (level > 0) gain.gain.exponentialRampToValueAtTime(.002,when+${num('mutedReleaseSeconds', '.16')});`],
    ['if(muted)src.stop(when+.17);', `if(muted)src.stop(when+${num('mutedReleaseSeconds', '.16')}+.01);`],
    ['if (this.ctx?.state !== "running" || !Number.isFinite(at)) return;', 'if (!gdFishingVolume("music") || this.ctx?.state !== "running" || !Number.isFinite(at)) return;'],
    ['if (!ctx || ctx.state === "closed" || !WaveRecordings[name]) return;', 'if (!gdFishingVolume() || !ctx || ctx.state === "closed" || !WaveRecordings[name]) return;'],
    ['gain.gain.value = .87 * ithacaClamp(strength) * level;', `const castCue = name === "rod-swish" || name === "float-plop" || name === "bite-click";
    gain.gain.value = gdFishingVolume() * (castCue ? ${num('cueGain', '.435')} : name === "fish-escape" ? ${num('escapeCueGain', '.87')} : .87 * ithacaClamp(strength) * level);`],
    ['this.rhythmMissLimit = IthacaAcoustic.missLimits[id];', `this.rhythmVoice = id;
    this.rhythmMissLimit = window.GDFishingScene?.settings?.balance?.heartsEnabled === false
      ? null : id === "harp" ? ${num('harpMissLimit', '5')} : ${num('clayMissLimit', '3')};`],
  ];
  for (const [before, after] of sourceValues) edit(before, after);

  edit('  const preRoll = 2.45;', '  let preRoll = 2.45;');
  edit('  return {charts,Music,mount,testPanelEnabled,missLimits};', `  function configure(settings) {
    preRoll = gdFishingNumber("preRollSeconds", 2.45);
    for (let index = 0; index < charts.length; index++) {
      const current = charts[index], piece = globalThis.ITHACA_LONG_PHRASES.get(current.id);
      if (!piece) continue;
      let override = {};
      try { override = JSON.parse(settings?.charts?.[current.id] || "{}"); } catch {}
      const proposed = {...piece, ...override, id:piece.id, name:override.title ?? piece.name};
      let chart;
      try { chart = toChart(proposed); } catch { chart = toChart(piece); }
      charts[index] = {...current, ...chart, fish:current.fish, section:proposed.section};
    }
  }
  return {charts,Music,mount,testPanelEnabled,missLimits,configure};`);

  // Keep the host's cast and water contact events, timing, level and sound toggle.
  // Replace only their embedded recordings with the handoff PCM WAVs at build time.
  const rodFlick = readFileSync(resolve(__dirname, '../assets/acoustic-fishing/fishing-rod-flick.wav')).toString('base64');
  const bobberPlop = readFileSync(resolve(__dirname, '../assets/acoustic-fishing/fishing-bobber-plop.wav')).toString('base64');
  return `<script>Object.assign(WaveRecordings,{"rod-swish":${JSON.stringify(rodFlick)},"float-plop":${JSON.stringify(bobberPlop)}});</script>`;
};
