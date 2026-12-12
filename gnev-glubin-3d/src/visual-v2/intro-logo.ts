import { Camera, GLSL3, Mesh, PlaneGeometry, RawShaderMaterial, Scene, Vector2, VideoTexture, type WebGLRenderer } from 'three';
import { cloudVertex } from './clouds/shaders';

// The H.264 frame stacks the source RGB over a grayscale copy of its alpha.
const fragmentShader = `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uVideo;
uniform vec2 uFit;
uniform float uHalfTexel;
void main() {
  vec2 uv = (vUv - .5) / uFit + .5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) discard;
  float y = clamp(uv.y * .5, uHalfTexel, .5 - uHalfTexel);
  vec3 rgb = texture(uVideo, vec2(uv.x, .5 + y)).rgb;
  float alpha = texture(uVideo, vec2(uv.x, y)).r;
  outColor = vec4(rgb, alpha);
}`;

export function createIntroLogo(renderer: WebGLRenderer) {
  let clip: { texture: VideoTexture; material: RawShaderMaterial; geometry: PlaneGeometry } | undefined;
  const scene = new Scene();
  const camera = new Camera();
  const screen = new Vector2();
  const fit = new Vector2();

  return function render(video: HTMLVideoElement | null) {
    if (!video) {
      if (clip) {
        scene.clear();
        clip.texture.dispose();
        clip.material.dispose();
        clip.geometry.dispose();
        clip = undefined;
      }
      return;
    }

    if (!clip) {
      const texture = new VideoTexture(video);
      texture.needsUpdate = true;
      const material = new RawShaderMaterial({
        vertexShader: cloudVertex, fragmentShader, glslVersion: GLSL3,
        transparent: true, depthTest: false, depthWrite: false,
        uniforms: { uVideo: { value: texture }, uFit: { value: fit }, uHalfTexel: { value: .5 / video.videoHeight } },
      });
      const geometry = new PlaneGeometry(2, 2);
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      clip = { texture, material, geometry };
    }

    renderer.getDrawingBufferSize(screen);
    const ratio = (video.videoWidth * 2 / video.videoHeight) / (screen.x / screen.y);
    fit.set(Math.min(1, ratio), Math.min(1, 1 / ratio));
    renderer.render(scene, camera);
  };
}
