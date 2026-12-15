// Runs in the fishing sandbox after the common start code has sized the shore.
module.exports = function mountBay(bay, shore) {
  let x = 0;
  bay.tiles = [...document.querySelectorAll('img[data-bay-coast]')].map(image => {
    const start = x;
    x += image.naturalWidth;
    return {image, start, end: x, top: 0, bottom: bay.artHeight};
  });
  bay.landmarks = Array.from(shore.querySelectorAll('canvas[data-placement]'), canvas => {
    const tile = bay.tiles.find(t => t.image.dataset.bayCoast === canvas.dataset.tile);
    const [left, top, width] = canvas.dataset.placement.split(' ').map(Number);
    return bay.placeLandmark(canvas, tile.start + left, top, width);
  });
  bay.house = new IthacaShoreHouse(bay.landmarks.find(item => item.canvas.id === 'bay-house'));
  bay.waterlineMask = bay.makeMask(bay.tiles);
  bay.beacon = byId('wave-beacon');
  const sea = bay.tiles.find(t => t.image.id === 'sea');
  Object.assign(bay.beacon.style, {
    left: 100 * (sea.start + 1660) / bay.artWidth + '%', top: 100 * 210 / bay.artHeight + '%',
    width: 100 * 440 / bay.artWidth + '%', height: 100 * 468 / bay.artHeight + '%',
  });
};
