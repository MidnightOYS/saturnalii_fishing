import { Color, LinearFilter, LinearSRGBColorSpace, Mesh, PlaneGeometry, Scene, ShaderMaterial, Texture, Vector2, Vector4 } from 'three';
import type { Phase, PhaseBlend } from './day-cycle';
import { applyPhaseArt, phaseArtUniforms, type PhaseTextures } from './phase-art';
import type { VegetationSpecies } from './vegetation-compositions';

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
  uniform vec3 u_tint;
  uniform float u_opacity;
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
    gl_FragColor = vec4(from.rgb * u_tint, from.a) * u_opacity;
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
    u_tint: { value: new Color() },
    u_opacity: { value: 1 },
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

interface PlantPlacement {
  x: number;
  y: number;
  scale: number;
  flip: boolean;
  rotation: number;
  opacity: number;
  tint: string;
  depth: number;
  visible: boolean;
  baseSize?: number;
  anchorX?: number;
  anchorY?: number;
  shadow?: boolean;
}

interface Plant {
  y: number;
  visible: boolean;
  showShadow: boolean;
  opacity: number;
  tint: Color;
  sprite: Mesh<PlaneGeometry, ShaderMaterial>;
  shadow: Mesh<PlaneGeometry, ShaderMaterial>;
}

export class VegetationSprites {
  readonly root = new Scene();
  readonly ready: Promise<void>;
  private readonly plane = new PlaneGeometry(1, 1);
  private readonly shadow = new ShaderMaterial({
    ...worldMaterial,
    uniforms: { u_ink: { value: shadowInk.day.clone() }, u_opacity: { value: 1 } },
    fragmentShader: `
      varying vec2 v_uv;
      uniform vec4 u_ink;
      uniform float u_opacity;
      void main() {
        float distanceFromRoot = length(2.0 * v_uv - 1.0);
        float opacity = 1.0 - smoothstep(.08, 1.0, distanceFromRoot);
        gl_FragColor = vec4(u_ink.rgb, u_ink.a * opacity * u_opacity);
      }
    `,
  });
  private readonly materials = new Map<VegetationSpecies, ReturnType<typeof makeSpriteMaterial>>();
  private readonly plants = new Map<string, Plant>();
  private activeFrom?: Phase;
  private activeTo?: Phase;

  private readonly palettes = new Map<Phase, Promise<void>>();

  constructor(private readonly mapHeight: number, private readonly maxTextureSize = 4096,
    initialPhase: Phase = 'day') {
    this.ready = this.prepare(initialPhase);
  }

  // Load each 24-frame palette with its own map. The shader never samples
  // a future palette until the entire phase has been installed.
  prepare(phase: Phase) {
    const current = this.palettes.get(phase);
    if (current) return current;
    const assets = new URL('visual-v2/vegetation/compositions/', document.baseURI);
    const species = Object.keys(art) as VegetationSpecies[];
    const pending = Promise.all(species.map(async kind => {
      const url = new URL(`${kind}-${phase}-wind.webp`, assets);
      const texture = await loadAtlas(url, art[kind], this.maxTextureSize);
      return [kind, texture] as const;
    })).then(entries => {
      for (const [kind, texture] of entries) {
        const existing = this.materials.get(kind);
        if (existing) existing.textures[phase] = texture;
        else this.materials.set(kind, makeSpriteMaterial({ day: texture, evening: texture, night: texture }));
      }
    }).catch(error => {
      this.palettes.delete(phase);
      throw error;
    });
    this.palettes.set(phase, pending);
    return pending;
  }

  setPlant(id: string, species: VegetationSpecies, placement: PlantPlacement) {
    const speciesArt = this.materials.get(species);
    if (!speciesArt) return;
    const plant = this.plants.get(id) ?? this.addPlant(id, speciesArt.material);
    const { sprite, shadow } = plant;
    const { x, y, scale, flip, rotation, opacity, tint, depth, visible } = placement;
    const spec = art[species];
    const width = (placement.baseSize ?? spec.width) * scale;
    const height = width * spec.frameHeight / spec.frameWidth;
    const signedWidth = flip ? -width : width;
    const rootY = this.mapHeight - y;
    const offsetX = (.5 - (placement.anchorX ?? spec.anchorX)) * signedWidth;
    const offsetY = ((placement.anchorY ?? spec.anchorY) - .5) * height;
    const angle = -rotation;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    plant.y = y;
    plant.opacity = opacity;
    plant.tint.setStyle(tint, LinearSRGBColorSpace);
    plant.visible = visible && opacity > 0;
    plant.showShadow = placement.shadow ?? true;

    sprite.material = speciesArt.material;
    sprite.position.set(x + offsetX * cos - offsetY * sin, rootY + offsetX * sin + offsetY * cos, .35);
    sprite.rotation.z = angle;
    sprite.scale.set(signedWidth, height, 1);
    sprite.renderOrder = y * 10 + depth;
    sprite.visible = plant.visible;

    shadow.position.set(x, rootY + Math.max(2, width * .025), .3);
    shadow.scale.set(width * spec.shadowWidth, width * spec.shadowHeight, 1);
    shadow.renderOrder = sprite.renderOrder - .1;
    shadow.visible = plant.visible && plant.showShadow;
  }

  private addPlant(id: string, material: ShaderMaterial) {
    const sprite = new Mesh(this.plane, material);
    const shadow = new Mesh(this.plane, this.shadow);
    const plant: Plant = { y: 0, visible: true, showShadow: true, opacity: 1, tint: new Color(), sprite, shadow };
    // Keep shader programs and phase uniforms shared while each draw uses its own edit values.
    sprite.onBeforeRender = () => {
      const current = sprite.material;
      current.uniforms.u_tint.value.copy(plant.tint);
      current.uniforms.u_opacity.value = plant.opacity;
      current.uniformsNeedUpdate = true;
    };
    shadow.onBeforeRender = () => {
      this.shadow.uniforms.u_opacity.value = plant.opacity;
      this.shadow.uniformsNeedUpdate = true;
    };
    this.root.add(shadow, sprite);
    this.plants.set(id, plant);
    return plant;
  }

  removePlant(id: string) {
    const plant = this.plants.get(id);
    if (!plant) return;
    this.root.remove(plant.shadow, plant.sprite);
    this.plants.delete(id);
  }

  clearPlants() {
    this.root.clear();
    this.plants.clear();
  }

  update(timeSeconds: number, blend: PhaseBlend, reducedMotion: boolean) {
    if (this.plants.size === 0) {
      this.setActivePalettes();
      return;
    }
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
    for (const plant of this.plants.values()) {
      const visible = plant.visible && (beforeBoat ? y >= plant.y : y < plant.y);
      plant.sprite.visible = visible;
      plant.shadow.visible = visible && plant.showShadow;
    }
  }
}
