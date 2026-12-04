export const fishingSpotShader = /* glsl */ `
uniform int u_fishMode;
uniform vec3 u_fishNormalColor;
uniform vec3 u_fishSpecialColor;
uniform vec3 u_fishLightColor;
uniform float u_fishTime;
uniform float u_fishSweep;
uniform float u_fishOrbit;
uniform float u_fishPulsePhase;
uniform vec3 u_fishCenter;   // size, brightness, pulse depth
uniform vec2 u_fishEdge;     // brightness, contrast
const float FISH_TAU = 6.28318530718;

float fishLine(float distance, float width, float feather) {
  return 1. - smoothstep(width, width + feather, abs(distance));
}

float fishHalo(float distance, float width) {
  float normalized = distance / width;
  return exp(-normalized * normalized);
}

float fishRandom(vec2 cell) {
  vec3 v = fract(vec3(cell.xyx) * .1031);
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

vec2 fishRotate(vec2 point, float angle) {
  float s = sin(angle), c = cos(angle);
  return vec2(c*point.x-s*point.y, s*point.x+c*point.y);
}

float fishCrest(vec2 p, float t) {
  return sin(p.y*11.4 + p.x*5.25 + .96*sin(p.x*7.4-t*.66) - t*1.72);
}

vec2 fishScanner(vec2 p, float t, float seed, float focus) {
  vec2 q = fishRotate(p, -.24);
  float scan = mix(-1.30, 1.32, fract(u_fishSweep + seed*.49)) + .065*sin(q.y*7. + t);
  float offset = scan - q.x;
  vec2 grid = q * vec2(12., 10.);
  grid.x += .37*mod(floor(grid.y), 2.);
  vec2 cell = fract(grid) - .5;
  float random = fishRandom(floor(grid));
  float dash = fishLine(cell.x, .27 + .17*random, .09) * fishLine(cell.y, .075 + .048*random, .07);
  float after = exp(-max(0., offset)*6.7) * smoothstep(-.09, .055, offset);
  float beam = fishHalo(offset, .10) * (.28 + .72*smoothstep(-.25, .6, fishCrest(p, t)));
  float bright = dash*(.22 + 1.10*after + .36*beam*focus);
  float scatter = .23*beam + .15*after*fishLine(cell.y, .07, .27) + .09*dash;
  return vec2(bright, scatter);
}

float fishOrbitRadius(float angle) {
  return .88 + .043*sin(3.*angle+.7) + .025*sin(5.*angle-1.);
}

vec3 fishFirefly(vec2 p, float t, float seed, vec3 warmCore) {
  float angle = u_fishOrbit + seed*2.08 - .73;
  vec2 head = fishOrbitRadius(angle)*vec2(cos(angle),sin(angle));
  float distanceToHead = length(p-head);
  float blink = .64 + .36*pow(.5+.5*sin(t*8.6), 2.);
  float contrast = u_fishEdge.y;
  float core = 1.53*fishHalo(distanceToHead,.034)*sqrt(contrast);
  float aura = (.74*fishHalo(distanceToHead,.087) + .26*fishHalo(distanceToHead,.145))/contrast;
  float trailAngle = atan(p.y,p.x+.00001);
  float behind = mod(angle-trailAngle,FISH_TAU);
  float tailFade = pow(max(0.,1.-behind/1.82),1.6);
  float distanceToTrail = length(p)-fishOrbitRadius(trailAngle);
  float thread = fishLine(distanceToTrail,.004+.009*tailFade,.012/contrast);
  float embers = pow(max(0.,cos(behind*42.+t*1.1)),9.)
    * fishHalo(distanceToTrail-.018*sin(behind*34.),.014);
  float tail = .61*thread+.27*embers+.28*fishHalo(distanceToTrail,.042)/contrast;
  return u_fishEdge.x*(warmCore*core*blink + u_fishLightColor*(aura*blink+tail*tailFade));
}

vec3 fishCenterLight(vec2 p, float seed, vec3 warmCore) {
  vec2 point = p/u_fishCenter.x;
  float pulse = sin(u_fishPulsePhase + seed*2.65);
  float breathe = .78 + .22*pulse*u_fishCenter.z;
  float radius = length(point*vec2(1.,1.14));
  float ember = fishHalo(radius,.057+.024*breathe)*1.57;
  float inner = fishHalo(radius,.132+.027*breathe)*.86;
  float aura = fishHalo(radius,.239+.026*breathe)*.40;
  vec2 glint = fishRotate(point,-.29);
  float rays = fishHalo(glint.x,.15)*fishHalo(glint.y,.017)
    + .56*fishHalo(glint.x,.018)*fishHalo(glint.y,.109);
  float waterLight = fishHalo(radius,.29)*.13*smoothstep(-.22,.96,fishCrest(point*1.45,u_fishTime));
  return u_fishCenter.y*(warmCore*(ember+.22*rays) + u_fishLightColor*(inner+aura+waterLight))*(.83+.17*breathe);
}

vec3 fishingSpotGlow(vec2 p, vec3 tint, float seed, float focus) {
  float r = length(p);
  if (r > 1.46) return vec3(0.);
  float t = u_fishTime + seed;
  vec2 refracted = p + .034*vec2(fishCrest(p,t), fishCrest(p.yx,t*.73));
  float footprint = 1. - smoothstep(.60, 1.15, r + .042*sin(p.x*17.+p.y*12.));
  vec2 light = fishScanner(refracted, t, seed, focus);
  float facet = .73 + .27*smoothstep(-.42,.84,fishCrest(p,t));
  vec3 core = mix(tint, vec3(.91,.97,.99), .37);
  vec3 glow = footprint*(1.+focus*.44)*(core*light.x*facet*.89+tint*light.y*.70);

  vec3 warmCore = mix(u_fishLightColor, vec3(1.,.98,.89), .54);
  if (u_fishMode == 1) glow += fishFirefly(p,t,seed,warmCore)*(1.+focus*.22);
  if (u_fishMode == 2) glow += fishCenterLight(p,seed,warmCore)*(1.+focus*.20);
  return glow;
}
`;

export const fishingSpotComposite = /* glsl */ `
uniform int u_fishCount;
uniform vec4 u_fishLocations[8];  // map UV x/y, U radius, special flag
uniform float u_fishDarkness;

vec3 applyFishingSpots(vec3 base, vec2 uv, vec3 coastMask) {
  float water = (1.-smoothstep(.025,.73,coastMask.b)) * (1.-smoothstep(.61,.97,coastMask.g)*.62);
  if (u_fishCount == 0 || water <= .005) return base;
  vec3 light = vec3(0.);
  for (int i = 0; i < 8; ++i) {
    if (i >= u_fishCount) break;
    vec4 spot = u_fishLocations[i];
    vec2 p = (uv - spot.xy)*vec2(1.,.98) / max(spot.z, .001);
    float seed = fract(dot(spot.xy,vec2(7.31,13.43)))*.57;
    vec3 tint = mix(u_fishNormalColor,u_fishSpecialColor,spot.w);
    light += fishingSpotGlow(p,tint,seed,0.) * mix(1.,.86,spot.w);
  }
  return 1. - (1.-base)*exp(-light*water*(1.14-.35*u_fishDarkness));
}
`;
