import { LinearFilter, NoColorSpace, Texture } from 'three';
import type { Phase, PhaseBlend } from './day-cycle';

export type PhaseTextures = Record<Phase, Texture>;

export function pictureTexture(image: HTMLImageElement | HTMLCanvasElement) {
  const texture = new Texture(image);
  texture.colorSpace = NoColorSpace;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export function phaseArtUniforms(day: Texture) {
  return {
    u_artFrom: { value: day },
    u_artTo: { value: day },
    u_artMix: { value: 0 },
  };
}

export function applyPhaseArt(uniforms: ReturnType<typeof phaseArtUniforms>, textures: PhaseTextures, blend: PhaseBlend) {
  uniforms.u_artFrom.value = textures[blend.from];
  uniforms.u_artTo.value = blend.mix > 0 ? textures[blend.to] : textures[blend.from];
  uniforms.u_artMix.value = blend.mix;
}

export const phaseArtShader = `
uniform sampler2D u_artFrom;
uniform sampler2D u_artTo;
uniform float u_artMix;

vec4 phaseArt(vec2 uv) {
  vec4 fromColor = texture2D(u_artFrom, uv);
  if (u_artMix <= 0.0) return fromColor;
  return mix(fromColor, texture2D(u_artTo, uv), u_artMix);
}
`;
