import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import packBoatModel from './pack-boat-model.cjs';

function parse(bytes) {
  const len = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + len));
  assert.equal(bytes.length, bytes.readUInt32LE(8));
  assert.equal(bytes.length - len - 28, bytes.readUInt32LE(20 + len));
  const data = i => {
    const view = gltf.bufferViews[i], offset = 28 + len + (view.byteOffset || 0);
    return bytes.subarray(offset, offset + view.byteLength);
  };
  return {gltf, data};
}
test('all boat models retain rig, geometry, animations, base colour and normal pixels', () => {
  for (const name of ['boat-dog','fishing-boat','oar','odysseus','quiver']) {
    const original = readFileSync('src/visual-v2/poseidon-boat/assets/'+name+'.glb');
    const packed = packBoatModel(original);
    const a = parse(original), b = parse(packed);
    assert(packed.length < original.length, name);
    for (const property of ['nodes','meshes','skins','animations','scenes']) {
      assert.deepEqual(b.gltf[property],a.gltf[property]);
    }
    assert.equal(b.gltf.images.length,2);
    b.gltf.images.forEach((img,i) => assert(b.data(img.bufferView).equals(a.data(a.gltf.images[i].bufferView))));
    b.gltf.accessors.forEach((attr,i) => assert(b.data(attr.bufferView).equals(a.data(a.gltf.accessors[i].bufferView))));
    assert.equal(packBoatModel(packed), packed);
  }
});
