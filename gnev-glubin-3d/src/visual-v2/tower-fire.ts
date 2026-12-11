import { Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { phases, type Phase, type PhaseBlend } from './day-cycle';
import { applyPhaseArt, phaseArtUniforms, pictureTexture, type PhaseTextures } from './phase-art';

const frameCount = 4;
const framesPerSecond = 8;
const sourcePixelsPerUnit = 3.75;
const source = { x: 3696, y: 1090, width: 224, height: 220 };

export function createTowerFire(images: Record<Phase, HTMLImageElement>, mapHeight: number) {
  for (const phase of phases) {
    const { width, height } = images[phase];
    if (width !== source.width * frameCount || height !== source.height) {
      throw new Error(`Спрайт огня башни ${phase}: неверный размер ${width}×${height}`);
    }
  }

  const textures = Object.fromEntries(phases.map(phase => [
    phase, pictureTexture(images[phase]),
  ])) as PhaseTextures;
  const uniforms = {
    ...phaseArtUniforms(textures.day),
    u_frame: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec2 v_uv;
      void main() {
        v_uv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 v_uv;
      uniform sampler2D u_artFrom;
      uniform sampler2D u_artTo;
      uniform float u_artMix;
      uniform float u_frame;
      const float frameCount = ${frameCount}.0;
      const vec2 edge = 0.5 / vec2(${source.width}.0, ${source.height}.0);

      vec4 frameAt(sampler2D atlas, float index) {
        vec2 uv = clamp(v_uv, edge, 1.0 - edge);
        uv.x = (index + uv.x) / frameCount;
        vec4 color = texture2D(atlas, uv);
        return vec4(color.rgb * color.a, color.a);
      }

      vec4 flame(sampler2D atlas) {
        float index = floor(u_frame);
        float mixFrames = fract(u_frame);
        vec4 current = frameAt(atlas, index);
        if (mixFrames == 0.0) return current;
        return mix(current, frameAt(atlas, mod(index + 1.0, frameCount)), mixFrames);
      }

      void main() {
        vec4 color = flame(u_artFrom);
        if (u_artMix > 0.0) color = mix(color, flame(u_artTo), u_artMix);
        gl_FragColor = vec4(color.rgb / max(color.a, 0.0001), color.a);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new Mesh(new PlaneGeometry(
    source.width / sourcePixelsPerUnit,
    source.height / sourcePixelsPerUnit,
  ), material);
  mesh.position.set(
    (source.x + source.width / 2) / sourcePixelsPerUnit,
    mapHeight - (source.y + source.height / 2) / sourcePixelsPerUnit,
    0,
  );

  return {
    mesh,
    update(time: number, blend: PhaseBlend, reducedMotion: boolean) {
      uniforms.u_frame.value = reducedMotion ? 0 : (time * framesPerSecond) % frameCount;
      applyPhaseArt(uniforms, textures, blend);
    },
  };
}
