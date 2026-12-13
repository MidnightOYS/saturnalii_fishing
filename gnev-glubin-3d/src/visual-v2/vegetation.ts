import {
  CanvasTexture, Color, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, Scene, SRGBColorSpace, Texture,
} from 'three';
import type { Point } from './navigation';
import type { MapView } from './map-view';
import { vegetationCompositions, type VegetationSpecies } from './vegetation-compositions';
import type { VegetationSprites } from './vegetation-sprites';

import { studioIcon as ic } from './studio-icons';
import { registerSettingsSection } from './settings-export';

const DB_NAME = 'gnev-glubin-vegetation';
const DB_VERSION = 1;
const MAP_ID = 'sunken-face-harbor';
const SAVE_DELAY = 220;
type CompositionId = keyof typeof vegetationCompositions;
const compositionIds = Object.keys(vegetationCompositions) as CompositionId[];
const animatedAssetIds = new Map<string, VegetationSpecies>([
  ['flora-olive', 'olive'], ['flora-cypresses', 'cypresses'], ['flora-flowers', 'flowers'],
]);
const CATEGORIES = ['Деревья', 'Кусты', 'Цветы', 'Трава', 'Другое'];

export type PlantTool = 'select' | 'place' | 'brush' | 'group' | 'eraser';
export interface PlantAsset {
  id: string; name: string; category: string; dataUrl: string; width: number; height: number;
  anchorX: number; anchorY: number; baseSize: number; color: string; shadow: boolean;
}
export interface PlantInstance {
  id: string; assetId: string; x: number; y: number; scale: number; rotation: number; flip: boolean;
  opacity: number; tint: string; depth: number; visible: boolean; locked: boolean;
  origin: 'single' | 'brush' | 'group'; groupId?: string; brushId?: string; compositionId?: CompositionId;
}
export interface PlantPreset {
  id: string; name: string; assets: Array<{ assetId: string; weight: number }>;
  mode: 'uniform' | 'patch'; radius: number; density: number; minDistance: number; sizeMin: number;
  sizeMax: number; softEdge: number; rotation: number; reflection: number; tint: boolean;
}
export interface PlantGroupPreset { id: string; name: string; members: Array<Omit<PlantInstance, 'id' | 'origin' | 'groupId' | 'compositionId'>> }
interface SceneData {
  version: 1; mapId: string; assets: PlantAsset[]; instances: PlantInstance[];
  brushes: PlantPreset[]; groups: PlantGroupPreset[]; forbidden: Point[];
  initializedCompositions?: CompositionId[];
}
interface RuntimePlant { instance: PlantInstance; mesh: Mesh; material: MeshBasicMaterial; geometry: PlaneGeometry; shadow: Mesh; shadowMaterial: MeshBasicMaterial; shadowGeometry: PlaneGeometry }

function uid(prefix: string) { return `${prefix}-${crypto.randomUUID()}`; }
function clone<T>(value: T): T { return structuredClone(value); }
function clamp(n: number, min: number, max: number) { return Math.min(max, Math.max(min, n)); }
function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore('scenes');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть хранилище'));
  });
}
async function loadScene(): Promise<SceneData | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction('scenes').objectStore('scenes').get(MAP_ID);
    request.onsuccess = () => resolve((request.result as SceneData | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error('Не удалось прочитать черновик'));
  });
}
async function saveScene(scene: SceneData) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('scenes', 'readwrite');
    tx.objectStore('scenes').put(scene, MAP_ID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Не удалось сохранить черновик'));
  });
}
function imageFromUrl(url: string) {
  const image = new Image(); image.src = url;
  return image.decode().then(() => image);
}
function alphaData(image: HTMLImageElement) {
  const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
  const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas 2D недоступен');
  context.drawImage(image, 0, 0); return context.getImageData(0, 0, image.width, image.height);
}
function fileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Файл не прочитан'));
    reader.onerror = () => reject(reader.error ?? new Error('Файл не прочитан'));
    reader.readAsDataURL(file);
  });
}

function zipStored(files: Array<{ name: string; data: Uint8Array }>) {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[i] = c >>> 0; }
  const crc = (data: Uint8Array) => { let value = 0xffffffff; for (const byte of data) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8); return (value ^ 0xffffffff) >>> 0; };
  const encoder = new TextEncoder();
  const local: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
  const put16 = (v: DataView, at: number, n: number) => v.setUint16(at, n, true);
  const put32 = (v: DataView, at: number, n: number) => v.setUint32(at, n, true);
  for (const file of files) {
    const name = encoder.encode(file.name); const sum = crc(file.data);
    const head = new Uint8Array(30 + name.length); const view = new DataView(head.buffer);
    put32(view, 0, 0x04034b50); put16(view, 4, 20); put16(view, 6, 0x0800); put16(view, 8, 0);
    put32(view, 14, sum); put32(view, 18, file.data.length); put32(view, 22, file.data.length); put16(view, 26, name.length); head.set(name, 30);
    local.push(head, file.data);
    const dir = new Uint8Array(46 + name.length); const d = new DataView(dir.buffer);
    put32(d, 0, 0x02014b50); put16(d, 4, 20); put16(d, 6, 20); put16(d, 8, 0x0800); put16(d, 10, 0);
    put32(d, 16, sum); put32(d, 20, file.data.length); put32(d, 24, file.data.length); put16(d, 28, name.length); put32(d, 42, offset); dir.set(name, 46); central.push(dir);
    offset += head.length + file.data.length;
  }
  const centralSize = central.reduce((sum, item) => sum + item.length, 0);
  const end = new Uint8Array(22); const e = new DataView(end.buffer); put32(e, 0, 0x06054b50); put16(e, 8, files.length); put16(e, 10, files.length); put32(e, 12, centralSize); put32(e, 16, offset);
  return new Blob([...local, ...central, end].map(part => part.slice().buffer as ArrayBuffer), { type: 'application/zip' });
}

export class VegetationEditor {
  readonly root = new Scene();
  readonly ready: Promise<void>;
  private activeComposition: CompositionId | 'none' = 'none';
  private animatedSprites?: VegetationSprites;
  private bundledFlora: PlantAsset[] = [];
  private data: SceneData = { version: 1, mapId: MAP_ID, assets: [], instances: [], brushes: [], groups: [], forbidden: [] };
  private images = new Map<string, HTMLImageElement>();
  private alphaMasks = new Map<string, ImageData>();
  private runtime = new Map<string, RuntimePlant>();
  private selected = new Set<string>();
  private selectedAsset = '';
  private tool: PlantTool = 'select';
  private activeTab: 'plants' | 'brushes' | 'groups' = 'plants';
  private page: 'library'|'layers'|'inspect' = 'library';
  private listLimit = 60;
  private readonly markers = document.createElement('div');
  private activeBrush = '';
  private activeGroup = '';
  private brushRadius = 75;
  private brushDensity = 0.0015;
  private brushDown = false;
  private lastBrush?: Point;
  private drag?: { start: Point; initial: Map<string, Point>; pointerId: number };
  private undoStack: SceneData[] = [];
  private redoStack: SceneData[] = [];
  private hidden = false;
  private testMode = false;
  private saveTimer = 0;
  private saveQueue = Promise.resolve();
  private storageStatus = 'Черновик загружается…';
  private readonly panel: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private status: HTMLElement;
  private readonly map: HTMLElement;
  private readonly view: MapView;
  private readonly coast: ImageData;
  private readonly screenPoint: (event: PointerEvent) => Point;
  private readonly cursorPreview = document.createElement('div');
  private readonly shadowTexture: CanvasTexture;

  constructor(options: { panel: HTMLElement; toggle: HTMLButtonElement; map: HTMLElement; view: MapView; coast: ImageData; screenPoint: (event: PointerEvent) => Point; sprites: VegetationSprites }) {
    this.panel = options.panel; this.toggle = options.toggle; this.map = options.map; this.view = options.view;
    this.coast = options.coast; this.screenPoint = options.screenPoint; this.status = document.createElement('p');
    const shadowCanvas = document.createElement('canvas'); shadowCanvas.width = 64; shadowCanvas.height = 32;
    const shadowContext = shadowCanvas.getContext('2d')!; const gradient = shadowContext.createRadialGradient(32, 16, 1, 32, 16, 16);
    gradient.addColorStop(0, 'rgba(13, 10, 8, .42)'); gradient.addColorStop(1, 'rgba(13, 10, 8, 0)'); shadowContext.fillStyle = gradient; shadowContext.fillRect(0, 0, 64, 32);
    this.shadowTexture = new CanvasTexture(shadowCanvas); this.shadowTexture.colorSpace = SRGBColorSpace;
    this.cursorPreview.className = 'veg-cursor-preview'; this.cursorPreview.hidden = true; document.body.append(this.cursorPreview);
    this.markers.className = 'veg-markers'; this.markers.setAttribute('aria-hidden','true'); this.map.append(this.markers);
    this.toggle.addEventListener('click', () => {
      this.panel.hidden = !this.panel.hidden; this.testMode = false; this.cursorPreview.hidden = true;
      this.toggle.setAttribute('aria-expanded', String(!this.panel.hidden)); this.renderPanel();
      if (this.panel.hidden) this.toggle.focus({preventScroll:true});
      else this.panel.querySelector<HTMLElement>('[data-page][aria-selected="true"]')?.focus({preventScroll:true});
    });
    this.map.addEventListener('pointerleave', () => { this.cursorPreview.hidden = true; });
    this.buildPanel(); this.installInput();
    registerSettingsSection('spriteEditor', () => ({
      tool: this.tool, brushRadius: this.brushRadius, brushDensity: this.brushDensity,
      showPlants: !this.hidden,
    }), preset => {
      if (['select','place','brush','group','eraser'].includes(preset.tool)) this.tool = preset.tool;
      this.brushRadius = clamp(preset.brushRadius, 10, 300);
      this.brushDensity = clamp(preset.brushDensity, .0003, .01);
      this.hidden = !preset.showPlants;
      this.cursorPreview.hidden = true;
      this.syncVisibility();
      this.renderPanel();
    });
    this.ready = this.restore();
    void Promise.all([this.ready, options.sprites.ready]).then(() => {
      this.animatedSprites = options.sprites;
      this.rebuildMeshes();
    }).catch(error => console.warn('Анимация растительности: используем PNG', error));
  }

  get showPlants() { return !this.hidden; }
  applyComposition(compositionId: CompositionId | 'none') {
    if (this.activeComposition === compositionId) return;
    this.activeComposition = compositionId;
    this.selected.clear();
    this.drag = undefined;
    this.brushDown = false;
    this.lastBrush = undefined;
    this.undoStack = [];
    this.redoStack = [];
    this.listLimit = 60;
    if (this.saveTimer) void this.persistNow();
    this.rebuildMeshes();
    this.renderPanel();
  }

  private isActive(item: PlantInstance) {
    return !item.compositionId || item.compositionId === this.activeComposition;
  }

  private get activeInstances() { return this.data.instances.filter(item => this.isActive(item)); }

  private get placementComposition() {
    return this.activeComposition === 'none' ? undefined : this.activeComposition;
  }

  private initializeCompositions() {
    const initialized = new Set(this.data.initializedCompositions);
    for (const compositionId of compositionIds) {
      const restored = initialized.has(compositionId) || this.data.instances.some(item => item.compositionId === compositionId);
      for (const [index, placement] of vegetationCompositions[compositionId].placements.entries()) {
        const id = 'flora-' + compositionId + '-' + index;
        const assetId = 'flora-' + placement.species;
        if (restored) {
          // Clear only the original plants at Zeus, keeping hand-moved or custom plants.
          if (placement.hidden) {
            const saved = this.data.instances.find(item => item.id === id);
            if (saved && saved.assetId === assetId && saved.x === placement.x && saved.y === placement.y) saved.visible = false;
          }
          continue;
        }
        this.data.instances.push({
          id, assetId,
          x: placement.x, y: placement.y, scale: placement.scale ?? 1, rotation: 0,
          flip: placement.flip ?? false, opacity: 1, tint: '#ffffff', depth: 0,
          visible: !placement.hidden, locked: false, origin: 'group', groupId: 'flora-' + compositionId,
          compositionId,
        });
      }
    }
    this.data.initializedCompositions = [...compositionIds];
  }

  private withBundledFlora(assets: PlantAsset[]) {
    return [...assets, ...this.bundledFlora.filter(plant => !assets.some(asset => asset.id === plant.id)).map(clone)];
  }

  get editing() { return !this.panel.hidden && !this.testMode; }
  setTestMode(test: boolean) { this.testMode = test; this.renderPanel(); }
  private readonly daylight = new Color();

  setDaylight(value: Color) {
    if (this.daylight.equals(value)) return;
    this.daylight.copy(value);
    for (const plant of this.runtime.values()) {
      plant.material.color.set(plant.instance.tint).multiply(value);
    }
  }

  setBoatY(y: number, beforeBoat: boolean) {
    if (!beforeBoat) this.positionMarkers();
    for (const plant of this.runtime.values()) {
      const visible = plant.instance.visible && !this.hidden && (beforeBoat ? y >= plant.instance.y : y < plant.instance.y);
      plant.mesh.visible = visible; plant.shadow.visible = visible && plant.shadowMaterial.opacity > 0;
    }
  }

  private async restore() {
    try {
      const hasProjectScene = await this.loadProjectScene();
      this.bundledFlora = this.data.assets.filter(asset => animatedAssetIds.has(asset.id)).map(clone);
      const saved = await loadScene();
      if (saved?.version === 1 && saved.mapId === MAP_ID) {
        this.data = { ...this.data, ...saved, assets: this.withBundledFlora(saved.assets) };
        for (const asset of this.data.assets) await this.installAsset(asset);
      } else if (!hasProjectScene) await this.loadStarterPack();
      this.storageStatus = 'Сохранено в этом браузере';
    } catch (error) { this.storageStatus = `Автосохранение недоступно: ${String(error)}`; }
    this.initializeCompositions();
    this.rebuildMeshes();
    this.renderPanel();
  }

  private async loadProjectScene(): Promise<boolean> {
    try {
      const url = new URL('vegetation/vegetation.json', new URL('visual-v2/', document.baseURI));
      const response = await fetch(url);
      if (!response.ok || !response.headers.get('content-type')?.includes('json')) return false;
      const scene = JSON.parse(await response.text()) as SceneData;
      if (scene.version !== 1 || scene.mapId !== MAP_ID || !Array.isArray(scene.assets) || !Array.isArray(scene.instances)) return false;
      for (const asset of scene.assets) {
        if (asset.dataUrl.startsWith('data:')) continue;
        const imageResponse = await fetch(new URL(asset.dataUrl, url));
        if (!imageResponse.ok) throw new Error(`Не найден PNG ${asset.dataUrl}`);
        asset.dataUrl = await fileAsDataUrl(new File([await imageResponse.blob()], `${asset.id}.png`, { type: 'image/png' }));
      }
      this.data = { ...this.data, ...scene };
      for (const asset of scene.assets) await this.installAsset(asset);
      this.rebuildMeshes();
      return true;
    } catch (error) { console.warn('Расстановка растительности из билда', error); return false; }
  }

  private async loadStarterPack() {
    const starter = [
      { file: 'temporary-cypress.png', name: 'Временный кипарис', category: 'Деревья', size: 78 },
      { file: 'temporary-violet-flowers.png', name: 'Временные фиолетовые цветы', category: 'Цветы', size: 64 },
      { file: 'temporary-coastal-grass.png', name: 'Временная прибрежная трава', category: 'Трава', size: 66 },
    ];
    for (const item of starter) {
      const url = new URL(`starter/${item.file}`, new URL('vegetation/', new URL('visual-v2/', document.baseURI)));
      const response = await fetch(url); if (!response.ok) continue;
      const blob = await response.blob(); const dataUrl = await fileAsDataUrl(new File([blob], item.file, { type: 'image/png' })); const image = await imageFromUrl(dataUrl);
      const asset: PlantAsset = { id: uid('starter-asset'), name: item.name, category: item.category, dataUrl, width: image.width, height: image.height, anchorX: .5, anchorY: .96, baseSize: item.size, color: '#ffffff', shadow: true };
      this.data.assets.push(asset); this.images.set(asset.id, image);
    }
    const [tree, flower, grass] = this.data.assets;
    if (tree && flower && grass) {
      this.data.brushes = [
        { id: uid('brush'), name: 'Фиолетовый склон', assets: [{ assetId: flower.id, weight: 3 }, { assetId: grass.id, weight: 1 }], mode: 'patch', radius: 82, density: .0018, minDistance: 19, sizeMin: .62, sizeMax: 1.08, softEdge: .3, rotation: 9, reflection: 45, tint: false },
        { id: uid('brush'), name: 'Прибрежная поросль', assets: [{ assetId: grass.id, weight: 3 }, { assetId: flower.id, weight: 1 }], mode: 'patch', radius: 105, density: .00085, minDistance: 33, sizeMin: .72, sizeMax: 1.28, softEdge: .4, rotation: 7, reflection: 50, tint: false },
      ];
      const template = (assetId: string, x: number, y: number, scale: number): PlantGroupPreset['members'][number] => ({ assetId, x, y, scale, rotation: 0, flip: false, opacity: 1, tint: '#ffffff', depth: 0, visible: true, locked: false });
      this.data.groups = [
        { id: uid('group'), name: 'Кусты у стены', members: [template(grass.id, -26, 12, 1.1), template(flower.id, 12, 5, .82), template(grass.id, 42, 18, .85)] },
        { id: uid('group'), name: 'Кипарисы у ступеней', members: [template(tree.id, -24, 0, 1.08), template(tree.id, 26, 10, .82), template(grass.id, 4, 27, .7)] },
        { id: uid('group'), name: 'Цветы между камнями', members: [template(flower.id, -20, 7, .82), template(grass.id, 4, 14, .74), template(flower.id, 23, 0, .66)] },
      ];
      await this.persistNow();
    }
  }

  private buildPanel() {
    this.panel.innerHTML = `<header class="studio-head"><div class="studio-title-block"><small class="studio-kicker"><i></i>Мастерская карты</small><h2>Спрайты</h2></div><div class="studio-head-actions"><button type="button" class="studio-square" data-action="undo" aria-label="Отменить" title="Отменить (⌘/Ctrl+Z)">${ic('undo')}</button><button type="button" class="studio-square" data-action="redo" aria-label="Повторить" title="Повторить (⌘/Ctrl+Shift+Z)">${ic('redo')}</button><button type="button" class="studio-square" data-action="close" aria-label="Закрыть редактор" title="Закрыть редактор">${ic('close')}</button></div></header>
      <nav class="veg-pages studio-segments" role="tablist" aria-label="Разделы редактора">${([['library','Палитра'],['layers','Слои'],['inspect','Инспектор']] as const).map(([k,v])=>`<button role="tab" id="veg-tab-${k}" aria-controls="veg-page-${k}" data-page="${k}">${v}${k==='layers'?'<span id="veg-count" class="veg-count"></span>':''}</button>`).join('')}</nav>
      <div class="veg-scroll"><div class="veg-map-composition">
        <label for="veg-map-composition">Композиция карты</label>
        <select id="veg-map-composition" aria-describedby="veg-composition-status" disabled></select>
        <p id="veg-composition-status" class="veg-note" role="status">Загружаем растения…</p>
      </div><section id="veg-page-library" role="tabpanel" aria-labelledby="veg-tab-library" class="veg-page">
        <div class="veg-section-heading"><h3>Библиотека</h3><button data-action="import-assets" class="veg-add">${ic('add')} PNG</button></div>
        <div class="veg-tabs" aria-label="Тип библиотеки"><button data-tab="plants">Растения</button><button data-tab="brushes">Кисти</button><button data-tab="groups">Группы</button></div>
        <div class="veg-toolbar"><label class="veg-search">${ic('search')}<input id="veg-search" type="search" placeholder="Найти в палитре" aria-label="Поиск по палитре"></label><select id="veg-category" aria-label="Категория"><option value="">Все виды</option>${CATEGORIES.map(x => `<option>${x}</option>`).join('')}</select></div>
        <input id="veg-files" type="file" accept="image/png" multiple hidden><input id="veg-archive" type="file" accept=".zip,application/zip,.json,application/json" hidden>
        <div id="veg-palette" class="veg-palette"></div><p id="veg-selection" class="veg-selection" hidden></p></section>
        <section id="veg-page-layers" role="tabpanel" aria-labelledby="veg-tab-layers" class="veg-page" hidden><div class="veg-section-heading"><h3>Объекты на карте</h3><button data-action="visibility" class="veg-add"></button></div><p class="veg-note">Выбери слой, чтобы открыть его свойства. ⌘/Ctrl + клик добавит к выделению.</p><div id="veg-list"></div></section>
        <section id="veg-page-inspect" role="tabpanel" aria-labelledby="veg-tab-inspect" class="veg-page" hidden><div id="veg-props" class="veg-props"></div></section>
      </div>
      <section class="veg-deck"><div class="veg-section-heading"><h3>Инструмент</h3><small id="veg-mode"></small></div><nav class="veg-tools" aria-label="Инструменты">${([['select','Выбор','V'],['place','Спрайт','P'],['brush','Кисть','B'],['group','Группа','G'],['eraser','Ластик','E']] as const).map(([k,v,hot])=>`<button data-tool="${k}" title="${v} (${hot})">${ic(k)}<span>${v}</span></button>`).join('')}</nav><p id="veg-status" class="veg-hint"></p></section>
      <footer class="veg-footer"><span id="veg-save" role="status"></span><details class="veg-project"><summary title="Импорт и экспорт сцены">${ic('folder')}<span>Файл</span></summary><div class="veg-project-menu"><button data-action="export">Экспорт ZIP</button><button data-action="import-scene">Импорт сцены…</button><button data-action="clear" class="danger">Очистить сцену…</button></div></details><button data-action="test" class="veg-test"></button></footer>`;
    this.status = this.panel.querySelector('#veg-status')!;
    this.panel.addEventListener('click', event => { const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action],[data-tool],[data-page],[data-tab],[data-instance],[data-asset],[data-preset]'); if (!target) return; void this.onClick(target, event.metaKey || event.ctrlKey); });
    this.panel.addEventListener('input', event => { const input = event.target as HTMLInputElement | HTMLSelectElement; if (input.id === 'veg-files') return; if (input.id === 'veg-search' || input.id === 'veg-category') this.renderPalette(); else if (input.dataset.prop && !(input instanceof HTMLInputElement && input.type==='number')) this.updateProperty(input.dataset.prop, input); });
    this.panel.addEventListener('focusin', event => { if ((event.target as HTMLElement).dataset.prop) { this.commit(); this.panel.querySelector<HTMLButtonElement>('[data-action=undo]')!.disabled=false;this.panel.querySelector<HTMLButtonElement>('[data-action=redo]')!.disabled=true; } });
    this.panel.addEventListener('change', event => { const input = event.target as HTMLInputElement; if(input.matches('.veg-number')) this.confirmNumber(input); if (input.id === 'veg-files' && input.files) void this.importAssets([...input.files]); if (input.id === 'veg-archive' && input.files?.[0]) void this.importArchive(input.files[0]); });
    this.panel.addEventListener('keydown', event => {
      const field=event.target as HTMLInputElement;
      if(field.matches('.veg-number')){
        if(event.key==='Enter'){event.preventDefault();this.confirmNumber(field);field.blur();}
        if(event.key==='Escape'){event.preventDefault();field.value=field.closest('label')!.querySelector<HTMLInputElement>('[type=range]')!.value;field.blur();}
        return;
      }
      const current = (event.target as HTMLElement).closest<HTMLElement>('[data-page]');
      if (!current) return;
      const pages = Array.from(this.panel.querySelectorAll<HTMLButtonElement>('[data-page]'));
      let n = pages.indexOf(current as HTMLButtonElement);
      if (event.key === 'ArrowRight') n=(n+1)%pages.length;
      else if(event.key==='ArrowLeft') n=(n+pages.length-1)%pages.length;
      else if(event.key==='Home') n=0; else if(event.key==='End') n=pages.length-1; else return;
      event.preventDefault(); event.stopPropagation(); pages[n].click(); pages[n].focus();
    });
    this.toggle.setAttribute('aria-expanded', 'false');
    this.renderPanel();
  }

  private async onClick(target: HTMLElement, additive=false) {
    if(target.dataset.page){ this.page=target.dataset.page as typeof this.page; this.renderPanel(); return; }
    if(target.dataset.action==='more-layers'){ this.listLimit+=60; this.renderList(); return; }
    const action = target.dataset.action;
    if (action === 'close') { this.toggle.click(); return; }
    if (action === 'undo') return this.undo(); if (action === 'redo') return this.redo();
    if (action === 'visibility') { this.hidden = !this.hidden; this.syncVisibility(); this.renderPanel(); return; }
    if (action === 'test') { this.testMode = !this.testMode; this.renderPanel(); return; }
    if (action === 'import-assets') { this.panel.querySelector<HTMLInputElement>('#veg-files')!.click(); return; }
    if (action === 'import-scene') { this.panel.querySelector<HTMLInputElement>('#veg-archive')!.click(); return; }
    if(action==='export'||action==='import-scene'||action==='clear') this.panel.querySelector<HTMLDetailsElement>('.veg-project')!.open=false;
    if (action === 'export') return this.exportArchive();
    if (action === 'clear') { if (confirm('Удалить растения из всех трёх композиций, общие растения, кисти и группы?')) { this.commit(); this.data.instances = []; this.data.initializedCompositions = [...compositionIds]; this.data.brushes = []; this.data.groups = []; this.selected.clear(); this.rebuildMeshes(); this.scheduleSave(); this.renderPanel(); } return; }
    if (target.dataset.tool) {
      this.tool = target.dataset.tool as PlantTool;
      if(this.tool === 'place' || this.tool === 'brush' || this.tool === 'group') {
        this.page='library'; this.activeTab=this.tool==='place'?'plants':this.tool==='brush'?'brushes':'groups';
      }
      this.renderPanel(); return;
    }
    if (target.dataset.tab) { this.activeTab = target.dataset.tab as typeof this.activeTab; this.panel.querySelector<HTMLInputElement>('#veg-search')!.value=''; this.renderPanel(); return; }
    if (target.dataset.asset) { this.selectedAsset = target.dataset.asset; this.selected.clear(); this.tool = 'place'; this.renderPanel(); return; }
    if (target.dataset.preset) { if (this.activeTab === 'brushes') { this.activeBrush = target.dataset.preset; const preset=this.data.brushes.find(b=>b.id===this.activeBrush); if(preset){this.brushRadius=preset.radius;this.brushDensity=preset.density;} this.tool = 'brush'; } else { this.activeGroup = target.dataset.preset; this.tool = 'group'; } this.renderPanel(); return; }
    if (target.dataset.instance && !action) { this.tool='select'; if(!additive) this.page='inspect'; this.selectInstance(target.dataset.instance, additive); return; }
    if (action === 'save-brush') return this.saveBrush();
    if (action === 'save-group') return this.saveGroup();
    if (action === 'duplicate') return this.duplicateSelected();
    if (action === 'delete') return this.deleteSelected();
    if (action === 'reset-instance') return this.resetSelected();
    if (action === 'toggle-lock' || action === 'toggle-instance') {
      const id = target.dataset.instance;
      if (id) {const item=this.find(id); if(!item) return; this.commit(); if(action==='toggle-instance') { item.visible=!item.visible; this.updateMesh(id); } else item.locked=!item.locked; this.scheduleSave(); this.renderPanel();}
    }
  }

  private installInput() {
    this.map.addEventListener('pointerdown', event => {
      if (!this.editing || event.button !== 0 || event.shiftKey) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const point = this.view.worldPoint(this.screenPoint(event)); this.map.setPointerCapture(event.pointerId);
      if (this.tool === 'place' && this.selectedAsset) this.place(point, 'single');
      else if (this.tool === 'group' && this.activeGroup) this.placeGroup(point);
      else if (this.tool === 'brush') { this.brushDown = true; this.lastBrush = point; this.beginBrush(point); }
      else if (this.tool === 'eraser') { this.brushDown = true; this.lastBrush = point; this.eraseAt(point); }
      else { const found = this.hitTest(point); if (found) { if (event.metaKey || event.ctrlKey) this.selected.has(found.id) ? this.selected.delete(found.id) : this.selected.add(found.id); else { this.page='inspect'; this.selectInstance(found.id); } const item = this.selected.has(found.id) ? found : undefined; if (item && !item.locked) { this.commit(); const initial = new Map<string, Point>(); for (const id of this.selected) { const selected = this.find(id); if (selected && !selected.locked) initial.set(id, { x: selected.x, y: selected.y }); } this.drag = { start: point, initial, pointerId: event.pointerId }; } } else { this.selected.clear(); this.renderPanel(); } }
      this.map.setPointerCapture(event.pointerId);
    }, true);
    this.map.addEventListener('pointermove', event => {
      if (this.editing && this.tool === 'place' && this.selectedAsset) this.updateCursorPreview(event);
      else this.cursorPreview.hidden = true;
      if (!this.editing) return;
      const point = this.view.worldPoint(this.screenPoint(event));
      if (this.drag?.pointerId === event.pointerId) { const dx = point.x - this.drag.start.x; const dy = point.y - this.drag.start.y; for (const [id, start] of this.drag.initial) { const item = this.find(id); if (item) { item.x = clamp(start.x + dx, 0, 2048); item.y = clamp(start.y + dy, 0, 1152); this.updateMesh(id); } } this.renderProperties(); }
      else if (this.brushDown && this.lastBrush) {
        const dx = point.x - this.lastBrush.x; const dy = point.y - this.lastBrush.y; const length = Math.hypot(dx, dy); const steps = Math.floor(length / 18);
        for (let step = 1; step <= steps; step++) { const next = { x: this.lastBrush.x + dx * (18 * step / length), y: this.lastBrush.y + dy * (18 * step / length) }; if (this.tool === 'brush') this.beginBrush(next, true); else this.eraseAt(next, true); }
        if (steps) this.lastBrush = { x: this.lastBrush.x + dx * (18 * steps / length), y: this.lastBrush.y + dy * (18 * steps / length) };
      }
    }, true);
    const end = () => { if (this.drag) { this.drag = undefined; this.scheduleSave(); this.renderPanel(); } if (this.brushDown) { this.brushDown = false; this.lastBrush = undefined; this.scheduleSave(); this.renderPanel(); } };
    this.map.addEventListener('pointerup', end, true); this.map.addEventListener('pointercancel', end, true); this.map.addEventListener('lostpointercapture', end, true);
    window.addEventListener('keydown', event => {
      if (!this.editing || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.code === 'KeyZ') { event.preventDefault(); event.shiftKey ? this.redo() : this.undo(); }
      else if (event.code === 'Escape') {
        if (this.selected.size || this.tool !== 'select') {this.tool='select'; this.selected.clear(); this.renderPanel();}
        else this.toggle.click();
      } else if (!mod && !event.altKey && !event.repeat && ['KeyV','KeyP','KeyB','KeyG','KeyE'].includes(event.code)) {
        const k=({KeyV:'select',KeyP:'place',KeyB:'brush',KeyG:'group',KeyE:'eraser'} as Record<string,string>)[event.code];
        this.panel.querySelector<HTMLButtonElement>(`[data-tool="${k}"]`)?.click();
      }
      else if (event.code === 'Delete' || event.code === 'Backspace') { event.preventDefault(); this.deleteSelected(); }
    });
  }

  private async importAssets(files: File[]) {
    const pngs = files.filter(file => file.type === 'image/png' || file.name.toLowerCase().endsWith('.png'));
    if (!pngs.length) { this.message('Импорт не выполнен: выбери файлы PNG.'); return; }
    this.commit();
    for (const file of pngs) {
      try {
        const dataUrl = await fileAsDataUrl(file); const image = await imageFromUrl(dataUrl);
        const name = file.name.replace(/\.png$/i, '').replace(/[-_]+/g, ' ');
        const category = /tree|кипарис|дерев/i.test(name) ? 'Деревья' : /flower|цвет|лаванд|ирис/i.test(name) ? 'Цветы' : /grass|трава/i.test(name) ? 'Трава' : /bush|куст|зарос/i.test(name) ? 'Кусты' : 'Другое';
        const asset: PlantAsset = { id: uid('asset'), name, category, dataUrl, width: image.width, height: image.height, anchorX: .5, anchorY: .96, baseSize: Math.min(140, Math.max(28, image.height * .28)), color: '#ffffff', shadow: true };
        this.data.assets.push(asset); this.selectedAsset = asset.id; this.images.set(asset.id, image);
      } catch (error) { this.message(`Не удалось загрузить ${file.name}: ${String(error)}`); }
    }
    await this.persistNow(); this.tool = 'place'; this.activeTab='plants'; this.selected.clear(); this.page='library'; this.renderPanel();
  }

  private async installAsset(asset: PlantAsset) { this.images.set(asset.id, await imageFromUrl(asset.dataUrl)); }
  private place(point: Point, origin: PlantInstance['origin'], options: Partial<PlantInstance> = {}) {
    const asset = this.data.assets.find(x => x.id === this.selectedAsset); if (!asset) return;
    this.commit();
    const item: PlantInstance = { id: uid('plant'), assetId: asset.id, x: point.x, y: point.y, scale: 1, rotation: 0, flip: false, opacity: 1, tint: '#ffffff', depth: 0, visible: true, locked: false, origin, compositionId: this.placementComposition, ...options };
    item.x = clamp(item.x, 0, 2048); item.y = clamp(item.y, 0, 1152);
    if (!this.isLand(item.x, item.y)) this.message('Опора растения в воде. Можно оставить его как прибрежный объект или сдвинуть на сушу.');
    this.data.instances.push(item); this.selected = new Set([item.id]); this.addMesh(item); this.updateMesh(item.id); this.scheduleSave(); this.renderPanel();
  }

  private placeGroup(point: Point) {
    const preset = this.data.groups.find(x => x.id === this.activeGroup); if (!preset?.members.length) return;
    this.commit(); const groupId = uid('placed-group'); const created: PlantInstance[] = [];
    const members = preset.members.filter(member => this.data.assets.some(asset => asset.id === member.assetId)).map(member => ({ member, x: point.x + member.x, y: point.y + member.y }));
    const invalid = members.find(item => !this.isLand(item.x, item.y));
    if (invalid) { const name = this.data.assets.find(asset => asset.id === invalid.member.assetId)?.name ?? 'Растение'; this.message(`Группу нельзя поставить: опора «${name}» попадает в воду или за берег.`); return; }
    for (const { member, x, y } of members) { const item = { ...clone(member), id: uid('plant'), x, y, origin: 'group' as const, groupId, compositionId: this.placementComposition }; this.data.instances.push(item); created.push(item); this.addMesh(item); this.updateMesh(item.id); }
    this.selected = new Set(created.map(x => x.id)); this.scheduleSave(); this.renderPanel();
  }

  private beginBrush(point: Point, continueStroke = false) {
    const preset = this.data.brushes.find(x => x.id === this.activeBrush);
    const assets = preset?.assets.length ? preset.assets : this.selectedAsset ? [{ assetId: this.selectedAsset, weight: 1 }] : [];
    if (!assets.length) { this.message('Выбери растение перед мазком.'); return; }
    const radius = this.brushRadius; const density = this.brushDensity;
    const area = Math.PI * radius * radius; const count = clamp(Math.round(area * density), 1, 45);
    const minDistance = preset?.minDistance ?? 22; const made: PlantInstance[] = [];
    const instances = this.activeInstances;
    const seed = Math.floor((point.x * 17 + point.y * 43 + instances.length * 101) * 1000) >>> 0;
    let randomState = seed || 1; const rand = () => { randomState = (randomState * 1664525 + 1013904223) >>> 0; return randomState / 4294967296; };
    const chooseAsset = () => { const sum = assets.reduce((n, item) => n + Math.max(.01, item.weight), 0); let roll = rand() * sum; return assets.find(item => (roll -= Math.max(.01, item.weight)) <= 0)?.assetId ?? assets[0].assetId; };
    if (!continueStroke) this.commit();
    for (let i = 0; i < count; i++) {
      const angle = rand() * Math.PI * 2; const dist = radius * Math.sqrt(rand()); const x = point.x + Math.cos(angle) * dist; const y = point.y + Math.sin(angle) * dist;
      const assetId = chooseAsset(); if (!this.data.assets.some(asset => asset.id === assetId) || !this.isLand(x, y)) continue;
      if (Math.hypot(point.x - x, point.y - y) > radius + 1) continue;
      if (instances.some(item => Math.hypot(item.x - x, item.y - y) < minDistance) || made.some(item => Math.hypot(item.x - x, item.y - y) < minDistance)) continue;
      const sizeMin = preset?.sizeMin ?? .75; const sizeMax = preset?.sizeMax ?? 1.25;
      const item: PlantInstance = { id: uid('plant'), assetId, x, y, scale: sizeMin + rand() * (sizeMax - sizeMin), rotation: (rand() * 2 - 1) * (preset?.rotation ?? 8) * Math.PI / 180, flip: rand() < ((preset?.reflection ?? 0) / 100), opacity: 1, tint: '#ffffff', depth: 0, visible: true, locked: false, origin: 'brush', brushId: this.activeBrush || undefined, compositionId: this.placementComposition };
      made.push(item);
    }
    this.data.instances.push(...made); for (const item of made) { this.addMesh(item); this.updateMesh(item.id); }
    this.selected.clear(); this.scheduleSave(); this.renderPanel();
  }

  private eraseAt(point: Point, continueStroke = false) {
    const radius = this.brushRadius; const victims = this.activeInstances.filter(item => !item.locked && item.origin === 'brush' && Math.hypot(item.x - point.x, item.y - point.y) < radius);
    if (!victims.length) return; if (!continueStroke) this.commit();
    for (const item of victims) { this.data.instances = this.data.instances.filter(other => other.id !== item.id); this.removeMesh(item.id); }
    this.selected.clear(); this.renderPanel();
  }

  private saveBrush() {
    const ids = [...this.selected].map(id => this.find(id)).filter((x): x is PlantInstance => Boolean(x)).map(item => item.assetId);
    const source = ids.length ? [...new Set(ids)] : this.selectedAsset ? [this.selectedAsset] : [];
    if (!source.length) { this.message('Выбери растение или несколько объектов.'); return; }
    const name = prompt('Название кисти', 'Фиолетовый склон'); if (!name) return;
    this.commit(); const preset: PlantPreset = { id: uid('brush'), name, assets: source.map(assetId => ({ assetId, weight: 1 })), mode: 'patch', radius: this.brushRadius, density: this.brushDensity, minDistance: 24, sizeMin: .75, sizeMax: 1.25, softEdge: .25, rotation: 8, reflection: 50, tint: false };
    this.data.brushes.push(preset); this.activeBrush = preset.id; this.activeTab = 'brushes'; this.tool = 'brush'; this.scheduleSave(); this.renderPanel();
  }

  private saveGroup() {
    const members = [...this.selected].map(id => this.find(id)).filter((x): x is PlantInstance => Boolean(x));
    if (members.length < 2) { this.message('Выбери минимум два растения, чтобы сохранить группу.'); return; }
    const name = prompt('Название группы', 'Кусты у стены'); if (!name) return;
    this.commit(); const x = members.reduce((n, item) => n + item.x, 0) / members.length; const y = members.reduce((n, item) => n + item.y, 0) / members.length;
    const preset: PlantGroupPreset = { id: uid('group'), name, members: members.map(({ id, origin, groupId, compositionId, ...item }) => ({ ...item, x: item.x - x, y: item.y - y })) };
    this.data.groups.push(preset); this.activeGroup = preset.id; this.activeTab = 'groups'; this.tool = 'group'; this.scheduleSave(); this.renderPanel();
  }

  private confirmNumber(field:HTMLInputElement) {
    const slider=field.closest('label')?.querySelector<HTMLInputElement>('[type=range]');
    if(!slider || !field.dataset.prop) return;
    if(!Number.isFinite(field.valueAsNumber)){field.value=slider.value;return;}
    // The native range supplies clamping and step normalization, as on keyboard input.
    slider.value=field.value; field.value=slider.value; this.updateProperty(field.dataset.prop,field);
  }

  private updateProperty(key: string, input: HTMLInputElement | HTMLSelectElement) {
    const number = input instanceof HTMLInputElement && input.type !== 'color' ? input.valueAsNumber : 0;
    if (key.startsWith('asset-')) {
      const asset = this.data.assets.find(item => item.id === this.selectedAsset); if (!asset) return;
      if (key === 'asset-size') asset.baseSize = clamp(number, 16, 500);
      else if (key === 'asset-anchor-x') asset.anchorX = clamp(number / 100, 0, 1);
      else if (key === 'asset-anchor-y') asset.anchorY = clamp(number / 100, 0, 1);
      else if (key === 'asset-shadow') asset.shadow = (input as HTMLInputElement).checked;
      for (const item of this.activeInstances.filter(instance => instance.assetId === asset.id)) this.updateMesh(item.id);
      this.scheduleSave();
      const output = input.closest('label')?.querySelector('output'); if (output && input instanceof HTMLInputElement && input.type === 'range') output.value = input.value;
      input.closest('label')?.querySelectorAll<HTMLInputElement>(`[data-prop="${key}"]`).forEach(control => { if (control !== input) control.value = input.value; });
      return;
    }
    this.mutateSelected(item => {
      if (key === 'x') item.x = clamp(number, 0, 2048); else if (key === 'y') item.y = clamp(number, 0, 1152);
      else if (key === 'scale') item.scale = clamp(number, .1, 5); else if (key === 'rotation') item.rotation = number * Math.PI / 180;
      else if (key === 'opacity') item.opacity = clamp(number / 100, 0, 1); else if (key === 'depth') item.depth = clamp(number, -100, 100);
      else if (key === 'flip') item.flip = (input as HTMLInputElement).checked; else if (key === 'visible') item.visible = (input as HTMLInputElement).checked;
      else if (key === 'locked') item.locked = (input as HTMLInputElement).checked; else if (key === 'tint') item.tint = (input as HTMLInputElement).value;
    }, true);
    this.updateMeshes(); this.scheduleSave();
    const row = input.closest('label'); const output = row?.querySelector('output'); const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? '' : input.value;
    if (output && input instanceof HTMLInputElement && input.type === 'range') output.value = value;
    row?.querySelectorAll<HTMLInputElement>(`[data-prop="${key}"]`).forEach(control => { if (control !== input) { if (control.type === 'checkbox') control.checked = (input as HTMLInputElement).checked; else control.value = value; } });
  }

  private mutateSelected(change: (item: PlantInstance) => void, noSnapshot = false) {
    if (!this.selected.size) return; if (!noSnapshot) this.commit();
    for (const id of this.selected) { const item = this.find(id); if (item) change(item); }
    this.updateMeshes(); this.scheduleSave();
  }
  private resetSelected() { this.mutateSelected(item => { item.scale = 1; item.rotation = 0; item.flip = false; item.opacity = 1; item.tint = '#ffffff'; item.depth = 0; }); this.renderPanel(); }
  private duplicateSelected() { const selected = [...this.selected].map(id => this.find(id)).filter((x): x is PlantInstance => Boolean(x)); if (!selected.length) return; this.commit(); const copies = selected.map(item => ({ ...clone(item), id: uid('plant'), x: item.x + 18, y: item.y + 18, compositionId: this.placementComposition })); this.data.instances.push(...copies); for (const item of copies) { this.addMesh(item); this.updateMesh(item.id); } this.selected = new Set(copies.map(x => x.id)); this.scheduleSave(); this.renderPanel(); }
  private deleteSelected() { if (!this.selected.size) return; this.commit(); for (const id of this.selected) this.removeMesh(id); this.data.instances = this.data.instances.filter(item => !this.selected.has(item.id)); this.selected.clear(); this.scheduleSave(); this.renderPanel(); }
  private selectInstance(id: string, additive = false) { if (!additive) this.selected.clear(); if (additive) this.selected.has(id) ? this.selected.delete(id) : this.selected.add(id); else this.selected.add(id); this.renderPanel(); }
  private hitTest(point: Point) {
    const ordered = this.activeInstances.reverse().sort((a, b) => (b.y - a.y) * 10 + b.depth - a.depth);
    return ordered.find(item => {
      const asset = this.data.assets.find(candidate => candidate.id === item.assetId);
      if (!asset || !item.visible || this.hidden) return false;
      const width = asset.baseSize * item.scale;
      const height = width * asset.height / asset.width;
      const dx = point.x - item.x, dy = point.y - item.y;
      const cos = Math.cos(item.rotation), sin = Math.sin(item.rotation);
      const u = (dx * cos + dy * sin) / (item.flip ? -width : width) + asset.anchorX;
      const v = (dy * cos - dx * sin) / height + asset.anchorY;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
      const image = this.images.get(item.assetId);
      if (!image) return false;
      let mask = this.alphaMasks.get(item.assetId);
      if (!mask) {
        try { mask = alphaData(image); this.alphaMasks.set(item.assetId, mask); }
        catch { return true; }
      }
      return mask.data[(Math.floor(v * mask.height) * mask.width + Math.floor(u * mask.width)) * 4 + 3] > 16;
    });
  }

  private find(id: string) { return this.data.instances.find(item => item.id === id && this.isActive(item)); }
  private isLand(x: number, y: number) { const ix = clamp(Math.round(x), 0, this.coast.width - 1); const iy = clamp(Math.round(y), 0, this.coast.height - 1); const i = (iy * this.coast.width + ix) * 4; return this.coast.data[i + 1] >= 128; }

  private addMesh(item: PlantInstance) {
    if (this.animatedSprites && animatedAssetIds.has(item.assetId)) {
      this.updateMesh(item.id);
      return;
    }
    const image = this.images.get(item.assetId); if (!image) return; const asset = this.data.assets.find(x => x.id === item.assetId)!;
    const geometry = new PlaneGeometry(1, image.height / image.width); const texture = new Texture(image); texture.colorSpace = SRGBColorSpace; texture.minFilter = LinearFilter; texture.magFilter = LinearFilter; texture.needsUpdate = true;
    const material = new MeshBasicMaterial({ map: texture, transparent: true, opacity: item.opacity, depthTest: false, depthWrite: false, toneMapped: false, color: item.tint });
    const mesh = new Mesh(geometry, material); mesh.renderOrder = item.y * 10 + item.depth; this.root.add(mesh);
    const shadowGeometry = new PlaneGeometry(1, .2); const shadowMaterial = new MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }); const shadow = new Mesh(shadowGeometry, shadowMaterial); this.root.add(shadow);
    this.runtime.set(item.id, { instance: item, mesh, material, geometry, shadow, shadowMaterial, shadowGeometry }); this.updateMesh(item.id);
  }
  private updateMesh(id: string) {
    const instance = this.find(id);
    const asset = this.data.assets.find(candidate => candidate.id === instance?.assetId);
    if (!instance || !asset) return;
    const species = animatedAssetIds.get(instance.assetId);
    if (species && this.animatedSprites) {
      this.animatedSprites.setPlant(id, species, {
        ...instance, baseSize: asset.baseSize, anchorX: asset.anchorX, anchorY: asset.anchorY, shadow: asset.shadow,
      });
      return;
    }
    const plant = this.runtime.get(id);
    if (!plant) return;
    const { mesh, material, shadow, shadowMaterial } = plant;
    const width = asset.baseSize * instance.scale;
    const signedWidth = instance.flip ? -width : width;
    const x = (.5 - asset.anchorX) * signedWidth;
    const y = (.5 - asset.anchorY) * width * asset.height / asset.width;
    const cos = Math.cos(instance.rotation), sin = Math.sin(instance.rotation);
    mesh.scale.set(signedWidth, width, 1);
    mesh.position.set(instance.x + x * cos - y * sin, 1152 - instance.y - x * sin - y * cos, .35);
    mesh.rotation.z = -instance.rotation; mesh.renderOrder = instance.y * 10 + instance.depth;
    material.opacity = instance.opacity; material.color.set(instance.tint).multiply(this.daylight); mesh.visible = false;
    shadow.position.set(instance.x, 1152 - instance.y + Math.max(2, width * .025), .3); shadow.scale.set(width * .62, width * .16, 1); shadow.renderOrder = mesh.renderOrder - .1;
    shadow.visible = false; shadowMaterial.opacity = asset.shadow ? .8 : 0;
  }
  private updateMeshes() { for (const item of this.activeInstances) this.updateMesh(item.id); }
  private removeMesh(id: string) { this.animatedSprites?.removePlant(id); const item = this.runtime.get(id); if (!item) return; this.root.remove(item.mesh, item.shadow); item.geometry.dispose(); item.material.map?.dispose(); item.material.dispose(); item.shadowGeometry.dispose(); item.shadowMaterial.dispose(); this.runtime.delete(id); }
  private rebuildMeshes() {
    this.animatedSprites?.clearPlants();
    for (const id of [...this.runtime.keys()]) this.removeMesh(id);
    for (const item of this.activeInstances) this.addMesh(item);
  }
  private syncVisibility() { this.updateMeshes(); }

  private commit() { this.undoStack.push(clone(this.data)); if (this.undoStack.length > 80) this.undoStack.shift(); this.redoStack = []; }
  private undo() { const previous = this.undoStack.pop(); if (!previous) return; this.redoStack.push(clone(this.data)); this.data = previous; this.selected.clear(); this.rebuildMeshes(); this.scheduleSave(); this.renderPanel(); }
  private redo() { const next = this.redoStack.pop(); if (!next) return; this.undoStack.push(clone(this.data)); this.data = next; this.selected.clear(); this.rebuildMeshes(); this.scheduleSave(); this.renderPanel(); }
  private scheduleSave() { this.storageStatus = 'Сохраняю…'; this.renderStatus(); window.clearTimeout(this.saveTimer); this.saveTimer = window.setTimeout(() => void this.persistNow(), SAVE_DELAY); }
  private async persistNow() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    const snapshot = clone(this.data);
    const write = this.saveQueue.then(() => saveScene(snapshot));
    const tail = write.catch(() => {});
    this.saveQueue = tail;
    try {
      await write;
      if (tail === this.saveQueue && !this.saveTimer) this.storageStatus = 'Сохранено в этом браузере';
    } catch (error) {
      if (tail === this.saveQueue && !this.saveTimer) this.storageStatus = `Автосохранение недоступно: ${String(error)}`;
    }
    this.renderStatus();
  }
  private message(text: string) { this.storageStatus = text; this.renderStatus(); }

  private positionMarkers() {
    if (!this.editing || !this.markers.childElementCount) return;
    for(const node of Array.from(this.markers.children) as HTMLElement[]){
      const item=this.find(node.dataset.id!); const asset=this.data.assets.find(a=>a.id===item?.assetId); if(!item || !asset) continue;
      const w=asset.baseSize*item.scale*this.view.scale;
      const h=w*asset.height/asset.width; const x=(item.x-this.view.left)*this.view.scale; const y=(item.y-this.view.top)*this.view.scale;
      const anchorX = item.flip ? 1 - asset.anchorX : asset.anchorX;
      node.style.transformOrigin = `${anchorX * 100}% ${asset.anchorY * 100}%`;
      node.style.transform = `translate3d(${x - w * anchorX}px,${y - h * asset.anchorY}px,0) rotate(${item.rotation}rad)`;
      node.style.width=`${w}px`;node.style.height=`${h}px`;node.hidden=!item.visible||this.hidden;
    }
  }
  private renderPanel() {
    if (!this.panel.isConnected) return;
    this.panel.querySelectorAll<HTMLElement>('[data-tool]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.tool === this.tool)));
    this.panel.querySelectorAll<HTMLElement>('[data-tab]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.tab === this.activeTab)));
    const tabs=Array.from(this.panel.querySelectorAll<HTMLButtonElement>('[data-page]'));
    tabs.forEach((b,i)=>{const active=b.dataset.page===this.page; b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;if(active)b.parentElement!.style.setProperty('--segment',String(i));});
    this.panel.querySelectorAll<HTMLElement>('[role="tabpanel"]').forEach(p=>p.hidden=p.id!=='veg-page-'+this.page);
    this.panel.querySelector<HTMLElement>('#veg-count')!.textContent=String(this.activeInstances.length);
    this.panel.querySelector<HTMLElement>('#veg-mode')!.textContent=this.testMode?'Просмотр':this.toolLabel();
    const test = this.panel.querySelector<HTMLButtonElement>('[data-action="test"]')!;
    test.innerHTML=ic(this.testMode?'select':'play')+(this.testMode?'К правке':'Плейтест'); test.setAttribute('aria-pressed',String(this.testMode));
    const visibility=this.panel.querySelector<HTMLButtonElement>('[data-action="visibility"]')!; visibility.innerHTML=ic('eye')+(this.hidden?'Показать':'Скрыть'); visibility.setAttribute('aria-pressed',String(this.hidden));
    this.panel.querySelector<HTMLButtonElement>('[data-action="undo"]')!.disabled=!this.undoStack.length;
    this.panel.querySelector<HTMLButtonElement>('[data-action="redo"]')!.disabled=!this.redoStack.length;
    this.panel.querySelector<HTMLSelectElement>('#veg-category')!.hidden=this.activeTab!=='plants';
    this.panel.dataset.playtest=String(this.testMode);
    for(const element of this.panel.querySelectorAll<HTMLElement>('.veg-pages,.veg-scroll,.veg-deck')) element.hidden=this.testMode;
    if(this.testMode) this.panel.querySelector<HTMLDetailsElement>('.veg-project')!.removeAttribute('open');
    const selectedIds=this.editing?[...this.selected].slice(0,40):[];
    this.markers.replaceChildren(...selectedIds.map(id=>{const el=document.createElement('i');el.dataset.id=id;return el;})); this.positionMarkers();
    this.renderPalette(); this.renderProperties(); this.renderList(); this.renderStatus();
  }
  private shortLabel(name:string) { const short=name.replace(/^Временн(?:ый|ые|ая) /i,''); return short.charAt(0).toUpperCase()+short.slice(1); }
  private compositionPreview(ids:string[],fallback:string) {
    const assets=ids.slice(0,3).map(id=>this.data.assets.find(a=>a.id===id)).filter((a):a is PlantAsset=>!!a);
    return `<span class="veg-preview veg-composition">${assets.length?assets.map((a,i)=>`<img style="--sprite-index:${i}" alt="" src="${this.escape(a.dataUrl)}">`).join(''):ic(fallback)}</span>`;
  }
  private renderPalette() {
    const host = this.panel.querySelector<HTMLElement>('#veg-palette'); if (!host) return;
    const search = this.panel.querySelector<HTMLInputElement>('#veg-search')?.value.trim().toLowerCase() ?? ''; const category = this.panel.querySelector<HTMLSelectElement>('#veg-category')?.value ?? '';
    const selectedName = this.activeTab==='plants'?this.data.assets.find(x=>x.id===this.selectedAsset)?.name:this.activeTab==='brushes'?this.data.brushes.find(x=>x.id===this.activeBrush)?.name:this.data.groups.find(x=>x.id===this.activeGroup)?.name;
    const caption=this.panel.querySelector<HTMLElement>('#veg-selection')!; caption.hidden=!selectedName; caption.textContent=selectedName?'Выбрано: '+selectedName:'';
    if (this.activeTab === 'plants') host.innerHTML = this.data.assets.filter(asset => (!category || asset.category === category) && asset.name.toLowerCase().includes(search)).map(asset => `<button class="veg-card" data-asset="${this.escape(asset.id)}" aria-pressed="${asset.id === this.selectedAsset}"><img src="${this.escape(asset.dataUrl)}" alt=""><span class="veg-card-name" title="${this.escape(asset.name)}">${this.escape(this.shortLabel(asset.name))}</span><small>${this.escape(asset.category)}</small></button>`).join('') || `<p class="veg-empty">${search||category?'Ничего не найдено. Измени запрос или категорию.':'Добавь прозрачный PNG, чтобы начать.'}</p>`;
    else if (this.activeTab === 'brushes') host.innerHTML = this.data.brushes.filter(item => item.name.toLowerCase().includes(search)).map(item => `<button class="veg-card" data-preset="${item.id}" aria-pressed="${item.id === this.activeBrush}">${this.compositionPreview(item.assets.map(a=>a.assetId),'brush')}<span>${this.escape(item.name)}</span><small>${item.assets.length} вида</small></button>`).join('') || '<p class="veg-empty">Сохрани кисть из выбранных растений.</p>';
    else host.innerHTML = this.data.groups.filter(item => item.name.toLowerCase().includes(search)).map(item => `<button class="veg-card" data-preset="${item.id}" aria-pressed="${item.id === this.activeGroup}">${this.compositionPreview(item.members.map(a=>a.assetId),'group')}<span>${this.escape(item.name)}</span><small>${item.members.length} растения</small></button>`).join('') || '<p class="veg-empty">Выбери несколько растений и сохрани группу.</p>';
  }
  private renderProperties() {
    const host = this.panel.querySelector<HTMLElement>('#veg-props'); if (!host) return;
    const item = this.selected.size === 1 ? this.find([...this.selected][0]) : undefined;
    if (this.tool === 'brush') { host.innerHTML = `<h3>Кисть</h3><label>Радиус карты <input data-brush="radius" type="number" min="10" max="300" value="${this.brushRadius}"></label><label>Плотность <input data-brush="density" type="number" min="0.0003" max="0.01" step="0.0002" value="${this.brushDensity}"></label><button data-action="save-brush">Сохранить кисть</button>`; host.querySelectorAll<HTMLInputElement>('[data-brush]').forEach(input => input.addEventListener('input', () => { if(!Number.isFinite(input.valueAsNumber)) return; if (input.dataset.brush === 'radius') this.brushRadius = clamp(input.valueAsNumber, 10, 300); else this.brushDensity = clamp(input.valueAsNumber, .0003, .01); })); return; }
    if (this.tool === 'group') { host.innerHTML = `<h3>Группа</h3><p>Клик по карте ставит выбранную композицию целиком.</p><button data-action="save-group">Сохранить выделение как группу</button>`; return; }
    if (!item) {
      const asset = this.data.assets.find(x => x.id === this.selectedAsset);
      if (asset && !this.selected.size) { host.innerHTML = `<h3>Ассет · ${this.escape(asset.name)}</h3>${this.range('asset-size','Базовый размер',16,500,1,asset.baseSize)}${this.range('asset-anchor-x','Опора X',0,100,1,asset.anchorX * 100)}${this.range('asset-anchor-y','Опора Y',0,100,1,asset.anchorY * 100)}<label class="veg-check"><input data-prop="asset-shadow" type="checkbox" ${asset.shadow ? 'checked' : ''}> Контактная тень</label><p>Настрой опору на превью: снизу ствола или точки контакта с землёй.</p>`; return; }
      host.innerHTML = `<h3>Свойства</h3><p>${this.selected.size > 1 ? `${this.selected.size} объектов выбрано` : 'Выбери растение на карте или добавь PNG.'}</p>${this.selected.size ? '<button data-action="save-group">Сохранить выделение как группу</button><button data-action="duplicate">Дублировать</button><button data-action="delete">Удалить выбранное</button>' : ''}`; return;
    }
    host.innerHTML = `<h3>${this.escape(this.data.assets.find(a => a.id === item.assetId)?.name ?? 'Растение')}</h3>
      ${this.range('x','X',0,2048,1,item.x)}${this.range('y','Y',0,1152,1,item.y)}${this.range('scale','Размер',.1,5,.01,item.scale)}${this.range('rotation','Поворот',-25,25,1,item.rotation * 180 / Math.PI)}${this.range('opacity','Видимость',0,100,1,item.opacity * 100)}${this.range('depth','Глубина',-100,100,1,item.depth)}
      <label class="veg-check"><input data-prop="flip" type="checkbox" ${item.flip ? 'checked' : ''}> Отразить</label><label class="veg-check"><input data-prop="visible" type="checkbox" ${item.visible ? 'checked' : ''}> В игровой расстановке</label><label class="veg-check"><input data-prop="locked" type="checkbox" ${item.locked ? 'checked' : ''}> Заблокировать</label><label>Оттенок <input data-prop="tint" type="color" value="${item.tint}"></label>
      <div class="veg-actions"><button data-action="duplicate">Дублировать</button><button data-action="delete">Удалить</button><button data-action="reset-instance">Сбросить свойства</button></div>`;
  }
  private updateCursorPreview(event: PointerEvent) {
    const asset = this.data.assets.find(item => item.id === this.selectedAsset); if (!asset) { this.cursorPreview.hidden = true; return; }
    const image = this.images.get(asset.id); if (!image) return;
    const width = clamp(asset.baseSize * this.view.scale, 20, 220);
    this.cursorPreview.style.width = `${width}px`; this.cursorPreview.style.height = `${width * image.height / image.width}px`;
    this.cursorPreview.style.setProperty('--veg-anchor-x', String(asset.anchorX)); this.cursorPreview.style.setProperty('--veg-anchor-y', String(asset.anchorY));
    this.cursorPreview.style.left = `${event.clientX - width * asset.anchorX}px`; this.cursorPreview.style.top = `${event.clientY - width * asset.anchorY * image.height / image.width}px`;
    this.cursorPreview.style.backgroundImage = `url("${asset.dataUrl}")`; this.cursorPreview.hidden = false;
  }
  private range(key: string, label: string, min: number, max: number, step: number, value: number) { return `<label class="veg-range"><span>${label}</span><input aria-label="${label}: ползунок" data-prop="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"><output>${Number(value.toFixed(2))}</output><input aria-label="${label}: точное значение" data-prop="${key}" class="veg-number" type="number" min="${min}" max="${max}" step="${step}" value="${Number(value.toFixed(2))}"></label>`; }
  private renderList() {
    const host = this.panel.querySelector<HTMLElement>('#veg-list'); if (!host) return;
    const instances = this.activeInstances;
    const rows = instances.reverse().slice(0, this.listLimit);
    host.innerHTML=rows.map(item=>{
      const asset=this.data.assets.find(a=>a.id===item.assetId), name=this.escape(asset?.name??'Спрайт');
      return `<div class="veg-row ${this.selected.has(item.id)?'is-selected':''}"><button data-instance="${this.escape(item.id)}" aria-label="Свойства: ${name}">${asset?`<img alt="" src="${this.escape(asset.dataUrl)}">`:''}<span>${name}<small>X ${Math.round(item.x)} · Y ${Math.round(item.y)}</small></span></button><button data-action="toggle-instance" data-instance="${this.escape(item.id)}" aria-label="Слой виден: ${name}" aria-pressed="${item.visible}" title="Видимость слоя">${ic('eye')}</button><button data-action="toggle-lock" data-instance="${this.escape(item.id)}" aria-label="Слой заблокирован: ${name}" aria-pressed="${item.locked}" title="Заблокировать слой">${ic('lock')}</button></div>`;
    }).join('') || '<p class="veg-empty">Пока пусто. Выбери спрайт в палитре и поставь его на карту.</p>';
    if (rows.length < instances.length) host.insertAdjacentHTML('beforeend', `<button data-action="more-layers">Ещё слои · ${instances.length - rows.length}</button>`);

  }
  private renderStatus() {
    const label=this.panel.querySelector<HTMLElement>('#veg-save');
    if(label){label.textContent=this.storageStatus==='Сохранено в этом браузере'?'Сохранено':this.storageStatus;label.title=this.storageStatus;}
    if(this.status) this.status.textContent=this.testMode?'Плейтест: карта снова управляет лодкой.':({select:'Выбери спрайт на карте или открой список слоёв.',place:this.selectedAsset?'Нажми на карту, чтобы поставить спрайт.':'Выбери спрайт в палитре.',brush:'Проведи кистью по суше. Размер меняется в инспекторе.',group:'Выбери группу и нажми на свободный участок суши.',eraser:'Проведи по растениям, созданным кистью.'})[this.tool];
  }
  private toolLabel() { return ({ select:'Выбрать', place:'Поставить', brush:'Кисть', group:'Группа', eraser:'Ластик' } as const)[this.tool]; }
  private escape(text: string) { return text.replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]!)); }

  private async exportArchive() {
    try {
      const files: Array<{ name: string; data: Uint8Array }> = [];
      const exportData = clone(this.data); exportData.assets = exportData.assets.map((asset, index) => { const fileName = `assets/${asset.id}-${index}.png`; const [, base64] = asset.dataUrl.split(','); const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0)); files.push({ name: fileName, data: bytes }); return { ...asset, dataUrl: fileName }; });
      files.unshift({ name: 'vegetation.json', data: new TextEncoder().encode(JSON.stringify(exportData, null, 2)) });
      files.push({ name: 'README.txt', data: new TextEncoder().encode('Visual V2 vegetation export\n\nFor the editor, import this ZIP through «Растительность» → «Импорт».\nFor a game build, copy vegetation.json and assets/ to visual-v2-public/visual-v2/vegetation/; the build reads vegetation.json automatically.\n') });
      const blob = zipStored(files); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'gnev-glubin-vegetation.zip'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000); this.message(`Экспортировано: ${this.data.instances.length} растений, ${this.data.assets.length} PNG.`);
    } catch (error) { this.message(`Экспорт не выполнен: ${String(error)}`); }
  }
  private async importArchive(file: File) {
    try {
      const data = new Uint8Array(await file.arrayBuffer()); const text = new TextDecoder().decode(data); // JSON exports are also accepted directly.
      if (file.type === 'application/json' || file.name.endsWith('.json')) return this.importJson(JSON.parse(text));
      const archive = await this.unzip(data); const jsonBytes = archive.get('vegetation.json'); if (!jsonBytes) throw new Error('В архиве нет vegetation.json');
      const incoming = JSON.parse(new TextDecoder().decode(jsonBytes)) as SceneData;
      if (incoming.version !== 1 || incoming.mapId !== MAP_ID || !Array.isArray(incoming.instances) || !Array.isArray(incoming.assets)) throw new Error('Формат или карта архива не совпадает');
      const assets: PlantAsset[] = [];
      for (const asset of incoming.assets) { const bytes = archive.get(asset.dataUrl); if (!bytes) throw new Error(`В архиве отсутствует ${asset.dataUrl}`); assets.push({ ...asset, dataUrl: await fileAsDataUrl(new File([bytes.slice().buffer as ArrayBuffer], asset.id+'.png', {type:'image/png'})) }); }
      incoming.assets = assets; return this.importJson(incoming);
    } catch (error) { this.message(`Импорт не выполнен: ${String(error)}`); }
  }
  private async importJson(incoming: SceneData) {
    if (incoming.version !== 1 || incoming.mapId !== MAP_ID || !Array.isArray(incoming.instances) || !Array.isArray(incoming.assets)) throw new Error('JSON расстановки повреждён или относится к другой карте');
    const missing = incoming.instances.filter(item => !incoming.assets.some(asset => asset.id === item.assetId)); if (missing.length) throw new Error(`${missing.length} объектов ссылаются на отсутствующий ассет`);
    if (!confirm(`Импортировать ${incoming.instances.length} растений и заменить текущую расстановку?`)) return;
    incoming.assets = this.withBundledFlora(incoming.assets);
    const images = await Promise.all(incoming.assets.map(async asset => [asset.id, await imageFromUrl(asset.dataUrl)] as const));
    this.commit();
    this.data = incoming;
    this.images = new Map(images);
    this.alphaMasks.clear();
    this.selected.clear();
    this.initializeCompositions();
    this.rebuildMeshes();
    await this.persistNow();
    this.renderPanel();
  }
  private async unzip(data: Uint8Array) {
    const files = new Map<string, Uint8Array>(); const view = new DataView(data.buffer, data.byteOffset, data.byteLength); let end = -1;
    for (let i = data.length - 22; i >= Math.max(0, data.length - 65558); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('Не найден заголовок ZIP'); const count = view.getUint16(end + 10, true); let pos = view.getUint32(end + 16, true); const decoder = new TextDecoder();
    for (let i = 0; i < count; i++) { if (view.getUint32(pos, true) !== 0x02014b50) throw new Error('Архив повреждён'); const method = view.getUint16(pos + 10, true); const size = view.getUint32(pos + 24, true); const nameLen = view.getUint16(pos + 28, true); const extraLen = view.getUint16(pos + 30, true); const commentLen = view.getUint16(pos + 32, true); const localOffset = view.getUint32(pos + 42, true); const name = decoder.decode(data.slice(pos + 46, pos + 46 + nameLen)); if (method !== 0) throw new Error('Поддерживается ZIP без сжатия'); const localName = view.getUint16(localOffset + 26, true); const localExtra = view.getUint16(localOffset + 28, true); const start = localOffset + 30 + localName + localExtra; files.set(name, data.slice(start, start + size)); pos += 46 + nameLen + extraLen + commentLen; }
    return files;
  }
}
