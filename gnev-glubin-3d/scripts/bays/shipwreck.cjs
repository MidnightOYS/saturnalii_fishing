// The wreck has its own waterline and beacon. Never construct the other shore first.
module.exports = function mountBay(bay, shore) {
  bay.camera.plates.classList.add('wreck-bay');
  const wrecks = wreckLayers((name, ship) => byId('wreck-' + name + (ship ? '-day' : '')));
  bay.tiles = [...wrecks.filter(tile => !tile.ship), ...wreckOlives()];
  bay.landmarks = Array.from(shore.querySelectorAll('canvas[data-wreck-site]'), canvas => {
    const [x, y, width] = canvas.dataset.wreckSite.split(' ').map(Number);
    canvas.hidden = false;
    return bay.placeLandmark(canvas, ...wreckPlacement(x, y, width));
  });
  byId('wreck-ships').hidden = false;
  for (const {ship, start, end, top} of wrecks) {
    if (ship) bay.landmarks.push(bay.placeLandmark(byId('wreck-' + ship), start, top, end - start));
  }
  bay.waterlineMask = bay.makeMask(wrecks);
  bay.beacon = byId('wreck-eye');
  const sail = new WreckSail(byId('wreck-trireme').getContext('2d'));
  const wash = new WreckWash(sail.pen, byId('wreck-trireme-day'), byId('wreck-wash'));
  bay.paintSite = (canvas, pen, frames, levels, dusk, night) => {
    if (canvas.id === 'wreck-sanctuary' && !levels.includes(255)) {
      bay.sanctuaryLight ??= new SanctuaryLight(frames[0], byId('wreck-sanctuary-sunlight'));
      bay.sanctuaryLight.draw(pen, frames[0], sanctuarySun.evening * dusk + night, bay.lightMatrix);
    }
    if (pen === sail.pen) sail.rest = wash.rest = null;
  };
  bay.animateSite = (dt, lighting) => {
    sail.draw(dt, bay.reduced.matches);
    wash.draw(dt * (.72 + .28 * bay.current / bayCurrent.day), bay.reduced.matches, lighting);
  };
};
