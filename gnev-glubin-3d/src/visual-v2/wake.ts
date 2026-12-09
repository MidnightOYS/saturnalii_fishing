import {
  BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Mesh, Scene,
  ShaderMaterial, Texture, Vector2, Vector3,
} from 'three';

export interface WakeStern {
  /** Map pixels in the orthographic sprite scene, with Y pointing up. */
  x: number;
  y: number;
  xx: number;
  xy: number;
  yx: number;
  yy: number;
}

export interface WakeLayerSettings { enabled: boolean; scale: number; opacity: number; }
export type WakeSettings = Record<'glide' | 'foam' | 'oars', WakeLayerSettings>;

export interface WakeFrame {
  stern: WakeStern;
  boatScale: number;
  boatLength: number;
  /** Smooth envelope from the actual accepted boat translation. */
  motion: number;
  /** True while the boat advances; rotating in place never deposits a wake. */
  moving: boolean;
  dt: number;
  reducedMotion: boolean;
  settings: WakeSettings;
}

interface Knot {
  x: number;
  y: number;
  time: number;
  motion: number;
  /** Hull length at emission; old water is not retroactively rescaled. */
  unit: number;
  beam: number;
}

const MAX_KNOTS = 640;
const MAX_LIFE = 3.25;
const OAR_LIFE = 2.58;
const OAR_INTERVAL = .34;
const PREVIEW_HULL = 58;
const MAX_STROKES = Math.ceil(OAR_LIFE / OAR_INTERVAL) + 1;
const BREAK_TIME = .17;
const MIN_DISTANCE = .00001;
interface Stroke {
  x: number;
  y: number;
  fx: number;
  fy: number;
  side: number;
  unit: number;
  time: number;
  motion: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const length = (a: Knot, b: Knot) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * A distance-sampled, world-fixed trail. Its head follows the projected GLB
 * socket every frame; older knots remain on the water even as the hull turns.
 */
export class WakeTrail {
  private strips: Knot[][] = [];
  private live: Knot[] | undefined;
  private head: Knot | undefined;
  private prior: Knot | undefined;
  private progress = 0;
  private oars: Stroke[] = [];
  private nextStroke = 0;
  private side = 1;
  private lastAdvance = -Infinity;
  age = 0;

  reset() {
    this.strips.length = 0;
    this.live = undefined;
    this.head = undefined;
    this.prior = undefined;
    this.progress = 0;
    this.oars.length = 0;
    this.nextStroke = 0;
    this.side = 1;
    this.lastAdvance = -Infinity;
    this.age = 0;
  }

  update(frame: WakeFrame) {
    this.age += clamp(frame.dt, 0, .1);
    const unit = Math.max(12, frame.boatLength * frame.boatScale);
    // Across-hull projection is shorter when sailing east/west. It affects
    // spread, but not the aft socket or distance history.
    const beam = clamp(Math.hypot(frame.stern.yx, frame.stern.yy) / Math.max(.02, frame.boatScale), .62, 1.05);
    const pose: Knot = { x: frame.stern.x, y: frame.stern.y, time: this.age, unit, beam,
      motion: clamp(frame.motion, 0, 1) };
    const previous = this.prior;
    this.prior = pose;
    const spacing = clamp(unit * .031, 1.6, 6);
    if (!Number.isFinite(pose.x + pose.y)) { this.reset(); return; }
    const step = previous ? length(previous, pose) : 0;
    if (step > Math.max(95, unit * 1.35)) {
      // Reset/teleport (or an unloaded render frame) is not a track.
      this.reset();
      this.prior = { ...pose, time: 0 };
      return;
    }
    const emerging = frame.moving && frame.motion > .012;
    if (!emerging) {
      // A settled trail should decay in place instead of attaching to a hull
      // that may now be pointing in a completely different direction.
      if (this.head && this.live && this.age - this.lastAdvance > BREAK_TIME) {
        this.finalize();
      }
      this.expire();
      return;
    }
    if (!this.live || !this.head || this.age - this.lastAdvance > BREAK_TIME) {
      this.finalize();
      const seed = previous && step > MIN_DISTANCE ? { ...previous, motion: Math.max(previous.motion, pose.motion * .72) } : pose;
      this.live = [seed];
      this.strips.unshift(this.live);
      this.progress = 0;
      this.nextStroke = this.age + .15;
      this.head = seed;
    }
    const end = this.head;
    const d = length(end, pose);
    if (d > MIN_DISTANCE) {
      const first = spacing - this.progress % spacing;
      for (let offset = first; offset <= d; offset += spacing) {
        const a = clamp(offset / d, 0, 1);
        this.live.unshift({
          x: mix(end.x, pose.x, a), y: mix(end.y, pose.y, a),
          time: mix(end.time, pose.time, a), motion: mix(end.motion, pose.motion, a),
          unit: mix(end.unit, pose.unit, a), beam: mix(end.beam, pose.beam, a),
        });
      }
      this.progress = (this.progress + d) % spacing;
      if (this.age >= this.nextStroke) {
        this.addStroke(end, pose, frame.stern, this.nextStroke);
        this.nextStroke = this.age - this.nextStroke < OAR_INTERVAL
          ? this.nextStroke + OAR_INTERVAL : this.age + OAR_INTERVAL;
      }
      this.head = pose;
      this.lastAdvance = this.age;
    }
    this.expire();
  }

  private addStroke(previous: Knot, pose: Knot, stern: WakeStern, time: number) {
    const forwardLength = Math.hypot(stern.xx, stern.xy);
    if (forwardLength < MIN_DISTANCE) return;
    const t = clamp((time - previous.time) / Math.max(MIN_DISTANCE, pose.time - previous.time), 0, 1);
    const fx = stern.xx / forwardLength;
    const fy = stern.xy / forwardLength;
    // The projected stern is behind the oarlocks. The birth point stays on the map.
    const ahead = pose.unit * 19 / PREVIEW_HULL;
    this.oars.push({
      x: mix(previous.x, pose.x, t) + fx * ahead,
      y: mix(previous.y, pose.y, t) + fy * ahead,
      fx, fy, side: this.side, unit: pose.unit, time, motion: mix(previous.motion, pose.motion, t),
    });
    this.side *= -1;
  }

  private finalize() {
    if (this.head && this.live && this.live[0] && length(this.head, this.live[0]) > MIN_DISTANCE) {
      this.live.unshift(this.head);
    }
    this.live = undefined;
    this.head = undefined;
  }

  private expire() {
    while (this.oars.length && this.age - this.oars[0].time >= OAR_LIFE) this.oars.shift();
    let count = 0;
    this.strips = this.strips.filter(strip => {
      while (strip.length > 0 && this.age - strip[strip.length - 1].time > MAX_LIFE) strip.pop();
      if (count >= MAX_KNOTS || !strip.length) {
        if (strip === this.live) this.finalize();
        return false;
      }
      const remaining = MAX_KNOTS - count;
      if (strip.length > remaining) strip.length = remaining;
      count += strip.length;
      return true;
    });
  }

  get strokes(): readonly Stroke[] { return this.oars; }

  /** Newest first for drawing; the current exact stern is not quantized to knots. */
  get curves(): ReadonlyArray<ReadonlyArray<Knot>> {
    return this.strips.map(strip => strip === this.live && this.head && length(this.head, strip[0]) > MIN_DISTANCE
      ? [this.head, ...strip] : strip);
  }
}

const vertex = /* glsl */ `
  attribute vec4 a_wake;
  attribute float a_oar;
  varying vec4 v_wake;
  varying float v_oar;
  varying vec2 v_map;
  uniform vec2 u_map;
  void main() {
    v_wake = a_wake;
    v_oar = a_oar;
    v_map = position.xy / u_map;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D u_mask;
  uniform float u_time;
  uniform vec3 u_light;
  uniform vec3 u_opacity;
  uniform vec3 u_scale;
  uniform vec3 u_water;
  uniform vec3 u_glint;
  uniform vec3 u_foam;
  uniform vec3 u_ivory;
  varying vec4 v_wake;
  varying float v_oar;
  varying vec2 v_map;

  float hash(vec2 p) {
    vec3 n = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
    n += dot(n, n.yzx + 33.33);
    return fract((n.x + n.y) * n.z);
  }

  float noise(vec2 p) {
    vec2 base = floor(p);
    vec2 f = fract(p);
    vec2 s = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(base), hash(base + vec2(1.0, 0.0)), s.x),
      mix(hash(base + vec2(0.0, 1.0)), hash(base + 1.0), s.x), s.y);
  }

  float band(float distance, float width, float feather) {
    return 1.0 - smoothstep(width, width + feather, abs(distance));
  }

  vec4 over(vec4 base, vec3 color, float a) {
    a = clamp(a, 0.0, 1.0);
    return vec4(mix(base.rgb, color, a), a + base.a * (1.0 - a));
  }

  // x: cross-track distance in preview units, y: age, z: motion, w: birth time.
  vec4 hullWake() {
    float cross = v_wake.x;
    float age = v_wake.y;
    float born = v_wake.w;
    float hullFade = v_wake.z * smoothstep(.012, .125, age);
    float phase = born * 12.0;
    float side = step(0.0, cross);
    float cut = noise(vec2(phase * 1.32, side * 13.0 + .11 * u_time));
    float tooth = noise(vec2(phase * 3.1 + 7.0, side * 29.0));

    float wingLife = u_opacity.x * hullFade * (1.0 - smoothstep(.98, 3.22, age));
    float spread = 8.0 + 10.2 * age + 9.0 * smoothstep(0.0, 1.85, age);
    float wing = abs(cross / u_scale.x) - spread + (cut - .5) * 4.4 + sin(phase * .61 + side * 1.7);
    float shoulder = band(wing + 2.8, 1.45, 4.5) * wingLife;
    float crest = band(wing, .62, 1.35) * wingLife * (.29 + .61 * smoothstep(.27, .67, cut * .75 + tooth * .25));
    float echo = band(wing - 5.2, .30, 1.35) * wingLife * smoothstep(.28, .82, cut);

    float foamLife = u_opacity.y * hullFade * (1.0 - smoothstep(.42, 1.72, age));
    float washWidth = 6.0 + 10.2 * age;
    float meander = (noise(vec2(born * 7.9, 6.2)) - .5) * (5.0 + 6.0 * age);
    float foamCross = cross / u_scale.y;
    float core = foamCross - meander;
    float widthMask = 1.0 - smoothstep(washWidth * .31, washWidth, abs(core));
    vec2 flow = vec2(born * 24.0 - age * 1.3, foamCross * .36);
    float clots = noise(flow);
    float tatters = noise(flow * vec2(2.17, 2.65) + vec2(2.9, 7.3));
    float crumbs = noise(flow * vec2(4.7, 4.2) + vec2(8.2, 1.1));
    float white = smoothstep(.53, .78, clots * .69 + tatters * .31) * widthMask * foamLife;
    float wash = foamLife * widthMask * (.35 + .38 * clots);
    float flecks = smoothstep(.58, .81, crumbs * .52 + clots * .48)
      * foamLife * (1.0 - smoothstep(washWidth * .36, washWidth * 1.13, abs(core)));

    vec4 result = over(vec4(0.0), u_water, shoulder * .38);
    result = over(result, u_glint, echo * .38 + wash * .51);
    result = over(result, u_foam, crest * .59);
    return over(result, mix(u_foam, u_ivory, .40), white * .85 + flecks * .40);
  }

  // xy: coordinates in the stroke plane, z: age, w: signed motion.
  vec4 oarWake() {
    vec2 local = v_wake.xy;
    float age = v_wake.z;
    float side = sign(v_wake.w);
    float growth = smoothstep(0.0, 2.6, age);
    vec2 major = vec2(9.0, 4.2) + vec2(17.0, 10.0) * growth;
    vec2 q = local / major;
    float envelope = smoothstep(.015, .18, age) * (1.0 - smoothstep(.82, 2.58, age))
      * abs(v_wake.w) * u_opacity.z;
    float ends = smoothstep(.27, .63, q.y) * (1.0 - smoothstep(.74, 1.07, abs(q.x + .14 * side)));
    float broken = mix(.53, 1.0, noise(local * vec2(.29, .21) + vec2(side * 31.0, 0.0)));
    float localRadius = length(q);
    float outerRadius = length(local / (major + vec2(4.0, 3.2)));
    float thirdRadius = length(local / (major + vec2(8.0, 6.4)));
    float shade = band(localRadius - .88, .043, .18) * envelope * ends;
    float crest = (band(localRadius - 1.0, .026, .095) * .55
      + band(outerRadius - 1.0, .024, .077) * .28) * envelope * ends * broken;
    float echo = band(thirdRadius - 1.0, .04, .09) * envelope * ends * broken;

    vec4 result = over(vec4(0.0), u_water, shade * .15);
    result = over(result, u_glint, echo * .29);
    return over(result, u_foam, crest * .62);
  }

  vec3 displayToLinear(vec3 color) {
    return mix(color / 12.92, pow((color + .055) / 1.055, vec3(2.4)), step(vec3(.04045), color));
  }

  void main() {
    float wet = 1.0 - smoothstep(.025,.73,texture2D(u_mask, v_map).b);
    if (wet < .002) discard;
    vec4 wake = v_oar > .5 ? oarWake() : hullWake();
    if (wake.a * wet < .0015) discard;
    gl_FragColor = vec4(displayToLinear(wake.rgb / wake.a) * u_light, wake.a * wet);
    #include <colorspace_fragment>
  }
`;

interface Rail extends Knot {
  nx: number;
  ny: number;
  width: number;
}

const TRIANGLES = [0, 1, 2, 1, 3, 2] as const;

export function createWake(mask: Texture, width: number, height: number) {
  const scene = new Scene();
  const trail = new WakeTrail();
  const paletteColor = (hex: string) => new Color(hex).convertLinearToSRGB();
  const uniforms = {
    u_mask: { value: mask },
    u_map: { value: new Vector2(width, height) },
    u_time: { value: 0 },
    u_light: { value: new Color(1, 1, 1) },
    u_opacity: { value: new Vector3() },
    u_scale: { value: new Vector3(1, 1, 1) },
    // Visual V2 semantic colors: deep water, water glint, foam and ivory.
    u_water: { value: paletteColor('#0D2928') },
    u_glint: { value: paletteColor('#44756B') },
    u_foam: { value: paletteColor('#9CCDD1') },
    u_ivory: { value: paletteColor('#F5E8D7') },
  };
  const geometry = new BufferGeometry();
  // Each surviving knot can contribute one quad. Reserve space for both end caps per strip.
  const capacity = (2 * MAX_KNOTS + MAX_STROKES + 4) * 6;
  const positions = new Float32BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage);
  const fields = new Float32BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
  const kinds = new Float32BufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('a_wake', fields);
  geometry.setAttribute('a_oar', kinds);
  geometry.setDrawRange(0, 0);
  const material = new ShaderMaterial({
    uniforms, vertexShader: vertex, fragmentShader: fragment,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  let clock = 0;
  let cursor = 0;

  function writeOar(stroke: Stroke, size: number) {
    const age = trail.age - stroke.time;
    const { fx, fy, side } = stroke;
    const worldScale = stroke.unit / PREVIEW_HULL;
    const centerX = stroke.x + worldScale * (-fx * age * 4.5 - fy * side * (13 + age * 11) * size);
    const centerY = stroke.y + worldScale * (-fy * age * 4.5 + fx * side * (13 + age * 11) * size);
    const angle = Math.atan2(fy, fx) + side * .32;
    const tx = Math.cos(angle), ty = Math.sin(angle);
    const corners = [[-42, 0], [42, 0], [-42, 34], [42, 34]];
    for (const index of TRIANGLES) {
      const [x, y] = corners[side > 0 ? index : index ^ 1];
      const px = centerX + (x * tx - y * ty * side) * worldScale * size;
      const py = centerY + (x * ty + y * tx * side) * worldScale * size;
      positions.setXYZ(cursor, px, py, 0);
      fields.setXYZW(cursor, x, y, age, stroke.motion * side);
      kinds.setX(cursor++, 1);
    }
  }

  function writeRail(rail: Rail, side: number) {
    const cross = rail.width * side;
    const worldOffset = cross * rail.unit * rail.beam / PREVIEW_HULL;
    positions.setXYZ(cursor, rail.x + rail.nx * worldOffset, rail.y + rail.ny * worldOffset, 0);
    fields.setXYZW(cursor, cross, trail.age - rail.time, rail.motion, rail.time);
    kinds.setX(cursor++, 0);
  }

  function writeSegment(a: Rail, b: Rail) {
    writeRail(a, -1); writeRail(a, 1); writeRail(b, -1);
    writeRail(a, 1); writeRail(b, 1); writeRail(b, -1);
  }

  function writeHull(curve: readonly Knot[], life: number) {
    let last: Rail | undefined;
    for (const [i, knot] of curve.entries()) {
      const before = curve[Math.max(0, i - 1)];
      const after = curve[Math.min(curve.length - 1, i + 1)];
      let dx = before.x - after.x, dy = before.y - after.y;
      if (Math.hypot(dx, dy) < MIN_DISTANCE) {
        dx = before.x - knot.x;
        dy = before.y - knot.y;
      }
      if (Math.hypot(dx, dy) < MIN_DISTANCE) {
        dx = knot.x - after.x;
        dy = knot.y - after.y;
      }
      const distance = Math.max(MIN_DISTANCE, Math.hypot(dx, dy));
      const age = trail.age - knot.time;
      const wingWidth = uniforms.u_opacity.value.x > 0
        ? (19 + 10.2 * age + 9 * clamp(age / 1.85, 0, 1)) * uniforms.u_scale.value.x : 0;
      const foamWidth = uniforms.u_opacity.value.y > 0
        ? (12 + 15 * age) * uniforms.u_scale.value.y : 0;
      const rail = { ...knot, width: Math.max(wingWidth, foamWidth),
        nx: -dy / distance, ny: dx / distance };
      if (last) writeSegment(last, rail);
      else {
        const cap = knot.unit * .14 / distance;
        writeSegment({ ...rail, x: rail.x + dx * cap, y: rail.y + dy * cap, motion: 0 }, rail);
      }
      if (i === curve.length - 1 || age >= life) {
        const cap = knot.unit * .14 / distance;
        writeSegment(rail, { ...rail, x: rail.x - dx * cap, y: rail.y - dy * cap, motion: 0 });
        break;
      }
      last = rail;
    }
  }

  function update(frame: WakeFrame) {
    trail.update(frame);
    if (!frame.reducedMotion) clock += clamp(frame.dt, 0, .1);
    uniforms.u_time.value = clock;
    const opacity = ({ enabled, opacity }: WakeLayerSettings) => enabled ? clamp(opacity / 100, 0, 1) : 0;
    const scale = ({ scale }: WakeLayerSettings) => clamp(scale / 100, .4, 2.2);
    const { glide, foam, oars } = frame.settings;
    const wingOpacity = opacity(glide), foamOpacity = opacity(foam), oarOpacity = opacity(oars);
    const wingSize = scale(glide), foamSize = scale(foam), oarSize = scale(oars);
    uniforms.u_opacity.value.set(wingOpacity, foamOpacity, oarOpacity);
    uniforms.u_scale.value.set(wingSize, foamSize, oarSize);
    cursor = 0;
    // Stamp quads and the hull ribbons share one mesh and one shader draw.
    if (oarOpacity > 0) for (const stroke of trail.strokes) writeOar(stroke, oarSize);
    if (wingOpacity > 0 || foamOpacity > 0) {
      const life = wingOpacity > 0 ? MAX_LIFE : 1.72;
      for (const curve of trail.curves) {
        if (curve.length > 1) writeHull(curve, life);
      }
    }
    geometry.setDrawRange(0, cursor);
    if (cursor) {
      for (const attribute of [positions, fields, kinds]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, cursor * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
  }

  return {
    scene,
    update,
    setLight(light: Color) { uniforms.u_light.value.copy(light); },
    reset() { trail.reset(); clock = 0; geometry.setDrawRange(0, 0); },
    dispose() { scene.remove(mesh); geometry.dispose(); material.dispose(); },
  };
}
