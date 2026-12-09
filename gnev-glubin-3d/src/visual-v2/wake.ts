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

const MAX_SEGMENTS = 164;
const MAX_LIFE = 2.45;
const BREAK_TIME = .17;
const MIN_DISTANCE = .00001;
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
  private lastAdvance = -Infinity;
  age = 0;

  reset() {
    this.strips.length = 0;
    this.live = undefined;
    this.head = undefined;
    this.prior = undefined;
    this.progress = 0;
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
      this.head = pose;
      this.lastAdvance = this.age;
    }
    this.expire();
  }

  private finalize() {
    if (this.head && this.live && this.live[0] && length(this.head, this.live[0]) > MIN_DISTANCE) {
      this.live.unshift(this.head);
    }
    this.live = undefined;
    this.head = undefined;
  }

  private expire() {
    let count = 0;
    this.strips = this.strips.filter(strip => {
      while (strip.length > 0 && this.age - strip[strip.length - 1].time > MAX_LIFE) strip.pop();
      if (count >= MAX_SEGMENTS || !strip.length) {
        if (strip === this.live) this.finalize();
        return false;
      }
      const remaining = MAX_SEGMENTS - count;
      if (strip.length > remaining) strip.length = remaining;
      count += strip.length;
      return true;
    });
  }

  /** Newest first for drawing; the current exact stern is not quantized to knots. */
  get curves(): ReadonlyArray<ReadonlyArray<Knot>> {
    return this.strips.map(strip => strip === this.live && this.head && length(this.head, strip[0]) > MIN_DISTANCE
      ? [this.head, ...strip] : strip);
  }
}

const vertex = /* glsl */ `
  attribute vec4 a_wake;
  varying vec4 v_wake;
  varying vec2 v_map;
  uniform vec2 u_map;
  void main() {
    v_wake = a_wake;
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
  uniform vec3 u_jade;
  uniform vec3 u_mint;
  uniform vec3 u_foam;
  varying vec4 v_wake;
  varying vec2 v_map;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
      mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
  }
  float ribbon(float x, float center, float width, float feather) {
    return 1.0 - smoothstep(width, width + feather, abs(x - center));
  }
  float reach(float d) { return 1.0 - smoothstep(.49, .99, d); }

  void main() {
    // The safe water mask uses sprite-scene coordinates, like the shore pass.
    float dry = smoothstep(.025,.73,texture2D(u_mask, v_map).b);
    if (dry > .998) discard;

    float cross = v_wake.x;
    float age = v_wake.y;
    float force = v_wake.z;
    float along = v_wake.w;
    float fade = 1.0 - smoothstep(.38, 2.45, age);
    float stern = smoothstep(.008,.13,along);
    float t = u_time;
    vec2 flow = vec2(along * 17.0 - .41 * t, cross * 4.2 + .09 * t);
    float washNoise = noise(flow);
    float large = noise(flow * vec2(.43, .63) + vec2(3.2, 1.9));
    float tooth = noise(flow * vec2(2.7, 2.1) - vec2(.27 * t, 3.8));
    float sweep = (washNoise - .50) * (.025 + .066 * stern)
                + .026 * sin(18.9 * along + cross * 5.7 - .54 * t);

    // Both hull waves share the bend in the sampled path, then spread apart.
    float spread = .075 + .115 * smoothstep(0., .72, along / u_scale.x);
    float waveLife = stern * (1.0 - smoothstep(.98, 3.22, age));
    float breakup = noise(vec2(along * 41.0 + .7 * t, cross * 19.0));
    float waveOffset = (breakup - .5) * (.012 + .021 * age)
      + .009 * sin(along * 71.0 + cross * 8.0 - .31 * t);
    float outer = abs(cross) - spread + waveOffset;
    float shoulders = ribbon(outer, 0., .014, .030) * waveLife;
    float crests = ribbon(outer, 0., .004, .011) * waveLife
      * (.26 + .74 * smoothstep(.34, .76, .68 * washNoise + .32 * tooth));
    float wake = (shoulders * (.31 + .19 * washNoise) + crests * .73)
      * reach(along / u_scale.x);

    // Dense prop wash breaks into irregular foam flecks behind the stern.
    float foamLife = stern * (1.0 - smoothstep(.42, 1.72, age));
    float foamWidth = .028 + .050 * age;
    float meander = (noise(vec2(along * 18.0, 6.2)) - .5) * (.016 + .018 * age);
    float core = cross - meander;
    float widthMask = 1.0 - smoothstep(foamWidth * .31, foamWidth, abs(core));
    vec2 foamFlow = vec2(along * 43.0 - age * 1.3, cross * 13.0);
    float clots = noise(foamFlow);
    float tatters = noise(foamFlow * vec2(2.17, 2.65) + vec2(2.9, 7.3));
    float crumbs = noise(foamFlow * vec2(4.7, 4.2) + vec2(8.2, 1.1));
    float foam = smoothstep(.53, .78, clots * .69 + tatters * .31)
      * widthMask * foamLife * reach(along / u_scale.y);
    foam += smoothstep(.58, .81, crumbs * .52 + clots * .48)
      * foamLife * (1. - smoothstep(foamWidth * .36, foamWidth * 1.13, abs(core)))
      * .42 * reach(along / u_scale.y);
    float wash = foamLife * widthMask * (.35 + .38 * clots) * .26
      * reach(along / u_scale.y);

    // Alternating broken arcs travel outward from each oar stroke.
    float oarX = abs(cross) / max(.46, sqrt(u_scale.z));
    float cadence = along * 13.2 - .24 * t - .57 * oarX * oarX;
    float stroke = fract(cadence + .5 * step(0., cross));
    float arcs = ribbon(stroke, .54, .025 + .018 * washNoise, .047);
    float oars = arcs * smoothstep(.19, .30, oarX) * (1. - smoothstep(.55, .81, oarX))
      * smoothstep(.30, .71, large) * stern * reach(along / u_scale.z);

    float a = wake * u_opacity.x;
    float b = (foam + wash) * u_opacity.y;
    float c = oars * u_opacity.z;
    float total = a + b + c;
    float edge = 1.0 - smoothstep(.74, 1.0, abs(cross));
    float alpha = min(.66,total * 1.21) * (1.-dry) * edge * fade * force;
    if (alpha < .0015) discard;
    vec3 color = (u_jade * a + mix(u_mint,u_foam,.45) * b + u_mint * c) / max(.001,total);
    gl_FragColor = vec4(color * u_light, alpha);
    #include <colorspace_fragment>
  }
`;

interface Rail { x: number; y: number; nx: number; ny: number; width: number; age: number; power: number; along: number; }

export function createWake(mask: Texture, width: number, height: number) {
  const scene = new Scene();
  const trail = new WakeTrail();
  const uniforms = {
    u_mask: { value: mask },
    u_map: { value: new Vector2(width, height) },
    u_time: { value: 0 },
    u_light: { value: new Color(1,1,1) },
    u_opacity: { value: new Vector3() },
    u_scale: { value: new Vector3(1,1,1) },
    u_jade: { value: new Color('#61c5af') },
    u_mint: { value: new Color('#a7e4c8') },
    u_foam: { value: new Color('#e1f4dd') },
  };
  const geometry = new BufferGeometry();
  const positions = new Float32BufferAttribute(new Float32Array(MAX_SEGMENTS * 6 * 3), 3).setUsage(DynamicDrawUsage);
  const fields = new Float32BufferAttribute(new Float32Array(MAX_SEGMENTS * 6 * 4), 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('a_wake', fields);
  geometry.setDrawRange(0, 0);
  const material = new ShaderMaterial({
    uniforms, vertexShader: vertex, fragmentShader: fragment,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const rails: Rail[] = Array.from({ length: MAX_SEGMENTS + 1 }, () =>
    ({ x: 0, y: 0, nx: 0, ny: 0, width: 0, age: 0, power: 0, along: 0 }));
  let clock = 0;

  function update(frame: WakeFrame) {
    trail.update(frame);
    if (!frame.reducedMotion) clock += Math.max(0, frame.dt);
    uniforms.u_time.value = clock;
    const opacity = ({ enabled, opacity }: WakeLayerSettings) => enabled ? clamp(opacity / 100, 0, 1) : 0;
    const scale = ({ scale }: WakeLayerSettings) => clamp(scale / 100, .4, 2.2);
    const { glide, foam, oars } = frame.settings;
    uniforms.u_opacity.value.set(opacity(glide), opacity(foam), opacity(oars));
    uniforms.u_scale.value.set(scale(glide), scale(foam), scale(oars));
    const maxScale = Math.max(glide.enabled ? scale(glide) : 0, foam.enabled ? scale(foam) : 0, oars.enabled ? scale(oars) : 0);
    let cursor = 0;
    if (uniforms.u_opacity.value.lengthSq() > .00001) {
      for (const curve of trail.curves) {
        if (curve.length < 2) continue;
        let distance = 0;
        const unit = curve[0].unit;
        const lifespan = unit * 1.63;
        let last = 0;
        for (let i=0; i<curve.length && i<=MAX_SEGMENTS; i++) {
          const n=curve[i], a=curve[Math.max(0,i-1)], b=curve[Math.min(curve.length-1,i+1)];
          if (i) distance += length(n,a);
          // Keep the entire fade on the strip, but stop submitting invisible tail.
          const along = distance / lifespan;
          let dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
          if(len<MIN_DISTANCE){dx=b.x-n.x;dy=b.y-n.y;len=Math.hypot(dx,dy);}
          if(len<MIN_DISTANCE && i){dx=n.x-a.x;dy=n.y-a.y;len=Math.hypot(dx,dy);}
          const age=trail.age-n.time;
          const spread=(.022+.291*Math.pow(Math.min(along,1.3),.67)) * n.unit * n.beam;
          const rail=rails[i];
          rail.x=n.x; rail.y=n.y; rail.nx=dy/Math.max(len,MIN_DISTANCE); rail.ny=-dx/Math.max(len,MIN_DISTANCE);
          rail.width=spread; rail.age=age; rail.power=n.motion; rail.along=along;
          last=i;
          if (along > maxScale + .075) break;
        }
        const set = (r: Rail, side: number) => {
          positions.setXYZ(cursor,r.x+r.nx*side*r.width,r.y+r.ny*side*r.width,0);
          fields.setXYZW(cursor++,side,r.age,r.power,r.along);
        };
        for(let i=0;i<last && cursor<MAX_SEGMENTS*6;i++){
          const a=rails[i],b=rails[i+1];
          set(a,-1);set(a,1);set(b,-1);
          set(a,1);set(b,1);set(b,-1);
        }
      }
    }
    geometry.setDrawRange(0,cursor);
    if (cursor) {
      positions.needsUpdate = true;
      fields.needsUpdate = true;
    }
  }

  return {
    scene,
    update,
    setLight(light: Color) { uniforms.u_light.value.copy(light); },
    reset() { trail.reset(); geometry.setDrawRange(0,0); },
    dispose() { scene.remove(mesh); geometry.dispose(); material.dispose(); },
  };
}
