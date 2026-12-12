export const cloudVertex = `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * .5 + .5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const fogFragment = `
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 outColor;
uniform vec4 uView;
uniform vec2 uFogOffset, uWindOffset;
uniform float uFogOpacity, uFogDensity, uFogScale, uFogLength, uFogWidth, uFogDetail, uFogSoftness, uFogProtection, uFogDrift;
uniform vec3 uFogHighlight, uFogMidtone, uFogShadow, uTimeTint;
uniform vec4 uGroup[4];
float hash2(vec2 point) {
  vec3 p = fract(vec3(point.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float cloudNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 s = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash2(i), hash2(i + vec2(1.0, 0.0)), s.x),
    mix(hash2(i + vec2(0.0, 1.0)), hash2(i + 1.0), s.x),
    s.y
  );
}
float fbm(vec2 p) {
  mat2 rotate = mat2(1.62, 1.19, -1.19, 1.62);
  float sum = 0.57 * cloudNoise(p);
  p = rotate * p + 18.7;
  sum += 0.29 * cloudNoise(p);
  p = rotate * p + 11.1;
  return sum + 0.14 * cloudNoise(p);
}
struct FogRibbon {
  vec2 start;
  vec2 end;
  float bend;
  float width;
  float tail;
  float opacity;
  float filament;
  float seed;
};
struct FogPatch {
  vec2 center;
  vec2 radius;
  float angle;
  float opacity;
  float seed;
};

// Relief is expressed as gentle variation inside the vapor, with a transparent fringe.
vec4 fogTint(float alpha, float grain, float crest, float lightBias) {
  float lighting = clamp(.37 + lightBias + .31 * grain + .22 * crest, 0.0, .92);
  vec3 color = mix(mix(uFogMidtone, uFogShadow, .12), mix(uFogMidtone, uFogHighlight, .86), lighting);
  return vec4(mix(color, uFogHighlight, crest * .23), alpha);
}

vec4 fogRibbonAt(vec2 p, FogRibbon ribbon) {
  vec2 axis = ribbon.end - ribbon.start;
  float span = length(axis);
  vec2 tangent = axis / span;
  vec2 normal = vec2(-tangent.y, tangent.x);
  float scale = clamp(uFogScale, .55, 1.80);
  vec2 offset = p - (ribbon.start + ribbon.end) * .5;
  float along = .5 + dot(offset, tangent) / (span * scale * uFogLength);
  float cross = dot(offset, normal);
  if (along <= -.09 || along >= 1.09) return vec4(0.0);

  float fromStart = smoothstep(-.06, .23, along);
  float toEnd = 1.0 - smoothstep(mix(.53, .87, ribbon.tail), 1.07, along);
  float belly = mix(.76, 1.31, smoothstep(.03, .68, along));
  float width = ribbon.width * scale * uFogWidth * belly * mix(.65, 1.22, uFogDensity);
  float curve = ribbon.bend * sin(3.14159265 * clamp(along, 0.0, 1.0));
  curve += sin(along * 7.0 + ribbon.seed + uWindOffset.x * 2.6) * width * .23;
  curve += sin(uWindOffset.x * 2.35 + ribbon.seed) * width * .28 * uFogDrift;
  if (abs(cross - curve) > width * 2.75) return vec4(0.0);

  float flow = dot(uWindOffset, tangent) * 3.75 + span * .35 * uWindOffset.x;
  vec2 domain = vec2(along * (3.4 + span * 1.55) - flow, (cross - curve) / width);
  vec2 key = vec2(ribbon.seed, ribbon.seed * .37 - 8.5);
  float swell = fbm(domain * vec2(.91, 1.74) + key);
  float wave = cloudNoise(vec2(domain.x * .64, .62) + key);
  float z = domain.y + (swell - .5) * .47;
  float core = 1.0 - smoothstep(.055, .65 + .60 * uFogSoftness, abs(z) / mix(.70, 1.22, wave));
  float pocket = smoothstep(.15, .55, wave) * .37 + .63;

  // Separate narrow highlights dissolve into the main ribbon instead of tracing its whole edge.
  float thin = cloudNoise(domain * vec2(2.4, 9.9) + key * 1.77);
  float filament = smoothstep(.49, .85, thin)
    * smoothstep(.25, .65, swell) * exp(-4.3 * abs(z + .30))
    * ribbon.filament * uFogDetail;
  float tornEdge = mix(1.0, mix(.50, 1.0, smoothstep(.23, .62, swell)), uFogDetail * .64);
  float alpha = (core * pocket * tornEdge + filament * .34) * fromStart * toEnd * ribbon.opacity;
  float crest = filament * 1.6 + max(0.0, -z) * core * .44;
  return fogTint(alpha, swell, clamp(crest, 0.0, 1.0), .05);
}

vec4 fogPatchAt(vec2 p, FogPatch bank) {
  vec2 offset = p - bank.center;
  float orbit = uWindOffset.x * 1.65 + bank.seed;
  offset -= uFogDrift * vec2(.047 * sin(orbit), .024 * cos(orbit * .82));
  float cosine = cos(bank.angle);
  float sine = sin(bank.angle);
  vec2 q = mat2(cosine, -sine, sine, cosine) * offset;
  q /= bank.radius * uFogScale * mix(.75, 1.16, uFogDensity);
  if (dot(q, q) > 4.5) return vec4(0.0);

  vec2 key = vec2(bank.seed, bank.seed * .37 + 13.0);
  q.y += .10 * sin(q.x * 4.2 + orbit);
  vec2 domain = q * vec2(2.9, 3.8) + key - vec2(uWindOffset.x * 4.0, .0);
  float grain = fbm(domain);
  float strand = cloudNoise(domain * vec2(.72, 4.2));
  float margin = length(q) + (grain - .48) * mix(.24, .65, uFogDetail);
  float falloff = 1.0 - smoothstep(.03, .69 + .55 * uFogSoftness, margin);
  float alpha = bank.opacity * falloff * mix(.77, 1.0, grain);
  alpha *= mix(1.0, .62 + .38 * strand, uFogDetail * .53);
  float crest = smoothstep(.43, .76, grain) * smoothstep(.32, .90, strand) * .63;
  return fogTint(alpha, grain, crest, -.06);
}

vec4 fogOver(vec4 back, vec4 front) {
  float alpha = front.a + back.a * (1.0 - front.a);
  vec3 weighted = front.rgb * front.a + back.rgb * back.a * (1.0 - front.a);
  return vec4(weighted / max(.0001, alpha), alpha);
}

float fogClearance(vec2 p, vec2 landmark, vec2 radius, float retention) {
  return mix(retention, 1.0, smoothstep(.23, 1.35, length((p - landmark) / radius)));
}


vec2 inGroup(vec2 p, vec2 pivot, vec4 control) {
  return pivot + (p - pivot - control.xy) / control.z;
}

void main() {
  vec2 mapUv = uView.xy + vec2(vUv.x, 1.0-vUv.y) * uView.zw;
  vec2 world = mapUv * vec2(3.0, 1.6875);
  vec2 p = world - uFogOffset;
  vec4 fog = vec4(0.0);
  vec4 group = vec4(0.0);

  if (uGroup[0].w > .001) {
    vec2 q = inGroup(p, vec2(.36,.14), uGroup[0]);
    group = fogPatchAt(q, FogPatch(vec2(.08,.07), vec2(.37,.13), .22, .39, 3.8));
    group = fogOver(group, fogRibbonAt(q, FogRibbon(vec2(-.24,.07), vec2(1.02,.29), -.075, .068, .72, .44, .75, 12.7)));
    group = fogOver(group, fogRibbonAt(q, FogRibbon(vec2(.08,.17), vec2(.83,.27), -.023, .030, .84, .26, .96, 29.4)));
    group.a *= uGroup[0].w;
    fog = fogOver(fog, group);
  }
  if (uGroup[1].w > .001) {
    vec2 q = inGroup(p, vec2(2.84,.17), uGroup[1]);
    group = fogPatchAt(q, FogPatch(vec2(2.94,.09), vec2(.35,.15), .64, .41, 18.5));
    group = fogOver(group, fogRibbonAt(q, FogRibbon(vec2(2.41,.03), vec2(3.19,.39), -.11, .069, .81, .39, 1.0, 27.1)));
    group.a *= uGroup[1].w;
    fog = fogOver(fog, group);
  }
  if (uGroup[2].w > .001) {
    vec2 q = inGroup(p, vec2(2.47,1.25), uGroup[2]);
    group = fogPatchAt(q, FogPatch(vec2(2.57,1.42), vec2(.43,.134), -.35, .46, 22.7));
    group = fogOver(group, fogPatchAt(q, FogPatch(vec2(2.03,1.26), vec2(.31,.125), .18, .36, 11.3)));
    group = fogOver(group, fogPatchAt(q, FogPatch(vec2(2.88,.92), vec2(.27,.114), -.77, .35, 7.3)));
    group = fogOver(group, fogRibbonAt(q, FogRibbon(vec2(1.67,1.35), vec2(2.93,1.27), .11, .049, .65, .42, .93, 23.8)));
    group.a *= uGroup[2].w;
    fog = fogOver(fog, group);
  }
  if (uGroup[3].w > .001) {
    vec2 q = inGroup(p, vec2(.49,1.35), uGroup[3]);
    group = fogRibbonAt(q, FogRibbon(vec2(.12,1.55), vec2(.88,1.13), .04, .040, .64, .30, .71, 33.7));
    group.a *= uGroup[3].w;
    fog = fogOver(fog, group);
  }

  float gate = fogClearance(world, vec2(1.36,.22), vec2(.25,.13), .25);
  gate *= fogClearance(world, vec2(1.37,.88), vec2(.23,.18), .28);
  gate *= fogClearance(world, vec2(2.18,.47), vec2(.23,.19), .31);
  gate *= fogClearance(world, vec2(.36,1.29), vec2(.23,.18), .40);
  fog.a *= mix(1.0, gate, uFogProtection) * uFogOpacity * smoothstep(0.0,.13,uFogDensity);
  outColor = vec4(fog.rgb * uTimeTint, fog.a);
}
`;

export const crownFragment = `
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 outColor;

uniform vec4 uView, uBankView, uRim, uRimOffset;
uniform vec2 uCrownOffset, uWindOffset;
uniform vec3 uHighlight, uShadow, uLightDirection;
uniform float uProgress, uSeed, uTravel, uReach, uHeight, uThickness, uClumpSize, uSwells;
uniform float uDensity, uDetail, uSoftness, uLight, uShadowDepth, uClearCenter, uIntroCover;
uniform int uSamples, uLightSamples;
uniform bool uRoundedVignette;
const float elevationSine=.791285;
const float cameraSlope=850.0/1100.0;
float hash2(vec2 point) {
  vec3 p = fract(vec3(point.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float cloudNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 s = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash2(i), hash2(i + vec2(1.0, 0.0)), s.x),
    mix(hash2(i + vec2(0.0, 1.0)), hash2(i + 1.0), s.x),
    s.y
  );
}
float fbm(vec2 p) {
  mat2 rotate = mat2(1.62, 1.19, -1.19, 1.62);
  float sum = 0.57 * cloudNoise(p);
  p = rotate * p + 18.7;
  sum += 0.29 * cloudNoise(p);
  p = rotate * p + 11.1;
  return sum + 0.14 * cloudNoise(p);
}
float volumeHash(vec3 p) {
  vec3 f = fract(p * vec3(.1031, .1030, .0973));
  f += dot(f, f.yxz + 33.33);
  return fract((f.x + f.y) * f.z);
}

float volumeNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 low = mix(vec2(volumeHash(i), volumeHash(i + vec3(0,1,0))),
    vec2(volumeHash(i + vec3(1,0,0)), volumeHash(i + vec3(1,1,0))), f.x);
  vec2 high = mix(vec2(volumeHash(i + vec3(0,0,1)), volumeHash(i + vec3(0,1,1))),
    vec2(volumeHash(i + vec3(1,0,1)), volumeHash(i + vec3(1,1,1))), f.x);
  return mix(mix(low.x, low.y, f.y), mix(high.x, high.y, f.y), f.z);
}

float smoothJoin(float a, float b, float softness) {
  float h = max(softness - abs(a - b), 0.0) / softness;
  return max(a, b) + h * h * softness * .25;
}


float bankField(float d, float t, float height, float side, float ratio, float inset) {
  if (ratio < .001) return -3.0;
  float width = .1335 * uReach * ratio;
  float lateral = d - inset + (1.0-uProgress) * uTravel;
  if (lateral > width * 1.80 + .075) return -3.0;
  float key = fract(uSeed * .17371 + side * .3427);
  float flow = (side < 1.5 ? uWindOffset.y : uWindOffset.x) * .15;
  if (side == 1.0 || side == 2.0) flow = -flow;
  t /= uClumpSize;
  float terrain = cloudNoise(vec2(t * 5.3 - flow, 3.2 + key * 30.0));
  float detail = cloudNoise(vec2(t * 11.6 + 12.2 - flow, 43.1 + key * 16.0));
  float swell = smoothstep(.17, .81, terrain * .69 + detail * .31) * uSwells;
  float bands = sin(t * 11.6 + key * 7.3) * min(1.1, uSwells);
  lateral += side == 3.0 ? .055 : 0.0;
  float nose = (lateral + .036 - bands * .009) / width;
  float depth = (height - .126 * uHeight - .010 * bands) / (.094 * uThickness);
  float shelf = 1.0 - nose * nose - depth * depth;
  float radius = width * (.67 + .23 * swell);
  float rise = (height - .202 * uHeight - .027 * swell) / ((.068 + .019 * swell) * uThickness);
  float shoulder = (lateral + .025 - (.015 + .027 * swell)) / radius;
  float peaks = .47 + .61 * swell - shoulder * shoulder - rise * rise;
  return smoothJoin(shelf, peaks, .33);
}

// One superelliptical volume around a clear opening. Sample a 2D noise
// field on the direction vector, not four edge IDs or an angle with a seam.
float vignetteField(vec2 uv, float height) {
  vec2 p = (uv - .5) * 2.0;
  vec2 ap = abs(p);
  float radial = pow(pow(ap.x, 3.2) + pow(ap.y, 3.2), 1.0 / 3.2);
  vec2 dir = p / max(length(p), .00001);
  vec2 weight = dir * dir;
  float ratio = dot(weight, vec2(p.x < 0.0 ? uRim.x : uRim.y, p.y < 0.0 ? uRim.z : uRim.w));
  if (ratio < .001) return -3.0;
  float inset = dot(weight, vec2(p.x < 0.0 ? uRimOffset.x : uRimOffset.y, p.y < 0.0 ? uRimOffset.z : uRimOffset.w));
  float width = .135 * uReach * ratio;
  float inside = .5 * (1.0 - radial) + (1.0 - uProgress) * uTravel - inset;
  if (inside > width * 1.65 + .035) return -3.0;
  vec2 q = dir * 3.4 / uClumpSize + vec2(fract(uSeed * .271), fract(uSeed * .119)) * 29.0 - uWindOffset * .17;
  float swell = (cloudNoise(q) * .68 + cloudNoise(q * 2.5 + 13.0) * .32 - .5) * uSwells;
  float shoulder = max(0.0, inside / width - swell * .42);
  float rise = (height - (.153 + .036 * swell) * uHeight) / (.10 * uThickness);
  return 1.0 + .48 * swell - shoulder * shoulder - rise * rise;
}

float cloudField(vec3 point) {
  vec2 plan = vec2(point.x, (point.y - .157 * uHeight * cameraSlope) * elevationSine);
  vec2 mapUv = plan / vec2(1.0, .5625) + .5;
  vec2 uv = (mapUv - uBankView.xy - uCrownOffset) / uBankView.zw;
  float rim = -3.0;
  if (uProgress > .001) {
    if (uRoundedVignette) rim = vignetteField(uv, point.z);
    else {
      float west = bankField(uv.x, uv.y, point.z, 0.0, uRim.x, uRimOffset.x);
      float east = bankField(1.0-uv.x, 1.0-uv.y, point.z, 1.0, uRim.y, uRimOffset.y);
      float north = bankField(uv.y, 1.0-uv.x, point.z, 2.0, uRim.z, uRimOffset.z);
      float south = bankField(1.0-uv.y, uv.x, point.z, 3.0, uRim.w, uRimOffset.w);
      rim = smoothJoin(smoothJoin(west, east, .28), smoothJoin(north, south, .28), .38);
    }
  }
  if (uIntroCover <= .001) return rim;
  vec2 screen = (mapUv - uView.xy) / uView.zw;
  vec2 flow = plan * vec2(17.0, 20.0) - uWindOffset * .55 + fract(uSeed * .173) * 28.0;
  float swell = fbm(flow);
  float innerEdge = mix(1.28, -.36, uIntroCover);
  float distanceFromCenter = abs(screen.x - .5) * 2.0 + (swell - .5) * .28;
  float spread = smoothstep(innerEdge - .08, innerEdge + .16, distanceFromCenter);
  float rise = (point.z - (.157 + (swell - .5) * .11) * uHeight) / (.105 * uThickness);
  float sheet = .55 + swell * .94 - rise * rise;
  return max(rim, mix(-3.0, sheet, spread));
}
float cloudDensity(vec3 point, float support) {
  vec3 q = point - vec3(uWindOffset.x * .081, uWindOffset.y * .083, 0.0);
  q += vec3(fract(uSeed * .103), fract(uSeed * .193), .52) * 2.3;
  float billows = volumeNoise(q * vec3(24.0, 25.0, 31.0));
  float fine = volumeNoise(q * vec3(57.0, 59.0, 69.0) + 8.3);
  float erosion = (billows - .56) * .87 + (fine - .54) * .27;
  erosion *= uDetail;
  return smoothstep(.10 - .29 * uSoftness, .34 + .24 * uSoftness, support + erosion);
}


void main() {
  vec2 screen = vec2(vUv.x, 1.0-vUv.y);
  vec2 mapUv = uView.xy + screen * uView.zw;
  outColor = vec4(0.0);
  if (max(uProgress, uIntroCover) <= .001) return;
  vec2 ground = (mapUv - .5) * vec2(1.0, .5625 / elevationSine);
  float visibility = smoothstep(.015, .30, max(uProgress, uIntroCover));
  float top = .254 * uHeight + .109 * uThickness + max(0.0, uSwells-1.0) * .03;
  float bottom = max(.001, .126 * uHeight - .108 * uThickness);
  float heightStep = (top - bottom) / float(uSamples);
  float rayStep = heightStep / elevationSine;
  float jitter = (cloudNoise(ground * 61.3 + .7) - .5) * .52;
  float extinction = mix(uDensity, max(uDensity, 1.55), uIntroCover) * 58.35;
  vec4 sum = vec4(0.0);

  for (int i = 0; i < 36; i++) {
    if (i >= uSamples) break;
    float z = top - (float(i) + .5 + jitter) * heightStep;
    vec3 point = vec3(ground.x, ground.y + z * cameraSlope, z);
    float support = cloudField(point);
    if (support < -1.05) continue;
    float density = cloudDensity(point, support) * visibility;
    if (density < .005) continue;
    float near = 0.0, far = 0.0;
    if (uLightSamples > 0) near = clamp(cloudField(point + uLightDirection * .033) + .06, 0.0, 1.0);
    if (uLightSamples > 1) far = clamp(cloudField(point + uLightDirection * .091) + .02, 0.0, 1.0);
    float lift = clamp((support - near) * .38, 0.0, .24);
    float light = exp(-(near * .68 + far * .32) * 3.16 * uShadowDepth);
    float relief = cloudNoise(point.xy * 55.0 + vec2(z * 51.4, -z * 39.2));
    float litAmount = clamp(.09 + .79 * light + .14 * relief + lift, 0.0, 1.0);
    vec3 shaded = clamp(mix(uShadow, uHighlight, litAmount) * uLight, 0.0, 1.0);
    float alpha = 1.0 - exp(-extinction * density * rayStep);
    float transfer = (1.0 - sum.a) * alpha;
    sum += vec4(shaded * transfer, transfer);
    if (sum.a > .996) break;
  }

  float distanceToCenter = length((screen - .5) / vec2(.29,.31));
  float centerGate = mix(1.0, smoothstep(.70,1.42,distanceToCenter), uClearCenter * (1.0 - uIntroCover));
  outColor = sum * centerGate;
}
`;

export const cloudComposite = `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uVolume;
uniform float uOpacity, uIntroCover;
uniform vec3 uTimeTint, uSky;
void main() {
  vec4 cloud = texture(uVolume,vUv);
  float backing = smoothstep(.79, .99, uIntroCover) * (1.0 - cloud.a);
  outColor = vec4((cloud.rgb + uSky * backing) * uTimeTint, cloud.a + backing) * uOpacity;
}
`;
