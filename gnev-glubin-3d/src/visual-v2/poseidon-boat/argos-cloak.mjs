import {
  BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, MeshStandardMaterial,
  SkinnedMesh, Sphere, SRGBColorSpace, Uint8BufferAttribute, Vector3,
} from 'three';

// Bespoke for boat-dog.glb. Cut, leather, paw seal and meander after the game's
// ithaca-shop/assets/argos-cloak.webp. No cut-out sprites or second dog/armature.
function loom() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d', { alpha: false });
  if (!c) throw new Error('Argos cloak: no 2D context for the weave');
  const band = (y, h, color) => {
    c.fillStyle = color;
    c.fillRect(0, y, 256, h);
  };
  const path = (d, color) => {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  };
  const oval = (x, y, rx, ry, color, angle = 0) => {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, rx, ry, angle, 0, 2 * Math.PI);
    c.fill();
  };
  const gilt = (x, y, r) => {
    const g = c.createLinearGradient(x - r * .4, y - r, x + r * .4, y + r);
    for (const [t, color] of [[0,'#fff6b8'],[.25,'#ffde52'],[.63,'#ffb719'],[.85,'#d87808'],[1,'#ffb121']])
      g.addColorStop(t, color);
    return g;
  };
  band(0, 256, '#360a0e');
  // Radial pleats, one mirrored UV island per side. These are colour planes,
  // not a baked evening light or an emissive overlay.
  band(0, 118, '#de1020');
  for (let i = 0; i < 6; i++) {
    c.save();
    c.translate(i * 51.2, 0);
    path('M-25 46 L-19 60 L-9 114 H-28 Z', '#78091b');
    path('M-26 47 L-21 73 L-20 114 H-27 Z', '#430716');
    path('M-1 48 L11 79 L12 114 L-6 114 L0 95 L-6 99 Z', '#ff3027');
    path('M8 52 L23 52 L26 114 L16 107 Z', '#a70419');
    path('M18 72 L24 77 L26 114 L21 114 Z', '#6c0616');
    c.restore();
  }
  path('M0 49 H256 V60 Q200 54 174 60 Q112 67 94 58 Q42 54 0 71 Z','#90051a');
  band(0, 54, '#bd0014');
  path('M0 25 Q42 6 79 16 L66 13 Q136 4 177 14 L167 13 Q194 12 256 6 V22 Q232 22 217 22 L224 20 Q98 29 0 28 Z', '#f92123');
  path('M0 24 Q50 36 130 23 L107 27 Q169 33 256 16 V31 Q161 40 122 31 Q55 42 0 24', '#790516');
  path('M0 26 Q56 37 96 33 L80 35 Q116 38 146 33 Q215 30 256 25 V40 Q216 36 159 43 L164 41 Q67 50 0 26 Z','#ff3229');
  path('M0 33 Q62 52 140 43 Q200 36 256 42 V49 L0 54 Z','#ac0819');
  band(0, 8, '#620612');
  path('M0 26 L14 27 L6 24 Q50 27 79 15 L62 24 Q32 33 0 26', '#690416');
  path('M120 32 L136 25 L122 27 Q164 17 194 24 L185 24 Q193 27 213 25 Q162 34 120 32', '#d40014');
  path('M4 35 L65 43 L35 37 Q97 46 134 34 L121 41 Q88 50 4 35', '#f32b28');
  path('M166 5 L252 6 L236 10 L238 9 Q219 14 178 16 L199 11 Z', '#8e0016');
  band(47, 5, '#610213');
  band(50, 3, '#35070b');
  // Alternating Greek keys with a continuous woven line, not extra triangles.
  band(111, 32, '#4c1507');
  band(113, 27, gilt(0, 127, 14));
  band(118, 17, '#77280d');
  c.strokeStyle = '#ffda49';
  c.lineCap = 'square';
  c.lineWidth = 2.95;
  c.beginPath();
  for (let i = -4; i < 256; i += 22) {
    c.moveTo(i, 134); c.lineTo(i, 121); c.lineTo(i + 15, 121);
    c.lineTo(i + 15, 129.5); c.lineTo(i + 7, 129.5); c.lineTo(i + 7, 126);
    c.moveTo(i + 22, 119); c.lineTo(i + 22, 133.5); c.lineTo(i, 133.5);
  }
  c.stroke();
  band(137, 2, '#fff091');
  band(140, 3, '#a44210');
  for (let x = 0; x < 280; x += 51.2) {
    c.save();
    c.translate(x, 0);
    path('M-3 116 L2 113 H10 L5 116 Z M-7 139 L0 135 H9 L3 139 Z', '#fff3a4');
    path('M-26 113 L-11 113 L-15 140 H-22 Z', '#7a10044a');
    c.restore();
  }
  // Copper collar, studs, dark lining.
  band(151, 6, '#751714');
  band(157, 5, '#ffb646');
  band(161, 3, '#bc5b1d');
  band(164, 23, '#803114');
  band(165, 3, '#b84b1c');
  band(184, 2, '#c26524');
  for (let i = 32; i < 253; i += 45) {
    oval(i, 177, 11, 9, '#310e07');
    oval(i, 175, 10, 7, gilt(i, 175, 8));
    oval(i - 2, 171, 2.8, 1.8, '#fffba1', -.6);
  }
  // The clasp has its own bevel; paint only the incised paw and rim here.
  oval(32, 224, 31, 31, '#27090a');
  oval(32, 224, 29, 29, gilt(32, 224, 29));
  oval(32, 224, 25, 25, '#7b2703');
  oval(32, 224, 23.5, 23.5, gilt(32, 224, 23.5));
  path('M21 232 Q29 216 35 223 Q47 236 41 238 Q39 239 34 237 Q32 236 26 238 Q18 240 21 232', '#300b03');
  for (const s of [-1, 1]) {
    oval(32 + s * 5, 215.5, 4, 5.7, '#300b03', s * .22);
    oval(32 + s * 13, 221.5, 3.9, 5, '#300b03', s * .53);
  }
  const map = new CanvasTexture(canvas);
  map.name = 'Argos · woven crimson';
  map.colorSpace = SRGBColorSpace;
  map.flipY = false;
  return map;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const offset = (v, d, r) => v.map((x, i) => x + r * d[i]);

// Millimetres in the actual dog's bind space, +Z to nose. Each station
// describes a thread from chest through shoulder to centre-back.
const yoke = [
  [0, 297, 293], [47, 298, 277], [79, 306, 248], [94, 322, 220], [97, 341, 189],
  [94, 352, 157], [84, 374, 130], [70, 392, 106], [52, 407, 93], [27, 417, 85], [0, 420, 82],
];
const saddle = [
  [0, 267, 298], [58, 267, 292], [90, 285, 251], [106, 314, 190], [99, 322, 139],
  [94, 325, 91], [89, 342, 43], [78, 371, 9], [62, 395, -12], [35, 405, -26], [0, 409, -35],
];
const hem = [
  [0, 225, 298], [64, 235, 291], [102, 268, 246], [116, 291, 174], [109, 282, 95],
  [106, 258, 27], [106, 245, -46], [102, 268, -112], [83, 332, -144], [52, 380, -149], [0, 397, -152],
];
function station(table, i) {
  return i % 2 ? mix(table[(i - 1) / 2], table[(i + 1) / 2], .5) : table[i / 2];
}

function tailor(skeleton) {
  const boneIndex = new Map(skeleton.bones.map((b, i) => [b.name.replace(/^tripo::?/, 'tripo'), i]));
  const joint = name => {
    const index = boneIndex.get(name);
    if (index === undefined) throw new Error('Argos cloak: expected boat-dog joint ' + name);
    return index;
  };
  const root = joint('tripoRoot'), hip = joint('bone_20'), waist = joint('tripoSpine_0');
  const ribs = joint('tripoSpine_1'), chest = joint('tripoSpine_2'), neck = joint('tripoHead_0');
  const head = joint('tripoHead_1'), right = joint('tripo0_Right_Limb_0'), left = joint('tripoSpine_3');
  const positions = [], uv = [], joints = [], weights = [], indices = [];
  function vertex(p, u, v, skin) {
    positions.push(...p.map(a => a / 1000));
    uv.push(u / 256, v / 256);
    for (let i = 0; i < 4; i++) {
      joints.push(skin[2 * i] ?? 0);
      weights.push(skin[2 * i + 1] ?? 0);
    }
    return positions.length / 3 - 1;
  }
  // Paint weights along the backbone and taper shoulder influence across
  // the yoke. In the curled pose the forelegs move independently of the chest.
  const clamp = t => Math.max(0, Math.min(1, t));
  function skin(z, side, i, v) {
    const shoulder = side < 0 ? right : left;
    if (z > 75) {
      const sway = clamp((z-92)/72) * clamp((i-1)/3) * clamp((16-i)/6);
      const h = Math.round(20 * clamp((v - 48) / 52) + 35);
      const leg = Math.round(h*sway);
      const neckWeight = Math.round(100*clamp((z-135)/134)*(1-.25*sway));
      const ribWeight = Math.round(164*clamp((171-z)/96));
      return [chest, 255-leg-neckWeight-ribWeight, neck, neckWeight, shoulder, leg, ribs, ribWeight];
    }
    if (z > 5) {
      const t = (z-5)/70;
      const front = Math.round(103*t), rear = Math.round(168*(1-t));
      return [ribs, 255-front-rear, chest, front, waist, rear];
    }
    if (z > -79) {
      const t = (z+79)/84, front = Math.round(87*t*t), rear = Math.round(246*(1-t));
      return [waist, 255-front-rear, ribs, front, root, rear];
    }
    const rear = Math.round(90*clamp((-105-z)/54));
    return [hip, rear, root, 255-rear];
  }
  const upper = [neck, 122, head, 82, chest, 51];
  const lower = [neck, 112, head, 39, chest, 104];
  let previous, first;
  for (let j = -20; j <= 20; j++) {
    const i = Math.abs(j), side = Math.sign(j);
    const a = i * Math.PI / 20, sin = Math.sin(a), cos = Math.cos(a);
    const u = i * 12.8;
    const ring = (t, r) => {
      const q = 12 + (r + 6) * cos + Math.max(0, cos) ** 4 * 10;
      return [side * r * sin, 372 + (t - q) * Math.SQRT1_2, 214 + (t + q) * Math.SQRT1_2];
    };
    const anchor = ring(-12, 79);
    const edge = station(yoke, i), mid = station(saddle, i), end = station(hem, i);
    const back = Math.max(0, i - 12) * Math.PI / 16;
    const dir = [
      Math.sin(clamp(i / 5) * Math.PI / 2) * Math.cos(back),
      Math.sin(back), Math.max(0, 1 - i / 5),
    ];
    const wave = Math.cos(i * Math.PI / 2) * Math.min(1, i/4);
    const shoulder = Math.max(0, 1-Math.abs(i-10.5)/6);
    const rim = offset(end, dir, wave * 8 + shoulder*39);
    rim[1] += 3 * Math.sin(i * 1.43);
    const vertexOn = (p, v) => vertex([side*p[0], p[1], p[2]], u, v, skin(p[2], side, i, v));
    const top = [Math.abs(anchor[0]), anchor[1], anchor[2]];
    const drape = offset(mid, dir, wave * 4 + shoulder*51);
    const sleeve = offset(edge, dir, 7);
    // First and last station share the centre-back edge, including UVs.
    const row = j === 20 ? first : [
      vertex(ring(20, 54), u, 151, upper),
      vertex(ring(25, 70), u, 157, upper),
      vertex(ring(22, 72), u, 163, upper),
      vertex(anchor, u, 189, lower),
      vertex(anchor, u, 6, lower),
      vertexOn(offset(mix(top, edge, .43), dir, 9), 23),
      vertexOn(sleeve, 41),
      vertexOn(edge, 52),
      vertexOn(drape, 81),
      vertexOn(mix(drape, rim, .44 + .34*Math.min(1, i/14)), 111),
      vertexOn(rim, 143),
      vertexOn(offset(rim, dir, -4), 148),
    ];
    if (previous) {
      for (let k = 0; k < row.length - 1; k++) {
        if (k === 3) continue; // Same edge, separate UV islands for leather and wool.
        indices.push(previous[k], previous[k+1], row[k], row[k], previous[k+1], row[k+1]);
      }
    } else first = row;
    previous = row;
  }
  // The paw seal and its bevel move as a unit with the collar. The recessed
  // back ring mounts into the collar instead of floating above the chest.
  const clasp = [chest, 87, neck, 116, head, 52];
  const medallion = (x, y, z, scale = 1) => vertex(
    [x, 296 + y * .999 - z * .045, 302 + z * .999 + y * .045],
    32 + x * scale, 224 - y * scale, clasp,
  );
  const center = medallion(0, 0, 16);
  let start, last;
  for (let i = 0; i <= 16; i++) {
    const a = i * Math.PI / 8, x = Math.cos(a), y = Math.sin(a);
    const rim = i === 16 ? start : [
      medallion(26*x, 26*y, 15),
      medallion(31*x, 31*y, 11),
      medallion(27*x, 27*y, -16, 30.8/27),
    ];
    if (last) {
      indices.push(
        center, last[0], rim[0],
        last[0], last[1], rim[0], last[1], rim[1], rim[0],
        last[1], last[2], rim[1], last[2], rim[2], rim[1],
      );
    } else start = rim;
    last = rim;
  }
  // Four normalized byte weights sum to exactly 255; no float padding.
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geometry.setAttribute('skinIndex',new Uint8BufferAttribute(joints,4));
  geometry.setAttribute('skinWeight',new Uint8BufferAttribute(weights,4,true));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createArgosCloak(dog, shade = material => material) {
  const equipped = dog.getObjectByName('ArgosCloak');
  if (equipped) return equipped;
  const body = dog.getObjectByProperty('isSkinnedMesh', true);
  if (!body) throw new Error('Argos cloak: expected the skinned boat dog');
  const geometry = tailor(body.skeleton);
  const surface = new MeshStandardMaterial({
    name: 'Argos · crimson mantle', map: loom(), side: DoubleSide,
  });
  const material = shade(surface);
  if (surface !== material) surface.dispose();
  const cloak = new SkinnedMesh(geometry, material);
  cloak.name = 'ArgosCloak';
  cloak.bind(body.skeleton, body.bindMatrix);
  // Cover bind, curled, upright and turning poses. A lazy sphere could
  // otherwise stick to the first pose. No CPU cloth or per-frame refit.
  cloak.boundingSphere = new Sphere(new Vector3(0, .5, -.35), .78);
  body.add(cloak);
  return cloak;
}
