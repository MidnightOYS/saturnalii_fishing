'use strict';

// Only the five handoff GLBs rendered through the custom toon shader. Never touch
// masters. A changed layout or a material using this texture elsewhere is left alone.
module.exports = function packBoatModel(source) {
  const size = source.readUInt32LE(12);
  const bin = 28 + size;
  const gltf = JSON.parse(source.toString('utf8', 20, 20 + size));
  const pbr = gltf.materials?.[0]?.pbrMetallicRoughness;
  if (source.toString('ascii', 0, 4) !== 'glTF' || source.readUInt32LE(4) !== 2 ||
      source.toString('ascii', bin - 4, bin) !== 'BIN\0' ||
      gltf.extensionsUsed?.length || gltf.buffers.length !== 1 || gltf.materials?.length !== 1 ||
      pbr?.metallicRoughnessTexture?.index !== 2 || gltf.textures?.length !== 3 ||
      gltf.textures[2].source !== 2 || gltf.images?.length !== 3 ||
      gltf.textures.slice(0, 2).some(t => t.source === 2)) return source;
  const removed = gltf.images[2].bufferView;
  const view = gltf.bufferViews[removed];
  if (!view || view.buffer !== 0 || !view.byteOffset || view.byteOffset % 4 ||
      gltf.accessors.some(a => a.sparse || a.bufferView === removed) ||
      gltf.images.slice(0, 2).some(i => i.bufferView >= removed)) return source;
  delete pbr.metallicRoughnessTexture;
  if (JSON.stringify(gltf.materials).includes('"index":2')) return source;
  const skip = Math.ceil(view.byteLength / 4) * 4;
  const start = view.byteOffset, end = start + skip;
  gltf.images.pop();
  gltf.textures.pop();
  gltf.bufferViews.splice(removed, 1);
  for (const attr of gltf.accessors) if (attr.bufferView > removed) attr.bufferView--;
  for (const kept of gltf.bufferViews) {
    const at = kept.byteOffset || 0;
    if (at >= end) kept.byteOffset -= skip;
    else if (at + kept.byteLength > start) return source;
  }
  gltf.buffers[0].byteLength -= skip;
  const json = Buffer.from(JSON.stringify(gltf));
  const length = Math.ceil(json.length / 4) * 4;
  const header = Buffer.alloc(length + 28, 32);
  source.copy(header, 0, 0, 20);
  header.writeUInt32LE(length, 12);
  json.copy(header, 20);
  header.writeUInt32LE(source.length - bin - skip, length + 20);
  header.write('BIN\0', length + 24);
  header.writeUInt32LE(header.length + source.length - bin - skip, 8);
  return Buffer.concat([header, source.subarray(bin, bin + start), source.subarray(bin + end)]);
};
