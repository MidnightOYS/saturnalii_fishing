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

test('packed skiff protects its liner, not the submerged outer skin, with no split faces', () => {
  const path = 'src/visual-v2/poseidon-boat/assets/fishing-boat.glb';
  const { gltf, data } = parse(packBoatModel(readFileSync(path)));
  const [hull] = gltf.meshes[0].primitives;
  const { POSITION, _HULL_INTERIOR } = hull.attributes;
  const position = gltf.accessors[POSITION];
  const interior = gltf.accessors[_HULL_INTERIOR];
  const index = gltf.accessors[hull.indices];
  assert.equal(interior?.count, position.count, 'missing per-vertex hull classification');
  assert.equal(interior.type, 'SCALAR');
  assert.equal(interior.componentType, 5126);
  assert.equal(position.componentType, 5126);
  assert.equal(index.componentType, 5123);
  const points = data(position.bufferView), mask = data(interior.bufferView), ids = data(index.bufferView);
  const flag = n => mask.readFloatLE(n * 4);
  for (let i = 0; i < index.count * 2; i += 6) {
    const a = flag(ids.readUInt16LE(i));
    assert(a === 0 || a === 1);
    assert.equal(a, flag(ids.readUInt16LE(i + 2)));
    assert.equal(a, flag(ids.readUInt16LE(i + 4)));
  }

  // In the midship section the keel and the sole are both below the nominal
  // waterline. Only the keel may be cut. This also catches a reversed mask.
  let keel = 0, sole = 0;
  for (let i = 0; i < position.count; i++) {
    const x = points.readFloatLE(i * 12), y = points.readFloatLE(i * 12 + 4), z = points.readFloatLE(i * 12 + 8);
    if (Math.abs(z) > .25 || Math.abs(x) > .10) continue;
    if (y < .05) {
      assert.equal(flag(i), 0);
      keel++;
    } else if (y >= .075 && y <= .10) {
      assert.equal(flag(i), 1);
      sole++;
    }
  }
  assert(keel > 0 && sole > 0);
});
