import {
  Camera, GLSL3, LinearFilter, Mesh, NoBlending, NoColorSpace, NormalBlending,
  PlaneGeometry, RawShaderMaterial, Scene, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import type { CloudPanel } from './panel';
import { stepCrown } from './easing';
import { fogZones } from './settings';
import { cloudComposite, cloudVertex, crownFragment, fogFragment } from './shaders';

type Uniforms = Record<string, { value: unknown }>;
const pct = (value: number) => value / 100;
const radians = (value: number) => value * Math.PI / 180;
const unit = (value: number) => Math.min(1, Math.max(0, value));

function assign<T extends Record<string, unknown>>(uniforms: Uniforms, fields: T) {
  for (const [name, value] of Object.entries(fields)) uniforms[name].value = value;
}

function uniformsOf(values: Record<string, unknown>): Uniforms {
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }]));
}

// Visual V2 composites water and scenery in display RGB.
function displayColor(target: Vector3, hex: string) {
  const packed = Number.parseInt(hex.slice(1), 16);
  target.set(((packed >> 16) & 255) / 255, ((packed >> 8) & 255) / 255, (packed & 255) / 255);
}

function windStep(value: Vector2, speed: number, angle: number, dt: number) {
  const rate = pct(speed) * dt * .032;
  const heading = radians(angle);
  value.x += Math.cos(heading) * rate;
  value.y += Math.sin(heading) * rate;
}

export function createCloudPass(renderer: WebGLRenderer, panel: CloudPanel) {
  const geometry = new PlaneGeometry(2, 2);
  const camera = new Camera();
  function pass(fragmentShader: string, uniforms: Uniforms, blend: boolean, premultipliedAlpha = false) {
    const material = new RawShaderMaterial({
      uniforms, vertexShader: cloudVertex, fragmentShader, glslVersion: GLSL3,
      depthTest: false, depthWrite: false, transparent: blend,
      blending: blend ? NormalBlending : NoBlending, premultipliedAlpha, toneMapped: false,
    });
    const scene = new Scene();
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { scene, material };
  }

  const target = new WebGLRenderTarget(1, 1, {
    depthBuffer: false, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter,
    generateMipmaps: false,
  });
  target.texture.colorSpace = NoColorSpace;
  const viewportSize = new Vector2();
  const viewUniform = new Vector4();
  const bankView = new Vector4();
  const fogOffset = new Vector2();
  const crownOffset = new Vector2();
  const fogWind = new Vector2();
  const crownWind = new Vector2();
  const lightDirection = new Vector3();
  const fogPalette = [new Vector3(), new Vector3(), new Vector3()];
  const crownPalette = [new Vector3(), new Vector3()];
  const sky = new Vector3();
  const groupTransforms = fogZones.map(() => new Vector4(0, 0, 1, 1));
  const edgeRatios = new Vector4();
  const edgeOffsets = new Vector4();

  const timeTint = new Vector3(1, 1, 1);
  const fogUniforms = uniformsOf({
    uTimeTint: timeTint,
    uView: viewUniform, uWindOffset: fogWind, uFogOffset: fogOffset, uGroup: groupTransforms,
    uFogHighlight: fogPalette[0], uFogMidtone: fogPalette[1], uFogShadow: fogPalette[2],
    uFogOpacity: 0, uFogDensity: 0, uFogScale: 1, uFogLength: 1, uFogWidth: 1,
    uFogDetail: 0, uFogSoftness: 1, uFogProtection: 1, uFogDrift: 1,
  });
  const volumeUniforms = uniformsOf({
    uView: viewUniform, uBankView: bankView, uCrownOffset: crownOffset, uWindOffset: crownWind,
    uRim: edgeRatios, uRimOffset: edgeOffsets, uLightDirection: lightDirection,
    uHighlight: crownPalette[0], uShadow: crownPalette[1], uProgress: 0, uSeed: 275,
    uTravel: .25, uReach: 1, uHeight: 1, uThickness: 1, uClumpSize: 1, uSwells: 1,
    uDensity: 0, uDetail: 1, uSoftness: 1, uLight: 1, uShadowDepth: 1, uClearCenter: 0,
    uSamples: 24, uLightSamples: 2, uRoundedVignette: false, uIntroCover: 0,
  });
  const compositeUniforms = uniformsOf({ uVolume: target.texture, uOpacity: 0, uTimeTint: timeTint, uIntroCover: 0, uSky: sky });
  const fog = pass(fogFragment, fogUniforms, true);
  const volume = pass(crownFragment, volumeUniforms, false);
  const composite = pass(cloudComposite, compositeUniforms, true, true);

  let revision = -1;
  let layoutRequests = 0;
  let seed = panel.value.crownSeed;
  let layoutActive = false;
  let resample = false;
  let oldSeed = seed;
  let oldVariation = panel.value.crownVariation;
  let progress = 0;
  let volumeKey = '';
  let lastViewKey = '';
  let lastDraw = -Infinity;

  function updateUniforms() {
    const s = panel.value;
    displayColor(fogPalette[0], s.fogHighlight);
    displayColor(fogPalette[1], s.fogMidtone);
    displayColor(fogPalette[2], s.fogShadow);
    displayColor(crownPalette[0], s.crownHighlight);
    displayColor(crownPalette[1], s.crownShadow);
    sky.copy(crownPalette[1]).lerp(crownPalette[0], .48);
    for (const [index, zone] of fogZones.entries()) {
      groupTransforms[index].set(
        pct(s[`${zone}X`]) * 3, pct(s[`${zone}Y`]) * 1.6875, pct(s[`${zone}Scale`]),
        s[`${zone}Enabled`] ? pct(s[`${zone}Opacity`]) : 0,
      );
    }
    const azimuth = radians(s.crownLightAzimuth);
    const elevation = radians(s.crownLightElevation);
    lightDirection.set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation));
    edgeRatios.set(...[s.crownWest, s.crownEast, s.crownNorth, s.crownSouth].map(pct) as [number, number, number, number]);
    edgeOffsets.set(...[s.crownWestOffset, s.crownEastOffset, s.crownNorthOffset, s.crownSouthOffset].map(pct) as [number, number, number, number]);
    assign(fogUniforms, {
      uFogOpacity: pct(s.fogOpacity), uFogDensity: pct(s.fogDensity), uFogScale: pct(s.fogScale),
      uFogLength: pct(s.fogLength), uFogWidth: pct(s.fogWidth), uFogDetail: pct(s.fogDetail),
      uFogSoftness: pct(s.fogSoftness), uFogProtection: pct(s.fogProtection), uFogDrift: pct(s.fogDrift),
    });
    assign(volumeUniforms, {
      uTravel: pct(s.crownTravel), uReach: pct(s.crownReach), uHeight: pct(s.crownHeight), uThickness: pct(s.crownThickness),
      uClumpSize: pct(s.crownClumpSize), uSwells: pct(s.crownSwells), uDensity: pct(s.crownDensity),
      uDetail: pct(s.crownDetail), uSoftness: pct(s.crownSoftness), uLight: pct(s.crownLight),
      uShadowDepth: pct(s.crownShadowDepth), uClearCenter: pct(s.crownClearCenter),
      uSamples: s.crownSamples, uLightSamples: s.crownLightSamples, uRoundedVignette: s.crownShape === 'vignette',
    });
    revision = panel.revision;
  }

  function updateProgress(dt: number, zoom: number, reduceMotion: boolean, active: boolean) {
    const s = panel.value;
    const span = s.crownHideZoom - s.crownFullZoom;
    const approach = active ? unit((s.crownHideZoom - zoom * 100) / span) : 0;
    const desired = approach * approach * (3 - 2 * approach);

    if (layoutRequests !== panel.layoutRequests || oldSeed !== s.crownSeed || oldVariation !== s.crownVariation) {
      resample = true;
      layoutRequests = panel.layoutRequests;
      oldSeed = s.crownSeed;
      oldVariation = s.crownVariation;
    }
    if (progress <= .001) {
      if (resample || (desired > .001 && !layoutActive)) {
        const previous = seed;
        seed = s.crownVariation ? 1 + crypto.getRandomValues(new Uint32Array(1))[0] % 4093 : s.crownSeed;
        if (s.crownVariation && seed === previous) seed = 1 + seed % 4093;
        resample = false;
      }
      layoutActive = desired > .001;
    }
    const goal = resample ? 0 : desired;
    if (reduceMotion) {
      progress = goal;
      return false;
    }

    const entering = goal > progress;
    progress = stepCrown(progress, goal, dt, pct(entering ? s.crownEnter : s.crownExit), entering ? s.crownEnterCurve : s.crownExitCurve);
    return Math.abs(progress - goal) > .003;
  }

  return {
    prepareFog: () => renderer.compileAsync(fog.scene, camera),
    async prepareTransition() {
      await Promise.all([
        renderer.compileAsync(volume.scene, camera),
        renderer.compileAsync(composite.scene, camera),
      ]);
    },
    render(now: number, dt: number, view: Vector4, zoom: number, reduceMotion: boolean, tint: Vector3, introCover = 0, transitionOnly = false) {
      timeTint.copy(tint);
      const s = panel.value;
      const changed = revision !== panel.revision;
      if (changed) updateUniforms();
      viewUniform.copy(view);
      const showFog = !transitionOnly && introCover < 1 && s.fogEnabled && s.fogDensity > 0 && s.fogOpacity > 0 && groupTransforms.some(group => group.w > 0);
      if (showFog) {
        if (!reduceMotion && !s.fogFreeze) windStep(fogWind, s.fogWindSpeed, s.fogWindAngle, dt);
        fogOffset.set(pct(s.fogX) * 3 + Math.sin(fogWind.x * 2.7) * pct(s.fogDrift) * .065,
          pct(s.fogY) * 1.6875 + Math.sin(fogWind.y * 3.2) * pct(s.fogDrift) * .046);
        renderer.render(fog.scene, camera);
      }
      const showCrown = !transitionOnly && s.crownEnabled && s.crownDensity > 0 && s.crownOpacity > 0 && edgeRatios.lengthSq() > 0;
      const moving = updateProgress(dt, zoom, reduceMotion, showCrown);
      const crownProgress = showCrown ? progress : 0;
      if (Math.max(crownProgress, introCover) <= .001) return;

      if (!reduceMotion && !s.crownFreeze) windStep(crownWind, s.crownWindSpeed, s.crownWindAngle, dt);
      crownOffset.set(pct(s.crownX) + Math.sin(crownWind.x * 5.2) * pct(s.crownDrift) * .20,
        pct(s.crownY) + Math.sin(crownWind.y * 5.2) * pct(s.crownDrift) * .20);
      if (s.crownAnchor === 'map') bankView.set(0, 0, 1, 1);
      else {
        const widthAtOverview = Math.min(1, view.z * zoom);
        const heightAtOverview = Math.min(1, view.w * zoom);
        bankView.set((1 - widthAtOverview) / 2, (1 - heightAtOverview) / 2, widthAtOverview, heightAtOverview);
      }

      renderer.getDrawingBufferSize(viewportSize);
      const quality = introCover > .001 ? Math.min(.38, pct(s.crownResolution)) : pct(moving ? s.crownMotionResolution : s.crownResolution);
      const scale = Math.min(quality, s.crownMaxBuffer / Math.max(viewportSize.x, viewportSize.y));
      const width = Math.max(1, Math.round(viewportSize.x * scale));
      const height = Math.max(1, Math.round(viewportSize.y * scale));
      const sizeChanged = target.width !== width || target.height !== height;
      const viewKey = view.toArray().join(',');
      const key = `${seed}:${crownProgress}:${introCover}:${crownWind.x},${crownWind.y}`;
      const canDraw = transitionOnly || introCover === 1 || s.crownRenderFps === 0 || now - lastDraw >= 1000 / s.crownRenderFps;
      if (sizeChanged || changed || viewKey !== lastViewKey || (key !== volumeKey && canDraw)) {
        if (sizeChanged) target.setSize(width, height);
        assign(volumeUniforms, { uProgress: crownProgress, uSeed: seed, uIntroCover: introCover });
        const previousTarget = renderer.getRenderTarget();
        renderer.setRenderTarget(target);
        renderer.render(volume.scene, camera);
        renderer.setRenderTarget(previousTarget);
        volumeKey = key;
        lastViewKey = viewKey;
        lastDraw = now;
      }
      compositeUniforms.uOpacity.value = Math.max(showCrown ? pct(s.crownOpacity) : 0, Math.min(1, introCover * 2));
      compositeUniforms.uIntroCover.value = introCover;
      renderer.render(composite.scene, camera);
    },
    dispose() {
      fog.material.dispose();
      volume.material.dispose();
      composite.material.dispose();
      geometry.dispose();
      target.dispose();
    },
  };
}
