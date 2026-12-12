import { DataTexture, LinearFilter, LuminanceFormat, RedFormat, type WebGLCapabilities } from 'three';

const columns = 12;
const rows = 10;
const frameWidth = 320;
const frameHeight = 316;
const frameCount = columns * rows;
const framesPerSecond = 60;
const atlasWidth = columns * frameWidth;
const atlasHeight = rows * frameHeight;

export function harborStreamFrame(seconds: number, reducedMotion: boolean) {
  return reducedMotion ? 0 : (seconds * framesPerSecond) % frameCount;
}

export function harborStreamTexture(image: HTMLImageElement, capabilities: WebGLCapabilities) {
  if (image.width !== atlasWidth || image.height !== atlasHeight) {
    throw new Error(`Каскад гавани: неверный размер атласа ${image.width}×${image.height}`);
  }
  if (Math.max(atlasWidth, atlasHeight) > capabilities.maxTextureSize) {
    throw new Error('Каскад гавани: атлас превышает допустимый размер текстуры');
  }
  // The atlas stores only the highlight opacity. Keep one byte per texel on the GPU.
  const canvas = document.createElement('canvas');
  canvas.width = atlasWidth;
  canvas.height = atlasHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D недоступен');
  context.drawImage(image, 0, 0);
  const rgba = context.getImageData(0, 0, atlasWidth, atlasHeight).data;
  const opacity = new Uint8Array(atlasWidth * atlasHeight);
  for (let i = 0; i < opacity.length; i++) opacity[i] = rgba[i * 4];
  const format = capabilities.isWebGL2 ? RedFormat : LuminanceFormat;
  const texture = new DataTexture(opacity, atlasWidth, atlasHeight, format);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export const harborStreamShader = `
uniform sampler2D u_stream;
uniform float u_streamFrame;
uniform vec3 u_streamTint;

float streamFrame(vec2 uv, float index) {
  const vec2 grid = vec2(${columns}.0, ${rows}.0);
  const vec2 inset = 0.5 / vec2(${frameWidth}.0, ${frameHeight}.0);
  vec2 cell = vec2(mod(index, grid.x), floor(index / grid.x));
  return texture2D(u_stream, (cell + clamp(uv, inset, 1.0 - inset)) / grid).r;
}

vec3 paintHarborStream(vec3 painted, vec2 mapUv) {
  if (u_streamFrame < 0.0) return painted;
  vec2 uv = (mapUv * vec2(7680.0, 4320.0) - vec2(5904.0, 544.0)) / vec2(1152.0, 1136.0);
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return painted;
  float index = floor(u_streamFrame);
  float opacity = mix(streamFrame(uv, index),
                      streamFrame(uv, mod(index + 1.0, ${frameCount}.0)), fract(u_streamFrame));
  return mix(painted, max(painted, u_streamTint), opacity);
}
`;
