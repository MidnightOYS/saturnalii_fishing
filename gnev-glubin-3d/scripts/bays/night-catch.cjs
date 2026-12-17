'use strict';

// Embedded verbatim into both bays. Roll once at hook time, using the bait
// already consumed on this cast. The ordinary pool never contains these fish.
module.exports = function nightCatch(run) {
  const night = run.isNight('common-stingray');
  const moon = !run.moonSecured && run.isNight('ocean-sunfish');
  if (!night && !moon) return null;
  const lure = run.castBait === 'bait-lure';
  const fly = run.castBait === 'bait-fly';
  const rayPercent = night ? (lure ? 30 : fly ? 5 : 2) : 0;
  const moonPercent = moon ? (lure ? 8 : fly ? 2 : 1) : 0;
  const roll = run.random() * 100;
  if (roll < rayPercent) return 'common-stingray';
  if (roll < rayPercent + moonPercent) return 'ocean-sunfish';
  return null;
};
