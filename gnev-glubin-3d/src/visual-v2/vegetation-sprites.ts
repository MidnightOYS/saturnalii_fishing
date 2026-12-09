import { LinearFilter, Mesh, PlaneGeometry, Scene, ShaderMaterial, Texture, Vector2, Vector4 } from 'three';
import type { Phase, PhaseBlend } from './day-cycle';
import { applyPhaseArt, phaseArtUniforms, type PhaseTextures } from './phase-art';
import type { VegetationPlacement, VegetationSpecies } from './vegetation-compositions';

const columns = 6;
const rows = 4;
const frameCount = columns * rows;

interface PlantArt {
  width: number;
  frameWidth: number;
  frameHeight: number;
  anchorX: number;
  anchorY: number;
  duration: number;
  shadowWidth: number;
  shadowHeight: number;
}

// Frame dimensions, roots and loop timings come from the original atlas export.
const art: Record<VegetationSpecies, PlantArt> = {
  olive: { width: 206, frameWidth: 456, frameHeight: 344, anchorX: .50, anchorY: .94, duration: 3.6, shadowWidth: .40, shadowHeight: .12 },
  cypresses: { width: 92, frameWidth: 246, frameHeight: 456, anchorX: .51, anchorY: .95, duration: 4.1, shadowWidth: .50, shadowHeight: .17 },
  flowers: { width: 52, frameWidth: 456, frameHeight: 343, anchorX: .50, anchorY: .94, duration: 2.8, shadowWidth: .48, shadowHeight: .18 },
};

const shadowInk = {
  day: new Vector4(18 / 255, 20 / 255, 11 / 255, .36),
  evening: new Vector4(14 / 255, 13 / 255, 14 / 255, .37),
  night: new Vector4(3 / 255, 10 / 255, 17 / 255, .43),
};

const worldMaterial = {
  depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
  vertexShader: `
    varying vec2 v_uv;
    void main() {
      v_uv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
};

const atlasFragment = `
  varying vec2 v_uv;
  uniform sampler2D u_artFrom;
  uniform sampler2D u_artTo;
  uniform float u_artMix;
  uniform vec2 u_cellFrom;
  uniform vec2 u_cellTo;
  uniform vec2 u_halfTexel;
  uniform float u_frameMix;
  const vec2 cellSize = vec2(1.0 / ${columns}.0, 1.0 / ${rows}.0);

  vec4 premultiply(vec4 color) {
    return vec4(color.rgb * color.a, color.a);
  }

  vec4 pose(sampler2D atlas, vec2 cellUV) {
    vec4 from = premultiply(texture2D(atlas, u_cellFrom + cellUV));
    if (u_frameMix <= 0.0) return from;
    vec4 to = premultiply(texture2D(atlas, u_cellTo + cellUV));
    return mix(from, to, u_frameMix);
  }

  void main() {
    // Keep bilinear sampling within each cell, including the wrap from 23 to 0.
    vec2 cellUV = clamp(v_uv * cellSize, u_halfTexel, cellSize - u_halfTexel);
    vec4 from = pose(u_artFrom, cellUV);
    if (u_artMix > 0.0) from = mix(from, pose(u_artTo, cellUV), u_artMix);
    gl_FragColor = from;
  }
`;

function makeSpriteMaterial(textures: PhaseTextures) {
  const image = textures.day.image as HTMLImageElement | HTMLCanvasElement;
  const uniforms = {
    ...phaseArtUniforms(textures.day),
    u_cellFrom: { value: new Vector2() },
    u_cellTo: { value: new Vector2() },
    u_halfTexel: { value: new Vector2(.5 / image.width, .5 / image.height) },
    u_frameMix: { value: 0 },
  };
  const material = new ShaderMaterial({
    ...worldMaterial,
    uniforms,
    fragmentShader: atlasFragment,
    premultipliedAlpha: true,
  });
  return { material, uniforms, textures };
}

function setCell(cell: Vector2, frame: number) {
  cell.set((frame % columns) / columns, (rows - 1 - Math.floor(frame / columns)) / rows);
}

async function loadAtlas(url: URL, plant: PlantArt, maxTextureSize: number) {
  const image = new Image();
  image.src = url.href;
  try {
    await image.decode();
  } catch (error) {
    throw new Error(`Не удалось загрузить атлас ${url.pathname}`, { cause: error });
  }
  if (image.width !== plant.frameWidth * columns || image.height !== plant.frameHeight * rows) {
    throw new Error(`Неверный размер атласа ${url.pathname}`);
  }

  let source: HTMLImageElement | HTMLCanvasElement = image;
  if (Math.max(image.width, image.height) > maxTextureSize) {
    // Preserve whole cell boundaries if WebGL can't upload the full-size atlas.
    const scale = maxTextureSize / Math.max(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(plant.frameWidth * scale) * columns;
    canvas.height = Math.floor(plant.frameHeight * scale) * rows;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(`Не удалось уменьшить атлас ${url.pathname}`);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    source = canvas;
  }

  // Match Visual V2 layer art and blend the authored display colors in the shader.
  const texture = new Texture(source);
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

interface Plant {
  y: number;
  sprite: Mesh;
  shadow: Mesh;
}

export class VegetationSprites {
  readonly root = new Scene();
  readonly ready: Promise<void>;
  private readonly plane = new PlaneGeometry(1, 1);
  private readonly shadow = new ShaderMaterial({
    ...worldMaterial,
    uniforms: { u_ink: { value: shadowInk.day.clone() } },
    fragmentShader: `
      varying vec2 v_uv;
      uniform vec4 u_ink;
      void main() {
        float distanceFromRoot = length(2.0 * v_uv - 1.0);
        float opacity = 1.0 - smoothstep(.08, 1.0, distanceFromRoot);
        gl_FragColor = vec4(u_ink.rgb, u_ink.a * opacity);
      }
    `,
  });
  private materials = new Map<VegetationSpecies, ReturnType<typeof makeSpriteMaterial>>();
  private placements: readonly VegetationPlacement[] = [];
  private plants: Plant[] = [];
  private activeFrom?: Phase;
  private activeTo?: Phase;

  constructor(private readonly mapHeight: number, maxTextureSize = 4096) {
    const assets = new URL('visual-v2/vegetation/compositions/', document.baseURI);
    const species = Object.keys(art) as VegetationSpecies[];
    this.ready = Promise.all(species.map(async kind => {
      const load = (phase: Phase) => loadAtlas(new URL(`${kind}-${phase}-wind.webp`, assets), art[kind], maxTextureSize);
      const [day, evening, night] = await Promise.all([load('day'), load('evening'), load('night')]);
      return [kind, makeSpriteMaterial({ day, evening, night })] as const;
    })).then(entries => {
      this.materials = new Map(entries);
      this.setPlacements(this.placements);
    });
  }

  setPlacements(placements: readonly VegetationPlacement[]) {
    this.placements = placements;
    if (this.materials.size === 0) return;
    this.root.clear();
    if (placements.length === 0) this.setActivePalettes();
    this.plants = placements.map(placement => {
      const { species, x, y, scale = 1, flip } = placement;
      const plant = art[species];
      const width = plant.width * scale;
      const height = width * plant.frameHeight / plant.frameWidth;
      const signedWidth = flip ? -width : width;
      const rootY = this.mapHeight - y;
      const sprite = new Mesh(this.plane, this.materials.get(species)!.material);
      sprite.position.set(x + (.5 - plant.anchorX) * signedWidth, rootY + (plant.anchorY - .5) * height, .35);
      sprite.scale.set(signedWidth, height, 1);
      sprite.renderOrder = y * 10;
      const shadow = new Mesh(this.plane, this.shadow);
      shadow.position.set(x, rootY + Math.max(2, width * .025), .3);
      shadow.scale.set(width * plant.shadowWidth, width * plant.shadowHeight, 1);
      shadow.renderOrder = sprite.renderOrder - .1;
      this.root.add(shadow, sprite);
      return { y, sprite, shadow };
    });
  }

  update(timeSeconds: number, blend: PhaseBlend, reducedMotion: boolean) {
    if (this.plants.length === 0) return;
    this.shadow.uniforms.u_ink.value.copy(shadowInk[blend.from]).lerp(shadowInk[blend.to], blend.mix);
    for (const [species, { uniforms, textures }] of this.materials) {
      applyPhaseArt(uniforms, textures, blend);
      const frame = reducedMotion ? 0 : (timeSeconds / art[species].duration % 1) * frameCount;
      const index = Math.floor(frame);
      setCell(uniforms.u_cellFrom.value, index);
      setCell(uniforms.u_cellTo.value, (index + 1) % frameCount);
      uniforms.u_frameMix.value = frame - index;
    }
    this.setActivePalettes(blend.from, blend.mix > 0 ? blend.to : blend.from);
  }

  private setActivePalettes(from?: Phase, to?: Phase) {
    if (from === this.activeFrom && to === this.activeTo) return;
    for (const phase of new Set([this.activeFrom, this.activeTo])) {
      if (!phase || phase === from || phase === to) continue;
      for (const { textures } of this.materials.values()) {
        // Keep the decoded image so the palette can be uploaded again on demand.
        const texture = textures[phase];
        texture.dispose();
        texture.needsUpdate = true;
      }
    }
    this.activeFrom = from;
    this.activeTo = to;
  }

  setBoatY(y: number, beforeBoat: boolean) {
    for (const plant of this.plants) {
      const visible = beforeBoat ? y >= plant.y : y < plant.y;
      plant.sprite.visible = visible;
      plant.shadow.visible = visible;
    }
  }
}
